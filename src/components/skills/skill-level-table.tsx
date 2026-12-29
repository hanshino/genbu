import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { skillStats } from "@/lib/format/skill-stats";
import type { SkillLearnLevel } from "@/lib/queries/magic-learn";
import type { Magic } from "@/lib/types/magic";
import { ItemIcon } from "@/components/common/item-icon";
import { pickMagicIcon, type EntityImage } from "@/lib/queries/images";

interface SkillLevelTableProps {
  rows: Magic[];
  levelIcons?: Map<number, EntityImage>;
  /** 逐級學習條件；沒有就不列那兩欄。 */
  learn?: readonly SkillLearnLevel[];
}

export function SkillLevelTable({ rows, levelIcons, learn = [] }: SkillLevelTableProps) {
  if (rows.length === 0) return null;

  // 只有各等級圖示不同時才多開一欄，否則每列都同一張圖沒意義。
  const iconOf = (level: number) => pickMagicIcon(levelIcons, level);
  const showIcons = new Set(rows.map((r) => iconOf(r.level)?.url)).size > 1;

  // 只留至少一個等級有值的欄位；欄位順序以項目最齊的等級為準。
  const levels = rows.map((r) => ({
    level: r.level,
    stats: new Map(skillStats(r).map((s) => [s.key, s])),
  }));
  const fields = new Map(
    [...levels]
      .sort((a, b) => b.stats.size - a.stats.size)
      .flatMap((l) => [...l.stats.values()])
      .map((s) => [s.key, s.unit ? `${s.label} (${s.unit})` : s.label]),
  );

  const learnOf = new Map(learn.map((l) => [l.level, l]));
  const hasSpecial = learn.some((l) => l.exp === null);

  return (
    <div className="overflow-hidden rounded-lg border border-border/60">
      <div className="border-b border-border/60 bg-card px-4 py-2 text-sm font-medium">
        全等級成長對照
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={showIcons ? "w-[88px]" : "w-[60px]"}>Lv</TableHead>
              {learn.length > 0 && (
                <>
                  <TableHead className="text-right font-mono text-xs">角色等級</TableHead>
                  <TableHead className="text-right font-mono text-xs">學習經驗</TableHead>
                </>
              )}
              {[...fields].map(([key, label]) => (
                <TableHead key={key} className="text-right font-mono text-xs">
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {levels.map((r) => (
              <TableRow key={r.level}>
                <TableCell className="font-mono">
                  {showIcons ? (
                    <span className="inline-flex items-center gap-2">
                      <ItemIcon image={iconOf(r.level)} alt="" className="size-6" />
                      {r.level}
                    </span>
                  ) : (
                    r.level
                  )}
                </TableCell>
                {learn.length > 0 && <LearnCells learn={learnOf.get(r.level)} />}
                {[...fields.keys()].map((key) => (
                  <TableCell key={key} className="text-right font-mono tabular-nums">
                    {r.stats.get(key)?.text ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {hasSpecial && (
        <p className="border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
          學習經驗標「特殊」的等級，技能視窗學不到，要靠任務、NPC 或秘笈。
        </p>
      )}
    </div>
  );
}

function LearnCells({ learn }: { learn: SkillLearnLevel | undefined }) {
  const none = <span className="text-muted-foreground">—</span>;
  return (
    <>
      <TableCell className="text-right font-mono tabular-nums">{learn?.charLevel ?? none}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">
        {!learn ? none : learn.exp === null ? "特殊" : learn.exp.toLocaleString()}
      </TableCell>
    </>
  );
}
