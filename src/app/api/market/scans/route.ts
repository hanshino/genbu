import { NextResponse, after } from "next/server";
import { rejectIngest } from "@/lib/ingest-auth";
import { notifyPriceAlerts } from "@/lib/line/notify";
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
    const result = ingestScan(input);
    // 回應之後才比對與推播：LINE 慢或失敗都不影響掃描入庫。
    if (!result.duplicate) {
      const { scanId, server, started } = input;
      after(() =>
        notifyPriceAlerts({ scanId, server, started }).catch((error) =>
          console.error("price alert notify failed", error),
        ),
      );
    }
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "無法匯入掃描資料，請稍後再試。" }, { status: 500 });
  }
}
