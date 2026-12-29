import { getDb } from "@/lib/db";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { RANKING_ITEM_COLUMNS, type RankingItem } from "@/lib/ranking-payload";
import type { ScoreSkillDef, ShadowCloneDef } from "@/lib/combat-score/builds";
import type { MonsterStats } from "@/lib/combat-score/reference";
import { itemColumnExpr } from "./items";
import { SURE_HIT_SQL } from "./stat-sim";

/**
 * 評分用的傷害技能：magic 每一級的參數加上學習等級、進階鏈、用毒旗標。
 * 進階鏈的規則同 queries/stat-sim.ts getDamageSkills（Lv1 前置裡只有一招傷害技能時，這招就是它的進階）。
 */
export function getScoreSkills(): ScoreSkillDef[] {
  const db = getDb();
  const learns = new Map(
    (db.prepare("SELECT magic_id, level, char_level FROM magic_learn WHERE IFNULL(is_meridian, 0) = 0")
      .all() as Array<{ magic_id: number; level: number; char_level: number | null }>)
      .map((row) => [`${row.magic_id}:${row.level}`, row.char_level ?? -1]),
  );
  const rows = db.prepare(`
    SELECT m.id, m.level, m.name, NULLIF(m.clan, '') AS clan, m.skill_type AS skillType, m.func_dmg AS funcDmg,
           IFNULL(m.func_dmg_p1, 0) AS p1, IFNULL(m.func_dmg_p2, 0) AS p2, IFNULL(m.func_dmg_p3, 0) AS p3,
           IFNULL(m.func_dmg_p4, 0) AS p4, IFNULL(m.func_hit_p1, 0) AS funcHitP1,
           IFNULL(m.spend_hp, 0) AS spendHp, IFNULL(m.spend_flag, 0) AS spendFlag,
           ${SURE_HIT_SQL} AS poison
    FROM magic m LEFT JOIN status s ON s.id = m.extra_status
    WHERE m.func_dmg > 0 AND m.func_dmg != 11
    ORDER BY m.id, m.level
  `).all() as Array<{
    id: number; level: number; name: string; clan: string | null; skillType: number | null; funcDmg: number;
    p1: number; p2: number; p3: number; p4: number; funcHitP1: number; spendHp: number; spendFlag: number;
    poison: number;
  }>;
  const skills = new Map<number, ScoreSkillDef>();
  for (const row of rows) {
    const def = skills.get(row.id) ?? {
      id: row.id, name: row.name, clan: row.clan, skillType: row.skillType, funcDmg: row.funcDmg, levels: [null],
    };
    // 最後一筆是最高等級：名稱、類型取它。
    Object.assign(def, { name: row.name, clan: row.clan, skillType: row.skillType, funcDmg: row.funcDmg });
    def.levels[row.level] = {
      funcDmg: row.funcDmg, p1: row.p1, p2: row.p2, p3: row.p3, p4: row.p4, funcHitP1: row.funcHitP1,
      spendHp: row.spendHp, spendFlag: row.spendFlag, sureHit: row.poison === 1,
      learnLevel: learns.get(`${row.id}:${row.level}`) ?? -1,
    };
    skills.set(row.id, def);
  }
  for (const def of skills.values()) {
    for (let i = 1; i < def.levels.length; i++) def.levels[i] ??= null;
  }
  const prereqs = new Map<number, number[]>();
  for (const row of db.prepare("SELECT magic_id, req_magic_id FROM magic_prereqs WHERE level = 1")
    .all() as Array<{ magic_id: number; req_magic_id: number }>) {
    if (!skills.has(row.magic_id) || !skills.has(row.req_magic_id) || row.req_magic_id === row.magic_id) continue;
    prereqs.set(row.magic_id, [...(prereqs.get(row.magic_id) ?? []), row.req_magic_id]);
  }
  for (const [id, reqs] of prereqs) {
    if (reqs.length === 1) skills.get(id)!.upgradesFrom = reqs[0];
  }
  return [...skills.values()];
}

/** 影分身（271）與它的進階幻影分身（801）每一級的狀態參數；有學習等級的才列。 */
export function getShadowClones(): ShadowCloneDef[] {
  const rows = getDb().prepare(`
    SELECT m.name, m.level, l.char_level AS learnLevel, s.param1 AS pct, s.param2 AS mult, s.param3 AS chance
    FROM magic m JOIN status s ON s.id = m.extra_status
    JOIN magic_learn l ON l.magic_id = m.id AND l.level = m.level AND l.char_level IS NOT NULL
    WHERE m.id IN (271, 801) ORDER BY l.char_level
  `).all() as Array<{ name: string; level: number; learnLevel: number; pct: number; mult: number; chance: number }>;
  return rows.map(({ pct, mult, chance, ...row }) => ({ ...row, shadow: { pct, mult, chance } }));
}

/** 怪物（npc.is_monster = 1）的等級、防禦、護勁、閃躲。 */
export function getMonsterStats(): MonsterStats[] {
  return getDb().prepare(`
    SELECT level, IFNULL(extra_def, 0) AS extraDef, IFNULL(magic_def, 0) AS magicDef,
           IFNULL(base_dodge, 0) AS baseDodge
    FROM npc WHERE is_monster = 1 AND name IS NOT NULL AND name != '' AND level > 0
  `).all() as MonsterStats[];
}

/** 某類型、某部位的裝備（參考裝備的候選），排除佔位用的道具名稱。 */
export function getEquipment(type: string, slots: readonly string[], maxLevel: number): RankingItem[] {
  const cols = RANKING_ITEM_COLUMNS.map(itemColumnExpr).join(", ");
  const rows = getDb().prepare(`
    SELECT ${cols} FROM items
    WHERE type_name = ? AND equip_slot IN (${slots.map(() => "?").join(",")}) AND base_lv <= ?
    ORDER BY base_lv DESC, id ASC
  `).all(type, ...slots, maxLevel) as RankingItem[];
  return rows.filter((row) => !isPlaceholderItemName(row.name));
}
