import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import {
  getSkills,
  getDistinctClans,
  getDistinctTargets,
  getDistinctSkillTypes,
} from "@/lib/queries/magic";
import { getMagicIconMap } from "@/lib/queries/images";
import { parseSortDir } from "@/lib/sort";
import { serializeSearchParams } from "@/lib/utils";
import { SKILL_COLUMNS } from "@/lib/constants/skill-columns";
import { resolveColumns } from "@/lib/columns";
import { SkillFilters } from "@/components/skills/skill-filters";
import { SkillTable } from "@/components/skills/skill-table";
import { Pagination } from "@/components/common/pagination";
import { suggestNames } from "@/lib/queries/suggest";
import { SearchBeacon } from "@/components/analytics/search-beacon";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "技能瀏覽 · 玄武",
  description: "瀏覽武林同萌傳全門派技能，依門派、目標與技能分類篩選，查看等級成長數值",
  alternates: { canonical: "/skills" },
};

interface PageProps {
  searchParams: Promise<{
    search?: string;
    clan?: string;
    target?: string;
    skillType?: string;
    page?: string;
    sortBy?: string;
    sortDir?: string;
    cols?: string;
  }>;
}

export default async function SkillsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const search = params.search ?? "";
  const clan = params.clan ?? "";
  const target = params.target ?? "";
  const skillTypeRaw = params.skillType ?? "";
  const skillTypeParsed = Number(skillTypeRaw);
  const skillType = Number.isInteger(skillTypeParsed) && skillTypeParsed > 0 ? skillTypeParsed : undefined;
  const page = Number(params.page) || 1;
  const sortBy = params.sortBy;
  const sortDir = parseSortDir(params.sortDir);
  // 欄位：URL（可分享）> cookie（上次的選擇）> 預設。
  const columns = resolveColumns(
    SKILL_COLUMNS,
    params.cols,
    (await cookies()).get(SKILL_COLUMNS.cookie)?.value,
  );

  const result = getSkills({ search, clan, target, skillType, page, sortBy, sortDir });
  const availableClans = getDistinctClans();
  const availableTargets = getDistinctTargets();
  const availableSkillTypes = getDistinctSkillTypes();

  const searchParamsStr = serializeSearchParams(params);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">技能瀏覽</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          共 {result.total.toLocaleString()} 個技能
        </p>
      </header>

      <div className="mb-6">
        <Suspense fallback={null}>
          <SkillFilters
            initialSearch={search}
            initialClan={clan}
            initialTarget={target}
            initialSkillType={skillTypeRaw}
            availableClans={availableClans}
            availableTargets={availableTargets}
            availableSkillTypes={availableSkillTypes}
            columns={columns}
          />
          <SearchBeacon
            scope="skills"
            query={search}
            hasFilter={!!(clan || target || skillType)}
            resultCount={result.total}
          />
        </Suspense>
      </div>

      <SkillTable
        skills={result.skills}
        sort={{ sortBy, sortDir, searchParamsStr, basePath: "/skills" }}
        search={search}
        unfilteredTotal={result.unfilteredTotal}
        suggestions={result.total === 0 ? suggestNames(search, "skill") : undefined}
        iconMap={getMagicIconMap(result.skills.map((s) => s.id))}
        columns={columns}
      />

      {result.totalPages > 1 && (
        <div className="mt-6">
          <Suspense fallback={null}>
            <Pagination page={result.page} totalPages={result.totalPages} basePath="/skills" />
          </Suspense>
        </div>
      )}
    </div>
  );
}
