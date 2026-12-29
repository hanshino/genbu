import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MarketListing } from "@/lib/market-listings";
import { dayNumber } from "@/lib/market-trend";

const queries = vi.hoisted(() => ({
  getItemListings: vi.fn(),
  getMarketItemInfo: vi.fn(),
  getStoneInfo: () => new Map(),
}));
vi.mock("@/lib/queries/market-listings", () => queries);
const daily = vi.hoisted(() => ({ getItemTrend: vi.fn() }));
vi.mock("@/lib/queries/market-daily", () => daily);

import { ItemMarketListings } from "@/components/market/item-market-listings";

const listing = (price: number, ownerHash: string, strengthen = 3): MarketListing => ({
  ownerHash,
  itemId: 7,
  price,
  count: 1,
  strengthen,
  stats: [],
  stones: [],
  bindsLeft: strengthen ? 0 : null,
  refineLeft: strengthen ? 2 : null,
  zhenjie: false,
  sign: "賣劍",
  name: "攤主甲",
});

async function show(type: string, servers: Record<string, MarketListing[]>) {
  const started = Math.floor(Date.now() / 1000) - 120;
  queries.getItemListings.mockReturnValue(
    Object.entries(servers).map(([server, listings]) => ({
      scan: { scanId: 1, server, started },
      listings,
    })),
  );
  const item = { id: 7, name: "測試長劍", type, level: 10, attributes: [], icon: null };
  queries.getMarketItemInfo.mockReturnValue(new Map([[7, item]]));
  render(await ItemMarketListings({ itemId: 7 }));
}
const trend = () => {
  const day = dayNumber(Date.now() / 1000);
  const price = 1_000_000;
  return {
    sellers: 3,
    days: [1, 0].map((i) => ({ day: day - i, price, low: price, high: price, stalls: 1 })),
  };
};

beforeEach(() => daily.getItemTrend.mockReset().mockReturnValue(null));

it("只有強化過的在賣時，走勢不把它的價當成目前最低", async () => {
  daily.getItemTrend.mockReturnValue(trend());
  await show("SWORD", { fish: [listing(2_000_000, "a")] });
  expect(screen.getByText("目前沒有未強化的在賣")).toBeInTheDocument();
  expect(screen.getByText(/最後開價 100 萬銀兩/)).toBeInTheDocument();
});

it("兩台都沒人賣：空狀態沒有展開按鈕，預設看有走勢的那台", async () => {
  daily.getItemTrend.mockImplementation((server) => (server === "flower" ? trend() : null));
  await show("SWORD", { fish: [], flower: [] });
  expect(screen.getByText(/目前沒有人在賣「測試長劍」/)).toBeInTheDocument();
  expect(screen.getByText("目前沒人賣")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /筆掛單/ })).toBeNull();
});

it("預設顯示有掛單的伺服器並收合：卡片在 DOM 裡但看不到，點擊後展開", async () => {
  await show("SWORD", { flower: [], fish: [listing(2_000_000, "a"), listing(5_000_000, "b")] });
  expect(screen.getByText("2 攤 2 件")).toBeVisible();
  const trigger = screen.getByRole("button", { name: "顯示 2 筆掛單" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  const cards = screen.getAllByRole("heading", { name: /測試長劍/, hidden: true });
  expect(cards).toHaveLength(2);
  expect(cards[0]).not.toBeVisible();

  await userEvent.click(trigger);
  expect(screen.getByRole("button", { name: "收合" })).toHaveAttribute("aria-expanded", "true");
  expect(cards[0]).toBeVisible();
  expect(screen.getAllByText("不可再綁定，可煉化 2 次")).toHaveLength(2);
});

it("一般道具：筆數是同攤同價合併後的列數，和展開後看到的一致", async () => {
  const plain = [listing(100, "a", 0), listing(100, "a", 0), listing(200, "b", 0)];
  await show("POTION", { fish: plain });
  await userEvent.click(screen.getByRole("button", { name: "顯示 2 筆掛單" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
});
