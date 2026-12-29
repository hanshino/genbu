import { expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { getSkillRow } from "@/lib/queries/magic";
import { hitRangeText, skillDamageText, skillStats, spendText } from "../skill-stats";

const row = (name: string) => {
  const { id } = getDb().prepare("SELECT id FROM magic WHERE name = ? LIMIT 1").get(name) as { id: number };
  return getSkillRow(id, 10)!;
};

it.each([
  ["禪宗棍法", "28 倍"],
  ["瞬天滅", "6.5 倍 × 4 段"],
  ["落月", "70% 6 倍，否則 2 倍"],
  ["天魔解體", "消耗體力的 3.6 倍"],
  ["回春", null], // 治療不當成傷害
])("傷害說明：%s → %s", (name, text) => {
  expect(skillDamageText(row(name))).toBe(text);
});

it("範圍：矩形換成格數，沒有值或格式不認得時不顯示；資料庫裡每個值都解得出來", () => {
  expect(hitRangeText("0,-1,-1,1,1")).toBe("3×3 格");
  expect([hitRangeText(null), hitRangeText("1,3,0,0")]).toEqual([null, null]);
  const rows = getDb().prepare("SELECT DISTINCT hit_range FROM magic WHERE hit_range IS NOT NULL").all() as { hit_range: string }[];
  expect(rows.filter((r) => hitRangeText(r.hit_range) === null)).toEqual([]);
});

it("spend_flag = 1 是上限的百分比", () => {
  expect([spendText(3, 1), spendText(1200, null), spendText(null, 1)]).toEqual(["上限的 3%", "1,200", null]);
});

it("skillStats 只列有值的項目", () => {
  const stats = skillStats(row("禪宗棍法"));
  expect(stats.map((s) => s.key)).toContain("func_hit_p1");
  expect(stats.every((s) => s.text !== "" && s.text !== "NaN")).toBe(true);
});
