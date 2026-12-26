import type { CompoundMaterial, CompoundUse } from "@/lib/queries/compound";

/**
 * 以某個道具的視角拆一條配方的材料：它用掉幾個、主材料是誰、其他副材料有哪些。
 * main 只在主材料是「別的道具」時有值；同一個副材料分好幾格的合併成一筆。
 */
export function splitMaterialsForItem(use: CompoundUse, itemId: number) {
  // 裝備配方的副材料是槽位代碼，數字就算撞到 itemId 也不是這個道具
  const isEquipment = use.type === "ITEM_COMPOUND_EQUIPMENT";
  const core = use.coreMaterial?.id === itemId ? use.coreMaterial : null;
  const own = core ? [core] : [];
  const others = new Map<number, CompoundMaterial>();
  for (const side of use.sideMaterials) {
    if (!isEquipment && side.id === itemId) {
      own.push(side);
      continue;
    }
    const prev = others.get(side.id);
    others.set(side.id, prev ? { ...side, amount: sumAmounts([prev, side]) } : side);
  }
  return {
    ownAmount: sumAmounts(own),
    main: core ? null : use.coreMaterial,
    others: [...others.values()],
  };
}

/** 任一筆數量未知，合計就是未知。 */
function sumAmounts(materials: CompoundMaterial[]): number | null {
  let total = 0;
  for (const m of materials) {
    if (m.amount == null) return null;
    total += m.amount;
  }
  return total;
}

/**
 * 將配方按 groupName 分組；沒有 group 的歸到「未分類」並擺在最後。
 * Map iteration 採插入順序，所以保留 uses 中 group 首次出現的順序。
 */
export function groupCompoundsByGroupName(
  uses: CompoundUse[],
): Array<[name: string, items: CompoundUse[]]> {
  const grouped = new Map<string, CompoundUse[]>();
  const orphan: CompoundUse[] = [];
  for (const u of uses) {
    if (u.groupName) {
      const list = grouped.get(u.groupName) ?? [];
      list.push(u);
      grouped.set(u.groupName, list);
    } else {
      orphan.push(u);
    }
  }
  const blocks: Array<[string, CompoundUse[]]> = [...grouped.entries()];
  if (orphan.length > 0) blocks.push(["未分類", orphan]);
  return blocks;
}

/**
 * 蒐集一組配方中所有可能對應到圖示的 item id（主材料、副材料、產出、失敗回收）。
 * 不特別排除 placeholder（slot-kind/self）—多查詢的 id 反正查無圖，交給 UI 層依 kind 決定要不要顯示。
 * 用於一次批次呼叫 `getItemIconMap` 取得 iconMap。
 */
export function collectCompoundItemIds(uses: CompoundUse[]): number[] {
  const ids = new Set<number>();
  for (const u of uses) {
    if (u.coreMaterial) ids.add(u.coreMaterial.id);
    for (const s of u.sideMaterials) ids.add(s.id);
    for (const o of u.outputs) {
      if (o.itemId != null) ids.add(o.itemId);
    }
    if (u.failItem) ids.add(u.failItem.id);
  }
  return [...ids];
}
