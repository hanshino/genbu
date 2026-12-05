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
describe("命中曲線（emulator NormalChance / SkillChance）", () => {
  it.each([
    [448, 977, "GREAT_SWORD", 5],
    [448, 528, "GREAT_SWORD", 29],
    [448, 464, "GREAT_SWORD", 79],
    [448, 448, "GREAT_SWORD", 84],
    [448, 240, "GREAT_SWORD", 89],
    [448, 80, "SWORD", 90],
    [448, 528, "STING", 90],
    [448, 448, "STING", 97],
    [448, 100, "STING", 100],
  ])("normalChance(%i, %i, %s) = %i", (hit, dodge, weapon, want) => {
    expect(normalChance(hit, dodge, weapon)).toBe(want);
  });

  it.each([
    [800, 1000, 0, 0],
    [900, 1000, 0, 0],
    [950, 1000, 0, 49],
    [1000, 1000, 0, 98],
    [5000, 1000, 0, 98],
    [1000, 1000, 80, 0],
    [1250, 1000, 80, 98],
  ])("skillChance(%i, %i, %i) = %i", (hit, dodge, pct, want) => {
    expect(skillChance(hit, dodge, pct)).toBe(want);
  });

  it("閃躲 0 的怪必中", () => {
    expect(skillChance(1, 0, 0)).toBe(98);
    expect(normalChance(1, 0, "STING")).toBe(100);
  });
});

describe("func_dmg 17 玄學階（emulator WisSteps）", () => {
  it.each([[0, 0], [15, 24], [25, 34], [95, 66], [100, 67], [105, 68], [123, 72], [133, 73]])(
    "wisSteps(%i) = %i",
    (wis, want) => expect(wisSteps(wis)).toBe(want),
  );
});

describe("func_dmg 18 焰一閃", () => {
  const xu = skill({ funcDmg: 18, p1: 1050, spendFlag: 1, spendHp: 8 });

  it("耗掉的體力：spend_flag 1 為上限的 %，否則是固定值", () => {
    expect(hpSpent(xu, 73660)).toBe(5892);
    expect(hpSpent(skill({ spendHp: 2000 }), 73660)).toBe(2000);
  });

  it("傷害 = 耗掉的體力照扣防禦，物攻和武器不算（emulator 32040）", () => {
    expect(physical(5892, 1050, 196, 1320)).toBe(32040);
    const panel = { ...panelOf(512, 200, alloc({ vit: 160 }), {}, "STAFF"), hpMax: 73660 };
    const a = attackerOf(panel, { type: "STAFF", min: 1327, max: 1480, pmin: 0, pmax: 0 });
    const t: TargetLike = { level: 196, extraDef: 1320, magicDef: 99999, baseDodge: 0 };
    expect(expectedSkillDamage({ ...a, atk: 8704 }, t, xu, panel)).toBeCloseTo(0.98 * 32040);
  });
});

describe("期望傷害", () => {
  const panel = panelOf(2, 200, alloc({ str: 160, dex: 40 }), {}, "BLADE");
  const a = attackerOf(panel, { type: "BLADE", min: 500, max: 600, pmin: 0, pmax: 0 });
  const t: TargetLike = { level: 200, extraDef: 1000, magicDef: 1000, baseDodge: 0 };

  it("技能命中比例不到 0.9 全 miss，用毒不看命中", () => {
    const far: TargetLike = { ...t, baseDodge: panel.hit * 2 };
    expect(expectedSkillDamage(a, far, skill({ p1: 300 }), panel)).toBe(0);
    const poison = skill({ funcDmg: 4, p1: 300, sureHit: true });
    expect(expectedSkillDamage(a, far, poison, panel)).toBe(expectedSkillDamage(a, t, poison, panel));
    expect(expectedSkillDamage(a, far, poison, panel)).toBeGreaterThan(0);
  });

  it("普攻的重擊必中：命中打不到時只剩重擊那部分", () => {
    const far: TargetLike = { ...t, baseDodge: 100000 };
    const sure = expectedNormalDamage(a, t);
    const critOnly = expectedNormalDamage(a, far);
    expect(critOnly).toBeGreaterThan(0);
    expect(critOnly).toBeLessThan(sure);
  });

  it("物攻越高，技能傷害不會變少", () => {
    const more = attackerOf({ ...panel, atk: panel.atk + 300 }, { type: "BLADE", min: 500, max: 600, pmin: 0, pmax: 0 });
    const s = skill({ p1: 500 });
    expect(expectedSkillDamage(more, t, s, panel)).toBeGreaterThan(expectedSkillDamage(a, t, s, panel));
  });
});

describe("面板", () => {
  it("命中 = 3·技巧 + Lv + 50 + 裝備；重擊 = 1 + ⌊技巧/25⌋ + ⌊0.15·玄學⌋ + 裝備", () => {
    const p = panelOf(2, 200, alloc({ dex: 40, wis: 20 }), { hit: 10, critical: 5, dex: 10 }, "BLADE");
    expect(p.hit).toBe(3 * 50 + 200 + 50 + 10);
    expect(p.crit).toBe(1 + 2 + 3 + 5);
  });

  it("手甲的物攻看技巧不看外功", () => {
    const bow = panelOf(4096, 200, alloc({ str: 100, dex: 100 }), {}, "BOW");
    const bowNoStr = panelOf(4096, 200, alloc({ dex: 100 }), {}, "BOW");
    expect(bow.atk).toBe(bowNoStr.atk);
    expect(bow.atk).toBeGreaterThan(0);
  });
});
