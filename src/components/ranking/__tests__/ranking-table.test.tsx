import { it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import "./jsdom-shims";
import { RankingTable, type RankingRow } from "../ranking-table";
import { RANKING_ITEM_COLUMNS } from "@/lib/ranking-payload";

function row(id: number, score: number, stats = {}, expectedRandom = {}): RankingRow {
  const base = Object.fromEntries(RANKING_ITEM_COLUMNS.map((c) => [c, 0]));
  const item = { ...base, id, name: `裝備${id}`, type: "HORSE", level: 60, ...stats };
  return {
    scored: { item, score, contributions: [], expectedRandom },
    presetScores: {},
    presetPercentiles: {},
    alignedPresets: [],
    primaryStrengths: {},
  } as unknown as RankingRow;
}
const rows = Array.from({ length: 40 }, (_, i) => row(i + 1, 100 - i));
const show = (props: Partial<ComponentProps<typeof RankingTable>>) =>
  render(<RankingTable rows={rows} activePresetId={null} iconMap={new Map()} {...props} />);
const heads = () => [...document.querySelectorAll("thead th")];
const rowOf = (name: string) =>
  within(screen.getAllByRole("row").find((r) => r.querySelector("a")?.textContent === name)!);

it("展開說明拆出 屬性 × 權重（隨機屬性用期望值）；展開列不擠掉欄位（手機版回歸）", () => {
  const weights = { str: 11, atk: 1, dex: 3 };
  show({ rows: [row(1, 522.5, { str: 15, atk: 350 }, { dex: 2.5 })], weights });
  fireEvent.click(screen.getByRole("button", { name: "裝備1：分數怎麼來的" }));
  const panel = document.getElementById("score-1")!;
  for (const text of ["外功", "165", "7.5", "523"])
    expect(within(panel).getByText(text)).toBeInTheDocument();
  for (const th of heads()) expect(th).not.toHaveClass("hidden");
  expect(panel.querySelector("td")!.colSpan).toBe(heads().length);
});

it.each([
  [35, 32], // 30 名 + 標記那一列 + 表頭
  [3, 31], // 已在前 30 名，不重複加列
])("標記第 %i 名時共 %i 列，並顯示實際名次", (highlightId, count) => {
  show({ highlightId });
  const marked = within(screen.getByRole("row", { current: true }));
  expect(marked.getByText(`裝備${highlightId}`)).toBeInTheDocument();
  expect(marked.getByText(String(highlightId))).toBeInTheDocument();
  expect(screen.getAllByRole("row")).toHaveLength(count);
});

it("以這件為基準：分數改成差幾分、limit 名外也列出；圖釘可換基準或取消", () => {
  const onBaseChange = vi.fn();
  const { unmount } = show({ baseId: 3, onBaseChange });
  expect(rowOf("裝備5").getByText("-2")).toBeInTheDocument();
  unmount();
  show({ baseId: 35, onBaseChange });
  expect(heads().map((th) => th.textContent)).toContain("比 裝備35");
  expect(rowOf("裝備35").getByText("基準")).toBeInTheDocument();
  expect(rowOf("裝備1").getByText("+34")).toBeInTheDocument(); // 100 − 66
  fireEvent.click(screen.getByRole("button", { name: "以裝備2為基準" }));
  fireEvent.click(screen.getByRole("button", { name: "裝備35是目前的基準，按一下回到預設" }));
  expect(onBaseChange.mock.calls).toEqual([[2], [null]]);
});
