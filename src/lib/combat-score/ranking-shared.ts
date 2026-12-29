/** 排行頁戰鬥評分的常數與型別（不碰資料庫，用戶端可以 import）。計算在 ./ranking.ts。 */
import type { Attributes } from "./model";

/** 角色等級旋鈕：60–200，每 10 級一檔。 */
export const COMBAT_LEVELS = Array.from({ length: 15 }, (_, i) => 60 + i * 10);
export const DEFAULT_COMBAT_LEVEL = 200;

/** 可排行的部位（SlotSpec.key）與顯示名稱。 */
export const COMBAT_SLOTS = [
  { key: "horse", label: "座騎" },
  { key: "wing", label: "背飾" },
  { key: "ornament1", label: "左飾" },
  { key: "ornament2", label: "中飾" },
  { key: "ornament3", label: "右飾" },
] as const;
export type CombatSlotKey = (typeof COMBAT_SLOTS)[number]["key"];

/** 參考裝備的部位顯示名稱。 */
export const GEAR_SLOT_LABELS: Record<string, string> = {
  weapon: "武器",
  shield: "盾",
  ammo: "暗器",
  cap: "頭",
  body: "身",
  foot: "腳",
  horse: "座騎",
  wing: "背飾",
  ornament1: "左飾",
  ornament2: "中飾",
  ornament3: "右飾",
};

/** 一格裝備最好的那件比空著，每下傷害提升不到這個比例，就當這格不影響傷害（建議配置標「自選」）。 */
export const LOW_IMPACT_GAIN = 0.01;

/** 面板裡排行說明會用到的數值。 */
export interface PanelSummary {
  atk: number;
  matk: number;
  hit: number;
  crit: number;
  hpMax: number;
  attrs: Attributes;
}

export interface CombatEntry {
  id: number;
  name: string;
  level: number;
  /** 每下期望傷害提升，佔參考傷害的比例。 */
  gain: number;
  /** 穿上這件時的每下期望傷害。 */
  damage: number;
  skill: string | null;
  panel: PanelSummary;
  /** 固定值 + 隨機屬性期望值。 */
  stats: Readonly<Partial<Record<string, number>>>;
}

export interface CombatRanking {
  buildId: string;
  level: number;
  slotKey: CombatSlotKey;
  target: { minLevel: number; maxLevel: number; extraDef: number; magicDef: number; baseDodge: number };
  reference: {
    skill: string | null;
    /** 普攻流算進去的影分身（「幻影分身 Lv10」）；沒有為 null。 */
    shadow: string | null;
    /** 這個等級的配點。 */
    alloc: Attributes;
    damage: number;
    panel: PanelSummary;
    /** 打代表怪需要的面板命中（技能是 命中 × func_hit_p1 % ≥ 閃躲）。 */
    hitNeed: number;
    /**
     * 參考配置每一格。lowImpact：這格換哪一件（含空著），每下傷害最多差不到 LOW_IMPACT_GAIN，
     * 參考配置在這格挑的那件只是剛好排到，不值得照著買。
     */
    gear: { slot: string; label: string; id: number; name: string; level: number; lowImpact: boolean }[];
  };
  /** 這個部位的參考裝備（基準線）。 */
  referenceItemId: number | null;
  /** 這個部位空著時。 */
  empty: { damage: number; panel: PanelSummary };
  /** 依提升高到低（同分等級高的先）；含 0 分的，由頁面決定要不要列。 */
  entries: CombatEntry[];
}
