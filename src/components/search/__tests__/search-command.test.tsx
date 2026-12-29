import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SearchDialog, SearchTrigger, useSearchHotkey } from "../search-command";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function Harness() {
  const [open, setOpen] = useState(false);
  useSearchHotkey(() => setOpen(true));
  return (
    <>
      <input aria-label="其他輸入框" />
      <SearchTrigger onOpen={() => setOpen(true)} />
      <SearchDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

beforeEach(() => {
  const hits = [{ type: "item", id: "11", name: "血風刃", href: "/items/11" }];
  const groups = [{ type: "item", label: "道具", total: 1, hits }];
  const json = async () => ({ query: "血風", total: 1, groups });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json }));
});
afterEach(() => vi.unstubAllGlobals());

it("按 / 開啟面板並聚焦輸入框，打字列出結果，Enter 導到完整搜尋頁並關閉", async () => {
  const user = userEvent.setup({ delay: null });
  render(<Harness />);
  await user.keyboard("/");
  const input = await screen.findByRole("combobox", { name: "搜尋全站" });
  await waitFor(() => expect(input).toHaveFocus());
  await user.type(input, "血風");
  expect(await screen.findByRole("option", { name: "血風刃" })).toHaveAttribute("href", "/items/11");
  await user.keyboard("{Enter}");
  expect(push).toHaveBeenCalledWith("/search?q=%E8%A1%80%E9%A2%A8");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("在其他輸入框裡打 / 不會開啟，Ctrl+K 和觸發鈕可以", async () => {
  const user = userEvent.setup({ delay: null });
  render(<Harness />);
  await user.click(screen.getByRole("textbox", { name: "其他輸入框" }));
  await user.keyboard("/");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.keyboard("{Control>}k{/Control}");
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "搜尋" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
