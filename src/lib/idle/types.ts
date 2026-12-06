import type { IdleGearLine, IdleGearSlot } from "@/configs/idle";
import type { SkillLike } from "@/lib/combat/damage";
import type { MobAttack } from "@/lib/combat/monster";
import type { Attributes, EnhancementPath, PanelBonus, SectId, SimItem } from "@/lib/types/stat-sim";

/** 放置角色的門派：stat-sim 的主門派，加上入門弟子 1。 */
export type IdleSectId = SectId | 1;

// ---------------------------------------------------------------------------
// 存檔狀態（idle_saves.state 的 JSON，version 1）。純 JSON：不能有 undefined、Map、NaN。
// ---------------------------------------------------------------------------

export type IdleGender = "m" | "f";

/** 角色生日（建立角色時選填；沒有年份）。 */
export interface IdleBirthday {
  month: number;
  day: number;
}

/** 一次施放中、預先抽好的一個命中（落在施放的第 at 個 tick）。 */
export interface PendingHit {
  at: number;
  /** "miss" 沒有傷害。 */
  kind: "hit" | "crit" | "miss";
  damage: number;
}

export type IdlePhase =
  | { kind: "searching"; remaining: number }
  | {
      kind: "casting";
      monsterId: number;
      /** 怪物剩餘 HP；0 = 已被擊倒（施放不中斷，後面的命中是 overkill）。 */
      hp: number;
      skillId: number | null;
      elapsed: number;
      castTicks: number;
      pending: PendingHit[];
      /** pending 中下一個還沒發生的索引。 */
      next: number;
    }
  | { kind: "post-cast"; monsterId: number; hp: number; remaining: number }
  /** 命中不足：角色對這隻怪的命中率是 0，暫停到玩家配點或換技能。 */
  | { kind: "blocked"; monsterId: number; required: number }
  /** 被打倒：remaining ticks 後原地復活（體力 REVIVE_PCT %），接著找怪。monsterId 是打倒角色的怪。 */
  | { kind: "down"; monsterId: number; remaining: number };

export interface IdleStats {
  kills: number;
  /** 累計獲得的經驗與金錢。 */
  exp: number;
  money: number;
  hits: number;
  misses: number;
  /** 實際扣掉怪物 HP 的傷害（不含 overkill）。 */
  damage: number;
  /** 累計掉落的道具件數（舊存檔沒有）。 */
  drops?: number;
  /** 累計被打倒次數、喝掉的回血藥瓶數（舊存檔沒有）。 */
  deaths?: number;
  potions?: number;
  /** 累計自動補貨買了幾瓶、花了多少金錢（舊存檔沒有）。 */
  bought?: number;
  spent?: number;
}

/** 藥鋪自動補貨：背包裡 itemId 少於 keep 瓶就用金錢補到 keep。keep 0 = 不買。 */
export interface IdleRestock {
  itemId: number;
  keep: number;
}

export interface IdleState {
  /** 角色名字與生日：建立角色時填的，舊存檔沒有。 */
  name?: string;
  birthday?: IdleBirthday;
  presetId: number;
  /** 右手武器（items.id）。沒有（舊存檔）= 用預設角色自己的武器；空手外觀的預設角色靠它指定武器。 */
  weaponItemId?: number;
  gender: IdleGender;
  sectId: IdleSectId;
  level: number;
  /** 目前等級內累積的經驗（升級後扣掉所需經驗）。 */
  exp: number;
  money: number;
  attributes: Attributes;
  unspentPoints: number;
  /** null = 自動（取目前可學範圍內期望傷害最高的）。 */
  skillId: number | null;
  /** 目前實際使用的技能等級；沒有技能（普攻）為 0。由引擎在升級時更新。 */
  skillLevel: number;
  stageId: number;
  /** mulberry32 的目前狀態（uint32）。 */
  seed: number;
  saveCounter: number;
  /** 伺服器最後一次結算到的時間（ms epoch）。 */
  lastSettledAt: number;
  phase: IdlePhase;
  stats: IdleStats;
  /** 背包：items.id（字串）→ 件數，同種疊在一起，沒有格數上限。舊存檔沒有 = 空的。 */
  bag?: Record<string, number>;
  /** 煉化值：背包道具照 items.value 煉化後累積，用來兌換武器。 */
  refine?: number;
  /** 兌換過的武器（items.id）。流派的預設武器不必兌換，不放在這裡。 */
  weapons?: number[];
  /** 覺醒等級：武器 items.id（字串）→ +N。每把各記各的；沒有 = +0。 */
  awaken?: Record<string, number>;
  /** 目前體力。沒有（舊存檔）= 滿的；超過上限時以上限計（引擎每次 advance 開頭截一次）。 */
  hp?: number;
  /** 身上的防具：部位 → items.id。沒有 = 空著。 */
  gear?: Partial<Record<IdleGearSlot, number>>;
  /** 兌換過的防具（items.id）。 */
  armors?: number[];
  /** 正在打的怪距離下一次出手的 ticks；沒有在打怪（找怪、倒地、命中不足）時沒有這個欄位。 */
  foeSwing?: number;
  /** 距離下一次自然回復的 ticks；舊存檔沒有 = 從 REGEN_TICKS 開始數。 */
  regenIn?: number;
  /** 藥鋪自動補貨設定。沒有 = IDLE_DEFAULT_RESTOCK。 */
  restock?: IdleRestock;
}

// ---------------------------------------------------------------------------
// 事件：t 是這次 advance 內的 tick 位移（從 0 起），畫面用它排時間。
// ---------------------------------------------------------------------------

export type IdleEvent = { t: number } & (
  | { type: "search-start" }
  | { type: "encounter"; monsterId: number }
  | { type: "cast"; skillId: number | null; castTicks: number }
  | { type: "hit"; damage: number; kind: "hit" | "crit" }
  | { type: "miss" }
  | { type: "kill"; monsterId: number; exp: number; money: number }
  | { type: "level-up"; level: number; points: number }
  | { type: "hit-too-low"; required: number; current: number }
  | { type: "loot"; itemId: number }
  /** 怪物打角色：hp 是挨打後的體力。 */
  | { type: "struck"; damage: number; kind: "hit" | "crit"; hp: number }
  | { type: "dodged" }
  /** 自動喝回血藥：heal 是實際回了多少，hp 是喝完的體力，left 是還剩幾瓶。 */
  | { type: "potion"; itemId: number; heal: number; hp: number; left: number }
  | { type: "down"; monsterId: number }
  | { type: "revive"; hp: number }
);

export interface IdleSummary {
  ticks: number;
  kills: number;
  exp: number;
  money: number;
  hits: number;
  misses: number;
  damage: number;
  levelBefore: number;
  levelAfter: number;
  levelUps: number;
  pointsGained: number;
  /** 結束時卡在命中不足。 */
  blocked: boolean;
  /** 這段期間掉落的道具：items.id（字串）→ 件數。 */
  loot: Record<string, number>;
  /** 這段期間被打倒幾次、喝了幾瓶回血藥。 */
  deaths: number;
  potions: number;
  /** 這段期間各種藥喝了幾瓶：items.id（字串）→ 瓶數，加總 = potions。 */
  drunk: Record<string, number>;
  /** 這段期間自動補貨買了幾瓶、花了多少金錢。 */
  bought: number;
  spent: number;
}

// ---------------------------------------------------------------------------
// 引擎需要的靜態資料（由 src/lib/queries/idle.ts 載入；純 JSON，引擎不碰 DB）。
// ---------------------------------------------------------------------------

export interface IdleMonster {
  id: number;
  name: string;
  level: number;
  hp: number;
  extraDef: number;
  magicDef: number;
  baseDodge: number;
  dropExp: number;
  dropMoneyMin: number;
  dropMoneyMax: number;
  /** drop_item 的加權表（不含 item 0 與權重 0）；權重總和不到 DROP_TOTAL 的部分是沒掉。 */
  drops: { itemId: number; weight: number }[];
  /** 普攻（npc 表的傷害、命中、重擊）與出手間隔 ticks；null = 不反擊（測試用；練功點的怪都會打人）。 */
  attack?: (MobAttack & { swingTicks: number }) | null;
}

/** 技能的一個等級：magic 的傷害欄位加演出時間軸。 */
export interface IdleSkillLevel extends SkillLike {
  level: number;
  /** magic_learn.char_level */
  learnLevel: number;
  /** 時間軸中每個命中事件的 tick（已排序）。 */
  hitTicks: number[];
  /** 施放時長 = max(時間軸 ticks, 最後一個命中 tick)，至少 1。 */
  castTicks: number;
}

export interface IdleSkill {
  id: number;
  name: string;
  skillType: number | null;
  /** 有演出資料的等級，依等級由小到大。 */
  levels: IdleSkillLevel[];
}

export interface IdleData {
  presetId: number;
  sectId: IdleSectId;
  gender: IdleGender;
  stageId: number;
  /** effect_presets.weapon_item_id 對應的武器；空手為 null。 */
  weapon: SimItem | null;
  monsters: Record<number, IdleMonster>;
  /** 該地圖 monster_spawns 的出現權重（每列一份）。 */
  spawns: { monsterId: number; weight: number }[];
  /** char_levels.exp，索引 = 等級（0 不用）。 */
  levelExp: number[];
  skills: IdleSkill[];
  /** 掉落物與武器的名稱、煉化值、圖示（畫面與煉化用；引擎不看）。 */
  items: Record<number, IdleItemInfo>;
  /** 目前武器類型可兌換的武器線（依等級排列），加上流派的預設武器（free）。 */
  armory: IdleWeaponInfo[];
  /** 身上武器的覺醒路徑（weapon.strongPathId 那一條）；不能覺醒的武器為 null。面板計算用。 */
  weaponEnhancement: EnhancementPath | null;
  /** 可兌換的防具（IDLE_GEAR_LINES 每一條線，依線內順序）。舊測試資料沒有 = 沒有防具。 */
  gear?: IdleGearInfo[];
  /** 右手武器佔雙手（拳套類，equip_slot HANDS）：不能裝盾，身上的盾不計入。 */
  twoHanded?: boolean;
  /** 會自動喝的回血藥：items.id → 一瓶回多少體力（POTION、hp_flag 0、hp > 0）。 */
  potions?: Record<number, number>;
  /** 藥鋪賣的回血藥與一瓶的價格（shop_sells.real_price 最低價）。舊測試資料沒有 = 不補貨。 */
  shopPotions?: { itemId: number; price: number }[];
}

/** 一件可兌換的防具。stats 用 stat-sim 的鍵（def、mdef、hit、critical…），面板直接吃。 */
export interface IdleGearInfo extends IdleItemInfo {
  slot: IdleGearSlot;
  line: IdleGearLine;
  level: number;
  typeName: string | null;
  stats: PanelBonus;
}

export interface IdleItemInfo {
  id: number;
  name: string;
  /** items.value：煉化值，也是武器的兌換價。 */
  value: number;
  iconUrl: string | null;
}

export interface IdleWeaponInfo extends IdleItemInfo {
  level: number;
  damage: [number, number] | null;
  /** 流派的預設武器：不用兌換就能裝備。 */
  free: boolean;
  /** 覺醒的每一級（索引 0 = +1）；原作只有精工武器能覺醒，其他為 null。 */
  awaken: IdleAwakenStep[] | null;
}

/** 覺醒到某一級：strong_formula 該級 common 那一列。 */
export interface IdleAwakenStep {
  level: number;
  /** 花費的煉化值（原作的 money）。 */
  fee: number;
  /** 成功率，分母 AWAKEN_PROB_TOTAL。 */
  success: number;
  /** 這一級的加成說明（strong_formula.help，例如「物攻+4」；有 bonus 列時接在後面）。 */
  help: string;
}

export interface AdvanceOptions {
  collectEvents?: boolean;
}

export interface AdvanceResult {
  state: IdleState;
  /** collectEvents 不為 true 時是空陣列。 */
  events: IdleEvent[];
  summary: IdleSummary;
}
