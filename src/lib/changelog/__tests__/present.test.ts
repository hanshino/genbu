// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  changelogText,
  getHighlights,
  getTableMode,
  getTableNote,
  visibleAdded,
  visibleSummary,
} from "../present";
import type { ChangelogEntry, TableDiff } from "../types";

function base(): ChangelogEntry {
  return { version: "1", date: "2026-07-22", summary: { added: 0, changed: 0, removed: 0 }, addedTables: [], removedTables: [], tables: [] };
}

describe("佔位資料與計數", () => {
  const items: TableDiff = {
    table: "items",
    label: "道具",
    tier: "rich",
    counts: { added: 3, changed: 2, removed: 1 },
    added: [
      { idParts: ["1"], name: "玄鐵劍" },
      { idParts: ["2"], name: "副本獎勵保留" },
      { idParts: ["3"], name: "測試" },
    ],
  };
  const missions: TableDiff = {
    table: "missions",
    label: "任務",
    tier: "rich",
    counts: { added: 500, changed: 0, removed: 0 },
    added: [{ idParts: ["9"], name: "測試" }],
    addedTruncated: 499,
  };

  it("拿掉測試與保留；列出的全是空殼時整批算佔位", () => {
    expect(visibleAdded(items)).toEqual({ rows: [items.added![0]], hidden: 2, truncated: 0 });
    expect(visibleAdded(missions)).toEqual({ rows: [], hidden: 500, truncated: 0 });
  });

  it("標頭計數不算計數層、沒有名稱的表、摘要表與佔位資料", () => {
    const e: ChangelogEntry = {
      ...base(),
      tables: [
        items,
        missions,
        { table: "trigger_ops", label: "x", tier: "count", counts: { added: 0, changed: 99999, removed: 0 } },
        { table: "mission_steps", label: "任務步驟", tier: "rich", counts: { added: 549, changed: 0, removed: 0 } },
        { table: "npc", label: "NPC", tier: "rich", counts: { added: 36, changed: 0, removed: 0 } },
      ],
      ai: { model: "m", highlights: [], tables: { npc: { mode: "summary" } } },
    };
    expect(visibleSummary(e)).toEqual({ added: 1, changed: 2, removed: 1 });
  });

  it("換行與色碼攤平，切到一半的標記拿掉", () => {
    expect(changelogText("第一行\\n第二行")).toBe("第一行 第二行");
    expect(changelogText("<FONT COLOR=007000>綠</FONT>字")).toBe("綠字");
    expect(changelogText("說明<FONT COL…")).toBe("說明…");
  });
});

describe("present helpers", () => {
  it("ai 缺席：highlights 空、所有表 detail", () => {
    const e = base();
    expect(getHighlights(e)).toEqual([]);
    expect(getTableMode(e, "items")).toBe("detail");
    expect(getTableNote(e, "items")).toBeUndefined();
  });

  it("ai 存在：讀 highlights 與逐表 mode/note；未列的表退 detail", () => {
    const e: ChangelogEntry = {
      ...base(),
      ai: { model: "m", highlights: ["重點一"], tables: { items: { mode: "summary", note: "售價批量" } } },
    };
    expect(getHighlights(e)).toEqual(["重點一"]);
    expect(getTableMode(e, "items")).toBe("summary");
    expect(getTableNote(e, "items")).toBe("售價批量");
    expect(getTableMode(e, "npc")).toBe("detail"); // 未列 → detail
  });
});
