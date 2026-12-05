import { describe, it, expect } from "vitest";
import { getItemsByType, getItemsByIds, getItemRandsByIds, getItems } from "../items";
import { getDb } from "@/lib/db";
import { ORNAMENT_SLOTS } from "@/lib/constants/item-types";

describe("getItemsByType", () => {
  it("returns 座騎 rows with only ranking columns", () => {
    const rows = getItemsByType("HORSE");
    expect(rows.length).toBeGreaterThan(0);
    const sample = rows[0] as Record<string, unknown>;
    expect(sample.picture).toBeUndefined(); // trimmed
    expect(sample.summary).toBeUndefined(); // trimmed
    expect(typeof sample.str).toBe("number"); // kept
  });

  it("飾品給部位時只回那個部位", () => {
    for (const slot of ORNAMENT_SLOTS) {
      const rows = getItemsByType("ORNAMENT", slot);
      expect(rows.length, slot).toBeGreaterThan(0);
      expect(rows.every((r) => r.equip_slot === slot), slot).toBe(true);
    }
  });

  it("飾品不給部位時是三個部位的聯集，不含外裝", () => {
    const all = getItemsByType("ORNAMENT");
    const bySlot = ORNAMENT_SLOTS.flatMap((s) => getItemsByType("ORNAMENT", s));
    expect(new Set(all.map((r) => r.id))).toEqual(new Set(bySlot.map((r) => r.id)));
    expect(all.some((r) => r.equip_slot?.startsWith("EXTRA_"))).toBe(false);
    // 外裝真的存在於 DB，排除才有意義（獨立 COUNT，不寫死筆數）
    const extra = getDb()
      .prepare(
        "SELECT COUNT(*) AS n FROM items WHERE type_name = 'ORNAMENT' AND equip_slot LIKE 'EXTRA_%'",
      )
      .get() as { n: number };
    expect(extra.n).toBeGreaterThan(0);
  });

  it("座騎、背飾不受部位參數影響", () => {
    const n = (getDb()
      .prepare("SELECT COUNT(*) AS n FROM items WHERE type_name = 'WING'")
      .get() as { n: number }).n;
    expect(getItemsByType("WING")).toHaveLength(n);
    expect(getItemsByType("WING", "ORNAMENT_3")).toHaveLength(n);
  });
});

describe("getItemsByIds / getItemRandsByIds", () => {
  it("returns empty arrays for empty input", () => {
    expect(getItemsByIds([])).toEqual([]);
    expect(getItemRandsByIds([])).toEqual([]);
  });

  it("round-trips at least one 座騎 with its rand rows", () => {
    const [first] = getItemsByType("HORSE");
    expect(first).toBeDefined();
    const full = getItemsByIds([first.id]);
    expect(full).toHaveLength(1);
    expect(full[0].id).toBe(first.id);
    const rands = getItemRandsByIds([first.id]);
    // Not every item has rand rows; just assert the call succeeded and
    // returned an array.
    expect(Array.isArray(rands)).toBe(true);
  });
});

describe("getItems — sort", () => {
  it("sorts by level ascending", () => {
    const result = getItems({ sortBy: "level", sortDir: "asc", pageSize: 20 });
    expect(result.items.length).toBeGreaterThan(0);
    const levels = result.items.map((i) => i.level);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    }
    const ascFirstId = result.items[0].id;
    const descResult = getItems({ sortBy: "level", sortDir: "desc", pageSize: 20 });
    expect(ascFirstId).not.toBe(descResult.items[0].id);
  });

  it("sorts by level descending", () => {
    const result = getItems({ sortBy: "level", sortDir: "desc", pageSize: 20 });
    const levels = result.items.map((i) => i.level);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeLessThanOrEqual(levels[i - 1]);
    }
  });

  it("sorts by id ascending", () => {
    const result = getItems({ sortBy: "id", sortDir: "asc", pageSize: 20 });
    const ids = result.items.map((i) => i.id);
    for (let i = 1; i < ids.length; i++) {
      expect(ids[i]).toBeGreaterThanOrEqual(ids[i - 1]);
    }
    const defaultIds = getItems({ pageSize: 20 }).items.map((i) => i.id);
    const ascIds = result.items.map((i) => i.id);
    expect(ascIds).not.toEqual(defaultIds);
  });

  it("ignores invalid sortBy and falls back to default order", () => {
    const defaultResult = getItems({ pageSize: 20 });
    const invalidResult = getItems({ sortBy: "'; DROP TABLE items; --", pageSize: 20 });
    expect(invalidResult.items.map((i) => i.id)).toEqual(defaultResult.items.map((i) => i.id));
  });
});

describe("getItems — numeric stat columns", () => {
  const isSorted = (v: number[], dir: "asc" | "desc") =>
    v.every((x, i) => i === 0 || (dir === "asc" ? x >= v[i - 1] : x <= v[i - 1]));

  it("sorts by atk in both directions; 0 (= 無此數值) never comes first", () => {
    for (const sortDir of ["asc", "desc"] as const) {
      const atk = getItems({ sortBy: "atk", sortDir, pageSize: 100 }).items.map((i) => i.atk);
      expect(atk.every((v) => v > 0)).toBe(true);
      expect(isSorted(atk, sortDir)).toBe(true);
    }
    const top = getItems({ sortBy: "atk", sortDir: "desc", pageSize: 1 }).items[0].atk;
    const bottom = getItems({ sortBy: "atk", sortDir: "asc", pageSize: 1 }).items[0].atk;
    expect(top).toBeGreaterThan(bottom);
  });

  it("puts 0 last in both directions (page boundary between >0 and 0)", () => {
    for (const sortDir of ["asc", "desc"] as const) {
      const { totalPages } = getItems({ sortBy: "extra_def", sortDir, pageSize: 100 });
      const tail = getItems({ sortBy: "extra_def", sortDir, page: totalPages, pageSize: 100 });
      // 新 schema 欄位經 alias 對回 Item.def
      expect(tail.items.every((i) => i.def === 0)).toBe(true);
    }
  });

  it("sorts renamed columns by the real DB column (walk_speed → Item.speed)", () => {
    const speeds = getItems({ sortBy: "walk_speed", sortDir: "desc", pageSize: 50 }).items.map(
      (i) => i.speed,
    );
    expect(speeds[0]).toBeGreaterThan(0);
    expect(isSorted(speeds, "desc")).toBe(true);
  });
});
