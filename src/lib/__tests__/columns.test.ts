import { expect, it } from "vitest";
import { defineColumnSet, parseColumns, isDefaultColumns, resolveColumns } from "../columns";
import {
  DEFAULT_SKILL_COLUMNS,
  isDefaultSkillColumns,
  parseSkillColumns,
} from "../constants/skill-columns";

const SET = defineColumnSet({
  cookie: "test_cols",
  base: [
    { key: "id", label: "編號" },
    { key: "level", label: "等級" },
  ],
  numeric: [
    { key: "atk", label: "物攻" },
    { key: "hp", label: "體力" },
  ],
});

it("不認得的欄位丟掉、照定義順序排；一個都不剩回 null", () => {
  expect(parseColumns(SET, "hp,bogus,id")).toEqual(["id", "hp"]);
  expect([parseColumns(SET, ""), parseColumns(SET, "bogus")]).toEqual([null, null]);
  expect(parseSkillColumns("range,bogus,id")).toEqual(["id", "range"]);
});

it("判斷是不是預設欄位時不看順序", () => {
  expect(isDefaultColumns(SET, ["level", "id"])).toBe(true);
  expect(isDefaultColumns(SET, ["id"])).toBe(false);
  expect(isDefaultSkillColumns([...DEFAULT_SKILL_COLUMNS].reverse())).toBe(true);
});

it("網址優先，其次 cookie，最後預設；無效的那層略過", () => {
  expect(resolveColumns(SET, "atk", "hp")).toEqual(["atk"]);
  expect(resolveColumns(SET, "bogus", "hp")).toEqual(["hp"]);
  expect(resolveColumns(SET, undefined, "nope")).toEqual(["id", "level"]);
});
