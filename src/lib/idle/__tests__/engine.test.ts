import { describe, expect, it } from "vitest";
import { DROP_TOTAL, POST_CAST_TICKS, SEARCH_TICKS } from "@/configs/idle";
import { levelPoints } from "@/lib/stat-sim";
import { advance, killExp, resumeIfBlocked, rollLoot } from "../engine";
import { SeededRng } from "../rng";
import type { IdleEvent, IdleMonster } from "../types";
import { LATE_HIT_SKILL, MULTI_HIT_SKILL, makeData, makeState, monster } from "./fixtures";

const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** 事件的 t 是各次 advance 內的位移；把第二段平移 offset 後才能和單次跑的事件逐筆比對。 */
const shift = (events: IdleEvent[], offset: number): IdleEvent[] => events.map((e) => ({ ...e, t: e.t + offset }));
const ofType = <T extends IdleEvent["type"]>(events: IdleEvent[], type: T) =>
  events.filter((e): e is Extract<IdleEvent, { type: T }> => e.type === type);

/** 預設夾具（移花宮拿長劍、身法 1）的普攻：v 180 → 攻速 Lv6 → 35 ticks，命中在 23。 */
const NORMAL_ATTACK_TICKS = 35;
const NORMAL_ATTACK_HIT_TICK = 23;

const only = (id: number, over: Partial<IdleMonster> = {}) => ({
  monsters: { [id]: monster({ ...over, id }) },
  spawns: [{ monsterId: id, weight: 1 }],
});

it("SeededRng：同種子同一串數字，狀態可以接續，randint 含兩端", () => {
  const a = new SeededRng(42);
  const b = new SeededRng(42);
  expect([a.next(), a.randrange(100)]).toEqual([b.next(), b.randrange(100)]);
  expect(new SeededRng(a.state).next()).toBe(a.next());
  expect(new Set(Array.from({ length: 200 }, () => a.randint(3, 5)))).toEqual(new Set([3, 4, 5]));
});

describe("advance 確定性", () => {
  // 所有機制都會發生：施放、擊倒、升級、掉寶、挨打、喝藥、倒地、補貨。
  const data = makeData({
    monsters: {
      5407: monster({
        id: 5407,
        hp: 50,
        dropMoneyMin: 5,
        dropMoneyMax: 30,
        drops: [{ itemId: 26069, weight: DROP_TOTAL / 2 }],
        attack: { damageMin: 17, damageMax: 18, hit: 46, critical: 1, swingTicks: 60 },
      }),
      5408: monster({
        id: 5408,
        hp: 400,
        level: 5,
        attack: { damageMin: 30, damageMax: 60, hit: 300, critical: 10, swingTicks: 72 },
      }),
    },
    potions: { 24001: 50, 24002: 100 },
    shopPotions: [{ itemId: 24002, price: 77 }],
  });
  const start = makeState({ money: 300, restock: { itemId: 24002, keep: 4 }, bag: { 24001: 2 } });

  it("收事件與快轉結果相同、不改動輸入、state 是純 JSON，摘要與事件對得起來", () => {
    const snapshot = json(start);
    const fast = advance(start, 300_000, data);
    const { state, events, summary } = advance(start, 300_000, data, { collectEvents: true });
    expect(start).toEqual(snapshot);
    expect(fast.events).toEqual([]);
    expect(fast.state).toEqual(state);
    expect(fast.summary).toEqual(summary);
    expect(json(state)).toEqual(state);

    const kills = ofType(events, "kill");
    expect(summary).toMatchObject({
      kills: kills.length,
      exp: kills.reduce((s, e) => s + e.exp, 0),
      money: kills.reduce((s, e) => s + e.money, 0),
      levelUps: ofType(events, "level-up").length,
      hits: ofType(events, "hit").length,
      misses: ofType(events, "miss").length,
      potions: ofType(events, "potion").length,
      deaths: ofType(events, "down").length,
    });
    // 這組資料真的走過每一種機制，切段比對才有意義。
    for (const key of ["kills", "levelUps", "potions", "deaths", "bought"] as const) {
      expect(summary[key], key).toBeGreaterThan(0);
    }
    expect(summary.loot["26069"]).toBeGreaterThan(0);
  });

  it.each([1, 60, 179, 181, 2345, 12_345, 99_999])("advance(s, a + b) 等於分兩段跑：a = %i", (a) => {
    const whole = advance(start, a + 150_000, data, { collectEvents: true });
    const first = advance(start, a, data, { collectEvents: true });
    const second = advance(first.state, 150_000, data, { collectEvents: true });
    expect(json(second.state)).toEqual(json(whole.state));
    expect(json([...first.events, ...shift(second.events, a)])).toEqual(json(whole.events));
    for (const key of ["kills", "exp", "deaths", "potions", "bought", "spent"] as const) {
      expect(first.summary[key] + second.summary[key], key).toBe(whole.summary[key]);
    }
  });
});

describe("階段與施放時間軸", () => {
  it("命中在施放的最後一個 tick 也會打到", () => {
    const data = makeData({ skills: [LATE_HIT_SKILL], ...only(5407, { hp: 1 }), levelExp: [0, 1e9] });
    const { events } = advance(makeState({ skillId: 112 }), SEARCH_TICKS + 20, data, { collectEvents: true });
    expect(events.map((e) => [e.type, e.t])).toEqual([
      ["encounter", SEARCH_TICKS],
      ["cast", SEARCH_TICKS],
      ["hit", SEARCH_TICKS + 20],
      ["kill", SEARCH_TICKS + 20],
    ]);
  });

  it("多段招：tick 0 命中在施放當下，第二段在 +8；沒死就在間隔後再施放", () => {
    const data = makeData({ skills: [MULTI_HIT_SKILL], ...only(5407, { hp: 100000 }) });
    const until = SEARCH_TICKS + 79 + POST_CAST_TICKS;
    const { events } = advance(makeState({ skillId: 111 }), until + 1, data, { collectEvents: true });
    expect(events.slice(1, 5).map((e) => [e.type, e.t])).toEqual([
      ["cast", SEARCH_TICKS],
      ["hit", SEARCH_TICKS],
      ["hit", SEARCH_TICKS + 8],
      ["cast", until],
    ]);
  });

  it("多段只判定一次命中：每次施放不是 2 hit 就是 1 miss", () => {
    const data = makeData({ skills: [MULTI_HIT_SKILL], ...only(5407, { hp: 100000, baseDodge: 70 }) });
    const state = makeState({ skillId: 111, attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 4, wis: 1 } });
    const { events } = advance(state, 200_000, data, { collectEvents: true });
    const outcomes = new Set<string>();
    events.slice(0, -2).forEach((e, i) => {
      if (e.type === "cast") outcomes.add(events[i + 1].type === "miss" ? "miss" : `${events[i + 1].type}+${events[i + 2].type}`);
    });
    expect(outcomes).toEqual(new Set(["miss", "hit+hit"]));
  });

  it("怪物在施放中途死亡：後面的命中不計，施放跑完才回到找怪", () => {
    const data = makeData({ skills: [MULTI_HIT_SKILL], ...only(5407, { hp: 1 }) });
    const { events, state, summary } = advance(makeState({ skillId: 111 }), SEARCH_TICKS + 79, data, { collectEvents: true });
    expect(ofType(events, "hit")).toHaveLength(1);
    expect(summary).toMatchObject({ kills: 1, hits: 1, damage: 1 });
    expect(events.at(-1)).toEqual({ t: SEARCH_TICKS + 79, type: "search-start" });
    expect(state.phase).toEqual({ kind: "searching", remaining: SEARCH_TICKS });
  });

  it("沒有可用技能時用普攻：命中在週期的 2/3，週期結束直接揮下一次", () => {
    const data = makeData({ skills: [], ...only(5407, { hp: 99999 }) });
    const { events } = advance(makeState(), SEARCH_TICKS + NORMAL_ATTACK_TICKS + 1, data, { collectEvents: true });
    expect(events[1]).toEqual({ t: SEARCH_TICKS, type: "cast", skillId: null, castTicks: NORMAL_ATTACK_TICKS });
    expect(events[2]).toMatchObject({ t: SEARCH_TICKS + NORMAL_ATTACK_HIT_TICK, type: "hit" });
    expect(events[3]).toMatchObject({ t: SEARCH_TICKS + NORMAL_ATTACK_TICKS, type: "cast" });
  });

  it("依出現權重遇怪；擊倒金錢落在怪的範圍內", () => {
    const spawns = [{ monsterId: 5407, weight: 3 }, { monsterId: 5408, weight: 1 }];
    const { events } = advance(makeState(), 400_000, makeData({ spawns, skills: [] }), { collectEvents: true });
    const met = ofType(events, "encounter");
    const share = met.filter((e) => e.monsterId === 5407).length / met.length;
    expect(share).toBeGreaterThan(0.65);
    expect(share).toBeLessThan(0.85);
    const money = ofType(events, "kill").filter((e) => e.monsterId === 5408).map((e) => e.money);
    expect([Math.min(...money), Math.max(...money)]).toEqual([1, 7]);
  });
});

describe("升級與經驗", () => {
  it("經驗溢出連續升級，每級給 levelPoints 的差，剩餘經驗留在新等級", () => {
    const data = makeData({ skills: [], ...only(5407, { hp: 1, dropExp: 35 }), levelExp: [0, 10, 10, 10, 10, 10, 10] });
    const at = SEARCH_TICKS + NORMAL_ATTACK_HIT_TICK;
    const { state, events, summary } = advance(makeState(), at, data, { collectEvents: true });
    expect(ofType(events, "level-up")).toEqual(
      [2, 3, 4].map((level) => ({ t: at, type: "level-up", level, points: levelPoints(level) - levelPoints(level - 1) })),
    );
    expect(state).toMatchObject({ level: 4, exp: 5, unspentPoints: levelPoints(4) });
    expect(summary).toMatchObject({ levelBefore: 1, levelAfter: 4, pointsGained: levelPoints(4) - levelPoints(1) });
  });

  it("到最高等級後經驗只累積", () => {
    const data = makeData({ skills: [], ...only(5407, { hp: 1, dropExp: 500 }), levelExp: [0, 10, 10] });
    const { state } = advance(makeState(), 100_000, data);
    expect(state.level).toBe(3);
    expect(state.exp).toBeGreaterThan(500);
  });

  it("比怪高 15 級以內拿全額，超過只拿 1；擊殺用的是這個經驗", () => {
    const horse = { level: 3, dropExp: 85 };
    expect([1, 18, 19].map((level) => killExp(level, horse))).toEqual([85, 85, 1]);
    const data = makeData({ skills: [], ...only(5407, { hp: 1 }), levelExp: [0, ...Array(30).fill(1e9)] });
    const { state } = advance(makeState({ level: 19 }), 2_000, data);
    expect(state.stats.kills).toBeGreaterThan(0);
    expect(state.stats.exp).toBe(state.stats.kills);
  });
});

describe("命中不足", () => {
  const hard = makeData({ skills: [], ...only(5407, { baseDodge: 1000 }) });

  it("命中率 0：發出 hit-too-low 並停住；再久也是 O(1)，狀態不變", () => {
    const { state, events, summary } = advance(makeState(), SEARCH_TICKS + 5000, hard, { collectEvents: true });
    expect(events.map((e) => e.type)).toEqual(["encounter", "hit-too-low"]);
    expect(events[1]).toEqual({ t: SEARCH_TICKS, type: "hit-too-low", required: 1000, current: 54 });
    expect(state.phase).toEqual({ kind: "blocked", monsterId: 5407, required: 1000 });
    expect(summary).toMatchObject({ blocked: true, kills: 0 });

    const started = performance.now();
    const after = advance(state, 2_000_000_000, hard).state;
    expect(performance.now() - started).toBeLessThan(200);
    expect([after.phase, after.seed]).toEqual([state.phase, state.seed]);
  });

  it("resumeIfBlocked 重新找怪；沒被擋住的狀態不動", () => {
    const blocked = advance(makeState(), SEARCH_TICKS, hard).state;
    expect(resumeIfBlocked(blocked).phase).toEqual({ kind: "searching", remaining: SEARCH_TICKS });
    expect(resumeIfBlocked(makeState())).toEqual(makeState());
  });

  it("技能的 func_hit_p1 會拉高需求命中：ceil(1000 × 100 / 90)", () => {
    const data = makeData({ skills: [LATE_HIT_SKILL], ...only(5407, { baseDodge: 1000 }) });
    const { events } = advance(makeState({ skillId: 112 }), SEARCH_TICKS, data, { collectEvents: true });
    expect(events.at(-1)).toMatchObject({ type: "hit-too-low", required: 1112 });
  });
});

describe("掉寶", () => {
  const drops = [{ itemId: 26069, weight: DROP_TOTAL / 2 }, { itemId: 26861, weight: DROP_TOTAL / 4 }];

  it("分布照權重，權重總和不到 DROP_TOTAL 的部分是沒掉", () => {
    const rng = new SeededRng(7);
    const rolls = Array.from({ length: 40_000 }, () => rollLoot(drops, rng));
    const share = (id: number | null) => rolls.filter((r) => r === id).length / rolls.length;
    expect(share(26069)).toBeCloseTo(0.5, 1);
    expect(share(26861)).toBeCloseTo(0.25, 1);
    expect(share(null)).toBeCloseTo(0.25, 1);
  });

  it("總和超過 DROP_TOTAL 一定掉；沒有掉寶表不消耗亂數", () => {
    const rng = new SeededRng(1);
    const sure = [{ itemId: 1, weight: DROP_TOTAL }, { itemId: 2, weight: DROP_TOTAL }];
    for (let i = 0; i < 200; i++) expect(rollLoot(sure, rng)).not.toBeNull();
    const before = rng.state;
    expect(rollLoot([], rng)).toBeNull();
    expect(rng.state).toBe(before);
  });

  it("掉到的接在擊倒之後，加進原本的背包，與摘要、累計件數一致", () => {
    const data = makeData(only(5407, { hp: 1, drops }));
    const { state, events, summary } = advance(makeState({ bag: { "26069": 5, "99999": 2 } }), 36_000, data, { collectEvents: true });
    const loots = ofType(events, "loot");
    expect(loots.length).toBeGreaterThan(20);
    for (const e of loots) expect(events[events.indexOf(e) - 1]).toMatchObject({ type: "kill", t: e.t });
    const count = (id: number) => loots.filter((e) => e.itemId === id).length;
    expect(summary.loot).toEqual({ "26069": count(26069), "26861": count(26861) });
    expect(state.bag).toEqual({ "26069": 5 + count(26069), "26861": count(26861), "99999": 2 });
    expect(state.stats.drops).toBe(loots.length);
  });
});
