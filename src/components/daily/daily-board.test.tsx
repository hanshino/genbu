import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DailyBoard } from "@/components/daily/daily-board";
import type { CollectionQuest, DailyDungeon } from "@/lib/queries/daily";

const dungeon = (id: number, name: string, level: number): DailyDungeon => ({
  id,
  name,
  level,
  map: "某地",
  npc: "某人",
  reward: null,
});
const DUNGEONS = [dungeon(1, "高等副本", 200), dungeon(2, "低等副本", 45)];
const QUESTS: CollectionQuest[] = [
  {
    id: 3,
    name: "某委託",
    npc: "某人",
    minLevel: 40,
    maxLevel: 60,
    exp: 2_000_000,
    qty: 400,
    item: { id: 9, name: "某物", image: null },
  },
];

function open(iso: string) {
  const now = Date.parse(`${iso}:00+08:00`);
  vi.setSystemTime(now);
  return render(<DailyBoard initialNow={now} dungeons={DUNGEONS} quests={QUESTS} />);
}
const today = () => screen.getByRole("region", { name: "今天的活動" });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  // 先卸載元件再清，等級的暫存值才會在下次掛載時重讀
  fireEvent.change(screen.getByLabelText("我的等級"), { target: { value: "" } });
  vi.useRealTimers();
});

it("還能進場時顯示進行中，時間過了自己換掉，鍵盤焦點不變", () => {
  open("2026-12-28T19:49");
  expect(today()).toHaveTextContent("進行中，19:50 停止入場");
  const link = screen.getByRole("link", { name: "某委託" });
  link.focus();
  act(() => vi.advanceTimersByTime(80_000));
  expect(today()).toHaveTextContent("19:50 已停止入場");
  expect(today()).toHaveTextContent("1 小時 10 分後");
  expect(link).toHaveFocus();
});

it("下一場不在今天時，標題寫明天", () => {
  open("2026-12-29T22:10");
  expect(within(today()).getByRole("heading", { name: "明天 魔族巢穴" })).toBeInTheDocument();
});

it("等級會篩選整頁並記住；填錯會提示、不改掉紀錄", () => {
  const first = open("2026-12-30T18:00");
  const input = () => screen.getByLabelText("我的等級");
  fireEvent.change(input(), { target: { value: "50" } });
  expect(screen.queryByText("高等副本")).not.toBeInTheDocument();
  expect(screen.getByText("Lv50 可以接 1 個，經驗高的在前")).toBeInTheDocument();

  fireEvent.change(input(), { target: { value: "999" } });
  expect(screen.getByText("等級請填 1 到 200")).toBeInTheDocument();
  expect(screen.getByText("高等副本")).toBeInTheDocument();

  first.unmount();
  open("2026-12-30T18:00");
  expect(input()).toHaveValue(50);
});

it("沒有活動可參加的等級也能正常顯示", () => {
  open("2026-12-30T18:00");
  fireEvent.change(screen.getByLabelText("我的等級"), { target: { value: "12" } });
  expect(screen.getByText("Lv20 開始有第一個每日副本。")).toBeInTheDocument();
  expect(screen.getByText("Lv12 沒有可以接的，等級上限最高到 60")).toBeInTheDocument();
});
