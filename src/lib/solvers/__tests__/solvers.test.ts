import { describe, it, expect } from "vitest";
import { solveForestMatrix, ROOM_NAMES, GRID_LAYOUT } from "../forest-matrix";
import { solveMagicTriangle } from "../god-quest";
import { solveSevenStar, sevenStarToNumber } from "../seven-star";

type Input = Parameters<typeof solveForestMatrix>[0];
type Known = [Input["known"][number]["room"], number];
const solve = (sum: number, [r1, v1]: Known, [r2, v2]: Known) =>
  solveForestMatrix({ sum: sum as Input["sum"], known: [{ room: r1, value: v1 }, { room: r2, value: v2 }] });

/** 照畫面九宮格的順序取出九格。 */
const board = (r: ReturnType<typeof solve>) => {
  if (!r.ok) throw new Error(r.reason);
  return GRID_LAYOUT.map((room) => r.cells[room]);
};

describe("160 迷霧森林九宮格", () => {
  it.each<[number, Known, Known, number[]]>([
    [15, ["魁", 4], ["阜", 2], [4, 3, 8, 9, 5, 1, 2, 7, 6]],
    [12, ["魁", 3], ["阜", 5], [3, 6, 3, 4, 4, 4, 5, 2, 5]],
    [12, ["魁", 4], ["晶", 4], [4, 4, 4, 4, 4, 4, 4, 4, 4]],
    [12, ["晶", 6], ["阜", 5], [1, 8, 3, 6, 4, 2, 5, 0, 7]], // 0 是合法的格子
  ])("和 %i，已知 %j、%j", (sum, a, b, expected) => {
    const g = board(solve(sum, a, b));
    const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    for (const line of lines) expect(line.reduce((s, i) => s + g[i], 0), `${line}`).toBe(sum);
    expect(g).toEqual(expected);
  });

  it.each<[string, number, Known, Known]>([
    ["invalid_sum", 18, ["魁", 4], ["岡", 6]],
    ["invalid_value", 15, ["魁", 4], ["岡", 10]],
    ["same_room", 15, ["魁", 4], ["魁", 6]],
    ["center_known", 15, ["帝", 5], ["魁", 4]],
    ["redundant_pair", 15, ["魁", 3], ["岡", 7]], // 對稱的兩格，數字相符也有無限多解
    ["no_valid_solution", 12, ["魁", 1], ["阜", 9]],
  ])("%s", (reason, sum, a, b) => {
    expect(solve(sum, a, b)).toEqual({ ok: false, reason });
  });

  it("畫面排列照遊戲的九鼎方位（玩家回報過轉置錯誤）", () => {
    expect(GRID_LAYOUT.join("")).toBe("魁寶牡晶帝蒼阜彤岡");
    expect([...GRID_LAYOUT].sort()).toEqual([...ROOM_NAMES].sort());
  });
});

describe("180 神之試煉三角", () => {
  it.each([[19, 1], [20, 2]])("和 %i、漏出 %i：三邊相等、1–9 各用一次、解不重複", (sum, leak) => {
    const r = solveMagicTriangle(sum, leak);
    if (!r.ok) throw new Error(r.reason);
    expect(r.solutions.length).toBeGreaterThan(0);
    const keys = r.solutions.map((s) => [s.T, s.u1, s.u2, s.BL, s.m1, s.m2, s.BR, s.p2, s.p1]);
    expect(new Set(keys.map(String)).size).toBe(keys.length);
    for (const s of r.solutions) {
      expect(s.u1).toBe(leak);
      expect([s.T + s.u1 + s.u2 + s.BL, s.T + s.p1 + s.p2 + s.BR, s.BL + s.m1 + s.m2 + s.BR]).toEqual([sum, sum, sum]);
    }
    for (const key of keys) expect(key.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("遊戲不會問的和、超出範圍的數字", () => {
    for (const sum of [16, 18, 22, 24]) expect(solveMagicTriangle(sum, 1)).toEqual({ ok: false, reason: "invalid_sum" });
    for (const leak of [0, 10]) expect(solveMagicTriangle(19, leak)).toEqual({ ok: false, reason: "invalid_leak" });
  });
});

it("175 七星：第一顆是最低位，0–127 都能轉回原數字", () => {
  expect(solveSevenStar(5)).toEqual([true, false, true, false, false, false, false]);
  for (let n = 0; n <= 127; n++) expect(sevenStarToNumber(solveSevenStar(n))).toBe(n);
});
