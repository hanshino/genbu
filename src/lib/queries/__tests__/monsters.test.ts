import { describe, it, expect } from "vitest";
import {
  parseDropItem,
  getMonstersByDropItem,
  getMonsters,
  getMonsterById,
  getDropsForMonster,
  getNpcCombatStats,
} from "../monsters";
import { getDb } from "@/lib/db";

// 筆數會隨每週資料更新變動，不寫死：直接對 npc 表獨立計數（不經 getMonsters 的 JOIN 與條件組裝）。
const countNpc = (where = "1") =>
  (getDb().prepare(`SELECT COUNT(*) AS c FROM npc WHERE type > 0 AND ${where}`).get() as { c: number }).c;
/** 含佔位怪物的總筆數。 */
const total = (options: Parameters<typeof getMonsters>[0] = {}) =>
  getMonsters({ ...options, includePlaceholders: true }).total;

describe("parseDropItem", () => {
  it("讀出成對的道具與機率，缺尾的那一對略過；空值或壞掉的 JSON 回空陣列", () => {
    expect(parseDropItem(JSON.stringify(["1", 2, "100", "50", "200", "25"]))).toEqual([
      { itemId: 100, rate: 50 },
      { itemId: 200, rate: 25 },
    ]);
    expect(parseDropItem(JSON.stringify(["1", 2, "100", "50"]))).toEqual([{ itemId: 100, rate: 50 }]);
    for (const raw of ["[]", null, "{not-json", '["1"]']) expect(parseDropItem(raw)).toEqual([]);
  });
});

describe("getMonsters 篩選", () => {
  it("分頁，LEFT JOIN 不漏列也不重複", () => {
    const result = getMonsters({ pageSize: 10, includePlaceholders: true });
    expect(result.monsters).toHaveLength(10);
    expect(result.total).toBe(countNpc());
  });

  it("依掉落、類型、一般怪（▲／●）篩選", () => {
    const withDrop = getMonsters({ hasDrop: true, pageSize: 5 });
    expect(withDrop.monsters.length).toBeGreaterThan(0);
    expect(withDrop.monsters.every((m) => m.hasDrop)).toBe(true);
    expect(withDrop.total).toBeLessThan(total());
    expect(total({ type: 17 })).toBe(countNpc("type = 17"));
    const normals = getMonsters({ isNormal: true, pageSize: 5 }).monsters;
    expect(normals.length).toBeGreaterThan(0);
    for (const m of normals) expect(m.name).toMatch(/^[▲●]/);
  });

  it("瀏覽時預設藏掉佔位怪物（沒出沒也沒掉落、測試怪），有搜尋字時照常列出；數字可以搜 id", () => {
    const browsing = getMonsters({ pageSize: 50 });
    expect(browsing.total).toBeLessThan(total());
    for (const m of browsing.monsters) expect(m.name).not.toMatch(/測試|活動用|預留/);
    expect(getMonsters({ search: "活動用" }).total).toBeGreaterThan(0);
    expect(getMonsters({ search: "8939" }).monsters.some((m) => m.id === 8939)).toBe(true);
  });

  it("等級範圍含上下界，寫反會對調，超出 1–200 或 NaN 等於不限", () => {
    expect(total({ levelMin: 100 })).toBe(countNpc("level >= 100"));
    expect(total({ levelMax: 10 })).toBe(countNpc("level <= 10"));
    const between = countNpc("level BETWEEN 50 AND 60");
    expect(between).toBeGreaterThan(0);
    expect(total({ levelMin: 50, levelMax: 60 })).toBe(between);
    expect(total({ levelMin: 60, levelMax: 50 })).toBe(between);
    expect(total({ levelMin: 0, levelMax: 999 })).toBe(total());
    expect(total({ levelMin: Number.NaN, levelMax: Number.NaN })).toBe(total());
  });
});

describe("getMonsters 排序", () => {
  it.each(["level", "hp", "drop_exp", "pDamage_max"] as const)("依 %s 遞增與遞減", (sortBy) => {
    const values = (sortDir: "asc" | "desc", pageSize: number) =>
      getMonsters({ sortBy, sortDir, pageSize }).monsters.map((m) => m[sortBy] as number);
    const desc = values("desc", 20);
    expect(desc.every((v) => typeof v === "number")).toBe(true);
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    const asc = values("asc", 20).filter((v) => v != null);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    expect(desc[0]).toBeGreaterThan(asc[0] ?? 0);
  });

  it("不在白名單的 sortBy 退回預設順序，不會進 SQL", () => {
    const ids = (sortBy?: string) => getMonsters({ pageSize: 10, sortBy }).monsters.map((m) => m.id);
    expect(ids("n.hp; DROP TABLE npc")).toEqual(ids());
  });
});

describe("單隻怪物與掉落", () => {
  it("getMonsterById 合併 npc 與 monsters 欄位；查無、或不是怪物的 NPC 回 null", () => {
    const detail = getMonsterById(5011)!;
    expect(detail.id).toBe(5011);
    expect(detail).toHaveProperty("weaken_res");
    expect(detail.drop_item).toBeTruthy();
    expect(getMonsterById(999999999)).toBeNull();
    expect(getMonsterById(1)).toBeNull();
  });

  it("掉落依機率遞減，總權重含空槽；從道具反查得到同一隻怪，也依機率遞減；沒有掉落的怪回空陣列", () => {
    const { drops, totalWeight } = getDropsForMonster(5011);
    const rates = drops.map((d) => d.rate);
    expect(rates.length).toBeGreaterThan(0);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
    expect(totalWeight).toBeGreaterThanOrEqual(rates.reduce((s, r) => s + r, 0));

    const sources = getMonstersByDropItem(drops[0].itemId);
    expect(sources.some((s) => s.id === 5011)).toBe(true);
    const noDrop = getMonsters({ pageSize: 50 }).monsters.find((m) => !m.hasDrop)!;
    expect(getDropsForMonster(noDrop.id).drops).toEqual([]);
    const chances = sources.map((s) => s.rate / s.totalWeight);
    expect(chances).toEqual([...chances].sort((a, b) => b - a));
  });

});

describe("getNpcCombatStats 技能與攻擊附帶狀態", () => {
  const statsOf = (id: number) => getNpcCombatStats([id]).get(id)!;

  it("分出群體增益、近戰、自身、遠程，傷害技能帶倍率", () => {
    const life = statsOf(11402); // 飄渺生之難
    expect(life.skills).toMatchObject([
      { magicId: 374, level: 5, name: "激攻靈壇", kind: "group-buff", multiplier: null },
      { magicId: 706, level: 20, name: "霸修羅刀", kind: "melee", range: 2, multiplier: 30 },
    ]);
    expect(life.onHit).toEqual({ name: "麻痺", prob: 5 });
    expect(statsOf(11404).skills).toMatchObject([
      { magicId: 349, name: "凝霜護體", kind: "self" },
      { magicId: 709, name: "蓮蒼掌", kind: "ranged", range: 7, multiplier: 26 },
    ]);
  });

  it("略過解不出的技能代碼、重複的只列一次、沒有技能的回空陣列", () => {
    // 5547：skill3=13208 沒有對應技能，skill4=57501 才解得出來
    expect(statsOf(5547).skills).toMatchObject([{ magicId: 575, level: 1, name: "懾魂輓歌" }]);
    const codes = statsOf(5926).skills.map((s) => `${s.magicId}:${s.level}`); // 27306 出現兩次
    expect(new Set(codes).size).toBe(codes.length);
    expect(statsOf(6650)).toMatchObject({ skills: [], onHit: null });
  });
});
