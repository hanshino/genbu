import { getDb } from "@/lib/db";
import { shopCurrencyKind, shopKindOf } from "@/lib/constants/shop";
import type {
  ItemShopSale,
  ShopBuyback,
  ShopCurrency,
  ShopDetail,
  ShopNpcInfo,
  ShopSummary,
} from "@/lib/types/shop";

const SHOP_NPC_OVERRIDES = new Map<number, string>([
  [52, "謎霧兌換商人"],
  [54, "魅力兌換商人"],
]);

let shopNpcCache: Map<number, ShopNpcInfo> | undefined;

function getShopNpcInfo(shopId: number): ShopNpcInfo {
  if (!shopNpcCache) {
    const db = getDb();
    const names = db.prepare(
      // 開店訊息本身沒標說話者（兌換/活動店常見）時，改取上一句對話的 NPC。
      // ponytail: 只回溯一層；更深層多半是「解任務npc」這類泛用名，不採用。
      `WITH open_msgs AS (
         SELECT t.a0 AS shopId, m.file_no, m.msg_id, ns.name
         FROM trigger_ops t
         JOIN messages m ON m.file_no = t.file_no AND m.msg_id = t.msg_id
         LEFT JOIN npc_strings ns ON ns.id = m.name_id AND ns.name <> ''
         WHERE t.kind = 'A' AND t.op = 5
       )
       SELECT shopId, name FROM open_msgs WHERE name IS NOT NULL
       UNION
       SELECT o.shopId, ns.name
       FROM open_msgs o
       JOIN dialogue_edges e ON e.to_msg = o.msg_id
       JOIN messages pm ON pm.file_no = o.file_no AND pm.msg_id = e.from_msg
       JOIN npc_strings ns ON ns.id = pm.name_id AND ns.name <> ''
       WHERE o.name IS NULL
       ORDER BY 1, 2`,
    ).all() as Array<{ shopId: number; name: string }>;
    const cache = new Map<number, ShopNpcInfo>();
    for (const row of names) {
      const info = cache.get(row.shopId) ?? { npcNames: [], location: null };
      info.npcNames.push(row.name);
      cache.set(row.shopId, info);
    }

    // ponytail: 點 NPC 直接開店、無說話者的店，手動對照。開店訊息內文是內部標籤且 52/54 寫反
    // （52 收謎霧之心、54 賣魅力禮包），依販售內容與玩家實測校正。新增同類店時補這裡。
    for (const [shopId, name] of SHOP_NPC_OVERRIDES) {
      cache.set(shopId, { npcNames: [name], location: null });
    }

    // ponytail: 位置僅能依 NPC 名稱比對；總配置筆數非一筆就不顯示，精確對應需資料提供 NPC ID。
    const placements = db.prepare(
      `SELECT p.stage_id AS stageId, p.stage_kind AS stageKind, s.name AS stageName,
              p.tile_x AS x, p.tile_y AS y
       FROM map_placements p
       LEFT JOIN stages s ON s.kind = p.stage_kind AND s.id = p.stage_id
       WHERE p.category = 'npc' AND p.npc_id IN (
         SELECT id FROM npc WHERE name IN (SELECT value FROM json_each(?))
       )
       LIMIT 2`,
    );
    for (const info of cache.values()) {
      const rows = placements.all(JSON.stringify(info.npcNames)) as Array<
        NonNullable<ShopNpcInfo["location"]>
      >;
      if (rows.length === 1 && rows[0].stageName && rows[0].x != null && rows[0].y != null) {
        info.location = rows[0];
      }
    }
    // 謎霧兌換商人另有木丸島三點配置，玩家實測主要在曼陀羅城，指定顯示。
    const shop52 = cache.get(52);
    if (shop52) shop52.location = { stageId: 264, stageKind: "stage", stageName: "曼陀羅城", x: 16, y: 56 };
    shopNpcCache = cache;
  }
  return shopNpcCache.get(shopId) ?? { npcNames: [], location: null };
}

/** 全部商店 + 販售種數彙總,依 id 排序。 */
export function getShops(): ShopSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.id,
              s.castle_id AS castleId,
              s.style0    AS style0,
              cur.name    AS currencyItemName,
              (SELECT COUNT(*) FROM shop_sells ss WHERE ss.shop_id = s.id) AS sellCount,
              (SELECT i.type_name
               FROM shop_sells ss JOIN items i ON i.id = ss.item_id
               WHERE ss.shop_id = s.id AND i.type_name IS NOT NULL AND i.type_name <> ''
               GROUP BY i.type_name
               ORDER BY COUNT(*) DESC, i.type_name
               LIMIT 1) AS mainType
       FROM shops s
       LEFT JOIN items cur ON cur.id = s.style0 AND s.style0 > 100
       ORDER BY s.id`,
    )
    .all() as Array<{
    id: number;
    castleId: number | null;
    style0: number | null;
    currencyItemName: string | null;
    sellCount: number;
    mainType: string | null;
  }>;
  return rows.map((r) => {
    const currencyKind = shopCurrencyKind(r.style0);
    return {
      id: r.id,
      ...getShopNpcInfo(r.id),
      castleId: r.castleId,
      kind: shopKindOf(r.id),
      currency: {
        kind: currencyKind,
        itemId: currencyKind === "item" ? r.style0 : null,
        itemName: currencyKind === "item" ? r.currencyItemName : null,
      },
      mainType: r.mainType,
      sellCount: r.sellCount,
    };
  });
}

/** 全部商店 id（sitemap 用的輕量查詢）。 */
export function getAllShopIds(): number[] {
  const db = getDb();
  return (db.prepare(`SELECT id FROM shops`).all() as { id: number }[]).map((r) => r.id);
}

// 每家店通常只列一件道具，那一列就是整家店的收購比例；百萬官幣是唯一另外開價的。
const SHOP_BUY_RATE_SQL = `SELECT shop_id, MIN(rate) AS rate FROM shop_buys GROUP BY shop_id`;

function getShopBuyback(shopId: number): ShopBuyback | null {
  const db = getDb();
  const base = db.prepare(`SELECT MIN(rate) AS rate FROM shop_buys WHERE shop_id = ?`).get(shopId) as {
    rate: number | null;
  };
  if (base.rate === null) return null;
  const exceptions = db
    .prepare(
      `SELECT b.item_id AS itemId, i.name AS itemName, b.rate FROM shop_buys b JOIN items i ON i.id = b.item_id
       WHERE b.shop_id = ? AND b.rate <> ? ORDER BY b.item_id`,
    )
    .all(shopId, base.rate) as ShopBuyback["exceptions"];
  return { rate: base.rate, exceptions };
}

/** 一件道具賣給商店拿到的銀兩（多數商店的比例；有另外開價的用那個）。不能賣或不值錢回 null。 */
export function getItemSellPrice(item: { id: number; value: number; no_shop: number }): number | null {
  if (item.no_shop) return null;
  const db = getDb();
  const { rate } = db
    .prepare(
      `WITH base AS (${SHOP_BUY_RATE_SQL})
       SELECT COALESCE(
         (SELECT MAX(b.rate) FROM shop_buys b JOIN base ON base.shop_id = b.shop_id
          WHERE b.item_id = ? AND b.rate <> base.rate),
         (SELECT rate FROM base GROUP BY rate ORDER BY COUNT(*) DESC LIMIT 1)
       ) AS rate`,
    )
    .get(item.id) as { rate: number };
  return Math.floor((item.value * rate) / 100) || null;
}

/** 單一商店 + 販售清單(依售價);不存在回傳 null。 */
export function getShopDetail(id: number): ShopDetail | null {
  const db = getDb();
  const shop = db
    .prepare(
      `SELECT sh.id,
              sh.castle_id AS castleId,
              sh.style0    AS style0,
              cur.name     AS currencyItemName,
              (SELECT i.type_name
               FROM shop_sells ss JOIN items i ON i.id = ss.item_id
               WHERE ss.shop_id = sh.id AND i.type_name IS NOT NULL AND i.type_name <> ''
               GROUP BY i.type_name
               ORDER BY COUNT(*) DESC, i.type_name
               LIMIT 1) AS mainType
       FROM shops sh
       LEFT JOIN items cur ON cur.id = sh.style0 AND sh.style0 > 100
       WHERE sh.id = ?`,
    )
    .get(id) as
    | {
        id: number;
        castleId: number | null;
        style0: number | null;
        currencyItemName: string | null;
        mainType: string | null;
      }
    | undefined;
  if (!shop) return null;

  const currencyKind = shopCurrencyKind(shop.style0);
  const currency: ShopCurrency = {
    kind: currencyKind,
    itemId: currencyKind === "item" ? shop.style0 : null,
    itemName: currencyKind === "item" ? shop.currencyItemName : null,
  };

  // real_price 才是玩家看到的售價;price 是基礎價值百分比 rate,僅內部保留。
  const sells = db
    .prepare(
      `SELECT ss.item_id   AS itemId,
              i.name       AS itemName,
              i.type_name  AS itemType,
              ss.real_price AS price,
              ss.price      AS rate
       FROM shop_sells ss
       LEFT JOIN items i ON i.id = ss.item_id
       WHERE ss.shop_id = ?
       ORDER BY ss.real_price, ss.item_id`,
    )
    .all(id) as ShopDetail["sells"];

  return {
    id: shop.id,
    ...getShopNpcInfo(shop.id),
    castleId: shop.castleId,
    kind: shopKindOf(shop.id),
    currency,
    mainType: shop.mainType,
    sells,
    buyback: getShopBuyback(shop.id),
  };
}

/** 販售此道具的商店(道具頁用),依售價排序。 */
export function getShopsSellingItem(itemId: number): ItemShopSale[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ss.shop_id   AS shopId,
              s.castle_id  AS castleId,
              ss.real_price AS price,
              ss.price      AS rate,
              s.style0      AS style0,
              cur.name      AS currencyItemName
       FROM shop_sells ss
       JOIN shops s ON s.id = ss.shop_id
       LEFT JOIN items cur ON cur.id = s.style0 AND s.style0 > 100
       WHERE ss.item_id = ?
       ORDER BY ss.real_price, ss.shop_id`,
    )
    .all(itemId) as Array<{
    shopId: number;
    castleId: number | null;
    price: number;
    rate: number;
    style0: number | null;
    currencyItemName: string | null;
  }>;
  return rows.map((r) => {
    const currencyKind = shopCurrencyKind(r.style0);
    return {
      shopId: r.shopId,
      npcNames: getShopNpcInfo(r.shopId).npcNames,
      castleId: r.castleId,
      kind: shopKindOf(r.shopId),
      price: r.price,
      rate: r.rate,
      currency: {
        kind: currencyKind,
        itemId: currencyKind === "item" ? r.style0 : null,
        itemName: currencyKind === "item" ? r.currencyItemName : null,
      },
    };
  });
}

/** 這個 NPC（以名稱比對，與商店頁的開店 NPC 同一來源）開的店，NPC 頁用。 */
export function getShopsForNpc(name: string): ShopSummary[] {
  return getShops().filter((s) => s.npcNames.includes(name));
}
