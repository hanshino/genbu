import type { Item, ItemRand } from "@/lib/types/item";

// A single attribute key → weight mapping. Keys are DB column names
// (e.g., "str", "atk", "dex"). Missing keys are treated as weight 0.
export type Weights = Record<string, number>;

export interface Preset {
  id: string;
  label: string;
  weights: Weights;
  // 配方的特色屬性（流派標籤、「主屬分位」用）。省略時由權重推：最大權重 45% 以上的屬性。
  // 權重尺度跟屬性尺度不同時要明寫，例如血量的體力權重只有 0.07（體力動輒上千），
  // 用權重推會把根骨當成特色。
  identity?: readonly string[];
  // false = 只當排序用的屬性配方，不參與排行榜的「流派」標籤（含通用判定）。
  // 血量 / 閃躲：體力幾乎每件座騎、背飾都有，參與的話 38% 的標籤會變、專精裝被打成通用
  // （使用者 2026-12-05 決定標籤只看流派）。
  inChips?: boolean;
  // Reserved for future: presets may declare which item types they apply to.
  // Phase 2 leaves this undefined (applies to all types).
  applicableTypes?: readonly string[];
}

export interface ScoredItem {
  item: Item;
  baseScore: number; // fixed-attr-only score
  score: number; // baseScore + random expected contribution
  expectedRandom: Record<string, number>; // per-attribute expected value
}

// Item together with its item_rand rows, ready to be scored.
export interface ItemWithRands {
  item: Item;
  rands: ItemRand[];
}
