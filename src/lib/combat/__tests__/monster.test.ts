import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { physical, type Rng } from "../damage";
import { MOB_CURVE, mobHit, mobNormalChance } from "../monster";

// 黃金測資：npm run combat:vectors 用 tthol-core 的 Go 公式產生。
interface Vectors {
  chance: { BaseHit: number; Dodge: number; Parry: number; Expected: number }[];
  hit: {
    DamageMin: number;
    DamageMax: number;
    Hit: number;
    Critical: number;
    Level: number;
    Def: number;
    Dodge: number;
    Parry: number;
    Calls: [number, number][];
    Kind: number;
    /** 怪物傷害的 roll；減傷用本站的式子，不跟 core（理由見 monster.ts）。 */
    Roll: number;
  }[];
}

const vectors = JSON.parse(readFileSync(path.join(__dirname, "mob-vectors.json"), "utf8")) as Vectors;

/** 照 Go 記下的 IntN(n) 序列重播：randrange(n) 直接回傳，randint(a, b) 是 a + IntN(b − a + 1)。 */
function replay(calls: [number, number][]): Rng & { left: () => number } {
  let i = 0;
  const take = (n: number) => {
    const call = calls[i++];
    if (!call) throw new Error("亂數用得比 Go 多");
    expect(call[0]).toBe(n);
    return call[1];
  };
  return {
    randrange: (stop) => take(stop),
    randint: (a, b) => a + take(b - a + 1),
    left: () => calls.length - i,
  };
}

describe("怪物普攻命中率（對拍 MobNormalChance）", () => {
  it("每一組都一樣", () => {
    expect(vectors.chance.length).toBeGreaterThan(0);
    expect(vectors.chance.filter((c) => mobNormalChance(c.BaseHit, c.Dodge, c.Parry) !== c.Expected)).toEqual([]);
  });

  it("曲線兩端維持端點值", () => {
    expect(mobNormalChance(1, 1000, 0)).toBe(MOB_CURVE[0][1]);
    expect(mobNormalChance(100000, 1, 0)).toBe(MOB_CURVE[MOB_CURVE.length - 1][1]);
  });
});

describe("怪物普攻一下（對拍 MobHit，重播同一串亂數）", () => {
  it("每一組都一樣，亂數用法也一樣", () => {
    // 1 重擊、3 沒中，其他是命中；測資要涵蓋三種結果，不然對拍沒有意義。
    expect(new Set(vectors.hit.map((c) => c.Kind)).size).toBe(3);
    for (const c of vectors.hit) {
      const rng = replay(c.Calls);
      const out = mobHit(
        { damageMin: c.DamageMin, damageMax: c.DamageMax, hit: c.Hit, critical: c.Critical },
        { level: c.Level, def: c.Def, dodge: c.Dodge, parry: c.Parry },
        rng,
      );
      expect(rng.left()).toBe(0);
      const kind = c.Kind === 1 ? "crit" : "hit";
      if (c.Kind === 3) expect(out).toEqual({ kind: "miss" });
      else expect(out).toEqual({ kind, damage: physical(c.Roll, c.Kind === 1 ? 200 : 100, c.Level, c.Def) });
    }
  });
});
