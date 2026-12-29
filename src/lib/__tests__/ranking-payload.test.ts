import { it, expect } from "vitest";
import {
  RANKING_ITEM_COLUMNS,
  packRankingItems,
  unpackRankingItems,
  type RankingItem,
} from "../ranking-payload";

function makeItem(overrides: Partial<RankingItem>): RankingItem {
  const base = Object.fromEntries(
    RANKING_ITEM_COLUMNS.map((c) => [c, 0]),
  ) as unknown as RankingItem;
  return { ...base, name: "測試座騎", type: "HORSE", equip_slot: null, ...overrides };
}

it("打包省略 0 值欄位，但保留 id、字串與 null；解包後完全相同（含負值）", () => {
  const text = { name: "測試座騎", type: "HORSE", equip_slot: null };
  const items = [
    makeItem({ id: 0, level: 60, dodge: -3 }),
    makeItem({ id: 2, equip_slot: "ORNAMENT_3", type: "ORNAMENT", min_damage: 4 }),
  ];
  const packed = packRankingItems(items);
  expect(packed[0]).toEqual({ ...text, id: 0, level: 60, dodge: -3 });
  expect(unpackRankingItems(packed)).toEqual(items);
});
