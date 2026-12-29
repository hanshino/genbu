import { describe, expect, it } from "vitest";
import { getMeridianData } from "../meridian";

describe("getMeridianData（真 DB）", () => {
  const data = getMeridianData();

  it("四脈的穴位依脈、id 排序，每個穴位的等級從 1 連續到上限，並快取", () => {
    expect(data.channels.map((c) => c.name)).toEqual(["任脈", "督脈", "帶脈", "沖脈"]);
    const order = data.points.map((p) => p.channelNo * 10_000 + p.id);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(data.points.map((p) => p.channelNo)).size).toBe(4);
    for (const { name, maxLevel, levels } of data.points) {
      expect(levels.map((l) => l.level), name).toEqual(Array.from({ length: maxLevel }, (_, i) => i + 1));
    }
    expect(getMeridianData()).toBe(data);
  });

  it("任務解鎖的等級 cost 是 null；帶說明、前置與屬性（承漿）", () => {
    const [first, second] = data.points.find((p) => p.id === 855)!.levels;
    expect(first).toMatchObject({ cost: null, help: "完成經脈通-凌絕頂任務" });
    expect(first.stats).toContainEqual({ stat: "AtribChanlExp", value: 1, flag: "AFFECT_RATIO" });
    expect(second.cost).toBeGreaterThan(0);
    expect(data.points.find((p) => p.id === 930)!.levels[0].prereqs).toEqual([{ id: 855, level: 1 }]);
  });

  it("視窗圖、分頁與剪影用對的狀態", () => {
    expect(data.images["1284:normal:0"]).toMatchObject({ iconId: 1284, width: 640, height: 480 });
    const icons = data.channels.map((c) => [c.baseImage.iconId, c.baseImage.state, c.tabImage.state]);
    expect(icons).toEqual([1290, 1289, 1293, 1294].map((id) => [id, "normal", "disable"]));
  });
});
