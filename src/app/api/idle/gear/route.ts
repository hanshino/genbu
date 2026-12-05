import { NextResponse } from "next/server";
import { authedBody, changeSave, idleJson, writeResponse } from "@/lib/idle-saves";
import { takeGear } from "@/lib/idle/armory";

export const runtime = "nodejs";

/** 換上一件防具：沒擁有就先用煉化值兌換。換下來的那件留著，之後可以再換回去。 */
export async function POST(request: Request) {
  try {
    const auth = await authedBody(request);
    if (auth instanceof NextResponse) return auth;
    const { saveCounter, itemId } = auth.body;
    if (typeof saveCounter !== "number" || !Number.isSafeInteger(saveCounter)) {
      return idleJson({ error: "缺少存檔計數。" }, 400);
    }
    if (typeof itemId !== "number" || !Number.isSafeInteger(itemId)) {
      return idleJson({ error: "請選擇防具。" }, 400);
    }
    return writeResponse(
      changeSave(auth.sub, saveCounter, Date.now(), (state, data) => {
        const result = takeGear(state, data, itemId);
        return typeof result === "string" ? result : result.changes;
      }),
    );
  } catch {
    return idleJson({ error: "無法更換防具，請稍後再試。" }, 500);
  }
}
