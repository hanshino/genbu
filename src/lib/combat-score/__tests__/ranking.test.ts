import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { getTopUpOrnamentIds } from "@/lib/queries/items";
import { BUILDS } from "../builds";
import { computeCombatRanking, resolveBuild, resolveLevel } from "../ranking";

const hasDb = existsSync(path.join(process.cwd(), "tthol.sqlite"));

it("網址參數：流派不合法用純外的預設流派，等級不在旋鈕上用 200", () => {
  expect(["nope", "fox-vit"].map((id) => resolveBuild(id).id)).toEqual(["bad-blade", "fox-vit"]);
  expect(["60", "200", "125", undefined].map(resolveLevel)).toEqual([60, 200, 200, 200]);
});

describe.skipIf(!hasDb)("computeCombatRanking（真實 tthol.sqlite）", () => {
  const build = resolveBuild("bad-blade");
  const lowImpact = (r: ReturnType<typeof computeCombatRanking>) =>
    Object.fromEntries(r.reference.gear.map((g) => [g.slot, g.lowImpact]));

  it("由高到低排，基準線那件在榜上，只列穿得上的；代表怪取同等級段", () => {
    const r = computeCombatRanking(build, 200, "horse");
    const gains = r.entries.map((e) => e.gain);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    const ref = r.entries.find((e) => e.id === r.referenceItemId)!;
    expect(ref.damage).toBeCloseTo(r.reference.damage);
    expect(ref.gain).toBeCloseTo((r.reference.damage - r.empty.damage) / r.reference.damage);
    expect(r.empty.panel.atk).toBeLessThan(r.reference.panel.atk);
    expect(r.target).toMatchObject({ minLevel: 191, maxLevel: 200 });
    expect(r.reference.hitNeed).toBeGreaterThan(0);
    expect(computeCombatRanking(build, 120, "horse").entries.every((e) => e.level <= 120)).toBe(true);
  });

  it("換哪件都差不到 1% 的格子標 lowImpact；體質流的武器不給傷害也算", () => {
    expect(lowImpact(computeCombatRanking(build, 200, "horse"))).toMatchObject({ shield: true, weapon: false, horse: false });
    expect(lowImpact(computeCombatRanking(resolveBuild("fox-vit"), 100, "horse"))).toMatchObject({ weapon: true, horse: false });
  });

  it("爆刀：配點照等級、影分身照學得到的；命中不給分，重擊給分", () => {
    const crit = resolveBuild("sky-crit");
    const at = (level: number) => computeCombatRanking(crit, level, "ornament2").reference;
    expect([at(60).shadow, at(100).shadow, at(200).shadow]).toEqual(["影分身 Lv5", "幻影分身 Lv3", "幻影分身 Lv10"]);
    expect(at(60).alloc.agi).toBeLessThan(at(140).alloc.agi);
    expect(at(140).alloc.agi).toBeLessThanOrEqual(99);
    expect(at(200).alloc).toEqual(crit.alloc);
  });

  it("每個流派、五個部位都有正分的裝備；建議配置不用儲值活動飾品（但還是算得出分數）", () => {
    const topUp = getTopUpOrnamentIds();
    expect(computeCombatRanking(build, 200, "ornament2").entries.some((e) => topUp.has(e.id) && e.gain > 0)).toBe(true);
    for (const b of BUILDS) {
      for (const slot of ["horse", "wing", "ornament1", "ornament2", "ornament3"] as const) {
        const { reference, entries } = computeCombatRanking(b, 200, slot);
        expect(reference.damage, `${b.id} ${slot}`).toBeGreaterThan(0);
        expect(entries.some((e) => e.gain > 0), `${b.id} ${slot}`).toBe(true);
        expect(reference.gear.some((g) => topUp.has(g.id)), b.id).toBe(false);
      }
    }
  });
});
