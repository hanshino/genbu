import { describe, expect, it } from "vitest";
import { getNpcWarps, tidyConditions } from "../npc-warps";

const find = (stageId: number, npc: string, dst: string) =>
  getNpcWarps(stageId).find((w) => w.npcs.some((n) => n.name === npc) && w.dstName === dst);

describe("NPC 對話傳送", () => {
  it("列出等級與車資，前面被擋下的等級算進條件", () => {
    expect(find(4, "莫愁谷馬夫", "飛雁山莊中庭")!.conditions).toEqual(["Lv 11 以上", "花 1,500 銀兩"]);
    expect(find(168, "成都碼頭船夫", "南海碼頭")!.conditions).toEqual(["Lv 45 以上", "花 10,000 銀兩"]);
    expect(find(10, "教頭", "武鬥競技二場")!.conditions).toEqual(["Lv 40 以上", "Lv 59 以下", "花 500 銀兩"]);
  });

  it("副本標出來，同名目的地合成一條", () => {
    expect(find(264, "近衛隊長‧葵", "謎霧之森")!.instance).toBe(true);
    expect(getNpcWarps(4).every((w) => !w.instance)).toBe(true);
    const village = getNpcWarps(9).filter((w) => w.dstName === "忘憂村");
    expect(village).toHaveLength(1);
  });

  it("不列測試或劇情用地圖、不列原地；沒有路線回空陣列", () => {
    expect(getNpcWarps(311)).toEqual([]); // 劇情用地圖
    for (let id = 1; id < 400; id++) {
      for (const w of getNpcWarps(id)) {
        expect(w.dstId).not.toBe(id);
        expect(w.npcs.length).toBeGreaterThan(0);
        expect(w.dstName).not.toMatch(/劇情|測試/);
      }
    }
    expect(getNpcWarps(999999)).toEqual([]);
  });

  it("條件去重：等級取最高、任務狀態蓋掉「看進度」、看不懂的只留一次放最後", () => {
    expect(
      tidyConditions(["Lv 70 以上", "其他條件", "看任務「甲」的進度", "Lv 102 以上", "任務「甲」進行中", "還沒完成任務「甲」", "其他條件"]),
    ).toEqual(["Lv 102 以上", "任務「甲」進行中", "其他條件"]);
    expect(tidyConditions([])).toEqual([]);
  });
});
