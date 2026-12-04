import { NextResponse } from "next/server";
import { authedBody, changeSave, idleJson, writeResponse } from "@/lib/idle-saves";
import { refineItems } from "@/lib/idle/armory";

export const runtime = "nodejs";

/** 煉化：itemId 為 null（或省略）= 整個背包，否則只煉那一格。照 items.value 換成煉化值。 */
export async function POST(request: Request) {
  try {
    const auth = await authedBody(request);
    if (auth instanceof NextResponse) return auth;
    const { saveCounter, itemId = null } = auth.body;
    if (typeof saveCounter !== "number" || !Number.isSafeInteger(saveCounter)) {
      return idleJson({ error: "缺少存檔計數。" }, 400);
    }
    if (itemId !== null && (typeof itemId !== "number" || !Number.isSafeInteger(itemId))) {
      return idleJson({ error: "請選擇要煉化的道具。" }, 400);
    }
    return writeResponse(
      changeSave(auth.sub, saveCounter, Date.now(), (state, data) => {
        const result = refineItems(state, data, itemId);
        return typeof result === "string" ? result : result.changes;
      }),
    );
  } catch {
    return idleJson({ error: "無法煉化，請稍後再試。" }, 500);
  }
}
