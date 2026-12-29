import { describe, it, expect } from "vitest";
import type { TargetLike } from "@/lib/combat/damage";
import {
  attackerOf,
  expectedNormalDamage,
  expectedShadowDamage,
  expectedSkillDamage,
  panelOf,
  shadowBase,
  shadowDamage,
  type Attributes,
  type ScoreSkill,
} from "../model";

const alloc = (a: Partial<Attributes>): Attributes => ({ str: 0, pow: 0, vit: 0, agi: 0, dex: 0, wis: 0, ...a });
const skill = (s: Partial<ScoreSkill>): ScoreSkill => ({
  funcDmg: 3, p1: 100, p2: 0, p3: 0, p4: 0, funcHitP1: 0, sureHit: false, spendHp: 0, spendFlag: 0, ...s,
});

it("焰一閃（func_dmg 18）：傷害 = 耗掉的體力照扣防禦，物攻和武器不算", () => {
  const xu = skill({ funcDmg: 18, p1: 1050, spendFlag: 1, spendHp: 8 }); // spend_flag 1 = 體力上限的 %
  const panel = { ...panelOf(512, 200, alloc({ vit: 160 }), {}, "STAFF"), hpMax: 73660 };
  const a = attackerOf(panel, { type: "STAFF", min: 1327, max: 1480, pmin: 0, pmax: 0 });
  const t: TargetLike = { level: 196, extraDef: 1320, magicDef: 99999, baseDodge: 0 };
  expect(expectedSkillDamage({ ...a, atk: 8704 }, t, xu, panel)).toBeCloseTo(0.98 * 32040);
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

describe("影分身", () => {
  const lv5 = { pct: 90, mult: 150, chance: 85 }; // 幻影分身 Lv5

  it("官方服實測：身法基數與每一下的傷害（身法 186 擬合為 0.9017 × 第一段 + 7192.5，殘差 ≤ 0.5）", () => {
    expect([148, 150, 154, 160, 161, 171, 186].map(shadowBase)).toEqual([45, 45, 46, 46, 46, 47, 48]);
    expect(shadowDamage(3999, lv5, 186)).toBe(10799);
    expect(shadowDamage(1842, lv5, 150)).toBe(8407);
    for (const first of [3900, 4300, 4700]) {
      expect(Math.abs(shadowDamage(first, lv5, 186) - (0.9017 * first + 7192.5))).toBeLessThan(1.5);
    }
  });

  it("期望值：打中（含重擊）才觸發，身法和傷害都會放大", () => {
    const t: TargetLike = { level: 200, extraDef: 0, magicDef: 0, baseDodge: 1000 };
    const a = { ...attackerOf(panelOf(8, 200, alloc({ agi: 186 }), {}, "GREAT_SWORD"), { type: "GREAT_SWORD", min: 0, max: 0, pmin: 0, pmax: 0 }), atk: 4000, crit: 50 };
    // 命中 = 閃躲：打中 50 + 50 × 84% = 92%；第一段期望 0.5 × 8000 + 0.42 × 4000 = 5680
    expect(expectedShadowDamage({ ...a, hit: 1000 }, t, lv5)).toBeCloseTo(0.85 * (0.9 * 5680 + 0.92 * 7200));
    expect(expectedShadowDamage({ ...a, hit: 1000, agi: 201 }, t, lv5)).toBeGreaterThan(expectedShadowDamage({ ...a, hit: 1000 }, t, lv5));
  });
});
