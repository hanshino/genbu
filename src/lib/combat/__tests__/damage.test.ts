import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as d from "../damage";
import { makeAttacker, makeSkill, makeTarget, type Attacker, type Rng, type Skill, type Target } from "../damage";

// 黃金測資：npm run combat:vectors 用 tthol-core 的 Go 公式產生（scripts/combat/vectors.go）。

interface VectorCase {
  fn: string;
  args: unknown[];
  expected: unknown;
  /** Go 記下的 IntN(n) 序列：[n, 結果]。 */
  rng?: [number, number][];
}

const { cases } = JSON.parse(readFileSync(path.join(__dirname, "vectors.json"), "utf-8")) as { cases: VectorCase[] };

/** 照順序重播 Go 的抽籤：randrange(n) 直接回傳，randint(a, b) 是 a + IntN(b − a + 1)；範圍不同就是順序錯了。 */
function replay(calls: [number, number][]): { rng: Rng; left: () => number } {
  let i = 0;
  const take = (n: number): number => {
    const call = calls[i++];
    if (!call || call[0] !== n) throw new Error(`第 ${i} 次抽籤是 IntN(${n})，Go 是 ${call ? `IntN(${call[0]})` : "沒有"}`);
    return call[1];
  };
  return { rng: { randrange: take, randint: (a, b) => a + take(b - a + 1) }, left: () => calls.length - i };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => unknown;

const FUNCTIONS = d as unknown as Record<string, AnyFn>;

describe("對拍 tthol-core", () => {
  const names = [...new Set(cases.map((c) => c.fn))];

  it.each(names.filter((fn) => fn !== "playerHit"))("%s", (fn) => {
    for (const c of cases.filter((x) => x.fn === fn)) {
      expect(FUNCTIONS[fn](...c.args), JSON.stringify(c.args)).toEqual(c.expected);
    }
  });

  const hits = cases.filter((c) => c.fn === "playerHit").map((c) => ({
    ...c, args: c.args as [Attacker, Target, Skill | null], expected: c.expected as [number, number][],
  }));

  it("playerHit：每段傷害、抽籤順序都一樣，涵蓋命中、重擊、未命中", () => {
    expect(new Set(hits.map((c) => c.expected[0][0]))).toEqual(new Set([d.HIT, d.CRIT, d.MISS]));
    for (const c of hits) {
      const { rng, left } = replay(c.rng ?? []);
      expect(d.playerHit(...c.args, rng), JSON.stringify(c.args)).toEqual(c.expected);
      expect(left(), JSON.stringify(c.args)).toBe(0);
    }
  });

  it("damageRange 包住每一次實際打中的總傷害", () => {
    for (const { args, expected } of hits) {
      if (expected[0][0] === d.MISS) continue;
      const [lo, hi] = d.damageRange(...args);
      const total = expected.reduce((s, [, v]) => s + v, 0);
      expect(total >= lo && total <= hi, `${JSON.stringify(args)}: ${total} 不在 ${lo}..${hi}`).toBe(true);
    }
  });
});

it("期望傷害：普攻的重擊必中，沒重擊的才吃命中；技能照命中打折", () => {
  const a = makeAttacker({ level: 100, atk: 1000, matk: 0, hit: 850, crit: 40, weaponType: "SWORD" });
  const t = makeTarget({ level: 100, extraDef: 0, magicDef: 0, baseDodge: 1000 });
  expect(d.expectedDamage(a, t)).toBeCloseTo(0.4 * 2000 + 0.6 * 0.31 * 1000);
  expect(d.landChance(a, t)).toBeCloseTo(40 + 60 * 0.31);
  const blow = makeSkill({ funcDmg: 4, p1: 300 });
  expect(d.expectedDamage({ ...a, matk: 1000, hit: 950 }, t, blow)).toBeCloseTo(0.49 * 3000);
  expect(d.expectedDamage({ ...a, matk: 1000 }, t, blow)).toBe(0);
  expect(d.expectedDamage({ ...a, matk: 1000 }, t, { ...blow, sureHit: true })).toBeCloseTo(3000);
});

// ---------------------------------------------------------------------------
// 官方服實測：黃金測資只保證和 Go 一致，這裡保證公式和遊戲一致。
// ---------------------------------------------------------------------------

const atk = (level: number, a: number, matk: number, kw: Partial<Attacker> = {}): Attacker =>
  makeAttacker({ level, atk: a, matk, hit: 1e6, crit: 0, ...kw });
const target = (level: number, extraDef: number, magicDef = 0): Target =>
  makeTarget({ level, extraDef, magicDef, baseDodge: 0 });
const mob = target(37, 29); // ▲吹箭客

describe("官方服實測的傷害範圍", () => {
  const POISON = makeSkill({ funcDmg: 6, p1: 1300, p2: 450, p3: 150 }); // 毒舌亂神 703 Lv20
  const WHISK = { weaponMin: 660, weaponMax: 679, weaponType: "WHISK", pweaponMin: 824, pweaponMax: 849 };
  const BOW = { weaponMin: 92, weaponMax: 98, weaponType: "BOW", ammo: 23 }; // 木紋手甲 + 十字鏢
  const DAGGER = { weaponMin: 860, weaponMax: 878, weaponType: "DAGGER", wis: 138 };
  const SHURIKEN = makeSkill({ funcDmg: 3, p1: 560, p2: 16 }); // 大手裡劍 263 Lv16
  const STAB = makeSkill({ funcDmg: 10, p1: 2250, p2: 150 }); // 幽冥刺擊 722 Lv20
  const WASP = target(21, 16); // ▲虎頭工蜂 5223

  it.each<[string, Attacker, Target, Skill | null, [number, number]]>([
    ["空手普攻", atk(100, 155, 0), mob, null, [134, 134]],
    ["毒舌亂神 內勁 1212", atk(100, 155, 1212), target(37, 500), POISON, [16438, 16438]],
    ["毒舌亂神 拂塵兩段武器傷害都擲", atk(100, 244, 1722, WHISK), mob, POISON, [34904, 35257]],
    ["手甲普攻加一次暗器，擲到 99", atk(100, 646, 241, BOW), WASP, null, [733, 740]],
    ["幽冥刺擊 玄學在扣防禦前加", atk(189, 1285, 0, DAGGER), target(156, 1539), STAB, [30544, 30727]],
  ])("%s", (_label, a, t, skill, range) => {
    expect(d.damageRange(a, t, skill)).toEqual(range);
  });

  it("暗器在技能上算三次：大手裡劍 4415..4437、影殺每段 818..821、轟天彈最高 5954", () => {
    const a = atk(100, 646, 241, BOW);
    const [lo, hi] = d.damageRange(a, WASP, SHURIKEN);
    expect(lo <= 4415 && hi >= 4437).toBe(true);
    const [slo, shi] = d.damageRange(a, WASP, makeSkill({ funcDmg: 7, p1: 100, p2: 40, p3: 6 }));
    expect(slo <= 6 * 818 && shi >= 6 * 821 && shi - slo < 60).toBe(true);
    expect(d.damageRange({ ...a, ammo: 115 }, WASP, SHURIKEN)[1]).toBe(5954);
  });
});

describe("麒麟（Lv198，tthol-headless 2026-10-15 實測）", () => {
  const kylin = atk(198, 2055, 263, { weaponMin: 1209, weaponMax: 1245, weaponType: "SWORD", wis: 106, str: 154, int: 1 });

  it("絞滅劍陣：玄學項未完全解出，實測比範圍高 4% 以內", () => {
    const skill = makeSkill({ funcDmg: 50, p1: 1000, p2: 240 });
    for (const [wis, hit] of [[106, 67063], [106, 67055], [103, 65702]]) {
      const [, hi] = d.damageRange({ ...kylin, wis }, target(74, 92), skill);
      expect(hi < hit && hit < hi * 1.04, `玄學 ${wis}: ${hi} vs ${hit}`).toBe(true);
    }
  });
});

it("floorDiv 往負無限大取整", () => {
  expect([d.floorDiv(7, 2), d.floorDiv(-7, 2), d.floorDiv(7, -2), d.floorDiv(-6, 3)]).toEqual([3, -4, -4, -2]);
});
