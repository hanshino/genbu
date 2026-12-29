import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { MarketPriceSection } from "@/components/items/market-price-section";
import type { PriceReport } from "@/lib/queries/market-prices";

vi.mock("next/navigation", () => ({ usePathname: () => "/items/24086" }));

const report = (id: number, overrides: Partial<PriceReport> = {}): PriceReport => ({
  id,
  itemId: 24086,
  server: "fish",
  currency: "silver",
  amount: 19_000_000,
  nickname: "柳三刀",
  tag: `4b20${id}`,
  netVotes: 0,
  myVote: 0,
  mine: false,
  createdAt: Math.floor(Date.now() / 1000) - 3600,
  awaken: 0,
  bindLeft: null,
  bindExpand: null,
  enhance: [],
  ...overrides,
});
const USER = { nickname: "英雄", tag: "8a3f2" };
const fetchMock = vi.fn();

function setup(
  reports: PriceReport[],
  props: Partial<ComponentProps<typeof MarketPriceSection>> = {},
) {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, reports }) });
  render(<MarketPriceSection itemId={24086} itemName="玄鐵重劍" user={null} {...props} />);
  return userEvent.setup();
}
/** 參考價和單筆回報可能出現同樣的數字，斷言一律限縮在參考價面板內。 */
const reference = async () => within(await screen.findByRole("group", { name: "參考價" }));

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it("參考價只取當前伺服器、沒爭議的回報；有爭議的仍列出", async () => {
  setup([
    report(1),
    report(2, { currency: "official", amount: 18 }),
    report(3, { server: "flower", amount: 990_000_000 }),
    report(4, { amount: 42_000_000, netVotes: -2 }),
  ]);
  // [1900 萬, 1800 萬] 的中位數
  expect(await (await reference()).findByText("1,850")).toBeInTheDocument();
  expect(await (await reference()).findByText(/由 2 筆回報算出/)).toBeInTheDocument();
  expect(screen.getByText("有爭議")).toBeInTheDocument();
  expect(screen.getByText("4,200")).toBeInTheDocument();
});

it("沒設匯率：台幣報價不納入，切到台幣顯示破折號並留設定入口", async () => {
  const user = setup([report(1), report(2, { currency: "twd", amount: 600 })]);
  expect(await (await reference()).findByText("1,900")).toBeInTheDocument();
  expect(screen.getByText("另有 1 筆現金報價未納入計算")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "台幣" }));
  expect(await (await reference()).findByText("—")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "設定台幣匯率" })).toBeInTheDocument();
});

it("沒有任何回報且未登入：收成一行，只給登入連結", async () => {
  setup([]);
  expect(await screen.findByText(/還沒有人報過價/)).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "參考價" })).toBeNull();
  expect(screen.queryByRole("button", { name: "回報價格" })).toBeNull();
  expect(screen.getByText("使用 LINE 登入")).toBeInTheDocument();
});

it("沒有回報但已登入：展開表單聚焦金額，超過一萬才回放萬／億幫忙讀位數", async () => {
  const user = setup([], { user: USER });
  await user.click(await screen.findByRole("button", { name: "回報價格" }));
  const amount = screen.getByLabelText(/價格/);
  expect(amount).toHaveFocus();
  await user.type(amount, "1000");
  expect(screen.queryByText(/^= /)).toBeNull();
  await user.type(amount, "000");
  expect(screen.getByText("= 100 萬銀兩")).toBeInTheDocument();
});

it("自己的回報只能刪除、別人的只能投票；確認後才真的打 DELETE", async () => {
  const user = setup([report(7, { mine: true }), report(8)], { user: USER });
  const remove = await screen.findByRole("button", { name: "刪除我的回報" });
  expect(screen.getAllByRole("button", { name: "認同這筆回報" })).toHaveLength(1);
  const deletes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE");

  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  await user.click(remove);
  expect(deletes()).toEqual([]);
  await user.click(remove);
  expect(deletes()).toEqual([["/api/reports/7", { method: "DELETE" }]]);
  expect(await screen.findByText("已刪除這筆回報。")).toBeInTheDocument();
});

it("強化過的回報不進參考價、另外列一區；綁定次數只顯示，照樣算", async () => {
  setup(
    [
      report(1, { bindLeft: 1, bindExpand: 0 }),
      report(2, { amount: 18_000_000 }),
      report(3, { amount: 940_000_000, awaken: 12, enhance: ["matk:8"] }),
    ],
    { canEnhance: true, awakenMax: 20 },
  );
  expect(await (await reference()).findByText("1,850")).toBeInTheDocument();
  expect(await (await reference()).findByText(/由 2 筆乾淨裝回報算出/)).toBeInTheDocument();
  for (const text of ["強化過 · 1 筆", "內勁 +8", "覺醒 +12", "綁 1 擴 0"])
    expect(screen.getByText(text)).toBeInTheDocument();
});

it("只能覺醒的坐騎：那一區叫覺醒過，表單不問強化；都不能的道具沒有補充狀態", async () => {
  const user = setup([report(1), report(2, { awaken: 5 })], { user: USER, awakenMax: 20 });
  expect(await screen.findByText("覺醒過 · 1 筆")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /補充狀態/ }));
  expect(screen.getByLabelText("覺醒")).toBeInTheDocument();
  expect(screen.queryByLabelText("強化屬性")).toBeNull();
  cleanup();
  setup([report(1)], { user: USER });
  // 表單一掛載就在，列表要等 fetch 回來；等錯對象就會隨著機器忙不忙時好時壞。
  expect(await screen.findByText("最近的回報")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /補充狀態/ })).toBeNull();
});
