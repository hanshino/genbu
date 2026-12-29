import { getHeroOdds, HERO_ODDS_SOURCE } from "@/lib/hero-odds";

/** 英雄培養（抽卡）的官方機率。 */
export function HeroOdds({ heroId }: { heroId: number }) {
  const tiers = getHeroOdds(heroId);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">英雄培養機率</h2>

      {tiers === null ? (
        <p className="rounded-lg border border-border/60 bg-card px-4 py-6 text-sm text-muted-foreground">
          沒有公布。官方的機率表是 2023 年 3 月公告的，這位英雄不在裡面。
        </p>
      ) : (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-card">
          {tiers.map((t) => (
            <li key={t.tier} className="flex flex-col gap-x-6 gap-y-1 px-4 py-3 text-sm sm:flex-row">
              <span className="w-52 shrink-0">
                第 {t.tier} 級
                <span className="ml-2 text-muted-foreground">一次 {t.price / 10000} 萬銀兩</span>
              </span>
              <ul className="min-w-0 flex-1 space-y-1">
                {t.groups.map((g) => (
                  <li key={g.percent} className="flex gap-3">
                    <span className="w-14 shrink-0 text-right font-mono font-medium tabular-nums">
                      {g.percent}%
                    </span>
                    <span className="text-muted-foreground">
                      {t.sameForAll ? "每個門派都一樣" : g.clans.join("、")}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        來源是官方
        <a
          href={HERO_ODDS_SOURCE.url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4 hover:text-foreground"
        >
          「英雄培養詳細機率公告」
        </a>
        （{HERO_ODDS_SOURCE.date}），之後有沒有改過，官方沒有再公告。沒列出來的級數抽不到這位英雄。
      </p>
    </section>
  );
}
