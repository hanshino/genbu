import { NextResponse } from "next/server";
import { rejectIngest } from "@/lib/ingest-auth";
import { ingestScan, parseScanInput, type ScanInput } from "@/lib/queries/market-scans";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rejected = rejectIngest(request);
  if (rejected) return rejected;

  let input: ScanInput;
  try {
    input = parseScanInput(await request.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof SyntaxError ? "JSON 格式無效。" : (error as Error).message },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(ingestScan(input));
  } catch {
    return NextResponse.json({ error: "無法匯入掃描資料，請稍後再試。" }, { status: 500 });
  }
}
