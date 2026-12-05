import { describe, it, expect } from "vitest";
import { BUILDS, BUILD_CATEGORIES, CATEGORY_DEFAULT_BUILD, candidateSkills, learnableLevel, type ScoreSkillDef } from "../builds";
import { makeContext, referenceLoadout, referenceTarget, slotsFor, type GearItem } from "../reference";
import { scoreSlot } from "../score";

const row = (p1: number, learnLevel: number) => ({
  funcDmg: 3, p1, p2: 0, p3: 0, p4: 0, funcHitP1: 0, sureHit: false, spendHp: 0, spendFlag: 0, learnLevel,
});
const def = (id: number, levels: ScoreSkillDef["levels"], extra: Partial<ScoreSkillDef> = {}): ScoreSkillDef => ({
  id, name: `招${id}`, clan: "CLASS_BAD", skillType: 1, funcDmg: 3, levels, ...extra,
});

describe("流派定義", () => {
  it("每個流派都屬於一個類型，每個類型的預設流派都在清單裡", () => {
    const ids = new Set(BUILDS.map((b) => b.id));
    expect(ids.size).toBe(BUILDS.length);
    const categories = new Set(BUILD_CATEGORIES.map((c) => c.id));
    for (const b of BUILDS) expect(categories.has(b.category)).toBe(true);
    for (const c of BUILD_CATEGORIES) {
      const id = CATEGORY_DEFAULT_BUILD[c.id];
      expect(ids.has(id)).toBe(true);
      expect(BUILDS.find((b) => b.id === id)!.category).toBe(c.id);
    }
  });

  it("配點每項不超過 Lv200 上限 160", () => {
    for (const b of BUILDS) for (const v of Object.values(b.alloc)) expect(v).toBeLessThanOrEqual(160);
  });
});

describe("候選主力招", () => {
  const low = def(1, [null, row(300, 50), row(400, 80)]);
  const high = def(2, [null, row(600, 150), row(700, 190)], { upgradesFrom: 1 });
  const other = def(3, [null, row(500, 100)], { skillType: 2 });
  const sel = { clans: ["CLASS_BAD"], skillTypes: [1], funcDmgs: [3] };

  it("學得到的最高等級", () => {
    expect(learnableLevel(high, 160)).toBe(1);
    expect(learnableLevel(high, 200)).toBe(2);
    expect(learnableLevel(high, 100)).toBe(0);
  });

  it("進階版學得到時，低階版不列；學不到時仍用低階版；條件不符的招不列", () => {
    expect(candidateSkills(sel, [low, high, other], 200).map((c) => [c.def.id, c.level])).toEqual([[2, 2]]);
    expect(candidateSkills(sel, [low, high, other], 100).map((c) => [c.def.id, c.level])).toEqual([[1, 2]]);
  });
});

describe("參考角色與分數", () => {
  const build = BUILDS.find((b) => b.id === "bad-blade")!;
  const skills = [def(10, [null, row(800, 1)], { clan: "CLASS_BAD", skillType: 1 })];
  const target = { level: 200, extraDef: 1000, magicDef: 1000, baseDodge: 0 };
  const ctx = makeContext(build, 200, target, skills);
  const gear = (id: number, stats: GearItem["stats"]): GearItem => ({ id, name: `裝${id}`, level: 1, stats });
  const weapon: GearItem = { id: 1, name: "刀", level: 1, stats: {}, weapon: { type: "BLADE", min: 400, max: 500, pmin: 0, pmax: 0 } };
  const horses = [gear(101, { atk: 400 }), gear(102, { atk: 300 }), gear(103, { atk: 200 }), gear(104, { atk: 100 })];

  it("代表怪取等級段中位數，段內沒有就往下找", () => {
    const monsters = [
      { level: 195, extraDef: 100, magicDef: 10, baseDodge: 1 },
      { level: 199, extraDef: 300, magicDef: 30, baseDodge: 3 },
      { level: 200, extraDef: 200, magicDef: 20, baseDodge: 2 },
      { level: 150, extraDef: 9, magicDef: 9, baseDodge: 9 },
    ];
    expect(referenceTarget(monsters, 200)).toEqual({ level: 200, extraDef: 200, magicDef: 20, baseDodge: 2 });
    expect(referenceTarget(monsters, 175)).toEqual({ level: 175, extraDef: 9, magicDef: 9, baseDodge: 9 });
  });

  it("參考裝備每個部位挑第 3 好的", () => {
    const ref = referenceLoadout(ctx, { weapon: [weapon], horse: horses });
    expect(ref.weapon?.id).toBe(1);
    expect(ref.horse?.id).toBe(103);
    expect(slotsFor("BLADE").map((s) => s.key)).toContain("shield");
    expect(slotsFor("BOW").map((s) => s.key)).toContain("ammo");
  });

  it("分數 = (穿上 − 空著) / 參考傷害：越強分數越高，沒屬性為 0，參考那件換算回自己", () => {
    const ref = referenceLoadout(ctx, { weapon: [weapon], horse: horses });
    const { referenceDamage, emptyDamage, scores } = scoreSlot(ctx, ref, "horse", [...horses, gear(105, {})]);
    expect(referenceDamage).toBeGreaterThan(emptyDamage);
    const gain = Object.fromEntries(scores.map((s) => [s.id, s.gain]));
    expect(gain[101]).toBeGreaterThan(gain[102]);
    expect(gain[102]).toBeGreaterThan(gain[103]);
    expect(gain[105]).toBe(0);
    expect(gain[103]).toBeCloseTo((referenceDamage - emptyDamage) / referenceDamage);
    expect(scores.every((s) => s.skill === "招10")).toBe(true);
  });
});
