import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CompoundUsesSection, COMPOUND_USES_PAGE_SIZE } from "../compound-uses-section";
import { getCompoundUsesForItem } from "@/lib/queries/compound";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

// 欄位順序：配方、等級、本物、其他材料、金錢、產出、失敗回收
const rowOf = (container: HTMLElement, recipe: string) => {
  const row = [...container.querySelectorAll("tbody tr")].find((r) =>
    r.querySelector("td")?.textContent?.startsWith(recipe),
  );
  return [...(row?.querySelectorAll("td") ?? [])].map((td) => td.textContent ?? "");
};

describe("CompoundUsesSection", () => {
  it("本物是副材料時：顯示實際用量，其他材料看得到主材料、不重複本物", () => {
    const { container } = render(
      <CompoundUsesSection itemId={32404} uses={getCompoundUsesForItem(32404)} />,
    );
    const cells = rowOf(container, "極外功赤魂石");
    expect(cells[2]).toBe("×3");
    expect(cells[3]).toContain("主材料大外功赤魂石×3");
    expect(cells[3]).toContain("特外功赤魂石×1");
    expect(cells[3]).not.toContain("七星靈罈");
  });

  it("本物是主材料時：用量照舊，其他材料只有副材料", () => {
    const { container } = render(
      <CompoundUsesSection itemId={26881} uses={getCompoundUsesForItem(26881)} />,
    );
    const cells = rowOf(container, "極外功赤魂石");
    expect(cells[2]).toBe("×3");
    expect(cells[3]).toContain("七星靈罈×3");
    expect(cells[3]).not.toContain("大外功赤魂石");
    expect(cells[3]).not.toContain("主材料");
  });

  it("同一個副材料分好幾格時合併數量；不是道具的編號不給連結", () => {
    const { container } = render(
      <CompoundUsesSection itemId={32761} uses={getCompoundUsesForItem(32761)} />,
    );
    const cells = rowOf(container, "技能真解");
    expect(cells[3]).toBe("主材料#151×1#151×3");
    expect(container.querySelector('a[href="/items/151"]')).toBeNull();
  });

  it("超過一頁只渲染該頁的列，其他靠分頁", () => {
    const uses = getCompoundUsesForItem(25100);
    expect(uses.length).toBeGreaterThan(COMPOUND_USES_PAGE_SIZE);
    const pages = Math.ceil(uses.length / COMPOUND_USES_PAGE_SIZE);
    const { container } = render(<CompoundUsesSection itemId={25100} uses={uses} page={2} />);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(COMPOUND_USES_PAGE_SIZE);
    expect(container.textContent).toContain(`${uses.length} 條配方`);
    expect(container.textContent).toContain(`第 2 / ${pages} 頁`);
    expect(container.querySelector(`a[href="/items/25100?page=3#compound-uses"]`)).not.toBeNull();
  });

  it("直接開第 2 頁時區塊是展開的，換回第 1 頁不收合、Base UI 不報錯", () => {
    const uses = getCompoundUsesForItem(25100);
    const error = vi.spyOn(console, "error");
    const { rerender } = render(<CompoundUsesSection itemId={25100} uses={uses} page={2} />);
    const trigger = screen.getByRole("button", { name: /^煉化材料(?!說明)/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    rerender(<CompoundUsesSection itemId={25100} uses={uses} page={1} />);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("超出範圍的頁碼落在最後一頁", () => {
    const uses = getCompoundUsesForItem(25100);
    const pages = Math.ceil(uses.length / COMPOUND_USES_PAGE_SIZE);
    const { container } = render(<CompoundUsesSection itemId={25100} uses={uses} page={9999} />);
    expect(container.textContent).toContain(`第 ${pages} / ${pages} 頁`);
  });
});
