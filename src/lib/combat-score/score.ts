/**
 * 排行分數：參考角色的某個部位穿這件 vs 空著，每下期望傷害差多少，以「整套參考裝備的傷害」為分母換成 %。
 * 分母不用「空著」那一套：空著時可能命中不到門檻而傷害為 0（技能命中比例 < 0.9 全 miss），除不下去。
 * 非線性：外功分階、命中門檻、重擊只算普攻，都由公式本身處理。
 */
import { evaluate, type GearItem, type Loadout, type ScoreContext } from "./reference";

export interface CombatScore {
  id: number;
  /** 每下期望傷害的提升，佔參考傷害的比例（0.05 = 5 %）。 */
  gain: number;
  /** 穿上這件時用的主力招（普攻流為 null）。 */
  skill: string | null;
}

export function scoreSlot(
  ctx: ScoreContext,
  reference: Loadout,
  slotKey: string,
  items: readonly GearItem[],
): { referenceDamage: number; emptyDamage: number; scores: CombatScore[] } {
  const referenceDamage = evaluate(ctx, reference).damage;
  const without = { ...reference, [slotKey]: undefined };
  const emptyDamage = evaluate(ctx, without).damage;
  const scores = items.map((item) => {
    const r = evaluate(ctx, { ...without, [slotKey]: item });
    return {
      id: item.id,
      gain: referenceDamage > 0 ? (r.damage - emptyDamage) / referenceDamage : 0,
      skill: r.skill,
    };
  });
  return { referenceDamage, emptyDamage, scores };
}
