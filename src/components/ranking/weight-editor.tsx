"use client";

import { useId, useMemo } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { itemAttributeNames, displayableAttributeKeys } from "@/lib/constants/i18n";
import type { Weights } from "@/lib/scoring";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";

interface SliderRange {
  min: number;
  max: number;
  step: number;
  /** 新增這列時的預設權重。 */
  initial: number;
}

// Built-in presets go up to 15 (手甲 dex) — slider must cover that range or
// loading a preset pegs the thumb at max while the stored value overflows.
const DEFAULT_RANGE: SliderRange = { min: -2, max: 15, step: 0.25, initial: 1 };

// 體力 / 真氣的數值是其他屬性的百倍（裝備上動輒上千），權重要小一個量級才不會蓋過其他屬性：
// 血量配方是 體力 0.07、真氣 0.02。用預設的 0.25 刻度調不到、加一列預設 1 也會直接壓垮排名。
const LARGE_STAT_RANGE: SliderRange = { min: -0.2, max: 0.5, step: 0.01, initial: 0.05 };

const RANGE_BY_KEY: Record<string, SliderRange> = {
  hp: LARGE_STAT_RANGE,
  mp: LARGE_STAT_RANGE,
};

export function sliderRangeFor(key: string): SliderRange {
  return RANGE_BY_KEY[key] ?? DEFAULT_RANGE;
}

interface Row {
  key: string;
  value: number;
}

interface Props {
  weights: Weights;
  onChange: (next: Weights) => void;
}

export function WeightEditor({ weights, onChange }: Props) {
  const rows: Row[] = useMemo(
    () => Object.entries(weights).map(([key, value]) => ({ key, value })),
    [weights],
  );

  const availableKeys = useMemo(
    () => displayableAttributeKeys.filter((k) => !(k in weights)),
    [weights],
  );

  const setRowKey = (oldKey: string, newKey: string) => {
    if (oldKey === newKey) return;
    // 換到刻度不同的屬性（例如 外功 → 體力）時，沿用舊值會超出新範圍，改用新屬性的預設值。
    const keepValue = sliderRangeFor(oldKey) === sliderRangeFor(newKey);
    const next: Weights = {};
    for (const [k, v] of Object.entries(weights)) {
      if (k === oldKey) next[newKey] = keepValue ? v : sliderRangeFor(newKey).initial;
      else next[k] = v;
    }
    onChange(next);
  };

  const setRowValue = (key: string, value: number) => {
    onChange({ ...weights, [key]: value });
  };

  const removeRow = (key: string) => {
    const next = { ...weights };
    delete next[key];
    onChange(next);
  };

  const titleId = useId();

  const addRow = () => {
    const firstFree = availableKeys[0];
    if (!firstFree) return;
    onChange({ ...weights, [firstFree]: sliderRangeFor(firstFree).initial });
  };

  return (
    <div className="rounded-xl bg-card px-3 pt-2 pb-2 ring-1 ring-foreground/10" role="group" aria-labelledby={titleId}>
      <div className="flex items-center justify-between">
        <h2 id={titleId} className="text-sm font-medium">
          權重
        </h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          onClick={addRow}
          disabled={availableKeys.length === 0}
        >
          <PlusIcon className="size-3.5" aria-hidden />
          新增屬性
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground">還沒有權重，按「新增屬性」開始。</p>
      ) : (
        <ul className="mt-0.5 divide-y divide-border/60">
          {rows.map((r) => {
            const label = itemAttributeNames[r.key] ?? r.key;
            const range = sliderRangeFor(r.key);
            return (
              <li key={r.key} className="grid grid-cols-[5rem_minmax(0,1fr)_2.75rem_auto] items-center gap-2 py-1.5">
                <Select
                  value={r.key}
                  onValueChange={(v) => {
                    if (v) setRowKey(r.key, v);
                  }}
                >
                  <SelectTrigger size="sm" className="w-full" aria-label={`屬性：${label}`}>
                    <SelectValue>
                      {(val) => (typeof val === "string" ? (itemAttributeNames[val] ?? val) : null)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={r.key}>{label}</SelectItem>
                    {availableKeys.map((k) => (
                      <SelectItem key={k} value={k}>
                        {itemAttributeNames[k] ?? k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Slider
                  min={range.min}
                  max={range.max}
                  step={range.step}
                  value={[r.value]}
                  onValueChange={(v) => {
                    const next = Array.isArray(v) ? v[0] : v;
                    setRowValue(r.key, Number.isFinite(next) ? next : 0);
                  }}
                  aria-label={`${label} 權重`}
                />
                {/* 數值已由滑桿的 aria-valuenow 報讀；這裡只給眼睛看，避免拖動時連續播報 */}
                <span className="text-right font-mono text-xs tabular-nums" aria-hidden="true">
                  {r.value > 0 ? `+${r.value}` : r.value}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => removeRow(r.key)}
                  aria-label={`移除 ${label}`}
                  className="size-9 text-muted-foreground md:size-7"
                >
                  <XIcon className="size-4" aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
