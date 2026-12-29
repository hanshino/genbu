/**
 * 排行頁用的戰鬥評分：某流派、某角色等級，在一個裝備池（座騎／背飾／左中右飾）的排名與說明資料。
 * 參考角色（參考裝備）每組 流派 × 等級 算一次約 0.1 秒，放在記憶體快取；裝備池評分每次請求現算。
 */
import { BUILDS, CATEGORY_DEFAULT_BUILD, type BuildDef } from "./builds";
import {
  COMBAT_LEVELS,
  DEFAULT_COMBAT_LEVEL,
  GEAR_SLOT_LABELS,
  LOW_IMPACT_GAIN,
  type CombatEntry,
  type CombatRanking,
  type CombatSlotKey,
  type PanelSummary,
} from "./ranking-shared";
import {
  evaluate,
  loadoutPanel,
  makeContext,
  referenceLoadout,
  referenceTarget,
  slotsFor,
  toGearItem,
  type GearItem,
  type Loadout,
  type ScoreContext,
} from "./reference";
import { getEquipment, getMonsterStats, getScoreSkills, getShadowClones } from "@/lib/queries/combat-score";
import { getItemRandsByIds, getTopUpOrnamentIds } from "@/lib/queries/items";
import { groupRandsByItemId } from "@/lib/scoring/pool";
import type { ScoreSkillDef, ShadowCloneDef } from "./builds";
import type { MonsterStats } from "./reference";

export * from "./ranking-shared";

export function resolveBuild(raw: unknown): BuildDef {
  return BUILDS.find((b) => b.id === raw) ?? BUILDS.find((b) => b.id === CATEGORY_DEFAULT_BUILD.str)!;
}

export function resolveLevel(raw: unknown): number {
  const n = Number(raw);
  return COMBAT_LEVELS.includes(n) ? n : DEFAULT_COMBAT_LEVEL;
}

interface Prepared {
  ctx: ScoreContext;
  candidates: Record<string, GearItem[]>;
  reference: Loadout;
  /** 每一格最好的那件比空著，每下傷害提升（佔參考傷害的比例）。 */
  slotBestGain: Record<string, number>;
  hitNeed: number;
  targetBand: { minLevel: number; maxLevel: number; baseDodge: number };
}

let shared: { skills: ScoreSkillDef[]; shadows: ShadowCloneDef[]; monsters: MonsterStats[] } | null = null;
const prepared = new Map<string, Prepared>();
const MAX_PREPARED = 80;

function prepare(build: BuildDef, level: number): Prepared {
  const key = `${build.id}:${level}`;
  const hit = prepared.get(key);
  if (hit) return hit;
  shared ??= { skills: getScoreSkills(), shadows: getShadowClones(), monsters: getMonsterStats() };
  const target = referenceTarget(shared.monsters, level);
  // 假設命中剛好夠：命中超過需求沒用，所以不給分；代表怪的閃躲只拿來算「需要多少命中」。
  const ctx = makeContext(build, level, target, shared.skills, { enoughHit: true, shadows: shared.shadows });
  const candidates: Record<string, GearItem[]> = {};
  for (const spec of slotsFor(build.weaponType)) {
    const items = getEquipment(spec.type, spec.slots, level);
    const rands = groupRandsByItemId(getItemRandsByIds(items.map((i) => i.id)));
    candidates[spec.key] = items.map((it) => toGearItem(it, rands.get(it.id) ?? [], spec.role));
  }
  // 建議配置是「還沒有裝備照這套買」：儲值活動飾品買不到，不列入。
  const topUp = getTopUpOrnamentIds();
  const buyable = Object.fromEntries(Object.entries(candidates).map(([k, items]) => [k, items.filter((i) => !topUp.has(i.id))]));
  const reference = referenceLoadout(ctx, buyable);
  const ref = evaluate(ctx, reference);
  const p1 = ctx.skills.find((s) => s.name === ref.skill)?.skill.funcHitP1 || 100;
  const band = targetBandOf(shared.monsters, level);
  const slotBestGain: Record<string, number> = {};
  for (const spec of slotsFor(build.weaponType)) {
    const without = { ...reference, [spec.key]: undefined };
    const empty = evaluate(ctx, without).damage;
    let best = empty;
    for (const item of buyable[spec.key] ?? []) best = Math.max(best, evaluate(ctx, { ...without, [spec.key]: item }).damage);
    slotBestGain[spec.key] = ref.damage > 0 ? (best - empty) / ref.damage : 0;
  }
  const out: Prepared = {
    ctx,
    candidates,
    reference,
    slotBestGain,
    hitNeed: Math.ceil((target.baseDodge * 100) / p1),
    targetBand: { ...band, baseDodge: target.baseDodge },
  };
  if (prepared.size >= MAX_PREPARED) prepared.delete(prepared.keys().next().value!);
  prepared.set(key, out);
  return out;
}

/** referenceTarget 實際用到的等級段（那段沒怪會往下找）。 */
function targetBandOf(monsters: readonly MonsterStats[], level: number): { minLevel: number; maxLevel: number } {
  for (let hi = level; hi > 0; hi -= 10) {
    if (monsters.some((m) => m.level <= hi && m.level > hi - 10)) return { minLevel: hi - 9, maxLevel: hi };
  }
  return { minLevel: 1, maxLevel: level };
}

function summary(ctx: ScoreContext, loadout: Loadout): PanelSummary {
  const { panel } = loadoutPanel(ctx, loadout);
  return { atk: panel.atk, matk: panel.matk, hit: panel.hit, crit: panel.crit, hpMax: panel.hpMax, attrs: panel.attrs };
}

export function computeCombatRanking(build: BuildDef, level: number, slotKey: CombatSlotKey): CombatRanking {
  const { ctx, candidates, reference, slotBestGain, hitNeed, targetBand } = prepare(build, level);
  const ref = evaluate(ctx, reference);
  const without = { ...reference, [slotKey]: undefined };
  const empty = evaluate(ctx, without);
  const entries = (candidates[slotKey] ?? [])
    .map((item): CombatEntry => {
      const loadout = { ...without, [slotKey]: item };
      const e = evaluate(ctx, loadout);
      return {
        id: item.id,
        name: item.name,
        level: item.level,
        gain: ref.damage > 0 ? (e.damage - empty.damage) / ref.damage : 0,
        damage: e.damage,
        skill: e.skill,
        panel: summary(ctx, loadout),
        stats: item.stats,
      };
    })
    .sort((x, y) => y.gain - x.gain || y.level - x.level || x.id - y.id);
  const { target } = ctx;
  return {
    buildId: build.id,
    level,
    slotKey,
    target: {
      minLevel: targetBand.minLevel,
      maxLevel: targetBand.maxLevel,
      extraDef: target.extraDef,
      magicDef: target.magicDef,
      baseDodge: targetBand.baseDodge,
    },
    reference: {
      skill: ref.skill,
      shadow: ctx.shadow ? `${ctx.shadow.name} Lv${ctx.shadow.level}` : null,
      alloc: ctx.alloc,
      damage: ref.damage,
      panel: summary(ctx, reference),
      hitNeed,
      gear: slotsFor(build.weaponType).flatMap((s) => {
        const item = reference[s.key];
        if (!item) return [];
        const lowImpact = (slotBestGain[s.key] ?? 0) < LOW_IMPACT_GAIN;
        return [{ slot: s.key, label: GEAR_SLOT_LABELS[s.key] ?? s.key, id: item.id, name: item.name, level: item.level, lowImpact }];
      }),
    },
    referenceItemId: reference[slotKey]?.id ?? null,
    empty: { damage: empty.damage, panel: summary(ctx, without) },
    entries,
  };
}
