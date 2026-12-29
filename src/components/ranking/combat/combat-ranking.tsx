"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDownIcon } from "lucide-react";
import { BUILD_CATEGORIES, BUILDS, CATEGORY_DEFAULT_BUILD, type BuildCategory } from "@/lib/combat-score/builds";
import { COMBAT_LEVELS, COMBAT_SLOTS, type CombatRanking, type CombatSlotKey } from "@/lib/combat-score/ranking-shared";
import type { RankingPool } from "@/lib/constants/item-types";
import type { EntityImage } from "@/lib/queries/images";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LevelRange } from "@/components/ranking/level-range";
import { RankingModeSwitch } from "@/components/ranking/mode-switch";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils";
import { ReferenceCard } from "./reference-card";
import { CombatTable } from "./combat-table";
import { BaseBar, replaceBaseParam } from "../base-pin";
import { matchesObtain, obtainStatus, ObtainToolbar, useObtainFilter, useTopUp, type ObtainMap } from "../obtain";
import { fmt, sectLabel } from "./format";

interface Props {
  ranking: CombatRanking;
  /** 對這個流派 0 分、沒列出來的件數。 */
  zeroCount: number;
  pool: RankingPool;
  highlightId: number | null;
  /** 網址帶的基準（伺服器確認過在這張表上；null = 建議配置那件）。 */
  baseId: number | null;
  iconMap: Map<number, EntityImage>;
  /** 裝備現在能從哪裡拿到。 */
  obtainMap: ObtainMap;
  /** 儲值活動名次獎勵的飾品：預設不列。 */
  topUpIds: number[];
}

/** 部位 key → 網址的 type / slot。 */
const SLOT_PARAMS: Record<CombatSlotKey, { type: string; slot: string | null }> = {
  horse: { type: "HORSE", slot: null },
  wing: { type: "WING", slot: null },
  ornament1: { type: "ORNAMENT", slot: "ORNAMENT_1" },
  ornament2: { type: "ORNAMENT", slot: "ORNAMENT_2" },
  ornament3: { type: "ORNAMENT", slot: "ORNAMENT_3" },
};

export function CombatRankingView({ ranking, zeroCount, pool, highlightId, baseId: urlBaseId, iconMap, obtainMap, topUpIds }: Props) {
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

  // 基準只影響畫面上的比較，不用重算：換基準只改網址（replaceState），不打伺服器。
  // 換流派／等級後伺服器回來的基準（可能因為等級不夠被拿掉）蓋過畫面上的。
  const [baseId, setBaseId] = useState(urlBaseId);
  const [lastUrlBaseId, setLastUrlBaseId] = useState(urlBaseId);
  const rankingKey = `${ranking.buildId}:${ranking.level}:${ranking.slotKey}`;
  const [lastRankingKey, setLastRankingKey] = useState(rankingKey);
  if (urlBaseId !== lastUrlBaseId || rankingKey !== lastRankingKey) {
    setLastUrlBaseId(urlBaseId);
    setLastRankingKey(rankingKey);
    setBaseId(urlBaseId);
  }
  const baseEntry = baseId !== null && baseId !== ranking.referenceItemId ? ranking.entries.find((e) => e.id === baseId) : undefined;
  const changeBase = (id: number | null) => {
    track("ranking_base", { action: id === null ? "reset" : "pin", item_id: id ?? 0, mode: "combat" });
    setBaseId(id);
    replaceBaseParam(id);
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
  const [obtain, setObtain] = useObtainFilter();
  const [topUpOn, setTopUpOn] = useTopUp();
  const topUpSet = useMemo(() => new Set(topUpIds), [topUpIds]);
  const rows = useMemo(
    () =>
      ranking.entries.filter(
        (e) =>
          (e.level >= minLv && e.level <= maxLv && (topUpOn || !topUpSet.has(e.id))) ||
          e.id === highlightId ||
          e.id === baseEntry?.id,
      ),
    [ranking.entries, minLv, maxLv, highlightId, baseEntry?.id, topUpOn, topUpSet],
  );
  const shownCount = rows.filter((e) => matchesObtain(obtainMap.get(e.id), obtain)).length;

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
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[18.5rem_minmax(0,1fr)] lg:gap-x-8">
      <aside className="flex flex-col gap-5 md:sticky md:top-20 md:self-start">
        <div className="flex flex-col gap-3">
          <h1 className="font-heading text-3xl font-bold tracking-tight">裝備排行</h1>
          <RankingModeSwitch
            mode="combat"
            pool={pool}
            carry={{ build: ranking.buildId, lv: String(ranking.level), base: baseEntry ? String(baseEntry.id) : undefined, get: obtain, topup: topUpOn }}
          />
        </div>
        {controls}
        {/* 手機：建議配置收成一行摘要；桌機一直展開。 */}
        <Collapsible className="md:hidden">
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2.5 text-left text-sm">
            <span>
              建議配置
              <span className="ml-2 text-muted-foreground">
                {build.label} · 每下 <span className="font-mono tabular-nums">{fmt(ranking.reference.damage)}</span>
              </span>
            </span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ReferenceCard ranking={ranking} build={build} iconMap={iconMap} baseOverridden={baseEntry !== undefined} showTitle={false} className="mt-2" />
          </CollapsiblePanel>
        </Collapsible>
        <ReferenceCard ranking={ranking} build={build} iconMap={iconMap} baseOverridden={baseEntry !== undefined} className="hidden md:block" />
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
              navigate({ type: p.type, slot: p.slot, highlight: null, base: null }, "slot", next);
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
        <ObtainToolbar
          ids={rows.map((e) => e.id)}
          obtainMap={obtainMap}
          filter={obtain}
          onFilterChange={setObtain}
          topUpCount={topUpIds.length}
          topUp={topUpOn}
          onTopUpChange={setTopUpOn}
        />
        {baseEntry && (
          <BaseBar
            name={baseEntry.name}
            detail={`每下 ${fmt(baseEntry.damage)}`}
            resetLabel="回到建議配置"
            onReset={() => changeBase(null)}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {pending ? "重新計算中" : obtainStatus(obtain, shownCount)}
            {!pending && obtain === "all" && zeroCount > 0 && <span>，另有 {zeroCount} 件對這個流派沒有幫助</span>}
          </p>
          <ul className="flex items-center gap-4 text-xs text-muted-foreground" aria-label="長條圖例">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-3 w-0.5 bg-foreground" />
              {baseEntry ? "基準" : `建議配置的${COMBAT_SLOTS.find((s) => s.key === ranking.slotKey)?.label}`}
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
          {shownCount === 0 ? (
            <div className="rounded-lg border border-dashed border-border/60 px-4 py-10 text-center text-sm text-muted-foreground">
              這個等級範圍沒有{obtain !== "all" && (obtain === "sale" ? "商城販售中、" : "現在拿得到、")}對 {build.label} 有幫助的裝備
            </div>
          ) : (
            <CombatTable
              ranking={ranking}
              rows={rows}
              build={build}
              highlightId={highlightId}
              baseId={baseId}
              onBaseChange={changeBase}
              iconMap={iconMap}
              obtainMap={obtainMap}
              obtainFilter={obtain}
              topUpIds={topUpSet}
            />
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          差幾 % = 其他部位照建議配置，{COMBAT_SLOTS.find((s) => s.key === ranking.slotKey)?.label}換成這件，每下期望傷害比
          {baseEntry ? "基準那件" : "建議配置那件"}多或少多少；按每列的圖釘可以改用那件當基準。只算輸出：假設命中剛好夠打這級怪，再高不加分（{build.skills ? "招式 98% 打中" : "普攻沒重擊時 84% 打中，重擊必中"}）；不算防禦、體力、被動、強化、鑲嵌；取得標籤依客戶端資料整理，沒標的只代表查不到管道；公式為個人整理，僅供參考。
        </p>
      </section>
    </div>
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
