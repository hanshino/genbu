import { getItemById } from "@/lib/queries/items";
import { isPhase2Type, rankingPoolOf, rankingPoolParams } from "@/lib/constants/item-types";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * 舊的比較頁已經拿掉，比較改在排行頁做（每列圖釘：以這件為基準）。
 * 舊網址 /compare?ids=a,b,c 轉到 a 那個部位的排行，a 當基準；沒有可用的 ids 時照 type 轉到排行。
 */
export function compareRedirectTarget(params: Record<string, string | string[] | undefined>): string {
  const firstId = Number((first(params.ids) ?? "").split(",")[0]);
  if (Number.isInteger(firstId) && firstId > 0) {
    const item = getItemById(firstId);
    const pool = item ? rankingPoolOf(item) : null;
    if (pool) return `/ranking?${rankingPoolParams(pool)}&base=${firstId}&highlight=${firstId}`;
  }
  const type = first(params.type);
  return isPhase2Type(type) ? `/ranking?type=${encodeURIComponent(type)}` : "/ranking";
}
