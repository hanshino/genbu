import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";
import { getUserDb } from "@/lib/user-db";
import {
  getItemListings,
  getLatestScans,
  getScanListings,
  getStallListings,
  getStoneInfo,
} from "./market-listings";

const cache = globalThis as typeof globalThis & { _userDb?: Database.Database };
const SHOWCASE = 99_990_000; // 這個價格以上是展示，不是真的要賣
let db: Database.Database;

function addScan(scanId: number, server: "fish" | "flower", started: number) {
  db.prepare(
    `INSERT INTO market_scans (scan_id, server, stage, started, ended, item_count, received_at)
     VALUES (?, ?, 173, ?, ?, 0, ?)`,
  ).run(scanId, server, started, started + 100, Math.floor(started + 100));
}

function addListing(
  scanId: number,
  owner: string,
  itemId: number,
  price: number,
  data: Record<string, unknown> | null = null,
) {
  db.prepare(
    `INSERT INTO market_listings (scan_id, owner_hash, item_id, price, count, strengthen, data)
     VALUES (?, ?, ?, ?, 1, 0, ?)`,
  ).run(scanId, owner, itemId, price, data === null ? null : JSON.stringify(data));
}

function addStall(scanId: number, owner: string, name: string | null, sign: string) {
  db.prepare(
    "INSERT INTO market_stalls (scan_id, owner_hash, name, sign, x, y) VALUES (?, ?, ?, ?, 1, 1)",
  ).run(scanId, owner, name, sign);
}

beforeEach(() => {
  vi.stubEnv("GENBU_USER_DB_PATH", ":memory:");
  delete cache._userDb;
  db = getUserDb();
});

afterEach(() => {
  db.close();
  delete cache._userDb;
  vi.unstubAllEnvs();
});

it("getLatestScans：每個伺服器只取最新一筆，依 SERVERS 順序", () => {
  expect(getLatestScans()).toEqual([]);
  addScan(1, "flower", 1000);
  addScan(2, "flower", 2000);
  addScan(3, "fish", 1500);
  addListing(1, "a", 100, 500);
  addListing(2, "a", 100, 500);
  expect(getLatestScans()).toEqual([
    { scanId: 3, server: "fish", started: 1500 },
    { scanId: 2, server: "flower", started: 2000 },
  ]);
});

describe("只讀 flower 最新一次掃描", () => {
  beforeEach(() => {
    addScan(1, "flower", 1000);
    addScan(2, "flower", 2000);
  });

  it("攤位用 (scan_id, owner_hash) 對應；舊掃描的掛單與招牌都不混進來", () => {
    addStall(2, "named", "木之精靈", "賣靈木");
    addStall(2, "anon", null, "可密我");
    addStall(1, "orphan", "上一輪的攤主", "舊招牌");
    addListing(1, "named", 100, 1);
    addListing(2, "orphan", 100, 30);
    addListing(2, "anon", 100, 20);
    addListing(2, "named", 100, 10);
    const [only] = getItemListings(100);
    expect(only.scan.scanId).toBe(2);
    expect(only.listings.map((l) => [l.ownerHash, l.price, l.sign, l.name])).toEqual([
      ["named", 10, "賣靈木", "木之精靈"],
      ["anon", 20, "可密我", null],
      ["orphan", 30, null, null],
    ]);
  });

  it("沒人賣這件時回空清單，沒掃描過的伺服器不出現", () => {
    addListing(2, "a", 200, 1);
    expect(getItemListings(100)).toEqual([
      { scan: { scanId: 2, server: "flower", started: 2000 }, listings: [] },
    ]);
  });

  it("三種清單都由便宜到貴、排除展示價；includeShowcase 時才列出", () => {
    addListing(2, "a", 100, SHOWCASE);
    addListing(2, "a", 100, SHOWCASE - 1);
    addListing(2, "a", 100, 20);
    const prices = (rows: { price: number }[]) => rows.map((l) => l.price);
    expect(prices(getItemListings(100)[0].listings)).toEqual([20, SHOWCASE - 1]);
    expect(prices(getScanListings(2))).toEqual([20, SHOWCASE - 1]);
    expect(prices(getStallListings(2, "a"))).toEqual([20, SHOWCASE - 1]);
    expect(prices(getScanListings(2, true))).toEqual([20, SHOWCASE - 1, SHOWCASE]);
    expect(prices(getStallListings(2, "a", true))).toEqual([20, SHOWCASE - 1, SHOWCASE]);
  });

  it("getStallListings 只取這次掃描的這一攤，帶招牌與攤主", () => {
    addStall(2, "a", "木之精靈", "賣靈木");
    addListing(2, "a", 100, 30);
    addListing(2, "b", 101, 5);
    addListing(1, "a", 102, 1);
    addListing(1, "c", 103, 1);
    expect(getStallListings(2, "a")).toMatchObject([
      { itemId: 100, sign: "賣靈木", name: "木之精靈" },
    ]);
    expect(getStallListings(2, "c")).toEqual([]);
  });

  it("解析 data：素質 0 照留、略過空槽、真解只看有無", () => {
    addListing(2, "a", 100, 5, {
      stats: { 重擊: 0, 外功: 2 },
      stones: [11153, 0, 11153],
      binds_left: 2,
      refine_left: 0,
      zhenjie: { m: 1, lines: 2, minus: 3 },
    });
    expect(getItemListings(100)[0].listings).toMatchObject([
      {
        stats: [["重擊", 0], ["外功", 2]],
        stones: [11153, 11153],
        bindsLeft: 2,
        refineLeft: 0,
        zhenjie: true,
      },
    ]);
  });
});

it("getStoneInfo：名稱、各段機率合併後的效果與圖示；沒有加成為 null，查無不列", () => {
  const stones = getStoneInfo([11153, 10803, 5203, 999_999_999]);
  expect(stones.get(11153)).toMatchObject({ name: "極玄學赤魂石", effect: "玄學 +10 至 15" });
  expect(stones.get(11153)?.icon?.url).toBeTruthy();
  expect(stones.get(10803)?.effect).toBe("體力 +110 至 2500"); // 愛宇魂珠分五段機率
  expect(stones.get(5203)?.effect).toBeNull();
  expect(stones.has(999_999_999)).toBe(false);
});
