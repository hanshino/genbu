"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownToDotIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon,
  LoaderPinwheelIcon,
  XIcon,
} from "lucide-react";
import { EntityPortrait } from "@/components/common/entity-portrait";
import { PortalCard, isSameMap, portalTitle } from "@/components/maps/portal-card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { EntityImage } from "@/lib/queries/images";
import type {
  NpcPlacement,
  PortalExit,
  PortalPoint,
  StageMapImage,
  StageMonsterMarker,
} from "@/lib/queries/maps";
import type { StageKind } from "@/lib/types/stage";

export interface MapMonster extends StageMonsterMarker {
  image?: EntityImage | null;
}

interface StageMapViewerProps {
  stageName: string;
  image: StageMapImage | null;
  placements: NpcPlacement[];
  focusedPlacementId?: number;
  /** 已由 buildMonsterMarkers 算好 highHp 與百分比座標；UI 不再做任何判斷。 */
  monsters?: MapMonster[];
  /** 地圖踩點傳送出口；每個出口區一個標記。 */
  portals?: PortalExit[];
  /** 目前地圖，用來判斷傳點目的地是不是本圖。 */
  stageKind?: StageKind;
  stageId?: number;
  /** 清單右側欄（出入口、同區域地圖、相關任務），由 Server Component 傳入。 */
  aside?: React.ReactNode;
}

interface Entity {
  key: string;
  /** m 怪物、n NPC、p 傳點。 */
  kind: "m" | "n" | "p";
  /** 地圖與清單共用的識別：怪物 1..N、NPC A..Z/AA..；傳點用圖示不用代號。 */
  tag: string;
  /** 怪物才有；NPC 用前景色方塊、傳點用中性色圓。 */
  color?: string;
  name: string;
  image: EntityImage | null;
  points: { left: number; top: number; placementId?: number }[];
  monster?: MapMonster;
  exit?: PortalExit;
  /** NPC 才有：遊戲畫面上的座標。 */
  coords?: string[];
}

interface MapPoint {
  pid: string;
  entity: Entity;
  index: number;
  left: number;
  top: number;
}

/** 螢幕上兩點距離小於這個像素就合成一個數字圈。 */
const CLUSTER_PX = 24;
const MARKER_COLORS = 12; // 對應 globals.css 的 --marker-1..12

const markerColor = (i: number) => `var(--marker-${(i % MARKER_COLORS) + 1})`;

/** 0→A … 25→Z、26→AA …（NPC 超過 26 位的地圖也有唯一代號）。 */
export function letterTag(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  }
  return s;
}

/**
 * 貪婪分群：依序把點丟進第一個質心距離 < threshold 的群，否則自成一群。
 * threshold <= 0 時不分群。
 * ponytail: O(n × 群數)，本站單圖最多約 300 點無感；上千點再換 grid bucket。
 */
export function clusterPoints<T extends { x: number; y: number }>(
  points: T[],
  threshold: number,
): { x: number; y: number; members: T[] }[] {
  const groups: { x: number; y: number; members: T[] }[] = [];
  for (const p of points) {
    const g =
      threshold > 0 ? groups.find((c) => Math.hypot(c.x - p.x, c.y - p.y) < threshold) : undefined;
    if (!g) {
      groups.push({ x: p.x, y: p.y, members: [p] });
      continue;
    }
    g.members.push(p);
    g.x = g.members.reduce((s, q) => s + q.x, 0) / g.members.length;
    g.y = g.members.reduce((s, q) => s + q.y, 0) / g.members.length;
  }
  return groups;
}

function formatRatio(r: number) {
  return r >= 100 ? Math.round(r).toLocaleString() : r.toFixed(1);
}

function useElementWidth<T extends HTMLElement>() {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const DESKTOP_MQ = "(min-width: 768px)";

/** 傳點資訊在桌機用浮動卡片、手機放地圖下方；只掛一份，縮圖不會下載兩次。 */
function useIsDesktop() {
  return React.useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia?.(DESKTOP_MQ);
      mq?.addEventListener("change", onChange);
      return () => mq?.removeEventListener("change", onChange);
    },
    () => window.matchMedia?.(DESKTOP_MQ).matches ?? true,
    () => true,
  );
}

export function StageMapViewer({
  stageName,
  image,
  placements,
  focusedPlacementId,
  monsters,
  portals,
  stageKind,
  stageId,
  aside,
}: StageMapViewerProps) {
  const entities = React.useMemo<Entity[]>(() => {
    const list: Entity[] = (monsters ?? []).map((m, i) => ({
      key: `m:${m.npcId}`,
      kind: "m",
      tag: String(i + 1),
      color: markerColor(i),
      name: m.name,
      image: m.image ?? null,
      points: m.points,
      monster: m,
    }));
    const npcs = new Map<number, Entity>();
    for (const p of placements) {
      let e = npcs.get(p.npcId);
      if (!e) {
        e = {
          key: `n:${p.npcId}`,
          kind: "n",
          tag: letterTag(npcs.size),
          name: p.name ?? `NPC #${p.npcId}`,
          image: p.image,
          points: [],
          coords: [],
        };
        npcs.set(p.npcId, e);
      }
      e.coords!.push(`(${p.x}, ${p.y})`);
      // raw_x/raw_y 是合成圖像素座標，直接換百分比即與圖片對齊（見 NpcPlacement 註解）。
      if (image && image.imgWidth > 0 && image.imgHeight > 0) {
        e.points.push({
          placementId: p.placementId,
          left: (p.rawX / image.imgWidth) * 100,
          top: (p.rawY / image.imgHeight) * 100,
        });
      }
    }
    const hasImage = image != null && image.imgWidth > 0 && image.imgHeight > 0;
    const exits: Entity[] = (portals ?? []).map((x) => ({
      key: `p:${x.key}`,
      kind: "p",
      tag: "",
      name: portalTitle(x),
      image: null,
      points: hasImage
        ? [
            {
              left: (x.center[0] / image.imgWidth) * 100,
              top: (x.center[1] / image.imgHeight) * 100,
            },
          ]
        : [],
      exit: x,
    }));
    return [...list, ...npcs.values(), ...exits];
  }, [monsters, placements, portals, image]);

  const [hidden, setHidden] = React.useState<Set<string>>(() => new Set());
  const [pinned, setPinned] = React.useState<string | null>(null);
  const [pinnedPoint, setPinnedPoint] = React.useState<string | null>(null);
  const [hoverKey, setHoverKey] = React.useState<string | null>(null);
  const [openId, setOpenId] = React.useState<string | null>(null);
  // 傳點對話選項；換開別的卡片（或關閉）就清掉，同樣用 derive-on-change。
  const [portalPick, setPortalPick] = React.useState<string | null>(null);
  const [pickFor, setPickFor] = React.useState<string | null>(null);
  if (pickFor !== openId) {
    setPickFor(openId);
    setPortalPick(null);
  }
  const isDesktop = useIsDesktop();
  const [mapRef, width] = useElementWidth<HTMLDivElement>();
  const figureRef = React.useRef<HTMLElement>(null);
  // 首次出現時標記依序落下；之後重新分群產生的新標記不再延遲。
  const [settled, setSettled] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setSettled(true), 1500);
    return () => clearTimeout(t);
  }, []);

  const focusedPoint = React.useMemo(() => {
    if (
      focusedPlacementId == null ||
      !Number.isSafeInteger(focusedPlacementId) ||
      focusedPlacementId <= 0
    )
      return null;
    const entity = entities.find((e) => e.points.some((p) => p.placementId === focusedPlacementId));
    return entity ? { key: entity.key, pid: `${entity.key}#${focusedPlacementId}` } : null;
  }, [entities, focusedPlacementId]);

  // 深連結目標變更時，於 render 期間同步套用選取（React 建議的 derive-on-change 模式）。
  const [appliedFocus, setAppliedFocus] = React.useState<string | null>(null);
  if (focusedPoint && appliedFocus !== focusedPoint.pid) {
    setAppliedFocus(focusedPoint.pid);
    setPinned(focusedPoint.key);
    setPinnedPoint(focusedPoint.pid);
    setHoverKey(null);
    setOpenId(null);
    setSettled(true);
    setHidden((prev) => {
      if (!prev.has(focusedPoint.key)) return prev;
      const next = new Set(prev);
      next.delete(focusedPoint.key);
      return next;
    });
  }

  React.useEffect(() => {
    if (!focusedPoint || pinnedPoint !== focusedPoint.pid) return;
    const marker = mapRef.current?.querySelector<HTMLButtonElement>(
      `[data-point-id="${focusedPoint.pid}"]`,
    );
    marker?.focus({ preventScroll: true });
    marker?.scrollIntoView?.({ block: "center", inline: "center" });
  }, [focusedPoint, pinnedPoint, mapRef]);

  const select = (key: string | null) => {
    setPinned(key);
    setPinnedPoint(null);
  };

  const monstersE = entities.filter((e) => e.kind === "m");
  const npcsE = entities.filter((e) => e.kind === "n");
  const portalsE = entities.filter((e) => e.kind === "p");
  const byKey = new Map(entities.map((e) => [e.key, e]));
  const showMap = image != null;

  const rawActive = hoverKey ?? pinned;
  const active = rawActive && !hidden.has(rawActive) ? rawActive : null;
  const pinnedEntity = pinned && !hidden.has(pinned) ? byKey.get(pinned) : undefined;

  // 開著的傳點卡片：單一目的地自動選，對話選單要使用者自己選。
  const openPortal = portalsE.find((e) => `${e.key}#0` === openId && !hidden.has(e.key));
  const openExit = openPortal?.exit;
  const portalOption =
    openExit && (portalPick ?? (openExit.options.length === 1 ? openExit.options[0].key : null));
  const sameMapOption =
    openExit && stageKind && stageId != null
      ? openExit.options.find((o) => o.key === portalOption && isSameMap(o, stageKind, stageId))
      : undefined;

  const markers = React.useMemo(() => {
    if (!image) return [];
    const heightPx = (width * image.imgHeight) / image.imgWidth;
    const visible: (MapPoint & { x: number; y: number })[] = [];
    for (const e of entities) {
      if (hidden.has(e.key)) continue;
      e.points.forEach((p, index) =>
        visible.push({
          pid: `${e.key}#${p.placementId ?? index}`,
          entity: e,
          index,
          left: p.left,
          top: p.top,
          x: (p.left / 100) * width,
          y: (p.top / 100) * heightPx,
        }),
      );
    }
    // 標亮的點不參與分群；深連結只標亮指定 placement，其餘操作仍以種類為單位。
    const isActive = (p: MapPoint) =>
      p.entity.key === active && (hoverKey != null || pinnedPoint == null || p.pid === pinnedPoint);
    const solo = visible.filter(isActive);
    const rest = visible.filter((p) => !isActive(p));
    // 還沒量到寬度（SSR / 測試環境）就不分群。
    const groups = clusterPoints(rest, width > 0 ? CLUSTER_PX : 0);
    return [
      ...groups.map((g) =>
        g.members.length === 1
          ? { type: "point" as const, point: g.members[0], solo: false }
          : {
              type: "cluster" as const,
              id: `c:${g.members.map((m) => m.pid).join("|")}`,
              left: g.members.reduce((s, m) => s + m.left, 0) / g.members.length,
              top: g.members.reduce((s, m) => s + m.top, 0) / g.members.length,
              members: g.members,
            },
      ),
      ...solo.map((point) => ({ type: "point" as const, point, solo: true })),
    ];
  }, [entities, hidden, active, hoverKey, pinnedPoint, width, image]);

  if (!image && entities.length === 0) return aside ? <Layout aside={aside} /> : null;

  const toggleHidden = (key: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setHoverKey(null);
    // 隱藏後不留開著的卡片（重新顯示時不會突然彈出）。
    setOpenId((cur) => (cur?.startsWith(`${key}#`) ? null : cur));
  };
  const setGroupHidden = (list: Entity[], hide: boolean) => {
    setHidden((prev) => {
      const next = new Set(prev);
      for (const e of list) {
        if (hide) next.add(e.key);
        else next.delete(e.key);
      }
      return next;
    });
    if (hide) setOpenId((cur) => (list.some((e) => cur?.startsWith(`${e.key}#`)) ? null : cur));
  };

  const pin = (key: string) => {
    const next = pinned === key ? null : key;
    select(next);
    setHoverKey(null);
    // 傳點的清單列直接開卡片；取消標亮就一起關掉。
    if (byKey.get(key)?.kind === "p") setOpenId(next ? `${key}#0` : null);
    setHidden((prev) => {
      if (!prev.has(key)) return prev;
      const s = new Set(prev);
      s.delete(key);
      return s;
    });
    if (next && figureRef.current) {
      const r = figureRef.current.getBoundingClientRect();
      const seen = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
      if (seen < r.height * 0.6)
        figureRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const openChange = (id: string) => (open: boolean) =>
    setOpenId((cur) => (open ? id : cur === id ? null : cur));

  const closePortal = () => {
    const pid = openId;
    setOpenId(null);
    mapRef.current?.querySelector<HTMLElement>(`[data-point-id="${pid}"]`)?.focus();
  };
  const portalCard = openExit && stageKind && stageId != null && (
    <PortalCard
      exit={openExit}
      stageKind={stageKind}
      stageId={stageId}
      optionKey={portalOption ?? null}
      onOption={setPortalPick}
      onClose={closePortal}
    />
  );

  const hasCoords = entities.some((e) => e.points.length > 0);
  const totalSpawns = monstersE.reduce((s, e) => s + (e.monster?.spawnPoints ?? 0), 0);

  const mapCard = showMap && (
    <section aria-label="地圖" className="rounded-lg border border-border/60 bg-card">
      <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
        {monstersE.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <MarkerBadge entity={{ kind: "m", tag: "1", color: markerColor(0) }} />
            怪物（編號同下方清單）
          </span>
        )}
        {npcsE.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <MarkerBadge entity={{ kind: "n", tag: "A" }} />
            NPC
          </span>
        )}
        {portalsE.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <MarkerBadge entity={{ kind: "p", tag: "" }} />
            傳點
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <ClusterDot
            count={3}
            colors={[markerColor(1), markerColor(0), markerColor(2)]}
            className="size-[22px]"
          />
          重疊的點，點開看
        </span>
        <span className="w-full md:hidden">地圖可左右滑動</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {hidden.size > 0 && (
            <span className="inline-flex items-center gap-1">
              已隱藏 {hidden.size} 項
              <Button variant="ghost" size="xs" onClick={() => setHidden(new Set())}>
                全部顯示
              </Button>
            </span>
          )}
          {pinnedEntity && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-background py-0.5 pr-0.5 pl-1 text-foreground">
              <MarkerBadge entity={pinnedEntity} />
              <span className="font-medium">{pinnedEntity.name}</span>
              {pinnedEntity.monster && (
                <span className="text-muted-foreground tabular-nums">
                  Lv {pinnedEntity.monster.level}
                </span>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="取消標亮"
                onClick={() => select(null)}
              >
                <XIcon />
              </Button>
            </span>
          )}
        </div>
      </div>
      <figure
        ref={figureRef}
        className="m-2 overflow-x-auto rounded-md bg-muted/40"
        style={{ "--map-ar": image.imgWidth / image.imgHeight } as React.CSSProperties}
      >
        <div
          ref={mapRef}
          className="relative w-[160%] md:mx-auto md:w-full md:max-w-[calc(85vh*var(--map-ar))]"
          onClick={(e) => {
            const t = e.target as HTMLElement;
            if (t === e.currentTarget || t.tagName === "IMG") {
              select(null);
              setOpenId(null);
            }
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- hotlink 直連，沿用 EntityPortrait 決策 */}
          <img
            src={image.url}
            alt={`${stageName} 地圖`}
            width={image.imgWidth}
            height={image.imgHeight}
            decoding="async"
            draggable={false}
            className="block h-auto w-full select-none"
          />
          {portalsE.length > 0 && (
            <PortalOverlay
              image={image}
              exits={portalsE.filter((e) => !hidden.has(e.key)).map((e) => e.exit!)}
              activeKey={byKey.get(active ?? "")?.exit?.key ?? null}
              arcFrom={sameMapOption ? openExit!.center : null}
              landings={sameMapOption?.landings ?? []}
            />
          )}
          {markers.map((m, i) => {
            const delay = settled ? undefined : `${150 + i * 12}ms`;
            if (m.type === "cluster") {
              return (
                <ClusterMarker
                  key={m.id}
                  left={m.left}
                  top={m.top}
                  members={m.members}
                  dimmed={active != null}
                  delay={delay}
                  open={openId === m.id}
                  onOpenChange={openChange(m.id)}
                  onPick={(p) => {
                    select(p.entity.key);
                    setOpenId(p.pid);
                  }}
                />
              );
            }
            const p = m.point;
            if (p.entity.kind === "p")
              return (
                <PortalMarker
                  key={p.pid}
                  point={p}
                  solo={m.solo}
                  dimmed={active != null && !m.solo}
                  delay={delay}
                  // 手機不開浮動卡片，改用地圖下方的面板。
                  open={isDesktop && openId === p.pid}
                  onOpenChange={openChange(p.pid)}
                  onSelect={() => select(p.entity.key)}
                >
                  {portalCard}
                </PortalMarker>
              );
            return (
              <PointMarker
                key={p.pid}
                point={p}
                byName={entities}
                solo={m.solo}
                dimmed={active != null && !m.solo}
                delay={delay}
                open={openId === p.pid}
                onOpenChange={openChange(p.pid)}
                onSelect={() => select(p.entity.key)}
              />
            );
          })}
        </div>
      </figure>
      {!isDesktop && portalCard && (
        <div
          role="region"
          aria-label="傳點資訊"
          className="mx-2 mb-2 rounded-md border border-border/60 bg-background p-3 text-sm"
          onKeyDown={(e) => e.key === "Escape" && closePortal()}
        >
          {portalCard}
        </div>
      )}
    </section>
  );

  const interactive = showMap && hasCoords;
  const rowProps = (e: Entity) => {
    const canPin = interactive && e.points.length > 0;
    return {
      "data-state": pinned === e.key && !hidden.has(e.key) ? "selected" : undefined,
      className: cn(
        "group/row",
        canPin && "cursor-pointer",
        hidden.has(e.key) && "[&>td:not(:has([data-row-skip]))]:opacity-45",
      ),
      style:
        pinned === e.key && !hidden.has(e.key)
          ? { boxShadow: `inset 3px 0 0 ${e.color ?? "var(--foreground)"}` }
          : undefined,
      onClick: canPin
        ? (ev: React.MouseEvent) => {
            if ((ev.target as HTMLElement).closest("[data-row-skip]")) return;
            pin(e.key);
          }
        : undefined,
      onMouseEnter: canPin && !hidden.has(e.key) ? () => setHoverKey(e.key) : undefined,
      onMouseLeave: canPin ? () => setHoverKey(null) : undefined,
    };
  };

  const nameCell = (e: Entity, extra?: React.ReactNode) => {
    const canPin = interactive && e.points.length > 0;
    const label = (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium">{e.name}</span>
        {e.monster?.highHp && <HighHpBadge monster={e.monster} />}
      </span>
    );
    return (
      <TableCell className="w-full max-w-0">
        {canPin ? (
          // 列本身可點；這顆按鈕讓鍵盤與輔助工具也能標亮（click 會冒泡給列處理）。
          <button
            type="button"
            aria-pressed={pinned === e.key && !hidden.has(e.key)}
            aria-label={
              e.kind === "p"
                ? `開啟傳點資訊 ${e.name}`
                : `在地圖上標亮 ${e.name}${e.monster ? ` Lv ${e.monster.level}` : ""}`
            }
            className="block w-full min-w-0 rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {label}
            {extra}
          </button>
        ) : (
          <>
            {label}
            {extra}
          </>
        )}
      </TableCell>
    );
  };

  const eyeCell = (e: Entity) =>
    interactive && (
      <TableCell className="w-10 px-1 text-center" data-row-skip>
        <Button
          variant="ghost"
          size="icon-sm"
          data-row-skip
          disabled={e.points.length === 0}
          aria-pressed={!hidden.has(e.key)}
          aria-label={`在地圖上顯示 ${e.name}${e.monster ? ` Lv ${e.monster.level}` : ""}`}
          onClick={() => toggleHidden(e.key)}
          className={cn(hidden.has(e.key) ? "text-muted-foreground/70" : "text-foreground/70")}
        >
          {hidden.has(e.key) ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
      </TableCell>
    );

  const groupToggle = (list: Entity[]) => {
    if (!interactive) return null;
    const toggleable = list.filter((e) => e.points.length > 0);
    if (toggleable.length === 0) return null;
    const allHidden = toggleable.every((e) => hidden.has(e.key));
    return (
      <Button
        variant="ghost"
        size="xs"
        className="text-muted-foreground"
        onClick={() => setGroupHidden(toggleable, !allHidden)}
      >
        {allHidden ? "全部顯示" : "全部隱藏"}
      </Button>
    );
  };

  const note = (
    <p className="flex gap-2 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
      <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        地圖上的點是遊戲資料（GENERATOR.OBD）記錄的刷怪位置，不是怪物當下在哪；劇情或任務腳本叫出來的怪不在其中。
        {monstersE.some((e) => e.monster?.highHp) &&
          "標「菁英」的怪，HP 是本圖其他怪物中位數的 10 倍以上，只是數字比較，不是遊戲裡的首領設定。"}
        預設入口與登出點是遊戲設定的預設落點，不是完整的傳送路線。
        {portalsE.length > 0 && "傳點是踩上去就觸發的地圖傳送；透過 NPC 對話的傳送不在其中。"}
      </span>
    </p>
  );

  const listCard = entities.length > 0 && (
    <section
      aria-label="地圖上的怪物、NPC 與傳點"
      className="overflow-hidden rounded-lg border border-border/60 bg-card"
    >
      {monstersE.length > 0 && (
        <>
          <SectionHead title="怪物" summary={`${monstersE.length} 種・${totalSpawns} 個刷怪點`}>
            {groupToggle(monstersE)}
          </SectionHead>
          <Table>
            <TableHeader className="bg-muted/40 text-xs [&_th]:h-8 [&_th]:font-normal [&_th]:text-muted-foreground">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 pl-4">
                  <span className="sr-only">編號</span>
                </TableHead>
                <TableHead className="hidden w-12 sm:table-cell">
                  <span className="sr-only">頭像</span>
                </TableHead>
                <TableHead>名稱</TableHead>
                <TableHead className="hidden text-right sm:table-cell">等級</TableHead>
                <TableHead className="hidden text-right sm:table-cell">HP</TableHead>
                <TableHead className="text-right">刷怪點</TableHead>
                {interactive && <TableHead className="text-center">顯示</TableHead>}
                <TableHead className="pr-4">
                  <span className="sr-only">資料</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {monstersE.map((e) => {
                const m = e.monster!;
                const located = e.points.length;
                return (
                  <TableRow key={e.key} {...rowProps(e)}>
                    <TableCell className="pl-4">
                      <MarkerBadge entity={e} />
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <EntityPortrait image={e.image} alt={m.name} size="sm" />
                    </TableCell>
                    {nameCell(
                      e,
                      <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">
                        <span className="font-medium text-foreground">Lv {m.level}</span>
                        {m.hp != null && m.hp > 0 && ` · HP ${m.hp.toLocaleString()}`}
                      </span>,
                    )}
                    <TableCell className="hidden text-right font-medium tabular-nums sm:table-cell">
                      Lv {m.level}
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">
                      {m.hp != null && m.hp > 0 ? m.hp.toLocaleString() : "—"}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums sm:text-sm">
                      {showMap && located < m.spawnPoints ? (
                        <span
                          title={
                            located === 0
                              ? "沒有可用座標，無法標在地圖上"
                              : `地圖上可標 ${located} 點`
                          }
                        >
                          {located}/{m.spawnPoints} 點
                        </span>
                      ) : (
                        `${m.spawnPoints} 點`
                      )}
                      {m.scripted && <span className="block text-xs">觸發才出現</span>}
                    </TableCell>
                    {eyeCell(e)}
                    <TableCell className="pr-3" data-row-skip>
                      <Link
                        href={`/monsters/${m.npcId}`}
                        data-row-skip
                        aria-label={`${m.name} Lv ${m.level} 怪物資料`}
                        className={cn(
                          buttonVariants({ variant: "ghost", size: "sm" }),
                          "px-1.5 text-xs text-muted-foreground",
                        )}
                      >
                        <span className="hidden sm:inline">資料</span>
                        <ChevronRightIcon />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}
      {npcsE.length > 0 && (
        <>
          <SectionHead
            title="NPC"
            summary={`${npcsE.length} 位`}
            className={cn(monstersE.length > 0 && "border-t border-border/60 pt-5")}
          >
            {groupToggle(npcsE)}
          </SectionHead>
          <Table>
            <TableBody className="border-t border-border/60">
              {npcsE.map((e) => (
                <TableRow key={e.key} {...rowProps(e)}>
                  <TableCell className="w-10 pl-4">
                    <MarkerBadge entity={e} />
                  </TableCell>
                  <TableCell className="w-12">
                    <EntityPortrait image={e.image} alt={e.name} size="sm" />
                  </TableCell>
                  {nameCell(
                    e,
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      座標 {e.coords!.slice(0, 3).join("、")}
                      {e.coords!.length > 3 && ` 等 ${e.coords!.length} 處`}
                    </span>,
                  )}
                  {eyeCell(e)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      {portalsE.length > 0 && (
        <>
          <SectionHead
            title="傳點"
            summary={`${portalsE.length} 處`}
            className={cn(monstersE.length + npcsE.length > 0 && "border-t border-border/60 pt-5")}
          >
            {groupToggle(portalsE)}
          </SectionHead>
          <Table>
            <TableBody className="border-t border-border/60">
              {portalsE.map((e) => (
                <TableRow key={e.key} {...rowProps(e)}>
                  <TableCell className="w-10 pl-4">
                    <MarkerBadge entity={e} />
                  </TableCell>
                  {nameCell(
                    e,
                    <span className="block truncate text-xs text-muted-foreground">
                      {e.exit!.options.map((o) => o.dest.name).join("、")}
                    </span>,
                  )}
                  {eyeCell(e)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <div className="border-t border-border/60 bg-muted/40">{note}</div>
    </section>
  );

  return (
    <div className="space-y-6">
      {mapCard}
      <Layout aside={aside}>{listCard}</Layout>
    </div>
  );
}

function Layout({ aside, children }: { aside?: React.ReactNode; children?: React.ReactNode }) {
  if (!children) return aside ? <div className="space-y-4">{aside}</div> : null;
  if (!aside) return <>{children}</>;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      {children}
      <aside className="space-y-4">{aside}</aside>
    </div>
  );
}

function SectionHead({
  title,
  summary,
  className,
  children,
}: {
  title: string;
  summary: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3 px-4 pt-4 pb-2", className)}>
      <h2 className="font-sans text-base font-medium">
        {title}
        <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">
          {summary}
        </span>
      </h2>
      {children}
    </div>
  );
}

function MarkerBadge({
  entity,
  className,
}: {
  entity: Pick<Entity, "kind" | "tag" | "color">;
  className?: string;
}) {
  if (entity.kind === "p") {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-grid size-[22px] shrink-0 place-items-center rounded-full border-2 border-white bg-[oklch(0.2_0.02_260)] text-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]",
          className,
        )}
      >
        <LoaderPinwheelIcon className="size-3" strokeWidth={2.5} />
      </span>
    );
  }
  if (entity.kind === "n") {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-[5px] border-2 border-foreground bg-card px-0.5 text-[10px] leading-none font-bold text-foreground",
          className,
        )}
      >
        {entity.tag}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      style={{ background: entity.color }}
      className={cn(
        "inline-grid size-[22px] shrink-0 place-items-center rounded-full text-[11px] leading-none font-bold text-white tabular-nums",
        className,
      )}
    >
      {entity.tag}
    </span>
  );
}

function ClusterDot({
  count,
  colors,
  className,
}: {
  count: number;
  colors: string[];
  className?: string;
}) {
  const stops = colors
    .map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`)
    .join(",");
  return (
    <span
      aria-hidden
      className={cn("inline-grid size-[26px] shrink-0 rounded-full p-[3px]", className)}
      style={{ background: `conic-gradient(${stops})` }}
    >
      <span className="grid place-items-center rounded-full bg-card text-[11px] leading-none font-bold text-foreground tabular-nums">
        {count}
      </span>
    </span>
  );
}

function HighHpBadge({ monster }: { monster: MapMonster }) {
  const badge = (
    <Badge
      variant="outline"
      className="h-4 rounded-sm border-chart-4/60 bg-chart-4/10 px-1 text-[11px] font-normal text-chart-4"
    >
      菁英
    </Badge>
  );
  if (monster.hpRatio == null) return badge;
  return (
    <Tooltip>
      <TooltipTrigger render={badge} data-row-skip />
      <TooltipContent>HP 約為本圖其他怪物中位數的 {formatRatio(monster.hpRatio)} 倍</TooltipContent>
    </Tooltip>
  );
}

const markerBase =
  "absolute z-[2] grid size-8 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full outline-hidden transition-[opacity,scale] duration-200 hover:z-[4] hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring/70";

function enterStyle(delay: string | undefined, left: number, top: number): React.CSSProperties {
  return { left: `${left}%`, top: `${top}%`, animationDelay: delay };
}
const enterClass = "animate-in fade-in zoom-in-50 duration-400 [animation-fill-mode:both]";

const ink = "oklch(0.2 0.02 260)";
/** 出口常貼著圖邊；標記中心至少離邊 16px，才不會被 figure 的捲動框切掉。 */
const edge = (pct: number) => `clamp(16px, ${pct}%, calc(100% - 16px))`;

function PortalMarker({
  point,
  solo,
  dimmed,
  delay,
  open,
  onOpenChange,
  onSelect,
  children,
}: Omit<PointMarkerProps, "byName"> & { children: React.ReactNode }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={`傳點：${point.entity.name}`}
        data-point-id={point.pid}
        onClick={onSelect}
        data-dimmed={dimmed || undefined}
        style={{ left: edge(point.left), top: edge(point.top), animationDelay: delay }}
        className={cn(
          markerBase,
          enterClass,
          dimmed && "z-[1] opacity-30",
          solo && "z-[3] scale-115",
        )}
      >
        <MarkerBadge entity={point.entity} className="size-6 shadow-[0_1px_3px_rgb(0_0_0/0.45)]" />
        {solo && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0.5 animate-ping rounded-full border-2 border-white [animation-fill-mode:forwards] [animation-iteration-count:2]"
          />
        )}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-80">
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** 出口踩點區外框（只是把格子包起來，不代表實際形狀），以及目的地是本圖時的傳送弧線與落點。 */
function PortalOverlay({
  image,
  exits,
  activeKey,
  arcFrom,
  landings,
}: {
  image: StageMapImage;
  exits: PortalExit[];
  activeKey: string | null;
  arcFrom: PortalPoint | null;
  landings: PortalPoint[];
}) {
  const { imgWidth: w, imgHeight: h } = image;
  const half = image.tilePx / 2;
  const to = landings[0];
  let arc: string | null = null;
  if (arcFrom && to) {
    const [ax, ay] = arcFrom;
    const [bx, by] = to;
    arc = `M${ax} ${ay} Q${(ax + bx) / 2 - (by - ay) * 0.25} ${(ay + by) / 2 + (bx - ax) * 0.25} ${bx} ${by}`;
  }
  return (
    <>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        aria-hidden
        data-portal-overlay
        className="pointer-events-none absolute inset-0 size-full"
      >
        {exits.map((x) => {
          const xs = x.cells.map((c) => c[0]);
          const ys = x.cells.map((c) => c[1]);
          const x0 = Math.min(...xs) - half;
          const y0 = Math.min(...ys) - half;
          const on = x.key === activeKey;
          return (
            <rect
              key={x.key}
              x={x0}
              y={y0}
              width={Math.max(...xs) + half - x0}
              height={Math.max(...ys) + half - y0}
              rx={half / 2}
              fill={on ? "var(--primary)" : ink}
              fillOpacity={on ? 0.35 : 0.2}
              stroke={on ? "var(--primary)" : "white"}
              strokeWidth={on ? 3 : 1.5}
              strokeDasharray={on ? undefined : "4 4"}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {arc && (
          <g data-portal-arc>
            <path
              d={arc}
              fill="none"
              stroke={ink}
              strokeOpacity={0.6}
              strokeWidth={6}
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={arc}
              fill="none"
              stroke="var(--primary)"
              strokeWidth={3}
              strokeDasharray="2 6"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
      </svg>
      {landings.map(([x, y], i) => (
        <span
          key={i}
          role="img"
          aria-label={`落點 ${i + 1}`}
          style={{ left: `${(x / w) * 100}%`, top: `${(y / h) * 100}%` }}
          className="pointer-events-none absolute z-[3] grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md border-2 border-white bg-primary text-primary-foreground shadow-[0_1px_4px_rgb(0_0_0/0.5)]"
        >
          <ArrowDownToDotIcon className="size-3.5" strokeWidth={2.5} aria-hidden />
        </span>
      ))}
    </>
  );
}

interface PointMarkerProps {
  point: MapPoint;
  byName: Entity[];
  solo: boolean;
  dimmed: boolean;
  delay?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: () => void;
}

function PointMarker({
  point,
  byName,
  solo,
  dimmed,
  delay,
  open,
  onOpenChange,
  onSelect,
}: PointMarkerProps) {
  const e = point.entity;
  const m = e.monster;
  const total = e.points.length;
  const label = m
    ? `${e.name} Lv ${m.level}${total > 1 ? `（刷怪點 ${point.index + 1}/${total}）` : ""}`
    : e.name;
  const sameNameMonster =
    e.kind === "n" ? byName.find((o) => o.kind === "m" && o.name === e.name) : undefined;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={label}
        data-point-id={point.pid}
        openOnHover
        delay={0}
        onClick={onSelect}
        data-dimmed={dimmed || undefined}
        style={enterStyle(delay, point.left, point.top)}
        className={cn(
          markerBase,
          enterClass,
          dimmed && "z-[1] opacity-30",
          solo && "z-[3] scale-115",
        )}
      >
        {e.kind === "m" ? (
          <span
            className="grid size-[22px] place-items-center rounded-full border-2 border-white text-[11px] leading-none font-bold text-white tabular-nums shadow-[0_1px_3px_rgb(0_0_0/0.45)]"
            style={{ background: e.color }}
          >
            {e.tag}
          </span>
        ) : (
          <span className="grid h-5 min-w-5 place-items-center rounded-[5px] border-2 border-foreground bg-card px-0.5 text-[10px] leading-none font-bold text-foreground shadow-[0_1px_3px_rgb(0_0_0/0.45)]">
            {e.tag}
          </span>
        )}
        {solo && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0.5 animate-ping rounded-full border-2 border-white [animation-fill-mode:forwards] [animation-iteration-count:2]"
          />
        )}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 flex-row items-start gap-3">
        <EntityPortrait image={e.image} alt={e.name} size="sm" className="size-11" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <MarkerBadge entity={e} />
            <span className="truncate font-medium">{e.name}</span>
          </div>
          {m ? (
            <>
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="font-medium">Lv {m.level}</span>
                {m.hp != null && m.hp > 0 && (
                  <span className="text-xs text-muted-foreground">HP {m.hp.toLocaleString()}</span>
                )}
              </div>
              {m.scripted && (
                <div className="text-xs text-muted-foreground">任務或機關觸發才會出現</div>
              )}
              {total > 1 && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  刷怪點 {point.index + 1} / {total}
                </div>
              )}
              {m.highHp && m.hpRatio != null && (
                <div className="text-xs text-muted-foreground">
                  菁英：HP 約為本圖其他怪物中位數的 {formatRatio(m.hpRatio)} 倍
                </div>
              )}
              <Link
                href={`/monsters/${m.npcId}`}
                className="inline-flex items-center gap-0.5 pt-0.5 text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                怪物資料
                <ChevronRightIcon className="size-3.5" aria-hidden />
              </Link>
            </>
          ) : (
            <div className="text-xs text-muted-foreground">
              NPC{sameNameMonster && `，同名怪物見 ${sameNameMonster.tag} 號`}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface ClusterMarkerProps {
  left: number;
  top: number;
  members: MapPoint[];
  dimmed: boolean;
  delay?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (p: MapPoint) => void;
}

function ClusterMarker({
  left,
  top,
  members,
  dimmed,
  delay,
  open,
  onOpenChange,
  onPick,
}: ClusterMarkerProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={`${members.length} 個重疊的標記：${members.map((p) => p.entity.name).join("、")}`}
        openOnHover
        delay={0}
        data-dimmed={dimmed || undefined}
        style={enterStyle(delay, left, top)}
        className={cn(markerBase, enterClass, dimmed && "z-[1] opacity-30")}
      >
        <ClusterDot
          count={members.length}
          colors={members.map((p) => p.entity.color ?? "var(--foreground)")}
          className="shadow-[0_1px_4px_rgb(0_0_0/0.5)]"
        />
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 gap-1.5">
        <div className="text-xs text-muted-foreground">這裡有 {members.length} 個標記</div>
        <div className="-mx-1 space-y-0.5">
          {members.map((p) => (
            <button
              key={p.pid}
              type="button"
              onClick={() => onPick(p)}
              className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <MarkerBadge entity={p.entity} />
              <span className="min-w-0 flex-1 truncate">{p.entity.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {p.entity.monster
                  ? `Lv ${p.entity.monster.level}${p.entity.monster.hp ? ` · HP ${p.entity.monster.hp.toLocaleString()}` : ""}`
                  : p.entity.kind === "p"
                    ? "傳點"
                    : "NPC"}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
