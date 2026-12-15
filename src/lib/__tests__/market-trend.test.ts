import { describe, expect, it } from "vitest";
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
  type TrendDay,
} from "@/lib/market-trend";

const at = (iso: string) => Date.parse(iso) / 1000;
const d = (day: number, price: number): TrendDay => ({
  day,
  price,
  low: price,
  high: price,
  stalls: 1,
});

describe("日序用台灣時間", () => {
  it("台灣午夜前後分屬兩天", () => {
    const before = dayNumber(at("2026-12-15T23:59:59+08:00"));
    expect(dayNumber(at("2026-12-16T00:00:00+08:00"))).toBe(before + 1);
    expect(dayStart(before + 1)).toBe(at("2026-12-16T00:00:00+08:00"));
    expect(dayLabel(before)).toBe("12/15");
  });

  it("跨年才寫年份", () => {
    const day = dayNumber(at("2026-12-31T12:00:00+08:00"));
    expect(dayLabel(day, day + 5)).toBe("2026/12/31");
    expect(dayLabel(day, day - 5)).toBe("12/31");
  });
});

describe("smooth", () => {
  it("一天的跳價被 3 天中位數蓋掉", () => {
    const points = smooth([d(1, 100), d(2, 100), d(3, 900), d(4, 100), d(5, 100)]);
    expect(points.map((p) => p.value)).toEqual([100, 100, 100, 100, 100]);
  });

  it("只看最近 3 個日曆日，不跨過斷貨去拿很久以前的價", () => {
    expect(smooth([d(1, 100), d(2, 100), d(10, 500)]).at(-1)?.value).toBe(500);
  });

  it("偶數筆取較低的那個，不會算出沒人開過的價", () => {
    expect(medianLow([300, 100])).toBe(100);
  });
});

describe("weekRatio / changeOf", () => {
  it("和 7 天前比；沒人賣時沒有漲跌", () => {
    const points = smooth([d(3, 200), d(10, 100)]);
    expect(weekRatio(points, 100, 10)).toBe(0.5);
    expect(weekRatio(points, null, 10)).toBeNull();
  });

  it("7 天前沒資料最多往前找 3 天，再早就不比", () => {
    expect(weekRatio(smooth([d(90, 200)]), 100, 100)).toBe(0.5);
    expect(weekRatio(smooth([d(89, 200)]), 100, 100)).toBeNull();
  });

  it.each([
    [null, null],
    [1.001, { direction: "flat", text: "持平" }],
    [1.11, { direction: "up", text: "+11%" }],
    [0.4, { direction: "down", text: "−60%" }],
    [15.56, { direction: "up", text: "15.6 倍" }],
  ])("%s → %o", (ratio, expected) => expect(changeOf(ratio)).toEqual(expected));
});

describe("畫圖", () => {
  it("缺一天就斷線，不補值", () => {
    const path = stepPath(
      smooth([d(0, 10), d(1, 10), d(3, 10)]),
      (day) => day,
      (v) => v,
    );
    expect(path.match(/M/g)).toHaveLength(2);
  });

  it("價格沒變也有高度，不會除以零", () => {
    const [min, max] = priceDomain([100, 100]);
    expect(min).toBeLessThan(100);
    expect(max).toBeGreaterThan(100);
  });

  it.each([[[1, 2]], [[0, 99_000_000]], [[180, 220]], [[999_999, 1_000_001]]] as [
    [number, number],
  ][])("刻度落在範圍內：%o", (domain) => {
    const ticks = priceTicks(domain);
    expect(ticks.length).toBeGreaterThanOrEqual(1);
    expect(ticks.length).toBeLessThanOrEqual(4);
    for (const t of ticks) {
      expect(t).toBeGreaterThanOrEqual(domain[0]);
      expect(t).toBeLessThanOrEqual(domain[1]);
    }
  });
});

it("cleanLow 跳過強化過、鑲過的", () => {
  expect(
    cleanLow([
      { price: 1, strengthen: 5, stones: [] },
      { price: 2, strengthen: 0, stones: [9] },
      { price: 3, strengthen: 0, stones: [] },
    ]),
  ).toBe(3);
  expect(cleanLow([])).toBeNull();
});
