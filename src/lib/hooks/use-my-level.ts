"use client";

import { useCallback, useSyncExternalStore } from "react";
import { MAX_LEVEL } from "@/lib/event-schedule";

/** 玩家填過的等級只存在自己的瀏覽器；寫法同 use-twd-rate（SSR 快照固定 null）。 */
const KEY = "genbu:my-level";
const listeners = new Set<() => void>();
let snapshot: number | null = null;

/** 1–200 的整數才算數，其他一律 null。 */
export function parseLevel(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw);
  return n >= 1 && n <= MAX_LEVEL ? n : null;
}

function read(): number | null {
  try {
    return parseLevel(window.localStorage.getItem(KEY));
  } catch {
    return null; // 瀏覽器禁用儲存時就不記
  }
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) snapshot = read();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMyLevel(): [number | null, (level: number | null) => void] {
  const level = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => null,
  );
  const setLevel = useCallback((next: number | null) => {
    snapshot = next;
    try {
      if (next === null) window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, String(next));
    } catch {
      // 存不了也照樣篩選
    }
    for (const listener of listeners) listener();
  }, []);
  return [level, setLevel];
}
