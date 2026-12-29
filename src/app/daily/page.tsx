import type { Metadata } from "next";
import { connection } from "next/server";
import { DailyBoard } from "@/components/daily/daily-board";
import { SCHEDULE_CHECKED_ON } from "@/lib/event-schedule";
import { getCollectionQuests, getDailyDungeons } from "@/lib/queries/daily";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "每日與活動 · 玄武",
  description:
    "武林同萌傳一週活動時間：蠻族入侵、魔族巢穴、猜謎、腦殘大樂隊，以及依等級篩選的每日副本與收集委託。",
  alternates: { canonical: "/daily" },
};

async function requestTime(): Promise<number> {
  await connection();
  return Date.now();
}

export default async function DailyPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-16">
      <DailyBoard
        initialNow={await requestTime()}
        dungeons={getDailyDungeons()}
        quests={getCollectionQuests()}
      />
      <p className="mt-14 border-t pt-4 text-xs text-muted-foreground">
        活動時間依遊戲內廣播與客戶端活動表整理，{SCHEDULE_CHECKED_ON}{" "}
        查核。魔族巢穴週三的停止入場時間還沒確認。
      </p>
    </div>
  );
}
