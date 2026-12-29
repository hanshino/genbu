import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { DetailBreadcrumb } from "@/components/common/detail-breadcrumb";
import { Badge } from "@/components/ui/badge";
import { GameText } from "@/components/common/game-text";
import { HeroStarCosts, HeroStats } from "@/components/heroes/hero-stats";
import { HeroCombinationList } from "@/components/heroes/hero-combination-list";
import { HeroOdds } from "@/components/heroes/hero-odds";
import { HeroTokenSources } from "@/components/heroes/hero-token-sources";
import { getHeroById, getHeroCombinationsForHero } from "@/lib/queries/heroes";
import { getHeroTokenSources } from "@/lib/queries/mission-logic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const heroId = Number(id);
  if (!Number.isInteger(heroId) || heroId <= 0) return { title: "英雄 · 玄武" };
  const hero = getHeroById(heroId);
  if (!hero) return { title: "英雄不存在 · 玄武" };
  return {
    title: `${hero.name} · 武林同萌傳英雄 · 玄武`,
    description: `${hero.name} 的基本數值與參與的英雄組合`,
    alternates: { canonical: `/heroes/${hero.id}` },
  };
}

export default async function HeroDetailPage({ params }: PageProps) {
  const { id } = await params;
  const heroId = Number(id);
  if (!Number.isInteger(heroId) || heroId <= 0) notFound();

  const hero = getHeroById(heroId);
  if (!hero) notFound();

  const combinations = getHeroCombinationsForHero(hero.id);
  const tokenSources = getHeroTokenSources(hero.id);

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <DetailBreadcrumb parent={{ href: "/heroes", label: "英雄" }} current={hero.name} />

      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{hero.name}</h1>
          <span className="font-mono text-sm text-muted-foreground">#{hero.id}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-normal">
            分組 {hero.groupId}
          </Badge>
        </div>
        {hero.help && (
          <p className="text-sm leading-relaxed">
            <GameText text={hero.help} />
          </p>
        )}
      </header>

      <HeroStats stats={hero.stats} />

      <HeroStarCosts starUp={hero.starUp} />

      <HeroCombinationList combinations={combinations} currentHeroId={hero.id} />

      <HeroOdds heroId={hero.id} />

      <HeroTokenSources sources={tokenSources} />
    </div>
  );
}
