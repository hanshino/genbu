import { describe, expect, it } from "vitest";
import { getStageEntryLevels } from "../stage-entry-level";

// 真實資料（tthol.sqlite，read-only）。
describe("getStageEntryLevels", () => {
  it("城鎮 1 級就到得了", () => {
    expect(getStageEntryLevels().get(1)).toBe(1);
  });

  it.each([
    [70, "天外天三號道", 12],
    [69, "練功窟五層", 48],
    [86, "地靈宮右迴廊", 48],
    [103, "渾沌洞窟五層", 50],
    [46, "丹霞嶺", 56],
  ])("%i %s 要 %i 級", (stageId, _name, level) => {
    expect(getStageEntryLevels().get(stageId)).toBe(level);
  });

  it("只能靠 NPC 傳送的地圖不在結果裡", () => {
    expect(getStageEntryLevels().has(322)).toBe(false);
  });
});
