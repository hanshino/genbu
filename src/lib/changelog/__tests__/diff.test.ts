// @vitest-environment node
import Database from "better-sqlite3";
import { describe, it, expect } from "vitest";
import { diffDatabases, buildChangelogEntry } from "../diff";
import type { TableProfile } from "../types";

const ITEMS = "CREATE TABLE items (id INTEGER, name TEXT, summary TEXT, atk INTEGER, value INTEGER, note TEXT);";

function makeDb(sql: string) {
  const d = new Database(":memory:");
  d.exec(sql);
  return d;
}

/** items 表：每列 [id, name, summary, atk, value, note]。 */
const items = (rows: (string | number | null)[][]) => {
  const db = makeDb(ITEMS);
  const insert = db.prepare("INSERT INTO items VALUES (?, ?, ?, ?, ?, ?)");
  for (const row of rows) insert.run(...row);
  return db;
};
const range = <T,>(n: number, f: (id: number) => T) => Array.from({ length: n }, (_, i) => f(i + 1));

const profiles: Record<string, TableProfile> = {
  items: {
    tier: "rich",
    label: "道具",
    identity: ["id"],
    displayName: "name",
    fields: { name: "名稱", summary: "說明", atk: "攻擊", value: "售價" },
  },
  magic: { tier: "rich", label: "技能", identity: ["id", "level"], displayName: "name", fields: { spend_mp: "耗魔" } },
  achievements: { tier: "count", label: "成就", identity: ["id"] },
};
type Db = ReturnType<typeof makeDb>;
const diffTable = (before: Db, after: Db, options?: Parameters<typeof diffDatabases>[3]) =>
  diffDatabases(before, after, profiles, options).tables[0];

describe("逐列比對", () => {
  it("依識別欄判定新增、移除、變更，只有白名單欄才算變更", () => {
    const before = items([[1, "劍", "", 10, 100, "a"], [2, "盾", "", 5, 80, "b"]]);
    const after = items([[1, "劍", "", 15, 100, "CHANGED"], [3, "弓", "", 12, 90, "c"]]);
    const diff = diffDatabases(before, after, profiles);
    expect(diff.summary).toEqual({ added: 1, changed: 1, removed: 1 });
    const [t] = diff.tables;
    expect(t.added?.[0]).toMatchObject({ idParts: ["3"], name: "弓" });
    expect(t.removed?.[0]).toMatchObject({ idParts: ["2"], name: "盾" });
    expect(t.changed?.[0].fields).toEqual([{ col: "atk", label: "攻擊", from: "10", to: "15" }]);
  });

  it("支援複合識別欄；沒有設定的表用主鍵", () => {
    const magic = (mp: number) =>
      makeDb(`CREATE TABLE magic (id INTEGER, level INTEGER, name TEXT, spend_mp INTEGER, PRIMARY KEY (level, id));
              INSERT INTO magic VALUES (100,1,'火球',5),(100,2,'火球',${mp});`);
    const t = diffTable(magic(8), magic(10));
    expect(t.counts).toEqual({ added: 0, changed: 1, removed: 0 });
    expect(t.changed?.[0]).toMatchObject({ idParts: ["100", "2"], fields: [{ col: "spend_mp", from: "8", to: "10" }] });
    expect(diffDatabases(magic(8), magic(10), {}).summary).toEqual({ added: 0, changed: 1, removed: 0 });
  });

  it("欄位改名進 structural，不算逐列變更", () => {
    const before = makeDb("CREATE TABLE items (id INTEGER, name TEXT, def INTEGER);INSERT INTO items VALUES (1,'劍',7);");
    const after = makeDb("CREATE TABLE items (id INTEGER, name TEXT, extra_def INTEGER);INSERT INTO items VALUES (1,'劍',9);");
    const t = diffTable(before, after);
    expect(t.structural).toEqual({ addedColumns: ["extra_def"], removedColumns: ["def"] });
    expect(t.counts).toEqual({ added: 0, changed: 0, removed: 0 });
  });

  it("沒有識別欄：整列當多重集合比，只有新增和移除", () => {
    const before = makeDb("CREATE TABLE blob (a INTEGER, b TEXT);INSERT INTO blob VALUES (1,'x'),(2,'y'),(2,'y');");
    const after = makeDb("CREATE TABLE blob (a INTEGER, b TEXT);INSERT INTO blob VALUES (2,'y'),(3,'z');");
    const t = diffTable(before, after);
    expect(t).toMatchObject({ noIdentity: true, counts: { added: 1, changed: 0, removed: 2 } });
    expect(t.added).toBeUndefined();
  });

  it("新增列帶白名單欄現值：長字串截斷、識別欄與空值不列、0 保留", () => {
    const after = items([[10, "端午禮盒", "開箱可得".repeat(40), null, 0, "n"]]);
    const fields = diffTable(items([]), after, { rebuildRatio: 2 }).added![0].fields!;
    expect(fields.map((f) => f.label)).toEqual(["名稱", "說明", "售價"]);
    expect(fields[1].value).toHaveLength(121);
    expect(fields[1].value.endsWith("…")).toBe(true);
    expect(fields[2].value).toBe("0");
  });
});

describe("大量變更收斂", () => {
  it("同一個 from→to 夠多筆就摺疊成 systematic，明細只留其他變更", () => {
    const before = items(range(150, (id) => [id, "x", "", 0, 90, ""]));
    const after = items(range(150, (id) => [id, "x", "", 1, id === 1 ? 95 : 90, ""]));
    const t = diffTable(before, after);
    expect(t.systematic).toEqual([{ col: "atk", label: "攻擊", from: "0", to: "1", count: 150 }]);
    expect(t.counts.changed).toBe(1);
    expect(t.changed?.[0]).toMatchObject({ idParts: ["1"], fields: [{ col: "value", from: "90", to: "95" }] });
  });

  it("未達 100 筆不摺疊", () => {
    const t = diffTable(items(range(50, (id) => [id, "x", "", 0, 90, ""])), items(range(50, (id) => [id, "x", "", 1, 90, ""])));
    expect(t.systematic).toBeUndefined();
    expect(t.counts.changed).toBe(50);
  });

  it("新增加移除超過列數一半算整表重建，不列明細", () => {
    const before = items(range(100, (id) => [id, "x", "", 0, 0, ""]));
    const after = items(range(100, (id) => [id <= 40 ? id : id + 200, "x", "", 0, 0, ""]));
    const t = diffTable(before, after);
    expect(t).toMatchObject({ rebuilt: true, counts: { added: 60, changed: 0, removed: 60 } });
    expect([t.added, t.removed]).toEqual([undefined, undefined]);
  });

  it("每表明細最多 200 列，記下截斷的筆數", () => {
    const t = diffTable(items([]), items(range(250, (id) => [id, "x", "", 1, 1, ""])), { rebuildRatio: 2 });
    expect(t.counts.added).toBe(250);
    expect(t.added).toHaveLength(200);
    expect(t.addedTruncated).toBe(50);
  });
});

it("整張表新增或移除：帶標籤與列數，沒有設定的表用原名", () => {
  const small = makeDb(ITEMS);
  const big = makeDb(`${ITEMS}CREATE TABLE achievements (id INTEGER);INSERT INTO achievements VALUES (1),(2),(3);
                      CREATE TABLE mystery (id INTEGER);INSERT INTO mystery VALUES (1);`);
  const tables = [
    { table: "achievements", label: "成就", rows: 3 },
    { table: "mystery", label: "mystery", rows: 1 },
  ];
  expect(diffDatabases(small, big, profiles)).toMatchObject({ addedTables: tables, removedTables: [] });
  expect(diffDatabases(big, small, profiles)).toMatchObject({ addedTables: [], removedTables: tables });
});

it("buildChangelogEntry：沒有差異回 null，有差異帶版本與備註", () => {
  const row = (atk: number) => items([[1, "劍", "", atk, 100, ""]]);
  const meta = { version: "1.1", date: "2026-07-08", note: "測試" };
  expect(buildChangelogEntry(diffDatabases(row(10), row(10), profiles), meta)).toBeNull();
  expect(buildChangelogEntry(diffDatabases(row(10), row(20), profiles), meta)).toMatchObject({ ...meta, summary: { changed: 1 } });
});
