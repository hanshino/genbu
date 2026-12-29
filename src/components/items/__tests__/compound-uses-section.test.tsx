import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CompoundUsesSection, COMPOUND_USES_PAGE_SIZE } from "../compound-uses-section";
import { getCompoundUsesForItem } from "@/lib/queries/compound";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const section = (itemId: number, page?: number) => (
  <CompoundUsesSection itemId={itemId} uses={getCompoundUsesForItem(itemId)} page={page} />
);
/** 配方那一列的 [本物用量, 其他材料] */
function materials(itemId: number, recipe: string) {
  const { container, unmount } = render(section(itemId));
  const row = [...container.querySelectorAll("tbody tr")].find((r) =>
    r.querySelector("td")?.textContent?.startsWith(recipe),
  );
  const cells = [...row!.querySelectorAll("td")].map((td) => td.textContent ?? "");
  const linked = container.querySelector('a[href="/items/151"]') !== null;
  unmount();
  return { amount: cells[2], others: cells[3], linked };
}

it("顯示本物實際用量，其他材料標出主材料、不重複本物、合併同一種", () => {
  const side = materials(32404, "極外功赤魂石"); // 七星靈罈：副材料
  expect(side.amount).toBe("×3");
  expect(side.others).toContain("主材料大外功赤魂石×3");
  expect(side.others).not.toContain("七星靈罈");

  const core = materials(26881, "極外功赤魂石"); // 大外功赤魂石：主材料
  expect(core.amount).toBe("×3");
  expect(core.others).toContain("七星靈罈×3");
  expect(core.others).not.toContain("主材料");

  // 不是道具的編號不給連結
  const merged = materials(32761, "技能真解");
  expect(merged).toMatchObject({ others: "主材料#151×1#151×3", linked: false });
});

it("分頁：直接開第 2 頁時區塊展開，換頁不收合也不報錯；超出範圍落在最後一頁", () => {
  const error = vi.spyOn(console, "error");
  const pages = Math.ceil(getCompoundUsesForItem(25100).length / COMPOUND_USES_PAGE_SIZE);
  expect(pages).toBeGreaterThan(2);
  const { container, rerender } = render(section(25100, 2));
  const trigger = screen.getByRole("button", { name: /^煉化材料(?!說明)/ });
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(COMPOUND_USES_PAGE_SIZE);
  expect(container).toHaveTextContent(`第 2 / ${pages} 頁`);
  expect(container.querySelector('a[href="/items/25100?page=3#compound-uses"]')).not.toBeNull();
  rerender(section(25100, 1));
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(error).not.toHaveBeenCalled();
  rerender(section(25100, 9999));
  expect(container).toHaveTextContent(`第 ${pages} / ${pages} 頁`);
  error.mockRestore();
});
