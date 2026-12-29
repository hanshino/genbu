// 固定時段開放的活動。時間不在 tthol.sqlite，依客戶端活動表與遊戲內廣播人工整理；
// 改動時一起更新 SCHEDULE_CHECKED_ON。

export const SCHEDULE_CHECKED_ON = "2026-12-28";

export type EventKey = "barbarian" | "demon" | "quiz" | "band";

export interface EventInfo {
  name: string;
  /** 在哪裡、找誰進場 */
  where?: string;
  level: string;
}

export const EVENTS: Record<EventKey, EventInfo> = {
  barbarian: { name: "蠻族入侵", where: "洛陽外城找蛛銀絲", level: "60 級以上，分三個等級場" },
  demon: { name: "魔族巢穴", where: "玄冰頂找謎樣說書人", level: "100 級以上" },
  quiz: { name: "猜謎", level: "40 級以上" },
  band: { name: "腦殘大樂隊", level: "40 級以上" },
};

export interface EventSlot {
  /** 0 = 週日 */
  day: number;
  /** 台灣時間 HH:mm */
  start: string;
  event: EventKey;
  minLevel: number;
  maxLevel: number;
  /** 這一場的差別：等級場、題目種類 */
  note?: string;
  /** 停止入場時間，只填確認過的 */
  closes?: string;
}

export const MAX_LEVEL = 200;

export const EVENT_SLOTS: EventSlot[] = [
  { day: 1, start: "19:30", event: "demon", minLevel: 100, maxLevel: MAX_LEVEL, closes: "19:50" },
  { day: 1, start: "21:00", event: "band", minLevel: 40, maxLevel: MAX_LEVEL },
  { day: 2, start: "21:00", event: "quiz", minLevel: 40, maxLevel: MAX_LEVEL, note: "數學題" },
  // 週三的停止入場時間還沒確認
  { day: 3, start: "19:30", event: "demon", minLevel: 100, maxLevel: MAX_LEVEL },
  { day: 3, start: "20:00", event: "barbarian", minLevel: 60, maxLevel: 89, note: "60–89 級" },
  { day: 3, start: "21:00", event: "band", minLevel: 40, maxLevel: MAX_LEVEL },
  { day: 4, start: "21:00", event: "quiz", minLevel: 40, maxLevel: MAX_LEVEL, note: "數學題" },
  { day: 5, start: "20:00", event: "barbarian", minLevel: 90, maxLevel: 119, note: "90–119 級" },
  { day: 5, start: "21:00", event: "quiz", minLevel: 40, maxLevel: MAX_LEVEL, note: "綜合題" },
  { day: 6, start: "14:00", event: "band", minLevel: 40, maxLevel: MAX_LEVEL },
  { day: 6, start: "19:50", event: "demon", minLevel: 100, maxLevel: MAX_LEVEL, closes: "20:10" },
  {
    day: 0,
    start: "19:00",
    event: "barbarian",
    minLevel: 120,
    maxLevel: MAX_LEVEL,
    note: "120 級以上",
  },
  { day: 0, start: "20:00", event: "quiz", minLevel: 40, maxLevel: MAX_LEVEL, note: "綜合題" },
];

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;

export interface TaipeiTime {
  day: number;
  /** 當天第幾分鐘 */
  minutes: number;
  month: number;
  date: number;
}

/** 台灣沒有日光節約時間，直接加 8 小時，伺服器與瀏覽器算出來一定相同。 */
export function taipeiTime(ms: number): TaipeiTime {
  const d = new Date(ms + 8 * 3600_000);
  return {
    day: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    month: d.getUTCMonth() + 1,
    date: d.getUTCDate(),
  };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const fitsLevel = (slot: EventSlot, level: number | null) =>
  level === null || (level >= slot.minLevel && level <= slot.maxLevel);

/** soon 還沒開始、open 可以進場、began 已開始但不知道何時停止入場、closed 已停止入場 */
export type SlotPhase = "soon" | "open" | "began" | "closed";

export function slotPhase(slot: EventSlot, now: TaipeiTime): SlotPhase {
  const start = toMinutes(slot.start);
  if (slot.day !== now.day || now.minutes < start) return "soon";
  if (slot.closes) return now.minutes < toMinutes(slot.closes) ? "open" : "closed";
  return now.minutes === start ? "open" : "began";
}

export interface NextSlot {
  slot: EventSlot;
  /** 還有幾分鐘；可以進場時是 0 */
  wait: number;
  /** 0 = 今天、1 = 明天，最多 7（下週同一天） */
  daysAway: number;
}

const DAY = 1440;

/** 這個等級的下一場；正在開放進場的優先。沒有任何一場能參加時回 null。 */
export function nextSlot(now: TaipeiTime, level: number | null): NextSlot | null {
  let best: NextSlot | null = null;
  for (const slot of EVENT_SLOTS) {
    if (!fitsLevel(slot, level)) continue;
    let wait = (slot.day - now.day) * DAY + toMinutes(slot.start) - now.minutes;
    if (slotPhase(slot, now) === "open") wait = 0;
    else if (wait <= 0) wait += 7 * DAY;
    if (!best || wait < best.wait) {
      best = { slot, wait, daysAway: wait === 0 ? 0 : Math.floor((now.minutes + wait) / DAY) };
    }
  }
  return best;
}

export function slotsOn(day: number): EventSlot[] {
  return EVENT_SLOTS.filter((s) => s.day === day).sort(
    (a, b) => toMinutes(a.start) - toMinutes(b.start),
  );
}

export function formatWait(minutes: number): string {
  const h = Math.floor(minutes / 60);
  if (h >= 24) return `${Math.floor(h / 24)} 天 ${h % 24} 小時後`;
  return h > 0 ? `${h} 小時 ${minutes % 60} 分後` : `${minutes} 分後`;
}
