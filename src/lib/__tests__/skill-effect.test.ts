import { describe, it, expect } from "vitest";
import {
  casterPose,
  clonePose,
  effectFrameIndex,
  hitTicks,
  indexSprites,
  msPerTick,
  referencedSprites,
  showsTarget,
  stripFrameIndex,
  targetModeLabel,
  targetPose,
  totalTicks,
  type ActorStrip,
  type EffectSprite,
  type StripSet,
  type TimelineObject,
} from "../skill-effect";

function strip(...delays: number[]): ActorStrip {
  return {
    url: "x.png", width: null, height: null, cellW: 10, cellH: 10,
    frames: delays.length, anchorX: 0, anchorY: 0, delays,
  };
}
const caster: StripSet = { prepare: strip(7, 7, 7, 7), wait: strip(8), chop: strip(4, 4, 4, 4) };
const target: StripSet = {
  wait: strip(15, 15, 15, 15), hurt: strip(6, 6, 6, 6), death: strip(5, 5, 5, 999),
};

function obj(
  id: number, seq: number | null, action: string, frame: number,
  delay: number | null = null, cloneOf: number | null = null,
): TimelineObject {
  return [id, seq, action, frame, 0, 0, 0, 1, 1, 32, delay, 0, cloneOf];
}

it("stripFrameIndex：依每格 delay 累加，播完回 -1；覆寫值取代每格，0 或 null 沿用原本", () => {
  const d = [4, 4, 4, 4];
  expect([0, 3, 4, 15, 16].map((t) => stripFrameIndex(d, t))).toEqual([0, 0, 1, 3, -1]);
  expect([13, 27, 28].map((t) => stripFrameIndex(d, t, 7))).toEqual([1, 3, -1]);
  expect([stripFrameIndex(d, 4, null), stripFrameIndex(d, 4, 0)]).toEqual([1, 1]);
  expect(stripFrameIndex([], 0)).toBe(-1);
});

it("hitTicks：只取命中（含推測的）、依時間排序、同一刻多次命中不去重", () => {
  expect(hitTicks([
    { t: 20, o: [], e: [{ type: "hit", i: 2 }] },
    { t: 0, o: [] },
    { t: 5, o: [], e: [{ type: "other" }, { type: "hit" }, { type: "hit" }] },
    { t: 10, o: [], e: [{ type: "hit", i: 1 }, { type: "hit", i: 2, inferred: true }] },
  ])).toEqual([5, 5, 10, 10, 20]);
});

describe("casterPose", () => {
  it("腳本動作依 frame 與 delay 覆寫取格，播完回到 prepare 循環", () => {
    expect(casterPose(obj(1, null, "CHOP", 5), caster, 5)).toEqual({ action: "chop", index: 1 });
    expect(casterPose(obj(1, null, "CHOP", 13, 7), caster, 13)).toEqual({ action: "chop", index: 1 });
    expect(casterPose(obj(1, null, "CHOP", 99), caster, 28 + 9)).toEqual({ action: "prepare", index: 1 });
  });

  it("wait、未知動作、腳本已結束都走 prepare，沒有就退到 wait，再沒有就是 null", () => {
    for (const o of [obj(1, null, "WAIT", 0), obj(1, null, "NOPE", 0), undefined]) {
      expect(casterPose(o, caster, 0)?.action).toBe("prepare");
    }
    expect(casterPose(undefined, { wait: strip(8) }, 0)?.action).toBe("wait");
    expect(casterPose(undefined, {}, 0)).toBeNull();
  });
});

it("clonePose：1 複製施法者、2 用目標素材（沒畫目標就略過），其他值略過", () => {
  const chop = { source: "caster", pose: { action: "chop", index: 1 } };
  expect(clonePose(obj(30, null, "CHOP", 13, 7, 1), caster, target, 13)).toEqual(chop);
  expect(clonePose(obj(30, null, "WAIT", 0, null, 1), caster, null, 9)?.pose).toEqual({ action: "prepare", index: 1 });
  const hurt = obj(31, null, "HURT", 7, null, 2);
  expect(clonePose(hurt, caster, target, 0)).toEqual({ source: "target", pose: { action: "hurt", index: 1 } });
  expect(clonePose(hurt, caster, null, 0)).toBeNull();
  for (const cloneOf of [7, null]) {
    expect(clonePose(obj(32, null, "CHOP", 0, null, cloneOf), caster, target, 0)).toBeNull();
  }
});

it("作用對象：對敵人與地面才畫怪物，自己與隊友改用文字說明", () => {
  const modes = ["enemy", "ground", "self", "ally"] as const;
  expect(modes.map(showsTarget)).toEqual([true, true, false, false]);
  expect(modes.map(targetModeLabel)).toEqual([null, null, "自己", "隊友"]);
});

describe("targetPose", () => {
  it("命中前待機循環，命中起播受擊，播完回到待機", () => {
    const at = (tick: number) => targetPose(tick, [18], target, false);
    expect(at(17)).toEqual({ action: "wait", index: 1 });
    expect(at(18)).toEqual({ action: "hurt", index: 0 });
    expect(at(18 + 23)).toEqual({ action: "hurt", index: 3 });
    expect(at(18 + 24)?.action).toBe("wait");
  });

  it("擊倒：最後一次命中的受擊播完才倒地，停在最後一格", () => {
    const at = (tick: number) => targetPose(tick, [10, 20, 20], target, true);
    expect(at(10 + 8)).toEqual({ action: "hurt", index: 1 });
    expect(at(20)).toEqual({ action: "hurt", index: 0 });
    expect(at(20 + 24)).toEqual({ action: "death", index: 0 });
    expect(at(20 + 24 + 500)).toEqual({ action: "death", index: 3 });
  });

  it("缺少受擊或倒地動作時退回待機", () => {
    expect(targetPose(20, [18], { wait: strip(15) }, false)?.action).toBe("wait");
    expect(targetPose(48, [18], { wait: strip(15), hurt: strip(6) }, true)?.action).toBe("wait");
  });
});

it("特效素材去重、名稱轉小寫、略過角色物件；影格超出停在最後一格", () => {
  expect(referencedSprites([
    { t: 0, o: [obj(1, null, "CHOP", 0), obj(10, 5, "Fly", 0)] },
    { t: 1, o: [obj(10, 5, "FLY", 1), obj(11, 6, "Boom", 0)] },
  ])).toEqual([{ seq: 5, state: "fly" }, { seq: 6, state: "boom" }]);
  expect(indexSprites([{ seq: 5, state: "Fly" } as EffectSprite]).has("5:fly")).toBe(true);
  const sprite = { delays: [1, 1, 1], frames: 3 };
  expect([-1, 1, 9].map((t) => effectFrameIndex(t, sprite))).toEqual([0, 1, 2]);
});

it("總長多留一段收尾；三種播放速度", () => {
  expect(totalTicks(92)).toBe(122);
  expect((["tick", "slow", "step"] as const).map((s) => msPerTick(s, 16.67))).toEqual([16.67, 33.3, 100]);
});
