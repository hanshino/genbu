import type { Metadata } from "next";
import { getItemsByIds, getItemRandsByIds, getItemsByType } from "@/lib/queries/items";
import { getItemIconMap } from "@/lib/queries/images";
import { packRankingItems } from "@/lib/ranking-payload";
import { isPhase2Type, type Phase2Type } from "@/lib/constants/item-types";
import { COMPARE_TRAY_MAX } from "@/lib/constants/compare";
import { BackLink } from "@/components/common/back-link";
import { CompareClient } from "./compare-client";

export const metadata: Metadata = {
  title: "裝備比較 · 玄武",
  description: "同時比較多件座騎/背飾/飾品的屬性與加權分數",
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function parseIds(raw: unknown): number[] {
  if (typeof raw !== "string" || raw.length === 0) return [];
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, COMPARE_TRAY_MAX);
}

export default async function ComparePage({ searchParams }: Props) {
  const params = await searchParams;
  const ids = parseIds(params.ids);
  const items = [...getItemsByIds(ids)].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const rands = getItemRandsByIds(ids);

  // Pool for the picker: driven by items[0].type, or by ?type query, or default HORSE（座騎）
  const firstType = items[0]?.type;
  const fromUrl = isPhase2Type(params.type) ? params.type : null;
  const activeType: Phase2Type = isPhase2Type(firstType) ? firstType : (fromUrl ?? "HORSE");
  // 飾品不分部位：比較是玩家自己挑件，候選清單列出左 / 中 / 右三個部位（不含外裝）
  const pool = getItemsByType(activeType);
  const iconMap = getItemIconMap([...pool.map((p) => p.id), ...ids]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <nav className="text-sm text-muted-foreground">
        <BackLink href={`/ranking?type=${encodeURIComponent(activeType)}`} />
      </nav>
      <h1 className="text-2xl font-semibold md:text-3xl">裝備比較</h1>
      <CompareClient
        activeType={activeType}
        initialItems={items}
        initialRands={rands}
        initialIds={ids}
        pool={packRankingItems(pool)}
        iconMap={iconMap}
      />
    </div>
  );
}
