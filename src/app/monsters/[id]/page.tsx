import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getMonsterById, getDropsForMonster, isPlaceholderMonster } from "@/lib/queries/monsters";
import { getStagesForMonster } from "@/lib/queries/monster-spawns";
import { getNpcImage, getItemIconMap } from "@/lib/queries/images";
import { getStatusById } from "@/lib/queries/status";
import { MonsterDetailView } from "@/components/monsters/monster-detail";
import { MonsterDropTable } from "@/components/monsters/monster-drop-table";
import { MonsterStageSpawns } from "@/components/monsters/monster-stage-spawns";
import { HitRequirementPanel } from "@/components/monsters/hit-requirement-panel";
import { DetailBreadcrumb } from "@/components/common/detail-breadcrumb";
import { SKILL_PICKS, type SkillSchool } from "@/lib/constants/skill-picks";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ school?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const monster = getMonsterById(Number(id));
  if (!monster) return { title: "怪物不存在 · 玄武" };
  return {
    title: `${monster.name} · 武林同萌傳怪物 · 玄武`,
    description: `${monster.name}（Lv${monster.level}）的屬性、掉落與出現地圖`,
    alternates: { canonical: `/monsters/${monster.id}` },
    robots: isPlaceholderMonster(monster.id) ? { index: false } : undefined,
  };
}

const DEFAULT_SCHOOL: SkillSchool = "刀法";

function resolveSchool(raw: string | undefined): SkillSchool {
  if (raw && raw in SKILL_PICKS) return raw as SkillSchool;
  return DEFAULT_SCHOOL;
}

export default async function MonsterDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { school: rawSchool } = await searchParams;
  const monsterId = Number(id);
  if (!Number.isInteger(monsterId) || monsterId <= 0) notFound();

  const monster = getMonsterById(monsterId);
  if (!monster) notFound();

  const { drops, totalWeight } = getDropsForMonster(monsterId);
  const stageSpawns = getStagesForMonster(monsterId);
  const school = resolveSchool(rawSchool);
  const portrait = getNpcImage(monster.id);
  const onHitStatus =
    monster.extra_status && monster.status_prob
      ? (getStatusById(monster.extra_status)?.name ?? null)
      : null;
  const dropIconMap = getItemIconMap(drops.map((d) => d.itemId));

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8">
      <DetailBreadcrumb parent={{ href: "/monsters", label: "怪物" }} current={monster.name} />

      <MonsterDetailView monster={monster} portrait={portrait} onHitStatus={onHitStatus} />

      <HitRequirementPanel dodge={monster.base_dodge} school={school} />

      <MonsterDropTable drops={drops} totalWeight={totalWeight} iconMap={dropIconMap} />

      <MonsterStageSpawns spawns={stageSpawns} />
    </div>
  );
}
