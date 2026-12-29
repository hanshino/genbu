import { describe, it, expect } from "vitest";
import { isCompoundPlayerLevel } from "@/lib/constants/compound";
import { getDb } from "@/lib/db";
import { collectCompoundItemIds } from "@/lib/compound-grouping";
import { getItemIconMap } from "@/lib/queries/images";
import type { EquipmentSlotKind } from "@/lib/types/compound";
import {
  parseMaterialItems,
  parseModProb,
  getCompoundGroups,
  getCompoundGroupById,
  getCompoundById,
  getCompoundsByGroup,
  getCompoundsByType,
  getCompoundsByCoreMaterial,
  getCompoundUsesForItem,
  getCompoundSourcesForItem,
  getEquipmentEnhancementsForItemType,
  getEquipmentSlotForType,
  getCompoundsByGroupEnriched,
  getAllCompoundGroupsWithStats,
  ENHANCEMENT_BONUS_TYPES,
  bonusLabel,
  enhancementFamily,
  mergeBonus,
  getEnhancementsByBonus,
  sortEnhancements,
  parseEnhancementSearchParams,
  type EnhancementFamily,
  type EnhancementResult,
  type EnhancementSort,
} from "../compound";

// 筆數會隨每週資料更新變動，不寫死：直接對資料表獨立計數。
const dbCount = (from: string) =>
  (getDb().prepare(`SELECT COUNT(*) AS c FROM ${from}`).get() as { c: number }).c;

describe("JSON 欄位解析", () => {
  it("正常內容照欄位讀出；空值與壞掉的 JSON 回 []", () => {
    expect(parseMaterialItems('[{"id":1,"amount":1},{"id":2,"amount":3}]')).toEqual([
      { id: 1, amount: 1 },
      { id: 2, amount: 3 },
    ]);
    expect(parseModProb('[{"type":"ITEM_BONUS_ATK","min":6,"max":6,"prob":150000}]')).toEqual([
      { type: "ITEM_BONUS_ATK", min: 6, max: 6, prob: 150000 },
    ]);
    for (const bad of ["[]", null, "{not-json"]) {
      expect(parseMaterialItems(bad)).toEqual([]);
      expect(parseModProb(bad)).toEqual([]);
    }
  });
});

describe("compound queries", () => {
  it("群組：全部列出、依 id 查、查無回 null", () => {
    expect(getCompoundGroups()).toHaveLength(dbCount("compound_groups"));
    expect(getCompoundGroupById(70)?.name).toBe("武器強化");
    expect(getCompoundGroupById(999999)).toBeNull();
  });

  it("getCompoundById 解析材料與機率（10001 波波鼠小真元強化），查無回 null", () => {
    const c = getCompoundById(10001)!;
    expect(c).toMatchObject({
      type: "ITEM_COMPOUND_EQUIPMENT",
      name: "波波鼠小真元強化",
      money: 200,
      materialCoreId: 25320,
      materialItems: [{ id: 1, amount: 1 }],
      equipCrash: false,
    });
    expect(c.modProb[0]).toMatchObject({ type: "ITEM_BONUS_ATK", prob: 150_000 });
    expect(getCompoundById(999999)).toBeNull();
  });

  it("依群組、類型、核心材料過濾", () => {
    const byGroup = getCompoundsByGroup(70);
    expect(byGroup.length).toBeGreaterThan(0);
    expect(byGroup.every((r) => r.group === 70)).toBe(true);
    const enriched = getCompoundsByGroupEnriched(10);
    expect(enriched.some((r) => r.id === 21010)).toBe(true);
    expect(enriched.every((r) => r.groupName === "天工記．兵部")).toBe(true);
    const equipment = getCompoundsByType("ITEM_COMPOUND_EQUIPMENT");
    expect(equipment).toHaveLength(dbCount(`compounds WHERE type = 'ITEM_COMPOUND_EQUIPMENT'`));
    expect(equipment.every((r) => r.type === "ITEM_COMPOUND_EQUIPMENT")).toBe(true);
    // 25320 波波鼠小真元同時是裝備（10001）與飾品（5001）配方的核心材料
    expect(getCompoundsByCoreMaterial(25320).map((r) => r.id)).toEqual(
      expect.arrayContaining([10001, 5001]),
    );
  });

  it("群組統計：類型與等級範圍；魂石的編碼等級不當成玩家等級，但筆數照算", () => {
    const stats = getAllCompoundGroupsWithStats();
    expect(stats).toHaveLength(dbCount("compound_groups"));
    const weapon = stats.find((s) => s.id === 70)!;
    expect(weapon.count).toBe(dbCount(`compounds WHERE "group" = 70`));
    expect(weapon.typeBreakdown.ITEM_COMPOUND_EQUIPMENT).toBe(weapon.count);
    expect(weapon.minLevel).toBeGreaterThan(0);
    expect(weapon.maxLevel).toBeGreaterThan(weapon.minLevel!);
    const stone = stats.find((s) => s.id === 2)!;
    expect([stone.minLevel, stone.maxLevel]).toEqual([null, null]);
    expect(stone.count).toBe(dbCount(`compounds WHERE "group" = 2`));
    for (const [level, ok] of [[200, true], [201, false], [0, false], [null, false]] as const) {
      expect(isCompoundPlayerLevel(level), `${level}`).toBe(ok);
    }
  });

});

describe("getCompoundUsesForItem", () => {
  const useIds = (itemId: number) => getCompoundUsesForItem(itemId).map((u) => u.id);

  it("裝備配方：群組、材料名稱、槽位代碼、失敗道具，產出略過 type=0", () => {
    const use = getCompoundUsesForItem(25320).find((u) => u.id === 10001)!;
    expect(use).toMatchObject({
      groupName: "武器強化",
      money: 200,
      coreMaterial: { id: 25320, name: "波波鼠小真元", amount: 1 },
      sideMaterials: [{ id: 1, name: "武器類" }],
      failItem: { id: 24003 },
    });
    expect(use.outputs).toHaveLength(1);
    expect(use.outputs[0]).toMatchObject({ kind: "bonus", label: "物攻", prob: 150_000 });
  });

  it("產出道具：CREATEITEM 的 min／max 是道具 id，數量改成 1；數字 type 直接是道具 id", () => {
    const created = getCompoundUsesForItem(25320).find((u) => u.id === 5001)!;
    expect(created.outputs).toHaveLength(1);
    expect(created.outputs[0]).toMatchObject({
      kind: "item",
      itemId: 21911,
      label: "金色淚珠",
      min: 1,
      max: 1,
    });
    const recipe = getCompoundUsesForItem(33648).find((u) => u.id === 20008)!;
    expect(recipe.sideMaterials).toMatchObject([{ name: "五色細繩", amount: 150 }]);
    expect(recipe.outputs[0].itemId).toBe(33652);
    expect(recipe.outputs[0].label).not.toMatch(/^#?\d+$/);
  });

  it("裝備槽代碼 1–5 不當成道具", () => {
    for (const slot of [1, 2, 3, 4, 5]) {
      const uses = getCompoundUsesForItem(slot);
      expect(uses.filter((u) => u.type === "ITEM_COMPOUND_EQUIPMENT")).toEqual([]);
      expect(uses.every((u) => u.coreMaterial?.id === slot)).toBe(true);
    }
  });

  it("當副材料用的配方也列出，主、副材料都用到時每條只列一次；查無回 []", () => {
    const side = getCompoundUsesForItem(32404); // 七星靈罈：極魂石每條用 3 個
    expect(side.map((u) => u.id)).toEqual(expect.arrayContaining([21612, 21622]));
    for (const u of side) expect(u.sideMaterials.find((s) => s.id === 32404)?.amount).toBe(3);
    const ids = useIds(25023); // 玄鐵礦石：主材料與副材料都有
    expect(new Set(ids).size).toBe(ids.length);
    // 60 在 23526 同時是主材料與副材料
    expect(useIds(60).filter((id) => id === 23526)).toHaveLength(1);
    expect(useIds(999999)).toEqual([]);
  });
});

describe("getCompoundSourcesForItem", () => {
  it("找得到數字 type 與 CREATEITEM 兩種產出，不是產物的道具回 []", () => {
    const sources = getCompoundSourcesForItem(20166); // 玄鐵劍
    expect(sources.map((s) => s.id)).toEqual([21010]);
    expect(sources[0]).toMatchObject({
      groupName: "天工記．兵部",
      coreMaterial: { id: 24552, name: "大符水", amount: 5 },
    });
    expect(sources[0].sideMaterials.map((s) => s.name)).toEqual(
      expect.arrayContaining(["玄鐵礦石", "大蜘蛛血"]),
    );
    expect(getCompoundSourcesForItem(21911).some((s) => s.id === 5001)).toBe(true); // 金色淚珠
    expect(getCompoundSourcesForItem(25320)).toEqual([]);
  });
});

describe("裝備類型 → 強化配方", () => {
  it("類型對到槽位，盾和衣同一槽；非裝備回 null", () => {
    const slots = { SWORD: 1, HELMET: 2, ARMOR: 3, SHIELD: 3, BOOT: 4, ORNAMENT: 5 };
    for (const [type, slot] of Object.entries(slots)) {
      expect(getEquipmentSlotForType(type), type).toBe(slot);
    }
    for (const type of ["HORSE", "WING", "POTION", null]) {
      expect(getEquipmentSlotForType(type)).toBeNull();
    }
  });

  it("只列該槽的裝備強化配方；非裝備回 []", () => {
    const weapon = getEquipmentEnhancementsForItemType("SWORD");
    expect(weapon.some((u) => u.id === 10001)).toBe(true);
    for (const u of weapon) {
      expect(u.type).toBe("ITEM_COMPOUND_EQUIPMENT");
      expect(u.sideMaterials[0].name).toBe("武器類");
    }
    const shield = getEquipmentEnhancementsForItemType("SHIELD");
    expect(shield.length).toBeGreaterThan(0);
    expect(shield.every((u) => u.sideMaterials[0].name === "衣服類")).toBe(true);
    expect(getEquipmentEnhancementsForItemType("HORSE")).toEqual([]);
    expect(getEquipmentEnhancementsForItemType(null)).toEqual([]);
  });
});

// ─── 屬性導向強化查詢 ────────────────────────────────────────────────────────

/** 以 db.prepare 計數量測 query 數（沿用 monster-spawns.test.ts 的作法，不引入 mock framework）。 */
function countQueries(fn: () => void): number {
  const db = getDb();
  const original = db.prepare.bind(db);
  let count = 0;
  (db as unknown as { prepare: typeof original }).prepare = ((sql: string) => {
    count++;
    return original(sql);
  }) as typeof original;
  try {
    fn();
  } finally {
    (db as unknown as { prepare: typeof original }).prepare = original;
  }
  return count;
}

const byBonus = (
  bonusType: string,
  family: EnhancementFamily = "all",
  slot: EquipmentSlotKind | null = null,
) => getEnhancementsByBonus({ bonusType, family, slot });

describe("enhancementFamily", () => {
  it("依名稱關鍵字分類；魂珠不會誤判成真元或魂石", () => {
    expect(enhancementFamily("赤魂石武器強化")).toBe("stone");
    expect(enhancementFamily("義劭魂珠強化")).toBe("pearl");
    expect(enhancementFamily("波波鼠小真元強化")).toBe("yuan");
    expect(enhancementFamily("波波鼠強化裝備")).toBe("other");
    expect(enhancementFamily(null)).toBe("other");
  });
});

describe("mergeBonus", () => {
  const seg = (rawType: string, min: number, max: number, prob: number, kind = "bonus") =>
    ({ rawType, kind, label: "物攻", itemId: null, min, max, prob }) as Parameters<
      typeof mergeBonus
    >[0][number];

  it("合併同屬性多級距，取 min/max 極值與機率總和，不混入別的屬性", () => {
    const outputs = [
      seg("ITEM_BONUS_ATK", 10, 15, 250_000),
      seg("ITEM_BONUS_ATK", 25, 30, 100_000),
      seg("ITEM_BONUS_DEF", 5, 5, 50_000),
    ];
    expect(mergeBonus(outputs, "ITEM_BONUS_ATK")).toEqual({
      rawType: "ITEM_BONUS_ATK",
      label: "物攻",
      min: 10,
      max: 30,
      prob: 350_000,
      segments: 2,
    });
  });

  it("沒有有效級距回 null（零機率、非 bonus 不算）；機率上限 1,000,000", () => {
    const invalid = [seg("ITEM_BONUS_ATK", 1, 2, 0), seg("ITEM_BONUS_ATK", 1, 2, 100, "raw")];
    expect(mergeBonus(invalid, "ITEM_BONUS_ATK")).toBeNull();
    const over = [seg("ITEM_BONUS_ATK", 1, 2, 900_000), seg("ITEM_BONUS_ATK", 2, 3, 900_000)];
    expect(mergeBonus(over, "ITEM_BONUS_ATK")?.prob).toBe(1_000_000);
  });
});

describe("getEnhancementsByBonus", () => {
  it("多級距配方只列一筆，期望顆數用合併後的機率（10742 吉魂珠強化）", () => {
    const rows = byBonus("ITEM_BONUS_ATK").filter((r) => r.use.id === 10742);
    expect(rows).toHaveLength(1);
    expect(rows[0].family).toBe("pearl");
    expect(rows[0].target).toMatchObject({ min: 10, max: 30, prob: 700_000, segments: 4 });
    expect(rows[0].expectedMaterials).toBeCloseTo(1 / 0.7, 10);
  });

  it("每種屬性都有譯名和配方，結果都是該屬性的裝備強化", () => {
    for (const type of ENHANCEMENT_BONUS_TYPES) {
      expect(bonusLabel(type), type).toBeTruthy();
      expect(bonusLabel(type)).not.toMatch(/^ITEM_BONUS_/);
      const results = byBonus(type);
      expect(results.length, type).toBeGreaterThan(0);
      for (const r of results) {
        expect(r.target.rawType).toBe(type);
        expect(r.target.prob).toBeGreaterThan(0);
        expect(r.expectedMaterials).toBeGreaterThanOrEqual(1);
        expect(r.use.type).toBe("ITEM_COMPOUND_EQUIPMENT");
      }
    }
    // 照遊戲用語，不是通用 RPG 譯名
    expect(bonusLabel("ITEM_BONUS_MDEF")).toBe("護勁");
    expect(bonusLabel("ITEM_BONUS_EARTH_DEF")).toBe("木抗");
    expect(bonusLabel("NOT_A_BONUS")).toBeUndefined();
    expect(byBonus("NOT_A_BONUS")).toEqual([]);
  });

  it("家族與槽位過濾：各自只回符合的，合起來是全部", () => {
    const all = byBonus("ITEM_BONUS_ATK");
    const families = ["yuan", "pearl", "stone", "other"] as const;
    const byFamily = families.flatMap((family) => {
      const results = byBonus("ITEM_BONUS_ATK", family);
      expect(results.every((r) => r.family === family)).toBe(true);
      return results;
    });
    const bySlot = ([1, 2, 3, 4, 5] as EquipmentSlotKind[]).flatMap((slot) => {
      const results = byBonus("ITEM_BONUS_ATK", "all", slot);
      expect(results.every((r) => r.use.sideMaterials[0].id === slot)).toBe(true);
      return results;
    });
    expect(byFamily).toHaveLength(all.length);
    expect(bySlot).toHaveLength(all.length);
  });

  it("N+1 guard：查詢加圖示共 2 個 query，不隨結果筆數成長", () => {
    const pageFlow = (bonusType: string) => {
      getItemIconMap(collectCompoundItemIds(byBonus(bonusType).map((r) => r.use)));
    };
    for (const type of ["ITEM_BONUS_WATER_DEF", "ITEM_BONUS_DEF"]) expect(countQueries(() => pageFlow(type))).toBe(2);
  });
});

describe("sortEnhancements", () => {
  const row = (id: number, max: number, min: number, prob: number, materials: number | null) =>
    ({ use: { id }, target: { max, min, prob }, expectedMaterials: materials }) as EnhancementResult;
  // 每一層比較鍵都有同分的資料；7 沒有期望顆數，要排在同分的最後。
  const rows = [
    row(1, 10, 5, 80, 1),
    row(7, 30, 10, 80, null),
    row(2, 30, 1, 50, 2),
    row(3, 30, 10, 50, 2),
    row(6, 30, 10, 80, 1),
    row(4, 30, 10, 80, 2),
    row(5, 30, 10, 80, 1),
  ];

  it("三種排序的比較順序，同分最後比 id，不改動輸入", () => {
    const before = rows.map((r) => r.use.id);
    const order = (sort: EnhancementSort) => sortEnhancements(rows, sort).map((r) => r.use.id);
    expect(order("bonus")).toEqual([5, 6, 4, 7, 3, 2, 1]);
    expect(order("probability")).toEqual([5, 6, 4, 7, 1, 3, 2]);
    expect(order("materials")).toEqual([5, 6, 1, 4, 3, 2, 7]);
    expect(rows.map((r) => r.use.id)).toEqual(before);
  });
});

describe("parseEnhancementSearchParams", () => {
  it("缺值或空字串取預設", () => {
    for (const params of [{}, { attribute: "", family: "  ", slot: "", sort: "" }]) {
      expect(parseEnhancementSearchParams(params)).toEqual({
        ok: true,
        search: { bonusType: "ITEM_BONUS_ATK", family: "all", slot: null },
        sort: "bonus",
      });
    }
  });

  it("接受合法值；slot 只收 all 與 1–5", () => {
    const params = { attribute: "ITEM_BONUS_DEF", family: "pearl", slot: "3", sort: "materials" };
    expect(parseEnhancementSearchParams(params)).toEqual({
      ok: true,
      search: { bonusType: "ITEM_BONUS_DEF", family: "pearl", slot: 3 },
      sort: "materials",
    });
    expect(parseEnhancementSearchParams({ slot: "all" })).toMatchObject({ search: { slot: null } });
    for (const slot of ["0", "6", "01", "1.0", "-1", " 1 ", "x"]) {
      expect(parseEnhancementSearchParams({ slot }).ok, slot).toBe(false);
    }
  });

  it("未知值與重複參數一律失敗，錯誤訊息保留原始輸入，不查 DB", () => {
    const queries = countQueries(() => {
      const params = { attribute: "item_bonus_atk", family: "Yuan", sort: "price" };
      const bad = parseEnhancementSearchParams(params);
      if (bad.ok) throw new Error("不該通過");
      expect(bad.errors).toHaveLength(3);
      for (const value of Object.values(params)) expect(bad.errors.join()).toContain(value);
      expect(parseEnhancementSearchParams({ slot: ["1"] }).ok).toBe(false);
    });
    expect(queries).toBe(0);
  });
});
