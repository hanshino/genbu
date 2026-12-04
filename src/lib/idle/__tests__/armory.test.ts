import { describe, expect, it } from "vitest";
import { IDLE_WEAPON_LADDERS } from "@/configs/idle";
import { bagEntries, bagValue, bestOwnedWeapon, refineItems, takeWeapon, weaponStatus } from "../armory";
import { SWORD_ARMORY, makeData, makeState } from "./fixtures";

const data = makeData();
const [LONG_SWORD, QIUSHUI, FINE_QIUSHUI, BIXIE] = SWORD_ARMORY;

describe("背包與煉化", () => {
  it("依單件煉化值高到低排；查不到的道具照列、值當 0；0 件的格子不列", () => {
    const entries = bagEntries({ bag: { "26069": 10, "26861": 1, "12345": 3, "26070": 0 } }, data);
    expect(entries.map((e) => [e.itemId, e.count, e.value])).toEqual([
      [26861, 1, 31800],
      [26069, 10, 67],
      [12345, 3, 0],
    ]);
    expect(entries[2].name).toBe("道具 12345");
    expect(bagValue(entries)).toBe(31800 + 670);
  });

  it("全部煉化：背包清空，煉化值累加", () => {
    const result = refineItems({ bag: { "26069": 10, "26861": 1 }, refine: 100 }, data, null);
    expect(result).toEqual({ changes: { bag: {}, refine: 100 + 670 + 31800 }, gained: 670 + 31800 });
  });

  it("只煉一格：其他格不動；舊存檔沒有 refine 從 0 起算", () => {
    const result = refineItems({ bag: { "26069": 10, "26861": 1 } }, data, 26069);
    expect(result).toEqual({ changes: { bag: { "26861": 1 }, refine: 670 }, gained: 670 });
  });

  it("背包是空的、沒有那個道具：回傳錯誤訊息", () => {
    expect(refineItems({}, data, null)).toBe("背包是空的。");
    expect(refineItems({ bag: { "26069": 1 } }, data, 26861)).toBe("背包裡沒有這個道具。");
  });
});

describe("兌換武器", () => {
  const base = { level: 12, refine: 10_000, weapons: [] as number[] };

  it("狀態：裝備中、擁有（預設武器免兌換）、等級不足、要先換前一把、可兌換、煉化值不夠", () => {
    const state = makeState({ ...base, weaponItemId: LONG_SWORD.id });
    expect(weaponStatus(LONG_SWORD, state, data)).toBe("worn");
    expect(weaponStatus(QIUSHUI, state, data)).toBe("buyable");
    expect(weaponStatus(FINE_QIUSHUI, state, data)).toBe("needs-prev");
    expect(weaponStatus(BIXIE, state, data)).toBe("locked");
    expect(weaponStatus(QIUSHUI, { ...state, refine: 10 }, data)).toBe("short");
    const later = { ...state, weapons: [QIUSHUI.id], weaponItemId: QIUSHUI.id };
    expect(weaponStatus(LONG_SWORD, later, data)).toBe("owned");
    expect(weaponStatus(FINE_QIUSHUI, later, data)).toBe("buyable");
  });

  it("沒指定武器時，身上的是預設武器", () => {
    expect(weaponStatus(LONG_SWORD, makeState(base), data)).toBe("worn");
  });

  it("兌換：扣煉化值、加進武器庫、換上", () => {
    const result = takeWeapon(makeState(base), data, QIUSHUI.id);
    expect(result).toEqual({
      changes: { weaponItemId: QIUSHUI.id, weapons: [QIUSHUI.id], refine: 10_000 - QIUSHUI.value },
      bought: true,
      weapon: QIUSHUI,
    });
  });

  it("已擁有：只換上，不扣煉化值", () => {
    const state = makeState({ ...base, weapons: [QIUSHUI.id], weaponItemId: QIUSHUI.id });
    expect(takeWeapon(state, data, LONG_SWORD.id)).toEqual({
      changes: { weaponItemId: LONG_SWORD.id, weapons: [QIUSHUI.id], refine: 10_000 },
      bought: false,
      weapon: LONG_SWORD,
    });
  });

  it("拒絕：不在武器線上、已裝備、等級不足、要先換前一把、煉化值不夠", () => {
    const state = makeState(base);
    expect(takeWeapon(state, data, 20001)).toBe("目前的武器流派不能用這把武器。");
    expect(takeWeapon(state, data, LONG_SWORD.id)).toBe("已經裝備這把武器了。");
    expect(takeWeapon(state, data, BIXIE.id)).toBe("需要 Lv15 才能使用避邪劍。");
    expect(takeWeapon(state, data, FINE_QIUSHUI.id)).toBe("要先兌換秋水劍。");
    expect(takeWeapon({ ...state, refine: 1000 }, data, QIUSHUI.id)).toBe("煉化值不夠，還差 470。");
  });
});

describe("bestOwnedWeapon", () => {
  it("拿這個類型兌換過、武器線上排最後的那把；沒有就用預設", () => {
    expect(bestOwnedWeapon(undefined, "BLADE", 20001)).toBe(20001);
    expect(bestOwnedWeapon([20101, 20102], "BLADE", 20001)).toBe(20001);
    expect(bestOwnedWeapon([20002, 20008, 20101], "BLADE", 20001)).toBe(20002);
    expect(bestOwnedWeapon([20102, 20121], "SWORD", 20101)).toBe(20121);
    expect(IDLE_WEAPON_LADDERS.BLADE.indexOf(20002)).toBeGreaterThan(IDLE_WEAPON_LADDERS.BLADE.indexOf(20008));
  });
});
