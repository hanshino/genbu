import type { MysteryEntry } from "@/lib/types/mystery";

/** 並列的大獎在這個數量以內才逐一列名，再多就寫「某某等 N 種」。 */
export const JACKPOT_NAMED = 3;

/** 大獎：機率最低的那幾項（同機率並列；0% 的抽不到，不算）。每一項機率都一樣時沒有大獎。 */
export function getJackpots(entries: MysteryEntry[]): MysteryEntry[] {
  const drawable = entries.filter((e) => e.prob > 0);
  const min = Math.min(...drawable.map((e) => e.prob));
  const jackpots = drawable.filter((e) => e.prob - min < 1e-12);
  return jackpots.length === drawable.length ? [] : jackpots;
}

const nameOf = (e: MysteryEntry) => e.itemName ?? e.heroName ?? `#${e.refId}`;

/** 「朱闕鈴禧、悠豚載歲」；超過 JACKPOT_NAMED 種時「五級幻影分身等 7 種」。同名（男女裝）只寫一次。 */
export function jackpotNames(jackpots: MysteryEntry[]): string {
  const names = [...new Set(jackpots.map(nameOf))];
  return names.length > JACKPOT_NAMED ? `${names[0]}等 ${names.length} 種` : names.join("、");
}
