import { getDb } from "@/lib/db";
import { bonusLabel } from "@/lib/queries/compound";
import type { AwakeningBonus, AwakeningPath, AwakeningStage } from "@/lib/types/awakening";

interface FormulaRow {
  id: number;
  name: string;
  money: number;
  material_core_id: number;
  material_core_amount: number;
  success_prob: number;
  bonus_type: string;
  bonus_value: string;
  material_name: string | null;
}

interface PathEntry {
  level: number;
  common: number;
  bonus?: number;
}

/**
 * 裝備的覺醒路徑。client 只認 items.strong_equipment 指到的 strong_equipment.list：
 * 每一階的 common 決定手續費、符、成功率與主加成（本身就是 +N 的總值），
 * bonus 是該階起永久多出來的額外屬性，往後各階累加。
 * 0 或沒有對應路徑 = 這件不能覺醒。
 */
export function getAwakeningPath(itemId: number): AwakeningPath | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT se.list FROM items i JOIN strong_equipment se ON se.id = i.strong_equipment
       WHERE i.id = ? AND i.strong_equipment > 0`,
    )
    .get(itemId) as { list: string } | undefined;
  if (!row) return null;

  const entries = (JSON.parse(row.list) as { data: PathEntry[] }).data;
  const ids = [...new Set(entries.flatMap((e) => (e.bonus ? [e.common, e.bonus] : [e.common])))];
  const formulas = new Map(
    (
      db
        .prepare(
          `SELECT sf.id, sf.name, sf.money, sf.material_core_id, sf.material_core_amount,
                  sf.success_prob, sf.bonus_type, sf.bonus_value, i.name AS material_name
           FROM strong_formula sf
           LEFT JOIN items i ON i.id = sf.material_core_id
           WHERE sf.id IN (${ids.map(() => "?").join(",")})`,
        )
        .all(...ids) as FormulaRow[]
    ).map((f) => [f.id, f]),
  );

  const extras = new Map<string, number>();
  const stages: AwakeningStage[] = [];
  let prefix = "";
  for (const entry of [...entries].sort((a, b) => a.level - b.level)) {
    const common = formulas.get(entry.common);
    if (!common) continue;
    prefix ||= common.name.replace(/\+\d+.*$/, "");
    const extra = entry.bonus ? formulas.get(entry.bonus) : undefined;
    if (extra) {
      extras.set(extra.bonus_type, (extras.get(extra.bonus_type) ?? 0) + Number(extra.bonus_value));
    }
    const totals = new Map<string, number>([[common.bonus_type, Number(common.bonus_value)]]);
    for (const [type, value] of extras) totals.set(type, (totals.get(type) ?? 0) + value);

    const bonuses: AwakeningBonus[] = [...totals].map(([bonusType, value]) => ({
      bonusType,
      label: bonusLabel(bonusType) ?? bonusType,
      value,
    }));
    stages.push({
      stage: entry.level,
      money: common.money,
      materialId: common.material_core_id,
      materialName: common.material_name ?? `#${common.material_core_id}`,
      materialAmount: common.material_core_amount,
      successProb: common.success_prob / 1_000_000,
      bonuses,
    });
  }

  return stages.length > 0 ? { prefix, stages } : null;
}
