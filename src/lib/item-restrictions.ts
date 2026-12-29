import type { ItemFlags } from "@/lib/types/item";

const RESTRICTIONS = [
  { key: "no_trade", label: "不可交易" },
  { key: "no_store", label: "不可存倉" },
  { key: "no_drop", label: "不可丟棄" },
  { key: "dead_no_drop", label: "死亡不掉落" },
] as const;

/** 道具的交易、存倉、丟棄限制，沒有限制為空陣列。 */
export function itemRestrictions(item: ItemFlags): string[] {
  return RESTRICTIONS.filter((r) => item[r.key]).map((r) => r.label);
}
