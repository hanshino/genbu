/**
 * 流派：玩家學得到的傷害技能裡，每個進階鏈只取最高階（幽冥刺擊 ← 無間滅擊 ← 致命刺擊 是同一招），
 * 依「門派、武器（skill_type）、傷害吃的屬性（func_dmg）」分組，一組就是一個流派（使用者 2026-12-05）。
 * 例外只有普攻流（天外天爆刀），主力不是技能，手動列。
 *
 * 參考配點來自 emulator 線上 Lv200 角色的中位數（2026-12-05 唯讀查詢），單屬上限 ⌊0.8·Lv⌋ = 160。
 * 收攏成 8 類（純外、玄外、純內、玄內、爆刀、身法拳刃、手甲、根骨），依傷害吃哪些屬性分。
 */
import { attributeCap, REBIRTH_REWARDS } from "@/configs/stat-sim";
import { levelPoints, nextCost } from "@/lib/stat-sim";
import type { SectId } from "@/lib/types/stat-sim";
import { ATTRIBUTE_KEYS, type Attributes, type ScoreSkill, type ShadowClone } from "./model";

export const BUILD_CATEGORIES = [
  { id: "str", label: "純外" },
  { id: "wis-str", label: "玄外" },
  { id: "pow", label: "純內" },
  { id: "wis-pow", label: "玄內" },
  { id: "crit", label: "爆刀" },
  { id: "agi", label: "身法拳刃" },
  { id: "ranged", label: "手甲" },
  { id: "vit", label: "根骨" },
] as const;

export type BuildCategory = (typeof BUILD_CATEGORIES)[number]["id"];

/** 學得到的傷害技能（最高等級的參數，另存各級）。 */
export interface ScoreSkillDef {
  id: number;
  name: string;
  clan: string | null;
  skillType: number | null;
  funcDmg: number;
  /** 索引即等級，0 為 null；learnLevel 是學這一級要的角色等級（-1 = 學不到）。 */
  levels: ((ScoreSkill & { learnLevel: number }) | null)[];
  /** 這招是哪一招的進階（magic_prereqs Lv1 唯一的傷害技能前置）。 */
  upgradesFrom?: number;
}

/** 選主力招的條件：門派（null = 不分門派的招）、skill_type、func_dmg。 */
export interface SkillSelector {
  clans: readonly (string | null)[];
  skillTypes: readonly number[];
  funcDmgs: readonly number[];
}

export interface BuildDef {
  id: string;
  label: string;
  category: BuildCategory;
  /** 主門派（決定體力公式）；不分門派的流派取 emulator 上最多人用的門派。 */
  sect: SectId;
  /** 不分門派的流派（棍法、拳刃、手甲、天師拂塵）。 */
  anySect?: boolean;
  weaponType: string;
  /** Lv200 的配點；其他等級用 allocAt 縮放。 */
  alloc: Attributes;
  /** null = 普攻流。 */
  skills: SkillSelector | null;
}

const a = (p: Partial<Attributes>): Attributes => ({ str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1, ...p });

const PHYS = [3, 7, 8, 12, 13];

export const BUILDS: readonly BuildDef[] = [
  // 惡人谷
  { id: "bad-blade", label: "外刀", category: "str", sect: 2, weaponType: "BLADE", alloc: a({ str: 160, dex: 40 }),
    skills: { clans: ["CLASS_BAD"], skillTypes: [1], funcDmgs: PHYS } },
  { id: "bad-inner", label: "內惡", category: "pow", sect: 2, weaponType: "PUNCHER", alloc: a({ pow: 160, dex: 20 }),
    skills: { clans: ["CLASS_BAD"], skillTypes: [2], funcDmgs: [4, 6] } },
  // 移花宮
  { id: "flower-sword", label: "外劍", category: "str", sect: 4, weaponType: "SWORD", alloc: a({ str: 155, agi: 32 }),
    skills: { clans: ["CLASS_FLOWER"], skillTypes: [3], funcDmgs: PHYS } },
  { id: "flower-palm", label: "掌法", category: "pow", sect: 4, weaponType: "PUNCHER", alloc: a({ pow: 160, dex: 20 }),
    skills: { clans: ["CLASS_FLOWER"], skillTypes: [4], funcDmgs: [4] } },
  // 天外天
  { id: "sky-crit", label: "爆刀", category: "crit", sect: 8, weaponType: "GREAT_SWORD", alloc: a({ agi: 160, str: 65 }),
    skills: null },
  { id: "sky-dagger", label: "匕首", category: "wis-str", sect: 8, weaponType: "STING", alloc: a({ str: 150, wis: 70 }),
    skills: { clans: ["CLASS_SKY"], skillTypes: [7], funcDmgs: [3, 8, 10] } },
  { id: "sky-poison", label: "醫毒", category: "pow", sect: 8, weaponType: "WHISK", alloc: a({ pow: 160, wis: 33 }),
    skills: { clans: ["CLASS_SKY"], skillTypes: [5], funcDmgs: [4] } },
  // 火狐
  { id: "fox-str", label: "外狐", category: "str", sect: 512, weaponType: "STAFF", alloc: a({ str: 160, dex: 40 }),
    skills: { clans: ["CLASS_FOX"], skillTypes: [18], funcDmgs: [3, 15] } },
  { id: "fox-wis", label: "內玄狐", category: "wis-pow", sect: 512, weaponType: "STAFF", alloc: a({ wis: 134, pow: 96 }),
    skills: { clans: ["CLASS_FOX"], skillTypes: [18], funcDmgs: [4, 17] } },
  { id: "fox-vit", label: "根狐", category: "vit", sect: 512, weaponType: "STAFF", alloc: a({ vit: 160, str: 60 }),
    skills: { clans: ["CLASS_FOX"], skillTypes: [18], funcDmgs: [18] } },
  // 雪狼
  { id: "wolf-inner", label: "內狼", category: "pow", sect: 4096, weaponType: "STAFF", alloc: a({ pow: 160, dex: 60 }),
    skills: { clans: ["CLASS_FOX_SNOW"], skillTypes: [18], funcDmgs: [4, 17] } },
  { id: "wolf-str", label: "外狼", category: "str", sect: 4096, weaponType: "BOXING", alloc: a({ str: 160, agi: 66 }),
    skills: { clans: ["CLASS_FOX_SNOW"], skillTypes: [13], funcDmgs: PHYS } },
  // 曼陀
  { id: "monto-str", label: "外蔓", category: "str", sect: 2048, weaponType: "CLAW", alloc: a({ str: 160, vit: 30 }),
    skills: { clans: ["CLASS_MONTO"], skillTypes: [19], funcDmgs: PHYS } },
  { id: "monto-inner", label: "內蔓", category: "pow", sect: 2048, weaponType: "CLAW", alloc: a({ pow: 160, dex: 40 }),
    skills: { clans: ["CLASS_MONTO"], skillTypes: [19], funcDmgs: [4, 17, 19] } },
  // 麒麟
  { id: "kylin-str", label: "外玄", category: "wis-str", sect: 8192, weaponType: "HAMMER", alloc: a({ str: 121, wis: 88 }),
    skills: { clans: ["CLASS_MONTO_KYLIN"], skillTypes: [20], funcDmgs: [50] } },
  { id: "kylin-pow", label: "內玄", category: "wis-pow", sect: 8192, weaponType: "HAMMER", alloc: a({ pow: 160, wis: 66 }),
    skills: { clans: ["CLASS_MONTO_KYLIN"], skillTypes: [20], funcDmgs: [48, 51] } },
  // 不分門派（技能的 clan 是 NULL，或副門派）
  { id: "any-rod", label: "棍法", category: "str", sect: 4096, anySect: true, weaponType: "ROD",
    alloc: a({ str: 160, dex: 40 }), skills: { clans: [null, "CLASS_SHAULIN"], skillTypes: [12], funcDmgs: PHYS } },
  { id: "any-shaolin", label: "少林拳刃", category: "str", sect: 4096, anySect: true, weaponType: "BOXING",
    alloc: a({ str: 160, agi: 66 }), skills: { clans: [null, "CLASS_SHAULIN"], skillTypes: [13], funcDmgs: PHYS } },
  { id: "any-dragon", label: "翔龍拳刃", category: "agi", sect: 4096, anySect: true, weaponType: "BOXING",
    alloc: a({ agi: 160, str: 66 }), skills: { clans: [null, "CLASS_SHAULIN"], skillTypes: [13], funcDmgs: [14] } },
  { id: "any-bow", label: "手甲", category: "ranged", sect: 4096, anySect: true, weaponType: "BOW",
    alloc: a({ dex: 160, vit: 24 }), skills: { clans: [null, "CLASS_ISLE"], skillTypes: [9], funcDmgs: [3, 7] } },
  { id: "any-whisk", label: "天師拂塵", category: "wis-pow", sect: 4096, anySect: true, weaponType: "WHISK",
    alloc: a({ pow: 160, dex: 40 }), skills: { clans: [null, "CLASS_MAGIC"], skillTypes: [17], funcDmgs: [16, 17] } },
];

/** 每一類的代表流派（排行預設、差異表用）：emulator 上人最多的。 */
export const CATEGORY_DEFAULT_BUILD: Record<BuildCategory, string> = {
  str: "bad-blade",
  "wis-str": "kylin-str",
  pow: "bad-inner",
  "wis-pow": "fox-wis",
  crit: "sky-crit",
  agi: "any-dragon",
  ranged: "any-bow",
  vit: "fox-vit",
};

export function getBuild(id: string): BuildDef | undefined {
  return BUILDS.find((b) => b.id === id);
}

/** 參考角色的轉生點數：Lv140 以下當沒轉生，Lv141 起當四轉都在 140 級轉（4 × 35）。 */
export function assumedRebirthPoints(level: number): number {
  return level <= 140 ? 0 : 4 * REBIRTH_REWARDS[REBIRTH_REWARDS.length - 1];
}

const costOf = (v: number): number => {
  let sum = 0;
  for (let x = 1; x < v; x++) sum += nextCost(x);
  return sum;
};

/**
 * 流派在角色等級 level 的配點：可用點數（升級 + 假設的轉生）照 Lv200 配點的花費比例一點一點分，
 * 每項不超過該等級的上限，到頂後多的點數給其他有配的屬性。點數足夠時就是 Lv200 那組。
 */
export function allocAt(build: Pick<BuildDef, "alloc">, level: number): Attributes {
  const cap = attributeCap(level);
  const share = Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, costOf(build.alloc[k])])) as unknown as Attributes;
  const total = ATTRIBUTE_KEYS.reduce((sum, k) => sum + share[k], 0);
  let left = Math.min(total, levelPoints(level) + assumedRebirthPoints(level));
  const out = a({});
  const spent = a({ str: 0, pow: 0, vit: 0, agi: 0, dex: 0, wis: 0 });
  for (;;) {
    let pick: keyof Attributes | null = null;
    for (const k of ATTRIBUTE_KEYS) {
      if (share[k] === 0 || out[k] >= cap || nextCost(out[k]) > left) continue;
      if (pick === null || spent[k] / share[k] < spent[pick] / share[pick]) pick = k;
    }
    if (pick === null) return out;
    const cost = nextCost(out[pick]);
    out[pick] += 1;
    spent[pick] += cost;
    left -= cost;
  }
}

/** 影分身系列（影分身、幻影分身）的一級：爆刀流的增益，普攻打中時有機率多打一下。 */
export interface ShadowCloneDef {
  name: string;
  level: number;
  learnLevel: number;
  shadow: ShadowClone;
}

/** 角色等級 level 學得到的最高一級影分身（高階的招蓋過低階）；學不到為 null。 */
export function shadowCloneAt(defs: readonly ShadowCloneDef[], level: number): ShadowCloneDef | null {
  const usable = defs.filter((d) => d.learnLevel <= level);
  return usable.reduce<ShadowCloneDef | null>((best, d) => (!best || d.learnLevel > best.learnLevel ? d : best), null);
}

/** 角色等級 level 學得到的最高等級；學不到為 0。 */
export function learnableLevel(skill: ScoreSkillDef, level: number): number {
  for (let lv = skill.levels.length - 1; lv >= 1; lv--) {
    const row = skill.levels[lv];
    if (row && row.learnLevel >= 0 && row.learnLevel <= level) return lv;
  }
  return 0;
}

/**
 * 流派在角色等級 level 的候選主力招：符合條件、學得到，且不是另一招（也學得到）的低階版。
 * 回傳每招實際用的等級參數。
 */
export function candidateSkills(
  selector: SkillSelector,
  skills: readonly ScoreSkillDef[],
  level: number,
): { def: ScoreSkillDef; level: number; skill: ScoreSkill }[] {
  const matches = skills.filter(
    (s) =>
      selector.clans.includes(s.clan) &&
      s.skillType != null &&
      selector.skillTypes.includes(s.skillType) &&
      selector.funcDmgs.includes(s.funcDmg) &&
      learnableLevel(s, level) > 0,
  );
  const superseded = new Set(matches.flatMap((s) => (s.upgradesFrom != null ? [s.upgradesFrom] : [])));
  return matches
    .filter((s) => !superseded.has(s.id))
    .map((def) => {
      const lv = learnableLevel(def, level);
      return { def, level: lv, skill: def.levels[lv]! };
    });
}
