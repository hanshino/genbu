import { describe, expect, it } from "vitest";
import { getBoxYear } from "@/lib/box-years";
import { getDb } from "@/lib/db";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { onSaleBoxIds } from "@/lib/shop-sale";
import { getTopUpOrnamentIds } from "../items";
import { getMysterySources, getSaleSourceMap } from "../mystery";
import { ACHIEVEMENT_SHOP_ID, getObtainMap } from "../obtain";

const map = getObtainMap();

describe("現在拿得到的管道", () => {
  it("販售中禮盒開得到的，商城來源排第一並帶機率，不再重複列成一般開箱", () => {
    const sale = getSaleSourceMap();
    expect(sale.size).toBeGreaterThan(0);
    const onSale = new Set(onSaleBoxIds.map((id) => `/items/${id}`));
    for (const [itemId, s] of sale) {
      const [first, ...rest] = map.get(itemId)!;
      const href = `/items/${s.boxItemId}`;
      expect(first, String(itemId)).toEqual({ kind: "sale", label: s.boxName, href, prob: s.prob });
      expect(rest.some((x) => x.kind === "box" && onSale.has(x.href ?? ""))).toBe(false);
    }
  });

  it("成就商店賣的都標成就商店，價格用成就幣", () => {
    const sells = getDb()
      .prepare(`SELECT item_id FROM shop_sells WHERE shop_id = ?`)
      .pluck()
      .all(ACHIEVEMENT_SHOP_ID) as number[];
    expect(sells.length).toBeGreaterThan(0);
    for (const id of sells) {
      const source = map.get(id)?.find((x) => x.kind === "achievement");
      expect(source?.price?.currency, String(id)).toBe("成就幣");
    }
  });

  it("連結都指到存在的頁面種類，編號不是空的", () => {
    const page =
      /^\/(items|shops|monsters|missions|npcs|maps|compounds)\/\d+$|^\/guides\//;
    const hrefs = [...map.values()].flat().flatMap((s) => s.href ?? []);
    expect(hrefs.filter((href) => !page.test(href))).toEqual([]);
  });

  it("儲值活動飾品查不到任何管道；測試道具當成佔位資料", () => {
    const ids = [...getTopUpOrnamentIds()];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => map.has(id))).toEqual([]);
    expect(isPlaceholderItemName("測試道具")).toBe(true);
  });
});

it("禮盒年份：查不到是 null，道具頁列的來源年份跟禮盒自己的一致", () => {
  expect(getBoxYear(-1)).toBeNull();
  const sources = getMysterySources([...getSaleSourceMap().keys()][0]);
  expect(sources.length).toBeGreaterThan(0);
  for (const s of sources) expect(s.year ?? null).toBe(getBoxYear(s.boxItemId));
});
