import { describe, expect, it } from "vitest";
import { getTrainingSpots } from "../monster-spawns";
import { classifyTrainingStage } from "../training-classify";
import { getTrainingDropData } from "../training-drops";
import { getDropsForMonster } from "../monsters";
import { getSkillHitInfoBatch } from "../magic";
import { SKILL_PICKS } from "@/lib/constants/skill-picks";
import {
  aggregateSpotDrops,
  dropCategory,
  mergeTrainingVariants,
  sortTrainingSpots,
  spotHit,
} from "@/lib/training-spots";
import type { StageKind } from "@/lib/types/stage";

const lv80 = getTrainingSpots(80);
const spotAt = (stageId: number) => lv80.find((s) => s.stageId === stageId)!;
const mergedAt = (level: number) =>
  mergeTrainingVariants(getTrainingSpots(level).map((s) => ({ ...s, category: classifyTrainingStage(s) })));

describe("classifyTrainingStage", () => {
  it.each([
    [3, "崑崙草原", "field"],
    [322, "少陰八卦陣", "npc-only"], // 只能靠 NPC 傳送
    [79, "成都寵物練功場", "pet"],
    [311, "劇情用地圖", "story"], // 有走路傳送接進去，靠名稱規則排除
    [801, "名劍塔", "excluded"], // 手動覆寫
    [112, "雷島˙南月岸", "field"], // 手動覆寫
    [1701, "月迷境", "se", "sestage"],
  ] as [number, string, string, StageKind?][])("%i %s → %s", (stageId, stageName, category, stageKind = "stage") => {
    expect(classifyTrainingStage({ stageKind, stageId, stageName })).toBe(category);
  });
});

describe("菁英判斷", () => {
  it("只因菁英入選的地圖才是 onlyElite；刷怪點少不等於菁英", () => {
    const peak = spotAt(43); // 玄冰頂
    expect(peak.onlyElite).toBe(true);
    expect(peak.suitableMonsters.every((m) => m.elite)).toBe(true);
    const abyss = spotAt(208); // 極之淵：影修羅是菁英，但還有一般怪
    expect(abyss.onlyElite).toBe(false);
    expect(abyss.suitableMonsters.find((m) => m.npcId === 5970)?.elite).toBe(true);
    const garden = spotAt(306); // 秘密花園的拳擊袋鼠只是刷怪點少
    expect(garden.suitableMonsters.find((m) => m.npcId === 8096)?.elite).toBe(false);
    // 等級範圍外的菁英另列；鍊錘兇后 8113 要觸發才出現，不算。
    expect(garden.otherElites.map((m) => m.npcId)).toEqual([8112]);
  });
});

describe("分流合併", () => {
  it("怪物相同的分流合成一張，主卡是本體；同名但怪物不同的不合併", () => {
    const merged = mergedAt(30);
    const card = merged.find((s) => s.stageId === 247)!; // 冰霜雲徑
    expect(card.variants.map((v) => v.stageId).sort()).toEqual([298, 299]);
    expect(merged.some((s) => s.stageId === 298 || s.stageId === 299)).toBe(false);
    expect(merged.filter((s) => s.stageName === "極惡崖")).toHaveLength(2);
  });
});

describe("掉落與命中", () => {
  it("掉率分母含空槽，與怪物頁掉落表一致", () => {
    const table = getDropsForMonster(8101); // 花豹
    const rates = new Map<number, number>();
    for (const d of table.drops) if (d.rate > 0) rates.set(d.itemId, (rates.get(d.itemId) ?? 0) + d.rate);
    const mine = getTrainingDropData([8101]).byNpc.get(8101)!;
    expect(mine).toHaveLength(rates.size);
    for (const x of mine) {
      expect(x.percent).toBeCloseTo((rates.get(x.itemId)! / table.totalWeight) * 100, 10);
    }
  });

  it("同一物品取掉率最高的怪，依掉率、編號排序", () => {
    const [a, b] = spotAt(306).suitableMonsters;
    const byNpc = new Map([
      [a.npcId, [{ itemId: 1, percent: 2 }, { itemId: 2, percent: 1 }]],
      [b.npcId, [{ itemId: 2, percent: 5 }, { itemId: 1, percent: 1 }, { itemId: 0, percent: 2 }]],
    ]);
    // 物品 1 查不到資料時用編號當名稱
    const items = new Map([[2, { name: "刀", type: "BLADE", level: 10, icon: null }]]);
    expect(aggregateSpotDrops([a, b], { byNpc, items })).toMatchObject([
      { itemId: 2, percent: 5, sourceName: b.name, name: "刀", category: "equip" },
      { itemId: 0, percent: 2 },
      { itemId: 1, percent: 2, sourceName: a.name, name: "物品 #1" },
    ]);
  });

  it("dropCategory 分組", () => {
    expect(dropCategory("SWORD", 0.02)).toBe("equip");
    expect(dropCategory("ITEM_PET", 0.25)).toBe("pet");
    expect(dropCategory("SCARCE_ITEM", 0.1)).toBe("stone");
    expect(dropCategory("POTION", 8)).toBe("potion");
    expect(dropCategory("NORMAL_ITEM", 20)).toBe("material");
    expect(dropCategory("NORMAL_ITEM", 0.25)).toBe("rare");
  });

  it("需撐命中只看一般怪，菁英另列", () => {
    const hit = spotHit(spotAt(208), getSkillHitInfoBatch(SKILL_PICKS["刀法"]));
    expect(hit.main!.monster.elite).toBe(false);
    expect(hit.elites.map((r) => r.monster.npcId)).toEqual([5970]);
    // 刀法 p1 80–100：最好中的招需 = 閃躲，最難中的需 = ceil(閃躲 × 100 / 80)
    expect(hit.main!.min).toBe(hit.main!.dodge);
    expect(hit.main!.max).toBe(Math.ceil((hit.main!.dodge * 100) / 80));
  });

  it("只有菁英符合的地圖排最後", () => {
    const sorted = sortTrainingSpots(mergedAt(80), "spawns", { level: 80, hitMin: () => null, equipCount: () => 0 });
    const firstElite = sorted.findIndex((s) => s.onlyElite);
    expect(firstElite).toBeGreaterThan(0);
    expect(sorted.slice(firstElite).every((s) => s.onlyElite)).toBe(true);
  });
});
