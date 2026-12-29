import { expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import {
  matchesObtain,
  ObtainList,
  ObtainTags,
  ObtainToolbar,
  useObtainFilter,
  useTopUp,
} from "../obtain";
import type { ObtainSource } from "@/lib/types/obtain";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const sale: ObtainSource = { kind: "sale", label: "測試禮盒", href: "/items/1", prob: 0.007 };
const drop: ObtainSource = { kind: "drop", label: "怪物甲", href: "/monsters/2" };
const price = { amount: 1200, currency: "銀兩" };
const shop: ObtainSource = { kind: "shop", label: "商人乙", href: "/shops/3", price };
const npc: ObtainSource = { kind: "npc", label: "商人丙", href: "/npcs/4" };

it("標籤：商城帶機率；商店與 NPC 合成一個「兌換」；超過兩個寫 +N", () => {
  const text = (tags: React.ReactElement) => render(tags).container.textContent;
  expect(text(<ObtainTags sources={[shop, npc]} />)).toBe("兌換");
  expect(text(<ObtainTags sources={[sale, shop, drop]} />)).toBe("商城0.7%兌換還有 +1");
  expect(text(<ObtainTags topUp />)).toBe("儲值活動");
  expect(text(<ObtainTags />)).toBe("");
});

it("哪裡拿：連結、機率、價格；沒有管道就不出現", () => {
  const { container, rerender } = render(<ObtainList sources={[sale, shop]} />);
  expect(screen.getByRole("link", { name: "測試禮盒" })).toHaveAttribute("href", "/items/1");
  expect(container).toHaveTextContent("0.7%");
  expect(container).toHaveTextContent("銀兩 1,200");
  rerender(<ObtainList sources={undefined} />);
  expect(container).toBeEmptyDOMElement();
});

it("工具列照篩選規則寫出件數；沒有儲值活動飾品時不出現開關", () => {
  expect(matchesObtain(undefined, "all")).toBe(true);
  expect(matchesObtain([], "any")).toBe(false);
  const onFilterChange = vi.fn();
  const onTopUpChange = vi.fn();
  const toolbar = (topUpCount: number) => (
    <ObtainToolbar
      ids={[1, 2, 3]}
      obtainMap={new Map([[1, [sale]], [2, [drop]]])}
      filter="all"
      onFilterChange={onFilterChange}
      topUp={false}
      onTopUpChange={onTopUpChange}
      topUpCount={topUpCount}
    />
  );
  const { rerender } = render(toolbar(0));
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button", { name: /商城販售中\s*1/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /現在拿得到\s*2/ }));
  expect(onFilterChange).toHaveBeenLastCalledWith("any");
  rerender(toolbar(58));
  fireEvent.click(screen.getByRole("checkbox", { name: /含儲值活動飾品\s*58/ }));
  expect(onTopUpChange).toHaveBeenLastCalledWith(true);
});

it("篩選記在網址；舊網址的 sale=1 等於商城販售中", () => {
  window.history.replaceState(null, "", "/ranking?type=HORSE&sale=1");
  const filter = renderHook(() => useObtainFilter()).result;
  expect(filter.current[0]).toBe("sale");
  act(() => filter.current[1]("any"));
  expect(window.location.search).toBe("?type=HORSE&get=any");
  act(() => filter.current[1]("all"));
  const topUp = renderHook(() => useTopUp()).result;
  expect(topUp.current[0]).toBe(false);
  act(() => topUp.current[1](true));
  expect(window.location.search).toBe("?type=HORSE&topup=1");
});
