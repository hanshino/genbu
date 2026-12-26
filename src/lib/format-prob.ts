/** 單次抽取機率 → 百分比，保留 3 位有效數字（21%、46.9%、0.001%）。 */
export function formatProb(p: number): string {
  return `${(p * 100).toLocaleString("zh-TW", { maximumSignificantDigits: 3 })}%`;
}
