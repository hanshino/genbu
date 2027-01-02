import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { ChevronRightIcon, HammerIcon, PackageSearchIcon, PinIcon, TrendingUpIcon } from "lucide-react";
import { DetailBreadcrumb } from "@/components/common/detail-breadcrumb";
import {
  getItemById,
  getItemRands,
  getItemRandsByIds,
  getItemRollCounts,
  getItemsByType,
} from "@/lib/queries/items";
import { getMonstersByDropItem } from "@/lib/queries/monsters";
import { getStagesForMonsters } from "@/lib/queries/monster-spawns";
import { getItemSellPrice, getShopsSellingItem } from "@/lib/queries/shops";
import {
  getCompoundSourcesForItem,
  getCompoundUsesForItem,
  getEquipmentEnhancementsForItemType,
} from "@/lib/queries/compound";
import { getMissionsUsingItem } from "@/lib/queries/missions";
import { getAwakeningPath } from "@/lib/queries/awakening";
import {
  getBoxesContainingItem,
  getItemBoxContents,
  getMissionsRewardingItem,
  getMissionsTakingItem,
} from "@/lib/queries/mission-logic";
import { getItemDialogueSources } from "@/lib/queries/dialogue-rewards";
import { getMysteryContents, getMysterySources } from "@/lib/queries/mystery";
import {
  presets,
  scoreItemAcrossPresets,
  groupRandsByItemId,
  computePoolMaxValues,
  expectedRandom,
  scoreWithShared,
} from "@/lib/scoring";
import {
  ITEM_TYPE_LABELS,
  rankingPoolOf,
  rankingPoolParams,
} from "@/lib/constants/item-types";
import { isPlaceholderItemName } from "@/lib/placeholder-data";
import { ItemDetail } from "@/components/items/item-detail";
import { ItemRandTable } from "@/components/items/item-rand-table";
import { ZhenjieItemSection } from "@/components/zhenjie/zhenjie-item-section";
import { getZhenjieBook, getZhenjieTiers } from "@/lib/queries/zhenjie";
import { ItemDropList } from "@/components/items/item-drop-list";
import { AwakeningSection } from "@/components/items/awakening-section";
import { CompoundSourcesSection } from "@/components/items/compound-sources-section";
import { CompoundUsesSection } from "@/components/items/compound-uses-section";
import { EquipmentEnhancementsSection } from "@/components/items/equipment-enhancements-section";
import { ShopSalesSection } from "@/components/items/shop-availability-section";
import { MissionUsesSection } from "@/components/items/mission-uses-section";
import {
  MapEventSourcesSection,
  NpcDialogueSourcesSection,
  NpcDialogueUsesSection,
} from "@/components/items/event-source-sections";
import {
  BoxContentsSection,
  BoxSourcesSection,
  MissionRewardSourcesSection,
} from "@/components/items/box-sections";
import { BoxJackpots, MysteryContentsSection, MysterySourcesSection } from "@/components/items/mystery-sections";
import { SaleBadge } from "@/components/items/sale-badge";
import { getBoxYear } from "@/lib/box-years";
import { getSalePrice } from "@/lib/shop-sale";
import { ItemSectionGroup, summarizeSourceRoutes } from "@/components/items/item-section-group";
import { MarketPriceSection } from "@/components/items/market-price-section";
import { ItemMarketListings } from "@/components/market/item-market-listings";
import { buttonVariants } from "@/components/ui/button";
import { itemRestrictions } from "@/lib/item-restrictions";
import { Badge } from "@/components/ui/badge";
import { ItemTags } from "@/components/items/item-tags";
import { PresetPercentile } from "@/components/items/preset-percentile";
import { imageOfItem } from "@/lib/equipment-images";
import { getItemIcon, getNpcImageMap } from "@/lib/queries/images";
import { getCurrentUser } from "@/lib/auth/session";
import { messagingEnabled } from "@/lib/line/messaging";
import { SERVERS } from "@/lib/market-price";
import { getAlertContext } from "@/lib/queries/price-alerts";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; page?: string; server?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const item = getItemById(Number(id));
  if (!item) return { title: "道具不存在 · 玄武" };
  // 很多道具共用同一句說明，前面補等級與類型，讓每頁的 description 不一樣
  const facts = [item.level > 0 ? `Lv${item.level}` : null, item.type ? ITEM_TYPE_LABELS[item.type] : null]
    .filter(Boolean)
    .join(" ");
  // 遊戲資料用字面 `\n`（少數打成 `/n`）當換行，meta 裡換成空白
  const blurb = (item.summary ?? item.note ?? "詳細屬性與取得來源").replace(/[\\/]n/g, " ");
  return {
    title: `${item.name} · 武林同萌傳道具 · 玄武`,
    description: `${item.name}${facts ? `（${facts}）` : ""}：${blurb}`,
    alternates: { canonical: `/items/${item.id}` },
    robots: isPlaceholderItemName(item.name) ? { index: false } : undefined,
    twitter: { card: "summary_large_image" },
  };
}

export default async function ItemDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { from, page, server } = await searchParams;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) notFound();

  const item = getItemById(itemId);
  if (!item) notFound();

  const user = await getCurrentUser();

  const rands = getItemRands(String(item.id));
  const zhenjie = getZhenjieBook(item.id);
  const sources = getMonstersByDropItem(item.id);
  const spawnsByMonster = getStagesForMonsters(sources.map((s) => s.id));
  const cover = imageOfItem(item);
  const fallbackIcon = cover ? null : getItemIcon(item.id);
  const sourcePortraitMap = getNpcImageMap(sources.map((s) => s.id));

  // 取得途徑 / 用途 / 強化的資料在此一次取齊：分組是否渲染要看筆數，
  // 若仍留在各子元件內查詢，page 端無法在全部為空時避免印出空的分組外框。
  const shopSales = getShopsSellingItem(item.id);
  const compoundSources = getCompoundSourcesForItem(item.id);
  const compoundUses = getCompoundUsesForItem(item.id);
  const missionUses = getMissionsUsingItem(item.id);
  const missionRewards = getMissionsRewardingItem(item.id);
  const missionTakes = getMissionsTakingItem(item.id);
  const { npcSources: npcDialogueRewards, exchangeUses: npcDialogueTakes, mapSources: mapEventSources } =
    getItemDialogueSources(item.id);
  const boxSources = getBoxesContainingItem(item.id);
  const boxContents = getItemBoxContents(item.id);
  const mysteryContents = getMysteryContents(item.id);
  const mysterySources = getMysterySources(item.id);
  const salePrice = getSalePrice(item.id);
  const restrictions = itemRestrictions(item);
  // 已列在「任務獎勵」的任務，不再出現在用途區的 mission_refs 清單
  const rewardMissionIds = missionRewards.map((m) => m.missionId);
  const awakeningPath = getAwakeningPath(item.id);
  const rolls = getItemRollCounts(item.id);
  // 沒有煉化次數的裝備，配方對它沒用
  const enhancements =
    rolls.refineSlots.max > 0 ? getEquipmentEnhancementsForItemType(item.type) : [];

  const sourceSummary = summarizeSourceRoutes({
    drops: sources.length,
    shops: shopSales.length,
    compounds: compoundSources.length,
    missions: new Set(rewardMissionIds).size,
    npcDialogues: npcDialogueRewards.filter((r) => !r.orphan).length,
    otherDialogues: npcDialogueRewards.some((r) => r.orphan),
    mapEvents: mapEventSources.length,
    boxes: new Set(boxSources.map((b) => b.boxItemId)).size,
    mysteryBoxes: new Set(mysterySources.map((m) => m.boxItemId)).size,
  });
  const hasMissionUses =
    missionTakes.length > 0 || missionUses.some((u) => !rewardMissionIds.includes(u.missionId));
  const hasUses =
    mysteryContents != null ||
    npcDialogueTakes.length > 0 ||
    boxContents.length > 0 || compoundUses.length > 0 || hasMissionUses;
  const hasProgression = awakeningPath != null || enhancements.length > 0;

  // 排行裝備池：座騎、背飾；飾品分部位（百分位只跟同部位比），外裝不在池裡。
  const rankingPool = rankingPoolOf(item);
  const phase2 = rankingPool !== null;
  let maxValues: Record<string, number> = {};
  let itemScores: Record<string, number> = {};
  const poolScores: Record<string, number[]> = {};
  if (rankingPool) {
    const pool = getItemsByType(rankingPool.type, rankingPool.slot);
    maxValues = computePoolMaxValues(pool);

    const randsByItem = groupRandsByItemId(getItemRandsByIds(pool.map((p) => p.id)));
    itemScores = scoreItemAcrossPresets(item, rands);

    const poolExpected = pool.map((pi) => expectedRandom(randsByItem.get(pi.id) ?? []));
    for (const p of presets) {
      poolScores[p.id] = pool.map((pi, i) => scoreWithShared(pi, poolExpected[i], p.weights));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <DetailBreadcrumb parent={from === "ranking" ? { href: "/ranking", label: "排行榜" } : { href: "/items", label: "道具" }} current={item.name} />

      <ItemDetail
        item={item}
        maxValues={phase2 ? maxValues : undefined}
        cover={cover}
        fallbackIcon={fallbackIcon}
        titleBadge={salePrice != null && <SaleBadge gp={salePrice} />}
        releaseYear={getBoxYear(item.id)}
        sellPrice={getItemSellPrice(item)}
        titleNote={mysteryContents && <BoxJackpots contents={mysteryContents} />}
      />

      <ItemTags item={item} rands={rands} />

      {restrictions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="交易與存放限制">
          {restrictions.map((label) => (
            <Badge key={label} variant="secondary">
              {label}
            </Badge>
          ))}
        </div>
      )}

      {rankingPool && (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/ranking?${rankingPoolParams(rankingPool)}&base=${item.id}&highlight=${item.id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <PinIcon aria-hidden />
            在排行中當基準比較
          </Link>
          <Link
            href={`/ranking?${rankingPoolParams(rankingPool)}&highlight=${item.id}`}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground underline hover:text-foreground"
          >
            在排行榜中查看
            <ChevronRightIcon className="size-3.5" aria-hidden />
          </Link>
        </div>
      )}

      {phase2 && (
        <div className="rounded-lg border border-border/60 bg-card p-4">
          <div className="mb-2 text-sm font-medium">流派分位</div>
          <PresetPercentile itemScores={itemScores} poolScores={poolScores} />
          <p className="mt-2 text-xs text-muted-foreground">
            於{rankingPool?.slot ? "同部位飾品" : "同類型裝備"}中的百分位；越靠右代表此流派下此件越強。
          </p>
        </div>
      )}

      {zhenjie ? (
        <ZhenjieItemSection book={zhenjie} tiers={getZhenjieTiers()} />
      ) : (
        <ItemRandTable rands={rands} lines={rolls.randomLines} />
      )}

      {/* 市集掛單是賣家開的價，和下面玩家回報的成交價分開兩塊。 */}
      <ItemMarketListings
        itemId={item.id}
        server={SERVERS.find((s) => s.id === server)?.id}
        alertContext={
          messagingEnabled() && !item.no_trade ? getAlertContext(user?.sub ?? null, item.id) : null
        }
      />

      {/* 「這是什麼 → 值多少 → 哪裡拿 → 拿來幹嘛」：市價接在道具本身的數值之後、
          入手途徑之前。資料由 client 自己打 API，不影響這頁的伺服器渲染。 */}
      {/* 補充狀態要問什麼，看這件裝備動得了什麼手腳：有沒有煉化次數、能覺醒到幾階；
          兩者皆無的消耗品整塊不出現。 */}
      {/* 不可交易的道具沒有市價可報（API 也會擋）。 */}
      {!item.no_trade && (
        <MarketPriceSection
          itemId={item.id}
          itemName={item.name}
          user={user && { nickname: user.nickname, tag: user.tag }}
          canEnhance={enhancements.length > 0}
          awakenMax={awakeningPath?.stages.at(-1)?.stage ?? 0}
        />
      )}

      <ItemSectionGroup
        id="how-to-get"
        title="如何取得"
        icon={<PackageSearchIcon />}
      >
        {sourceSummary ? (
          <>
            <ItemDropList
              sources={sources}
              spawnsByMonster={spawnsByMonster}
              portraitMap={sourcePortraitMap}
            />

            <ShopSalesSection sales={shopSales} />

            <CompoundSourcesSection itemId={item.id} sources={compoundSources} />

            <MissionRewardSourcesSection missions={missionRewards} />

            <NpcDialogueSourcesSection rewards={npcDialogueRewards} />

            <MapEventSourcesSection sources={mapEventSources} />

            <BoxSourcesSection boxes={boxSources} />

            <MysterySourcesSection sources={mysterySources} />
          </>
        ) : (
          <p className="rounded-lg border border-dashed border-border/60 bg-muted/20 px-4 py-6 text-sm leading-relaxed text-muted-foreground">
            資料庫中查無此道具的怪物掉落、商店販售或煉化配方紀錄。它可能來自任務獎勵、活動、商城或其他尚未收錄的來源。
          </p>
        )}
      </ItemSectionGroup>

      {hasUses && (
        <ItemSectionGroup
          id="item-uses"
          title="用途與去向"
          icon={<HammerIcon />}
        >
          <BoxContentsSection options={boxContents} />

          <MysteryContentsSection contents={mysteryContents} />

          <CompoundUsesSection itemId={item.id} uses={compoundUses} page={Number(page)} />

          <MissionUsesSection uses={missionUses} takes={missionTakes} excludeIds={rewardMissionIds} />

          <NpcDialogueUsesSection takes={npcDialogueTakes} />

        </ItemSectionGroup>
      )}

      {hasProgression && (
        <ItemSectionGroup
          id="item-progression"
          title="強化與覺醒"
          icon={<TrendingUpIcon />}
          description="成本與機率為資料庫數值，非官方公告。"
        >
          {awakeningPath && <AwakeningSection path={awakeningPath} />}

          <EquipmentEnhancementsSection uses={enhancements} slots={rolls.refineSlots} />
        </ItemSectionGroup>
      )}
    </div>
  );
}
