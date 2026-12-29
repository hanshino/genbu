import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ItemFilters } from "../item-filters";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => vi.useRealTimers());

it("輸入停下來才 push；組字期間不 push，組字結束後以完整文字補送", () => {
  vi.useFakeTimers();
  render(<ItemFilters initialSearch="" initialType="" />);
  const input = screen.getByPlaceholderText("搜尋道具名稱或編號...");
  const type = (value: string) => {
    fireEvent.change(input, { target: { value } });
    act(() => vi.advanceTimersByTime(301));
  };
  type("sword");
  expect(push).toHaveBeenLastCalledWith("/items?search=sword");

  push.mockClear();
  fireEvent.compositionStart(input);
  type("ㄐ");
  expect(push).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  type("機");
  expect(push.mock.calls).toEqual([["/items?search=%E6%A9%9F"]]);
});

it("只看可交易：打開就帶 trade=1", () => {
  push.mockClear();
  render(<ItemFilters initialSearch="" initialType="WING" />);
  fireEvent.click(screen.getByRole("switch", { name: "只看可交易" }));
  expect(push).toHaveBeenLastCalledWith("/items?type=WING&trade=1");
});
