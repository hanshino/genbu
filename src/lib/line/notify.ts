import { isStale, type MarketScan } from "@/lib/market-listings";
import { getItemsByIds } from "@/lib/queries/items";
import {
  MONTHLY_LIMIT,
  claimHits,
  findNewHits,
  raiseUsage,
  refreshSeen,
  usedThisMonth,
} from "@/lib/queries/price-alerts";
import { alertMessage } from "./alert-message";
import { isFriend, messagingEnabled, monthlyUsage, pushMessage } from "./messaging";

/**
 * 掃描入庫後比對到價通知：每人每次掃描最多一則。
 * 非好友、額度用完時不記成已通知，之後加了好友或下個月恢復時，還在架上的會再通知。
 */
export async function notifyPriceAlerts(scan: MarketScan): Promise<void> {
  if (!messagingEnabled() || isStale(scan.started)) return;
  const now = Math.floor(Date.now() / 1000);
  refreshSeen(scan, now);
  const users = findNewHits(scan);
  if (users.size === 0) return;

  const reported = await monthlyUsage();
  if (reported != null) raiseUsage(reported, now);
  const ids = [...users.values()].flatMap((hits) => hits.map((h) => h.alert.itemId));
  const names = new Map(getItemsByIds([...new Set(ids)]).map((item) => [item.id, item.name]));

  for (const [sub, hits] of users) {
    if (usedThisMonth(now) >= MONTHLY_LIMIT) return;
    // 推給非好友 LINE 也回成功，所以要先查；查不到結果（連線失敗）就等下一輪。
    if ((await isFriend(sub)) !== true) continue;
    const release = claimHits(sub, hits, now);
    const result = await pushMessage(sub, alertMessage(hits, names, scan));
    if (result === "sent" || result === "unknown") {
      raiseUsage(usedThisMonth(now) + 1, now);
      continue;
    }
    release();
    if (result === "quota") {
      raiseUsage(MONTHLY_LIMIT, now);
      return;
    }
  }
}
