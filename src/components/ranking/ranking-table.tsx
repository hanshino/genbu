"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, PlusIcon } from "lucide-react";
import { presets, type Weights } from "@/lib/scoring";
import type { ScoredItem } from "@/lib/scoring";
import { itemAttributeNames } from "@/lib/constants/i18n";
import { ItemIcon } from "@/components/common/item-icon";
import type { EntityImage } from "@/lib/queries/images";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PresetChips } from "@/components/ranking/preset-chips";
import { useCompareTray } from "@/lib/hooks/use-compare-tray";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils";
import { COLLAPSE_MD, COLLAPSE_SM } from "./collapse-columns";

export interface RankingRow {
  scored: ScoredItem;
  presetScores: Record<string, number>;
  presetPercentiles: Record<string, number>;
  alignedPresets: readonly string[];
  primaryStrengths: Record<string, number>;
}

type SortKey = "current" | string;

interface Props {
  rows: RankingRow[];
  activePresetId: string | null;
  /** 目前的權重：展開說明拆分數用。 */
  weights?: Weights;
  /** 工具列左邊的狀態文字（件數）。 */
  status?: React.ReactNode;
  highlightId?: number | null;
  limit?: number;
  onShowAll?: () => void;
  showingAll?: boolean;
  iconMap: Map<number, EntityImage>;
}

function useInitialCompactMode() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 768px)");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional SSR-safe hydration of matchMedia default
    setCompact(mq.matches);
  }, []);
  return [compact, setCompact] as const;
}

/** 每項屬性（固定值 + 隨機期望值）× 權重，依貢獻大小排。 */
function breakdown(scored: ScoredItem, weights: Weights) {
  const record = scored.item as unknown as Readonly<Record<string, unknown>>;
  return Object.entries(weights)
    .map(([key, w]) => {
      const raw = record[key];
      const value = (typeof raw === "number" ? raw : 0) + (scored.expectedRandom[key] ?? 0);
      return { key, label: itemAttributeNames[key] ?? key, value, w, part: value * w };
    })
    .filter((p) => p.value !== 0)
    .sort((a, b) => Math.abs(b.part) - Math.abs(a.part));
}

const num = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(1));

/**
 * 自訂權重的排行表。版型跟戰鬥公式那張一樣：名稱下一行屬性摘要、分數畫長條（佔最高分的比例）、
 * 展開看分數怎麼加出來。窄螢幕收掉的欄用 0 寬（見 collapse-columns）。
 */
export function RankingTable({
  rows,
  activePresetId,
  weights,
  status,
  highlightId,
  limit = 30,
  onShowAll,
  showingAll,
  iconMap,
}: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("current");
  const [compact, setCompact] = useInitialCompactMode();
  const [openId, setOpenId] = useState<number | null>(null);
  const tray = useCompareTray();

  const scoreOf = (r: RankingRow) => (sortKey === "current" ? r.scored.score : (r.presetScores[sortKey] ?? 0));
  const sorted = useMemo(() => {
    const key = (r: RankingRow) => (sortKey === "current" ? r.scored.score : (r.presetScores[sortKey] ?? 0));
    return [...rows].sort((a, b) => key(b) - key(a));
  }, [rows, sortKey]);
  // 展開說明拆的是表上顯示的那個分數：照某個預設配方排時，用那個配方的權重。
  const shownWeights = sortKey === "current" ? weights : presets.find((p) => p.id === sortKey)?.weights;

  // 從詳情頁跳過來時，被標記的那件不在前 limit 名也要看得到：接在後面、名次照實際排名。
  const shown = useMemo(() => {
    const ranked = sorted.map((row, i) => ({ row, rank: i + 1 }));
    if (showingAll) return ranked;
    const top = ranked.slice(0, limit);
    const marked = ranked.find((r) => r.row.scored.item.id === highlightId);
    return marked && marked.rank > limit ? [...top, marked] : top;
  }, [sorted, showingAll, limit, highlightId]);
  const maxScore = Math.max(1e-9, ...shown.map((s) => scoreOf(s.row)));
  const columnCount = compact ? 6 : 7;

  const highlightRef = useRef<HTMLTableRowElement>(null);
  const scrolledRef = useRef(false);
  useEffect(() => {
    if (scrolledRef.current || !highlightRef.current) return;
    scrolledRef.current = true;
    highlightRef.current.scrollIntoView({ block: "center" });
  }, [shown]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="text-sm text-muted-foreground" role="status" aria-live="polite">
          {status}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <span id="rank-sort-label">排序</span>
            <Select
              value={sortKey}
              onValueChange={(v) => {
                if (v) setSortKey(v);
              }}
            >
              <SelectTrigger size="sm" aria-labelledby="rank-sort-label">
                <SelectValue>
                  {(val) => {
                    if (val === "current") return "目前配方";
                    if (typeof val !== "string") return null;
                    return presets.find((p) => p.id === val)?.label ?? val;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="current">目前配方</SelectItem>
                {presets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* 窄螢幕的「適合流派」欄本來就收起來，切換沒有意義 */}
          <ToggleGroup
            aria-label="顯示"
            className="hidden md:inline-flex"
            value={[compact ? "compact" : "full"]}
            onValueChange={(v) => {
              if (v[0]) setCompact(v[0] === "compact");
            }}
          >
            <ToggleGroupItem value="compact" className="h-7 px-2.5 text-xs">
              簡潔
            </ToggleGroupItem>
            <ToggleGroupItem value="full" className="h-7 px-2.5 text-xs">
              完整
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-border/60">
        <Table className="table-fixed">
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead className="w-10 py-2">#</TableHead>
              <TableHead className="py-2">名稱</TableHead>
              <TableHead className={cn("py-2 text-right", COLLAPSE_SM)}>
                <span className="hidden sm:inline">等級</span>
              </TableHead>
              <TableHead className="w-24 py-2 text-right sm:w-[26%] sm:text-left">
                {sortKey === "current"
                  ? "分數"
                  : (presets.find((p) => p.id === sortKey)?.label.replace("系列", "") ?? "分數")}
              </TableHead>
              {!compact && (
                <TableHead
                  className="w-0 px-0 py-2 md:w-[8.5rem] md:px-2"
                  title="這件在各流派的分數排到同類前 20%，且該流派的主屬性在同類裡少見，才標上流派；兩個流派不相上下時標「通用」。"
                >
                  <span className="hidden md:inline">適合流派</span>
                </TableHead>
              )}
              <TableHead className={cn("py-2", COLLAPSE_MD)}>
                <span className="sr-only">加入比較</span>
              </TableHead>
              <TableHead className="w-10 py-2">
                <span className="sr-only">展開說明</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map(({ row, rank }) => {
              const { item } = row.scored;
              const isHighlighted = highlightId === item.id;
              const open = openId === item.id;
              const score = scoreOf(row);
              const parts = shownWeights ? breakdown(row.scored, shownWeights) : [];
              const summary = parts
                .slice(0, 3)
                .map((p) => `${p.label} ${p.value > 0 ? "+" : ""}${num(p.value)}`)
                .join(" · ");
              const panelId = `score-${item.id}`;
              return (
                <Fragment key={item.id}>
                  <TableRow
                    ref={isHighlighted ? highlightRef : undefined}
                    aria-current={isHighlighted ? "true" : undefined}
                    className={cn("group", isHighlighted && "bg-mark hover:bg-mark", open && "border-b-0")}
                  >
                    <TableCell className="py-1.5 font-mono tabular-nums text-muted-foreground">{rank}</TableCell>
                    <TableCell className="py-1.5">
                      <Link
                        href={`/items/${item.id}?from=ranking`}
                        className="group/name flex min-h-[44px] min-w-0 items-center gap-2.5 text-foreground focus-visible:outline-none"
                      >
                        <ItemIcon image={iconMap.get(item.id) ?? null} alt={item.name} className="size-8" />
                        <span className="min-w-0">
                          <span className="block truncate group-hover/name:text-primary group-hover/name:underline group-focus-visible/name:text-primary group-focus-visible/name:underline">
                            {item.name}
                          </span>
                          {summary && (
                            <span className="hidden truncate text-xs text-muted-foreground sm:block" title={summary}>
                              {summary}
                            </span>
                          )}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className={cn("py-1.5 text-right font-mono tabular-nums", COLLAPSE_SM)}>
                      <span className="hidden sm:inline">{item.level}</span>
                    </TableCell>
                    <TableCell className="py-1.5">
                      <div className="flex items-center gap-2">
                        <div aria-hidden className="relative hidden h-4 min-w-0 flex-1 sm:block">
                          <span
                            className="absolute top-1 left-0 h-2 rounded-[2px] bg-primary/60"
                            style={{ width: `${Math.max(0, (score / maxScore) * 100)}%` }}
                          />
                        </div>
                        <span className="ml-auto w-12 shrink-0 text-right font-mono font-semibold tabular-nums">
                          {Math.round(score)}
                        </span>
                      </div>
                    </TableCell>
                    {!compact && (
                      <TableCell className="w-0 px-0 py-1.5 md:px-2">
                        <span className="hidden md:inline">
                          <PresetChips
                            percentiles={row.presetPercentiles}
                            primaryStrengths={row.primaryStrengths}
                            alignedPresets={row.alignedPresets}
                            activePresetId={activePresetId ?? (sortKey !== "current" ? sortKey : null)}
                          />
                        </span>
                      </TableCell>
                    )}
                    <TableCell className={cn("py-1.5", COLLAPSE_MD)}>
                      <span className="hidden md:inline">
                        {tray.has(item.id) ? (
                          <Button
                            size="icon"
                            variant="secondary"
                            onClick={() => tray.remove(item.id)}
                            aria-label="移出比較盤"
                            title="移出比較盤"
                            className="size-7"
                          >
                            <CheckIcon className="size-3.5" />
                          </Button>
                        ) : (
                          <Button
                            size="icon"
                            variant="outline"
                            onClick={() => {
                              tray.add(item.id);
                              track("compare_add", { item_id: item.id, source: "ranking" });
                            }}
                            disabled={tray.isFull}
                            aria-label={tray.isFull ? "比較盤已滿" : "加入比較"}
                            title={tray.isFull ? "比較盤已滿（最多 5 件）" : "加入比較"}
                            className="size-7 text-muted-foreground hover:text-foreground disabled:opacity-40"
                          >
                            <PlusIcon className="size-3.5" />
                          </Button>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="py-1.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-9 md:size-7"
                        aria-expanded={open}
                        aria-controls={panelId}
                        aria-label={`${item.name}：分數怎麼來的`}
                        disabled={parts.length === 0}
                        onClick={() => setOpenId(open ? null : item.id)}
                      >
                        <ChevronDownIcon className={cn("size-4 transition-transform duration-200", open && "rotate-180")} />
                      </Button>
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow id={panelId} className={cn("hover:bg-transparent", isHighlighted && "bg-mark hover:bg-mark")}>
                      <TableCell colSpan={columnCount} className="whitespace-normal pt-0 pb-4">
                        <ScoreBreakdown parts={parts} total={score} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
        {!showingAll && sorted.length > limit && onShowAll && (
          <div className="border-t border-border/60 p-2 text-center">
            <Button variant="ghost" size="sm" onClick={onShowAll}>
              顯示全部（{sorted.length} 件）
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreBreakdown({ parts, total }: { parts: ReturnType<typeof breakdown>; total: number }) {
  return (
    <div className="pl-10 text-sm">
      <div className="text-xs text-muted-foreground">分數怎麼來的（隨機屬性用期望值）</div>
      <table className="mt-1 font-mono tabular-nums">
        <tbody>
          {parts.map((p) => (
            <tr key={p.key}>
              <td className="pr-4 font-sans text-muted-foreground">{p.label}</td>
              <td className="pr-2 text-right">{num(p.value)}</td>
              <td className="pr-2 text-muted-foreground">×</td>
              <td className="pr-2 text-right">{p.w}</td>
              <td className="pr-2 text-muted-foreground">=</td>
              <td className="text-right">{num(p.part)}</td>
            </tr>
          ))}
          <tr className="border-t border-border/60">
            <td className="pt-1 pr-4 font-sans">合計</td>
            <td colSpan={4} />
            <td className="pt-1 text-right font-semibold">{Math.round(total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
