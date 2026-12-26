import { getDb } from "@/lib/db";
import { MAX_COMPOUND_PLAYER_LEVEL } from "@/lib/constants/compound";
import { parseMaterialItems, parseModProb } from "@/lib/queries/compound";
import { DIALOGUE_REWARD_FILTER, GM_STAGE_IDS } from "@/lib/queries/dialogue-rewards";
import { parseDropItem } from "@/lib/queries/monsters";
import { getSaleSourceMap } from "@/lib/queries/mystery";
import { getShops } from "@/lib/queries/shops";
import { shopCurrencyLabel } from "@/lib/constants/shop";
import { announcedBoxIds, getAnnouncedBox } from "@/lib/official-box-odds";
import { onSaleBoxIds } from "@/lib/shop-sale";
import type { ObtainKind, ObtainSource } from "@/lib/types/obtain";

// 「現在拿得到」：從一定拿得到的東西（打怪、商城）往外推，兌換與合成要連材料都拿得到才算。
// 限時道具、只有測試地圖給的、入口 NPC 不在地圖上的（結束的活動）都不算。

const KIND_ORDER: ObtainKind[] = ["sale", "achievement", "shop", "drop", "mission", "npc", "compound", "box"];

/** 成就商店：開店的成就大師是動態出現的，地圖資料裡沒有他。 */
export const ACHIEVEMENT_SHOP_ID = 69;
/** 開店 NPC 名稱是人工對照的店（shops.ts），名稱在地圖資料裡找不到。 */
const KNOWN_OPEN_SHOPS = new Set([52, 54, ACHIEVEMENT_SHOP_ID]);

/** 客戶端沒記來源、實際拿得到的道具：秘境的寶箱與掉落由伺服器決定（見 dungeon-piaomiao 攻略）。 */
const KNOWN_SOURCES: { itemId: number; label: string; href: string }[] = [
  { itemId: 32854, label: "飄渺秘境", href: "/guides/dungeon-piaomiao" },
];

/** 客戶端沒有內容表、但知道開什麼的隨機道具：完整／無暇飾品開出同名等級的飄渺飾品（同一篇攻略）。 */
const KNOWN_BOXES: { boxId: number; prefix: string }[] = [
  { boxId: 32855, prefix: "完整飄渺" },
  { boxId: 32856, prefix: "無暇飄渺" },
];

interface Rule extends ObtainSource {
  itemId: number;
  needs: number[];
}

function collectRules(): Rule[] {
  const db = getDb();
  const rules: Rule[] = [];
  const add = (kind: ObtainKind, itemId: number, label: string, href: string | null, needs: number[] = [], price?: ObtainSource["price"]) =>
    rules.push({ kind, itemId, label, href, needs, ...(price && { price }) });

  // 站在地圖上的 NPC：名稱 → 編號
  const placed = new Map(
    (db.prepare(
      `SELECT n.name, MIN(n.id) AS id FROM npc n
       WHERE n.id IN (SELECT npc_id FROM map_placements
                      WHERE category = 'npc' AND in_bounds = 1 AND stage_id NOT IN (${GM_STAGE_IDS}))
       GROUP BY n.name`,
    ).all() as { name: string; id: number }[]).map((r) => [r.name, r.id]),
  );

  for (const k of KNOWN_SOURCES) add("drop", k.itemId, k.label, k.href);
  for (const id of onSaleBoxIds) add("sale", id, "商城", `/items/${id}`);

  const shops = new Map(getShops().map((s) => [s.id, s]));
  for (const r of db.prepare(`SELECT shop_id AS shopId, item_id AS itemId, real_price AS amount FROM shop_sells ORDER BY shop_id`).all() as {
    shopId: number;
    itemId: number;
    amount: number;
  }[]) {
    const shop = shops.get(r.shopId);
    if (!shop) continue;
    const npc = shop.npcNames.find((n) => placed.has(n));
    if (!npc && !KNOWN_OPEN_SHOPS.has(shop.id)) continue;
    const label = npc ?? shop.npcNames[0] ?? "商店";
    const needs = shop.currency.itemId != null ? [shop.currency.itemId] : [];
    if (shop.id === ACHIEVEMENT_SHOP_ID) add("achievement", r.itemId, "成就大師", `/shops/${shop.id}`, [], { amount: r.amount, currency: "成就幣" });
    else add("shop", r.itemId, label, `/shops/${shop.id}`, needs, { amount: r.amount, currency: shopCurrencyLabel(shop.currency) });
  }

  for (const m of db.prepare(
    `SELECT n.id, n.name, m.drop_item AS drops FROM monsters m JOIN npc n ON n.id = m.id
     WHERE m.drop_item IS NOT NULL AND EXISTS (
       SELECT 1 FROM monster_spawns s WHERE s.npc_id = m.id AND s.stage_id NOT IN (${GM_STAGE_IDS}))`,
  ).all() as { id: number; name: string; drops: string }[]) {
    for (const d of parseDropItem(m.drops)) if (d.rate > 0) add("drop", d.itemId, m.name, `/monsters/${m.id}`);
  }

  for (const m of db.prepare(
    `SELECT mr.mission_id AS id, m.name, mr.ref_id AS itemId,
            (SELECT group_concat(DISTINCT s.name) FROM mission_events e JOIN npc_strings s ON s.id = e.npc_name_id
             WHERE e.mission_id = mr.mission_id AND e.is_mission = 1 AND e.is_gm = 0 AND e.event = 'accept') AS npcs
     FROM mission_rewards mr JOIN missions m ON m.id = mr.mission_id
     WHERE mr.is_mission = 1 AND mr.is_gm = 0 AND mr.reward_type = 'item'`,
  ).all() as { id: number; name: string; itemId: number; npcs: string | null }[]) {
    if (!m.npcs?.split(",").some((n) => placed.has(n))) continue;
    add("mission", m.itemId, m.name, `/missions/${m.id}`);
  }

  const costs = new Map<number, number[]>();
  for (const r of db.prepare(
    `SELECT grant_id AS g, ref_id AS id FROM dialogue_rewards WHERE is_gm = 0 AND reward_type = 'take_item'`,
  ).all() as { g: number; id: number }[]) costs.set(r.g, [...(costs.get(r.g) ?? []), r.id]);
  for (const d of db.prepare(
    `SELECT DISTINCT d.grant_id AS g, d.ref_id AS itemId, ns.name AS npc, d.stage_id AS stageId, s.name AS stage, d.src_kind AS src
     FROM dialogue_rewards d LEFT JOIN npc_strings ns ON ns.id = d.npc_name_id
     LEFT JOIN stages s ON s.id = d.stage_id AND s.kind = d.stage_kind
     WHERE d.reward_type = 'item' AND d.entry_kind <> 'orphan' AND ${DIALOGUE_REWARD_FILTER}`,
  ).all() as { g: number; itemId: number; npc: string | null; stageId: number | null; stage: string | null; src: string }[]) {
    const needs = costs.get(d.g) ?? [];
    if (d.src === "msg" && d.npc && placed.has(d.npc)) add("npc", d.itemId, d.npc, `/npcs/${placed.get(d.npc)}`, needs);
    else if (d.src !== "msg" && d.stage) add("npc", d.itemId, d.stage, `/maps/${d.stageId}`, needs);
  }

  // items.id 沒有索引：名稱一次讀完，逐筆查要掃上千次整張表。
  const names = new Map(db.prepare(`SELECT id, name FROM items`).raw().all() as [number, string][]);
  const addBox = (boxId: number, itemId: number) => {
    const name = names.get(boxId);
    if (name) add("box", itemId, name, `/items/${boxId}`, [boxId]);
  };
  for (const b of db.prepare(
    `SELECT DISTINCT box_item_id AS boxId, ref_id AS itemId FROM item_box_rewards WHERE is_gm = 0 AND reward_type = 'item'`,
  ).all() as { boxId: number; itemId: number }[]) addBox(b.boxId, b.itemId);

  for (const b of db.prepare(
    `SELECT DISTINCT v.box_item_id AS boxId, m.ref_id AS itemId
     FROM v_item_mystery v JOIN mystery_box_items m ON m.mystery_id = v.mystery_id
     WHERE v.has_data = 1 AND m.reward_type = 'item' AND m.prob > 0`,
  ).all() as { boxId: number; itemId: number }[]) addBox(b.boxId, b.itemId);
  for (const id of announcedBoxIds) for (const { itemId } of getAnnouncedBox(id)!.entries) addBox(id, itemId);

  for (const { boxId, prefix } of KNOWN_BOXES)
    for (const itemId of db.prepare(`SELECT id FROM items WHERE type_name = 'ORNAMENT' AND name LIKE ?`).pluck().all(`${prefix}%`) as number[])
      addBox(boxId, itemId);

  for (const c of db.prepare(
    `SELECT id, name, level, "group" AS groupId, material_core_id AS core, material_items AS mats, mod_prob AS mods FROM compounds
     WHERE mod_prob IS NOT NULL`,
  ).all() as { id: number; name: string; level: number | null; groupId: number | null; core: number | null; mats: string | null; mods: string }[]) {
    if ((c.level ?? 0) > MAX_COMPOUND_PLAYER_LEVEL) continue;
    const needs = [...(c.core ? [c.core] : []), ...parseMaterialItems(c.mats).map((m) => m.id)];
    for (const o of parseModProb(c.mods)) {
      const itemId = /^\d+$/.test(o.type) ? Number(o.type) : o.type === "ITEM_BONUS_CREATEITEM" ? o.min : null;
      if (itemId && (o.prob ?? 0) > 0) add("compound", itemId, c.name, c.groupId ? `/compounds/${c.groupId}` : null, needs);
    }
  }
  return rules;
}

let cache: Map<number, ObtainSource[]> | undefined;

/** 道具 id → 現在拿得到的管道。 */
export function getObtainMap(): Map<number, ObtainSource[]> {
  if (cache) return cache;
  const result = new Map<number, ObtainSource[]>();
  let pending = collectRules();
  for (let changed = true; changed; ) {
    changed = false;
    const ready = pending.filter((r) => r.needs.every((id) => result.has(id)));
    if (ready.length === 0) break;
    pending = pending.filter((r) => !r.needs.every((id) => result.has(id)));
    for (const { itemId, kind, label, href, price } of ready) {
      const list = result.get(itemId) ?? [];
      if (!list.some((s) => s.kind === kind && s.label === label)) list.push({ kind, label, href, ...(price && { price }) });
      result.set(itemId, list);
      changed = true;
    }
  }
  // 商城現在賣的禮盒：換成帶機率的那一筆，不再列成一般開箱。
  const onSale = new Set(onSaleBoxIds.map((id) => `/items/${id}`));
  for (const [itemId, sale] of getSaleSourceMap()) {
    const rest = (result.get(itemId) ?? []).filter((s) => !(s.kind === "box" && s.href && onSale.has(s.href)));
    result.set(itemId, [{ kind: "sale", label: sale.boxName, href: `/items/${sale.boxItemId}`, prob: sale.prob }, ...rest]);
  }
  for (const list of result.values()) list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  cache = result;
  return result;
}
