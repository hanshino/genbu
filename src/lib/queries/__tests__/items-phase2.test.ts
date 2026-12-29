import { describe, it, expect } from "vitest";
import { getItemsByType, getItemsByIds, getItemRandsByIds, getItems } from "../items";
import { ORNAMENT_SLOTS } from "@/lib/constants/item-types";

describe("getItemsByType", () => {
  it("只帶排行需要的欄位", () => {
    const sample = getItemsByType("HORSE")[0];
    expect(sample).not.toHaveProperty("picture");
    expect(sample).not.toHaveProperty("summary");
    expect(typeof sample.str).toBe("number");
  });

  it("飾品可依部位篩選，不給部位時是三個部位的聯集、不含外裝", () => {
    const bySlot = ORNAMENT_SLOTS.map((slot) => {
      const rows = getItemsByType("ORNAMENT", slot);
      expect(rows.length, slot).toBeGreaterThan(0);
      expect(rows.every((r) => r.equip_slot === slot), slot).toBe(true);
      return rows;
    });
    const ids = (rows: { id: number }[]) => rows.map((r) => r.id).sort((a, b) => a - b);
    expect(ids(getItemsByType("ORNAMENT"))).toEqual(ids(bySlot.flat()));
  });

  it("飾品以外的類型不受部位參數影響", () => {
    expect(getItemsByType("WING", "ORNAMENT_3")).toEqual(getItemsByType("WING"));
  });
});

describe("getItemsByIds / getItemRandsByIds", () => {
  it("只回指定的道具；空陣列不查詢", () => {
    expect(getItemsByIds([20001, 999999999]).map((item) => item.id)).toEqual([20001]);
    expect(getItemRandsByIds([20001]).length).toBeGreaterThan(0);
    expect(getItemsByIds([])).toEqual([]);
    expect(getItemRandsByIds([])).toEqual([]);
  });
});

describe("getItems — sort", () => {
  // walk_speed、extra_def 的 DB 欄名和 Item 的欄名不同
  it.each([
    ["level", "level"],
    ["id", "id"],
    ["atk", "atk"],
    ["walk_speed", "speed"],
  ] as const)("依 %s 雙向排序", (sortBy, field) => {
    const sorted = (sortDir: "asc" | "desc") =>
      getItems({ sortBy, sortDir, pageSize: 50 }).items.map((i) => i[field]);
    const [asc, desc] = [sorted("asc"), sorted("desc")];
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    expect(desc[0]).toBeGreaterThan(asc[0]);
  });

  it("數值欄的 0（＝沒有這個數值）不論方向都排最後", () => {
    for (const sortDir of ["asc", "desc"] as const) {
      const first = getItems({ sortBy: "extra_def", sortDir, pageSize: 100 });
      expect(first.items.every((i) => i.def > 0)).toBe(true);
      const last = getItems({ sortBy: "extra_def", sortDir, page: first.totalPages, pageSize: 100 });
      expect(last.items.every((i) => i.def === 0)).toBe(true);
    }
  });

  it("不在允許清單的排序欄退回預設順序", () => {
    const invalid = getItems({ sortBy: "'; DROP TABLE items; --", pageSize: 20 });
    expect(invalid.items).toEqual(getItems({ pageSize: 20 }).items);
  });
});
