import { expect, it } from "vitest";
import { computeCumulative } from "../awakening-cost";
import type { AwakeningStage } from "@/lib/types/awakening";

const stage = (
  n: number,
  money: number,
  successProb: number,
  materialName = "十星覺醒符",
): AwakeningStage => ({
  stage: n,
  money,
  materialId: 0,
  materialName,
  materialAmount: 1,
  successProb,
  bonuses: [],
});

it("逐階累計：最佳花費直接相加，期望花費除以成功率，材料依名稱加總", () => {
  expect(computeCumulative([])).toEqual([]);
  const out = computeCumulative([
    stage(1, 100_000, 1),
    stage(2, 300_000, 1),
    stage(3, 500_000, 0.5, "突破覺醒符"),
  ]);
  expect(out.map((r) => r.cumulativeBest)).toEqual([100_000, 400_000, 900_000]);
  expect(out.map((r) => r.cumulativeExpected)).toEqual([100_000, 400_000, 1_400_000]);
  expect(out[1].cumulativeMaterials).toEqual({ 十星覺醒符: 2 });
  expect(out[2].cumulativeMaterials).toEqual({ 十星覺醒符: 2, 突破覺醒符: 1 });
  expect(out[2]).toMatchObject({ stage: 3, stageMoney: 500_000, stageProb: 0.5 });
});

it("成功率 0 時期望花費是無限大，不會除以零", () => {
  expect(computeCumulative([stage(1, 1_000_000, 0)])[0].cumulativeExpected).toBe(Infinity);
});
