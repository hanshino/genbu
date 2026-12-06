import { describe, it, expect, beforeAll, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { RankingTable, type RankingRow } from "../ranking-table";
import type { RankingItem } from "@/lib/ranking-payload";
import { RANKING_ITEM_COLUMNS } from "@/lib/ranking-payload";
import type { Item } from "@/lib/types/item";

beforeAll(() => {
  // jsdom 沒有 matchMedia / scrollIntoView
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView ??= function () {};
});

function row(id: number, score: number): RankingRow {
  const base = Object.fromEntries(RANKING_ITEM_COLUMNS.map((c) => [c, 0])) as unknown as RankingItem;
  const item = { ...base, id, name: `裝備${id}`, type: "HORSE", equip_slot: null, level: 60 };
  return {
    scored: { item: item as unknown as Item, score, contributions: [] } as unknown as RankingRow["scored"],
    presetScores: {},
    presetPercentiles: {},
    alignedPresets: [],
    primaryStrengths: {},
  };
}

describe("RankingTable 展開說明", () => {
  function scored(id: number, stats: Record<string, number>, expected: Record<string, number> = {}): RankingRow {
    const r = row(id, 0);
    Object.assign(r.scored.item, stats);
    const weights = { str: 11, atk: 1, dex: 3 };
    const score = Object.entries(weights).reduce((s, [k, w]) => s + ((stats[k] ?? 0) + (expected[k] ?? 0)) * w, 0);
    r.scored = { ...r.scored, score, expectedRandom: expected } as RankingRow["scored"];
    return r;
  }

  it("拆出 屬性 × 權重，合計等於分數；隨機屬性用期望值", () => {
    const rows = [scored(1, { str: 15, atk: 350 }, { dex: 2.5 })];
    render(<RankingTable rows={rows} activePresetId={null} weights={{ str: 11, atk: 1, dex: 3 }} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "裝備1：分數怎麼來的" }));
    const panel = document.getElementById("score-1")!;
    expect(within(panel).getByText("外功")).toBeTruthy();
    expect(within(panel).getByText("165")).toBeTruthy(); // 15 × 11
    expect(within(panel).getByText("7.5")).toBeTruthy(); // 2.5 × 3
    expect(within(panel).getByText("523")).toBeTruthy(); // 165 + 350 + 7.5，四捨五入
  });

  it("展開列的 colSpan 等於欄數，窄螢幕藏的欄不用 display:none（手機展開時名稱欄被擠掉的回歸）", () => {
    render(<RankingTable rows={[scored(1, { str: 15 })]} activePresetId={null} weights={{ str: 11 }} iconMap={new Map()} />);
    fireEvent.click(screen.getByRole("button", { name: "裝備1：分數怎麼來的" }));
    const heads = document.querySelectorAll("thead th");
    for (const th of heads) expect(th.className.split(/\s+/)).not.toContain("hidden");
    const cell = document.getElementById("score-1")!.querySelector("td")!;
    expect(cell.colSpan).toBe(heads.length);
  });
});

describe("RankingTable 標記列", () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(i + 1, 100 - i));

  it("標記的裝備排在前 limit 名之外時，接在最後並顯示實際名次", () => {
    render(<RankingTable rows={rows} activePresetId={null} highlightId={35} iconMap={new Map()} />);
    const marked = screen.getByRole("row", { current: true });
    expect(within(marked).getByText("裝備35")).toBeTruthy();
    expect(within(marked).getByText("35")).toBeTruthy();
    // 30 名 + 標記那一列 + 表頭
    expect(screen.getAllByRole("row")).toHaveLength(32);
  });

  it("標記的裝備在前 limit 名內時不重複加列", () => {
    render(<RankingTable rows={rows} activePresetId={null} highlightId={3} iconMap={new Map()} />);
    expect(screen.getAllByRole("row")).toHaveLength(31);
    expect(within(screen.getByRole("row", { current: true })).getByText("裝備3")).toBeTruthy();
  });
});

describe("RankingTable 以這件為基準", () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(i + 1, 100 - i));
  const rowOf = (name: string) => screen.getAllByRole("row").find((x) => x.querySelector("a")?.textContent === name)!;

  it("沒基準時照舊顯示分數；設了基準欄名改成「比 那件」、分數改成差幾分", () => {
    const { rerender } = render(<RankingTable rows={rows} activePresetId={null} iconMap={new Map()} />);
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toContain("分數");
    rerender(<RankingTable rows={rows} activePresetId={null} baseId={3} onBaseChange={() => {}} iconMap={new Map()} />);
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toContain("比 裝備3");
    expect(within(rowOf("裝備3")).getByText("基準")).toBeTruthy();
    expect(within(rowOf("裝備1")).getByText("+2")).toBeTruthy(); // 100 − 98
    expect(within(rowOf("裝備5")).getByText("-2")).toBeTruthy(); // 96 − 98
  });

  it("圖釘換基準、再按基準那件取消；基準在 limit 名外也列出來", () => {
    const on = vi.fn();
    render(<RankingTable rows={rows} activePresetId={null} baseId={35} onBaseChange={on} iconMap={new Map()} />);
    expect(within(rowOf("裝備35")).getByText("基準")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "以裝備2為基準" }));
    expect(on).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "裝備35是目前的基準，按一下回到預設" }));
    expect(on).toHaveBeenLastCalledWith(null);
  });
});
