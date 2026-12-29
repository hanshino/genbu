import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { DIALOGUE_REWARD_FILTER, getItemDialogueSources } from "../dialogue-rewards";
import { getNpcDetail } from "../npcs";
import { summarizeSourceRoutes } from "@/components/items/item-section-group";

const EMPTY = { npcSources: [], mapSources: [], exchangeUses: [] };
const npcOf = (itemId: number, name: string) =>
  getItemDialogueSources(itemId).npcSources.find((n) => n.npcName === name);
const mapOf = (itemId: number, stageId: number) =>
  getItemDialogueSources(itemId).mapSources.find((s) => s.stageId === stageId);

describe("道具頁：對話給予與兌換", () => {
  it("兌換帶出全部代價（含兄弟 trigger 的），只收銀兩的也帶出", () => {
    const cloak = npcOf(21204, "珍品商人")!.rewards.find((r) => r.costItems.some((c) => c.itemId === 28332))!;
    expect(cloak.qty).toBe(1);
    expect(cloak.costItems.map((c) => [c.itemId, c.qty])).toEqual([[25002, 1], [26096, 50], [28332, 13]]);
    expect(cloak.costItems.every((c) => c.itemName)).toBe(true);
    expect(npcOf(21302, "藏海村馬販子")!.rewards).toContainEqual(
      expect.objectContaining({ costItems: [], costGold: 100000 }),
    );
  });

  it("當代價用的道具列出兌換用途與換到什麼", () => {
    const uses = getItemDialogueSources(28332).exchangeUses;
    expect(uses.map((u) => u.npcName)).toEqual(expect.arrayContaining(["印記商人", "珍品商人"]));
    const rewards = uses.find((u) => u.npcName === "珍品商人")!.rewards;
    const cloak = rewards.find((r) => r.returns.some((i) => i.itemId === 21204));
    expect(cloak?.qty).toBe(13);
  });

  it("任務已涵蓋或禮盒的給予不重複列；標成任務但其實不是的（擲杯聖者給三生石）要保留", () => {
    const remaining = getDb().prepare(`SELECT COUNT(*) AS n FROM dialogue_rewards d
      WHERE ${DIALOGUE_REWARD_FILTER} AND (d.covered_by = 'item_box' OR EXISTS (
        SELECT 1 FROM mission_rewards mr WHERE d.covered_by = 'mission'
          AND mr.is_mission = 1 AND mr.is_gm = 0 AND mr.msg_id = d.msg_id
          AND mr.trigger_idx = d.trigger_idx AND mr.ref_id = d.ref_id AND mr.reward_type = d.reward_type
      ))`).get();
    expect(remaining).toEqual({ n: 0 });
    const npc = npcOf(28581, "擲杯聖者")!;
    expect(npc.npcId).toBeNull();
    expect(npc.rewards).toMatchObject([{ qty: 1, durationMin: null }]);
  });

  it("測試地圖（stage 385 TEST）與 GM 專用的給予被排除，同道具的正常來源保留", () => {
    // grant_id 會隨 DB 重編，從 DB 查出 TEST 圖的 grant。
    const testGrants = (getDb().prepare(
      `SELECT DISTINCT grant_id FROM dialogue_rewards
       WHERE COALESCE(stage_id, entry_stage_id) = 385 AND ref_id = 32857`,
    ).all() as { grant_id: number }[]).map((r) => r.grant_id);
    expect(testGrants.length).toBeGreaterThan(0);
    const { npcSources, mapSources } = getItemDialogueSources(32857);
    expect(mapSources.some((m) => m.stageId === 385)).toBe(false);
    expect(npcSources.map((n) => n.npcName)).toEqual(["神秘道人"]);
    const grants = npcSources.flatMap((n) => n.rewards).map((r) => r.grantId);
    expect(grants.filter((g) => testGrants.includes(g))).toEqual([]);
    expect(getItemDialogueSources(20045)).toEqual(EMPTY); // GM MSG39 專用
  });

  it("地圖事件：區域觸發、怪物死亡觸發（限時），沒有 NPC 的對話歸到進入的地圖", () => {
    const zone = mapOf(24200, 317)!;
    expect(zone).toMatchObject({ stageKind: "stage", stageName: "玄謎窟盡頭" });
    expect(zone.rewards[0].triggers).toEqual([{ bind: "zone", monsterId: null, monsterName: null }]);
    expect(mapOf(24440, 307)!.rewards).toContainEqual(expect.objectContaining({
      qty: 1, durationMin: 3, triggers: [{ bind: "death", monsterId: 8136, monsterName: "●金牌木頭人" }],
    }));
    expect(mapOf(24091, 1501)).toMatchObject({ stageKind: "sestage", stageName: "愛的試煉場" });
  });

  it("同一事件由多隻怪觸發時只列一筆，保留每隻怪", () => {
    const rewards = mapOf(24496, 1901)!.rewards;
    expect(rewards).toHaveLength(1);
    expect(rewards[0].triggers.map((t) => t.monsterId)).toEqual([13508, 13509, 13510]);
  });

  it("入口未明的對話仍顯示，摘要也不是空的", () => {
    expect(getItemDialogueSources(22246).npcSources).toContainEqual(expect.objectContaining({ npcId: null, orphan: true }));
    expect(summarizeSourceRoutes({ drops: 0, shops: 0, compounds: 0, otherDialogues: true })).toBeTruthy();
  });

  it("取得途徑摘要：只列有的途徑並帶數量，全部沒有時是 null", () => {
    const none = { drops: 0, shops: 0, compounds: 0 };
    expect(summarizeSourceRoutes(none)).toBeNull();
    expect(summarizeSourceRoutes({ drops: 1, shops: 2, compounds: 3 })).toBe(
      "怪物掉落（1 隻） · 商店販售（2 家） · 煉化配方（3 條）",
    );
    expect(
      summarizeSourceRoutes({ ...none, missions: 1, npcDialogues: 2, mapEvents: 3, boxes: 4, mysteryBoxes: 5 }),
    ).toBe("任務獎勵（1 個） · NPC 對話（2 位） · 地圖事件（3 張地圖） · 禮盒（4 種） · 隨機寶箱（5 種）");
  });

  it("NPC 連結連得到詳情頁，查無道具回空", () => {
    const npc = npcOf(28954, "掃地僧")!;
    expect(getNpcDetail(npc.npcId!)?.name).toBe("掃地僧");
    expect(getItemDialogueSources(999999999)).toEqual(EMPTY);
  });
});
