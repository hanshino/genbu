"use client";

import { startTransition, useCallback, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { unpackRankingItems, type PackedRankingItem } from "@/lib/ranking-payload";
import type { EntityImage } from "@/lib/queries/images";
import type { ItemRand } from "@/lib/types/item";
import {
  scoreItem,
  presets,
  getPresetById,
  groupRandsByItemId,
  expectedRandom,
  scoreWithShared,
  PRESET_PRIMARY_STATS,
  type Weights,
} from "@/lib/scoring";
import type { RankingPool } from "@/lib/constants/item-types";
import { itemAttributeNames } from "@/lib/constants/i18n";
import { ChevronDownIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { RankingModeSwitch } from "@/components/ranking/mode-switch";
import { useCustomPresets } from "@/lib/hooks/use-custom-presets";
import { PresetSelector, type PresetSelection } from "@/components/ranking/preset-selector";
import { WeightEditor } from "@/components/ranking/weight-editor";
import { LevelRange } from "@/components/ranking/level-range";
import { ThresholdFilters } from "@/components/ranking/threshold-filters";
import { THRESHOLD_KEYS as thresholdKeys, type Thresholds } from "@/lib/constants/ranking";
import { RankingTable, type RankingRow } from "@/components/ranking/ranking-table";
import { BaseBar, replaceBaseParam } from "@/components/ranking/base-pin";
import { matchesObtain, obtainStatus, ObtainToolbar, useObtainFilter, useTopUp, type ObtainMap } from "@/components/ranking/obtain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { track } from "@/lib/analytics/track";
import {
  Dialog,
  DialogCloseButton,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  pool: RankingPool;
  /** 0 值欄位省略的精簡裝備池（見 ranking-payload），進來先解包 */
  items: PackedRankingItem[];
  rands: ItemRand[];
  iconMap: Map<number, EntityImage>;
  /** 裝備現在能從哪裡拿到。 */
  obtainMap: ObtainMap;
  /** 儲值活動名次獎勵的飾品：預設不列。 */
  topUpIds: number[];
  /** 切回戰鬥公式模式時要帶回去的流派、角色等級。 */
  carry?: { build?: string; lv?: string };
  /** 網址帶的基準（不在這個裝備池就當沒帶）。 */
  initialBaseId?: number | null;
}

/** 五個部位分頁（跟戰鬥公式模式同一排）→ 網址的 type / slot。 */
const POOL_SLOTS = [
  { key: "horse", label: "座騎", type: "HORSE", slot: null },
  { key: "wing", label: "背飾", type: "WING", slot: null },
  { key: "ornament1", label: "左飾", type: "ORNAMENT", slot: "ORNAMENT_1" },
  { key: "ornament2", label: "中飾", type: "ORNAMENT", slot: "ORNAMENT_2" },
  { key: "ornament3", label: "右飾", type: "ORNAMENT", slot: "ORNAMENT_3" },
] as const;

function slotKeyOf(pool: RankingPool): string {
  return POOL_SLOTS.find((s) => s.type === pool.type && (s.slot === null || s.slot === pool.slot))?.key ?? "horse";
}

// Parse `weights` query param formatted as `key:val,key:val`
function parseWeights(raw: string | null): Weights | null {
  if (!raw) return null;
  const out: Weights = {};
  for (const pair of raw.split(",")) {
    const [k, v] = pair.split(":");
    if (!k) continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function serializeWeights(w: Weights): string {
  return Object.entries(w)
    .map(([k, v]) => `${k}:${v}`)
    .join(",");
}

function resolveInitialSelection(
  urlWeights: Weights | null,
  initialPresetId: string,
): PresetSelection {
  if (urlWeights) return { kind: "ad-hoc" };
  if (getPresetById(initialPresetId)) return { kind: "builtin", id: initialPresetId };
  return { kind: "ad-hoc" };
}

export function RankingClient({ pool, items: packedItems, rands, iconMap, obtainMap, topUpIds, carry, initialBaseId = null }: Props) {
  const { type } = pool;
  const items = useMemo(() => unpackRankingItems(packedItems), [packedItems]);
  const router = useRouter();
  const search = useSearchParams();

  const urlWeights = parseWeights(search.get("weights"));
  const initialPresetId = search.get("preset") ?? "pure-str";
  const initialWeights =
    urlWeights ?? getPresetById(initialPresetId)?.weights ?? presets[0].weights;

  const [weights, setWeights] = useState<Weights>(initialWeights);
  const [selection, setSelection] = useState<PresetSelection>(
    resolveInitialSelection(urlWeights, initialPresetId),
  );

  const levelRange = useMemo(() => {
    const all = items.map((i) => i.level);
    return {
      absoluteMin: Math.min(...all),
      absoluteMax: Math.max(...all),
    };
  }, [items]);

  const highlightId = Number(search.get("highlight")) || null;
  // 基準只影響畫面上的比較：換基準只改網址（replaceState），不打伺服器。
  const [baseId, setBaseId] = useState<number | null>(() =>
    initialBaseId !== null && items.some((i) => i.id === initialBaseId) ? initialBaseId : null,
  );
  const changeBase = (id: number | null) => {
    track("ranking_base", { action: id === null ? "reset" : "pin", item_id: id ?? 0, mode: "weights" });
    setBaseId(id);
    replaceBaseParam(id);
  };
  const highlightLevel = items.find((i) => i.id === highlightId)?.level;

  // 上限預設到這個裝備池的最高等級（飾品左飾到 180、背飾到 185），不要寫死。
  // 下限預設 60；從詳情頁標記一件更低等的裝備過來時，放寬到它的等級，不然一進來就看不到它。
  const [minLv, setMinLv] = useState<number>(
    Number(search.get("minLv")) || Math.min(60, highlightLevel ?? 60),
  );
  const [maxLv, setMaxLv] = useState<number>(
    Number(search.get("maxLv")) || levelRange.absoluteMax,
  );

  const [thresholds, setThresholds] = useState<Thresholds>(() => {
    const out: Thresholds = {};
    for (const k of thresholdKeys) {
      const v = search.get(`${k}Min`);
      if (v !== null && v !== "") out[k] = Number(v);
    }
    return out;
  });

  const [showAll, setShowAll] = useState(search.get("showAll") === "1");
  const { presets: customPresets, save: saveCustom, remove: removeCustom } = useCustomPresets();
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);

  const pushUrl = useCallback(
    (patch: Record<string, string | null>) => {
      const params = new URLSearchParams(search.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") params.delete(k);
        else params.set(k, v);
      }
      startTransition(() => {
        router.replace(`/ranking?${params.toString()}`, { scroll: false });
      });
    },
    [router, search],
  );

  const handlePresetChange = (next: PresetSelection) => {
    setSelection(next);
    track("ranking_change", {
      control: "preset",
      value: next.kind === "builtin" ? next.id : next.kind,
    });
    if (next.kind === "builtin") {
      const p = getPresetById(next.id);
      if (p) {
        setWeights(p.weights);
        pushUrl({ preset: next.id, weights: null });
      }
    } else if (next.kind === "custom") {
      const c = customPresets.find((x) => x.id === next.id);
      if (c) {
        setWeights(c.weights);
        pushUrl({ preset: null, weights: serializeWeights(c.weights) });
      }
    } else {
      pushUrl({ preset: null, weights: serializeWeights(weights) });
    }
  };

  const handleWeightsChange = (next: Weights) => {
    setWeights(next);
    setSelection({ kind: "ad-hoc" });
    pushUrl({ preset: null, weights: serializeWeights(next) });
  };

  const randsByItem = useMemo(() => groupRandsByItemId(rands), [rands]);

  // Preset scores + percentiles depend only on (items, randsByItem) — hoist
  // them out of the weights-sensitive memo so slider drags don't rescore the
  // universe. Percentile is computed per preset against the full type pool
  // (ignores level/threshold filters) so a gear's "position in its universe"
  // stays stable when filters narrow the visible rows.
  const {
    presetScoresByItem,
    presetPercentilesByItem,
    alignedPresetsByItem,
    primaryStrengthByItem,
  } = useMemo(() => {
    const scoresByItem = new Map<number, Record<string, number>>();
    const alignedByItem = new Map<number, string[]>();
    // Effective stat values (base + expected random) per item, used both for
    // alignment checks and for rarity percentiles below.
    const effectiveStatsByItem = new Map<number, Record<string, number>>();
    for (const it of items) {
      const expected = expectedRandom(randsByItem.get(it.id) ?? []);
      const scores: Record<string, number> = {};
      const aligned: string[] = [];
      const record = it as unknown as Record<string, unknown>;
      const effective: Record<string, number> = {};
      for (const p of presets) {
        scores[p.id] = scoreWithShared(it, expected, p.weights);
        const primaries = PRESET_PRIMARY_STATS.get(p.id) ?? [];
        for (const stat of primaries) {
          if (effective[stat] !== undefined) continue;
          const base = record[stat];
          const baseN = typeof base === "number" ? base : 0;
          effective[stat] = baseN + (expected[stat] ?? 0);
        }
        // All primary-weight stats (max-weight stats, possibly tied) must be
        // nonzero. Presets with multiple tied primaries (e.g. 爆刀 agi+str)
        // need both; otherwise an item that has just one half is mislabeled.
        const hit = primaries.length > 0 && primaries.every((stat) => (effective[stat] ?? 0) > 0);
        if (hit) aligned.push(p.id);
      }
      scoresByItem.set(it.id, scores);
      alignedByItem.set(it.id, aligned);
      effectiveStatsByItem.set(it.id, effective);
    }

    const percentilesByItem = new Map<number, Record<string, number>>();
    for (const it of items) percentilesByItem.set(it.id, {});
    const n = items.length;
    for (const p of presets) {
      if (n === 0) continue;
      const sorted = items
        .map((it) => ({
          id: it.id,
          score: scoresByItem.get(it.id)?.[p.id] ?? 0,
        }))
        .sort((a, b) => a.score - b.score);
      // Assign tied scores the same percentile (max-rank of the tie group).
      let i = 0;
      while (i < n) {
        let j = i;
        while (j < n && sorted[j].score === sorted[i].score) j++;
        const pct = (j / n) * 100;
        for (let k = i; k < j; k++) {
          percentilesByItem.get(sorted[k].id)![p.id] = pct;
        }
        i = j;
      }
    }

    // Per-stat rarity percentile across the full pool, for every stat that
    // appears as any preset's primary. This is the key signal for chip
    // identity: a stat most of the pool lacks (e.g. str on 座騎) is a
    // distinctive "specialist" signal when present, while a stat every item
    // has (atk) carries less information. Ties → max-rank tie percentile.
    const relevantStats = new Set<string>();
    for (const primaries of PRESET_PRIMARY_STATS.values()) {
      for (const s of primaries) relevantStats.add(s);
    }
    const statPercentilesByItem = new Map<number, Record<string, number>>();
    for (const it of items) statPercentilesByItem.set(it.id, {});
    for (const stat of relevantStats) {
      if (n === 0) continue;
      const sorted = items
        .map((it) => ({
          id: it.id,
          val: effectiveStatsByItem.get(it.id)?.[stat] ?? 0,
        }))
        .sort((a, b) => a.val - b.val);
      let i = 0;
      while (i < n) {
        let j = i;
        while (j < n && sorted[j].val === sorted[i].val) j++;
        const pct = (j / n) * 100;
        for (let k = i; k < j; k++) {
          statPercentilesByItem.get(sorted[k].id)![stat] = pct;
        }
        i = j;
      }
    }

    // Per (item, preset): strength = the MIN rarity percentile across the
    // preset's primary stats. The weakest primary caps the specialist signal
    // — e.g. a 爆刀 item with great agi but weak str is not a strong 爆刀
    // fit. For single-primary presets this degenerates to that stat's pct.
    const strengthByItem = new Map<number, Record<string, number>>();
    for (const it of items) {
      const statPcts = statPercentilesByItem.get(it.id) ?? {};
      const strengths: Record<string, number> = {};
      for (const p of presets) {
        const primaries = PRESET_PRIMARY_STATS.get(p.id) ?? [];
        if (primaries.length === 0) {
          strengths[p.id] = 0;
          continue;
        }
        let min = Infinity;
        for (const s of primaries) {
          const pct = statPcts[s] ?? 0;
          if (pct < min) min = pct;
        }
        strengths[p.id] = min === Infinity ? 0 : min;
      }
      strengthByItem.set(it.id, strengths);
    }

    return {
      presetScoresByItem: scoresByItem,
      presetPercentilesByItem: percentilesByItem,
      alignedPresetsByItem: alignedByItem,
      primaryStrengthByItem: strengthByItem,
    };
  }, [items, randsByItem]);

  const [obtain, setObtain] = useObtainFilter();
  const [topUpOn, setTopUpOn] = useTopUp();
  const topUpSet = useMemo(() => new Set(topUpIds), [topUpIds]);
  const rows = useMemo<RankingRow[]>(() => {
    return items
      .filter((it) => topUpOn || !topUpSet.has(it.id) || it.id === highlightId || it.id === baseId)
      // 基準那件不受等級範圍、門檻篩選：拿來比的那件一直在表上。
      .filter((it) => it.id === baseId || (it.level >= minLv && it.level <= maxLv))
      .filter((it) => {
        if (it.id === baseId) return true;
        for (const k of thresholdKeys) {
          const min = thresholds[k];
          if (min !== undefined && (it[k] ?? 0) < min) return false;
        }
        return true;
      })
      .map((it) => ({
        scored: scoreItem(it, randsByItem.get(it.id) ?? [], weights),
        presetScores: presetScoresByItem.get(it.id) ?? {},
        presetPercentiles: presetPercentilesByItem.get(it.id) ?? {},
        alignedPresets: alignedPresetsByItem.get(it.id) ?? [],
        primaryStrengths: primaryStrengthByItem.get(it.id) ?? {},
      }))
      // 0 分的不列；但被標記的那件與基準那件照樣列出（例：只有體力的飾品在純外配方下是 0 分）
      .filter((r) => r.scored.score !== 0 || r.scored.item.id === highlightId || r.scored.item.id === baseId);
  }, [
    items,
    randsByItem,
    presetScoresByItem,
    presetPercentilesByItem,
    alignedPresetsByItem,
    primaryStrengthByItem,
    weights,
    minLv,
    maxLv,
    thresholds,
    highlightId,
    baseId,
    topUpOn,
    topUpSet,
  ]);

  const activePresetId = selection.kind === "builtin" ? selection.id : null;
  const baseRow = baseId === null ? undefined : rows.find((r) => r.scored.item.id === baseId);

  const shownCount = rows.filter((r) => matchesObtain(obtainMap.get(r.scored.item.id), obtain)).length;

  const onConfirmSave = () => {
    const name = presetName.trim();
    if (!name) return;
    saveCustom({ name, type, weights });
    setPresetName("");
    setSaveDialogOpen(false);
  };

  const editor = (
    <>
      <WeightEditor weights={weights} onChange={handleWeightsChange} />
      <ThresholdFilters
        values={thresholds}
        onChange={(next) => {
          setThresholds(next);
          const patch: Record<string, string | null> = {};
          for (const k of thresholdKeys) {
            patch[`${k}Min`] = next[k] !== undefined ? String(next[k]) : null;
          }
          pushUrl(patch);
        }}
      />
      <Dialog
        open={saveDialogOpen}
        onOpenChange={(open) => {
          setSaveDialogOpen(open);
          if (!open) setPresetName("");
        }}
      >
        <DialogTrigger
          render={
            <Button variant="outline" size="sm" className="w-full">
              儲存為我的配方
            </Button>
          }
        />
        <DialogPopup>
          <DialogCloseButton />
          <DialogHeader>
            <DialogTitle>儲存配方</DialogTitle>
            <DialogDescription>為目前的權重設定命名，儲存到「我的配方」。</DialogDescription>
          </DialogHeader>
          <Input
            ref={nameInputRef}
            placeholder="輸入配方名稱"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onConfirmSave();
            }}
            autoFocus
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setSaveDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" disabled={!presetName.trim()} onClick={onConfirmSave}>
              儲存
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );

  const weightCount = Object.keys(weights).length;
  const topWeight = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];

  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-[18.5rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-5 md:sticky md:top-20 md:self-start">
        <div className="flex flex-col gap-3">
          <h1 className="font-heading text-3xl font-bold tracking-tight">裝備排行</h1>
          <RankingModeSwitch mode="weights" pool={pool} carry={{ ...carry, base: baseId !== null ? String(baseId) : undefined, get: obtain, topup: topUpOn }} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            自己決定每種屬性值幾分，分數 = 屬性 × 權重加總。不套流派公式，也不管角色等級。
          </p>
        </div>
        <PresetSelector
          value={selection}
          onChange={handlePresetChange}
          customPresets={customPresets}
          onDeleteCustomPreset={removeCustom}
        />
        {/* 手機：權重設定收成一行摘要，排行不會被推到很下面；桌機一直展開。 */}
        <Collapsible className="md:hidden">
          <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-lg border border-border/60 bg-card px-3 py-2.5 text-left text-sm">
            <span>
              調整權重
              <span className="ml-2 text-muted-foreground">
                {weightCount} 項
                {topWeight && ` · ${itemAttributeNames[topWeight[0]] ?? topWeight[0]} ×${topWeight[1]}`}
              </span>
            </span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div className="mt-2 flex flex-col gap-5">{editor}</div>
          </CollapsiblePanel>
        </Collapsible>
        <div className="hidden flex-col gap-5 md:flex">{editor}</div>
      </aside>

      <section aria-label="排行" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleGroup
            aria-label="部位"
            value={[slotKeyOf(pool)]}
            onValueChange={(v) => {
              const next = POOL_SLOTS.find((s) => s.key === v[0]);
              if (!next || next.key === slotKeyOf(pool)) return;
              track("ranking_change", { control: "slot", value: next.key });
              pushUrl({ type: next.type, slot: next.slot, minLv: null, maxLv: null, highlight: null, base: null });
            }}
            className="w-full sm:w-auto"
          >
            {POOL_SLOTS.map((s) => (
              <ToggleGroupItem key={s.key} value={s.key} className="h-10 flex-1 px-4 sm:flex-none md:h-8">
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <LevelRange
            inline
            label="裝備等級"
            min={minLv}
            max={maxLv}
            absoluteMin={levelRange.absoluteMin}
            absoluteMax={levelRange.absoluteMax}
            onChange={({ min, max }) => {
              setMinLv(min);
              setMaxLv(max);
              pushUrl({ minLv: String(min), maxLv: String(max) });
            }}
          />
        </div>
        <ObtainToolbar
          ids={rows.map((r) => r.scored.item.id)}
          obtainMap={obtainMap}
          filter={obtain}
          onFilterChange={setObtain}
          topUpCount={topUpIds.length}
          topUp={topUpOn}
          onTopUpChange={setTopUpOn}
        />
        {baseRow && (
          <BaseBar
            name={baseRow.scored.item.name}
            detail={`${Math.round(baseRow.scored.score)} 分`}
            resetLabel="取消基準"
            onReset={() => changeBase(null)}
          />
        )}
        {shownCount === 0 ? (
          <>
            <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
              0 件
            </p>
            <div className="rounded-lg border border-dashed border-border/60 px-4 py-10 text-center text-sm text-muted-foreground">
              沒有符合的裝備：{obtain !== "all" && "取得方式改回「全部」、"}放寬等級範圍或門檻，或確認權重不是全為 0。
            </div>
          </>
        ) : (
          <RankingTable
            rows={rows}
            activePresetId={activePresetId}
            weights={weights}
            status={obtainStatus(obtain, shownCount)}
            highlightId={highlightId}
            baseId={baseId}
            onBaseChange={changeBase}
            showingAll={showAll}
            iconMap={iconMap}
            obtainMap={obtainMap}
            obtainFilter={obtain}
            topUpIds={topUpSet}
            onShowAll={() => {
              setShowAll(true);
              pushUrl({ showAll: "1" });
            }}
          />
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          隨機屬性用期望值算。「適合流派」：這件在該流派的分數排到同類前 20%，而且那個流派的主屬性在同類裡少見才標；兩個以上不相上下標「通用」。按每列的圖釘，可以拿那件當基準，看其他件比它多幾分。
        </p>
      </section>
    </div>
  );
}
