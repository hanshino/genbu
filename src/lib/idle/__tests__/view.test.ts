import { describe, expect, it } from "vitest";
import { OFFLINE_CAP_MS, SEARCH_TICKS } from "@/configs/idle";
import { advance } from "../engine";
import { buildCombatant } from "../character";
import type { IdleEvent, IdleSummary } from "../types";
import { LATE_HIT_SKILL, makeData, makeState } from "./fixtures";
import {
  CORPSE_TICKS,
  applyEvents,
  attackFrameIndex,
  describeEvent,
  formatOfflineDuration,
  killEstimate,
  killRateFromSummary,
  killsPerHour,
  newFx,
  nextLogContext,
  offlineWorthShowing,
  peekEncounter,
  searchesCompleted,
  ticksToMs,
} from "../view";

const data = makeData();

describe("擊倒速度", () => {
  const start = 1_000_000;

  it("觀察時間太短或樣本太少時回傳 null", () => {
    expect(killsPerHour([start + 1000, start + 5000], start + 10_000, start)).toBeNull();
    expect(killsPerHour([start + 30_000], start + 60_000, start)).toBeNull();
  });

  it("以實際觀察區間換算，視窗滿 10 分鐘後只算視窗內的", () => {
    const times = Array.from({ length: 10 }, (_, i) => start + (i + 1) * 6000);
    expect(killsPerHour(times, start + 60_000, start)).toBe(600);
    const now = start + 60 * 60_000;
    expect(killsPerHour([start + 1000, now - 5 * 60_000, now - 60_000], now, start)).toBe(12);
  });

  it("從離線結算估速度，沒有擊倒回傳 null", () => {
    expect(killRateFromSummary({ ticks: 60 * 3600, kills: 700 })).toBe(700);
    expect(killRateFromSummary({ ticks: 60 * 3600, kills: 0 })).toBeNull();
  });

  it("killEstimate：打得到時給秒數，招式打不到時 seconds 為 null", () => {
    const { attacker, normalAttack } = buildCombatant(makeState(), data);
    const easy = killEstimate(attacker, data.monsters[5407], null, normalAttack.castTicks);
    // 普攻曲線最高 90%，重擊必中再加一點。
    expect(easy.hitPct).toBeGreaterThan(90);
    expect(easy.seconds).toBeGreaterThan(3);
    const dodgy = { ...data.monsters[5407], baseDodge: 200 };
    expect(killEstimate({ ...attacker, hit: 0 }, dodgy, LATE_HIT_SKILL.levels[0], normalAttack.castTicks)).toMatchObject({ hitPct: 0, seconds: null });
  });
});

describe("戰鬥紀錄", () => {
  const ctx = { monsterName: "▲沙包海馬", skillName: "普通攻擊" };

  it.each<[IdleEvent, { text: string; gain?: string }]>([
    [{ t: 0, type: "kill", monsterId: 5407, exp: 85, money: 3 }, { text: "擊倒 ▲沙包海馬", gain: "+85 經驗　+3 金錢" }],
    [{ t: 0, type: "hit", damage: 1234, kind: "crit" }, { text: "普通攻擊重擊 ▲沙包海馬", gain: "1,234 傷害" }],
    [{ t: 0, type: "level-up", level: 4, points: 3 }, { text: "升到 Lv.4，獲得屬性點", gain: "+3 點" }],
    [{ t: 0, type: "hit-too-low", required: 120, current: 60 }, { text: expect.stringContaining("120") as unknown as string }],
    [{ t: 0, type: "down", monsterId: 5407 }, { text: "被 ▲沙包海馬 打倒", gain: "60 秒後復活" }],
    [{ t: 0, type: "revive", hp: 33 }, { text: "復活", gain: "體力 33" }],
  ])("要記的事件：%j", (event, expected) => {
    expect(describeEvent(event, ctx)).toMatchObject(expected);
  });

  it("一般命中、未命中、挨打、閃過、找怪不記", () => {
    const quiet: IdleEvent[] = [
      { t: 0, type: "hit", damage: 12, kind: "hit" },
      { t: 0, type: "miss" },
      { t: 0, type: "struck", damage: 5, kind: "crit", hp: 10 },
      { t: 0, type: "dodged" },
      { t: 0, type: "search-start" },
    ];
    expect(quiet.map((e) => describeEvent(e, ctx))).toEqual(quiet.map(() => null));
  });

  it("怪物、招式、藥的名稱跟著事件更新", () => {
    const after = (event: IdleEvent) => nextLogContext(ctx, event, data);
    expect(after({ t: 0, type: "encounter", monsterId: 5408 }).monsterName).toBe("怪5408");
    expect(after({ t: 0, type: "cast", skillId: 111, castTicks: 79 }).skillName).toBe("落英繽紛");
    expect(after({ t: 0, type: "cast", skillId: null, castTicks: 42 }).skillName).toBe("普通攻擊");
    const potion: IdleEvent = { t: 0, type: "potion", itemId: 26069, heal: 30, hp: 52, left: 11 };
    expect(describeEvent(potion, after(potion))).toEqual({ text: "喝下水滴泡泡，體力 +30", gain: "剩 11 瓶" });
  });
});

describe("場景暫態", () => {
  it("事件換成場景時間：受擊、擊倒、屍體消失；遇到新的怪就重設", () => {
    const fx = newFx();
    applyEvents(
      fx,
      [
        { t: 0, type: "encounter", monsterId: 5407 },
        { t: 10, type: "hit", damage: 30, kind: "hit" },
        { t: 20, type: "hit", damage: 25, kind: "crit" },
        { t: 20, type: "kill", monsterId: 5407, exp: 85, money: 3 },
        { t: 30, type: "search-start" },
      ],
      100,
    );
    expect(fx).toMatchObject({ monsterId: 5407, hurts: [110, 120], killAt: 120, goneAt: 130 + CORPSE_TICKS });
    expect(fx.popups.map((p) => p.damage)).toEqual([30, 25]);
    applyEvents(fx, [{ t: 0, type: "encounter", monsterId: 5408 }], 400);
    expect(fx).toMatchObject({ monsterId: 5408, hurts: [], popups: [] });
  });

  it("角色挨打、閃過、喝藥的飄字另外記，換怪不清掉，過一陣子才消失", () => {
    const fx = newFx();
    applyEvents(
      fx,
      [
        { t: 4, type: "struck", damage: 17, kind: "hit", hp: 80 },
        { t: 8, type: "dodged" },
        { t: 9, type: "potion", itemId: 24016, heal: 30, hp: 55, left: 3 },
      ],
      100,
    );
    const taken = [
      { at: 104, kind: "hit", amount: 17 },
      { at: 108, kind: "miss", amount: 0 },
      { at: 109, kind: "heal", amount: 30 },
    ];
    applyEvents(fx, [{ t: 0, type: "encounter", monsterId: 5408 }], 110);
    expect(fx).toMatchObject({ taken, popups: [] });
    applyEvents(fx, [{ t: 0, type: "search-start" }], 400);
    expect(fx.taken).toEqual([]);
  });

  it("找怪前看得到的怪與引擎實際遇到的一致", () => {
    const searching = advance(makeState(), 5, data).state;
    const { events } = advance(searching, SEARCH_TICKS, data, { collectEvents: true });
    expect(events.find((e) => e.type === "encounter")).toMatchObject({ monsterId: peekEncounter(searching, data) });
  });

  it("背景捲動量在擊倒的那一刻不倒退", () => {
    let s = makeState();
    let prev = -1;
    for (let i = 0; i < 2000; i++) {
      s = advance(s, 1, data).state;
      expect(searchesCompleted(s)).toBeGreaterThanOrEqual(prev);
      prev = searchesCompleted(s);
    }
    expect(s.stats.kills).toBeGreaterThan(0);
  });

  it("攻擊動作的命中格（索引 2）對準命中時刻；週期太短就整段加快", () => {
    const frames = (hitTick: number, ticks: number[]) => ticks.map((t) => attackFrameIndex([6, 6, 6, 6], t, hitTick));
    expect(frames(25, [0, 12, 13, 24, 25, 31, 37])).toEqual([-1, -1, 0, 1, 2, 3, -1]);
    expect(frames(7, [0, 4, 7, 11])).toEqual([0, 1, 2, 3]);
  });
});

describe("離線摘要", () => {
  it("太短或沒事發生不打擾；被擋住或倒地要說", () => {
    const base = { ticks: 60 * 3600, kills: 10, blocked: false, deaths: 0 } as IdleSummary;
    const shown = (over: Partial<IdleSummary>) => offlineWorthShowing({ ...base, ...over });
    expect([shown({}), shown({ ticks: 60 * 30 }), shown({ kills: 0 })]).toEqual([true, false, false]);
    expect([shown({ kills: 0, blocked: true }), shown({ kills: 0, deaths: 2 })]).toEqual([true, true]);
  });

  it("時間文字與上限", () => {
    expect(formatOfflineDuration({ ticks: 90 * 60 * 60 })).toEqual({ text: "1 小時 30 分", capped: false });
    expect(formatOfflineDuration({ ticks: 20 * 60 * 60 }).text).toBe("20 分鐘");
    expect(formatOfflineDuration({ ticks: Math.floor(OFFLINE_CAP_MS / ticksToMs(1)) })).toEqual({ text: "12 小時", capped: true });
  });
});
