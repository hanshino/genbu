import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { PriceAlert } from "@/components/market/price-alert";
import type { AlertContext } from "@/lib/price-alert";

const api = vi.fn();
const assign = vi.fn();
const offers = [
  { owner: "a", price: 2_800_000, modified: true },
  { owner: "b", price: 3_200_000, modified: false },
];
const show = (context: Partial<AlertContext> = {}) =>
  render(
    <PriceAlert
      server="fish"
      itemId={7}
      equipment
      offers={offers}
      context={{ loggedIn: true, full: false, quotaUp: false, alerts: {}, ...context }}
    />,
  );
const open = () => userEvent.click(screen.getByRole("button", { name: "到價通知" }));

beforeEach(() => {
  window.localStorage.clear();
  api.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/friend")) return Response.json({ friend: true, url: null });
    return Response.json({ alert: JSON.parse(init!.body as string) });
  });
  vi.stubGlobal("fetch", api);
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => vi.unstubAllGlobals());

it("填錯會提示且不送出；勾選強化後才算進現在符合的攤數", async () => {
  show();
  await open();
  const input = screen.getByLabelText("單價");
  expect(input).toHaveFocus();
  await userEvent.type(input, "abc{Enter}");
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(api).not.toHaveBeenCalled();
  await userEvent.clear(input);
  await userEvent.type(input, "300");
  expect(screen.getByText(/沒強化的最低 320 萬，還沒到/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText(/現在就有 1 攤符合/)).toBeInTheDocument();
});

it("儲存失敗保留輸入；成功後可以刪除再復原，焦點跟著走", async () => {
  show();
  await open();
  await userEvent.type(screen.getByLabelText("單價"), "300");
  api.mockResolvedValueOnce(Response.json({ error: "登入已過期，請重新登入。" }, { status: 400 }));
  await userEvent.click(screen.getByRole("button", { name: "設定通知" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("登入已過期");
  expect(screen.getByLabelText("單價")).toHaveValue("300");

  await userEvent.click(screen.getByRole("button", { name: "設定通知" }));
  expect(await screen.findByText("300 萬以下通知")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "修改" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "修改" }));
  await userEvent.click(screen.getByRole("button", { name: "刪除通知" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "復原" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "復原" }));
  expect(await screen.findByText("300 萬以下通知")).toBeInTheDocument();
});

it("沒登入先填價格，登入回來自動接著存一次", async () => {
  const guest = show({ loggedIn: false });
  await open();
  await userEvent.type(screen.getByLabelText("單價"), "65");
  await userEvent.click(screen.getByRole("button", { name: "用 LINE 登入並設定" }));
  expect(assign).toHaveBeenCalledWith(expect.stringContaining("/api/auth/line?returnTo="));
  expect(api).not.toHaveBeenCalled();
  guest.unmount();

  show();
  expect(await screen.findByText("65 萬以下通知")).toBeInTheDocument();
  const puts = api.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(puts.map(([, init]) => JSON.parse(init.body))).toEqual([
    { server: "fish", itemId: 7, price: 650_000, includeModified: false },
  ]);
  expect(window.localStorage.length).toBe(0);
});
