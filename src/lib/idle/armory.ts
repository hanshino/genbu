// 背包、煉化與兌換武器：純函式，伺服器（驗證與寫入）與瀏覽器（顯示）共用，不碰 DB。
import { IDLE_WEAPON_LADDERS, type IdleWeaponType } from "@/configs/idle";
import type { IdleData, IdleState, IdleWeaponInfo } from "./types";

export interface BagEntry {
  itemId: number;
  count: number;
  name: string;
  /** 單件煉化值（items.value）。 */
  value: number;
  iconUrl: string | null;
}

/** 背包內容，依單件煉化值由高到低（稀有的在前），同值依 id。資料裡查不到的道具照樣列出，煉化值當 0。 */
export function bagEntries(state: Pick<IdleState, "bag">, data: Pick<IdleData, "items">): BagEntry[] {
  return Object.entries(state.bag ?? {})
    .filter(([, count]) => count > 0)
    .map(([key, count]) => {
      const itemId = Number(key);
      const info = data.items[itemId];
      return { itemId, count, name: info?.name || `道具 ${itemId}`, value: info?.value ?? 0, iconUrl: info?.iconUrl ?? null };
    })
    .sort((a, b) => b.value - a.value || a.itemId - b.itemId);
}

/** 背包全部煉化可以得到的煉化值。 */
export function bagValue(entries: readonly BagEntry[]): number {
  return entries.reduce((sum, e) => sum + e.value * e.count, 0);
}

/**
 * 煉化：itemId 為 null = 整個背包，否則只煉那一格（整格）。
 * 回傳要寫進存檔的欄位與得到的煉化值；背包沒有東西回傳錯誤訊息。
 */
export function refineItems(
  state: Pick<IdleState, "bag" | "refine">,
  data: Pick<IdleData, "items">,
  itemId: number | null,
): { changes: Pick<IdleState, "bag" | "refine">; gained: number } | string {
  const entries = bagEntries(state, data);
  const picked = itemId == null ? entries : entries.filter((e) => e.itemId === itemId);
  if (picked.length === 0) return itemId == null ? "背包是空的。" : "背包裡沒有這個道具。";
  const gained = bagValue(picked);
  const bag = { ...state.bag };
  for (const e of picked) delete bag[String(e.itemId)];
  return { changes: { bag, refine: (state.refine ?? 0) + gained }, gained };
}

/** locked = 等級不足；needs-prev = 還沒擁有武器線上的前一把（要一把一把往下換）。 */
export type WeaponStatus = "worn" | "owned" | "locked" | "needs-prev" | "buyable" | "short";

/** 目前身上的武器 id：存檔沒指定就是武器線的預設武器。 */
export function wornWeaponId(state: Pick<IdleState, "weaponItemId">, data: Pick<IdleData, "armory" | "weapon">): number | null {
  return state.weaponItemId ?? data.weapon?.id ?? data.armory.find((w) => w.free)?.id ?? null;
}

function isOwned(weapon: IdleWeaponInfo, state: Pick<IdleState, "weapons">): boolean {
  return weapon.free || (state.weapons ?? []).includes(weapon.id);
}

/** 武器線上的前一把（第一把沒有）。 */
export function previousWeapon(weapon: IdleWeaponInfo, data: Pick<IdleData, "armory">): IdleWeaponInfo | null {
  const i = data.armory.findIndex((w) => w.id === weapon.id);
  return i > 0 ? data.armory[i - 1] : null;
}

export function weaponStatus(
  weapon: IdleWeaponInfo,
  state: Pick<IdleState, "weaponItemId" | "weapons" | "level" | "refine">,
  data: Pick<IdleData, "armory" | "weapon">,
): WeaponStatus {
  if (weapon.id === wornWeaponId(state, data)) return "worn";
  if (isOwned(weapon, state)) return "owned";
  if (weapon.level > state.level) return "locked";
  const prev = previousWeapon(weapon, data);
  if (prev && !isOwned(prev, state)) return "needs-prev";
  return (state.refine ?? 0) >= weapon.value ? "buyable" : "short";
}

/**
 * 兌換或裝備武器線上的一把：沒擁有就扣煉化值兌換，然後換上。
 * 等級不足、煉化值不夠、不在目前武器類型的武器線上都回傳錯誤訊息。
 */
export function takeWeapon(
  state: Pick<IdleState, "weaponItemId" | "weapons" | "level" | "refine">,
  data: Pick<IdleData, "armory" | "weapon">,
  weaponId: number,
): { changes: Pick<IdleState, "weaponItemId" | "weapons" | "refine">; bought: boolean; weapon: IdleWeaponInfo } | string {
  const weapon = data.armory.find((w) => w.id === weaponId);
  if (!weapon) return "目前的武器流派不能用這把武器。";
  const status = weaponStatus(weapon, state, data);
  const weapons = state.weapons ?? [];
  const refine = state.refine ?? 0;
  switch (status) {
    case "worn":
      return "已經裝備這把武器了。";
    case "locked":
      return `需要 Lv${weapon.level} 才能使用${weapon.name}。`;
    case "needs-prev":
      return `要先兌換${previousWeapon(weapon, data)?.name ?? "前一把武器"}。`;
    case "short":
      return `煉化值不夠，還差 ${weapon.value - refine}。`;
    case "owned":
      return { changes: { weaponItemId: weapon.id, weapons, refine }, bought: false, weapon };
    case "buyable":
      return {
        changes: { weaponItemId: weapon.id, weapons: [...weapons, weapon.id], refine: refine - weapon.value },
        bought: true,
        weapon,
      };
  }
}

/**
 * 換武器流派或轉職時要拿哪把：這個類型兌換過的武器中，武器線上排最後（最好）的那把；沒有就用流派的預設武器。
 * 兌換時已經檢查過等級，等級只會上升，所以不用再檢查。
 */
export function bestOwnedWeapon(weapons: readonly number[] | undefined, type: IdleWeaponType, defaultId: number): number {
  const ladder = IDLE_WEAPON_LADDERS[type];
  for (let i = ladder.length - 1; i >= 0; i--) if (weapons?.includes(ladder[i])) return ladder[i];
  return defaultId;
}
