import { describe, it, expect } from "vitest";
import type { Item, ItemRand } from "@/lib/types/item";
import { labelToKey } from "../attribute-alias";
import { chipPresets, getPresetById, getPresetByLabel, presets, PRESET_PRIMARY_STATS } from "../presets";
import { expectedRandom } from "../random-expected";
import { scoreItem } from "../score";

const rand = (attribute: string, min: number, max: number, rate: number): ItemRand => ({ id: "1", attribute, min, max, rate });
/** 規格 §3.2 的例子（道具 22074）：E = 4 × 0.97 + 6 × 0.03 = 4.06。 */
const SPEC_RAND = [rand("外功", 3, 5, 970000), rand("外功", 6, 6, 30000)];

it("隨機屬性的中文名稱都對得到欄位，不認得的回 null", () => {
  const labels = ["內力", "內勁", "外功", "技巧", "根骨", "物攻", "玄學", "真氣", "護勁", "身法", "重擊", "防禦", "體力"];
  const keys = ["pow", "matk", "str", "dex", "vit", "atk", "wis", "mp", "mdef", "agi", "critical", "def", "hp"];
  expect(labels.map(labelToKey)).toEqual(keys);
  expect(labelToKey("中二屬性")).toBeNull();
});

describe("expectedRandom", () => {
  it("依機率加權平均，多種屬性分開算，不認得的屬性略過", () => {
    expect(expectedRandom(SPEC_RAND).str).toBeCloseTo(4.06, 4);
    const mixed = expectedRandom([rand("外功", 2, 4, 500000), rand("技巧", 1, 3, 250000), rand("虛構", 1, 3, 250000)]);
    expect(mixed).toEqual({ str: 1.5, dex: 0.5 });
  });

  it("沒有隨機列、或機率總和是 0，都是空的", () => {
    expect(expectedRandom([])).toEqual({});
    expect(expectedRandom([rand("外功", 1, 5, 0)])).toEqual({});
  });
});

describe("scoreItem", () => {
  const item = { str: 10, dex: 5, weight: 50 } as Item;

  it("固定屬性與隨機期望值各乘上權重加總", () => {
    const scored = scoreItem(item, SPEC_RAND, { str: 11, dex: 3 });
    expect(scored.baseScore).toBe(10 * 11 + 5 * 3);
    expect(scored.expectedRandom.str).toBeCloseTo(4.06, 4);
    expect(scored.score).toBeCloseTo(125 + 4.06 * 11, 2);
  });

  it("負權重會扣分，道具沒有的欄位與空權重不計分", () => {
    expect(scoreItem(item, [], { str: 1, weight: -0.5, not_a_real_key: 99 }).score).toBe(-15);
    expect(scoreItem(item, [], {}).score).toBe(0);
  });
});

describe("配方", () => {
  // 權重取自 ../tthol-line-bot/src/configs/weighted.config.js，兩邊要一致。
  // 手甲不在內：genbu 依玩家訪談另外調過。血量、閃躲是使用者確認的 genbu 配方（2026-12-05）。
  it.each<[string, Record<string, number>]>([
    ["純玄系列", { wis: 7, dex: 3, hit: 1, def: 0.5, mdef: 0.25 }],
    ["純外系列", { str: 11, atk: 1, dex: 3, hit: 1, def: 0.5, mdef: 0.5 }],
    ["純內系列", { pow: 9, matk: 1, dex: 3, hit: 1, def: 0.5, mdef: 0.5 }],
    ["玄內系列", { wis: 7, pow: 5, matk: 1, dex: 3, hit: 1, def: 0.5, mdef: 0.25 }],
    ["玄外系列", { wis: 7, str: 5, atk: 1, dex: 3, hit: 1, def: 0.5, mdef: 0.5 }],
    ["爆刀", { agi: 7, str: 7, critical: 5, def: 0.75, mdef: 0.75 }],
    ["血量", { hp: 0.07, mp: 0.02, vit: 7, def: 0.5, mdef: 0.5 }],
    ["閃躲", { dodge: 1, agi: 3 }],
  ])("%s 的權重", (label, weights) => {
    expect(getPresetByLabel(label)?.weights).toEqual(weights);
  });

  it("特色屬性由權重推，血量與閃躲用明寫的，而且不參與流派標籤", () => {
    const primary = ["pure-str", "gauntlet", "tank", "evasion"].map((id) => PRESET_PRIMARY_STATS.get(id));
    expect(primary).toEqual([["str"], ["atk", "dex"], ["hp"], ["dodge"]]);
    expect(presets.filter((p) => !chipPresets.includes(p)).map((p) => p.id)).toEqual(["tank", "evasion"]);
  });

  it("查不到回 null", () => {
    expect([getPresetById("nope"), getPresetByLabel("nope")]).toEqual([null, null]);
  });
});
