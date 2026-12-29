/** 戰鬥排行的顯示格式：屬性摘要、面板變化、配點文字。純函式，伺服器與用戶端都能用。 */
import { SECTS } from "@/configs/stat-sim";
import { itemAttributeNames } from "@/lib/constants/i18n";
import { ATTRIBUTE_KEYS, type Attributes } from "@/lib/combat-score/model";
import type { BuildDef } from "@/lib/combat-score/builds";
import type { PanelSummary } from "@/lib/combat-score/ranking-shared";

/** 主要屬性的列出順序：攻擊相關先，體力最後。 */
const STAT_ORDER = ["atk", "matk", "str", "pow", "wis", "agi", "dex", "vit", "critical", "hit", "hp"] as const;

export interface StatPart {
  key: string;
  label: string;
  value: number;
}

/** 配點高的屬性對應的裝備欄位：外功 → 物攻、外功；內力 → 內勁、內力；根骨 → 體力、根骨…（手甲的物攻看技巧）。普攻流另外把重擊排最前。 */
export function statPreferenceFor(build: Pick<BuildDef, "alloc" | "weaponType" | "skills">): string[] {
  const out: string[] = build.skills ? [] : ["critical"];
  const keys = ATTRIBUTE_KEYS.filter((k) => build.alloc[k] > 1).sort((x, y) => build.alloc[y] - build.alloc[x]);
  for (const k of keys) {
    if (k === "str" || (k === "dex" && build.weaponType === "BOW")) out.push("atk");
    if (k === "pow") out.push("matk");
    if (k === "vit") out.push("hp");
    out.push(k);
  }
  return out;
}

/**
 * 一件裝備的主要屬性（固定值 + 隨機期望值，四捨五入後不為 0 的），最多 limit 項。
 * prefer 裡的欄位排前面（流派吃的屬性），其餘照 STAT_ORDER。
 */
export function statSummary(
  stats: Readonly<Partial<Record<string, number>>>,
  prefer: readonly string[] = [],
  limit = 3,
): StatPart[] {
  const out: StatPart[] = [];
  const order = [...new Set([...prefer, ...STAT_ORDER])];
  for (const key of order) {
    const value = Math.round(stats[key] ?? 0);
    if (value !== 0) out.push({ key, label: itemAttributeNames[key] ?? key, value });
    if (out.length >= limit) break;
  }
  return out;
}

export interface PanelChange {
  label: string;
  before: number;
  after: number;
}

const PANEL_FIELDS = [
  ["atk", "物攻"],
  ["matk", "內勁"],
  ["hpMax", "體力上限"],
  ["crit", "重擊"],
  ["hit", "命中"],
] as const;

/** 穿上前後面板有變的項目（取整後比較）。 */
export function panelChanges(before: PanelSummary, after: PanelSummary): PanelChange[] {
  const out: PanelChange[] = [];
  for (const [key, label] of PANEL_FIELDS) {
    const b = Math.floor(before[key]);
    const a = Math.floor(after[key]);
    if (a !== b) out.push({ label, before: b, after: a });
  }
  for (const key of ATTRIBUTE_KEYS) {
    const b = Math.floor(before.attrs[key]);
    const a = Math.floor(after.attrs[key]);
    if (a !== b) out.push({ label: itemAttributeNames[key] ?? key, before: b, after: a });
  }
  return out;
}

/** 配點：「外功 160 · 技巧 40」（沒配的不列：每項起始就是 1，高的先）。 */
export function allocText(alloc: Attributes): string {
  return ATTRIBUTE_KEYS.filter((k) => alloc[k] > 1)
    .sort((x, y) => alloc[y] - alloc[x])
    .map((k) => `${itemAttributeNames[k]} ${alloc[k]}`)
    .join(" · ");
}

/** 流派的門派名：不分門派的技能流派顯示「不分門派」。 */
export function sectLabel(build: Pick<BuildDef, "sect" | "anySect">): string {
  return build.anySect ? "不分門派" : SECTS[build.sect].name;
}

/** 比例 → 「+16.3%」；0 顯示「0%」。 */
export function gainText(gain: number): string {
  const v = Math.round(gain * 1000) / 10;
  return v === 0 ? "0%" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}

export const fmt = (n: number) => Math.floor(n).toLocaleString("zh-TW");
