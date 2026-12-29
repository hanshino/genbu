import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { getItemRollCounts } from "../items";

// 真實資料（tthol.sqlite，read-only）。
describe("getItemRollCounts", () => {
  it("有次數資料的裝備：隨機屬性條數與煉化次數照表", () => {
    const row = getDb()
      .prepare(
        `SELECT item_id, mod_count_min, mod_count_max, comp_count_min, comp_count_max
         FROM item_rand_counts
         WHERE mod_count_max > mod_count_min AND comp_count_max IS NOT NULL LIMIT 1`,
      )
      .get() as Record<string, number>;
    expect(getItemRollCounts(row.item_id)).toEqual({
      randomLines: { min: row.mod_count_min, max: row.mod_count_max },
      refineSlots: { min: row.comp_count_min, max: row.comp_count_max },
    });
  });

  it("沒有次數資料的道具：煉化次數退回 compound_number", () => {
    const row = getDb()
      .prepare(
        `SELECT id, compound_number AS n FROM items
         WHERE compound_number > 0 AND id NOT IN (SELECT item_id FROM item_rand_counts) LIMIT 1`,
      )
      .get() as { id: number; n: number };
    expect(getItemRollCounts(row.id)).toEqual({
      randomLines: null,
      refineSlots: { min: row.n, max: row.n },
    });
  });

  it("查無道具時不能煉化", () => {
    expect(getItemRollCounts(-1)).toEqual({ randomLines: null, refineSlots: { min: 0, max: 0 } });
  });
});
