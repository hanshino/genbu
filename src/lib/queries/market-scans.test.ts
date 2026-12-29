import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { REFERENCE_WINDOW_DAYS } from "@/lib/market-price";
import { getUserDb } from "@/lib/user-db";
import { ingestScan, type ScanInput } from "./market-scans";

const NOW = 1_800_000_000;
const WINDOW = REFERENCE_WINDOW_DAYS * 86_400;
const OWNER = "0123456789abcdefabcd";
const STALL = { owner: "abcd", name: "甲", sign: "招牌", x: 1, y: 2 };
const cache = globalThis as typeof globalThis & { _userDb?: Database.Database };
let db: Database.Database;

function scan(scanId = 1, started = NOW): ScanInput {
  return {
    scanId,
    server: "fish",
    started,
    ended: started + 1.5,
    items: [
      { owner: OWNER, itemId: 100, count: 2, price: 500, strengthen: 7, data: { stats: { 外功: 2 } } },
    ],
  };
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const count = (table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const scanIds = (table: string) =>
  (db.prepare(`SELECT scan_id AS id FROM ${table} ORDER BY scan_id`).all() as { id: number }[]).map((r) => r.id);

beforeEach(() => {
  vi.stubEnv("GENBU_USER_DB_PATH", ":memory:");
  delete cache._userDb;
  vi.spyOn(Date, "now").mockReturnValue(NOW * 1000);
  db = getUserDb();
});

afterEach(() => {
  db.close();
  delete cache._userDb;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ingestScan", () => {
  it("寫入掃描、過濾零價與上限價，僅儲存攤主雜湊與 JSON", () => {
    const input = scan(1, NOW - 0.25);
    const item = input.items[0];
    input.items.push(
      { ...item, itemId: 101, price: 99_999_998, data: null },
      { ...item, price: 0 },
      { ...item, price: 99_999_999 },
      { ...item, price: 100_000_000 },
    );
    expect(ingestScan(input)).toEqual({ scanId: 1, inserted: 2, duplicate: false });
    expect(db.prepare("SELECT * FROM market_scans").get()).toEqual({
      scan_id: 1,
      server: "fish",
      started: input.started,
      ended: input.ended,
      item_count: 2,
      received_at: NOW,
      stage: null, // 舊格式沒有 stage / stalls
    });
    const listings = db.prepare("SELECT * FROM market_listings ORDER BY item_id").all();
    const common = { scan_id: 1, owner_hash: hash(OWNER), count: 2, strengthen: 7 };
    expect(listings).toEqual([
      { ...common, item_id: 100, price: 500, data: JSON.stringify(item.data) },
      { ...common, item_id: 101, price: 99_999_998, data: null },
    ]);
    expect(JSON.stringify(listings)).not.toContain(OWNER);
    expect(count("market_stalls")).toBe(0);
  });

  it("重複 scanId 不覆寫、不新增（含攤位），也不執行保留期限刪除", () => {
    ingestScan(scan());
    const changes = db.prepare("SELECT total_changes() AS n").get();
    vi.mocked(Date.now).mockReturnValue((NOW + WINDOW + 1) * 1000);
    const again = { ...scan(), server: "flower", items: [], stage: 173, stalls: [STALL] };
    expect(ingestScan(again as ScanInput)).toEqual({ scanId: 1, inserted: 0, duplicate: true });
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(changes);
    expect(count("market_listings")).toBe(1);
  });

  it("刪除超過保留期限的掃描、商品與攤位，剛好在邊界的不刪", () => {
    vi.mocked(Date.now).mockReturnValue((NOW - WINDOW - 1) * 1000);
    ingestScan({ ...scan(1, NOW - WINDOW - 1), server: "flower", stalls: [STALL] });
    vi.mocked(Date.now).mockReturnValue(NOW * 1000);
    ingestScan({ ...scan(2, NOW - WINDOW), stalls: [STALL] });
    ingestScan({ ...scan(3), ended: null, stalls: [STALL] });
    for (const table of ["market_scans", "market_listings", "market_stalls"]) {
      expect(scanIds(table), table).toEqual([2, 3]);
    }
  });

  it("空掃描或全數過濾仍記錄 item_count = 0", () => {
    const input = scan(2);
    input.items[0].price = 0;
    for (const empty of [{ ...scan(), items: [] }, input]) {
      expect(ingestScan(empty)).toMatchObject({ inserted: 0, duplicate: false });
    }
    expect(db.prepare("SELECT item_count AS n FROM market_scans").all()).toEqual([{ n: 0 }, { n: 0 }]);
  });

  it("寫入 stage 與攤位：招牌 trim、名稱與座標可為 null、重複 owner 不讓整筆失敗", () => {
    const input: ScanInput = {
      ...scan(),
      stage: 173,
      stalls: [
        { owner: OWNER, name: "某攤主", sign: "  缺錢 便宜賣\uFFFD \n", x: 30, y: 38 },
        { owner: "ffff", name: null, sign: "", x: null, y: null },
        { ...STALL, owner: OWNER, name: "重複" },
      ],
    };
    expect(ingestScan(input)).toEqual({ scanId: 1, inserted: 1, duplicate: false });
    expect(db.prepare("SELECT stage FROM market_scans").get()).toEqual({ stage: 173 });
    // 雜湊和商品的攤主相同，用 (scan_id, owner_hash) 就能把商品對回攤位。
    expect(db.prepare("SELECT * FROM market_stalls ORDER BY name IS NULL").all()).toEqual([
      { scan_id: 1, owner_hash: hash(OWNER), name: "某攤主", sign: "缺錢 便宜賣\uFFFD", x: 30, y: 38 },
      { scan_id: 1, owner_hash: hash("ffff"), name: null, sign: "", x: null, y: null },
    ]);
  });

  it("任一商品寫入失敗時整筆掃描 rollback", () => {
    db.exec(`CREATE TRIGGER fail_listing BEFORE INSERT ON market_listings
      WHEN NEW.item_id = 101 BEGIN SELECT RAISE(ABORT, 'test failure'); END`);
    const input = scan();
    input.items.push({ ...input.items[0], itemId: 101 });
    expect(() => ingestScan(input)).toThrow("test failure");
    expect(count("market_scans")).toBe(0);
    expect(count("market_listings")).toBe(0);
  });
});
