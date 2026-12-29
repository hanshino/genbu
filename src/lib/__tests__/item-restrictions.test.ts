import { expect, it } from "vitest";
import { itemRestrictions } from "@/lib/item-restrictions";
import { getItemById, getItems } from "@/lib/queries/items";

it("限制標示：英之勾玉、超時空御守不可交易；沒有限制的不列", () => {
  const of = (id: number) => itemRestrictions(getItemById(id)!);
  expect([50158, 50065].map(of)).toEqual([["不可交易"], ["不可交易"]]);
  expect(of(22387)).toEqual([]);
});

it("只看可交易：不可交易的道具不在結果裡", () => {
  const ids = (tradable: boolean) => getItems({ search: "英之勾玉", tradable, pageSize: 100 }).items.map((i) => i.id);
  expect(ids(false)).toContain(50158);
  expect(ids(true)).not.toContain(50158);
});
