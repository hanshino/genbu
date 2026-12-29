import type { Metadata } from "next";
import { QuizSearch } from "@/components/quiz/quiz-search";
import { QUIZ_RECENT_RANGE } from "@/lib/quiz-search";

export const metadata: Metadata = {
  title: "猜謎題庫 · 玄武",
  description: "武林同萌傳猜謎活動的題目與答案，打題目裡的兩三個字就能查，並標出近期出過的題目。",
  alternates: { canonical: "/quiz" },
};

export default function QuizPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 pb-16">
      <h1 className="text-3xl font-bold">猜謎題庫</h1>
      <p className="mt-2 text-sm">
        每題 20 秒，答題剩 10 秒以上拿滿分。打題目裡的兩三個字就好，空格可以隔開多個詞。
      </p>
      <QuizSearch />
      <section className="mt-10 max-w-[68ch] space-y-2 text-sm">
        <h2 className="text-xl font-semibold">時間與規則</h2>
        <p>
          猜謎：週日 20:00、週五 21:00。數學猜謎：週二、週四 21:00，現場計算，不在題庫裡。40
          級以上可以參加，每場 30 題。
        </p>
        <p>
          答錯扣 3 分，下一題會麻痺不能作答。沒把握時可以用免費的愛心刪掉一個錯的答案，每場 3 次。
        </p>
      </section>
      <p className="mt-8 max-w-[68ch] text-xs text-muted-foreground">
        「近期出過」是 {QUIZ_RECENT_RANGE}{" "}
        官方服實際出現、確認過答案的題目。其他題目整理自巴哈姆特武林同萌傳哈啦板精華區、「猜謎題庫更新」討論串，以及淨晨的小屋題庫，約
        2011 到 2018 年，答案可能已經改過。
      </p>
    </div>
  );
}
