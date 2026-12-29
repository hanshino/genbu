import { describe, it, expect } from "vitest";
import {
  getItemIconMap,
  getItemIcon,
  getNpcImageMap,
  getNpcImage,
  getMagicIconMap,
  pickMagicIcon,
} from "../images";

// 真實 id（存在於 tthol.sqlite）
const ITEM_WITH_ICON = 20001;
const NPC_WITH_IMAGE = 5011;

describe("images.ts 解析器", () => {
  it("道具與 NPC 的單筆、批次結果一致；查無的 id 不入 Map", () => {
    const icon = getItemIcon(ITEM_WITH_ICON);
    expect(icon?.url).toBeTruthy();
    expect([...getItemIconMap([ITEM_WITH_ICON, 999999999])]).toEqual([[ITEM_WITH_ICON, icon]]);
    const image = getNpcImage(NPC_WITH_IMAGE);
    expect(image?.url).toBeTruthy();
    expect([...getNpcImageMap([NPC_WITH_IMAGE, 999999999])]).toEqual([[NPC_WITH_IMAGE, image]]);
  });

  it("空陣列回空 Map，超過分塊大小也查得到最後一筆", () => {
    expect(getItemIconMap([]).size + getNpcImageMap([]).size + getMagicIconMap([]).size).toBe(0);
    const many = Array.from({ length: 950 }, (_, i) => 900000000 + i);
    expect(getItemIconMap([...many, ITEM_WITH_ICON]).has(ITEM_WITH_ICON)).toBe(true);
  });

  it("技能圖示依等級分圖，缺級退回最低等級", () => {
    const map = getMagicIconMap([553, 1, 999999999]);
    expect(map.has(999999999)).toBe(false);
    const multi = map.get(553)!; // 同 id 各等級是不同技能、不同圖
    expect(pickMagicIcon(multi, 1)!.url).not.toBe(pickMagicIcon(multi, 46)!.url);
    expect(pickMagicIcon(map.get(1), 9999)!.url).toBe(pickMagicIcon(map.get(1), 1)!.url);
    expect(pickMagicIcon(undefined, 1)).toBeNull();
  });
});
