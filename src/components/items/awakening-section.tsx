import { ChevronDownIcon } from "lucide-react";
import { ItemSubSection } from "@/components/items/item-section-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { computeCumulative } from "@/lib/awakening-cost";
import type { AwakeningPath } from "@/lib/types/awakening";
import { cn } from "@/lib/utils";

const MILESTONE_STAGES = new Set([10, 15, 18, 20]);

function formatMoney(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(2)} 億`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)} 萬`;
  return n.toLocaleString();
}

function formatProb(p: number): string {
  return `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
}

function formatMaterials(map: Record<string, number>): string {
  return Object.entries(map)
    .map(([name, n]) => `${name}×${n}`)
    .join("、");
}

const RISK_BANDS = [
  { min: 0.5, tone: "", label: null },
  { min: 0.2, tone: "text-chart-4", label: "中風險" },
  { min: 0, tone: "text-primary", label: "高風險" },
] as const;

type RiskBand = (typeof RISK_BANDS)[number];

function getProbRisk(p: number): RiskBand {
  return RISK_BANDS.find((b) => p >= b.min) ?? RISK_BANDS[RISK_BANDS.length - 1];
}

export function AwakeningSection({ path }: { path: AwakeningPath }) {
  const cumulative = computeCumulative(path.stages);
  // 額外屬性到特定階才解鎖，欄位要取全部階的聯集。
  const bonusColumns = [
    ...new Map(path.stages.flatMap((s) => s.bonuses).map((b) => [b.bonusType, b])).values(),
  ];
  const maxStage = path.stages.at(-1)?.stage ?? 0;

  const lastRow = cumulative[cumulative.length - 1];
  const maxExpected =
    lastRow && Number.isFinite(lastRow.cumulativeExpected) ? lastRow.cumulativeExpected : 0;

  return (
    <ItemSubSection
      title="覺醒升階"
      count={`最高 +${maxStage}`}
      highlight={`覺醒類別 ${path.prefix}`}
      note={
        maxStage > 5
          ? `屬性欄是覺醒到該階時的總加成。累積金錢「期望」欄只算重試的手續費，沒有計入${maxStage > 17 ? "毀裝與退階" : "毀裝"}的損失。`
          : "屬性欄是覺醒到該階時的總加成。"
      }
    >

      <div className="rounded-lg border border-border/60 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[70px]">階段</TableHead>
              {bonusColumns.map((b) => (
                <TableHead key={b.bonusType} className="text-right">
                  {b.label}
                </TableHead>
              ))}
              <TableHead className="text-right">此階金錢</TableHead>
              <TableHead>此階符</TableHead>
              <TableHead className="text-right">成功率</TableHead>
              <TableHead className="text-right">累積金錢</TableHead>
              <TableHead>累積符</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cumulative.map((row) => {
              const bonusByType = new Map(row.bonuses.map((b) => [b.bonusType, b.value]));
              const isMilestone = MILESTONE_STAGES.has(row.stage);
              const risk = getProbRisk(row.stageProb);
              const expectedFinite = Number.isFinite(row.cumulativeExpected);
              const showBar = expectedFinite && maxExpected > 0;
              const expectedPct = showBar
                ? Math.min(100, (row.cumulativeExpected / maxExpected) * 100)
                : 0;

              return (
                <TableRow key={row.stage} className={cn(isMilestone && "font-medium")}>
                  <TableCell
                    className={cn(
                      "font-mono",
                      isMilestone && "border-l-2 border-l-primary/70",
                    )}
                  >
                    +{row.stage}
                  </TableCell>
                  {bonusColumns.map((b) => (
                    <TableCell key={b.bonusType} className="text-right font-mono">
                      {bonusByType.has(b.bonusType) ? `+${bonusByType.get(b.bonusType)}` : "—"}
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-mono text-xs">
                    {formatMoney(row.stageMoney)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.materialName}×{row.materialAmount}
                  </TableCell>
                  <TableCell className={cn("text-right font-mono text-xs", risk.tone)}>
                    {formatProb(row.stageProb)}
                    {risk.label && <span className="sr-only">（{risk.label}）</span>}
                  </TableCell>
                  <TableCell className="relative text-right font-mono text-xs">
                    <div>{formatMoney(row.cumulativeBest)}</div>
                    <div className="text-muted-foreground">
                      {expectedFinite
                        ? `期望 ≈ ${formatMoney(row.cumulativeExpected)}`
                        : "期望 —"}
                    </div>
                    {showBar && (
                      <div
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary/40"
                        style={{ width: `${expectedPct}%` }}
                        aria-hidden
                      />
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {formatMaterials(row.cumulativeMaterials)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <details className="group rounded-lg border border-border/60 bg-card px-4 py-3 text-sm">
        <summary className="flex cursor-pointer list-none select-none items-center justify-between gap-2 font-medium transition-colors hover:text-foreground/80 [&::-webkit-details-marker]:hidden">
          <span>覺醒機制速查</span>
          <ChevronDownIcon
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            <strong>+1~+5：</strong>失敗不毀裝。
          </li>
          {maxStage > 5 && (
            <li>
              <strong>+6~+10：</strong>失敗會<strong>毀掉裝備</strong>；用覺醒防護令則改為退一階。
            </li>
          )}
          {maxStage > 10 && (
            <li>
              <strong>+11~+17：</strong>失敗不毀裝，也不退階。
            </li>
          )}
          {maxStage > 17 && (
            <li>
              <strong>+18~+20：</strong>失敗退一階（例：+17 衝 +18 失敗會降到 +16）；用退階防護令可避免，三階各需
              140、170、200 張。
            </li>
          )}
          <li>
            <strong>幸運值：</strong>突破失敗會累積幸運值，提升下次成功率，成功後重置。
          </li>
          <li>
            <strong>覺醒符煉化：</strong>七星以上覺醒符可由 3 張次階符煉化；超越覺醒符可由 3
            張突破覺醒符煉化。
          </li>
        </ul>
      </details>
    </ItemSubSection>
  );
}
