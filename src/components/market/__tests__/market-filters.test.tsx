import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MarketFilters } from "@/components/market/market-filters";

const nav = vi.hoisted(() => ({ push: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => "/market",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

/** 照網址畫出篩選列，和頁面的用法一致。 */
function ui(search: string) {
  nav.search = search;
  const params = new URLSearchParams(search);
  const group = params.get("group") ?? "";
  const subs = [
    { id: "SWORD", label: "劍", count: 13 },
    { id: "CLAW", label: "扇", count: 24 },
  ];
  return (
    <MarketFilters
      initialQuery={params.get("q") ?? ""}
      group={group}
      groups={[
        { id: "weapon", label: "武器" },
        { id: "armor", label: "防具" },
      ]}
      sub={params.get("sub") ?? ""}
      subs={group ? subs : []}
      subsTotal={37}
      placeholder="搜尋道具名稱"
    />
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  nav.push.mockClear();
});
afterEach(() => vi.useRealTimers());

it("選了大類才有細分類；點細類保留大類並回第一頁，全部或換大類會清掉 sub", () => {
  const { rerender } = render(ui(""));
  expect(screen.queryByRole("group", { name: "細分類" })).toBeNull();

  rerender(ui("group=weapon&page=3"));
  const subGroup = screen.getByRole("group", { name: "細分類" });
  expect(subGroup).toHaveTextContent("全部37");
  fireEvent.click(screen.getByRole("button", { name: /^扇/ }));
  expect(nav.push).toHaveBeenLastCalledWith("/market?group=weapon&sub=CLAW");

  rerender(ui("group=weapon&sub=CLAW"));
  expect(screen.getByRole("button", { name: /^扇/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /^劍/ })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(within(subGroup).getByText("全部"));
  expect(nav.push).toHaveBeenLastCalledWith("/market?group=weapon");
  fireEvent.click(screen.getByRole("button", { name: "防具" }));
  expect(nav.push).toHaveBeenLastCalledWith("/market?group=armor");
});

it("網址的 q 被外部改掉（瀏覽器上一頁）時，輸入框跟著變且不再推網址", () => {
  const { rerender } = render(ui("q=劍"));
  expect(screen.getByRole("searchbox")).toHaveValue("劍");
  rerender(ui(""));
  expect(screen.getByRole("searchbox")).toHaveValue("");
  act(() => vi.advanceTimersByTime(500));
  expect(nav.push).not.toHaveBeenCalled();
});

it("自己打字推上網址後，網址落地不會把輸入框蓋回舊值", () => {
  const { rerender } = render(ui(""));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "a" } });
  act(() => vi.advanceTimersByTime(300));
  expect(nav.push).toHaveBeenLastCalledWith("/market?q=a");
  // 網址 q=a 還沒落地時，使用者又打了一個字。
  fireEvent.change(input, { target: { value: "ab" } });
  rerender(ui("q=a"));
  expect(input).toHaveValue("ab");
  act(() => vi.advanceTimersByTime(300));
  expect(nav.push).toHaveBeenLastCalledWith("/market?q=ab");
});
