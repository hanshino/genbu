import {
  CAST_OVERHEAD_MS,
  FUNC_DMG_SUPPORT,
  MIN_CAST_MS,
  monsterK,
  SECT_SKILL_CLANS,
  SKILL_TYPE_LABELS,
  SKILL_TYPE_WEAPONS,
  SUPPORT_RANK,
  UNARMED_RULE,
  WEAPON_RULES,
  type DamageSupport,
  type WeaponRule,
} from "@/configs/stat-sim-damage";
import { RANGED_UNSUPPORTED_REASON, RANGED_WEAPON_TYPES } from "@/configs/stat-sim";
import { ITEM_TYPE_LABELS } from "@/lib/constants/item-types";
import { attackSpeedLevel, swingPeriodSeconds } from "@/lib/attack-speed";
import {
  baseRange, critChance, DMG_CHANCE, DMG_MULTI_KINDS, hitChance, hpCost, mpCost, rollRange, segments,
  type Attacker, type SkillLike,
} from "@/lib/combat/damage";
import { computePanel } from "@/lib/stat-sim";
import {
  ATTRIBUTE_KEYS,
  type AttributeKey,
  type CharacterV1,
  type DamageMonster,
  type DamageSkillDef,
  type GameData,
  type PanelResult,
  type SimItem,
} from "@/lib/types/stat-sim";

export interface DamageRange {
  min: number;
  max: number;
}

interface Gate {
  support: DamageSupport;
  /** presumed / unsupported 的原因，給 UI 直接顯示。 */
  reasons: string[];
}

export interface WeaponProfile extends Gate {
  /** 「龍躍鳳鳴劍（劍）」或「空手」。 */
  label: string;
  rule: WeaponRule | null;
  typeName: string | null;
  /** 面板攻擊值（物攻或內勁）；算不出來為 null。 */
  attack: number | null;
  /** 普攻用的武器傷害區間；空手為 0..0。 */
  weaponDamage: DamageRange | null;
  /** 右手的武器；空手或不能算為 null。 */
  item: SimItem | null;
}

export interface SkillVariant {
  label: string;
  /** 觸發機率 %；只有一種結果時為 null。 */
  chance: number | null;
  /** 每段傷害。 */
  perHit: DamageRange;
}

export interface SkillDamage extends Gate {
  skill: DamageSkillDef;
  level: number;
  maxLevel: number;
  /** 段數；多段招（func_dmg 7、48）= p3，其他為 1。 */
  hits: number;
  /** 打中的機率 %；多段只判定一次。 */
  hitPct: number;
  /** support 為 unsupported 時是空陣列。數字是打中時的傷害。 */
  variants: SkillVariant[];
  /** 這個等級施放一次的真氣。 */
  mp: number;
  /** 這個等級的施放時間 + 間隔時間 ms；資料沒有為 0。 */
  interval: number;
  /** 目前右手武器放不出這招時，寫要換什麼武器；這種招一定是 unsupported。 */
  wrongWeapon?: string;
  /** 玩家自己加的招（不在自動列出的清單裡）。 */
  picked?: boolean;
}

export interface DamageResult {
  weapon: WeaponProfile;
  monster: DamageMonster;
  k: number;
  /** 這次扣的防禦（依武器是 extra_def 或 magic_def）。 */
  defense: number;
  /** 需要提醒的事。 */
  caveats: string[];
  normal: DamageRange | null;
  critical: DamageRange | null;
  /** 普攻的重擊率 %（重擊必中）與沒重擊時的命中率 %。 */
  normalCrit: number;
  normalHit: number;
  /** 依攻速等級換算的普攻間隔 ms。 */
  normalInterval: number;
  skills: SkillDamage[];
}

function worst(gates: Gate[]): Gate {
  const support = gates.reduce<DamageSupport>(
    (acc, gate) => (SUPPORT_RANK[gate.support] > SUPPORT_RANK[acc] ? gate.support : acc),
    "verified",
  );
  return { support, reasons: gates.flatMap((gate) => gate.reasons) };
}

/** UI 用來判斷「調高等級就能算」的招式，留在表上不收起來。 */
export const LEVEL_TOO_LOW = "目前等級還學不到這招";

const unsupported = (reason: string): Gate => ({ support: "unsupported", reasons: [reason] });
const typeLabel = (type: string) => ITEM_TYPE_LABELS[type] ?? type;
const statLabel = (stat: "atk" | "matk") => (stat === "atk" ? "物攻" : "內勁");

export function resolveWeapon(character: CharacterV1, data: GameData, panel: PanelResult): WeaponProfile {
  const weapons = (["right", "left"] as const).flatMap((slot) => {
    const equipped = character.equipment[slot];
    const item = equipped ? data.itemsById[equipped.itemId] : undefined;
    return item && item.typeName !== "SHIELD" ? [item] : [];
  });
  const empty = { attack: null, weaponDamage: null, item: null };
  if (weapons.length > 1) {
    return { label: weapons.map((item) => item.name).join("＋"), rule: null, typeName: null, ...empty,
      ...unsupported("左右手都拿武器（雙持）尚未實測") };
  }
  const item: SimItem | undefined = weapons[0];
  const typeName = item?.typeName ?? null;
  if (item && !typeName) {
    return { label: item.name, rule: null, typeName, ...empty, ...unsupported("找不到這把武器的類型") };
  }
  const rule = item ? WEAPON_RULES[typeName!] : UNARMED_RULE;
  const label = item ? `${item.name}（${typeLabel(typeName!)}）` : "空手";
  if (!rule) {
    const reason = RANGED_WEAPON_TYPES.includes(typeName!)
      ? RANGED_UNSUPPORTED_REASON
      : `「${typeLabel(typeName!)}」的傷害欄位與防禦類型尚未實測`;
    return { label, rule: null, typeName, ...empty, ...unsupported(reason) };
  }
  const attack = panel.stats[rule.attack].value;
  if (attack == null) {
    return { label, rule, typeName, ...empty, ...unsupported(`面板${statLabel(rule.attack)}算不出來`) };
  }
  let weaponDamage: DamageRange = { min: 0, max: 0 };
  if (item) {
    const range = item[rule.damageField];
    if (!range) {
      return { label, rule, typeName, attack, weaponDamage: null, item: null,
        ...unsupported(`這把武器沒有${rule.damageField === "pdamage" ? "內勁" : ""}傷害資料`) };
    }
    weaponDamage = { min: range[0], max: range[1] };
  }
  const reasons = rule.support === "presumed"
    ? [`「${typeLabel(typeName!)}」尚未實測，照刀劍的公式推定`]
    : [];
  return { label, rule, typeName, attack, weaponDamage, item: item ?? null, support: rule.support, reasons };
}

/** 面板與武器 → damage.ts 的 Attacker：兩種武器傷害都帶入，招式自己挑要用哪一個。 */
export function attackerFor(character: CharacterV1, panel: PanelResult, weapon: WeaponProfile): Attacker {
  const stat = (key: keyof PanelResult["stats"]) => panel.stats[key].value ?? 0;
  const attr = (key: AttributeKey) => panel.attributes[key].value ?? 0;
  const [weaponMin, weaponMax] = weapon.item?.damage ?? [0, 0];
  const [pweaponMin, pweaponMax] = weapon.item?.pdamage ?? [0, 0];
  return {
    level: character.level, atk: stat("atk"), matk: stat("matk"), hit: stat("hit"), crit: stat("critical"),
    weaponMin, weaponMax, weaponType: weapon.typeName ?? "", pweaponMin, pweaponMax,
    wis: attr("wis"), str: attr("str"), int: attr("pow"), agi: attr("agi"), con: attr("vit"),
    spent: 0, ammo: 0, // 暗器不支援試算
  };
}

/** 沒轉生：取角色等級學得到的最高級；有轉生：等級會歸 1 但技能保留，取最高級。 */
export function defaultSkillLevel(skill: DamageSkillDef, character: CharacterV1): number {
  const maxLevel = skill.levels.length - 1;
  // 沒有門派的招只會從匯入來，直接用學到的等級。
  const learned = skill.clan == null ? character.learnedSkills?.[skill.id] : undefined;
  if (learned != null) return Math.min(learned, maxLevel);
  if (character.rebirthPoints > 0) return maxLevel;
  const levels = skill.levels.slice(1);
  if (levels.every((level) => !level || level.learnLevel < 0)) return maxLevel;
  for (let level = maxLevel; level >= 1; level--) {
    const row = skill.levels[level];
    if (row && row.learnLevel >= 0 && row.learnLevel <= character.level) return level;
  }
  return 0;
}

/** 這招要的武器的短名稱（「刀」「空手或手套」「手甲＋暗器」）；不限武器為 null。 */
export function requiredWeapon(skill: DamageSkillDef): string | null {
  const need = skill.skillType == null ? undefined : SKILL_TYPE_WEAPONS[skill.skillType];
  if (!need) return null;
  const weapons = need.right.flatMap((type) => (type == null ? [] : [typeLabel(type)])).join("或");
  if (need.left) return `${weapons}＋${typeLabel(need.left)}`;
  return need.right.includes(null) ? `空手或${weapons}` : weapons;
}

/** 遊戲只看右手（暗器另要左手），不符就放不出來；回傳要換的武器，符合為 null。 */
export function weaponRequirement(skill: DamageSkillDef, character: CharacterV1, data: GameData): string | null {
  const need = skill.skillType == null ? undefined : SKILL_TYPE_WEAPONS[skill.skillType];
  if (!need) return null;
  const typeOf = (slot: "right" | "left") => {
    const equipped = character.equipment[slot];
    return equipped ? data.itemsById[equipped.itemId]?.typeName ?? "" : null;
  };
  if (need.right.includes(typeOf("right")) && (!need.left || typeOf("left") === need.left)) return null;
  const weapons = need.right.flatMap((type) => (type == null ? [] : [typeLabel(type)])).join("或");
  const hands = need.left ? `右手拿${weapons}、左手拿${typeLabel(need.left)}`
    : need.right.includes(null) ? `空手或右手拿${weapons}` : `右手拿${weapons}`;
  const typeName = SKILL_TYPE_LABELS[skill.skillType!] ?? String(skill.skillType);
  return `「${typeName}」要${hands}才能使用`;
}

/** 玩家學得到的招（有學習等級資料）；寵物、道具、怪物用的招沒有，不給玩家搜尋。 */
export function isPlayerSkill(skill: DamageSkillDef): boolean {
  return skill.levels.some((level) => level != null && level.learnLevel >= 0);
}

/** 主門派加上已選副門派的傷害技能；沒有門派的招（副門派進階、NPC 絕學）要匯入時學過才列。 */
export function skillsForCharacter(character: CharacterV1, skills: DamageSkillDef[]): DamageSkillDef[] {
  const clans = new Set<string>([...(SECT_SKILL_CLANS[character.sectId] ?? []), ...character.subSects]);
  return skills.filter((skill) => skill.clan == null
    ? (character.learnedSkills?.[skill.id] ?? 0) > 0
    : clans.has(skill.clan));
}

function skillGate(skill: DamageSkillDef, weapon: WeaponProfile): Gate {
  const support = FUNC_DMG_SUPPORT[skill.funcDmg];
  if (!support) return unsupported(`這類技能（func_dmg ${skill.funcDmg}）的傷害算法尚未實測`);
  return worst([
    { support: weapon.support, reasons: [] },
    { support, reasons: support === "presumed" ? ["這類招式的算法是由實戰紀錄推定，數字可能有誤差"] : [] },
  ]);
}

function computeSkill(
  skill: DamageSkillDef,
  level: number,
  weapon: WeaponProfile,
  attacker: Attacker,
  panel: PanelResult,
  monster: DamageMonster,
  wrongWeapon: string | null,
): SkillDamage {
  const maxLevel = skill.levels.length - 1;
  const params = skill.levels[level];
  const base = {
    skill, level, maxLevel, hits: 1, hitPct: 0, variants: [] as SkillVariant[],
    mp: params ? mpCost({ spendMp: params.mp, spendFlag: params.spendFlag }, panel.stats.mp.value ?? 0) : 0,
    interval: params?.interval ?? 0,
  };
  if (wrongWeapon) return { ...base, ...unsupported(wrongWeapon), wrongWeapon };
  if (weapon.support === "unsupported") return { ...base, ...unsupported("目前的武器無法試算") };
  if (panel.stats.atk.value == null || panel.stats.matk.value == null) {
    return { ...base, ...unsupported("面板內勁或物攻算不出來") };
  }
  // 先看能不能算，再看等級：尚未支援的招不管學不學得到都歸「尚未支援」。
  const gate = skillGate(skill, weapon);
  if (gate.support === "unsupported") return { ...base, ...gate };
  if (level < 1 || !params) {
    return { ...base, ...unsupported(level < 1 ? LEVEL_TOO_LOW : `缺少 Lv${level} 的技能資料`) };
  }
  if (params.p1 <= 0) return { ...base, ...unsupported("技能倍率是 0，資料可能不完整") };

  const s: SkillLike = { ...params, funcDmg: skill.funcDmg };
  const a: Attacker = { ...attacker, spent: hpCost(params, panel.stats.hp.value ?? 0) };
  const [lo, hi] = baseRange(a, s);
  const [atkLo, atkHi] = rollRange(a, false);
  const perHit = (mult: number): DamageRange => ({
    min: segments(a, monster, s, lo, mult, a.atk + atkLo)[0],
    max: segments(a, monster, s, hi, mult, a.atk + atkHi)[0],
  });
  const row = {
    ...base, ...gate, hitPct: hitChance(a, monster, s),
    hits: DMG_MULTI_KINDS.has(s.funcDmg) ? Math.max(1, params.p3) : 1,
  };
  if (s.funcDmg === DMG_CHANCE) {
    const chance = critChance(params.p4);
    return { ...row, variants: [
      { label: `觸發 ${params.p1 / 100} 倍`, chance, perHit: perHit(params.p1) },
      { label: `未觸發 ${params.p2 / 100} 倍`, chance: 100 - chance, perHit: perHit(params.p2) },
    ] };
  }
  const label = skill.funcDmg === 6 ? "無視防禦" : `${row.hits > 1 ? "每段 " : ""}${params.p1 / 100} 倍`;
  return { ...row, variants: [{ label, chance: null, perHit: perHit(params.p1) }] };
}

export function computeDamage(input: {
  character: CharacterV1;
  data: GameData;
  panel: PanelResult;
  monster: DamageMonster;
  skills: DamageSkillDef[];
  /** 玩家調整過的技能等級；沒調的用 defaultSkillLevel。 */
  skillLevels?: Record<number, number>;
  /** 玩家自己加的招；已經自動列出的會略過。 */
  pickedSkills?: number[];
}): DamageResult {
  const { character, data, panel, monster, skills, skillLevels = {}, pickedSkills = [] } = input;
  const weapon = resolveWeapon(character, data, panel);
  const k = monsterK(monster.level);
  const defense = weapon.rule?.defense === "magicDef" ? monster.magicDef : monster.extraDef;
  const caveats: string[] = [];
  if (weapon.rule && panel.stats[weapon.rule.attack].estimated) {
    caveats.push(`面板${statLabel(weapon.rule.attack)}是估計值`);
  }
  const attacker = attackerFor(character, panel, weapon);
  let normal: DamageRange | null = null;
  let critical: DamageRange | null = null;
  if (weapon.support !== "unsupported") {
    const [lo, hi] = baseRange(attacker, null);
    const swing = (mult: number): DamageRange => ({
      min: segments(attacker, monster, null, lo, mult)[0],
      max: segments(attacker, monster, null, hi, mult)[0],
    });
    normal = swing(100);
    critical = swing(200);
  }
  const speed = panel.stats.attack_speed.value ?? attackSpeedLevel(weapon.typeName, character.sectId, attacker.agi);
  const auto = skillsForCharacter(character, skills);
  const autoIds = new Set(auto.map((skill) => skill.id));
  const picked = new Set(pickedSkills.filter((id) => !autoIds.has(id)));
  const results = [...auto, ...skills.filter((skill) => picked.has(skill.id))].map((skill) => {
    const row = computeSkill(skill, skillLevels[skill.id] ?? defaultSkillLevel(skill, character), weapon, attacker, panel,
      monster, weaponRequirement(skill, character, data));
    return picked.has(skill.id) ? { ...row, picked: true } : row;
  });
  results.sort((a, b) => SUPPORT_RANK[a.support] - SUPPORT_RANK[b.support] || a.skill.id - b.skill.id);
  return {
    weapon, monster, k, defense, caveats, normal, critical, skills: results,
    normalCrit: critChance(attacker.crit), normalHit: hitChance(attacker, monster),
    normalInterval: Math.round(swingPeriodSeconds(speed) * 1000),
  };
}

const mid = (range: DamageRange) => (range.min + range.max) / 2;

/** 每次施放的期望總傷害（含段數與命中）；機率觸發類照 chance 加權。算不出來為 null。 */
export function expectedPerCast(skill: SkillDamage): number | null {
  if (skill.variants.length === 0) return null;
  const perHit = skill.variants.length > 1
    ? skill.variants.reduce((sum, v) => sum + (mid(v.perHit) * (v.chance ?? 0)) / 100, 0)
    : mid(skill.variants[0].perHit);
  return (perHit * skill.hits * skill.hitPct) / 100;
}

/** 普攻一下的期望傷害；normal = 照重擊率與命中率，critical = 每下都重擊（必中）。算不出來為 null。 */
export function expectedNormal(result: DamageResult, mode: NormalMode = "normal"): number | null {
  if (!result.normal || !result.critical) return null;
  if (mode === "critical") return mid(result.critical);
  const crit = result.normalCrit / 100;
  return crit * mid(result.critical) + ((1 - crit) * result.normalHit * mid(result.normal)) / 100;
}

/** 打中時的最差～最好（含段數）。 */
export function castRange(skill: SkillDamage): DamageRange | null {
  if (skill.variants.length === 0) return null;
  return {
    min: Math.min(...skill.variants.map((v) => v.perHit.min)) * skill.hits,
    max: Math.max(...skill.variants.map((v) => v.perHit.max)) * skill.hits,
  };
}

/**
 * 同一系列（落英繽紛 → 落英飛瓣 → 落英紛飛）只留學得到的最高階當主列；
 * 被已學進階取代的低階、目前還學不到的招，放進 lower。
 */
export function groupFamilies(skills: SkillDamage[]): { top: SkillDamage[]; lower: SkillDamage[] } {
  const superseded = new Set(
    skills.filter((s) => s.level >= 1 && s.skill.upgradesFrom != null).map((s) => s.skill.upgradesFrom!),
  );
  const isTop = (s: SkillDamage) => s.level >= 1 && !superseded.has(s.skill.id);
  return { top: skills.filter(isTop), lower: skills.filter((s) => !isTop(s)) };
}

export type NormalMode = "normal" | "critical";

/** 出手時間：技能照官方服實測的規則、普攻照攻速等級；玩家可以自己覆蓋普攻間隔、多加延遲。 */
export interface Timing {
  /** 普攻每下的間隔 ms；null = 照面板攻速換算。 */
  normalInterval: number | null;
  /** 每次出手額外多等的 ms（動作、網路延遲）。 */
  extraDelay: number;
}
export const DEFAULT_TIMING: Timing = { normalInterval: null, extraDelay: 0 };

/** 施放一次要花的秒數；資料沒有間隔時為 null，不能當 0（會變成無限快）。 */
export function castSeconds(skill: SkillDamage, timing: Timing): number | null {
  if (skill.interval <= 0) return null;
  return (Math.max(MIN_CAST_MS, skill.interval + CAST_OVERHEAD_MS) + Math.max(0, timing.extraDelay)) / 1000;
}

export function normalSeconds(result: DamageResult, timing: Timing): number | null {
  const ms = timing.normalInterval ?? result.normalInterval;
  return ms > 0 ? (ms + Math.max(0, timing.extraDelay)) / 1000 : null;
}

/** 一直連放這招的每秒期望輸出；算不出來為 null。 */
export function perSecond(skill: SkillDamage, timing: Timing): number | null {
  const expected = expectedPerCast(skill);
  const seconds = castSeconds(skill, timing);
  return expected == null || seconds == null ? null : expected / seconds;
}
/** 連段：key 為 "normal" 或技能 id，值為一輪裡的次數。 */
export type ComboCounts = Record<string, number>;

export interface ComboLine {
  key: string;
  count: number;
  /** 都打中時的最差～最好（普攻的最好是全重擊）。 */
  range: DamageRange;
  expected: number;
  mp: number;
  /** 這一列花的秒數；間隔未知為 null。 */
  seconds: number | null;
}

export interface ComboResult {
  lines: ComboLine[];
  total: DamageRange & { expected: number };
  mp: number;
  hp: number;
  /** 一輪打掉幾成，最多 1。 */
  progress: number;
  remaining: number;
  /** 打完要幾輪（期望值）；一輪期望是 0 時為 null。 */
  rounds: number | null;
  /** 一輪的秒數；有任何一招間隔未知就是 null。 */
  seconds: number | null;
  /** 每秒期望輸出、打完秒數、每秒真氣；seconds 是 null 時都是 null。 */
  perSecond: number | null;
  killSeconds: number | null;
  mpPerSecond: number | null;
}

/** 一輪連段的總傷害；只算得出數字的招會計入，尚未支援的略過。 */
export function computeCombo(
  result: DamageResult, counts: ComboCounts, normalMode: NormalMode, timing: Timing = DEFAULT_TIMING,
): ComboResult {
  const lines: ComboLine[] = [];
  for (const [key, count] of Object.entries(counts)) {
    if (!(count > 0)) continue;
    if (key === "normal") {
      const expected = expectedNormal(result, normalMode);
      if (expected == null || !result.normal || !result.critical) continue;
      const seconds = normalSeconds(result, timing);
      lines.push({ key, count, mp: 0, expected: expected * count,
        range: { min: result.normal.min * count, max: result.critical.max * count },
        seconds: seconds == null ? null : seconds * count });
      continue;
    }
    const skill = result.skills.find((s) => String(s.skill.id) === key);
    const expected = skill ? expectedPerCast(skill) : null;
    const range = skill ? castRange(skill) : null;
    if (!skill || expected == null || !range) continue;
    const seconds = castSeconds(skill, timing);
    lines.push({ key, count, mp: skill.mp * count, expected: expected * count,
      range: { min: range.min * count, max: range.max * count },
      seconds: seconds == null ? null : seconds * count });
  }
  const sum = (f: (line: ComboLine) => number) => lines.reduce((acc, line) => acc + f(line), 0);
  const expected = sum((l) => l.expected);
  const hp = result.monster.hp;
  const known = lines.length > 0 && lines.every((l) => l.seconds != null);
  const seconds = known ? sum((l) => l.seconds!) : null;
  const dps = seconds ? expected / seconds : null;
  return {
    lines,
    total: { min: sum((l) => l.range.min), max: sum((l) => l.range.max), expected },
    mp: sum((l) => l.mp),
    hp,
    progress: hp > 0 ? Math.min(1, expected / hp) : 0,
    remaining: Math.max(0, hp - expected),
    rounds: expected > 0 ? hp / expected : null,
    seconds,
    perSecond: dps,
    killSeconds: dps ? hp / dps : null,
    mpPerSecond: seconds ? sum((l) => l.mp) / seconds : null,
  };
}

export interface MarginalRow {
  key: AttributeKey;
  /** 再加 1 點要花的點數。 */
  nextCost: number;
  /** 一輪連段的期望傷害多幾點；連段是空的或算不出來為 null。 */
  combo: number | null;
  /** 每秒期望輸出多幾點（身法會縮短普攻間隔）；算不出秒數為 null。 */
  perSecond: number | null;
  /** 普攻（依 normalMode）每下的期望多幾點。 */
  normal: number | null;
}

/** 六圍各 +1 後重算面板、傷害與連段，跟原本相減。 */
export function computeMarginal(
  input: Parameters<typeof computeDamage>[0],
  counts: ComboCounts = {},
  normalMode: NormalMode = "normal",
  timing: Timing = DEFAULT_TIMING,
): MarginalRow[] {
  const before = computeDamage(input);
  const beforeCombo = computeCombo(before, counts, normalMode, timing);
  return ATTRIBUTE_KEYS.map((key) => {
    const character = {
      ...input.character,
      attributes: { ...input.character.attributes, [key]: input.character.attributes[key] + 1 },
    };
    let after: DamageResult | null = null;
    try {
      after = computeDamage({ ...input, character, panel: computePanel(character, input.data) });
    } catch {
      // 等級、六圍不合法時面板算不出來，這一列顯示「—」。
    }
    const beforeNormal = expectedNormal(before, normalMode);
    const afterNormal = after ? expectedNormal(after, normalMode) : null;
    const afterCombo = after && beforeCombo.lines.length > 0 ? computeCombo(after, counts, normalMode, timing) : null;
    return {
      key,
      nextCost: input.panel.points.nextCost[key],
      combo: afterCombo ? afterCombo.total.expected - beforeCombo.total.expected : null,
      perSecond: afterCombo?.perSecond == null || beforeCombo.perSecond == null
        ? null
        : afterCombo.perSecond - beforeCombo.perSecond,
      normal: beforeNormal == null || afterNormal == null ? null : afterNormal - beforeNormal,
    };
  });
}
