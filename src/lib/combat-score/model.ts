/**
 * 排行榜的戰鬥評分模型：參考角色（配點 + 裝備）的面板，與主力招 / 普攻的每下期望傷害。
 * 傷害與命中公式都在 src/lib/combat/damage.ts，這裡只負責把面板接過去。
 */
import { attributeTier, floorStat, innerAttack, meleeAttack, SECTS } from "@/configs/stat-sim";
import { expectedDamage, floorDiv, hpCost, landChance, type Attacker, type SkillLike, type TargetLike } from "@/lib/combat/damage";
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
    con: panel.attrs.vit,
    spent: 0,
    ammo,
  };
}

// ---------------------------------------------------------------------------
// 傷害
// ---------------------------------------------------------------------------

/** 評分用的技能（一個等級）。 */
export interface ScoreSkill extends SkillLike {
  /** 用毒：必中。 */
  readonly sureHit: boolean;
  readonly spendHp: number;
  readonly spendFlag: number;
}

/** 主力招一次施放的期望傷害（含命中；武器 roll 視為均勻分布，取高低兩端的平均）。 */
export function expectedSkillDamage(a: Attacker, t: TargetLike, skill: ScoreSkill, panel: Panel): number {
  return expectedDamage({ ...a, spent: hpCost(skill, panel.hpMax) }, t, skill);
}

/** 影分身的狀態參數（status.param1..3）。 */
export interface ShadowClone {
  /** 第一段傷害的 %。 */
  pct: number;
  /** 乘上身法基數的固定傷害。 */
  mult: number;
  /** 觸發機率 %。 */
  chance: number;
}

/**
 * 影分身的身法基數。由官方服身法 148–186 的實測擬合（148／150 → 45、154–161 → 46、171 → 47、186 → 48），
 * 範圍外是照同一條線推的。
 */
export function shadowBase(agi: number): number {
  return floorDiv(agi + 11, 15) + 35;
}

/**
 * 影分身打的那一下：⌊pct % × 第一段⌋ + mult × 身法基數，不再扣防禦。第一段是普攻或重擊都一樣算。
 * 實測（身法 186、參數 2 = 150）：0.9017 × 第一段 + 7192.5。
 */
export function shadowDamage(first: number, shadow: ShadowClone, agi: number): number {
  return floorDiv(shadow.pct * first, 100) + shadow.mult * shadowBase(agi);
}

/** 影分身每次揮擊平均多打的傷害：打中（含重擊）才會觸發。 */
export function expectedShadowDamage(a: Attacker, t: TargetLike, shadow: ShadowClone): number {
  const fixed = (landChance(a, t) / 100) * shadow.mult * shadowBase(a.agi);
  return (shadow.chance / 100) * ((shadow.pct / 100) * expectedDamage(a, t, null) + fixed);
}

/** 普攻一下的期望傷害：先擲重擊（必中、2 倍），沒重擊才擲命中曲線。 */
export function expectedNormalDamage(a: Attacker, t: TargetLike): number {
  return expectedDamage(a, t, null);
}
