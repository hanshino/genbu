import type { Item } from "@/lib/types/item";

// Columns required by ranking/compare UI: identity + level + all numeric
// attributes used in scoring/display. Excludes picture/icon/summary/note/
// durability/value to reduce payload size.
// 放在這個不碰資料庫的模組，client 端解包時也拿得到欄位清單。
export const RANKING_ITEM_COLUMNS = [
  "id",
  "name",
  "type",
  "equip_slot",
  "level",
  "weight",
  "hp",
  "mp",
  "str",
  "pow",
  "vit",
  "dex",
  "agi",
  "wis",
  "atk",
  "matk",
  "def",
  "mdef",
  "dodge",
  "uncanny_dodge",
  "critical",
  "hit",
  "speed",
  "fire",
  "water",
  "thunder",
  "tree",
  "freeze",
  "min_damage",
  "max_damage",
  "min_pdamage",
  "max_pdamage",
] as const;

export type RankingItem = Pick<Item, (typeof RANKING_ITEM_COLUMNS)[number]>;

/**
 * 送到前端的精簡形狀：值為 0 的欄位省略（裝備大多只有幾項數值，其餘全是 0）。
 * 座騎池約 650 件，省掉 0 值後序列化大小約剩一半。
 */
export type PackedRankingItem = Partial<RankingItem> & Pick<RankingItem, "id">;

export function packRankingItems(items: readonly RankingItem[]): PackedRankingItem[] {
  return items.map((item) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(item)) {
      if (v !== 0 || k === "id") out[k] = v;
    }
    return out as PackedRankingItem;
  });
}

/** packRankingItems 的反向：省略的欄位補回 0，得到完整的 RankingItem。 */
export function unpackRankingItems(packed: readonly PackedRankingItem[]): RankingItem[] {
  return packed.map((p) => {
    const out: Record<string, unknown> = {};
    for (const col of RANKING_ITEM_COLUMNS) out[col] = col in p ? p[col] : 0;
    return out as RankingItem;
  });
}
