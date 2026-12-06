"use client";

import {
  CheckIcon,
  FlaskConicalIcon,
  HeartCrackIcon,
  PackageIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  SearchIcon,
  SwordsIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DOWN_TICKS, GAME_SPEED, POTION_THRESHOLD_PCT, REVIVE_PCT, SYNC_INTERVAL_MS, TICK_MS } from "@/configs/idle";
import { buildCombatant, wornAwakenLevel, wornGear, wornGearKey } from "@/lib/idle/character";
import { advance, clampHp, expToNext, restockTarget } from "@/lib/idle/engine";
import { canChangeJob, stylesFor, type JobChoice } from "@/lib/idle/job";
import { awakenLevel, bagEntries, gearStatus, nextAwakenStep, potionCount, weaponStatus } from "@/lib/idle/armory";
import { activeSkill } from "@/lib/idle/skills";
import type { IdleData, IdleEvent, IdleGearInfo, IdleState, IdleSummary, IdleWeaponInfo } from "@/lib/idle/types";
import {
  LOG_LIMIT,
  NORMAL_ATTACK_NAME,
  applyEvents,
  describeEvent,
  formatClock,
  formatNumber,
  killRateFromSummary,
  killsPerHour,
  newFx,
  nextLogContext,
  offlineWorthShowing,
  ticksToMs,
  type LogContext,
} from "@/lib/idle/view";
import { ATTRIBUTE_KEYS } from "@/lib/types/stat-sim";
import { cn } from "@/lib/utils";
import { getSave, postBeacon, postJson, type IdleBoot, type IdleView } from "./api";
import { prefetchBundle } from "./bundles";
import { CharacterTab, type Draft } from "./character-tab";
import { InventoryTab } from "./inventory-tab";
import { JobDialog } from "./job-dialog";
import { useCasterStrips } from "./caster-doll";
import { IdleScene } from "./idle-scene";
import { LogTab } from "./log-tab";
import { OfflineDialog } from "./offline-dialog";
import type { LogEntry, Runtime } from "./runtime";
import { SkillsTab } from "./skills-tab";
import { TrialBadge } from "./trial-label";

export type TabKey = "character" | "skills" | "inventory" | "log";
type SaveStatus = { kind: "saved"; at: number } | { kind: "syncing"; at: number } | { kind: "error"; at: number };

const SNAPSHOT_MS = 250;
const DROP_SHOWN_MS = 2400;

function subscribeMotion(onChange: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const reducedMotionNow = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 存檔內容的指紋（不含每次存檔都會變的計數與時間），用來確認瀏覽器與伺服器重跑的結果一致。 */
function fingerprint(state: IdleState): string {
  return JSON.stringify({ ...state, saveCounter: 0, lastSettledAt: 0 });
}

function logContextFor(state: IdleState, data: IdleData): LogContext {
  const phase = state.phase;
  const monster = phase.kind === "searching" ? null : data.monsters[phase.monsterId];
  const skillId = phase.kind === "casting" ? phase.skillId : null;
  const skill = skillId == null ? null : data.skills.find((s) => s.id === skillId);
  return { monsterName: monster?.name ?? "怪物", skillName: skill?.name ?? NORMAL_ATTACK_NAME };
}

function createRuntime(state: IdleState, data: IdleData, summary: IdleSummary | null, notice: string | null): Runtime {
  const now = Date.now();
  return {
    state,
    clock: 0,
    acc: 0,
    last: 0,
    unsynced: 0,
    fx: newFx(),
    logCtx: logContextFor(state, data),
    log: notice ? [{ id: 0, time: formatClock(now), text: notice, gain: "" }] : [],
    logSeq: notice ? 1 : 0,
    killTimes: [],
    startedAt: now,
    sessionKills0: state.stats.kills,
    lastRate: summary ? killRateFromSummary(summary) : null,
  };
}

interface Vitals {
  rate: number | null;
  sessionMs: number;
  sessionKills: number;
}

export function IdlePlayer({
  initial,
  offline,
  boot,
  notice,
  initialTab = "character",
  onReload,
}: {
  initial: IdleState;
  offline: IdleSummary | null;
  boot: IdleBoot;
  /** 重新載入後要先放進戰鬥紀錄的一行（例如拜入門派）。 */
  notice: string | null;
  /** 重新載入前停在哪個分頁（例如在行囊換了武器，回來還是行囊）。 */
  initialTab?: TabKey;
  /** 角色換了預設角色（轉職）：整個重新載入，場景與資料才會換成新的。 */
  onReload: (notice: string | null, tab?: TabKey) => void;
}) {
  const { data, scene } = boot;
  const reducedMotion = useSyncExternalStore(subscribeMotion, reducedMotionNow, () => false);

  const [seed] = useState(() => createRuntime(initial, data, offline, notice));
  const rt = useRef<Runtime>(seed);
  const drawRef = useRef<(() => void) | null>(null);

  const [snap, setSnap] = useState<IdleState>(initial);
  const [vitals, setVitals] = useState<Vitals>({ rate: seed.lastRate, sessionMs: 0, sessionKills: 0 });
  const [log, setLog] = useState<LogEntry[]>(() => seed.log.slice());
  const [tab, setTab] = useState<TabKey>(initialTab);
  /** 行囊分頁的結果訊息（煉化了多少、換上了什麼）。 */
  const [inventoryStatus, setInventoryStatus] = useState<string | null>(null);
  // 在行囊換了武器後重新載入：等狀態區塊先掛上，再放結果，螢幕閱讀器才會念。
  useEffect(() => {
    if (initialTab !== "inventory" || !notice) return;
    const t = setTimeout(() => setInventoryStatus(notice), 150);
    return () => clearTimeout(t);
  }, [initialTab, notice]);
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveStatus>(() => ({ kind: "saved", at: Date.now() }));
  const [summary, setSummary] = useState<IdleSummary | null>(() =>
    offline && offlineWorthShowing(offline) ? offline : null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [jobOpen, setJobOpen] = useState(false);
  const [jobBusy, setJobBusy] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);
  const jobPrompted = useRef(false);
  /** 場景右下角的「獲得 X」「喝下 X +30」：最近一次掉落或喝藥，顯示幾秒後收起。 */
  const [drop, setDrop] = useState<{ key: number; itemId: number; text: string } | null>(null);
  const dropSeq = useRef(0);
  /** 轉職成功、整頁即將重新載入：之後排隊中的同步結果不再處理。 */
  const reloading = useRef(false);

  // 請求排隊：同一時間只送一個，每個都用送出當下最新的存檔計數。
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const syncQueued = useRef(false);
  const enqueue = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.current.then(fn, fn);
    chain.current = p.catch(() => {});
    return p;
  }, []);

  const adopt = useCallback(
    (state: IdleState) => {
      if (reloading.current) return;
      // 別的分頁已經轉職：這裡載的是舊角色的資料，整個重新載入。
      if (state.presetId !== data.presetId || (state.weaponItemId ?? data.weapon?.id) !== data.weapon?.id) {
        onReload(null);
        return;
      }
      const r = rt.current;
      r.state = state;
      r.fx = newFx();
      r.unsynced = 0;
      r.acc = 0;
      r.logCtx = logContextFor(state, data);
      setSnap(state);
    },
    [data, onReload],
  );

  const doSync = useCallback(async () => {
    syncQueued.current = false;
    const r = rt.current;
    const sent = r.unsynced;
    r.unsynced = 0;
    const probe = fingerprint(r.state);
    setSave({ kind: "syncing", at: Date.now() });
    const res = await postJson<IdleView>("/api/idle/sync", { saveCounter: r.state.saveCounter, clientTicks: sent });
    if (res.ok) {
      const server = res.body.state;
      if (fingerprint(server) === probe) {
        // 伺服器重跑的結果和這裡一致：只換存檔計數，不動正在播的畫面。
        r.state = { ...r.state, saveCounter: server.saveCounter, lastSettledAt: server.lastSettledAt };
      } else {
        if (process.env.NODE_ENV !== "production") console.warn("[idle] 伺服器重跑的結果與瀏覽器不同，改用伺服器的存檔", { sent });
        adopt(server);
      }
      setSave({ kind: "saved", at: Date.now() });
    } else if (res.status === 409 && res.state) {
      adopt(res.state);
      setSave({ kind: "saved", at: Date.now() });
    } else {
      r.unsynced += sent;
      setSave({ kind: "error", at: Date.now() });
    }
  }, [adopt]);

  const requestSync = useCallback(() => {
    if (syncQueued.current) return;
    syncQueued.current = true;
    void enqueue(doSync);
  }, [enqueue, doSync]);

  const act = useCallback(
    (path: string, body: Record<string, unknown>, onOk?: (state: IdleState) => void) => {
      setBusy(true);
      setActionError(null);
      return enqueue(async () => {
        const r = rt.current;
        const res = await postJson<IdleView>(path, { saveCounter: r.state.saveCounter, ...body });
        setBusy(false);
        if (res.ok) {
          adopt(res.body.state);
          setDraft({});
          setSave({ kind: "saved", at: Date.now() });
          onOk?.(res.body.state);
        } else if (res.status === 409 && res.state) {
          adopt(res.state);
          setDraft({});
          setActionError("存檔已在別處更新，已重新載入。");
        } else {
          setActionError(res.error);
        }
      });
    },
    [enqueue, adopt],
  );

  const changeJob = useCallback(
    (job: JobChoice) => {
      setJobBusy(true);
      setJobError(null);
      return enqueue(async () => {
        const r = rt.current;
        const res = await postJson<IdleView>("/api/idle/job-change", { saveCounter: r.state.saveCounter, sectId: job.sectId });
        if (res.ok) {
          // 保持「處理中」直到整頁換成新角色。
          reloading.current = true;
          onReload(`拜入${job.sectName}門下`);
          return;
        }
        setJobBusy(false);
        if (res.status === 409 && res.state) {
          adopt(res.state);
          setJobError("存檔已在別處更新，已重新載入，請再選一次。");
        } else {
          setJobError(res.error);
        }
      });
    },
    [enqueue, adopt, onReload],
  );

  // 換武器流派：外觀、武器與技能都換成新的，和轉職一樣整個重新載入。
  const changeWeapon = useCallback(
    (key: string) => {
      setBusy(true);
      setActionError(null);
      return enqueue(async () => {
        const r = rt.current;
        const res = await postJson<IdleView>("/api/idle/weapon", { saveCounter: r.state.saveCounter, style: key });
        if (res.ok) {
          reloading.current = true;
          const style = stylesFor(r.state.sectId).find((s) => s.key === key);
          onReload(style ? `改拿${style.weaponName}，練${style.label}` : null);
          return;
        }
        setBusy(false);
        if (res.status === 409 && res.state) {
          adopt(res.state);
          setActionError("存檔已在別處更新，已重新載入。");
        } else {
          setActionError(res.error);
        }
      });
    },
    [enqueue, adopt, onReload],
  );

  /** 戰鬥紀錄插一行（操作的結果，不是戰鬥事件）。 */
  const pushLog = useCallback((text: string, gain: string) => {
    const r = rt.current;
    r.log.unshift({ id: r.logSeq++, time: formatClock(Date.now()), text, gain });
    if (r.log.length > LOG_LIMIT) r.log.length = LOG_LIMIT;
    setLog(r.log.slice());
  }, []);

  const refine = useCallback(
    (itemId: number | null) => {
      const entries = bagEntries(rt.current.state, data).filter((e) => !e.kept && (itemId == null || e.itemId === itemId));
      const pieces = entries.reduce((n, e) => n + e.count, 0);
      const label = itemId == null ? `煉化 ${formatNumber(pieces)} 件道具` : `煉化 ${entries[0]?.name ?? "道具"} ×${formatNumber(pieces)}`;
      setInventoryStatus(null);
      const before = rt.current.state.refine ?? 0;
      return act("/api/idle/refine", { itemId }, (next) => {
        const after = next.refine ?? 0;
        pushLog(label, `煉化值 ${formatNumber(after)}`);
        setInventoryStatus(`${label}，煉化值 +${formatNumber(after - before)}`);
      });
    },
    [act, data, pushLog],
  );

  // 覺醒身上的武器：伺服器擲成敗，回來的存檔裡等級升了就是成功。面板跟著存檔重算，不用重新載入。
  const awaken = useCallback(
    (weapon: IdleWeaponInfo) => {
      setInventoryStatus(null);
      const from = awakenLevel(rt.current.state, weapon.id);
      const step = nextAwakenStep(weapon, from);
      return act("/api/idle/awaken", { itemId: weapon.id }, (next) => {
        const to = awakenLevel(next, weapon.id);
        const target = `${weapon.name} +${from + 1}`;
        if (to > from) {
          pushLog(`覺醒 ${target} 成功`, step?.help ?? "");
          setInventoryStatus(`覺醒 ${target} 成功${step?.help ? `，${step.help}` : ""}`);
        } else {
          const result = to < from ? `退回 +${to}` : "等級不變";
          pushLog(`覺醒 ${target} 失敗，${result}`, "");
          setInventoryStatus(`覺醒 ${target} 失敗，${result}`);
        }
      });
    },
    [act, pushLog],
  );

  // 兌換或換上武器：武器一換，面板與招式都要用新武器的資料，和換流派一樣整個重新載入。
  const takeWeapon = useCallback(
    (weapon: IdleWeaponInfo) => {
      setBusy(true);
      setActionError(null);
      setInventoryStatus(null);
      return enqueue(async () => {
        const r = rt.current;
        const buying = weaponStatus(weapon, r.state, data) === "buyable";
        const res = await postJson<IdleView>("/api/idle/armory", { saveCounter: r.state.saveCounter, itemId: weapon.id });
        if (res.ok) {
          reloading.current = true;
          onReload(buying ? `兌換${weapon.name}並換上` : `換上${weapon.name}`, "inventory");
          return;
        }
        setBusy(false);
        if (res.status === 409 && res.state) {
          adopt(res.state);
          setActionError("存檔已在別處更新，已重新載入。");
        } else {
          setActionError(res.error);
        }
      });
    },
    [enqueue, adopt, onReload, data],
  );

  // 兌換或換上防具：只改面板（體力、防禦），招式與外觀不變，和覺醒一樣不用重新載入。
  const takeGear = useCallback(
    (item: IdleGearInfo) => {
      setInventoryStatus(null);
      const buying = gearStatus(item, rt.current.state, data) === "buyable";
      return act("/api/idle/gear", { itemId: item.id }, (next) => {
        const label = buying ? `兌換${item.name}並換上` : `換上${item.name}`;
        pushLog(label, buying ? `煉化值 ${formatNumber(next.refine ?? 0)}` : "");
        setInventoryStatus(label);
      });
    },
    [act, data, pushLog],
  );

  // 藥鋪補貨設定：存檔回來時已經照新設定補過一次。
  const restock = useCallback(
    (itemId: number, keep: number) => {
      setInventoryStatus(null);
      const name = data.items[itemId]?.name ?? "回血藥";
      return act("/api/idle/restock", { itemId, keep }, () => {
        const label = keep === 0 ? "藥鋪改成不自動買藥" : `藥鋪改成${name}保持 ${keep} 瓶`;
        pushLog(label, "");
        setInventoryStatus(label);
      });
    },
    [act, data, pushLog],
  );

  // 遊戲迴圈：跑與伺服器相同的引擎，畫面與紀錄由事件驅動；分頁看不到時停掉，離線時間交給伺服器結算。
  useEffect(() => {
    let raf = 0;
    let running = false;
    let syncTimer = 0;
    let lastSnapshot = 0;
    let hiddenSent = false;
    const msPerTick = TICK_MS / GAME_SPEED;

    const flushSnapshot = (t: number) => {
      const r = rt.current;
      lastSnapshot = t;
      setSnap(r.state);
      setLog(r.log.slice());
      const nowMs = Date.now();
      const rate = killsPerHour(r.killTimes, nowMs, r.startedAt);
      if (rate != null) r.lastRate = rate;
      setVitals({ rate: r.lastRate, sessionMs: nowMs - r.startedAt, sessionKills: r.state.stats.kills - r.sessionKills0 });
      setNow(nowMs);
    };

    const handleEvents = (events: IdleEvent[], base: number): boolean => {
      const r = rt.current;
      applyEvents(r.fx, events, base);
      let urgent = false;
      for (const e of events) {
        r.logCtx = nextLogContext(r.logCtx, e, data);
        const line = describeEvent(e, r.logCtx);
        if (line) {
          r.log.unshift({ id: r.logSeq++, time: formatClock(Date.now()), ...line });
          if (r.log.length > LOG_LIMIT) r.log.length = LOG_LIMIT;
        }
        if (e.type === "kill") r.killTimes.push(Date.now());
        if (e.type === "loot") {
          setDrop({ key: ++dropSeq.current, itemId: e.itemId, text: `獲得 ${data.items[e.itemId]?.name || "道具"}` });
        }
        if (e.type === "potion") {
          const name = data.items[e.itemId]?.name || "回血藥";
          setDrop({ key: ++dropSeq.current, itemId: e.itemId, text: `喝下${name} +${formatNumber(e.heal)}` });
        }
        if (e.type === "level-up" || e.type === "kill" || e.type === "hit-too-low" || e.type === "potion") urgent = true;
        if (e.type === "level-up") requestSync();
      }
      if (r.killTimes.length > 4000) r.killTimes.splice(0, r.killTimes.length - 2000);
      return urgent;
    };

    const step = (t: number) => {
      const r = rt.current;
      r.acc += Math.min(250, t - r.last);
      r.last = t;
      const ticks = Math.floor(r.acc / msPerTick);
      let urgent = false;
      if (ticks > 0) {
        r.acc -= ticks * msPerTick;
        const base = r.clock;
        const phaseBefore = r.state.phase.kind;
        const res = advance(r.state, ticks, data, { collectEvents: true });
        r.state = res.state;
        // 階段一換就更新狀態標籤，不要等下一次定時快照。
        if (res.state.phase.kind !== phaseBefore) urgent = true;
        r.clock += ticks;
        r.unsynced += ticks;
        if (res.events.length > 0 && handleEvents(res.events, base)) urgent = true;
      }
      drawRef.current?.();
      if (urgent || t - lastSnapshot >= SNAPSHOT_MS) flushSnapshot(t);
      raf = requestAnimationFrame(step);
    };

    const start = () => {
      if (running) return;
      running = true;
      rt.current.last = performance.now();
      rt.current.acc = 0;
      raf = requestAnimationFrame(step);
      syncTimer = window.setInterval(requestSync, SYNC_INTERVAL_MS);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
      window.clearInterval(syncTimer);
    };

    // 離開頁面：把跑了多久送出去（keepalive 讓請求在頁面關掉後仍會送完），然後停掉迴圈。
    const onHidden = () => {
      if (hiddenSent) return;
      hiddenSent = true;
      const r = rt.current;
      postBeacon("/api/idle/sync", { saveCounter: r.state.saveCounter, clientTicks: r.unsynced });
      r.unsynced = 0;
      stop();
    };

    // 回到頁面：向伺服器要最新存檔（它會結算離開期間），久的話顯示歡迎回來。
    const onVisible = async () => {
      hiddenSent = false;
      const res = await enqueue(() => getSave());
      if (document.visibilityState !== "visible") return;
      if (res.ok && res.body.state) {
        const view = res.body as IdleView;
        const r = rt.current;
        adopt(view.state);
        r.killTimes = [];
        r.startedAt = Date.now();
        if (view.offlineSummary) {
          const rate = killRateFromSummary(view.offlineSummary);
          if (rate != null) r.lastRate = rate;
          if (offlineWorthShowing(view.offlineSummary)) setSummary(view.offlineSummary);
        }
        setSave({ kind: "saved", at: Date.now() });
      }
      start();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") onHidden();
      else void onVisible();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHidden);
    if (document.visibilityState === "visible") start();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHidden);
      stop();
    };
  }, [data, adopt, enqueue, requestSync]);

  // 目前實際使用的招式（引擎同一套規則）；換招或升級後預先載入它的演出資料。
  const attrKey = ATTRIBUTE_KEYS.map((k) => snap.attributes[k]).join(",");
  const awakenKey = wornAwakenLevel(snap, data);
  const gearKey = wornGearKey(snap);
  const combatant = useMemo(
    () => buildCombatant(snap, data),
    // snap 每次快照都是新物件；只有等級、六圍、武器覺醒、防具會改變面板。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, snap.level, attrKey, awakenKey, gearKey],
  );
  // 場景的角色照身上的武器與防具疊紙娃娃（拿雙手武器時 wornGear 已經不含盾）。
  const wornIds = useMemo(
    () => wornGear(snap, data).map((g) => g.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, gearKey],
  );
  const casterStrips = useCasterStrips(scene.casterDoll, data.weapon?.id ?? null, wornIds, scene.casterStrips);
  const active = useMemo(
    () => activeSkill(data, snap.level, combatant, snap.skillId),
    [data, snap.level, combatant, snap.skillId],
  );
  useEffect(() => {
    if (active) prefetchBundle(active.skillId, active.level);
  }, [active]);
  const activeName = active ? (data.skills.find((s) => s.id === active.skillId)?.name ?? "招式") : NORMAL_ATTACK_NAME;

  const phase = snap.phase;
  const blockedHit = phase.kind === "blocked" ? combatant.attacker.hit : null;

  // 體力：舊存檔沒有 hp 欄位 = 滿血；低於自動喝藥的門檻轉紅。
  const hpMax = combatant.hpMax;
  const hp = clampHp(snap.hp, hpMax);
  const hpPct = Math.min(100, Math.round((hp / hpMax) * 100));
  const hpLow = hp * 100 < hpMax * POTION_THRESHOLD_PCT;
  const potions = potionCount(snap, data);
  const potionIds = Object.keys(data.potions ?? {}).map(Number);
  // 背包裡只有一種藥就寫藥名（五苓散、初心丸），混著或都沒有就寫「回血藥」。
  const potionsHeld = potionIds.filter((id) => (snap.bag?.[id] ?? 0) > 0);
  const potionInfo = potionsHeld.length === 1 ? data.items[potionsHeld[0]] : null;
  const potionName = potionInfo?.name || "回血藥";
  // 藥鋪補不了（錢不夠買一瓶、背包少於設定）時，藥量轉紅提醒。
  const shopTarget = restockTarget(snap, data);
  const potionShort =
    shopTarget != null && (snap.bag?.[shopTarget.itemId] ?? 0) < shopTarget.keep && snap.money < shopTarget.price;
  const potionTitle = [
    `體力低於 ${POTION_THRESHOLD_PCT}% 時自動喝`,
    shopTarget
      ? `${data.items[shopTarget.itemId]?.name ?? "回血藥"}少於 ${shopTarget.keep} 瓶自動用金錢補${potionShort ? "（金錢不夠）" : ""}`
      : null,
  ]
    .filter(Boolean)
    .join("；");
  const downName = phase.kind === "down" ? (data.monsters[phase.monsterId]?.name ?? "怪物") : "";
  const downSeconds = phase.kind === "down" ? Math.ceil(ticksToMs(phase.remaining) / 1000) : 0;
  const downPct = phase.kind === "down" ? Math.round(((DOWN_TICKS - phase.remaining) / DOWN_TICKS) * 100) : 0;

  // 到 9 級的入門弟子自動持有轉職證書；進頁面或剛升到 9 級時自動跳出一次（歡迎回來的視窗關掉之後）。
  const jobReady = canChangeJob(snap);
  useEffect(() => {
    if (jobReady && summary === null && !jobPrompted.current) {
      jobPrompted.current = true;
      setJobOpen(true);
    }
  }, [jobReady, summary]);

  const need = expToNext(snap.level, data);
  const pct = Number.isFinite(need) && need > 0 ? Math.min(100, Math.floor((snap.exp / need) * 100)) : 0;
  const sessionMinutes = Math.floor(vitals.sessionMs / 60_000);

  useEffect(() => {
    if (!drop) return;
    const timer = window.setTimeout(() => setDrop(null), DROP_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [drop]);
  const dropItem = drop ? data.items[drop.itemId] : null;

  const bagKinds = Object.values(snap.bag ?? {}).filter((n) => n > 0).length;

  const draftDelta = () => Object.fromEntries(Object.entries(draft).filter(([, v]) => (v ?? 0) > 0));

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="font-heading text-2xl font-bold tracking-wide sm:text-3xl">摸魚練功房</h1>
          <TrialBadge />
        </div>
        <p className="text-muted-foreground text-sm">
          {[snap.name, scene.presetLabel, `練功地點：${scene.stageName}`].filter(Boolean).join("・")}
        </p>
      </header>

      <Card className="gap-0 py-0">
        <IdleScene rt={rt} data={data} scene={scene} casterStrips={casterStrips} reducedMotion={reducedMotion} hpMax={hpMax} drawRef={drawRef}>
          <div className="absolute top-2.5 left-2.5 sm:top-3.5 sm:left-4">
            {phase.kind === "blocked" ? (
              <Badge className="bg-destructive text-destructive-foreground h-7 gap-1.5 px-3 text-sm sm:h-8">
                <TriangleAlertIcon aria-hidden />
                命中不足
              </Badge>
            ) : phase.kind === "down" ? (
              <Badge className="bg-destructive text-destructive-foreground h-7 gap-1.5 px-3 text-sm sm:h-8">
                <HeartCrackIcon aria-hidden />
                倒地
              </Badge>
            ) : phase.kind === "searching" ? (
              <Badge className="bg-scene-overlay text-scene-overlay-foreground h-7 gap-1.5 px-3 text-sm sm:h-8" role="status">
                <SearchIcon aria-hidden />
                找怪中…
              </Badge>
            ) : (
              <Badge className="bg-scene-overlay text-scene-overlay-foreground h-7 gap-1.5 px-3 text-sm sm:h-8" role="status">
                <SwordsIcon aria-hidden />
                戰鬥中 · {activeName}
              </Badge>
            )}
          </div>
          <div className="bg-scene-overlay text-scene-overlay-foreground absolute top-3.5 right-4 hidden rounded-md px-3 py-1.5 text-[13px] sm:block">
            本次掛機 {sessionMinutes < 1 ? "不到 1" : sessionMinutes} 分 · 擊倒 {formatNumber(vitals.sessionKills)}
          </div>
          {drop && (
            <div
              key={drop.key}
              className="bg-scene-overlay text-scene-overlay-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 absolute right-3 bottom-3 flex items-center gap-1.5 rounded-md py-1 pr-3 pl-1.5 text-[13px] duration-300 sm:right-4 sm:bottom-3.5"
            >
              {dropItem?.iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- hotlink 直連 img.hanshino.dev（同 ItemIcon）
                <img src={dropItem.iconUrl} alt="" className="size-6 [image-rendering:pixelated]" />
              ) : (
                <PackageIcon className="size-4" aria-hidden />
              )}
              {drop.text}
            </div>
          )}
          {phase.kind === "down" && (
            // 桌機疊在場景上方的天空（不蓋住角色）；手機場景太矮，改放在場景下面那一列。
            <div
              role="status"
              className="bg-scene-overlay text-scene-overlay-foreground absolute top-14 left-1/2 hidden min-w-[280px] -translate-x-1/2 gap-2 rounded-[10px] px-5 py-4 text-center sm:grid"
            >
              <DownInfo name={downName} seconds={downSeconds} pct={downPct} />
            </div>
          )}
        </IdleScene>

        {phase.kind === "down" && (
          <div role="status" className="bg-destructive/10 border-border grid gap-1.5 border-t px-4 py-3 sm:hidden">
            <DownInfo name={downName} seconds={downSeconds} pct={downPct} />
          </div>
        )}

        {phase.kind === "blocked" && (
          <div
            role="alert"
            className="bg-destructive/10 text-foreground border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-sm sm:px-5"
          >
            <TriangleAlertIcon className="text-destructive size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 leading-relaxed">
              命中不足，打不到怪：需要命中 <b className="tabular-nums">{formatNumber(phase.required)}</b>
              {blockedHit != null && (
                <>
                  （目前 <span className="tabular-nums">{formatNumber(Math.floor(blockedHit))}</span>）
                </>
              )}
              ，建議加點技巧。
            </p>
            <Button size="sm" className="h-9 px-3" onClick={() => setTab("character")}>
              去配點
            </Button>
          </div>
        )}

        <div className="border-border flex flex-wrap items-center gap-x-6 gap-y-3 border-t px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="font-heading text-xl font-bold sm:text-[22px]">Lv.{snap.level}</div>
          <Progress
            value={pct}
            aria-label="經驗"
            className="[&_[data-slot=progress-indicator]]:bg-foreground/75 min-w-0 flex-[1_1_240px] flex-col gap-1.5"
            getAriaValueText={() => `${snap.exp} / ${Number.isFinite(need) ? need : "—"}`}
          >
            <div className="text-muted-foreground flex w-full justify-between text-xs">
              <span>經驗</span>
              <span className="tabular-nums">
                {Number.isFinite(need) ? `${formatNumber(snap.exp)} / ${formatNumber(need)}（${pct}%）` : "已達上限"}
              </span>
            </div>
          </Progress>
          <Progress
            value={hpPct}
            aria-label="體力"
            className={cn(
              "min-w-0 flex-[1_1_180px] flex-col gap-1.5",
              hpLow ? "[&_[data-slot=progress-indicator]]:bg-destructive" : "[&_[data-slot=progress-indicator]]:bg-vital",
            )}
            getAriaValueText={() => `${hp} / ${hpMax}`}
          >
            <div className="text-muted-foreground flex w-full justify-between text-xs">
              <span>體力</span>
              <b className={cn("font-medium tabular-nums", hpLow ? "text-destructive" : "text-foreground")}>
                {formatNumber(hp)} / {formatNumber(hpMax)}
              </b>
            </div>
          </Progress>
          {potionIds.length > 0 && (
            <span className="text-muted-foreground inline-flex items-center gap-1 text-xs whitespace-nowrap" title={potionTitle}>
              {potionInfo?.iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- hotlink 直連 img.hanshino.dev（同 ItemIcon）
                <img src={potionInfo.iconUrl} alt="" className="size-5 [image-rendering:pixelated]" />
              ) : (
                <FlaskConicalIcon className="size-4" aria-hidden />
              )}
              {potionName}
              <b className={cn("font-medium tabular-nums", potionShort ? "text-destructive" : "text-foreground")}>
                ×{formatNumber(potions)}
              </b>
              {potionShort && <span className="text-destructive">缺錢補藥</span>}
              <span className="sr-only">，{potionTitle}</span>
            </span>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <div>
              <span className="text-muted-foreground">金錢 </span>
              <b className="tabular-nums">{formatNumber(snap.money)}</b>
            </div>
            <div>
              <span className="text-muted-foreground">每小時 </span>
              <b className="tabular-nums">{vitals.rate == null ? "—" : `約 ${formatNumber(vitals.rate)} 隻`}</b>
            </div>
            <span
              aria-live="polite"
              title={save.kind === "saved" ? `已存檔 · ${agoLabel(now - save.at)}` : save.kind === "error" ? "存檔失敗，稍後會自動重試" : undefined}
              className={cn("flex items-center gap-1 text-xs [&_svg]:size-3.5", save.kind === "error" ? "text-destructive" : "text-muted-foreground")}
            >
              {save.kind === "syncing" ? (
                <RefreshCwIcon className="motion-safe:animate-spin" aria-hidden />
              ) : save.kind === "error" ? (
                <TriangleAlertIcon aria-hidden />
              ) : (
                <CheckIcon aria-hidden />
              )}
              {save.kind === "syncing" ? "存檔中" : save.kind === "error" ? "存檔失敗" : "已存檔"}
            </span>
          </div>
          {jobReady && (
            <Badge
              variant="outline"
              className="h-7 px-3 text-[13px]"
              render={<button type="button" aria-label="可轉職，選擇門派" onClick={() => setJobOpen(true)} />}
            >
              <ScrollTextIcon aria-hidden />
              可轉職
            </Badge>
          )}
          {snap.unspentPoints > 0 && (
            <Badge
              className="h-7 px-3 text-[13px]"
              render={<button type="button" aria-label={`${snap.unspentPoints} 點可分配，前往配點`} onClick={() => setTab("character")} />}
            >
              {snap.unspentPoints} 點可分配
            </Badge>
          )}
        </div>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="gap-4">
        <TabsList
          variant="line"
          aria-label="面板"
          className="border-border w-full justify-start rounded-none border-b group-data-horizontal/tabs:h-11 sm:w-fit"
        >
          <TabsTrigger value="character" className="h-full px-4 text-[15px]">
            角色
          </TabsTrigger>
          <TabsTrigger value="skills" className="h-full px-4 text-[15px]">
            技能
          </TabsTrigger>
          <TabsTrigger value="inventory" className="h-full gap-1.5 px-4 text-[15px]">
            行囊
            {bagKinds > 0 && (
              <span className="bg-secondary text-secondary-foreground rounded-full px-1.5 text-xs leading-[18px] tabular-nums">
                {bagKinds}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="log" className="h-full px-4 text-[15px]">
            戰鬥紀錄
          </TabsTrigger>
        </TabsList>
        <TabsContent value="character">
          <CharacterTab
            state={snap}
            data={data}
            scene={scene}
            draft={draft}
            busy={busy}
            error={actionError}
            onDraft={setDraft}
            onConfirm={() => void act("/api/idle/allocate", { attributes: draftDelta() })}
            onWeapon={(key) => void changeWeapon(key)}
          />
        </TabsContent>
        <TabsContent value="skills">
          <SkillsTab state={snap} data={data} busy={busy} onPick={(skillId) => void act("/api/idle/skill", { skillId })} />
          {actionError && (
            <p role="alert" className="text-destructive mt-2 text-sm">
              {actionError}
            </p>
          )}
        </TabsContent>
        <TabsContent value="inventory">
          <InventoryTab
            state={snap}
            data={data}
            busy={busy}
            status={inventoryStatus}
            error={actionError}
            onRefine={(itemId) => void refine(itemId)}
            onAwaken={(weapon) => void awaken(weapon)}
            onTake={(weapon) => void takeWeapon(weapon)}
            onTakeGear={(item) => void takeGear(item)}
            onRestock={(itemId, keep) => void restock(itemId, keep)}
            defense={{ def: combatant.defender.def, hpMax }}
          />
        </TabsContent>
        <TabsContent value="log">
          <LogTab entries={log} />
        </TabsContent>
      </Tabs>

      <JobDialog
        open={jobOpen && jobReady && summary === null}
        gender={snap.gender}
        busy={jobBusy}
        error={jobError}
        onClose={() => {
          setJobOpen(false);
          setJobError(null);
        }}
        onConfirm={(job) => void changeJob(job)}
      />
      <OfflineDialog
        summary={summary}
        stageName={scene.stageName}
        items={data.items}
        onClose={() => setSummary(null)}
        onAllocate={() => {
          setSummary(null);
          setTab("character");
        }}
      />
    </div>
  );
}

/** 倒地的說明：被誰打倒、幾秒後復活、倒數條。字色跟著外層（場景上是淺字、手機那列是一般字）。 */
function DownInfo({ name, seconds, pct }: { name: string; seconds: number; pct: number }) {
  return (
    <>
      <p className="font-heading text-lg leading-snug font-bold sm:text-xl">被 {name} 打倒</p>
      <p className="text-[13px] tabular-nums opacity-85">
        {seconds} 秒後復活，體力回到 {REVIVE_PCT}%
      </p>
      <div className="h-1 overflow-hidden rounded-sm bg-current/20" aria-hidden>
        <div className="h-full bg-current transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </>
  );
}

function agoLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "剛剛";
  if (s < 60) return `${s} 秒前`;
  return `${Math.floor(s / 60)} 分鐘前`;
}
