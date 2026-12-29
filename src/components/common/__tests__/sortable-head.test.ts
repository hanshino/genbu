import { it, expect } from "vitest";
import { nextSortHref } from "../sortable-head";

it("排序循環：未排序 → asc → desc → 還原；換欄從 asc 開始；丟掉 page、保留其他參數", () => {
  const next = (query: string, column = "level") => {
    const params = new URLSearchParams(query);
    const dir = params.get("sortDir") as "asc" | "desc" | null;
    return nextSortHref(query, "/items", column, params.get("sortBy") ?? undefined, dir ?? undefined);
  };
  expect(next("search=foo&page=5")).toBe("/items?search=foo&sortBy=level&sortDir=asc");
  expect(next("sortBy=level&sortDir=asc")).toBe("/items?sortBy=level&sortDir=desc");
  expect(next("sortBy=level&sortDir=desc")).toBe("/items");
  expect(next("sortBy=level&sortDir=desc", "weight")).toBe("/items?sortBy=weight&sortDir=asc");
});
