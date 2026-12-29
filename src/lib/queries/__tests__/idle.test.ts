import { describe, expect, it } from "vitest";
import {
  GAME_SPEED,
  IDLE_KEPT_ITEM_MARK,
  IDLE_STAGE_ID,
  IDLE_WEAPON_LADDERS,
  NOVICE_PRESET_IDS,
  NOVICE_WEAPON_ID,
  NOVICE_WEAPON_TYPE,
  TICK_MS,
  WEAPON_STYLES,
} from "@/configs/idle";
import { getDb } from "@/lib/db";
import { buildCombatant, presetProblem } from "@/lib/idle/character";
import { advance } from "@/lib/idle/engine";
import { skillOptions } from "@/lib/idle/skills";
import { makeState } from "@/lib/idle/__tests__/fixtures";
import type { IdleData, IdleState } from "@/lib/idle/types";
import { createLayout } from "@/lib/idle/create-layout";
import { composeDoll, dollParts } from "@/lib/idle/doll";
import { getIdlePreset, loadCreateAssets, loadIdleData, loadIdleSceneAssets, lookPresetId } from "../idle";
import { getStrips } from "../skill-effect";

const BARE_HAND = 300; // 移花宮・空手（男）
const SWORD = 304; // 移花宮・劍（男）：長劍 SWORD
const BARE_HAND_BAD = 200; // 惡人谷・空手（男）
const BLADE = 202; // 惡人谷・刀（男）：青銅刀 BLADE

const load = (presetId: number, weaponId?: number) => loadIdleData(IDLE_STAGE_ID, presetId, weaponId)!;

function freshState(data: IdleData): IdleState {
  return advance(makeState({ presetId: data.presetId, gender: data.gender, sectId: data.sectId, seed: 7 }), 0, data).state;
}

const styles = Object.values(WEAPON_STYLES).flat();
/** 每個武器流派（含入門弟子）× 男女，和它會用到的每一把武器。 */
const looks = (["m", "f"] as const).flatMap((gender) => [
  { presetId: NOVICE_PRESET_IDS[gender], weapons: [NOVICE_WEAPON_ID, ...IDLE_WEAPON_LADDERS[NOVICE_WEAPON_TYPE]] },
  ...styles.map((s) => ({
    presetId: s.presetIds[gender],
    weapons: [s.weaponItemId, ...IDLE_WEAPON_LADDERS[s.weaponType]],
  })),
]);

describe("loadIdleData（stage 147）", () => {
  const data = load(SWORD);

  it("載入怪物、出現權重、經驗表、預設武器，並快取", () => {
    expect(data.spawns).toContainEqual({ monsterId: 5407, weight: 23 });
    expect(data.monsters[5407]).toMatchObject({ level: 3, hp: 50, dropExp: 85, extraDef: 1, magicDef: 1, baseDodge: 57, dropMoneyMin: 2, dropMoneyMax: 4 });
    expect(data.levelExp.slice(1, 3)).toEqual([29, 108]);
    expect(data.weapon).toMatchObject({ id: 20101, typeName: "SWORD", damage: [18, 20] });
    expect(data).toMatchObject({ sectId: 4, gender: "m" });
    expect(load(SWORD)).toBe(data);
  });

  it("空手預設角色沒有武器；不存在的預設角色或地圖回 null", () => {
    expect(load(BARE_HAND).weapon).toBeNull();
    expect(loadIdleData(IDLE_STAGE_ID, 999999)).toBeNull();
    expect(loadIdleData(999999, SWORD)).toBeNull();
    expect(getIdlePreset(999999)).toBeNull();
  });

  it("技能的命中 tick 與施放時長取自時間軸", () => {
    const nebula = data.skills.find((s) => s.id === 112)!.levels[0]; // 星雲劍法
    expect(nebula).toMatchObject({ level: 1, learnLevel: 9, hitTicks: [20], castTicks: 20 });
    const petals = data.skills.find((s) => s.id === 111)!.levels[0]; // 落英繽紛
    expect(petals).toMatchObject({ hitTicks: [0, 8], castTicks: 79, p3: 2 });
  });

  it("空手、長劍、青銅刀可玩；不支援的武器與沒有門派的不行", () => {
    for (const id of [BARE_HAND, SWORD, BARE_HAND_BAD, BLADE]) expect(presetProblem(load(id))).toBeNull();
    // 無名島（弓）、入門弟子、曼陀・扇
    for (const id of [508, 100, 1220]) expect(presetProblem(load(id)), `${id}`).not.toBeNull();
  });

  it("掉落的道具都有名稱，含不能煉化的魂石", () => {
    const ids = Object.values(data.monsters).flatMap((m) => m.drops.map((d) => d.itemId));
    const names = ids.map((id) => data.items[id]?.name);
    expect(names.every(Boolean)).toBe(true);
    expect(names.some((name) => name.includes(IDLE_KEPT_ITEM_MARK))).toBe(true);
  });
});

describe("技能可選範圍", () => {
  const choose = (presetId: number, level: number, attributes: IdleState["attributes"]) => {
    const data = load(presetId);
    return skillOptions(data, level, buildCombatant({ sectId: 4, level, attributes }, data));
  };

  it("只列手上武器能用的招式，取可學的最高級，預設是期望傷害最高；Lv8 以下沒得學", () => {
    const novice = choose(SWORD, 8, freshState(load(SWORD)).attributes);
    expect(novice).toEqual({ options: [], defaultSkillId: null });
    const sword = choose(SWORD, 15, { str: 20, pow: 1, vit: 1, agi: 1, dex: 20, wis: 1 });
    const ids = sword.options.map((o) => o.skillId);
    expect(ids).toEqual(expect.arrayContaining([111, 112, 113]));
    expect(ids).not.toContain(114); // 無相明玉掌：掌法要空手
    expect(sword.options.find((o) => o.skillId === 112)!.level).toBe(2); // Lv13 學到 Lv2
    const best = sword.options.reduce((a, b) => (b.expected > a.expected ? b : a));
    expect(sword.defaultSkillId).toBe(best.skillId);

    const palm = choose(BARE_HAND, 15, { str: 1, pow: 20, vit: 1, agi: 1, dex: 20, wis: 1 });
    expect(palm.options.map((o) => o.skillId)).toContain(114);
    expect(palm.options.map((o) => o.skillId)).not.toContain(112);
  });
});

describe("真實資料跑引擎", () => {
  // 沒有新手裝時，空手全 1 的角色一小時擊倒 0 隻、倒地 55 次，永遠升不了級（2026-12-06 實測）。
  it.each([BARE_HAND, SWORD, BARE_HAND_BAD, BLADE])("預設角色 %i 完全不配點，一小時內會升級，不會卡在倒地循環", (presetId) => {
    const data = load(presetId);
    const hour = Math.floor((3600 * 1000 * GAME_SPEED) / TICK_MS);
    const { state, summary } = advance(freshState(data), hour, data);
    expect(state.level).toBeGreaterThanOrEqual(5);
    // 倒地的時間（每次 60 秒）不到一半。
    expect(summary.deaths * 60).toBeLessThan(1800);
  });

  it("12 小時離線快轉在 1 秒內算完，結果與逐事件的路徑一致", () => {
    const data = load(SWORD);
    const state = freshState(data);
    const ticks = Math.floor((12 * 3600 * 1000 * GAME_SPEED) / TICK_MS);
    const started = performance.now();
    const fast = advance(state, ticks, data);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(fast.summary.kills).toBeGreaterThan(100);
    const full = advance(state, ticks, data, { collectEvents: true });
    expect(fast.summary).toEqual(full.summary);
    expect(fast.state).toEqual(full.state);
  });
});

describe("建立角色視窗（NewCreate-1）", () => {
  const assets = loadCreateAssets();
  const layout = createLayout(assets.window);

  it("選擇鈕與屬性列：標籤、數值、按鈕對在同一列；「種族：」改成「出生地：」", () => {
    expect(layout).toMatchObject({ width: 404, height: 364 });
    expect(layout.pickers.map((p) => p.key)).toEqual(["gender", "hair", "hairColor", "portrait", "story", "birthplace"]);
    expect(layout.pickers.at(-1)!.label).toBe("出生地：");
    expect(layout.labels.map((l) => l.text)).not.toContain("種族：");
    for (const { left, value, right } of layout.pickers) {
      expect(Math.abs(left.box.y - value.y)).toBeLessThanOrEqual(2);
      expect(left.box.y).toBe(right.box.y);
      expect(left.box.x < value.x && value.x < right.box.x).toBe(true);
    }
    expect(layout.attributes.map((a) => a.key)).toEqual(["str", "vit", "agi", "dex", "wis", "pow"]);
    for (const { label, value, plus, minus } of layout.attributes) {
      const text = layout.labels.find((l) => l.text === label)!;
      for (const box of [text.box, plus.box, minus.box]) expect(Math.abs(box.y - value.y)).toBeLessThanOrEqual(2);
      expect(value.x < plus.box.x && plus.box.x < minus.box.x).toBe(true);
    }
  });

  it("按鈕圖與紙娃娃的動作圖齊全", () => {
    const small = [...layout.pickers.flatMap((p) => [p.left, p.right]), ...layout.attributes.flatMap((a) => [a.plus, a.minus])];
    for (const b of small) expect(Object.keys(b.icons).sort()).toEqual(["down", "focus", "normal"]);
    for (const b of [layout.finish, layout.back]) {
      expect(Object.keys(b.icons).sort()).toEqual(["disable", "down", "focus", "normal"]);
    }
    for (const gender of ["m", "f"] as const) {
      expect(Object.keys(assets.strips[gender])).toEqual(expect.arrayContaining(["wait", "walk", "attack1"]));
    }
  });
});

describe("煉化武器線與覺醒", () => {
  const row = getDb().prepare("SELECT type_name AS type, base_lv AS level, value, no_drop AS noDrop FROM items WHERE id = ?");
  const item = (id: number) => row.get(id) as { type: string; level: number; value: number; noDrop: number };

  it("設定的武器都存在、類型對、可掉落，等級遞增且不超過 20；價格不是活動武器的 5 / 500", () => {
    for (const [type, ids] of Object.entries(IDLE_WEAPON_LADDERS)) {
      const items = ids.map(item);
      for (const [i, it] of items.entries()) {
        expect(it, `${type} ${ids[i]}`).toMatchObject({ type, noDrop: 0 });
        expect(it.value > 100 && it.value !== 500, `${ids[i]}`).toBe(true);
      }
      const levels = items.map((it) => it.level);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
      expect(levels.at(-1)).toBeLessThanOrEqual(20);
      expect(new Set(ids).size).toBe(ids.length);
    }
    for (const style of styles) expect(item(style.weaponItemId).type, style.key).toBe(style.weaponType);
  });

  it("只有精工武器能覺醒（費用與成功率照原作），每條武器線最後一把都能覺醒", () => {
    for (const style of styles) {
      const { armory } = load(style.presetIds.m, style.weaponItemId);
      for (const w of armory) {
        const where = `${style.key} ${w.name}`;
        expect(w.awaken != null, where).toBe(w.name.startsWith("精工"));
        if (!w.awaken) continue;
        expect(w.awaken.map((s) => s.level)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(w.awaken.map((s) => s.fee)).toEqual([500, 1000, 5000, 10_000, 20_000, 30_000, 50_000]);
        expect(w.awaken.map((s) => s.success)).toEqual([1_000_000, 1_000_000, 1_000_000, 900_000, 750_000, 600_000, 450_000]);
        // 拳套用法術武器表（內勁），其他用單手武器表（物攻）。
        expect(w.awaken[6].help, where).toContain(style.weaponType === "PUNCHER" ? "內勁+16" : "物攻+16");
      }
      expect(armory.at(-1)!.awaken, style.key).not.toBeNull();
    }
  });

  it("覺醒只加在身上那把：刀加物攻、拳套加內勁，不能覺醒的武器不算", () => {
    const attacker = (data: IdleData, awaken?: Record<string, number>) => {
      const attributes = { str: 10, pow: 10, vit: 1, agi: 1, dex: 10, wis: 1 };
      return buildCombatant({ sectId: data.sectId, level: 20, attributes, awaken }, data).attacker;
    };
    const fine = load(BLADE, 20011); // 精工獵刀
    expect(attacker(fine, { "20011": 3 }).atk - attacker(fine).atk).toBe(4);
    expect(attacker(fine, { "20011": 7 }).atk - attacker(fine).atk).toBe(16);
    expect(attacker(fine, { "20047": 5 }).atk).toBe(attacker(fine).atk);
    const ultimate = load(BLADE, 20047); // 究極獵刀
    expect(ultimate.weaponEnhancement).toBeNull();
    expect(attacker(ultimate, { "20047": 5 }).atk).toBe(attacker(ultimate).atk);
    const glove = load(BARE_HAND, 20222); // 精工烏墨手套
    expect(attacker(glove, { "20222": 7 }).matk - attacker(glove).matk).toBe(16);
  });
});

describe("角色手上的武器外觀（lookPresetId）", () => {
  const mainSeq = getDb().prepare("SELECT sequence FROM item_doll WHERE item_id = ? AND gender = ? AND role = 'main' AND has_part");
  const presetRow = getDb().prepare("SELECT sect_id AS sectId, gender, weapon_item_id AS weaponItemId FROM effect_presets WHERE id = ?");
  const preset = (id: number) => presetRow.get(id) as { sectId: number; gender: string; weaponItemId: number };

  it("每個流派 × 男女 × 每把武器：畫出來的外觀和身上的一樣，而且有待機、走路、普攻圖", () => {
    for (const { presetId, weapons } of looks) {
      const { sectId, gender } = preset(presetId);
      for (const weaponId of weapons) {
        const look = lookPresetId(presetId, weaponId);
        const where = `${presetId} 武器 ${weaponId} → 預設角色 ${look}`;
        const drawn = preset(look);
        expect(drawn, where).toMatchObject({ sectId, gender });
        expect(mainSeq.get(drawn.weaponItemId, gender), where).toEqual(mainSeq.get(weaponId, gender));
        expect(Object.keys(getStrips("preset", look)), where).toEqual(expect.arrayContaining(["wait", "walk", "attack1"]));
      }
    }
  });

  it("同外觀共用一組圖（青銅刀 = 獵刀），長刀換圖；沒武器或查不到外觀就用原本的預設角色", () => {
    expect(lookPresetId(BLADE, 20002)).toBe(BLADE);
    expect(lookPresetId(BLADE, 20003)).not.toBe(BLADE);
    expect(lookPresetId(BARE_HAND, null)).toBe(BARE_HAND);
    expect(lookPresetId(BLADE, 99_999_999)).toBe(BLADE);
  });

  // 原作的武器部件在 wait / walk 是 nullshp（收起來），只有備戰、普攻與招式畫得出武器，所以比 attack1。
  it("場景素材照身上的武器挑動作圖", () => {
    const [bronze, long] = [20001, 20003].map((id) => loadIdleSceneAssets(load(BLADE, id)));
    const drawn = long.casterStrips.attack1.url;
    expect(drawn).toBe(getStrips("preset", lookPresetId(BLADE, 20003)).attack1.url);
    expect(drawn).not.toBe(bronze.casterStrips.attack1.url);
  });
});

describe("紙娃娃圖層（loadDollLayout / composeDoll）", () => {
  // tthol_data 端已逐像素比過圖層；這裡確認 genbu 的疊法算出同樣的格子與錨點。武器取線上的第一把和最後一把。
  it("不穿防具時，每個流派 × 男女疊出的動作和預設角色動作圖的格子、腳底、停留時間一樣", () => {
    for (const { presetId, weapons } of looks) {
      for (const weaponId of [weapons[0], weapons.at(-1)!]) {
        const layout = loadIdleSceneAssets(load(presetId, weaponId)).casterDoll!;
        const composed = composeDoll(layout, dollParts(layout, weaponId, []));
        for (const [action, strip] of Object.entries(getStrips("preset", lookPresetId(presetId, weaponId)))) {
          const { cellW, cellH, anchorX, anchorY, delays, frames } = strip;
          const where = `${presetId} 武器 ${weaponId} ${action}`;
          expect(composed[action], where).toMatchObject({ cellW, cellH, anchorX, anchorY, delays });
          expect(composed[action].frames, where).toHaveLength(frames);
        }
      }
    }
  }, 30_000);

  it("穿上有外觀的防具：衣、帽、鞋、盾換成那件的部位，帽子讓角色變高；沒外觀的新手裝不影響", () => {
    const layout = loadIdleSceneAssets(load(BLADE, 20001)).casterDoll!;
    const bare = dollParts(layout, 20001, []);
    expect(layout.items[23002]).toBeUndefined(); // 新手用布衣
    expect(dollParts(layout, 20001, [23002, 23001])).toEqual(bare);
    const dressed = dollParts(layout, 20001, [21045, 20905, 21146, 20801]); // 青錦布甲 道冠 藍布鞋 木盾
    expect(dressed.body).not.toBe(bare.body);
    expect(dressed.foot).not.toBe(bare.foot);
    expect(dressed.cap).toBeDefined();
    expect(dressed.left).toBeDefined();
    const a = composeDoll(layout, bare).wait;
    const b = composeDoll(layout, dressed).wait;
    expect(b.frames[0].map((d) => d.url)).not.toEqual(a.frames[0].map((d) => d.url));
    expect(b.anchorY).toBeGreaterThan(a.anchorY);
  });
});
