import data from "@/data/shop-sale.json";

// 商城現在賣的隨機禮盒與單買價（scripts/sync-official-box-odds.mjs 從客戶端 shopcity.ini 產生）。

const prices = new Map(Object.entries(data.boxes).map(([id, gp]) => [Number(id), gp]));

export const onSaleBoxIds: number[] = [...prices.keys()];

/** 單買價（購物金）；商城沒在賣為 null。 */
export function getSalePrice(boxItemId: number): number | null {
  return prices.get(boxItemId) ?? null;
}
