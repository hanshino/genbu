import { describe, expect, it, vi } from "vitest";
import {
  createDefaultCharacter,
  duplicateCharacter,
  parseCharacter,
  parseCharacterStore,
} from "../stat-character";
import { EQUIP_SLOTS, type CharacterStore, type CharacterV1 } from "../types/stat-sim";

function store(character = createDefaultCharacter()): CharacterStore {
  return { version: 1, activeCharacterId: character.id, characters: [character] };
}
const corrupt = { ok: false, reason: "corrupt" };

/** 每種欄位都有值的角色。 */
function populated(): CharacterV1 {
  return {
    ...createDefaultCharacter("本尊", 4096),
    level: 198,
    rebirthPoints: 140,
    rebirthLevels: [100, 110, 130, 140],
    subSects: ["CLASS_GOD", "CLASS_SHAULIN"],
    equipment: {
      ...createDefaultCharacter().equipment,
      right: {
        itemId: 100, enhancementLevel: 30, manualBonuses: { atk: -1.5 },
        randomRolls: [{ attribute: "命中", value: 85 }],
        sockets: [null, { recipeId: 10742, stat: "atk", value: 10 }],
      },
    },
    manual: { hero: { hp: 12.5 }, formation: { def: -3 }, other: { hp: 1000 } },
    passiveLevels: { 13: 0, 1151: 10 },
    meridianPlan: "1.2.3",
  };
}

describe("建立與複製", () => {
  it("預設是 1 級、全部裝備欄為空，每次 id 不同", () => {
    const character = createDefaultCharacter();
    expect(character).toMatchObject({ name: "新角色", sectId: 2, level: 1, rebirthPoints: 0 });
    expect(Object.keys(character.equipment)).toEqual(EQUIP_SLOTS);
    expect(Object.values(character.equipment).every((item) => item === null)).toBe(true);
    expect(createDefaultCharacter().id).not.toBe(character.id);
  });

  it("沒有 randomUUID 的環境也有不重複的 id", () => {
    vi.stubGlobal("crypto", {});
    try {
      const first = createDefaultCharacter();
      expect(first.id).toBeTruthy();
      expect(createDefaultCharacter().id).not.toBe(first.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("複製出來的角色改任何一層都不影響本尊", () => {
    const original = populated();
    const before = structuredClone(original);
    const copy = duplicateCharacter(original);
    expect(copy).toEqual({ ...original, id: copy.id, name: "本尊（副本）" });
    expect(copy.id).not.toBe(original.id);
    copy.attributes.str = 20;
    copy.equipment.right!.manualBonuses.atk = 99;
    copy.equipment.right!.randomRolls![0].value = 50;
    copy.equipment.right!.sockets![1]!.value = 20;
    copy.passiveLevels[1151] = 1;
    copy.rebirthLevels![0] = 140;
    copy.subSects.pop();
    copy.manual.hero.hp = 100;
    expect(original).toEqual(before);
  });
});

describe("讀取存檔", () => {
  it("完整資料、只有必填欄位的舊存檔、空清單與多角色都原樣讀回", () => {
    const old = createDefaultCharacter();
    old.equipment.cap = { itemId: 1, enhancementLevel: 0, manualBonuses: { str: 2 } };
    const many = { ...store(), characters: [populated(), old] };
    many.activeCharacterId = old.id;
    for (const saved of [store(old), many, { version: 1, activeCharacterId: null, characters: [] }]) {
      expect(parseCharacterStore(JSON.parse(JSON.stringify(saved)))).toEqual({ ok: true, store: saved });
    }
  });

  it("支援的門派與轉生點數範圍", () => {
    for (const sectId of [2, 4, 8, 512, 2048, 4096, 8192]) {
      expect(parseCharacter({ ...createDefaultCharacter(), sectId }).ok, `門派 ${sectId}`).toBe(true);
    }
    for (const rebirthPoints of [0, 140]) {
      expect(parseCharacter({ ...createDefaultCharacter(), rebirthPoints }).ok).toBe(true);
    }
  });

  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  const attributes = createDefaultCharacter().attributes;
  const equipment = createDefaultCharacter().equipment;
  const worn = (bad: object) => ({
    equipment: { ...equipment, right: { itemId: 1, enhancementLevel: 0, manualBonuses: {}, ...bad } },
  });
  /** 每一組是同一個欄位的各種壞值。 */
  const invalid: [string, object[]][] = [
    ["version", [undefined, 0, "1"].map((version) => ({ version }))],
    ["id 與名稱", [{ id: "" }, { name: 1 }]],
    ["門派", [16, "2"].map((sectId) => ({ sectId }))],
    ["等級", [0, 1.5, Infinity, unsafe].map((level) => ({ level }))],
    ["六圍", [
      ...[0, 1.5, NaN, unsafe].map((str) => ({ attributes: { ...attributes, str } })),
      { attributes: { str: 1 } }, { attributes: { ...attributes, luck: 1 } },
    ]],
    ["轉生點數", [-1, 141, 10.5].map((rebirthPoints) => ({ rebirthPoints }))],
    ["轉生等級", [{}, new Array(1), [99], [141], [100.5], [100, 100, 100, 100, 100]]
      .map((rebirthLevels) => ({ rebirthLevels }))],
    ["副門派", [
      null, new Array(1), ["CLASS_BAD"], ["CLASS_GOD", "CLASS_GOD"], ["CLASS_GOD", "CLASS_ISLE", "CLASS_MAGIC"],
    ].map((subSects) => ({ subSects }))],
    ["裝備欄", [[], { cap: null }, { ...equipment, extra: null }].map((value) => ({ equipment: value }))],
    ["裝備", [
      { itemId: 0 }, ...[-1, 31, 0.5, Infinity].map((enhancementLevel) => ({ enhancementLevel })),
      { manualBonuses: { luck: 1 } }, { manualBonuses: { atk: Infinity } },
    ].map(worn)],
    ["隨機素質", [
      null, {}, new Array(1), [null], [{ attribute: "", value: 1 }], [{ attribute: 1, value: 1 }],
      ...[undefined, "1", NaN, 1.5].map((value) => [{ attribute: "命中", value }]),
    ].map((randomRolls) => worn({ randomRolls }))],
    ["插槽", [
      null, {}, new Array(1), [undefined],
      [{ recipeId: 0, stat: "hp", value: 1 }], [{ recipeId: 1, stat: "extra", value: 1 }],
      ...[undefined, "1", NaN, 1.5].map((value) => [{ recipeId: 1, stat: "hp", value }]),
    ].map((sockets) => worn({ sockets }))],
    ["被動", [[], { nope: 1 }, { 13: -1 }, { 13: 1.5 }, { 13: unsafe }].map((passiveLevels) => ({ passiveLevels }))],
    ["經脈", [{ meridianPlan: 3 }]],
    ["手動加值", [
      undefined, { hero: {} }, { hero: { luck: 1 }, formation: {} }, { hero: { atk: "1" }, formation: {} },
      { hero: {}, formation: { hp: NaN } }, { hero: {}, formation: {}, other: null },
    ].map((manual) => ({ manual }))],
  ];

  it.each(invalid)("%s 損壞就整隻拒絕，不修補", (_field, cases) => {
    for (const bad of cases) {
      const raw = { ...createDefaultCharacter(), ...bad };
      const before = structuredClone(raw);
      expect(parseCharacter(raw), JSON.stringify(bad)).toEqual(corrupt);
      expect(raw).toEqual(before);
    }
  });

  it("不是物件、清單結構錯誤、id 重複或目前角色不存在都算損壞", () => {
    for (const raw of [null, [], new Date()]) expect(parseCharacter(raw)).toEqual(corrupt);
    const saved = store();
    for (const raw of [
      null,
      {},
      { ...saved, version: "1" },
      { ...saved, characters: {} },
      { ...saved, characters: [null] },
      { ...saved, characters: [saved.characters[0], saved.characters[0]] },
      { ...saved, activeCharacterId: "missing" },
      { ...saved, activeCharacterId: null },
      { version: 1, activeCharacterId: "missing", characters: [] },
    ]) {
      expect(parseCharacterStore(raw)).toEqual(corrupt);
    }
  });

  it("較新的版本另外回報，清單與單一角色都是", () => {
    const newer = { ok: false, reason: "unknown-version" };
    const saved = store();
    expect(parseCharacter({ ...createDefaultCharacter(), version: 2 })).toEqual(newer);
    expect(parseCharacterStore({ version: 2 })).toEqual(newer);
    expect(parseCharacterStore({ ...saved, characters: [{ ...saved.characters[0], version: 2 }] })).toEqual(newer);
  });
});
