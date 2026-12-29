import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { CLAN_MISSIONS, DAILY_DUNGEONS, DUNGEON_BANDS } from "@/lib/daily-dungeons";
import { EVENTS } from "@/lib/event-schedule";
import { getGuides } from "@/lib/guides";
import { getCollectionQuests, getDailyDungeons } from "@/lib/queries/daily";

const mission = (id: number) =>
  getDb().prepare("SELECT name, cycle_time AS cycle FROM missions WHERE id = ?").get(id) as
    { name: string; cycle: number | null } | undefined;

it("副本與家族任務在資料庫裡都是每日任務", () => {
  for (const m of [...DAILY_DUNGEONS, ...CLAN_MISSIONS])
    expect([m.name, mission(m.id)?.cycle]).toEqual([m.name, 1]);
  for (const m of CLAN_MISSIONS) expect(mission(m.id)?.name).toBe(m.name);
});

it("獎勵道具查得到名稱與圖示，攻略連結存在", () => {
  const slugs = new Set(getGuides().map((g) => g.slug));
  for (const d of getDailyDungeons()) {
    if (d.rewardId) expect([d.name, d.reward?.image?.url]).toEqual([d.name, expect.any(String)]);
    if (d.guide) expect(slugs).toContain(d.guide);
  }
});

it("每個副本剛好落在一個等級分段", () => {
  for (const d of DAILY_DUNGEONS)
    expect(DUNGEON_BANDS.filter((b) => d.level >= b.min && d.level <= b.max)).toHaveLength(1);
});

it("頁面用到的場景圖都在 public/events", () => {
  const names = [
    ...DAILY_DUNGEONS.map((d) => d.id),
    ...Object.keys(EVENTS).flatMap((k) => [k, `t-${k}`]),
    "tower",
    "guild",
  ];
  const missing = names.filter((n) => !fs.existsSync(path.join("public", "events", `${n}.webp`)));
  expect(missing).toEqual([]);
});

it("收集委託欄位齊全，經驗由高到低", () => {
  const quests = getCollectionQuests();
  expect(quests).toHaveLength(92);
  for (const q of quests) {
    expect(q.minLevel).toBeLessThanOrEqual(q.maxLevel);
    expect(q.exp).toBeGreaterThan(0);
    expect(q.qty).toBeGreaterThan(0);
    expect(q.npc).toBeTruthy();
  }
  expect(quests.map((q) => q.exp)).toEqual(quests.map((q) => q.exp).toSorted((a, b) => b - a));
  expect(quests[0]).toMatchObject({ name: "仙靈派的考驗", minLevel: 47, maxLevel: 133, qty: 400 });
});
