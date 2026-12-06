import {
  DOWN_TICKS,
  DROP_TOTAL,
  EXP_LEVEL_GAP,
  IDLE_DEFAULT_RESTOCK,
  IDLE_RESTOCK_MAX,
  POST_CAST_TICKS,
  POTION_THRESHOLD_PCT,
  REGEN_PCT,
  REGEN_TICKS,
  REVIVE_PCT,
  SEARCH_TICKS,
} from "@/configs/idle";
import { CRIT, hitChance, MISS, playerHit, type SkillLike } from "@/lib/combat/damage";
import { mobHit } from "@/lib/combat/monster";
import { computeHitRequirement } from "@/lib/calc/hit-requirement";
import { levelPoints } from "@/lib/stat-sim";
import { buildCombatant, type Combatant } from "./character";
import { SeededRng } from "./rng";
import { activeSkill, monsterTarget, type ActiveSkill } from "./skills";
import type {
  AdvanceOptions,
  AdvanceResult,
  IdleData,
  IdleEvent,
  IdleMonster,
  IdlePhase,
  IdleState,
  IdleSummary,
  PendingHit,
} from "./types";

/**
 * 放置引擎：純函式、確定性、不碰 DB / DOM / Date.now；亂數全部來自 state.seed。
 *
 * 時間以 tick 計，並且「按階段邊界跳」而不是逐 tick：每一步消耗 min(剩餘 ticks, 到下一個邊界的 ticks)，
 * 邊界 = 找怪結束、施放中的下一個命中、施放結束、施放後間隔結束。階段與其剩餘 ticks 都存在 state.phase，
 * 所以 advance(s, a + b) 等於 advance(advance(s, a), b)：是否處理邊界只取決於 (state, 剩餘 ticks)，
 * 切在哪裡不影響結果。events 與快轉共用同一個迴圈，collectEvents 只決定要不要把事件放進陣列。
 *
 * 多段命中：每次施放只呼叫一次 playerHit（一次命中判定，與 tthol-combat 相同）。它回傳的 segments 數
 * 就是這招的段數（DB 查證：func_dmg 3/4/6/7/8/10/12-19/48/50/51 的時間軸命中事件數 = 段數 = hit_count），
 * 所以第 i 段落在時間軸第 i 個命中 tick，不會對每個命中事件再叫一次 playerHit（那樣段數會重複計）。
 * miss 時整次施放只有一個 miss，落在第一個命中 tick。時間軸命中數比段數少時，多的段數疊在最後一個命中 tick。
 * extra_hit_pct（機率多一擊的時間軸）v1 忽略，一律用 hit_count 那條。
 * 怪物在施放中途死亡不中斷施放，之後的命中是 overkill：不發事件、不計入統計。
 */

/** 升到下一級所需經驗。規格預設：char_levels.exp 是從 L 升到 L+1 所需（Lv1 = 29）；要改成累計值只改這裡。 */
export function expToNext(level: number, data: IdleData): number {
  return data.levelExp[level] ?? Number.POSITIVE_INFINITY;
}

/** 擊殺經驗：比怪高超過 EXP_LEVEL_GAP 級只拿 1。 */
export function killExp(level: number, monster: Pick<IdleMonster, "level" | "dropExp">): number {
  return level - monster.level > EXP_LEVEL_GAP ? 1 : monster.dropExp;
}

/**
 * 擊倒後擲一次掉寶（與 tthol-emulator RollLoot 相同）：在 max(權重總和, DROP_TOTAL) 裡抽，
 * 落在某一列就掉那件，落在剩下的部分就沒掉。沒有掉寶表的怪不消耗亂數。
 */
export function rollLoot(drops: IdleMonster["drops"], rng: SeededRng): number | null {
  let total = 0;
  for (const d of drops) total += d.weight;
  if (total <= 0) return null;
  let x = rng.randrange(Math.max(total, DROP_TOTAL));
  for (const d of drops) {
    if (x < d.weight) return d.itemId;
    x -= d.weight;
  }
  return null;
}

/**
 * 這個存檔的自動補貨：哪種藥、保持幾瓶、一瓶多少錢。沒設定用 IDLE_DEFAULT_RESTOCK；
 * 藥鋪不賣那種藥（舊測試資料沒有 shopPotions）或 keep 0 = 不補貨（null）。
 */
export function restockTarget(
  state: Pick<IdleState, "restock">,
  data: Pick<IdleData, "shopPotions">,
): { itemId: number; keep: number; price: number } | null {
  const { itemId, keep } = state.restock ?? IDLE_DEFAULT_RESTOCK;
  const item = data.shopPotions?.find((p) => p.itemId === itemId);
  if (!item || !(keep > 0) || !(item.price > 0)) return null;
  return { itemId, keep: Math.min(keep, IDLE_RESTOCK_MAX), price: item.price };
}

/** 存檔的體力 → 0..上限 的整數；沒記或不合法 = 滿的。 */
export function clampHp(hp: number | undefined, hpMax: number): number {
  return typeof hp === "number" && Number.isFinite(hp) ? Math.max(0, Math.min(hpMax, Math.floor(hp))) : hpMax;
}

/** 玩家配點或換技能後呼叫：命中不足的暫停解除，重新找怪。其他階段不動。 */
export function resumeIfBlocked(state: IdleState): IdleState {
  if (state.phase.kind !== "blocked") return state;
  return { ...state, phase: { kind: "searching", remaining: SEARCH_TICKS } };
}

function cloneState(state: IdleState): IdleState {
  return {
    ...state,
    attributes: { ...state.attributes },
    phase: { ...state.phase } as IdlePhase,
    stats: { ...state.stats },
    ...(state.bag ? { bag: { ...state.bag } } : {}),
  };
}

interface Context {
  combatant: Combatant;
  skill: ActiveSkill | null;
}

function buildContext(state: IdleState, data: IdleData): Context {
  const combatant = buildCombatant(state, data);
  return { combatant, skill: activeSkill(data, state.level, combatant, state.skillId) };
}

/** 依出現權重（monster_spawns 每列一份）抽一隻怪。 */
function pickMonster(data: IdleData, rng: SeededRng): IdleMonster {
  let total = 0;
  for (const spawn of data.spawns) total += spawn.weight;
  let roll = rng.randrange(total);
  for (const spawn of data.spawns) {
    if (roll < spawn.weight) return data.monsters[spawn.monsterId];
    roll -= spawn.weight;
  }
  return data.monsters[data.spawns[data.spawns.length - 1].monsterId];
}

export function advance(
  state: IdleState,
  ticks: number,
  data: IdleData,
  opts: AdvanceOptions = {},
): AdvanceResult {
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw new RangeError("ticks 必須是大於等於 0 的整數");
  if (data.spawns.length === 0) throw new RangeError("這張地圖沒有怪物");
  const s = cloneState(state);
  const events: IdleEvent[] | null = opts.collectEvents ? [] : null;
  const rng = new SeededRng(s.seed);
  const before = { ...s.stats };
  const levelBefore = s.level;
  const pointsBefore = s.unspentPoints;
  const loot: Record<string, number> = {};
  let ctx = buildContext(s, data);
  s.skillLevel = ctx.skill ? ctx.skill.level : 0;
  // 體力沒記（舊存檔）= 滿的；換掉加體力的裝備後可能超過上限，一律截到上限。
  let hp = clampHp(s.hp, ctx.combatant.hpMax);
  s.regenIn ??= REGEN_TICKS;
  let potions = 0;
  const drunk: Record<string, number> = {};
  const shop = restockTarget(s, data);
  let t = 0;
  let left = ticks;

  const startSearch = () => {
    s.phase = { kind: "searching", remaining: SEARCH_TICKS };
    if (events) events.push({ t, type: "search-start" });
  };

  const startCast = (monster: IdleMonster, hp: number) => {
    const target = monsterTarget(monster);
    const { attacker } = ctx.combatant;
    const skill: SkillLike | null = ctx.skill ? ctx.skill.data : null;
    if (hitChance(attacker, target, skill) === 0) {
      const p1 = skill?.funcHitP1 || 100;
      const required = computeHitRequirement(target.baseDodge, p1, p1).maxRequired;
      s.phase = { kind: "blocked", monsterId: monster.id, required };
      if (events) events.push({ t, type: "hit-too-low", required, current: attacker.hit });
      return;
    }
    const segments = playerHit(attacker, target, skill, rng);
    const { normalAttack } = ctx.combatant;
    const hitTicks = ctx.skill ? ctx.skill.data.hitTicks : [normalAttack.hitTick];
    const castTicks = ctx.skill ? ctx.skill.data.castTicks : normalAttack.castTicks;
    const at = (i: number) => Math.min(castTicks, hitTicks[Math.min(i, hitTicks.length - 1)]);
    const pending: PendingHit[] =
      segments[0][0] === MISS
        ? [{ at: at(0), kind: "miss", damage: 0 }]
        : segments.map(([kind, damage], i): PendingHit => ({ at: at(i), kind: kind === CRIT ? "crit" : "hit", damage }));
    const skillId = ctx.skill ? ctx.skill.skillId : null;
    s.phase = { kind: "casting", monsterId: monster.id, hp, skillId, elapsed: 0, castTicks, pending, next: 0 };
    if (events) events.push({ t, type: "cast", skillId, castTicks });
  };

  const gainExp = (amount: number) => {
    s.exp += amount;
    let leveled = false;
    for (;;) {
      const need = expToNext(s.level, data);
      if (!(s.exp >= need)) break;
      s.exp -= need;
      s.level += 1;
      const points = levelPoints(s.level) - levelPoints(s.level - 1);
      s.unspentPoints += points;
      leveled = true;
      if (events) events.push({ t, type: "level-up", level: s.level, points });
    }
    if (leveled) {
      ctx = buildContext(s, data);
      s.skillLevel = ctx.skill ? ctx.skill.level : 0;
      hp = Math.min(hp, ctx.combatant.hpMax);
    }
  };

  const kill = (monster: IdleMonster) => {
    const exp = killExp(s.level, monster);
    const money = rng.randint(monster.dropMoneyMin, Math.max(monster.dropMoneyMin, monster.dropMoneyMax));
    s.stats.kills += 1;
    s.stats.exp += exp;
    s.stats.money += money;
    s.money += money;
    if (events) events.push({ t, type: "kill", monsterId: monster.id, exp, money });
    const itemId = rollLoot(monster.drops, rng);
    if (itemId != null) {
      const key = String(itemId);
      // cloneState 已經複製過 bag，這裡可以直接改。
      s.bag ??= {};
      s.bag[key] = (s.bag[key] ?? 0) + 1;
      s.stats.drops = (s.stats.drops ?? 0) + 1;
      loot[key] = (loot[key] ?? 0) + 1;
      if (events) events.push({ t, type: "loot", itemId });
    }
    gainExp(exp);
    restock();
  };

  // 被怪打一下：扣體力，低於門檻自動喝一瓶藥；歸零就倒地（這隻怪的戰鬥結束）。
  const struck = (monster: IdleMonster) => {
    const attack = monster.attack!;
    s.foeSwing = attack.swingTicks;
    const out = mobHit(attack, ctx.combatant.defender, rng);
    if (out.kind === "miss") {
      if (events) events.push({ t, type: "dodged" });
      return;
    }
    hp = Math.max(0, hp - out.damage);
    if (events) events.push({ t, type: "struck", damage: out.damage, kind: out.kind, hp });
    if (hp === 0) {
      s.stats.deaths = (s.stats.deaths ?? 0) + 1;
      s.phase = { kind: "down", monsterId: monster.id, remaining: DOWN_TICKS };
      delete s.foeSwing;
      if (events) events.push({ t, type: "down", monsterId: monster.id });
      return;
    }
    if (hp * 100 < ctx.combatant.hpMax * POTION_THRESHOLD_PCT) drinkPotion();
  };

  // 背包裡回得最多的那種藥喝一瓶（同樣多取 id 小的）。
  const drinkPotion = () => {
    let best: { key: string; heal: number } | null = null;
    for (const [id, heal] of Object.entries(data.potions ?? {})) {
      if ((s.bag?.[id] ?? 0) <= 0) continue;
      if (!best || heal > best.heal || (heal === best.heal && Number(id) < Number(best.key))) best = { key: id, heal };
    }
    if (!best) return;
    const remain = s.bag![best.key] - 1;
    if (remain > 0) s.bag![best.key] = remain;
    else delete s.bag![best.key];
    const healed = Math.min(best.heal, ctx.combatant.hpMax - hp);
    hp += healed;
    s.stats.potions = (s.stats.potions ?? 0) + 1;
    potions += 1;
    drunk[best.key] = (drunk[best.key] ?? 0) + 1;
    restock();
    if (events) events.push({ t, type: "potion", itemId: Number(best.key), heal: healed, hp, left: s.bag?.[best.key] ?? 0 });
  };

  // 藥鋪自動補貨：設定的那種藥少於 keep 瓶就用金錢補，錢不夠就買得起幾瓶算幾瓶。
  // 只在金錢或藥量變動時呼叫（開頭、擊倒、喝藥），結果只取決於當下狀態，所以切開 advance 不影響結果。
  const restock = () => {
    if (!shop) return;
    const key = String(shop.itemId);
    const have = s.bag?.[key] ?? 0;
    const n = Math.min(shop.keep - have, Math.floor(s.money / shop.price));
    if (n <= 0) return;
    const cost = n * shop.price;
    s.money -= cost;
    s.bag ??= {};
    s.bag[key] = have + n;
    s.stats.bought = (s.stats.bought ?? 0) + n;
    s.stats.spent = (s.stats.spent ?? 0) + cost;
  };
  restock();

  /** 目前這個階段走到下一個邊界還要幾 ticks；命中不足沒有邊界。 */
  const toBoundary = (phase: IdlePhase): number => {
    switch (phase.kind) {
      case "blocked":
        return Number.POSITIVE_INFINITY;
      case "casting":
        return (phase.next < phase.pending.length ? phase.pending[phase.next].at : phase.castTicks) - phase.elapsed;
      default:
        return phase.remaining;
    }
  };

  /** 正在打、還活著、會反擊的怪；其他時候 null（不會被打）。 */
  const foe = (phase: IdlePhase): IdleMonster | null => {
    if ((phase.kind !== "casting" && phase.kind !== "post-cast") || phase.hp <= 0) return null;
    const monster = data.monsters[phase.monsterId];
    return monster?.attack ? monster : null;
  };

  while (left > 0) {
    const phase = s.phase;
    const enemy = foe(phase);
    if (enemy && s.foeSwing == null) s.foeSwing = enemy.attack!.swingTicks;
    if (!enemy) delete s.foeSwing;
    const toPhase = toBoundary(phase);
    // 自然回復：倒地中與命中不足（站著不動、不會有事）時不數。
    const regenOn = phase.kind !== "down" && phase.kind !== "blocked";
    const toRegen = regenOn ? s.regenIn! : Number.POSITIVE_INFINITY;
    const toFoe = enemy ? s.foeSwing! : Number.POSITIVE_INFINITY;
    const step = Math.min(left, toPhase, toRegen, toFoe);
    t += step;
    left -= step;
    if (phase.kind === "casting") phase.elapsed += step;
    else if (phase.kind !== "blocked") phase.remaining -= step;
    if (regenOn) s.regenIn! -= step;
    if (enemy) s.foeSwing! -= step;

    // 同一個 tick 有好幾件事時依序：回血 → 怪出手 → 階段。剩下的 ticks 不夠走到任何一件就結束。
    if (regenOn && s.regenIn === 0) {
      s.regenIn = REGEN_TICKS;
      hp = Math.min(ctx.combatant.hpMax, hp + Math.max(1, Math.floor((ctx.combatant.hpMax * REGEN_PCT) / 100)));
    }
    if (enemy && s.foeSwing === 0) {
      struck(enemy);
      if (s.phase.kind === "down") continue;
    }
    if (step !== toPhase) continue;

    if (phase.kind === "down") {
      hp = Math.max(1, Math.floor((ctx.combatant.hpMax * REVIVE_PCT) / 100));
      s.regenIn = REGEN_TICKS;
      if (events) events.push({ t, type: "revive", hp });
      startSearch();
    } else if (phase.kind === "searching") {
      const monster = pickMonster(data, rng);
      if (events) events.push({ t, type: "encounter", monsterId: monster.id });
      startCast(monster, monster.hp);
    } else if (phase.kind === "post-cast") {
      startCast(data.monsters[phase.monsterId], phase.hp);
    } else if (phase.kind === "casting") {
      if (phase.next < phase.pending.length) {
        const hit = phase.pending[phase.next];
        phase.next += 1;
        if (phase.hp <= 0) continue; // overkill
        const monster = data.monsters[phase.monsterId];
        if (hit.kind === "miss") {
          s.stats.misses += 1;
          if (events) events.push({ t, type: "miss" });
          continue;
        }
        s.stats.hits += 1;
        s.stats.damage += Math.min(hit.damage, phase.hp);
        phase.hp = Math.max(0, phase.hp - hit.damage);
        if (events) events.push({ t, type: "hit", damage: hit.damage, kind: hit.kind });
        if (phase.hp === 0) kill(monster);
      } else if (phase.hp <= 0) {
        startSearch();
      } else {
        // 技能施放後休息 POST_CAST_TICKS；普攻的週期已經是兩次揮擊的間隔，接著直接揮下一次。
        const rest = phase.skillId == null ? 0 : POST_CAST_TICKS;
        s.phase = { kind: "post-cast", monsterId: phase.monsterId, hp: phase.hp, remaining: rest };
      }
    }
  }
  if (!foe(s.phase)) delete s.foeSwing;

  s.seed = rng.state;
  s.hp = hp;
  const summary: IdleSummary = {
    ticks,
    kills: s.stats.kills - before.kills,
    exp: s.stats.exp - before.exp,
    money: s.stats.money - before.money,
    hits: s.stats.hits - before.hits,
    misses: s.stats.misses - before.misses,
    damage: s.stats.damage - before.damage,
    levelBefore,
    levelAfter: s.level,
    levelUps: s.level - levelBefore,
    pointsGained: s.unspentPoints - pointsBefore,
    blocked: s.phase.kind === "blocked",
    loot,
    deaths: (s.stats.deaths ?? 0) - (before.deaths ?? 0),
    potions,
    drunk,
    bought: (s.stats.bought ?? 0) - (before.bought ?? 0),
    spent: (s.stats.spent ?? 0) - (before.spent ?? 0),
  };
  return { state: s, events: events ?? [], summary };
}
