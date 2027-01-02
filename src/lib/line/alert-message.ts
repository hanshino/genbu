import { SERVERS } from "@/lib/market-price";
import type { MarketScan } from "@/lib/market-listings";
import { wan } from "@/lib/price-alert";
import type { AlertHit } from "@/lib/queries/price-alerts";

const SITE = "https://genbu.hanshino.dev";
const MAX_ROWS = 5;
const DIM = "#6B6B6B";

const clock = new Intl.DateTimeFormat("zh-TW", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Taipei",
});

function link(label: string, path: string) {
  return { type: "uri", label, uri: `${SITE}${path}` };
}

/** 一件道具一列（最便宜的那攤），比設定價便宜最多的排前面，最多五列。 */
export function alertMessage(
  hits: readonly AlertHit[],
  names: ReadonlyMap<number, string>,
  scan: MarketScan,
): object {
  const ratio = (h: AlertHit) => h.listings[0].price / h.alert.price;
  const sorted = [...hits].sort((a, b) => ratio(a) - ratio(b));
  const name = (h: AlertHit) => names.get(h.alert.itemId) ?? `道具 ${h.alert.itemId}`;
  const itemPath = (h: AlertHit) => `/items/${h.alert.itemId}#market-listings`;
  const best = sorted[0];
  const single = hits.length === 1;
  const server = SERVERS.find((s) => s.id === scan.server)?.name ?? scan.server;

  const rows = sorted.slice(0, MAX_ROWS).flatMap((h, i) => {
    const l = h.listings[0];
    const mark = `${l.strengthen > 0 ? ` +${l.strengthen}` : ""}${l.count > 1 ? ` ×${l.count}` : ""}`;
    const detail = [
      h.listings.length > 1 && `另有 ${h.listings.length - 1} 攤`,
      `你設 ${wan(h.alert.price)} 萬以下`,
      l.name && `攤主 ${l.name}`,
    ].filter(Boolean);
    return [
      ...(i > 0 ? [{ type: "separator", margin: "md" }] : []),
      {
        type: "box",
        layout: "vertical",
        margin: "md",
        action: link("看掛單", itemPath(h)),
        contents: [
          {
            type: "box",
            layout: "horizontal",
            spacing: "md",
            contents: [
              { type: "text", text: `${name(h)}${mark}`, size: "sm", weight: "bold", flex: 1 },
              { type: "text", text: `${wan(l.price)} 萬`, size: "sm", weight: "bold", flex: 0 },
            ],
          },
          { type: "text", text: detail.join("，"), size: "xs", color: DIM, margin: "xs" },
        ],
      },
    ];
  });

  const button = (label: string, path: string) => ({
    type: "button",
    height: "sm",
    style: "link",
    action: link(label, path),
  });

  return {
    type: "flex",
    altText: `${name(best)} ${wan(best.listings[0].price)} 萬，${single ? "到價了" : `另有 ${hits.length - 1} 件到價`}`,
    contents: {
      type: "bubble",
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: single ? `${name(best)}到價` : `${hits.length} 件到價`,
            weight: "bold",
            size: "md",
          },
          ...rows,
          ...(hits.length > MAX_ROWS
            ? [
                { type: "separator", margin: "md" },
                {
                  type: "text",
                  text: `還有 ${hits.length - MAX_ROWS} 件`,
                  size: "sm",
                  weight: "bold",
                  color: "#42659A",
                  margin: "md",
                  action: link("看全部", "/alerts"),
                },
              ]
            : []),
          {
            type: "text",
            text: `${server} ${clock.format(scan.started * 1000)} 掃描時還在架上，可能已經賣掉。`,
            size: "xs",
            color: DIM,
            wrap: true,
            margin: "lg",
          },
        ],
      },
      footer: {
        type: "box",
        layout: "horizontal",
        contents: [
          single ? button("看掛單", itemPath(best)) : button("看全部", "/alerts"),
          button("管理通知", "/alerts"),
        ],
      },
    },
  };
}
