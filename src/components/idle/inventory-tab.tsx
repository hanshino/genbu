"use client";

import {
  CheckIcon,
  FlameIcon,
  FlaskConicalIcon,
  FootprintsIcon,
  GemIcon,
  HardHatIcon,
  LockIcon,
  MinusIcon,
  PlusIcon,
  ShieldCheckIcon,
  ShieldIcon,
  ShirtIcon,
  SparklesIcon,
  SwordIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { ItemIcon } from "@/components/common/item-icon";
import { STAT_LABELS } from "@/components/stat-sim/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  AWAKEN_PROB_TOTAL,
  IDLE_DEFAULT_RESTOCK,
  IDLE_GEAR_LINES,
  IDLE_RESTOCK_MAX,
  POTION_THRESHOLD_PCT,
  type IdleGearLine,
  type IdleGearSlot,
} from "@/configs/idle";
import {
  awakenLevel,
  bagEntries,
  bagValue,
  gearLine,
  gearStatus,
  levelAfterFailure,
  nextAwakenStep,
  ownedArmors,
  previousGear,
  previousWeapon,
  weaponStatus,
  wornGearAt,
  wornWeaponId,
  type BagEntry,
  type WeaponStatus,
} from "@/lib/idle/armory";
import type { IdleData, IdleGearInfo, IdleState, IdleWeaponInfo } from "@/lib/idle/types";
import { formatNumber } from "@/lib/idle/view";
import type { PanelBonus, StatKey } from "@/lib/types/stat-sim";
import { cn } from "@/lib/utils";

type SlotKey = "weapon" | IdleGearSlot;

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
  onRefine: refineProp,
  onTake: takeProp,
  onAwaken: awakenProp,
  onTakeGear: takeGearProp,
  onRestock,
  defense,
}: {
  state: IdleState;
  data: IdleData;
  busy: boolean;
  /** 改藥鋪自動補貨的設定。 */
  onRestock: (itemId: number, keep: number) => void;
  /** 兌換或換上一件防具。 */
  onTakeGear: (item: IdleGearInfo) => void;
  /** 面板的防禦與體力上限（含防具），顯示在裝備合計旁邊。 */
  defense: { def: number; hpMax: number };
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
  const [slot, setSlot] = useState<SlotKey>("weapon");
  // 最近一次操作是不是改補貨：錯誤訊息顯示在那個操作旁邊（藥鋪 or 裝備區）。
  const [shopLast, setShopLast] = useState(false);
  const notShop =
    <A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => {
      setShopLast(false);
      fn(...args);
    };
  const onRefine = notShop(refineProp);
  const onTake = notShop(takeProp);
  const onAwaken = notShop(awakenProp);
  const onTakeGear = notShop(takeGearProp);
  const restockKey = `${(state.restock ?? IDLE_DEFAULT_RESTOCK).itemId}-${(state.restock ?? IDLE_DEFAULT_RESTOCK).keep}`;
  const selected = entries.find((e) => e.itemId === picked) ?? entries[0] ?? null;
  const total = bagValue(entries);
  const count = entries.reduce((n, e) => n + e.count, 0);
  const kept = entries.reduce((n, e) => (e.kept ? n + e.count : n), 0);
  const keptKinds = [
    entries.some((e) => e.potion != null) ? "回血藥" : null,
    entries.some((e) => e.kept && e.potion == null) ? "魂石" : null,
  ].filter(Boolean);
  const keptLabel = keptKinds.join("、");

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
                    {selected.potion != null ? (
                      `體力低於 ${POTION_THRESHOLD_PCT}% 時自動喝，每瓶回 ${formatNumber(selected.potion)}`
                    ) : selected.kept ? (
                      "稀有材料，之後鑲嵌用得到"
                    ) : (
                      <>
                        每個 <span className="font-mono tabular-nums">{formatNumber(selected.value)}</span> · 小計{" "}
                        <span className="font-mono tabular-nums">{formatNumber(selected.value * selected.count)}</span>
                      </>
                    )}
                  </div>
                </div>
                {selected.potion != null ? (
                  <span className="text-celadon-ink border-border inline-flex h-6 items-center gap-1 rounded-md border px-2 text-xs">
                    <FlaskConicalIcon className="size-3.5" aria-hidden />
                    留著自動喝
                  </span>
                ) : selected.kept ? (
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
                {kept > 0 && <span className="block text-xs">{keptLabel} {formatNumber(kept)} 件先收著，不算</span>}
              </span>
              <Button className="h-10 px-4" disabled={busy || total === 0} onClick={() => onRefine(null)}>
                <FlameIcon aria-hidden />
                全部煉化
              </Button>
            </div>
          </>
        )}

        <PotionShop
          key={restockKey}
          state={state}
          data={data}
          busy={busy}
          error={shopLast ? error : null}
          onSave={(itemId, keep) => {
            setShopLast(true);
            onRestock(itemId, keep);
          }}
        />
      </section>

      <section
        className="border-border space-y-3 border-t p-4 sm:p-5 md:border-t-0 md:border-l"
        aria-labelledby="armory-title"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="armory-title" className="font-heading text-lg font-bold">
            裝備
          </h2>
          <span className="flex items-baseline gap-2">
            <span className="text-muted-foreground text-[13px]">煉化值</span>
            <b className="font-mono text-2xl font-semibold tabular-nums">{formatNumber(state.refine ?? 0)}</b>
          </span>
          {/* 這一格一直都在（空的時候沒有高度），內容變了才會被念出來。 */}
          <p role="status" className="text-muted-foreground basis-full text-right text-[13px]">
            {error ? null : status}
          </p>
          {error && !shopLast && (
            <p role="alert" className="text-destructive basis-full text-sm">
              {error}
            </p>
          )}
        </div>

        <GearBar
          state={state}
          data={data}
          weapon={worn ? { name: worn.name, iconUrl: worn.iconUrl } : data.weapon ? { name: data.weapon.name, iconUrl: null } : null}
          slot={slot}
          onSlot={setSlot}
        />
        <GearTotals state={state} data={data} defense={defense} />

        {slot === "weapon" ? (
          <>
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
          </>
        ) : (
          <GearPanel state={state} data={data} slot={slot} busy={busy} onTake={onTakeGear} />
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
      aria-label={`${entry.name} ${entry.count} 個${entry.potion != null ? "，留著自動喝" : entry.kept ? "，先收著不能煉化" : ""}`}
      title={entry.name}
      onClick={onPick}
      className={cn(
        "border-border/60 bg-muted/50 hover:bg-muted relative grid aspect-square place-items-center rounded-lg border transition-colors",
        "focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        active && "border-foreground bg-card hover:bg-card",
      )}
    >
      {entry.potion != null ? (
        <FlaskConicalIcon className="text-celadon-ink absolute top-1 left-1 size-3.5" aria-hidden />
      ) : (
        entry.kept && <GemIcon className="text-muted-foreground absolute top-1 left-1 size-3.5" aria-hidden />
      )}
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

/** 一小段文字整塊換行（容器夠寬時照常接在同一行）。 */
const Phrase = ({ children }: { children: ReactNode }) => <span className="inline-block">{children}</span>;

/**
 * 藥鋪自動補貨：選一種藥、保持幾瓶，按「儲存」才送出（調瓶數不會每按一下就存一次）。
 * 存好的設定一變，草稿跟著重設（外層用設定當 key）。
 */
function PotionShop({
  state,
  data,
  busy,
  error,
  onSave,
}: {
  state: IdleState;
  data: IdleData;
  busy: boolean;
  /** 最近一次是改補貨失敗時才有：顯示在儲存按鈕旁邊。 */
  error: string | null;
  onSave: (itemId: number, keep: number) => void;
}) {
  const shop = data.shopPotions ?? [];
  const saved = state.restock ?? IDLE_DEFAULT_RESTOCK;
  const [itemId, setItemId] = useState<number>(saved.itemId);
  const [keepText, setKeepText] = useState(String(saved.keep));
  if (shop.length === 0) return null;
  const parsed = Number(keepText);
  const keepValid = keepText.trim() !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= IDLE_RESTOCK_MAX;
  const keep = keepValid ? parsed : saved.keep;
  const setKeep = (n: number) => setKeepText(String(Math.max(0, Math.min(IDLE_RESTOCK_MAX, n))));
  const dirty = itemId !== saved.itemId || (keepValid && parsed !== saved.keep);
  const picked = shop.find((p) => p.itemId === itemId) ?? shop[0];
  const pickedName = data.items[picked.itemId]?.name ?? `道具 ${picked.itemId}`;
  const have = state.bag?.[picked.itemId] ?? 0;
  const short = !dirty && keep > 0 && have < keep && state.money < picked.price;

  return (
    <div className="border-border space-y-3 border-t pt-4" role="group" aria-labelledby="shop-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="shop-title" className="font-heading text-base font-bold">
          藥鋪・自動補貨
        </h3>
        <span className="text-muted-foreground text-[13px]">
          金錢 <b className="text-foreground font-mono tabular-nums">{formatNumber(state.money)}</b>
        </span>
      </div>

      <div role="radiogroup" aria-label="補哪一種藥" className="grid grid-cols-2 gap-1.5 sm:gap-2">
        {shop.map((p) => {
          const info = data.items[p.itemId];
          const active = p.itemId === itemId;
          return (
            <button
              key={p.itemId}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setItemId(p.itemId)}
              className={cn(
                "border-border/60 bg-muted/50 hover:bg-muted flex min-h-12 items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors",
                "focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
                active && "border-foreground bg-card hover:bg-card",
              )}
            >
              <span className="grid size-8 shrink-0 place-items-center">
                {info?.iconUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- hotlink 直連 img.hanshino.dev（同 ItemIcon）
                  <img src={info.iconUrl} alt="" className="size-8 [image-rendering:pixelated]" />
                ) : (
                  <FlaskConicalIcon className="text-muted-foreground size-5" aria-hidden />
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm">{info?.name ?? `道具 ${p.itemId}`}</span>
                <span className="text-muted-foreground block text-xs whitespace-nowrap">
                  回 <span className="tabular-nums">{formatNumber(data.potions?.[p.itemId] ?? 0)}</span> ·{" "}
                  <span className="font-mono tabular-nums">{formatNumber(p.price)}</span> 錢
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor="restock-keep" className="text-sm">
          保持
        </label>
        <div className="flex items-center">
          <Button
            variant="outline"
            size="icon"
            className="size-9 rounded-r-none"
            aria-label="少一瓶"
            disabled={keep <= 0}
            onClick={() => setKeep(keep - 1)}
          >
            <MinusIcon aria-hidden />
          </Button>
          <input
            id="restock-keep"
            inputMode="numeric"
            value={keepText}
            onChange={(e) => setKeepText(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
            aria-invalid={!keepValid}
            className="border-input bg-background focus-visible:ring-ring h-9 w-12 border-y text-center font-mono text-sm tabular-nums outline-none focus-visible:ring-2"
          />
          <Button
            variant="outline"
            size="icon"
            className="size-9 rounded-l-none"
            aria-label="多一瓶"
            disabled={keep >= IDLE_RESTOCK_MAX}
            onClick={() => setKeep(keep + 1)}
          >
            <PlusIcon aria-hidden />
          </Button>
        </div>
        <span className="text-sm">瓶</span>
        {dirty || !keepValid ? (
          <Button className="ml-auto h-9 px-4" disabled={busy || !keepValid} onClick={() => onSave(itemId, keep)}>
            儲存
          </Button>
        ) : (
          <Button variant="ghost" className="text-muted-foreground ml-auto h-9 px-3" disabled>
            <CheckIcon aria-hidden />
            已儲存
          </Button>
        )}
      </div>

      {error || !keepValid ? (
        <p role="alert" className="text-destructive text-sm">
          {error ?? `請填 0 到 ${IDLE_RESTOCK_MAX} 的瓶數（0 = 不買）。`}
        </p>
      ) : (
        <p className={cn("text-xs leading-relaxed", short ? "text-destructive" : "text-muted-foreground")}>
          {/* 每一句是一塊，手機上不會只剩一個「。」掉到下一行。 */}
          {keep === 0 ? (
            <Phrase>不自動買藥：只喝背包裡現有的。</Phrase>
          ) : short ? (
            <>
              <Phrase>金錢不夠買{pickedName}（一瓶 {formatNumber(picked.price)}），</Phrase>
              <Phrase>打怪賺到錢就會補。</Phrase>
            </>
          ) : (
            <>
              <Phrase>{pickedName}少於 {keep} 瓶就用金錢補，</Phrase>
              <Phrase>錢不夠時買得起幾瓶算幾瓶。</Phrase>
            </>
          )}
          {keep > 0 && (
            <span className="text-muted-foreground block">
              現有 <span className="tabular-nums">{formatNumber(have)}</span> 瓶
              {(state.stats.bought ?? 0) > 0 && (
                <>
                  {" "}
                  · 累計買了 <span className="tabular-nums">{formatNumber(state.stats.bought ?? 0)}</span> 瓶、花{" "}
                  <span className="tabular-nums">{formatNumber(state.stats.spent ?? 0)}</span>
                </>
              )}
            </span>
          )}
        </p>
      )}
    </div>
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
  /** 武器或防具：只用到兌換價與需求等級。 */
  weapon: Pick<IdleWeaponInfo, "value" | "level">;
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

// ---------------------------------------------------------------------------
// 防具
// ---------------------------------------------------------------------------

const SLOTS: { key: SlotKey; label: string; icon: LucideIcon }[] = [
  { key: "weapon", label: "右手", icon: SwordIcon },
  { key: "body", label: "身", icon: ShirtIcon },
  { key: "cap", label: "頭", icon: HardHatIcon },
  { key: "foot", label: "腳", icon: FootprintsIcon },
  { key: "left", label: "左手", icon: ShieldIcon },
];

/** 防具卡上列的素質：負重不列。 */
const SHOWN_STATS = (Object.keys(STAT_LABELS) as StatKey[]).filter((k) => k !== "weight");

function statParts(stats: PanelBonus): [StatKey, number][] {
  return SHOWN_STATS.flatMap((k) => (stats[k] ? [[k, stats[k]!] as [StatKey, number]] : []));
}

const statText = (stats: PanelBonus) => statParts(stats).map(([k, v]) => `${STAT_LABELS[k]} ${v}`).join(" · ") || "—";

/** 上面那排五格：點哪格，下面就換成那一格的清單。 */
function GearBar({
  state,
  data,
  weapon,
  slot,
  onSlot,
}: {
  state: IdleState;
  data: IdleData;
  weapon: { name: string; iconUrl: string | null } | null;
  slot: SlotKey;
  onSlot: (slot: SlotKey) => void;
}) {
  return (
    <div role="group" aria-label="部位" className="grid grid-cols-5 gap-1.5 sm:gap-2">
      {SLOTS.map(({ key, label, icon: Icon }) => {
        const blocked = key === "left" && data.twoHanded;
        const item = key === "weapon" ? weapon : wornGearAt(state, data, key);
        const name = blocked ? "雙手武器" : (item?.name ?? (key === "weapon" ? "空手" : "未裝備"));
        const active = slot === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            aria-label={`${label}：${name}`}
            onClick={() => onSlot(key)}
            className={cn(
              "border-border/60 bg-muted/50 hover:bg-muted grid min-h-[86px] content-start justify-items-center gap-0.5 rounded-lg border px-1 pt-2 pb-1.5 transition-colors",
              "focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
              active && "border-foreground bg-card hover:bg-card",
            )}
          >
            <span className="text-muted-foreground text-[11px]">{label}</span>
            <span className="grid size-9 place-items-center">
              {item?.iconUrl && !blocked ? (
                // eslint-disable-next-line @next/next/no-img-element -- hotlink 直連 img.hanshino.dev（同 ItemIcon）
                <img src={item.iconUrl} alt="" className="size-8 [image-rendering:pixelated]" />
              ) : blocked ? (
                <LockIcon className="text-muted-foreground size-5 opacity-50" aria-hidden />
              ) : (
                <Icon className="text-muted-foreground size-5 opacity-55" aria-hidden />
              )}
            </span>
            <span className={cn("max-w-full truncate text-xs", (!item || blocked) && "text-muted-foreground")}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 身上防具的素質合計，加上面板的防禦與體力上限。 */
function GearTotals({ state, data, defense }: { state: IdleState; data: IdleData; defense: { def: number; hpMax: number } }) {
  const sum: PanelBonus = {};
  for (const slot of ["body", "cap", "foot", "left"] as const) {
    if (slot === "left" && data.twoHanded) continue;
    const item = wornGearAt(state, data, slot);
    for (const [k, v] of statParts(item?.stats ?? {})) sum[k] = (sum[k] ?? 0) + v;
  }
  const parts = statParts(sum);
  return (
    <p className="text-muted-foreground flex flex-wrap gap-x-3.5 gap-y-0.5 text-xs">
      <span>身上防具合計</span>
      {parts.length === 0 ? (
        <span>還沒有穿防具</span>
      ) : (
        parts.map(([k, v]) => (
          <span key={k}>
            {STAT_LABELS[k]} <b className="text-foreground font-medium tabular-nums">+{formatNumber(v)}</b>
          </span>
        ))
      )}
      <span>
        面板防禦 <b className="text-foreground font-medium tabular-nums">{formatNumber(Math.floor(defense.def))}</b>
      </span>
      <span>
        體力上限 <b className="text-foreground font-medium tabular-nums">{formatNumber(defense.hpMax)}</b>
      </span>
    </p>
  );
}

const SLOT_LABEL: Record<IdleGearSlot, string> = { body: "身", cap: "頭", foot: "腳", left: "左手" };
const BODY_LINES = (Object.keys(IDLE_GEAR_LINES) as IdleGearLine[]).filter((l) => IDLE_GEAR_LINES[l].slot === "body");
const LINE_HINT: Partial<Record<IdleGearLine, string>> = { armor: "防禦高", robe: "護勁高" };

/** 一個防具部位：身上這件 + 兌換清單（一件一件往上換，等級不到上鎖）。身那格多一個甲／袍切換。 */
function GearPanel({
  state,
  data,
  slot,
  busy,
  onTake,
}: {
  state: IdleState;
  data: IdleData;
  slot: IdleGearSlot;
  busy: boolean;
  onTake: (item: IdleGearInfo) => void;
}) {
  const worn = wornGearAt(state, data, slot);
  const [bodyLine, setBodyLine] = useState<IdleGearLine>(() =>
    worn && slot === "body" ? worn.line : (BODY_LINES[0] ?? "armor"),
  );

  if (slot === "left" && data.twoHanded) {
    return (
      <div className="border-border text-muted-foreground flex items-start gap-2.5 rounded-lg border border-dashed p-3.5 text-[13px]">
        <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <b className="text-foreground font-medium">拳套用雙手，不能裝盾。</b>
          <br />
          換成刀、劍或匕首流派後就能兌換盾牌。
        </p>
      </div>
    );
  }

  const lineKey: IdleGearLine =
    slot === "body" ? bodyLine : ((Object.keys(IDLE_GEAR_LINES) as IdleGearLine[]).find((l) => IDLE_GEAR_LINES[l].slot === slot) ?? "cap");
  const line = gearLine(data, lineKey);
  const wornHere = worn && worn.line === lineKey ? worn : null;
  const wornIndex = wornHere ? line.findIndex((g) => g.id === wornHere.id) : -1;
  const owned = ownedArmors(state);
  // 比身上這件弱、已經擁有的（含新手裝）不列；太遠的等級先藏起來。
  const candidates = line.filter((g, i) => g.id !== wornHere?.id && !(i < wornIndex && owned.includes(g.id)));
  const near = candidates.filter((g) => g.level <= state.level + LEVEL_AHEAD);
  // 附近等級都沒有東西（例如 Lv1 的甲線）時，至少列出下一件，看得到要練到幾級。
  const listed = near.length > 0 ? near : candidates.slice(0, 1);
  const firstHidden = candidates.find((g) => !listed.includes(g));
  const refine = state.refine ?? 0;
  const FallbackIcon = SLOTS.find((s) => s.key === slot)?.icon ?? ShirtIcon;

  return (
    <>
      {slot === "body" && BODY_LINES.length > 1 && (
        <div role="group" aria-label="衣服種類" className="border-border bg-muted/50 inline-flex gap-0.5 rounded-lg border p-0.5">
          {BODY_LINES.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={bodyLine === l}
              onClick={() => setBodyLine(l)}
              className={cn(
                "text-muted-foreground rounded-md px-3 py-1 text-[13px] max-sm:py-2",
                "focus-visible:ring-ring outline-none focus-visible:ring-2",
                bodyLine === l && "bg-card text-foreground font-medium shadow-xs",
              )}
            >
              {IDLE_GEAR_LINES[l].label}
              {LINE_HINT[l] && <small className="ml-1 text-[11px] opacity-85">{LINE_HINT[l]}</small>}
            </button>
          ))}
        </div>
      )}

      <div className="border-border/60 bg-muted/50 flex items-center gap-3.5 rounded-lg border p-3.5">
        {wornHere ? (
          <ItemIcon image={icon(wornHere.iconUrl)} alt="" className="bg-card size-14" pixelated />
        ) : (
          <span className="border-border bg-card grid size-14 shrink-0 place-items-center rounded-lg border">
            <FallbackIcon className="text-muted-foreground size-6 opacity-50" aria-hidden />
          </span>
        )}
        <div className="min-w-0">
          <div className="text-muted-foreground text-xs">{SLOT_LABEL[slot]}</div>
          {wornHere ? (
            <>
              <div className="text-base font-bold">{wornHere.name}</div>
              <div className="text-muted-foreground text-xs">{statText(wornHere.stats)}</div>
            </>
          ) : (
            <>
              <div className="text-base font-medium">
                {slot === "body" && worn ? `${IDLE_GEAR_LINES[lineKey].label}線還沒有換過` : "空著"}
              </div>
              <div className="text-muted-foreground text-xs">
                {slot === "body" && worn ? `身上穿的是${worn.name}` : "兌換下面的防具就會穿上"}
              </div>
            </>
          )}
        </div>
      </div>

      {line.length === 0 ? (
        <p className="text-muted-foreground text-sm">這個部位還沒有可以兌換的防具。</p>
      ) : (
        <ul className="divide-border/70 divide-y">
          {listed.map((g) => {
            const status = gearStatus(g, state, data);
            if (status === "blocked") return null;
            const dim = status === "locked" || status === "needs-prev";
            const delta = statParts(g.stats).flatMap(([k, v]) => {
              const d = v - (worn?.stats[k] ?? 0);
              return d === 0 ? [] : [[k, d] as [StatKey, number]];
            });
            return (
              <li key={g.id} className="flex min-h-14 items-center gap-3 py-2.5">
                <ItemIcon image={icon(g.iconUrl)} alt="" className={cn("size-9 border-0 bg-transparent", dim && "opacity-45 grayscale")} pixelated />
                <div className="min-w-0 flex-1">
                  <div className={cn("text-sm", dim ? "text-muted-foreground font-normal" : "font-medium")}>{g.name}</div>
                  <div className="text-muted-foreground text-xs">
                    <span className="tabular-nums">Lv{g.level}</span> · {statText(g.stats)}
                    {!dim &&
                      delta.map(([k, d]) => (
                        <span key={k} className={cn("ml-1.5 whitespace-nowrap tabular-nums", d > 0 ? "text-celadon-ink" : "text-muted-foreground")}>
                          {STAT_LABELS[k]} <span className="font-mono">{d > 0 ? `+${d}` : d}</span>
                        </span>
                      ))}
                  </div>
                </div>
                <WeaponAction
                  weapon={g}
                  status={status}
                  prevName={previousGear(g, data)?.name ?? null}
                  refine={refine}
                  busy={busy}
                  onTake={() => onTake(g)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {firstHidden && <p className="text-muted-foreground px-1 text-xs">Lv{firstHidden.level} 以上的防具先不列出。</p>}
    </>
  );
}
