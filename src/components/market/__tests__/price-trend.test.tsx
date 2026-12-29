import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PriceTrend } from "@/components/market/price-trend";
import type { TrendDay } from "@/lib/market-trend";

const AS_OF = 20_802; // 2026/12/15
const price = 2_000_000;
const run = (from: number, to: number): TrendDay[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    day: AS_OF + from + i,
    price,
    low: price,
    high: price,
    stalls: 1,
  }));
const show = (days: TrendDay[], now: number | null, stale = false) =>
  render(
    <PriceTrend sellers={3} asOf={AS_OF} equipment={false} stale={stale} days={days} now={now} />,
  ).container;

it("有人賣：目前最低與 7 天漲跌；掃描停了就不說是目前的價", () => {
  const live = show(run(-20, 0), 1_000_000);
  expect(live).toHaveTextContent("目前最低");
  expect(live).toHaveTextContent("−50%");
  const stale = show(run(-20, 0), 1_000_000, true);
  expect(stale).toHaveTextContent("最後掃到的最低價");
  expect(stale).not.toHaveTextContent("目前最低");
});

it("7 天前沒價可比就不寫漲跌；剛斷貨寫最後開價與幾天前", () => {
  expect(show([...run(-60, -40), ...run(0, 0)], 1_500_000)).not.toHaveTextContent("比 7 天前");
  const soldOut = show(run(-20, -3), null);
  expect(soldOut).toHaveTextContent("目前沒人賣");
  expect(soldOut).toHaveTextContent(/最後開價 200 萬銀兩/);
  expect(soldOut).toHaveTextContent("3 天前");
  expect(soldOut).not.toHaveTextContent("比 7 天前");
});

it("斷貨超過 30 天收成一行，點開直接看全部；選的範圍沒人賣給一句話", async () => {
  show(run(-60, -42), null);
  expect(screen.queryByText("目前沒人賣")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /最後一次有人賣：11\/3/ }));
  expect(screen.getByText("目前沒人賣")).toBeVisible();
  expect(screen.getByRole("button", { name: "全部" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "7 天" }));
  expect(screen.getByText("這 7 天沒有人賣")).toBeInTheDocument();
});
