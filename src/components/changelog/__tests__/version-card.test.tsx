import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { VersionCard } from "../version-card";
import type { ChangelogEntry } from "@/lib/changelog/types";

const counts = { added: 3, changed: 5844, removed: 45 };
const entry: ChangelogEntry = {
  version: "7.2.5.9",
  date: "2026-07-22",
  summary: counts,
  addedTables: [{ table: "shops", label: "商店", rows: 89 }],
  removedTables: [],
  tables: [{ table: "items", label: "道具", tier: "rich", counts }],
};

it("有 AI 摘要：顯示本版重點，summary 表只列計數與說明", () => {
  const tables = { items: { mode: "summary" as const, note: "售價批量調整" } };
  render(<VersionCard entry={{ ...entry, ai: { model: "m", highlights: ["端午活動"], tables } }} />);
  expect(screen.getByText("本版重點")).toBeInTheDocument();
  expect(screen.getByText("端午活動")).toBeInTheDocument();
  const row = screen.getByTestId("table-summary-row");
  expect(row).toHaveTextContent("+3 ~5844 −45");
  expect(row).toHaveTextContent("售價批量調整");
});

it("沒有重點時不顯示標題；沒有 AI 摘要時退回明細，並列出新增的資料表", () => {
  const ai = { model: "m", highlights: [], tables: {} };
  const { rerender } = render(<VersionCard entry={{ ...entry, ai }} />);
  expect(screen.queryByText("本版重點")).toBeNull();
  rerender(<VersionCard entry={entry} />);
  expect(screen.queryByText("本版重點")).toBeNull();
  expect(screen.getByText("道具")).toBeInTheDocument();
  expect(screen.queryByTestId("table-summary-row")).toBeNull();
  expect(screen.getByText(/新增資料表/)).toHaveTextContent("商店（+89）");
});
