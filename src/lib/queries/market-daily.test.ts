import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";
import { REFERENCE_WINDOW_DAYS } from "@/lib/market-price";
import { DAY_SECONDS, dayNumber, dayStart } from "@/lib/market-trend";
import { getUserDb } from "@/lib/user-db";
import {
  getItemTrend,
  getRecentTrends,
  importDaily,
  parseDailyInput,
  sellerHash,
  type DailyInput,
} from "./market-daily";
import { ingestScan, type ScanItem } from "./market-scans";

const TODAY = 20_800;
const ITEM = 100;
const cache = globalThis as typeof globalThis & { _userDb?: Database.Database };
let db: Database.Database;
let nextScan = 1;

type Sale = Partial<ScanItem> & { seller?: string | null };

/** day 那天中午（可加小時）的一次掃描；時鐘也跟著走到那時候。 */
function scan(day: number, sales: Sale[], hour = 12) {
  const started = dayStart(day) + hour * 3600;
  vi.mocked(Date.now).mockReturnValue((started + 60) * 1000);
  return ingestScan({
    scanId: nextScan++,
    server: "fish",
    started,
    ended: started + 60,
    stalls: sales.map((s, i) => ({
      owner: `0${i}`,
      name: s.seller === undefined ? "甲" : s.seller,
      sign: "",
      x: null,
      y: null,
    })),
    items: sales.map((s, i) => ({
      owner: `0${i}`,
      itemId: s.itemId ?? ITEM,
      count: 1,
      price: s.price ?? 500,
      strengthen: s.strengthen ?? 0,
      data: s.data ?? null,
    })),
  });
}

const sellers = ["甲", "乙", "丙"];
/** 連續 n 天，每天一攤、三個賣家輪流。 */
function sellDays(from: number, n: number, names: (string | null)[] = sellers) {
  for (let i = 0; i < n; i++) scan(from + i, [{ seller: names[i % names.length] }]);
}

beforeEach(() => {
  vi.stubEnv("GENBU_USER_DB_PATH", ":memory:");
  delete cache._userDb;
  nextScan = 1;
  vi.spyOn(Date, "now").mockReturnValue(dayStart(TODAY) * 1000);
  db = getUserDb();
});

afterEach(() => {
  db.close();
  delete cache._userDb;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const daily = () => db.prepare("SELECT * FROM market_daily ORDER BY item_id, day").all();

describe("匯入掃描時更新每日彙總", () => {
  it("一天多次掃描：取各次最低價的中位數，記下範圍與攤數", () => {
    scan(TODAY, [{ price: 300 }, { price: 900 }], 1);
    scan(TODAY, [{ price: 500 }], 2);
    scan(TODAY, [{ price: 400 }, { price: 450 }], 3);
    expect(daily()).toEqual([
      { server: "fish", item_id: ITEM, day: TODAY, price: 400, low: 300, high: 500, stalls: 2 },
    ]);
  });

  it("不算強化過、鑲過石頭與展示價；空槽（0）照算", () => {
    scan(TODAY, [
      { price: 1, strengthen: 3 },
      { price: 2, data: { stones: [0, 55] } },
      { price: 99_990_000 },
      { price: 700, data: { stones: [0, 0] } },
    ]);
    expect(daily()).toMatchObject([{ price: 700, low: 700, high: 700, stalls: 1 }]);
  });

  it("原始掛單過期刪掉後，彙總還在", () => {
    scan(TODAY, [{}]);
    scan(TODAY + REFERENCE_WINDOW_DAYS + 2, [{ itemId: 200 }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM market_listings").get()).toEqual({ n: 1 });
    expect(daily()).toHaveLength(2);
  });

  it("補送超過保留期限的舊掃描，不會用殘缺的資料蓋掉彙總", () => {
    scan(TODAY, [{ price: 300 }], 1);
    scan(TODAY, [{ price: 500 }], 2);
    const before = daily();
    const started = dayStart(TODAY) + 3 * 3600;
    vi.mocked(Date.now).mockReturnValue((started + 40 * DAY_SECONDS) * 1000);
    ingestScan({
      scanId: 99,
      server: "fish",
      started,
      ended: null,
      items: [{ owner: "00", itemId: ITEM, count: 1, price: 9, strengthen: 0, data: null }],
    });
    expect(daily()).toEqual(before);
  });

  it("只存賣家名稱的雜湊", () => {
    scan(TODAY, [{ seller: "甲" }]);
    expect(db.prepare("SELECT seller FROM market_daily_sellers").all()).toEqual([
      { seller: sellerHash("甲") },
    ]);
  });
});

describe("達標", () => {
  it("第 10 天達標，9 天還不顯示", () => {
    sellDays(TODAY, 9);
    expect(getItemTrend("fish", ITEM)).toBeNull();
    sellDays(TODAY + 9, 1);
    expect(getItemTrend("fish", ITEM)).toMatchObject({ sellers: 3 });
    expect(getItemTrend("fish", ITEM)?.days).toHaveLength(10);
    expect(getItemTrend("flower", ITEM)).toBeNull();
  });

  it("只有兩個賣家不算；沒讀到名稱的攤不算人頭", () => {
    sellDays(TODAY, 14, ["甲", "乙", null]);
    expect(getItemTrend("fish", ITEM)).toBeNull();
  });

  it("停掃的日子不算進 14 天，中間停掃 20 天照樣達標", () => {
    sellDays(TODAY, 5);
    sellDays(TODAY + 25, 5);
    expect(getItemTrend("fish", ITEM)).not.toBeNull();
  });

  it("有掃描但沒人賣的日子要算：散在 20 個掃描日裡的 10 天不達標", () => {
    for (let i = 0; i < 20; i++) {
      scan(TODAY + i, i % 2 ? [{ itemId: 200 }] : [{ seller: sellers[i % 3] }]);
    }
    expect(getItemTrend("fish", ITEM)).toBeNull();
  });

  it("達標後長期斷貨仍保留走勢，賣家人數歸零", () => {
    sellDays(TODAY, 10);
    for (let i = 10; i < 60; i++) scan(TODAY + i, [{ itemId: 200 }]);
    const trend = getItemTrend("fish", ITEM);
    expect(trend?.days.at(-1)?.day).toBe(TODAY + 9);
    expect(trend?.sellers).toBe(0);
  });
});

describe("importDaily", () => {
  const input = (day: number, seller: string): DailyInput => ({
    server: "fish",
    day,
    items: [{ itemId: ITEM, price: 5, low: 4, high: 6, stalls: 1, sellers: [sellerHash(seller)] }],
  });

  it("補舊日子（順序不拘）之後會補上達標", () => {
    sellDays(TODAY, 5);
    for (let i = 5; i >= 1; i--) importDaily(input(TODAY - i, sellers[i % 3]));
    expect(getItemTrend("fish", ITEM)?.days).toHaveLength(10);
  });

  it("已有的日子與今天都略過，不覆寫", () => {
    scan(TODAY, [{ price: 500 }]);
    expect(importDaily(input(TODAY, "甲"))).toEqual({ day: TODAY, inserted: 0, skipped: true });
    expect(importDaily(input(TODAY - 1, "甲")).skipped).toBe(false);
    expect(importDaily(input(TODAY - 1, "甲")).skipped).toBe(true);
    expect(daily()).toMatchObject([{ price: 5 }, { price: 500 }]);
  });

  it.each([
    null,
    { server: "x", day: 1, items: [] },
    { server: "fish", day: 0, items: [] },
    { ...input(1, "甲"), items: [{ ...input(1, "甲").items[0], low: 9 }] },
    { ...input(1, "甲"), items: [{ ...input(1, "甲").items[0], sellers: ["原始名稱"] }] },
  ])("擋掉格式不對的（%#）", (body) => expect(() => parseDailyInput(body)).toThrow());
});

it("getRecentTrends 只給達標的道具，從 since 起算", () => {
  sellDays(TODAY, 10);
  scan(TODAY + 9, [{ itemId: 200 }], 13);
  const trends = getRecentTrends("fish", [ITEM, 200], TODAY + 5);
  expect([...trends.keys()]).toEqual([ITEM]);
  expect(trends.get(ITEM)?.map((d) => d.day)).toEqual([5, 6, 7, 8, 9].map((i) => TODAY + i));
  expect(getRecentTrends("fish", [], 0).size).toBe(0);
  expect(dayNumber(dayStart(TODAY))).toBe(TODAY);
});
