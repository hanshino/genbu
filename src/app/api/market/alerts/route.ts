import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/require-auth";
import { messagingEnabled } from "@/lib/line/messaging";
import { isEquipmentType } from "@/lib/market-listings";
import { SERVERS } from "@/lib/market-price";
import { MAX_ALERTS, isAlertPrice } from "@/lib/price-alert";
import { getItemById } from "@/lib/queries/items";
import type { ServerId } from "@/lib/queries/market-prices";
import { deleteAlert, saveAlert, setPaused } from "@/lib/queries/price-alerts";

export const runtime = "nodejs";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const done = (body: object) =>
  NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

type Target = { server: ServerId; itemId: number };

function parseTarget(body: Record<string, unknown>): Target | null {
  const server = SERVERS.find((s) => s.id === body.server)?.id;
  const itemId = body.itemId;
  return server && Number.isInteger(itemId) && (itemId as number) > 0
    ? { server, itemId: itemId as number }
    : null;
}

/** 三個方法共用：功能有開、本站送出、已登入、內容是物件。 */
function handler(
  action: string,
  run: (sub: string, body: Record<string, unknown>) => NextResponse,
) {
  return async (request: Request) => {
    try {
      if (!messagingEnabled()) return fail("目前沒有開放到價通知。", 503);
      const session = await requireAuth(request);
      if (session instanceof NextResponse) return session;
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") return fail("資料格式無效。");
      return run(session.sub, body);
    } catch (error) {
      console.error("price alert request failed", error);
      return fail(`無法${action}，請稍後再試。`, 500);
    }
  };
}

export const PUT = handler("儲存通知", (sub, body) => {
  const target = parseTarget(body);
  if (!target) return fail("道具或伺服器無效。");
  if (!isAlertPrice(body.price)) return fail("單價請填大於 0、低於 9,999 萬的數字。");
  const item = getItemById(target.itemId);
  if (!item) return fail("找不到這個道具。");
  if (item.no_trade) return fail("這個道具不可交易，不能設通知。");
  const alert = {
    ...target,
    price: body.price,
    // 只有裝備分得出有沒有強化，其他道具一律比對。
    includeModified: !isEquipmentType(item.type) || body.includeModified === true,
  };
  if (!saveAlert(sub, alert)) return fail(`最多設 ${MAX_ALERTS} 件，刪掉一件才能再加。`);
  return done({ alert });
});

export const DELETE = handler("刪除通知", (sub, body) => {
  const target = parseTarget(body);
  if (!target) return fail("道具或伺服器無效。");
  deleteAlert(sub, target.server, target.itemId);
  return done({ ok: true });
});

export const PATCH = handler("更新通知", (sub, body) => {
  if (typeof body.paused !== "boolean") return fail("資料格式無效。");
  setPaused(sub, body.paused);
  return done({ paused: body.paused });
});
