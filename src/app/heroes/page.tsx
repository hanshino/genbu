import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRightIcon, UsersIcon } from "lucide-react";
import { LinkListRow, LinkListSection } from "@/components/common/link-list";
import { getHeroes } from "@/lib/queries/heroes";
import type { HeroSummary } from "@/lib/types/hero";

export const metadata: Metadata = {
  title: "英雄 · 玄武",
  description: "武林同萌傳全部英雄的基本數值、升星需要的分身與相惜組合",
  alternates: { canonical: "/heroes" },
};

export default function HeroesPage() {
  const heroes = getHeroes();

  // query 已依 group、id 排序，依序切段即可保留原始分組順序。
  const groups: { groupId: string; heroes: HeroSummary[] }[] = [];
  for (const hero of heroes) {
    const last = groups.at(-1);
    if (last?.groupId === hero.groupId) last.heroes.push(hero);
    else groups.push({ groupId: hero.groupId, heroes: [hero] });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">英雄</h1>
        <p className="text-sm text-muted-foreground">
          {heroes.length} 位英雄
        </p>
      </header>

      <Link
        href="/heroes/team-builder"
        className="group flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-card px-4 py-3 transition-colors hover:bg-muted/50"
      >
        <UsersIcon className="size-4 shrink-0 text-primary" aria-hidden />
        <span className="font-medium">英雄相惜配隊器</span>
        <span className="min-w-0 text-xs text-muted-foreground">相惜組合試算</span>
        <ChevronRightIcon
          className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </Link>

      {groups.map((group) => (
        <LinkListSection
          key={group.groupId}
          title={`分組 ${group.groupId}`}
          summary={`${group.heroes.length} 位`}
        >
          {group.heroes.map((hero) => (
            <LinkListRow key={hero.id} href={`/heroes/${hero.id}`}>
              <span className="font-mono text-xs text-muted-foreground">#{hero.id}</span>
              <span className="font-medium">{hero.name}</span>
              <span className="ml-auto font-mono text-xs text-muted-foreground">
                {hero.combinationCount > 0 ? `${hero.combinationCount} 組相惜` : "—"}
              </span>
            </LinkListRow>
          ))}
        </LinkListSection>
      ))}
    </div>
  );
}
