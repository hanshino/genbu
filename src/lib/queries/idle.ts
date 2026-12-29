// 僅供 server 使用：把放置引擎需要的資料一次載成純 JSON（IdleData），引擎本身不碰 DB。
import { gunzipSync } from "node:zlib";
import { SECT_SKILL_CLANS } from "@/configs/stat-sim-damage";
import {
  IDLE_DODGE_PCT,
  IDLE_EXCLUDED_SKILL_TYPES,
  IDLE_GEAR_LINES,
  IDLE_SHOP_POTION_IDS,
  IDLE_STARTER_POTION,
  IDLE_SKILL_FUNC_DMG,
  IDLE_WEAPON_LADDERS,
  MOB_SLOW_SWING_TICKS,
  MOB_SWING_TICKS,
  type IdleGearLine,
  NOVICE_PRESET_IDS,
  NOVICE_SECT_ID,
  NOVICE_WEAPON_ID,
  NOVICE_WEAPON_TYPE,
  WEAPON_STYLES,
  type IdleWeaponType,
} from "@/configs/idle";
import { SECTS } from "@/configs/stat-sim";
import type { DollLayer, DollLayerFrame, DollLayerSlot, DollLayerStrip, DollLayout } from "@/lib/idle/doll";
import { getDb } from "@/lib/db";
import { getItemIconMap } from "@/lib/queries/images";
import { parseDropItem } from "@/lib/queries/monsters";
import type {
  IdleAwakenStep,
  IdleData,
  IdleGearInfo,
  IdleGender,
  IdleItemInfo,
  IdleSectId,
  IdleMonster,
  IdleWeaponInfo,
  IdleSkill,
  IdleSkillLevel,
} from "@/lib/idle/types";
import {
  CREATE_WINDOW,
  type ButtonIcons,
  type ButtonState,
  type CreateControl,
  type CreateWindowData,
} from "@/lib/idle/create-layout";
import { enhancementPathEntries, getStatSimWindows, loadEnhancementPaths } from "@/lib/queries/stat-sim";
import { getStrips } from "@/lib/queries/skill-effect";
import { hitTicks, type StripSet, type TimelineFrame } from "@/lib/skill-effect";
import {
  STAT_KEYS,
  type PanelBonus,
  type SectId,
  type SimItem,
  type StatKey,
  type UiWindowLayout,
} from "@/lib/types/stat-sim";

const ITEM_ALIASES: Partial<Record<StatKey, string>> = {
  def: "extra_def",
  mdef: "magic_def",
  critical: "critical_hit",
};

export interface IdlePresetRow {
  id: number;
  sectId: number;
  gender: IdleGender;
  weaponItemId: number | null;
}

export function getIdlePreset(presetId: number): IdlePresetRow | null {
  if (!Number.isSafeInteger(presetId)) return null;
  const row = getDb()
    .prepare("SELECT id, sect_id AS sectId, gender, weapon_item_id AS weaponItemId FROM effect_presets WHERE id = ?")
    .get(presetId) as IdlePresetRow | undefined;
  return row && (row.gender === "m" || row.gender === "f") ? row : null;
}

/** items.strong_equipment：0 / null = 不能覺醒（原作只有精工武器有路徑）。 */
function strongPathOf(value: unknown): number | null {
  return typeof value === "number" && value > 0 ? value : null;
}

/** 覺醒每一級的費用、成功率與加成說明：路徑上每級的 common 配方，有 bonus 配方時把它的說明接在後面。 */
function loadAwakenSteps(pathId: number | null): IdleAwakenStep[] | null {
  if (pathId == null) return null;
  const formula = getDb().prepare("SELECT money, success_prob AS success, help FROM strong_formula WHERE id = ?");
  return enhancementPathEntries(pathId).map((entry) => {
    const common = formula.get(entry.common) as { money: number | null; success: number | null; help: string | null } | undefined;
    if (!common) throw new Error(`查無覺醒配方 ${entry.common}`);
    const bonus = entry.bonus == null ? undefined : (formula.get(entry.bonus) as { help: string | null } | undefined);
    return {
      level: entry.level,
      fee: Math.max(0, common.money ?? 0),
      success: Math.max(0, common.success ?? 0),
      help: [common.help, bonus?.help].filter(Boolean).join("、"),
    };
  });
}

/** items 一列 → stat-sim 的加成（def = extra_def、mdef = magic_def、critical = critical_hit）。 */
function itemStats(row: Record<string, unknown>): PanelBonus {
  const stats: PanelBonus = {};
  for (const key of STAT_KEYS) {
    const value = row[ITEM_ALIASES[key] ?? key];
    if (typeof value === "number" && value !== 0) stats[key] = value;
  }
  return stats;
}

function loadWeapon(itemId: number): SimItem {
  const row = getDb().prepare("SELECT * FROM items WHERE id = ?").get(itemId) as Record<string, unknown> | undefined;
  if (!row) throw new Error(`預設角色的武器 ${itemId} 不存在`);
  const stats = itemStats(row);
  const range = (min: unknown, max: unknown): [number, number] | undefined =>
    typeof max === "number" && max > 0 ? [typeof min === "number" ? min : 0, max] : undefined;
  const damage = range(row.damage_min, row.damage_max);
  const pdamage = range(row.pdamage_min, row.pdamage_max);
  return {
    id: itemId,
    name: String(row.name ?? ""),
    level: typeof row.base_lv === "number" ? row.base_lv : 0,
    typeName: typeof row.type_name === "string" ? row.type_name : null,
    slotHint: ["right", "left"],
    stats,
    strongPathId: strongPathOf(row.strong_equipment),
    ...(damage ? { damage } : {}),
    ...(pdamage ? { pdamage } : {}),
  };
}

function loadMonsters(ids: number[]): Record<number, IdleMonster> {
  const rows = getDb()
    .prepare(
      `SELECT id, name, level, hp, extra_def AS extraDef, magic_def AS magicDef, base_dodge AS baseDodge,
              drop_exp AS dropExp, drop_money_min AS dropMoneyMin, drop_money_max AS dropMoneyMax,
              drop_item AS dropItem
       FROM monsters WHERE id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(...ids) as (Omit<IdleMonster, "drops" | "attack"> & { dropItem: string | null })[];
  // 怪物的普攻數值在 npc 表（monsters 沒有重擊與攻速；tthol-emulator 也是讀 npc）。
  const attacks = new Map(
    (
      getDb()
        .prepare(
          `SELECT id, damage_min AS dmin, damage_max AS dmax, base_hit AS hit, critical_hit AS crit,
                  attack_speed AS speed, no_attack AS noAttack
           FROM npc WHERE id IN (${ids.map(() => "?").join(",")})`,
        )
        .all(...ids) as { id: number; dmin: number | null; dmax: number | null; hit: number | null; crit: number | null; speed: number | null; noAttack: number | null }[]
    ).map((n) => [
      n.id,
      n.noAttack || (n.dmax ?? 0) <= 0
        ? null
        : {
            damageMin: Math.max(0, Math.floor(n.dmin ?? 0)),
            damageMax: Math.max(0, Math.floor(n.dmax ?? 0)),
            hit: Math.max(0, n.hit ?? 0),
            critical: Math.max(0, n.crit ?? 0),
            swingTicks: (n.speed ?? 0) <= 1 ? MOB_SLOW_SWING_TICKS : MOB_SWING_TICKS,
          },
    ]),
  );
  return Object.fromEntries(
    rows.map(({ dropItem, ...row }) => [
      row.id,
      {
        ...row,
        attack: attacks.get(row.id) ?? null,
        drops: parseDropItem(dropItem)
          .filter((d) => d.itemId !== 0 && d.rate > 0)
          .map((d) => ({ itemId: d.itemId, weight: d.rate })),
        // 練功點都是一般怪，名稱前的 ▲／● 在掛機畫面只是雜訊。
        name: (row.name ?? "").replace(/^[▲●]/, ""),
        level: row.level ?? 1,
        extraDef: row.extraDef ?? 0,
        magicDef: row.magicDef ?? 0,
        baseDodge: Math.floor(((row.baseDodge ?? 0) * IDLE_DODGE_PCT) / 100),
        dropExp: row.dropExp ?? 0,
        dropMoneyMin: row.dropMoneyMin ?? 0,
        dropMoneyMax: row.dropMoneyMax ?? 0,
      },
    ]),
  );
}

interface SkillRow {
  id: number;
  level: number;
  name: string;
  skillType: number | null;
  funcDmg: number;
  p1: number | null;
  p2: number | null;
  p3: number | null;
  p4: number | null;
  funcHitP1: number | null;
  learnLevel: number;
  castEffect: number;
  variant: string;
  hitCount: number;
  ticks: number;
}

/** 該門派（且男 / 女演出資料齊全）的傷害技能，每個等級連同時間軸的命中 tick。 */
function loadSkills(sectId: SectId, gender: IdleGender): IdleSkill[] {
  const db = getDb();
  const clans = SECT_SKILL_CLANS[sectId] ?? [];
  if (clans.length === 0) return [];
  const rows = db
    .prepare(
      `SELECT m.id, m.level, m.name, m.skill_type AS skillType, m.func_dmg AS funcDmg,
              m.func_dmg_p1 AS p1, m.func_dmg_p2 AS p2, m.func_dmg_p3 AS p3, m.func_dmg_p4 AS p4,
              m.func_hit_p1 AS funcHitP1, l.char_level AS learnLevel,
              e.cast_effect AS castEffect, e.variant, e.hit_count AS hitCount, t.ticks
       FROM magic m
       JOIN magic_learn l ON l.magic_id = m.id AND l.level = m.level AND l.char_level IS NOT NULL
       JOIN magic_effect_presets e ON e.magic_id = m.id AND e.level = m.level AND e.gender = ?
                                  AND e.target_mode IN ('enemy', 'ground')
       JOIN magic_effect_timelines t ON t.cast_effect = e.cast_effect AND t.variant = e.variant
                                    AND t.hit_count = e.hit_count
       WHERE m.clan IN (${clans.map(() => "?").join(",")})
         AND m.func_dmg IN (${IDLE_SKILL_FUNC_DMG.map(() => "?").join(",")})
       ORDER BY m.id, m.level`,
    )
    .all(gender, ...clans, ...IDLE_SKILL_FUNC_DMG) as SkillRow[];

  const timelineStmt = db.prepare(
    "SELECT json FROM magic_effect_timelines WHERE cast_effect = ? AND variant = ? AND hit_count = ?",
  );
  const hitCache = new Map<string, number[]>();
  const hitsOf = (row: SkillRow): number[] => {
    const key = `${row.castEffect}:${row.variant}:${row.hitCount}`;
    let ticks = hitCache.get(key);
    if (!ticks) {
      const blob = timelineStmt.get(row.castEffect, row.variant, row.hitCount) as { json: Buffer };
      const parsed = JSON.parse(gunzipSync(blob.json).toString("utf8")) as { frames: TimelineFrame[] };
      ticks = hitTicks(parsed.frames);
      hitCache.set(key, ticks);
    }
    return ticks;
  };

  const skills = new Map<number, IdleSkill>();
  for (const row of rows) {
    if (row.skillType != null && IDLE_EXCLUDED_SKILL_TYPES.includes(row.skillType)) continue;
    const ticks = hitsOf(row);
    if (ticks.length === 0) continue;
    const skill = skills.get(row.id) ?? { id: row.id, name: row.name, skillType: row.skillType, levels: [] };
    const level: IdleSkillLevel = {
      level: row.level,
      learnLevel: row.learnLevel,
      funcDmg: row.funcDmg,
      p1: row.p1 ?? 0,
      p2: row.p2 ?? 0,
      p3: row.p3 ?? 0,
      p4: row.p4 ?? 0,
      funcHitP1: row.funcHitP1 ?? 0,
      hitTicks: ticks,
      castTicks: Math.max(1, row.ticks, ticks[ticks.length - 1]),
    };
    skill.name = row.name;
    skill.levels.push(level);
    skills.set(row.id, skill);
  }
  return [...skills.values()];
}

// tthol.sqlite 是唯讀的，同一個 (地圖, 預設角色) 的資料不會變，載一次就好（技能時間軸要解壓縮）。
const cache = new Map<string, IdleData | null>();

/**
 * 找不到預設角色或地圖沒有怪物回傳 null。
 * weaponItemId 覆蓋預設角色的武器（空手外觀的預設角色沒有武器，武器由存檔指定）；入門弟子固定拿新手用青銅刀。
 */
export function loadIdleData(stageId: number, presetId: number, weaponItemId?: number | null): IdleData | null {
  const key = `${stageId}:${presetId}:${weaponItemId ?? ""}`;
  if (cache.has(key)) return cache.get(key)!;
  const data = buildIdleData(stageId, presetId, weaponItemId ?? null);
  cache.set(key, data);
  return data;
}

function buildIdleData(stageId: number, presetId: number, weaponItemId: number | null): IdleData | null {
  const preset = getIdlePreset(presetId);
  if (!preset) return null;
  const db = getDb();
  const spawnRows = db
    .prepare(
      `SELECT npc_id AS monsterId, COUNT(*) AS weight FROM monster_spawns
       WHERE stage_kind = 'stage' AND stage_id = ? AND npc_id IS NOT NULL
       GROUP BY npc_id ORDER BY npc_id`,
    )
    .all(stageId) as { monsterId: number; weight: number }[];
  const monsters = spawnRows.length ? loadMonsters(spawnRows.map((row) => row.monsterId)) : {};
  const spawns = spawnRows.filter((row) => monsters[row.monsterId]);
  if (spawns.length === 0) return null;

  const levelExp: number[] = [0];
  for (const row of db.prepare("SELECT level, exp FROM char_levels ORDER BY level").all() as {
    level: number;
    exp: number;
  }[]) {
    levelExp[row.level] = row.exp;
  }

  // 入門弟子 1 沒有可學的傷害招式（只用普攻），武器換成起始的新手用青銅刀。
  // 其他不在 SECTS 的門派（無名島 16…）算不出面板，不載技能；開局由 presetProblem 擋下。
  const sectId = preset.sectId as IdleSectId;
  const novice = sectId === NOVICE_SECT_ID;
  const weaponId = weaponItemId ?? (novice ? NOVICE_WEAPON_ID : preset.weaponItemId);
  const armory = loadArmory(sectId, presetId);
  const weapon = weaponId == null ? null : loadWeapon(weaponId);
  const itemIds = new Set<number>(armory.map((w) => w.id));
  for (const m of Object.values(monsters)) for (const d of m.drops) itemIds.add(d.itemId);
  itemIds.add(IDLE_STARTER_POTION.itemId); // 新角色背包裡的初心丸
  for (const id of IDLE_SHOP_POTION_IDS) itemIds.add(id); // 藥鋪的回血藥
  const slot = weaponId == null ? null : (db.prepare("SELECT equip_slot AS slot FROM items WHERE id = ?").get(weaponId) as { slot: string | null } | undefined);
  return {
    presetId,
    sectId,
    gender: preset.gender,
    stageId,
    weapon,
    monsters,
    spawns,
    levelExp,
    skills: !novice && SECTS[sectId as SectId] ? loadSkills(sectId as SectId, preset.gender) : [],
    items: loadItemInfo([...itemIds]),
    armory,
    weaponEnhancement:
      weapon?.strongPathId != null ? loadEnhancementPaths(new Set([weapon.strongPathId]))[weapon.strongPathId] : null,
    gear: loadGear(),
    twoHanded: slot?.slot === "HANDS",
    potions: loadPotions([...itemIds]),
    shopPotions: loadShopPotions(),
  };
}

let shopPotionCache: { itemId: number; price: number }[] | undefined;

/** 藥鋪：IDLE_SHOP_POTION_IDS 依設定順序，價格取各商店 real_price 的最低價；沒有商店賣的略過。 */
function loadShopPotions(): { itemId: number; price: number }[] {
  if (shopPotionCache) return shopPotionCache;
  const ids = [...IDLE_SHOP_POTION_IDS];
  const rows = getDb()
    .prepare(
      `SELECT item_id AS itemId, MIN(real_price) AS price FROM shop_sells
        WHERE item_id IN (${ids.map(() => "?").join(",")}) AND real_price > 0
        GROUP BY item_id`,
    )
    .all(...ids) as { itemId: number; price: number }[];
  const price = new Map(rows.map((r) => [r.itemId, r.price]));
  shopPotionCache = ids.flatMap((itemId) => (price.has(itemId) ? [{ itemId, price: price.get(itemId)! }] : []));
  return shopPotionCache;
}

/** 回血藥：POTION、hp_flag 0（固定值）、hp > 0。只看這張地圖會掉的道具。 */
function loadPotions(ids: number[]): Record<number, number> {
  if (ids.length === 0) return {};
  const rows = getDb()
    .prepare(
      `SELECT id, hp FROM items WHERE id IN (${ids.map(() => "?").join(",")})
         AND type_name = 'POTION' AND hp > 0 AND COALESCE(hp_flag, 0) = 0`,
    )
    .all(...ids) as { id: number; hp: number }[];
  return Object.fromEntries(rows.map((r) => [r.id, r.hp]));
}

let gearCache: IdleGearInfo[] | undefined;

/** IDLE_GEAR_LINES 的每一條防具線，依設定的順序；資料裡查不到的道具略過。 */
function loadGear(): IdleGearInfo[] {
  if (gearCache) return gearCache;
  const lines = Object.entries(IDLE_GEAR_LINES) as [IdleGearLine, (typeof IDLE_GEAR_LINES)[IdleGearLine]][];
  const ids = lines.flatMap(([, l]) => [...l.ids]);
  const info = loadItemInfo(ids);
  const rows = new Map(
    (getDb().prepare(`SELECT * FROM items WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as Record<string, unknown>[]).map(
      (row) => [row.id as number, row],
    ),
  );
  gearCache = lines.flatMap(([line, l]) =>
    l.ids.flatMap((id): IdleGearInfo[] => {
      const row = rows.get(id);
      const item = info[id];
      if (!row || !item) return [];
      return [
        {
          ...item,
          slot: l.slot,
          line,
          level: typeof row.base_lv === "number" ? row.base_lv : 0,
          typeName: typeof row.type_name === "string" ? row.type_name : null,
          stats: itemStats(row),
        },
      ];
    }),
  );
  return gearCache;
}

/** 預設角色的武器類型與預設武器：入門弟子用刀；轉職後看預設角色屬於哪個武器流派。沒有流派（不支援的預設角色）回傳 null。 */
export function weaponLine(sectId: number, presetId: number): { type: IdleWeaponType; defaultId: number } | null {
  if (sectId === NOVICE_SECT_ID) return { type: NOVICE_WEAPON_TYPE, defaultId: NOVICE_WEAPON_ID };
  const styles = (WEAPON_STYLES as Record<number, (typeof WEAPON_STYLES)[keyof typeof WEAPON_STYLES]>)[sectId] ?? [];
  const style = styles.find((s) => s.presetIds.m === presetId || s.presetIds.f === presetId);
  return style ? { type: style.weaponType, defaultId: style.weaponItemId } : null;
}

function loadItemInfo(ids: number[]): Record<number, IdleItemInfo> {
  if (ids.length === 0) return {};
  const rows = getDb()
    .prepare(`SELECT id, name, value FROM items WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as { id: number; name: string | null; value: number | null }[];
  const icons = getItemIconMap(ids);
  return Object.fromEntries(
    rows.map((row) => [
      row.id,
      { id: row.id, name: row.name ?? "", value: Math.max(0, row.value ?? 0), iconUrl: icons.get(row.id)?.url ?? null },
    ]),
  );
}

/** 武器線：流派的預設武器（free）在最前面，接著是 IDLE_WEAPON_LADDERS 的兌換武器，依設定的順序。 */
function loadArmory(sectId: number, presetId: number): IdleWeaponInfo[] {
  const line = weaponLine(sectId, presetId);
  if (!line) return [];
  const ids = [line.defaultId, ...IDLE_WEAPON_LADDERS[line.type].filter((id) => id !== line.defaultId)];
  const info = loadItemInfo(ids);
  const rows = new Map(
    (
      getDb()
        .prepare(`SELECT id, base_lv AS level, damage_min AS dmin, damage_max AS dmax, pdamage_min AS pmin, pdamage_max AS pmax, strong_equipment AS se FROM items WHERE id IN (${ids.map(() => "?").join(",")})`)
        .all(...ids) as { id: number; level: number | null; dmin: number | null; dmax: number | null; pmin: number | null; pmax: number | null; se: number | null }[]
    ).map((row) => [row.id, row]),
  );
  return ids.flatMap((id): IdleWeaponInfo[] => {
    const row = rows.get(id);
    const item = info[id];
    if (!row || !item) return [];
    // 拳套類的武器傷害在 pdamage（內勁），其餘在 damage。
    const damage: [number, number] | null =
      (row.dmax ?? 0) > 0 ? [row.dmin ?? 0, row.dmax ?? 0] : (row.pmax ?? 0) > 0 ? [row.pmin ?? 0, row.pmax ?? 0] : null;
    return [
      { ...item, level: row.level ?? 0, damage, free: id === line.defaultId, awaken: loadAwakenSteps(strongPathOf(row.se)) },
    ];
  });
}

// ---------------------------------------------------------------------------
// 畫面用的靜態資料：標籤、地圖、動作圖。與引擎無關，只給 /idle 的場景用。
// ---------------------------------------------------------------------------

export interface IdleSceneAssets {
  presetLabel: string;
  stageName: string;
  /** 玩家角色的全部動作圖（dir = 1），依身上武器的外觀挑預設角色（lookPresetId）。紙娃娃還沒疊好時畫這組。 */
  casterStrips: StripSet;
  /** 紙娃娃的圖層：畫面依身上的武器與防具疊出角色。資料庫沒有圖層（舊版）時為 null，只畫 casterStrips。 */
  casterDoll: DollLayout | null;
  /** monster id → 動作圖（npc.pic 對到 actor_strip_images 的 monster）。 */
  monsterStrips: Record<number, StripSet>;
  /** 角色分頁用的遊戲「基本屬性」視窗（與屬性模擬器同一份版面）。 */
  attributeWindow: UiWindowLayout;
}

const sceneCache = new Map<string, IdleSceneAssets>();

/**
 * 角色動作圖要畫哪個預設角色：同門派、同性別、武器外觀（item_doll 主手 sequence）和身上武器一樣的那個。
 * 預設角色只畫一種武器（刀系是青銅刀、手套流派是空手），換到長刀、手套時要換一組圖；
 * 原作同一條武器線常共用外觀（青銅刀 = 獵刀），所以比的是外觀不是道具 id。找不到就用原本的預設角色。
 */
export function lookPresetId(presetId: number, weaponItemId: number | null): number {
  if (weaponItemId == null) return presetId;
  const row = getDb()
    .prepare(
      `SELECT p.id FROM effect_presets base
       JOIN effect_presets p ON p.sect_id = base.sect_id AND p.gender = base.gender
       JOIN item_doll pd ON pd.item_id = p.weapon_item_id AND pd.gender = p.gender AND pd.role = 'main' AND pd.has_part
       JOIN item_doll wd ON wd.item_id = ? AND wd.gender = p.gender AND wd.role = 'main' AND wd.has_part
       WHERE base.id = ? AND pd.sequence = wd.sequence
       ORDER BY p.id = base.id DESC, p.id
       LIMIT 1`,
    )
    .get(weaponItemId, presetId) as { id: number } | undefined;
  return row?.id ?? presetId;
}

function hasColumn(table: string, column: string): boolean {
  return (getDb().pragma(`table_info(${table})`) as { name: string }[]).some((c) => c.name === column);
}

/**
 * 紙娃娃的圖層資料（見 src/lib/idle/doll.ts）：預設角色本身的部位，加上這個性別能穿的武器（武器線）與防具
 * （IDLE_GEAR_LINES）會畫的部位，各自的動作圖與掛點。資料庫是 2026-12-06 以前的版本（沒有 points /
 * doll_parts 欄位）、或缺任何一個部位的圖時回傳 null，畫面只畫預設角色的動作圖。
 */
export function loadDollLayout(data: Pick<IdleData, "presetId" | "gender" | "armory" | "gear">): DollLayout | null {
  if (!hasColumn("actor_strip_images", "layer_frames") || !hasColumn("effect_presets", "doll_parts")) return null;
  const db = getDb();
  const preset = db.prepare("SELECT doll_parts AS parts FROM effect_presets WHERE id = ?").get(data.presetId) as
    { parts: string | null } | undefined;
  if (!preset?.parts) return null;
  const base = JSON.parse(preset.parts) as number[];
  const itemIds = [...new Set([...data.armory.map((w) => w.id), ...(data.gear ?? []).map((g) => g.id)])];
  const items: Record<number, number[]> = {};
  if (itemIds.length > 0) {
    for (const row of db
      .prepare(
        `SELECT item_id AS itemId, sequence FROM item_doll
         WHERE gender = ? AND has_part AND role IN ('main', 'pair') AND item_id IN (${itemIds.map(() => "?").join(",")})
         ORDER BY item_id, slot`,
      )
      .all(data.gender, ...itemIds) as { itemId: number; sequence: number }[]) {
      (items[row.itemId] ??= []).push(row.sequence);
    }
  }
  const seqs = [...new Set([...base, ...Object.values(items).flat()])];
  const slots = new Map(
    (
      db
        .prepare(`SELECT sequence, slot FROM doll_parts WHERE gender = ? AND sequence IN (${seqs.map(() => "?").join(",")})`)
        .all(data.gender, ...seqs) as { sequence: number; slot: string }[]
    ).map((r) => [r.sequence, r.slot]),
  );
  const layers: Record<number, DollLayer> = {};
  for (const row of db
    .prepare(
      `SELECT actor_id AS seq, action, url, cell_w AS cellW, cell_h AS cellH, frames,
              anchor_x AS anchorX, anchor_y AS anchorY, delays, layer_frames AS layerFrames
       FROM actor_strip_images WHERE kind = 'layer' AND dir = 1 AND actor_id IN (${seqs.map(() => "?").join(",")})`,
    )
    .all(...seqs) as (Omit<DollLayerStrip, "delays" | "layerFrames"> & {
      seq: number;
      action: string;
      delays: string;
      layerFrames: string | null;
    })[]) {
    const slot = slots.get(row.seq);
    if (!isDollSlot(slot) || row.layerFrames == null) continue;
    // 只有衣服、褲子的掛點會用到；其他部位不送掛點。
    const layerFrames = (JSON.parse(row.layerFrames) as (DollLayerFrame | null)[]).map((f) =>
      f == null ? null : { box: f.box, points: slot === "body" || slot === "foot" ? f.points : [] },
    );
    const layer = (layers[row.seq] ??= { slot, strips: {} });
    layer.strips[row.action] = {
      url: row.url,
      cellW: row.cellW,
      cellH: row.cellH,
      frames: row.frames,
      anchorX: row.anchorX,
      anchorY: row.anchorY,
      delays: JSON.parse(row.delays) as number[],
      layerFrames,
    };
  }
  // 缺圖的部位：預設角色缺就整個不疊，裝備缺就當那件沒有外觀（寧可不換外觀，也不要畫出缺一塊的角色）。
  if (!base.every((seq) => layers[seq])) return null;
  for (const [id, parts] of Object.entries(items)) {
    if (!parts.every((seq) => layers[seq])) delete items[Number(id)];
  }
  const z: Partial<Record<DollLayerSlot, number>> = {};
  for (const r of db.prepare("SELECT slot, z_order AS z FROM doll_slot_rules WHERE dir = 1").all() as { slot: string; z: number }[]) {
    if (isDollSlot(r.slot)) z[r.slot] = r.z;
  }
  return { base, items, layers, z };
}

const DOLL_SLOTS: readonly DollLayerSlot[] = ["head", "cap", "body", "foot", "right", "left"];
function isDollSlot(slot: string | undefined): slot is DollLayerSlot {
  return slot !== undefined && (DOLL_SLOTS as readonly string[]).includes(slot);
}

export function loadIdleSceneAssets(data: IdleData): IdleSceneAssets {
  const lookId = lookPresetId(data.presetId, data.weapon?.id ?? null);
  const key = `${data.stageId}:${data.presetId}:${lookId}`;
  const cached = sceneCache.get(key);
  if (cached) return cached;
  const db = getDb();
  const label = db.prepare("SELECT label FROM effect_presets WHERE id = ?").get(data.presetId) as
    { label: string } | undefined;
  const stage = db
    .prepare("SELECT name FROM stages WHERE kind = 'stage' AND id = ?")
    .get(data.stageId) as { name: string | null } | undefined;
  const monsterStrips: Record<number, StripSet> = {};
  for (const id of Object.keys(data.monsters).map(Number)) {
    const npc = db.prepare("SELECT pic FROM npc WHERE id = ?").get(id) as { pic: number | null } | undefined;
    monsterStrips[id] = npc?.pic != null ? getStrips("monster", npc.pic) : {};
  }
  const assets: IdleSceneAssets = {
    presetLabel: label?.label ?? "",
    stageName: stage?.name ?? "",
    casterStrips: getStrips("preset", lookId),
    casterDoll: loadDollLayout(data),
    monsterStrips,
    attributeWindow: getStatSimWindows().attribute,
  };
  sceneCache.set(key, assets);
  return assets;
}

// ---------------------------------------------------------------------------
// 建立角色畫面：原作「創造角色」視窗（NewCreate-1）的底圖、控制項與按鈕圖，加上入門弟子・刀（男 / 女）的動作圖。
// ---------------------------------------------------------------------------

export interface IdleCreateAssets {
  window: CreateWindowData;
  /** 紙娃娃用：入門弟子・刀 102（男）/ 103（女）的動作圖（dir = 1）。 */
  strips: Record<IdleGender, StripSet>;
}

let createCache: IdleCreateAssets | undefined;

export function loadCreateAssets(): IdleCreateAssets {
  if (createCache) return createCache;
  const db = getDb();
  const win = db
    .prepare('SELECT width, height, icon_id AS iconId FROM ui_windows WHERE "window" = ?')
    .get(CREATE_WINDOW) as { width: number; height: number; iconId: number } | undefined;
  if (!win) throw new Error(`查無視窗 ${CREATE_WINDOW}`);
  const icons = new Map<number, ButtonIcons>();
  for (const row of db
    .prepare('SELECT icon_id AS iconId, state, url FROM ui_images WHERE "window" = ? AND frame = 0')
    .all(CREATE_WINDOW) as { iconId: number; state: string; url: string }[]) {
    icons.set(row.iconId, { ...icons.get(row.iconId), [row.state as ButtonState]: row.url });
  }
  const backgroundUrl = icons.get(win.iconId)?.normal;
  if (!backgroundUrl) throw new Error(`視窗 ${CREATE_WINDOW} 缺少底圖 ${win.iconId}`);
  const controls = (
    db
      .prepare(
        `SELECT ctrl_id AS id, class AS kind, x, y, width, height, title, icon_id AS iconId
         FROM ui_controls WHERE "window" = ? ORDER BY ctrl_id`,
      )
      .all(CREATE_WINDOW) as (Omit<CreateControl, "icons"> & { iconId: number | null })[]
  ).map(({ iconId, ...control }): CreateControl => ({
    ...control,
    title: control.title || null,
    icons: iconId == null ? null : (icons.get(iconId) ?? null),
  }));
  createCache = {
    window: { width: win.width, height: win.height, backgroundUrl, controls },
    strips: { m: getStrips("preset", NOVICE_PRESET_IDS.m), f: getStrips("preset", NOVICE_PRESET_IDS.f) },
  };
  return createCache;
}
