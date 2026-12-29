import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MapList } from "../map-list";
import type { StageListItem } from "@/lib/types/stage";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const stage = (id: number, name: string, placeholder?: boolean): StageListItem => ({
  id,
  kind: "stage",
  name,
  groupId: 1,
  flags: [],
  inboundCount: 0,
  placeholder,
});
const stages = [stage(1, "洛陽"), stage(12, "長安"), stage(386, "TEST", true)];
const groups = [{ groupId: 1, count: 2, label: "洛陽", preview: "長安" }];

const searchBox = () => screen.getByPlaceholderText("搜尋地圖名稱或 ID…");
const type = (value: string) => fireEvent.change(searchBox(), { target: { value } });
const url = () => decodeURIComponent(window.location.search + window.location.hash);
const shown = () =>
  screen
    .queryAllByRole("link", { name: /^#\d+/ })
    .map((a) => a.getAttribute("href"))
    .filter((h) => !h?.startsWith("#"));

beforeEach(() => window.history.replaceState(null, "", "/maps?ref=a"));

// 輸入即寫 URL、IME、外部同步等共用行為在 mission-list.test.tsx（同一個 useUrlFilters）。
it("搜尋名稱或精確 ID；佔位地圖預設隱藏，勾選才顯示，搜尋時一律列出", () => {
  render(<MapList stages={stages} groups={groups} />);
  expect(shown()).toEqual(["/maps/1", "/maps/12"]);
  fireEvent.click(screen.getByRole("checkbox", { name: "顯示測試／保留地圖" }));
  expect(shown()).toEqual(["/maps/1", "/maps/12", "/maps/386"]);
  expect(url()).toBe("?ref=a&all=1");
  fireEvent.click(screen.getByRole("checkbox", { name: "顯示測試／保留地圖" }));

  type("1");
  expect(shown()).toEqual(["/maps/1"]);
  type("TEST");
  expect(shown()).toEqual(["/maps/386"]);
  expect(screen.queryByRole("checkbox")).toBeNull();
  type(" ");
  expect(url()).toBe("?ref=a");
});

it("#錨點 entry 輸入後立刻 Back：不覆寫上一個 entry，forward 還原", async () => {
  const popstate = () =>
    new Promise<void>((r) => window.addEventListener("popstate", () => r(), { once: true }));
  window.history.pushState(null, "", "/maps?ref=a#g-1"); // 點分組 chip 產生的 entry
  render(<MapList stages={stages} groups={groups} />);
  type("洛");

  const back = popstate();
  window.history.back();
  await act(() => back);
  await act(() => new Promise((r) => setTimeout(r, 400))); // 舊版 debounce 會在此時覆寫
  expect(url()).toBe("?ref=a");
  expect(searchBox()).toHaveValue("");

  const forward = popstate();
  window.history.forward();
  await act(() => forward);
  expect(url()).toBe("?ref=a&q=洛#g-1");
  expect(searchBox()).toHaveValue("洛");
  expect(shown()).toEqual(["/maps/1"]);
});
