import { getDb } from "@/lib/db";
import { buildOrderBy, nullsLastSorts, type SortDir } from "@/lib/sort";
import { MIN_MONSTER_LEVEL, MAX_MONSTER_LEVEL } from "@/lib/constants/monster-level";
import { MONSTER_COLUMNS } from "@/lib/constants/monster-columns";
import { PLACEHOLDER_MONSTER_SQL } from "@/lib/placeholder-data";
import { getNpcImageMap } from "./images";
import { getSkillsByCodesBatch } from "./magic";
import { getStatusById } from "./status";
import type { StepStatInput, StepSkill, StepOnHit } from "@/lib/guide-steps";
import type {
  MonsterDetail,
  MonsterDropItem,
  MonsterDropSource,
  MonsterDropTable,
  MonsterSummary,
} from "@/lib/types/monster";

/**
 * drop_item JSON 格式: ["1", pair_count, item_id, rate, item_id, rate, ...]
 * 所有值為字串，需 Number 轉換。第一個元素固定 "1"，第二個為 pair 數量。
 * 空掉落為 "[]" 或 null。
 */
export function parseDropItem(json: string | null): { itemId: number; rate: number }[] {
  if (!json) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(arr) || arr.length < 2) return [];
  const pairCount = Number(arr[1]);
  if (!Number.isFinite(pairCount) || pairCount <= 0) return [];
  const pairs: { itemId: number; rate: number }[] = [];
  for (let i = 0; i < pairCount; i++) {
    const idRaw = arr[2 + i * 2];
    const rateRaw = arr[3 + i * 2];
    if (idRaw === undefined || rateRaw === undefined) break;
    const itemId = Number(idRaw);
    const rate = Number(rateRaw);
    if (Number.isFinite(itemId) && Number.isFinite(rate)) {
      pairs.push({ itemId, rate });
    }
  }
  return pairs;
}

export function getMonstersByDropItem(itemId: number): MonsterDropSource[] {
  const db = getDb();
  // 用 LIKE 先粗過濾，再解析確認。
  const rows = db
    .prepare(
      `SELECT n.id, n.name, n.level, m.drop_item
       FROM monsters m
       JOIN npc n ON m.id = n.id
       WHERE m.drop_item IS NOT NULL AND m.drop_item LIKE ?`,
    )
    .all(`%"${itemId}"%`) as Array<{ id: number; name: string; level: number; drop_item: string }>;

  const result: MonsterDropSource[] = [];
  for (const row of rows) {
    const pairs = parseDropItem(row.drop_item);
    // 權重 0 = 寫在表上但不會掉
    const match = pairs.find((p) => p.itemId === itemId && p.rate > 0);
    if (match) {
      result.push({
        id: row.id,
        name: row.name,
        level: row.level,
        rate: match.rate,
        totalWeight: pairs.reduce((s, p) => s + p.rate, 0),
      });
    }
  }
  result.sort((a, b) => b.rate / b.totalWeight - a.rate / a.totalWeight || a.level - b.level);
  return result;
}

export interface GetMonstersParams {
  search?: string;
  type?: number;
  elemental?: string;
  hasDrop?: boolean;
  isNormal?: boolean;
  /** 沒有搜尋字時也列出佔位怪物（測試怪、沒出沒也沒掉落的）。有搜尋字時一律列出。 */
  includePlaceholders?: boolean;
  /** 等級下限（含）。非數字/空 → 不限。會 clamp 到 [MIN_MONSTER_LEVEL, MAX_MONSTER_LEVEL]。 */
  levelMin?: number;
  /** 等級上限（含）。非數字/空 → 不限。會 clamp 到 [MIN_MONSTER_LEVEL, MAX_MONSTER_LEVEL]。 */
  levelMax?: number;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: SortDir;
}

// 把等級上下限正規化：非有限值 → undefined（不限）；各自 clamp 到 [MIN, MAX]；
// 兩者皆存在且 min > max 時自動對調（寬容處理，避免變成永遠 0 筆）。
function normalizeLevelBounds(
  min: number | undefined,
  max: number | undefined,
): { min?: number; max?: number } {
  const clamp = (v: number) =>
    Math.min(MAX_MONSTER_LEVEL, Math.max(MIN_MONSTER_LEVEL, Math.round(v)));
  let lo = typeof min === "number" && Number.isFinite(min) ? clamp(min) : undefined;
  let hi = typeof max === "number" && Number.isFinite(max) ? clamp(max) : undefined;
  if (lo !== undefined && hi !== undefined && lo > hi) [lo, hi] = [hi, lo];
  return { min: lo, max: hi };
}

const MONSTER_NUMERIC_KEYS = MONSTER_COLUMNS.numeric.map((c) => c.key);

const MONSTER_SORT_ALLOWLIST: Record<string, string> = {
  level: "n.level",
  hp: "n.hp",
  id: "n.id",
  ...nullsLastSorts(MONSTER_NUMERIC_KEYS, (k) => `n.${k}`),
};

export interface GetMonstersResult {
  monsters: MonsterSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /**
   * 只套用搜尋字、不套用任何篩選時的總筆數（仍含 n.type > 0 這個基準條件）。
   * 僅在「有篩選 + 篩完 0 筆」時才會計算，其餘情況為 undefined（不多跑查詢）。
   */
  unfilteredTotal?: number;
}

const DEFAULT_PAGE_SIZE = 20;

// 怪物列表：以 npc 為主表，LEFT JOIN monsters 取掉落資料（monsters 為舊資料，部分怪物無對應記錄）。
// type=0 為販售/任務 NPC，排除之。
export function getMonsters(params: GetMonstersParams = {}): GetMonstersResult {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, params.pageSize ?? DEFAULT_PAGE_SIZE));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = ["n.type > 0"];
  const args: (string | number)[] = [];

  if (params.search && params.search.trim().length > 0) {
    const q = params.search.trim();
    const asNumber = Number(q);
    if (Number.isInteger(asNumber) && asNumber > 0) {
      conditions.push("(n.id = ? OR n.name LIKE ?)");
      args.push(asNumber, `%${q}%`);
    } else {
      conditions.push("n.name LIKE ?");
      args.push(`%${q}%`);
    }
  }

  // 瀏覽時藏掉佔位怪物；查名字的人要找得到，所以有搜尋字就不藏。
  // 算在基準條件裡：清除篩選後回到的列表同樣不含佔位怪物，「清除後有幾筆」才對得上。
  if (!params.search?.trim() && !params.includePlaceholders) {
    conditions.push(`NOT ${PLACEHOLDER_MONSTER_SQL}`);
  }

  // 搜尋字 + 基準條件（n.type > 0），不含任何使用者篩選；
  // 供「清除篩選後會有幾筆」的 count 重用。
  const searchConditions = [...conditions];
  const searchArgs = [...args];

  if (params.type != null) {
    conditions.push("n.type = ?");
    args.push(params.type);
  }

  if (params.elemental) {
    conditions.push("n.elemental = ?");
    args.push(params.elemental);
  }

  if (params.hasDrop) {
    conditions.push("m.drop_item IS NOT NULL AND m.drop_item != '[]' AND m.drop_item != 'null'");
  }

  if (params.isNormal) {
    conditions.push("(n.name LIKE '▲%' OR n.name LIKE '●%')");
  }

  const { min: levelMin, max: levelMax } = normalizeLevelBounds(params.levelMin, params.levelMax);
  if (levelMin !== undefined) {
    conditions.push("n.level >= ?");
    args.push(levelMin);
  }
  if (levelMax !== undefined) {
    conditions.push("n.level <= ?");
    args.push(levelMax);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const db = getDb();

  const countMatching = (conds: string[], a: (string | number)[]) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM npc n LEFT JOIN monsters m ON n.id = m.id ${
            conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : ""
          }`,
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
    allowlist: MONSTER_SORT_ALLOWLIST,
    sortBy: params.sortBy,
    sortDir: params.sortDir,
    defaultOrderBy: "n.level ASC, n.id ASC",
    idColumn: "n.id",
  });

  const rows = db
    .prepare(
      `SELECT n.id,
              n.name,
              n.level,
              n.type,
              n.elemental,
              n.hp,
              ${MONSTER_NUMERIC_KEYS.map((k) => `n.${k}`).join(", ")},
              CASE
                WHEN m.drop_item IS NULL OR m.drop_item = '[]' THEN 0
                ELSE 1
              END AS hasDrop
       FROM npc n
       LEFT JOIN monsters m ON n.id = m.id
       ${whereSql}
       ${orderBy}
       LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, offset) as Array<Omit<MonsterSummary, "hasDrop"> & { hasDrop: 0 | 1 }>;

  return {
    monsters: rows.map((r) => ({ ...r, hasDrop: r.hasDrop === 1 })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    unfilteredTotal,
  };
}

// 單一怪物詳情：npc 為主，LEFT JOIN monsters 取掉落資料。npc 不存在則 null。
export function getMonsterById(id: number): MonsterDetail | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT n.*, m.drop_item
       FROM npc n
       LEFT JOIN monsters m ON n.id = m.id
       WHERE n.id = ? AND n.type > 0`,
    )
    .get(id) as MonsterDetail | undefined;
  return row ?? null;
}

// 怪物掉落物清單（rate 降冪，JOIN items 取名稱）。
// totalWeight 包含 itemId=0 空槽 —— 是算真實百分比（含不掉落機率）的正確分母。
export function getDropsForMonster(monsterId: number): MonsterDropTable {
  const db = getDb();
  const row = db.prepare(`SELECT drop_item FROM monsters WHERE id = ?`).get(monsterId) as
    | { drop_item: string | null }
    | undefined;
  if (!row) return { drops: [], totalWeight: 0 };

  const allPairs = parseDropItem(row.drop_item);
  const totalWeight = allPairs.reduce((s, p) => s + p.rate, 0);

  // itemId=0 代表「空槽（沒掉落）」，不列為道具但仍計入 totalWeight；權重 0 的不會掉，不列。
  const pairs = allPairs.filter((p) => p.itemId !== 0 && p.rate > 0);
  if (pairs.length === 0) return { drops: [], totalWeight };

  const ids = pairs.map((p) => p.itemId);
  const placeholders = ids.map(() => "?").join(",");
  const items = db
    .prepare(
      `SELECT id, name, type_name AS type, base_lv AS level FROM items WHERE id IN (${placeholders})`,
    )
    .all(...ids) as Array<{
    id: number;
    name: string | null;
    type: string | null;
    level: number | null;
  }>;
  const itemMap = new Map(items.map((i) => [i.id, i]));

  const drops: MonsterDropItem[] = pairs
    .map((p) => {
      const item = itemMap.get(p.itemId);
      return {
        itemId: p.itemId,
        name: item?.name ?? null,
        type: item?.type ?? null,
        level: item?.level ?? null,
        rate: p.rate,
      };
    })
    .sort((a, b) => b.rate - a.rate);

  return { drops, totalWeight };
}

/** 全部怪物 id（sitemap 用的輕量查詢）。與 getMonsterById 相同的 type > 0 過濾條件，另略過佔位怪物（這些頁面也會 noindex）。 */
export function getAllMonsterIds(): number[] {
  const db = getDb();
  return (
    db
      .prepare(
        `SELECT n.id FROM npc n LEFT JOIN monsters m ON n.id = m.id
         WHERE n.type > 0 AND NOT ${PLACEHOLDER_MONSTER_SQL}`,
      )
      .all() as { id: number }[]
  ).map((r) => r.id);
}

/** 單一怪物是否為佔位資料（詳情頁用來決定 noindex）。 */
export function isPlaceholderMonster(id: number): boolean {
  const db = getDb();
  return (
    db
      .prepare(
        `SELECT 1 FROM npc n LEFT JOIN monsters m ON n.id = m.id
         WHERE n.id = ? AND ${PLACEHOLDER_MONSTER_SQL}`,
      )
      .get(id) !== undefined
  );
}

/**
 * 給迷宮攻略步驟用：一批 npc id 的戰鬥數值（不限 type>0，機關/葵這類 npc 也要能查）。
 * extra_def→def、magic_def→mdef、base_dodge→dodge；查無 npc 記錄的 id 不會出現在
 * 回傳的 Map 裡（呼叫端可用 has() 判斷缺漏）。頭像用批次 getNpcImageMap 補（無 N+1）；
 * skill1..4 解出的技能用批次 getSkillsByCodesBatch 補（同一輪查詢裡的孤兒代碼只會
 * 打一次 magic 表，不會每個 npc 各自查）；extra_status/status_prob 換算的攻擊附加
 * 狀態用批次 getStatusById 查一次（同一個 status id 被多隻怪共用時不重複查）。
 */
export function getNpcCombatStats(ids: number[]): Map<number, StepStatInput> {
  const result = new Map<number, StepStatInput>();
  if (ids.length === 0) return result;

  const db = getDb();
  const uniqueIds = [...new Set(ids)];
  const placeholders = uniqueIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT id,
              name,
              level,
              hp,
              extra_def    AS def,
              magic_def    AS mdef,
              base_dodge   AS dodge,
              weaken_res   AS weakenRes,
              bleed_res    AS bleedRes,
              skill1, skill2, skill3, skill4,
              extra_status AS extraStatusId,
              status_prob  AS statusProb
       FROM npc
       WHERE id IN (${placeholders})`,
    )
    .all(...uniqueIds) as Array<{
    id: number;
    name: string;
    level: number;
    hp: number | null;
    def: number | null;
    mdef: number | null;
    dodge: number | null;
    weakenRes: number | null;
    bleedRes: number | null;
    skill1: number | null;
    skill2: number | null;
    skill3: number | null;
    skill4: number | null;
    extraStatusId: number | null;
    statusProb: number | null;
  }>;

  // 一次收集全部 npc 引用到的 skill code，批次查 magic（孤兒代碼查不到，getSkillsByCodesBatch
  // 本身就會跳過，這裡不需要額外過濾）。
  const allCodes = new Set<number>();
  for (const r of rows) {
    for (const code of [r.skill1, r.skill2, r.skill3, r.skill4]) {
      if (code) allCodes.add(code);
    }
  }
  const skillByCode = getSkillsByCodesBatch([...allCodes]);

  // onHit 的狀態名稱一樣批次查一次，避免每隻怪各自打一次 status 表。
  const onHitStatusIds = [
    ...new Set(rows.map((r) => r.extraStatusId).filter((s): s is number => s != null && s !== 0)),
  ];
  const onHitNameById = new Map<number, string | null>();
  for (const sid of onHitStatusIds) onHitNameById.set(sid, getStatusById(sid)?.name ?? null);

  const imageMap = getNpcImageMap(rows.map((r) => r.id));
  for (const r of rows) {
    const skills: StepSkill[] = [];
    const seenCodes = new Set<number>();
    for (const code of [r.skill1, r.skill2, r.skill3, r.skill4]) {
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);
      const skill = skillByCode.get(code);
      if (skill) skills.push(skill);
    }

    let onHit: StepOnHit | null = null;
    if (r.extraStatusId != null && r.extraStatusId !== 0 && r.statusProb != null && r.statusProb > 0) {
      const name = onHitNameById.get(r.extraStatusId);
      if (name) onHit = { name, prob: r.statusProb };
    }

    result.set(r.id, {
      id: r.id,
      name: r.name,
      level: r.level,
      hp: r.hp ?? 0,
      def: r.def ?? 0,
      mdef: r.mdef ?? 0,
      dodge: r.dodge,
      weakenRes: r.weakenRes,
      bleedRes: r.bleedRes,
      image: imageMap.get(r.id) ?? null,
      skills,
      onHit,
    });
  }
  return result;
}

// npc.type 有出現的值（facet 用）
export function getDistinctMonsterTypes(): number[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT DISTINCT n.type AS t FROM npc n LEFT JOIN monsters m ON n.id = m.id WHERE n.type > 0 ORDER BY n.type ASC`,
    )
    .all() as { t: number }[];
  return rows.map((r) => r.t);
}

// npc.elemental 出現的值
export function getDistinctElementals(): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT DISTINCT n.elemental AS e FROM npc n LEFT JOIN monsters m ON n.id = m.id WHERE n.type > 0 AND n.elemental IS NOT NULL AND n.elemental != '' ORDER BY n.elemental ASC`,
    )
    .all() as { e: string }[];
  return rows.map((r) => r.e);
}
