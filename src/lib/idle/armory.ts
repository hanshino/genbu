// 背包、煉化與兌換武器：純函式，伺服器（驗證與寫入）與瀏覽器（顯示）共用，不碰 DB。
import {
  AWAKEN_PROB_TOTAL,
  AWAKEN_SAFE_UNTIL,
  IDLE_KEPT_ITEM_MARK,
  IDLE_RESTOCK_MAX,
  IDLE_STARTER_GEAR,
  IDLE_WEAPON_LADDERS,
  type IdleGearLine,
  type IdleGearSlot,
  type IdleWeaponType,
} from "@/configs/idle";
import type { IdleAwakenStep, IdleData, IdleGearInfo, IdleState, IdleWeaponInfo } from "./types";

export interface BagEntry {
  itemId: number;
  count: number;
  name: string;
  /** 單件煉化值（items.value）。 */
  value: number;
  iconUrl: string | null;
  /** 不能煉化、先收著的道具（魂石、自動喝的回血藥）。 */
  kept: boolean;
  /** 自動喝的回血藥：一瓶回多少體力；不是藥為 null。 */
  potion: number | null;
}

/** 不能煉化、留在背包的道具（IDLE_KEPT_ITEM_MARK）。 */
export function isKeptItem(name: string): boolean {
  return name.includes(IDLE_KEPT_ITEM_MARK);
}

/**
 * 背包內容：回血藥排最前面（要看還剩幾瓶），其餘依單件煉化值由高到低（稀有的在前），同值依 id。
 * 資料裡查不到的道具照樣列出，煉化值當 0。
 */
export function bagEntries(state: Pick<IdleState, "bag">, data: Pick<IdleData, "items" | "potions">): BagEntry[] {
  return Object.entries(state.bag ?? {})
    .filter(([, count]) => count > 0)
    .map(([key, count]) => {
      const itemId = Number(key);
      const info = data.items[itemId];
      const name = info?.name || `道具 ${itemId}`;
      const potion = data.potions?.[itemId] ?? null;
      return {
        itemId,
        count,
        name,
        value: info?.value ?? 0,
        iconUrl: info?.iconUrl ?? null,
        kept: potion != null || isKeptItem(name),
        potion,
      };
    })
    .sort((a, b) => Number(b.potion != null) - Number(a.potion != null) || b.value - a.value || a.itemId - b.itemId);
}

/** 背包裡的回血藥共幾瓶。 */
export function potionCount(state: Pick<IdleState, "bag">, data: Pick<IdleData, "potions">): number {
  let n = 0;
  for (const id of Object.keys(data.potions ?? {})) n += Math.max(0, state.bag?.[id] ?? 0);
  return n;
}

/** 藥鋪補貨設定：itemId 要是藥鋪有賣的藥，keep 是 0..IDLE_RESTOCK_MAX 的整數（0 = 不買）。 */
export function setRestock(
  data: Pick<IdleData, "shopPotions">,
  itemId: unknown,
  keep: unknown,
): Pick<IdleState, "restock"> | string {
  if (typeof itemId !== "number" || !data.shopPotions?.some((p) => p.itemId === itemId)) return "藥鋪沒有賣這種藥。";
  if (typeof keep !== "number" || !Number.isSafeInteger(keep) || keep < 0 || keep > IDLE_RESTOCK_MAX) {
    return `保持的瓶數要在 0 到 ${IDLE_RESTOCK_MAX} 之間。`;
  }
  return { restock: { itemId, keep } };
}

/** 背包全部煉化可以得到的煉化值（先收著的道具不算）。 */
export function bagValue(entries: readonly BagEntry[]): number {
  return entries.reduce((sum, e) => (e.kept ? sum : sum + e.value * e.count), 0);
}

/**
 * 煉化：itemId 為 null = 整個背包（跳過先收著的道具），否則只煉那一格（整格）。
 * 回傳要寫進存檔的欄位與得到的煉化值；沒有可以煉化的東西回傳錯誤訊息。
 */
export function refineItems(
  state: Pick<IdleState, "bag" | "refine">,
  data: Pick<IdleData, "items" | "potions">,
  itemId: number | null,
): { changes: Pick<IdleState, "bag" | "refine">; gained: number } | string {
  const entries = bagEntries(state, data);
  const kept = itemId == null ? undefined : entries.find((e) => e.itemId === itemId && e.kept);
  if (kept) return kept.potion != null ? `${kept.name}留著自動喝，不能煉化。` : "魂石不能煉化，先收著。";
  const picked = entries.filter((e) => !e.kept && (itemId == null || e.itemId === itemId));
  if (picked.length === 0) {
    if (itemId != null) return "背包裡沒有這個道具。";
    return entries.length === 0 ? "背包是空的。" : "背包裡沒有可以煉化的道具。";
  }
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

// ---------------------------------------------------------------------------
// 覺醒
// ---------------------------------------------------------------------------

/** 這把武器目前的覺醒等級（沒覺醒過 = 0）。 */
export function awakenLevel(state: Pick<IdleState, "awaken">, weaponId: number): number {
  const level = state.awaken?.[String(weaponId)] ?? 0;
  return Number.isSafeInteger(level) && level > 0 ? level : 0;
}

/** 下一級的覺醒資料；不能覺醒或已經到頂回傳 null。 */
export function nextAwakenStep(weapon: Pick<IdleWeaponInfo, "awaken">, level: number): IdleAwakenStep | null {
  return weapon.awaken?.[level] ?? null;
}

/** 覺醒失敗後的等級：升到 AWAKEN_SAFE_UNTIL 以內保留，之後退一階。 */
export function levelAfterFailure(level: number): number {
  return level + 1 <= AWAKEN_SAFE_UNTIL ? level : Math.max(0, level - 1);
}

export interface AwakenResult {
  changes: Pick<IdleState, "awaken" | "refine">;
  weapon: IdleWeaponInfo;
  step: IdleAwakenStep;
  success: boolean;
  from: number;
  to: number;
}

/**
 * 覺醒身上的武器一級。roll 是 [0, AWAKEN_PROB_TOTAL) 的亂數（伺服器擲），小於成功率就成功。
 * 不論成敗都扣費用；失敗照 levelAfterFailure。不能覺醒、已到頂、煉化值不夠回傳錯誤訊息。
 */
export function awakenWeapon(
  state: Pick<IdleState, "weaponItemId" | "awaken" | "refine">,
  data: Pick<IdleData, "armory" | "weapon">,
  weaponId: number,
  roll: number,
): AwakenResult | string {
  const weapon = data.armory.find((w) => w.id === weaponId);
  if (!weapon || weaponId !== wornWeaponId(state, data)) return "只能覺醒身上的兵器。";
  if (!weapon.awaken) return "只有精工兵器能覺醒。";
  const from = awakenLevel(state, weaponId);
  const step = nextAwakenStep(weapon, from);
  if (!step) return `${weapon.name}已經覺醒到頂了。`;
  const refine = state.refine ?? 0;
  if (refine < step.fee) return `煉化值不夠，還差 ${step.fee - refine}。`;
  if (!Number.isSafeInteger(roll) || roll < 0 || roll >= AWAKEN_PROB_TOTAL) throw new RangeError("roll 超出範圍");
  const success = roll < step.success;
  const to = success ? from + 1 : levelAfterFailure(from);
  const awaken = { ...state.awaken };
  if (to > 0) awaken[String(weaponId)] = to;
  else delete awaken[String(weaponId)];
  return { changes: { awaken, refine: refine - step.fee }, weapon, step, success, from, to };
}

// ---------------------------------------------------------------------------
// 防具：照商店防具線用煉化值兌換，一件一件往上換（和武器一樣，只是沒有預設的那件）
// ---------------------------------------------------------------------------

/** blocked = 拿雙手武器時的盾；其餘同武器。 */
export type GearStatus = "worn" | "owned" | "locked" | "needs-prev" | "buyable" | "short" | "blocked";

type GearState = Pick<IdleState, "gear" | "armors" | "level" | "refine">;
type GearData = Pick<IdleData, "gear" | "twoHanded">;

/** 身上實際穿的防具：存檔還沒換過任何防具（沒有 gear 欄位）時是新手裝。 */
export function effectiveGear(state: Pick<IdleState, "gear">): Partial<Record<IdleGearSlot, number>> {
  return state.gear ?? IDLE_STARTER_GEAR;
}

const STARTER_IDS: readonly number[] = Object.values(IDLE_STARTER_GEAR);

/** 擁有的防具：兌換過的加上人人都有的新手裝。 */
export function ownedArmors(state: Pick<IdleState, "armors">): number[] {
  const bought = state.armors ?? [];
  return [...STARTER_IDS.filter((id) => !bought.includes(id)), ...bought];
}

/** 同一條線（IDLE_GEAR_LINES）裡依順序排列的防具。 */
export function gearLine(data: Pick<IdleData, "gear">, line: IdleGearLine): IdleGearInfo[] {
  return (data.gear ?? []).filter((g) => g.line === line);
}

/** 線上的前一件（第一件沒有）。 */
export function previousGear(item: IdleGearInfo, data: Pick<IdleData, "gear">): IdleGearInfo | null {
  const line = gearLine(data, item.line);
  const i = line.findIndex((g) => g.id === item.id);
  return i > 0 ? line[i - 1] : null;
}

/** 某個部位目前穿的（資料裡查得到的）防具；沒穿為 null。拿雙手武器時盾照樣回傳，只是不計入面板。 */
export function wornGearAt(state: Pick<IdleState, "gear">, data: Pick<IdleData, "gear">, slot: IdleGearSlot): IdleGearInfo | null {
  const id = effectiveGear(state)[slot];
  return id == null ? null : ((data.gear ?? []).find((g) => g.id === id && g.slot === slot) ?? null);
}

export function gearStatus(item: IdleGearInfo, state: GearState, data: GearData): GearStatus {
  if (item.slot === "left" && data.twoHanded) return "blocked";
  if (effectiveGear(state)[item.slot] === item.id) return "worn";
  const owned = ownedArmors(state);
  if (owned.includes(item.id)) return "owned";
  if (item.level > state.level) return "locked";
  const prev = previousGear(item, data);
  if (prev && !owned.includes(prev.id)) return "needs-prev";
  return (state.refine ?? 0) >= item.value ? "buyable" : "short";
}

/** 兌換或換上一件防具：沒擁有就扣煉化值兌換，然後穿到它的部位（換下來的留著，之後可以再換回去）。 */
export function takeGear(
  state: GearState,
  data: GearData,
  itemId: number,
): { changes: Pick<IdleState, "gear" | "armors" | "refine">; bought: boolean; item: IdleGearInfo } | string {
  const item = (data.gear ?? []).find((g) => g.id === itemId);
  if (!item) return "這件防具不能兌換。";
  const armors = state.armors ?? [];
  const refine = state.refine ?? 0;
  // 第一次換防具時把預設的新手裝寫進存檔，其他部位才不會脫掉。
  const gear = { ...effectiveGear(state), [item.slot]: item.id };
  switch (gearStatus(item, state, data)) {
    case "blocked":
      return "拳套用雙手，不能裝盾。";
    case "worn":
      return `已經穿著${item.name}了。`;
    case "locked":
      return `需要 Lv${item.level} 才能穿${item.name}。`;
    case "needs-prev":
      return `要先兌換${previousGear(item, data)?.name ?? "前一件"}。`;
    case "short":
      return `煉化值不夠，還差 ${item.value - refine}。`;
    case "owned":
      return { changes: { gear, armors, refine }, bought: false, item };
    case "buyable":
      return { changes: { gear, armors: [...armors, item.id], refine: refine - item.value }, bought: true, item };
  }
}
