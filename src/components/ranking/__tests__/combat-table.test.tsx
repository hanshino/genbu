import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import "./jsdom-shims";
import { CombatTable } from "../combat/combat-table";
import { BUILDS } from "@/lib/combat-score/builds";
import type { CombatEntry, CombatRanking, PanelSummary } from "@/lib/combat-score/ranking-shared";

const panel = (hit: number): PanelSummary => ({
  atk: 1000,
  matk: 0,
  hit,
  crit: 0,
  hpMax: 1000,
  attrs: {} as PanelSummary["attrs"],
});
const entry = (id: number, name: string, gain: number, damage: number, hit: number) => ({
  id,
  name,
  level: 100,
  gain,
  damage,
  skill: "霸修羅刀",
  panel: panel(hit),
  stats: { atk: id, hit: id === 3 ? 20 : 0 },
});
const entries: CombatEntry[] = [
  entry(1, "好馬", 0.12, 10200, 610),
  entry(2, "參考馬", 0.1, 10000, 500),
  entry(3, "差馬", 0.05, 9500, 450),
];
const ranking: CombatRanking = {
  buildId: "bad-blade",
  level: 200,
  slotKey: "horse",
  target: { minLevel: 191, maxLevel: 200, extraDef: 0, magicDef: 0, baseDodge: 0 },
  reference: {
    skill: "霸修羅刀",
    shadow: null,
    alloc: { str: 160, pow: 1, vit: 1, agi: 1, dex: 40, wis: 1 },
    damage: 10000,
    panel: panel(500),
    hitNeed: 400,
    gear: [{ slot: "horse", label: "座騎", id: 2, name: "參考馬", level: 100, lowImpact: false }],
  },
  referenceItemId: 2,
  empty: { damage: 9000, panel: panel(400) },
  entries,
};
const props: ComponentProps<typeof CombatTable> = {
  ranking,
  rows: entries,
  build: BUILDS.find((b) => b.id === "bad-blade")!,
  highlightId: null,
  iconMap: new Map(),
};

const heads = () => [...document.querySelectorAll("thead th")];
const headTexts = () => heads().map((th) => th.textContent);
const rowOf = (id: number) =>
  document.querySelector<HTMLElement>(`tr[data-flip-id="${id}"]`)!;
const pin = (name: string) => screen.getByRole("button", { name });
function expand(id: number, name: string) {
  fireEvent.click(screen.getByRole("button", { name: `${name}：為什麼是這個分數` }));
  return document.getElementById(`why-${id}`)!;
}

describe("CombatTable", () => {
  it("取得標籤在名稱旁，展開列有「哪裡拿」；篩選時名次照全部裝備排", () => {
    const sale = { kind: "sale" as const, label: "測試禮盒", href: "/items/34401", prob: 0.005 };
    const obtain = { ...props, obtainMap: new Map([[3, [sale]]]) };
    const { rerender } = render(<CombatTable {...obtain} topUpIds={new Set([1])} />);
    expect(rowOf(3)).toHaveTextContent("商城0.5%");
    expect(rowOf(2)).not.toHaveTextContent("商城");
    expect(rowOf(1)).toHaveTextContent("儲值活動");
    const link = within(expand(3, "差馬")).getByRole("link", { name: "測試禮盒" });
    expect(link).toHaveAttribute("href", "/items/34401");
    rerender(<CombatTable {...obtain} obtainFilter="sale" />);
    expect(rowOf(1)).toBeNull();
    expect(rowOf(3)).toHaveTextContent(/^3差馬/);
  });

  it("預設跟建議配置比：基準列的圖釘不能按，它自己展開時改跟空著比", () => {
    const onBaseChange = vi.fn();
    render(<CombatTable {...props} onBaseChange={onBaseChange} />);
    expect(headTexts()).toContain("比建議配置");
    expect(within(rowOf(2)).getByText("基準")).toBeInTheDocument();
    expect(rowOf(1)).toHaveTextContent("+2.0%"); // 0.12 − 0.10
    fireEvent.click(pin("參考馬是目前的基準"));
    expect(onBaseChange).not.toHaveBeenCalled();
    expect(expand(2, "參考馬")).toHaveTextContent("座騎空著 → 參考馬");
    expect(document.getElementById("why-2")).toHaveTextContent("9,000 → 10,000");
  });

  it("展開列 colSpan 等於欄數、窄螢幕藏的欄不用 display:none（手機展開時名稱欄被擠掉的回歸）", () => {
    render(<CombatTable {...props} />);
    const why = expand(1, "好馬");
    expect(why).toHaveTextContent("參考馬 → 好馬");
    for (const th of heads()) expect(th).not.toHaveClass("hidden");
    expect(why.querySelector("td")!.colSpan).toBe(heads().length);
  });

  it("換基準：欄名、% 與說明都跟那件比；圖釘換別件，按建議配置或目前基準等於還原", () => {
    const onBaseChange = vi.fn();
    render(<CombatTable {...props} baseId={1} onBaseChange={onBaseChange} />);
    expect(headTexts()).toContain("比 好馬");
    expect(rowOf(2)).toHaveTextContent("-2.0%"); // (10000 − 10200) / 10200
    expect(rowOf(2)).toHaveTextContent("建議配置");
    fireEvent.click(pin("以差馬為基準"));
    fireEvent.click(pin("以參考馬為基準"));
    fireEvent.click(pin("好馬是目前的基準，按一下回到預設"));
    expect(onBaseChange.mock.calls).toEqual([[3], [null], [null]]);

    const why = expand(3, "差馬");
    expect(why).toHaveTextContent("10,200 → 9,500");
    expect(why).toHaveTextContent("用好馬時命中 610");
    fireEvent.click(within(why).getByText("以這件為基準")); // 手機用
    expect(onBaseChange).toHaveBeenLastCalledWith(3);
  });

  it("基準那件不在前 limit 名也列出來", () => {
    render(<CombatTable {...props} baseId={3} limit={1} />);
    expect(within(rowOf(3)).getByText("基準")).toBeInTheDocument();
  });
});
