import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { getUserDb } from "@/lib/user-db";
import {
  ReportNotFoundError,
  SelfVoteError,
  createReport,
  deleteReport,
  getItemReports,
  getRecentReports,
  getNetVotes,
  hasReportedRecently,
  setVote,
} from "./market-prices";

const cache = globalThis as typeof globalThis & { _userDb?: Database.Database };
const ITEM = 100;
let db: Database.Database;

/** awaken 預設 NULL：加這個欄位之前的舊回報就是這樣。 */
function addReport(id: number, createdAt: number, extra: Record<string, unknown> = {}) {
  const row = { itemId: ITEM, server: "fish", author: "U_author", awaken: null, enhance: null, ...extra };
  db.prepare(
    `INSERT INTO price_reports
       (id, item_id, server, currency, amount, author_sub, created_at, awaken, enhance)
     VALUES (@id, @itemId, @server, 'silver', 5000, @author, @createdAt, @awaken, @enhance)`,
  ).run({ id, createdAt, ...row });
}

const count = (table: "price_reports" | "votes") =>
  db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();

beforeEach(() => {
  vi.stubEnv("GENBU_USER_DB_PATH", ":memory:");
  delete cache._userDb;
  db = getUserDb();
  const user = db.prepare("INSERT INTO users (sub, nickname, created_at) VALUES (?, ?, 1000)");
  user.run("U_author", "英雄");
  user.run("U_voter", "柳三刀");
});

afterEach(() => {
  db.close();
  delete cache._userDb;
  vi.unstubAllEnvs();
});

describe("getItemReports", () => {
  it("帶淨票數、自己的票與作者末五碼，票數高的在前；未登入時自己的票是 0", () => {
    addReport(1, 1000);
    addReport(2, 2000);
    setVote(1, "U_voter", 1);
    setVote(2, "U_voter", -1);
    expect(getItemReports(ITEM, "U_voter")).toMatchObject([
      { id: 1, netVotes: 1, myVote: 1, nickname: "英雄", tag: "uthor" },
      { id: 2, netVotes: -1, myVote: -1 },
    ]);
    expect(getItemReports(ITEM, null).map((r) => r.myVote)).toEqual([0, 0]);
  });

  it("暱稱改變時歷史回報一起變（不存 author_name 快照）", () => {
    addReport(1, 2000);
    db.prepare("UPDATE users SET nickname = '改名後' WHERE sub = 'U_author'").run();
    expect(getItemReports(ITEM, null)[0].nickname).toBe("改名後");
  });
});

describe("createReport / hasReportedRecently", () => {
  const base = { itemId: ITEM, currency: "silver", amount: 10, authorSub: "U_author" } as const;

  it("冷卻只看同物品、同伺服器", () => {
    expect(createReport({ ...base, server: "flower" })).toBeGreaterThan(0);
    expect(hasReportedRecently(ITEM, "flower", "U_author", 300)).toBe(true);
    expect(hasReportedRecently(ITEM, "fish", "U_author", 300)).toBe(false);
    expect(hasReportedRecently(999, "flower", "U_author", 300)).toBe(false);
  });

  it("補充狀態存得進去也讀得回來；沒填的讀回來是乾淨裝", () => {
    const state = { awaken: 12, bindLeft: 1, bindExpand: 4, enhance: ["matk:8", "hit:7"] };
    createReport({ ...base, server: "fish", ...state });
    createReport({ ...base, itemId: 101, server: "fish" });
    expect(getItemReports(ITEM, null)).toMatchObject([state]);
    expect(getItemReports(101, null)).toMatchObject([{ awaken: 0, bindLeft: null, enhance: [] }]);
  });
});

describe("setVote", () => {
  beforeEach(() => addReport(1, 1000));

  it("重複投票覆蓋成新值，0 刪除那一票", () => {
    setVote(1, "U_voter", 1);
    setVote(1, "U_voter", -1);
    expect(getNetVotes(1)).toBe(-1);
    setVote(1, "U_voter", 0);
    expect(getNetVotes(1)).toBe(0);
    expect(count("votes")).toBe(0);
  });

  it("不能投自己的回報，也不能投不存在的", () => {
    expect(() => setVote(1, "U_author", 1)).toThrow(SelfVoteError);
    expect(() => setVote(999, "U_voter", 1)).toThrow(ReportNotFoundError);
    expect(count("votes")).toBe(0);
  });
});

describe("deleteReport", () => {
  it("只有作者刪得掉，連同票一起清掉", () => {
    addReport(1, 1000);
    setVote(1, "U_voter", -1);
    expect(deleteReport(1, "U_voter")).toBe(false);
    expect(deleteReport(999, "U_author")).toBe(false);
    expect([count("price_reports"), count("votes")]).toEqual([1, 1]);
    expect(deleteReport(1, "U_author")).toBe(true);
    expect([count("price_reports"), count("votes")]).toEqual([0, 0]);
  });
});

describe("getRecentReports", () => {
  it("跨伺服器依時間新到舊，帶暱稱並吃 limit；沒有回報時回空陣列", () => {
    expect(getRecentReports(5)).toEqual([]);
    addReport(1, 1000);
    addReport(2, 3000, { itemId: 2, server: "flower", author: "U_voter" });
    addReport(3, 2000, { itemId: 3 });
    expect(getRecentReports(2).map((r) => [r.itemId, r.nickname, r.server])).toEqual([
      [2, "柳三刀", "flower"],
      [3, "英雄", "fish"],
    ]);
  });

  it("標出覺醒過／強化過的，首頁才不會把它當成該物品的行情", () => {
    addReport(1, 3000);
    addReport(2, 2000, { awaken: 12 });
    addReport(3, 1000, { enhance: "matk:8" });
    expect(getRecentReports(3).map((r) => r.modified)).toEqual([false, true, true]);
  });
});
