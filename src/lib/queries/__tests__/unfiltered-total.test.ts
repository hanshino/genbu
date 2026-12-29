import { describe, it, expect } from "vitest";
import { getItems } from "../items";
import { getSkills } from "../magic";
import { getMonsters } from "../monsters";

// unfilteredTotal 只在「有套篩選 + 篩完 0 筆」時才算，用來讓空狀態說出
// 「是篩選擋掉的，清掉會有 N 筆」。其餘情況必須是 undefined（不多跑 count）。
const NONE = "zzz這串不可能存在zzz";

describe("unfilteredTotal", () => {
  it.each([
    [
      "items",
      (search: string, filter?: string) => getItems({ search, type: filter, pageSize: 1 }),
      "極品",
    ],
    [
      "skills",
      (search: string, filter?: string) => getSkills({ search, clan: filter, pageSize: 1 }),
      "刀",
    ],
    [
      "monsters",
      (search: string, filter?: string) => getMonsters({ search, elemental: filter, pageSize: 1 }),
      "蛇",
    ],
  ] as const)("%s：只有篩選把結果篩光時才回報未篩選的筆數", (_name, query, keyword) => {
    const unfiltered = query(keyword);
    expect(unfiltered.total).toBeGreaterThan(0);
    expect(unfiltered.unfilteredTotal).toBeUndefined();
    expect(query(NONE)).toMatchObject({ total: 0, unfilteredTotal: undefined });
    expect(query(keyword, NONE)).toMatchObject({ total: 0, unfilteredTotal: unfiltered.total });
  });
});
