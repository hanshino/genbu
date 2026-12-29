import { it, expect } from "vitest";
import {
  allocText,
  gainText,
  panelChanges,
  sectLabel,
  statPreferenceFor,
  statSummary,
} from "../format";

const attrs = { str: 160, pow: 1, vit: 1, agi: 1, dex: 40, wis: 1 };

it("提升 % 一位小數帶正負號、趨近 0 顯示 0%；配點只列有配的；不分門派另外標", () => {
  expect([0.1633, -0.039, 0.00004].map(gainText)).toEqual(["+16.3%", "-3.9%", "0%"]);
  expect(allocText(attrs)).toBe("外功 160 · 技巧 40");
  expect(sectLabel({ sect: 4096, anySect: true })).toBe("不分門派");
  expect(sectLabel({ sect: 2 })).toBe("惡人谷");
});

it("主要屬性：流派吃的屬性排前面，0 與四捨五入成 0 的不列", () => {
  const stats = { atk: 550, matk: 550, agi: 10, hit: 120, critical: 0.3, str: 0 };
  const labels = (...prefer: string[][]) =>
    statSummary(stats, ...(prefer as [])).map((s) => s.label);
  expect(labels()).toEqual(["物攻", "內勁", "身法"]);
  const skills = { clans: [], skillTypes: [], funcDmgs: [] };
  const inner = { alloc: { ...attrs, str: 1, pow: 160 }, weaponType: "PUNCHER", skills };
  expect(labels(statPreferenceFor(inner))).toEqual(["內勁", "物攻", "身法"]);
  const bow = statPreferenceFor({ alloc: { ...attrs, str: 1, dex: 160 }, weaponType: "BOW", skills });
  expect(bow.slice(0, 2)).toEqual(["atk", "dex"]);
  // 普攻流（沒有主力招）吃重擊
  expect(statPreferenceFor({ ...inner, skills: null })[0]).toBe("critical");
});

it("面板變化只列取整後有變的", () => {
  const before = { atk: 1000, matk: 200, hit: 700, crit: 50, hpMax: 30000, attrs };
  const after = { ...before, atk: 1200.6, hit: 700.4, attrs: { ...attrs, str: 175 } };
  expect(panelChanges(before, after)).toEqual([
    { label: "物攻", before: 1000, after: 1200 },
    { label: "外功", before: 160, after: 175 },
  ]);
});
