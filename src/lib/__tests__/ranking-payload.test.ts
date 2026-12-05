import { describe, it, expect } from "vitest";
import {
  RANKING_ITEM_COLUMNS,
  packRankingItems,
  unpackRankingItems,
  type RankingItem,
} from "../ranking-payload";

function makeItem(overrides: Partial<RankingItem>): RankingItem {
  const base = Object.fromEntries(RANKING_ITEM_COLUMNS.map((c) => [c, 0])) as unknown as RankingItem;
  return { ...base, name: "測試座騎", type: "HORSE", equip_slot: null, ...overrides };
}

describe("ranking payload", () => {
  it("省略 0 值欄位，但保留 id、字串與 null", () => {
    const [packed] = packRankingItems([makeItem({ id: 0, level: 60, str: 12 })]);
    expect(packed).toEqual({
      id: 0,
      name: "測試座騎",
      type: "HORSE",
      equip_slot: null,
      level: 60,
      str: 12,
    });
  });

  it("解包後與原物件完全相同（含負值）", () => {
    const items = [
      makeItem({ id: 1, level: 80, hp: 1500, dodge: -3 }),
      makeItem({ id: 2, equip_slot: "ORNAMENT_3", type: "ORNAMENT", min_damage: 4 }),
    ];
    expect(unpackRankingItems(packRankingItems(items))).toEqual(items);
  });

  it("一般裝備的序列化大小明顯變小", () => {
    const items = Array.from({ length: 50 }, (_, i) => makeItem({ id: i, level: 60, str: 5 }));
    const full = JSON.stringify(items).length;
    const packed = JSON.stringify(packRankingItems(items)).length;
    expect(packed).toBeLessThan(full / 3);
  });
});
