import bank from "@/data/quiz-bank.json";

export interface QuizQuestion {
  q: string;
  a: string;
  /** 分類 */
  c: string;
  /** 官方服近期實際出過、確認過答案時才有：當時的其他選項 */
  o?: string[];
}

/** 近期出過的排在前面（檔案本身的順序）。 */
export const QUIZ_BANK: QuizQuestion[] = bank;

/** 近期題目的收錄期間 */
export const QUIZ_RECENT_RANGE = "2026-12-18 到 12-27";

/** 比對用的字：全形半形、臺台、大小寫視為相同，標點與空白不算。 */
const foldChar = (ch: string) =>
  ch
    .normalize("NFKC")
    .toLowerCase()
    .replace(/臺/g, "台")
    .replace(/[\s\p{P}\p{S}]/gu, "");

const fold = (text: string) => [...text].map(foldChar).join("");

/** 搜尋字用空白分成多個詞，每個詞都要出現。 */
export const quizTerms = (query: string) => query.split(/\s+/).map(fold).filter(Boolean);

const haystacks = new WeakMap<QuizQuestion, string>();
function haystack(item: QuizQuestion): string {
  let text = haystacks.get(item);
  if (text === undefined) {
    // 欄位之間用換行隔開，免得題尾接答案湊出不存在的詞
    text = [item.q, item.a, ...(item.o ?? [])].map(fold).join("\n");
    haystacks.set(item, text);
  }
  return text;
}

export function searchQuiz(
  items: QuizQuestion[],
  { query, category, recentOnly }: { query: string; category: string | null; recentOnly: boolean },
): QuizQuestion[] {
  const terms = quizTerms(query);
  return items.filter(
    (x) =>
      (!recentOnly || x.o !== undefined) &&
      (!category || x.c === category) &&
      terms.every((t) => haystack(x).includes(t)),
  );
}

/** 把原文切成「命中／沒命中」的片段，標示時保留原本的標點與全形字。 */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const chars = [...text];
  let folded = "";
  const owner: number[] = []; // folded 每個字元來自第幾個原字
  chars.forEach((ch, i) => {
    const f = foldChar(ch);
    folded += f;
    for (let k = 0; k < f.length; k++) owner.push(i);
  });
  const hit = new Array<boolean>(chars.length).fill(false);
  for (const t of terms) {
    for (let at = folded.indexOf(t); at !== -1; at = folded.indexOf(t, at + 1)) {
      for (let i = owner[at]; i <= owner[at + t.length - 1]; i++) hit[i] = true;
    }
  }
  const parts: { text: string; hit: boolean }[] = [];
  chars.forEach((ch, i) => {
    const last = parts.at(-1);
    if (last && last.hit === hit[i]) last.text += ch;
    else parts.push({ text: ch, hit: hit[i] });
  });
  return parts;
}
