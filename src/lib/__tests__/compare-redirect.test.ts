import { describe, it, expect } from "vitest";
import { compareRedirectTarget } from "@/lib/compare-redirect";
import { getItemById } from "@/lib/queries/items";

describe("compareRedirectTarget（舊比較頁網址轉到排行）", () => {
  it("第一件當基準、轉到它那個部位的排行", () => {
    expect(getItemById(52701)?.type).toBe("HORSE");
    expect(compareRedirectTarget({ ids: "52701,50682" })).toBe("/ranking?type=HORSE&base=52701&highlight=52701");
  });

  it("飾品帶部位", () => {
    const item = getItemById(53450)!;
    expect(item.type).toBe("ORNAMENT");
    expect(compareRedirectTarget({ ids: "53450" })).toBe(
      `/ranking?type=ORNAMENT&slot=${item.equip_slot}&base=53450&highlight=53450`,
    );
  });

  it("沒有可用的 ids：照 type 轉，type 也不對就到排行首頁", () => {
    expect(compareRedirectTarget({ type: "WING" })).toBe("/ranking?type=WING");
    expect(compareRedirectTarget({ ids: "abc", type: "nope" })).toBe("/ranking");
    expect(compareRedirectTarget({ ids: "999999999" })).toBe("/ranking");
    expect(compareRedirectTarget({})).toBe("/ranking");
  });
});
