"use client";

import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, PlusIcon } from "lucide-react";
import type { BuildDef } from "@/lib/combat-score/builds";
import type { CombatEntry, CombatRanking } from "@/lib/combat-score/ranking-shared";
import type { EntityImage } from "@/lib/queries/images";
import { ItemIcon } from "@/components/common/item-icon";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCompareTray } from "@/lib/hooks/use-compare-tray";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils";
import { COLLAPSE_MD, COLLAPSE_SM } from "../collapse-columns";
import { fmt, gainText, panelChanges, statPreferenceFor, statSummary } from "./format";

/** #、名稱、等級、比建議配置、加入比較、展開：展開列的 colSpan。 */
const COLUMN_COUNT = 6;

interface Props {
  ranking: CombatRanking;
  rows: CombatEntry[];
  build: BuildDef;
  highlightId: number | null;
  iconMap: Map<number, EntityImage>;
  limit?: number;
}

/**
 * 排行表。每列的長條畫在同一條提升 % 軸上，參考裝備那件的位置畫一條直線（基準線）：
 * 比它好的往右、比它差的往左，長度就是差距。
 * 換流派或等級時，列從舊名次滑到新名次（FLIP），看得出誰升誰降。
 */
export function CombatTable({ ranking, rows, build, highlightId, iconMap, limit = 30 }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const refId = ranking.referenceItemId;
  const refGain = ranking.entries.find((e) => e.id === refId)?.gain ?? 0;

  // 前 limit 名，加上不在裡面的基準線那件與標記的那件（名次照實際排名）。
  const shown = useMemo(() => {
    // 同分同名次（3、3、3、6）：rows 已由高到低排。
    const ranked: { row: CombatEntry; rank: number }[] = [];
    rows.forEach((row, i) => {
      const prev = ranked[i - 1];
      ranked.push({ row, rank: prev && Math.abs(prev.row.gain - row.gain) < 1e-9 ? prev.rank : i + 1 });
    });
    if (showAll) return ranked;
    const top = ranked.slice(0, limit);
    const extra = ranked
      .slice(limit)
      .filter((r) => r.row.id === refId || r.row.id === highlightId);
    return [...top, ...extra];
  }, [rows, showAll, limit, refId, highlightId]);

  // 長條的軸：列出來的這些件（加上基準線）從最低到最高的提升 %，兩端留一點邊。
  const gains = [refGain, ...shown.map((s) => s.row.gain)];
  const lo = Math.min(...gains);
  const span = Math.max(Math.max(...gains) - lo, 1e-9);
  const pos = (g: number) => 4 + ((g - lo) / span) * 92;
  const linePct = pos(refGain);

  const bodyRef = useRef<HTMLTableSectionElement>(null);
  useFlip(bodyRef, shown);

  const highlightRef = useRef<HTMLTableRowElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !highlightRef.current) return;
    scrolled.current = true;
    highlightRef.current.scrollIntoView({ block: "center" });
  }, [shown]);

  const tray = useCompareTray();
  const slotLabel = { horse: "座騎", wing: "背飾", ornament1: "左飾", ornament2: "中飾", ornament3: "右飾" }[ranking.slotKey];

  return (
    <div className="overflow-hidden rounded-lg border border-border/60">
      <Table className="table-fixed">
        <TableHeader className="bg-muted/40">
          <TableRow>
            <TableHead className="w-10 py-2">#</TableHead>
            <TableHead className="py-2">{slotLabel}</TableHead>
            <TableHead className={cn("py-2 text-right", COLLAPSE_SM)}>
              <span className="hidden sm:inline">等級</span>
            </TableHead>
            <TableHead className="w-36 py-2 sm:w-[44%]">比建議配置</TableHead>
            <TableHead className={cn("py-2", COLLAPSE_MD)}>
              <span className="sr-only">加入比較</span>
            </TableHead>
            <TableHead className="w-10 py-2">
              <span className="sr-only">展開說明</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={bodyRef}>
          {shown.map(({ row, rank }) => {
            const isRef = row.id === refId;
            const isMarked = row.id === highlightId;
            const open = openId === row.id;
            const delta = row.gain - refGain;
            const from = pos(Math.min(row.gain, refGain));
            const width = Math.abs(pos(row.gain) - linePct);
            const stats = statSummary(row.stats, statPreferenceFor(build))
              .map((s) => `${s.label} ${s.value > 0 ? "+" : ""}${s.value}`)
              .join(" · ");
            const panelId = `why-${row.id}`;
            return (
              <Fragment key={row.id}>
                <TableRow
                  data-flip-id={row.id}
                  ref={isMarked ? highlightRef : undefined}
                  aria-current={isMarked ? "true" : undefined}
                  className={cn(
                    "group",
                    isRef && "bg-gilt hover:bg-gilt",
                    isMarked && !isRef && "bg-mark hover:bg-mark",
                    open && "border-b-0",
                  )}
                >
                  <TableCell className="py-1.5 font-mono tabular-nums text-muted-foreground">{rank}</TableCell>
                  <TableCell className="py-1.5">
                    <Link
                      href={`/items/${row.id}?from=ranking`}
                      className="group/name flex min-h-[44px] min-w-0 items-center gap-2.5 text-foreground focus-visible:outline-none"
                    >
                      <ItemIcon image={iconMap.get(row.id) ?? null} alt="" className="size-8" />
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate group-hover/name:text-primary group-hover/name:underline group-focus-visible/name:text-primary group-focus-visible/name:underline">
                            {row.name}
                          </span>
                          {isRef && (
                            <span className="hidden h-5 shrink-0 items-center rounded-full border border-gilt-foreground/40 px-2 text-xs font-medium text-gilt-foreground sm:inline-flex">
                              建議配置
                            </span>
                          )}
                        </span>
                        {isRef && <span className="block text-xs font-medium text-gilt-foreground sm:hidden">建議配置</span>}
                        {stats && (
                          <span className="hidden truncate text-xs text-muted-foreground sm:block" title={stats}>
                            {stats}
                          </span>
                        )}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className={cn("py-1.5 text-right font-mono tabular-nums", COLLAPSE_SM)}>
                    <span className="hidden sm:inline">{row.level}</span>
                  </TableCell>
                  <TableCell className="py-1.5">
                    <div className="flex items-center gap-2">
                    <div
                      className="relative h-4 min-w-0 flex-1"
                      role="img"
                      aria-label={isRef ? "建議配置那件" : `比建議配置那件${delta >= 0 ? "多" : "少"} ${gainText(Math.abs(delta))}`}
                    >
                      <span
                        className={cn(
                          "absolute top-1 h-2 rounded-[2px]",
                          delta >= 0 ? "bg-celadon-ink" : "bg-muted-foreground/50",
                        )}
                        style={{ left: `${from}%`, width: `${width}%` }}
                      />
                      <span
                        aria-hidden
                        className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 bg-foreground"
                        style={{ left: `${linePct}%` }}
                      />
                    </div>
                    <span
                      aria-hidden
                      className={cn(
                        "w-14 shrink-0 text-right font-mono text-sm font-semibold tabular-nums",
                        isRef ? "text-gilt-foreground" : delta > 0 ? "text-celadon-ink" : "text-foreground/75",
                      )}
                    >
                      {isRef ? "基準" : gainText(delta)}
                    </span>
                    </div>
                  </TableCell>
                  <TableCell className={cn("py-1.5", COLLAPSE_MD)}>
                    <span className="hidden md:inline">
                    {tray.has(row.id) ? (
                      <Button size="icon" variant="secondary" className="size-7" aria-label="移出比較盤" title="移出比較盤" onClick={() => tray.remove(row.id)}>
                        <CheckIcon className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        size="icon"
                        variant="outline"
                        className="size-7 text-muted-foreground hover:text-foreground disabled:opacity-40"
                        disabled={tray.isFull}
                        aria-label={tray.isFull ? "比較盤已滿" : "加入比較"}
                        title={tray.isFull ? "比較盤已滿（最多 5 件）" : "加入比較"}
                        onClick={() => {
                          tray.add(row.id);
                          track("compare_add", { item_id: row.id, source: "ranking" });
                        }}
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
                      aria-label={`${row.name}：為什麼是這個分數`}
                      onClick={() => setOpenId(open ? null : row.id)}
                    >
                      <ChevronDownIcon className={cn("size-4 transition-transform duration-200", open && "rotate-180")} />
                    </Button>
                  </TableCell>
                </TableRow>
                {open && (
                  <TableRow id={panelId} className={cn("hover:bg-transparent", isRef && "bg-gilt hover:bg-gilt")}>
                    <TableCell colSpan={COLUMN_COUNT} className="whitespace-normal pt-0 pb-4">
                      <WhyPanel ranking={ranking} row={row} refGain={refGain} build={build} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
      {!showAll && rows.length > limit && (
        <div className="border-t border-border/60 p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            顯示全部（{rows.length} 件）
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * 展開說明：跟建議配置那件比（換掉它，每下傷害與面板怎麼變）。
 * 建議配置那件自己那一列，改成跟空著比，說明這一格本身值多少。
 */
function WhyPanel({ ranking, row, refGain, build }: { ranking: CombatRanking; row: CombatEntry; refGain: number; build: BuildDef }) {
  const isRef = row.id === ranking.referenceItemId;
  const refName = ranking.entries.find((e) => e.id === ranking.referenceItemId)?.name;
  const slotLabel = { horse: "座騎", wing: "背飾", ornament1: "左飾", ornament2: "中飾", ornament3: "右飾" }[ranking.slotKey];
  const before = isRef ? ranking.empty : { damage: ranking.reference.damage, panel: ranking.reference.panel };
  const changes = panelChanges(before.panel, row.panel);
  const delta = isRef ? row.gain : row.gain - refGain;
  const notes: string[] = [];
  if ((row.stats.hit ?? 0) > 0) {
    notes.push(
      `命中不加分：預設打得中。建議配置命中 ${fmt(ranking.reference.panel.hit)}，打這級怪要 ${fmt(ranking.reference.hitNeed)}。`,
    );
  }
  if ((row.stats.critical ?? 0) > 0 && build.skills) notes.push("重擊只影響普攻，技能流不加分。");
  return (
    <div className="grid gap-x-8 gap-y-3 pl-10 text-sm sm:grid-cols-[auto_1fr]">
      <dl className="grid grid-cols-[auto_auto] content-start gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{isRef ? "這一格" : "換掉建議的"}</dt>
        <dd>{isRef ? `${slotLabel}空著 → ${row.name}` : `${refName ?? "空著"} → ${row.name}`}</dd>
        <dt className="text-muted-foreground">主力</dt>
        <dd>{row.skill ?? "普攻"}</dd>
        <dt className="text-muted-foreground">每下傷害</dt>
        <dd className="font-mono tabular-nums">
          {fmt(before.damage)} → {fmt(row.damage)}
          <span className={cn("ml-2", delta > 1e-9 ? "text-celadon-ink" : "text-muted-foreground")}>{gainText(delta)}</span>
        </dd>
      </dl>
      <div className="space-y-2">
        {changes.length > 0 ? (
          <dl className="grid grid-cols-[auto_auto] justify-start gap-x-4 gap-y-1">
            {changes.map((c) => (
              <Fragment key={c.label}>
                <dt className="text-muted-foreground">{c.label}</dt>
                <dd className="font-mono tabular-nums">
                  {fmt(c.before)} → {fmt(c.after)}
                </dd>
              </Fragment>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground">面板沒有變化。</p>
        )}
        {notes.map((n) => (
          <p key={n} className="text-muted-foreground">
            {n}
          </p>
        ))}
        <p className="text-xs text-muted-foreground">
          {isRef ? `拿${slotLabel}空著比，其他部位照建議配置。` : `其他部位照建議配置，只換${slotLabel}。`}
        </p>
      </div>
    </div>
  );
}

/**
 * FLIP：每次 render 後記下各列的位置；下一次資料換了（換流派／等級），先把列放回舊位置再滑到新位置。
 * 新出現的列淡入。prefers-reduced-motion 時不動。
 */
function useFlip(bodyRef: React.RefObject<HTMLTableSectionElement | null>, deps: unknown) {
  const last = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const rowsEl = Array.from(body.querySelectorAll<HTMLElement>("tr[data-flip-id]"));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const prev = last.current;
    const next = new Map<string, number>();
    for (const el of rowsEl) next.set(el.dataset.flipId!, el.getBoundingClientRect().top);
    if (!reduce && prev.size > 0) {
      for (const el of rowsEl) {
        const id = el.dataset.flipId!;
        const before = prev.get(id);
        const after = next.get(id)!;
        if (before === undefined) {
          el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
        } else if (Math.abs(before - after) > 1) {
          el.animate([{ transform: `translateY(${before - after}px)` }, { transform: "translateY(0)" }], {
            duration: 420,
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          });
        }
      }
    }
    last.current = next;
    // 捲動後位置會變：只比較資料換了之後的那一次，所以捲動時更新紀錄。
    const onScroll = () => {
      const m = new Map<string, number>();
      for (const el of rowsEl) m.set(el.dataset.flipId!, el.getBoundingClientRect().top);
      last.current = m;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [bodyRef, deps]);
}
