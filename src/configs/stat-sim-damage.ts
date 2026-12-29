import type { SectId } from "@/lib/types/stat-sim";

/**
 * 傷害試算的範圍與武器規則。公式在 src/lib/combat/damage.ts（移植自 tthol-core），這裡只決定
 * 哪些武器、招式能算，以及出手時間。
 */

export type DamageSupport = "verified" | "presumed" | "unsupported";

export const SUPPORT_RANK: Record<DamageSupport, number> = { verified: 0, presumed: 1, unsupported: 2 };

export interface WeaponRule {
  support: Exclude<DamageSupport, "unsupported">;
  /** 面板上當 B 的攻擊值。 */
  attack: "atk" | "matk";
  /** 怪物身上扣的防禦。 */
  defense: "extraDef" | "magicDef";
  /** 武器傷害區間讀 items 的哪一欄。 */
  damageField: "damage" | "pdamage";
}

const PHYSICAL = { attack: "atk", defense: "extraDef", damageField: "damage" } as const;

/**
 * 劍（移花宮）、刀（羅煞刀）、倭刀（天外天普攻）、拳套（惡人谷，搗藥君 extra_def 96 / magic_def 126 分得出來）已實測。
 * 匕首、棍、雙劍只有 damage 欄，照劍算是合理推定，未實測。
 * 拂塵、杖、扇、拳刃兩欄都有值：普攻用 damage、打防禦（只有 pdamage 的武器才是內勁普攻），內勁招式另外吃 pdamage。
 */
export const WEAPON_RULES: Record<string, WeaponRule> = {
  SWORD: { support: "verified", ...PHYSICAL },
  BLADE: { support: "verified", ...PHYSICAL },
  GREAT_SWORD: { support: "verified", ...PHYSICAL },
  PUNCHER: { support: "verified", attack: "matk", defense: "magicDef", damageField: "pdamage" },
  STING: { support: "presumed", ...PHYSICAL },
  ROD: { support: "presumed", ...PHYSICAL },
  HAMMER: { support: "presumed", ...PHYSICAL },
  STAFF: { support: "presumed", ...PHYSICAL },
  CLAW: { support: "presumed", ...PHYSICAL },
  WHISK: { support: "presumed", ...PHYSICAL },
  BOXING: { support: "presumed", ...PHYSICAL },
};

/** 空手普攻用物攻、沒有亂數（吹箭客 134 / 283 精確吻合）。 */
export const UNARMED_RULE: WeaponRule = { support: "verified", ...PHYSICAL };

/**
 * 能算的 func_dmg。verified：實測點或官方封包的命中全部落在算出來的範圍內；presumed：擬合或推測的式子。
 * 不在表上的：11 是補血，12、13 只知道是物理招，沒有自己的實測。
 */
export const FUNC_DMG_SUPPORT: Readonly<Record<number, Exclude<DamageSupport, "unsupported">>> = {
  3: "verified", 4: "verified", 6: "verified", 7: "verified", 8: "verified", 10: "verified", 48: "verified",
  14: "presumed", 15: "presumed", 16: "presumed", 17: "presumed", 18: "presumed", 19: "presumed",
  50: "presumed", 51: "presumed",
};

/**
 * 連放一招的間隔 = recharge_time + stun + 約 0.2 秒，最短約 0.45 秒（官方服實測，從上一招起算）。單位 ms。
 */
export const CAST_OVERHEAD_MS = 200;
export const MIN_CAST_MS = 450;

/**
 * skill_type → 右手要拿的武器（null 是空手）；不在表上的類型（毒、醫、機關、身法、符陣）不限武器。
 * 詐招（2）空手、手套（PUNCHER）或拂塵（WHISK）：內勁流的傷害來自內勁（使用者 2026-10 確認）；封包實測過空手與拳套。
 * tthol_data 靜態分析客戶端得到（0x421010 施法前檢查）：只看右手，不符就跳「你必須裝備適當的武器才能使用這個技能」，封包不送。
 * 自創武功（649–654）另有「本門武器」放行，這裡不處理。
 */
export const SKILL_TYPE_WEAPONS: Record<number, { right: readonly (string | null)[]; left?: string }> = {
  1: { right: ["BLADE"] },
  2: { right: [null, "PUNCHER", "WHISK"] },
  3: { right: ["SWORD"] },
  4: { right: [null, "PUNCHER"] },
  7: { right: ["STING"] },
  9: { right: ["BOW"], left: "HIDDEN_WEAPON" },
  10: { right: ["GREAT_SWORD"] },
  12: { right: ["ROD"] },
  13: { right: [null, "BOXING"] },
  17: { right: ["WHISK"] },
  18: { right: ["STAFF"] },
  19: { right: ["CLAW"] },
  20: { right: ["HAMMER"] },
};

/** docs/game-setting-codes.md §4；18–20 是推斷名稱。 */
export const SKILL_TYPE_LABELS: Record<number, string> = {
  1: "刀法", 2: "詐招", 3: "劍法", 4: "掌法", 5: "毒術", 6: "醫療", 7: "刺", 8: "機關術",
  9: "暗器", 10: "倭刀", 11: "忍術", 12: "棍法", 13: "拳套", 14: "氣／符陣", 16: "咒術",
  17: "拂塵", 18: "禁術", 19: "靈種", 20: "劍陣",
};

/** 主門派 → 技能的 magic.clan（跟被動用的 mainClan 不完全一樣，例如曼陀是 CLASS_MONTO）。 */
export const SECT_SKILL_CLANS: Record<SectId, readonly string[]> = {
  2: ["CLASS_BAD"],
  4: ["CLASS_FLOWER"],
  8: ["CLASS_SKY"],
  512: ["CLASS_FOX"],
  2048: ["CLASS_MONTO"],
  4096: ["CLASS_FOX_SNOW"],
  8192: ["CLASS_MONTO_KYLIN"],
};

/** K = 5 × 怪物等級 + 500，Lv22..101 擬合。 */
export const monsterK = (level: number): number => 5 * level + 500;
