"use client";

import { PinIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 排行表每列的「以這件為基準」圖釘。平常淡淡的、滑過那一列（`group` 的 TableRow）才浮出來；
 * 基準那列實心。基準就是預設的那件（沒有可以還原的）時，按了沒作用，標 aria-disabled。
 */
export function BasePinButton({
  name,
  isBase,
  canReset,
  onPin,
  onReset,
  className,
}: {
  name: string;
  isBase: boolean;
  /** 基準是使用者挑的（不是預設）：再按一次還原。 */
  canReset: boolean;
  onPin: () => void;
  onReset: () => void;
  className?: string;
}) {
  if (isBase) {
    return (
      <Button
        size="icon"
        variant="ghost"
        aria-pressed
        aria-disabled={canReset ? undefined : true}
        aria-label={canReset ? `${name}是目前的基準，按一下回到預設` : `${name}是目前的基準`}
        title={canReset ? "目前的基準：再按一次還原" : "目前的基準"}
        onClick={canReset ? onReset : undefined}
        className={cn(
          "size-7 bg-gilt-foreground text-gilt hover:bg-gilt-foreground/90 hover:text-gilt aria-disabled:cursor-default aria-disabled:active:translate-y-0",
          className,
        )}
      >
        <PinIcon className="size-3.5" fill="currentColor" />
      </Button>
    );
  }
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-pressed={false}
      aria-label={`以${name}為基準`}
      title="以這件為基準"
      onClick={onPin}
      className={cn(
        "size-7 text-muted-foreground/60 group-hover:border-border/60 group-hover:bg-card group-hover:text-foreground focus-visible:text-foreground",
        className,
      )}
    >
      <PinIcon className="size-3.5" />
    </Button>
  );
}

/** 換過基準才出現：基準是哪件，加一個還原。 */
export function BaseBar({
  name,
  detail,
  resetLabel,
  onReset,
}: {
  name: string;
  /** 名稱後面的補充（每下傷害、分數），等寬數字。 */
  detail?: React.ReactNode;
  resetLabel: string;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gilt py-1.5 pr-1.5 pl-3 text-sm text-gilt-foreground">
      <PinIcon aria-hidden className="size-4 shrink-0" fill="currentColor" />
      <p className="min-w-0 flex-1">
        基準：<span className="font-semibold">{name}</span>
        {detail && <span className="block font-mono tabular-nums sm:ml-2 sm:inline">{detail}</span>}
      </p>
      <Button
        variant="ghost"
        size="sm"
        onClick={onReset}
        className="text-gilt-foreground hover:bg-gilt-foreground/10 hover:text-gilt-foreground"
      >
        <RotateCcwIcon aria-hidden />
        {resetLabel}
      </Button>
    </div>
  );
}

/** 手機沒有圖釘欄：放在展開說明最上面的寬按鈕。 */
export function MobileBaseAction({
  isBase,
  canReset,
  resetLabel,
  onPin,
  onReset,
}: {
  isBase: boolean;
  canReset: boolean;
  resetLabel: string;
  onPin: () => void;
  onReset: () => void;
}) {
  if (isBase && !canReset) return null;
  return (
    <Button variant="outline" className="h-10 w-full md:hidden" onClick={isBase ? onReset : onPin}>
      {isBase ? <RotateCcwIcon aria-hidden /> : <PinIcon aria-hidden />}
      {isBase ? resetLabel : "以這件為基準"}
    </Button>
  );
}

/** 網址上的 base 參數改掉（不重新請求伺服器：基準只影響畫面上的比較）。 */
export function replaceBaseParam(id: number | null) {
  const url = new URL(window.location.href);
  if (id === null) url.searchParams.delete("base");
  else url.searchParams.set("base", String(id));
  window.history.replaceState(window.history.state, "", url);
}
