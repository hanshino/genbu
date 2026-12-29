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

/** 會反擊、打不死的怪（角色打不倒它，整段都在戰鬥）。 */
const brute = (attack: Partial<NonNullable<IdleMonster["attack"]>> = {}, over: Partial<IdleMonster> = {}) =>
  monster({
    id: 9001,
    hp: 10_000_000,
    attack: { damageMin: 5, damageMax: 5, hit: 10_000, critical: 0, swingTicks: 60, ...attack },
    ...over,
  });
const peaceful = brute({}, { attack: null });

function arena(m: IdleMonster, over: Partial<IdleData> = {}): IdleData {
  return makeData({ skills: [], monsters: { [m.id]: m }, spawns: [{ monsterId: m.id, weight: 1 }], ...over });
}

const run = (state: IdleState, ticks: number, data: IdleData) => advance(state, ticks, data, { collectEvents: true });
const hpMax = buildCombatant(makeState(), arena(peaceful)).hpMax;
/** 剛好在喝藥門檻上：挨一下 1 點就跌破。 */
const atLine = Math.ceil((hpMax * POTION_THRESHOLD_PCT) / 100);
const blows = (events: IdleEvent[]) => events.filter((e) => e.type === "struck" || e.type === "dodged");
const struck = (events: IdleEvent[]) =>
  events.filter((e): e is Extract<IdleEvent, { type: "struck" }> => e.type === "struck");

describe("怪物反擊", () => {
  it("遇怪後每 swingTicks 出手一次；傷害照減傷公式，體力跟著扣", () => {
    const data = arena(brute({ damageMin: 20, damageMax: 20, critical: 30 }));
    const { defender } = buildCombatant(makeState(), data);
    const { events, state } = run(makeState(), SEARCH_TICKS + 60 * 5, data);
    expect(blows(events).map((e) => e.t)).toEqual([1, 2, 3, 4, 5].map((i) => SEARCH_TICKS + 60 * i));
    let hp = hpMax;
    for (const e of struck(events)) {
      expect(e.damage).toBe(physical(20, e.kind === "crit" ? 200 : 100, defender.level, defender.def, 0, true));
      hp -= e.damage;
      expect(e.hp).toBe(hp);
    }
    expect(hp).toBeLessThan(hpMax);
    expect(state.hp).toBe(hp);
  });

  it("舊存檔沒有體力 = 滿的；超過上限截到上限", () => {
    const data = arena(peaceful);
    expect(advance(makeState(), 0, data).state.hp).toBe(hpMax);
    expect(advance(makeState({ hp: hpMax + 500 }), 0, data).state.hp).toBe(hpMax);
    expect([undefined, Number.NaN, -5].map((hp) => clampHp(hp, 99))).toEqual([99, 99, 0]);
  });
});

it("自然回復：每 REGEN_TICKS 回上限 1%（至少 1），不超過上限", () => {
  const data = arena(peaceful);
  const per = Math.max(1, Math.floor(hpMax / 100));
  const after = (hp: number, ticks: number) => advance(makeState({ hp }), ticks, data).state.hp;
  expect(after(10, REGEN_TICKS - 1)).toBe(10);
  expect(after(10, REGEN_TICKS * 3)).toBe(10 + 3 * per);
  expect(after(hpMax - 1, REGEN_TICKS)).toBe(hpMax);
});

describe("自動喝藥", () => {
  const potions = { 24016: 30, 24017: 10, 24018: 30 };

  it("挨打後低於門檻喝一瓶回最多的藥（同樣多取 id 小的），背包扣一瓶；最後一瓶喝完整格拿掉", () => {
    // 重擊必中；傷害 1 打 Lv1 角色，重擊後還是 1。
    const data = arena(brute({ damageMin: 1, damageMax: 1, critical: 100 }), { potions });
    const { events, state, summary } = run(makeState({ hp: atLine, bag: { 24016: 1, 24017: 5, 24018: 1 } }), SEARCH_TICKS + 60, data);
    expect(events.find((e) => e.type === "potion")).toMatchObject({ itemId: 24016, heal: 30, left: 0 });
    expect(state).toMatchObject({ bag: { 24017: 5, 24018: 1 }, hp: atLine - 1 + 30, stats: { potions: 1 } });
    expect(state.bag).not.toHaveProperty("24016");
    expect(summary.potions).toBe(1);
  });

  it("體力在門檻以上、或沒有藥，都不喝", () => {
    const data = arena(brute({ damageMin: 1, damageMax: 1 }), { potions });
    for (const state of [makeState({ bag: { 24016: 1 } }), makeState({ hp: Math.floor(hpMax / 10) })]) {
      expect(advance(state, SEARCH_TICKS + 300, data).summary.potions).toBe(0);
    }
  });
});

it("體力歸零倒地，DOWN_TICKS 後以 REVIVE_PCT% 復活接著找怪；倒地中不被打，不扣經驗和金錢", () => {
  const data = arena(brute({ damageMin: 99_999, damageMax: 99_999, critical: 100 }));
  const hitAt = SEARCH_TICKS + 60;
  const { events, state, summary } = run(makeState({ exp: 7, money: 9 }), hitAt + DOWN_TICKS + 10, data);
  expect(events.find((e) => e.type === "down")).toMatchObject({ t: hitAt, monsterId: 9001 });
  expect(events.find((e) => e.type === "revive")).toMatchObject({
    t: hitAt + DOWN_TICKS,
    hp: Math.max(1, Math.floor((hpMax * REVIVE_PCT) / 100)),
  });
  expect(blows(events).filter((e) => e.t > hitAt)).toEqual([]);
  expect(state).toMatchObject({ phase: { kind: "searching", remaining: SEARCH_TICKS - 10 }, exp: 7, money: 9, stats: { deaths: 1 } });
  expect(state.foeSwing).toBeUndefined();
  expect(summary.deaths).toBe(1);
});

describe("藥鋪自動補貨", () => {
  const shop: Partial<IdleData> = {
    potions: { 24001: 50, 24002: 100, 24016: 30 },
    shopPotions: [
      { itemId: 24001, price: 31 },
      { itemId: 24002, price: 77 },
    ],
  };
  const calm = arena(peaceful, shop);
  const buy = (over: Partial<IdleState>) => advance(makeState(over), 0, calm).state;

  it("沒設定時用預設值，開頭就補", () => {
    const { keep, itemId } = IDLE_DEFAULT_RESTOCK;
    const { state, summary } = advance(makeState({ money: 1000 }), 0, calm);
    expect(state).toMatchObject({ bag: { [itemId]: keep }, money: 1000 - 31 * keep, stats: { bought: keep, spent: 31 * keep } });
    expect(summary).toMatchObject({ bought: keep, spent: 31 * keep });
  });

  it("只補到 keep，錢不夠買得起幾瓶算幾瓶", () => {
    const restock = { itemId: 24002, keep: 5 };
    expect(buy({ money: 1000, restock, bag: { 24002: 3 } })).toMatchObject({ money: 1000 - 77 * 2, bag: { 24002: 5 } });
    expect(buy({ money: 1000, restock, bag: { 24002: 9 } })).toMatchObject({ money: 1000, bag: { 24002: 9 } });
    expect(buy({ money: 160, restock })).toMatchObject({ money: 6, bag: { 24002: 2 } });
  });

  it("keep 0、藥鋪不賣、沒有藥鋪 = 不買；keep 截到上限", () => {
    expect(buy({ money: 1000, restock: { itemId: 24001, keep: 0 } }).money).toBe(1000);
    expect(buy({ money: 1000, restock: { itemId: 24016, keep: 5 } }).money).toBe(1000);
    expect(restockTarget({}, arena(peaceful))).toBeNull();
    expect(restockTarget({ restock: { itemId: 24001, keep: 500 } }, calm)?.keep).toBe(IDLE_RESTOCK_MAX);
  });

  it("喝掉一瓶馬上補回，potion 事件的 left 是補完的瓶數", () => {
    const data = arena(brute({ damageMin: 1, damageMax: 1, critical: 100 }), shop);
    const state = makeState({ hp: atLine, money: 31 * 4 + 10, restock: { itemId: 24001, keep: 3 } });
    const { events, state: next, summary } = run(state, SEARCH_TICKS + 60, data);
    expect(events.find((e) => e.type === "potion")).toMatchObject({ itemId: 24001, left: 3 });
    expect(next).toMatchObject({ bag: { 24001: 3 }, money: 10 });
    expect(summary).toMatchObject({ drunk: { 24001: 1 }, bought: 4, spent: 31 * 4 });
  });

  it("擊倒拿到錢就補", () => {
    const poor = arena(monster({ id: 5407, hp: 1, dropMoneyMin: 40, dropMoneyMax: 40 }), shop);
    const { state } = advance(makeState({ restock: { itemId: 24001, keep: 1 } }), SEARCH_TICKS + 60, poor);
    expect(state).toMatchObject({ bag: { 24001: 1 }, money: 9 });
  });
});

describe("防具計入面板", () => {
  const piece = (id: number, slot: IdleGearInfo["slot"], line: IdleGearInfo["line"], stats: IdleGearInfo["stats"]): IdleGearInfo => ({
    id, name: `防具${id}`, value: 1, iconUrl: null, slot, line, level: 1, typeName: line === "shield" ? "SHIELD" : "ARMOR", stats,
  });
  const gear = [
    piece(21042, "body", "armor", { def: 27, mdef: 14 }),
    piece(20902, "cap", "cap", { hit: 1 }),
    piece(20801, "left", "shield", { def: 28 }),
  ];

  it("身上的防具加進防禦、護勁、命中", () => {
    const data = makeData({ gear });
    const bare = buildCombatant(makeState(), data);
    const worn = buildCombatant(makeState({ gear: { body: 21042, cap: 20902, left: 20801 } }), data);
    expect(worn.defender.def - bare.defender.def).toBe(27 + 28);
    expect(worn.panel.stats.mdef.value! - bare.panel.stats.mdef.value!).toBe(14);
    expect(worn.attacker.hit - bare.attacker.hit).toBe(1);
  });

  it("雙手武器時盾不算；部位不對或查不到的道具不算", () => {
    const worn = wornGear({ gear: { body: 21042, left: 20801 } }, makeData({ gear, twoHanded: true }));
    expect(worn.map((g) => g.id)).toEqual([21042]);
    expect(wornGear({ gear: { cap: 21042, foot: 99999 } }, makeData({ gear }))).toEqual([]);
  });
});
