import { describe, it, expect } from "vitest";
import {
  getSkills,
  getSkillById,
  getSkillGroup,
  getSkillRow,
  getSkillsByClan,
  getDistinctClans,
  getDistinctTargets,
} from "../magic";

const names = (skills: { id: number; name: string }[]) => skills.map((s) => `${s.id}::${s.name}`);

describe("getSkills", () => {
  it("同 id 的基礎與進階技能各自成行（id=13 刀修練、進階刀修練）", () => {
    const rows = getSkills({ search: "13", pageSize: 100 }).skills.filter((s) => s.id === 13);
    expect(rows.map((s) => s.name).sort()).toEqual(["刀修練", "進階刀修練"].sort());
    for (const s of rows) expect(s.firstLevel).toBeLessThanOrEqual(s.maxLevel);
  });

  it("依門派、目標與名稱篩選", () => {
    const byClan = getSkills({ clan: "CLASS_SHAULIN" }).skills;
    const byTarget = getSkills({ target: "TARGET_PASSIVE" }).skills;
    const byName = getSkills({ search: "龍牙" }).skills;
    for (const rows of [byClan, byTarget, byName]) expect(rows.length).toBeGreaterThan(0);
    expect(byClan.every((s) => s.clan === "CLASS_SHAULIN")).toBe(true);
    expect(byTarget.every((s) => s.target === "TARGET_PASSIVE")).toBe(true);
    expect(byName.every((s) => s.name.includes("龍牙"))).toBe(true);
  });

  it("資料沒填門派的副門派技能歸到各自門派，篩選與詳情一致", () => {
    for (const [id, clan] of [
      [370, "CLASS_ISLE"],
      [377, "CLASS_MAGIC"],
      [380, "CLASS_SHAULIN"],
      [806, "CLASS_GOD"],
    ] as const) {
      expect(getSkills({ clan, search: String(id) }).skills.map((s) => s.id)).toContain(id);
      expect(getSkillRow(id, 1)?.clan).toBe(clan);
      expect(getSkillById(id)[0].clan).toBe(clan);
    }
    expect(getSkillById(11)[0].clan).toBeNull(); // 惡意殺價：真正沒有門派的不補
  });

  it("數值取最高等級那一列（龍牙拳：Lv1 真氣 20 → Lv20 真氣 27）", () => {
    const skill = getSkills({ search: "227" }).skills.find((s) => s.id === 227);
    expect(skill).toMatchObject({ name: "龍牙拳", maxLevel: 20, spend_mp: 27, range: 2 });
  });

  it("數值欄與最高等級都能雙向排序，空值一律排最後", () => {
    for (const sortBy of ["spend_mp", "maxLevel"] as const) {
      const sorted = (sortDir: "asc" | "desc") =>
        getSkills({ pageSize: 100, sortBy, sortDir }).skills.map((s) => s[sortBy]!);
      const [asc, desc] = [sorted("asc"), sorted("desc")];
      expect(asc).toEqual([...asc].sort((a, b) => a - b));
      expect(desc).toEqual([...desc].sort((a, b) => b - a));
      expect(desc[0]).toBeGreaterThan(asc[0]);
    }
    for (const sortDir of ["asc", "desc"] as const) {
      const query = { pageSize: 100, sortBy: "range", sortDir } as const;
      expect(getSkills(query).skills[0].range).not.toBeNull();
      const last = getSkills({ ...query, page: getSkills(query).totalPages });
      expect(last.skills.at(-1)?.range).toBeNull();
    }
  });

  it("不在允許清單的排序欄退回預設順序", () => {
    const fallback = names(getSkills({ pageSize: 20 }).skills);
    for (const sortBy of ["clan", "name; DROP TABLE magic"]) {
      expect(names(getSkills({ pageSize: 20, sortBy }).skills)).toEqual(fallback);
    }
  });

  it("排序值相同時跨頁不重複", () => {
    const query = { sortBy: "maxLevel", sortDir: "asc", pageSize: 5 } as const;
    const p1 = getSkills({ ...query, page: 1 });
    const p2 = getSkills({ ...query, page: 2 });
    expect(p2.total).toBe(p1.total);
    expect(new Set(names([...p1.skills, ...p2.skills])).size).toBe(10);
  });
});

describe("單一技能", () => {
  it("getSkillById 依等級列出；查無回空陣列", () => {
    const rows = getSkillById(227);
    expect(rows.map((r) => r.level)).toEqual(rows.map((_, i) => i + 1));
    expect(rows.every((r) => r.name === "龍牙拳")).toBe(true);
    expect(getSkillById(9999999)).toEqual([]);
  });

  it("共用 id 時依等級、名稱分開（id=13：1–10 刀修練，11 起進階刀修練）", () => {
    expect(getSkillRow(13, 1)?.name).toBe("刀修練");
    expect(getSkillRow(13, 11)?.name).toBe("進階刀修練");
    expect(getSkillRow(13, 999)).toBeNull();
    expect(getSkillGroup(13, "刀修練").map((r) => r.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("getSkillsByClan 排除指定技能並吃 limit", () => {
    const [first, ...rest] = names(getSkillsByClan("CLASS_SHAULIN", null, 4));
    expect(rest).toHaveLength(3);
    const [id, name] = first.split("::");
    const others = getSkillsByClan("CLASS_SHAULIN", { id: Number(id), name }, 3);
    expect(names(others)).toEqual(rest);
    expect(others.every((r) => r.clan === "CLASS_SHAULIN")).toBe(true);
  });

  it("篩選選項列出門派與目標", () => {
    expect(getDistinctClans()).toEqual(expect.arrayContaining(["CLASS_SHAULIN", "CLASS_SKY"]));
    expect(getDistinctTargets()).toEqual(
      expect.arrayContaining(["TARGET_SELF", "TARGET_ENEMYTARGET"]),
    );
  });
});
