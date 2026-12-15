import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/** tthol-headless 匯入端點共用的憑證檢查；通過回 null，否則回要直接送出的錯誤回應。 */
export function rejectIngest(request: Request): NextResponse | null {
  const token = process.env.GENBU_INGEST_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "掃描匯入服務尚未設定。" }, { status: 503 });
  }
  const authorization = request.headers.get("Authorization");
  const supplied = Buffer.from(authorization?.match(/^Bearer (\S+)$/)?.[1] ?? "");
  const expected = Buffer.from(token);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: "掃描匯入憑證無效。" }, { status: 401 });
  }
  return null;
}
