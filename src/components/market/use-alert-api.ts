"use client";

import { useEffect, useState } from "react";

/** 到價通知的寫入 API；失敗時丟出可以直接顯示的文字。 */
export async function alertApi<T>(method: "PUT" | "DELETE" | "PATCH", body: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/market/alerts", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("連線失敗，請再試一次。");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "沒有存成功，請再試一次。");
  return data;
}

/** 需要時查是不是官方帳號的好友；不是就給加好友連結，玩家加完切回來會重查。 */
export function useAddFriend(active: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const check = async () => {
      try {
        const data = await (await fetch("/api/market/alerts/friend")).json();
        if (alive) setUrl(data.friend === false ? data.url : null);
      } catch {
        // 查不到就不提示。
      }
    };
    void check();
    const onShow = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [active]);
  return active ? url : null;
}
