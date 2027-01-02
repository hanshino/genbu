import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GlobalSearch } from "../global-search";
import type { SearchResult } from "@/lib/search-types";

const RESULT: SearchResult = {
  query: "大還",
  total: 23,
  groups: [
    {
      type: "item",
      label: "道具",
      total: 12,
      hits: [{ type: "item", id: "1", name: "大還丹", href: "/items/1", meta: "恢復類" }],
    },
    {
      type: "mission",
      label: "任務",
      total: 1,
      hits: [{ type: "mission", id: "9", name: "大還丹的秘密", href: "/missions/9" }],
    },
  ],
};
const fetchMock = vi.fn();
const respond = (body: SearchResult) =>
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => body });
const pastDebounce = () => new Promise((r) => setTimeout(r, 350));
const input = () => screen.getByRole("combobox");

beforeEach(() => {
  respond(RESULT);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it("debounce 後才查詢，依類型分組；方向鍵可移到最後的「全部結果」", async () => {
  render(<GlobalSearch />);
  // 要用 user-event：Autocomplete 只在有 inputType 的輸入事件才展開，fireEvent.change 不帶。
  const user = userEvent.setup({ delay: null });
  await user.type(input(), "大還");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(await screen.findByText("道具")).toBeInTheDocument();
  expect(fetchMock.mock.calls.map(([url]) => decodeURIComponent(url))).toEqual([
    "/api/search?q=大還&limit=3",
  ]);
  const options = screen.getAllByRole("option");
  expect(options.map((o) => decodeURIComponent(o.getAttribute("href")!))).toEqual([
    "/items/1",
    "/missions/9",
    "/search?q=大還",
  ]);
  await user.keyboard("{ArrowDown}");
  expect(options[0]).toHaveAttribute("data-highlighted");
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(options[2]).toHaveAttribute("data-highlighted");
});

it("帶 defaultValue 進來與組字期間都不查詢；無 JS 也能送出表單", async () => {
  render(<GlobalSearch defaultValue="大還" />);
  expect(input()).toHaveValue("大還");
  expect(input()).toHaveAttribute("name", "q");
  expect(input().closest("form")).toHaveAttribute("action", "/search");
  await pastDebounce();
  fireEvent.compositionStart(input());
  fireEvent.change(input(), { target: { value: "ㄉ" } });
  await pastDebounce();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("沒有結果但有相近名稱時，選項是用該名稱重新搜尋", async () => {
  respond({ query: "赤焰動", total: 0, groups: [], suggestions: ["赤焰洞"] });
  render(<GlobalSearch />);
  await userEvent.type(input(), "赤焰動");
  const option = await screen.findByRole("option", { name: "赤焰洞" });
  expect(decodeURIComponent(option.getAttribute("href")!)).toBe("/search?q=赤焰洞");
});

it("沒有結果時顯示提示且沒有選項", async () => {
  respond({ query: "zzz", total: 0, groups: [] });
  render(<GlobalSearch />);
  await userEvent.type(input(), "zzz");
  expect(await screen.findByText("找不到「zzz」相關結果")).toBeInTheDocument();
  expect(screen.queryAllByRole("option")).toHaveLength(0);
});
