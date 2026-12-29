"use client";

import { useMemo, useRef, useState } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QUIZ_BANK, highlightParts, quizTerms, searchQuiz } from "@/lib/quiz-search";

const PAGE = 40;
const ALL = "全部";
const OTHER = "其他";

const CATEGORIES = (() => {
  const count = new Map<string, number>();
  for (const x of QUIZ_BANK) count.set(x.c, (count.get(x.c) ?? 0) + 1);
  return [...count]
    .sort((a, b) => Number(a[0] === OTHER) - Number(b[0] === OTHER) || b[1] - a[1])
    .map(([name, n]) => ({ value: name, label: `${name}（${n}）` }));
})();
const OPTIONS = [{ value: ALL, label: ALL }, ...CATEGORIES];

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return text;
  return highlightParts(text, terms).map((p, i) =>
    p.hit ? (
      <mark key={i} className="rounded-[3px] bg-mark text-inherit">
        {p.text}
      </mark>
    ) : (
      p.text
    ),
  );
}

export function QuizSearch() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL);
  const [recentOnly, setRecentOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const inputRef = useRef<HTMLInputElement>(null);

  const terms = useMemo(() => quizTerms(query), [query]);
  const found = useMemo(
    () =>
      searchQuiz(QUIZ_BANK, { query, category: category === ALL ? null : category, recentOnly }),
    [query, category, recentOnly],
  );

  function changeQuery(next: string) {
    setQuery(next);
    setLimit(PAGE);
  }
  function clear() {
    changeQuery("");
    inputRef.current?.focus();
  }

  return (
    <>
      <div className="sticky top-14 z-10 border-b bg-background pt-4 pb-3">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-4 left-3.5 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={inputRef}
            autoFocus
            autoComplete="off"
            enterKeyHint="search"
            aria-label="搜尋題目"
            placeholder="例如：鈔票 1000"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              // 選字中的 Esc 是取消輸入法，不清空
              if (e.key === "Escape" && !e.nativeEvent.isComposing) clear();
            }}
            className="h-12 bg-card px-11 text-base md:text-base"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="清除"
              onClick={clear}
              className="absolute top-2 right-2 text-muted-foreground"
            >
              <XIcon aria-hidden />
            </Button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={recentOnly}
              onCheckedChange={(v) => {
                setRecentOnly(v);
                setLimit(PAGE);
              }}
            />
            只看近期出過的
          </label>
          <Select
            items={OPTIONS}
            value={category}
            onValueChange={(v) => {
              setCategory(v ?? ALL);
              setLimit(PAGE);
            }}
          >
            <SelectTrigger aria-label="分類">
              <span className="text-muted-foreground">分類</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span role="status" className="text-muted-foreground tabular-nums">
            {found.length} 題
          </span>
        </div>
      </div>

      {found.length === 0 ? (
        <div className="py-10 text-sm">
          <p className="font-bold">題庫裡沒有這一題</p>
          <p className="text-muted-foreground">少打幾個字，或換題目裡的另一個詞試試。</p>
        </div>
      ) : (
        <ol>
          {found.slice(0, limit).map((x) => (
            <li
              key={x.q}
              className="grid gap-x-6 gap-y-1 border-b py-3 text-sm sm:grid-cols-[1fr_minmax(180px,34%)]"
            >
              <div>
                <Highlight text={x.q} terms={terms} />
                {x.o && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="mr-1.5">
                      近期出過
                    </Badge>
                    {x.o.length > 0 && (
                      <>
                        其他選項：
                        <Highlight text={x.o.join("、")} terms={terms} />
                      </>
                    )}
                  </p>
                )}
              </div>
              <p className="text-base leading-snug font-bold">
                <Highlight text={x.a} terms={terms} />
              </p>
            </li>
          ))}
        </ol>
      )}
      {found.length > limit && (
        <Button variant="outline" className="mt-4" onClick={() => setLimit((n) => n + 80)}>
          顯示更多
        </Button>
      )}
    </>
  );
}
