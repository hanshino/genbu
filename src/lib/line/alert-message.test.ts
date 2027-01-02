import { expect, it } from "vitest";
import type { MarketListing } from "@/lib/market-listings";
import type { AlertHit } from "@/lib/queries/price-alerts";
import { alertMessage } from "./alert-message";

const listing = (price: number, extra: Partial<MarketListing> = {}): MarketListing => ({
  ownerHash: "a",
  itemId: 1,
  price,
  count: 1,
  strengthen: 0,
  stats: [],
  stones: [],
  bindsLeft: null,
  refineLeft: null,
  zhenjie: false,
  sign: null,
  name: "測試甲",
  ...extra,
});
const hit = (itemId: number, listings: MarketListing[]): AlertHit => ({
  alert: { server: "fish", itemId, price: 1_000_000, includeModified: true, notifiedAt: null },
  listings,
});
const scan = { scanId: 1, server: "fish" as const, started: Date.UTC(2027, 0, 2, 8, 52) / 1000 };
const names = new Map(Array.from({ length: 20 }, (_, i) => [i + 1, `道具${i + 1}`]));

it("單件寫清楚強化、數量、其他攤數與掃描時間", () => {
  const text = JSON.stringify(
    alertMessage(
      [hit(1, [listing(75_000, { strengthen: 7, count: 3 }), listing(80_000)])],
      names,
      scan,
    ),
  );
  for (const part of [
    "道具1到價",
    "道具1 +7 ×3",
    "7.5 萬",
    "另有 1 攤，你設 100 萬以下，攤主 測試甲",
    "莫愁谷 16:52 掃描",
  ]) {
    expect(text).toContain(part);
  }
});

it("20 件只列最划算的 5 件，其餘連到到價通知頁；大小在 LINE 的 30 KB 內", () => {
  const hits = Array.from({ length: 20 }, (_, i) => hit(i + 1, [listing((20 - i) * 10_000)]));
  const text = JSON.stringify(alertMessage(hits, names, scan));
  expect(text.match(/你設/g)).toHaveLength(5);
  expect(text).toContain("道具20 1 萬，另有 19 件到價");
  expect(text).toContain("還有 15 件");
  expect(text).toContain("https://genbu.hanshino.dev/alerts");
  expect(Buffer.byteLength(text)).toBeLessThan(30_000);
});
