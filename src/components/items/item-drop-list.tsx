import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SpawnMapsCell } from "@/components/monsters/spawn-maps-cell";
import { EntityPortrait } from "@/components/common/entity-portrait";
import { TrackedLink } from "@/components/common/tracked-link";
import { ItemSubSection } from "@/components/items/item-section-group";
import { CappedList } from "@/components/common/capped-list";
import { formatPercent } from "@/lib/utils";
import type { MonsterDropSource } from "@/lib/types/monster";
import type { MonsterStageSpawn } from "@/lib/types/monster-spawn";
import type { EntityImage } from "@/lib/queries/images";

export function ItemDropList({
  sources,
  spawnsByMonster,
  portraitMap,
}: {
  sources: MonsterDropSource[];
  spawnsByMonster: Map<number, MonsterStageSpawn[]>;
  portraitMap: Map<number, EntityImage>;
}) {
  if (sources.length === 0) return null;
  // 查詢已依機率由高到低排序
  const top = sources[0];

  return (
    <ItemSubSection
      title="怪物掉落"
      count={`${sources.length} 隻`}
      highlight={`最高 ${formatPercent(top.rate, top.totalWeight)}（${top.name}）`}
      note="機率由遊戲資料的掉落權重換算，為每次擊殺掉到這件的機會。點怪物名稱可看牠的完整掉落表，點地圖名稱可看出沒位置。"
    >
      <CappedList
        total={sources.length}
        unit="隻"
        searchNames={sources.length > 30 ? sources.map((m) => m.name) : undefined}
        searchPlaceholder="搜尋怪物名稱"
      >
      <div className="overflow-hidden rounded-lg border border-border/60">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[90px]">編號</TableHead>
              <TableHead>怪物</TableHead>
              <TableHead className="w-[80px] text-right">等級</TableHead>
              <TableHead className="w-[120px] text-right">掉落機率</TableHead>
              <TableHead>出沒地圖</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody data-cap-items>
            {sources.map((m) => (
              <TableRow key={m.id} data-search={m.name}>
                <TableCell className="font-mono text-xs text-muted-foreground">{m.id}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <EntityPortrait
                      image={portraitMap.get(m.id) ?? null}
                      alt={m.name}
                      size="sm"
                    />
                    <TrackedLink
                      href={`/monsters/${m.id}`}
                      event="item_source_click"
                      eventProps={{ kind: "monster", target_id: m.id }}
                      className="font-medium hover:underline"
                    >
                      {m.name}
                    </TrackedLink>
                  </div>
                </TableCell>
                <TableCell className="text-right">{m.level}</TableCell>
                <TableCell className="text-right font-mono">
                  {formatPercent(m.rate, m.totalWeight)}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  <SpawnMapsCell spawns={spawnsByMonster.get(m.id)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      </CappedList>
    </ItemSubSection>
  );
}
