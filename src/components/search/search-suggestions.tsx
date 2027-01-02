"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils";

interface SearchSuggestionsProps {
  scope: string;
  query: string;
  names: string[];
  /** 接上名稱就是重新搜尋的網址，例如 "/items?search=" */
  hrefPrefix: string;
}

/** 查無結果時的「你是不是要找」。沒有建議就不顯示。 */
export function SearchSuggestions({ scope, query, names, hrefPrefix }: SearchSuggestionsProps) {
  if (names.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-sm text-muted-foreground">你是不是要找</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {names.map((name) => (
          <Link
            key={name}
            href={`${hrefPrefix}${encodeURIComponent(name)}`}
            prefetch={false}
            onClick={() => track("search_suggestion_click", { scope, query, picked: name })}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-w-full text-foreground")}
          >
            <span className="truncate">{name}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
