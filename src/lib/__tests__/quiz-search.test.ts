import { describe, expect, it } from "vitest";
import { QUIZ_BANK, highlightParts, quizTerms, searchQuiz } from "@/lib/quiz-search";

const search = (query: string, extra: { category?: string; recentOnly?: boolean } = {}) =>
  searchQuiz(QUIZ_BANK, { query, category: null, recentOnly: false, ...extra });

describe("題庫資料", () => {
  it("每題都有題目、答案、分類，題目不重複", () => {
    expect(QUIZ_BANK.filter((x) => !x.q.trim() || !x.a.trim() || !x.c)).toEqual([]);
    expect(new Set(QUIZ_BANK.map((x) => x.q)).size).toBe(QUIZ_BANK.length);
  });
  it("只帶公開欄位，近期出過的排前面，其他選項不含答案", () => {
    expect(new Set(QUIZ_BANK.flatMap((x) => Object.keys(x)))).toEqual(
      new Set(["q", "a", "c", "o"]),
    );
    const recent = QUIZ_BANK.filter((x) => x.o).length;
    expect(recent).toBeGreaterThan(0);
    expect(QUIZ_BANK.slice(0, recent).every((x) => x.o)).toBe(true);
    expect(QUIZ_BANK.filter((x) => x.o?.includes(x.a))).toEqual([]);
  });
});

describe("searchQuiz", () => {
  it("全形半形、臺台、標點、大小寫都視為相同", () => {
    const hit = "台灣人戲稱其為「小朋友」為多少面額的新台幣？";
    for (const q of ["小朋友 1000元", "臺灣人戲稱其為小朋友", "小朋友」為"])
      expect(search(q).map((x) => x.q)).toContain(hit);
  });
  it("空格隔開的詞都要出現", () => {
    const both = search("新台幣 藍色");
    expect(both.length).toBeGreaterThan(0);
    expect(both.length).toBeLessThan(search("新台幣").length);
    expect(search("這一題絕對不存在")).toEqual([]);
  });
  it("分類與近期篩選；只打標點等於沒打", () => {
    expect(search("", { category: "地理" }).every((x) => x.c === "地理")).toBe(true);
    expect(search("", { recentOnly: true }).every((x) => x.o)).toBe(true);
    expect(search("？")).toHaveLength(QUIZ_BANK.length);
  });
});

describe("highlightParts", () => {
  const mark = (text: string, query: string) =>
    highlightParts(text, quizTerms(query))
      .map((p) => (p.hit ? `[${p.text}]` : p.text))
      .join("");
  it("標示保留原文的標點與全形字", () => {
    expect(mark("新版１０００元的顏色", "1000元")).toBe("新版[１０００元]的顏色");
    expect(mark("「詩聖」是杜甫", "詩聖是")).toBe("「[詩聖」是]杜甫");
    expect(mark("臺灣臺北", "台")).toBe("[臺]灣[臺]北");
    expect(mark("沒有命中", "xyz")).toBe("沒有命中");
  });
});
