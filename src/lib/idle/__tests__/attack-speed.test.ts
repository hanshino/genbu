import { describe, expect, it } from "vitest";
import { attackSpeedBase, attackSpeedLevel, swingHitTick, swingPeriodSeconds, swingTicks } from "@/lib/attack-speed";
import { buildCombatant } from "../character";
import { SWORD, makeData, makeState } from "./fixtures";

describe("攻速等級（tthol-emulator attack_speed.py）", () => {
  it("空手：客戶端實測 身法 8→7、37→8、78→10、144→12、186→14", () => {
    expect([8, 37, 78, 144, 186].map((agi) => attackSpeedLevel(null, 1, agi))).toEqual([7, 8, 10, 12, 14]);
  });

  it("基礎值依武器與門派；盾不在表裡", () => {
    const novice = ["BLADE", "SWORD", "STING", "ROD", "GREAT_SWORD", null].map((type) => attackSpeedBase(type, 1));
    expect(novice).toEqual([170, 175, 180, 170, 175, 185]);
    expect([attackSpeedBase("SWORD", 4), attackSpeedBase("BLADE", 2), attackSpeedBase("STING", 8)]).toEqual([180, 175, 185]);
    expect(attackSpeedBase("SHIELD", 1)).toBeNull();
  });

  it("裝備加成加在階梯等級上，夾在 1–14（前兩筆是遊戲實測）", () => {
    expect(attackSpeedLevel("GREAT_SWORD", 8, 186, 1)).toBe(14);
    expect(attackSpeedLevel("SWORD", 4, 8, 1)).toBe(7);
    expect([0, 1, -9].map((bonus) => attackSpeedLevel("BLADE", 1, 1, bonus))).toEqual([5, 6, 1]);
  });
});

it("揮擊週期：Lv1 約 0.853 秒、Lv14 約 0.16 秒，換成 ticks 四捨五入，命中在 2/3", () => {
  expect(swingPeriodSeconds(1)).toBeCloseTo(0.853, 3);
  expect(swingPeriodSeconds(14)).toBeCloseTo(0.16, 5);
  expect([1, 5, 6, 14].map(swingTicks)).toEqual([51, 38, 35, 10]);
  expect([51, 38, 35, 10].map(swingHitTick)).toEqual([34, 25, 23, 7]);
});

it("放置角色的普攻吃身法、門派與武器的攻速加成", () => {
  const attack = (sectId: 1 | 2 | 4, agi: number, bonus = 0, typeName = "BLADE") =>
    buildCombatant(
      makeState({ sectId, attributes: { str: 1, pow: 1, vit: 1, agi, dex: 1, wis: 1 } }),
      makeData({ sectId, weapon: { ...SWORD, typeName, stats: { attack_speed: bonus } } }),
    ).normalAttack;
  expect([1, 10, 30].map((agi) => attack(1, agi).level)).toEqual([5, 5, 6]);
  expect(attack(1, 1)).toMatchObject({ castTicks: 38, hitTick: 25 });
  expect([attack(1, 1, 0, "SWORD").level, attack(4, 1, 0, "SWORD").level]).toEqual([5, 6]); // 移花宮的劍比入門弟子快一級
  expect(attack(1, 1, 1).level).toBe(6);
});
