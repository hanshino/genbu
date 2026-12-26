import { describe, expect, it } from "vitest";
import { getBoxYear } from "@/lib/box-years";
import { getDb } from "@/lib/db";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { onSaleBoxIds } from "@/lib/shop-sale";
import { getTopUpOrnamentIds } from "../items";
import { getMysterySources, getSaleSourceMap } from "../mystery";
import { ACHIEVEMENT_SHOP_ID, getObtainMap } from "../obtain";

const map = getObtainMap();
const all = [...map.values()].flat();

describe("現在拿得到的管道", () => {
  it("商城販售中的禮盒開得到的，每件都有一筆帶機率的商城來源，而且排第一", () => {
    const sale = getSaleSourceMap();
    expect(sale.size).toBeGreaterThan(0);
    for (const [itemId, s] of sale) {
      expect(map.get(itemId)![0], String(itemId)).toEqual({
        kind: "sale",
        label: s.boxName,
        href: `/items/${s.boxItemId}`,
        prob: s.prob,
      });
    }
    // 同一個販售中的禮盒不再重複列成一般開箱
    const onSale = new Set(onSaleBoxIds.map((id) => `/items/${id}`));
    for (const itemId of sale.keys())
      expect(map.get(itemId)!.some((s) => s.kind === "box" && onSale.has(s.href ?? ""))).toBe(false);
  });

  it("成就商店賣的都標成就商店，帶價格", () => {
    const sells = getDb()
      .prepare(`SELECT item_id AS id, real_price AS price FROM shop_sells WHERE shop_id = ?`)
      .all(ACHIEVEMENT_SHOP_ID) as { id: number; price: number }[];
    expect(sells.length).toBeGreaterThan(0);
    for (const s of sells) {
      const src = map.get(s.id)?.find((x) => x.kind === "achievement");
      expect(src?.price?.currency, String(s.id)).toBe("成就幣");
    }
  });

  it("連結都指到存在的頁面種類，編號不是空的", () => {
    for (const s of all) if (s.href) expect(s.href).toMatch(/^\/(items|shops|monsters|missions|npcs|maps|compounds)\/\d+$|^\/guides\//);
  });

  it("儲值活動飾品是有煉化次數的中飾，客戶端查不到任何管道", () => {
    const ids = getTopUpOrnamentIds();
    expect(ids.size).toBeGreaterThan(0);
    for (const id of ids) expect(map.has(id), String(id)).toBe(false);
  });

  it("測試道具當成佔位資料", () => {
    const names = getDb()
      .prepare(`SELECT DISTINCT name FROM items WHERE equip_slot = 'ORNAMENT_2' AND name LIKE '%測試道具%'`)
      .pluck()
      .all() as string[];
    for (const n of names) expect(isPlaceholderItemName(n), n).toBe(true);
  });
});

describe("禮盒推出年份", () => {
  it("年份在合理範圍，查不到是 null，不亂猜", () => {
    expect(getBoxYear(-1)).toBeNull();
    const thisYear = new Date().getFullYear();
    for (const id of onSaleBoxIds) {
      const y = getBoxYear(id);
      if (y !== null) {
        expect(y).toBeGreaterThanOrEqual(2008);
        expect(y).toBeLessThanOrEqual(thisYear + 1);
      }
    }
  });

  it("哪些寶箱開得到：每個來源的年份跟禮盒自己的年份一致", () => {
    const itemId = [...getSaleSourceMap().keys()][0];
    const sources = getMysterySources(itemId);
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) expect(s.year ?? null).toBe(getBoxYear(s.boxItemId));
  });
});
