import type Database from "better-sqlite3";
import { MAX_ALERTS, isModified, matchesRule, type AlertContext } from "@/lib/price-alert";
import type { MarketListing, MarketScan } from "@/lib/market-listings";
import { REFERENCE_WINDOW_DAYS } from "@/lib/market-price";
import { getUserDb } from "@/lib/user-db";
import { sellerHash } from "./market-daily";
import { getItemListings, getLatestScans, getScanListings } from "./market-listings";
import type { ServerId } from "./market-prices";

export type PriceAlert = {
  server: ServerId;
  itemId: number;
  /** 銀兩；這個價以下就通知 */
  price: number;
  includeModified: boolean;
  /** 上次推播的時間（Unix 秒） */
  notifiedAt: number | null;
};

type AlertRow = {
  sub: string;
  server: ServerId;
  item_id: number;
  price: number;
  include_modified: number;
  notified_at: number | null;
};

const toAlert = (row: AlertRow): PriceAlert => ({
  server: row.server,
  itemId: row.item_id,
  price: row.price,
  includeModified: row.include_modified === 1,
  notifiedAt: row.notified_at,
});

export function getAlerts(sub: string): PriceAlert[] {
  const rows = getUserDb()
    .prepare("SELECT * FROM price_alerts WHERE sub = ? ORDER BY created_at, item_id")
    .all(sub) as AlertRow[];
  return rows.map(toAlert);
}

/** 道具頁要的狀態；沒登入也給，玩家可以先填價格再登入。 */
export function getAlertContext(sub: string | null, itemId: number): AlertContext {
  const alerts = sub ? getAlerts(sub) : [];
  return {
    loggedIn: sub !== null,
    full: alerts.length >= MAX_ALERTS,
    quotaUp: isQuotaUp(),
    alerts: Object.fromEntries(
      alerts
        .filter((a) => a.itemId === itemId)
        .map((a) => [a.server, { price: a.price, includeModified: a.includeModified }]),
    ),
  };
}

export type AlertStatus = PriceAlert & {
  /** 現在符合的攤數 */
  stalls: number;
  /** 可比對的掛單裡最便宜的；沒人賣是 null */
  low: number | null;
};

/** 「到價通知」頁：目前符合的排前面，其餘照設定順序。 */
export function getAlertStatuses(sub: string): AlertStatus[] {
  return getAlerts(sub)
    .map((alert) => {
      const listings =
        getItemListings(alert.itemId).find((d) => d.scan.server === alert.server)?.listings ?? [];
      const comparable = listings.find((l) => alert.includeModified || !isModified(l));
      return { ...alert, stalls: matches(alert, listings).size, low: comparable?.price ?? null };
    })
    .sort((a, b) => Number(b.stalls > 0) - Number(a.stalls > 0));
}

export function isPaused(sub: string): boolean {
  const row = getUserDb().prepare("SELECT alerts_paused FROM users WHERE sub = ?").get(sub) as
    { alerts_paused: number | null } | undefined;
  return row?.alerts_paused === 1;
}

/** 攤主重登後 owner_hash 會換，所以用角色名認人；探子沒讀到名字時才退回 owner_hash。 */
function sellerKey(l: MarketListing): string {
  return l.name == null ? `owner:${l.ownerHash}` : sellerHash(l.name);
}

/** 符合條件的掛單，同一攤主只留最便宜的一筆。listings 要由便宜到貴。 */
function matches(alert: PriceAlert, listings: readonly MarketListing[]) {
  const bySeller = new Map<string, MarketListing>();
  for (const l of listings) {
    if (!matchesRule(alert, { price: l.price, modified: isModified(l) })) continue;
    const key = sellerKey(l);
    if (!bySeller.has(key)) bySeller.set(key, l);
  }
  return bySeller;
}

const MARK_SEEN = `INSERT INTO price_alert_seen (sub, server, item_id, seller, price, seen_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (sub, server, item_id, seller)
  DO UPDATE SET price = MIN(price, excluded.price), seen_at = excluded.seen_at`;

/** 設定當下就在架上的，玩家在頁面上看得到，不再推播。 */
function markCurrent(db: Database.Database, sub: string, alert: PriceAlert, now: number): void {
  const current = getItemListings(alert.itemId).find((d) => d.scan.server === alert.server);
  if (!current) return;
  const mark = db.prepare(MARK_SEEN);
  for (const [seller, l] of matches(alert, current.listings)) {
    mark.run(sub, alert.server, alert.itemId, seller, l.price, now);
  }
}

/** 新增或修改；滿 20 件時回 false。 */
export function saveAlert(
  sub: string,
  input: Omit<PriceAlert, "notifiedAt">,
  now: number = Math.floor(Date.now() / 1000),
): boolean {
  const db = getUserDb();
  return db
    .transaction(() => {
      const { server, itemId, price, includeModified } = input;
      const others = db
        .prepare(
          `SELECT COUNT(*) AS n FROM price_alerts
           WHERE sub = ? AND NOT (server = ? AND item_id = ?)`,
        )
        .get(sub, server, itemId) as { n: number };
      if (others.n >= MAX_ALERTS) return false;
      db.prepare(
        `INSERT INTO price_alerts (sub, server, item_id, price, include_modified, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (sub, server, item_id)
         DO UPDATE SET price = excluded.price, include_modified = excluded.include_modified`,
      ).run(sub, server, itemId, price, includeModified ? 1 : 0, now);
      markCurrent(db, sub, { ...input, notifiedAt: null }, now);
      return true;
    })
    .immediate();
}

export function deleteAlert(sub: string, server: ServerId, itemId: number): void {
  const db = getUserDb();
  db.transaction(() => {
    for (const table of ["price_alerts", "price_alert_seen"]) {
      db.prepare(`DELETE FROM ${table} WHERE sub = ? AND server = ? AND item_id = ?`).run(
        sub,
        server,
        itemId,
      );
    }
  }).immediate();
}

/** 恢復時把暫停期間上架的當成看過，不一次補推一大串。 */
export function setPaused(
  sub: string,
  paused: boolean,
  now: number = Math.floor(Date.now() / 1000),
): void {
  const db = getUserDb();
  db.transaction(() => {
    db.prepare("UPDATE users SET alerts_paused = ? WHERE sub = ?").run(paused ? 1 : 0, sub);
    if (!paused) for (const alert of getAlerts(sub)) markCurrent(db, sub, alert, now);
  }).immediate();
}

/** 一件道具的新符合掛單；listings 由便宜到貴，至少一筆。 */
export type AlertHit = { alert: PriceAlert; listings: MarketListing[] };

/** 某次掃描裡每位玩家還沒通知過的掛單。不是該伺服器最新的掃描就不比對。 */
export function findNewHits(scan: MarketScan): Map<string, AlertHit[]> {
  const out = new Map<string, AlertHit[]>();
  if (!getLatestScans().some((s) => s.scanId === scan.scanId)) return out;
  const db = getUserDb();
  const rows = db
    .prepare(
      `SELECT a.* FROM price_alerts a JOIN users u ON u.sub = a.sub
       WHERE a.server = ? AND COALESCE(u.alerts_paused, 0) = 0`,
    )
    .all(scan.server) as AlertRow[];
  if (rows.length === 0) return out;

  const byItem = Map.groupBy(getScanListings(scan.scanId), (l) => l.itemId);
  const seen = db.prepare(
    "SELECT price FROM price_alert_seen WHERE sub = ? AND server = ? AND item_id = ? AND seller = ?",
  );
  for (const row of rows) {
    const alert = toAlert(row);
    const listings = [...matches(alert, byItem.get(row.item_id) ?? [])]
      .filter(([seller, l]) => {
        const before = seen.get(row.sub, row.server, row.item_id, seller) as
          { price: number } | undefined;
        return !before || l.price < before.price;
      })
      .map(([, l]) => l);
    if (listings.length === 0) continue;
    const hits = out.get(row.sub);
    if (hits) hits.push({ alert, listings });
    else out.set(row.sub, [{ alert, listings }]);
  }
  return out;
}

/** 先記成已通知再送；回傳的函式在確定沒送出時還原。 */
export function claimHits(sub: string, hits: readonly AlertHit[], now: number): () => void {
  const db = getUserDb();
  const where = "WHERE sub = ? AND server = ? AND item_id = ?";
  const undo: (() => void)[] = [];
  db.transaction(() => {
    const mark = db.prepare(MARK_SEEN);
    for (const { alert, listings } of hits) {
      const key = [sub, alert.server, alert.itemId] as const;
      for (const l of listings) {
        const seller = sellerKey(l);
        const before = db
          .prepare(`SELECT price, seen_at FROM price_alert_seen ${where} AND seller = ?`)
          .get(...key, seller) as { price: number; seen_at: number } | undefined;
        mark.run(...key, seller, l.price, now);
        undo.push(() => {
          if (before) {
            db.prepare(
              `UPDATE price_alert_seen SET price = ?, seen_at = ? ${where} AND seller = ?`,
            ).run(before.price, before.seen_at, ...key, seller);
          } else {
            db.prepare(`DELETE FROM price_alert_seen ${where} AND seller = ?`).run(...key, seller);
          }
        });
      }
      db.prepare(`UPDATE price_alerts SET notified_at = ? ${where}`).run(now, ...key);
      undo.push(() =>
        db
          .prepare(`UPDATE price_alerts SET notified_at = ? ${where}`)
          .run(alert.notifiedAt, ...key),
      );
    }
  }).immediate();
  return () => db.transaction(() => undo.forEach((step) => step())).immediate();
}

/** 還在架上的延長紀錄，消失超過 30 天的清掉（同攤主之後再賣算新的一筆）。 */
export function refreshSeen(scan: MarketScan, now: number): void {
  const db = getUserDb();
  const present = new Set(getScanListings(scan.scanId).map((l) => `${l.itemId}|${sellerKey(l)}`));
  db.transaction(() => {
    const rows = db
      .prepare("SELECT DISTINCT item_id, seller FROM price_alert_seen WHERE server = ?")
      .all(scan.server) as { item_id: number; seller: string }[];
    const touch = db.prepare(
      "UPDATE price_alert_seen SET seen_at = ? WHERE server = ? AND item_id = ? AND seller = ?",
    );
    for (const row of rows) {
      if (present.has(`${row.item_id}|${row.seller}`)) {
        touch.run(now, scan.server, row.item_id, row.seller);
      }
    }
    db.prepare("DELETE FROM price_alert_seen WHERE seen_at < ?").run(
      now - REFERENCE_WINDOW_DAYS * 86_400,
    );
  }).immediate();
}

// ── 每月則數 ──────────────────────────────────────────────

/** 免費方案每月 200 則。LINE 回報的用量是約略值，留一點餘裕不送滿。 */
export const MONTHLY_LIMIT = 195;

/** LINE 的額度以日本時間（GMT+9）的月份計。 */
export function quotaMonth(now: number): string {
  return new Date((now + 9 * 3600) * 1000).toISOString().slice(0, 7);
}

export function usedThisMonth(now: number): number {
  const row = getUserDb()
    .prepare("SELECT used FROM line_usage WHERE month = ?")
    .get(quotaMonth(now)) as { used: number } | undefined;
  return row?.used ?? 0;
}

export function isQuotaUp(now: number = Math.floor(Date.now() / 1000)): boolean {
  return usedThisMonth(now) >= MONTHLY_LIMIT;
}

/** 自己數的和 LINE 回報的取大的。 */
export function raiseUsage(used: number, now: number): void {
  getUserDb()
    .prepare(
      `INSERT INTO line_usage (month, used) VALUES (?, ?)
       ON CONFLICT (month) DO UPDATE SET used = MAX(used, excluded.used)`,
    )
    .run(quotaMonth(now), used);
}
