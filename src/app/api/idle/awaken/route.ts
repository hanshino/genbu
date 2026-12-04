import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { AWAKEN_PROB_TOTAL } from "@/configs/idle";
import { authedBody, changeSave, idleJson, writeResponse } from "@/lib/idle-saves";
import { awakenWeapon } from "@/lib/idle/armory";

export const runtime = "nodejs";

/**
 * 覺醒身上的武器一級：扣煉化值，伺服器擲成敗後直接寫進存檔（重新整理不會重擲）。
 * 成敗由回傳存檔的覺醒等級看出來：升一級 = 成功，不變或退一階 = 失敗。
 */
export async function POST(request: Request) {
  try {
    const auth = await authedBody(request);
    if (auth instanceof NextResponse) return auth;
    const { saveCounter, itemId } = auth.body;
    if (typeof saveCounter !== "number" || !Number.isSafeInteger(saveCounter)) {
      return idleJson({ error: "缺少存檔計數。" }, 400);
    }
    if (typeof itemId !== "number" || !Number.isSafeInteger(itemId)) {
      return idleJson({ error: "請選擇要覺醒的兵器。" }, 400);
    }
    return writeResponse(
      changeSave(auth.sub, saveCounter, Date.now(), (state, data) => {
        const result = awakenWeapon(state, data, itemId, randomInt(AWAKEN_PROB_TOTAL));
        return typeof result === "string" ? result : result.changes;
      }),
    );
  } catch {
    return idleJson({ error: "無法覺醒，請稍後再試。" }, 500);
  }
}
