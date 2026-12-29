import { describe, it, expect } from "vitest";
import { physical, type TargetLike } from "@/lib/combat/damage";
import {
  attackerOf,
  expectedNormalDamage,
  expectedSkillDamage,
  hpSpent,
  normalChance,
  panelOf,
  skillChance,
  wisSteps,
  type Attributes,
  type ScoreSkill,
} from "../model";

const alloc = (a: Partial<Attributes>): Attributes => ({ str: 0, pow: 0, vit: 0, agi: 0, dex: 0, wis: 0, ...a });
const skill = (s: Partial<ScoreSkill>): ScoreSkill => ({
  funcDmg: 3, p1: 100, p2: 0, p3: 0, p4: 0, funcHitP1: 0, sureHit: false, spendHp: 0, spendFlag: 0, ...s,
});

// 向量抄自 tthol-emulator go/internal/combat/combat_test.go、wis_test.go、hpspent_test.go（commit 353f2d92）。
describe("對拍 emulator", () => {
  it("普攻命中率：大劍與刀劍、刺各一條曲線；閃躲 0 必中", () => {
    const greatSword = [[977, 5], [528, 29], [464, 79], [448, 84], [240, 89]];
    for (const [dodge, want] of greatSword) expect(normalChance(448, dodge, "GREAT_SWORD"), `${dodge}`).toBe(want);
    expect(normalChance(448, 80, "SWORD")).toBe(90);
    expect([528, 448, 100].map((dodge) => normalChance(448, dodge, "STING"))).toEqual([90, 97, 100]);
    expect(normalChance(1, 0, "STING")).toBe(100);
  });

  it.each([
    [900, 1000, 0, 0],
    [950, 1000, 0, 49],
    [1000, 1000, 0, 98],
    [1000, 1000, 80, 0],
    [1250, 1000, 80, 98],
    [1, 0, 0, 98],
  ])("skillChance(%i, %i, %i) = %i", (hit, dodge, pct, want) => {
    expect(skillChance(hit, dodge, pct)).toBe(want);
  });

  it("func_dmg 17 玄學階", () => {
    expect([0, 15, 25, 95, 100, 105, 123, 133].map(wisSteps)).toEqual([0, 24, 34, 66, 67, 68, 72, 73]);
  });

  it("func_dmg 18 焰一閃：傷害 = 耗掉的體力照扣防禦，物攻和武器不算", () => {
    const xu = skill({ funcDmg: 18, p1: 1050, spendFlag: 1, spendHp: 8 });
    expect(hpSpent(xu, 73660)).toBe(5892); // spend_flag 1 = 上限的 %
    expect(hpSpent(skill({ spendHp: 2000 }), 73660)).toBe(2000);
    expect(physical(5892, 1050, 196, 1320)).toBe(32040);
    const panel = { ...panelOf(512, 200, alloc({ vit: 160 }), {}, "STAFF"), hpMax: 73660 };
    const a = attackerOf(panel, { type: "STAFF", min: 1327, max: 1480, pmin: 0, pmax: 0 });
    const t: TargetLike = { level: 196, extraDef: 1320, magicDef: 99999, baseDodge: 0 };
    expect(expectedSkillDamage({ ...a, atk: 8704 }, t, xu, panel)).toBeCloseTo(0.98 * 32040);
  });
});

describe("期望傷害", () => {
  const panel = panelOf(2, 200, alloc({ str: 160, dex: 40 }), {}, "BLADE");
  const blade = { type: "BLADE", min: 500, max: 600, pmin: 0, pmax: 0 };
  const a = attackerOf(panel, blade);
  const t: TargetLike = { level: 200, extraDef: 1000, magicDef: 1000, baseDodge: 0 };

  it("技能命中比例不到 0.9 全 miss，用毒不看命中", () => {
    const far: TargetLike = { ...t, baseDodge: panel.hit * 2 };
    const blow = skill({ p1: 300 });
    const poison = skill({ funcDmg: 4, p1: 300, sureHit: true });
    expect(expectedSkillDamage(a, far, blow, panel)).toBe(0);
    expect(expectedSkillDamage(a, far, poison, panel)).toBeGreaterThan(0);
    expect(expectedSkillDamage(a, far, poison, panel)).toBe(expectedSkillDamage(a, t, poison, panel));
  });

  it("普攻的重擊必中：命中打不到時只剩重擊那部分", () => {
    const critOnly = expectedNormalDamage(a, { ...t, baseDodge: 100000 });
    expect(critOnly).toBeGreaterThan(0);
    expect(critOnly).toBeLessThan(expectedNormalDamage(a, t));
  });
});

it("面板：命中、重擊公式；手甲的物攻看技巧不看外功", () => {
  const p = panelOf(2, 200, alloc({ dex: 40, wis: 20 }), { hit: 10, critical: 5, dex: 10 }, "BLADE");
  expect(p.hit).toBe(3 * 50 + 200 + 50 + 10); // 3·技巧 + Lv + 50 + 裝備
  expect(p.crit).toBe(1 + 2 + 3 + 5); // 1 + ⌊技巧/25⌋ + ⌊0.15·玄學⌋ + 裝備
  const bow = (str: number) => panelOf(4096, 200, alloc({ str, dex: 100 }), {}, "BOW").atk;
  expect(bow(100)).toBe(bow(0));
  expect(bow(0)).toBeGreaterThan(0);
});
