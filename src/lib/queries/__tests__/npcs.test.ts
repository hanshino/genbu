import { describe, it, expect } from "vitest";
import { getNpcImage } from "../images";
import { getNpcPlacementsForStage } from "../maps";
import { getNpcDetail, searchNpcs } from "../npcs";

const DISGUISE_MASTER = 6712;
const MONSTER = 5970; // ●影修羅

const byName = (name: string) => searchNpcs(name).find((npc) => npc.name === name)!;

describe("npcs.ts 查詢（真實資料庫）", () => {
  it("易容師：查詢字串去空白，地圖去重並依 kind 與 id 排序", () => {
    const summary = searchNpcs("  易容師  ").find((npc) => npc.id === DISGUISE_MASTER)!;
    const detail = getNpcDetail(DISGUISE_MASTER)!;
    const mapNames = ["莫愁谷村莊", "飛雁山莊中庭", "天外天境", "洛陽外城", "成都太城"];
    expect(detail.maps.map((map) => map.stageId)).toEqual([2, 12, 30, 51, 54]);
    expect(detail.maps.map((map) => map.stageName)).toEqual(mapNames);
    expect(summary).toMatchObject({ memberIds: [DISGUISE_MASTER], mapCount: 5, mapNames });
    expect(summary.image).toEqual(getNpcImage(DISGUISE_MASTER));
    expect(summary.image).not.toBeNull();
    expect(detail.missions).toEqual([]);
  });

  it("NPC 頁的 placement 都能在地圖頁找到同一筆", () => {
    for (const map of getNpcDetail(DISGUISE_MASTER)!.maps) {
      expect(map.placements.length).toBeGreaterThan(0);
      const onStage = getNpcPlacementsForStage(map.stageKind, map.stageId);
      for (const ref of map.placements) {
        expect(onStage).toContainEqual(expect.objectContaining(ref));
      }
    }
  });

  it("座標是遊戲畫面上的座標（拜神婆在莫愁谷村莊 79, 138，和官方任務提示一致）", () => {
    const village = getNpcDetail(byName("拜神婆").id)!.maps.find((map) => map.stageId === 2)!;
    expect(village.placements).toContainEqual(expect.objectContaining({ x: 79, y: 138 }));
  });

  it("任務關聯：成員關聯優先於名稱關聯，任務不重複，事件類型去重排序", () => {
    expect(getNpcDetail(byName("雲少歆").id)!.missions).toContainEqual(
      expect.objectContaining({ association: "member" }),
    );
    const missions = getNpcDetail(byName("家族總管").id)!.missions;
    const ids = missions.map((mission) => mission.missionId);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
    const named = missions.filter((mission) => mission.association === "name");
    expect(named.length).toBeGreaterThan(0);
    for (const { eventTypes } of named) {
      expect(eventTypes.length).toBeGreaterThan(0);
      expect(eventTypes).toEqual([...new Set(eventTypes)].sort());
    }
  });

  it("同名 NPC 合併成一筆，用任何成員 id 都查到同一組", () => {
    const [summary, ...rest] = searchNpcs("寵物練功教練");
    expect(rest).toEqual([]);
    expect(summary.memberIds.length).toBeGreaterThan(1);
    expect(summary.id).toBe(Math.min(...summary.memberIds));
    const detail = getNpcDetail(summary.id)!;
    expect(getNpcDetail(summary.memberIds[1])).toEqual(detail);
    expect(detail.memberIds).toEqual(summary.memberIds);
    expect(new Set(detail.maps.map((m) => `${m.stageKind}:${m.stageId}`)).size).toBe(
      summary.mapCount,
    );
    expect(new Set(detail.maps.flatMap((m) => m.placements.map((p) => p.npcId)))).toEqual(
      new Set(summary.memberIds),
    );
  });

  it("空白查詢回傳全部 NPC：每個名字一筆、依名字排序，立繪取有圖的最小成員", () => {
    const all = searchNpcs("   ");
    const names = all.map((npc) => npc.name);
    expect(names).toEqual([...new Set(names)].sort((a, b) => (a < b ? -1 : 1)));
    const merged = all.filter((npc) => npc.memberIds.length > 1);
    expect(merged.length).toBeGreaterThan(0);
    for (const npc of merged) {
      expect(npc.image).toEqual(npc.memberIds.map(getNpcImage).find(Boolean) ?? null);
    }
  });

  it("查無、或其實是怪物時回 null／空陣列", () => {
    expect(getNpcDetail(999999999)).toBeNull();
    expect(getNpcDetail(MONSTER)).toBeNull();
    expect(searchNpcs("影修羅").some((npc) => npc.id === MONSTER)).toBe(false);
    expect(searchNpcs("不存在的NPC查詢999999999")).toEqual([]);
  });
});
