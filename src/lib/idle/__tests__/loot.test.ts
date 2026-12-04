import { describe, expect, it } from "vitest";
import { DROP_TOTAL } from "@/configs/idle";
import { advance, rollLoot } from "../engine";
import { SeededRng } from "../rng";
import type { IdleEvent } from "../types";
import { makeData, makeState, monster } from "./fixtures";

const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const shift = (events: IdleEvent[], offset: number): IdleEvent[] => events.map((e) => ({ ...e, t: e.t + offset }));

/** 一隻一定打得死、會掉東西的怪：泡泡 1/2、魂石 1/4、沒掉 1/4（權重總和 = DROP_TOTAL）。 */
const dropper = monster({
  id: 5407,
  hp: 1,
  drops: [
    { itemId: 26069, weight: DROP_TOTAL / 2 },
    { itemId: 26861, weight: DROP_TOTAL / 4 },
  ],
});
const data = makeData({ monsters: { 5407: dropper }, spawns: [{ monsterId: 5407, weight: 1 }] });

describe("rollLoot", () => {
  it("權重總和不到 DROP_TOTAL 的部分是沒掉；分布照權重", () => {
    const rng = new SeededRng(7);
    const counts = new Map<number | null, number>();
    const n = 40_000;
    for (let i = 0; i < n; i++) {
      const id = rollLoot(dropper.drops, rng);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect((counts.get(26069) ?? 0) / n).toBeCloseTo(0.5, 1);
    expect((counts.get(26861) ?? 0) / n).toBeCloseTo(0.25, 1);
    expect((counts.get(null) ?? 0) / n).toBeCloseTo(0.25, 1);
  });

  it("權重總和超過 DROP_TOTAL 時一定掉（在總和裡抽，與 emulator 相同）", () => {
    const rng = new SeededRng(1);
    const drops = [
      { itemId: 1, weight: DROP_TOTAL },
      { itemId: 2, weight: DROP_TOTAL },
    ];
    for (let i = 0; i < 200; i++) expect(rollLoot(drops, rng)).not.toBeNull();
  });

  it("沒有掉寶表不消耗亂數", () => {
    const rng = new SeededRng(99);
    const before = rng.state;
    expect(rollLoot([], rng)).toBeNull();
    expect(rng.state).toBe(before);
  });
});

describe("advance 的掉寶", () => {
  it("每次擊倒擲一次：掉到的進背包，與事件、摘要、累計件數一致", () => {
    const { state, events, summary } = advance(makeState(), 60 * 60 * 10, data, { collectEvents: true });
    const kills = events.filter((e) => e.type === "kill").length;
    const loots = events.filter((e): e is Extract<IdleEvent, { type: "loot" }> => e.type === "loot");
    expect(kills).toBeGreaterThan(50);
    expect(loots.length).toBeGreaterThan(kills / 2);
    expect(loots.length).toBeLessThan(kills);

    const tally: Record<string, number> = {};
    for (const e of loots) tally[String(e.itemId)] = (tally[String(e.itemId)] ?? 0) + 1;
    expect(state.bag).toEqual(tally);
    expect(summary.loot).toEqual(tally);
    expect(state.stats.drops).toBe(loots.length);
    // 掉落緊接在擊倒之後（同一個 t）。
    for (const e of loots) {
      const i = events.indexOf(e);
      expect(events[i - 1].type).toBe("kill");
      expect(events[i - 1].t).toBe(e.t);
    }
  });

  it("背包接續舊的內容；不改到傳入的存檔", () => {
    const start = makeState({ bag: { "26069": 5, "99999": 2 } });
    const frozen = json(start);
    const { state, summary } = advance(start, 60 * 60 * 5, data);
    expect(start).toEqual(frozen);
    expect(state.bag!["99999"]).toBe(2);
    expect(state.bag!["26069"]).toBe(5 + (summary.loot["26069"] ?? 0));
  });

  it("切成兩段跑與一次跑結果相同（含背包與掉落事件）", () => {
    const once = advance(makeState(), 7_777, data, { collectEvents: true });
    const a = advance(makeState(), 3_001, data, { collectEvents: true });
    const b = advance(a.state, 7_777 - 3_001, data, { collectEvents: true });
    expect(json(b.state)).toEqual(json(once.state));
    expect([...a.events, ...shift(b.events, 3_001)]).toEqual(once.events);
  });

  it("快轉（不收事件）的背包與收事件時相同", () => {
    const fast = advance(makeState(), 50_000, data);
    const slow = advance(makeState(), 50_000, data, { collectEvents: true });
    expect(fast.state).toEqual(slow.state);
    expect(fast.summary.loot).toEqual(slow.summary.loot);
  });
});
