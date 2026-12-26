"use client";

import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import type { BuildDef } from "@/lib/combat-score/builds";
import type { CombatEntry, CombatRanking } from "@/lib/combat-score/ranking-shared";
import type { EntityImage } from "@/lib/queries/images";
import type { SaleSource } from "@/lib/types/mystery";
import { ItemIcon } from "@/components/common/item-icon";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { COLLAPSE_MD, COLLAPSE_SM, COLLAPSE_XL } from "../collapse-columns";
import { SaleCell, SaleLine } from "../sale-source";
import { BasePinButton, MobileBaseAction } from "../base-pin";
import { fmt, gainText, panelChanges, statPreferenceFor, statSummary } from "./format";

/** #、名稱、等級、比基準、基準圖釘、展開（有販售中的裝備時再加一欄）：展開列的 colSpan。 */
const COLUMN_COUNT = 6;

const SLOT_LABELS = { horse: "座騎", wing: "背飾", ornament1: "左飾", ornament2: "中飾", ornament3: "右飾" } as const;

/** 長條與基準線換位置時的動態：只動 transform。 */
const BAR_MOTION = "transition-transform duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none";

interface Props {
  ranking: CombatRanking;
  rows: CombatEntry[];
  build: BuildDef;
  highlightId: number | null;
  /** 使用者挑的基準（null = 建議配置那件）。 */
  baseId?: number | null;
  onBaseChange?: (id: number | null) => void;
  iconMap: Map<number, EntityImage>;
  limit?: number;
  /** 商城販售中的禮盒開得到的裝備；這個部位一件都沒有時不出現那一欄。 */
  saleMap?: Map<number, SaleSource>;
  /** 只列販售中的（名次照全部裝備排）。 */
  saleOnly?: boolean;
}

const NO_SALE: Map<number, SaleSource> = new Map();

/**
 * 每列跟基準那件比，每下期望傷害差幾 %（佔基準那件的每下傷害）。
 * 沒有基準那件（這個部位建議配置空著）時，退回跟空著比（gain 本身）。
 */
export function deltaToBase(row: CombatEntry, base: CombatEntry | null): number {
  return base ? (row.damage - base.damage) / base.damage : row.gain;
}

/**
 * 排行表。每列的長條畫在同一條「比基準差幾 %」軸上，基準那件的位置畫一條直線（基準線）：
 * 比它好的往右、比它差的往左，長度就是差距。基準預設是建議配置那件，按圖釘可以換成任一件。
 * 換流派或等級時，列從舊名次滑到新名次（FLIP），看得出誰升誰降；換基準時名次不變，長條滑到新位置。
 */
export function CombatTable({ ranking, rows, build, highlightId, baseId = null, onBaseChange, iconMap, limit = 30, saleMap = NO_SALE, saleOnly = false }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const hasSale = saleMap.size > 0;
  const refId = ranking.referenceItemId;
  const picked = baseId !== null ? ranking.entries.find((e) => e.id === baseId) : undefined;
  const base = picked ?? ranking.entries.find((e) => e.id === refId) ?? null;
  const custom = picked !== undefined && picked.id !== refId;
  // 名次清單只需要基準的編號（數字）：不用物件當 useMemo 的依賴。
  const baseKey = picked !== undefined ? baseId : refId !== null && ranking.entries.some((e) => e.id === refId) ? refId : null;

  // 前 limit 名，加上不在裡面的基準那件、建議配置那件與標記的那件（名次照實際排名）。
  const shown = useMemo(() => {
    // 同分同名次（3、3、3、6）：rows 已由高到低排。
    const ranked: { row: CombatEntry; rank: number }[] = [];
    rows.forEach((row, i) => {
      const prev = ranked[i - 1];
      ranked.push({ row, rank: prev && Math.abs(prev.row.gain - row.gain) < 1e-9 ? prev.rank : i + 1 });
    });
    if (saleOnly) return ranked.filter((r) => saleMap.has(r.row.id));
    if (showAll) return ranked;
    const top = ranked.slice(0, limit);
    const extra = ranked
      .slice(limit)
      .filter((r) => r.row.id === refId || r.row.id === highlightId || r.row.id === baseKey);
    return [...top, ...extra];
  }, [rows, showAll, limit, refId, highlightId, baseKey, saleOnly, saleMap]);

  // 長條的軸：列出來的這些件（加上基準線 0）從最低到最高的差距，兩端留一點邊。
  const deltas = [0, ...shown.map((s) => deltaToBase(s.row, base))];
  const lo = Math.min(...deltas);
  const span = Math.max(Math.max(...deltas) - lo, 1e-9);
  const pos = (g: number) => 4 + ((g - lo) / span) * 92;
  const linePct = pos(0);

  const bodyRef = useRef<HTMLTableSectionElement>(null);
  useFlip(bodyRef, shown);

  const highlightRef = useRef<HTMLTableRowElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !highlightRef.current) return;
    scrolled.current = true;
    highlightRef.current.scrollIntoView({ block: "center" });
  }, [shown]);

  const slotLabel = SLOT_LABELS[ranking.slotKey];
  const baseLabel = custom ? base!.name : "建議配置那件";
  const pin = (id: number) => onBaseChange?.(id === refId ? null : id);
  const reset = () => onBaseChange?.(null);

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
            {hasSale && (
              <TableHead className={cn("py-2", COLLAPSE_XL)}>
                <span className="hidden xl:inline">販售中</span>
              </TableHead>
            )}
            <TableHead className={cn("w-36 truncate py-2 sm:w-[44%]", hasSale && "xl:w-[32%]")}>
              {custom ? (
                <>
                  比 <span className="font-semibold text-foreground">{base!.name}</span>
                </>
              ) : (
                "比建議配置"
              )}
            </TableHead>
            <TableHead className={cn("py-2", COLLAPSE_MD)}>
              <span className="sr-only">基準</span>
            </TableHead>
            <TableHead className="w-10 py-2">
              <span className="sr-only">展開說明</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={bodyRef}>
          {shown.map(({ row, rank }) => {
            const isBase = row.id === baseKey;
            const isRef = row.id === refId;
            const isMarked = row.id === highlightId;
            const open = openId === row.id;
            const delta = deltaToBase(row, base);
            const from = pos(Math.min(delta, 0));
            const width = Math.abs(pos(delta) - linePct);
            const stats = statSummary(row.stats, statPreferenceFor(build))
              .map((s) => `${s.label} ${s.value > 0 ? "+" : ""}${s.value}`)
              .join(" · ");
            const panelId = `why-${row.id}`;
            // 換過基準時，建議配置那件的標籤改成淡色：還看得出原本的參考在哪，但不搶基準列。
            const refTag = custom ? "text-muted-foreground" : "text-gilt-foreground";
            return (
              <Fragment key={row.id}>
                <TableRow
                  data-flip-id={row.id}
                  ref={isMarked ? highlightRef : undefined}
                  aria-current={isMarked ? "true" : undefined}
                  className={cn(
                    "group",
                    isBase && "bg-gilt hover:bg-gilt",
                    isMarked && !isBase && "bg-mark hover:bg-mark",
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
                            <span
                              className={cn(
                                "hidden h-5 shrink-0 items-center rounded-full border px-2 text-xs font-medium sm:inline-flex",
                                custom ? "border-border font-normal" : "border-gilt-foreground/40",
                                refTag,
                              )}
                            >
                              建議配置
                            </span>
                          )}
                        </span>
                        {isRef && <span className={cn("block text-xs font-medium sm:hidden", refTag)}>建議配置</span>}
                        {stats && (
                          <span className="hidden truncate text-xs text-muted-foreground sm:block" title={stats}>
                            {stats}
                          </span>
                        )}
                        <SaleLine source={saleMap.get(row.id)} className="xl:hidden" />
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className={cn("py-1.5 text-right font-mono tabular-nums", COLLAPSE_SM)}>
                    <span className="hidden sm:inline">{row.level}</span>
                  </TableCell>
                  {hasSale && (
                    <TableCell className={cn("py-1.5", COLLAPSE_XL)}>
                      <SaleCell source={saleMap.get(row.id)} />
                    </TableCell>
                  )}
                  <TableCell className="py-1.5">
                    <div className="flex items-center gap-2">
                      <div
                        className="relative h-4 min-w-0 flex-1 overflow-x-clip"
                        role="img"
                        aria-label={isBase ? "基準那件" : `比${baseLabel}${delta >= 0 ? "多" : "少"} ${gainText(Math.abs(delta))}`}
                      >
                        <span
                          className={cn(
                            "pointer-events-none absolute top-1 left-0 h-2 w-full origin-left rounded-[2px]",
                            BAR_MOTION,
                            delta >= 0 ? "bg-celadon-ink" : "bg-muted-foreground/50",
                          )}
                          style={{ transform: `translateX(${from}%) scaleX(${width / 100})` }}
                        />
                        <span
                          aria-hidden
                          className={cn("pointer-events-none absolute inset-x-0 -top-1 -bottom-1", BAR_MOTION)}
                          style={{ transform: `translateX(${linePct}%)` }}
                        >
                          <span className="absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 bg-foreground" />
                        </span>
                      </div>
                      <span
                        aria-hidden
                        className={cn(
                          "w-14 shrink-0 text-right font-mono text-sm font-semibold tabular-nums",
                          isBase ? "text-gilt-foreground" : delta > 0 ? "text-celadon-ink" : "text-foreground/75",
                        )}
                      >
                        {isBase ? "基準" : gainText(delta)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className={cn("py-1.5", COLLAPSE_MD)}>
                    <span className="hidden md:inline">
                      <BasePinButton
                        name={row.name}
                        isBase={isBase}
                        canReset={custom}
                        onPin={() => pin(row.id)}
                        onReset={reset}
                      />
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
                  <TableRow id={panelId} className={cn("hover:bg-transparent", isBase && "bg-gilt hover:bg-gilt")}>
                    <TableCell colSpan={COLUMN_COUNT + (hasSale ? 1 : 0)} className="whitespace-normal pt-0 pb-4">
                      <MobileBaseAction
                        isBase={isBase}
                        canReset={custom}
                        resetLabel="回到建議配置"
                        onPin={() => pin(row.id)}
                        onReset={reset}
                      />
                      <WhyPanel ranking={ranking} row={row} base={base} custom={custom} build={build} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
      {!saleOnly && !showAll && rows.length > limit && (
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
 * 展開說明：跟基準那件比（把基準那件換成這件，每下傷害與面板怎麼變）。
 * 基準那件自己那一列（或這個部位沒有基準那件），改成跟空著比，說明這一格本身值多少。
 */
function WhyPanel({
  ranking,
  row,
  base,
  custom,
  build,
}: {
  ranking: CombatRanking;
  row: CombatEntry;
  base: CombatEntry | null;
  custom: boolean;
  build: BuildDef;
}) {
  const vsEmpty = !base || row.id === base.id;
  const slotLabel = SLOT_LABELS[ranking.slotKey];
  const before = vsEmpty ? ranking.empty : { damage: base.damage, panel: base.panel };
  const changes = panelChanges(before.panel, row.panel);
  const delta = vsEmpty ? row.gain : deltaToBase(row, base);
  // 命中提示講的是「基準配置」的命中：建議配置，或建議配置換上使用者挑的那件。
  const hitPanel = base?.panel ?? ranking.reference.panel;
  const notes: string[] = [];
  if ((row.stats.hit ?? 0) > 0) {
    notes.push(
      `命中不加分：預設打得中。${custom ? `用${base!.name}時` : "建議配置"}命中 ${fmt(hitPanel.hit)}，打這級怪要 ${fmt(ranking.reference.hitNeed)}。`,
    );
  }
  if ((row.stats.critical ?? 0) > 0 && build.skills) notes.push("重擊只影響普攻，技能流不加分。");
  return (
    <div className="mt-1 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-[auto_1fr] md:mt-0 md:pl-10">
      <dl className="grid grid-cols-[auto_auto] content-start justify-start gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{vsEmpty ? "這一格" : custom ? "換掉基準的" : "換掉建議的"}</dt>
        <dd>{vsEmpty ? `${slotLabel}空著 → ${row.name}` : `${base.name} → ${row.name}`}</dd>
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
          {vsEmpty ? `拿${slotLabel}空著比，其他部位照建議配置。` : `其他部位照建議配置，只換${slotLabel}。`}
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
