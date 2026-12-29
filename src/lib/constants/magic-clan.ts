// 門派 (magic.clan / magic.clan2) → 中文對照
// 值域共 15 個 CLASS_* + null (生活/商業技能)
// 中文名暫依 TTHOL 常見對照，若遊戲內校對有差異只需改此表。

export const MAGIC_CLAN_LABELS: Record<string, string> = {
  CLASS_SHAULIN: "少林",
  CLASS_MONTO: "曼陀",
  CLASS_MONTO_KYLIN: "麒麟",
  CLASS_SKY: "天外天",
  CLASS_FLOWER: "移花宮",
  CLASS_FOX: "火狐",
  CLASS_FOX_SNOW: "雪狼",
  CLASS_FOX_NONE: "火狐 (無派)",
  CLASS_BAD: "惡人谷",
  CLASS_ISLE: "無名島",
  CLASS_GOD: "神武門",
  CLASS_MAGIC: "天師",
  CLASS_LOVE: "戀人",
  CLASS_GUILD: "家族",
  CLASS_CHILD: "入門弟子",
  CLASS_NONE: "無派系",
};

// 列表/篩選顯示順序（大派別在前）
export const MAGIC_CLAN_ORDER: readonly string[] = [
  "CLASS_SHAULIN",
  "CLASS_MONTO",
  "CLASS_MONTO_KYLIN",
  "CLASS_SKY",
  "CLASS_FLOWER",
  "CLASS_FOX",
  "CLASS_FOX_SNOW",
  "CLASS_FOX_NONE",
  "CLASS_BAD",
  "CLASS_ISLE",
  "CLASS_GOD",
  "CLASS_MAGIC",
  "CLASS_LOVE",
  "CLASS_GUILD",
  "CLASS_CHILD",
  "CLASS_NONE",
];

// 副門派技能在 MAGIC.INI 沒填 clan，門派寫在習得它的秘笈說明裡
// （379、381、764、765 找不到秘笈說明，依同批連號推定）。[起始 id, 結束 id, clan]
const UNFILLED_CLAN_RANGES: readonly (readonly [number, number, string])[] = [
  [370, 373, "CLASS_ISLE"],
  [374, 377, "CLASS_MAGIC"],
  [378, 381, "CLASS_SHAULIN"],
  [763, 766, "CLASS_GOD"],
  [802, 803, "CLASS_MAGIC"],
  [804, 805, "CLASS_SHAULIN"],
  [806, 807, "CLASS_GOD"],
];

/** 顯示與篩選用的門派：clan 有值照用，沒填的副門派技能依 id 補上。 */
export function magicClanOf(id: number, clan: string | null): string | null {
  return clan ?? UNFILLED_CLAN_RANGES.find(([lo, hi]) => id >= lo && id <= hi)?.[2] ?? null;
}

/** magicClanOf 的 SQL 版。`prefix` 是 magic 表的別名（含點），例：`m.`。 */
export function magicClanSql(prefix = ""): string {
  const whens = UNFILLED_CLAN_RANGES.map(
    ([lo, hi, clan]) => `WHEN ${prefix}id BETWEEN ${lo} AND ${hi} THEN '${clan}'`,
  ).join(" ");
  return `COALESCE(${prefix}clan, CASE ${whens} END)`;
}

export function magicClanLabel(clan: string | null | undefined): string {
  if (!clan) return "生活/商業";
  return MAGIC_CLAN_LABELS[clan] ?? clan;
}

// 列表顯示用：clan 為 null 時會進一步看 skill_type 區分兩種語意。
// - clan != null                                → 門派中文名
// - clan == null && skill_type == null          → "生活/商業"（修練類、被動、生活商業技）
// - clan == null && skill_type != null          → "未分類"（怪物、寵物等沒有門派的戰技）
export function magicClanListLabel(
  clan: string | null | undefined,
  skillType: number | null | undefined,
): { label: string; kind: "clan" | "general" | "unclassified" } {
  if (clan) {
    return { label: MAGIC_CLAN_LABELS[clan] ?? clan, kind: "clan" };
  }
  if (skillType == null) {
    return { label: "生活/商業", kind: "general" };
  }
  return { label: "未分類", kind: "unclassified" };
}
