import { describe, it, expect } from "vitest";
import { getDb } from "@/lib/db";
import { getSkillEffectAvailability, getSkillEffectBundle } from "../skill-effect";
import { GET } from "@/app/api/skills/[id]/effect/route";
import { hitTicks, showsTarget, spriteKey, type SkillEffectBundle } from "@/lib/skill-effect";

const MAGIC_ID = 4; // 怒擊：cast_effect 508 / target，男 preset 100、女 preset 101

// 全表約 5000 個 (id, 等級)，逐一組 bundle 太慢；每種 (cast_effect, variant, target_mode) 取一組代表。
function presetKeys(): { id: number; level: number }[] {
  return getDb()
    .prepare(
      `SELECT MIN(magic_id) AS id, MIN(level) AS level FROM magic_effect_presets
       GROUP BY cast_effect, variant, target_mode, preset_id, hit_count, extra_hit_pct IS NULL`,
    )
    .all() as { id: number; level: number }[];
}

const lowestLevel = (id: number) =>
  (getDb().prepare("SELECT MIN(level) AS level FROM magic_effect_presets WHERE magic_id = ?").get(id) as {
    level: number;
  }).level;

/** 男角的施法資料、時間軸與命中 tick。 */
function cast(id: number, level: number) {
  const bundle = getSkillEffectBundle(id, level)!;
  const caster = bundle.casters.m!;
  const timeline = bundle.timelines[caster.timelineKey];
  return { bundle, caster, timeline, hits: hitTicks(timeline.frames) };
}

describe("skill-effect query", () => {
  it("沒有演出的技能、等級或無效 id 回 null", () => {
    for (const [id, level] of [[-1, 1], [0, 1], [999999999, 1], [MAGIC_ID, 9999], [MAGIC_ID, 0]]) {
      expect(getSkillEffectAvailability(id, level), `${id} Lv${level}`).toBeNull();
      expect(getSkillEffectBundle(id, level), `${id} Lv${level}`).toBeNull();
    }
  });

  it("同一個 id 不同等級是不同演出，沒指定時取最低等級；對自己放的不帶怪物", () => {
    expect(getSkillEffectAvailability(553)?.level).toBe(lowestLevel(553));
    const self = cast(553, 25);
    const enemy = cast(553, 35);
    expect(self.caster).toMatchObject({ timelineKey: "511:self:1", targetMode: "self" });
    expect(self.bundle.target).toBeNull();
    expect(enemy.caster).toMatchObject({ timelineKey: "320:target:1", targetMode: "enemy" });
    expect(enemy.bundle.target?.name).toBe("咆嘯雪狼");
    expect(getSkillEffectAvailability(553, 25)!.presets.m!.targetMode).toBe("self");
  });

  it("bundle：時間軸、施法者、目標與特效素材齊全，男女共用的時間軸只送一份", () => {
    const { bundle, timeline, hits } = cast(MAGIC_ID, 1);
    expect(Object.keys(bundle.timelines)).toEqual(["508:target:1"]);
    expect(timeline.tickMs).toBeGreaterThan(0);
    expect(timeline.ticks).toBeGreaterThan(0);
    expect(hits.length).toBeGreaterThan(0);
    for (const f of timeline.frames) for (const o of f.o) expect(o).toHaveLength(13);
    for (const caster of [bundle.casters.m!, bundle.casters.f!]) {
      expect(caster.label).toBeTruthy();
      expect(caster.strips).toHaveProperty("prepare");
      for (const s of Object.values(caster.strips)) {
        expect(s.delays).toHaveLength(s.frames);
        expect(s.delays.every(Number.isInteger)).toBe(true);
      }
    }
    expect(Object.keys(bundle.target!.strips).sort()).toEqual(["death", "hurt", "wait"]);
    expect(["add", "sub", "alpha", "normal"]).toContain(bundle.sprites[0].blend);
  });

  it("每種 preset 組合都組得出 bundle：素材只帶用得到的，怪物與命中段數照設定", () => {
    const missing = new Set<string>();
    for (const { id, level } of presetKeys()) {
      const where = `magic ${id} Lv${level}`;
      expect(getSkillEffectAvailability(id, level), where).not.toBeNull();
      const b = getSkillEffectBundle(id, level)!;
      expect(b, where).not.toBeNull();

      const objects = Object.values(b.timelines).flatMap((t) => t.frames.flatMap((f) => f.o));
      const used = new Set(objects.filter((o) => o[1] != null).map((o) => spriteKey(o[1]!, String(o[2]))));
      const have = new Set(b.sprites.map((s) => spriteKey(s.seq, s.state)));
      for (const key of have) expect(used.has(key), `${where} ${key}`).toBe(true);
      for (const key of used) if (!have.has(key)) missing.add(key);

      const casters = Object.values(b.casters);
      expect(b.target !== null, where).toBe(casters.some((c) => showsTarget(c.targetMode)));
      for (const c of casters) {
        expect(b.timelines[c.timelineKey].hitCount, where).toBe(c.hitCount);
        if (!c.extraTimelineKey) continue;
        expect(b.timelines[c.extraTimelineKey].hitCount, where).toBe(c.hitCount + 1);
      }
    }
    // 已知少數 (seq, state) 沒有素材，播放時靜默略過。
    expect(missing.size, [...missing].join()).toBeLessThanOrEqual(6);
  });

  it("多段技能的命中 tick 隨等級改變；沒有額外一擊時相關欄位是 null；不完整的演出有標記", () => {
    expect(cast(111, 1).hits).toEqual([0, 8]);
    const lv13 = cast(111, 13);
    expect(lv13.caster.hitCount).toBe(6);
    expect(lv13.hits).toEqual([0, 10, 20, 30, 40, 50]);
    expect(getSkillEffectAvailability(111, 13)!.presets.m!.hitCount).toBe(6);
    expect(getSkillEffectAvailability(104, 1)!.presets.m!.fidelity).toBe("partial");
    expect(cast(MAGIC_ID, 1).caster).toMatchObject({ extraHitPct: null, extraTimelineKey: null });
  });

  it("有額外一擊的技能：另帶一條多一段命中的時間軸", () => {
    const row = getDb()
      .prepare(
        `SELECT magic_id AS id, level, extra_hit_pct AS pct, hit_count AS hitCount
         FROM magic_effect_presets WHERE extra_hit_pct IS NOT NULL AND gender = 'm'
         ORDER BY magic_id, level LIMIT 1`,
      )
      .get() as { id: number; level: number; pct: number; hitCount: number };
    expect(getSkillEffectAvailability(row.id, row.level)!.presets.m!.extraHitPct).toBe(row.pct);
    const { bundle, caster, hits } = cast(row.id, row.level);
    expect(caster.extraHitPct).toBe(row.pct);
    expect(hits).toHaveLength(row.hitCount);
    expect(hitTicks(bundle.timelines[caster.extraTimelineKey!].frames)).toHaveLength(row.hitCount + 1);
  });
});

describe("GET /api/skills/[id]/effect", () => {
  const call = (id: string, query = "") =>
    GET(new Request(`http://x/api/skills/${id}/effect${query}`), { params: Promise.resolve({ id }) });

  it("回指定等級的演出與快取標頭；沒帶 level 時用最低等級", async () => {
    const res = await call("553", "?level=35");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=3600");
    const json = (await res.json()) as SkillEffectBundle;
    expect(json.level).toBe(35);
    expect(json.casters.m!.timelineKey).toBe("320:target:1");
    const lowest = (await (await call("553")).json()) as SkillEffectBundle;
    expect(lowest.level).toBe(lowestLevel(553));
  });

  it("level 不是正整數：400；沒有演出的技能或等級、id 無效：404", async () => {
    for (const bad of ["?level=0", "?level=-3", "?level=abc", "?level=1.5", "?level="]) {
      expect((await call(String(MAGIC_ID), bad)).status, bad).toBe(400);
    }
    expect((await call("999999999", "?level=1")).status).toBe(404);
    expect((await call(String(MAGIC_ID), "?level=9999")).status).toBe(404);
    expect((await call("abc")).status).toBe(404);
  });
});
