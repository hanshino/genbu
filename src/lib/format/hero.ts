/** 升到第 1～10 星各要幾個分身：⌊star_up × 倍率 ÷ 100⌋，client 升星按鈕用的同一條公式。 */
const STAR_MULTIPLIERS = [5, 15, 45, 120, 225, 400, 600, 900, 1350, 1600] as const;

export function heroStarCosts(starUp: number): number[] {
  return STAR_MULTIPLIERS.map((m) => Math.floor((starUp * m) / 100));
}

export function heroTotalStarCost(starUp: number): number {
  return heroStarCosts(starUp).reduce((sum, n) => sum + n, 0);
}
