import { describe, it, expect, beforeAll } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CombatTable } from "../combat/combat-table";
import { BUILDS } from "@/lib/combat-score/builds";
import type { CombatEntry, CombatRanking, PanelSummary } from "@/lib/combat-score/ranking-shared";

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function () {};
  Element.prototype.animate ??= function () {
    return {} as Animation;
  };
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const panel = (atk: number): PanelSummary => ({ atk, matk: 0, hit: 500, crit: 0, hpMax: 1000, attrs: {} as PanelSummary["attrs"] });
const entry = (id: number, name: string, gain: number, damage: number): CombatEntry => ({
  id,
  name,
  level: 100,
  gain,
  damage,
  skill: "霸修羅刀",
  panel: panel(1000 + id),
  stats: { atk: id },
});

const ranking: CombatRanking = {
  buildId: "bad-blade",
  level: 200,
  slotKey: "horse",
  target: { minLevel: 191, maxLevel: 200, extraDef: 0, magicDef: 0, baseDodge: 0 },
  reference: {
    skill: "霸修羅刀",
    damage: 10000,
    panel: panel(1002),
    hitNeed: 400,
    gear: [{ slot: "horse", label: "座騎", id: 2, name: "參考馬", level: 100, lowImpact: false }],
  },
  referenceItemId: 2,
  empty: { damage: 9000, panel: panel(900) },
  entries: [entry(1, "好馬", 0.12, 10200), entry(2, "參考馬", 0.1, 10000), entry(3, "差馬", 0.05, 9500)],
};
const build = BUILDS.find((b) => b.id === "bad-blade")!;

describe("CombatTable", () => {
  it("只有「比建議配置」一欄分數，建議配置那件標基準", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    const heads = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads).toContain("比建議配置");
    expect(heads).not.toContain("比空著");
    const refRow = screen.getAllByRole("row").find((r) => r.textContent?.includes("參考馬"))!;
    expect(within(refRow).getByText("基準")).toBeTruthy();
    expect(screen.getByText("+2.0%")).toBeTruthy(); // 好馬 0.12 − 0.10
  });

  it("展開說明跟建議配置那件比，colSpan 等於欄數、窄螢幕藏的欄不用 display:none（手機展開時名稱欄被擠掉的回歸）", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "好馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-1")!;
    expect(within(panelRow).getByText("參考馬 → 好馬")).toBeTruthy();
    expect(panelRow.textContent).toContain("10,000 → 10,200");
    const heads = document.querySelectorAll("thead th");
    for (const th of heads) expect(th.className.split(/\s+/)).not.toContain("hidden");
    expect(panelRow.querySelector("td")!.colSpan).toBe(heads.length);
  });

  it("建議配置那件自己展開時，改成跟空著比", () => {
    render(<CombatTable ranking={ranking} rows={ranking.entries} build={build} highlightId={null} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "參考馬：為什麼是這個分數" }));
    const panelRow = document.getElementById("why-2")!;
    expect(within(panelRow).getByText("座騎空著 → 參考馬")).toBeTruthy();
    expect(panelRow.textContent).toContain("9,000 → 10,000");
  });
});
