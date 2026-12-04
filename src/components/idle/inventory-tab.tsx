"use client";

import { CheckIcon, FlameIcon, GemIcon, LockIcon, ShieldCheckIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { ItemIcon } from "@/components/common/item-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AWAKEN_PROB_TOTAL } from "@/configs/idle";
import {
  awakenLevel,
  bagEntries,
  bagValue,
  levelAfterFailure,
  nextAwakenStep,
  previousWeapon,
  weaponStatus,
  wornWeaponId,
  type BagEntry,
  type WeaponStatus,
} from "@/lib/idle/armory";
import type { IdleData, IdleState, IdleWeaponInfo } from "@/lib/idle/types";
import { formatNumber } from "@/lib/idle/view";
import { cn } from "@/lib/utils";

/** 高出目前等級這麼多的武器先不列，免得清單一路排到遠處。 */
const LEVEL_AHEAD = 5;

const icon = (url: string | null) => (url ? { url, width: null, height: null } : null);
const avg = (w: IdleWeaponInfo | undefined) => (w?.damage ? (w.damage[0] + w.damage[1]) / 2 : 0);
const range = (w: IdleWeaponInfo) => (w.damage ? `${w.damage[0]}–${w.damage[1]}` : "—");

export function InventoryTab({
  state,
  data,
  busy,
  status,
  error,
  onRefine,
  onTake,
  onAwaken,
}: {
  state: IdleState;
  data: IdleData;
  busy: boolean;
  /** 最近一次煉化或兌換的結果，給螢幕閱讀器念（也直接顯示在煉化值下面）。 */
  status: string | null;
  /** 操作失敗的訊息：放在煉化值旁邊，手機上也就在按鈕附近看得到。 */
  error: string | null;
  /** null = 整個背包。 */
  onRefine: (itemId: number | null) => void;
  onTake: (weapon: IdleWeaponInfo) => void;
  /** 覺醒身上的武器一級。 */
  onAwaken: (weapon: IdleWeaponInfo) => void;
}) {
  const entries = bagEntries(state, data);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = entries.find((e) => e.itemId === picked) ?? entries[0] ?? null;
  const total = bagValue(entries);
  const count = entries.reduce((n, e) => n + e.count, 0);
  const kept = entries.reduce((n, e) => (e.kept ? n + e.count : n), 0);

  const wornId = wornWeaponId(state, data);
  const worn = data.armory.find((w) => w.id === wornId);
  // 比身上這把弱、已擁有的不列（不會想換回去），但覺醒過的照樣列（可能比較強，也可能想換回去繼續練）；
  // 太遠的等級先藏起來。
  const listed = data.armory.filter((w) => {
    if (w.id === wornId) return false;
    const status = weaponStatus(w, state, data);
    if (status === "owned" && avg(w) <= avg(worn) && awakenLevel(state, w.id) === 0) return false;
    return w.level <= state.level + LEVEL_AHEAD;
  });
  const hidden = data.armory.some((w) => w.level > state.level + LEVEL_AHEAD);

  return (
    <Card className="grid gap-0 py-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <section className="space-y-4 p-4 sm:p-5" aria-labelledby="bag-title">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="bag-title" className="font-heading text-lg font-bold">
            背包
          </h2>
          {entries.length > 0 && (
            <span className="text-muted-foreground text-[13px] tabular-nums">
              {entries.length} 種 · {formatNumber(count)} 件
            </span>
          )}
        </div>

        {entries.length === 0 ? (
          <p className="text-muted-foreground py-6 text-sm">背包是空的。打倒怪物有機會掉落道具。</p>
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-2">
              {entries.map((e) => (
                <BagSlot key={e.itemId} entry={e} active={e.itemId === selected?.itemId} onPick={() => setPicked(e.itemId)} />
              ))}
            </div>
            {selected && (
              <div className="border-border flex flex-wrap items-center gap-3 border-t pt-4">
                <ItemIcon image={icon(selected.iconUrl)} alt="" className="size-10" pixelated />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">
                    {selected.name} <span className="text-muted-foreground tabular-nums">×{formatNumber(selected.count)}</span>
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {selected.kept ? (
                      "稀有材料，之後鑲嵌用得到"
                    ) : (
                      <>
                        每個 <span className="font-mono tabular-nums">{formatNumber(selected.value)}</span> · 小計{" "}
                        <span className="font-mono tabular-nums">{formatNumber(selected.value * selected.count)}</span>
                      </>
                    )}
                  </div>
                </div>
                {selected.kept ? (
                  <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
                    <GemIcon className="size-3.5" aria-hidden />
                    先收著，不能煉化
                  </span>
                ) : (
                  <Button variant="outline" size="sm" className="max-sm:h-10 max-sm:px-3" disabled={busy} onClick={() => onRefine(selected.itemId)}>
                    <FlameIcon aria-hidden />
                    煉化這一格
                  </Button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-muted-foreground text-[13px]">
                全部可煉 <b className="text-foreground font-mono tabular-nums">{formatNumber(total)}</b>
                {kept > 0 && <span className="block text-xs">魂石 {formatNumber(kept)} 件先收著，不算</span>}
              </span>
              <Button className="h-10 px-4" disabled={busy || total === 0} onClick={() => onRefine(null)}>
                <FlameIcon aria-hidden />
                全部煉化
              </Button>
            </div>
          </>
        )}
      </section>

      <section
        className="border-border space-y-3 border-t p-4 sm:p-5 md:border-t-0 md:border-l"
        aria-labelledby="armory-title"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="armory-title" className="font-heading text-lg font-bold">
            兵器
          </h2>
          <span className="flex items-baseline gap-2">
            <span className="text-muted-foreground text-[13px]">煉化值</span>
            <b className="font-mono text-2xl font-semibold tabular-nums">{formatNumber(state.refine ?? 0)}</b>
          </span>
          {/* 這一格一直都在（空的時候沒有高度），內容變了才會被念出來。 */}
          <p role="status" className="text-muted-foreground basis-full text-right text-[13px]">
            {error ? null : status}
          </p>
          {error && (
            <p role="alert" className="text-destructive basis-full text-sm">
              {error}
            </p>
          )}
        </div>

        {worn && (
          <WornWeapon
            weapon={worn}
            level={awakenLevel(state, worn.id)}
            refine={state.refine ?? 0}
            busy={busy}
            onAwaken={() => onAwaken(worn)}
          />
        )}

        {data.armory.length === 0 ? (
          <p className="text-muted-foreground text-sm">這個武器流派還沒有可以兌換的武器。</p>
        ) : (
          <ul className="divide-border/70 divide-y">
            {listed.map((w) => (
              <WeaponRow
                key={w.id}
                weapon={w}
                status={weaponStatus(w, state, data)}
                prevName={previousWeapon(w, data)?.name ?? null}
                awakened={awakenLevel(state, w.id)}
                refine={state.refine ?? 0}
                delta={Math.round(avg(w) - avg(worn))}
                busy={busy}
                onTake={() => onTake(w)}
              />
            ))}
          </ul>
        )}
        {hidden && (
          <p className="text-muted-foreground px-1 text-xs">Lv{state.level + LEVEL_AHEAD + 1} 以上的兵器先不列出。</p>
        )}
      </section>
    </Card>
  );
}

function BagSlot({ entry, active, onPick }: { entry: BagEntry; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`${entry.name} ${entry.count} 個${entry.kept ? "，先收著不能煉化" : ""}`}
      title={entry.name}
      onClick={onPick}
      className={cn(
        "border-border/60 bg-muted/50 hover:bg-muted relative grid aspect-square place-items-center rounded-lg border transition-colors",
        "focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        active && "border-foreground bg-card hover:bg-card",
      )}
    >
      {entry.kept && <GemIcon className="text-muted-foreground absolute top-1 left-1 size-3.5" aria-hidden />}
      {entry.iconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- hotlink 直連 img.hanshino.dev（同 ItemIcon）
        <img src={entry.iconUrl} alt="" loading="lazy" className="size-8 [image-rendering:pixelated]" />
      ) : (
        <span className="text-muted-foreground text-xs">{entry.name.slice(0, 2)}</span>
      )}
      <span className="absolute right-1 bottom-0.5 font-mono text-xs font-medium tabular-nums [text-shadow:0_0_3px_var(--muted),0_0_3px_var(--muted)]">
        {entry.count > 999 ? "999+" : entry.count}
      </span>
    </button>
  );
}

/** 身上的武器：名稱、覺醒等級與下一級覺醒。 */
function WornWeapon({
  weapon,
  level,
  refine,
  busy,
  onAwaken,
}: {
  weapon: IdleWeaponInfo;
  level: number;
  refine: number;
  busy: boolean;
  onAwaken: () => void;
}) {
  const steps = weapon.awaken;
  const current = level > 0 ? steps?.[level - 1] : undefined;
  const next = nextAwakenStep(weapon, level);
  return (
    <div className="border-border/60 bg-muted/50 overflow-hidden rounded-lg border">
      <div className="flex items-center gap-3.5 p-3.5">
        <ItemIcon image={icon(weapon.iconUrl)} alt="" className="bg-card size-14" pixelated />
        <div className="min-w-0">
          <div className="text-muted-foreground text-xs">右手</div>
          <div className="flex items-baseline gap-1.5 text-base font-bold">
            {weapon.name}
            {level > 0 && <span className="text-celadon-ink font-mono text-sm font-semibold tabular-nums">+{level}</span>}
          </div>
          <div className="text-muted-foreground text-xs">
            傷害 <span className="font-mono tabular-nums">{range(weapon)}</span>
            {current && <> · {current.help}</>}
          </div>
          {steps && (
            <div className="mt-1.5 flex gap-1" aria-hidden>
              {steps.map((s) => (
                <i key={s.level} className={cn("h-1 w-3.5 rounded-full", s.level <= level ? "bg-celadon-ink" : "bg-border")} />
              ))}
            </div>
          )}
        </div>
      </div>
      {!steps ? (
        <p className="border-border/70 bg-card text-muted-foreground border-t px-3.5 py-3 text-[13px]">只有精工兵器能覺醒。</p>
      ) : !next ? (
        <p className="border-border/70 bg-card text-muted-foreground border-t px-3.5 py-3 text-[13px]">
          已經覺醒到 +{level}，這把練到頂了。
        </p>
      ) : (
        <AwakenNext level={level} step={next} current={current?.help ?? null} refine={refine} busy={busy} onAwaken={onAwaken} />
      )}
    </div>
  );
}

function AwakenNext({
  level,
  step,
  current,
  refine,
  busy,
  onAwaken,
}: {
  level: number;
  step: NonNullable<ReturnType<typeof nextAwakenStep>>;
  current: string | null;
  refine: number;
  busy: boolean;
  onAwaken: () => void;
}) {
  const percent = Math.round((step.success / AWAKEN_PROB_TOTAL) * 1000) / 10;
  const after = levelAfterFailure(level);
  const short = step.fee - refine;
  return (
    <div className="border-border/70 bg-card grid gap-x-3 gap-y-1 border-t px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <SparklesIcon className="size-4" aria-hidden />
        覺醒到 +{step.level}
      </div>
      <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 text-xs sm:col-start-1">
        <span>
          成功率 <b className="text-foreground font-mono font-medium tabular-nums">{percent}%</b>
        </span>
        <span>
          {current ? `${current} → ` : ""}
          <b className="text-foreground font-medium">{step.help}</b>
        </span>
        {short > 0 && <span className="tabular-nums">煉化值還差 {formatNumber(short)}</span>}
      </div>
      {step.success < AWAKEN_PROB_TOTAL &&
        (after < level ? (
          <p className="text-destructive flex items-center gap-1.5 text-xs sm:col-start-1">
            <TriangleAlertIcon className="size-3.5" aria-hidden />
            失敗會退回 +{after}
          </p>
        ) : (
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs sm:col-start-1">
            <ShieldCheckIcon className="size-3.5" aria-hidden />
            失敗等級不變，只扣煉化值
          </p>
        ))}
      <Button
        variant="outline"
        className="mt-2 h-10 px-4 sm:col-start-2 sm:row-span-3 sm:row-start-1 sm:mt-0"
        disabled={busy || short > 0}
        onClick={onAwaken}
      >
        <SparklesIcon aria-hidden />
        覺醒 <span className="font-mono tabular-nums">{formatNumber(step.fee)}</span>
      </Button>
    </div>
  );
}

function WeaponRow({
  weapon,
  status,
  prevName,
  awakened,
  refine,
  delta,
  busy,
  onTake,
}: {
  weapon: IdleWeaponInfo;
  status: WeaponStatus;
  prevName: string | null;
  /** 這把的覺醒等級（沒覺醒過 = 0）。 */
  awakened: number;
  refine: number;
  delta: number;
  busy: boolean;
  onTake: () => void;
}) {
  const dim = status === "locked" || status === "needs-prev";
  return (
    <li className="flex min-h-14 items-center gap-3 py-2.5">
      {/* 還不能換的只把圖示調淡；文字維持原本的對比，才讀得清楚。 */}
      <ItemIcon image={icon(weapon.iconUrl)} alt="" className={cn("size-9 border-0 bg-transparent", dim && "opacity-45 grayscale")} pixelated />
      <div className="min-w-0 flex-1">
        <div className={cn("flex flex-wrap items-baseline gap-x-1.5 text-sm", dim ? "text-muted-foreground font-normal" : "font-medium")}>
          {weapon.name}
          {awakened > 0 && <span className="text-celadon-ink font-mono text-xs font-semibold tabular-nums">+{awakened}</span>}
          {weapon.awaken && awakened === 0 && (
            <span className="text-celadon-ink border-celadon-ink/40 rounded border px-1 text-[11px] leading-4 font-normal">可覺醒</span>
          )}
        </div>
        <div className="text-muted-foreground text-xs">
          <span className="tabular-nums">Lv{weapon.level}</span> · 傷害 <span className="font-mono tabular-nums">{range(weapon)}</span>
          {!dim && delta !== 0 && (
            <span className={cn("ml-1 font-mono tabular-nums", delta > 0 ? "text-celadon-ink" : "text-muted-foreground")}>
              {delta > 0 ? `+${delta}` : delta}
            </span>
          )}
        </div>
      </div>
      <WeaponAction weapon={weapon} status={status} prevName={prevName} refine={refine} busy={busy} onTake={onTake} />
    </li>
  );
}

function WeaponAction({
  weapon,
  status,
  prevName,
  refine,
  busy,
  onTake,
}: {
  weapon: IdleWeaponInfo;
  status: WeaponStatus;
  prevName: string | null;
  refine: number;
  busy: boolean;
  onTake: () => void;
}) {
  switch (status) {
    case "worn":
      return (
        <Badge variant="outline" className="gap-1">
          <CheckIcon aria-hidden />
          裝備中
        </Badge>
      );
    case "owned":
      return (
        <Button variant="outline" size="sm" className="max-sm:h-10 max-sm:px-3" disabled={busy} onClick={onTake}>
          裝備
        </Button>
      );
    case "buyable":
      return (
        <Button variant="outline" size="sm" className="max-sm:h-10 max-sm:px-3" disabled={busy} onClick={onTake}>
          <FlameIcon aria-hidden />
          兌換 <span className="font-mono tabular-nums">{formatNumber(weapon.value)}</span>
        </Button>
      );
    case "short":
      return (
        <Badge variant="outline" className="text-muted-foreground font-normal">
          差 <span className="font-mono tabular-nums">{formatNumber(weapon.value - refine)}</span>
        </Badge>
      );
    case "needs-prev":
      return (
        <Badge variant="outline" className="text-muted-foreground max-w-36 font-normal">
          <span className="truncate">先換{prevName ?? "前一把"}</span>
        </Badge>
      );
    case "locked":
      return (
        <Badge variant="outline" className="text-muted-foreground gap-1 font-normal">
          <LockIcon aria-hidden />
          Lv{weapon.level}
        </Badge>
      );
  }
}
