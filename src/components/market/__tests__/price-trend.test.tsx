import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PriceTrend } from "@/components/market/price-trend";
import type { TrendDay } from "@/lib/market-trend";

const AS_OF = 20_802; // 2026/12/15
const run = (from: number, to: number, price = 2_000_000): TrendDay[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    day: AS_OF + from + i,
    price,
    low: price,
    high: price,
    stalls: 1,
  }));

const base = { sellers: 3, asOf: AS_OF, stale: false, equipment: false };

describe("PriceTrend", () => {
  it("有人賣：目前最低與 7 天漲跌", () => {
    render(<PriceTrend {...base} days={run(-20, 0)} now={1_000_000} />);
    expect(screen.getByText("目前最低")).toBeInTheDocument();
    expect(screen.getByText("−50%")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "全部" })).toBeNull();
  });

  it("掃描停了：不說是目前的價", () => {
    render(<PriceTrend {...base} stale days={run(-20, 0)} now={1_000_000} />);
    expect(screen.getByText("最後掃到的最低價")).toBeInTheDocument();
    expect(screen.queryByText("目前最低")).toBeNull();
  });

  it("剛斷貨：寫最後開價與幾天前，不顯示漲跌", () => {
    render(<PriceTrend {...base} days={run(-20, -3)} now={null} />);
    expect(screen.getByText("目前沒人賣")).toBeInTheDocument();
    expect(screen.getByText(/最後開價 200 萬銀兩/)).toBeInTheDocument();
    expect(screen.getByText("3 天前")).toBeInTheDocument();
    expect(screen.queryByText(/比 7 天前/)).toBeNull();
  });

  it("斷貨超過 30 天收成一行，點開直接看全部", async () => {
    render(<PriceTrend {...base} days={run(-60, -42)} now={null} />);
    expect(screen.queryByText("目前沒人賣")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /最後一次有人賣：11\/3/ }));
    expect(screen.getByText("目前沒人賣")).toBeVisible();
    expect(screen.getByRole("button", { name: "全部" })).toHaveAttribute("aria-pressed", "true");
  });

  it("選的範圍裡沒人賣，給一句話而不是空圖", async () => {
    render(<PriceTrend {...base} days={run(-25, -10)} now={null} />);
    await userEvent.click(screen.getByRole("button", { name: "7 天" }));
    expect(screen.getByText("這 7 天沒有人賣")).toBeInTheDocument();
  });

  it("斷貨後又有人賣：有現價，7 天前沒價可比就不寫漲跌", () => {
    render(<PriceTrend {...base} days={[...run(-60, -40), ...run(0, 0)]} now={1_500_000} />);
    expect(screen.getByText("目前最低")).toBeInTheDocument();
    expect(screen.queryByText(/比 7 天前/)).toBeNull();
  });
});
