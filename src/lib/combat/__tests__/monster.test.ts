import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { physical, type Rng } from "../damage";
import { MOB_CURVE, mobHit, mobNormalChance } from "../monster";

// 黃金測資：scripts/combat/mob_vectors.go 用 tthol-emulator 的 Go 實作產生（node scripts/combat/mob-vectors.mjs）。
interface Vectors {
  chance: { BaseHit: number; Dodge: number; Parry: number; Expected: number }[];
  physical: { Base: number; Mult: number; Level: number; Defence: number; Expected: number }[];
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
    Damage: number;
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

describe("怪物普攻命中率（對拍 emulator MobNormalChance）", () => {
  it("每一組都一樣", () => {
    expect(vectors.chance.length).toBeGreaterThan(0);
    expect(vectors.chance.filter((c) => mobNormalChance(c.BaseHit, c.Dodge, c.Parry) !== c.Expected)).toEqual([]);
  });

  it("曲線兩端維持端點值", () => {
    expect(mobNormalChance(1, 1000, 0)).toBe(MOB_CURVE[0][1]);
    expect(mobNormalChance(100000, 1, 0)).toBe(MOB_CURVE[MOB_CURVE.length - 1][1]);
  });
});

it("怪物傷害（對拍 emulator Physical）：每一組都一樣", () => {
  expect(vectors.physical.length).toBeGreaterThan(0);
  const wrong = vectors.physical.filter((c) => physical(c.Base, c.Mult, c.Level, c.Defence, 0, true) !== c.Expected);
  expect(wrong).toEqual([]);
});

describe("怪物普攻一下（對拍 emulator MobHit，重播同一串亂數）", () => {
  it("400 組都一樣，亂數用法也一樣", () => {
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
      expect(out).toEqual(c.Kind === 3 ? { kind: "miss" } : { kind, damage: c.Damage });
    }
  });
});
