import { describe, it, expect } from "vitest";
import {
  presets,
  chipPresets,
  getPresetById,
  getPresetByLabel,
  PRESET_PRIMARY_STATS,
} from "../presets";

// Snapshot of LINE bot's weighted.config.js at the time of porting
// (../tthol-line-bot/src/configs/weighted.config.js).
// 手甲 is intentionally excluded — genbu re-tuned it per player interview
// (物攻 > 技巧 > 命中) and no longer mirrors the LINE bot config.
const lineBotConfig = [
  {
    type: "純玄系列",
    params: [
      { key: "wis", value: 7 },
      { key: "dex", value: 3 },
      { key: "hit", value: 1 },
      { key: "def", value: 0.5 },
      { key: "mdef", value: 0.25 },
    ],
  },
  {
    type: "純外系列",
    params: [
      { key: "str", value: 11 },
      { key: "atk", value: 1 },
      { key: "dex", value: 3 },
      { key: "hit", value: 1 },
      { key: "def", value: 0.5 },
      { key: "mdef", value: 0.5 },
    ],
  },
  {
    type: "純內系列",
    params: [
      { key: "pow", value: 9 },
      { key: "matk", value: 1 },
      { key: "dex", value: 3 },
      { key: "hit", value: 1 },
      { key: "def", value: 0.5 },
      { key: "mdef", value: 0.5 },
    ],
  },
  {
    type: "玄內系列",
    params: [
      { key: "wis", value: 7 },
      { key: "pow", value: 5 },
      { key: "matk", value: 1 },
      { key: "dex", value: 3 },
      { key: "hit", value: 1 },
      { key: "def", value: 0.5 },
      { key: "mdef", value: 0.25 },
    ],
  },
  {
    type: "玄外系列",
    params: [
      { key: "wis", value: 7 },
      { key: "str", value: 5 },
      { key: "atk", value: 1 },
      { key: "dex", value: 3 },
      { key: "hit", value: 1 },
      { key: "def", value: 0.5 },
      { key: "mdef", value: 0.5 },
    ],
  },
  {
    type: "爆刀",
    params: [
      { key: "agi", value: 7 },
      { key: "str", value: 7 },
      { key: "critical", value: 5 },
      { key: "def", value: 0.75 },
      { key: "mdef", value: 0.75 },
    ],
  },
];

describe("presets parity with LINE bot weighted.config.js", () => {
  // Every LINE bot preset must remain present with identical weights;
  // genbu-only additions (extras) are allowed.
  it("includes every LINE bot preset", () => {
    for (const cfg of lineBotConfig) {
      expect(
        presets.find((p) => p.label === cfg.type),
        `preset ${cfg.type}`,
      ).toBeDefined();
    }
  });

  for (const cfg of lineBotConfig) {
    it(`${cfg.type} has identical weights`, () => {
      const p = presets.find((x) => x.label === cfg.type);
      expect(p, `preset labelled ${cfg.type}`).toBeDefined();
      const expected: Record<string, number> = {};
      for (const { key, value } of cfg.params) expected[key] = value;
      expect(p!.weights).toEqual(expected);
    });
  }
});

describe("血量 / 閃躲（genbu-only，2026-12-05）", () => {
  it("權重照使用者確認的初稿", () => {
    expect(getPresetById("tank")?.weights).toEqual({ hp: 0.07, mp: 0.02, vit: 7, def: 0.5, mdef: 0.5 });
    expect(getPresetById("evasion")?.weights).toEqual({ dodge: 1, agi: 3 });
  });

  it("特色屬性用明寫的，不從最大權重推（不然會是根骨、身法）", () => {
    expect(PRESET_PRIMARY_STATS.get("tank")).toEqual(["hp"]);
    expect(PRESET_PRIMARY_STATS.get("evasion")).toEqual(["dodge"]);
  });

  it("不參與流派標籤；8 組流派配方都參與", () => {
    expect(chipPresets.map((p) => p.id)).not.toContain("tank");
    expect(chipPresets.map((p) => p.id)).not.toContain("evasion");
    expect(chipPresets).toHaveLength(presets.length - 2);
  });

  it("沒明寫特色屬性的配方照舊由權重推", () => {
    expect(PRESET_PRIMARY_STATS.get("pure-str")).toEqual(["str"]);
    expect(PRESET_PRIMARY_STATS.get("gauntlet")).toEqual(["atk", "dex"]);
  });
});

describe("preset lookup helpers", () => {
  it("finds by id", () => {
    expect(getPresetById("pure-str")?.label).toBe("純外系列");
  });
  it("finds by label", () => {
    expect(getPresetByLabel("手甲")?.id).toBe("gauntlet");
  });
  it("returns null for missing", () => {
    expect(getPresetById("nope")).toBeNull();
  });
});
