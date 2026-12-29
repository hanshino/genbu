import { describe, it, expect } from "vitest";
import { getMissionLogic, getNpcImagesByName } from "../mission-logic";
import { getMissionDialogue } from "../messages";

describe("任務 NPC 立繪（依名字對 npc）", () => {
  it("交付與流程 NPC 都有對照；同名多筆 npc 時取有圖的那筆（家族總管）", () => {
    expect(getMissionLogic(801).npcImages["明若蘭"]?.url).toMatch(/^https:\/\//);
    const logic = getMissionLogic(17002);
    expect(logic.npcImages["家族總管"]?.url).toMatch(/^https:\/\//);
    for (const f of logic.flow) for (const n of f.npcs) expect(logic.npcImages).toHaveProperty([n]);
  });

  it("查無的名字回 null，空清單回空 Map", () => {
    expect(getNpcImagesByName(["不存在的NPC名字__x"]).get("不存在的NPC名字__x")).toBeNull();
    expect(getNpcImagesByName([]).size).toBe(0);
  });

  it("對話的說話者帶立繪；對不到 npc 的與系統訊息是 null", () => {
    const entries = getMissionDialogue(801).flatMap((g) => g.entries);
    expect(entries.find((e) => e.speaker === "陸天灝")?.speakerImage?.url).toMatch(/^https:\/\//);
    expect(entries.find((e) => e.speaker === "陸奕擎")?.speakerImage).toBeNull();
    for (const e of entries) if (!e.speaker) expect(e.speakerImage).toBeNull();
  });
});
