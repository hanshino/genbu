import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { SHOWCASE_PRICE } from "@/lib/market-listings";
import { REFERENCE_WINDOW_DAYS } from "@/lib/market-price";
import {
  DAY_SECONDS,
  TREND_MIN_DAYS,
  TREND_MIN_SELLERS,
  TREND_WINDOW_DAYS,
  dayNumber,
  dayStart,
  medianLow,
  type TrendDay,
} from "@/lib/market-trend";
import { getUserDb } from "@/lib/user-db";
import type { ServerId } from "./market-prices";

// 市集每日彙總：原始掛單只留 30 天，走勢圖讀這裡，永久保留。
// 賣家只用來判定「至少 3 個不同賣家」，存攤主名稱的雜湊；owner key 重登就換，不能拿來數人。

const SELLER_RETENTION_DAYS = 90;

export function sellerHash(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 16);
}

/**
 * 以 day 為止最近 14 個有掃描的日子裡，賣過 10 天且至少 3 個賣家的道具記為達標。
 * 達標一次就永久保留走勢，之後斷貨也不會消失。
 */
function markQualified(db: Database.Database, server: ServerId, day: number): void {
  db.prepare(
    `INSERT OR IGNORE INTO market_trend_items (server, item_id, day)
     WITH win AS (
       SELECT MIN(day) AS since FROM (
         SELECT day FROM market_days WHERE server = @server AND day <= @day
         ORDER BY day DESC LIMIT ${TREND_WINDOW_DAYS})
     )
     SELECT @server, d.item_id, @day
     FROM market_daily d, win
     WHERE d.server = @server AND d.day BETWEEN win.since AND @day
     GROUP BY d.item_id
     HAVING COUNT(*) >= ${TREND_MIN_DAYS}
        AND (SELECT COUNT(DISTINCT s.seller) FROM market_daily_sellers s
             WHERE s.server = @server AND s.item_id = d.item_id
               AND s.day BETWEEN (SELECT since FROM win) AND @day) >= ${TREND_MIN_SELLERS}`,
  ).run({ server, day });
}

/**
 * 用原始掛單重算某一天。呼叫端要在同一個 transaction 裡、刪過期資料之前呼叫。
 * 超過保留期限的那天原始資料不齊，重算會蓋掉正確的彙總，直接略過。
 */
export function rebuildDay(
  db: Database.Database,
  server: ServerId,
  started: number,
  now: number,
): void {
  const day = dayNumber(started);
  if (dayStart(day) < now - REFERENCE_WINDOW_DAYS * DAY_SECONDS) return;

  const rows = db
    .prepare(
      `SELECT l.scan_id, l.item_id, MIN(l.price) AS low, COUNT(DISTINCT l.owner_hash) AS stalls
       FROM market_scans s JOIN market_listings l ON l.scan_id = s.scan_id
       WHERE s.server = ? AND s.started >= ? AND s.started < ?
         AND l.price < ${SHOWCASE_PRICE} AND l.strengthen = 0
         AND NOT EXISTS (SELECT 1 FROM json_each(l.data, '$.stones') WHERE value > 0)
       GROUP BY l.scan_id, l.item_id`,
    )
    .all(server, dayStart(day), dayStart(day + 1)) as {
    item_id: number;
    low: number;
    stalls: number;
  }[];
  const byItem = new Map<number, { lows: number[]; stalls: number[] }>();
  for (const row of rows) {
    const entry = byItem.get(row.item_id) ?? { lows: [], stalls: [] };
    entry.lows.push(row.low);
    entry.stalls.push(row.stalls);
    byItem.set(row.item_id, entry);
  }

  db.prepare("INSERT OR IGNORE INTO market_days (server, day) VALUES (?, ?)").run(server, day);
  const save = db.prepare(
    `INSERT OR REPLACE INTO market_daily (server, item_id, day, price, low, high, stalls)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const [itemId, { lows, stalls }] of byItem) {
    save.run(
      server,
      itemId,
      day,
      medianLow(lows),
      Math.min(...lows),
      Math.max(...lows),
      medianLow(stalls),
    );
  }
}

/** 記下這次掃描裡每件道具的賣家（條件和 rebuildDay 一致）。沒讀到名稱的攤不算人頭。 */
export function recordSellers(
  db: Database.Database,
  scanId: number,
  server: ServerId,
  started: number,
): void {
  const rows = db
    .prepare(
      `SELECT DISTINCT l.item_id, st.name
       FROM market_listings l
       JOIN market_stalls st ON st.scan_id = l.scan_id AND st.owner_hash = l.owner_hash
       WHERE l.scan_id = ? AND st.name IS NOT NULL
         AND l.price < ${SHOWCASE_PRICE} AND l.strengthen = 0
         AND NOT EXISTS (SELECT 1 FROM json_each(l.data, '$.stones') WHERE value > 0)`,
    )
    .all(scanId) as { item_id: number; name: string }[];
  const save = db.prepare(
    "INSERT OR IGNORE INTO market_daily_sellers (server, item_id, day, seller) VALUES (?, ?, ?, ?)",
  );
  for (const row of rows) save.run(server, row.item_id, dayNumber(started), sellerHash(row.name));
}

/** 匯入一次掃描之後更新彙總。 */
export function updateDaily(
  db: Database.Database,
  scan: { scanId: number; server: ServerId; started: number },
  now: number,
): void {
  rebuildDay(db, scan.server, scan.started, now);
  recordSellers(db, scan.scanId, scan.server, scan.started);
  markQualified(db, scan.server, dayNumber(scan.started));
  db.prepare("DELETE FROM market_daily_sellers WHERE day < ?").run(
    dayNumber(now) - SELLER_RETENTION_DAYS,
  );
}

export type DailyInput = {
  server: ServerId;
  day: number;
  items: {
    itemId: number;
    price: number;
    low: number;
    high: number;
    stalls: number;
    sellers: string[];
  }[];
};

export function parseDailyInput(body: unknown): DailyInput {
  const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isInt = (v: unknown, min: number): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= min;

  if (!isObject(body)) throw new Error("請提供每日彙總物件。");
  if (body.server !== "fish" && body.server !== "flower") throw new Error("伺服器無效。");
  if (!isInt(body.day, 1)) throw new Error("日期無效。");
  if (!Array.isArray(body.items) || body.items.length > 20_000) {
    throw new Error("道具須為陣列，且最多 20000 筆。");
  }
  for (const [index, item] of body.items.entries()) {
    const ok =
      isObject(item) &&
      isInt(item.itemId, 1) &&
      isInt(item.low, 1) &&
      isInt(item.price, item.low) &&
      isInt(item.high, item.price) &&
      item.high < SHOWCASE_PRICE &&
      isInt(item.stalls, 1) &&
      Array.isArray(item.sellers) &&
      item.sellers.length <= 5_000 &&
      item.sellers.every((s) => typeof s === "string" && /^[0-9a-f]{16}$/.test(s));
    if (!ok) throw new Error(`第 ${index + 1} 筆道具格式無效。`);
  }
  return body as DailyInput;
}

/**
 * 補一整天的舊彙總（scripts/market-daily-backfill.py）。只補沒有的日子，今天不收：
 * 已經有資料的日子由 rebuildDay 負責，這裡不覆寫。
 */
export function importDaily(input: DailyInput): {
  day: number;
  inserted: number;
  skipped: boolean;
} {
  const db = getUserDb();
  return db
    .transaction(() => {
      const { server, day } = input;
      const exists = db
        .prepare("SELECT 1 FROM market_days WHERE server = ? AND day = ?")
        .get(server, day);
      if (exists || day >= dayNumber(Date.now() / 1000)) return { day, inserted: 0, skipped: true };

      db.prepare("INSERT INTO market_days (server, day) VALUES (?, ?)").run(server, day);
      const save = db.prepare(
        `INSERT INTO market_daily (server, item_id, day, price, low, high, stalls)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      const saveSeller = db.prepare(
        `INSERT OR IGNORE INTO market_daily_sellers (server, item_id, day, seller)
         VALUES (?, ?, ?, ?)`,
      );
      for (const i of input.items) {
        save.run(server, i.itemId, day, i.price, i.low, i.high, i.stalls);
        for (const seller of i.sellers) saveSeller.run(server, i.itemId, day, seller);
      }
      // 補進來的日子會影響它之後 14 個有掃描的日子，那些窗口也要重新判定。
      const ends = db
        .prepare(
          `SELECT day FROM market_days WHERE server = ? AND day >= ? ORDER BY day LIMIT ${TREND_WINDOW_DAYS}`,
        )
        .all(server, day) as { day: number }[];
      for (const end of ends) markQualified(db, server, end.day);
      return { day, inserted: input.items.length, skipped: false };
    })
    .immediate();
}

type DailyRow = TrendDay & { item_id: number };

export type ItemTrend = {
  days: TrendDay[];
  /** 最近 14 個有掃描的日子裡，不同賣家的人數 */
  sellers: number;
};

/** 道具頁的走勢；沒達標過的回 null，整塊不顯示。 */
export function getItemTrend(server: ServerId, itemId: number): ItemTrend | null {
  const db = getUserDb();
  const qualified = db
    .prepare("SELECT 1 FROM market_trend_items WHERE server = ? AND item_id = ?")
    .get(server, itemId);
  if (!qualified) return null;
  const days = db
    .prepare(
      `SELECT day, price, low, high, stalls FROM market_daily
       WHERE server = ? AND item_id = ? ORDER BY day`,
    )
    .all(server, itemId) as TrendDay[];
  const { n } = db
    .prepare(
      `SELECT COUNT(DISTINCT seller) AS n FROM market_daily_sellers
       WHERE server = @server AND item_id = @itemId AND day >= (
         SELECT MIN(day) FROM (SELECT day FROM market_days WHERE server = @server
                               ORDER BY day DESC LIMIT ${TREND_WINDOW_DAYS}))`,
    )
    .get({ server, itemId }) as { n: number };
  return days.length > 0 ? { days, sellers: n } : null;
}

/** 市集列表的小走勢線：只拿達標過的道具、since 當天起的資料。 */
export function getRecentTrends(
  server: ServerId,
  itemIds: readonly number[],
  since: number,
): Map<number, TrendDay[]> {
  const map = new Map<number, TrendDay[]>();
  if (itemIds.length === 0) return map;
  const rows = getUserDb()
    .prepare(
      `SELECT d.item_id, d.day, d.price, d.low, d.high, d.stalls
       FROM market_daily d
       JOIN market_trend_items t ON t.server = d.server AND t.item_id = d.item_id
       WHERE d.server = ? AND d.day >= ? AND d.item_id IN (${itemIds.map(() => "?").join(",")})
       ORDER BY d.item_id, d.day`,
    )
    .all(server, since, ...itemIds) as DailyRow[];
  for (const { item_id, ...day } of rows) {
    const list = map.get(item_id);
    if (list) list.push(day);
    else map.set(item_id, [day]);
  }
  return map;
}
