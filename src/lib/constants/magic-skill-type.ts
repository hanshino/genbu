// magic.skill_type 對照：DB 有 18 個非 null 值（1–14、17–20），2107 筆 null。
// 1–17 來自 E:\SETTING\setting\magicdef.ini 的 MAGIC_* #define；13、18、19 依 client
// 技能提示框印的對應武器（拳刃、法杖、扇子），20 依施放時檢查的武器（雙劍）。

export const MAGIC_SKILL_TYPE_LABELS: Record<number, string> = {
  1: "刀法",
  2: "詐招",
  3: "劍法",
  4: "拳腳",
  5: "毒術",
  6: "醫療",
  7: "短劍",
  8: "機關術",
  9: "暗器",
  10: "倭刀",
  11: "忍術",
  12: "棍法",
  13: "拳刃",
  14: "符陣",
  15: "加護",
  16: "咒術",
  17: "拂塵",
  18: "法杖",
  19: "扇",
  20: "雙劍",
};

export function magicSkillTypeLabel(skillType: number | null | undefined): string {
  if (skillType == null) return "—";
  return MAGIC_SKILL_TYPE_LABELS[skillType] ?? `類型 ${skillType}`;
}
