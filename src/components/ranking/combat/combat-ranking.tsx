"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDownIcon } from "lucide-react";
import { BUILD_CATEGORIES, BUILDS, CATEGORY_DEFAULT_BUILD, type BuildCategory } from "@/lib/combat-score/builds";
import { COMBAT_LEVELS, COMBAT_SLOTS, type CombatRanking, type CombatSlotKey } from "@/lib/combat-score/ranking-shared";
import { rankingPoolParams, type RankingPool } from "@/lib/constants/item-types";
import type { EntityImage } from "@/lib/queries/images";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LevelRange } from "@/components/ranking/level-range";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils";
import { ReferenceCard } from "./reference-card";
import { CombatTable } from "./combat-table";
import { fmt, sectLabel } from "./format";

interface Props {
  ranking: CombatRanking;
  /** 對這個流派 0 分、沒列出來的件數。 */
  zeroCount: number;
  pool: RankingPool;
  highlightId: number | null;
  iconMap: Map<number, EntityImage>;
}

/** 部位 key → 網址的 type / slot。 */
const SLOT_PARAMS: Record<CombatSlotKey, { type: string; slot: string | null }> = {
  horse: { type: "HORSE", slot: null },
  wing: { type: "WING", slot: null },
  ornament1: { type: "ORNAMENT", slot: "ORNAMENT_1" },
  ornament2: { type: "ORNAMENT", slot: "ORNAMENT_2" },
  ornament3: { type: "ORNAMENT", slot: "ORNAMENT_3" },
};

export function CombatRankingView({ ranking, zeroCount, pool, highlightId, iconMap }: Props) {
  const router = useRouter();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const build = BUILDS.find((b) => b.id === ranking.buildId)!;
  const categoryBuilds = BUILDS.filter((b) => b.category === build.category);

  const navigate = (patch: Record<string, string | null>, control: string, value: string) => {
    track("ranking_change", { control, value });
    const params = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) params.delete(k);
      else params.set(k, v);
    }
    startTransition(() => router.replace(`/ranking?${params.toString()}`, { scroll: false }));
  };

  const levels = ranking.entries.map((e) => e.level);
  const absoluteMin = levels.length ? Math.min(...levels) : 1;
  const absoluteMax = ranking.level;
  const [minLv, setMinLv] = useState(absoluteMin);
  const [maxLv, setMaxLv] = useState(absoluteMax);
  // 換等級或部位後，裝備池的範圍變了：篩選跟著重設（React 建議的「render 時比對前一個值」寫法）。
  const poolKey = `${ranking.slotKey}:${ranking.level}`;
  const [lastPoolKey, setLastPoolKey] = useState(poolKey);
  if (poolKey !== lastPoolKey) {
    setLastPoolKey(poolKey);
    setMinLv(absoluteMin);
    setMaxLv(absoluteMax);
  }
  const rows = useMemo(
    () => ranking.entries.filter((e) => (e.level >= minLv && e.level <= maxLv) || e.id === highlightId),
    [ranking.entries, minLv, maxLv, highlightId],
  );

  const controls = (
    <div className="grid grid-cols-2 gap-x-3 gap-y-3 md:grid-cols-1">
      <Field label="類型">
        <Select
          value={build.category}
          onValueChange={(v) => {
            if (!v || v === build.category) return;
            const id = CATEGORY_DEFAULT_BUILD[v as BuildCategory];
            navigate({ build: id }, "category", v);
          }}
        >
          <SelectTrigger className="w-full" aria-label="類型">
            <SelectValue>{(v) => BUILD_CATEGORIES.find((c) => c.id === v)?.label ?? ""}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {BUILD_CATEGORIES.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
                <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">
                  {BUILDS.filter((b) => b.category === c.id).length}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="流派">
        <Select
          value={build.id}
          onValueChange={(v) => {
            if (!v || v === build.id) return;
            navigate({ build: String(v) }, "build", String(v));
          }}
        >
          <SelectTrigger className="w-full" aria-label="流派">
            <SelectValue>
              {(v) => {
                const b = BUILDS.find((x) => x.id === v);
                return b ? `${sectLabel(b)} · ${b.label}` : "";
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {categoryBuilds.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {sectLabel(b)} · {b.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="角色等級">
        <Select
          value={String(ranking.level)}
          onValueChange={(v) => {
            if (!v || Number(v) === ranking.level) return;
            navigate({ lv: String(v) }, "level", String(v));
          }}
        >
          <SelectTrigger className="w-full font-mono tabular-nums" aria-label="角色等級">
            <SelectValue>{(v) => `Lv ${v}`}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {COMBAT_LEVELS.map((l) => (
              <SelectItem key={l} value={String(l)} className="font-mono tabular-nums">
                Lv {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="目標">
        <div className="flex h-8 items-center text-sm">
          Lv{ranking.target.minLevel}–{ranking.target.maxLevel} 代表怪
        </div>
      </Field>
    </div>
  );

  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-[18.5rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-5 md:sticky md:top-20 md:self-start">
        <h1 className="font-heading text-3xl font-bold tracking-tight">裝備排行</h1>
        {controls}
        {/* 手機：參考角色收成一行摘要；桌機一直展開。 */}
        <Collapsible className="md:hidden">
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2.5 text-left text-sm">
            <span>
              參考角色
              <span className="ml-2 text-muted-foreground">
                {build.label} · 每下 <span className="font-mono tabular-nums">{fmt(ranking.reference.damage)}</span>
              </span>
            </span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ReferenceCard ranking={ranking} build={build} iconMap={iconMap} showTitle={false} className="mt-2" />
          </CollapsiblePanel>
        </Collapsible>
        <ReferenceCard ranking={ranking} build={build} iconMap={iconMap} className="hidden md:block" />
        <WeightsLink pool={pool} className="hidden md:inline-block" />
      </aside>

      <section aria-label="排行" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleGroup
            aria-label="部位"
            value={[ranking.slotKey]}
            onValueChange={(v) => {
              const next = v[0] as CombatSlotKey | undefined;
              if (!next || next === ranking.slotKey) return;
              const p = SLOT_PARAMS[next];
              navigate({ type: p.type, slot: p.slot, highlight: null }, "slot", next);
            }}
            className="w-full sm:w-auto"
          >
            {COMBAT_SLOTS.map((s) => (
              <ToggleGroupItem key={s.key} value={s.key} className="h-10 flex-1 px-4 sm:flex-none md:h-8">
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {/* 手機上不放：角色等級已經限制了最高等級，省下首屏給排行。 */}
          <div className="hidden sm:block">
            <LevelRange
              inline
              label="裝備等級"
              min={minLv}
              max={maxLv}
              absoluteMin={absoluteMin}
              absoluteMax={absoluteMax}
              onChange={({ min, max }) => {
                setMinLv(min);
                setMaxLv(max);
              }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {pending ? "重新計算中" : `${rows.length} 件`}
            {!pending && zeroCount > 0 && <span>，另有 {zeroCount} 件對這個流派沒有幫助</span>}
          </p>
          <ul className="flex items-center gap-4 text-xs text-muted-foreground" aria-label="長條圖例">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-3 w-0.5 bg-foreground" />
              參考裝備
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-4 rounded-[2px] bg-celadon-ink" />
              比它好
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-4 rounded-[2px] bg-muted-foreground/50" />
              比它差
            </li>
          </ul>
        </div>
        <div className={cn("transition-opacity duration-200", pending && "opacity-50")} aria-busy={pending}>
          {rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/60 px-4 py-10 text-center text-sm text-muted-foreground">
              這個等級範圍沒有對 {build.label} 有幫助的裝備
            </div>
          ) : (
            <CombatTable ranking={ranking} rows={rows} build={build} highlightId={highlightId} iconMap={iconMap} />
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          「比空著」= 這個部位換上這件比空著，每下期望傷害多幾 %，以參考角色的傷害為分母；「比參考裝備」是跟參考角色身上那件的差。假設打得中（命中不加分），不算被動、強化、鑲嵌；公式為個人整理，僅供參考。
        </p>
        <WeightsLink pool={pool} className="md:hidden" />
      </section>
    </div>
  );
}

function WeightsLink({ pool, className }: { pool: RankingPool; className?: string }) {
  return (
    <Link
      href={`/ranking?${rankingPoolParams(pool)}&mode=weights`}
      className={cn("text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground", className)}
    >
      改用自訂權重排
    </Link>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}
