import Link from "next/link";
import { rankingPoolParams, type RankingPool } from "@/lib/constants/item-types";
import { cn } from "@/lib/utils";

interface Props {
  mode: "combat" | "weights";
  pool: RankingPool;
  /** 切過去再切回來時要留著的參數（流派、角色等級、基準、取得方式篩選）；自訂權重模式用不到流派等級但照帶。 */
  carry?: { build?: string; lv?: string; base?: string; get?: string; topup?: boolean };
  className?: string;
}

/** 排行頁的兩個模式。用連結（不是按鈕）：兩種都有自己的網址，可以分享。 */
export function RankingModeSwitch({ mode, pool, carry, className }: Props) {
  let base = rankingPoolParams(pool);
  if (carry?.build) base += `&build=${encodeURIComponent(carry.build)}`;
  if (carry?.lv) base += `&lv=${encodeURIComponent(carry.lv)}`;
  if (carry?.base) base += `&base=${encodeURIComponent(carry.base)}`;
  if (carry?.get && carry.get !== "all") base += `&get=${carry.get}`;
  if (carry?.topup) base += "&topup=1";
  const items = [
    { key: "combat", label: "依流派公式", href: `/ranking?${base}` },
    { key: "weights", label: "自訂權重", href: `/ranking?${base}&mode=weights` },
  ] as const;
  return (
    <nav
      aria-label="排行方式"
      className={cn("flex items-center gap-0.5 rounded-lg border border-border/60 bg-secondary p-[3px] text-muted-foreground", className)}
    >
      {items.map((it) => {
        const active = it.key === mode;
        return (
          <Link
            key={it.key}
            href={it.href}
            aria-current={active ? "page" : undefined}
            scroll={false}
            className={cn(
              "inline-flex h-9 flex-1 items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8",
              active ? "bg-card text-foreground shadow-sm" : "hover:bg-accent/70 hover:text-foreground",
            )}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
