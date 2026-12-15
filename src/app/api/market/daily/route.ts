import { NextResponse } from "next/server";
import { rejectIngest } from "@/lib/ingest-auth";
import { importDaily, parseDailyInput, type DailyInput } from "@/lib/queries/market-daily";

export const runtime = "nodejs";

/** 補一天的市集每日彙總，給 scripts/market-daily-backfill.py 用；已有資料的日子不覆寫。 */
export async function POST(request: Request) {
  const rejected = rejectIngest(request);
  if (rejected) return rejected;

  let input: DailyInput;
  try {
    input = parseDailyInput(await request.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof SyntaxError ? "JSON 格式無效。" : (error as Error).message },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(importDaily(input));
  } catch {
    return NextResponse.json({ error: "無法匯入每日彙總，請稍後再試。" }, { status: 500 });
  }
}
