import { describe, expect, it } from "vitest";
import { computePanel } from "@/lib/stat-sim";
import { ignoreDefence, physical } from "@/lib/combat/damage";
import {
  castSeconds, computeCombo, computeDamage, DEFAULT_TIMING, perSecond, computeMarginal, defaultSkillLevel, expectedNormal,
  expectedPerCast, groupFamilies, isPlayerSkill, requiredWeapon,
} from "@/lib/stat-sim-damage";
import {
  EQUIP_SLOTS,
  type CharacterV1, type DamageMonster, type DamageSkillDef, type GameData, type SimItem,
} from "@/lib/types/stat-sim";

// 數值來自封包實測；公式本身由 src/lib/combat 的黃金測資對拍。

function character(overrides: Partial<CharacterV1> = {}): CharacterV1 {
  return {
    version: 1, id: "test", name: "測試角色", sectId: 2, subSects: [], level: 192,
    rebirthPoints: 140, attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
    equipment: Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, null])) as CharacterV1["equipment"],
    passiveLevels: {}, meridianPlan: null, manual: { hero: {}, formation: {} }, ...overrides,
  };
}

/** 六圍全 1 時面板物攻、內勁都是 3，用「其他手動加值」補到實測面板值。 */
function withPanel(c: CharacterV1, atk: number, matk: number): CharacterV1 {
  return { ...c, manual: { ...c.manual, other: { atk: atk - 3, matk: matk - 3 } } };
}

function weapon(id: number, typeName: string, extra: Partial<SimItem> = {}): SimItem {
  return { id, name: `武器 ${id}`, typeName, level: 1, slotHint: null, stats: {}, strongPathId: null, ...extra };
}

const [劍, 匕首, 刀, 拳套, 拂塵, 弓, 盾] = [55001, 55002, 55003, 55004, 55005, 55006, 9];
const data: GameData = {
  itemsById: {
    [劍]: weapon(劍, "SWORD", { damage: [945, 970] }),
    [拳套]: weapon(拳套, "PUNCHER", { pdamage: [1096, 1114] }),
    [匕首]: weapon(匕首, "STING", { damage: [860, 878] }),
    [刀]: weapon(刀, "BLADE", { damage: [900, 920] }),
    [拂塵]: weapon(拂塵, "WHISK", { damage: [800, 820], pdamage: [1000, 1025] }),
    [弓]: weapon(弓, "BOW", { damage: [993, 1019] }),
    [盾]: weapon(盾, "SHIELD"),
  },
  enhancementsByPath: {}, passives: [], meridianIds: [],
};

function equip(c: CharacterV1, right: number | null, left: number | null = null): CharacterV1 {
  const slot = (id: number | null) => (id == null ? null : { itemId: id, enhancementLevel: 0, manualBonuses: {} });
  return { ...c, equipment: { ...c.equipment, right: slot(right), left: slot(left) } };
}

const monster = (level: number, extraDef: number, magicDef = extraDef, baseDodge = 0): DamageMonster =>
  ({ id: level * 1000 + extraDef, name: `Lv${level} 怪`, level, hp: 1_000_000, extraDef, magicDef, baseDodge });

function skill(
  id: number, funcDmg: number, skillType: number, p: [number, number, number, number], clan = "CLASS_BAD",
  upgradesFrom?: number,
  interval = 400,
): DamageSkillDef {
  const rest = { funcHitP1: 0, sureHit: false, spendHp: 0, spendFlag: 0 };
  return {
    id, name: `技能 ${id}`, clan, skillType, funcDmg, iconUrl: null, upgradesFrom,
    levels: [null, ...Array.from({ length: 19 }, () =>
      ({ p1: 100, p2: 0, p3: 0, p4: 0, mp: 30, learnLevel: 100, interval, ...rest })),
    { p1: p[0], p2: p[1], p3: p[2], p4: p[3], mp: 45, learnLevel: 150, interval, ...rest }],
  };
}

const 千瘡百孔 = skill(702, 4, 2, [1650, 0, 0, 0], "CLASS_BAD", undefined, 200);
const 毒舌亂神 = skill(703, 6, 2, [1300, 450, 150, 0]);
const 血殺屠刀 = skill(705, 3, 1, [3000, 200, 0, 0]);
const 裂空劍法 = skill(715, 3, 3, [1950, 200, 0, 0], "CLASS_FLOWER");
const 落英紛飛 = skill(714, 7, 3, [430, 0, 8, 100], "CLASS_FLOWER");
const 醉月劍法 = skill(716, 8, 3, [2700, 1100, 230, 70], "CLASS_FLOWER");
const 蓮蒼掌 = skill(709, 4, 4, [1500, 0, 0, 0], "CLASS_FLOWER");
const 未知類型 = skill(9001, 12, 3, [1500, 0, 0, 0], "CLASS_FLOWER");
const SKILLS = [千瘡百孔, 毒舌亂神, 血殺屠刀, 裂空劍法, 落英紛飛, 醉月劍法, 蓮蒼掌, 未知類型];

type Extra = Partial<Parameters<typeof computeDamage>[0]>;
function run(c: CharacterV1, target: DamageMonster, extra: Extra = {}) {
  const result = computeDamage({ character: c, data, panel: computePanel(c, data), monster: target, skills: SKILLS, ...extra });
  const find = (id: number) => result.skills.find((s) => s.skill.id === id);
  return { ...result, find, skill: (id: number) => find(id)! };
}

const 空手惡人 = withPanel(character(), 155, 1212);
const 拳套惡人 = equip(withPanel(character(), 275, 1616), 拳套);
const 花 = withPanel(character({ sectId: 4 }), 2332, 100);
const 劍花 = equip(花, 劍);

describe("普攻與重擊（實測值）", () => {
  it("空手物攻 155 打吹箭客：普攻 134、重擊 283；重擊的 D/2 只扣一次，不是普攻 × 2", () => {
    const result = run(空手惡人, monster(37, 29));
    expect(result.weapon.label).toBe("空手");
    expect(result.k).toBe(685);
    expect(result.normal).toEqual({ min: 134, max: 134 });
    expect(result.critical).toEqual({ min: 283, max: 283 });
  });

  it.each([
    ["墮落劍客", monster(91, 139), 2298, 2314],
    ["幽靈女俠", monster(94, 146), 2284, 2299],
    ["搗藥君（物防 96，拳套看護勁 126）", monster(90, 96, 126), 2331, 2347],
  ])("拳套內勁 1616 打%s", (_name, target, min, max) => {
    const result = run(拳套惡人, target);
    expect(result.defense).toBe(target.magicDef);
    expect(result.normal).toEqual({ min, max });
  });
});

describe("技能", () => {
  it("千瘡百孔（func_dmg 4）打血玫瑰：實測 39322..39554 落在預測區間內", () => {
    const row = run(拳套惡人, monster(86, 127)).skill(702);
    expect(row.support).toBe("verified");
    const { min, max } = row.variants[0].perHit;
    expect(min).toBeLessThanOrEqual(39322);
    expect(max).toBeGreaterThanOrEqual(39554);
  });

  it("毒舌亂神（func_dmg 6）實測點全部精確，跟怪的防禦無關；拿劍放不出來", () => {
    expect(ignoreDefence(1300, 450, 150, 1298, 155)).toBe(17556);
    expect(run(空手惡人, monster(37, 29)).skill(703).variants[0].perHit).toEqual({ min: 16438, max: 16438 });
    for (const target of [monster(86, 127), monster(37, 29)]) {
      expect(run(拳套惡人, target).skill(703).variants[0].perHit).toEqual({ min: 36118, max: 36352 });
    }
    expect(run(equip(空手惡人, 劍), monster(50, 50)).skill(703).support).toBe("unsupported");
  });

  it("劍法各類型：單段 p1 倍、多段各扣一次防禦、機率觸發兩種都列", () => {
    const result = run(劍花, monster(71, 94));
    const perHit = (multiplier: number) => physical(2332 + 945, multiplier * 100, 71, 94);
    expect(result.skill(715).support).toBe("verified");
    expect(result.skill(715).variants[0].perHit.min).toBe(physical(2332 + 945, 1950, 71, 94, 200)); // func_dmg 3 另加 p2
    expect(result.skill(714).hits).toBe(8);
    expect(result.skill(714).variants[0].perHit.min).toBe(perHit(4.3));
    expect(result.skill(716).variants.map((v) => [v.chance, v.perHit.min])).toEqual([[70, perHit(27)], [30, perHit(11)]]);
  });

  it("只列主門派的技能；未實測的 func_dmg 標尚未支援並排在後面", () => {
    const { skills, skill: row } = run(劍花, monster(71, 94));
    expect(skills.map((s) => s.skill.id).sort()).toEqual([709, 714, 715, 716, 9001]);
    expect(row(9001).reasons[0]).toContain("func_dmg 12");
    expect(skills.at(-1)!.support).toBe("unsupported");
  });

  it("沒有門派的招只有匯入時學過才列，等級用學到的、不超過上限", () => {
    const 五虎斷魂刀 = { ...skill(508, 3, 1, [680, 0, 0, 0], ""), clan: null };
    const c = equip(空手惡人, 刀);
    const list = (ch: CharacterV1) => run(ch, monster(50, 50), { skills: [五虎斷魂刀] }).find(508);
    expect(list(c)).toBeUndefined();
    expect(list({ ...c, learnedSkills: { 508: 7 } })!.level).toBe(7);
    expect(defaultSkillLevel(五虎斷魂刀, { ...c, learnedSkills: { 508: 99 } })).toBe(20);
  });

  it("自選的別派招式會標記；已自動列出的不重複、不標記；不存在的略過", () => {
    const { skills, skill: row } = run(拳套惡人, monster(50, 50), { pickedSkills: [715, 702, 99999] });
    expect(row(715)).toMatchObject({ picked: true, wrongWeapon: "「劍法」要右手拿劍才能使用" });
    expect(skills.filter((s) => s.skill.id === 702).map((s) => s.picked)).toEqual([undefined]);
    expect(skills.some((s) => s.skill.id === 99999)).toBe(false);
  });

  it("預設等級：有轉生取最高級，沒轉生取學得到的；玩家調整的優先", () => {
    const levelOf = (level: number, rebirthPoints: number) =>
      defaultSkillLevel(千瘡百孔, character({ level, rebirthPoints }));
    expect([levelOf(120, 40), levelOf(120, 0), levelOf(90, 0)]).toEqual([20, 19, 0]);
    const novice = withPanel(character({ level: 90, rebirthPoints: 0 }), 155, 1212);
    expect(run(novice, monster(37, 29)).skill(702).reasons).toEqual(["目前等級還學不到這招"]);
    const row = run(拳套惡人, monster(86, 127), { skillLevels: { 702: 5 } }).skill(702);
    expect(row.level).toBe(5);
    expect(row.variants[0].perHit.min).toBe(physical(2712, 100, 86, 127));
  });

  it("寵物、道具招沒有學習等級，不給搜尋", () => {
    expect(isPlayerSkill(血殺屠刀)).toBe(true);
    const levels = 血殺屠刀.levels.map((l) => l && { ...l, learnLevel: -1 });
    expect(isPlayerSkill({ ...血殺屠刀, levels })).toBe(false);
  });
});

describe("命中、間隔與內勁、玄學類招式", () => {
  it("命中不夠：招式照曲線打折、用毒必中；普攻的重擊必中，沒重擊才看命中", () => {
    // 技巧 1、Lv192 的命中 245；閃躲 258 → 比例 0.949
    const target = monster(71, 94, 94, 258);
    const venom = structuredClone(千瘡百孔);
    venom.id = 1; venom.skillType = 5; venom.levels.forEach((l) => l && (l.sureHit = true));
    const result = run(空手惡人, target, { skills: [千瘡百孔, venom] });
    expect([result.skill(702).hitPct, result.skill(1).hitPct]).toEqual([48, 100]);
    expect(expectedPerCast(result.skill(1))! * 0.48).toBeCloseTo(expectedPerCast(result.skill(702))!);
    expect([result.normalCrit, result.normalHit]).toEqual([1, 77]);
    expect(expectedNormal(result)).toBeCloseTo(0.01 * result.critical!.min + 0.99 * 0.77 * result.normal!.min);
    expect(expectedNormal(result, "critical")).toBe(result.critical!.min);
    expect(run(空手惡人, monster(71, 94, 94, 300)).skill(702).hitPct).toBe(0);
  });

  it("普攻間隔照面板攻速：拿劍攻速 6 是 0.587 秒", () => {
    expect(run(劍花, monster(71, 94)).normalInterval).toBe(587);
    const fast = { ...劍花, attributes: { ...劍花.attributes, agi: 200 } };
    expect(run(fast, monster(71, 94)).normalInterval).toBeLessThan(250);
  });

  const one = (c: CharacterV1, s: DamageSkillDef, target: DamageMonster) => run(c, target, { skills: [s] }).skill(s.id);

  it("func_dmg 4：拿拂塵放詐招吃內勁與 pdamage、扣護勁", () => {
    const row = one(equip(空手惡人, 拂塵), 千瘡百孔, monster(90, 999, 126));
    expect(row.variants[0].perHit).toEqual({ min: physical(1212 + 1000, 1650, 90, 126), max: physical(1212 + 1025, 1650, 90, 126) });
  });

  it("func_dmg 10（致命刺擊）：物攻，另加 玄學 × p2，扣防禦", () => {
    const c = equip(withPanel(character({ sectId: 8, attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 60 } }), 1500, 3), 匕首);
    const row = one(c, skill(1, 10, 7, [1200, 40, 0, 0], "CLASS_SKY"), monster(90, 126, 999));
    expect(row.support).toBe("presumed"); // 匕首是推定
    expect(row.variants[0].perHit.min).toBe(physical(1500 + 860, 1200, 90, 126, 60 * 40));
  });

  it("func_dmg 17（神火、紅蓮）：內勁，另加玄學的飽和曲線 × p2，扣護勁", () => {
    const c = equip(withPanel(character({ attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 50 } }), 3, 1212), 拂塵);
    const row = one(c, skill(1, 17, 17, [900, 60, 0, 0]), monster(90, 999, 126));
    expect(row.support).toBe("presumed");
    expect(row.variants[0].perHit.min).toBe(physical(1212 + 1000, 900, 90, 126, 50 * 60, false)); // 玄學 50 → 50 階
  });

  it("func_dmg 48（雙劍連擊）：p3 段，每段內勁的 p1% + p2、不吃武器，扣防禦", () => {
    const row = one(withPanel(character(), 3, 334), skill(1, 48, 0, [420, 150, 3, 0]), monster(90, 126, 999));
    expect(row).toMatchObject({ support: "verified", hits: 3 });
    expect(row.variants[0].perHit).toEqual({ min: physical(334, 420, 90, 126, 150), max: physical(334, 420, 90, 126, 150) });
  });

  it("耗體力的招（func_dmg 18）用體力上限換算", () => {
    const s = skill(1, 18, 0, [1000, 0, 0, 0]);
    Object.assign(s.levels[20]!, { spendHp: 8, spendFlag: 1 });
    const c = character(); const hp = computePanel(c, data).stats.hp.value!;
    expect(one(c, s, monster(90, 0)).variants[0].perHit.min).toBe(physical(Math.floor(hp * 0.08), 1000, 90, 0));
  });
});

describe("武器", () => {
  it("盾不算武器；匕首照刀劍推定；弓、雙持尚未支援，不算出數字", () => {
    const target = monster(50, 50);
    expect(run(equip(花, 劍, 盾), target).weapon.support).toBe("verified");
    const dagger = run(equip(花, 匕首), target);
    expect(dagger.weapon.support).toBe("presumed");
    expect(dagger.normal!.min).toBe(physical(2332 + 860, 100, 50, 50));
    for (const c of [equip(花, 弓), equip(花, 劍, 匕首)]) {
      const result = run(c, target);
      expect(result.weapon.support).toBe("unsupported");
      expect(result.normal).toBeNull();
      expect(result.skills.every((s) => s.support === "unsupported")).toBe(true);
    }
  });

  it("武器不對的招放不出來，不算數字；只看右手", () => {
    const target = monster(86, 127);
    const blocked = run(拳套惡人, target).skill(705);
    expect(blocked).toMatchObject({ wrongWeapon: "「刀法」要右手拿刀才能使用", support: "unsupported", variants: [] });
    expect(run(equip(空手惡人, null, 刀), target).skill(705).wrongWeapon).toBeDefined();
    const blade = run(equip(空手惡人, 刀), target);
    expect(blade.skill(705).support).toBe("verified");
    expect(blade.skill(705).variants[0].perHit.min).toBe(physical(155 + 900, 3000, 86, 127, 200));
    expect(blade.skill(702).wrongWeapon).toBe("「詐招」要空手或右手拿手套或拂塵才能使用");
    expect(run(花, target).skill(709).wrongWeapon).toBeUndefined(); // 掌法空手可以
    expect(run(劍花, target).skill(709).wrongWeapon).toBe("「掌法」要空手或右手拿手套才能使用");
  });

  it("要換的武器短名稱；毒術不限武器", () => {
    expect([血殺屠刀, 蓮蒼掌, 千瘡百孔].map(requiredWeapon)).toEqual(["刀", "空手或手套", "空手或手套或拂塵"]);
    expect(requiredWeapon({ ...千瘡百孔, skillType: 5 })).toBeNull();
  });

});

describe("系列與連段", () => {
  it("同系列只留學得到的最高階，其餘收進 lower", () => {
    const skills = [
      skill(111, 4, 3, [500, 0, 0, 0], "CLASS_FLOWER"),
      skill(355, 7, 3, [300, 0, 8, 100], "CLASS_FLOWER", 111),
      skill(714, 7, 3, [430, 0, 8, 100], "CLASS_FLOWER", 355),
    ];
    const group = (skillLevels?: Record<number, number>) => {
      const { top, lower } = groupFamilies(run(劍花, monster(71, 94), { skills, skillLevels }).skills);
      return [top.map((s) => s.skill.id), lower.map((s) => s.skill.id).sort()];
    };
    expect(group()).toEqual([[714], [111, 355]]);
    expect(group({ 714: 0 })).toEqual([[355], [111, 714]]);
  });

  it("連段：期望值照機率加權、多段乘段數，普攻最好是全重擊，尚未支援的招略過", () => {
    const result = run(劍花, monster(71, 94));
    const mid = (r: { min: number; max: number }) => (r.min + r.max) / 2;
    const [zui, luo] = [result.skill(716), result.skill(714)];
    const [trig, miss] = zui.variants.map((v) => mid(v.perHit));
    expect(zui.hitPct).toBe(98);
    expect(expectedPerCast(zui)).toBeCloseTo(0.98 * (0.7 * trig + 0.3 * miss));
    expect(expectedPerCast(luo)).toBeCloseTo(0.98 * mid(luo.variants[0].perHit) * 8);

    const combo = computeCombo(result, { 716: 2, normal: 3, 709: 5 }, "normal");
    expect(combo.lines.map((l) => l.key).sort()).toEqual(["716", "normal"]);
    expect(combo.mp).toBe(90);
    expect(combo.total.min).toBe(zui.variants[1].perHit.min * 2 + result.normal!.min * 3);
    expect(combo.total.max).toBe(zui.variants[0].perHit.max * 2 + result.critical!.max * 3);
    expect(combo.rounds).toBeCloseTo(1_000_000 / combo.total.expected);
    expect(combo.remaining).toBeCloseTo(1_000_000 - combo.total.expected);
    expect(computeCombo(result, { normal: 1 }, "critical").total.expected).toBe(mid(result.critical!));
  });

  it("每秒輸出照各招間隔加總，可加延遲；沒有間隔資料的招算不出來，不當成 0 秒", () => {
    const 沒間隔 = skill(704, 4, 2, [1650, 0, 0, 0], "CLASS_BAD", undefined, 0);
    const result = run(拳套惡人, monster(86, 127), { skills: [千瘡百孔, 毒舌亂神, 沒間隔] });
    const fast = result.skill(702);
    // 間隔 + 0.2 秒，最短 0.45 秒。
    expect(castSeconds(fast, DEFAULT_TIMING)).toBe(0.45);
    expect(castSeconds(result.skill(703), DEFAULT_TIMING)).toBeCloseTo(0.6);
    expect(castSeconds(fast, { normalInterval: 700, extraDelay: 50 })).toBe(0.5);
    expect(perSecond(fast, DEFAULT_TIMING)).toBeCloseTo(expectedPerCast(fast)! / 0.45);
    expect(perSecond(result.skill(704), DEFAULT_TIMING)).toBeNull();
    expect(computeCombo(result, { 704: 1, 702: 1 }, "normal").perSecond).toBeNull();

    const combo = computeCombo(result, { 703: 5, 702: 10, normal: 2 }, "normal");
    expect(combo.seconds).toBeCloseTo(5 * 0.6 + 10 * 0.45 + 2 * (result.normalInterval / 1000));
    expect(computeCombo(result, { normal: 2 }, "normal", { normalInterval: 700, extraDelay: 0 }).seconds).toBeCloseTo(1.4);
    expect(combo.perSecond).toBeCloseTo(combo.total.expected / combo.seconds!);
    expect(combo.killSeconds).toBeCloseTo(1_000_000 / combo.perSecond!);
    expect(combo.mpPerSecond).toBeCloseTo((15 * 45) / combo.seconds!);
  });
});

describe("邊際效益", () => {
  const input = (c: CharacterV1) =>
    ({ character: c, data, panel: computePanel(c, data), monster: monster(71, 94), skills: SKILLS });
  const marginal = (c: CharacterV1, counts?: Parameters<typeof computeMarginal>[1]) =>
    Object.fromEntries(computeMarginal(input(c), counts).map((row) => [row.key, row]));

  it("拿劍外功才加普攻，拿拳套內力才加；連段是空的就沒有連段效益", () => {
    const sword = marginal(劍花);
    expect(sword.str.normal).toBeGreaterThan(0);
    expect([sword.vit.normal, sword.pow.normal]).toEqual([0, 0]);
    expect(sword.str).toMatchObject({ nextCost: 1, combo: null });
    const fist = marginal(拳套惡人, { 703: 1 });
    expect(fist.pow.normal).toBeGreaterThan(0);
    expect(fist.str.normal).toBe(0);
    expect(fist.str.combo).toBeGreaterThan(0); // 無視防禦技能吃物攻
  });

  it("連段效益是一輪期望傷害的差", () => {
    const counts = { 715: 2, normal: 4 };
    const total = (c: CharacterV1) => computeCombo(computeDamage(input(c)), counts, "normal").total.expected;
    const stronger = { ...劍花, attributes: { ...劍花.attributes, str: 劍花.attributes.str + 1 } };
    expect(marginal(劍花, counts).str.combo).toBeCloseTo(total(stronger) - total(劍花));
  });
});
