import { getDb } from "@/lib/db";
import { DB_SPECS } from "@/lib/queries/search";
import type { SearchType } from "@/lib/search-types";

const MAX_SUGGESTIONS = 5;
// 差一個字就對到這麼多名稱，代表剩下的字太常見（「珠寶箱」對到所有寶箱），猜了也不準。
const MAX_TYPO_CANDIDATES = 30;

// 名稱清單約兩萬筆，逐一比對約 2ms，不需要索引。換資料庫會重啟服務，不用處理過期。
const nameCache = new Map<SearchType, string[]>();

function namesOf(type: SearchType): string[] {
  let names = nameCache.get(type);
  if (!names) {
    const spec = DB_SPECS.find((s) => s.type === type);
    names = spec
      ? (getDb().prepare(`SELECT DISTINCT kname FROM (${spec.base})`).pluck().all() as string[])
      : [];
    nameCache.set(type, names);
  }
  return names;
}

/** q 的每個字都照順序出現在 name 裡（中技橙 → 中技巧橙魂石）。 */
function isAbbreviation(q: string, name: string): boolean {
  let i = 0;
  for (let j = 0; j < name.length && i < q.length; j++) if (name[j] === q[i]) i++;
  return i === q.length;
}

/** name 裡有一段跟 q 一樣長、剛好差一個字（小跟骨 → 小根骨綠魂石）。 */
function hasOneWrongChar(q: string, name: string): boolean {
  for (let start = 0; start + q.length <= name.length; start++) {
    let wrong = 0;
    for (let i = 0; i < q.length && wrong < 2; i++) if (name[start + i] !== q[i]) wrong++;
    if (wrong === 1) return true;
  }
  return false;
}

/** 查無結果時猜使用者要找的名稱。簡稱比錯字可靠，有簡稱命中就不再猜錯字。 */
export function suggestNames(query: string, type?: SearchType): string[] {
  const q = query.replace(/\s+/g, "").toLowerCase();
  if (q.length < 2 || !/\p{Script=Han}/u.test(q)) return [];

  const types = type ? [type] : DB_SPECS.map((s) => s.type);
  const names = [...new Set(types.flatMap(namesOf))];
  const matching = (test: (q: string, name: string) => boolean) =>
    names.filter((n) => test(q, n.toLowerCase())).sort((a, b) => a.length - b.length);

  let found = matching(isAbbreviation);
  // 兩個字只對一個字，幾乎都是亂猜。
  if (found.length === 0 && q.length >= 3) {
    found = matching(hasOneWrongChar);
    if (found.length > MAX_TYPO_CANDIDATES) return [];
  }
  return found.slice(0, MAX_SUGGESTIONS);
}
