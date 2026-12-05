import type { Metadata } from "next";
import Link from "next/link";
import { getItemsByType, getItemRandsByIds, type RankingItem } from "@/lib/queries/items";
import { packRankingItems } from "@/lib/ranking-payload";
import { getItemIconMap } from "@/lib/queries/images";
import { rankingPoolLabel, rankingPoolParams, resolveRankingPool, type RankingPool } from "@/lib/constants/item-types";
import { computeCombatRanking, resolveBuild, resolveLevel, type CombatSlotKey } from "@/lib/combat-score/ranking";
import { RankingClient } from "./ranking-client";
import { CombatRankingView } from "@/components/ranking/combat/combat-ranking";

export const metadata: Metadata = {
  title: "裝備排行榜 · 玄武",
  description: "座騎 / 背飾 / 飾品 依流派戰鬥公式排行：換上這件，每下傷害多幾 %",
  alternates: { canonical: "/ranking" },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** 網址的 type / slot（排行裝備池）對應到參考角色的部位。 */
function slotKeyOf(pool: RankingPool): CombatSlotKey {
  if (pool.type === "HORSE") return "horse";
  if (pool.type === "WING") return "wing";
  return pool.slot === "ORNAMENT_1" ? "ornament1" : pool.slot === "ORNAMENT_2" ? "ornament2" : "ornament3";
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function RankingPage({ searchParams }: Props) {
  const params = await searchParams;
  const pool = resolveRankingPool(params.type, params.slot);
  // 舊網址（配方、權重）與明確切到自訂權重時，走原本的權重排行。
  const weightsMode = first(params.mode) === "weights" || params.preset !== undefined || params.weights !== undefined;

  if (weightsMode) {
    const items: RankingItem[] = getItemsByType(pool.type, pool.slot);
    const rands = getItemRandsByIds(items.map((i) => i.id));
    const iconMap = getItemIconMap(items.map((i) => i.id));
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-8">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h1 className="font-heading text-3xl font-bold tracking-tight md:text-4xl">裝備排行榜</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              自訂權重：<span className="font-medium text-foreground">{rankingPoolLabel(pool)}</span>
              ，調整權重、門檻後立即重排。
            </p>
          </div>
          <Link
            href={`/ranking?${rankingPoolParams(pool)}`}
            className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            回到依流派戰鬥公式排行
          </Link>
        </header>
        <RankingClient
          key={`${pool.type}:${pool.slot ?? ""}`}
          pool={pool}
          items={packRankingItems(items)}
          rands={rands}
          iconMap={iconMap}
        />
      </div>
    );
  }

  const build = resolveBuild(first(params.build));
  const level = resolveLevel(first(params.lv));
  const highlightId = Number(first(params.highlight)) || null;
  const ranking = computeCombatRanking(build, level, slotKeyOf(pool));
  // 0 分（對這個流派沒有幫助）的不列；基準線那件與從詳情頁標記的那件例外。
  // 同名、同等級、屬性完全一樣的不同編號（活動版等）只列一件（留基準線／標記的那件，否則編號小的）。
  const keep = new Set([ranking.referenceItemId, highlightId]);
  const seen = new Map<string, number>();
  const entries = ranking.entries
    .filter((e) => e.gain > 0 || keep.has(e.id))
    .filter((e) => {
      const key = `${e.name}|${e.level}|${JSON.stringify(e.stats)}`;
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, e.id);
        return true;
      }
      return keep.has(e.id) && !keep.has(other);
    });
  const iconMap = getItemIconMap([...entries.map((e) => e.id), ...ranking.reference.gear.map((g) => g.id)]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:py-8">
      <CombatRankingView
        ranking={{ ...ranking, entries }}
        zeroCount={ranking.entries.filter((e) => e.gain <= 0 && !keep.has(e.id)).length}
        pool={pool}
        highlightId={highlightId}
        iconMap={iconMap}
      />
    </div>
  );
}
