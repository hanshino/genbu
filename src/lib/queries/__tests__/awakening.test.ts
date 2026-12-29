import { describe, it, expect } from "vitest";
import { getAwakeningPath } from "../awakening";

const stagesOf = (itemId: number) => getAwakeningPath(itemId)!.stages;
const bonusOf = (itemId: number, stage: number, bonusType: string) =>
  stagesOf(itemId).find((s) => s.stage === stage)!.bonuses.find((b) => b.bonusType === bonusType)?.value;

describe("getAwakeningPath", () => {
  it("沒有覺醒路徑的裝備與非裝備回 null", () => {
    // 青銅刀、究極黑布鞋、活絡養生丹、不存在
    for (const id of [20001, 21108, 24003, -1]) expect(getAwakeningPath(id), `${id}`).toBeNull();
  });

  it("上限依裝備自己的路徑，不是一律 20 階；帶出覺醒符名稱，成功率是 0..1", () => {
    expect(getAwakeningPath(20191)?.prefix).toBe("40單手武器"); // 真龍劍
    const stages = stagesOf(20191);
    expect(stages.map((s) => s.stage)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(stages[0].materialName).toMatch(/覺醒符$/);
    expect(stages[0].successProb).toBeCloseTo(1, 5);
    expect(stages[6]).toMatchObject({ money: 70_000, successProb: 0.45 });
    expect(stagesOf(50567).at(-1)!.stage).toBe(20); // 糖果喵喵（坐騎）
  });

  it("主屬性是該階總值；額外屬性從解鎖階開始，往後每一階都算在內", () => {
    expect(bonusOf(20191, 7, "ITEM_BONUS_ATK")).toBe(25);
    expect(bonusOf(20191, 7, "ITEM_BONUS_HP")).toBe(50);
    expect(bonusOf(20191, 1, "ITEM_BONUS_HP")).toBeUndefined();
    // 狩魔兔：+20 本身護勁 40，加上 +10 解鎖的額外護勁 40
    expect(bonusOf(53432, 20, "ITEM_BONUS_MDEF")).toBe(80);
    expect(bonusOf(53432, 9, "ITEM_BONUS_MDEF")).toBe(18);
    const types = stagesOf(50567).map((s) => s.bonuses.map((b) => b.bonusType));
    expect(types.at(-1)!.length).toBeGreaterThan(1);
    for (let i = 1; i < types.length; i++) expect(types[i]).toEqual(expect.arrayContaining(types[i - 1]));
  });
});
