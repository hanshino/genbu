import { expect, it } from "vitest";
import {
  changeOf,
  cleanLow,
  dayLabel,
  dayNumber,
  dayStart,
  medianLow,
  priceDomain,
  priceTicks,
  smooth,
  stepPath,
  weekRatio,
} from "@/lib/market-trend";

const at = (iso: string) => Date.parse(iso) / 1000;
/** [日序, 價格] 轉成走勢資料。 */
const trend = (...days: [number, number][]) =>
  smooth(days.map(([day, price]) => ({ day, price, low: price, high: price, stalls: 1 })));

it("日序用台灣時間，午夜前後分屬兩天；跨年才寫年份", () => {
  const before = dayNumber(at("2026-12-15T23:59:59+08:00"));
  expect(dayNumber(at("2026-12-16T00:00:00+08:00"))).toBe(before + 1);
  expect(dayStart(before + 1)).toBe(at("2026-12-16T00:00:00+08:00"));
  expect(dayLabel(before)).toBe("12/15");
  expect(dayLabel(before, before + 30)).toBe("2026/12/15");
  expect(dayLabel(before, before - 5)).toBe("12/15");
});

it("平滑取最近 3 個日曆日的中位數：蓋掉一天的跳價，不跨過斷貨拿舊價", () => {
  const points = trend([1, 100], [2, 100], [3, 900], [4, 100], [5, 100]);
  expect(points.map((p) => p.value)).toEqual([100, 100, 100, 100, 100]);
  expect(trend([1, 100], [2, 100], [10, 500]).at(-1)?.value).toBe(500);
  expect(medianLow([300, 100])).toBe(100); // 偶數筆取較低的，不算出沒人開過的價
});

it("和 7 天前比，沒資料最多再往前找 3 天；沒人賣時沒有漲跌", () => {
  for (const day of [93, 90]) expect(weekRatio(trend([day, 200]), 100, 100)).toBe(0.5);
  expect(weekRatio(trend([89, 200]), 100, 100)).toBeNull();
  expect(weekRatio(trend([93, 200]), null, 100)).toBeNull();
});

it.each([
  [null, null],
  [1.001, { direction: "flat", text: "持平" }],
  [1.11, { direction: "up", text: "+11%" }],
  [0.4, { direction: "down", text: "−60%" }],
  [15.56, { direction: "up", text: "15.6 倍" }],
])("漲跌文字：%s → %o", (ratio, expected) => expect(changeOf(ratio)).toEqual(expected));

it("畫圖：缺一天就斷線；價格沒變也有高度；刻度 1 到 4 個且落在範圍內", () => {
  const identity = (v: number) => v;
  const path = stepPath(trend([0, 10], [1, 10], [3, 10]), identity, identity);
  expect(path.match(/M/g)).toHaveLength(2);
  const [min, max] = priceDomain([100, 100]);
  expect(min).toBeLessThan(100);
  expect(max).toBeGreaterThan(100);
  for (const [lo, hi] of [
    [1, 2],
    [0, 99_000_000],
    [180, 220],
    [999_999, 1_000_001],
  ]) {
    const ticks = priceTicks([lo, hi]);
    expect([1, 2, 3, 4]).toContain(ticks.length);
    expect(ticks.filter((t) => t < lo || t > hi)).toEqual([]);
  }
});

it("cleanLow 跳過強化過、鑲過的", () => {
  const clean = { price: 3, strengthen: 0, stones: [] };
  expect(
    cleanLow([{ ...clean, price: 1, strengthen: 5 }, { ...clean, price: 2, stones: [9] }, clean]),
  ).toBe(3);
  expect(cleanLow([])).toBeNull();
});
