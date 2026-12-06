"use client";

import { useEffect, useMemo, useState } from "react";
import { readyImage, registerCanvas, requestImage } from "@/components/skills/skill-effect-canvas";
import { composeDoll, composedUrls, dollParts, type ComposedAction, type DollLayout } from "@/lib/idle/doll";
import type { StripSet } from "@/lib/skill-effect";

/** 疊好的動作圖：部位組合 → StripSet（畫布放在 skill-effect-canvas 的快取裡）。換回穿過的組合不用重畫。 */
const built = new Map<string, StripSet>();

function buildStrips(key: string, actions: Record<string, ComposedAction>): StripSet | null {
  const cached = built.get(key);
  if (cached) return cached;
  const strips: StripSet = {};
  for (const [action, a] of Object.entries(actions)) {
    const canvas = document.createElement("canvas");
    canvas.width = a.cellW * a.frames.length;
    canvas.height = a.cellH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    a.frames.forEach((draws, i) => {
      for (const d of draws) {
        const im = readyImage(d.url);
        if (im) ctx.drawImage(im, d.sx, d.sy, d.w, d.h, i * a.cellW + d.dx, d.dy, d.w, d.h);
      }
    });
    const url = `doll:${key}:${action}`;
    registerCanvas(url, canvas);
    strips[action] = {
      url,
      width: canvas.width,
      height: canvas.height,
      cellW: a.cellW,
      cellH: a.cellH,
      frames: a.frames.length,
      anchorX: a.anchorX,
      anchorY: a.anchorY,
      delays: a.delays,
    };
  }
  built.set(key, strips);
  return strips;
}

/**
 * 掛機角色的動作圖：照身上的武器與防具疊紙娃娃。圖層的圖還沒載好、或資料庫沒有圖層時，
 * 先用預設角色的動作圖（fallback），載好就換掉（會呼叫 onReady 讓畫面重畫）。
 */
export function useCasterStrips(
  layout: DollLayout | null,
  weaponItemId: number | null,
  gearItemIds: readonly number[],
  fallback: StripSet,
): StripSet {
  const gearKey = gearItemIds.join(",");
  const composed = useMemo(() => {
    if (!layout) return null;
    const parts = dollParts(layout, weaponItemId, gearKey ? gearKey.split(",").map(Number) : []);
    const actions = composeDoll(layout, parts);
    // 衣服少了預設角色有的動作（不該發生）：不換，免得某些動作畫不出來。
    if (Object.keys(fallback).some((action) => !actions[action])) return null;
    const key = Object.entries(parts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([slot, seq]) => `${slot}${seq}`)
      .join("-");
    return { key, actions, urls: composedUrls(actions) };
  }, [layout, weaponItemId, gearKey, fallback]);

  // 圖片載入完成就加一，觸發重新渲染；渲染時才檢查是否全部載好並合成。
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (!composed) return;
    let live = true;
    for (const url of composed.urls) requestImage(url, () => live && setLoaded((n) => n + 1));
    return () => {
      live = false;
    };
  }, [composed]);

  if (!composed || !composed.urls.every((url) => readyImage(url))) return fallback;
  return buildStrips(composed.key, composed.actions) ?? fallback;
}
