import { describe, expect, it } from "vitest";
import { getAllStageGroupStats, getStageDetail } from "@/lib/queries/stages";
import { getNpcIdsByNames } from "@/lib/queries/npcs";
import { getShopsForNpc } from "@/lib/queries/shops";
import { isPlaceholderStageName } from "@/lib/placeholder-data";

describe("isPlaceholderStageName", () => {
  it("認得測試、活動、劇情用的佔位地圖，不誤判名稱相近的正常地圖", () => {
    const placeholders = ["TEST", "55555", "活動用地圖", "劇情", "劇情保留", "四象測試", "凌霄天梯背景"];
    expect(placeholders.filter((n) => !isPlaceholderStageName(n))).toEqual([]);
    const real = ["洛陽外城", "劇情洞窟", "名劍塔", "長篇活動地圖", "莫愁谷牧場1"];
    expect(real.filter(isPlaceholderStageName)).toEqual([]);
  });
});

describe("地圖區域", () => {
  it("同區域地圖略過佔位地圖，同名只留一張，不含與自己同名的", () => {
    const stage = getStageDetail(2)!; // 莫愁谷村莊
    const names = stage.groupSiblings.map((s) => s.name);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain(stage.name);
    expect(names.filter(isPlaceholderStageName)).toEqual([]);
  });

  it("區域名稱不是編號或佔位名，預覽不重複、有正常地圖時不列佔位地圖", () => {
    const groups = getAllStageGroupStats();
    for (const g of groups) {
      expect(g.label).not.toMatch(/^#?\d*$/);
      if (g.groupId !== 1) expect(isPlaceholderStageName(g.label)).toBe(false);
      const parts = g.preview.replace(/…$/, "").split("、");
      expect(new Set(parts).size, g.preview).toBe(parts.length);
      expect([0, parts.length], g.preview).toContain(parts.filter(isPlaceholderStageName).length);
    }
    expect(groups.find((g) => g.groupId === 1)?.label).toBe("特殊場景");
  });
});

describe("NPC ↔ 商店", () => {
  it("開店 NPC 查得到 NPC 頁 id，NPC 也查得回自己的店", () => {
    expect([...getNpcIdsByNames(["洛陽道具商", "不存在的人"]).keys()]).toEqual(["洛陽道具商"]);
    expect(getShopsForNpc("洛陽道具商").length).toBeGreaterThan(0);
  });
});
