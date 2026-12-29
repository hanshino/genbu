import { describe, it, expect } from "vitest";
import type { PriceReport } from "@/lib/queries/market-prices";
import {
  formatAmount,
  formatReference,
  formatSilver,
  isClean,
  median,
  referencePrice,
  relativeTime,
  toSilver,
} from "@/lib/market-price";

const NOW = 1_800_000_000_000; // 固定時間，30 天窗口的測試才不會隨時鐘漂移
const NOW_SEC = NOW / 1000;
const DAY = 86_400;

function report(overrides: Partial<PriceReport> = {}): PriceReport {
  return {
    id: 1,
    itemId: 10,
    server: "fish",
    currency: "silver",
    amount: 1000,
    nickname: "英雄",
    tag: "a1b2c",
    mine: false,
    netVotes: 0,
    myVote: 0,
    createdAt: NOW_SEC - DAY,
    awaken: 0,
    bindLeft: null,
    bindExpand: null,
    enhance: [],
    ...overrides,
  };
}

it("換算銀兩：官幣用固定匯率，台幣沒設匯率回 null 而不是 0", () => {
  expect(toSilver(18, "official", null)).toBe(18_000_000);
  expect(toSilver(600, "twd", 25_000)).toBe(15_000_000);
  expect([toSilver(600, "twd", null), toSilver(600, "twd", 0)]).toEqual([null, null]);
});

it("中位數：偶數筆取中間兩筆平均，沒有資料回 null", () => {
  expect([median([3, 1, 2]), median([4, 1, 3, 2]), median([])]).toEqual([2, 2.5, null]);
});

describe("referencePrice", () => {
  const good = [1000, 3000, 2000].map((amount) => report({ amount }));
  const price = (extra: Partial<PriceReport>[], rate: number | null = null) =>
    referencePrice([...good, ...extra.map(report)], "fish", rate, NOW);

  it.each<[string, Partial<PriceReport>]>([
    ["別台伺服器", { server: "flower" }],
    ["超過 30 天", { createdAt: NOW_SEC - 31 * DAY }],
    ["認同數為負", { netVotes: -1 }],
    ["覺醒過", { awaken: 12 }],
    ["強化過", { enhance: ["matk:8"] }],
  ])("%s的回報不算", (_label, extra) => {
    expect(price([{ amount: 999_999, ...extra }])).toEqual({ silver: 2000, count: 3, cash: 0 });
  });

  it("綁定次數不影響，照樣算進中位數", () => {
    expect(price([{ amount: 4000, bindLeft: 1, bindExpand: 0 }])).toEqual({
      silver: 2500,
      count: 4,
      cash: 0,
    });
  });

  it("台幣回報：沒設匯率只計數、不推估，設了才算進中位數", () => {
    const cash = { currency: "twd", amount: 2 } as const;
    expect(price([cash])).toEqual({ silver: 2000, count: 3, cash: 1 });
    expect(price([cash], 2000)).toEqual({ silver: 2500, count: 4, cash: 1 });
  });

  it("沒有可用回報時參考價為 null", () => {
    expect(referencePrice([], "fish", null, NOW).silver).toBeNull();
  });
});

it("沒覺醒也沒強化才算乾淨裝", () => {
  expect(isClean(report({ bindLeft: 0, bindExpand: 0 }))).toBe(true);
  expect(isClean(report({ awaken: 1 }))).toBe(false);
  expect(isClean(report({ enhance: ["hit:7"] }))).toBe(false);
});

describe("顯示", () => {
  it("銀兩切萬與億；單筆回報照原本填的幣別", () => {
    expect(formatSilver(8_500)).toEqual({ value: "8,500", unit: "銀兩" });
    expect(formatSilver(250_000_000)).toEqual({ value: "2.5", unit: "億銀兩" });
    expect(formatAmount(18_500_000, "silver")).toEqual({ value: "1,850", unit: "萬銀兩" });
    expect(formatAmount(600, "twd")).toEqual({ value: "600", unit: "台幣" });
  });

  it("參考價換幣別；沒設匯率或沒有參考價顯示破折號", () => {
    expect(formatReference(18_500_000, "twd", 25_000)).toEqual({ value: "740", unit: "台幣" });
    expect(formatReference(18_500_000, "official", null)).toEqual({ value: "18.5", unit: "官幣" });
    expect(formatReference(18_500_000, "twd", null)).toEqual({ value: "—", unit: "台幣" });
    expect(formatReference(null, "silver", null).value).toBe("—");
  });

  it("相對時間：一分鐘內與時鐘超前都是剛剛", () => {
    const ago = (seconds: number) => relativeTime(NOW_SEC - seconds, NOW);
    expect([ago(10), ago(-3 * 3600)]).toEqual(["剛剛", "剛剛"]);
    expect(ago(5 * 60)).toContain("分鐘");
    expect(ago(3 * 3600)).toContain("小時");
    expect(ago(2 * DAY)).toContain("天");
  });
});
