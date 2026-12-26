import type { Metadata } from "next";
import { getItemsByType, getItemRandsByIds, getTopUpOrnamentIds, type RankingItem } from "@/lib/queries/items";
import { packRankingItems } from "@/lib/ranking-payload";
import { getObtainMap } from "@/lib/queries/obtain";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import type { ObtainSource } from "@/lib/types/obtain";
import { getItemIconMap } from "@/lib/queries/images";
import { resolveRankingPool, type RankingPool } from "@/lib/constants/item-types";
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

/** 只留表上那些裝備的（不把整份資料送到瀏覽器）。 */
function pick<T>(all: ReadonlyMap<number, T>, ids: number[]): Map<number, T> {
  return new Map(ids.flatMap((id) => (all.has(id) ? [[id, all.get(id)!] as const] : [])));
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function RankingPage({ searchParams }: Props) {
  const params = await searchParams;
  const pool = resolveRankingPool(params.type, params.slot);
  // 舊網址（配方、權重）與明確切到自訂權重時，走原本的權重排行。
  const weightsMode = first(params.mode) === "weights" || params.preset !== undefined || params.weights !== undefined;

  const obtain = getObtainMap();
  const topUp = getTopUpOrnamentIds();

  if (weightsMode) {
    const items: RankingItem[] = getItemsByType(pool.type, pool.slot).filter((i) => !isPlaceholderItemName(i.name));
    const rands = getItemRandsByIds(items.map((i) => i.id));
    const iconMap = getItemIconMap(items.map((i) => i.id));
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 md:py-8">
        <RankingClient
          key={`${pool.type}:${pool.slot ?? ""}`}
          pool={pool}
          items={packRankingItems(items)}
          rands={rands}
          iconMap={iconMap}
          obtainMap={pick(obtain, items.map((i) => i.id))}
          topUpIds={items.filter((i) => topUp.has(i.id)).map((i) => i.id)}
          carry={{ build: first(params.build), lv: first(params.lv) }}
          initialBaseId={Number(first(params.base)) || null}
        />
      </div>
    );
  }

  const build = resolveBuild(first(params.build));
  const level = resolveLevel(first(params.lv));
  const highlightId = Number(first(params.highlight)) || null;
  const ranking = computeCombatRanking(build, level, slotKeyOf(pool));
  // 網址帶的基準：要是這張表上的裝備（同部位、角色等級穿得上），而且不是建議配置那件本身，否則當沒帶。
  const wantBase = Number(first(params.base)) || null;
  const baseId =
    wantBase !== null && wantBase !== ranking.referenceItemId && ranking.entries.some((e) => e.id === wantBase) ? wantBase : null;
  // 0 分（對這個流派沒有幫助）的不列；建議配置那件、使用者挑的基準與從詳情頁標記的那件例外。
  // 同名、同等級、屬性完全一樣的不同編號（活動版等）只列一件（留基準線／標記的那件，否則編號小的）。
  const keep = new Set([ranking.referenceItemId, highlightId, baseId]);
  const seen = new Map<string, number>();
  const merged = new Map<number, ObtainSource[]>();
  const entries = ranking.entries
    .filter((e) => e.gain > 0 || keep.has(e.id))
    .filter((e) => {
      const key = `${e.name}|${e.level}|${JSON.stringify(e.stats)}`;
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, e.id);
        return true;
      }
      // 同款的另一個編號拿得到、列出來的這件查不到：管道算在列出來的這件上。
      if (keep.has(e.id) && !keep.has(other)) return true;
      if (!obtain.has(other) && !merged.has(other) && obtain.has(e.id)) merged.set(other, obtain.get(e.id)!);
      return false;
    });
  const iconMap = getItemIconMap([...entries.map((e) => e.id), ...ranking.reference.gear.map((g) => g.id)]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:py-8">
      <CombatRankingView
        ranking={{ ...ranking, entries }}
        zeroCount={ranking.entries.filter((e) => e.gain <= 0 && !keep.has(e.id)).length}
        pool={pool}
        highlightId={highlightId}
        baseId={baseId}
        iconMap={iconMap}
        obtainMap={new Map([...pick(obtain, entries.map((e) => e.id)), ...merged])}
        topUpIds={entries.filter((e) => topUp.has(e.id)).map((e) => e.id)}
      />
    </div>
  );
}
