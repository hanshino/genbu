import { it, expect } from "vitest";
import {
  DEFAULT_ORNAMENT_SLOT,
  rankingPoolLabel,
  rankingPoolOf,
  rankingPoolParams,
  resolveRankingPool,
} from "../item-types";

const HORSE = { type: "HORSE", slot: null } as const;
const LEFT = { type: "ORNAMENT", slot: "ORNAMENT_1" } as const;

it("網址參數：座騎、背飾忽略部位；飾品部位不合法用預設；類型不合法退回座騎", () => {
  expect(resolveRankingPool("HORSE", "ORNAMENT_1")).toEqual(HORSE);
  expect(resolveRankingPool("WING", undefined)).toEqual({ type: "WING", slot: null });
  expect(resolveRankingPool("ORNAMENT", "ORNAMENT_1")).toEqual(LEFT);
  for (const slot of [undefined, "EXTRA_ORNAMENT_1"]) {
    expect(resolveRankingPool("ORNAMENT", slot).slot).toBe(DEFAULT_ORNAMENT_SLOT);
  }
  expect(resolveRankingPool("SWORD", "ORNAMENT_1")).toEqual(HORSE);
  expect(resolveRankingPool(["HORSE"], null)).toEqual(HORSE);
});

it("道具屬於哪個池：飾品看部位；外裝和其他類型不排行", () => {
  expect(rankingPoolOf({ type: "WING", equip_slot: "WING" })).toEqual({ type: "WING", slot: null });
  expect(rankingPoolOf({ type: "ORNAMENT", equip_slot: "ORNAMENT_1" })).toEqual(LEFT);
  for (const [type, equip_slot] of [["ORNAMENT", "EXTRA_ORNAMENT_2"], ["ORNAMENT", null], ["SWORD", null], [null, null]]) {
    expect(rankingPoolOf({ type, equip_slot }), `${type} ${equip_slot}`).toBeNull();
  }
});

it("名稱與網址參數：飾品帶部位，座騎只有類型", () => {
  expect([rankingPoolLabel(LEFT), rankingPoolParams(LEFT)]).toEqual(["飾品・左飾", "type=ORNAMENT&slot=ORNAMENT_1"]);
  expect([rankingPoolLabel(HORSE), rankingPoolParams(HORSE)]).toEqual(["座騎", "type=HORSE"]);
});
