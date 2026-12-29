/**
 * 放置掛機 MVP 的常數。規格：docs/plans/2026-10-18-idle-game-mvp.md。
 * 時間單位一律是 tick（1/60 秒，與技能演出時間軸相同）。
 */

/** 遊戲速度倍率：遊戲 tick = 真實毫秒 / TICK_MS × GAME_SPEED。1 = 與原作同速。 */
export const GAME_SPEED = 1;
export const TICK_MS = 1000 / 60;

/** 找怪（走路）3 秒；之後換成依移動速度。 */
export const SEARCH_TICKS = 180;
/**
 * 每次「技能」施放結束後的間隔 0.5 秒（怪物還活著才會再施放）。
 * 普通攻擊（沒有可用技能時，Lv1..8 沒有任何門派技能可學）不套用：它的間隔由攻速等級決定，
 * 見 src/lib/attack-speed.ts 與 buildCombatant 的 normalAttack。
 */
export const POST_CAST_TICKS = 30;

/** 離線結算上限 12 小時。 */
export const OFFLINE_CAP_MS = 12 * 60 * 60 * 1000;
/** 瀏覽器呼叫 POST /api/idle/sync 的間隔。 */
export const SYNC_INTERVAL_MS = 30_000;

/**
 * 擊殺經驗的等級差：玩家等級 − 怪物等級 ≤ 這個值拿全額 drop_exp，超過就只拿 1。
 * 來源是使用者（玩家）回憶，伺服器端規則沒有實測；比怪低等也拿全額。
 */
export const EXP_LEVEL_GAP = 15;

/**
 * 練功點怪物的閃躲打幾折（%）。命中公式與全站同一份，命中不到閃躲的八、九成幾乎打不到；
 * 剛入門、沒點技巧的角色會整場揮空或卡住。88 讓各流派 Lv1–20 的擊殺速度不低於原本，低等時點技巧仍有差。
 */
export const IDLE_DODGE_PCT = 88;

/** 能玩的預設角色武器（null = 空手）；杖、扇、拂塵、拳刃的門派招式與演出還沒接上。 */
export const IDLE_WEAPON_TYPES: readonly (string | null)[] = [
  null, "SWORD", "BLADE", "GREAT_SWORD", "PUNCHER", "STING", "ROD", "HAMMER",
];

/** MVP 固定地圖：雷島南˙淺灘。 */
export const IDLE_STAGE_ID = 147;

/** 入門弟子（clan bit 1）。新角色一律從這裡開始。 */
export const NOVICE_SECT_ID = 1;
/** 入門弟子・刀（男 / 女）：外觀用的預設角色。 */
export const NOVICE_PRESET_IDS = { m: 102, f: 103 } as const;
/** char.ini 給的起始武器 23004 新手用青銅刀；預設角色外觀拿的是 20001 青銅刀，數值以這把為準。 */
export const NOVICE_WEAPON_ID = 23004;
/** 角色名字：Big5 位元組數上限（ASCII 算 1，其他算 2）與不能出現的字元（tthol-emulator chargen 規則）。 */
export const NAME_MAX_BYTES = 15;
export const NAME_FORBIDDEN_CHARS = "~!@#$%^&*()=+|?/,'{}\"\\;";

/**
 * 入門弟子的生命、內力、護勁公式原作未實測；tthol-emulator 沿用移花宮那一列，這裡照做。
 * 物攻、命中等其餘面板與門派無關。
 */
export const NOVICE_PANEL_SECT_ID = 4;

/**
 * 可用技能的 func_dmg：傷害公式已確認的種類（damage.ts 的 EXACT_DMG 加 FITTED_DMG）。
 * 其餘種類（治療 11、猜測的 14、15…）不放進可選範圍。
 */
export const IDLE_SKILL_FUNC_DMG: readonly number[] = [3, 4, 6, 7, 8, 10, 17, 50];
/** 不是直接傷害的技能類型：5 毒術、6 醫療、8 機關術。 */
export const IDLE_EXCLUDED_SKILL_TYPES: readonly number[] = [5, 6, 8];

/** 入門弟子到這個等級自動獲得轉職證書，可以轉入下面三個門派之一（原作要先學完新手技能，v1 省略）。 */
export const JOB_CHANGE_LEVEL = 9;
/** 可轉入的門派：惡人谷 2、移花宮 4、天外天 8。 */
export const JOB_CHANGE_SECT_IDS = [2, 4, 8] as const;
export type JobChangeSectId = (typeof JOB_CHANGE_SECT_IDS)[number];
/**
 * 轉職後的武器流派：招式依右手武器決定（原作如此），所以每個門派有兩種新手武器可以切換。
 * 外觀用該流派的預設角色；空手外觀的預設角色（200 / 300…）沒有武器，武器由存檔的 weaponItemId 指定。
 * 第一個流派是轉職後的預設。
 */
export interface WeaponStyle {
  key: string;
  /** 招式系：「刀法」「詐招」… */
  label: string;
  weaponItemId: number;
  /** items.type_name：煉化只能兌換這個類型的武器（IDLE_WEAPON_LADDERS）。 */
  weaponType: IdleWeaponType;
  weaponName: string;
  /** 一般說法（「刀」「手套」），給提示句用。 */
  weaponShort: string;
  presetIds: { m: number; f: number };
  /** false = 先顯示但不能選（毒術要等引擎支援持續傷害）。 */
  enabled: boolean;
  /** 不能選時的簡短說明。 */
  note?: string;
}

export const WEAPON_STYLES: Record<JobChangeSectId, readonly WeaponStyle[]> = {
  2: [
    { key: "blade", label: "刀法", weaponItemId: 20001, weaponType: "BLADE", weaponName: "青銅刀", weaponShort: "刀", presetIds: { m: 202, f: 203 }, enabled: true },
    { key: "trick", label: "詐招", weaponItemId: 20259, weaponType: "PUNCHER", weaponName: "新手用手套", weaponShort: "手套", presetIds: { m: 200, f: 201 }, enabled: true },
  ],
  4: [
    { key: "sword", label: "劍法", weaponItemId: 20101, weaponType: "SWORD", weaponName: "長劍", weaponShort: "劍", presetIds: { m: 304, f: 305 }, enabled: true },
    { key: "palm", label: "掌法", weaponItemId: 20259, weaponType: "PUNCHER", weaponName: "新手用手套", weaponShort: "手套", presetIds: { m: 300, f: 301 }, enabled: true },
  ],
  8: [
    { key: "sting", label: "刺法", weaponItemId: 20301, weaponType: "STING", weaponName: "匕首", weaponShort: "匕首", presetIds: { m: 406, f: 407 }, enabled: true },
    {
      key: "poison",
      label: "毒術",
      weaponItemId: 20259,
      weaponType: "PUNCHER",
      weaponName: "手套／拂塵",
      weaponShort: "手套",
      presetIds: { m: 400, f: 401 },
      enabled: false,
      note: "毒術流派（手套／拂塵）之後開放",
    },
  ],
};

// ---------------------------------------------------------------------------
// 掉寶與煉化（2026-12-04 使用者決定）
// ---------------------------------------------------------------------------

/**
 * monsters.drop_item 是一張加權表，總權重 10^7，item 0 = 沒掉；每殺一隻擲一次
 * （tthol-emulator go/internal/combat RollLoot：權重加總不到 10^7 時，剩下的也是沒掉）。
 */
export const DROP_TOTAL = 10_000_000;

/** 入門弟子用刀：可以兌換的武器類型。 */
export const NOVICE_WEAPON_TYPE = "BLADE";

export type IdleWeaponType = "BLADE" | "SWORD" | "PUNCHER" | "STING";

/**
 * 煉化可兌換的武器：每個類型的商店武器線，依等級排列（價格 = items.value，需要 base_lv ≤ 角色等級）。
 * 明確列出 id，不靠名稱比對：同名但數值不同的重複道具（例如 20002 / 20057 獵刀）只取商店賣的那把，
 * 精工、究極的命名也不一致（究極短匕首對應短劍）。活動與測試武器（value 5 / 500、白蜜、碧璽、皇龍、藍晶）不列。
 * 練功點目前大約練到 20 級，所以只到 Lv20。
 */
export const IDLE_WEAPON_LADDERS: Record<IdleWeaponType, readonly number[]> = {
  // 青銅刀 精工青銅刀 究極青銅刀 獵刀 精工獵刀 究極獵刀 長刀 精工長刀 究極長刀 柳葉刀 精工柳葉刀
  BLADE: [20001, 20008, 20046, 20002, 20011, 20047, 20003, 20012, 20048, 20004, 20013],
  // 長劍 秋水劍 精工秋水劍 究極秋水劍 避邪劍 精工避邪劍 究極避邪劍 金陵劍 精工金陵劍
  SWORD: [20101, 20102, 20121, 20196, 20103, 20122, 20049, 20104, 20123],
  // 白手套 究極白手套 麻布手套 精工麻布手套 究極麻布手套 黑手套 精工黑手套 究極黑手套 烏墨手套 精工烏墨手套
  PUNCHER: [20201, 20260, 20203, 20220, 20368, 20204, 20221, 20369, 20206, 20222],
  // 匕首 短劍 精工短劍 究極短匕首 盜賊匕首 精工盜賊匕首 究極盜賊匕首 古銅匕首 精工古銅匕首
  STING: [20301, 20302, 20314, 20370, 20303, 20315, 20371, 20304, 20316],
};

// ---------------------------------------------------------------------------
// 煉化值的收支（2026-12-04 使用者決定：降收入＋加消耗）
// ---------------------------------------------------------------------------

/**
 * 名稱含這個字的道具不能煉化，留在背包（之後做鑲嵌時用）。練功點的碎魂石單件 31,800、掉率約 0.07%，
 * 卻佔了每隻怪期望煉化值的約 2/3；不算它們之後，掛到 Lv20 大約剛好買完一條武器線。
 */
export const IDLE_KEPT_ITEM_MARK = "魂石";

/**
 * 覺醒照原作 strong_equipment / strong_formula（只有精工武器有路徑）：費用（money）改收煉化值，
 * 不需要覺醒符。失敗：升到這一級以內保留等級（tthol-emulator safeUntil = 5）；之後的等級原作會碎掉，
 * 掛機改成退一階（等於原作有覺醒防護令）。
 */
export const AWAKEN_SAFE_UNTIL = 5;

/** strong_formula.success_prob 的分母。 */
export const AWAKEN_PROB_TOTAL = 1_000_000;

// ---------------------------------------------------------------------------
// 防具與怪物反擊（2026-12-06 使用者決定，ROADMAP #6）
// ---------------------------------------------------------------------------

/**
 * 煉化可兌換的防具：每一格（衣服再分甲／袍兩條）照商店的防具線（shop_sells）依等級排列，價格 = items.value，
 * 要一件一件往上換、等級到 base_lv。和武器一樣只列到練功點練得到的等級附近（Lv24 以內）。
 * 無名島／少林／天師的門派款（Lv31–32）不列：掛機只有入門弟子與三派。
 * 甲、鞋、盾三條線的第一件是新手裝（IDLE_STARTER_GEAR）：人人都有、預設穿著，不用兌換。
 */
export const IDLE_GEAR_LINES = {
  // 新手用布衣 短皮衣 輕布衣 軟皮衣 青錦布甲（外防高）
  armor: { slot: "body", label: "甲", ids: [23002, 21042, 21043, 21044, 21045] },
  // 藤布袍 輕布袍 軟皮袍 青錦布衣（內防高）
  robe: { slot: "body", label: "袍", ids: [21062, 21063, 21064, 21065] },
  // 強盜頭巾 斗笠 毛帽 獸骨盔 道冠
  cap: { slot: "cap", label: "頭", ids: [20901, 20902, 20903, 20904, 20905] },
  // 新手用草鞋 布鞋 黑布鞋 白布靴 藍布鞋
  foot: { slot: "foot", label: "腳", ids: [23001, 21143, 21144, 21145, 21146] },
  // 新手用圓盾 木盾 圓盾 藤盾 皮盾（佔左手：雙手武器不能裝）
  shield: { slot: "left", label: "左手", ids: [23003, 20801, 20802, 20803, 20804] },
} as const;
export type IdleGearLine = keyof typeof IDLE_GEAR_LINES;
export type IdleGearSlot = (typeof IDLE_GEAR_LINES)[IdleGearLine]["slot"];
export const IDLE_GEAR_SLOTS: readonly IdleGearSlot[] = ["body", "cap", "foot", "left"];

/**
 * 新手裝（使用者 2026-12-06：「剛建立角色應該可以給予新手裝」）：官方 char.ini 給新角色 23002..23013，
 * emulator 再穿上 23001 新手用草鞋（tthol-emulator go/internal/login/chargen.go）。飾品不做，武器走武器線，
 * 所以只取衣、鞋、盾。人人都算擁有；存檔還沒換過任何防具（gear 沒有這個欄位）時預設穿這三件，舊存檔也一樣。
 */
export const IDLE_STARTER_GEAR: Readonly<Partial<Record<IdleGearSlot, number>>> = { body: 23002, foot: 23001, left: 23003 };
/** 新角色背包裡的 初心丸 ×5（char.ini；回 20 體力，自動喝）。 */
export const IDLE_STARTER_POTION = { itemId: 24020, count: 5 } as const;

/**
 * 藥鋪（使用者 2026-12-06：藥水用買的，來源才穩定；選「金錢＋自動補貨」）：商店有賣的活絡藥系列，
 * 價格 = shop_sells.real_price 的最低價（資料層讀）。小活絡藥 +50、中活絡藥 +100、活絡養生丹 +200、大活絡藥 +350。
 */
export const IDLE_SHOP_POTION_IDS = [24001, 24002, 24003, 24004] as const;
/** 存檔沒設定補貨時的預設：小活絡藥保持 10 瓶。keep 0 = 不買。 */
export const IDLE_DEFAULT_RESTOCK = { itemId: 24001, keep: 10 } as const;
export const IDLE_RESTOCK_MAX = 99;

/**
 * 怪物普攻的出手間隔（tthol-emulator go/internal/field/mobfight.go）：npc.attack_speed ≤ 1 的怪 1.2 秒（實機中位數），
 * 其餘用 emulator 的預設 1 秒（官方值不明）。
 */
export const MOB_SWING_TICKS = 60;
export const MOB_SLOW_SWING_TICKS = 72;

/** 自然回復：每 10 秒回體力上限 1 %（至少 1），倒地中不回（emulator docs/server-only-data.md，實機一個 20 秒窗）。 */
export const REGEN_TICKS = 600;
export const REGEN_PCT = 1;

/** 倒地約 60 秒後原地復活，體力回到上限的 10 %；不扣經驗、不掉東西（使用者決定）。 */
export const DOWN_TICKS = 3600;
export const REVIVE_PCT = 10;

/** 被打到體力低於上限的這個百分比時，自動喝背包裡的回血藥（每被打一下最多喝一瓶）。 */
export const POTION_THRESHOLD_PCT = 30;
