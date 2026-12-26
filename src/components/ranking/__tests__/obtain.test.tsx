import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { matchesObtain, ObtainList, ObtainTags, ObtainToolbar, useObtainFilter, useTopUp } from "../obtain";
import type { ObtainSource } from "@/lib/types/obtain";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const sale: ObtainSource = { kind: "sale", label: "測試禮盒", href: "/items/1", prob: 0.007 };
const drop: ObtainSource = { kind: "drop", label: "怪物甲", href: "/monsters/2" };
const shop: ObtainSource = { kind: "shop", label: "商人乙", href: "/shops/3", price: { amount: 1200, currency: "銀兩" } };
const npc: ObtainSource = { kind: "npc", label: "商人丙", href: "/npcs/4" };

beforeEach(() => window.history.replaceState(null, "", "/ranking"));

describe("取得標籤", () => {
  it("商城帶機率；商店與 NPC 合成一個「兌換」；超過兩個寫 +N", () => {
    const { container, rerender } = render(<ObtainTags sources={[sale]} />);
    expect(container.textContent).toBe("商城0.7%");
    rerender(<ObtainTags sources={[shop, npc]} />);
    expect(container.textContent).toBe("兌換");
    rerender(<ObtainTags sources={[sale, shop, drop]} />);
    expect(container.textContent).toBe("商城0.7%兌換還有 +1");
    rerender(<ObtainTags topUp />);
    expect(container.textContent).toBe("儲值活動");
    rerender(<ObtainTags />);
    expect(container.textContent).toBe("");
  });

  it("哪裡拿：連結、機率、價格；沒有管道就不出現", () => {
    const { container, rerender } = render(<ObtainList sources={[sale, shop]} />);
    expect(screen.getByRole("link", { name: "測試禮盒" }).getAttribute("href")).toBe("/items/1");
    expect(container.textContent).toContain("0.7%");
    expect(container.textContent).toContain("銀兩 1,200");
    rerender(<ObtainList sources={undefined} />);
    expect(container.textContent).toBe("");
  });
});

describe("取得方式篩選", () => {
  it("全部／現在拿得到／商城販售中", () => {
    expect([matchesObtain(undefined, "all"), matchesObtain(undefined, "any"), matchesObtain([], "any")]).toEqual([true, false, false]);
    expect([matchesObtain([drop], "any"), matchesObtain([drop], "sale"), matchesObtain([sale], "sale")]).toEqual([true, false, true]);
  });

  it("工具列寫出件數；沒有儲值活動飾品時不出現開關", () => {
    const onFilterChange = vi.fn();
    const onTopUpChange = vi.fn();
    const props = {
      ids: [1, 2, 3],
      obtainMap: new Map([[1, [sale]], [2, [drop]]]),
      filter: "all" as const,
      onFilterChange,
      topUp: false,
      onTopUpChange,
    };
    const { rerender } = render(<ObtainToolbar {...props} topUpCount={0} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /現在拿得到\s*2/ }));
    expect(onFilterChange).toHaveBeenLastCalledWith("any");
    expect(screen.getByRole("button", { name: /商城販售中\s*1/ })).toBeTruthy();
    rerender(<ObtainToolbar {...props} topUpCount={58} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /含儲值活動飾品\s*58/ }));
    expect(onTopUpChange).toHaveBeenLastCalledWith(true);
  });

  it("記在網址；舊網址的 sale=1 等於商城販售中", () => {
    window.history.replaceState(null, "", "/ranking?type=HORSE&sale=1");
    const { result } = renderHook(() => useObtainFilter());
    expect(result.current[0]).toBe("sale");
    act(() => result.current[1]("any"));
    expect(window.location.search).toBe("?type=HORSE&get=any");
    act(() => result.current[1]("all"));
    expect(window.location.search).toBe("?type=HORSE");
    const top = renderHook(() => useTopUp());
    expect(top.result.current[0]).toBe(false);
    act(() => top.result.current[1](true));
    expect(window.location.search).toBe("?type=HORSE&topup=1");
  });
});
