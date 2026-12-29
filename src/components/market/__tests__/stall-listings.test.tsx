import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { STALL_PREVIEW_LIMIT, StallListings } from "@/components/market/stall-listings";
import type { MarketItemInfo, MarketListing } from "@/lib/market-listings";

const SWORD = 7;
const HERB = 8;
const info = (id: number, name: string, type: string | null): [number, MarketItemInfo] => [
  id,
  { id, name, type, level: 10, attributes: [], icon: null },
];
const items = new Map([info(SWORD, "測試長劍", "SWORD"), info(HERB, "測試草藥", null)]);
const listing = (itemId: number, price: number): MarketListing => ({
  ownerHash: "0123456789abcdef",
  itemId,
  price,
  count: 1,
  strengthen: 0,
  stats: [],
  stones: [],
  bindsLeft: null,
  refineLeft: null,
  zhenjie: false,
  sign: "賣劍",
  name: "攤主甲",
});

/** 傳 [道具, 價格] 清單，回傳畫出來的 [裝備卡數, 一般道具列數, 看全部連結文字] */
function show(list: [number, number][], limit?: number) {
  const { unmount } = render(
    <StallListings
      listings={list.map(([id, price]) => listing(id, price))}
      items={items}
      stones={new Map()}
      limit={limit}
      moreHref="/market/stalls/x"
    />,
  );
  const more = screen.queryByRole("link", { name: /看這一攤全部/ });
  if (more) expect(more).toHaveAttribute("href", "/market/stalls/x");
  const result = [
    screen.queryAllByRole("heading", { name: "測試長劍" }).length,
    screen.queryAllByRole("link", { name: "測試草藥" }).length,
    more?.textContent ?? null,
  ];
  unmount();
  return result;
}

it("預覽最多 4 筆（裝備卡在前），超過才連到攤位頁；沒給 limit 全部畫出來", () => {
  const swords = (n: number) => Array.from({ length: n }, (_, i) => [SWORD, i] as [number, number]);
  const herbs = (...prices: number[]) => prices.map((p) => [HERB, p] as [number, number]);
  const more = expect.stringContaining("全部 5 筆");
  expect(show(swords(5), STALL_PREVIEW_LIMIT)).toEqual([4, 0, more]);
  expect(show([...swords(2), ...herbs(3, 4, 5)], STALL_PREVIEW_LIMIT)).toEqual([2, 2, more]);
  expect(show(swords(4), STALL_PREVIEW_LIMIT)).toEqual([4, 0, null]);
  // 同攤同價先合併再算筆數
  expect(show(herbs(1, 1, 1, 2, 3), STALL_PREVIEW_LIMIT)).toEqual([0, 3, null]);
  expect(show(swords(6))).toEqual([6, 0, null]);
});
