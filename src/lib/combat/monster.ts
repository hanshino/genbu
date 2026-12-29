// 怪物打玩家（練功房用）。命中與抽籤順序移植自 tthol-core go/combat（MobNormalChance、MobHit）：曲線來自 30 隻角色、
// 448,790 下官方普攻（命中 / 閃躲 的千分比 → 命中 %）。對拍測資：npm run combat:vectors。
//
// 傷害刻意不跟 core：core 的 MobDamage 是用 Lv180 以上的怪擬合的，低等沒有樣本；套到 Lv3–8 的練功點，
// 沒配點的新角色一小時倒地會從 12 次變 37 次。這裡用玩家打怪的同一條減傷式（physical）。
import { critChance, curveAt, floorDiv, hitRatio, physical, type CurvePoint, type Rng } from "./damage";

/** 怪物普攻的命中曲線：(命中 / 閃躲 × 1000, 沒重擊的普攻命中 %)；兩端之外維持端點值，中間直線內插。 */
export const MOB_CURVE: readonly CurvePoint[] = [
  [400, 5], [450, 14], [550, 15], [600, 22], [650, 23], [700, 36], [800, 37], [850, 73], [950, 81],
  [1000, 95], [1150, 96], [2000, 95], [5000, 96],
];

/** 怪物沒重擊的普攻命中 %：曲線值再扣掉玩家的拆招 %。 */
export function mobNormalChance(baseHit: number, dodge: number, parry: number): number {
  return floorDiv(curveAt(MOB_CURVE, hitRatio(baseHit, dodge)) * (100 - Math.min(100, Math.max(0, parry))), 100);
}

export interface MobAttack {
  damageMin: number;
  damageMax: number;
  /** npc.base_hit */
  hit: number;
  /** npc.critical_hit（%）。 */
  critical: number;
}

export interface Defender {
  level: number;
  /** 防禦（外防）。 */
  def: number;
  dodge: number;
  /** 拆招（%）。 */
  parry: number;
}

export type MobOutcome = { kind: "hit" | "crit"; damage: number } | { kind: "miss" };

/**
 * 怪物普攻一下：先擲重擊（critical_hit %），重擊必中、傷害 ×2；沒重擊再擲命中曲線。
 * 亂數用法與 Go 相同：重擊 randrange(100)、命中 randrange(100)、傷害 randint(min, max)。
 */
export function mobHit(m: MobAttack, d: Defender, r: Rng): MobOutcome {
  const crit = r.randrange(100) < critChance(m.critical);
  if (!crit && r.randrange(100) >= mobNormalChance(m.hit, d.dodge, d.parry)) return { kind: "miss" };
  const roll = r.randint(m.damageMin, Math.max(m.damageMin, m.damageMax));
  return { kind: crit ? "crit" : "hit", damage: physical(roll, crit ? 200 : 100, d.level, d.def) };
}
