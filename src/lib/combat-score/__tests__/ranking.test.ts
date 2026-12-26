import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { getTopUpOrnamentIds } from "@/lib/queries/items";
import { BUILDS } from "../builds";
import { COMBAT_LEVELS, computeCombatRanking, resolveBuild, resolveLevel } from "../ranking";

const hasDb = existsSync(path.join(process.cwd(), "tthol.sqlite"));

describe("網址參數", () => {
  it("流派不合法時用純外的預設流派，等級不在旋鈕上時用 200", () => {
    expect(resolveBuild("nope").id).toBe("bad-blade");
    expect(resolveBuild("fox-vit").id).toBe("fox-vit");
    expect(resolveLevel("200")).toBe(200);
    expect(resolveLevel("125")).toBe(200);
    expect(resolveLevel(undefined)).toBe(200);
    expect(COMBAT_LEVELS[0]).toBe(60);
    expect(COMBAT_LEVELS.at(-1)).toBe(200);
  });
});

describe.skipIf(!hasDb)("computeCombatRanking（真實 tthol.sqlite）", () => {
  const build = BUILDS.find((b) => b.id === "bad-blade")!;
  const r = computeCombatRanking(build, 200, "horse");

  it("由高到低排，基準線那件在榜上，分數 = (穿上 − 空著) / 參考傷害", () => {
    for (let i = 1; i < r.entries.length; i++) expect(r.entries[i - 1].gain).toBeGreaterThanOrEqual(r.entries[i].gain);
    const ref = r.entries.find((e) => e.id === r.referenceItemId)!;
    expect(ref).toBeDefined();
    expect(ref.damage).toBeCloseTo(r.reference.damage);
    expect(ref.gain).toBeCloseTo((r.reference.damage - r.empty.damage) / r.reference.damage);
    expect(r.reference.gear.find((g) => g.slot === "horse")?.id).toBe(r.referenceItemId);
  });

  it("只排角色等級穿得上的裝備，空著的面板比參考的低", () => {
    const low = computeCombatRanking(build, 120, "horse");
    expect(low.entries.every((e) => e.level <= 120)).toBe(true);
    expect(r.empty.panel.atk).toBeLessThan(r.reference.panel.atk);
  });

  it("目標是同等級段的代表怪，命中需求依代表怪閃躲", () => {
    expect(r.target.maxLevel).toBe(200);
    expect(r.target.minLevel).toBe(191);
    expect(r.reference.hitNeed).toBeGreaterThan(0);
  });

  it("換哪件都差不到 1% 的格子標 lowImpact（外刀 Lv200：盾、腳 0%，身 0.7%）", () => {
    const low = Object.fromEntries(r.reference.gear.map((g) => [g.slot, g.lowImpact]));
    expect(low).toMatchObject({ shield: true, foot: true, body: true, weapon: false, cap: false, horse: false, wing: false });
    // 體質流的武器不給傷害，參考配置挑到的低等武器也標 lowImpact
    const vit = computeCombatRanking(BUILDS.find((b) => b.id === "fox-vit")!, 100, "horse");
    expect(vit.reference.gear.find((g) => g.slot === "weapon")?.lowImpact).toBe(true);
    expect(vit.reference.gear.find((g) => g.slot === "horse")?.lowImpact).toBe(false);
  });

  it("21 個流派、五個部位都算得出來且有正分的裝備；建議配置不用儲值活動飾品（但還是算得出分數）", () => {
    const topUp = getTopUpOrnamentIds();
    expect(computeCombatRanking(build, 200, "ornament2").entries.some((e) => topUp.has(e.id) && e.gain > 0)).toBe(true);
    for (const b of BUILDS) {
      const { gear } = computeCombatRanking(b, 200, "horse").reference;
      expect(gear.some((g) => topUp.has(g.id)), b.id).toBe(false);
      for (const slot of ["horse", "wing", "ornament1", "ornament2", "ornament3"] as const) {
        const x = computeCombatRanking(b, 200, slot);
        expect(x.reference.damage, `${b.id} ${slot}`).toBeGreaterThan(0);
        expect(x.entries.some((e) => e.gain > 0), `${b.id} ${slot}`).toBe(true);
      }
    }
  });
});
