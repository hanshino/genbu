import { describe, expect, it } from "vitest";
import { getHeroById, getHeroCombinations, getHeroCombinationsForHero, getHeroes } from "../heroes";
import { getDb } from "@/lib/db";

// 筆數會隨資料更新變動（新英雄、新組合），不寫死：直接對資料表獨立計數。
const dbCount = (table: string) =>
  (getDb().prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

describe("英雄", () => {
  it("getHeroes 列出全部，依 group、id 排序，組合數與反查一致", () => {
    const heroes = getHeroes();
    expect(heroes).toHaveLength(dbCount("hero"));
    const sorted = [...heroes].sort((a, b) => a.groupId.localeCompare(b.groupId) || a.id - b.id);
    expect(heroes.map((h) => h.id)).toEqual(sorted.map((h) => h.id));
    for (const h of heroes) {
      expect(h.combinationCount, h.name).toBe(getHeroCombinationsForHero(h.id).length);
    }
  });

  it("getHeroById 帶屬性與說明，查無回 null", () => {
    const hero = getHeroById(1)!;
    expect(hero.name).toBe("鬼靈精怪。小魔星");
    expect(hero.stats).toMatchObject({ hp: 15600, atk: 1250, matk: 625, mdef: 936, hit: 180, uncannyDodge: 20 });
    expect(hero.help).toBeTruthy();
    expect(getHeroById(99999)).toBeNull();
  });
});

describe("英雄組合", () => {
  it("全部組合依 id 排序，成員數相符、不重複、名稱都解析得出", () => {
    const combos = getHeroCombinations();
    expect(combos).toHaveLength(dbCount("hero_connect"));
    const ids = combos.map((c) => c.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    for (const { id, heroCount, members } of combos) {
      expect(members, `${id}`).toHaveLength(heroCount);
      expect(new Set(members.map((m) => m.heroId)).size, `${id}`).toBe(heroCount);
      for (const m of members) expect(m.name, `${id}`).not.toMatch(/^(英雄 #.*)?$/);
    }
  });

  it("單一英雄的組合：含自己的全部，內容與全部組合相同；沒有組合回空陣列", () => {
    const expected = getHeroCombinations().filter((c) => c.members.some((m) => m.heroId === 1));
    expect(expected.length).toBeGreaterThan(0);
    expect(getHeroCombinationsForHero(1)).toEqual(expected);
    expect(getHeroCombinationsForHero(40)).toEqual([]);
  });

  it("保留 slot 順序；缺少的加成是 null，不補 0", () => {
    const combos = getHeroCombinations();
    const members = combos.find((c) => c.id === 12)!.members;
    expect(members.map((m) => [m.slot, m.heroId])).toEqual([
      [1, 13],
      [2, 1],
    ]);
    const { bonus } = combos.find((c) => c.id === 1)!;
    expect(bonus).toMatchObject({ hp: 4170, matk: 82, dodge: 65, def: null, mdef: null, hit: null });
  });
});
