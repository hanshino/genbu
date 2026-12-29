import { expect, it } from "vitest";
import dbLock from "../../../db.lock.json";
import coreSitemap from "@/app/sitemap";
import itemsSitemap from "@/app/items/sitemap";
import monstersSitemap from "@/app/monsters/sitemap";
import mapsSitemap from "@/app/maps/sitemap";
import robots from "@/app/robots";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { isPlaceholderMonster } from "@/lib/queries/monsters";
import { DATA_LASTMOD, DETAIL_SITEMAP_SEGMENTS } from "@/lib/sitemap";

const idsOf = (entries: { url: string }[]) => entries.map((e) => Number(e.url.split("/").pop()));

it("認得測試與保留的佔位道具名稱", () => {
  const real = ["龍躍鳳鳴匕首", "40級究極武盒", "林間精靈"];
  const names = ["測試彎刀", "副本獎勵保留", "TEST帽", "", "  ", null, ...real];
  expect(names.filter((name) => !isPlaceholderItemName(name))).toEqual(real);
});

it("資料的 lastmod 取 db.lock.json 標籤的日期", () => {
  const date = /^db-(\d{4}-\d{2}-\d{2})/.exec(dbLock.tag)![1];
  expect(DATA_LASTMOD?.toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" })).toBe(date);
});

it("核心 sitemap 只放入口頁、攻略與英雄；攻略帶更新日期", () => {
  const entries = coreSitemap();
  const urls = entries.map((e) => e.url);
  expect(urls).toContain("https://genbu.hanshino.dev/");
  expect(urls).toContain("https://genbu.hanshino.dev/tools/stat-sim");
  expect(urls.some((u) => /\/heroes\/\d+$/.test(u))).toBe(true);
  expect(urls.filter((u) => /\/(items|monsters|skills|maps)\/\d+$/.test(u))).toEqual([]);
  const guide = entries.find((e) => /\/guides\/dungeon-/.test(e.url));
  expect(guide?.lastModified).toBeInstanceOf(Date);
});

it("詳情頁 sitemap 不含佔位資料", () => {
  const items = idsOf(itemsSitemap());
  expect(items).toContain(55002); // 龍躍鳳鳴匕首
  expect(items).not.toContain(22292); // 測試彎刀
  expect(itemsSitemap()[0].lastModified).toEqual(DATA_LASTMOD);
  const monsters = idsOf(monstersSitemap());
  expect(monsters.length).toBeGreaterThan(0);
  expect(monsters.slice(0, 200).some(isPlaceholderMonster)).toBe(false);
  expect(idsOf(mapsSitemap())).toContain(233); // 西湖湖底二層
});

it("robots.txt 列出核心與每一段詳情頁 sitemap", () => {
  expect(robots().sitemap).toEqual([
    "https://genbu.hanshino.dev/sitemap.xml",
    ...DETAIL_SITEMAP_SEGMENTS.map((seg) => `https://genbu.hanshino.dev/${seg}/sitemap.xml`),
  ]);
});
