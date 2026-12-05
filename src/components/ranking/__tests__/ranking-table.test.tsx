import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
