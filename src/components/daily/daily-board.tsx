"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ItemIcon } from "@/components/common/item-icon";
import { SceneImage, textLink } from "@/components/daily/scene-image";
import { TodayPanel, WeekTable } from "@/components/daily/schedule";
import { CLAN_MISSIONS, DUNGEON_BANDS, TOWER_LEVELS } from "@/lib/daily-dungeons";
import { MAX_LEVEL, taipeiTime } from "@/lib/event-schedule";
import { parseLevel, useMyLevel } from "@/lib/hooks/use-my-level";
import type { CollectionQuest, DailyDungeon } from "@/lib/queries/daily";
import { cn } from "@/lib/utils";

const TICK_MS = 20_000;
const QUEST_PREVIEW = 8;

/** 從伺服器給的時間開始，之後每 20 秒與切回分頁時對時。 */
function useNow(initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick);
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

function LevelInput({ onInvalid }: { onInvalid: (invalid: boolean) => void }) {
  const [level, setLevel] = useMyLevel();
  // 填錯時先留著玩家打的字，不寫進紀錄
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="relative">
      <label className="flex items-center gap-2 text-sm font-medium">
        我的等級
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_LEVEL}
          placeholder="全部"
          value={draft ?? level ?? ""}
          aria-invalid={draft !== null}
          aria-describedby="my-level-error"
          className="h-10 w-[84px] bg-card md:text-base"
          onChange={(e) => {
            const raw = e.target.value;
            const next = parseLevel(raw);
            // 打到一半的非數字，瀏覽器會給空字串，靠 badInput 分辨
            const invalid = next === null && (raw !== "" || e.target.validity.badInput);
            setDraft(invalid ? raw : null);
            onInvalid(invalid);
            if (!invalid) setLevel(next);
          }}
        />
      </label>
      <p
        id="my-level-error"
        role="status"
        className="text-xs text-primary-ink sm:absolute sm:top-full sm:right-0 sm:whitespace-nowrap"
      >
        {draft !== null && `等級請填 1 到 ${MAX_LEVEL}`}
      </p>
    </div>
  );
}

function DungeonCard({ d, showLevel }: { d: DailyDungeon; showLevel: boolean }) {
  return (
    <li className="group text-sm">
      <div className="overflow-hidden rounded-lg">
        <SceneImage
          name={String(d.id)}
          width={720}
          height={450}
          className="aspect-[8/5] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-[1.04]"
        />
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <h4 className="font-heading text-base font-semibold">{d.name}</h4>
        {showLevel && <span className="font-medium whitespace-nowrap">Lv{d.level}</span>}
      </div>
      <p className="text-muted-foreground">
        {d.map} · {d.npc}
      </p>
      {(d.reward || d.guide) && (
        <div className="mt-1 flex min-h-6 items-center gap-1.5">
          {d.reward && (
            <>
              <ItemIcon image={d.reward.image} alt="" className="size-6 border-0 bg-transparent" />
              <Link href={`/items/${d.reward.id}`} className={textLink}>
                {d.reward.name}
              </Link>
            </>
          )}
          {d.guide && (
            <Link
              href={`/guides/${d.guide}`}
              aria-label={`看${d.name}攻略`}
              className={cn(textLink, "ml-auto whitespace-nowrap")}
            >
              看攻略
            </Link>
          )}
        </div>
      )}
    </li>
  );
}

function Dungeons({ dungeons, level }: { dungeons: DailyDungeon[]; level: number | null }) {
  const [picked, setPicked] = useState<string | null>(null);
  const bands = DUNGEON_BANDS.map((b) => ({
    ...b,
    items: dungeons.filter(
      (d) => d.level >= b.min && d.level <= b.max && (level === null || d.level <= level),
    ),
  })).filter((b) => b.items.length > 0);
  const current = bands.find((b) => b.label === picked) ?? bands[0];

  return (
    <section className="mt-11 sm:mt-14">
      <h2 className="mb-4 text-2xl font-bold">每日副本</h2>
      {bands.length === 0 && (
        <p className="text-sm text-muted-foreground">Lv20 開始有第一個每日副本。</p>
      )}
      {/* 手機一次只看一段，桌機全部列出 */}
      {bands.length > 1 && (
        <ToggleGroup
          aria-label="副本等級"
          value={[current.label]}
          onValueChange={(v) => v[0] && setPicked(v[0])}
          className="mb-4 flex w-full sm:hidden"
        >
          {bands.map((b) => (
            <ToggleGroupItem key={b.label} value={b.label} className="h-10 flex-1 px-1">
              {b.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {bands.map((b, i) => (
        <div
          key={b.label}
          className={cn(
            "sm:grid sm:grid-cols-[132px_1fr] sm:gap-6",
            i > 0 && "sm:mt-9 sm:border-t sm:pt-9",
            b !== current && "hidden",
          )}
        >
          <h3 className="hidden text-2xl leading-none font-bold whitespace-nowrap sm:block">
            {b.label}
          </h3>
          <ul
            className={cn(
              "grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4",
              b.min > 120 ? "lg:grid-cols-3 lg:gap-x-5" : "lg:grid-cols-4",
            )}
          >
            {b.items.map((d) => (
              <DungeonCard key={d.id} d={d} showLevel={b.min !== b.max} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function TowerAndClan({ level }: { level: number | null }) {
  const card = "overflow-hidden rounded-xl border bg-card";
  return (
    <div className="mt-11 grid gap-5 sm:mt-14 md:grid-cols-2">
      <section className={card}>
        <SceneImage name="tower" width={1200} height={640} className="aspect-[12/5]" />
        <div className="px-[18px] pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
          <h2 className="text-2xl font-bold">神武玄天塔</h2>
          <p className="text-sm text-muted-foreground">玄天之境 · 燕飄風</p>
          <ol className="mt-4 grid grid-cols-6 text-sm font-bold sm:text-base">
            {TOWER_LEVELS.map((lv) => {
              const locked = level !== null && level < lv;
              return (
                <li
                  key={lv}
                  className={cn(
                    "border-t-[3px] border-foreground pt-2.5",
                    locked && "border-border font-medium text-muted-foreground",
                  )}
                >
                  Lv{lv}
                </li>
              );
            })}
          </ol>
        </div>
      </section>
      <section className={card}>
        <SceneImage name="guild" width={1200} height={640} className="aspect-[12/5]" />
        <div className="px-[18px] pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
          <h2 className="text-2xl font-bold">家族任務</h2>
          <p className="text-sm text-muted-foreground">
            天外天境 · 家族特使，獎勵是晶華碎片和三種家族勳章
          </p>
          <ul className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2 text-sm font-medium">
            {CLAN_MISSIONS.map((m) => (
              <li key={m.id}>
                <Link href={`/missions/${m.id}`} className={textLink}>
                  {m.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

const formatExp = (n: number) =>
  n >= 10_000 ? `${Number((n / 10_000).toFixed(1))} 萬` : n.toLocaleString("en-US");

function Collection({ quests, level }: { quests: CollectionQuest[]; level: number | null }) {
  const [all, setAll] = useState(false);
  const fit = quests.filter((q) => level === null || (level >= q.minLevel && level <= q.maxLevel));
  const shown = all ? fit : fit.slice(0, QUEST_PREVIEW);
  return (
    <section className="mt-11 sm:mt-14">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-2xl font-bold">收集委託</h2>
        <p className="text-sm text-muted-foreground">
          {fit.length === 0
            ? `Lv${level} 沒有可以接的，等級上限最高到 ${Math.max(...quests.map((q) => q.maxLevel))}`
            : `${level === null ? "共" : `Lv${level} 可以接`} ${fit.length} 個，經驗高的在前`}
        </p>
      </div>
      <ul className="grid gap-x-10 lg:grid-cols-2">
        {shown.map((q) => (
          <li
            key={q.id}
            className="grid grid-cols-[40px_1fr_auto] items-center gap-x-3.5 border-t py-3 text-sm"
          >
            <ItemIcon image={q.item.image} alt="" className="size-10 border-0 bg-secondary p-1" />
            <div>
              <Link href={`/missions/${q.id}`} className={cn(textLink, "font-medium")}>
                {q.name}
              </Link>
              <p className="text-muted-foreground">
                {q.npc && `${q.npc} · `}
                <Link href={`/items/${q.item.id}`} className={textLink}>
                  {q.item.name}
                </Link>{" "}
                {q.qty} 個
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="text-base font-bold">{formatExp(q.exp)}</p>
              <p className="text-xs text-muted-foreground">
                Lv{q.minLevel}–{q.maxLevel}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {fit.length > QUEST_PREVIEW && (
        <Button variant="outline" className="mt-4" onClick={() => setAll((v) => !v)}>
          {all ? `只看前 ${QUEST_PREVIEW} 個` : `顯示全部 ${fit.length} 個`}
        </Button>
      )}
    </section>
  );
}

export function DailyBoard({
  initialNow,
  dungeons,
  quests,
}: {
  initialNow: number;
  dungeons: DailyDungeon[];
  quests: CollectionQuest[];
}) {
  const now = taipeiTime(useNow(initialNow));
  const [saved] = useMyLevel();
  const [invalid, setInvalid] = useState(false);
  const level = invalid ? null : saved;
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-3xl font-bold">每日與活動</h1>
        <LevelInput onInvalid={setInvalid} />
      </div>
      <TodayPanel now={now} level={level} />
      <WeekTable today={now.day} level={level} />
      <Dungeons dungeons={dungeons} level={level} />
      <TowerAndClan level={level} />
      <Collection quests={quests} level={level} />
    </>
  );
}
