import { describe, it, expect } from "vitest";
import {
  DEFAULT_ORNAMENT_SLOT,
  rankingPoolLabel,
  rankingPoolOf,
  rankingPoolParams,
  resolveRankingPool,
} from "../item-types";

describe("resolveRankingPool", () => {
  it("座騎、背飾沒有部位，部位參數被忽略", () => {
    expect(resolveRankingPool("HORSE", "ORNAMENT_1")).toEqual({ type: "HORSE", slot: null });
    expect(resolveRankingPool("WING", undefined)).toEqual({ type: "WING", slot: null });
  });

  it("飾品帶合法部位就用它，缺或不合法時用預設右飾", () => {
    expect(resolveRankingPool("ORNAMENT", "ORNAMENT_1")).toEqual({
      type: "ORNAMENT",
      slot: "ORNAMENT_1",
    });
    expect(resolveRankingPool("ORNAMENT", undefined).slot).toBe(DEFAULT_ORNAMENT_SLOT);
    expect(resolveRankingPool("ORNAMENT", "EXTRA_ORNAMENT_1").slot).toBe(DEFAULT_ORNAMENT_SLOT);
    expect(DEFAULT_ORNAMENT_SLOT).toBe("ORNAMENT_3");
  });

  it("類型不合法時退回座騎", () => {
    expect(resolveRankingPool("SWORD", "ORNAMENT_1")).toEqual({ type: "HORSE", slot: null });
    expect(resolveRankingPool(["HORSE"], null)).toEqual({ type: "HORSE", slot: null });
  });
});

describe("rankingPoolOf", () => {
  it("座騎、背飾直接是自己的類型", () => {
    expect(rankingPoolOf({ type: "WING", equip_slot: "WING" })).toEqual({ type: "WING", slot: null });
  });

  it("飾品看部位；外裝不在任何池裡", () => {
    expect(rankingPoolOf({ type: "ORNAMENT", equip_slot: "ORNAMENT_2" })).toEqual({
      type: "ORNAMENT",
      slot: "ORNAMENT_2",
    });
    expect(rankingPoolOf({ type: "ORNAMENT", equip_slot: "EXTRA_ORNAMENT_2" })).toBeNull();
    expect(rankingPoolOf({ type: "ORNAMENT", equip_slot: null })).toBeNull();
  });

  it("其他類型不排行", () => {
    expect(rankingPoolOf({ type: "SWORD", equip_slot: null })).toBeNull();
    expect(rankingPoolOf({ type: null, equip_slot: null })).toBeNull();
  });
});

describe("rankingPoolLabel / rankingPoolParams", () => {
  it("飾品帶部位名稱與參數", () => {
    const pool = { type: "ORNAMENT", slot: "ORNAMENT_1" } as const;
    expect(rankingPoolLabel(pool)).toBe("飾品・左飾");
    expect(rankingPoolParams(pool)).toBe("type=ORNAMENT&slot=ORNAMENT_1");
  });

  it("座騎只有類型", () => {
    const pool = { type: "HORSE", slot: null } as const;
    expect(rankingPoolLabel(pool)).toBe("座騎");
    expect(rankingPoolParams(pool)).toBe("type=HORSE");
  });
});
