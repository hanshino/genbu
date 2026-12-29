import type { Magic } from "@/lib/types/magic";

export interface SkillStat {
  key: string;
  label: string;
  text: string;
  /** 數值後面的小字單位。 */
  unit?: string;
}

/**
 * func_dmg 是傷害算法的代號（不是數值），倍率在 p1（%）。
 * 這些代號的 p1 都跟技能說明寫的「N 倍」對得上；11（治療）與其他代號不顯示倍率。
 */
const MULTIPLIER_KINDS = new Set([3, 4, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17, 18, 19, 48, 50, 51]);
/** p3 是連擊段數。 */
const MULTI_HIT_KINDS = new Set([7, 48]);
/** p4% 機率打出 p1，否則 p2。 */
const CHANCE_KIND = 8;
/** 以施放時消耗的體力計算，不是攻擊力。 */
const HP_SPENT_KIND = 18;

const times = (percent: number) => `${percent / 100} 倍`;

export function skillDamageText(m: Magic): string | null {
  if (m.func_dmg == null || !MULTIPLIER_KINDS.has(m.func_dmg) || !m.func_dmg_p1) return null;
  const main = times(m.func_dmg_p1);
  if (MULTI_HIT_KINDS.has(m.func_dmg) && m.func_dmg_p3) return `${main} × ${m.func_dmg_p3} 段`;
  if (m.func_dmg === CHANCE_KIND && m.func_dmg_p2 && m.func_dmg_p4 && m.func_dmg_p4 < 100) {
    return `${m.func_dmg_p4}% ${main}，否則 ${times(m.func_dmg_p2)}`;
  }
  if (m.func_dmg === HP_SPENT_KIND) return `消耗體力的 ${main}`;
  return main;
}

/** hit_range 是矩形 `0,x1,y1,x2,y2`（以目標為中心的格子偏移）→「3×3 格」。 */
export function hitRangeText(raw: string | null): string | null {
  if (!raw) return null;
  const [shape, x1, y1, x2, y2] = raw.split(",").map(Number);
  if (shape !== 0 || ![x1, y1, x2, y2].every(Number.isInteger)) return null;
  return `${x2 - x1 + 1}×${y2 - y1 + 1} 格`;
}

/** spend_flag = 1 時，真氣與體力消耗是上限的百分比。 */
export function spendText(value: number | null, spendFlag: number | null): string | null {
  if (!value) return null;
  return spendFlag === 1 ? `上限的 ${value}%` : value.toLocaleString();
}

/** 技能某一等級要顯示的數值；沒有值的項目不列。 */
export function skillStats(m: Magic): SkillStat[] {
  const num = (v: number | null) => (v ? v.toLocaleString() : null);
  const rows: { key: string; label: string; text: string | null; unit?: string }[] = [
    { key: "damage", label: "傷害倍率", text: skillDamageText(m) },
    { key: "spend_mp", label: "真氣消耗", text: spendText(m.spend_mp, m.spend_flag) },
    { key: "spend_hp", label: "體力消耗", text: spendText(m.spend_hp, m.spend_flag) },
    { key: "func_hit_p1", label: "命中係數", text: num(m.func_hit_p1), unit: "%" },
    { key: "status_prob", label: "狀態機率", text: num(m.status_prob), unit: "%" },
    { key: "break_prob", label: "隱身被識破機率", text: num(m.break_prob), unit: "%" },
    { key: "recharge_time", label: "施放時間", text: num(m.recharge_time), unit: "ms" },
    { key: "stun", label: "間隔時間", text: num(m.stun), unit: "ms" },
    { key: "time", label: "持續時間", text: num(m.time), unit: "ms" },
    { key: "range", label: "施放距離", text: num(m.range), unit: "格" },
    { key: "hit_range", label: "命中範圍", text: hitRangeText(m.hit_range) },
  ];
  return rows.filter((r): r is SkillStat => r.text !== null);
}
