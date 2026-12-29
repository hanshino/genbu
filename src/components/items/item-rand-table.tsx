import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ItemRand, ItemRollCounts } from "@/lib/types/item";
import { itemAttributeNames } from "@/lib/constants/i18n";

export function ItemRandTable({
  rands,
  lines,
}: {
  rands: ItemRand[];
  /** 一件會抽幾條。 */
  lines: ItemRollCounts["randomLines"];
}) {
  const real = rands.filter((r) => r.token !== "0");
  if (real.length === 0 || lines?.max === 0) return null;

  const totalRate = rands.reduce((sum, r) => sum + r.rate, 0);
  const noneRate = rands.filter((r) => r.token === "0").reduce((sum, r) => sum + r.rate, 0);
  const nonePercent = totalRate > 0 ? (noneRate / totalRate) * 100 : 0;

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-medium">隨機屬性</h2>
        {lines && (
          <span className="text-xs text-muted-foreground">
            每件抽 {lines.min === lines.max ? lines.max : `${lines.min}～${lines.max}`} 條
            {nonePercent > 0 && `，每條有 ${nonePercent.toFixed(1)}% 機率落空`}
          </span>
        )}
      </div>
      <div className="rounded-lg border border-border/60 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>屬性</TableHead>
              <TableHead className="w-[90px] text-right">最小</TableHead>
              <TableHead className="w-[90px] text-right">最大</TableHead>
              <TableHead className="w-[90px] text-right">機率</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {real.map((row, idx) => {
              const label = itemAttributeNames[row.attribute] ?? row.attribute;
              const probability = totalRate > 0 ? (row.rate / totalRate) * 100 : 0;
              return (
                <TableRow key={`${row.attribute}-${idx}`}>
                  <TableCell>{label}</TableCell>
                  <TableCell className="text-right font-mono">{row.min}</TableCell>
                  <TableCell className="text-right font-mono">{row.max}</TableCell>
                  <TableCell className="text-right font-mono">{probability.toFixed(1)}%</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
