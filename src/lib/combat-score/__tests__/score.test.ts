import { describe, it, expect } from "vitest";
import { attributeCap } from "@/configs/stat-sim";
import { levelPoints, pointCost } from "@/lib/stat-sim";
import { allocAt, assumedRebirthPoints, BUILDS, BUILD_CATEGORIES, CATEGORY_DEFAULT_BUILD, candidateSkills, shadowCloneAt, learnableLevel, type ScoreSkillDef } from "../builds";
import { evaluate, makeContext, referenceLoadout, referenceTarget, slotsFor, type GearItem } from "../reference";
import { scoreSlot } from "../score";

const row = (p1: number, learnLevel: number) => ({
  funcDmg: 3, p1, p2: 0, p3: 0, p4: 0, funcHitP1: 0, sureHit: false, spendHp: 0, spendFlag: 0, learnLevel,
});
const def = (id: number, levels: ScoreSkillDef["levels"], extra: Partial<ScoreSkillDef> = {}): ScoreSkillDef => ({
  id, name: `招${id}`, clan: "CLASS_BAD", skillType: 1, funcDmg: 3, levels, ...extra,
});

it("流派定義：id 不重複、都屬於一個類型、配點不超過 160；每個類型的預設流派屬於自己", () => {
  const byId = new Map(BUILDS.map((b) => [b.id, b]));
  expect(byId.size).toBe(BUILDS.length);
  const categories = BUILD_CATEGORIES.map((c) => c.id);
  for (const b of BUILDS) {
    expect(categories, b.id).toContain(b.category);
    expect(Math.max(...Object.values(b.alloc)), b.id).toBeLessThanOrEqual(160);
  }
  for (const id of categories) expect(byId.get(CATEGORY_DEFAULT_BUILD[id])?.category).toBe(id);
});

it("配點依等級縮放：總花費不超過可用點數、單項不超過上限，Lv200 就是參考配點", () => {
  const cost = (v: number) => Array.from({ length: v - 1 }, (_, i) => pointCost(i + 2)).reduce((x, y) => x + y, 0);
  for (const b of BUILDS) {
    for (const level of [60, 100, 140, 141, 170, 200]) {
      const alloc = allocAt(b, level);
      const spent = Object.values(alloc).reduce((sum, v) => sum + cost(v), 0);
      expect(spent, `${b.id} Lv${level}`).toBeLessThanOrEqual(levelPoints(level) + assumedRebirthPoints(level));
      expect(Math.max(...Object.values(alloc)), `${b.id} Lv${level}`).toBeLessThanOrEqual(attributeCap(level));
    }
    expect(allocAt(b, 200), b.id).toEqual(b.alloc);
  }
  const blade = BUILDS.find((b) => b.id === "bad-blade")!;
  expect([60, 140].map((lv) => allocAt(blade, lv)).map((x) => [x.str, x.dex, x.pow])).toMatchInlineSnapshot(`
    [
      [
        57,
        13,
        1,
      ],
      [
        99,
        66,
        1,
      ],
    ]
  `);
  expect([140, 141, 158, 175, 200].map(attributeCap)).toEqual([99, 112, 126, 140, 160]);
});

it("影分身取角色等級學得到的最高級，還沒學到為 null", () => {
  const defs = [44, 80, 90, 140].map((learnLevel, i) => ({ name: `分身${i}`, level: i + 1, learnLevel, shadow: { pct: 90, mult: 50, chance: 69 } }));
  expect([40, 60, 89, 100, 200].map((lv) => shadowCloneAt(defs, lv)?.learnLevel ?? null)).toEqual([null, 44, 80, 90, 140]);
});

it("候選主力招：進階版學得到就不列低階版，學不到仍用低階版；條件不符的不列", () => {
  const low = def(1, [null, row(300, 50), row(400, 80)]);
  const high = def(2, [null, row(600, 150), row(700, 190)], { upgradesFrom: 1 });
  const other = def(3, [null, row(500, 100)], { skillType: 2 });
  expect([100, 160, 200].map((level) => learnableLevel(high, level))).toEqual([0, 1, 2]);
  const candidates = (level: number) =>
    candidateSkills({ clans: ["CLASS_BAD"], skillTypes: [1], funcDmgs: [3] }, [low, high, other], level).map((c) => [c.def.id, c.level]);
  expect(candidates(200)).toEqual([[2, 2]]);
  expect(candidates(100)).toEqual([[1, 2]]);
});

describe("參考角色與分數", () => {
  const build = BUILDS.find((b) => b.id === "bad-blade")!;
  const target = { level: 200, extraDef: 1000, magicDef: 1000, baseDodge: 0 };
  const ctx = makeContext(build, 200, target, [def(10, [null, row(800, 1)])]);
  const gear = (id: number, stats: GearItem["stats"]): GearItem => ({ id, name: `裝${id}`, level: 1, stats });
  const weapon: GearItem = { ...gear(1, {}), weapon: { type: "BLADE", min: 400, max: 500, pmin: 0, pmax: 0 } };
  const horses = [gear(101, { atk: 400 }), gear(102, { atk: 300 }), gear(103, { atk: 200 }), gear(104, { atk: 100 })];
  const ref = referenceLoadout(ctx, { weapon: [weapon], horse: horses });

  it("代表怪取等級段中位數，段內沒有就往下找", () => {
    const mob = (level: number, n: number) => ({ level, extraDef: n * 100, magicDef: n * 10, baseDodge: n });
    const monsters = [mob(195, 1), mob(199, 3), mob(200, 2), mob(150, 9)];
    expect(referenceTarget(monsters, 200)).toEqual(mob(200, 2));
    expect(referenceTarget(monsters, 175)).toEqual({ ...mob(150, 9), level: 175 });
  });

  it("參考裝備每個部位挑第 3 好的；刀有盾格、手甲有彈藥格", () => {
    expect([ref.weapon?.id, ref.horse?.id]).toEqual([1, 103]);
    expect(slotsFor("BLADE").map((s) => s.key)).toContain("shield");
    expect(slotsFor("BOW").map((s) => s.key)).toContain("ammo");
  });

  it("分數 = (穿上 − 空著) / 參考傷害：越強分數越高，沒屬性為 0", () => {
    const { referenceDamage, emptyDamage, scores } = scoreSlot(ctx, ref, "horse", [...horses, gear(105, {})]);
    expect(referenceDamage).toBeGreaterThan(emptyDamage);
    const gain = Object.fromEntries(scores.map((s) => [s.id, s.gain]));
    expect(gain[101]).toBeGreaterThan(gain[102]);
    expect(gain[102]).toBeGreaterThan(gain[103]);
    expect(gain[103]).toBeCloseTo((referenceDamage - emptyDamage) / referenceDamage);
    expect(gain[105]).toBe(0);
    expect(new Set(scores.map((s) => s.skill))).toEqual(new Set(["招10"]));
  });
});

it("命中剛好夠：命中裝不加分；普攻流沒重擊時只有 84%，重擊裝加的比「多打一倍」多；技能流重擊不加分", () => {
  const target = { level: 200, extraDef: 0, magicDef: 0, baseDodge: 5000 };
  const weapon: GearItem = { id: 1, name: "武器", level: 1, stats: {}, weapon: { type: "", min: 1000, max: 1000, pmin: 0, pmax: 0 } };
  const gainOf = (id: string, stats: GearItem["stats"]) => {
    const ctx = makeContext(BUILDS.find((b) => b.id === id)!, 200, target, [def(10, [null, row(800, 1)])], { enoughHit: true });
    const base = evaluate(ctx, { weapon }).damage;
    return evaluate(ctx, { weapon, horse: { id: 2, name: "馬", level: 1, stats } }).damage / base - 1;
  };
  expect([gainOf("sky-crit", { hit: 500 }), gainOf("bad-blade", { hit: 500 }), gainOf("bad-blade", { critical: 20 })]).toEqual([0, 0, 0]);
  // 爆刀面板重擊 1%：(0.01 × 2 + 0.99 × 0.84) → (0.21 × 2 + 0.79 × 0.84)
  expect(gainOf("sky-crit", { critical: 20 })).toBeCloseTo((0.42 + 0.79 * 0.84) / (0.02 + 0.99 * 0.84) - 1);
});
