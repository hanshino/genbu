import { expect, it } from "vitest";
import { gameIntervalNote } from "../skill-detail";

it("遊戲只留一位小數且捨去；整百毫秒跟遊戲一致，不補說明", () => {
  expect([450, 1550, 2050, 400].map(gameIntervalNote)).toEqual([
    "遊戲顯示 0.4 秒",
    "遊戲顯示 1.5 秒",
    "遊戲顯示 2 秒",
    null,
  ]);
});
