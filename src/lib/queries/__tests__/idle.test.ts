import { describe, expect, it } from "vitest";
import {
  GAME_SPEED,
  IDLE_KEPT_ITEM_MARK,
  IDLE_STAGE_ID,
  IDLE_WEAPON_LADDERS,
  NOVICE_PRESET_IDS,
  NOVICE_WEAPON_ID,
  NOVICE_WEAPON_TYPE,
  SEARCH_TICKS,
  TICK_MS,
  WEAPON_STYLES,
} from "@/configs/idle";
import { getDb } from "@/lib/db";
import { applyAllocation } from "@/lib/idle/allocation";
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

function freshState(data: IdleData): IdleState {
  return advance(makeState({ presetId: data.presetId, gender: data.gender, sectId: data.sectId, seed: 7 }), 0, data).state;
}

/** Lv1 的 6 點：技巧 4、外功 2（對肉靶龜命中約 95 %）。量測用的固定配法，不是推薦配點。 */
function withTestAllocation(state: IdleState): IdleState {
  const applied = applyAllocation(state, { dex: 4, str: 2 });
  if ("error" in applied) throw new Error(applied.error);
  return { ...state, attributes: applied.attributes, unspentPoints: state.unspentPoints - applied.cost };
}

/**
 * 把等級凍結在 Lv1、只打一種怪：量平均每隻要幾 tick。量的是出手的速度，所以拿掉怪的反擊
 * （凍結在 Lv1、全 1 的角色打龜會倒地、復活只剩 10%，量不出東西；實際會升級脫離，見下面「新角色一小時」）。
 */
function ticksPerKill(data: IdleData, monsterId: number, state: IdleState, kills = 120): number {
  const frozen: IdleData = {
    ...data,
    monsters: { [monsterId]: { ...data.monsters[monsterId], attack: null } },
    spawns: [{ monsterId, weight: 1 }],
    levelExp: [0, 1e12],
  };
  let cur = state;
  let ticks = 0;
  while (cur.stats.kills < kills) {
    cur = advance(cur, 600, frozen).state;
    ticks += 600;
    if (ticks > 60 * 3600 * 24) throw new Error("打不死");
  }
  return ticks / cur.stats.kills;
}

describe("loadIdleData（stage 147）", () => {
  const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;

  it("載入兩隻怪、出現權重、經驗表、預設武器", () => {
    expect(data).not.toBeNull();
    expect(data.spawns).toEqual([
      { monsterId: 5407, weight: 23 },
      { monsterId: 5408, weight: 23 },
    ]);
    expect(data.monsters[5407]).toMatchObject({ level: 3, hp: 50, dropExp: 85, extraDef: 1, magicDef: 1, baseDodge: 65, dropMoneyMin: 2, dropMoneyMax: 4 });
    expect(data.monsters[5408]).toMatchObject({ level: 5, hp: 110, dropExp: 94, baseDodge: 67, dropMoneyMin: 1, dropMoneyMax: 7 });
    expect(data.levelExp[1]).toBe(29);
    expect(data.levelExp[2]).toBe(108);
    expect(data.levelExp).toHaveLength(201);
    expect(data.weapon).toMatchObject({ id: 20101, typeName: "SWORD", damage: [18, 20] });
    expect(data.sectId).toBe(4);
    expect(data.gender).toBe("m");
  });

  it("空手預設角色沒有武器；不存在的預設角色或地圖回 null", () => {
    expect(loadIdleData(IDLE_STAGE_ID, BARE_HAND)!.weapon).toBeNull();
    expect(loadIdleData(IDLE_STAGE_ID, 999999)).toBeNull();
    expect(loadIdleData(999999, SWORD)).toBeNull();
    expect(getIdlePreset(999999)).toBeNull();
  });

  it("技能的命中 tick 與施放時長取自時間軸（星雲劍法 20 / 20，落英繽紛 0 與 8 / 79）", () => {
    const nebula = data.skills.find((s) => s.id === 112)!.levels[0];
    expect(nebula).toMatchObject({ level: 1, learnLevel: 9, hitTicks: [20], castTicks: 20 });
    const petals = data.skills.find((s) => s.id === 111)!.levels[0];
    expect(petals).toMatchObject({ hitTicks: [0, 8], castTicks: 79, p3: 2 });
  });

  it("同一組參數回傳同一份（快取）", () => {
    expect(loadIdleData(IDLE_STAGE_ID, SWORD)).toBe(data);
  });
});

describe("預設角色是否可玩", () => {
  it("空手、長劍、青銅刀可玩；弓（木紋手甲）、入門弟子（sect 1）不行", () => {
    for (const id of [BARE_HAND, SWORD, BARE_HAND_BAD, BLADE]) {
      expect(presetProblem(loadIdleData(IDLE_STAGE_ID, id)!)).toBeNull();
    }
    expect(presetProblem(loadIdleData(IDLE_STAGE_ID, 508)!)).not.toBeNull(); // 無名島 sect 16
    expect(presetProblem(loadIdleData(IDLE_STAGE_ID, 100)!)).not.toBeNull(); // 入門弟子 sect 1
    expect(presetProblem(loadIdleData(IDLE_STAGE_ID, 1220)!)).not.toBeNull(); // 曼陀・扇（CLAW 不支援）
  });
});

describe("技能可選範圍", () => {
  it("Lv1..8 沒有任何門派技能可學（最低 char_level 9）", () => {
    const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;
    const choice = skillOptions(data, 8, buildCombatant({ sectId: 4, level: 8, attributes: freshState(data).attributes }, data));
    expect(choice).toEqual({ options: [], defaultSkillId: null });
  });

  it("Lv15 的移花宮拿劍：只有劍法，取可學的最高級，預設是期望傷害最高", () => {
    const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;
    const attributes = { str: 20, pow: 1, vit: 1, agi: 1, dex: 20, wis: 1 };
    const choice = skillOptions(data, 15, buildCombatant({ sectId: 4, level: 15, attributes }, data));
    const ids = choice.options.map((o) => o.skillId);
    expect(ids).toContain(111); // 落英繽紛
    expect(ids).toContain(112); // 星雲劍法
    expect(ids).toContain(113); // 落月
    expect(ids).not.toContain(114); // 無相明玉掌：掌法要空手
    expect(choice.options.find((o) => o.skillId === 112)!.level).toBe(2); // Lv13 學到 Lv2
    const best = choice.options.reduce((a, b) => (b.expected > a.expected ? b : a));
    expect(choice.defaultSkillId).toBe(best.skillId);
  });

  it("空手的移花宮只有掌法", () => {
    const data = loadIdleData(IDLE_STAGE_ID, BARE_HAND)!;
    const attributes = { str: 1, pow: 20, vit: 1, agi: 1, dex: 20, wis: 1 };
    const choice = skillOptions(data, 15, buildCombatant({ sectId: 4, level: 15, attributes }, data));
    const ids = choice.options.map((o) => o.skillId);
    expect(ids).toContain(114);
    expect(ids).not.toContain(112);
  });
});

describe("Lv1 預設配點能打死兩隻怪（平均每隻幾 tick）", () => {
  const rows: string[] = [];
  const cases = [
    ["移花宮・空手", BARE_HAND],
    ["移花宮・劍", SWORD],
    ["惡人谷・空手", BARE_HAND_BAD],
    ["惡人谷・刀", BLADE],
  ] as const;

  it.each(cases)("%s", (label, presetId) => {
    const data = loadIdleData(IDLE_STAGE_ID, presetId)!;
    const base = freshState(data);
    const tuned = withTestAllocation(base);
    expect(tuned.unspentPoints).toBe(0);
    const cells: string[] = [];
    for (const monsterId of [5407, 5408]) {
      const allOne = ticksPerKill(data, monsterId, base, 30);
      const auto = ticksPerKill(data, monsterId, tuned);
      expect(Number.isFinite(auto)).toBe(true);
      const seconds = (auto * TICK_MS) / GAME_SPEED / 1000;
      const perHour = 3600 / seconds;
      cells.push(
        `${monsterId}: alloc ${auto.toFixed(0)} ticks = ${seconds.toFixed(1)} s/kill = ${perHour.toFixed(0)} kills/h` +
          ` (all-1: ${allOne.toFixed(0)} ticks)`,
      );
      expect(auto).toBeGreaterThan(SEARCH_TICKS);
    }
    rows.push(`${label} [${presetId}] attrs ${JSON.stringify(tuned.attributes)} | ${cells.join(" | ")}`);
  });

  it("輸出量測結果", () => {
    console.log(`GAME_SPEED ${GAME_SPEED}\n${rows.join("\n")}`);
  });
});

describe("新角色一小時（有怪物反擊、穿新手裝、完全不配點）", () => {
  // 沒有新手裝時，空手全 1 的角色一小時擊倒 0 隻、倒地 55 次，永遠升不了級（2026-12-06 實測）。
  it.each([
    ["移花宮・空手", BARE_HAND],
    ["移花宮・劍", SWORD],
    ["惡人谷・空手", BARE_HAND_BAD],
    ["惡人谷・刀", BLADE],
  ] as const)("%s 會升級，不會卡在倒地循環", (_label, presetId) => {
    const data = loadIdleData(IDLE_STAGE_ID, presetId)!;
    const hour = Math.floor((3600 * 1000 * GAME_SPEED) / TICK_MS);
    const { state, summary } = advance(freshState(data), hour, data);
    expect(state.level).toBeGreaterThanOrEqual(5);
    // 倒地的時間（每次 60 秒）不到一半。
    expect(summary.deaths * 60).toBeLessThan(1800);
  });
});

describe("12 小時離線快轉", () => {
  it("2,592,000 ticks 在 1 秒內結算完，且與事件路徑一致（Lv1 打到升級的真實資料）", () => {
    const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;
    const state = withTestAllocation(freshState(data));
    const ticks = Math.floor((12 * 3600 * 1000 * GAME_SPEED) / TICK_MS);
    const started = performance.now();
    const fast = advance(state, ticks, data);
    const elapsed = performance.now() - started;
    console.log(
      `12h fast-forward: ${elapsed.toFixed(0)} ms, ${fast.summary.kills} kills, Lv${fast.summary.levelBefore} -> Lv${fast.summary.levelAfter}, ` +
        `${fast.summary.exp} exp, ${fast.summary.money} money`,
    );
    expect(elapsed).toBeLessThan(1000);
    expect(fast.summary.kills).toBeGreaterThan(100);

    const full = advance(state, ticks, data, { collectEvents: true });
    expect(fast.summary).toEqual(full.summary);
    expect(fast.state).toEqual(full.state);
  });
});

describe("建立角色視窗（NewCreate-1）", () => {
  const assets = loadCreateAssets();
  const layout = createLayout(assets.window);

  it("404×364，底圖是 icon 271，控制項座標是視窗內的相對座標", () => {
    expect(layout).toMatchObject({ width: 404, height: 364 });
    expect(layout.backgroundUrl).toMatch(/^https:\/\//);
    expect(layout.name).toEqual({ x: 278, y: 44, w: 95, h: 16 });
    expect(layout.month).toEqual({ x: 277, y: 68, w: 29, h: 16 });
    expect(layout.day).toEqual({ x: 329, y: 68, w: 30, h: 16 });
    expect(layout.description).toEqual({ x: 31, y: 170, w: 171, h: 61 });
    expect(layout.dollAnchor).toEqual({ x: 145, y: 145 });
  });

  it("六列選擇鈕：標籤與方向鈕同一列，133 的「種族：」改成「出生地：」", () => {
    expect(layout.pickers.map((p) => [p.key, p.label])).toEqual([
      ["gender", "性別："],
      ["hair", "髮型："],
      ["hairColor", "髮色："],
      ["portrait", "頭像："],
      ["story", "劇情頭像："],
      ["birthplace", "出生地："],
    ]);
    for (const row of layout.pickers) {
      expect(Math.abs(row.left.box.y - row.value.y)).toBeLessThanOrEqual(2);
      expect(row.left.box.y).toBe(row.right.box.y);
      expect(row.left.box.x).toBeLessThan(row.value.x);
      expect(row.right.box.x).toBeGreaterThan(row.value.x);
    }
    expect(layout.labels.map((l) => l.text)).not.toContain("種族：");
  });

  it("六項屬性：標籤、數值與加減鈕在同一列（左欄外功 / 根骨 / 身法，右欄技巧 / 玄學 / 內力）", () => {
    expect(layout.attributes.map((a) => [a.key, a.label])).toEqual([
      ["str", "外功："],
      ["vit", "根骨："],
      ["agi", "身法："],
      ["dex", "技巧："],
      ["wis", "玄學："],
      ["pow", "內力："],
    ]);
    for (const row of layout.attributes) {
      const label = layout.labels.find((l) => l.text === row.label)!;
      expect(Math.abs(label.box.y - row.value.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(row.plus.box.y - row.value.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(row.minus.box.y - row.value.y)).toBeLessThanOrEqual(2);
      expect(row.plus.box.x).toBeLessThan(row.minus.box.x);
      expect(row.value.x).toBeLessThan(row.plus.box.x);
    }
  });

  it("按鈕圖：方向、加減鈕有 normal / focus / down；設定完成與回上一頁另有 disable", () => {
    const small = [...layout.pickers.flatMap((p) => [p.left, p.right]), ...layout.attributes.flatMap((a) => [a.plus, a.minus])];
    for (const b of small) expect(Object.keys(b.icons).sort()).toEqual(["down", "focus", "normal"]);
    for (const b of [layout.finish, layout.back]) {
      expect(Object.keys(b.icons).sort()).toEqual(["disable", "down", "focus", "normal"]);
      expect(b.box).toMatchObject({ w: 108, h: 27 });
    }
  });

  it("紙娃娃：入門弟子・刀男女都有待機與走路的動作圖", () => {
    for (const gender of ["m", "f"] as const) {
      expect(assets.strips[gender].wait?.frames).toBeGreaterThan(0);
      expect(assets.strips[gender].walk?.frames).toBeGreaterThan(1);
      expect(assets.strips[gender].attack1).toBeDefined();
    }
  });
});

describe("煉化武器線（IDLE_WEAPON_LADDERS）", () => {
  const row = getDb().prepare("SELECT id, name, type_name AS type, base_lv AS level, value, no_drop AS noDrop FROM items WHERE id = ?");

  it("每把都存在、類型對、可掉落，等級遞增且不超過 20；價格是正常的 value（不是活動武器的 5 / 500）", () => {
    for (const [type, ids] of Object.entries(IDLE_WEAPON_LADDERS)) {
      let last = 0;
      for (const id of ids) {
        const item = row.get(id) as { name: string; type: string; level: number; value: number; noDrop: number } | undefined;
        expect(item, `${type} ${id}`).toBeDefined();
        expect(item!.type, `${id} ${item!.name}`).toBe(type);
        expect(item!.level).toBeGreaterThanOrEqual(last);
        expect(item!.level).toBeLessThanOrEqual(20);
        expect(item!.value).toBeGreaterThan(100);
        expect(item!.value).not.toBe(500);
        expect(item!.noDrop).toBe(0);
        last = item!.level;
      }
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("每個武器流派的預設武器類型與武器線相符", () => {
    for (const styles of Object.values(WEAPON_STYLES)) {
      for (const style of styles) {
        expect((row.get(style.weaponItemId) as { type: string }).type, style.key).toBe(style.weaponType);
      }
    }
  });

  it("練功點掉的魂石（不能煉化的）只有碎拆招紫魂石、碎根骨綠魂石", () => {
    const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;
    const dropped = new Set(Object.values(data.monsters).flatMap((m) => m.drops.map((d) => d.itemId)));
    const kept = [...dropped].map((id) => data.items[id]?.name ?? "").filter((name) => name.includes(IDLE_KEPT_ITEM_MARK));
    expect(kept.sort()).toEqual(["碎拆招紫魂石", "碎根骨綠魂石"].sort());
  });

  it("雷島淺灘的掉落：權重總和不超過 10^7，每殺一隻約 13–20 % 會掉東西", () => {
    const data = loadIdleData(IDLE_STAGE_ID, SWORD)!;
    for (const m of Object.values(data.monsters)) {
      const total = m.drops.reduce((n, d) => n + d.weight, 0);
      expect(total).toBeGreaterThan(1_000_000);
      expect(total).toBeLessThan(2_500_000);
      for (const d of m.drops) expect(data.items[d.itemId]?.name, String(d.itemId)).toBeTruthy();
    }
  });
});

describe("覺醒（原作 strong_equipment / strong_formula 1~39 表）", () => {
  const FEES = [500, 1000, 5000, 10_000, 20_000, 30_000, 50_000];
  const ODDS = [1_000_000, 1_000_000, 1_000_000, 900_000, 750_000, 600_000, 450_000];

  it("每個武器流派：只有精工武器能覺醒（+1…+7、費用與成功率照原作），每條武器線最後一把都能覺醒", () => {
    for (const styles of Object.values(WEAPON_STYLES)) {
      for (const style of styles) {
        const data = loadIdleData(IDLE_STAGE_ID, style.presetIds.m, style.weaponItemId)!;
        for (const w of data.armory) {
          expect(w.awaken != null, `${style.key} ${w.name}`).toBe(w.name.startsWith("精工"));
          if (!w.awaken) continue;
          expect(w.awaken.map((s) => s.level)).toEqual([1, 2, 3, 4, 5, 6, 7]);
          expect(w.awaken.map((s) => s.fee)).toEqual(FEES);
          expect(w.awaken.map((s) => s.success)).toEqual(ODDS);
          // 拳套用法術武器表（內勁），其他用單手武器表（物攻）。
          expect(w.awaken[6].help, `${style.key} ${w.name}`).toContain(style.weaponType === "PUNCHER" ? "內勁+16" : "物攻+16");
        }
        expect(data.armory.at(-1)!.awaken, style.key).not.toBeNull();
      }
    }
  });

  it("覺醒身上的精工獵刀：+3 物攻多 4、+7 多 16；換成不能覺醒的究極獵刀，存檔裡的等級不算", () => {
    const fine = loadIdleData(IDLE_STAGE_ID, BLADE, 20011)!;
    expect(fine.weaponEnhancement?.maxLevel).toBe(7);
    const input = { sectId: fine.sectId, level: 12, attributes: { str: 10, pow: 1, vit: 1, agi: 1, dex: 10, wis: 1 } };
    const atk = (awaken: Record<string, number> | undefined, data = fine) => buildCombatant({ ...input, awaken }, data).attacker.atk;
    expect(atk({ "20011": 3 }) - atk(undefined)).toBe(4);
    expect(atk({ "20011": 7 }) - atk(undefined)).toBe(16);
    // 別把武器的覺醒不影響身上這把。
    expect(atk({ "20047": 5 })).toBe(atk(undefined));
    const ultimate = loadIdleData(IDLE_STAGE_ID, BLADE, 20047)!;
    expect(ultimate.weaponEnhancement).toBeNull();
    expect(atk({ "20047": 5 }, ultimate)).toBe(atk(undefined, ultimate));
  });

  it("拳套：精工烏墨手套 +7 內勁多 16", () => {
    const glove = loadIdleData(IDLE_STAGE_ID, 300, 20222)!;
    const input = { sectId: glove.sectId, level: 20, attributes: { str: 1, pow: 10, vit: 1, agi: 1, dex: 10, wis: 1 } };
    const matk = (awaken?: Record<string, number>) => buildCombatant({ ...input, awaken }, glove).attacker.matk;
    expect(matk({ "20222": 7 }) - matk()).toBe(16);
  });
});

describe("角色手上的武器外觀（lookPresetId）", () => {
  const mainSeq = getDb().prepare(
    "SELECT sequence FROM item_doll WHERE item_id = ? AND gender = ? AND role = 'main' AND has_part",
  );
  const presetRow = getDb().prepare("SELECT sect_id AS sectId, gender, weapon_item_id AS weaponItemId FROM effect_presets WHERE id = ?");
  const seqOf = (itemId: number, gender: string) => (mainSeq.get(itemId, gender) as { sequence: number } | undefined)?.sequence;

  it("每個武器流派（含入門弟子）× 男女 × 武器線上每一把：畫出來的武器外觀和身上的一樣，而且有待機、走路、普攻圖", () => {
    const cases: { label: string; presetId: number; ladder: readonly number[] }[] = [];
    for (const gender of ["m", "f"] as const) {
      cases.push({
        label: `入門弟子 ${gender}`,
        presetId: NOVICE_PRESET_IDS[gender],
        ladder: [NOVICE_WEAPON_ID, ...IDLE_WEAPON_LADDERS[NOVICE_WEAPON_TYPE]],
      });
      for (const styles of Object.values(WEAPON_STYLES)) {
        for (const style of styles) {
          cases.push({
            label: `${style.key} ${gender}`,
            presetId: style.presetIds[gender],
            ladder: [style.weaponItemId, ...IDLE_WEAPON_LADDERS[style.weaponType]],
          });
        }
      }
    }
    let checked = 0;
    for (const { label, presetId, ladder } of cases) {
      const base = presetRow.get(presetId) as { sectId: number; gender: string };
      for (const weaponId of ladder) {
        const look = lookPresetId(presetId, weaponId);
        const drawn = presetRow.get(look) as { sectId: number; gender: string; weaponItemId: number | null };
        const where = `${label} 武器 ${weaponId} → 預設角色 ${look}`;
        expect(drawn.sectId, where).toBe(base.sectId);
        expect(drawn.gender, where).toBe(base.gender);
        expect(drawn.weaponItemId, where).not.toBeNull();
        expect(seqOf(drawn.weaponItemId!, base.gender), where).toBe(seqOf(weaponId, base.gender));
        const strips = getStrips("preset", look);
        for (const action of ["wait", "walk", "attack1"]) expect(strips[action], `${where} ${action}`).toBeDefined();
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(80);
  });

  it("同外觀共用一組圖（青銅刀 = 獵刀），長刀、手套換圖；沒武器或查不到外觀就用原本的預設角色", () => {
    expect(lookPresetId(BLADE, 20001)).toBe(BLADE);
    expect(lookPresetId(BLADE, 20002)).toBe(BLADE);
    expect(lookPresetId(BLADE, 20003)).not.toBe(BLADE);
    expect(lookPresetId(BLADE, 20003)).toBe(lookPresetId(BLADE, 20004));
    expect(lookPresetId(BARE_HAND_BAD, 20259)).not.toBe(BARE_HAND_BAD);
    expect(lookPresetId(BARE_HAND_BAD, 20204)).not.toBe(lookPresetId(BARE_HAND_BAD, 20259));
    expect(lookPresetId(BARE_HAND, null)).toBe(BARE_HAND);
    expect(lookPresetId(BLADE, 99_999_999)).toBe(BLADE);
  });

  // 原作的武器部件在 wait / walk 是 nullshp（收起來），只有備戰、普攻與招式畫得出武器，所以比 prepare / attack1。
  it("場景素材照身上的武器挑動作圖：拿長刀的惡人谷和拿青銅刀的備戰、普攻圖不同", () => {
    const bronze = loadIdleSceneAssets(loadIdleData(IDLE_STAGE_ID, BLADE, 20001)!);
    const long = loadIdleSceneAssets(loadIdleData(IDLE_STAGE_ID, BLADE, 20003)!);
    const longLook = getStrips("preset", lookPresetId(BLADE, 20003));
    for (const action of ["prepare", "attack1"]) {
      expect(bronze.casterStrips[action].url, action).toBe(getStrips("preset", BLADE)[action].url);
      expect(long.casterStrips[action].url, action).toBe(longLook[action].url);
      expect(long.casterStrips[action].url, action).not.toBe(bronze.casterStrips[action].url);
    }
    expect(long.presetLabel).toBe(bronze.presetLabel);
  });
});

describe("紙娃娃圖層（loadDollLayout / composeDoll）", () => {
  const geometry = (s: { cellW: number; cellH: number; anchorX: number; anchorY: number; delays: number[] }) => ({
    cellW: s.cellW,
    cellH: s.cellH,
    anchorX: s.anchorX,
    anchorY: s.anchorY,
    delays: s.delays,
  });

  // tthol_data 端已逐像素比過（圖層重疊 = 預設角色的動作圖）；這裡確認 genbu 的疊法算出同樣的格子與錨點，
  // 而且換武器時疊出來的和那把武器外觀的預設角色一樣。
  it("每個武器流派（含入門弟子）× 男女 × 武器線每一把、不穿防具：疊出的每個動作和預設角色動作圖的格子、腳底、停留時間一樣", () => {
    let checked = 0;
    for (const gender of ["m", "f"] as const) {
      const cases = [
        { presetId: NOVICE_PRESET_IDS[gender], ladder: [NOVICE_WEAPON_ID, ...IDLE_WEAPON_LADDERS[NOVICE_WEAPON_TYPE]] },
        ...Object.values(WEAPON_STYLES).flatMap((styles) =>
          styles.map((s) => ({ presetId: s.presetIds[gender], ladder: [s.weaponItemId, ...IDLE_WEAPON_LADDERS[s.weaponType]] })),
        ),
      ];
      for (const { presetId, ladder } of cases) {
        for (const weaponId of ladder) {
          const data = loadIdleData(IDLE_STAGE_ID, presetId, weaponId)!;
          const layout = loadIdleSceneAssets(data).casterDoll;
          expect(layout, `${presetId}`).not.toBeNull();
          const composed = composeDoll(layout!, dollParts(layout!, weaponId, []));
          const ref = getStrips("preset", lookPresetId(presetId, weaponId));
          for (const [action, strip] of Object.entries(ref)) {
            expect(geometry(composed[action]), `${presetId} 武器 ${weaponId} ${action}`).toEqual(geometry(strip));
            expect(composed[action].frames).toHaveLength(strip.frames);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(80);
  }, 30_000); // 約 90 組資料各載一次；全套平行跑時會超過預設的 5 秒

  it("圖層表含每件有外觀的防具；沒外觀（oicon 0）的新手布衣、草鞋不在表裡", () => {
    const data = loadIdleData(IDLE_STAGE_ID, BLADE, 20001)!;
    const layout = loadIdleSceneAssets(data).casterDoll!;
    const withLook = getDb()
      .prepare("SELECT DISTINCT item_id AS id FROM item_doll WHERE gender = 'm' AND has_part AND role = 'main' AND item_id IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify((data.gear ?? []).map((g) => g.id))) as { id: number }[];
    expect(withLook.length).toBeGreaterThan(10);
    for (const { id } of withLook) expect(layout.items[id], `${id}`).toBeDefined();
    expect(layout.items[23002]).toBeUndefined(); // 新手用布衣
    expect(layout.items[23001]).toBeUndefined(); // 新手用草鞋
  });

  it("穿上有外觀的防具：衣、帽、鞋、盾換成那件的部位，畫面跟沒穿不同；帽子讓角色變高", () => {
    const data = loadIdleData(IDLE_STAGE_ID, BLADE, 20001)!;
    const layout = loadIdleSceneAssets(data).casterDoll!;
    const bare = dollParts(layout, 20001, [23002, 23001]);
    expect(bare).toEqual(dollParts(layout, 20001, []));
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
