import { describe, it, expect } from "vitest";
import {
  getAchievementCategories,
  getAchievementsByCategory,
  searchAchievements,
  ACHIEVEMENT_SEARCH_LIMIT,
} from "../achievements";

describe("achievements.ts", () => {
  it("大分類首位是功名錄，子分類的筆數與點數等於底下成就的加總", () => {
    const [first] = getAchievementCategories();
    expect(first).toMatchObject({ id: 1, name: "功名錄" });
    const rows = getAchievementsByCategory(1);
    expect(first.subCats.map((sub) => sub.id)).toEqual([...new Set(rows.map((r) => r.subCatId))]);
    for (const sub of first.subCats) {
      const own = rows.filter((r) => r.subCatId === sub.id);
      expect(sub.count).toBe(own.length);
      expect(sub.totalPoints).toBe(own.reduce((sum, r) => sum + r.points, 0));
    }
    expect(getAchievementsByCategory(99999)).toEqual([]);
  });

  it("解出獎勵與前置成就的名稱", () => {
    const rows = getAchievementsByCategory(1);
    expect(rows.find((r) => r.name === "初有所成")).toMatchObject({
      points: 5,
      rewardType: 1,
      rewardId: 7,
      rewardAmount: 1,
    });
    expect(rows.find((r) => r.name === "初窺門徑")).toMatchObject({
      rewardType: 5,
      rewardName: "物攻增加",
    });
    // 全庫只剩無名之島的成就還有前置關係
    expect(getAchievementsByCategory(101).find((r) => r.id === 30002)?.prereqName).toBe(
      "忍村來客混成半個熟人",
    );
  });

  it("搜尋跨分類並附分類名，筆數有上限", () => {
    const rows = searchAchievements("銀兩");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.categoryName && r.subCatName)).toBe(true);
    expect(searchAchievements("成")).toHaveLength(ACHIEVEMENT_SEARCH_LIMIT);
  });
});
