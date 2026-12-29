import { describe, expect, it } from "vitest";
import { getMeridianData } from "@/lib/queries/meridian";
import type { MeridianLevels } from "@/lib/types/meridian";
import {
  INITIAL_LEVELS, EXP_PER_DANTIAN_BASE, QI_MAX, STAT_LABELS,
  formatStat, indexPoints, levelOf, missingPrereqs, raiseTo, lowerTo, fillAll,
  sumStats, probBonus, expPerDantian, effectiveProb, costBetween,
  waterIconId, initialPlayState, convertExp, attemptBreak,
  encodePlan, decodePlan, restorePlayState,
} from "../meridian-sim";

const data = getMeridianData();
const idx = indexPoints(data.points);
const full = Object.freeze(fillAll(idx));

/** 每個穴位已點的每一級，前置都要滿足。 */
function expectLegal(levels: MeridianLevels) {
  for (const point of data.points) {
    for (let level = 1; level <= levelOf(levels, point.id); level++) {
      expect(missingPrereqs(idx, levels, point.id, level)).toEqual([]);
    }
  }
}

describe("經脈規劃（真 DB）", () => {
  it("前置包含同穴位的前一級與其他穴位", () => {
    expect(missingPrereqs(idx, INITIAL_LEVELS, 855, 3)).toEqual([{ id: 855, level: 2 }]);
    expect(missingPrereqs(idx, {}, 930, 1)).toEqual([{ id: 855, level: 1 }]);
  });

  it("任一穴位推到滿級都會補齊前置，編碼後讀回來一致", () => {
    for (const point of data.points) {
      const raised = raiseTo(idx, INITIAL_LEVELS, point.id, point.maxLevel);
      expect(levelOf(raised, point.id)).toBe(point.maxLevel);
      expectLegal(raised);
      expect(decodePlan(idx, encodePlan(raised))).toEqual(raised);
    }
    expect(INITIAL_LEVELS).toEqual({ 855: 1 });
  });

  it("花費逐級相加，期望值以原始成功率估；目標比現在低就拒絕", () => {
    expect(costBetween(idx, INITIAL_LEVELS, { 855: 3 })).toEqual({
      min: 20, expected: 5 / 0.8 + 15 / 0.6, levels: 2,
    });
    expect(costBetween(idx, {}, INITIAL_LEVELS)).toEqual({ min: 0, expected: 0, levels: 0 });
    expect(() => costBetween(idx, full, INITIAL_LEVELS)).toThrow(RangeError);
  });

  it("全滿的加成總和：同屬性併成一列、保留數值或百分比、不列零", () => {
    const stats = sumStats(idx, full);
    expect(stats).toContainEqual({ stat: "HP", value: 1250, flag: "AFFECT_NUMBER" });
    expect(stats).toContainEqual({ stat: "EnemyDef", value: 5, flag: "AFFECT_RATIO" });
    expect(stats.every((stat) => stat.value !== 0)).toBe(true);
    expect(new Set(stats.map((stat) => stat.stat)).size).toBe(stats.length);
  });

  it("降級會連帶降下依賴它的穴位，其餘不動；承漿不可低於 1", () => {
    const lowered = lowerTo(idx, full, 930, 0);
    expect(lowered[930] ?? 0).toBe(0);
    expectLegal(lowered);
    const dropped = data.points.filter((p) => levelOf(lowered, p.id) < p.maxLevel);
    expect(dropped.length).toBeGreaterThan(1);
    expect(dropped.length).toBeLessThan(data.points.length);
    expect(lowerTo(idx, full, 930, 1)[930]).toBe(1);
    expect(lowerTo(idx, INITIAL_LEVELS, 855, 0)[855]).toBe(1);
  });

  it("經驗折扣與成功率加成由當下配置計算，成功率最高 100", () => {
    expect(expPerDantian(idx, {})).toBe(EXP_PER_DANTIAN_BASE);
    expect(expPerDantian(idx, { 855: 3 })).toBe(97_000_000);
    expect(probBonus(idx, raiseTo(idx, INITIAL_LEVELS, 865, 5))).toBeGreaterThan(0);
    expect([effectiveProb(60, 5), effectiveProb(99, 10)]).toEqual([65, 100]);
  });

  it("拒絕不存在的穴位、非整數與越界等級", () => {
    expect(() => raiseTo(idx, INITIAL_LEVELS, -1, 1)).toThrow(RangeError);
    expect(() => raiseTo(idx, INITIAL_LEVELS, 855, 6)).toThrow(RangeError);
    expect(() => lowerTo(idx, INITIAL_LEVELS, 855, -1)).toThrow(RangeError);
    expect(() => missingPrereqs(idx, INITIAL_LEVELS, 855, 1.5)).toThrow(RangeError);
  });
});

describe("經脈體驗（固定 rng）", () => {
  const noRoll = () => { throw new Error("不應抽籤"); };

  it("失敗照扣丹田、氣海 +1、記一筆 log，不改動輸入", () => {
    const state = initialPlayState();
    const before = structuredClone(state);
    const result = attemptBreak(idx, state, 855, () => 0.99);
    expect(result.outcome).toBe("fail");
    expect(result.state).toMatchObject({
      levels: INITIAL_LEVELS, dantian: 495, qi: 1, spentDantian: 5,
      attempts: 1, successes: 0, failures: 1,
      log: [{ id: 855, level: 2, ok: false, cost: 5, guaranteed: false }],
    });
    expect(state).toEqual(before);
  });

  it("氣海滿保證成功並歸零，不抽籤", () => {
    const result = attemptBreak(idx, { ...initialPlayState(), qi: QI_MAX }, 855, noRoll);
    expect(result.outcome).toBe("success");
    expect(result.state).toMatchObject({
      levels: { 855: 2 }, qi: 0, dantian: 495, successes: 1,
      log: [{ id: 855, level: 2, ok: true, cost: 5, guaranteed: true }],
    });
  });

  it("一般成功保留氣海，成功率包含當下加成", () => {
    const state = { ...initialPlayState(), qi: 12, levels: raiseTo(idx, INITIAL_LEVELS, 865, 1) };
    const result = attemptBreak(idx, state, 855, () => 0.8);
    expect(result).toMatchObject({ outcome: "success", state: { qi: 12 } });
    expect(attemptBreak(idx, initialPlayState(), 855, () => 0.8).outcome).toBe("fail");
  });

  it("丹田不足、缺前置、任務級與滿級都擋下，不更動狀態", () => {
    const cases = [
      { state: initialPlayState(4), id: 855, reason: "dantian" },
      { state: { ...initialPlayState(), qi: 100, levels: {} }, id: 930, reason: "prereq" },
      { state: { ...initialPlayState(), levels: {} }, id: 855, reason: "quest" },
      { state: { ...initialPlayState(), levels: { 855: 5 } }, id: 855, reason: "max" },
    ];
    for (const { state, id, reason } of cases) {
      expect(attemptBreak(idx, state, id, noRoll)).toEqual({ state, outcome: "blocked", reason });
    }
  });

  it("log 新的在前，最多 50 筆", () => {
    let state = initialPlayState(500);
    for (let i = 0; i < 55; i++) state = attemptBreak(idx, state, 855, () => 0.99).state;
    state = attemptBreak(idx, state, 855, () => 0).state;
    expect(state.attempts).toBe(56);
    expect(state.log).toHaveLength(50);
    expect([state.log[0].ok, state.log[1].ok]).toEqual([true, false]);
  });

  it("經驗轉丹田用當下折扣，拒絕負數與小數", () => {
    const state = { ...initialPlayState(10), levels: { 855: 3 } };
    expect(convertExp(idx, state, 2)).toMatchObject({ dantian: 12, spentExp: 194_000_000, converted: 2 });
    for (const count of [-1, 0.5]) expect(() => convertExp(idx, state, count)).toThrow(RangeError);
    expect(() => initialPlayState(-1)).toThrow(RangeError);
    expect(initialPlayState().levels).not.toBe(INITIAL_LEVELS);
  });
});

it("加成文字：資料裡的屬性都有中文名稱，間隔與消耗顯示成減少", () => {
  const used = data.points.flatMap((p) => p.levels.flatMap((l) => l.stats.map((s) => s.stat)));
  expect(used.filter((stat) => !STAT_LABELS[stat])).toEqual([]);
  expect(formatStat("Dodge", 300, "AFFECT_NUMBER")).toBe("閃躲 +300");
  expect(formatStat("EnemyDef", 5, "AFFECT_RATIO")).toBe("減少敵方防禦 5%");
  expect(formatStat("HPRecover", 5, "AFFECT_NUMBER")).toBe("體力恢復間隔 −5 秒");
  expect(formatStat("MPRecover", 3, "AFFECT_NUMBER")).toBe("真氣恢復間隔 −3 秒");
  expect(formatStat("AtribChanlExp", 3, "AFFECT_RATIO")).toBe("經脈消耗經驗值 −3%");
  expect(formatStat("AtribChanlProb", 10, "AFFECT_RATIO")).toBe("穴位打通成功率 +10%");
  expect(formatStat("Unknown", -2, null)).toBe("Unknown −2");
});

it("氣海水球圖示在各門檻切換", () => {
  const icons = [0, 1, 14, 15, 31, 32, 48, 49, 65, 66, 82, 83, 99, 100].map(waterIconId);
  expect(icons.map((id) => id - 1295)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
});

describe("保存與分享連結", () => {
  it("只列高於初始的穴位並依 id 排序", () => {
    expect(encodePlan(INITIAL_LEVELS)).toBe("");
    expect(encodePlan({ 955: 2, 855: 3, 930: 0 })).toBe("855.3,955.2");
  });

  it("壞輸入回到初始配置；能讀的部分照用，超過上限夾住，缺的前置補齊", () => {
    const bad = [undefined, 42, {}, "", "abc", ",,,", "855", "855.x", ".3", "855.-1", "1e3.2", "x".repeat(3000),
      "999999.3,1.1", "855.0"];
    for (const raw of bad) expect(decodePlan(idx, raw), String(raw)).toEqual(INITIAL_LEVELS);
    expect(decodePlan(idx, "855.999")).toEqual({ 855: idx.get(855)!.maxLevel });
    expect(decodePlan(idx, "855.2,oops,855.4")).toEqual({ 855: 4 });
    for (const point of data.points) {
      const decoded = decodePlan(idx, `${point.id}.${point.maxLevel}`);
      expect(levelOf(decoded, point.id)).toBe(point.maxLevel);
      expectLegal(decoded);
    }
  });

  it("還原體驗紀錄：非物件回 null，壞欄位用預設，log 過濾且最多 50", () => {
    for (const raw of [null, "x", []]) expect(restorePlayState(idx, raw)).toBeNull();
    expect(restorePlayState(idx, {})).toEqual(initialPlayState(0));
    const entry = { id: 855, level: 2, ok: true, cost: 5, guaranteed: false };
    const badLog = [{ ...entry, id: 999999 }, { ...entry, level: 99 }, { ...entry, ok: "yes" }, null];
    const restored = restorePlayState(idx, {
      levels: "855.3,999999.1", dantian: 120, qi: 500, spentDantian: -3, spentExp: 1e8,
      converted: 1.5, attempts: 7, successes: 2, failures: "5",
      log: [...badLog, ...Array.from({ length: 60 }, () => entry)],
    })!;
    expect(restored).toMatchObject({
      levels: { 855: 3 }, dantian: 120, qi: QI_MAX, spentDantian: 0, spentExp: 1e8,
      converted: 0, attempts: 7, successes: 2, failures: 0,
    });
    expect(restored.log).toEqual(Array.from({ length: 50 }, () => entry));
    expect(restorePlayState(idx, { log: badLog })!.log).toEqual([]);
  });
});
