import { describe, expect, it } from "vitest";
import {
  bareFromEquipped, collectionLevels, computePanel, costBandForNextCost, inferRebirthPoints,
  levelPoints, nextCost, pointCost, rebirthReward,
} from "@/lib/stat-sim";
import {
  ATTRIBUTE_KEYS, EQUIP_SLOTS,
  type Attributes, type CharacterV1, type EquippedItem, type GameData, type PanelBonus,
  type PanelResult, type PassiveDef, type SectId, type SimItem,
} from "@/lib/types/stat-sim";

const emptyData = (): GameData => ({ itemsById: {}, enhancementsByPath: {}, passives: [], meridianIds: [] });
function character(overrides: Partial<CharacterV1> = {}): CharacterV1 {
  return {
    version: 1, id: "test", name: "測試角色", sectId: 8, subSects: [], level: 1,
    rebirthPoints: 0, attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
    equipment: Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, null])) as CharacterV1["equipment"],
    passiveLevels: {}, meridianPlan: null, manual: { hero: {}, formation: {} }, ...overrides,
  };
}
function item(id: number, typeName: string | null, stats: PanelBonus = {}): SimItem {
  return { id, name: `測試裝備 ${id}`, typeName, level: 1, slotHint: null, stats, strongPathId: null };
}
const equipped = (itemId: number, enhancementLevel = 0, manualBonuses: PanelBonus = {}): EquippedItem =>
  ({ itemId, enhancementLevel, manualBonuses });
function passive(id: number, level: number, bonus: PanelBonus, overrides: Partial<PassiveDef> = {}): PassiveDef {
  return {
    id, name: `測試技能 ${id}`, group: "common", clan: null, maxLevel: level,
    learnLevels: Array.from({ length: level + 1 }, () => 0), iconUrl: null,
    cumulative: Array.from({ length: level + 1 }, (_, n) => n === level ? bonus : {}), ...overrides,
  };
}
const issueCodes = (panel: PanelResult) => panel.issues.map((issue) => issue.code);

/** 算面板並檢查每一格：來源加總等於數值、標估計的一定有原因。 */
function panelOf(c: CharacterV1, data = emptyData()): PanelResult {
  const panel = computePanel(c, data);
  for (const stat of [...Object.values(panel.attributes), ...Object.values(panel.stats)]) {
    if (stat.value !== null) {
      expect(stat.breakdown.reduce((sum, row) => sum + row.amount, 0)).toBe(stat.value);
    }
    expect(stat.estimated).toBe(stat.estimateReasons.length > 0);
  }
  return panel;
}

// SYNTHETIC：不是 DB 裝備 ID／單件數值。以兩件虛擬裝備重現實測角色的裝備合計，
// run_speed 獨立放坐騎；被動只填驗收等級總值，不假造中間級數。
function kylinFixture(): { c: CharacterV1; data: GameData } {
  const c = character({
    sectId: 8192, subSects: ["CLASS_GOD"], level: 198, rebirthPoints: 140,
    attributes: { str: 99, pow: 1, vit: 32, agi: 1, dex: 85, wis: 95 },
  });
  const data = emptyData();
  data.itemsById[1] = item(1, "HAMMER", {
    hp: 10003, mp: 5863, str: 55, pow: 10, vit: 34, agi: 3, dex: 12, wis: 11,
    atk: 859, matk: 40, def: 497, mdef: 479, hit: 167, dodge: 77,
    critical: 17, uncanny_dodge: 8, attack_speed: 1, weight: 4757,
  });
  data.itemsById[2] = item(2, "HORSE", { run_speed: 12 });
  c.equipment.right = equipped(1);
  c.equipment.horse = equipped(2);
  const collection: PanelBonus[] = [
    { hp: 250 }, { mp: 50 }, { atk: 40 }, { matk: 40 },
    { def: 5 }, { mdef: 5 }, { hit: 4 }, { dodge: 4 },
  ];
  data.passives = [
    ...collection.map((bonus, i) => passive(1151 + i, 1, bonus, { group: "collection" })),
    passive(180, 4, { hp: 12000 }),
    passive(750, 10, { atk: 120 }, { group: "sub", clan: "CLASS_GOD", weaponReq: ["HAMMER"] }),
    passive(756, 10, { matk: 150 }, { group: "sub", clan: "CLASS_GOD", weaponReq: ["HAMMER"] }),
    passive(821, 10, { atk: 70 }, { group: "main", clan: "CLASS_MONTO_KYLIN", weaponReq: ["HAMMER"] }),
    passive(827, 10, { matk: 70 }, { group: "main", clan: "CLASS_MONTO_KYLIN", weaponReq: ["HAMMER"] }),
  ];
  c.passiveLevels = Object.fromEntries(data.passives.map((p) => [p.id, p.maxLevel]));
  return { c, data };
}

describe("面板公式", () => {
  it("麒麟 Lv198 實測面板：數值、估計標記，且不改動輸入", () => {
    const { c, data } = kylinFixture();
    const before = structuredClone({ c, data });
    const panel = panelOf(c, data);
    expect(ATTRIBUTE_KEYS.map((key) => panel.attributes[key].value)).toEqual([154, 11, 66, 4, 97, 106]);
    expect(Object.fromEntries(Object.entries(panel.stats).map(([key, stat]) => [key, stat.value]))).toEqual({
      hp: 46363, mp: 8582, atk: 2025, matk: 334, def: 700, mdef: 714,
      hit: 710, dodge: 341, critical: 36, uncanny_dodge: 19, run_speed: 17,
      weight_cap: 79657, attack_speed: 6,
    });
    expect(panel.stats.weight_cap.estimated).toBe(true);
    expect(panel.stats.attack_speed.estimated).toBe(false);
    expect(panel.stats.hp.estimated).toBe(false);
    expect(panel.stats.atk.breakdown).toContainEqual({ source: "collection", label: "測試技能 1153 Lv1", refId: 1153, amount: 40 });
    expect(panel.issues).toEqual([]);
    panel.stats.atk.breakdown[0].amount = -999;
    expect({ c, data }).toEqual(before);
  });

  it("體力兩段分別取整，不可最後才取整", () => {
    const c = character({ sectId: 8192, level: 198, rebirthPoints: 140 });
    c.attributes.vit = 66;
    expect(panelOf(c).stats.hp.breakdown.map((row) => row.amount)).toEqual([19910, 4200]);
  });

  it.each<[SectId, number, number]>([
    [2, 209, 25], [4, 250, 22], [8, 291, 25], [512, 262, 22], [2048, 360, 26], [4096, 336, 23], [8192, 291, 35],
  ])("門派 %i 的真氣係數與護勁取整位置", (sectId, mp, mdef) => {
    const c = character({ sectId, level: 10 });
    c.attributes.pow = 7; c.attributes.wis = 12;
    const { stats } = panelOf(c);
    expect([stats.mp.value, stats.mdef.value]).toEqual([mp, mdef]);
  });

  it("六圍超過 200 不封頂；重擊與 0.7×90 的浮點誤差不會少 1", () => {
    const c = character();
    c.attributes.str = 216; c.attributes.wis = 180;
    const { stats } = panelOf(c);
    expect(stats.atk.value).toBe(1580); // ⌊3×216 + 0.4×2332⌋，2332 = 211+201+…+1
    expect(stats.critical.value).toBe(28);
    c.attributes.wis = 1; c.attributes.pow = 90;
    expect(panelOf(c).stats.mdef.value).toBe(64);
  });
});

describe("配點與轉生", () => {
  const cases: { sectId: SectId; level: number; attributes: Attributes; expected: number[] }[] = [
    { sectId: 8, level: 31, attributes: { str: 20, pow: 1, vit: 1, agi: 1, dex: 12, wis: 20 }, expected: [72, 0, 71, 1] },
    { sectId: 4, level: 192, attributes: { str: 142, pow: 1, vit: 36, agi: 1, dex: 74, wis: 1 }, expected: [973, 140, 1104, 9] },
    { sectId: 8192, level: 198, attributes: { str: 99, pow: 1, vit: 32, agi: 1, dex: 85, wis: 95 }, expected: [1015, 140, 1155, 0] },
  ];
  it.each(cases)("實測角色 Lv$level 配點及轉生反推", ({ sectId, level, attributes, expected }) => {
    const { points } = panelOf(character({ sectId, level, attributes, rebirthPoints: expected[1] }));
    expect([points.levelPoints, points.rebirthPoints, points.totalCost, points.remaining]).toEqual(expected);
    expect(inferRebirthPoints({ level, attributes, remaining: expected[3] })).toEqual({
      total: expected[1], status: "ok", reasons: [],
    });
  });

  it("單點成本、等級點數與轉生獎勵在各分段交界的值", () => {
    expect([10, 11, 25, 26, 130, 131, 145, 146, 160, 200].map(pointCost)).toEqual([1, 2, 2, 3, 9, 10, 10, 10, 10, 10]);
    expect(nextCost(10)).toBe(2);
    expect([1, 25, 26, 50, 51, 75, 76, 100, 101, 125, 126, 198].map(levelPoints))
      .toEqual([6, 54, 57, 129, 133, 229, 234, 354, 360, 504, 511, 1015]);
    expect([100, 101, 102, 137, 138, 139, 140].map(rebirthReward)).toEqual([10, 11, 11, 32, 33, 34, 35]);
  });

  it("由下一點成本反推裸六圍區間；含裝值扣掉加成就是裸值", () => {
    expect([1, 2, 7, 10].map(costBandForNextCost)).toEqual([
      { min: 1, max: 9 }, { min: 10, max: 24 }, { min: 85, max: 99 }, { min: 130, max: null },
    ]);
    expect(() => costBandForNextCost(11)).toThrow(RangeError);
    expect(bareFromEquipped(154, 55)).toBe(99);
    expect(bareFromEquipped(4, 10)).toBe(-6);
  });

  it("轉生點數推算：缺資料、剩餘點數不合法、總和不可能都標出來，不默默修正", () => {
    const attributes = character().attributes;
    const infer = (level: number, total: number) =>
      inferRebirthPoints({ level, attributes, remaining: total + levelPoints(level) });
    expect(inferRebirthPoints({ level: 1, attributes }).status).toBe("incomplete");
    expect(inferRebirthPoints({ level: 1, attributes: { ...attributes, str: null }, remaining: 0 }).status).toBe("incomplete");
    for (const remaining of [-1, NaN, 0.5]) {
      expect(inferRebirthPoints({ level: 1, attributes, remaining })).toMatchObject({ total: null, status: "check" });
    }
    expect([-1, 0, 1, 9, 10, 140, 141].map((total) => infer(140, total).status))
      .toEqual(["check", "ok", "check", "check", "ok", "ok", "check"]);
    // 超過 140 級一定轉滿四次，至少 40 點
    expect([0, 39, 40, 140].map((total) => infer(141, total).status)).toEqual(["check", "check", "ok", "ok"]);
  });

  it("高屬性的總成本等於逐點相加：131 起每點都是 10", () => {
    for (const str of [130, 131, 145, 146, 160, 200]) {
      const c = character({ level: 200, rebirthPoints: 140 }); c.attributes.str = str;
      const { points } = panelOf(c);
      const sum = Array.from({ length: str - 1 }, (_, i) => pointCost(i + 2)).reduce((a, b) => a + b, 0);
      expect(points.costs.str, `${str}`).toBe(sum);
      const { total, status } = inferRebirthPoints({ level: c.level, attributes: c.attributes, remaining: Math.max(0, points.remaining) });
      if (points.remaining >= 0) expect([total, status]).toEqual([140, "ok"]);
    }
  });

  it("工具拒絕非法數值而不是傳播 NaN", () => {
    for (const fn of [pointCost, levelPoints, nextCost, costBandForNextCost]) {
      for (const value of [NaN, Infinity, 0, 1.5]) expect(() => fn(value), fn.name).toThrow(RangeError);
    }
    for (const level of [99, 141]) expect(() => rebirthReward(level)).toThrow(RangeError);
    expect(() => bareFromEquipped(NaN, 1)).toThrow(RangeError);
  });
});

describe("隨機素質與插槽", () => {
  function rolledFixture() {
    const c = character(); const data = emptyData();
    data.itemsById[1] = {
      ...item(1, "HELMET", { str: 2 }), strongPathId: 5, socketCount: 2, socketCategory: 2,
      randomOptions: [{ attribute: "外功", stat: "str", ranges: [[1, 3], [8, 10]] }],
    };
    data.enhancementsByPath[5] = { maxLevel: 1, levels: [{}, { str: 3 }] };
    data.socketRecipes = {
      10: { id: 10, name: "測試魂珠", effects: [{ stat: "str", ranges: [[2, 4], [8, 10]] }] },
      11: { id: 11, name: "武器魂珠", effects: [{ stat: "str", ranges: [[2, 4]] }] },
    };
    data.socketRecipeIdsByCategory = { 1: [11], 2: [10] };
    c.equipment.cap = equipped(1, 1, { str: 4 });
    return { c, data, cap: c.equipment.cap };
  }
  const roll = (value: number, attribute = "外功") => ({ attribute, value });
  const socket = (value: number, recipeId = 10, stat: "str" | "hp" = "str") => ({ recipeId, stat, value });

  it("六圍先加總再進公式，明細依固定、隨機、強化、插槽、手動排列", () => {
    const { c, data, cap } = rolledFixture();
    cap.randomRolls = [roll(3)];
    cap.sockets = [null, socket(4)];
    const panel = panelOf(c, data);
    expect(panel.attributes.str.value).toBe(17);
    expect(panel.attributes.str.breakdown.map((r) => r.source)).toEqual([
      "attribute", "equipment", "equipRandom", "enhancement", "socket", "equipManual",
    ]);
    expect(panel.attributes.str.breakdown).toContainEqual({
      source: "socket", label: "測試裝備 1 第 2 槽 測試魂珠", amount: 4, refId: 10,
    });
    expect(panel.stats.atk.value).toBe(56); // ⌊3×17 + 0.4×(12+2)⌋
    expect(panel.points.totalCost).toBe(0);
    expect(panel.issues).toEqual([]);
  });

  it.each<[string, Partial<EquippedItem>, string]>([
    ...[0, 4, 11, 1.5, NaN].map((value): [string, Partial<EquippedItem>, string] => [
      `隨機值 ${value}`, { randomRolls: [roll(value)] }, "invalid-random-roll",
    ]),
    ["未知隨機屬性", { randomRolls: [roll(1, "額外")] }, "invalid-random-roll"],
    ...[1, 5, 2.5, NaN].map((value): [string, Partial<EquippedItem>, string] => [
      `插槽值 ${value}`, { sockets: [socket(value)] }, "invalid-socket-effect",
    ]),
    ["配方不存在", { sockets: [socket(2, 999)] }, "missing-socket-recipe"],
    ["配方錯誤類別", { sockets: [socket(2, 11)] }, "invalid-socket-category"],
    ["配方沒有此效果", { sockets: [socket(2, 10, "hp")] }, "invalid-socket-effect"],
    ["超出固定槽數", { sockets: [null, null, socket(2)] }, "invalid-socket-index"],
    ["空槽也不能擴槽", { sockets: [null, null, null] }, "invalid-socket-index"],
  ])("%s 回報 error，不計入也不夾到範圍內", (_label, invalid, code) => {
    const { c, data, cap } = rolledFixture();
    Object.assign(cap, invalid);
    const panel = panelOf(c, data);
    expect(panel.attributes.str.value).toBe(10);
    expect(panel.issues).toEqual([expect.objectContaining({ code, severity: "error" })]);
  });

  it("重複隨機素質只計第一次合法值；不同插槽可使用同配方", () => {
    const { c, data, cap } = rolledFixture();
    cap.randomRolls = [roll(1), roll(3)];
    cap.sockets = [socket(2), socket(8)];
    const panel = panelOf(c, data);
    expect(panel.attributes.str.value).toBe(21);
    expect(issueCodes(panel)).toEqual(["invalid-random-roll"]);
  });

  it("隨機條數超上限只警告，數值照算；不要求填足下限", () => {
    const { c, data, cap } = rolledFixture();
    data.itemsById[1].randomOptions!.push({ attribute: "體力", stat: "hp", ranges: [[10, 20]] });
    data.itemsById[1].randomCount = [1, 1];
    cap.randomRolls = [roll(3), roll(20, "體力")];
    const panel = panelOf(c, data);
    expect(panel.attributes.str.value).toBe(13);
    expect(panel.issues).toEqual([expect.objectContaining({ code: "excess-random-rolls", severity: "warning", refId: 1 })]);
    delete cap.randomRolls;
    expect(panelOf(c, data).issues).toEqual([]);
  });
});

describe("加成、條件與資料完整性", () => {
  it("被動的六圍進公式並可啟用條件招；取不到的成就等級只提示；英雄六圍最後加", () => {
    const c = character(); const data = emptyData();
    data.passives = [passive(1189, 2, { str: 9 }, { group: "achievement", obtainableMax: 0 }),
      passive(53, 1, { str: 2 }, { weaponReq: ["SWORD"] })];
    c.passiveLevels = { 1189: 2, 53: 1 };
    c.manual.hero = { str: 100 };
    const p = panelOf(c, data);
    expect(p.attributes.str.value).toBe(110);
    expect(p.stats.atk.value).toBe(32); // ⌊3×10 + 0.4×5⌋，英雄的 100 不進公式
    expect(p.points.totalCost).toBe(0);
    expect(issueCodes(p)).toEqual(["unobtainable-passive-level"]);
    data.itemsById[1] = item(1, "SWORD");
    c.equipment.right = equipped(1);
    expect(panelOf(c, data).stats.atk.value).toBe(38); // ⌊3×12 + 0.4×7⌋
  });

  it("收藏值套用門檻最高等級，不依賴資料順序，負數或小數拒絕", () => {
    const thresholds = [
      { value: 450, magicId: 1151, level: 2 }, { value: 100, magicId: 1152, level: 1 },
      { value: 50, magicId: 1151, level: 1 }, { value: 500, magicId: 1159, level: 1 },
    ];
    expect(Object.values(collectionLevels(49, thresholds))).toEqual(Array(9).fill(0));
    expect(collectionLevels(449, thresholds)[1151]).toBe(1);
    expect(collectionLevels(450, thresholds)).toMatchObject({ 1151: 2, 1152: 1, 1159: 0 });
    for (const n of [-1, 1.5, NaN]) expect(() => collectionLevels(n, thresholds)).toThrow(RangeError);
  });

  it("強化取該級總值；裝備六圍進公式，英雄、陣法、其他最後加", () => {
    const c = character(); const data = emptyData();
    data.itemsById[1] = { ...item(1, "STING", { str: 2, atk: 10 }), strongPathId: 5 };
    data.enhancementsByPath[5] = { maxLevel: 2, levels: [{}, { str: 1, atk: 5 }, { str: 3, atk: 8 }] };
    c.equipment.right = equipped(1, 2, { str: 4, atk: 7 });
    c.manual = { hero: { str: 100, atk: 2 }, formation: { str: 200, atk: 3 }, other: { hp: 1000, str: 1 } };
    const p = panelOf(c, data);
    expect(p.attributes.str.value).toBe(311);
    expect(p.stats.atk.value).toBe(32 + 10 + 8 + 7 + 2 + 3);
    expect(p.stats.atk.breakdown.map((row) => row.source)).toEqual(["equipment", "enhancement", "equipManual", "attribute", "hero", "formation"]);
    expect(p.stats.hp.breakdown.at(-1)).toMatchObject({ source: "manualOther", amount: 1000 });
  });

  it("武器條件左右手都算；weaponReqStats 只限制指定屬性；左手武器與盾標成未確認", () => {
    const c = character(); const data = emptyData();
    data.passives = [passive(21, 2, { atk: 70 }, { weaponReq: ["SWORD"] }),
      passive(777, 2, { mp: 20, matk: 5 }, { weaponReq: ["STAFF", "SHIELD"], weaponReqStats: ["matk"] })];
    c.passiveLevels = { 21: 2, 777: 2 };
    data.itemsById = { 1: item(1, "SWORD"), 2: item(2, "STAFF"), 3: item(3, "SHIELD") };
    const off = panelOf(c, data).stats;
    expect([off.atk.value, off.matk.value, off.mp.value]).toEqual([3, 3, 85]);
    c.equipment.left = equipped(1);
    expect(panelOf(c, data).stats.matk.estimated).toBe(true);
    c.equipment.right = equipped(2);
    const on = panelOf(c, data).stats;
    expect([on.atk.value, on.matk.value, on.mp.value]).toEqual([73, 8, 85]);
    expect(on.matk.estimated).toBe(false);
    c.equipment.left = null;
    c.equipment.right = equipped(3);
    expect(panelOf(c, data).stats.matk).toMatchObject({ value: 8, estimated: true });
  });

  it("換門派後不計入其他門派的技能並提示；入門弟子技能不計也不提示", () => {
    const { c, data } = kylinFixture();
    c.subSects = []; c.sectId = 8;
    data.passives.push(passive(4, 1, { atk: 50 }, { group: "main", clan: "CLASS_CHILD" }));
    c.passiveLevels[4] = 1;
    const p = panelOf(c, data);
    expect(p.stats.atk.value).toBe(936 + 859 + 40);
    expect(issueCodes(p).filter((code) => code === "inactive-passive-clan")).toHaveLength(4);
  });

  it("轉生後等級不足也保留已學技能；明細用目前等級的技能名稱", () => {
    const c = character(); const data = emptyData();
    data.passives = [passive(9, 2, { hp: 7 }, { levelNames: ["", "測試一重", "測試二重"], learnLevels: [0, 200, 200] })];
    c.passiveLevels = { 9: 2 };
    expect(panelOf(c, data).stats.hp.breakdown.find((row) => row.refId === 9)?.label).toBe("測試二重 Lv2");
  });

  // 都是實機面板；武器的 attack_speed 都是 1。前兩筆原本會多算 1（天外天封頂 14、移花宮劍慢一階）。
  it.each<[string, SectId, string | null, number, number]>([
    ["天外天・倭刀", 8, "GREAT_SWORD", 186, 14],
    ["移花宮・劍", 4, "SWORD", 8, 7],
    ["移花宮・劍", 4, "SWORD", 2, 7],
    ["移花宮・劍", 4, "SWORD", 15, 8],
    ["天外天・匕首", 8, "STING", 13, 8],
    ["火狐・杖", 512, "STAFF", 10, 7],
    ["雪狼・杖", 4096, "STAFF", 11, 7],
    ["火狐・杖", 512, "STAFF", 35, 8],
    ["曼陀・扇", 2048, "CLAW", 14, 8],
    ["惡人谷・拂塵", 2, "WHISK", 4, 7],
    ["惡人谷・拳套", 2, "PUNCHER", 4, 3],
    ["麒麟・雙劍", 8192, "HAMMER", 4, 6],
    ["空手", 2, null, 50, 9],
    ["空手", 2, null, 186, 14],
  ])("攻速吻合實機：%s（門派 %i、%s）身法 %i → %i", (_name, sectId, type, agi, expected) => {
    const c = character(); c.sectId = sectId; c.attributes.agi = agi;
    const data = emptyData();
    if (type) { data.itemsById[1] = item(1, type, { attack_speed: 1 }); c.equipment.right = equipped(1); }
    expect(panelOf(c, data).stats.attack_speed).toMatchObject({ value: expected, estimated: false });
  });

  it("沒有攻速資料的武器照空手算並標估計", () => {
    const c = character(); const data = emptyData();
    data.itemsById[1] = item(1, "AXE", { attack_speed: 1 }); c.equipment.right = equipped(1);
    expect(panelOf(c, data).stats.attack_speed).toMatchObject({ value: 8, estimated: true });
  });

  it.each(["BOW", "HIDDEN_WEAPON"])("%s 遠程物攻 null，不套近戰公式", (type) => {
    const c = character(); const data = emptyData();
    data.itemsById[1] = item(1, type);
    c.equipment.left = equipped(1);
    expect(panelOf(c, data).stats.atk).toMatchObject({ value: null, estimated: true, estimateReasons: ["v1 未支援遠程物攻"] });
  });

  it("盾不影響攻速，移動只取坐騎與飾品，負重被動用 weight", () => {
    const c = character(); const data = emptyData();
    data.itemsById[1] = item(1, "SHIELD", { attack_speed: 99, run_speed: 99 });
    data.itemsById[2] = item(2, "ORNAMENT", { run_speed: 2 });
    c.equipment.left = equipped(1);
    c.equipment.ornament3 = equipped(2, 0, { run_speed: 1 });
    data.passives = [passive(14, 1, { def: 9 }, { weaponReq: ["SHIELD"] }), passive(1159, 1, { weight: 100 }, { group: "collection" })];
    c.passiveLevels = { 14: 1, 1159: 1 };
    const { stats } = panelOf(c, data);
    expect(stats.attack_speed).toMatchObject({ value: 7, estimated: false });
    expect([stats.run_speed.value, stats.def.value, stats.weight_cap.value]).toEqual([8, 12, 10450]);
  });

  it("缺資料、損壞的等級與加值、轉生違規、超支點數都回報，不造成 NaN", () => {
    const c = character({ level: 141, rebirthPoints: 0, meridianPlan: "abc" });
    c.attributes.str = 200;
    c.passiveLevels = { 999: 1, 53: 2, 998: 0 };
    c.equipment.cap = equipped(999);
    c.equipment.right = equipped(1, 3);
    c.equipment.left = equipped(2, 3);
    c.equipment.body = equipped(3, -1);
    const data = emptyData();
    data.itemsById = {
      1: { ...item(1, "STING"), strongPathId: 7 }, 2: { ...item(2, "SHIELD"), strongPathId: 8 },
      3: item(3, "ARMOR", { hp: NaN }),
    };
    data.enhancementsByPath[8] = { maxLevel: 1, levels: [{}, {}] };
    data.passives = [passive(53, 1, { hp: 30 })];
    const p = panelOf(c, data);
    expect(p.points.remaining).toBeLessThan(0);
    expect(issueCodes(p)).toEqual(expect.arrayContaining([
      "missing-item", "missing-enhancement-path", "missing-enhancement-level", "invalid-enhancement-level",
      "invalid-bonus", "missing-passive", "invalid-passive-level",
      "overspent-points", "invalid-rebirth-points", "meridian-not-included",
    ]));
    expect(p.stats.hp.estimated).toBe(true);
  });

  it("有經脈資料時加成計入面板，六圍會進屬性公式；壞的穴位只回報", () => {
    const data = emptyData();
    data.meridians = {
      860: { name: "廉泉", cumulative: [{}, { vit: 1 }, { vit: 2 }] },
      901: { name: "京門", cumulative: [{}, { hp: 1200 }] },
    };
    const baseHp = panelOf(character(), data).stats.hp.value!;
    const p = panelOf(character({ meridianPlan: "860.2,901.1" }), data);
    expect(p.attributes.vit.breakdown).toContainEqual({ source: "meridian", label: "經脈 廉泉 Lv2", amount: 2, refId: 860 });
    expect(p.stats.hp.value! - baseHp).toBeGreaterThan(1200);
    expect(p.stats.hp.estimated).toBe(false);
    const bad = panelOf(character({ meridianPlan: "860.9,abc" }), data);
    expect(issueCodes(bad)).toEqual(["invalid-meridian", "invalid-meridian"]);
    expect(bad.attributes.vit.value).toBe(1);
  });
});
