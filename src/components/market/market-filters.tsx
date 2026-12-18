"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const ALL = "all";

/** /market 的搜尋與兩層類型篩選，狀態都放在網址上（q、group、sub），改了就回第一頁。 */
export function MarketFilters({
  initialQuery,
  group,
  groups,
  sub,
  subs,
  subsTotal,
  placeholder,
}: {
  initialQuery: string;
  group: string;
  /** 這次掃描裡實際出現的大類（id 與標籤來自 market-categories） */
  groups: { id: string; label: string }[];
  sub: string;
  /** 目前大類底下的細類，count 是符合搜尋的種數（依攤位瀏覽時是攤數）；空陣列＝不顯示第二層 */
  subs: { id: string; label: string; count: number }[];
  /** 「全部」那顆的數字：整個大類的種數／攤數，不是細類相加（依攤位時一攤可跨細類） */
  subsTotal: number;
  placeholder: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(initialQuery);
  const [composing, setComposing] = useState(false);
  const [, startTransition] = useTransition();
  // 自己推上網址、還沒落地的 q。網址的 q 變成其中一個＝是自己打字造成的，不能回頭蓋掉輸入框
  //（網址落地時使用者可能已經又打了字）；不在裡面＝上一頁、下一頁等外部跳轉，輸入框要跟上。
  const pushedQueries = useRef<string[]>([]);

  function push(next: { q?: string; group?: string; sub?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    const changed =
      (next.q !== undefined && next.q.trim() !== (params.get("q") ?? "")) ||
      (next.group !== undefined &&
        (next.group === ALL ? "" : next.group) !== (params.get("group") ?? "")) ||
      (next.sub !== undefined && (next.sub === ALL ? "" : next.sub) !== (params.get("sub") ?? ""));
    // 掛載時 debounce 也會跑一次；條件沒變就不要動網址，否則會洗掉頁碼與展開中的攤位。
    if (!changed) return;
    if (next.q !== undefined) {
      pushedQueries.current.push(next.q.trim());
      if (next.q.trim()) params.set("q", next.q.trim());
      else params.delete("q");
    }
    if (next.group !== undefined) {
      if (next.group && next.group !== ALL) params.set("group", next.group);
      else params.delete("group");
      // 換大類，細類跟著清掉（細類只屬於原本的大類）。
      params.delete("sub");
    }
    if (next.sub !== undefined) {
      if (next.sub && next.sub !== ALL) params.set("sub", next.sub);
      else params.delete("sub");
    }
    params.delete("page");
    params.delete("stall");
    startTransition(() => router.push(`${pathname}${params.size > 0 ? `?${params}` : ""}`));
  }

  useEffect(() => {
    const own = pushedQueries.current.indexOf(initialQuery);
    if (own >= 0) {
      pushedQueries.current.splice(0, own + 1);
      return;
    }
    pushedQueries.current = [];
    setQuery(initialQuery);
  }, [initialQuery]);

  // 打字停 300ms 才更新網址；注音選字中不送。
  useEffect(() => {
    if (composing) return;
    const timer = setTimeout(() => push({ q: query }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, composing]);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative sm:max-w-xs">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          className="pl-8"
        />
      </div>
      {groups.length > 1 && (
        <ToggleGroup
          aria-label="道具類型"
          value={[group || ALL]}
          onValueChange={(value) => {
            if (value[0]) push({ group: value[0] });
          }}
          className="h-auto max-w-full flex-wrap"
        >
          <ToggleGroupItem value={ALL}>全部</ToggleGroupItem>
          {groups.map((g) => (
            <ToggleGroupItem key={g.id} value={g.id}>
              {g.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {subs.length > 0 && (
        <ToggleGroup
          aria-label="細分類"
          value={[sub || ALL]}
          onValueChange={(value) => {
            if (value[0]) push({ sub: value[0] });
          }}
          className="h-auto max-w-full flex-wrap gap-1.5 border-0 bg-transparent p-0"
        >
          <SubChip value={ALL} count={subsTotal}>
            全部
          </SubChip>
          {subs.map((s) => (
            <SubChip key={s.id} value={s.id} count={s.count}>
              {s.label}
            </SubChip>
          ))}
        </ToggleGroup>
      )}
    </div>
  );
}

/** 第二層的細類：比第一層的分段按鈕輕，單顆描邊、選中只換淡墨底，數字在右邊。 */
function SubChip({
  value,
  count,
  children,
}: {
  value: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <ToggleGroupItem
      value={value}
      className="h-7 gap-1.5 border-border/60 px-2.5 text-[13px] font-normal data-pressed:border-foreground/30 data-pressed:bg-secondary data-pressed:font-medium data-pressed:shadow-none"
    >
      {children}
      <span className="font-mono text-[11px] tabular-nums">{count}</span>
    </ToggleGroupItem>
  );
}
