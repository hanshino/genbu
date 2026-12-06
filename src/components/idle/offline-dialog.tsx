"use client";

import { ItemIcon } from "@/components/common/item-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { bagEntries } from "@/lib/idle/armory";
import type { IdleData, IdleSummary } from "@/lib/idle/types";
import { DOWN_TICKS } from "@/configs/idle";
import { formatNumber, formatOfflineDuration, ticksToMs } from "@/lib/idle/view";

const downSeconds = Math.round(ticksToMs(DOWN_TICKS) / 1000);
import { cn } from "@/lib/utils";

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="border-border/60 flex flex-col gap-0.5 rounded-lg border p-3">
      <span className="text-muted-foreground text-xs">{label}</span>
      <b className={cn("text-xl tabular-nums", accent && "text-primary")}>{value}</b>
    </div>
  );
}

/** 「小活絡藥 21 瓶、五苓散 3 瓶」：喝得多的在前；舊伺服器的摘要沒有分種類就寫總數。 */
function drunkText(summary: IdleSummary, items: IdleData["items"]): string {
  const kinds = Object.entries(summary.drunk ?? {}).filter(([, n]) => n > 0);
  if (kinds.length === 0) return `回血藥 ${formatNumber(summary.potions)} 瓶`;
  return kinds
    .sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))
    .map(([id, n]) => `${items[Number(id)]?.name || "回血藥"} ${formatNumber(n)} 瓶`)
    .join("、");
}

/** 歡迎回來視窗最多列幾種掉落物（依煉化值高到低），其餘合併成一行。 */
const LOOT_SHOWN = 6;

export function OfflineDialog({
  summary,
  stageName,
  items,
  onClose,
  onAllocate,
}: {
  summary: IdleSummary | null;
  stageName: string;
  items: IdleData["items"];
  onClose: () => void;
  onAllocate: () => void;
}) {
  const duration = summary ? formatOfflineDuration(summary) : null;
  const loot = summary ? bagEntries({ bag: summary.loot }, { items }) : [];
  const lootRest = loot.slice(LOOT_SHOWN).reduce((n, e) => n + e.count, 0);
  return (
    <Dialog open={summary !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="w-[calc(100%-2rem)] max-w-md">
        {summary && duration && (
          <>
            <DialogHeader>
              <DialogTitle className="font-heading text-2xl">歡迎回來</DialogTitle>
              <DialogDescription>
                離開期間角色在{stageName}掛機了{" "}
                <b className="text-foreground">
                  {duration.text}
                  {duration.capped ? "（上限）" : ""}
                </b>
                。
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="擊倒" value={formatNumber(summary.kills)} />
              <Stat
                label="等級"
                value={
                  summary.levelUps > 0 ? `Lv.${summary.levelBefore} → Lv.${summary.levelAfter}` : `Lv.${summary.levelAfter}`
                }
              />
              <Stat label="金錢" value={`+${formatNumber(summary.money)}`} />
              <Stat label="新屬性點" value={`${summary.pointsGained} 點`} accent={summary.pointsGained > 0} />
              {summary.deaths > 0 && (
                <div className="border-border/60 col-span-2 flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground text-xs">倒地</span>
                    <small className="text-muted-foreground text-xs">每次約 {downSeconds} 秒沒在練</small>
                  </div>
                  <b className="text-xl tabular-nums">{formatNumber(summary.deaths)} 次</b>
                </div>
              )}
            </div>
            {(summary.potions > 0 || (summary.bought ?? 0) > 0) && (
              <div className="text-muted-foreground mt-3 space-y-0.5 text-[13px]">
                {summary.potions > 0 && <p>喝掉{drunkText(summary, items)}。</p>}
                {(summary.bought ?? 0) > 0 && (
                  <p>
                    藥鋪自動補貨 {formatNumber(summary.bought)} 瓶，
                    <span className="whitespace-nowrap">花 {formatNumber(summary.spent ?? 0)} 金錢。</span>
                  </p>
                )}
              </div>
            )}
            {loot.length > 0 && (
              <div className="border-border/60 mt-3 rounded-lg border p-3">
                <span className="text-muted-foreground text-xs">掉落物，已收進背包</span>
                <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                  {loot.slice(0, LOOT_SHOWN).map((e) => (
                    <li key={e.itemId} className="flex min-w-0 items-center gap-2">
                      <ItemIcon image={e.iconUrl ? { url: e.iconUrl, width: null, height: null } : null} alt="" className="size-7" pixelated />
                      <span className="truncate">{e.name}</span>
                      <span className="text-muted-foreground ml-auto tabular-nums">×{formatNumber(e.count)}</span>
                    </li>
                  ))}
                </ul>
                {lootRest > 0 && <p className="text-muted-foreground mt-1.5 text-xs">另有 {formatNumber(lootRest)} 件</p>}
              </div>
            )}
            {summary.blocked ? (
              <p className="text-destructive mt-4 text-sm leading-relaxed">
                角色目前命中不足，打不到怪，已停在原地。配點加強命中後會繼續。
              </p>
            ) : (
              summary.pointsGained > 0 && (
                <p className="text-muted-foreground mt-4 text-[13px] leading-relaxed">
                  升級拿到的屬性點還沒分配，配點後擊倒速度會再提升。
                </p>
              )
            )}
            <DialogFooter className="flex-wrap">
              <Button variant="outline" className="h-11 px-4" onClick={onClose}>
                稍後
              </Button>
              <Button className="h-11 px-4" onClick={onAllocate}>
                去配點
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogPopup>
    </Dialog>
  );
}
