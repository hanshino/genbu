import data from "@/data/hero-odds.json";
import { magicClanLabel } from "@/lib/constants/magic-clan";

// 官方 2023-03-16 公告的英雄培養機率（scripts/sync-hero-odds.mjs 產生）。
// 每個門派有五級，級數越高越貴；同一位英雄在各門派、各級的機率可能不同。

export const HERO_ODDS_SOURCE = data.source;

export interface HeroOddsTier {
  /** 第幾級，1 起。 */
  tier: number;
  /** 抽一次的銀兩。 */
  price: number;
  /** 機率（%）相同的門派合成一組，機率高的先。 */
  groups: { percent: number; clans: string[] }[];
  /** 每個門派都抽得到，而且機率一樣。 */
  sameForAll: boolean;
}

const byHero = new Map(Object.entries(data.heroes).map(([id, rows]) => [Number(id), rows]));

/** 這位英雄每一級的機率；公告裡沒有（之後才出）的為 null。 */
export function getHeroOdds(heroId: number): HeroOddsTier[] | null {
  const rows = byHero.get(heroId);
  if (!rows) return null;
  return data.prices.flatMap((price, i) => {
    const byWeight = new Map<number, number[]>();
    for (const [tier, clan, weight] of rows) {
      if (tier === i) byWeight.set(weight, [...(byWeight.get(weight) ?? []), clan]);
    }
    if (byWeight.size === 0) return [];
    const groups = [...byWeight]
      .sort((a, b) => b[0] - a[0])
      .map(([weight, clans]) => ({
        percent: weight / 100,
        clans: clans.flatMap((c) => data.clans[c]).map((c) => magicClanLabel(c)),
      }));
    const sameForAll = groups.length === 1 && [...byWeight.values()][0].length === data.clans.length;
    return [{ tier: i + 1, price, groups, sameForAll }];
  });
}
