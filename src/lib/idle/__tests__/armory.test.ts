import { describe, expect, it } from "vitest";
import { AWAKEN_PROB_TOTAL, IDLE_WEAPON_LADDERS } from "@/configs/idle";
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
  it("依單件煉化值高到低排；查不到的道具照列、值當 0；0 件的格子不列", () => {
    const entries = bagEntries({ bag: { "26069": 10, "26861": 1, "12345": 3, "26070": 0 } }, data);
    expect(entries.map((e) => [e.itemId, e.count, e.value])).toEqual([
      [26861, 1, 31800],
      [26069, 10, 67],
      [12345, 3, 0],
    ]);
    expect(entries[2].name).toBe("道具 12345");
    // 魂石先收著：列在背包裡，但不算進可煉的煉化值。
    expect(entries.map((e) => e.kept)).toEqual([true, false, false]);
    expect(bagValue(entries)).toBe(670);
  });

  it("全部煉化：魂石以外的道具清空，煉化值累加", () => {
    const result = refineItems({ bag: { "26069": 10, "26861": 1 }, refine: 100 }, data, null);
    expect(result).toEqual({ changes: { bag: { "26861": 1 }, refine: 100 + 670 }, gained: 670 });
  });

  it("只煉一格：其他格不動；舊存檔沒有 refine 從 0 起算", () => {
    const result = refineItems({ bag: { "26069": 10, "26861": 1 } }, data, 26069);
    expect(result).toEqual({ changes: { bag: { "26861": 1 }, refine: 670 }, gained: 670 });
  });

  it("背包是空的、只剩魂石、沒有那個道具、指定魂石：回傳錯誤訊息", () => {
    expect(refineItems({}, data, null)).toBe("背包是空的。");
    expect(refineItems({ bag: { "26861": 2 } }, data, null)).toBe("背包裡沒有可以煉化的道具。");
    expect(refineItems({ bag: { "26069": 1 } }, data, 26861)).toBe("背包裡沒有這個道具。");
    expect(refineItems({ bag: { "26861": 1 } }, data, 26861)).toBe("魂石不能煉化，先收著。");
  });
});

describe("覺醒", () => {
  const SAFE = 0; // 擲到 0：一定成功
  const FAIL = AWAKEN_PROB_TOTAL - 1; // 擲到最大：除了 100% 以外都失敗
  const wearing = (over: Partial<IdleState> = {}) =>
    makeState({ weaponItemId: FINE_QIUSHUI.id, weapons: [QIUSHUI.id, FINE_QIUSHUI.id], refine: 200_000, ...over });

  it("成功：升一級、扣費用；等級記在這把武器上", () => {
    const result = awakenWeapon(wearing(), data, FINE_QIUSHUI.id, SAFE);
    expect(result).toMatchObject({
      success: true,
      from: 0,
      to: 1,
      changes: { awaken: { "20121": 1 }, refine: 200_000 - 500 },
    });
  });

  it("100% 的級數擲到最大也成功", () => {
    expect(awakenWeapon(wearing({ awaken: { "20121": 2 } }), data, FINE_QIUSHUI.id, FAIL)).toMatchObject({ success: true, to: 3 });
  });

  it("失敗：升到 +5 以內等級不變、照扣費用；+6、+7 失敗退一階", () => {
    expect(awakenWeapon(wearing({ awaken: { "20121": 3 } }), data, FINE_QIUSHUI.id, FAIL)).toMatchObject({
      success: false,
      to: 3,
      changes: { awaken: { "20121": 3 }, refine: 200_000 - 10_000 },
    });
    expect(awakenWeapon(wearing({ awaken: { "20121": 4 } }), data, FINE_QIUSHUI.id, FAIL)).toMatchObject({ to: 4 });
    expect(awakenWeapon(wearing({ awaken: { "20121": 5 } }), data, FINE_QIUSHUI.id, FAIL)).toMatchObject({
      success: false,
      to: 4,
      changes: { awaken: { "20121": 4 }, refine: 200_000 - 30_000 },
    });
    expect(awakenWeapon(wearing({ awaken: { "20121": 6 } }), data, FINE_QIUSHUI.id, FAIL)).toMatchObject({ to: 5 });
    expect([1, 2, 3, 4, 5, 6].map(levelAfterFailure)).toEqual([1, 2, 3, 4, 4, 5]);
  });

  it("成功率邊界：小於 success 才成功", () => {
    const at = (roll: number) => (awakenWeapon(wearing({ awaken: { "20121": 3 } }), data, FINE_QIUSHUI.id, roll) as { success: boolean }).success;
    expect(at(899_999)).toBe(true);
    expect(at(900_000)).toBe(false);
  });

  it("別的武器的等級不受影響；awakenLevel 對沒覺醒的回 0", () => {
    const state = wearing({ awaken: { "20121": 2, "20999": 4 } });
    const result = awakenWeapon(state, data, FINE_QIUSHUI.id, SAFE);
    expect(result).toMatchObject({ changes: { awaken: { "20121": 3, "20999": 4 } } });
    expect(awakenLevel(state, BIXIE.id)).toBe(0);
  });

  it("拒絕：不是身上的、不能覺醒的、到頂的、煉化值不夠的", () => {
    expect(awakenWeapon(wearing(), data, QIUSHUI.id, SAFE)).toBe("只能覺醒身上的兵器。");
    expect(awakenWeapon(makeState({ weaponItemId: QIUSHUI.id, refine: 1e6 }), data, QIUSHUI.id, SAFE)).toBe("只有精工兵器能覺醒。");
    expect(awakenWeapon(wearing({ awaken: { "20121": 7 } }), data, FINE_QIUSHUI.id, SAFE)).toBe("精工秋水劍已經覺醒到頂了。");
    expect(awakenWeapon(wearing({ awaken: { "20121": 6 }, refine: 49_000 }), data, FINE_QIUSHUI.id, SAFE)).toBe(
      "煉化值不夠，還差 1000。",
    );
  });

  it("nextAwakenStep：下一級的資料；不能覺醒或到頂是 null", () => {
    expect(nextAwakenStep(FINE_QIUSHUI, 0)?.fee).toBe(500);
    expect(nextAwakenStep(FINE_QIUSHUI, 6)?.level).toBe(7);
    expect(nextAwakenStep(FINE_QIUSHUI, 7)).toBeNull();
    expect(nextAwakenStep(LONG_SWORD, 0)).toBeNull();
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

describe("防具", () => {
  const g = (id: number, name: string, slot: IdleGearInfo["slot"], line: IdleGearInfo["line"], level: number, value: number): IdleGearInfo => ({
    id, name, slot, line, level, value, iconUrl: null, typeName: null, stats: { def: level },
  });
  const LEATHER = g(21042, "短皮衣", "body", "armor", 7, 75);
  const LIGHT = g(21043, "輕布衣", "body", "armor", 12, 300);
  const VINE = g(21062, "藤布袍", "body", "robe", 7, 80);
  const HAT = g(20901, "布帽", "cap", "cap", 1, 10);
  const SHIELD = g(20801, "木盾", "left", "shield", 1, 20);
  const gearData = makeData({ gear: [LEATHER, LIGHT, VINE, HAT, SHIELD], twoHanded: false });
  const base = { level: 12, refine: 1000 };

  it("每條線各自排序；前一件只看同一條線", () => {
    expect(gearLine(gearData, "armor")).toEqual([LEATHER, LIGHT]);
    expect(previousGear(LIGHT, gearData)).toBe(LEATHER);
    expect(previousGear(LEATHER, gearData)).toBeNull();
    expect(previousGear(VINE, gearData)).toBeNull();
  });

  it("狀態：穿著、擁有、等級不足、要先換前一件、可兌換、煉化值不夠、雙手武器擋盾", () => {
    const state = { ...base, gear: { body: LEATHER.id }, armors: [LEATHER.id, VINE.id] };
    expect(gearStatus(LEATHER, state, gearData)).toBe("worn");
    expect(gearStatus(VINE, state, gearData)).toBe("owned");
    expect(gearStatus(LIGHT, { ...state, level: 11 }, gearData)).toBe("locked");
    expect(gearStatus(LIGHT, { ...base }, gearData)).toBe("needs-prev");
    expect(gearStatus(LIGHT, state, gearData)).toBe("buyable");
    expect(gearStatus(LIGHT, { ...state, refine: 299 }, gearData)).toBe("short");
    expect(gearStatus(SHIELD, state, gearData)).toBe("buyable");
    expect(gearStatus(SHIELD, state, { ...gearData, twoHanded: true })).toBe("blocked");
  });

  it("兌換：扣煉化值、記進已兌換、穿上；別的部位不動", () => {
    const result = takeGear({ ...base, gear: { cap: HAT.id }, armors: [HAT.id] }, gearData, LEATHER.id);
    expect(result).toEqual({
      changes: { gear: { cap: HAT.id, body: LEATHER.id }, armors: [HAT.id, LEATHER.id], refine: 925 },
      bought: true,
      item: LEATHER,
    });
  });

  it("換回已擁有的：不扣煉化值；甲袍共用身這格", () => {
    const state = { ...base, gear: { body: VINE.id }, armors: [LEATHER.id, VINE.id] };
    expect(takeGear(state, gearData, LEATHER.id)).toEqual({
      changes: { gear: { body: LEATHER.id }, armors: [LEATHER.id, VINE.id], refine: 1000 },
      bought: false,
      item: LEATHER,
    });
    expect(wornGearAt(state, gearData, "body")).toBe(VINE);
    expect(wornGearAt(state, gearData, "cap")).toBeNull();
    expect(wornGearAt({ gear: { cap: 99999 } }, gearData, "cap")).toBeNull();
  });

  it("拒絕：不在清單、雙手武器裝盾、已穿著、等級不足、要先換前一件、煉化值不夠", () => {
    const state = { ...base, gear: { body: LEATHER.id }, armors: [LEATHER.id] };
    expect(takeGear(state, gearData, 20101)).toBe("這件防具不能兌換。");
    expect(takeGear(state, { ...gearData, twoHanded: true }, SHIELD.id)).toBe("拳套用雙手，不能裝盾。");
    expect(takeGear(state, gearData, LEATHER.id)).toBe("已經穿著短皮衣了。");
    expect(takeGear({ ...state, level: 7 }, gearData, LIGHT.id)).toBe("需要 Lv12 才能穿輕布衣。");
    expect(takeGear({ ...base }, gearData, LIGHT.id)).toBe("要先兌換短皮衣。");
    expect(takeGear({ ...state, refine: 100 }, gearData, LIGHT.id)).toBe("煉化值不夠，還差 200。");
  });
});

describe("新手裝", () => {
  const g = (id: number, name: string, slot: IdleGearInfo["slot"], line: IdleGearInfo["line"], level: number, value: number): IdleGearInfo => ({
    id, name, slot, line, level, value, iconUrl: null, typeName: null, stats: { def: 1 },
  });
  const STARTER_BODY = g(23002, "新手用布衣", "body", "armor", 1, 10);
  const LEATHER = g(21042, "短皮衣", "body", "armor", 7, 75);
  const STARTER_SHIELD = g(23003, "新手用圓盾", "left", "shield", 1, 10);
  const WOOD = g(20801, "木盾", "left", "shield", 8, 130);
  const starterData = makeData({ gear: [STARTER_BODY, LEATHER, STARTER_SHIELD, WOOD], twoHanded: false });

  it("沒有 gear 欄位 = 穿新手裝；新手裝人人都有，下一件不用先兌換", () => {
    expect(effectiveGear({})).toEqual({ body: 23002, foot: 23001, left: 23003 });
    expect(ownedArmors({ armors: [21042] })).toEqual([23002, 23001, 23003, 21042]);
    expect(wornGearAt({}, starterData, "body")).toBe(STARTER_BODY);
    expect(gearStatus(STARTER_BODY, { level: 1 }, starterData)).toBe("worn");
    expect(gearStatus(LEATHER, { level: 7, refine: 100 }, starterData)).toBe("buyable");
  });

  it("第一次換防具：新手裝一起寫進存檔，其他部位不會脫掉；換回新手裝不用煉化值", () => {
    const bought = takeGear({ level: 8, refine: 200 }, starterData, WOOD.id);
    expect(bought).toMatchObject({ changes: { gear: { body: 23002, foot: 23001, left: 20801 }, armors: [20801], refine: 70 } });
    const back = takeGear({ level: 8, refine: 70, gear: { body: 23002, foot: 23001, left: 20801 }, armors: [20801] }, starterData, 23003);
    expect(back).toMatchObject({ bought: false, changes: { gear: { left: 23003 }, refine: 70 } });
  });
});

describe("回血藥", () => {
  const potionData = makeData({ potions: { 26069: 30 } });

  it("藥排最前面、標成先收著、不算進可煉的煉化值；potionCount 只數藥", () => {
    const entries = bagEntries({ bag: { "26069": 4, "26861": 1, "12345": 2 } }, potionData);
    expect(entries.map((e) => [e.itemId, e.potion, e.kept])).toEqual([
      [26069, 30, true],
      [26861, null, true],
      [12345, null, false],
    ]);
    expect(bagValue(entries)).toBe(0);
    expect(potionCount({ bag: { "26069": 4, "26861": 1 } }, potionData)).toBe(4);
    expect(potionCount({}, potionData)).toBe(0);
  });

  it("全部煉化跳過藥；指定煉藥被拒絕", () => {
    expect(refineItems({ bag: { "26069": 4 } }, potionData, null)).toBe("背包裡沒有可以煉化的道具。");
    const name = potionData.items[26069].name;
    expect(refineItems({ bag: { "26069": 4 } }, potionData, 26069)).toBe(`${name}留著自動喝，不能煉化。`);
  });
});
