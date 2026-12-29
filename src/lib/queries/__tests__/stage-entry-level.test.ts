import { expect, it } from "vitest";
import { getStageEntryLevels } from "../stage-entry-level";

it("getStageEntryLevels：城鎮 1 級就到，沿路的門檻會累積，只能靠 NPC 傳送的不列", () => {
  const levels = getStageEntryLevels();
  expect(levels.get(1)).toBe(1);
  expect(levels.get(70)).toBe(12); // 天外天三號道
  expect(levels.get(103)).toBe(50); // 渾沌洞窟五層
  expect(levels.get(46)).toBe(56); // 丹霞嶺
  expect(levels.has(322)).toBe(false);
  expect(getStageEntryLevels()).toBe(levels); // 整個 process 只算一次
});
