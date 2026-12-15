import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import {
  changeOf,
  priceDomain,
  smooth,
  stepPath,
  weekRatio,
  type Change,
  type TrendDay,
} from "@/lib/market-trend";
import { cn } from "@/lib/utils";

/** 漲跌顏色照台股：紅漲綠跌。箭頭與正負號同時表達方向，不只靠顏色。 */
export const CHANGE_COLOR: Record<Change["direction"], string> = {
  up: "var(--rise)",
  down: "var(--fall)",
  flat: "var(--foreground)",
};

export function PriceChange({ ratio, className }: { ratio: number | null; className?: string }) {
  const change = changeOf(ratio);
  if (!change) return null;
  if (change.direction === "flat") {
    return <span className={cn("text-muted-foreground", className)}>{change.text}</span>;
  }
  const Icon = change.direction === "up" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 font-semibold whitespace-nowrap tabular-nums",
        change.direction === "up" ? "text-rise" : "text-fall",
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
      {change.text.endsWith("倍") && <span className="sr-only">漲到</span>}
      {change.text}
    </span>
  );
}

export const SPARK_DAYS = 30;
const SPARK_WIDTH = 132;
const SPARK_HEIGHT = 30;

/** 市集列表的小走勢線：最近 30 天，右端短線是現在的最低價。純裝飾，數字在同一列的其他欄。 */
export function TrendSparkline({
  days,
  now,
  asOf,
}: {
  days: readonly TrendDay[];
  now: number;
  asOf: number;
}) {
  const points = smooth(days).filter((p) => p.day > asOf - SPARK_DAYS);
  if (points.length === 0) return null;
  const step = (SPARK_WIDTH - 8) / SPARK_DAYS;
  const [min, max] = priceDomain([...points.map((p) => p.value), now]);
  const x = (day: number) => (day - asOf + SPARK_DAYS - 1) * step;
  const y = (value: number) => 3 + ((max - value) / (max - min)) * (SPARK_HEIGHT - 6);
  const direction = changeOf(weekRatio(smooth(days), now, asOf))?.direction ?? "flat";
  return (
    <svg
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      preserveAspectRatio="none"
      className="ml-auto block h-5 w-12 max-sm:ml-0 sm:h-[30px] sm:w-[132px]"
      aria-hidden
    >
      <path
        d={stepPath(points, x, y)}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={`M${SPARK_WIDTH - 4} ${y(now) - 4}V${y(now) + 4}`}
        stroke={CHANGE_COLOR[direction]}
        strokeWidth={4}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
