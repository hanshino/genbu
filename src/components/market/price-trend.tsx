"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronDownIcon } from "lucide-react";
import { CHANGE_COLOR, PriceChange } from "@/components/market/trend-parts";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatSilver } from "@/lib/market-price";
import {
  TREND_COLLAPSE_DAYS,
  changeOf,
  dayLabel,
  priceDomain,
  priceTicks,
  smooth,
  stepPath,
  weekRatio,
  type TrendDay,
  type TrendPoint,
} from "@/lib/market-trend";

const ALL = 0;
const PLOT_HEIGHT = 250;
const AXIS_WIDTH = 60;
const PLOT_TOP = 10;
const BAR_HEIGHT = 26;
/** 價格區底下留給攤數柱與日期 */
const PLOT_BOTTOM = 64;

function moneyText(silver: number): string {
  const { value, unit } = formatSilver(silver);
  return `${value} ${unit}`;
}

function axisText(silver: number): string {
  if (silver === 0) return "0";
  const { value, unit } = formatSilver(silver);
  return value + unit.replace("銀兩", "");
}

/** 只列當天有變動的範圍。 */
function rangeText(p: TrendDay): string | null {
  return p.low === p.high ? null : `${moneyText(p.low)} 至 ${moneyText(p.high)}`;
}

function daysAgo(day: number, asOf: number): string {
  return day === asOf ? "今天稍早" : `${asOf - day} 天前`;
}

function Plot({
  points,
  from,
  asOf,
  now,
  color,
}: {
  points: readonly TrendPoint[];
  from: number;
  asOf: number;
  now: number | null;
  color: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const plotWidth = width - AXIS_WIDTH;
  const count = asOf - from + 1;
  const cell = (plotWidth - (now != null ? 14 : 0)) / count;
  const x = (day: number) => (day - from) * cell;
  const last = points[points.length - 1];
  // 線是平滑過的，末端另外點出真正的價：有人賣是現在的最低價，斷貨是最後一天的開價。
  const endPrice = now ?? last.price;
  const endX = now != null ? plotWidth - 6 : Math.min(x(last.day + 1) + 8, plotWidth - 6);
  const domain = priceDomain([...points.map((p) => p.value), endPrice]);
  const plotBottom = PLOT_HEIGHT - PLOT_BOTTOM;
  const y = (value: number) =>
    PLOT_TOP + ((domain[1] - value) / (domain[1] - domain[0])) * (plotBottom - PLOT_TOP);
  const barBase = PLOT_HEIGHT - 20;
  const maxStalls = Math.max(...points.map((p) => p.stalls));
  const barWidth = Math.max(1, Math.min(cell - (cell > 5 ? 2 : 0.5), 24));
  const labelStep = Math.max(1, Math.ceil(56 / cell));
  const labels: number[] = [];
  for (let day = asOf; day >= from; day -= labelStep) if (x(day) + cell / 2 > 14) labels.push(day);
  const current = active != null ? points[active] : undefined;

  function pick(event: PointerEvent<SVGSVGElement>) {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => {
      const gap = Math.abs(x(p.day) + cell / 2 - px);
      if (gap < Math.abs(x(points[best].day) + cell / 2 - px)) best = i;
    });
    setActive(best);
  }

  function step(event: KeyboardEvent) {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!delta) return;
    event.preventDefault();
    setActive((i) =>
      i == null ? points.length - 1 : Math.max(0, Math.min(points.length - 1, i + delta)),
    );
  }

  const currentX = current ? x(current.day) + cell / 2 : 0;
  const range = current ? rangeText(current) : null;

  return (
    <div ref={box} className="relative mt-3.5" style={{ height: PLOT_HEIGHT }}>
      {width > AXIS_WIDTH * 2 && (
        <svg
          width={width}
          height={PLOT_HEIGHT}
          tabIndex={0}
          role="img"
          aria-label={`最低掛單價走勢，${dayLabel(points[0].day, asOf)} 至 ${dayLabel(last.day, asOf)}，左右鍵逐日查看`}
          className="block touch-pan-y rounded-md text-[11px] tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={step}
        >
          {priceTicks(domain).map((value) => (
            <g key={value}>
              <line x1={0} x2={plotWidth} y1={y(value)} y2={y(value)} stroke="var(--border)" />
              <text x={plotWidth + 8} y={y(value) + 4} fill="var(--muted-foreground)">
                {axisText(value)}
              </text>
            </g>
          ))}
          {points.map((p) => {
            const height = Math.max(2, (p.stalls / maxStalls) * BAR_HEIGHT);
            return (
              <g key={p.day}>
                <rect
                  x={x(p.day)}
                  width={cell}
                  y={y(p.value)}
                  height={plotBottom - y(p.value)}
                  fill="var(--foreground)"
                  opacity={0.055}
                  shapeRendering="crispEdges"
                />
                <rect
                  x={x(p.day) + (cell - barWidth) / 2}
                  width={barWidth}
                  y={barBase - height}
                  height={height}
                  rx={Math.min(2, barWidth / 2)}
                  fill="var(--muted-foreground)"
                  opacity={current === p ? 1 : 0.55}
                />
              </g>
            );
          })}
          <line x1={0} x2={plotWidth} y1={barBase} y2={barBase} stroke="var(--border)" />
          <text x={plotWidth + 8} y={barBase - BAR_HEIGHT + 8} fill="var(--muted-foreground)">
            {maxStalls} 攤
          </text>
          {labels.map((day) => (
            <text
              key={day}
              x={x(day) + cell / 2}
              y={PLOT_HEIGHT - 5}
              textAnchor="middle"
              fill="var(--muted-foreground)"
            >
              {dayLabel(day)}
            </text>
          ))}
          <path
            d={stepPath(points, x, y)}
            fill="none"
            stroke="var(--foreground)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          {(now == null || last.day === asOf) && (
            <path
              d={`M${x(last.day + 1)} ${y(last.value)}L${endX} ${y(endPrice)}`}
              stroke={color}
              strokeWidth={2}
            />
          )}
          <circle
            cx={endX}
            cy={y(endPrice)}
            r={4.5}
            fill={color}
            stroke="var(--card)"
            strokeWidth={2}
          />
          {current && (
            <line
              x1={currentX}
              x2={currentX}
              y1={PLOT_TOP}
              y2={barBase}
              stroke="var(--muted-foreground)"
            />
          )}
        </svg>
      )}
      {current && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md"
          style={currentX > width / 2 ? { right: width - currentX + 10 } : { left: currentX + 10 }}
        >
          <div className="font-heading text-[15px] font-semibold tabular-nums">
            {moneyText(current.value)}
          </div>
          <div>
            {dayLabel(current.day, asOf)}，{current.stalls} 攤
          </div>
          {range && <div className="text-muted-foreground">當天 {range}</div>}
        </div>
      )}
    </div>
  );
}

type PriceTrendProps = {
  /** 由舊到新 */
  days: TrendDay[];
  /** 最近 14 個有掃描的日子裡的賣家人數 */
  sellers: number;
  /** 最新掃描裡沒強化、沒鑲嵌的最低價；沒有就是 null */
  now: number | null;
  /** 最新掃描那天 */
  asOf: number;
  /** 掃描停了一陣子，「目前」不能當真 */
  stale: boolean;
  /** 裝備：價格只算沒強化、沒鑲嵌的 */
  equipment: boolean;
  /** 最新掃描裡有這件，但全都強化或鑲嵌過 */
  modifiedOnly?: boolean;
};

function Trend({ days, sellers, now, asOf, stale, equipment, modifiedOnly }: PriceTrendProps) {
  const all = smooth(days);
  const first = all[0].day;
  const last = all[all.length - 1];
  const soldOutDays = asOf - last.day;
  const ranges = [7, 30, ...(asOf - first >= 30 ? [ALL] : [])];
  // 收合後點開的多半是一個多月前的價，直接給全部，免得展開是空的。
  const [range, setRange] = useState(soldOutDays >= 29 ? ALL : 30);
  const from = range === ALL ? first : asOf - range + 1;
  const points = all.filter((p) => p.day >= from);
  const ratio = weekRatio(all, now, asOf);
  const values = [...points.map((p) => p.value), now ?? last.price];

  return (
    <div className="rounded-lg border border-border/60 bg-card p-3 pb-2.5 sm:p-4 sm:pb-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">
            {now != null
              ? stale
                ? "最後掃到的最低價"
                : "目前最低"
              : modifiedOnly
                ? "目前沒有未強化的在賣"
                : "目前沒人賣"}
          </div>
          {now != null ? (
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <span className="font-heading text-[30px] leading-tight font-semibold tabular-nums sm:text-[34px]">
                {formatSilver(now).value}
                <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
                  {formatSilver(now).unit}
                </span>
              </span>
              {ratio != null && (
                <span className="text-sm">
                  <PriceChange ratio={ratio} />
                  <span className="ml-1 text-xs text-muted-foreground">比 7 天前</span>
                </span>
              )}
            </div>
          ) : (
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-heading text-xl font-semibold tabular-nums">
                最後開價 {moneyText(last.price)}
              </span>
              <span className="text-xs text-muted-foreground">{daysAgo(last.day, asOf)}</span>
            </div>
          )}
        </div>
        <ToggleGroup
          aria-label="時間範圍"
          value={[String(range)]}
          onValueChange={(next) => {
            if (next[0]) setRange(Number(next[0]));
          }}
        >
          {ranges.map((r) => (
            <ToggleGroupItem key={r} value={String(r)}>
              {r === ALL ? "全部" : `${r} 天`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {points.length > 0 ? (
        <>
          <Plot
            key={range}
            points={points}
            from={from}
            asOf={asOf}
            now={now}
            color={CHANGE_COLOR[changeOf(ratio)?.direction ?? "flat"]}
          />
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            {[
              ["期間最高", moneyText(Math.max(...values))],
              ["期間最低", moneyText(Math.min(...values))],
              ...(sellers > 0 ? [["近 14 天賣家", `${sellers} 人`]] : []),
            ].map(([label, value]) => (
              <div key={label} className="flex gap-1.5">
                <dt>{label}</dt>
                <dd className="text-foreground tabular-nums">{value}</dd>
              </div>
            ))}
            {equipment && <div>只算沒強化、沒鑲嵌的</div>}
          </dl>
          <Collapsible className="mt-1.5">
            <CollapsibleTrigger className="group flex w-fit items-center gap-1 rounded-sm py-1 text-xs text-muted-foreground hover:text-foreground">
              每日數字
              <ChevronDownIcon
                className="size-3.5 transition-transform group-data-[panel-open]:rotate-180"
                aria-hidden
              />
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <div className="max-h-60 overflow-y-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>日期</TableHead>
                      <TableHead className="text-right">最低價</TableHead>
                      <TableHead className="hidden text-right sm:table-cell">當天範圍</TableHead>
                      <TableHead className="text-right">攤數</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {points.toReversed().map((p) => (
                      <TableRow key={p.day}>
                        <TableCell className="tabular-nums">{dayLabel(p.day, asOf)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {moneyText(p.value)}
                        </TableCell>
                        <TableCell className="hidden text-right tabular-nums sm:table-cell">
                          {rangeText(p)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{p.stalls}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CollapsiblePanel>
          </Collapsible>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">這 {range} 天沒有人賣</p>
      )}
    </div>
  );
}

/** 道具頁的價格走勢。斷貨超過 30 天收成一行，點開才看歷史。 */
export function PriceTrend(props: PriceTrendProps) {
  const last = props.days[props.days.length - 1];
  if (props.now != null || props.asOf - last.day <= TREND_COLLAPSE_DAYS) {
    return <Trend {...props} />;
  }
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2 text-sm hover:bg-muted/50">
        <span>
          最後一次有人賣：{dayLabel(last.day, props.asOf)}，
          <span className="font-medium tabular-nums">{moneyText(last.price)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          走勢
          <ChevronDownIcon
            className="size-4 transition-transform group-data-[panel-open]:rotate-180"
            aria-hidden
          />
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="pt-3">
          <Trend {...props} />
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
