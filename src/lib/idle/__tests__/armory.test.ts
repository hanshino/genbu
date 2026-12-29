import { describe, expect, it } from "vitest";
import { AWAKEN_PROB_TOTAL } from "@/configs/idle";
import {
  awakenLevel,
  awakenWeapon,
  bagEntries,
  bagValue,
  bestOwnedWeapon,
  effectiveGear,
  gearLine,
  gearStatus,
  levelAfterFailure,
  nextAwakenStep,
  ownedArmors,
  potionCount,
  previousGear,
  refineItems,
  takeGear,
  takeWeapon,
  weaponStatus,
  wornGearAt,
} from "../armory";
import type { IdleGearInfo, IdleState } from "../types";
import { SWORD_ARMORY, makeData, makeState } from "./fixtures";

const data = makeData();
const [LONG_SWORD, QIUSHUI, FINE_QIUSHUI, BIXIE] = SWORD_ARMORY;

describe("背包與煉化", () => {
  // 26069 水滴泡泡（67）、26861 魂石（先收著）、24016 回血藥、12345 查不到的道具
  const withPotion = makeData({ potions: { 24016: 30 } });
  const bag = { "26069": 10, "26861": 1, "12345": 3, "26070": 0, "24016": 4 };

  it("藥排最前，其他依單件煉化值；藥和魂石先收著、不算進可煉的值；0 件不列", () => {
    const entries = bagEntries({ bag }, withPotion);
    expect(entries.map((e) => [e.itemId, e.count, e.value, e.kept])).toEqual([
      [24016, 4, 0, true],
      [26861, 1, 31800, true],
      [26069, 10, 67, false],
      [12345, 3, 0, false],
    ]);
    expect(entries[3].name).toBe("道具 12345");
    expect(bagValue(entries)).toBe(670);
    expect(potionCount({ bag }, withPotion)).toBe(4);
    expect(potionCount({}, withPotion)).toBe(0);
  });

  it("全部煉化跳過魂石和藥；只煉一格不動其他格；舊存檔沒有 refine 從 0 起算", () => {
    expect(refineItems({ bag: { "26069": 10, "26861": 1, "24016": 4 }, refine: 100 }, withPotion, null)).toEqual({
      changes: { bag: { "26861": 1, "24016": 4 }, refine: 770 },
      gained: 670,
    });
    expect(refineItems({ bag: { "26069": 10, "12345": 1 } }, data, 26069)).toEqual({
      changes: { bag: { "12345": 1 }, refine: 670 },
      gained: 670,
    });
  });

  it("沒有東西可以煉時回傳錯誤訊息", () => {
    expect(refineItems({}, data, null)).toBe("背包是空的。");
    expect(refineItems({ bag: { "26861": 2 } }, data, null)).toBe("背包裡沒有可以煉化的道具。");
    expect(refineItems({ bag: { "26069": 1 } }, data, 26861)).toBe("背包裡沒有這個道具。");
    expect(refineItems({ bag: { "26861": 1 } }, data, 26861)).toBe("魂石不能煉化，先收著。");
    expect(refineItems({ bag: { "24016": 1 } }, withPotion, 24016)).toContain("留著自動喝，不能煉化。");
  });
});

describe("覺醒", () => {
  const FAIL = AWAKEN_PROB_TOTAL - 1; // 擲到最大：除了 100% 以外都失敗
  const wearing = (level: number, over: Partial<IdleState> = {}) =>
    makeState({ weaponItemId: FINE_QIUSHUI.id, refine: 200_000, awaken: { "20121": level, "20999": 4 }, ...over });
  const roll = (level: number, value: number) => awakenWeapon(wearing(level), data, FINE_QIUSHUI.id, value);

  it("成功升一級並扣費，別的武器不受影響；擲值小於成功率才算成功", () => {
    expect(roll(0, 0)).toMatchObject({ success: true, from: 0, to: 1, changes: { awaken: { "20121": 1, "20999": 4 }, refine: 199_500 } });
    expect(roll(2, FAIL)).toMatchObject({ success: true, to: 3 }); // 100% 的級數
    expect(roll(3, 899_999)).toMatchObject({ success: true, to: 4 });
    expect(roll(3, 900_000)).toMatchObject({ success: false, to: 3 });
  });

  it("失敗照扣費用；升到 +5 以內等級不變，+6、+7 失敗退一階", () => {
    expect(roll(3, FAIL)).toMatchObject({ to: 3, changes: { refine: 190_000 } });
    expect(roll(5, FAIL)).toMatchObject({ to: 4, changes: { awaken: { "20121": 4 }, refine: 170_000 } });
    expect([1, 2, 3, 4, 5, 6].map(levelAfterFailure)).toEqual([1, 2, 3, 4, 4, 5]);
  });

  it("拒絕：不是身上的、不能覺醒的、到頂的、煉化值不夠的", () => {
    expect(awakenWeapon(wearing(0), data, QIUSHUI.id, 0)).toBe("只能覺醒身上的兵器。");
    expect(awakenWeapon(wearing(0, { weaponItemId: QIUSHUI.id }), data, QIUSHUI.id, 0)).toBe("只有精工兵器能覺醒。");
    expect(roll(7, 0)).toBe("精工秋水劍已經覺醒到頂了。");
    expect(awakenWeapon(wearing(6, { refine: 49_000 }), data, FINE_QIUSHUI.id, 0)).toBe("煉化值不夠，還差 1000。");
  });

  it("nextAwakenStep 不能覺醒或到頂是 null；沒覺醒的等級是 0", () => {
    expect(nextAwakenStep(FINE_QIUSHUI, 6)?.level).toBe(7);
    expect(nextAwakenStep(FINE_QIUSHUI, 7)).toBeNull();
    expect(nextAwakenStep(LONG_SWORD, 0)).toBeNull();
    expect(awakenLevel(wearing(2), BIXIE.id)).toBe(0);
  });
});

describe("兌換武器", () => {
  const fresh = makeState({ level: 12, refine: 10_000 });
  const later = { ...fresh, weapons: [QIUSHUI.id], weaponItemId: QIUSHUI.id };

  it("狀態：沒指定武器時身上是預設那把；要先換前一把、等級到、煉化值夠", () => {
    const status = (state: IdleState) => SWORD_ARMORY.map((w) => weaponStatus(w, state, data));
    expect(status(fresh)).toEqual(["worn", "buyable", "needs-prev", "locked"]);
    expect(status(later)).toEqual(["owned", "worn", "buyable", "locked"]);
    expect(weaponStatus(QIUSHUI, { ...fresh, refine: 10 }, data)).toBe("short");
  });

  it("兌換扣煉化值、進武器庫、換上；已擁有的只換上", () => {
    expect(takeWeapon(fresh, data, QIUSHUI.id)).toEqual({
      changes: { weaponItemId: QIUSHUI.id, weapons: [QIUSHUI.id], refine: 10_000 - QIUSHUI.value },
      bought: true,
      weapon: QIUSHUI,
    });
    expect(takeWeapon(later, data, LONG_SWORD.id)).toMatchObject({
      changes: { weaponItemId: LONG_SWORD.id, weapons: [QIUSHUI.id], refine: 10_000 },
      bought: false,
    });
  });

  it("拒絕的理由", () => {
    expect(takeWeapon(fresh, data, 20001)).toBe("目前的武器流派不能用這把武器。");
    expect(takeWeapon(fresh, data, LONG_SWORD.id)).toBe("已經裝備這把武器了。");
    expect(takeWeapon(fresh, data, BIXIE.id)).toBe("需要 Lv15 才能使用避邪劍。");
    expect(takeWeapon(fresh, data, FINE_QIUSHUI.id)).toBe("要先兌換秋水劍。");
    expect(takeWeapon({ ...fresh, refine: 1000 }, data, QIUSHUI.id)).toBe("煉化值不夠，還差 470。");
  });

  it("bestOwnedWeapon 拿同類型裡武器線排最後的那把；沒有就用預設", () => {
    expect(bestOwnedWeapon([20101, 20102], "BLADE", 20001)).toBe(20001);
    expect(bestOwnedWeapon([20002, 20008, 20101], "BLADE", 20001)).toBe(20002);
  });
});

describe("防具", () => {
  const g = (id: number, name: string, slot: IdleGearInfo["slot"], line: IdleGearInfo["line"], level: number, value: number): IdleGearInfo => ({
    id, name, slot, line, level, value, iconUrl: null, typeName: null, stats: { def: level },
  });
  const LEATHER = g(21042, "短皮衣", "body", "armor", 7, 75);
  const LIGHT = g(21043, "輕布衣", "body", "armor", 12, 300);
  const VINE = g(21062, "藤布袍", "body", "robe", 7, 80);
  const SHIELD = g(20801, "木盾", "left", "shield", 1, 20);
  const gearData = makeData({ gear: [LEATHER, LIGHT, VINE, SHIELD], twoHanded: false });
  const twoHanded = { ...gearData, twoHanded: true };
  const base = { level: 12, refine: 1000 };
  const dressed = { ...base, gear: { body: LEATHER.id }, armors: [LEATHER.id, VINE.id] };

  it("狀態：前一件只看同一條線；雙手武器擋盾", () => {
    expect(gearLine(gearData, "armor")).toEqual([LEATHER, LIGHT]);
    expect([LIGHT, LEATHER, VINE].map((x) => previousGear(x, gearData))).toEqual([LEATHER, null, null]);
    expect([LEATHER, VINE, LIGHT, SHIELD].map((x) => gearStatus(x, dressed, gearData))).toEqual(["worn", "owned", "buyable", "buyable"]);
    expect(gearStatus(LIGHT, { ...dressed, level: 11 }, gearData)).toBe("locked");
    expect(gearStatus(LIGHT, base, gearData)).toBe("needs-prev");
    expect(gearStatus(LIGHT, { ...dressed, refine: 299 }, gearData)).toBe("short");
    expect(gearStatus(SHIELD, dressed, twoHanded)).toBe("blocked");
  });

  it("兌換扣煉化值、記進已兌換、穿上，別的部位不動；換回已擁有的不扣", () => {
    expect(takeGear({ ...base, gear: { cap: 20901 }, armors: [20901] }, gearData, LEATHER.id)).toEqual({
      changes: { gear: { cap: 20901, body: LEATHER.id }, armors: [20901, LEATHER.id], refine: 925 },
      bought: true,
      item: LEATHER,
    });
    expect(takeGear(dressed, gearData, VINE.id)).toMatchObject({
      changes: { gear: { body: VINE.id }, armors: [LEATHER.id, VINE.id], refine: 1000 },
      bought: false,
    });
    expect(wornGearAt(dressed, gearData, "body")).toBe(LEATHER);
    expect(wornGearAt({ gear: { cap: 99999 } }, gearData, "cap")).toBeNull();
  });

  it("拒絕的理由", () => {
    expect(takeGear(dressed, gearData, 20101)).toBe("這件防具不能兌換。");
    expect(takeGear(dressed, twoHanded, SHIELD.id)).toBe("拳套用雙手，不能裝盾。");
    expect(takeGear(dressed, gearData, LEATHER.id)).toBe("已經穿著短皮衣了。");
    expect(takeGear({ ...dressed, level: 7 }, gearData, LIGHT.id)).toBe("需要 Lv12 才能穿輕布衣。");
    expect(takeGear(base, gearData, LIGHT.id)).toBe("要先兌換短皮衣。");
    expect(takeGear({ ...dressed, refine: 100 }, gearData, LIGHT.id)).toBe("煉化值不夠，還差 200。");
  });

  it("沒有 gear 欄位 = 穿新手裝，下一件不用先兌換；第一次換防具時其他部位一起寫進存檔", () => {
    const starter = makeData({ gear: [g(23002, "新手用布衣", "body", "armor", 1, 10), LEATHER, SHIELD], twoHanded: false });
    expect(effectiveGear({})).toEqual({ body: 23002, foot: 23001, left: 23003 });
    expect(ownedArmors({ armors: [21042] })).toEqual([23002, 23001, 23003, 21042]);
    expect(gearStatus(LEATHER, base, starter)).toBe("buyable");
    expect(takeGear(base, starter, SHIELD.id)).toMatchObject({
      changes: { gear: { body: 23002, foot: 23001, left: 20801 }, armors: [20801], refine: 980 },
    });
    expect(takeGear(dressed, starter, 23002)).toMatchObject({ bought: false, changes: { gear: { body: 23002 }, refine: 1000 } });
  });
});
