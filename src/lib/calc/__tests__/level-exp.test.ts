import { expect, it } from "vitest";
import { expPercent } from "../level-exp";

it("等級差的經驗比例：怪比較高或差 3 級內全拿，差 4 級起遞減，差 10 級以上沒有", () => {
  const at = (gap: number) => expPercent(50, 50 - gap);
  expect([-5, 0, 3, 4, 5, 6, 7, 8, 9, 10, 30].map(at)).toEqual([100, 100, 100, 95, 90, 80, 70, 55, 40, 0, 0]);
});
