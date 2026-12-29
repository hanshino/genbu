import { describe, it, expect } from "vitest";
import { getAwakeningPath } from "../awakening";

const stageOf = (itemId: number, stage: number) => {
  const found = getAwakeningPath(itemId)?.stages.find((s) => s.stage === stage);
  if (!found) throw new Error(`道具 ${itemId} 沒有 +${stage}`);
  return found;
};

const bonusOf = (itemId: number, stage: number, bonusType: string) =>
  stageOf(itemId, stage).bonuses.find((b) => b.bonusType === bonusType)?.value;

describe("getAwakeningPath", () => {
  it("沒有覺醒路徑的裝備與非裝備回 null", () => {
    expect(getAwakeningPath(20001)).toBeNull(); // 青銅刀
    expect(getAwakeningPath(21108)).toBeNull(); // 究極黑布鞋
    expect(getAwakeningPath(24003)).toBeNull(); // 活絡養生丹
    expect(getAwakeningPath(-1)).toBeNull();
  });

  it("上限依裝備自己的路徑，不是一律 20 階", () => {
    const path = getAwakeningPath(20191); // 真龍劍
    expect(path?.stages.map((s) => s.stage)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(path?.prefix).toBe("40單手武器");
  });

  it("主屬性是該階總值，額外屬性從解鎖階開始出現", () => {
    expect(stageOf(20191, 7)).toMatchObject({ money: 70_000, successProb: 0.45 });
    expect(bonusOf(20191, 7, "ITEM_BONUS_ATK")).toBe(25);
    expect(bonusOf(20191, 7, "ITEM_BONUS_HP")).toBe(50);
    expect(bonusOf(20191, 1, "ITEM_BONUS_HP")).toBeUndefined();
  });

  it("額外屬性解鎖後，往後每一階都算在內", () => {
    const stages = getAwakeningPath(50567)!.stages; // 糖果喵喵
    expect(stages.at(-1)).toMatchObject({ stage: 20, money: 8_000_000, successProb: 0.03 });
    let seen = new Set<string>();
    for (const s of stages) {
      const now = new Set(s.bonuses.map((b) => b.bonusType));
      for (const type of seen) expect(now.has(type)).toBe(true);
      seen = now;
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("飾品與坐騎也有路徑", () => {
    // 狩魔兔：+20 本身護勁 40，加上 +10 解鎖的額外護勁 40
    expect(bonusOf(53432, 20, "ITEM_BONUS_MDEF")).toBe(80);
    expect(bonusOf(53432, 9, "ITEM_BONUS_MDEF")).toBe(18);
    expect(getAwakeningPath(53450)).not.toBeNull(); // 超品龍紋玉珮
  });

  it("帶出覺醒符名稱，成功率換成 0..1", () => {
    const path = getAwakeningPath(21114)!; // 紅凜嬋妖鞋
    expect(path.stages[0].materialName).toMatch(/覺醒符$/);
    expect(path.stages[0].successProb).toBeCloseTo(1, 5);
    for (const s of path.stages) {
      expect(s.successProb).toBeGreaterThan(0);
      expect(s.successProb).toBeLessThanOrEqual(1);
    }
  });
});
