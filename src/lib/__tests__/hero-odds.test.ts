import { expect, it } from "vitest";
import data from "@/data/hero-odds.json";
import { getHeroOdds } from "@/lib/hero-odds";
import { getHeroById, getHeroes } from "@/lib/queries/heroes";

it("公告裡的英雄都對得到，公告之後才出的四位是 null", () => {
  const missing = getHeroes().filter((h) => getHeroOdds(h.id) === null);
  expect(missing.map((h) => h.id).sort()).toEqual([81, 82, 83, 84]);
  expect(Object.keys(data.heroes)).toHaveLength(80);
});

it("和公告原文一致：馬踏雪第 1 級每個門派 2%，夜璃雪狼第 5 級 7.7%", () => {
  const horse = getHeroes().find((h) => h.name.endsWith("馬踏雪"))!;
  expect(getHeroById(horse.id)).not.toBeNull();
  expect(getHeroOdds(horse.id)![0]).toEqual({
    tier: 1,
    price: 50000,
    groups: [{ percent: 2, clans: ["惡人谷", "移花宮", "天外天", "火狐", "曼陀", "麒麟", "雪狼"] }],
    sameForAll: true,
  });
  // 公告最後一張表（雪狼第 5 級）：夜璃 7.7%
  const yeli = getHeroes().find((h) => h.name.endsWith("夜璃"))!;
  const top = getHeroOdds(yeli.id)!.find((t) => t.tier === 5)!;
  expect(top.groups.find((g) => g.clans.includes("雪狼"))?.percent).toBe(7.7);
});
