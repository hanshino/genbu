import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { HELP_PASSIVES, WEAPON_TYPE_NAMES } from "@/configs/stat-sim-passives";
import { STAT_KEYS, type GameData } from "@/lib/types/stat-sim";
import { getStatSimData, getStatSimWindows, mergeRanges } from "../stat-sim";
import { createDefaultCharacter } from "@/lib/stat-character";
import { computePanel, passiveName } from "@/lib/stat-sim";
import { equipmentFields } from "@/components/stat-sim/window-layout";

describe("stat-sim — 真實遊戲資料", () => {
  let data: GameData;
  beforeAll(() => {
    data = getStatSimData();
  });
  const passive = (id: number) => data.passives.find((row) => row.id === id)!;

  it("區間聯集合併重複、重疊與相鄰，但保留缺口且不改輸入", () => {
    const ranges: [number, number][] = [[8, 10], [1, 3], [1, 1], [3, 4], [5, 6], [12, 12]];
    const before = structuredClone(ranges);
    expect(mergeRanges(ranges)).toEqual([[1, 6], [8, 10], [12, 12]]);
    expect(ranges).toEqual(before);
    expect(mergeRanges([])).toEqual([]);
  });

  it("隨機素質：合併區間並對到面板屬性，非面板屬性與零值不列", () => {
    expect(data.itemsById[20001].randomOptions?.find((o) => o.attribute === "物攻")?.ranges).toEqual([[1, 3]]);
    const cap = data.itemsById[55216]; // 蔚藍聖龍盔
    expect(cap).toMatchObject({ socketCount: 2, socketMin: 2, randomCount: [5, 5] });
    expect(cap.randomOptions).toHaveLength(5);
    expect(cap.randomOptions).toEqual(expect.arrayContaining([
      { attribute: "命中", stat: "hit", ranges: [[50, 85]] },
      { attribute: "護勁", stat: "mdef", ranges: [[55, 135]] },
      { attribute: "體力", stat: "hp", ranges: [[1550, 3100]] },
    ]));
    for (const item of Object.values(data.itemsById)) {
      for (const option of item.randomOptions ?? []) {
        expect(STAT_KEYS).toContain(option.stat);
        expect(option.ranges).not.toContainEqual([0, 0]);
      }
    }
  });

  it("插槽配方只收裝備煉化、只留面板效果，並依部位分類（盾＝3）", () => {
    expect(data.socketRecipes![10742]).toEqual({
      id: 10742, name: "吉魂珠強化", effects: [{ stat: "atk", ranges: [[10, 30]] }],
    });
    expect(data.socketRecipeIdsByCategory![1]).toContain(10742);
    expect(data.socketRecipeIdsByCategory![3]).not.toContain(10742);
    const shield = Object.values(data.itemsById).find((i) => i.typeName === "SHIELD" && i.socketCount);
    expect(shield?.socketCategory).toBe(3);
    const others = getDb().prepare("SELECT id FROM compounds WHERE type != 'ITEM_COMPOUND_EQUIPMENT'")
      .pluck().all() as number[];
    expect(others.filter((id) => data.socketRecipes![id])).toEqual([]);
  });

  it("插槽數以 item_rand_counts 為準，缺列時退回 compound_number", () => {
    expect(data.itemsById[55008]).toMatchObject({
      socketCount: 2, socketMin: 2, socketCategory: 1, randomCount: [0, 2],
    });
    const row = getDb().prepare(
      `SELECT id, compound_number AS n FROM items WHERE type_name = 'HELMET' AND equip_slot = 'CAP'
         AND compound_number > 0 AND id NOT IN (SELECT item_id FROM item_rand_counts) LIMIT 1`,
    ).get() as { id: number; n: number };
    expect(data.itemsById[row.id].socketCount).toBe(row.n);
    expect(data.itemsById[row.id].socketMin).toBeUndefined();
  });

  it("隨機條數上限截到支援的屬性數", () => {
    // 真實的超額列目前都沒有可用屬性，改查詢回傳值來模擬。
    const db = getDb();
    const prepare = db.prepare.bind(db);
    const spy = vi.spyOn(db, "prepare").mockImplementation((sql) => {
      const statement = prepare(sql);
      if (sql.includes("FROM item_rand_counts")) {
        vi.spyOn(statement, "all").mockReturnValue([{
          item_id: 55008, mod_count_min: 0, mod_count_max: 99, comp_count_min: 2, comp_count_max: 2,
        }]);
      }
      return statement;
    });
    try {
      const item = getStatSimData().itemsById[55008];
      expect(item.randomCount).toEqual([0, item.randomOptions!.length]);
    } finally {
      spy.mockRestore();
    }
  });

  it("素質與插槽算進面板，超出插槽數的報錯且不計入", () => {
    const c = createDefaultCharacter();
    c.equipment.cap = { itemId: 55216, enhancementLevel: 0, manualBonuses: {} };
    c.equipment.right = { itemId: 55008, enhancementLevel: 0, manualBonuses: {} };
    const base = computePanel(c, data);
    const atk = { recipeId: 10742, stat: "atk" as const, value: 10 };
    c.equipment.cap.randomRolls = [{ attribute: "命中", value: 85 }];
    c.equipment.right.sockets = [null, atk];
    const panel = computePanel(c, data);
    expect(panel.issues).toEqual([]);
    expect(panel.stats.hit.value).toBe(base.stats.hit.value! + 85);
    expect(panel.stats.atk.value).toBe(base.stats.atk.value! + 10);
    expect(panel.stats.def.value).toBe(base.stats.def.value); // 沒勾選的素質不自動加滿
    c.equipment.cap.sockets = [null, null, atk];
    const invalid = computePanel(c, data);
    expect(invalid.stats.atk.value).toBe(panel.stats.atk.value);
    expect(invalid.issues).toContainEqual(expect.objectContaining({ code: "invalid-socket-index" }));
  });

  it("強化路徑：common 只取當級，bonus 解鎖後跨級保留", () => {
    const cap = data.itemsById[50401]; // 血龍魔尊冠，path 132
    expect(cap).toMatchObject({ slotHint: ["cap"], strongPathId: 132 });
    const path = data.enhancementsByPath[132];
    expect(path.levels).toHaveLength(path.maxLevel + 1);
    expect(path.levels[0]).toEqual({});
    expect(path.levels[4]).toEqual({ def: 8 });
    expect(path.levels[5]).toEqual({ def: 10, mdef: 24 }); // 不可是 def=2+4+6+8+10
    expect(path.levels[7]).toEqual({ def: 14, mdef: 24, hp: 550 });
  });

  it("道具欄位對到真正的 DB 欄位，飾品分三格，外裝與紙娃娃不收", () => {
    const db = getDb();
    const cap = db.prepare("SELECT extra_def, magic_def, critical_hit FROM items WHERE id = 50401")
      .get() as Record<string, number>;
    const { stats, iconUrl } = data.itemsById[50401];
    expect([stats.def ?? 0, stats.mdef ?? 0, stats.critical ?? 0]).toEqual(
      [cap.extra_def, cap.magic_def, cap.critical_hit],
    );
    expect(iconUrl).toMatch(/^https:\/\//);
    const horse = db.prepare(
      "SELECT id, run_speed FROM items WHERE run_speed != walk_speed AND equip_slot = 'HORSE' LIMIT 1",
    ).get() as { id: number; run_speed: number };
    expect(data.itemsById[horse.id].stats.run_speed ?? 0).toBe(horse.run_speed);
    const ornament = db.prepare("SELECT id FROM items WHERE equip_slot = 'ORNAMENT_2' LIMIT 1").pluck().get();
    expect(data.itemsById[ornament as number].slotHint).toEqual(["ornament2"]);
    const excluded = db.prepare("SELECT id FROM items WHERE equip_slot LIKE 'EXTRA_%' OR type_name IS NULL")
      .pluck().all() as number[];
    expect(excluded.filter((id) => data.itemsById[id])).toEqual([]);
  });

  it("magic_stats 是每級增量，累加成各級總加成；沒有學習等級的記 -1", () => {
    const collection = passive(1151);
    expect(collection.group).toBe("collection");
    expect(collection.cumulative.slice(0, 3)).toEqual([{}, { hp: 250 }, { hp: 500 }]);
    expect(collection.cumulative[11]).toEqual({ hp: 2800 });
    expect(collection.learnLevels.slice(0, 2)).toEqual([0, -1]);
    for (const [i, key] of ["str", "pow", "vit", "dex", "agi", "wis"].entries()) {
      expect(passive(1189 + i).cumulative[2]).toEqual({ [key]: 2 });
    }
  });

  it("成就技能的取得上限只加總啟用中的成就", () => {
    const total = getDb().prepare(`SELECT COALESCE(SUM(reward_amount), 0) FROM achievements
      WHERE reward_kind = 'skill' AND enabled = 1 AND reward_id = ?`).pluck();
    const achievements = data.passives.filter((p) => p.group === "achievement");
    expect(achievements.length).toBeGreaterThan(0);
    for (const p of achievements) expect(p.obtainableMax, p.name).toBe(total.get(p.id));
  });

  it("收藏門檻依值排序，對到收藏技能的有效等級", () => {
    const thresholds = data.collectionThresholds!;
    expect(thresholds[0]).toEqual({ value: 50, magicId: 1151, level: 1 });
    expect(thresholds).toEqual([...thresholds].sort((a, b) => a.value - b.value));
    for (const { magicId, level } of thresholds) {
      expect(passive(magicId).group).toBe("collection");
      expect(level).toBeLessThanOrEqual(passive(magicId).maxLevel);
    }
  });

  it("經脈穴位與測試技能不混進被動技能", () => {
    expect(data.meridianIds).toEqual([...new Set(data.meridianIds)].sort((a, b) => a - b));
    expect(data.meridianIds).toContain(855);
    expect(data.meridians![1060].cumulative[2]).toEqual({ hp: 2400 }); // 京門
    const hidden = new Set([1150, ...data.meridianIds]);
    expect(data.passives.filter((p) => hidden.has(p.id))).toEqual([]);
  });

  it("手抄的 help 技能：每級都有值，保留不規則數值與武器條件", () => {
    for (const id of Object.keys(HELP_PASSIVES).map(Number)) {
      expect(passive(id).cumulative, String(id)).toHaveLength(passive(id).maxLevel + 1);
      expect(passive(id).learnLevels, String(id)).toHaveLength(passive(id).maxLevel + 1);
    }
    const hammer = passive(821);
    expect(hammer).toMatchObject({ weaponReq: ["HAMMER"], group: "main", clan: "CLASS_MONTO_KYLIN" });
    expect([1, 2, 10, 15].map((lv) => hammer.cumulative[lv].atk)).toEqual([5, 30, 70, 120]);
    expect(passive(27).cumulative[5]).toEqual({ atk: 22, uncanny_dodge: 5 });
    expect(passive(750).weaponReq).toEqual(WEAPON_TYPE_NAMES);
    expect(passive(777)).toMatchObject({ weaponReqStats: ["matk"], note: expect.stringContaining("估計") });
    expect(passive(777).weaponReq).not.toContain("BOW");
  });

  it("名稱逐級不同時跟著等級走；嫁衣神功照遊戲上限四重，不用 DB 的十重", () => {
    const wedding = passive(180);
    expect(wedding).toMatchObject({ name: "嫁衣神功四重", maxLevel: 4 });
    expect(wedding.cumulative[4]).toEqual({ hp: 12000 });
    expect(wedding.learnLevels).toEqual([0, 110, 120, 130, 140]);
    expect([0, 1, 4].map((lv) => passiveName(wedding, lv))).toEqual(
      ["嫁衣神功一重", "嫁衣神功一重", "嫁衣神功四重"],
    );
    expect([10, 11].map((lv) => passiveName(passive(13), lv))).toEqual(["刀修練", "進階刀修練"]);
    expect(passive(53)).not.toHaveProperty("levelNames");
  });

  it("依門派分組；不支援的 magic_stats 略過並寫進 note", () => {
    expect([601, 750, 53].map((id) => passive(id).group)).toEqual(["guild", "sub", "common"]);
    const child = passive(4);
    expect(child).toMatchObject({ clan: "CLASS_CHILD", group: "main" });
    expect(child.note).toContain("FireAttack");
    expect(child.cumulative.every((bonus) => Object.keys(bonus).length === 0)).toBe(true);
    expect(passive(13).iconUrl).toBe(
      getDb().prepare("SELECT url FROM magic_images WHERE magic_id = 13 ORDER BY level DESC").pluck().get(),
    );
  });
});

describe("stat-sim — 遊戲視窗座標", () => {
  it("裝備十格由 ui_equip_slots 對應，不受控制項的註解與座標影響", () => {
    const { equipment } = getStatSimWindows();
    expect(equipment).toMatchObject({ window: "accoutrements_A", width: 200, height: 318 });
    const before = equipmentFields(equipment).slots;
    expect(before).toHaveLength(10);
    equipment.controls = equipment.controls.map((c) => ({ ...c, comment: "錯誤註解", x: 0, y: 0 }));
    expect(equipmentFields(equipment).slots).toEqual(before);
    expect(before.find((s) => s.slot === "right")?.box).toEqual({ x: 8, y: 72, w: 40, h: 40 });
  });

  it("屬性視窗有底圖，控制項不重複、帶座標與圖示", () => {
    const { attribute } = getStatSimWindows();
    expect(attribute).toMatchObject({ window: "Attribute", width: 400, height: 162 });
    expect(attribute.backgroundUrl).toMatch(/^https:\/\//);
    const ids = attribute.controls.map((control) => control.ctrlId);
    expect(new Set(ids).size).toBe(ids.length);
    const at = (id: number) => attribute.controls.find((control) => control.ctrlId === id);
    expect(at(949)).toMatchObject({ x: 188, y: 86 }); // 面板值第一格
    expect(at(264)).toMatchObject({ x: 184, y: 28 }); // 六圍第一格
    expect(at(6)?.iconUrl).toMatch(/^https:\/\//);
  });
});
