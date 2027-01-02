import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { getSearchablePages, NAV_SECTIONS } from "@/lib/site-nav";
import { searchAll, snippetAround } from "../search";
import { suggestNames } from "../suggest";

type SearchType = NonNullable<NonNullable<Parameters<typeof searchAll>[1]>["type"]>;
/** 不限類型搜尋時，某一類的結果。 */
const groupOf = (query: string, type: SearchType) =>
  searchAll(query).groups.find((g) => g.type === type);

// 左邊都是玩家實際搜過、查無結果的字。
it.each([
  ["小跟骨", "小根骨綠魂石"],
  ["冷冷水晶", "冷伶水晶"],
  ["赤焰動", "赤焰洞"],
  ["中技橙", "中技巧橙魂石"],
  ["白拂塵", "白染拂塵"],
  ["歲 外", undefined],
  ["珠寶箱", undefined], // 對到上百種寶箱，不猜
  ["11", undefined],
])("查無結果時猜名稱：%s → %s", (q, first) => {
  const names = suggestNames(q);
  expect(names[0]).toBe(first);
  expect(names.length).toBeLessThanOrEqual(5);
});

it("限定類型時只猜該類型的名稱", () => {
  expect(suggestNames("赤焰動", "monster")).not.toContain("赤焰洞");
});

describe("searchAll（真實資料庫）", () => {
  it("空白查詢回空結果，超過 50 字會截斷", () => {
    expect(searchAll("   ")).toEqual({ query: "", total: 0, groups: [] });
    expect(searchAll("", { type: "skill" }).groups).toEqual([]);
    expect(searchAll("a".repeat(80)).query).toHaveLength(50);
  });

  it("找得到頁面（排第一組）和道具，道具類型顯示中文", () => {
    const first = searchAll("易容").groups[0];
    expect(first.type).toBe("page");
    expect(first.hits.map((h) => h.href)).toContain("/tools/salon");
    const items = groupOf("易容", "item")!;
    expect(items.hits.length).toBeGreaterThan(0);
    for (const hit of items.hits) {
      expect(hit.href).toMatch(/^\/items\/\d+$/);
      expect(hit.meta).not.toMatch(/^[A-Z_]+$/);
    }
  });

  it("道具說明也會被搜到，排在名稱命中之後並附上命中片段", () => {
    const { hits } = searchAll("赤焰", { type: "item" }).groups[0];
    const crystal = hits.find((h) => h.name === "冷伶水晶")!;
    expect(crystal.snippet).toContain("赤焰");
    const byName = hits.filter((h) => h.name.includes("赤焰"));
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.every((h) => h.snippet === undefined)).toBe(true);
    expect(hits.indexOf(crystal)).toBeGreaterThan(hits.indexOf(byName.at(-1)!));
  });

  it.each([
    ["skill", "緩速", "寵冰刺碎裂"],
    ["mission", "水滴泡泡", "武術執教的測驗"], // 只在任務步驟裡出現
    ["hero", "襁褓", "天下第一神劍。穆傲天"],
    ["achievement", "完成任意成就10個", "初有所成"],
    ["guide", "新手", "剛創角別慌：1–30 級這樣起步"],
  ] as const)("%s 的說明文字也會被搜到（%s）", (type, q, name) => {
    const hit = searchAll(q, { type }).groups[0]?.hits.find((h) => h.name === name);
    expect(hit?.snippet).toContain(q);
  });

  it("技能連到最低等級，門派顯示中文", () => {
    for (const hit of groupOf("劍", "skill")!.hits) {
      expect(hit.id).toMatch(/^\d+:/);
      expect(hit.href).toMatch(/^\/skills\/\d+\?level=\d+$/);
      expect(hit.meta ?? "").not.toMatch(/CLASS_/);
    }
  });

  it("同組同名的結果在 meta 補上 #id 以便區分", () => {
    const dup = getDb()
      .prepare("SELECT name FROM items GROUP BY name HAVING COUNT(*) > 1 ORDER BY length(name) DESC LIMIT 1")
      .get() as { name: string };
    const same = groupOf(dup.name, "item")!.hits.filter((h) => h.name === dup.name);
    expect(same.length).toBeGreaterThan(1);
    for (const hit of same) expect(hit.meta).toContain(`#${hit.id}`);
  });

  it("完全同名的排第一，去掉 ▲ 前綴也算同名；數字查詢會比對道具 id", () => {
    expect(groupOf("青銅刀", "item")!.hits[0]).toMatchObject({ id: "20001", href: "/items/20001" });
    expect(groupOf("20001", "item")!.hits[0].id).toBe("20001");
    // 同名命中的怪物組要排在只有「包含」命中的道具組前面
    const first = searchAll("波波鼠").groups[0];
    expect(first.type).toBe("monster");
    expect(first.hits[0].name).toBe("▲波波鼠");
  });

  it("不限類型時每組最多 5 筆，指定類型只回那一組而且筆數較多", () => {
    const items = groupOf("大", "item")!;
    expect(items.total).toBeGreaterThan(5);
    expect(items.hits).toHaveLength(5);
    const only = searchAll("大", { type: "item" });
    expect(only.groups.map((g) => g.type)).toEqual(["item"]);
    expect(only.groups[0].hits.length).toBeGreaterThan(5);
    expect(only.total).toBe(only.groups[0].total);
  });

  it("%、_ 與反斜線當一般文字比對，不是萬用字元", () => {
    const literal = getDb().prepare(
      "SELECT COUNT(*) AS c FROM items WHERE instr(name, @q) > 0 OR instr(summary, @q) > 0",
    );
    for (const q of ["%", "_", "\\"]) {
      expect(groupOf(q, "item")?.total ?? 0, q).toBe((literal.get({ q }) as { c: number }).c);
    }
  });
});

describe("snippetAround", () => {
  it("去掉標籤、換行與任務步驟的道具佔位符，截出命中處", () => {
    expect(snippetAround("取回5個水滴泡泡[item26069×5]回來", "水滴泡泡")).toBe("取回5個水滴泡泡回來");
    const text = "前言很長很長很長很長很長很長很長很長<FONT COLOR=F80000>赤焰洞</FONT>\\n後面還有很多很多很多很多很多字";
    const s = snippetAround(text, "赤焰");
    expect(s).toContain("赤焰洞 後面");
    expect(s.startsWith("…")).toBe(true);
  });
});

/** 網址片段對到 page.tsx；路由群組 (xxx) 不佔網址，可以夾在任何一層。 */
function hasPage(dir: string, segments: string[]): boolean {
  if (!fs.existsSync(dir)) return false;
  const [head, ...rest] = segments;
  if (head === undefined ? fs.existsSync(path.join(dir, "page.tsx")) : hasPage(path.join(dir, head), rest)) {
    return true;
  }
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .some((d) => d.isDirectory() && /^\(.+\)$/.test(d.name) && hasPage(path.join(dir, d.name), segments));
}

describe("site-nav", () => {
  it("每個入口都對應到存在的 page.tsx，搜尋用的清單不重複", () => {
    const searchable = getSearchablePages().map((p) => p.href);
    expect(new Set(searchable).size).toBe(searchable.length);
    for (const href of [...NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href)), ...searchable]) {
      const segments = href.split("?")[0].split("/").filter(Boolean);
      expect(hasPage(path.join(process.cwd(), "src", "app"), segments), href).toBe(true);
    }
  });
});
