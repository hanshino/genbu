import { describe, expect, it } from "vitest";
import {
  optimizeHeroTeams,
  pushBoundedTop,
  suggestHeroAdditions,
  type BoundedTopEntry,
  type HeroBonusKey,
  type HeroTeamResult,
  type OptimizeInput,
} from "../hero-team-optimizer";
import type { HeroCombination, HeroSummary } from "@/lib/types/hero";

function heroes(...ids: number[]): HeroSummary[] {
  return ids.map((id) => ({
    id,
    groupId: "1",
    name: `英雄${id}`,
    starUp: 0,
    combinationCount: 0,
  }));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** 預設八項皆為 null，只覆寫指定欄位，模擬 hero_connect 的 nullable 加成。 */
function combo(
  id: number,
  memberIds: number[],
  bonus: Partial<Record<HeroBonusKey, number>> = {},
): HeroCombination {
  const none = {
    hp: null,
    mp: null,
    atk: null,
    matk: null,
    def: null,
    mdef: null,
    dodge: null,
    hit: null,
  };
  return {
    id,
    name: `組合${id}`,
    help: "",
    heroCount: memberIds.length,
    members: memberIds.map((heroId, i) => ({ slot: i + 1, heroId, name: `英雄${heroId}` })),
    bonus: { ...none, ...bonus },
  };
}

/** 主英雄固定 1、目標固定物攻，各測試只寫有差的部分。 */
function optimize(
  roster: HeroSummary[],
  combinations: HeroCombination[],
  slots: number,
  extra: Partial<OptimizeInput> = {},
): HeroTeamResult[] {
  return optimizeHeroTeams({
    heroes: roster,
    combinations,
    mainHeroId: 1,
    slots: slots as OptimizeInput["slots"],
    target: "atk",
    ...extra,
  });
}

const companionsOf = (results: HeroTeamResult[]) => results.map((r) => r.companionIds);

describe("optimizeHeroTeams", () => {
  it("主英雄不存在、slots 不在 1–4、人數不足時回傳空結果", () => {
    const roster = heroes(1, 2, 3);
    const combos = [combo(1, [1, 2], { atk: 10 })];
    expect(optimize(roster, combos, 1, { mainHeroId: 99 })).toEqual([]);
    for (const slots of [0, 5, 1.5]) expect(optimize(roster, combos, slots)).toEqual([]);
    expect(optimize(roster, combos, 4)).toEqual([]);
    expect(optimize(roster, combos, 2, { availableHeroIds: [2] })).toEqual([]);
  });

  it("全員在隊伍才觸發連結，沒有觸發任何連結的隊伍不列入", () => {
    const roster = heroes(1, 2, 3);
    const combos = [combo(1, [1, 2, 3], { atk: 100 })];
    expect(optimize(roster, combos, 1)).toEqual([]);
    expect(companionsOf(optimize(roster, combos, 2))).toEqual([[2, 3]]);
  });

  it("只由相惜英雄湊成的連結也計入，與主英雄連結分組並依 id 排序", () => {
    const [top] = optimize(
      heroes(1, 2, 3),
      [combo(9, [1, 3], { atk: 1 }), combo(4, [1, 2], { atk: 1 }), combo(7, [2, 3], { atk: 50 })],
      2,
    );
    expect(top.mainHeroLinks.map((c) => c.id)).toEqual([4, 9]);
    expect(top.companionLinks.map((c) => c.id)).toEqual([7]);
    expect(top.targetScore).toBe(52);
  });

  it("availableHeroIds 限制相惜英雄，主英雄沒勾也保留、勾了也不會變成相惜英雄", () => {
    const roster = heroes(1, 2, 3, 4);
    const combos = [combo(1, [1, 2], { atk: 10 }), combo(2, [1, 4], { atk: 999 })];
    expect(companionsOf(optimize(roster, combos, 1))).toEqual([[4], [2]]);
    expect(companionsOf(optimize(roster, combos, 1, { availableHeroIds: [2, 3] }))).toEqual([[2]]);
    expect(companionsOf(optimize(roster, combos, 1, { availableHeroIds: [1, 2] }))).toEqual([[2]]);
  });

  it("八項各自累加、null 當 0，target 只決定排序分數", () => {
    const [top] = optimize(
      heroes(1, 2, 3),
      [
        combo(1, [1, 2], { hp: 1, mp: 2, atk: 3, matk: 4, def: 5, mdef: 6, dodge: 7 }),
        combo(2, [2, 3], { hp: 10, mp: 20, atk: 30, matk: 40, def: 50, mdef: 60, hit: 80 }),
      ],
      2,
      { target: "mdef" },
    );
    expect(top.totals).toEqual({
      hp: 11,
      mp: 22,
      atk: 33,
      matk: 44,
      def: 55,
      mdef: 66,
      dodge: 7,
      hit: 80,
    });
    expect(top.targetScore).toBe(66);
  });

  it("最多 10 筆，分數高的在前；同分依英雄 id 數值排，不是字串", () => {
    const companions = range(2, 20);
    const tied = companions.map((id) => combo(id, [1, id], { atk: id === 20 ? 50 : 42 }));
    expect(companionsOf(optimize(heroes(1, ...companions), tied, 1))).toEqual(
      [20, ...range(2, 10)].map((id) => [id]),
    );
  });
});

/** 直接全組合掃描，不共用 optimizer 的任何內部邏輯。 */
function bruteForce(combinations: HeroCombination[], pool: number[], slots: number) {
  const out: { ids: number[]; score: number }[] = [];
  const walk = (start: number, picked: number[]) => {
    if (picked.length < slots) {
      for (let i = start; i < pool.length; i++) walk(i + 1, [...picked, pool[i]]);
      return;
    }
    const hit = combinations.filter((c) =>
      c.members.every((m) => m.heroId === 1 || picked.includes(m.heroId)),
    );
    if (hit.length > 0) {
      out.push({ ids: picked, score: hit.reduce((s, c) => s + (c.bonus.atk ?? 0), 0) });
    }
  };
  walk(0, []);
  // 掃描順序就是 id 遞增，穩定排序後同分自然照 id 排。
  return out.sort((a, b) => b.score - a.score).slice(0, 10);
}

it.each([2, 4])("slots=%i 與暴力掃描結果一致（含受限名冊）", (slots) => {
  const combinations = [
    combo(1, [1, 2], { atk: 12, hp: 100 }),
    combo(2, [1, 3], { atk: 8, def: 3 }),
    combo(3, [2, 3], { atk: 20 }),
    combo(4, [4, 5], { atk: 20, mp: 7 }),
    combo(5, [1, 4, 5], { atk: 5 }),
    combo(6, [3, 6, 7], { atk: 14, dodge: 2 }),
    combo(7, [2, 5, 8], { hit: 9 }),
    combo(8, [1, 6, 7, 8], { atk: 30 }),
    combo(9, [5, 9], { atk: 12 }),
    combo(10, [6, 8], { atk: 6 }),
  ];
  const roster = heroes(...range(1, 9));
  for (const pool of [range(2, 9), [2, 3, 5, 6, 8]]) {
    const actual = optimize(roster, combinations, slots, { availableHeroIds: pool });
    expect(actual.map((r) => ({ ids: r.companionIds, score: r.targetScore }))).toEqual(
      bruteForce(combinations, pool, slots),
    );
  }
});

describe("pushBoundedTop", () => {
  it("長度不超過 k，排不進榜的丟掉；k 為 0 時不保存", () => {
    const top: BoundedTopEntry[] = [];
    for (const score of [5, 9, 1, 7, 9, 0]) pushBoundedTop(top, { score, idx: [score] }, 3);
    expect(top.map((e) => e.score)).toEqual([9, 9, 7]);
    expect(pushBoundedTop([], { score: 999, idx: [0] }, 0)).toEqual([]);
  });
});

describe("suggestHeroAdditions", () => {
  function suggest(
    roster: HeroSummary[],
    combinations: HeroCombination[],
    slots: OptimizeInput["slots"],
    availableHeroIds: number[],
    limit?: number,
  ) {
    return suggestHeroAdditions({
      heroes: roster,
      combinations,
      mainHeroId: 1,
      slots,
      target: "atk",
      availableHeroIds,
      limit,
    });
  }

  it("依增幅排序並列出解鎖的連結；增幅不為正、或還缺兩位的不建議", () => {
    const combos = [
      combo(1, [1, 2], { atk: 50 }),
      combo(2, [1, 3], { atk: 20 }),
      combo(3, [2, 17], { atk: 400 }),
      combo(4, [1, 12], { atk: 90 }),
      combo(5, [3, 18], { atk: 5 }), // 換進 18 反而變低
      combo(6, [10, 11], { atk: 999 }), // 兩位都沒有，補一位湊不齊
      combo(7, [1, 2, 15], { atk: 120 }),
    ];
    const roster = heroes(1, 2, 3, ...range(10, 18));
    const all = suggest(roster, combos, 2, [1, 2, 3]);
    expect(all.map((s) => [s.heroId, s.gain])).toEqual([
      [17, 380],
      [15, 100],
      [12, 70],
    ]);
    expect(all[0].unlocked.map((c) => c.id)).toEqual([3]);
    expect(suggest(roster, combos, 2, [1, 2, 3], 1).map((s) => s.heroId)).toEqual([17]);
  });

  it("目前湊不出任何連結時沒有比較基準，回傳空陣列", () => {
    expect(suggest(heroes(1, 2, 3), [combo(1, [2, 3], { atk: 10 })], 1, [1, 2])).toEqual([]);
  });

  it("主英雄不在名冊裡也不會被當成建議", () => {
    const combos = [combo(1, [1, 2], { atk: 10 }), combo(2, [1, 2, 3], { atk: 500 })];
    const result = suggest(heroes(1, 2, 3, 4), combos, 2, [2, 4]);
    expect(result.map((s) => s.heroId)).toEqual([3]);
  });
});
