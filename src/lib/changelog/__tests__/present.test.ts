// @vitest-environment node
import { it, expect } from "vitest";
import { PROFILES } from "../config";
import { changelogText, getHighlights, getTableMode, getTableNote, visibleAdded, visibleSummary } from "../present";
import type { ChangelogEntry, TableDiff } from "../types";

const table = (name: string, counts: Partial<TableDiff["counts"]>, over: Partial<TableDiff> = {}): TableDiff => ({
  table: name,
  label: name,
  tier: "rich",
  counts: { added: 0, changed: 0, removed: 0, ...counts },
  ...over,
});
const entry = (over: Partial<ChangelogEntry> = {}): ChangelogEntry => ({
  version: "1",
  date: "2026-07-22",
  summary: { added: 0, changed: 0, removed: 0 },
  addedTables: [],
  removedTables: [],
  tables: [],
  ...over,
});
const named = (...names: string[]) => names.map((name, i) => ({ idParts: [`${i}`], name }));

const items = table("items", { added: 3, changed: 2, removed: 1 }, { added: named("玄鐵劍", "副本獎勵保留", "測試") });
const missions = table("missions", { added: 500 }, { added: named("測試"), addedTruncated: 499 });

it("新增清單拿掉測試與保留；列出的全是空殼時整批算佔位", () => {
  expect(visibleAdded(items)).toEqual({ rows: [items.added![0]], hidden: 2, truncated: 0 });
  expect(visibleAdded(missions)).toEqual({ rows: [], hidden: 500, truncated: 0 });
});

it("標頭計數不算計數層、沒有名稱的表、摘要表、整表重建與佔位資料", () => {
  const tables = [
    items,
    missions,
    table("trigger_ops", { changed: 99999 }, { tier: "count" }),
    table("mission_steps", { added: 549 }),
    table("npc", { added: 36 }),
    table("monsters", { added: 70 }, { rebuilt: true }),
  ];
  const ai = { model: "m", highlights: [], tables: { npc: { mode: "summary" as const } } };
  expect(visibleSummary(entry({ tables, ai }))).toEqual({ added: 1, changed: 2, removed: 1 });
});

it("換行與色碼攤平，切到一半的標記拿掉", () => {
  expect(changelogText("第一行\\n第二行")).toBe("第一行 第二行");
  expect(changelogText("<FONT COLOR=007000>綠</FONT>字")).toBe("綠字");
  expect(changelogText("說明<FONT COL…")).toBe("說明…");
});

it("AI 層缺席或沒列到的表一律逐列顯示", () => {
  expect([getHighlights(entry()), getTableMode(entry(), "items"), getTableNote(entry(), "items")]).toEqual([[], "detail", undefined]);
  const ai = { model: "m", highlights: ["重點一"], tables: { items: { mode: "summary" as const, note: "售價批量" } } };
  const e = entry({ ai });
  expect([getHighlights(e), getTableMode(e, "items"), getTableNote(e, "items")]).toEqual([["重點一"], "summary", "售價批量"]);
  expect(getTableMode(e, "npc")).toBe("detail");
});

it("每個 profile 都有識別欄與標籤，rich 的還要有欄位白名單", () => {
  const bad = Object.entries(PROFILES).filter(
    ([, p]) => !p.identity.length || !p.label || (p.tier === "rich" && !Object.keys(p.fields ?? {}).length),
  );
  expect(bad.map(([name]) => name)).toEqual([]);
});
