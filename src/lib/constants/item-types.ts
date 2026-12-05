// 45 種道具分類，以群組組織，供 UI 分層篩選使用。
// 所有名稱必須與 SQLite items.type_name 欄位（英文列舉）完全一致。

export interface TypeGroup {
  id: string;
  label: string;
  types: readonly string[];
}

// 英文 type_name → 中文顯示名稱。權威對照表，勿依字面英文自行重譯
// （例如 HAMMER 實際是雙劍、BOW 是手甲、CLAW 是扇，皆與字面義不同）。
export const ITEM_TYPE_LABELS: Record<string, string> = {
  SWORD: "劍",
  BLADE: "刀",
  HAMMER: "雙劍",
  ROD: "棍",
  STAFF: "法杖",
  WHISK: "拂塵",
  HIDDEN_WEAPON: "暗器",
  BOW: "手甲",
  GREAT_SWORD: "雙手刀",
  STING: "匕首",
  CLAW: "扇",
  PUNCHER: "手套",
  BOXING: "拳刃",
  SHIELD: "盾",
  HELMET: "帽",
  ARMOR: "衣",
  BOOT: "鞋",
  HORSE: "座騎",
  WING: "背飾",
  ORNAMENT: "飾品",
  POTION: "藥品",
  RETURN_SCROLL: "返回卷軸",
  ITEM_PET: "寵物",
  PET_ORNAMENT: "寵物飾品",
  BONUS: "禮包",
  MONEY: "金錢",
  NORMAL_ITEM: "一般道具",
  SCARCE_ITEM: "真元/魂石",
  EVENT_ITEM: "活動道具",
  ITEM_BOT: "機關人",
  CASTLE_ITEM: "家族道具",
};

export const itemTypeGroups: readonly TypeGroup[] = [
  {
    id: "weapon",
    label: "裝備 — 武器",
    types: [
      "SWORD",
      "BLADE",
      "STING",
      "BOXING",
      "PUNCHER",
      "STAFF",
      "CLAW",
      "GREAT_SWORD",
      "WHISK",
      "BOW",
      "ROD",
      "HAMMER",
      "HIDDEN_WEAPON",
      "SHIELD",
    ],
  },
  {
    id: "armor",
    label: "裝備 — 防具",
    types: ["HELMET", "ARMOR", "BOOT"],
  },
  {
    id: "special",
    label: "裝備 — 特殊",
    types: ["HORSE", "WING"],
  },
  {
    id: "accessory",
    label: "裝備 — 飾品",
    types: ["ORNAMENT"],
  },
  {
    id: "consumable",
    label: "消耗品",
    types: ["POTION", "RETURN_SCROLL"],
  },
  {
    id: "pet",
    label: "寵物",
    types: ["ITEM_PET", "PET_ORNAMENT"],
  },
  {
    id: "misc",
    label: "其他",
    types: [
      "BONUS",
      "MONEY",
      "NORMAL_ITEM",
      "SCARCE_ITEM",
      "EVENT_ITEM",
      "ITEM_BOT",
      "CASTLE_ITEM",
    ],
  },
] as const;

export const allItemTypes: readonly string[] = itemTypeGroups.flatMap((g) => g.types);

// 依 type 字串反查所屬群組
export function getGroupForType(type: string | null): TypeGroup | null {
  if (!type) return null;
  return itemTypeGroups.find((g) => g.types.includes(type)) ?? null;
}

// Item types eligible for Phase 2 scoring / ranking / comparison.
export const PHASE2_TYPES = ["HORSE", "WING", "ORNAMENT"] as const;

export type Phase2Type = (typeof PHASE2_TYPES)[number];

export function isPhase2Type(value: unknown): value is Phase2Type {
  return typeof value === "string" && (PHASE2_TYPES as readonly string[]).includes(value);
}

// 飾品依 items.equip_slot 分三個可同時佩戴的部位，排行與百分位只在同部位內比。
// 外裝（EXTRA_ORNAMENT_1 / 2）幾乎都沒有屬性，不進排行。
export const ORNAMENT_SLOTS = ["ORNAMENT_1", "ORNAMENT_2", "ORNAMENT_3"] as const;

export type OrnamentSlot = (typeof ORNAMENT_SLOTS)[number];

export const ORNAMENT_SLOT_LABELS: Record<OrnamentSlot, string> = {
  ORNAMENT_1: "左飾",
  ORNAMENT_2: "中飾",
  ORNAMENT_3: "右飾",
};

export const DEFAULT_ORNAMENT_SLOT: OrnamentSlot = "ORNAMENT_3";

export function isOrnamentSlot(value: unknown): value is OrnamentSlot {
  return typeof value === "string" && (ORNAMENT_SLOTS as readonly string[]).includes(value);
}

/** 排行用的裝備池：類型，飾品再加部位。 */
export interface RankingPool {
  type: Phase2Type;
  slot: OrnamentSlot | null;
}

/** 從網址參數解析裝備池；類型不合法時退回座騎，飾品缺部位時用預設部位。 */
export function resolveRankingPool(rawType: unknown, rawSlot: unknown): RankingPool {
  const type: Phase2Type = isPhase2Type(rawType) ? rawType : "HORSE";
  if (type !== "ORNAMENT") return { type, slot: null };
  return { type, slot: isOrnamentSlot(rawSlot) ? rawSlot : DEFAULT_ORNAMENT_SLOT };
}

/**
 * 一件道具所屬的排行裝備池；不在任何池裡（非座騎 / 背飾 / 飾品，或飾品外裝）時回傳 null。
 */
export function rankingPoolOf(item: {
  type: string | null;
  equip_slot?: string | null;
}): RankingPool | null {
  if (!isPhase2Type(item.type)) return null;
  if (item.type !== "ORNAMENT") return { type: item.type, slot: null };
  return isOrnamentSlot(item.equip_slot) ? { type: item.type, slot: item.equip_slot } : null;
}

/** 裝備池的顯示名稱：座騎、背飾、飾品・右飾。 */
export function rankingPoolLabel(pool: RankingPool): string {
  const typeLabel = ITEM_TYPE_LABELS[pool.type] ?? pool.type;
  return pool.slot ? `${typeLabel}・${ORNAMENT_SLOT_LABELS[pool.slot]}` : typeLabel;
}

/** 排行榜網址的 type / slot 參數。 */
export function rankingPoolParams(pool: RankingPool): string {
  const type = `type=${encodeURIComponent(pool.type)}`;
  return pool.slot ? `${type}&slot=${encodeURIComponent(pool.slot)}` : type;
}
