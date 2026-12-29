import { describe, expect, it } from "vitest";
import { getHeroes } from "../heroes";
import { getHeroTokenSources } from "../mission-logic";
import { getDb } from "@/lib/db";

describe("getHeroTokenSources（英雄頁符令來源）", () => {
  it("列出給符令的禮盒，含數量與選項路徑；不存在的英雄回空陣列", () => {
    expect(getHeroTokenSources(1)).toContainEqual(
      { kind: "box", id: 31445, name: "小魚兒符令", qty: 50, choicePath: "用50枚小花金幣試試看" },
    );
    expect(getHeroTokenSources(999999)).toEqual([]);
  });

  it("全部英雄的禮盒來源不漏列、不重複", () => {
    const boxes = getHeroes().flatMap((h) => getHeroTokenSources(h.id)).filter((s) => s.kind === "box");
    const { c } = getDb()
      .prepare(
        `SELECT COUNT(*) AS c FROM item_box_rewards ibr JOIN hero_codes hc ON hc.id = ibr.ref_id
         WHERE ibr.is_gm = 0 AND ibr.reward_type = 'hero_token'`,
      )
      .get() as { c: number };
    expect(boxes).toHaveLength(c);
  });
});
