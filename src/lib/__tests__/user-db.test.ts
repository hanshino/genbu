import { it, expect, beforeAll, afterAll } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getUserDb } from "@/lib/user-db";

// 這支測的是「已經存在的 price_reports 要補欄位」那條路：CREATE TABLE IF NOT EXISTS
// 對既有的表什麼都不做，正式環境的資料庫早就建好了，補欄失敗只會在線上才發現。

const dir = mkdtempSync(join(tmpdir(), "genbu-user-db-"));
const file = join(dir, "user.sqlite");
const original = process.env.GENBU_USER_DB_PATH;

function forgetCachedConnection(): void {
  const cached = globalThis as { _userDb?: Database.Database };
  cached._userDb?.close(); // 沒關的話 Windows 不讓刪暫存目錄
  delete cached._userDb;
}

beforeAll(() => {
  const legacy = new Database(file);
  legacy.exec(`
    CREATE TABLE price_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      server TEXT NOT NULL,
      currency TEXT NOT NULL,
      amount INTEGER NOT NULL,
      author_sub TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    INSERT INTO price_reports VALUES (1, 1, 'fish', 'silver', 100, 'U_a', 1000);
    CREATE TABLE market_scans (
      scan_id INTEGER PRIMARY KEY,
      server TEXT NOT NULL,
      started REAL NOT NULL,
      ended REAL,
      item_count INTEGER NOT NULL,
      received_at INTEGER NOT NULL
    );
    INSERT INTO market_scans VALUES (1, 'flower', 1000.5, NULL, 0, 1000);
  `);
  legacy.close();
  process.env.GENBU_USER_DB_PATH = file;
  forgetCachedConnection();
});

afterAll(() => {
  forgetCachedConnection();
  if (original == null) delete process.env.GENBU_USER_DB_PATH;
  else process.env.GENBU_USER_DB_PATH = original;
  rmSync(dir, { recursive: true, force: true });
});

it.each(["第一次開啟", "再開一次，不會重複補欄位而炸掉"])("舊資料庫補欄位與表：%s", () => {
  forgetCachedConnection();
  const db = getUserDb();
  expect(getUserDb()).toBe(db);
  // 舊資料不用回填：NULL 就是「沒填」，讀出來會被當成乾淨裝。
  expect(
    db.prepare("SELECT amount, awaken, bind_left, bind_expand, enhance FROM price_reports").all(),
  ).toEqual([{ amount: 100, awaken: null, bind_left: null, bind_expand: null, enhance: null }]);
  expect(db.prepare("SELECT scan_id, stage FROM market_scans").all()).toEqual([
    { scan_id: 1, stage: null },
  ]);
  const stalls = db.prepare("SELECT scan_id, owner_hash, name, sign, x, y FROM market_stalls");
  expect(stalls.all()).toEqual([]);
});
