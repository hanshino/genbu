import { describe, expect, it } from "vitest";
import {
  getBoxItemIds,
  getBoxesContainingItem,
  getItemBoxContents,
  getMissionsRewardingItem,
  getMissionsTakingItem,
} from "../mission-logic";

describe("道具頁：禮盒內容與任務反查", () => {
  it("禮盒內容：數量、限時分鐘數、裡面的禮盒可再展開；maxDepth=1 不展開（24221 新手禮盒）", () => {
    const [opt, ...others] = getItemBoxContents(24221);
    expect(others).toEqual([]);
    const find = (name: string) => opt.rewards.find((r) => r.resolved.itemName === name)!;
    expect(find("初階新手禮盒").qty).toBe(1);
    expect(find("初階新手禮盒").contents?.length).toBeGreaterThan(0);
    expect(find("賞善輕功丹").qty).toBe(5);
    expect(find("急速便鞋")).toMatchObject({ type: "timed_item", durationMin: 5 * 1440 });
    expect(getItemBoxContents(24221, 1)[0].rewards.every((r) => r.contents === null)).toBe(true);
  });

  it("要選擇的禮盒分成多個選項，各有路徑名稱（31067 新手成年禮盒）", () => {
    const options = getItemBoxContents(31067);
    expect(options.map((o) => o.choicePath).sort()).toEqual(["曼陀羅", "火狐族", "雪狼", "麒麟族"].sort());
    for (const o of options) expect(o.rewards.length).toBeGreaterThan(0);
    // 同一選項內重複給同一道具會加總（30170 給 6 次小花千金兌券×1）
    expect(getItemBoxContents(30170)[0].rewards.find((r) => r.refId === 30171)?.qty).toBe(6);
  });

  it("getBoxItemIds 只回傳本身是禮盒的 id", () => {
    expect([...getBoxItemIds([24221, 31054, 28154, 31067])].sort()).toEqual([24221, 31054, 31067]);
    expect(getBoxItemIds([]).size).toBe(0);
  });

  it("從道具反查：放在哪個禮盒、哪個任務給、哪個任務收", () => {
    const box = getBoxesContainingItem(31054).find((b) => b.boxItemId === 24221);
    expect(box?.qty).toBe(1);
    expect(box).toHaveProperty("boxIcon");
    expect(getMissionsRewardingItem(24221)).toContainEqual(
      expect.objectContaining({ missionId: 801, qty: 1, durationMin: null }),
    );
    expect(getMissionsTakingItem(28336)).toContainEqual(expect.objectContaining({ missionId: 17002, qty: 20 }));
  });
});
