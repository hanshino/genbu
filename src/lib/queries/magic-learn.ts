import { getDb } from "@/lib/db";

export interface SkillLearnLevel {
  level: number;
  /** 需要的角色等級；資料沒寫為 null。 */
  charLevel: number | null;
  /** 技能視窗裡花的經驗（沒寫就是 0）；null 是視窗學不到，要靠任務或 NPC 給。 */
  exp: number | null;
}

export interface SkillPrereq {
  /** 從這個等級開始需要。 */
  level: number;
  id: number;
  name: string;
  reqLevel: number;
}

export interface SkillLearnInfo {
  /** 逐級條件；經脈（用丹田打通，另有經脈頁）與沒有學習資料的技能為空。 */
  levels: SkillLearnLevel[];
  /** 前置的其他技能，不含「先學滿自己的前一級」。 */
  prereqs: SkillPrereq[];
  /** 是不是經脈穴道。 */
  isMeridian: boolean;
}

export function getSkillLearnInfo(id: number, levels: readonly number[]): SkillLearnInfo {
  const db = getDb();
  // 同一個 id 可能塞了好幾個不同名的技能，只留這個技能的等級。
  const wanted = new Set(levels);
  const rows = (
    db
      .prepare(
        `SELECT level, char_level AS charLevel, spend_exp AS spendExp, is_meridian AS isMeridian
         FROM magic_learn WHERE magic_id = ? ORDER BY level`,
      )
      .all(id) as { level: number; charLevel: number | null; spendExp: number | null; isMeridian: number }[]
  ).filter((r) => wanted.has(r.level));
  const isMeridian = rows.some((r) => r.isMeridian === 1);

  const raw = (
    db
      .prepare(
        `SELECT p.level, p.req_magic_id AS id, m.name, p.req_level AS reqLevel
         FROM magic_prereqs p JOIN magic m ON m.id = p.req_magic_id AND m.level = p.req_level
         WHERE p.magic_id = ? AND p.req_magic_id <> p.magic_id ORDER BY p.level, p.seq`,
      )
      .all(id) as SkillPrereq[]
  ).filter((r) => wanted.has(r.level));
  // 後面的等級重複列同一個條件（或更低）時只留第一次。
  const highest = new Map<number, number>();
  const prereqs = raw.filter((r) => {
    if ((highest.get(r.id) ?? 0) >= r.reqLevel) return false;
    highest.set(r.id, r.reqLevel);
    return true;
  });

  return {
    isMeridian,
    levels: isMeridian
      ? []
      : rows.map(({ level, charLevel, spendExp }) => ({
          level,
          charLevel,
          exp: spendExp === -1 ? null : (spendExp ?? 0),
        })),
    prereqs,
  };
}
