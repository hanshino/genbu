import { expect, it } from "vitest";
import { skillWeaponText } from "@/lib/skill-weapon";
import { getSkillGroup } from "../magic";
import { getSkillLearnInfo } from "../magic-learn";

const learn = (id: number, name: string) => getSkillLearnInfo(id, getSkillGroup(id, name).map((r) => r.level));

it("霸修羅刀：逐級等級與經驗，-1 是視窗學不到；前置只列別的技能且不重複", () => {
  const { levels, prereqs, isMeridian } = learn(706, "霸修羅刀");
  expect(isMeridian).toBe(false);
  expect(levels.slice(0, 2)).toEqual([
    { level: 1, charLevel: 98, exp: null },
    { level: 2, charLevel: 99, exp: 3_680_000 },
  ]);
  expect(levels.find((l) => l.level === 11)?.exp).toBeNull();
  expect(prereqs).toEqual([{ level: 1, id: 347, name: "武修羅刀", reqLevel: 20 }]);
});

it("經脈不列角色等級與經驗；同 id 不同名的技能只看自己的等級", () => {
  expect(learn(855, "承漿")).toMatchObject({ isMeridian: true, levels: [] });
  expect(getSkillLearnInfo(706, [2]).levels.map((l) => l.level)).toEqual([2]);
});

it("武器：被動與不限武器的不顯示", () => {
  const text = (skill_type: number | null, target = "TARGET_ENEMY") => skillWeaponText({ skill_type, target });
  expect([1, 4, 2, 9, 5, null].map((t) => text(t))).toEqual([
    "刀", "空手或手套", "空手、手套或拂塵", "手甲，左手拿暗器", null, null,
  ]);
  expect(text(1, "TARGET_PASSIVE")).toBeNull();
});
