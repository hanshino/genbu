import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import {
  getMonsters,
  getDistinctMonsterTypes,
  getDistinctElementals,
} from "@/lib/queries/monsters";
import { getStagesForMonsters } from "@/lib/queries/monster-spawns";
import { getNpcImageMap } from "@/lib/queries/images";
import { parseSortDir } from "@/lib/sort";
import { serializeSearchParams } from "@/lib/utils";
import { resolveColumns } from "@/lib/columns";
import { MONSTER_COLUMNS } from "@/lib/constants/monster-columns";
import { ColumnPicker } from "@/components/common/column-picker";
import { MonsterFilters } from "@/components/monsters/monster-filters";
import { MonsterTable } from "@/components/monsters/monster-table";
import { Pagination } from "@/components/common/pagination";
import { suggestNames } from "@/lib/queries/suggest";
import { SearchBeacon } from "@/components/analytics/search-beacon";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "武林同萌傳／新絕代雙驕 怪物掉落查詢｜玄武",
  description:
    "查詢武林同萌傳（原新絕代雙驕）全部怪物的等級、屬性、HP 與掉落道具，支援等級區間與掉落條件篩選",
  alternates: { canonical: "/monsters" },
};

interface PageProps {
  searchParams: Promise<{
    search?: string;
    type?: string;
    elemental?: string;
    hasDrop?: string;
    isNormal?: string;
    all?: string;
    levelMin?: string;
    levelMax?: string;
    page?: string;
    sortBy?: string;
    sortDir?: string;
    cols?: string;
  }>;
}

export default async function MonstersPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const search = params.search ?? "";
  const typeRaw = params.type ?? "";
  const elemental = params.elemental ?? "";
  const hasDrop = params.hasDrop === "1";
  const isNormal = params.isNormal === "1";
  const includePlaceholders = params.all === "1";
  const levelMinRaw = params.levelMin ?? "";
  const levelMaxRaw = params.levelMax ?? "";
  const page = Number(params.page) || 1;
  const sortBy = params.sortBy;
  const sortDir = parseSortDir(params.sortDir);
  const columns = resolveColumns(
    MONSTER_COLUMNS,
    params.cols,
    (await cookies()).get(MONSTER_COLUMNS.cookie)?.value,
  );

  const typeNum = typeRaw ? Number(typeRaw) : undefined;
  const levelMinNum = levelMinRaw ? Number(levelMinRaw) : undefined;
  const levelMaxNum = levelMaxRaw ? Number(levelMaxRaw) : undefined;
  const result = getMonsters({
    search,
    type: Number.isInteger(typeNum) ? typeNum : undefined,
    elemental: elemental || undefined,
    hasDrop,
    isNormal,
    includePlaceholders,
    levelMin: levelMinNum,
    levelMax: levelMaxNum,
    page,
    sortBy,
    sortDir,
  });
  const availableTypes = getDistinctMonsterTypes();
  const availableElementals = getDistinctElementals();
  const spawnsByMonster = getStagesForMonsters(result.monsters.map((m) => m.id));
  const portraitMap = getNpcImageMap(result.monsters.map((m) => m.id));

  const searchParamsStr = serializeSearchParams(params);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">怪物查詢</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          共 {result.total.toLocaleString()} 隻
        </p>
      </header>

      <div className="mb-6">
        <Suspense fallback={null}>
          <MonsterFilters
            initialSearch={search}
            initialType={typeRaw}
            initialElemental={elemental}
            initialHasDrop={hasDrop}
            initialIsNormal={isNormal}
            initialShowAll={includePlaceholders}
            initialLevelMin={levelMinRaw}
            initialLevelMax={levelMaxRaw}
            availableTypes={availableTypes}
            availableElementals={availableElementals}
          >
            <ColumnPicker set={MONSTER_COLUMNS} columns={columns} />
          </MonsterFilters>
          <SearchBeacon
            scope="monsters"
            query={search}
            hasFilter={!!(typeRaw || elemental || hasDrop || isNormal || levelMinRaw || levelMaxRaw)}
            resultCount={result.total}
          />
        </Suspense>
      </div>

      <MonsterTable
        monsters={result.monsters}
        sort={{ sortBy, sortDir, searchParamsStr, basePath: "/monsters" }}
        spawnsByMonster={spawnsByMonster}
        portraitMap={portraitMap}
        search={search}
        unfilteredTotal={result.unfilteredTotal}
        suggestions={result.total === 0 ? suggestNames(search, "monster") : undefined}
        columns={columns}
      />

      {result.totalPages > 1 && (
        <div className="mt-6">
          <Suspense fallback={null}>
            <Pagination page={result.page} totalPages={result.totalPages} basePath="/monsters" />
          </Suspense>
        </div>
      )}
    </div>
  );
}
