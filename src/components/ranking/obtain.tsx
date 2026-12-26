"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShoppingBagIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { track } from "@/lib/analytics/track";
import { formatProb } from "@/lib/format-prob";
import type { ObtainKind, ObtainSource } from "@/lib/types/obtain";
import { cn } from "@/lib/utils";

export type ObtainMap = Map<number, ObtainSource[]>;
export type ObtainFilterValue = "all" | "any" | "sale";

/** 名稱旁標籤用的短名；商店兌換與 NPC 兌換對玩家是同一件事。 */
const TAG_LABELS: Record<ObtainKind, string> = {
  sale: "商城",
  achievement: "成就商店",
  shop: "兌換",
  npc: "兌換",
  drop: "掉落",
  mission: "任務",
  compound: "合成",
  box: "開箱",
};
/** 標籤最多列幾個，其他寫「+N」。 */
const MAX_TAGS = 2;
/** 展開列最多列幾個管道。 */
const MAX_SOURCES = 6;

/** 網址上的開關（只影響畫面，不重新請求伺服器）。 */
function replaceParam(name: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  url.searchParams.delete("sale");
  // state 給 null：Next 才會同步 useSearchParams，之後換部位、流派時網址留得住
  window.history.replaceState(null, "", url);
}

/** 取得方式篩選，記在網址 get=any|sale（舊網址的 sale=1 等於 get=sale）。 */
export function useObtainFilter() {
  const search = useSearchParams();
  const raw = search.get("get") ?? (search.get("sale") === "1" ? "sale" : null);
  const [value, setValue] = useState<ObtainFilterValue>(raw === "any" || raw === "sale" ? raw : "all");
  const change = (next: ObtainFilterValue) => {
    track("ranking_change", { control: "obtain", value: next });
    setValue(next);
    replaceParam("get", next === "all" ? null : next);
  };
  return [value, change] as const;
}

/** 要不要列儲值活動飾品，記在網址 topup=1。 */
export function useTopUp() {
  const [on, setOn] = useState(useSearchParams().get("topup") === "1");
  const change = (next: boolean) => {
    track("ranking_change", { control: "topup", value: next });
    setOn(next);
    replaceParam("topup", next ? "1" : null);
  };
  return [on, change] as const;
}

export function matchesObtain(sources: ObtainSource[] | undefined, filter: ObtainFilterValue): boolean {
  if (filter === "all") return true;
  if (!sources?.length) return false;
  return filter === "any" || sources.some((s) => s.kind === "sale");
}

/** 篩選中的狀態文字。 */
export function obtainStatus(filter: ObtainFilterValue, count: number): string {
  if (filter === "any") return `${count} 件，現在還有管道拿得到`;
  if (filter === "sale") return `${count} 件，商城現在賣的禮盒開得到`;
  return `${count} 件`;
}

/** 表上方的取得方式篩選；ids 是目前表上的裝備（篩選前）。 */
export function ObtainToolbar({
  ids,
  obtainMap,
  filter,
  onFilterChange,
  topUpCount,
  topUp,
  onTopUpChange,
}: {
  ids: number[];
  obtainMap: ObtainMap;
  filter: ObtainFilterValue;
  onFilterChange: (next: ObtainFilterValue) => void;
  topUpCount: number;
  topUp: boolean;
  onTopUpChange: (next: boolean) => void;
}) {
  const count = (f: ObtainFilterValue) => ids.filter((id) => matchesObtain(obtainMap.get(id), f)).length;
  const items = [
    { value: "all", label: "全部", n: null },
    { value: "any", label: "現在拿得到", n: count("any") },
    { value: "sale", label: "商城販售中", n: count("sale") },
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <ToggleGroup
        aria-label="取得方式"
        value={[filter]}
        onValueChange={(v) => {
          if (v[0]) onFilterChange(v[0] as ObtainFilterValue);
        }}
        className="w-full sm:w-auto"
      >
        {items.map((it) => (
          <ToggleGroupItem key={it.value} value={it.value} className="h-10 flex-1 px-2 sm:flex-none sm:px-3 md:h-8">
            {it.label}
            {it.n !== null && <span className="font-mono tabular-nums">{it.n}</span>}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {topUpCount > 0 && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-muted-foreground md:min-h-8">
          <Checkbox checked={topUp} onCheckedChange={(v) => onTopUpChange(v === true)} />
          <span>
            含儲值活動飾品 <span className="font-mono tabular-nums">{topUpCount}</span>
          </span>
        </label>
      )}
    </div>
  );
}

/** 名稱旁的小標籤：現在能從哪些管道拿到。 */
export function ObtainTags({
  sources = [],
  topUp = false,
  className,
}: {
  sources?: ObtainSource[];
  topUp?: boolean;
  className?: string;
}) {
  const labels = [...new Set(sources.map((s) => TAG_LABELS[s.kind]))];
  const prob = sources.find((s) => s.kind === "sale")?.prob;
  if (!topUp && labels.length === 0) return null;
  return (
    <span className={cn("shrink-0 items-center gap-1", className)}>
      {topUp && <Badge variant="outline">儲值活動</Badge>}
      {labels.slice(0, MAX_TAGS).map((label) => (
        <Badge key={label} variant="secondary">
          {label === TAG_LABELS.sale && <ShoppingBagIcon aria-hidden />}
          {label}
          {label === TAG_LABELS.sale && prob !== undefined && (
            <span className="font-mono tabular-nums">{formatProb(prob)}</span>
          )}
        </Badge>
      ))}
      {labels.length > MAX_TAGS && (
        <span className="text-xs text-muted-foreground">
          <span className="sr-only">還有 </span>+{labels.length - MAX_TAGS}
        </span>
      )}
    </span>
  );
}

const KIND_LABELS: Record<ObtainKind, string> = { ...TAG_LABELS, sale: "商城禮盒", drop: "怪物掉落" };

/** 展開列的「哪裡拿」。 */
export function ObtainList({ sources, className }: { sources: ObtainSource[] | undefined; className?: string }) {
  if (!sources?.length) return null;
  return (
    <div className={cn("text-sm", className)}>
      <div className="text-xs text-muted-foreground">哪裡拿</div>
      <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] justify-start gap-x-4 gap-y-1">
        {sources.slice(0, MAX_SOURCES).map((s) => (
          <div key={`${s.kind}:${s.label}`} className="contents">
            <dt className="text-muted-foreground">{KIND_LABELS[s.kind]}</dt>
            <dd>
              {s.href ? (
                <Link href={s.href} className="font-medium text-foreground hover:text-primary hover:underline">
                  {s.label}
                </Link>
              ) : (
                s.label
              )}
              {s.prob !== undefined && (
                <span className="ml-2 font-mono text-muted-foreground tabular-nums">{formatProb(s.prob)}</span>
              )}
              {s.price && (
                <span className="ml-2 text-muted-foreground">
                  {s.price.currency} <span className="font-mono tabular-nums">{s.price.amount.toLocaleString("zh-TW")}</span>
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {sources.length > MAX_SOURCES && (
        <p className="mt-1 text-xs text-muted-foreground">還有 {sources.length - MAX_SOURCES} 個，見道具頁</p>
      )}
    </div>
  );
}
