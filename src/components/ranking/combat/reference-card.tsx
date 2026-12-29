import Link from "next/link";
import type { BuildDef } from "@/lib/combat-score/builds";
import type { CombatRanking } from "@/lib/combat-score/ranking-shared";
import type { EntityImage } from "@/lib/queries/images";
import { ItemIcon } from "@/components/common/item-icon";
import { cn } from "@/lib/utils";
import { allocText, fmt } from "./format";

interface Props {
  ranking: CombatRanking;
  build: BuildDef;
  iconMap: Map<number, EntityImage>;
  className?: string;
  /** 手機摺疊面板裡觸發列已經寫了「建議配置」，不再重複。 */
  showTitle?: boolean;
  /** 表上的基準換成使用者挑的那件了：這一格不再標「表上的基準」。 */
  baseOverridden?: boolean;
}

/**
 * 建議配置：每格挑這個等級排第 3 的裝備，排行的每個分數都是「把這套的這一格換成那件」算的。
 * 還沒裝備的人可以照著買，所以裝備清單放最上面；不影響傷害的格子不列裝備名，標「自選」。
 */
export function ReferenceCard({ ranking, build, iconMap, className, showTitle = true, baseOverridden = false }: Props) {
  const { reference, slotKey } = ranking;
  const { panel } = reference;
  const hitShort = panel.hit < reference.hitNeed;
  const anyFree = reference.gear.some((g) => g.lowImpact && (g.slot !== slotKey || baseOverridden));
  return (
    <div className={cn("rounded-xl bg-card p-4 ring-1 ring-foreground/10", className)}>
      {showTitle && (
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-heading text-lg font-semibold">建議配置</h2>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            Lv {ranking.level} · {build.label}
          </span>
        </div>
      )}
      <p className={cn("text-sm leading-relaxed text-muted-foreground", showTitle && "mt-1")}>
        每格挑這個等級排第 3 的裝備，不挑最頂的。還沒有裝備，可以照這套買。
      </p>
      <ul className="mt-3 space-y-0.5 text-sm">
        {reference.gear.map((g) => {
          const current = g.slot === slotKey && !baseOverridden;
          // 目前這一格是表上的基準線，就算不影響傷害也照列。
          if (g.lowImpact && !current) {
            return (
              <li key={g.slot} className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5">
                <span className="w-8 shrink-0 text-xs text-muted-foreground">{g.label}</span>
                <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-muted-foreground/70">
                  –
                </span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">自選</span>
                <span className="text-xs text-muted-foreground">不影響傷害</span>
              </li>
            );
          }
          return (
            <li key={g.slot}>
              <Link
                href={`/items/${g.id}?from=ranking`}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-muted/50",
                  current && "bg-gilt text-gilt-foreground hover:bg-gilt",
                )}
              >
                <span className={cn("w-8 shrink-0 text-xs", !current && "text-muted-foreground")}>{g.label}</span>
                <ItemIcon image={iconMap.get(g.id) ?? null} alt="" className="size-5" />
                <span className="min-w-0 flex-1 truncate">{g.name}</span>
                {current ? (
                  <span className="shrink-0 text-xs">表上的基準</span>
                ) : (
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">{g.level}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {anyFree && (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          標「自選」的格子換哪件，每下傷害都差不到 1%，挑防禦、體力高的就好。
        </p>
      )}
      <div className="mt-4 border-t border-border/60 pt-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-xs text-muted-foreground">穿上這套</h3>
          <span className="text-right text-xs text-muted-foreground">{allocText(reference.alloc)}</span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          配點是 Lv{ranking.level} 點得到的：{ranking.level <= 140 ? "當作還沒轉生" : "當作四轉，多 140 點"}。
        </p>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">主力</dt>
          <dd className="text-right">{reference.skill ?? (reference.shadow ? `普攻＋${reference.shadow}` : "普攻")}</dd>
          <dt className="text-muted-foreground">物攻</dt>
          <dd className="text-right font-mono tabular-nums">{fmt(panel.atk)}</dd>
          <dt className="text-muted-foreground">內勁</dt>
          <dd className="text-right font-mono tabular-nums">{fmt(panel.matk)}</dd>
          <dt className="text-muted-foreground">重擊</dt>
          <dd className="text-right font-mono tabular-nums">{fmt(panel.crit)}</dd>
          <dt className="text-muted-foreground">命中</dt>
          <dd className="text-right font-mono tabular-nums">
            {fmt(panel.hit)}
            <span className={cn("ml-1.5 text-xs", hitShort ? "text-foreground" : "text-muted-foreground")}>
              {hitShort ? `打這級怪要 ${fmt(reference.hitNeed)}` : "夠打這級怪"}
            </span>
          </dd>
          <dt className="text-muted-foreground">體力</dt>
          <dd className="text-right font-mono tabular-nums">{fmt(panel.hpMax)}</dd>
        </dl>
        <div className="mt-3 flex items-baseline justify-between border-t border-border/60 pt-3">
          <span className="text-sm text-muted-foreground">每下傷害</span>
          <span className="font-mono text-xl font-semibold tabular-nums">{fmt(reference.damage)}</span>
        </div>
      </div>
    </div>
  );
}
