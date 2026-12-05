import { describe, it, expect } from "vitest";
import { allocText, gainText, panelChanges, sectLabel, statPreferenceFor, statSummary } from "../format";
import type { PanelSummary } from "@/lib/combat-score/ranking-shared";

const attrs = { str: 160, pow: 1, vit: 1, agi: 1, dex: 40, wis: 1 };
const panel = (p: Partial<PanelSummary>): PanelSummary => ({ atk: 1000, matk: 200, hit: 700, crit: 50, hpMax: 30000, attrs, ...p });

describe("戰鬥排行的顯示格式", () => {
  it("提升 %：一位小數，帶正負號，0 顯示 0%", () => {
    expect(gainText(0.16330)).toBe("+16.3%");
    expect(gainText(-0.039)).toBe("-3.9%");
    expect(gainText(0)).toBe("0%");
    expect(gainText(0.00004)).toBe("0%");
  });

  it("配點只列有配的（起始 1 不列），高的先", () => {
    expect(allocText(attrs)).toBe("外功 160 · 技巧 40");
  });

  it("主要屬性：流派吃的屬性排前面，0 與四捨五入成 0 的不列", () => {
    const stats = { atk: 550, matk: 550, agi: 10, hit: 120, critical: 0.3, str: 0 };
    expect(statSummary(stats).map((s) => s.label)).toEqual(["物攻", "內勁", "身法"]);
    const inner = statPreferenceFor({ alloc: { ...attrs, str: 1, pow: 160 }, weaponType: "PUNCHER" });
    expect(statSummary(stats, inner).map((s) => s.label)).toEqual(["內勁", "物攻", "身法"]);
    const bow = statPreferenceFor({ alloc: { ...attrs, str: 1, dex: 160 }, weaponType: "BOW" });
    expect(bow.slice(0, 2)).toEqual(["atk", "dex"]);
  });

  it("面板變化：只列取整後有變的", () => {
    const before = panel({});
    const after = panel({ atk: 1200.6, hit: 700.4, attrs: { ...attrs, str: 175 } });
    expect(panelChanges(before, after)).toEqual([
      { label: "物攻", before: 1000, after: 1200 },
      { label: "外功", before: 160, after: 175 },
    ]);
  });

  it("不分門派的技能流派顯示「不分門派」", () => {
    expect(sectLabel({ sect: 4096, anySect: true })).toBe("不分門派");
    expect(sectLabel({ sect: 2 })).toBe("惡人谷");
  });
});
