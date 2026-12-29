/**
 * 角色比怪高時，一隻怪能拿到的經驗比例（%）。實測自低等級段、1 萬多次擊殺；高等級段沒有測過。
 * 差 3 級以內（含怪比較高）拿全部；差 10 級以上固定只有 1 點，不是比例。
 */
export const EXP_BY_LEVEL_GAP: readonly { gap: number; percent: number }[] = [
  { gap: 4, percent: 95 },
  { gap: 5, percent: 90 },
  { gap: 6, percent: 80 },
  { gap: 7, percent: 70 },
  { gap: 8, percent: 55 },
  { gap: 9, percent: 40 },
];

/** 差到這個級數以上，一隻只給 1 點經驗。 */
export const NO_EXP_GAP = 10;

/** 角色等級打這隻怪的經驗比例（%）；差 10 級以上為 0。 */
export function expPercent(playerLevel: number, monsterLevel: number): number {
  const gap = playerLevel - monsterLevel;
  if (gap >= NO_EXP_GAP) return 0;
  return EXP_BY_LEVEL_GAP.find((r) => r.gap === gap)?.percent ?? 100;
}
