import { describe, expect, it } from "vitest";
import { getAllMissionGroupStats, getAllMissionIds, getAllMissionListItems } from "../missions";
import { getDb } from "@/lib/db";

describe("getAllMissionListItems", () => {
  const all = getAllMissionListItems();
  const byId = new Map(all.map((m) => [m.id, m]));

  it("除了測試、保留等佔位任務，全部都在；id 清單與分組筆數一致", () => {
    // 筆數隨資料更新變動，不寫死：LEFT JOIN 後應與 missions 表一列對一列
    const rows = getDb().prepare(`SELECT id, name FROM missions`).all() as { id: number; name: string | null }[];
    const real = rows.filter(
      (m) => m.name && !/^\d*$/.test(m.name.trim()) && !/測試|^保留|^敬請期待/.test(m.name),
    );
    const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);
    expect(sorted(all.map((m) => m.id))).toEqual(sorted(real.map((m) => m.id)));
    expect(getAllMissionIds()).toHaveLength(all.length);
    expect(getAllMissionGroupStats().reduce((sum, g) => sum + g.count, 0)).toBe(all.length);
  });

  it("等級、門派、接取 NPC、獎勵、限時都從任務條件讀出", () => {
    // 辛蕊伴隨：兩組條件都要 Lv25
    expect(byId.get(15026)).toMatchObject({ minLevel: 25, factions: ["移花宮"], hasReward: true });
    expect(byId.get(15026)!.acceptNpcs).toContain("辛蕊");
    expect(byId.get(18901)!.minLevel).toBeUndefined(); // 雲夢湖底：無等級需求
    expect(byId.get(801)!.acceptNpcs ?? []).toEqual([]); // 如假似真：接取 NPC 未記載
    expect(byId.get(801)!.timed).toBeUndefined();
    expect(byId.get(804)!.timed).toBe(true);
  });
});
