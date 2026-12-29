import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MissionList } from "../mission-list";
import type { MissionListItem } from "@/lib/types/mission";

// Next 的 useSearchParams 會跟著 history.replaceState 更新；測試裡直接讀 jsdom 的 location。
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const mission = (id: number, name: string, over: Partial<MissionListItem>): MissionListItem => ({
  id,
  name,
  groupId: 1,
  cycleTime: null,
  stepCount: 2,
  ...over,
});
const missions = [
  mission(1, "少林入門", { minLevel: 10, factions: ["少林"], hasReward: true }),
  mission(2, "武當入門", { minLevel: 30, factions: ["武當"] }),
  mission(3, "限時討伐", { groupId: 2, timed: true }),
];
const ui = () => (
  <MissionList
    missions={missions}
    groups={[
      { groupId: 1, count: 2, cycleCount: 0 },
      { groupId: 2, count: 1, cycleCount: 0 },
    ]}
  />
);

const realReplace = window.history.replaceState.bind(window.history);
const setUrl = (url: string) => realReplace(null, "", url);
let replaceSpy: ReturnType<typeof vi.spyOn>;
let pushSpy: ReturnType<typeof vi.spyOn>;

const searchBox = () => screen.getByPlaceholderText("搜尋任務名稱或 ID…");
const type = (value: string) => fireEvent.change(searchBox(), { target: { value } });
const lastUrl = () => decodeURIComponent(String(replaceSpy.mock.calls.at(-1)?.[2]));
const settle = () => act(() => vi.advanceTimersByTime(1000));
const shown = () =>
  screen
    .queryAllByRole("link", { name: /^#\d+/ })
    .map((a) => a.getAttribute("href"))
    .filter((h) => !h?.startsWith("#"));

beforeEach(() => {
  vi.useFakeTimers();
  setUrl("/missions");
  replaceSpy = vi.spyOn(window.history, "replaceState");
  pushSpy = vi.spyOn(window.history, "pushState");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MissionList 篩選 ↔ URL", () => {
  it("由 URL 還原所有篩選、掛載不回寫；清除篩選保留搜尋字", () => {
    setUrl("/missions?q=入門&faction=少林&min=5&max=20&reward=1");
    render(ui());
    expect(searchBox()).toHaveValue("入門");
    expect(screen.getByLabelText("需求等級下限")).toHaveValue(5);
    expect(screen.getByLabelText("需求等級上限")).toHaveValue(20);
    expect(screen.getByRole("checkbox", { name: "有獎勵" })).toBeChecked();
    expect(shown()).toEqual(["/missions/1"]);
    settle();
    expect(replaceSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "清除篩選" }));
    expect(lastUrl()).toBe("/missions?q=入門");
    expect(searchBox()).toHaveValue("入門");
  });

  it("輸入與勾選立即 replace（不 push），保留無關 query 與 hash；回到預設值就移除參數", () => {
    setUrl("/missions?utm=x#g-2");
    render(ui());
    type("限時");
    expect(shown()).toEqual(["/missions/3"]);
    fireEvent.change(screen.getByLabelText("需求等級上限"), { target: { value: "5" } });
    expect(lastUrl()).toBe("/missions?utm=x&q=限時&max=5#g-2");
    const timed = screen.getByRole("checkbox", { name: "有計時" });
    fireEvent.click(timed);
    expect(lastUrl()).toContain("timed=1");
    fireEvent.click(timed);
    expect(lastUrl()).not.toContain("timed");
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("非法參數安全忽略；有獎勵、有計時各自過濾", () => {
    setUrl("/missions?faction=不存在&min=abc&reward=yes&timed=0");
    render(ui());
    expect(shown()).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "有獎勵" }));
    expect(shown()).toEqual(["/missions/1"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "有獎勵" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "有計時" }));
    expect(shown()).toEqual(["/missions/3"]);
  });

  it("外部 URL 變動（back/forward）同步輸入框與結果；純數字是精確 ID", () => {
    const { rerender } = render(ui());
    setUrl("/missions?q=2");
    rerender(ui());
    expect(searchBox()).toHaveValue("2");
    expect(shown()).toEqual(["/missions/2"]);
  });

  it("輸入當下就寫入，離開列表後不會有延遲寫入改到別頁", () => {
    render(ui());
    type("入門");
    expect(lastUrl()).toBe("/missions?q=入門");
    setUrl("/missions/1"); // 模擬 Link 導頁
    replaceSpy.mockClear();
    settle();
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it("IME 組字中不寫 URL，組字結束後才以完整文字寫入", () => {
    render(ui());
    fireEvent.compositionStart(searchBox());
    type("ㄖㄨˋ");
    settle();
    expect(replaceSpy).not.toHaveBeenCalled();
    type("入"); // Chrome：最後一次 input 仍在組字中
    fireEvent.compositionEnd(searchBox());
    expect(lastUrl()).toBe("/missions?q=入");
    expect(searchBox()).toHaveValue("入");
  });

  it("組字中按 Back（popstate）：丟棄未寫入的組字，跟著目的 URL", () => {
    setUrl("/missions?q=a#g-1");
    render(ui());
    fireEvent.compositionStart(searchBox());
    type("aㄖ");
    setUrl("/missions?q=a"); // 模擬 traverse 後的 URL（同 query、不同 hash）
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    fireEvent.compositionEnd(searchBox());
    expect(searchBox()).toHaveValue("a");
    expect(window.location.search + window.location.hash).toBe("?q=a");
  });
});
