import { getDb } from "@/lib/db";
import { MAX_MONSTER_LEVEL } from "@/lib/constants/monster-level";

interface Condition {
  op: number;
  negated: number;
  a0: number | null;
  a1: number | null;
}

interface Trigger {
  anyOf: boolean;
  conditions: Condition[];
  /** 第一個傳送動作的目的地。 */
  destination: number | null;
}

const COND_LEVEL = 4;
const COND_ALWAYS = 26;
const COND_NEVER = 84;
/** 動作：傳送到指定地圖。 */
const WARP_ACTIONS = new Set([3, 98]);

function compareLevel(level: number, comparator: number, target: number): boolean {
  switch (comparator) {
    case 0:
      return level === target;
    case 1:
      return level < target;
    case 2:
      return level > target;
    case 3:
      return level <= target;
    case 4:
      return level >= target;
    default:
      return false;
  }
}

// 只有等級條件真的去算；其他條件（穿戴、任務、道具…）一律當作沒達成。
function holds(c: Condition, level: number): boolean {
  if (c.op === COND_NEVER) return false;
  let ok = c.op === COND_ALWAYS;
  if (c.op === COND_LEVEL) ok = compareLevel(level, c.a0 ?? 0, c.a1 ?? 0);
  return ok !== Boolean(c.negated);
}

/** 同一事件由上往下比對，第一個成立的觸發就是結果。 */
function warpDestination(triggers: Iterable<Trigger>, level: number): number | null {
  for (const t of triggers) {
    const passed =
      t.conditions.length === 0 ||
      (t.anyOf
        ? t.conditions.some((c) => holds(c, level))
        : t.conditions.every((c) => holds(c, level)));
    if (passed) return t.destination;
  }
  return null;
}

let cache: Map<number, number> | null = null;

/**
 * 地圖 id → 從城鎮一路走進去所需的最低等級。
 * 傳送點的等級限制寫在 map_event_ops；走不到的地圖不在結果裡。
 * DB 唯讀，整個 process 只算一次。
 */
export function getStageEntryLevels(): Map<number, number> {
  if (cache) return cache;
  const db = getDb();

  const events = new Map<string, Map<number, Map<number, Trigger>>>();
  const ops = db
    .prepare(
      `SELECT stage_id AS stageId, event_tag AS tag, event_id AS eventId, trigger_idx AS triggerIdx,
              mode, kind, op, COALESCE(negated, 0) AS negated, a0, a1
       FROM map_event_ops WHERE stage_kind = 'stage'
       ORDER BY stage_id, event_tag, event_id, trigger_idx, seq`,
    )
    .all() as Array<
    Condition & {
      stageId: number;
      tag: number;
      eventId: number;
      triggerIdx: number;
      mode: number | null;
      kind: string;
    }
  >;
  for (const o of ops) {
    const key = `${o.stageId}:${o.tag}`;
    let byEvent = events.get(key);
    if (!byEvent) events.set(key, (byEvent = new Map()));
    let triggers = byEvent.get(o.eventId);
    if (!triggers) byEvent.set(o.eventId, (triggers = new Map()));
    let trigger = triggers.get(o.triggerIdx);
    if (!trigger) {
      trigger = { anyOf: o.mode === 1, conditions: [], destination: null };
      triggers.set(o.triggerIdx, trigger);
    }
    if (o.kind === "C") trigger.conditions.push(o);
    else if (trigger.destination === null && WARP_ACTIONS.has(o.op)) trigger.destination = o.a0;
  }

  const warps = db
    .prepare(
      `SELECT DISTINCT src_stage_id AS src, dst_stage_id AS dst, event_tag AS tag
       FROM map_warps WHERE src_kind = 'stage' AND warp_kind = 'map_event'`,
    )
    .all() as Array<{ src: number; dst: number; tag: number }>;
  const towns = db
    .prepare(`SELECT id FROM stages WHERE kind = 'stage' AND flag LIKE '%STAGE_FLAG_SAFE%'`)
    .all() as Array<{ id: number }>;

  const result = new Map<number, number>();
  for (let level = 1; level <= MAX_MONSTER_LEVEL; level++) {
    const adjacency = new Map<number, number[]>();
    for (const w of warps) {
      const open = [...(events.get(`${w.src}:${w.tag}`)?.values() ?? [])].some(
        (triggers) => warpDestination(triggers.values(), level) === w.dst,
      );
      if (!open) continue;
      const list = adjacency.get(w.src);
      if (list) list.push(w.dst);
      else adjacency.set(w.src, [w.dst]);
    }
    const seen = new Set(towns.map((t) => t.id));
    const stack = [...seen];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (!result.has(cur)) result.set(cur, level);
      for (const next of adjacency.get(cur) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
  }
  cache = result;
  return result;
}
