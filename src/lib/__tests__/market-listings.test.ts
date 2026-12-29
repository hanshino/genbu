import { describe, expect, it } from "vitest";
import {
  STALE_AFTER_SECONDS,
  baseAttributes,
  groupByStall,
  isIndividualListing,
  isOwnerHash,
  isStale,
  listingStateText,
  mergeStacks,
  normalizeSearchParams,
  parseListingData,
  pickDefaultServer,
  priceScale,
  shownListingCount,
  summarizeByItem,
  switchServerParams,
  type MarketListing,
} from "@/lib/market-listings";
import { displayableAttributeKeys } from "@/lib/constants/i18n";
import type { Item } from "@/lib/types/item";

function listing(overrides: Partial<MarketListing> = {}): MarketListing {
  return {
    ownerHash: "a",
    itemId: 100,
    price: 1000,
    count: 1,
    strengthen: 0,
    stats: [],
    stones: [],
    bindsLeft: null,
    refineLeft: null,
    zhenjie: false,
    sign: "招牌",
    name: "攤主",
    ...overrides,
  };
}

describe("單筆掛單", () => {
  it("掃描時間超過期限才算過期", () => {
    const now = 1_800_000_000_000;
    expect(isStale(now / 1000 - STALE_AFTER_SECONDS, now)).toBe(false);
    expect(isStale(now / 1000 - STALE_AFTER_SECONDS - 1, now)).toBe(true);
  });

  it("壞掉或缺漏的 JSON 一律當作沒有", () => {
    const empty = { stats: [], stones: [], bindsLeft: null, refineLeft: null, zhenjie: false };
    for (const raw of [null, "{oops", '{"stats": [1], "stones": "x"}']) {
      expect(parseListingData(raw)).toEqual(empty);
    }
  });

  it("有素質、強化、鑲嵌，或道具本身是裝備，就用卡片", () => {
    expect(isIndividualListing(listing(), "NORMAL_ITEM")).toBe(false);
    expect(isIndividualListing(listing({ stats: [["外功", 0]] }), "NORMAL_ITEM")).toBe(true);
    expect(isIndividualListing(listing({ strengthen: 5 }), null)).toBe(true);
    expect(isIndividualListing(listing({ stones: [1] }), null)).toBe(true);
    expect(isIndividualListing(listing(), "BOOT")).toBe(true);
  });

  it("綁定、煉化、真解依序串起來；都沒有回 null", () => {
    expect(listingStateText(listing())).toBeNull();
    expect(listingStateText(listing({ bindsLeft: 3, refineLeft: 1 }))).toBe(
      "可綁定 3 次，可煉化 1 次",
    );
    expect(listingStateText(listing({ bindsLeft: 0, refineLeft: 0, zhenjie: true }))).toBe(
      "不可再綁定，不可再煉化，已真解",
    );
  });

  it("道具屬性只列非零欄位，傷害上下限合成一列排最前", () => {
    const zeros = Object.fromEntries(displayableAttributeKeys.map((key) => [key, 0]));
    const item = { ...zeros, critical: 14, min_damage: 1450, max_damage: 1494 } as unknown as Item;
    expect(baseAttributes(item)).toEqual([
      { label: "傷害", value: "1,450 至 1,494" },
      { label: "重擊", value: "14" },
    ]);
  });
});

describe("彙整", () => {
  const rows = [
    listing({ ownerHash: "a", itemId: 1, price: 300, count: 2 }),
    listing({ ownerHash: "a", itemId: 1, price: 100 }),
    listing({ ownerHash: "b", itemId: 1, price: 200 }),
    listing({ ownerHash: "b", itemId: 2, price: 50, count: 10 }),
    listing({ ownerHash: "b", itemId: 3, price: 50 }),
  ];

  it("價格刻度：沒有掛單、只有一種價格、或左低右高且同價往上疊", () => {
    expect(priceScale([])).toBeNull();
    expect(priceScale([500, 500])).toEqual({ kind: "single", price: 500, count: 2 });
    const scale = priceScale([500, 200, 300, 200, 300]);
    expect(scale).toMatchObject({ kind: "range", min: 200, max: 500 });
    const ticks = scale?.kind === "range" ? scale.ticks : [];
    const third = expect.closeTo(100 / 3);
    expect(ticks.map((t) => [t.percent, t.stack])).toEqual([
      [0, 0],
      [0, 1],
      [third, 0],
      [third, 1],
      [100, 0],
    ]);
  });

  it("同攤同價合成一列加總數量，不同攤不合併", () => {
    const merged = mergeStacks([
      listing({ count: 1 }),
      listing({ count: 2 }),
      listing({ ownerHash: "b" }),
      listing({ price: 2000 }),
    ]);
    expect(merged.map((l) => [l.ownerHash, l.price, l.count])).toEqual([
      ["a", 1000, 3],
      ["b", 1000, 1],
      ["a", 2000, 1],
    ]);
  });

  it("每種道具一列，依掛單數排；每攤一組，依商品筆數排", () => {
    expect(summarizeByItem(rows).slice(0, 2)).toEqual([
      { itemId: 1, min: 100, max: 300, stalls: 2, pieces: 4, listings: 3 },
      { itemId: 2, min: 50, max: 50, stalls: 1, pieces: 10, listings: 1 },
    ]);
    expect(groupByStall(rows).map((s) => [s.ownerHash, s.listings.length])).toEqual([
      ["b", 3],
      ["a", 2],
    ]);
  });

  it("筆數只算遊戲資料庫查得到的道具", () => {
    expect(shownListingCount(rows, new Map([[1, {}]]))).toBe(3);
  });

  it("預設伺服器取第一個有掛單的，都沒有就用第一個", () => {
    const entry = (server: "flower" | "fish", listings: MarketListing[]) => ({ server, listings });
    expect(pickDefaultServer([entry("flower", []), entry("fish", rows)])).toBe("fish");
    expect(pickDefaultServer([entry("flower", []), entry("fish", [])])).toBe("flower");
  });
});

describe("網址參數", () => {
  it("換伺服器只保留瀏覽方式與搜尋字", () => {
    const params = switchServerParams(
      "server=flower&view=stalls&q=%E5%8A%8D&group=weapon&sub=CLAW&page=3&stall=abc",
      "fish",
    );
    expect(Object.fromEntries(params)).toEqual({ server: "fish", view: "stalls", q: "劍" });
  });

  it("重複的參數取第一個，空陣列當沒有", () => {
    expect(normalizeSearchParams({ q: ["a", "b"], view: "stalls", page: [] })).toEqual({
      q: "a",
      view: "stalls",
      page: undefined,
    });
  });

  it("攤主代碼只收 16 碼小寫十六進位", () => {
    expect(isOwnerHash("0123456789abcdef")).toBe(true);
    for (const bad of [
      "",
      "0123456789abcde",
      "0123456789abcdef0",
      "0123456789ABCDEF",
      "0123456789abcdeg",
      "0123456789abcde\n",
      "../../etc/passwd",
    ]) {
      expect(isOwnerHash(bad), bad).toBe(false);
    }
  });
});
