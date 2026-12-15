/**
 * 市集價格走勢的計算規則。純函式，伺服器端、client 元件與測試共用。
 *
 * 價格都是「最低掛單價」（賣家開的價，不是成交價），只算沒強化、沒鑲嵌、不是展示價的掛單。
 */

export const DAY_SECONDS = 86_400;
/** 達標判定看最近幾個「有掃描的日子」；停掃的日子不算，才不會把停掃當成沒人賣。 */
export const TREND_WINDOW_DAYS = 14;
export const TREND_MIN_DAYS = 10;
export const TREND_MIN_SELLERS = 3;
/** 斷貨超過這麼多天，道具頁的走勢收成一行。 */
export const TREND_COLLAPSE_DAYS = 30;
/** 平滑：取含當天在內最近 3 個日曆日的中位數。 */
const SMOOTH_DAYS = 3;
const CHANGE_DAYS = 7;
/** 7 天前那天剛好沒資料時，最多再往前找幾天。 */
const CHANGE_SLACK_DAYS = 3;

/** 台灣時間的日序（1970-01-01 起第幾天）。 */
export function dayNumber(unixSeconds: number): number {
  return Math.floor((unixSeconds + 8 * 3600) / DAY_SECONDS);
}

/** 日序那天在台灣時間 00:00 的 Unix 秒。 */
export function dayStart(day: number): number {
  return day * DAY_SECONDS - 8 * 3600;
}

/** 「12/5」；和 asOf 不同年時寫「2026/12/5」。 */
export function dayLabel(day: number, asOf: number = day): string {
  const date = new Date(day * DAY_SECONDS * 1000);
  const text = `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  const year = date.getUTCFullYear();
  return year === new Date(asOf * DAY_SECONDS * 1000).getUTCFullYear() ? text : `${year}/${text}`;
}

/** 較低的中位數：一定是真的有人開過的價。空陣列不合法。 */
export function medianLow(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1];
}

export type TrendDay = {
  day: number;
  /** 當天各次掃描最低價的中位數 */
  price: number;
  /** 當天看到過的最低價、最高的最低價 */
  low: number;
  high: number;
  stalls: number;
};

export type TrendPoint = TrendDay & {
  /** 平滑後的價格，圖上畫的是這個 */
  value: number;
};

/** days 依日期由舊到新。 */
export function smooth(days: readonly TrendDay[]): TrendPoint[] {
  return days.map((d, i) => {
    const near: number[] = [];
    for (let j = i; j >= 0 && days[j].day > d.day - SMOOTH_DAYS; j--) near.push(days[j].price);
    return { ...d, value: medianLow(near) };
  });
}

/** 現在的最低價是 7 天前的幾倍；沒人賣、或 7 天前後沒有價格可比時為 null。 */
export function weekRatio(
  points: readonly TrendPoint[],
  now: number | null,
  asOf: number,
): number | null {
  if (now == null) return null;
  const target = asOf - CHANGE_DAYS;
  const base = points.findLast((p) => p.day <= target && p.day >= target - CHANGE_SLACK_DAYS);
  return base ? now / base.value : null;
}

export type Change = { direction: "up" | "down" | "flat"; text: string };

/** 漲跌文字。漲到 3 倍以上改寫倍數，「+1456%」沒人讀得懂。 */
export function changeOf(ratio: number | null): Change | null {
  if (ratio == null) return null;
  const percent = Math.round((ratio - 1) * 100);
  if (percent === 0) return { direction: "flat", text: "持平" };
  if (ratio >= 3) {
    const times = ratio.toLocaleString("zh-TW", { maximumFractionDigits: ratio >= 100 ? 0 : 1 });
    return { direction: "up", text: `${times} 倍` };
  }
  return percent > 0
    ? { direction: "up", text: `+${percent}%` }
    : { direction: "down", text: `−${-percent}%` };
}

/** 縱軸範圍：上下留白，而且至少有價格的兩成高，免得 1 銀兩的差別畫成懸崖。 */
export function priceDomain(values: readonly number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const mid = (min + max) / 2;
  const span = Math.max((max - min) * 1.25, mid * 0.2);
  return [Math.max(0, mid - span / 2), mid + span / 2];
}

/** 2 至 4 個整齊的刻度。 */
export function priceTicks([min, max]: readonly [number, number]): number[] {
  const rough = (max - min) / 3;
  if (!(rough > 0)) return [min];
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((k) => k * unit >= rough) ?? 10) * unit;
  const ticks: number[] = [];
  for (let i = Math.ceil(min / step); i * step <= max; i++) ticks.push(i * step);
  return ticks;
}

/** 階梯線：一天一格寬，中間缺一天以上就斷開，不補值。 */
export function stepPath(
  points: readonly TrendPoint[],
  x: (day: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let previous: number | null = null;
  for (const p of points) {
    const top = y(p.value).toFixed(1);
    path +=
      previous != null && p.day - previous === 1 ? `V${top}` : `M${x(p.day).toFixed(1)} ${top}`;
    path += `H${x(p.day + 1).toFixed(1)}`;
    previous = p.day;
  }
  return path;
}

type PricedListing = { price: number; strengthen: number; stones: readonly number[] };

/** 目前最低：只看沒強化、沒鑲嵌的，和走勢線同一把尺。 */
export function cleanLow(listings: readonly PricedListing[]): number | null {
  let low: number | null = null;
  for (const l of listings) {
    if (l.strengthen > 0 || l.stones.length > 0) continue;
    if (low == null || l.price < low) low = l.price;
  }
  return low;
}
