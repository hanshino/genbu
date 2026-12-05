// 怪物打玩家：移植自 tthol-emulator go/internal/combat（MobNormalChance、MobHit 的普攻部分）。
// 官方的怪打人公式沒有解出來；這套是 emulator 的模型：傷害套玩家打怪的同一條減傷公式（攻守對調，K 用玩家等級、
// 扣玩家的防禦），命中曲線則是 30 隻角色、448,790 下官方普攻擬合出來的（命中 / 閃躲 的千分比 → 命中 %）。
// 對拍測資：scripts/combat/mob_vectors.go 由 emulator 的 Go 實作產生。
import { critChance, floorDiv, physical, type Rng } from "./damage";

/** 怪物普攻的命中曲線：(命中 / 閃躲 × 1000, 沒重擊的普攻命中 %)；兩端之外維持端點值，中間直線內插。 */
export const MOB_CURVE: readonly (readonly [number, number])[] = [
  [400, 5], [450, 14], [550, 15], [600, 22], [650, 23], [700, 36], [800, 37], [850, 73], [950, 81],
  [1000, 95], [1150, 96], [2000, 95], [5000, 96],
];

function curveAt(curve: readonly (readonly [number, number])[], r: number): number {
  if (r <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (r <= curve[i][0]) {
      const [lr, lp] = curve[i - 1];
      const [hr, hp] = curve[i];
      return lp + floorDiv((hp - lp) * (r - lr), hr - lr);
    }
  }
  return curve[curve.length - 1][1];
}

function ratioOf(hit: number, dodge: number): number {
  return dodge <= 0 ? 10000 : floorDiv(1000 * hit, dodge);
}

/** 怪物沒重擊的普攻命中 %：曲線值再扣掉玩家的拆招 %。 */
export function mobNormalChance(baseHit: number, dodge: number, parry: number): number {
  return floorDiv(curveAt(MOB_CURVE, ratioOf(baseHit, dodge)) * (100 - Math.min(100, Math.max(0, parry))), 100);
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
 * 亂數用法與 emulator 相同：重擊 randrange(100)、命中 randrange(100)、傷害 randint(min, max)。
 */
export function mobHit(m: MobAttack, d: Defender, r: Rng): MobOutcome {
  const crit = r.randrange(100) < critChance(m.critical);
  if (!crit && r.randrange(100) >= mobNormalChance(m.hit, d.dodge, d.parry)) return { kind: "miss" };
  const roll = r.randint(m.damageMin, Math.max(m.damageMin, m.damageMax));
  return { kind: crit ? "crit" : "hit", damage: physical(roll, crit ? 200 : 100, d.level, d.def, 0, true) };
}
