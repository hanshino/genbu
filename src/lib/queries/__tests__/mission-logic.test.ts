import { describe, expect, it } from "vitest";
import { getItemBoxRewards, getMissionLogic } from "../mission-logic";
import { getDb } from "@/lib/db";
import { gameTextPlain } from "@/lib/format/game-text";

const conditions = (missionId: number) =>
  getMissionLogic(missionId).requirementGroups.flatMap((group) => group.conditions);

describe("getMissionLogic", () => {
  it("801「如假似真」：完成 NPC、獎勵、交付與流程步驟", () => {
    const logic = getMissionLogic(801);
    expect(logic.completeNpcs).toContain("明若蘭");
    expect(logic.rewards.find((r) => r.resolved.itemName === "魂回禮盒")?.qty).toBe(1);
    expect(logic.deliveries.find((r) => r.resolved.itemName === "熱水")?.qty).toBe(1);
    expect(logic.flow.map((f) => f.step)).toEqual(
      expect.arrayContaining([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    );
  });

  it("15026「辛蕊伴隨」：條件分組、摘要、技能與拒絕對話；對話保留 FONT 原文", () => {
    const logic = getMissionLogic(15026);
    expect(logic.requirementGroups).toHaveLength(2);
    const all = conditions(15026);
    expect(all.filter((c) => c.kind === "charisma").map((c) => c.a1)).toEqual(
      expect.arrayContaining([1800, 4300]),
    );
    expect(all.map((c) => c.summary)).toEqual(expect.arrayContaining(["外功>=25", "身法>=18"]));
    expect(all.find((c) => c.kind === "skill")?.skill).toEqual({
      magicId: 112,
      level: 6,
      magicName: "星雲劍法",
    });
    expect(all.map((c) => c.rejectText && gameTextPlain(c.rejectText))).toContain("想為我分憂？！");
    const dialogue = logic.flow.find((f) => f.step === 15)!.dialogue!;
    expect(dialogue).toContain("<FONT");
    expect(gameTextPlain(dialogue)).toContain("（攸關性命，我當然再清楚不過啦！）");
    expect(gameTextPlain(dialogue)).not.toContain("<");
  });

  it("10011「清官難斷家務事」：兩種結局的獎勵分成兩組，不併成全拿", () => {
    const exp = getMissionLogic(10011).rewardGroups.map(
      (group) => group.find((r) => r.type === "exp")?.qty,
    );
    expect(exp.sort()).toEqual([4500, 4800]);
  });

  it("a0 = 5 的門派條件是「不是」，不當成門派限定；性別、寵物等級寫成白話", () => {
    // 任務 id 從資料找，改版重編也不怕。
    const texts = (op: number) => {
      const ids = getDb()
        .prepare(
          `SELECT DISTINCT mission_id FROM mission_requirements
           WHERE op = ? AND is_gm = 0 AND is_mission = 1`,
        )
        .pluck()
        .all(op) as number[];
      return new Set(ids.flatMap(conditions).filter((c) => c.op === op).map((c) => c.summary));
    };
    expect([...texts(2)]).toEqual(expect.arrayContaining(["門派不是移花宮", "門派是天外天"]));
    expect(texts(3)).toEqual(new Set(["男性角色", "女性角色"]));
    expect(texts(72)).toContain("出戰寵物等級 ≥ 140");
  });
});

describe("getItemBoxRewards", () => {
  it("24221 魂回禮盒：一組開箱，含數量與限時道具", () => {
    const grants = getItemBoxRewards(24221);
    expect(grants).toHaveLength(1);
    const byName = new Map(grants[0].rewards.map((r) => [r.resolved.itemName, r]));
    expect(byName.get("賞善輕功丹")?.qty).toBe(5);
    expect(byName.get("急速便鞋")).toMatchObject({ type: "timed_item", durationMin: 7200 });
  });

  it("31067 新手成年禮盒：四組擇一，各帶 choicePath", () => {
    const grants = getItemBoxRewards(31067);
    expect(grants).toHaveLength(4);
    expect(grants.every((grant) => grant.choicePath !== null)).toBe(true);
  });
});
