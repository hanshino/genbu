import data from "@/data/box-years.json";

// 禮盒推出的年份（scripts/sync-official-box-odds.mjs 從官方公告產生）。

const years = new Map(Object.entries(data.years).map(([id, year]) => [Number(id), year]));

/** 官方公告第一次提到這個禮盒的年份；查不到為 null。 */
export function getBoxYear(boxItemId: number): number | null {
  return years.get(boxItemId) ?? null;
}
