import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CopyNameButton } from "@/components/market/copy-name-button";
import { PriceScaleBar, StaleNotice, StallLine } from "@/components/market/listing-parts";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["成功", { writeText: async () => {} }, "已複製"],
  ["被拒", { writeText: () => Promise.reject(new Error("denied")) }, "無法複製"],
  ["沒有 API", undefined, "無法複製"],
])("複製攤主名稱：clipboard %s 時不丟錯並顯示結果", async (_, clipboard, text) => {
  vi.stubGlobal("navigator", { ...navigator, clipboard });
  render(<CopyNameButton name="沈默" />);
  await userEvent.click(screen.getByRole("button", { name: "複製攤主名稱 沈默" }));
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("攤位列：有招牌沒名稱時請玩家認招牌、不給複製按鈕；都沒有則顯示沒有資料", () => {
  const { container, rerender } = render(<StallLine listing={{ sign: "收購", name: null }} />);
  expect(container).toHaveTextContent("收購");
  expect(container).toHaveTextContent("攤主名稱未取得，請認招牌");
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<StallLine listing={{ sign: null, name: null }} />);
  expect(container).toHaveTextContent(/^沒有攤位資料$/);
});

it("價格刻度：有價差時給可讀的 aria-label，全部同價只顯示單一價格", () => {
  const { container, rerender } = render(<PriceScaleBar prices={[2_000_000, 5_000_000]} />);
  expect(screen.getByRole("img", { name: /從 200 萬銀兩 到 500 萬銀兩，共 2 筆/ })).toBeVisible();
  rerender(<PriceScaleBar prices={[300_000, 300_000]} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(container).toHaveTextContent("2 筆同價");
});

it("掃描超過 3 小時才顯示過期提示", () => {
  const now = 1_800_000_000_000;
  const notice = (hours: number) => (
    <StaleNotice
      scan={{ scanId: 1, server: "flower", started: now / 1000 - hours * 3600 }}
      now={now}
    />
  );
  const { container, rerender } = render(notice(2.9));
  expect(container).toBeEmptyDOMElement();
  rerender(notice(5));
  expect(screen.getByRole("status")).toHaveTextContent("這是 5 小時前的掛單");
});
