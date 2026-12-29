import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isCompoundPlayerLevel } from "@/lib/constants/compound";
import { formatMoney } from "@/lib/format/compound";
import {
  MaterialLink,
  MaterialList,
  equipmentSideMaterialKind,
  type MaterialEntry,
  type MaterialKind,
} from "@/components/compounds/material-link";
import { OutputCell } from "@/components/compounds/output-cell";
import { Pagination } from "@/components/common/pagination";
import {
  collectCompoundItemIds,
  groupCompoundsByGroupName,
  splitMaterialsForItem,
} from "@/lib/compound-grouping";
import type { CompoundUse } from "@/lib/queries/compound";
import { getItemIconMap } from "@/lib/queries/images";
import { ItemSubSection } from "@/components/items/item-section-group";

/** 有的道具是好幾百條配方的材料（巧手針線包），一次只渲染一頁。 */
export const COMPOUND_USES_PAGE_SIZE = 20;
const ANCHOR = "compound-uses";

/** 查不到名稱的編號不是道具，連過去只會是 404。 */
function materialKind(m: MaterialEntry): MaterialKind {
  return m.name === `#${m.id}` ? "unknown" : "real";
}

export function CompoundUsesSection({
  itemId,
  uses,
  page = 1,
}: {
  itemId: number;
  uses: CompoundUse[];
  page?: number;
}) {
  if (uses.length === 0) return null;

  const totalPages = Math.ceil(uses.length / COMPOUND_USES_PAGE_SIZE);
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  const pageUses = uses.slice(
    (current - 1) * COMPOUND_USES_PAGE_SIZE,
    current * COMPOUND_USES_PAGE_SIZE,
  );
  const groupBlocks = groupCompoundsByGroupName(pageUses);
  const iconMap = getItemIconMap(collectCompoundItemIds(pageUses));

  return (
    // 換頁連結帶著這個錨點，換完停在區塊開頭而不是整頁最上面
    <div id={ANCHOR} className="scroll-mt-16">
      <ItemSubSection
        title="煉化材料"
        count={`${uses.length} 條配方`}
        highlight={groupCompoundsByGroupName(uses)
          .map(([g]) => g)
          .join("、")}
        // 直接開第 2 頁以後的網址時，看得到內容
        defaultOpen={current > 1}
        note="此道具在這些配方中作為材料被消耗。產出機率以單次嘗試計算；同一條配方所有可能產出（含未產出）的機率合計為 100%。裝備類煉化失敗會掉到「失敗回收」道具。"
      >
        <div className="space-y-4">
          {groupBlocks.map(([groupName, items]) => (
            <div key={groupName} className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{groupName}</Badge>
              </div>

              <div className="scroll-hint-x overflow-hidden rounded-lg border border-border/60">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[170px]">配方</TableHead>
                      <TableHead className="text-right w-[48px]">等級</TableHead>
                      <TableHead className="text-right w-[56px]">本物</TableHead>
                      <TableHead className="w-[210px]">其他材料</TableHead>
                      <TableHead className="text-right w-[72px]">金錢</TableHead>
                      <TableHead className="w-[170px]">產出</TableHead>
                      <TableHead className="w-[100px]">失敗回收</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((u) => {
                      const isEquipment = u.type === "ITEM_COMPOUND_EQUIPMENT";
                      const { ownAmount, main, others } = splitMaterialsForItem(u, itemId);
                      return (
                        <TableRow key={u.id}>
                          <TableCell className="text-sm align-top whitespace-normal break-words">
                            <div>{u.name ?? `#${u.id}`}</div>
                            {u.help && (
                              <div
                                className="line-clamp-2 text-xs text-muted-foreground"
                                title={u.help}
                              >
                                {u.help}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right align-top font-mono text-xs">
                            {isCompoundPlayerLevel(u.level) ? u.level : "—"}
                          </TableCell>
                          <TableCell className="text-right align-top font-mono text-xs">
                            ×{ownAmount ?? "?"}
                          </TableCell>
                          <TableCell className="text-xs align-top whitespace-normal break-words">
                            <div className="space-y-0.5">
                              {main && (
                                <MaterialLink
                                  m={main}
                                  kind={materialKind(main)}
                                  image={iconMap.get(main.id) ?? null}
                                  tag={<Badge variant="secondary">主材料</Badge>}
                                />
                              )}
                              {(others.length > 0 || !main) && (
                                <MaterialList
                                  materials={others}
                                  resolveKind={
                                    isEquipment ? equipmentSideMaterialKind : materialKind
                                  }
                                  iconMap={iconMap}
                                />
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right align-top font-mono text-xs">
                            {formatMoney(u.money)}
                          </TableCell>
                          <TableCell className="text-xs align-top whitespace-normal break-words">
                            <OutputCell outputs={u.outputs} iconMap={iconMap} />
                          </TableCell>
                          <TableCell className="text-xs align-top whitespace-normal break-words">
                            {u.failItem ? (
                              <MaterialList materials={[u.failItem]} iconMap={iconMap} />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          ))}
          {totalPages > 1 && (
            <Pagination
              page={current}
              totalPages={totalPages}
              basePath={`/items/${itemId}`}
              hash={ANCHOR}
            />
          )}
        </div>
      </ItemSubSection>
    </div>
  );
}
