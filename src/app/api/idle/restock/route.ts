import { NextResponse } from "next/server";
import { authedBody, changeSave, idleJson, writeResponse } from "@/lib/idle-saves";
import { setRestock } from "@/lib/idle/armory";

export const runtime = "nodejs";

/** 藥鋪自動補貨：選一種藥、保持幾瓶（0 = 不買）。改完馬上補一次（錢夠的話）。 */
export async function POST(request: Request) {
  try {
    const auth = await authedBody(request);
    if (auth instanceof NextResponse) return auth;
    const { saveCounter, itemId, keep } = auth.body;
    if (typeof saveCounter !== "number" || !Number.isSafeInteger(saveCounter)) {
      return idleJson({ error: "缺少存檔計數。" }, 400);
    }
    return writeResponse(changeSave(auth.sub, saveCounter, Date.now(), (_state, data) => setRestock(data, itemId, keep)));
  } catch {
    return idleJson({ error: "無法更改補貨設定，請稍後再試。" }, 500);
  }
}
