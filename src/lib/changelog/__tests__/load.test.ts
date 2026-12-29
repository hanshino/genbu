// @vitest-environment node
import { it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadChangelog } from "../load";

let dir: string;
const write = (name: string, content: object) => fs.writeFileSync(path.join(dir, name), JSON.stringify(content));
const entry = (version: string, date: string, over: object = {}) => ({
  version,
  date,
  summary: { added: 0, changed: 0, removed: 0 },
  addedTables: [],
  removedTables: [],
  tables: [],
  ...over,
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "changelog-test-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("依日期新→舊、同日期版本降序，只讀 .json；目錄不存在回空陣列", () => {
  write("a.json", entry("1.0", "2026-07-01"));
  write("b.json", entry("1.1", "2026-07-08"));
  write("c.json", entry("1.2", "2026-07-08"));
  fs.writeFileSync(path.join(dir, "README.txt"), "ignore me");
  expect(loadChangelog(dir).map((e) => e.version)).toEqual(["1.2", "1.1", "1.0"]);
  expect(loadChangelog(path.join(dir, "nope"))).toEqual([]);
});

it("舊版檔的 addedTables / removedTables 是字串陣列，轉成現在的格式", () => {
  write("old.json", entry("0.9", "2026-06-30", { addedTables: ["shops"], removedTables: ["old_table"] }));
  expect(loadChangelog(dir)[0]).toMatchObject({
    addedTables: [{ table: "shops", label: "shops" }],
    removedTables: [{ table: "old_table", label: "old_table" }],
  });
});
