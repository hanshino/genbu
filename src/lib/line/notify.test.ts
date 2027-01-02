import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";
import type { Item } from "@/lib/types/item";

vi.mock("@/lib/queries/items", () => ({
  getItemsByIds: (ids: number[]) => ids.map((id) => ({ id, name: `道具${id}` }) as Item),
}));

import { ingestScan, type ScanItem } from "@/lib/queries/market-scans";
import {
  MONTHLY_LIMIT,
  deleteAlert,
  getAlerts,
  getAlertStatuses,
  isQuotaUp,
  saveAlert,
  setPaused,
  usedThisMonth,
} from "@/lib/queries/price-alerts";
import { getUserDb } from "@/lib/user-db";
import { notifyPriceAlerts } from "./notify";

const cache = globalThis as typeof globalThis & { _userDb?: Database.Database };
const SUB = `U${"a".repeat(32)}`;
const now = () => Math.floor(Date.now() / 1000);

/** 假的 LINE：friends 是好友名單，push 依序回傳狀態，用完就回 200。 */
const line = {
  friends: new Set<string>(),
  usage: 0,
  push: [] as (number | "timeout" | "monthly")[],
  sent: [] as { to: string; key: string; message: { altText: string } }[],
};

type Sale = { seller: string; price: number; item?: number; owner?: string } & Partial<ScanItem>;
let scanId = 0;

/** 匯入一次掃描並比對；owner 預設跟攤主同名，可以另外給（重新登入）。 */
async function scan(sales: Sale[], started = now()) {
  scanId += 1;
  const hex = (s: string) => Buffer.from(s).toString("hex");
  ingestScan({
    scanId,
    server: "fish",
    started,
    ended: started,
    stalls: sales.map((s) => ({
      owner: hex(s.owner ?? s.seller),
      name: s.seller,
      sign: "攤",
      x: 1,
      y: 1,
    })),
    items: sales.map((s) => ({
      owner: hex(s.owner ?? s.seller),
      itemId: s.item ?? 100,
      count: 1,
      price: s.price,
      strengthen: s.strengthen ?? 0,
      data: s.data ?? null,
    })),
  });
  const before = line.sent.length;
  await notifyPriceAlerts({ scanId, server: "fish", started });
  return line.sent.slice(before).map((s) => s.message.altText);
}

const alert = (price: number, itemId = 100, includeModified = false) =>
  saveAlert(SUB, { server: "fish", itemId, price, includeModified });

beforeEach(() => {
  vi.stubEnv("GENBU_USER_DB_PATH", ":memory:");
  vi.stubEnv("LINE_BOT_ACCESS_TOKEN", "test-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete cache._userDb;
  getUserDb().prepare("INSERT INTO users (sub, nickname, created_at) VALUES (?, '甲', 0)").run(SUB);
  Object.assign(line, { friends: new Set([SUB]), usage: 0, push: [], sent: [] });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/consumption")) return Response.json({ totalUsage: line.usage });
    if (url.includes("/profile/")) {
      return new Response("{}", { status: line.friends.has(url.split("/").pop()!) ? 200 : 404 });
    }
    const body = JSON.parse(init.body as string);
    const key = (init.headers as Record<string, string>)["X-Line-Retry-Key"];
    line.sent.push({ to: body.to, key, message: body.messages[0] });
    const next = line.push.shift() ?? 200;
    if (next === "timeout") throw new Error("timeout");
    if (next === "monthly") {
      return Response.json({ message: "You have reached your monthly limit." }, { status: 429 });
    }
    return Response.json({}, { status: next });
  });
});

afterEach(() => {
  vi.useRealTimers();
  cache._userDb?.close();
  delete cache._userDb;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("同一攤主同一件只通知一次：改價、重新登入都不再通知，降到更低才通知", async () => {
  alert(650_000);
  expect(await scan([{ seller: "甲", price: 660_000 }])).toEqual([]);
  expect(await scan([{ seller: "甲", price: 620_000 }])).toEqual(["道具100 62 萬，到價了"]);
  expect(await scan([{ seller: "甲", price: 620_000, owner: "relogin" }])).toEqual([]);
  expect(await scan([{ seller: "甲", price: 640_000 }])).toEqual([]);
  expect(await scan([{ seller: "甲", price: 620_000 }])).toEqual([]);
  expect(await scan([{ seller: "甲", price: 600_000 }])).toHaveLength(1);
  expect(
    await scan([
      { seller: "乙", price: 650_000 },
      { seller: "甲", price: 600_000 },
    ]),
  ).toEqual(["道具100 65 萬，到價了"]);
});

it("同一次掃描合成一則，只算一則額度，最划算的排前面", async () => {
  alert(1_000_000, 1);
  alert(1_000_000, 2);
  expect(
    await scan([
      { seller: "甲", price: 900_000, item: 1 },
      { seller: "乙", price: 500_000, item: 2 },
    ]),
  ).toEqual(["道具2 50 萬，另有 1 件到價"]);
  expect(usedThisMonth(now())).toBe(1);
});

it("設定、修改、恢復時已經在架上的不推播，只列在頁面上", async () => {
  await scan([{ seller: "甲", price: 500_000 }]);
  alert(600_000);
  expect(getAlertStatuses(SUB)).toMatchObject([{ stalls: 1, low: 500_000 }]);
  expect(await scan([{ seller: "甲", price: 500_000 }])).toEqual([]);
  setPaused(SUB, true);
  const both = [
    { seller: "甲", price: 500_000 },
    { seller: "乙", price: 400_000 },
  ];
  expect(await scan(both)).toEqual([]);
  setPaused(SUB, false);
  expect(await scan(both)).toEqual([]);
});

it("強化或鑲嵌過的預設不比對，勾選才算", async () => {
  const sales: Sale[] = [
    { seller: "甲", price: 100_000, strengthen: 7 },
    { seller: "乙", price: 100_000, data: { stones: [5] } },
  ];
  alert(200_000);
  expect(await scan(sales)).toEqual([]);
  deleteAlert(SUB, "fish", 100);
  await scan([]);
  alert(200_000, 100, true);
  expect(await scan(sales)).toHaveLength(1);
});

it("過舊的掃描不比對", async () => {
  alert(650_000);
  expect(await scan([{ seller: "甲", price: 100_000 }], now() - 4 * 3600)).toEqual([]);
});

it("不是好友就不推，也不佔額度；加了好友後還在架上的會補通知", async () => {
  alert(650_000);
  line.friends.clear();
  expect(await scan([{ seller: "甲", price: 620_000 }])).toEqual([]);
  expect(usedThisMonth(now())).toBe(0);
  line.friends.add(SUB);
  expect(await scan([{ seller: "甲", price: 620_000 }])).toHaveLength(1);
});

it("額度用完就停：LINE 回報的用量和 429 都算", async () => {
  alert(650_000);
  line.push = ["monthly"];
  await scan([{ seller: "甲", price: 620_000 }]);
  expect(isQuotaUp()).toBe(true);
  expect(getAlerts(SUB)[0].notifiedAt).toBeNull();
  expect(await scan([{ seller: "甲", price: 620_000 }])).toEqual([]);

  getUserDb().exec("DELETE FROM line_usage");
  line.usage = MONTHLY_LIMIT;
  expect(await scan([{ seller: "甲", price: 620_000 }])).toEqual([]);
  // 下個月恢復：還在架上的這時才通知
  getUserDb().exec("DELETE FROM line_usage");
  line.usage = 0;
  expect(await scan([{ seller: "甲", price: 620_000 }])).toHaveLength(1);
});

it("LINE 逾時用同一個識別碼重試；結果不明就不再送新的，明確被拒才下一輪重送", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const run = async (sales: Sale[]) => {
    const result = scan(sales);
    await vi.runAllTimersAsync();
    return result;
  };
  alert(650_000);
  const sales = [{ seller: "甲", price: 620_000 }];
  line.push = ["timeout", 500, "timeout"];
  expect(await run(sales)).toHaveLength(3);
  expect(new Set(line.sent.map((s) => s.key)).size).toBe(1);
  expect(await run(sales)).toEqual([]);

  const other = [{ seller: "乙", price: 620_000 }];
  line.push = [400];
  expect(await run(other)).toHaveLength(1);
  expect(await run(other)).toHaveLength(1);
  expect(await run(other)).toEqual([]);
});

it("最多 20 件，滿了仍可修改既有的", () => {
  for (let i = 1; i <= 20; i++) expect(alert(1_000, i)).toBe(true);
  expect(alert(1_000, 21)).toBe(false);
  expect(alert(2_000, 20)).toBe(true);
});
