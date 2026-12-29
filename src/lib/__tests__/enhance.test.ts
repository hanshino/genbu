import { expect, it } from "vitest";
import {
  ENHANCE_ATTR_KEYS,
  decodeEnhance,
  encodeEnhance,
  formatEnhance,
  parseEnhance,
  suggestEnhance,
} from "@/lib/enhance";
import { ENHANCEMENT_ATTR_KEYS } from "@/lib/queries/compound";

it("屬性清單跟 compounds 那份是同一組", () => {
  expect([...ENHANCE_ATTR_KEYS].sort()).toEqual([...ENHANCEMENT_ATTR_KEYS].sort());
});

it("編碼轉成中文與數值；認不得的解析成 null，顯示時原樣吐回", () => {
  expect(parseEnhance("matk:8")).toEqual({ key: "matk", label: "內勁", value: 8 });
  for (const code of ["nope:8", "matk:0", "matk:-3", "matk:1.5", "matk", "matk:abc", ""]) {
    expect(parseEnhance(code), code).toBeNull();
  }
  expect(formatEnhance("hit:7")).toBe("命中 +7");
  expect(formatEnhance("???")).toBe("???");
});

it("逗號串接來回一致，空值當成沒強化，壞掉的段落丟掉", () => {
  expect(decodeEnhance("matk:8,爛資料,hit:7")).toEqual(["matk:8", "hit:7"]);
  expect(encodeEnhance(["matk:8", "nope:1", "hit:7"])).toBe("matk:8,hit:7");
  for (const empty of [null, ""]) expect(decodeEnhance(empty)).toEqual([]);
  expect(encodeEnhance([])).toBeNull();
});

it("建議：名稱加數值給編碼，只有名稱給提示，選過的不再出現", () => {
  for (const text of ["內勁8", "內勁 +8"]) expect(suggestEnhance(text).codes).toEqual(["matk:8"]);
  expect(suggestEnhance("內")).toEqual({ codes: [], labels: ["內勁", "內力"] });
  expect(suggestEnhance("內", ["matk:8"]).labels).toEqual(["內力"]);
  for (const text of ["", "香蕉9"]) expect(suggestEnhance(text)).toEqual({ codes: [], labels: [] });
});
