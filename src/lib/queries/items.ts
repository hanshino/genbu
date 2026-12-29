import { getDb } from "@/lib/db";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { buildOrderBy, nullsLastSorts, type SortDir } from "@/lib/sort";
import { ITEM_COLUMNS } from "@/lib/constants/item-columns";
import { ORNAMENT_SLOTS } from "@/lib/constants/item-types";
import type { Item, ItemFlags, ItemRand, ItemRollCounts } from "@/lib/types/item";
import { RANKING_ITEM_COLUMNS, type RankingItem } from "@/lib/ranking-payload";

// items 表欄位改名（新 schema），SQL 用 alias 把新欄位對回 app 舊 key，
// 沿用 monsters.ts（98c144b）同一手法：`Item` 型別與 i18n 不動。
const RENAMED_ITEM_COLUMNS: Record<string, string> = {
  type: "type_name",
  level: "base_lv",
  def: "extra_def",
  mdef: "magic_def",
  critical: "critical_hit",
  speed: "walk_speed",
  fire: "fire_def",
  water: "water_def",
  thunder: "lightning_def",
  tree: "wood_def",
  min_damage: "damage_min",
  max_damage: "damage_max",
  min_pdamage: "pdamage_min",
  max_pdamage: "pdamage_max",
};

// ponytail: 抗定（freeze）在新 schema 已不存在，恆回 0 只為讓 Item 型別的 key 有值；
// 顯示層對 0 值做 filter 會自動濾掉，日後確定要拿掉再連 i18n 一起清。
export function itemColumnExpr(key: string): string {
  if (key === "freeze") return "0 AS freeze";
  const renamed = RENAMED_ITEM_COLUMNS[key];
  return renamed ? `${renamed} AS ${key}` : key;
}

// SELECT * 已含所有欄位，這裡只需額外 alias 改名過的欄位（含 freeze）覆蓋掉 SELECT * 撈不到的舊名。
const RENAMED_ITEM_ALIASES_SQL = [...Object.keys(RENAMED_ITEM_COLUMNS), "freeze"]
  .map(itemColumnExpr)
  .join(", ");

export { RANKING_ITEM_COLUMNS, type RankingItem } from "@/lib/ranking-payload";

const ITEM_SORT_ALLOWLIST: Record<string, string> = {
  level: "base_lv",
  weight: "weight",
  id: "id",
  // 數值欄沒有 NULL，「無此數值」存 0：NULLIF 讓 0 跟 NULL 一樣排最後。
  ...nullsLastSorts(
    ITEM_COLUMNS.numeric.map((c) => c.key),
    (k) => `NULLIF(${k}, 0)`,
  ),
};

export interface GetItemsParams {
  search?: string;
  type?: string;
  /** 只列可以交易的。 */
  tradable?: boolean;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: SortDir;
}

export interface GetItemsResult {
  items: Item[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /**
   * 只套用搜尋字、不套用任何篩選時的總筆數。
   * 僅在「有篩選 + 篩完 0 筆」時才會計算，其餘情況為 undefined（不多跑查詢）。
   */
  unfilteredTotal?: number;
}

const DEFAULT_PAGE_SIZE = 20;

export function getItems(params: GetItemsParams = {}): GetItemsResult {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, params.pageSize ?? DEFAULT_PAGE_SIZE));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const args: (string | number)[] = [];

  if (params.search && params.search.trim().length > 0) {
    const q = params.search.trim();
    // 支援 ID 或名稱搜尋
    const asNumber = Number(q);
    if (Number.isInteger(asNumber) && asNumber > 0) {
      conditions.push("(id = ? OR name LIKE ?)");
      args.push(asNumber, `%${q}%`);
    } else {
      conditions.push("name LIKE ?");
      args.push(`%${q}%`);
    }
  }

  // 搜尋字自己的條件（不含篩選），供「清除篩選後會有幾筆」的 count 重用。
  const searchConditions = [...conditions];
  const searchArgs = [...args];

  if (params.type) {
    conditions.push("type_name = ?");
    args.push(params.type);
  }

  if (params.tradable) conditions.push("no_trade = 0");

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const db = getDb();

  const countMatching = (conds: string[], a: (string | number)[]) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM items ${conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : ""}`,
        )
        .get(...a) as { c: number }
    ).c;

  const total = countMatching(conditions, args);

  // ponytail: 只有「有套篩選 + 篩完 0 筆」才會多跑這一次 count，
  // 有結果的正常路徑仍維持 count + list 兩句，不受影響。
  const filterActive = conditions.length > searchConditions.length;
  const unfilteredTotal =
    total === 0 && filterActive ? countMatching(searchConditions, searchArgs) : undefined;

  const orderBy = buildOrderBy({
    allowlist: ITEM_SORT_ALLOWLIST,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    defaultOrderBy: "base_lv DESC, id ASC",
    idColumn: "id",
  });

  const items = db
    .prepare(
      `SELECT *, ${RENAMED_ITEM_ALIASES_SQL} FROM items ${whereSql} ${orderBy} LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, offset) as Item[];

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    unfilteredTotal,
  };
}

/** 全部 item id（sitemap 用的輕量查詢，不 join 其他表）。略過測試／保留道具，這些頁面也會 noindex。 */
export function getAllItemIds(): number[] {
  const db = getDb();
  return (db.prepare(`SELECT id, name FROM items`).all() as { id: number; name: string | null }[])
    .filter((r) => !isPlaceholderItemName(r.name))
    .map((r) => r.id);
}

export function getItemById(id: number): (Item & ItemFlags) | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT *, ${RENAMED_ITEM_ALIASES_SQL} FROM items WHERE id = ?`)
    .get(id) as (Item & ItemFlags) | undefined;
  return row ?? null;
}

export function getItemRands(itemId: string): ItemRand[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM item_rand WHERE id = ? ORDER BY rate DESC")
    .all(itemId) as ItemRand[];
}

/** 隨機屬性條數與煉化次數。煉化次數沒有另外記錄時，用道具本身的 compound_number。 */
export function getItemRollCounts(itemId: number): ItemRollCounts {
  const row = getDb()
    .prepare(
      `SELECT c.mod_count_min, c.mod_count_max,
              COALESCE(c.comp_count_min, i.compound_number, 0) AS slots_min,
              COALESCE(c.comp_count_max, i.compound_number, 0) AS slots_max
       FROM items i LEFT JOIN item_rand_counts c ON c.item_id = i.id
       WHERE i.id = ?`,
    )
    .get(itemId) as
    | { mod_count_min: number | null; mod_count_max: number | null; slots_min: number; slots_max: number }
    | undefined;
  return {
    randomLines:
      row?.mod_count_min != null && row.mod_count_max != null
        ? { min: row.mod_count_min, max: row.mod_count_max }
        : null,
    refineSlots: { min: row?.slots_min ?? 0, max: row?.slots_max ?? 0 },
  };
}

/** 儲值活動名次獎勵的中飾（有煉化次數的中飾都是）：極稀有，排行預設不列，也不拿來當建議配置。 */
export function getTopUpOrnamentIds(): Set<number> {
  return new Set(
    getDb()
      .prepare(`SELECT id FROM items WHERE type_name = 'ORNAMENT' AND equip_slot = 'ORNAMENT_2' AND compound_number > 0`)
      .pluck()
      .all() as number[],
  );
}

/**
 * 某類型的全部裝備（排行、比較、百分位的裝備池）。
 * 飾品只取左 / 中 / 右三個部位（排除外裝）；給 slot 時再限定單一部位。
 */
export function getItemsByType(type: string, slot?: string | null): RankingItem[] {
  const db = getDb();
  const cols = RANKING_ITEM_COLUMNS.map(itemColumnExpr).join(", ");
  const where = ["type_name = ?"];
  const args: string[] = [type];
  if (type === "ORNAMENT") {
    if (slot) {
      where.push("equip_slot = ?");
      args.push(slot);
    } else {
      where.push(`equip_slot IN (${ORNAMENT_SLOTS.map(() => "?").join(",")})`);
      args.push(...ORNAMENT_SLOTS);
    }
  }
  return db
    .prepare(
      `SELECT ${cols} FROM items WHERE ${where.join(" AND ")} ORDER BY base_lv DESC, id ASC`,
    )
    .all(...args) as RankingItem[];
}

export function getItemsByIds(ids: readonly number[]): Item[] {
  if (ids.length === 0) return [];
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  return db
    .prepare(`SELECT *, ${RENAMED_ITEM_ALIASES_SQL} FROM items WHERE id IN (${placeholders})`)
    .all(...ids) as Item[];
}

export function getItemRandsByIds(ids: readonly number[]): ItemRand[] {
  if (ids.length === 0) return [];
  const db = getDb();
  const stringIds = ids.map(String);
  const placeholders = stringIds.map(() => "?").join(",");
  return db
    .prepare(`SELECT * FROM item_rand WHERE id IN (${placeholders}) ORDER BY rate DESC`)
    .all(...stringIds) as ItemRand[];
}
