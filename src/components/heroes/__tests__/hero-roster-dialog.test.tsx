import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { HeroRosterDialog } from "../hero-roster-dialog";

const hero = (id: number, name: string) => ({
  id,
  groupId: "1",
  name,
  starUp: 100,
  combinationCount: 1,
});

function Harness() {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  return (
    <>
      <span data-testid="selected">{[...selected].sort().join(",")}</span>
      <HeroRosterDialog
        open
        onOpenChange={() => {}}
        heroes={[hero(1, "甲英雄"), hero(2, "乙英雄"), hero(3, "丙英雄")]}
        mainHeroId={1}
        selectedIds={selected}
        onChange={setSelected}
      />
    </>
  );
}
const selected = () => screen.getByTestId("selected").textContent;

it("主英雄鎖定勾選；勾選、全選、清除都回報上層，清除後主英雄仍保留", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const main = screen.getByRole("checkbox", { name: /甲英雄/ });
  const expectLocked = () => {
    // base-ui Checkbox 是帶 role 的 span，鎖定狀態走 aria-disabled 而非原生 disabled
    expect(main).toHaveAttribute("aria-disabled", "true");
    expect(main).toBeChecked();
  };
  expectLocked();
  await user.click(screen.getByRole("checkbox", { name: /乙英雄/ }));
  expect(selected()).toBe("2");
  await user.click(screen.getByRole("button", { name: "全選" }));
  expect(selected()).toBe("1,2,3");
  await user.click(screen.getByRole("button", { name: "清除" }));
  expect(selected()).toBe("");
  expectLocked();
});

it("搜尋可用名稱或編號過濾，查無時顯示提示", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const search = screen.getByRole("searchbox", { name: "搜尋英雄名稱或編號" });
  for (const text of ["丙", "3"]) {
    await user.clear(search);
    await user.type(search, text);
    expect(await screen.findByText("丙英雄")).toBeInTheDocument();
    expect(screen.queryByText("乙英雄")).toBeNull();
  }
  await user.type(search, "查無此人");
  expect(await screen.findByText(/找不到「3查無此人」/)).toBeInTheDocument();
});
