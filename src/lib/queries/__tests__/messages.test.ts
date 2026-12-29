import { describe, expect, it } from "vitest";
import { getMissionDialogue } from "../messages";

describe("getMissionDialogue", () => {
  it("任務 801 帶事件類型與步驟", () => {
    const events = getMissionDialogue(801).flatMap((g) => g.entries.flatMap((e) => e.events));
    expect(events.some((e) => e.event === "complete")).toBe(true);
    expect(events.some((e) => e.step === 8)).toBe(true);
  });

  it("不洩漏 GM 專用的對話（任務 1 的 file 39 只有 is_gm=1 的重置事件）", () => {
    const fileNos = getMissionDialogue(1).map((g) => g.fileNo);
    expect(fileNos).toContain(12);
    expect(fileNos).not.toContain(39);
  });
});
