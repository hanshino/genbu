import { mergeBonus, type CompoundUse } from "@/lib/queries/compound";
import { collectCompoundItemIds } from "@/lib/compound-grouping";
import type { ItemRollCounts } from "@/lib/types/item";
import { getItemIconMap } from "@/lib/queries/images";
import { ItemSubSection } from "@/components/items/item-section-group";
import {
  EnhancementsList,
  type BonusBucket,
  type EnhancementEntry,
} from "@/components/items/enhancements-list";

/**
 * 將配方按加成屬性分桶。魂珠、魂石的同一屬性會拆成好幾個級距，要先合併
 * 才是真正的加值範圍與成功率。沒有可識別 bonus 的歸到「其他」。
 * 桶內不在此排序：交給 client 端依使用者選的排序模式重排。
 */
function bucketByBonus(uses: CompoundUse[]): BonusBucket[] {
  const buckets = new Map<string, EnhancementEntry[]>();
  for (const use of uses) {
    const bonus = use.outputs[0] ? mergeBonus(use.outputs, use.outputs[0].rawType) : null;
    const key = bonus?.label ?? "其他";
    const list = buckets.get(key) ?? [];
    list.push({ use, bonus });
    buckets.set(key, list);
  }

  const result: BonusBucket[] = [];
  for (const [label, list] of buckets) {
    let minBonus = Infinity;
    let maxBonus = -Infinity;
    let minProb = Infinity;
    let maxProb = -Infinity;
    for (const { bonus } of list) {
      if (!bonus) continue;
      minBonus = Math.min(minBonus, bonus.min);
      maxBonus = Math.max(maxBonus, bonus.max);
      minProb = Math.min(minProb, bonus.prob);
      maxProb = Math.max(maxProb, bonus.prob);
    }
    result.push({
      label,
      entries: list,
      minBonus: Number.isFinite(minBonus) ? minBonus : 0,
      maxBonus: Number.isFinite(maxBonus) ? maxBonus : 0,
      minProb: Number.isFinite(minProb) ? minProb : 0,
      maxProb: Number.isFinite(maxProb) ? maxProb : 0,
    });
  }
  // 屬性順序：按最大加值倒序，最強的屬性先呈現
  result.sort((a, b) => b.maxBonus - a.maxBonus);
  return result;
}

export function EquipmentEnhancementsSection({
  uses,
  slots,
}: {
  uses: CompoundUse[];
  slots: ItemRollCounts["refineSlots"];
}) {
  if (uses.length === 0) return null;

  const buckets = bucketByBonus(uses);
  const iconMap = getItemIconMap(collectCompoundItemIds(uses));

  return (
    <ItemSubSection
      title="可用強化"
      count={`${buckets.length} 種屬性`}
      highlight={`煉化次數 ${slots.min === slots.max ? slots.max : `${slots.min}～${slots.max}`}`}
      note={`共 ${uses.length} 條配方，同部位的裝備都能用，成功一次用掉一次煉化次數${
        slots.min === 0 ? "；這件有機會開出 0 次，就不能煉化" : ""
      }。機率為單次嘗試成功的機率。標「會毀裝」的配方失敗時裝備會消失，除非放煉化防爆符。`}
    >
      <EnhancementsList buckets={buckets} iconMap={iconMap} />
    </ItemSubSection>
  );
}
