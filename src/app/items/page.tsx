import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getItems } from "@/lib/queries/items";
import { getItemIconMap } from "@/lib/queries/images";
import { parseSortDir } from "@/lib/sort";
import { serializeSearchParams } from "@/lib/utils";
import { resolveColumns } from "@/lib/columns";
import { ITEM_COLUMNS } from "@/lib/constants/item-columns";
import { ColumnPicker } from "@/components/common/column-picker";
import { ItemFilters } from "@/components/items/item-filters";
import { ItemTable } from "@/components/items/item-table";
import { ItemPagination } from "@/components/items/item-pagination";
import { suggestNames } from "@/lib/queries/suggest";
import { SearchBeacon } from "@/components/analytics/search-beacon";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "武林同萌傳／新絕代雙驕 道具查詢｜玄武",
  description:
    "查詢武林同萌傳（原新絕代雙驕）13,000+ 件道具的屬性、隨機詞條、掉落來源、商店販售與煉化用途",
  alternates: { canonical: "/items" },
};

interface PageProps {
  searchParams: Promise<{
    search?: string;
    type?: string;
    trade?: string;
    page?: string;
    sortBy?: string;
    sortDir?: string;
    cols?: string;
  }>;
}

export default async function ItemsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const search = params.search ?? "";
  const type = params.type ?? "";
  const tradable = params.trade === "1";
  const page = Number(params.page) || 1;
  const sortBy = params.sortBy;
  const sortDir = parseSortDir(params.sortDir);
  const columns = resolveColumns(
    ITEM_COLUMNS,
    params.cols,
    (await cookies()).get(ITEM_COLUMNS.cookie)?.value,
  );

  const result = getItems({ search, type, tradable, page, sortBy, sortDir });
  const iconMap = getItemIconMap(result.items.map((i) => i.id));

  const searchParamsStr = serializeSearchParams(params);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">道具查詢</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          共 {result.total.toLocaleString()} 筆
        </p>
      </header>

      <div className="mb-6">
        <Suspense fallback={null}>
          <ItemFilters initialSearch={search} initialType={type} initialTradable={tradable}>
            <ColumnPicker set={ITEM_COLUMNS} columns={columns} />
          </ItemFilters>
          <SearchBeacon scope="items" query={search} hasFilter={!!type || tradable} resultCount={result.total} />
        </Suspense>
      </div>

      <ItemTable
        items={result.items}
        sort={{ sortBy, sortDir, searchParamsStr, basePath: "/items" }}
        iconMap={iconMap}
        search={search}
        unfilteredTotal={result.unfilteredTotal}
        suggestions={result.total === 0 ? suggestNames(search, "item") : undefined}
        columns={columns}
      />

      {result.totalPages > 1 && (
        <div className="mt-6">
          <Suspense fallback={null}>
            <ItemPagination page={result.page} totalPages={result.totalPages} />
          </Suspense>
        </div>
      )}
    </div>
  );
}
