import { describe, expect, it } from "vitest";
import { heroStarCosts, heroTotalStarCost } from "../hero";

describe("heroStarCosts", () => {
  it("star_up 100：倍率就是分身數", () => {
    expect(heroStarCosts(100)).toEqual([5, 15, 45, 120, 225, 400, 600, 900, 1350, 1600]);
    expect(heroTotalStarCost(100)).toBe(5260);
  });

  it("無條件捨去；遊戲裡實際扣過的兩筆：63 升 2 星花 9、48 升 4 星花 57", () => {
    expect(heroStarCosts(63)[1]).toBe(9);
    expect(heroStarCosts(48)[3]).toBe(57);
  });
});
