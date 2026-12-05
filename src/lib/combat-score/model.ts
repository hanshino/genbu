/**
 * 排行榜的戰鬥評分模型：參考角色（配點 + 裝備）的面板，與主力招 / 普攻的每下期望傷害。
 *
 * 傷害本體沿用 src/lib/combat/damage.ts（tthol-combat 移植，閒置遊戲也在用，這裡不改它）。
 * 下面三件事 damage.ts 還是舊版，這個模組照 tthol-emulator 的 Go 戰鬥公式另外實作
 * （`go/internal/combat/damage.go`，commit 353f2d92；出處、樣本數見該檔與 emulator docs/server-only-data.md）：
 *   1. 玩家打怪的命中：普攻先擲重擊、重擊必中，沒重擊才擲命中曲線（匕首一條、其他武器一條）；
 *      技能命中比例 < 0.9 全 miss、到 1.0 直線升到 98 %（官方 1,603 個 session、技能約 15 萬筆）。
 *   2. func_dmg 17 的玄學項改成 p2 × ⌈100·玄學 / (玄學 + 50)⌉（95.7k 筆官方命中重擬合）。
 *   3. func_dmg 18（焰一閃）：B = 這一下耗掉的體力（spend_flag 1 時為體力上限的 spend_hp %），照扣防禦，
 *      另加 根骨 × p2（天魔解體；焰一閃 p2 為 0）。「照扣防禦」是推測。
 * 另外：用毒（天外天 skill_type 5、或狀態屬於中毒群組 19）必中，敵我都一樣（使用者 2026-10-24）。
 */
import { attributeTier, floorStat, innerAttack, meleeAttack, SECTS } from "@/configs/stat-sim";
import {
  baseRange,
  critChance,
  DMG_CHANCE,
  DMG_WIS_CURVE,
  floorDiv,
  physical,
  segments,
  type Attacker,
  type SkillLike,
  type TargetLike,
} from "@/lib/combat/damage";
import type { SectId } from "@/lib/types/stat-sim";

// ---------------------------------------------------------------------------
// 面板
// ---------------------------------------------------------------------------

/** 六圍：外功 str、內力 pow、根骨 vit、身法 agi、技巧 dex、玄學 wis（genbu items 欄位名）。 */
export interface Attributes {
  str: number;
  pow: number;
  vit: number;
  agi: number;
  dex: number;
  wis: number;
}

export const ATTRIBUTE_KEYS = ["str", "pow", "vit", "agi", "dex", "wis"] as const;

/** 裝備加成：排行用的 items 欄位（固定值 + 隨機屬性期望值）；沒有的欄位視為 0。 */
export type GearStats = Readonly<Partial<Record<string, number>>>;

/** 參考角色身上拿的武器（傷害 roll 與類型）。 */
export interface WeaponRoll {
  type: string;
  min: number;
  max: number;
  pmin: number;
  pmax: number;
}

export interface Panel {
  level: number;
  attrs: Attributes;
  atk: number;
  matk: number;
  hit: number;
  crit: number;
  hpMax: number;
}

/** 遠程（手甲 BOW）的物攻改用技巧：⌊2.5·技巧 + 0.3·Σ(技巧)⌋，外功不算（docs/stat-simulator-formulas.md §2，估計值）。 */
export const RANGED_WEAPONS: ReadonlySet<string> = new Set(["BOW"]);

export function rangedAttack(dex: number): number {
  return floorStat(2.5 * dex + 0.3 * attributeTier(dex));
}

/** 體力上限（不含被動）：⌊200 + 10·Lv + a·Lv·(Lv+1)⌋ + ⌊k·V·(V+1)/2⌋ + 裝備（formulas §3）。 */
export function hpMaxOf(sect: SectId, level: number, vit: number, gearHp: number): number {
  const s = SECTS[sect];
  return (
    floorStat(200 + 10 * level + s.hpA * level * (level + 1)) +
    floorStat((s.hpK * vit * (vit + 1)) / 2) +
    gearHp
  );
}

const num = (g: GearStats, key: string): number => g[key] ?? 0;

/**
 * 參考角色的面板：配點加上裝備的六圍先進公式，再加裝備的物攻、內勁、命中、重擊（formulas §1、§2）。
 * 被動、英雄、藥水都不算（排行比的是裝備，這些是共同的常數）。
 */
export function panelOf(
  sect: SectId,
  level: number,
  alloc: Attributes,
  gear: GearStats,
  weaponType: string,
): Panel {
  const attrs = Object.fromEntries(
    ATTRIBUTE_KEYS.map((k) => [k, alloc[k] + num(gear, k)]),
  ) as unknown as Attributes;
  const baseAtk = RANGED_WEAPONS.has(weaponType) ? rangedAttack(attrs.dex) : meleeAttack(attrs.str);
  return {
    level,
    attrs,
    atk: baseAtk + num(gear, "atk"),
    matk: innerAttack(attrs.pow) + num(gear, "matk"),
    hit: 3 * attrs.dex + level + 50 + num(gear, "hit"),
    crit: 1 + Math.floor(attrs.dex / 25) + floorStat(0.15 * attrs.wis) + num(gear, "critical"),
    hpMax: hpMaxOf(sect, level, attrs.vit, num(gear, "hp")),
  };
}

/** damage.ts 的 Attacker；ammo 是左手暗器的固定傷害（手甲）。 */
export function attackerOf(panel: Panel, weapon: WeaponRoll, ammo = 0): Attacker {
  return {
    level: panel.level,
    atk: panel.atk,
    matk: panel.matk,
    hit: panel.hit,
    crit: panel.crit,
    weaponMin: weapon.min,
    weaponMax: weapon.max,
    weaponType: weapon.type,
    pweaponMin: weapon.pmin,
    pweaponMax: weapon.pmax,
    wis: panel.attrs.wis,
    str: panel.attrs.str,
    int: panel.attrs.pow,
    agi: panel.attrs.agi,
    ammo,
  };
}

// ---------------------------------------------------------------------------
// 命中（tthol-emulator go/internal/combat/damage.go NormalChance / SkillChance）
// ---------------------------------------------------------------------------

type CurvePoint = readonly [ratio: number, pct: number];

const NORMAL_CURVE: readonly CurvePoint[] = [[800, 5], [850, 31], [950, 78], [1000, 84], [1250, 87], [2000, 90]];
const DAGGER_CURVE: readonly CurvePoint[] = [
  [700, 64], [800, 66], [850, 91], [950, 96], [1000, 97], [2000, 99], [4000, 100],
];
const SKILL_CURVE: readonly CurvePoint[] = [[900, 0], [1000, 98]];

/** 曲線在比例 r（千分比）的直線內插，兩端維持。 */
function curveAt(curve: readonly CurvePoint[], r: number): number {
  if (r <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [hr, hp] = curve[i];
    if (r <= hr) {
      const [lr, lp] = curve[i - 1];
      return lp + floorDiv((hp - lp) * (r - lr), hr - lr);
    }
  }
  return curve[curve.length - 1][1];
}

/** 命中 / 閃躲 的千分比；怪物沒有閃躲時當 10 倍（必中）。 */
function ratioOf(hit: number, dodge: number): number {
  return dodge <= 0 ? 10000 : floorDiv(1000 * hit, dodge);
}

/** 沒重擊的普攻打中的百分比（重擊必中，另外算）。 */
export function normalChance(hit: number, dodge: number, weaponType: string): number {
  return curveAt(weaponType === "STING" ? DAGGER_CURVE : NORMAL_CURVE, ratioOf(hit, dodge));
}

/** 技能打中的百分比：先把命中乘上 func_hit_p1 %（0 = 沒給）。 */
export function skillChance(hit: number, dodge: number, skillPct: number): number {
  const h = skillPct ? floorDiv(hit * skillPct, 100) : hit;
  return curveAt(SKILL_CURVE, ratioOf(h, dodge));
}

// ---------------------------------------------------------------------------
// 傷害
// ---------------------------------------------------------------------------

export const DMG_HP_SPENT = 18;
export const WIS_STEPS_HALF = 50;

/** func_dmg 17 的 g(玄學) = ⌈100·玄學 / (玄學 + 50)⌉，玄學 ≤ 0 為 0。 */
export function wisSteps(wis: number): number {
  return wis <= 0 ? 0 : 100 - floorDiv(100 * WIS_STEPS_HALF, wis + WIS_STEPS_HALF);
}

/** 評分用的技能（一個等級）。 */
export interface ScoreSkill extends SkillLike {
  /** 用毒：必中。 */
  readonly sureHit: boolean;
  readonly spendHp: number;
  readonly spendFlag: number;
}

/** 焰一閃這一下耗掉的體力。 */
export function hpSpent(skill: ScoreSkill, hpMax: number): number {
  return skill.spendFlag ? floorDiv(hpMax * skill.spendHp, 100) : skill.spendHp;
}

/** 一次命中的總傷害（所有段數加總）在 B = base、倍率 mult100 時的值。 */
function hitDamage(a: Attacker, t: TargetLike, skill: ScoreSkill, base: number, mult100: number, panel: Panel): number {
  if (skill.funcDmg === DMG_HP_SPENT) {
    // 防禦照扣（damage.ts 的物攻路徑）；根骨 × p2 加在防禦前。
    return physical(base, Math.max(1, mult100), t.level, t.extraDef, Math.max(0, panel.attrs.vit) * skill.p2);
  }
  if (skill.funcDmg === DMG_WIS_CURVE) {
    // damage.ts 的 wisBonus 還是舊的平滑曲線：換成新擬合的整數階。
    const extra = skill.p2 * wisSteps(a.wis);
    return physical(base, Math.max(1, mult100), t.level, t.magicDef, extra, false);
  }
  return segments(a, t, skill, base, mult100).reduce((s, v) => s + v, 0);
}

/** 主力招一次施放的期望傷害（含命中；武器 roll 視為均勻分布，取高低兩端的平均）。 */
export function expectedSkillDamage(a: Attacker, t: TargetLike, skill: ScoreSkill, panel: Panel): number {
  const pHit = skill.sureHit ? 1 : skillChance(a.hit, t.baseDodge, skill.funcHitP1) / 100;
  if (pHit <= 0) return 0;
  let lo: number;
  let hi: number;
  if (skill.funcDmg === DMG_HP_SPENT) {
    lo = hi = hpSpent(skill, panel.hpMax);
  } else {
    [lo, hi] = baseRange(a, skill);
  }
  const at = (mult: number) => (hitDamage(a, t, skill, lo, mult, panel) + hitDamage(a, t, skill, hi, mult, panel)) / 2;
  if (skill.funcDmg === DMG_CHANCE) {
    const c = Math.min(100, Math.max(0, skill.p4)) / 100;
    return pHit * (c * at(skill.p1) + (1 - c) * at(skill.p2));
  }
  return pHit * at(skill.p1);
}

/** 普攻一下的期望傷害：先擲重擊（必中、2 倍），沒重擊才擲命中曲線。 */
export function expectedNormalDamage(a: Attacker, t: TargetLike): number {
  const c = critChance(a.crit) / 100;
  const p = normalChance(a.hit, t.baseDodge, a.weaponType) / 100;
  const [lo, hi] = baseRange(a, null);
  const at = (mult: number) =>
    (segments(a, t, null, lo, mult)[0] + segments(a, t, null, hi, mult)[0]) / 2;
  return c * at(200) + (1 - c) * p * at(100);
}
