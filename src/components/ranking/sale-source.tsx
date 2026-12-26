"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShoppingBagIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics/track";
import { formatProb } from "@/lib/format-prob";
import type { SaleSource } from "@/lib/types/mystery";
import { cn } from "@/lib/utils";

/** 「只看販售中」的開關，記在網址 sale=1（只影響畫面，不重新請求伺服器）。 */
export function useSaleOnly() {
  const [on, setOn] = useState(useSearchParams().get("sale") === "1");
  const change = (next: boolean) => {
    track("ranking_change", { control: "sale", value: next });
    setOn(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("sale", "1");
    else url.searchParams.delete("sale");
    // state 給 null：Next 才會同步 useSearchParams，之後換部位、流派時網址留得住 sale
    window.history.replaceState(null, "", url);
  };
  return [on, change] as const;
}

export function SaleFilter({
  pressed,
  count,
  onChange,
}: {
  pressed: boolean;
  count: number;
  onChange: (next: boolean) => void;
}) {
  return (
    <Button
      variant="outline"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className="h-10 md:h-8 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground/90"
    >
      <ShoppingBagIcon aria-hidden />
      只看販售中 <span className="font-mono tabular-nums">{count}</span>
    </Button>
  );
}

/** 販售中欄：哪個禮盒開得到、機率多少。 */
export function SaleCell({ source }: { source: SaleSource | undefined }) {
  if (!source) return null;
  return (
    <Link href={`/items/${source.boxItemId}`} className="group/box hidden min-w-0 text-foreground xl:block">
      <span className="block truncate group-hover/box:text-primary group-hover/box:underline">{source.boxName}</span>
      <span className="block truncate text-xs text-muted-foreground">
        <span className="font-mono tabular-nums">{formatProb(source.prob)}</span>
        {source.boxCount > 1 && ` · 共 ${source.boxCount} 種禮盒`}
      </span>
    </Link>
  );
}

/** 沒有獨立欄位時（窄螢幕、自訂權重），接在名稱下面的一行。 */
export function SaleLine({ source, className }: { source: SaleSource | undefined; className?: string }) {
  if (!source) return null;
  return (
    <span className={cn("block text-xs whitespace-normal text-muted-foreground", className)}>
      <span className="sr-only">販售中：</span>
      <span className="inline-block">{source.boxName}</span>{" "}
      <span className="inline-block font-mono tabular-nums">{formatProb(source.prob)}</span>
    </span>
  );
}
