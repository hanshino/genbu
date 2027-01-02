import { SHOWCASE_PRICE } from "@/lib/market-listings";
import { SILVER_PER_WAN } from "@/lib/market-price";
import type { ServerId } from "@/lib/queries/market-prices";

/** 到價通知的共用規則：純函式，伺服器比對與畫面提示用同一把尺。 */

export const MAX_ALERTS = 20;

/** 表單單位是萬銀兩；回傳銀兩，不合法回 null。 */
export function parseWan(text: string): number | null {
  const value = text.trim().replaceAll(",", "");
  if (!/^\d+(\.\d{1,4})?$/.test(value)) return null;
  const silver = Math.round(Number(value) * SILVER_PER_WAN);
  return isAlertPrice(silver) ? silver : null;
}

export function isAlertPrice(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) < SHOWCASE_PRICE;
}

/** 銀兩 → 表單與通知用的「萬」數字，不四捨五入掉玩家填的小數。 */
export function wan(silver: number): string {
  return (silver / SILVER_PER_WAN).toLocaleString("zh-TW", { maximumFractionDigits: 4 });
}

/** 強化過或鑲嵌過：一物一價，預設不拿來比對。 */
export function isModified(l: { strengthen: number; stones: readonly number[] }): boolean {
  return l.strengthen > 0 || l.stones.length > 0;
}

export type AlertRule = { price: number; includeModified: boolean };

/** 道具頁由伺服器先查好的狀態。 */
export type AlertContext = {
  loggedIn: boolean;
  /** 已經設滿 20 件 */
  full: boolean;
  quotaUp: boolean;
  alerts: Partial<Record<ServerId, AlertRule>>;
};

export function matchesRule(rule: AlertRule, offer: { price: number; modified: boolean }): boolean {
  return offer.price <= rule.price && (rule.includeModified || !offer.modified);
}
