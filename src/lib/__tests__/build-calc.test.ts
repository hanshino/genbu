import { expect, it } from "vitest";
import { meleeAttack, pointCost } from "@/configs/stat-sim";
import {
  calculate,
  castDamage,
  huanjiaDefence,
  jigongAttack,
  marginalCurve,
  type CalcInput,
} from "@/lib/build-calc";

// 幽冥刺擊 Lv20、天外天 Lv160
const base: CalcInput = {
  sectId: 8,
  level: 160,
  strBase: 68,
  wisBase: 86,
  gearStr: 0,
  gearWis: 0,
  skill: { funcDmg: 10, p1: 2250, p2: 150, p3: 0, p4: 0 },
  jigong: null,
  huanjia: null,
};
// 激攻靈壇 Lv10（status 200）、幻甲靈壇 Lv10（status 145）
const JIGONG = { p3: 160, p4: 145, p5: 92 };
const HUANJIA = { p1: 150, p2: 150, p3: 7700 };

it("未扣防禦的傷害是 ⌊p1·物攻/100⌋ + p2·玄學，裝備六圍與激攻都算進去", () => {
  const damage = (atk: number, wis: number) => Math.floor((2250 * atk) / 100) + 150 * wis;
  expect(castDamage(base)).toBe(damage(meleeAttack(68), 86));
  expect(castDamage({ ...base, gearStr: 60 })).toBe(damage(meleeAttack(128), 86));
  const boosted = meleeAttack(68) + jigongAttack(JIGONG, 96);
  expect(castDamage({ ...base, gearWis: 10, jigong: JIGONG })).toBe(damage(boosted, 96));
});

it("靈壇公式吻合實測：激攻 Lv5、幻甲 Lv3", () => {
  const lv5 = { p3: 110, p4: 120, p5: 92 };
  expect([97, 85].map((w) => jigongAttack(lv5, w))).toEqual([236, 220]);
  const lv3 = { p1: 80, p2: 110, p3: 7700 };
  expect([113, 118, 122, 127].map((w) => huanjiaDefence(lv3, w))).toEqual([148, 150, 150, 151]);
});

it("玄學 +1 正好多 p2，成本照自己點的算，附帶真氣、護勁與幻甲差值", () => {
  const { wis, str, wisExtras } = calculate({ ...base, huanjia: HUANJIA });
  expect(wis).toMatchObject({ damage: 150, cost: pointCost(87) });
  expect(wis.perPoint).toBeCloseTo(150 / pointCost(87));
  expect(str.cost).toBe(pointCost(69));
  expect(wisExtras.mp).toBe(11);
  expect(wisExtras.mdef).toBeGreaterThanOrEqual(1);
  expect(wisExtras.huanjia).toBe(huanjiaDefence(HUANJIA, 87) - huanjiaDefence(HUANJIA, 86));
  expect(calculate(base).wisExtras.huanjia).toBeNull();
});

it("裝備外功多時選外功，自己放激攻時選玄學；點到 146 起標成估計值", () => {
  expect(calculate({ ...base, gearStr: 60 }).pick).toBe("str");
  expect(calculate({ ...base, strBase: 40, wisBase: 67, jigong: JIGONG }).pick).toBe("wis");
  expect(calculate({ ...base, strBase: 144 }).str.estimated).toBe(false);
  expect(calculate({ ...base, strBase: 145 }).str.estimated).toBe(true);
});

it("marginalCurve：每點一筆，值是接下來 n 點的總傷害差除以總成本", () => {
  const input = { ...base, jigong: JIGONG };
  const curve = marginalCurve(input, 58, 60, 5);
  expect(curve.map((p) => p.value)).toEqual([58, 59, 60]);
  const cost = [61, 62, 63, 64, 65].reduce((s, v) => s + pointCost(v), 0);
  const { wis, str } = curve[2];
  expect(wis).toBeCloseTo((castDamage(input, 68, 65) - castDamage(input, 68, 60)) / cost);
  expect(str).toBeCloseTo((castDamage(input, 65, 86) - castDamage(input, 60, 86)) / cost);
});
