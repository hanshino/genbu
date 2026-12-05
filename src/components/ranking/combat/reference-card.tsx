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
  /** 手機摺疊面板裡觸發列已經寫了「參考角色」，不再重複。 */
  showTitle?: boolean;
}

/** 參考角色：配點、面板、主力招、身上的參考裝備。排行的每個分數都是拿這個人算的。 */
export function ReferenceCard({ ranking, build, iconMap, className, showTitle = true }: Props) {
  const { reference, slotKey } = ranking;
  const { panel } = reference;
  const hitShort = panel.hit < reference.hitNeed;
  return (
    <div className={cn("rounded-xl bg-card p-4 ring-1 ring-foreground/10", className)}>
      {showTitle && <h2 className="font-heading text-lg font-semibold">參考角色</h2>}
      <p className={cn("text-sm text-muted-foreground", showTitle && "mt-0.5")}>{allocText(build.alloc)}</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">主力</dt>
        <dd className="text-right">{reference.skill ?? "普攻"}</dd>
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
      <h3 className="mt-4 text-xs text-muted-foreground">身上的參考裝備</h3>
      <ul className="mt-1.5 space-y-0.5 text-sm">
        {reference.gear.map((g) => (
          <li key={g.slot}>
            <Link
              href={`/items/${g.id}?from=ranking`}
              aria-current={g.slot === slotKey ? "true" : undefined}
              className={cn(
                "-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-muted/50",
                g.slot === slotKey && "bg-gilt text-gilt-foreground hover:bg-gilt",
              )}
            >
              <span className="w-8 shrink-0 text-xs text-muted-foreground">{g.label}</span>
              <ItemIcon image={iconMap.get(g.id) ?? null} alt="" className="size-5" />
              <span className="min-w-0 flex-1 truncate">{g.name}</span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{g.level}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
