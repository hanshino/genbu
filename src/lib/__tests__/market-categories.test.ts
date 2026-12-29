import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  MARKET_CATEGORIES,
  categorizeItem,
  countBySub,
  normalizeCategoryParams,
} from "@/lib/market-categories";

const where = (name: string, type: string | null) => {
  const { category, sub } = categorizeItem({ name, type });
  return `${category}/${sub}`;
};

describe("categorizeItem", () => {
  it("裝備類照類型分，名字裡有「礦」「級」也不會被搶走；盾歸防具", () => {
    expect(where("三級劍", "SWORD")).toBe("weapon/SWORD");
    expect(where("礦工帽", "HELMET")).toBe("armor/HELMET");
    expect(where("某面盾", "SHIELD")).toBe("armor/SHIELD");
    expect(where("某背飾", "WING")).toBe("ride/WING");
  });

  it.each([
    ["五星覺醒符", "NORMAL_ITEM", "awaken"],
    ["獵鷹真元", "SCARCE_ITEM", "zhenyuan"], // 要排在魂石規則前面
    ["愛劭魂珠", "SCARCE_ITEM", "soul"],
    ["三級馴服要訣", "NORMAL_ITEM", "book"],
    ["奇幻天書", "NORMAL_ITEM", "book"],
    ["11級幽冥刺擊", "NORMAL_ITEM", "book"],
    ["初級刀劍轟雷", "NORMAL_ITEM", "book"],
    ["60無字訣", "NORMAL_ITEM", "book"],
    ["神武凝劍真解", "BONUS", "zhenjie"],
    ["玄鐵礦石", "NORMAL_ITEM", "ore"],
    ["聖龍盔圖紙", "BONUS", "ore"],
    ["覺醒防護令", "BONUS", "boost"],
    ["魔窟秘寶", "BONUS", "box"],
    ["閻王令", "EVENT_ITEM", "event"],
    ["轉命散", "NORMAL_ITEM", "other"],
    ["類型不認得", "FUTURE_TYPE", "other"],
    ["沒有類型", null, "other"],
  ])("道具材料靠名稱：%s（%s）→ %s", (name, type, sub) => {
    expect(where(name, type)).toBe(`stuff/${sub}`);
  });

  // 改版新增 type 時這裡會失敗：到 market-categories.ts 決定它歸哪個大類，
  // 不要讓它悄悄掉進「道具材料 › 其他」。
  it("遊戲資料庫的每種 type 都有明確歸屬，而且篩選表裡有那個細類", () => {
    const stuff = [
      "BONUS",
      "MONEY",
      "NORMAL_ITEM",
      "SCARCE_ITEM",
      "EVENT_ITEM",
      "ITEM_BOT",
      "CASTLE_ITEM",
    ];
    const types = getDb()
      .prepare("SELECT DISTINCT type_name FROM items WHERE type_name IS NOT NULL")
      .pluck()
      .all() as string[];
    const listed = new Set(MARKET_CATEGORIES.flatMap((c) => c.subs.map((s) => `${c.id}/${s.id}`)));
    const bad = types.filter((type) => {
      const place = where("", type);
      return !listed.has(place) || (place.startsWith("stuff/") && !stuff.includes(type));
    });
    expect(bad).toEqual([]);
  });
});

it("countBySub：各細類算不同的 key，total 是整個大類的不同 key 數，不是相加", () => {
  const rows = [
    { item: 1, owner: "a", ref: { category: "weapon", sub: "SWORD" } },
    { item: 1, owner: "b", ref: { category: "weapon", sub: "SWORD" } },
    { item: 2, owner: "a", ref: { category: "weapon", sub: "CLAW" } },
    { item: 3, owner: "c", ref: { category: "armor", sub: "ARMOR" } },
  ];
  const count = (key: "item" | "owner") => {
    const { total, bySub } = countBySub(
      rows,
      "weapon",
      (r) => r.ref,
      (r) => r[key],
    );
    return { total, ...Object.fromEntries(bySub) };
  };
  expect(count("item")).toEqual({ total: 2, SWORD: 1, CLAW: 1 });
  expect(count("owner")).toEqual({ total: 2, SWORD: 2, CLAW: 1 });
});

it("normalizeCategoryParams：舊網址轉成新大類；不認得的大類、不屬於該大類的細類丟掉", () => {
  const normalize = (group?: string, sub?: string) =>
    Object.values(normalizeCategoryParams(group, sub));
  expect(normalize("weapon", "CLAW")).toEqual(["weapon", "CLAW"]);
  expect(normalize()).toEqual(["", ""]);
  expect(normalize("special")).toEqual(["ride", ""]);
  expect(normalize("misc")).toEqual(["stuff", ""]);
  expect(normalize("nope", "CLAW")).toEqual(["", ""]);
  expect(normalize("armor", "CLAW")).toEqual(["armor", ""]);
});
