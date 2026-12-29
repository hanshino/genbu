import { SECTS } from "@/configs/stat-sim";
import { getDb } from "@/lib/db";
import { GM_STAGE_IDS } from "@/lib/queries/dialogue-rewards";
import { isPlaceholderStageName } from "@/lib/placeholder-data";
import type { SectId } from "@/lib/types/stat-sim";

/** 跟 NPC 對話後的傳送路線。 */
export interface NpcWarp {
  /** 站在這張地圖上、負責傳送的 NPC（對話開頭可能有兩位輪流說話）。 */
  npcs: { name: string }[];
  srcId: number;
  dstId: number;
  dstName: string;
  /** 進的是副本。 */
  instance: boolean;
  /** 對話裡查得到的條件與花費；空陣列是沒查到條件。 */
  conditions: string[];
  /** 同一條路線還有別的走法（條件不同）。 */
  otherWays: boolean;
}

interface Op {
  msgId: number;
  idx: number;
  mode: number;
  kind: "C" | "A";
  op: number;
  negated: number;
  a0: number | null;
  a1: number | null;
}

interface Trigger {
  mode: number;
  conditions: Op[];
  actions: Op[];
}

const WARP_OPS = [3, 98, 64];
const INSTANCE_OP = 64;
const PAY_OP = 30;
/** 往回找幾層對話。 */
const MAX_DEPTH = 12;
const UNKNOWN = "其他條件";

/** 比較子：0 =、1 <、2 >、3 ≤、4 ≥。回傳「至少要多少」；不是下限就 null。 */
function lowerBound(c: Op): number | null {
  const value = c.a1 ?? 0;
  const cmp = c.negated ? { 1: 4, 3: 2 }[c.a0 ?? 0] : c.a0;
  return cmp === 4 ? value : cmp === 2 ? value + 1 : null;
}

/** 只講看得懂的條件，其他一律寫「其他條件」。 */
function conditionText(
  c: Op,
  names: { item: (id: number) => string; mission: (id: number) => string | null },
): string {
  const { op, a0, a1 } = c;
  if (op === 4) {
    const min = lowerBound(c);
    if (min !== null) return `Lv ${min} 以上`;
    if (!c.negated && a0 === 3) return `Lv ${a1} 以下`;
    if (!c.negated && a0 === 1) return `Lv ${(a1 ?? 0) - 1} 以下`;
  }
  if (op === 2 && a0 === 0 && a1 != null && SECTS[a1 as SectId])
    return `${c.negated ? "非" : ""}${SECTS[a1 as SectId].name}門派`;
  if (op === 26) {
    const min = lowerBound(c);
    if (min !== null) return `身上有 ${min.toLocaleString()} 銀兩`;
  }
  if (op === 31 && !c.negated && a0 != null) return `持有${names.item(a0)} ×${a1 ?? 1}`;
  if (op === 68 && !c.negated && a0 != null) return `${names.item(a0)}生效中`;
  const mission = (op === 27 || op === 28) && a0 != null ? names.mission(a0) : null;
  if (mission) {
    if (op === 28 && a1 === 15) return `${c.negated ? "還沒完成" : "完成"}任務「${mission}」`;
    if (op === 27 && !c.negated) return `任務「${mission}」進行中`;
    return `看任務「${mission}」的進度`;
  }
  return UNKNOWN;
}

/** 去掉重複：等級下限取最高的，同一個任務寫了「進行中」就不再寫「還沒完成」或「看進度」，看不懂的放最後一次。 */
export function tidyConditions(texts: string[]): string[] {
  const minLevel = Math.max(...texts.map((t) => Number(/^Lv (\d+) 以上$/.exec(t)?.[1] ?? 0)));
  const kept = [...new Set(texts)].filter((t) => {
    if (t === UNKNOWN) return false;
    const level = /^Lv (\d+) 以上$/.exec(t);
    if (level) return Number(level[1]) === minLevel;
    const progress = /^看任務(「.+」)的進度$/.exec(t);
    if (progress) return !texts.some((o) => o !== t && o.includes(`任務${progress[1]}`));
    const unfinished = /^還沒完成(任務「.+」)$/.exec(t);
    return !unfinished || !texts.includes(`${unfinished[1]}進行中`);
  });
  return texts.includes(UNKNOWN) ? [...kept, UNKNOWN] : kept;
}

let cache: Map<number, NpcWarp[]> | null = null;

/**
 * 每張地圖上「跟 NPC 對話才能傳送」的路線，key 是地圖 id。
 *
 * 客戶端的對話沒有記 NPC 站在哪，只能從說話者的名字找擺放位置。同名 NPC 站在好幾張地圖時，
 * 只有其中一張正好是那份對話檔的地圖才採用；其餘說不準的不列（map_warps.src_stage_id 的推測來源不採用）。
 */
function build(): Map<number, NpcWarp[]> {
  const db = getDb();
  const messages = new Map(
    (
      db
        .prepare(
          `SELECT m.msg_id AS id, m.file_no AS fileNo, NULLIF(ns.name, '') AS speaker, m.is_gm AS isGm
           FROM messages m LEFT JOIN npc_strings ns ON ns.id = m.name_id`,
        )
        .all() as { id: number; fileNo: number; speaker: string | null; isGm: number }[]
    ).map((m) => [m.id, m]),
  );
  const parents = new Map<number, { from: number; idx: number | null }[]>();
  for (const e of db
    .prepare(`SELECT from_msg AS "from", to_msg AS "to", trigger_idx AS idx FROM dialogue_edges WHERE from_msg <> to_msg`)
    .all() as { from: number; to: number; idx: number | null }[]) {
    const list = parents.get(e.to);
    if (list) list.push(e);
    else parents.set(e.to, [e]);
  }
  const triggers = new Map<string, Trigger>();
  for (const o of db
    .prepare(
      `SELECT msg_id AS msgId, trigger_idx AS idx, mode, kind, op, COALESCE(negated, 0) AS negated, a0, a1
       FROM trigger_ops ORDER BY id`,
    )
    .iterate() as Iterable<Op>) {
    const key = `${o.msgId}:${o.idx}`;
    let t = triggers.get(key);
    if (!t) triggers.set(key, (t = { mode: o.mode, conditions: [], actions: [] }));
    (o.kind === "C" ? t.conditions : t.actions).push(o);
  }
  const placed = new Map<string, Set<number>>();
  for (const p of db
    .prepare(
      `SELECT DISTINCT n.name, p.stage_id AS stageId FROM map_placements p JOIN npc n ON n.id = p.npc_id
       WHERE p.category = 'npc' AND p.in_bounds = 1 AND n.is_npc = 1 AND n.is_monster = 0`,
    )
    .all() as { name: string; stageId: number }[]) {
    const set = placed.get(p.name);
    if (set) set.add(p.stageId);
    else placed.set(p.name, new Set([p.stageId]));
  }
  const nameMap = (table: "items" | "missions" | "stages") =>
    new Map((db.prepare(`SELECT id, name FROM ${table}`).all() as { id: number; name: string | null }[]).map((r) => [r.id, r.name]));
  const [items, missions, stages] = [nameMap("items"), nameMap("missions"), nameMap("stages")];
  const names = {
    item: (id: number) => items.get(id) ?? `道具 #${id}`,
    mission: (id: number) => missions.get(id) || null,
  };
  const hidden = new Set(GM_STAGE_IDS.split(",").map(Number));
  const usable = (id: number) => {
    const name = stages.get(id);
    return !hidden.has(id) && !!name && !isPlaceholderStageName(name);
  };

  /** 走這個觸發要滿足的條件；前面的觸發若只擋等級（不滿 N 級就拒絕），沒被擋下就等於有等級下限。 */
  const requirements = (msgId: number, idx: number): string[] => {
    const out: string[] = [];
    for (let i = 0; i < idx; i++) {
      const only = triggers.get(`${msgId}:${i}`)?.conditions;
      if (only?.length !== 1 || only[0].op !== 4) continue;
      const min = lowerBound({ ...only[0], negated: only[0].negated ? 0 : 1 });
      if (min !== null) out.push(`Lv ${min} 以上`);
    }
    const t = triggers.get(`${msgId}:${idx}`);
    if (t) {
      const texts = [...new Set(t.conditions.map((c) => conditionText(c, names)))];
      if (t.mode === 1 && texts.length > 1) out.push(texts.join("或"));
      else out.push(...texts);
    }
    return out;
  };

  /** 從傳送那句往回走到最近的開頭：沿路的條件與最近的說話者。 */
  const trace = (msgId: number): { speakers: string[]; steps: { msgId: number; idx: number }[] } => {
    let level: { id: number; steps: { msgId: number; idx: number }[] }[] = [{ id: msgId, steps: [] }];
    const seen = new Set([msgId]);
    let speakers: string[] = [];
    for (let depth = 0; ; depth++) {
      if (speakers.length === 0)
        speakers = [...new Set(level.flatMap((n) => messages.get(n.id)?.speaker ?? []))];
      const root = level.find((n) => !parents.has(n.id));
      const next: typeof level = [];
      for (const n of level) {
        for (const p of parents.get(n.id) ?? []) {
          if (seen.has(p.from) || messages.get(p.from)?.isGm) continue;
          seen.add(p.from);
          next.push({ id: p.from, steps: p.idx === null ? n.steps : [...n.steps, { msgId: p.from, idx: p.idx }] });
        }
      }
      if ((root && speakers.length > 0) || next.length === 0 || depth === MAX_DEPTH)
        return { speakers, steps: (root ?? level[0]).steps };
      level = next;
    }
  };

  const routes = new Map<string, { warp: Omit<NpcWarp, "conditions" | "otherWays" | "npcs">; speakers: string[]; ways: Map<string, string[]> }>();
  for (const [key, trigger] of triggers) {
    const action = trigger.actions.find((a) => WARP_OPS.includes(a.op));
    if (!action || action.a0 == null || !usable(action.a0)) continue;
    const [msgId, idx] = key.split(":").map(Number);
    const message = messages.get(msgId);
    if (!message || message.isGm) continue;
    const { speakers, steps } = trace(msgId);
    const where = [...new Set(speakers.flatMap((s) => [...(placed.get(s) ?? [])]))];
    const src = where.length === 1 ? where[0] : where.includes(message.fileNo) ? message.fileNo : null;
    if (src === null || src === action.a0 || !usable(src)) continue;

    const pay = trigger.actions.find((a) => a.op === PAY_OP && (a.a0 ?? 0) < 0);
    const found = [...steps.reverse().flatMap((s) => requirements(s.msgId, s.idx)), ...requirements(msgId, idx)];
    // 付得出來就是「身上有這麼多銀兩」，不重複列。
    const conditions = tidyConditions(
      pay
        ? [...found.filter((c) => !c.endsWith("銀兩")), `花 ${(-pay.a0!).toLocaleString()} 銀兩`]
        : found,
    );

    const here = speakers.filter((s) => placed.get(s)?.has(src));
    // 忘憂村依門派分成好幾張同名地圖，對玩家是同一個目的地。
    const routeKey = `${src}|${here.join("/")}|${stages.get(action.a0)}`;
    let route = routes.get(routeKey);
    if (!route) {
      route = {
        warp: { srcId: src, dstId: action.a0, dstName: stages.get(action.a0)!, instance: action.op === INSTANCE_OP },
        speakers: here,
        ways: new Map(),
      };
      routes.set(routeKey, route);
    }
    route.ways.set(conditions.join("|"), conditions);
  }

  const out = new Map<number, NpcWarp[]>();
  for (const { warp, speakers, ways } of routes.values()) {
    const sorted = [...ways.values()].sort((a, b) => a.length - b.length);
    const entry: NpcWarp = {
      ...warp,
      npcs: speakers.map((name) => ({ name })),
      conditions: sorted[0],
      otherWays: sorted.length > 1,
    };
    const list = out.get(warp.srcId);
    if (list) list.push(entry);
    else out.set(warp.srcId, [entry]);
  }
  for (const list of out.values()) {
    list.sort((a, b) => a.npcs[0].name.localeCompare(b.npcs[0].name, "zh-TW") || a.dstId - b.dstId);
  }
  return out;
}

export function getNpcWarps(stageId: number): NpcWarp[] {
  return (cache ??= build()).get(stageId) ?? [];
}
