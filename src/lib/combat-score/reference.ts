/**
 * 參考角色：流派的配點、等級，加上一套參考裝備，打一隻同等級的代表怪。
 *
 * - 代表怪：等級在 [Lv−9, Lv] 的怪物，防禦、護勁、閃躲各取中位數（沒有就往下找最近的等級段）。
 * - 參考裝備：每個部位挑「對這個流派傷害第 REF_RANK 好」的裝備（不挑第一名，避免活動、測試道具這種極端值），
 *   武器先挑，全部部位跑 REF_PASSES 輪，讓命中、物攻這些互相影響的屬性收斂。命中還不到門檻、大家傷害都是 0 時，
 *   先挑命中高的（往門檻靠），再比必中時的傷害。
 *   排行某個部位時，把參考裝備的那個部位拿掉，比「穿上這件」比「空著」多幾 % 傷害。
 * - 被動預設不算（使用者 2026-12-05）：經脈練滿是 +100 重擊、+300 命中，會讓重擊封頂、命中遠超門檻，
 *   不是一般 Lv200 玩家的樣子。ScoreContext.passive 留著給之後的介面選項。
 * - 配點依等級縮放（builds.ts allocAt）。普攻流的影分身當作一直開著。
 * 強化、鑲嵌、英雄、藥水都不算。
 */
import { expectedRandom } from "@/lib/scoring/random-expected";
import type { RankingItem } from "@/lib/ranking-payload";
import type { ItemRand } from "@/lib/types/item";
import type { Attacker, TargetLike } from "@/lib/combat/damage";
import {
  allocAt,
  candidateSkills,
  shadowCloneAt,
  type BuildDef,
  type ScoreSkillDef,
  type ShadowCloneDef,
} from "./builds";
import {
  attackerOf,
  expectedNormalDamage,
  expectedShadowDamage,
  expectedSkillDamage,
  panelOf,
  type Attributes,
  type GearStats,
  type Panel,
  type ScoreSkill,
  type WeaponRoll,
} from "./model";

export const REF_RANK = 3;
export const REF_PASSES = 3;

export interface MonsterStats {
  level: number;
  extraDef: number;
  magicDef: number;
  baseDodge: number;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** 等級 level 的代表怪：[level−9, level] 的中位數；那段沒有怪就往下一段找。 */
export function referenceTarget(monsters: readonly MonsterStats[], level: number): TargetLike {
  for (let hi = level; hi > 0; hi -= 10) {
    const band = monsters.filter((m) => m.level <= hi && m.level > hi - 10);
    if (band.length > 0) {
      return {
        level,
        extraDef: median(band.map((m) => m.extraDef)),
        magicDef: median(band.map((m) => m.magicDef)),
        baseDodge: median(band.map((m) => m.baseDodge)),
      };
    }
  }
  return { level, extraDef: 0, magicDef: 0, baseDodge: 0 };
}

// ---------------------------------------------------------------------------
// 裝備
// ---------------------------------------------------------------------------

/** 一個裝備部位：哪種道具、items.equip_slot 的哪些值。 */
export interface SlotSpec {
  key: string;
  type: string;
  slots: readonly string[];
  role: "weapon" | "ammo" | "gear";
}

/** 排行的裝備池對應的部位 key。 */
export const POOL_SLOT_KEYS = {
  HORSE: "horse",
  WING: "wing",
  ORNAMENT_1: "ornament1",
  ORNAMENT_2: "ornament2",
  ORNAMENT_3: "ornament3",
} as const;

const ONE_HANDED = new Set(["BLADE", "SWORD", "STING"]);

/** 流派身上的部位：武器（單手武器多一面盾，手甲多一個暗器）、頭身腳、座騎、背飾、三個飾品。 */
export function slotsFor(weaponType: string): SlotSpec[] {
  const weaponSlots = ONE_HANDED.has(weaponType) ? ["HAND_L,HAND_R", "HAND_R"] : weaponType === "BOW" ? ["HAND_R"] : ["HANDS"];
  const out: SlotSpec[] = [{ key: "weapon", type: weaponType, slots: weaponSlots, role: "weapon" }];
  if (ONE_HANDED.has(weaponType)) out.push({ key: "shield", type: "SHIELD", slots: ["HAND_L"], role: "gear" });
  if (weaponType === "BOW") out.push({ key: "ammo", type: "HIDDEN_WEAPON", slots: ["HAND_L"], role: "ammo" });
  out.push(
    { key: "cap", type: "HELMET", slots: ["CAP"], role: "gear" },
    { key: "body", type: "ARMOR", slots: ["BODY"], role: "gear" },
    { key: "foot", type: "BOOT", slots: ["FOOT"], role: "gear" },
    { key: "horse", type: "HORSE", slots: ["HORSE"], role: "gear" },
    { key: "wing", type: "WING", slots: ["WING"], role: "gear" },
    { key: "ornament1", type: "ORNAMENT", slots: ["ORNAMENT_1"], role: "gear" },
    { key: "ornament2", type: "ORNAMENT", slots: ["ORNAMENT_2"], role: "gear" },
    { key: "ornament3", type: "ORNAMENT", slots: ["ORNAMENT_3"], role: "gear" },
  );
  return out;
}

/** 評分用的一件裝備：固定值加隨機屬性期望值；武器另有傷害 roll，暗器另有固定傷害。 */
export interface GearItem {
  id: number;
  name: string;
  level: number;
  stats: GearStats;
  weapon?: WeaponRoll;
  ammo?: number;
}

const STAT_KEYS = ["hp", "str", "pow", "vit", "agi", "dex", "wis", "atk", "matk", "hit", "critical"] as const;

export function toGearItem(item: RankingItem, rands: readonly ItemRand[], role: SlotSpec["role"]): GearItem {
  const expected = expectedRandom(rands);
  const record = item as unknown as Record<string, number>;
  const stats: Record<string, number> = {};
  for (const k of STAT_KEYS) {
    const v = (record[k] ?? 0) + (expected[k] ?? 0);
    if (v) stats[k] = v;
  }
  const out: GearItem = { id: item.id, name: item.name ?? String(item.id), level: item.level ?? 0, stats };
  if (role === "weapon") {
    out.weapon = {
      type: item.type ?? "",
      min: item.min_damage ?? 0,
      max: item.max_damage ?? 0,
      pmin: item.min_pdamage ?? 0,
      pmax: item.max_pdamage ?? 0,
    };
  }
  if (role === "ammo") out.ammo = item.max_damage ?? 0;
  return out;
}

export type Loadout = Readonly<Record<string, GearItem | undefined>>;

const BARE: WeaponRoll = { type: "", min: 0, max: 0, pmin: 0, pmax: 0 };

/** 評分的情境：流派、等級、代表怪、被動，以及這個等級學得到的候選主力招。 */
export interface ScoreContext {
  build: BuildDef;
  level: number;
  /** 這個等級的配點。 */
  alloc: Attributes;
  target: TargetLike;
  /**
   * 假設命中剛好夠打這隻怪，命中多寡都不影響分數：技能 98 %；普攻沒重擊時 84 %（命中 = 閃躲那一點），重擊必中。
   * false 時照面板命中與 target 的閃躲算。
   */
  enoughHit: boolean;
  /** 被動加成（收藏、經脈、成就），跟裝備一樣加進面板。 */
  passive: GearStats;
  skills: readonly { name: string; skill: ScoreSkill }[];
  /** 普攻流會開的影分身；其他流派或還學不到為 null。 */
  shadow: ShadowCloneDef | null;
}

export function makeContext(
  build: BuildDef,
  level: number,
  target: TargetLike,
  skillDefs: readonly ScoreSkillDef[],
  { passive = {}, enoughHit = false, shadows = [] }: {
    passive?: GearStats;
    enoughHit?: boolean;
    shadows?: readonly ShadowCloneDef[];
  } = {},
): ScoreContext {
  const skills = build.skills
    ? candidateSkills(build.skills, skillDefs, level).map((c) => ({ name: c.def.name, skill: c.skill }))
    : [];
  const shadow = build.skills ? null : shadowCloneAt(shadows, level);
  return { build, level, alloc: allocAt(build, level), target, enoughHit, passive, skills, shadow };
}

export interface Evaluation {
  /** 每下期望傷害（含命中）。 */
  damage: number;
  /** 用的是哪一招（普攻流為 null）。 */
  skill: string | null;
  /** 面板命中。 */
  hit: number;
  /** 假設必中時的傷害（挑參考裝備時，命中還不到門檻、大家都是 0 的時候拿來比）。 */
  potential: number;
}

/** 一套裝備（加被動）下的面板與 damage.ts 的 Attacker。 */
export function loadoutPanel(ctx: ScoreContext, loadout: Loadout): { panel: Panel; attacker: Attacker } {
  const gear: Record<string, number> = {};
  for (const [k, v] of Object.entries(ctx.passive)) gear[k] = v ?? 0;
  let weapon = BARE;
  let ammo = 0;
  for (const item of Object.values(loadout)) {
    if (!item) continue;
    for (const [k, v] of Object.entries(item.stats)) gear[k] = (gear[k] ?? 0) + (v ?? 0);
    if (item.weapon) weapon = item.weapon;
    if (item.ammo) ammo = item.ammo;
  }
  const { build } = ctx;
  const panel = panelOf(build.sect, ctx.level, ctx.alloc, gear, build.weaponType);
  return { panel, attacker: attackerOf(panel, { ...weapon, type: build.weaponType }, ammo) };
}

/** 一套裝備下的每下期望傷害。 */
export function evaluate(ctx: ScoreContext, loadout: Loadout): Evaluation {
  const { build } = ctx;
  const { panel, attacker } = loadoutPanel(ctx, loadout);
  const sure = { ...ctx.target, baseDodge: 0 };
  if (!build.skills) {
    const swing = (t: TargetLike) =>
      expectedNormalDamage(attacker, t) + (ctx.shadow ? expectedShadowDamage(attacker, t, ctx.shadow.shadow) : 0);
    const target = ctx.enoughHit ? { ...ctx.target, baseDodge: panel.hit } : ctx.target;
    return { damage: swing(target), skill: null, hit: panel.hit, potential: swing(sure) };
  }
  const target = ctx.enoughHit ? sure : ctx.target;
  const best: Evaluation = { damage: 0, skill: null, hit: panel.hit, potential: 0 };
  for (const { name, skill } of ctx.skills) {
    const damage = expectedSkillDamage(attacker, target, skill, panel);
    const potential = expectedSkillDamage(attacker, sure, skill, panel);
    if (damage > best.damage || (damage === best.damage && potential > best.potential)) {
      Object.assign(best, { damage, skill: name, potential });
    }
  }
  return best;
}

/** 挑參考裝備的排序：傷害高的先；一樣（例如命中都不到門檻而為 0）時命中高的先，再比必中時的傷害。 */
function compareEval(x: Evaluation, y: Evaluation): number {
  return y.damage - x.damage || y.hit - x.hit || y.potential - x.potential;
}

/**
 * 參考裝備：每個部位挑第 REF_RANK 好的（同分取等級高的），武器先挑，整套跑 REF_PASSES 輪。
 * candidates 的 key 是 SlotSpec.key。
 */
export function referenceLoadout(
  ctx: ScoreContext,
  candidates: Readonly<Record<string, readonly GearItem[]>>,
  rank = REF_RANK,
  passes = REF_PASSES,
): Record<string, GearItem | undefined> {
  const loadout: Record<string, GearItem | undefined> = {};
  const order = slotsFor(ctx.build.weaponType).map((s) => s.key);
  for (let pass = 0; pass < passes; pass++) {
    for (const key of order) {
      const pool = candidates[key] ?? [];
      if (pool.length === 0) continue;
      const scored = pool
        .map((item) => ({ item, e: evaluate(ctx, { ...loadout, [key]: item }) }))
        .sort((x, y) => compareEval(x.e, y.e) || y.item.level - x.item.level);
      loadout[key] = scored[Math.min(rank, scored.length) - 1].item;
    }
  }
  return loadout;
}
