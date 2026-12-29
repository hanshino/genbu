import { describe, it, expect } from "vitest";
import { getItemSellPrice, getShops, getShopDetail, getShopsSellingItem } from "../shops";
import { getItemById } from "../items";
import { getDb } from "../../db";
import { shopLabel } from "../../constants/shop";

describe("getShops", () => {
  const shops = getShops();
  const byId = new Map(shops.map((s) => [s.id, s]));

  it("全部商店，分出武器店與道具店、各種計價方式", () => {
    const { c } = getDb().prepare(`SELECT COUNT(*) AS c FROM shops`).get() as { c: number };
    expect(shops).toHaveLength(c);
    expect(byId.get(9)!.kind).toBe("weapon");
    expect(byId.get(52)!.kind).toBe("item");
    const currencies = { 9: "gold", 52: "item", 54: "charm", 53: "hero-aura", 69: "achievement", 30: "other" };
    for (const [id, kind] of Object.entries(currencies)) {
      expect(byId.get(Number(id))!.currency.kind, id).toBe(kind);
    }
  });

  it("店名用開店 NPC，沒有 NPC 時用幣別、類型與大宗商品", () => {
    expect(shopLabel(byId.get(7)!)).toBe("莫愁谷道具店、藥鋪掌櫃、韓三娘");
    expect(shopLabel({ ...byId.get(1)!, npcNames: [] })).toBe("金幣武器店 · 衣");
    // 52／54 的 NPC 手動校正（資料內部標籤寫反），52 的位置指定曼陀羅城
    expect(byId.get(52)!.npcNames).toEqual(["謎霧兌換商人"]);
    expect(byId.get(52)!.location?.stageName).toBe("曼陀羅城");
    expect(byId.get(54)!.npcNames).toEqual(["魅力兌換商人"]);
    expect(byId.get(54)!.location?.stageName).toBe("成都少城");
  });

  it("NPC 不只一個位置時不顯示位置", () => {
    const placements = getDb().prepare(
      `SELECT COUNT(*) AS c FROM map_placements WHERE category = 'npc' AND npc_id IN (
         SELECT id FROM npc WHERE name IN (SELECT value FROM json_each(?)))`,
    );
    const ambiguous = shops.filter((s) => {
      const { c } = placements.get(JSON.stringify(s.npcNames)) as { c: number };
      return s.id !== 52 && c !== 1;
    });
    expect(ambiguous.length).toBeGreaterThan(0);
    for (const s of ambiguous) expect(s.location, `${s.id}`).toBeNull();
  });
});

describe("賣給商店", () => {
  const sellPrice = (id: number) => getItemSellPrice(getItemById(id)!);

  it("每家店都有收購比例，百萬官幣是唯一另外開價的道具", () => {
    const details = getShops().map((s) => getShopDetail(s.id)!);
    expect(details.every((d) => d.buyback !== null)).toBe(true);
    expect(getShopDetail(9)!.buyback).toEqual({ rate: 20, exceptions: [] });
    expect(details.flatMap((d) => d.buyback!.exceptions)).toEqual([
      { itemId: 24086, itemName: "百萬官幣", rate: 100 },
    ]);
  });

  it("金創藥定價 250 賣 50，百萬官幣賣原價，尾數捨去，不能賣的回 null", () => {
    expect(sellPrice(24007)).toBe(50);
    expect(sellPrice(24086)).toBe(1_000_000);
    expect(sellPrice(20001)).toBe(43); // 216 × 20% = 43.2
    expect(sellPrice(22070)).toBeNull(); // 弱靈魂守護者
  });
});

describe("商店販售", () => {
  it("售價是 real_price 不是 rate（青銅刀）；兌換店帶貨幣道具；查無回 null", () => {
    const d = getShopDetail(9)!;
    expect(d.currency).toEqual({ kind: "gold", itemId: null, itemName: null });
    const blade = d.sells.find((e) => e.itemId === 20001);
    expect(blade).toMatchObject({ itemName: "青銅刀", price: 324, rate: 150 });
    expect(getShopDetail(52)!.currency).toEqual({ kind: "item", itemId: 31765, itemName: "謎霧之心" });
    expect(getShopDetail(69)!.currency.kind).toBe("achievement");
    expect(getShopDetail(99999)).toBeNull();
  });

  it("從道具反查商店，依售價排序；沒人賣回空陣列", () => {
    const rows = getShopsSellingItem(20001);
    expect(rows).toMatchObject([
      { shopId: 2, price: 280, rate: 130, currency: { kind: "gold" } },
      { shopId: 9, price: 324, rate: 150, npcNames: getShopDetail(9)!.npcNames },
    ]);
    expect(getShopsSellingItem(999999)).toEqual([]);
  });
});
