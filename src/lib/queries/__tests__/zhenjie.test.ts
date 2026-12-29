import { describe, it, expect } from "vitest";
import { getZhenjieBooks } from "../zhenjie";
import { ZHENJIE_BONUSES, zhenjieBonusValue } from "@/configs/zhenjie";
import { distinctLineDistribution, parseZhenjieStars } from "@/lib/zhenjie";

describe("getZhenjieBooks", () => {
  const books = getZhenjieBooks();

  it("每本都解得出星數，八條加成照順序；同星數的強度範圍相同", () => {
    expect(books.length).toBeGreaterThan(0);
    const tokens = ZHENJIE_BONUSES.map((d) => d.token);
    const ranges = new Map<number, string>();
    for (const b of books) {
      expect(b.stars, `#${b.id}`).toBeGreaterThanOrEqual(1);
      expect(b.lineTokens, `#${b.id}`).toEqual(tokens);
      const range = `${b.strengthMin}-${b.strengthMax}`;
      expect(ranges.get(b.stars) ?? range, `#${b.id}`).toBe(range);
      ranges.set(b.stars, range);
    }
    expect(ranges.get(6)).toBe("50-170");
  });

  it("翔龍真解連到自己的技能", () => {
    expect(books.find((b) => b.id === 32748)).toMatchObject({
      stars: 6, skillId: 378, skillName: "翔龍", modCountMin: 2, modCountMax: 4,
    });
  });
});

describe("zhenjie formulas", () => {
  it("加成值無條件捨去，最少 1", () => {
    const [ratio, dmg, hit] = ZHENJIE_BONUSES;
    expect(zhenjieBonusValue(50, ratio)).toBe(62);
    expect(zhenjieBonusValue(170, dmg)).toBe(5950);
    expect(zhenjieBonusValue(104, hit)).toBe(5);
    expect(zhenjieBonusValue(10, hit)).toBe(1);
  });

  it("從說明文字數星星", () => {
    expect(parseZhenjieStars("說明\\n\\n真解效果：★★★")).toBe(3);
    expect(parseZhenjieStars("一般道具")).toBeNull();
  });

  it("8 條等機率抽 2–4 次的不重複條數分布", () => {
    const dist = distinctLineDistribution(2, 4, 8, 125000);
    expect(dist[1]).toBeCloseTo((1 / 8 + 1 / 64 + 8 / 4096) / 3, 10);
    expect(dist[4]).toBeCloseTo(1680 / 4096 / 3, 10);
    expect(dist.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 10);
  });
});
