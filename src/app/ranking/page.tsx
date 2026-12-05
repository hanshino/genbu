import type { Metadata } from "next";
import { getItemsByType, getItemRandsByIds, type RankingItem } from "@/lib/queries/items";
import { packRankingItems } from "@/lib/ranking-payload";
import { getItemIconMap } from "@/lib/queries/images";
import { rankingPoolLabel, resolveRankingPool } from "@/lib/constants/item-types";
import { RankingClient } from "./ranking-client";

export const metadata: Metadata = {
  title: "裝備排行榜 · 玄武",
  description: "座騎 / 背飾 / 飾品 的自訂加權排行",
  alternates: { canonical: "/ranking" },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function RankingPage({ searchParams }: Props) {
  const params = await searchParams;
  const pool = resolveRankingPool(params.type, params.slot);
  const items: RankingItem[] = getItemsByType(pool.type, pool.slot);
  const rands = getItemRandsByIds(items.map((i) => i.id));
  const iconMap = getItemIconMap(items.map((i) => i.id));

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-8">
      <header>
        <h1 className="font-heading text-3xl md:text-4xl font-bold tracking-tight">裝備排行榜</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          目前類型：
          <span className="font-medium text-foreground">{rankingPoolLabel(pool)}</span>
          。切換類型、調整權重、設定門檻後立即重排。
        </p>
      </header>
      {/* 換類型 / 部位時重新掛載：等級範圍等狀態要依新裝備池從網址重新初始化 */}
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
