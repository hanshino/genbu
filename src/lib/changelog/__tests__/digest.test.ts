// @vitest-environment node
import { it, expect } from "vitest";
import { digestForAI } from "../digest";
import type { DbDiff, TableDiff } from "../types";

const digest = (table: Partial<TableDiff>) => {
  const counts = { added: 0, changed: 0, removed: 0 };
  const items = { table: "items", label: "道具", tier: "rich", counts, ...table } as TableDiff;
  return digestForAI({ summary: counts, addedTables: [], removedTables: [], tables: [items] } as DbDiff).tables[0];
};
const field = (label: string, value: string) => ({ col: label, label, value });

it("新增列樣本帶 label→value，0 值保留", () => {
  const added = [{ idParts: ["1"], name: "禮盒", fields: [field("說明", "開箱可得"), field("售價", "0")] }];
  expect(digest({ added }).addedSample).toEqual([{ name: "禮盒", fields: { 說明: "開箱可得", 售價: "0" } }]);
});

it("樣本最多 40 列並記下截斷筆數，計數仍是全量", () => {
  const added = Array.from({ length: 60 }, (_, i) => ({ idParts: [`${i}`], name: "x", fields: [] }));
  const t = digest({ added, counts: { added: 60, changed: 0, removed: 0 } });
  expect(t.counts.added).toBe(60);
  expect(t.addedSample).toHaveLength(40);
  expect(t.addedSampleTruncated).toBe(20);
});

it("變更列統計各欄次數，樣本優先挑改到少見欄位的列", () => {
  const change = (label: string) => ({ col: label, label, from: "0", to: "1" });
  const changed = Array.from({ length: 80 }, (_, i) => ({
    idParts: [`${i}`],
    name: `n${i}`,
    fields: [change("售價"), ...(i === 79 ? [change("名稱")] : [])],
  }));
  const t = digest({ changed, counts: { added: 0, changed: 80, removed: 0 } });
  expect(t.changedFieldCounts).toEqual({ 售價: 80, 名稱: 1 });
  expect(t.changedSample!.length).toBeLessThan(80);
  expect(t.changedSample![0].name).toBe("n79");
});

it("structural 只給欄數，不外洩欄名；systematic 只留標籤與次數", () => {
  const structural = { addedColumns: ["extra_def"], removedColumns: ["def"] };
  const fold = { label: "售價", from: "0", to: "1", count: 150 };
  const t = digest({ structural, systematic: [{ col: "value", ...fold }] });
  expect(t.structural).toEqual({ addedColumns: 1, removedColumns: 1 });
  expect(t.systematic).toEqual([fold]);
});
