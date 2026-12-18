import { ITEM_TYPE_LABELS } from "@/lib/constants/item-types";

/**
 * 市集（/market）自己的兩層類型篩選：大類 → 細類。
 *
 * 不沿用 itemTypeGroups：那份是道具搜尋頁共用的粗分類，市集的「其他」和「武器」太大，
 * 玩家要找的東西（覺醒符、魂石、扇……）得靠搜尋框。這裡分得比較細，改了不影響別的頁面。
 *
 * 純函式，不碰 DB。
 */

export type MarketSub = { id: string; label: string };
export type MarketCategory = { id: string; label: string; subs: readonly MarketSub[] };

/** 依 items.type_name 直接分的大類：細類就是道具類型本身。 */
function byType(id: string, label: string, types: readonly string[]) {
  return { id, label, types };
}

const TYPED = [
  byType("weapon", "武器", [
    "SWORD",
    "BLADE",
    "GREAT_SWORD",
    "HAMMER",
    "STING",
    "BOXING",
    "PUNCHER",
    "BOW",
    "ROD",
    "STAFF",
    "WHISK",
    "CLAW",
    "HIDDEN_WEAPON",
  ]),
  // 盾牌穿在身上防禦用，歸防具。
  byType("armor", "防具", ["HELMET", "ARMOR", "BOOT", "SHIELD"]),
  byType("ride", "座騎背飾", ["HORSE", "WING"]),
  byType("accessory", "飾品", ["ORNAMENT"]),
  byType("consumable", "消耗品", ["POTION", "RETURN_SCROLL"]),
  byType("pet", "寵物", ["ITEM_PET", "PET_ORNAMENT"]),
] as const;

/** 道具材料：items.type_name 屬於舊分類「其他」的那幾種，細類靠名稱規則。 */
const STUFF_TYPES: ReadonlySet<string> = new Set([
  "BONUS",
  "MONEY",
  "NORMAL_ITEM",
  "SCARCE_ITEM",
  "EVENT_ITEM",
  "ITEM_BOT",
  "CASTLE_ITEM",
]);

type StuffRule = MarketSub & { test: (item: MarketItemRef) => boolean };

/**
 * 由上往下，第一條符合的就是它的細類，所以順序有意義：
 * 「真元」要在「魂石」前面（魂石＝稀有道具裡不是真元的）。
 * 遊戲資料庫沒有子分類欄位（use_case 幾乎都是 0），只能靠名稱；
 * 遊戲改版新增的道具可能掉進「其他」，補規則時一併更新測試。
 */
const STUFF_RULES: readonly StuffRule[] = [
  { id: "awaken", label: "覺醒符", test: (i) => /覺醒符/.test(i.name) },
  { id: "zhenyuan", label: "真元", test: (i) => /真元/.test(i.name) },
  { id: "soul", label: "魂石", test: (i) => i.type === "SCARCE_ITEM" },
  {
    id: "book",
    label: "技能書",
    test: (i) => /要訣|秘笈|天書|訣$|^[\d一二三四五六七八九十]+級|^(初|中|高|極)級/.test(i.name),
  },
  { id: "zhenjie", label: "真解", test: (i) => /真解/.test(i.name) },
  { id: "ore", label: "礦石圖紙", test: (i) => /礦|圖紙/.test(i.name) },
  {
    id: "boost",
    label: "強化輔助",
    test: (i) => /防護令|幸運符|解綁|強運石|聚寶|淬魂|煉化/.test(i.name),
  },
  { id: "box", label: "禮盒寶盒", test: (i) => /禮盒|寶盒|秘寶|禮包/.test(i.name) },
  { id: "event", label: "活動", test: (i) => i.type === "EVENT_ITEM" },
  { id: "other", label: "其他", test: () => true },
];

export const MARKET_CATEGORIES: readonly MarketCategory[] = [
  ...TYPED.map((c) => ({
    id: c.id,
    label: c.label,
    subs: c.types.map((t) => ({ id: t, label: ITEM_TYPE_LABELS[t] ?? t })),
  })),
  {
    id: "stuff",
    label: "道具材料",
    subs: STUFF_RULES.map(({ id, label }) => ({ id, label })),
  },
];

export type MarketItemRef = { name: string; type: string | null };
export type MarketCategoryRef = { category: string; sub: string };

const TYPE_TO_CATEGORY = new Map<string, MarketCategoryRef>(
  TYPED.flatMap((c) => c.types.map((t) => [t, { category: c.id, sub: t }] as const)),
);

const FALLBACK: MarketCategoryRef = { category: "stuff", sub: "other" };

/** 一件道具落在哪個大類、哪個細類。type 不認得（含 null）一律進「道具材料 › 其他」。 */
export function categorizeItem(item: MarketItemRef): MarketCategoryRef {
  if (item.type) {
    const typed = TYPE_TO_CATEGORY.get(item.type);
    if (typed) return typed;
    if (STUFF_TYPES.has(item.type)) {
      const rule = STUFF_RULES.find((r) => r.test(item));
      return { category: "stuff", sub: rule?.id ?? "other" };
    }
  }
  return FALLBACK;
}

/**
 * 一個大類底下各細類有幾個不同的 key（依道具瀏覽＝道具 id、依攤位瀏覽＝攤位）。
 * total 是整個大類的不同 key 數，不是各細類相加：一個攤位可以同時賣不同細類的東西。
 */
export function countBySub<T>(
  rows: readonly T[],
  category: string,
  refOf: (row: T) => MarketCategoryRef,
  keyOf: (row: T) => string | number,
): { total: number; bySub: Map<string, number> } {
  const all = new Set<string | number>();
  const per = new Map<string, Set<string | number>>();
  for (const row of rows) {
    const ref = refOf(row);
    if (ref.category !== category) continue;
    const key = keyOf(row);
    all.add(key);
    let set = per.get(ref.sub);
    if (!set) per.set(ref.sub, (set = new Set()));
    set.add(key);
  }
  return { total: all.size, bySub: new Map([...per].map(([sub, set]) => [sub, set.size])) };
}

/** 舊版網址（itemTypeGroups 的 id）對到新的大類；其餘 id 沒變。 */
const LEGACY_GROUP: Record<string, string> = { special: "ride", misc: "stuff" };

/**
 * 網址的 group / sub 參數整理成可用的組合：舊 id 轉新 id，不認得的大類或不屬於該大類的細類一律丟掉
 * （退回「全部」，比顯示一頁「找不到」友善）。
 */
export function normalizeCategoryParams(
  group: string | undefined,
  sub: string | undefined,
): { group: string; sub: string } {
  const id = LEGACY_GROUP[group ?? ""] ?? group ?? "";
  const category = MARKET_CATEGORIES.find((c) => c.id === id);
  if (!category) return { group: "", sub: "" };
  return { group: id, sub: category.subs.some((s) => s.id === sub) ? (sub ?? "") : "" };
}
