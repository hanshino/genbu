import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  MARKET_CATEGORIES,
  categorizeItem,
  countBySub,
  normalizeCategoryParams,
} from "@/lib/market-categories";

const where = (name: string, type: string | null) => categorizeItem({ name, type });

describe("categorizeItem：依類型直接分", () => {
  it("武器細類就是武器類型", () => {
    expect(where("碧空烈漠扇", "CLAW")).toEqual({ category: "weapon", sub: "CLAW" });
    expect(where("真龍短劍", "STING")).toEqual({ category: "weapon", sub: "STING" });
    expect(where("碧空烈漠雙劍", "HAMMER")).toEqual({ category: "weapon", sub: "HAMMER" });
  });

  it("盾歸防具，不在武器", () => {
    expect(where("某面盾", "SHIELD")).toEqual({ category: "armor", sub: "SHIELD" });
  });

  it("防具、座騎背飾、飾品、消耗品、寵物", () => {
    expect(where("網球裝", "ARMOR")).toEqual({ category: "armor", sub: "ARMOR" });
    expect(where("某座騎", "HORSE")).toEqual({ category: "ride", sub: "HORSE" });
    expect(where("某背飾", "WING")).toEqual({ category: "ride", sub: "WING" });
    expect(where("愛心髮夾", "ORNAMENT")).toEqual({ category: "accessory", sub: "ORNAMENT" });
    expect(where("某藥", "POTION")).toEqual({ category: "consumable", sub: "POTION" });
    expect(where("某寵物", "ITEM_PET")).toEqual({ category: "pet", sub: "ITEM_PET" });
  });
});

describe("categorizeItem：道具材料靠名稱", () => {
  const cases: [string, string, string][] = [
    ["五星覺醒符", "NORMAL_ITEM", "awaken"],
    ["蒙面斧小真元", "SCARCE_ITEM", "zhenyuan"],
    ["中技巧橙魂石", "SCARCE_ITEM", "soul"],
    ["愛劭魂珠", "SCARCE_ITEM", "soul"],
    ["三級馴服要訣", "NORMAL_ITEM", "book"],
    ["奇幻天書", "NORMAL_ITEM", "book"],
    ["11級幽冥刺擊", "NORMAL_ITEM", "book"],
    ["三級瞬天滅", "NORMAL_ITEM", "book"],
    ["初級刀劍轟雷", "NORMAL_ITEM", "book"],
    ["60無字訣", "NORMAL_ITEM", "book"],
    ["神武凝劍真解", "BONUS", "zhenjie"],
    ["銀礦", "BONUS", "ore"],
    ["玄鐵礦石", "NORMAL_ITEM", "ore"],
    ["聖龍盔圖紙", "BONUS", "ore"],
    ["覺醒防護令", "BONUS", "boost"],
    ["煉化幸運符", "BONUS", "boost"],
    ["四象八卦禮盒", "BONUS", "box"],
    ["魔窟秘寶", "BONUS", "box"],
    ["閻王令", "EVENT_ITEM", "event"],
    ["轉命散", "NORMAL_ITEM", "other"],
    ["染髮劑", "NORMAL_ITEM", "other"],
  ];
  it.each(cases)("%s（%s）→ %s", (name, type, sub) => {
    expect(where(name, type)).toEqual({ category: "stuff", sub });
  });

  it("真元要在魂石前面：稀有道具裡名稱有真元的不算魂石", () => {
    expect(where("獵鷹真元", "SCARCE_ITEM").sub).toBe("zhenyuan");
  });

  it("名稱規則只管道具材料，裝備名字裡有「礦」「級」也不會被搶走", () => {
    expect(where("礦工帽", "HELMET")).toEqual({ category: "armor", sub: "HELMET" });
    expect(where("三級劍", "SWORD")).toEqual({ category: "weapon", sub: "SWORD" });
  });

  it("type 不認得或沒有，退回道具材料的其他", () => {
    expect(where("某東西", null)).toEqual({ category: "stuff", sub: "other" });
    expect(where("某東西", "FUTURE_TYPE")).toEqual({ category: "stuff", sub: "other" });
  });
});

describe("MARKET_CATEGORIES", () => {
  it("每個細類 id 在自己的大類裡不重複，大類 id 不重複", () => {
    const ids = MARKET_CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of MARKET_CATEGORIES) {
      const subs = c.subs.map((s) => s.id);
      expect(new Set(subs).size).toBe(subs.length);
      expect(c.subs.length).toBeGreaterThan(0);
    }
  });

  it("categorizeItem 回傳的永遠是表裡有的組合", () => {
    const sample = ["SWORD", "SHIELD", "HORSE", "NORMAL_ITEM", "EVENT_ITEM", "MONEY", null, "X"];
    for (const type of sample) {
      const { category, sub } = categorizeItem({ name: "測試", type });
      const c = MARKET_CATEGORIES.find((x) => x.id === category);
      expect(c?.subs.some((s) => s.id === sub)).toBe(true);
    }
  });
});

describe("遊戲資料庫的每種 type 都有歸屬", () => {
  // 改版新增 type 時這裡會失敗：到 market-categories.ts 決定它歸哪個大類，
  // 不要讓它悄悄掉進「道具材料 › 其他」。
  it("items.type_name 不是落在明確的大類，就是明確列在道具材料", () => {
    const types = (
      getDb().prepare("SELECT DISTINCT type_name FROM items WHERE type_name IS NOT NULL").all() as {
        type_name: string;
      }[]
    ).map((r) => r.type_name);
    const unplaced = types.filter((type) => {
      const placed = categorizeItem({ name: "", type });
      // 名稱空白時：落到 stuff 以外的大類就是明確歸屬；落到 stuff 的要在 STUFF_TYPES（由下一行 name 規則區分）
      return placed.category === "stuff" && !KNOWN_STUFF.has(type);
    });
    expect(unplaced).toEqual([]);
  });
});

// 與 market-categories.ts 的 STUFF_TYPES 同步：測試故意寫死一份，兩邊不一致就是有人改了分類沒想清楚。
const KNOWN_STUFF = new Set([
  "BONUS",
  "MONEY",
  "NORMAL_ITEM",
  "SCARCE_ITEM",
  "EVENT_ITEM",
  "ITEM_BOT",
  "CASTLE_ITEM",
]);

describe("countBySub", () => {
  const rows = [
    { key: 1, owner: "a", ref: { category: "weapon", sub: "SWORD" } },
    { key: 1, owner: "b", ref: { category: "weapon", sub: "SWORD" } },
    { key: 2, owner: "a", ref: { category: "weapon", sub: "CLAW" } },
    { key: 3, owner: "c", ref: { category: "armor", sub: "ARMOR" } },
  ];
  const ref = (r: (typeof rows)[number]) => r.ref;

  it("依道具：同一件道具多筆只算一種，其他大類不算", () => {
    const { total, bySub } = countBySub(rows, "weapon", ref, (r) => r.key);
    expect(total).toBe(2);
    expect(Object.fromEntries(bySub)).toEqual({ SWORD: 1, CLAW: 1 });
  });

  it("依攤位：total 是不同攤數，不是細類相加", () => {
    const { total, bySub } = countBySub(rows, "weapon", ref, (r) => r.owner);
    expect(total).toBe(2);
    expect(Object.fromEntries(bySub)).toEqual({ SWORD: 2, CLAW: 1 });
  });

  it("沒有資料", () => {
    expect(countBySub([], "weapon", ref, (r) => r.key)).toEqual({ total: 0, bySub: new Map() });
  });
});

describe("normalizeCategoryParams", () => {
  it("合法組合原樣", () => {
    expect(normalizeCategoryParams("weapon", "CLAW")).toEqual({ group: "weapon", sub: "CLAW" });
    expect(normalizeCategoryParams("stuff", "awaken")).toEqual({ group: "stuff", sub: "awaken" });
  });

  it("沒帶或空字串回到全部", () => {
    expect(normalizeCategoryParams(undefined, undefined)).toEqual({ group: "", sub: "" });
    expect(normalizeCategoryParams("", "CLAW")).toEqual({ group: "", sub: "" });
  });

  it("舊版網址：special→ride、misc→stuff，其他 id 沒變", () => {
    expect(normalizeCategoryParams("special", undefined)).toEqual({ group: "ride", sub: "" });
    expect(normalizeCategoryParams("misc", undefined)).toEqual({ group: "stuff", sub: "" });
    expect(normalizeCategoryParams("pet", undefined)).toEqual({ group: "pet", sub: "" });
  });

  it("不認得的大類丟掉；細類不屬於該大類也丟掉，但保留大類", () => {
    expect(normalizeCategoryParams("nope", "CLAW")).toEqual({ group: "", sub: "" });
    expect(normalizeCategoryParams("armor", "CLAW")).toEqual({ group: "armor", sub: "" });
  });
});
