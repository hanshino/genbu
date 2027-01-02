import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { addFriendUrl, isFriend, messagingEnabled } from "@/lib/line/messaging";

export const runtime = "nodejs";

/** friend 為 null 代表查不到結果，畫面不提示。 */
export async function GET() {
  const session = messagingEnabled() ? await getSession() : null;
  const friend = session ? await isFriend(session.sub) : null;
  return NextResponse.json(
    { friend, url: friend === false ? await addFriendUrl() : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
