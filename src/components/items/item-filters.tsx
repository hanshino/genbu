"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { itemTypeGroups, ITEM_TYPE_LABELS } from "@/lib/constants/item-types";

const ALL_TYPES = "__all__";

export function ItemFilters({
  initialSearch,
  initialType,
  initialTradable = false,
  children,
}: {
  initialSearch: string;
  initialType: string;
  initialTradable?: boolean;
  /** 篩選列右側的額外控制（顯示欄位）。 */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(initialSearch);
  const [type, setType] = useState(initialType || ALL_TYPES);
  const [tradable, setTradable] = useState(initialTradable);
  const composingRef = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [, startTransition] = useTransition();

  // Debounce search updates to URL
  useEffect(() => {
    if (isComposing) return;
    const handle = setTimeout(() => {
      pushState({ search, type, tradable });
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, isComposing]);

  function pushState(next: { search: string; type: string; tradable: boolean }) {
    const params = new URLSearchParams(searchParams.toString());
    const nextSearch = composingRef.current ? searchParams.get("search") ?? "" : next.search;
    if (nextSearch.trim()) params.set("search", nextSearch.trim());
    else params.delete("search");
    if (next.type && next.type !== ALL_TYPES) params.set("type", next.type);
    else params.delete("type");
    if (next.tradable) params.set("trade", "1");
    else params.delete("trade");
    params.delete("page");
    const nextQs = params.toString();
    // 掛載時 debounce effect 也會跑一次；條件沒變就不要 push，否則會把 page 洗掉（返回列表跳回第一頁）。
    const currentQs = new URLSearchParams(searchParams.toString());
    currentQs.delete("page");
    if (currentQs.toString() === nextQs) return;
    startTransition(() => {
      router.push(`/items${nextQs ? `?${nextQs}` : ""}`);
    });
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <Input
        placeholder="搜尋道具名稱或編號..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onCompositionStart={() => {
          composingRef.current = true;
          setIsComposing(true);
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
          setIsComposing(false);
        }}
        inputMode="search"
        className="sm:max-w-xs"
      />
      <Select
        value={type}
        onValueChange={(v) => {
          const nextType = v ?? ALL_TYPES;
          setType(nextType);
          pushState({ search, type: nextType, tradable });
        }}
      >
        <SelectTrigger className="sm:w-[220px]">
          <SelectValue>
            {(v: unknown) =>
              v == null || v === ALL_TYPES ? "全部類別" : (ITEM_TYPE_LABELS[String(v)] ?? String(v))
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_TYPES}>全部類別</SelectItem>
          {itemTypeGroups.map((group) => (
            <SelectGroup key={group.id}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.types.map((t) => (
                <SelectItem key={t} value={t}>
                  {ITEM_TYPE_LABELS[t] ?? t}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <label className="flex h-8 cursor-pointer items-center gap-2 text-sm select-none">
        <Switch
          checked={tradable}
          onCheckedChange={(checked) => {
            setTradable(checked);
            pushState({ search, type, tradable: checked });
          }}
        />
        只看可交易
      </label>
      {children}
    </div>
  );
}
