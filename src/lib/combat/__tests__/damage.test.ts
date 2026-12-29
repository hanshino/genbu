import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as d from "../damage";
import { makeAttacker, makeSkill, makeTarget, type Attacker, type Rng, type Skill, type Target } from "../damage";

// ---------------------------------------------------------------------------
// 黃金測資：scripts/combat/gen_vectors.py 以 Python tthol-combat 產生（npm run combat:vectors）
// ---------------------------------------------------------------------------

interface RngCall {
  method: "randrange" | "randint";
  args: number[];
  ret: number;
}

interface VectorCase {
  fn: string;
  args: unknown[];
  expected: unknown;
  rng?: RngCall[];
}

const { cases } = JSON.parse(readFileSync(path.join(__dirname, "vectors.json"), "utf-8")) as { cases: VectorCase[] };

/** 浮點比較：相對誤差 1e-9。 */
function close(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= 1e-9 * Math.max(Math.abs(actual), Math.abs(expected));
}

/** 重播 Python 記錄下來的抽籤序列，記下實際的方法與參數，回傳記錄的結果。 */
function scriptedRng(calls: RngCall[]): { rng: Rng; seen: RngCall[] } {
  const seen: RngCall[] = [];
  const next = (method: RngCall["method"], args: number[]): number => {
    const want = calls[seen.length];
    if (!want) throw new Error(`多餘的 ${method}(${args}) 呼叫（第 ${seen.length + 1} 次）`);
    seen.push({ method, args, ret: want.ret });
    return want.ret;
  };
  return { rng: { randrange: (stop) => next("randrange", [stop]), randint: (a, b) => next("randint", [a, b]) }, seen };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => unknown;

const FUNCTIONS = d as unknown as Record<string, AnyFn>;

function check(c: VectorCase, label: string) {
  if (c.fn === "playerHit") {
    const { rng, seen } = scriptedRng(c.rng ?? []);
    const [a, t, s] = c.args as [Attacker, Target, Skill | null];
    expect(d.playerHit(a, t, s, rng), label).toEqual(c.expected);
    // 抽籤順序與參數必須和 Python 完全相同
    expect(seen, `${label} rng calls`).toEqual(c.rng);
    return;
  }
  const got = FUNCTIONS[c.fn](...c.args);
  if (c.fn === "expectedDamage") {
    expect(close(got as number, c.expected as number), `${label}: ${got} vs ${c.expected}`).toBe(true);
  } else if (c.fn === "outcomes") {
    const want = c.expected as d.Outcome[];
    const out = got as d.Outcome[];
    const rounded = out.map((o, j) => ({ ...o, p: want[j] && close(o.p, want[j].p) ? want[j].p : o.p }));
    expect(rounded, label).toEqual(want);
  } else {
    expect(got, label).toEqual(c.expected);
  }
}

describe("golden vectors from tthol-combat", () => {
  const names = [...new Set(cases.map((c) => c.fn))];

  it.each(names)("%s", (fn) => {
    cases.filter((c) => c.fn === fn).forEach((c, i) => check(c, `${fn}#${i} args=${JSON.stringify(c.args)}`));
  });

  it("涵蓋全部 18 個移植的函式", () => {
    expect(names).toHaveLength(18);
  });
});

// ---------------------------------------------------------------------------
// 官方服實測：黃金測資只保證和 Python 一致，這裡保證公式和遊戲一致。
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

it("命中 ≥ 閃躲必中，閃躲到 1.5 倍時歸零（使用者實測）", () => {
  expect(d.chance(123, 74)).toBe(100); // Lv13 打波克鼠
  expect(d.chance(270, 1198)).toBe(0); // 伊森打赤焰洞
  expect([100, 125, 150].map((dodge) => d.chance(100, dodge))).toEqual([100, 40, 0]);
  expect(d.chance(317, 111, 87)).toBe(100); // 修羅刀法只算 87% 命中
});

it("floorDiv 往負無限大取整（Python 語意）", () => {
  expect([d.floorDiv(7, 2), d.floorDiv(-7, 2), d.floorDiv(7, -2), d.floorDiv(-6, 3)]).toEqual([3, -4, -4, -2]);
});
