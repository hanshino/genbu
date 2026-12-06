import { describe, expect, it } from "vitest";
import {
  DOWN_TICKS,
  IDLE_DEFAULT_RESTOCK,
  IDLE_RESTOCK_MAX,
  POTION_THRESHOLD_PCT,
  REGEN_TICKS,
  REVIVE_PCT,
  SEARCH_TICKS,
} from "@/configs/idle";
import { physical } from "@/lib/combat/damage";
import { buildCombatant, wornGear } from "../character";
import { advance, clampHp, restockTarget } from "../engine";
import type { IdleData, IdleEvent, IdleGearInfo, IdleMonster, IdleState } from "../types";
import { makeData, makeState, monster } from "./fixtures";

const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const shift = (events: IdleEvent[], offset: number): IdleEvent[] => events.map((e) => ({ ...e, t: e.t + offset }));

/** 會反擊、打不死的怪（角色打不倒它，整段都在戰鬥）。 */
const brute = (attack: Partial<NonNullable<IdleMonster["attack"]>> = {}, over: Partial<IdleMonster> = {}) =>
  monster({
    id: 9001,
    hp: 10_000_000,
    attack: { damageMin: 5, damageMax: 5, hit: 10_000, critical: 0, swingTicks: 60, ...attack },
    ...over,
  });

function arena(m: IdleMonster, over: Partial<IdleData> = {}): IdleData {
  return makeData({ skills: [], monsters: { [m.id]: m }, spawns: [{ monsterId: m.id, weight: 1 }], ...over });
}

const hpMaxOf = (state: IdleState, data: IdleData) => buildCombatant(state, data).hpMax;
const blows = (events: IdleEvent[]) => events.filter((e) => e.type === "struck" || e.type === "dodged");

describe("怪物反擊", () => {
  it("遇怪後每 swingTicks 出手一次，找怪中不會被打", () => {
    const data = arena(brute());
    const { events } = advance(makeState(), SEARCH_TICKS + 60 * 10, data, { collectEvents: true });
    const times = blows(events).map((e) => e.t);
    expect(times).toEqual(Array.from({ length: 10 }, (_, i) => SEARCH_TICKS + 60 * (i + 1)));
  });

  it("挨打扣體力，struck 事件帶挨打後的體力，存檔記住目前體力", () => {
    const data = arena(brute());
    const state = makeState();
    const max = hpMaxOf(state, data);
    const { events, state: next } = advance(state, SEARCH_TICKS + 60 * 5, data, { collectEvents: true });
    const struck = events.filter((e) => e.type === "struck");
    expect(struck.length).toBeGreaterThan(0);
    let hp = max;
    for (const e of struck) {
      if (e.type !== "struck") continue;
      hp -= e.damage;
      expect(e.hp).toBe(hp);
    }
    expect(next.hp).toBe(hp);
  });

  it("傷害照減傷公式：防禦越高打越少，至少 1", () => {
    const data = arena(brute({ damageMin: 20, damageMax: 20 }));
    const state = makeState();
    const { defender } = buildCombatant(state, data);
    const { events } = advance(state, SEARCH_TICKS + 60 * 20, data, { collectEvents: true });
    for (const e of events) {
      if (e.type === "struck") {
        expect(e.damage).toBe(physical(20, e.kind === "crit" ? 200 : 100, defender.level, defender.def, 0, true));
      }
    }
  });

  it("舊存檔沒有體力 = 滿的；超過上限截到上限", () => {
    const data = arena(brute({ hit: 0 }));
    const state = makeState();
    const max = hpMaxOf(state, data);
    expect(advance(state, 0, data).state.hp).toBe(max);
    expect(advance(makeState({ hp: max + 500 }), 0, data).state.hp).toBe(max);
    expect(clampHp(undefined, 99)).toBe(99);
    expect(clampHp(Number.NaN, 99)).toBe(99);
    expect(clampHp(-5, 99)).toBe(0);
  });
});

describe("自然回復", () => {
  it("每 REGEN_TICKS 回上限 1 %（至少 1），不超過上限", () => {
    const data = arena(brute({ hit: 0 }, { attack: null }));
    const state = makeState({ hp: 10 });
    const max = hpMaxOf(state, data);
    const per = Math.max(1, Math.floor(max / 100));
    expect(advance(state, REGEN_TICKS - 1, data).state.hp).toBe(10);
    expect(advance(state, REGEN_TICKS, data).state.hp).toBe(10 + per);
    expect(advance(state, REGEN_TICKS * 3, data).state.hp).toBe(10 + 3 * per);
    expect(advance(makeState({ hp: max - 1 }), REGEN_TICKS, data).state.hp).toBe(max);
  });

  it("計時跨 advance 接得上（regenIn 存在存檔裡）", () => {
    const data = arena(brute({}, { attack: null }));
    const state = makeState({ hp: 10 });
    let cur = state;
    for (let i = 0; i < 9; i++) cur = advance(cur, REGEN_TICKS / 3, data).state;
    expect(cur.hp).toBe(advance(state, REGEN_TICKS * 3, data).state.hp);
  });
});

describe("自動喝藥", () => {
  const potionData = (m: IdleMonster) => arena(m, { potions: { 24016: 30, 24017: 10 } });

  it("挨打後低於門檻喝一瓶回最多的藥，背包扣一瓶", () => {
    // 重擊必中；傷害 1 打防禦 3 的 Lv1 角色，重擊後還是 1。
    const data = potionData(brute({ damageMin: 1, damageMax: 1, critical: 100 }));
    const base = makeState();
    const max = hpMaxOf(base, data);
    // 剛好在門檻上：挨一下 1 點就跌破
    const atLine = Math.ceil((max * POTION_THRESHOLD_PCT) / 100);
    const state = makeState({ hp: atLine, bag: { 24016: 2, 24017: 5 } });
    const { events, state: next, summary } = advance(state, SEARCH_TICKS + 60, data, { collectEvents: true });
    const drink = events.find((e) => e.type === "potion");
    expect(blows(events)[0]).toMatchObject({ type: "struck", damage: 1 });
    expect(drink).toMatchObject({ type: "potion", itemId: 24016, heal: 30, left: 1 });
    expect(next.bag).toEqual({ 24016: 1, 24017: 5 });
    expect(next.hp).toBe(atLine - 1 + 30);
    expect(summary.potions).toBe(1);
    expect(next.stats.potions).toBe(1);
  });

  it("體力在門檻以上不喝；喝完最後一瓶從背包拿掉；沒藥就不喝", () => {
    const data = potionData(brute({ damageMin: 1, damageMax: 1 }));
    const max = hpMaxOf(makeState(), data);
    const high = advance(makeState({ bag: { 24016: 1 } }), SEARCH_TICKS + 600, data, { collectEvents: true });
    expect(high.events.some((e) => e.type === "potion")).toBe(false);

    const low = makeState({ hp: Math.floor(max / 10), bag: { 24016: 1 } });
    const r = advance(low, SEARCH_TICKS + 600, data, { collectEvents: true });
    expect(r.events.filter((e) => e.type === "potion")).toHaveLength(1);
    expect(r.state.bag).toEqual({});

    const none = advance(makeState({ hp: Math.floor(max / 10) }), SEARCH_TICKS + 600, data, { collectEvents: true });
    expect(none.events.some((e) => e.type === "potion")).toBe(false);
  });
});

describe("倒地與復活", () => {
  const killer = brute({ damageMin: 99_999, damageMax: 99_999, critical: 100 });

  it("體力歸零倒地，DOWN_TICKS 後以 REVIVE_PCT % 復活接著找怪；倒地中不回血也不被打", () => {
    const data = arena(killer);
    const state = makeState();
    const max = hpMaxOf(state, data);
    const hitAt = SEARCH_TICKS + 60;
    const { events, state: next, summary } = advance(state, hitAt + DOWN_TICKS + 10, data, { collectEvents: true });
    const down = events.find((e) => e.type === "down");
    const revive = events.find((e) => e.type === "revive");
    expect(down).toMatchObject({ t: hitAt, monsterId: killer.id });
    expect(revive).toMatchObject({ t: hitAt + DOWN_TICKS, hp: Math.max(1, Math.floor((max * REVIVE_PCT) / 100)) });
    expect(blows(events).filter((e) => e.t > hitAt)).toEqual([]);
    expect(next.phase).toEqual({ kind: "searching", remaining: SEARCH_TICKS - 10 });
    expect(next.foeSwing).toBeUndefined();
    expect(summary.deaths).toBe(1);
    expect(next.stats.deaths).toBe(1);
    // 不扣經驗、金錢
    expect(next.exp).toBe(state.exp);
    expect(next.money).toBe(state.money);
  });

  it("倒地中存檔、之後接著跑，結果一樣", () => {
    const data = arena(killer);
    const state = makeState();
    const whole = advance(state, 20_000, data, { collectEvents: true });
    const a = advance(state, SEARCH_TICKS + 60 + 1000, data, { collectEvents: true });
    expect(a.state.phase.kind).toBe("down");
    const b = advance(a.state, 20_000 - (SEARCH_TICKS + 60 + 1000), data, { collectEvents: true });
    expect(json(b.state)).toEqual(json(whole.state));
    expect(json([...a.events, ...shift(b.events, SEARCH_TICKS + 60 + 1000)])).toEqual(json(whole.events));
    expect(a.summary.deaths + b.summary.deaths).toBe(whole.summary.deaths);
  });
});

describe("有反擊時的確定性", () => {
  // 會反擊、打得死的怪：擊倒、被打、喝藥、倒地、升級都會發生。
  const data = makeData({
    skills: [],
    monsters: {
      5407: monster({ id: 5407, hp: 50, attack: { damageMin: 17, damageMax: 18, hit: 46, critical: 1, swingTicks: 60 } }),
      5408: monster({
        id: 5408,
        hp: 400,
        level: 5,
        drops: [{ itemId: 24016, weight: 3_000_000 }],
        attack: { damageMin: 30, damageMax: 60, hit: 300, critical: 10, swingTicks: 72 },
      }),
    },
    potions: { 24016: 30 },
  });
  // 一開始就帶幾瓶藥（5408 很硬，角色未必打得倒它拿到藥）。
  const start = (over: Partial<IdleState> = {}) => makeState({ bag: { 24016: 8 }, ...over });

  it("這組資料真的會被打、喝藥、倒地", () => {
    const { summary, events } = advance(start(), 300_000, data, { collectEvents: true });
    expect(events.some((e) => e.type === "struck")).toBe(true);
    expect(summary.potions).toBeGreaterThan(0);
    expect(summary.deaths).toBeGreaterThan(0);
    expect(summary.kills).toBeGreaterThan(0);
  });

  it.each([1, 59, 60, 61, 599, 600, 3601, 12_345, 99_999])("advance(s, a + b) 等於分兩段跑：a = %i", (a) => {
    const b = 150_000;
    const state = start();
    const whole = advance(state, a + b, data, { collectEvents: true });
    const first = advance(state, a, data, { collectEvents: true });
    const second = advance(first.state, b, data, { collectEvents: true });
    expect(json(second.state)).toEqual(json(whole.state));
    expect(json([...first.events, ...shift(second.events, a)])).toEqual(json(whole.events));
    expect(first.summary.deaths + second.summary.deaths).toBe(whole.summary.deaths);
    expect(first.summary.potions + second.summary.potions).toBe(whole.summary.potions);
  });

  it("切成很多小段也相同；快轉與事件路徑一致；state 是純 JSON", () => {
    const state = start({ seed: 777 });
    const whole = advance(state, 60_000, data);
    let cur = state;
    for (let i = 0; i < 1200; i++) cur = advance(cur, 50, data).state;
    expect(json(cur)).toEqual(json(whole.state));
    const full = advance(state, 60_000, data, { collectEvents: true });
    expect(json(full.state)).toEqual(json(whole.state));
    expect(full.summary).toEqual(whole.summary);
    expect(JSON.parse(JSON.stringify(whole.state))).toEqual(whole.state);
  });
});

describe("藥鋪自動補貨", () => {
  const shopPotions = [
    { itemId: 24001, price: 31 },
    { itemId: 24002, price: 77 },
  ];
  const potions = { 24001: 50, 24002: 100, 24016: 30 };
  const calm = arena(brute({ hit: 0 }, { attack: null }), { potions, shopPotions });

  it("沒設定時用預設（小活絡藥保持 IDLE_DEFAULT_RESTOCK.keep 瓶），開頭就補", () => {
    const { state, summary } = advance(makeState({ money: 1000 }), 0, calm);
    expect(state.bag?.[IDLE_DEFAULT_RESTOCK.itemId]).toBe(IDLE_DEFAULT_RESTOCK.keep);
    expect(state.money).toBe(1000 - 31 * IDLE_DEFAULT_RESTOCK.keep);
    expect(summary).toMatchObject({ bought: IDLE_DEFAULT_RESTOCK.keep, spent: 31 * IDLE_DEFAULT_RESTOCK.keep });
    expect(state.stats).toMatchObject({ bought: IDLE_DEFAULT_RESTOCK.keep, spent: 31 * IDLE_DEFAULT_RESTOCK.keep });
  });

  it("只補到 keep；已有的不重買；錢不夠買得起幾瓶算幾瓶", () => {
    const restock = { itemId: 24002, keep: 5 };
    expect(advance(makeState({ money: 1000, restock, bag: { 24002: 3 } }), 0, calm).state).toMatchObject({
      money: 1000 - 77 * 2,
      bag: { 24002: 5 },
    });
    expect(advance(makeState({ money: 1000, restock, bag: { 24002: 9 } }), 0, calm).state).toMatchObject({
      money: 1000,
      bag: { 24002: 9 },
    });
    expect(advance(makeState({ money: 160, restock }), 0, calm).state).toMatchObject({ money: 6, bag: { 24002: 2 } });
    expect(advance(makeState({ money: 76, restock }), 0, calm).state.bag ?? {}).toEqual({});
  });

  it("keep 0、藥鋪不賣、資料沒有藥鋪 = 不買", () => {
    expect(advance(makeState({ money: 1000, restock: { itemId: 24001, keep: 0 } }), 0, calm).state.money).toBe(1000);
    expect(advance(makeState({ money: 1000, restock: { itemId: 24016, keep: 5 } }), 0, calm).state.money).toBe(1000);
    const noShop = arena(brute({ hit: 0 }, { attack: null }), { potions });
    expect(advance(makeState({ money: 1000 }), 0, noShop).state.money).toBe(1000);
    expect(restockTarget({}, noShop)).toBeNull();
    expect(restockTarget({ restock: { itemId: 24001, keep: 500 } }, calm)).toEqual({ itemId: 24001, keep: IDLE_RESTOCK_MAX, price: 31 });
  });

  it("喝掉一瓶馬上補回，potion 事件的 left 是補完的瓶數", () => {
    const data = arena(brute({ damageMin: 1, damageMax: 1, critical: 100 }), { potions, shopPotions });
    const max = hpMaxOf(makeState(), data);
    const atLine = Math.ceil((max * POTION_THRESHOLD_PCT) / 100);
    const state = makeState({ hp: atLine, money: 31 * 4 + 10, restock: { itemId: 24001, keep: 3 } });
    const { events, state: next, summary } = advance(state, SEARCH_TICKS + 60, data, { collectEvents: true });
    // 開頭買 3 瓶，喝一瓶再買 1 瓶。
    expect(events.find((e) => e.type === "potion")).toMatchObject({ itemId: 24001, heal: 50, left: 3 });
    expect(next.bag).toEqual({ 24001: 3 });
    expect(next.money).toBe(10);
    expect(summary).toMatchObject({ potions: 1, drunk: { 24001: 1 }, bought: 4, spent: 31 * 4 });
  });

  it("擊倒拿到錢就補；錢用完停在買得起的瓶數", () => {
    // 打得死、會打人的怪：一路被打、喝藥、擊倒拿錢、補貨。
    const data = makeData({
      skills: [],
      monsters: {
        5407: monster({ id: 5407, hp: 50, dropMoneyMin: 20, dropMoneyMax: 40, attack: { damageMin: 17, damageMax: 18, hit: 46, critical: 1, swingTicks: 60 } }),
      },
      spawns: [{ monsterId: 5407, weight: 1 }],
      potions,
      shopPotions,
    });
    const { summary, state } = advance(makeState({ restock: { itemId: 24001, keep: 2 } }), 200_000, data);
    expect(summary.kills).toBeGreaterThan(0);
    expect(summary.bought).toBeGreaterThan(0);
    expect(state.stats.spent).toBe(summary.bought * 31);
    expect(state.stats.money - summary.spent).toBe(state.money);
    // 結束時要嘛補滿，要嘛錢不夠買下一瓶。
    expect((state.bag?.[24001] ?? 0) >= 2 || state.money < 31).toBe(true);
  });

  it.each([1, 60, 599, 3601, 12_345, 99_999])("有補貨時 advance(s, a + b) 等於分兩段跑：a = %i", (a) => {
    const data = makeData({
      skills: [],
      monsters: {
        5407: monster({ id: 5407, hp: 50, dropMoneyMin: 5, dropMoneyMax: 30, attack: { damageMin: 17, damageMax: 18, hit: 46, critical: 1, swingTicks: 60 } }),
        5408: monster({ id: 5408, hp: 400, level: 5, dropMoneyMin: 10, dropMoneyMax: 60, attack: { damageMin: 30, damageMax: 60, hit: 300, critical: 10, swingTicks: 72 } }),
      },
      potions,
      shopPotions,
    });
    const b = 150_000;
    const state = makeState({ money: 100, restock: { itemId: 24002, keep: 4 } });
    const whole = advance(state, a + b, data, { collectEvents: true });
    const first = advance(state, a, data, { collectEvents: true });
    const second = advance(first.state, b, data, { collectEvents: true });
    expect(whole.summary.bought).toBeGreaterThan(0);
    expect(json(second.state)).toEqual(json(whole.state));
    expect(json([...first.events, ...shift(second.events, a)])).toEqual(json(whole.events));
    expect(first.summary.bought + second.summary.bought).toBe(whole.summary.bought);
    expect(first.summary.spent + second.summary.spent).toBe(whole.summary.spent);
  });
});

describe("防具計入面板", () => {
  const gear: IdleGearInfo[] = [
    { id: 21042, name: "短皮衣", value: 75, iconUrl: null, slot: "body", line: "armor", level: 7, typeName: "ARMOR", stats: { def: 27, mdef: 14 } },
    { id: 20902, name: "斗笠", value: 245, iconUrl: null, slot: "cap", line: "cap", level: 9, typeName: "HELMET", stats: { hit: 1 } },
    { id: 20801, name: "木盾", value: 130, iconUrl: null, slot: "left", line: "shield", level: 8, typeName: "SHIELD", stats: { def: 28 } },
  ];

  it("身上的防具加進防禦、護勁、命中", () => {
    const data = makeData({ gear });
    const bare = buildCombatant(makeState(), data);
    const worn = buildCombatant(makeState({ gear: { body: 21042, cap: 20902, left: 20801 } }), data);
    expect(worn.defender.def - bare.defender.def).toBe(27 + 28);
    expect(worn.panel.stats.mdef.value! - bare.panel.stats.mdef.value!).toBe(14);
    expect(worn.attacker.hit - bare.attacker.hit).toBe(1);
  });

  it("拿雙手武器時盾不算；部位不對或資料裡沒有的道具不算", () => {
    const twoHanded = makeData({ gear, twoHanded: true });
    expect(wornGear({ gear: { body: 21042, left: 20801 } }, twoHanded).map((g) => g.id)).toEqual([21042]);
    expect(wornGear({ gear: { cap: 21042, foot: 99999 } }, makeData({ gear }))).toEqual([]);
  });

  it("穿上防具後怪打得比較少", () => {
    const m = brute({ damageMin: 20, damageMax: 20 });
    const data = arena(m, { gear });
    const dmg = (state: IdleState) =>
      advance(state, SEARCH_TICKS + 60 * 30, data, { collectEvents: true })
        .events.filter((e): e is Extract<IdleEvent, { type: "struck" }> => e.type === "struck" && e.kind === "hit")
        .map((e) => e.damage)[0];
    expect(dmg(makeState({ gear: { body: 21042 } }))).toBeLessThan(dmg(makeState()));
  });
});
