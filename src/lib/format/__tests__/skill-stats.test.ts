import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { getSkillRow } from "@/lib/queries/magic";
import { hitRangeText, skillDamageText, skillStats, spendText } from "../skill-stats";

const row = (id: number, level: number) => {
  const found = getSkillRow(id, level);
  if (!found) throw new Error(`magic ${id} Lv${level} 不存在`);
  return found;
};
const idOf = (name: string) =>
  (getDb().prepare("SELECT id FROM magic WHERE name = ? LIMIT 1").get(name) as { id: number }).id;

describe("skillDamageText", () => {
  it("倍率取 p1，不顯示算法代號", () => {
    expect(skillDamageText(row(380, 10))).toBe("28 倍"); // 禪宗棍法
  });

  it("連擊帶段數", () => {
    expect(skillDamageText(row(373, 10))).toBe("6.5 倍 × 4 段"); // 瞬天滅
  });

  it("機率型寫出兩種倍率", () => {
    expect(skillDamageText(row(idOf("落月"), 10))).toBe("70% 6 倍，否則 2 倍");
  });

  it("以消耗體力計算的招寫明基準", () => {
    expect(skillDamageText(row(idOf("天魔解體"), 10))).toBe("消耗體力的 3.6 倍");
  });

  it("治療不當成傷害", () => {
    expect(skillDamageText(row(idOf("回春"), 10))).toBeNull();
  });
});

describe("hitRangeText", () => {
  it("矩形換成格數", () => {
    expect(hitRangeText("0,-1,-1,1,1")).toBe("3×3 格");
    expect(hitRangeText("0,-10,-10,10,10")).toBe("21×21 格");
  });

  it("沒有值或格式不認得時不顯示", () => {
    expect(hitRangeText(null)).toBeNull();
    expect(hitRangeText("1,3,0,0")).toBeNull();
  });

  it("資料庫裡每個值都解得出來", () => {
    const rows = getDb()
      .prepare("SELECT DISTINCT hit_range FROM magic WHERE hit_range IS NOT NULL")
      .all() as { hit_range: string }[];
    for (const r of rows) expect(hitRangeText(r.hit_range), r.hit_range).not.toBeNull();
  });
});

it("spend_flag = 1 是上限的百分比", () => {
  expect(spendText(3, 1)).toBe("上限的 3%");
  expect(spendText(1200, null)).toBe("1,200");
  expect(spendText(null, 1)).toBeNull();
});

it("skillStats 只列有值的項目", () => {
  const stats = skillStats(row(380, 10));
  expect(stats.map((s) => s.key)).toContain("func_hit_p1");
  expect(stats.every((s) => s.text !== "" && s.text !== "NaN")).toBe(true);
});
