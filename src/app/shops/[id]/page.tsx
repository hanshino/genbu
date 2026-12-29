import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { CoinsIcon } from "lucide-react";
import { DetailBreadcrumb } from "@/components/common/detail-breadcrumb";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ItemIcon } from "@/components/common/item-icon";
import { getItemIconMap } from "@/lib/queries/images";
import { getShopDetail } from "@/lib/queries/shops";
import { getNpcIdsByNames } from "@/lib/queries/npcs";
import { ITEM_TYPE_LABELS } from "@/lib/constants/item-types";
import {
  castleLabel,
  shopCurrencyLabel,
  shopLabel,
  shopTitle,
} from "@/lib/constants/shop";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const shopId = Number(id);
  if (!Number.isInteger(shopId) || shopId <= 0) return { title: "商店 · 玄武" };
  const shop = getShopDetail(shopId);
  if (!shop) return { title: "商店不存在 · 玄武" };
  return {
    title: `${shopLabel(shop)} · 武林同萌傳商店 · 玄武`,
    description: `${shopLabel(shop)}(${shopTitle(shop.id)})的販售清單`,
    alternates: { canonical: `/shops/${shop.id}` },
  };
}

export default async function ShopDetailPage({ params }: PageProps) {
  const { id } = await params;
  const shopId = Number(id);
  if (!Number.isInteger(shopId) || shopId <= 0) notFound();

  const shop = getShopDetail(shopId);
  if (!shop) notFound();

  // 開店 NPC 的名字連到 NPC 頁，「去哪買」才接得上「這個人在哪」
  const npcIds = getNpcIdsByNames(shop.npcNames);

  const iconMap = getItemIconMap([
    ...shop.sells.map((e) => e.itemId),
    ...(shop.currency.itemId != null ? [shop.currency.itemId] : []),
  ]);

  // 計價幣別的視覺標記(隨售價顯示):金幣圖示、貨幣道具圖示,或(other)不標。
  const currencyIcon =
    shop.currency.kind === "gold" ? (
      <CoinsIcon className="size-4 shrink-0 text-muted-foreground" aria-label="金幣" />
    ) : shop.currency.kind === "item" && shop.currency.itemId != null ? (
      <ItemIcon
        image={iconMap.get(shop.currency.itemId) ?? null}
        alt={shop.currency.itemName ?? ""}
        className="size-4 shrink-0"
      />
    ) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <DetailBreadcrumb parent={{ href: "/shops", label: "商店" }} current={shopLabel(shop)} />

      <header className="flex flex-wrap items-baseline gap-2">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
          {shop.npcNames.length > 0
            ? shop.npcNames.map((name, i) => {
                const npcId = npcIds.get(name);
                return (
                  <span key={name}>
                    {i > 0 && "、"}
                    {npcId != null ? (
                      <Link
                        href={`/npcs/${npcId}`}
                        className="underline decoration-dotted decoration-1 underline-offset-4 hover:decoration-solid"
                      >
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                  </span>
                );
              })
            : shopLabel(shop)}
        </h1>
        <span className="font-mono text-sm text-muted-foreground">#{shop.id}</span>
        {shop.castleId != null && (
          <Badge variant="outline" className="font-normal">
            {castleLabel(shop.castleId)}
          </Badge>
        )}
        {shop.location && (
          <Link href={`/maps/${shop.location.stageId}`} className="text-xs text-muted-foreground hover:underline">
            {shop.location.stageName} ({shop.location.x}, {shop.location.y})
          </Link>
        )}
        {shop.currency.kind !== "other" && (
          <Badge variant="outline" className="gap-1 font-normal">
            {currencyIcon}
            <span className="text-muted-foreground">貨幣</span>
            {shopCurrencyLabel(shop.currency)}
          </Badge>
        )}
      </header>

      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">販售</h2>
          <span className="text-xs text-muted-foreground">{shop.sells.length} 種</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border/60">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>道具</TableHead>
                <TableHead>類型</TableHead>
                <TableHead className="text-right">單價</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shop.sells.map((e) => (
                <TableRow key={e.itemId}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <ItemIcon
                        image={iconMap.get(e.itemId) ?? null}
                        alt={e.itemName ?? String(e.itemId)}
                        className="size-6"
                      />
                      <Link
                        href={`/items/${e.itemId}`}
                        className="font-medium underline decoration-dotted underline-offset-2 hover:decoration-solid"
                      >
                        {e.itemName || `#${e.itemId}`}
                      </Link>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {e.itemType ? (ITEM_TYPE_LABELS[e.itemType] ?? e.itemType) : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono text-sm">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {currencyIcon}
                      {e.price.toLocaleString("zh-TW")}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      {shop.buyback && (
        <p className="text-sm">
          賣東西給這家店，拿到的是道具販售價的 {shop.buyback.rate}%
          {shop.buyback.exceptions.map((e) => (
            <span key={e.itemId}>
              ，
              <Link href={`/items/${e.itemId}`} className="underline decoration-dotted underline-offset-2">
                {e.itemName}
              </Link>
              是 {e.rate}%
            </span>
          ))}
          。學了哄抬價格會再多一些。
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        販售資料來自 SHOP.INI，店名來自開店對話；位置依 NPC 名稱比對，僅在唯一對應時顯示。
      </p>
    </div>
  );
}
