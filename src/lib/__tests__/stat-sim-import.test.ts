// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCompareRows } from "@/components/stat-sim/import-compare";
import { getStatSimData } from "../queries/stat-sim";
import { createDefaultCharacter, parseCharacter } from "../stat-character";
import { computePanel } from "../stat-sim";
import { assembleImport } from "../stat-sim-import";
import { decodeImport } from "../stat-sim-import-codec";
import { EQUIP_SLOTS, type GameData, type PassiveDef } from "../types/stat-sim";
import { ImportError, type ImportPayloadV1 } from "../types/stat-sim-import";

function payload(overrides: Partial<ImportPayloadV1> = {}): ImportPayloadV1 {
  return {
    v: 1, app: "proto", at: "", name: "測試", sect: 2, level: 1,
    bare: createDefaultCharacter().attributes, remainingPoints: 6,
    equipment: Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, null])) as ImportPayloadV1["equipment"],
    skills: {}, ...overrides,
  };
}
const emptyData: GameData = { itemsById: {}, enhancementsByPath: {}, passives: [], meridianIds: [] };
const passive = (id: number, clan: string | null): PassiveDef => ({
  id, name: `技能${id}`, clan, group: clan ? "sub" : "common", maxLevel: 3,
  learnLevels: [0, 1, 1, 1], iconUrl: null, cumulative: [{}, {}, {}, {}],
});
const assemble = (raw: ImportPayloadV1, data: Partial<GameData> = {}, names: string[] = []) =>
  assembleImport(raw, { ...emptyData, ...data }, { id: "test" }, names);

describe("assembleImport", () => {
  it.each([
    ["止戰詩園-Lv190", null, ["CLASS_ISLE", "CLASS_GOD"], undefined],
    // 天師技能（陣法研究等）不影響面板也要算副門派；體力差 1000 是伺服器端加成。
    ["晨曦破空-Lv192", "855.3", ["CLASS_GOD", "CLASS_MAGIC"], { hp: 1000 }],
  ])("實機樣本 %s：算出來的六圍與體力和遊戲面板相同", async (name, meridianPlan, subSects, other) => {
    const raw = await decodeImport(readFileSync(`docs/plans/stat-sim-import-samples/${name}.txt`, "utf8"));
    const data = getStatSimData();
    const { character } = assembleImport(raw, data, { id: name }, []);
    expect(character).toMatchObject({ attributes: raw.bare, rebirthPoints: 140, meridianPlan, subSects });
    expect(character.manual.other).toEqual(other);
    expect(raw.skills[4]).toBeGreaterThan(0);
    expect(character.passiveLevels).not.toHaveProperty("4"); // 入門弟子技能不帶進來
    const result = computePanel(character, data);
    const attributes = Object.fromEntries(Object.entries(result.attributes).map(([key, value]) => [key, value.value]));
    expect(attributes).toEqual(raw.panel?.attributes);
    expect(result.stats.hp.value).toBe(raw.panel?.stats?.hp);
    expect(result.issues.map((issue) => issue.code)).not.toContain("inactive-passive-clan");
  });

  it("副門派看全部學會的技能，包含不影響面板的", () => {
    const { character } = assemble(payload({ skills: { 31: 1, 32: 1, 40: 1, 41: 0 } }), {
      subSectSkills: { 31: "CLASS_MAGIC", 32: "CLASS_MAGIC", 40: "CLASS_GOD", 41: "CLASS_ISLE" },
    });
    expect(character.subSects).toEqual(["CLASS_MAGIC", "CLASS_GOD"]);
  });

  it("沒有技能對照時依被動判斷副門派，超過兩個取技能多的並提醒；被動等級夾到上限", () => {
    const { character, diagnostics } = assemble(payload({ skills: { 1: 10, 2: 1, 3: 1, 4: 1, 5: 0 } }), {
      passives: [passive(1, "CLASS_MAGIC"), passive(2, "CLASS_MAGIC"), passive(3, "CLASS_GOD"),
        passive(4, "CLASS_SHAULIN"), passive(5, "CLASS_ISLE")],
    });
    expect(character.passiveLevels).toEqual({ 1: 3, 2: 1, 3: 1, 4: 1, 5: 0 });
    expect(character.subSects).toEqual(["CLASS_MAGIC", "CLASS_GOD"]);
    expect(diagnostics.map((d) => d.code)).toEqual(["passive-clamped", "too-many-sub-sects"]);
    expect(diagnostics[0].message).toBe("被動 技能1 Lv10 超過上限，已改為 Lv3");
  });

  it("記下學過的技能等級，不含被動、經脈與 0 級", () => {
    const { character } = assemble(payload({ skills: { 13: 3, 373: 10, 508: 0, 860: 1 } }), {
      passives: [passive(13, null)], meridianIds: [860],
    });
    expect(character.learnedSkills).toEqual({ 373: 10 });
    expect(parseCharacter(character).ok).toBe(true);
    expect(assemble(payload()).character).not.toHaveProperty("learnedSkills");
  });

  it("只有體力偏高、其他數值都對得上時，差值填入「其他」；否則不填", () => {
    const { attributes, stats } = computePanel(createDefaultCharacter(), emptyData);
    const [hp, atk, str] = [stats.hp.value!, stats.atk.value!, attributes.str.value!];
    const filled = (panel?: ImportPayloadV1["panel"]) => {
      const { character, diagnostics } = assemble(payload({ panel }));
      expect(diagnostics.some((d) => d.code === "other-hp-filled")).toBe(character.manual.other !== undefined);
      return character.manual.other;
    };
    expect(filled({ attributes: { str }, stats: { hp: hp + 1000, atk } })).toEqual({ hp: 1000 });
    for (const panel of [
      { attributes: { str }, stats: { hp: hp + 1000, atk: atk + 1 } },
      { attributes: { str: str + 1 }, stats: { hp: hp + 1000, atk } },
      { attributes: { str }, stats: { hp: hp - 1, atk } },
      { attributes: { str }, stats: { hp, atk } },
      { stats: { hp: hp + 1000 } }, // 沒有其他欄位可以佐證
      undefined,
    ]) {
      expect(filled(panel), JSON.stringify(panel)).toBeUndefined();
    }
  });

  it("名稱撞名時選第一個可用名稱", () => {
    const nameWith = (...names: string[]) => {
      const { character, renamed } = assemble(payload(), {}, names);
      return [character.name, renamed];
    };
    expect(nameWith()).toEqual(["測試", false]);
    expect(nameWith("測試")).toEqual(["測試（匯入）", true]);
    expect(nameWith("測試", "測試（匯入）", "測試（匯入 2）")).toEqual(["測試（匯入 3）", true]);
  });

  it("拒絕不支援的門派，轉職前的另外說明", () => {
    expect(() => assemble(payload({ sect: 1 }))).toThrow(ImportError);
    expect(() => assemble(payload({ sect: 1 }))).toThrow("v1 尚未支援轉職前門派");
    expect(() => assemble(payload({ sect: 999 }))).toThrow("v1 尚未支援此門派：999");
  });

  it("轉生點數推不出來時填 0 並附原因；裝備拆解的警告一起帶出來", () => {
    const raw = payload({ remainingPoints: 1000 });
    raw.equipment.cap = { id: 999999, plus: 1, inlays: [0, 0, 0, 0], stats: { str: 5 } };
    const { character, diagnostics } = assemble(raw);
    expect(character.rebirthPoints).toBe(0);
    expect(character.equipment.cap?.manualBonuses).toEqual({ str: 5 });
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "rebirth-inference", message: expect.stringContaining("轉生點數總和須為") }),
      expect.objectContaining({ code: "missing-item", slot: "cap" }),
    ]);
  });
});

it("面板對照只列匯入有的欄位，有差的附原因，算不出來的留 null", () => {
  const result = computePanel(createDefaultCharacter(), emptyData);
  result.stats.atk.value = null;
  result.stats.atk.estimateReasons = ["v1 未支援遠程物攻"];
  const rows = buildCompareRows({
    attributes: { str: 11, pow: 1 }, stats: { hp: 999, atk: 100, hit: 99, weight_cap: 99999, attack_speed: 99 },
  }, result, ["BOW"]);
  expect(rows.map((row) => row.key)).toEqual(["str", "pow", "hp", "atk", "hit", "attack_speed", "weight_cap"]);
  const [str, pow, hp, atk, hit, speed, weight] = rows;
  expect(str).toMatchObject({ label: "外功", group: "六圍", reason: "可能有屬性丹藥" });
  expect([pow.reason, hit.reason]).toEqual([undefined, undefined]);
  expect(hp.reason).toContain("伺服器端角色加成");
  expect(atk).toMatchObject({ sim: null, reason: expect.stringContaining("遠程物攻公式未定") });
  expect(speed.reason).toContain("增益");
  expect(weight.reason).toContain("已知誤差");
  expect(buildCompareRows({}, result)).toEqual([]);
});
