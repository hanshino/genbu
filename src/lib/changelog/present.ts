// 頁面用純取值：把 ai 層缺席時的預設（detail）集中於此，元件不必各自判斷。
import { gameTextPlain } from "@/lib/format/game-text";
import { PROFILES } from "./config";
import type { ChangelogEntry, RowRef, TableDiff } from "./types";

// 只有這幾張表的名稱代表「一件東西」；對話選項之類的文字可能剛好含「保留」，不能這樣濾。
const PLACEHOLDER_TABLES = new Set(["items", "missions", "npc", "monsters"]);
const PLACEHOLDER_NAME = /測試|保留|預留|敬請期待|^\d+$/;

/** 新增清單拿掉測試、保留用的空殼，hidden 是拿掉的筆數。 */
export function visibleAdded(td: TableDiff): { rows: RowRef[]; hidden: number; truncated: number } {
  const all = td.added ?? [];
  const truncated = td.addedTruncated ?? 0;
  if (!PLACEHOLDER_TABLES.has(td.table)) return { rows: all, hidden: 0, truncated };
  const rows = all.filter((r) => !PLACEHOLDER_NAME.test(r.name?.trim() ?? ""));
  // 列得出來的全是空殼時，沒列到的也是同一批灌進來的，整批算佔位。
  if (all.length > 0 && rows.length === 0) return { rows, hidden: all.length + truncated, truncated: 0 };
  return { rows, hidden: all.length - rows.length, truncated };
}

/**
 * 版本標頭的計數：只算玩家看得到的東西（有名稱、逐筆攤開的表），
 * 不算整表重建、編號重排這類建置雜訊，也不算佔位資料。
 */
export function visibleSummary(entry: ChangelogEntry): ChangelogEntry["summary"] {
  const sum = { added: 0, changed: 0, removed: 0 };
  for (const t of entry.tables) {
    if (t.tier !== "rich" || t.rebuilt || !PROFILES[t.table]?.displayName) continue;
    if (getTableMode(entry, t.table) === "summary") continue;
    sum.added += t.counts.added - visibleAdded(t).hidden;
    sum.changed += t.counts.changed;
    sum.removed += t.counts.removed;
  }
  return sum;
}

/** 遊戲文字攤成一行純文字：去掉色碼與字面 \n，截斷時切到一半的標記也拿掉。 */
export function changelogText(raw: string): string {
  return gameTextPlain(raw)
    .replace(/<\/?[A-Za-z][^<>]*$/, "…")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

export function getHighlights(entry: ChangelogEntry): string[] {
  return entry.ai?.highlights ?? [];
}

export function getTableMode(entry: ChangelogEntry, table: string): "detail" | "summary" {
  return entry.ai?.tables[table]?.mode ?? "detail";
}

export function getTableNote(entry: ChangelogEntry, table: string): string | undefined {
  return entry.ai?.tables[table]?.note;
}
