import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MysteryContentsSection, MysterySourcesSection } from "../mystery-sections";
import { getMysteryContents, getMysterySources } from "@/lib/queries/mystery";

it("隨機寶箱區塊：分頁、搜尋、巢狀展開、未公開、數量分布", () => {
  // 項數隨資料更新變動，不寫死：以實際內容筆數為準
  const contents = getMysteryContents(32403)!;
  const n = contents.entries.length;
  expect(n).toBeGreaterThan(10);
  const { container, unmount } = render(<MysteryContentsSection contents={contents} />);
  // 區塊預設收合，但內容（含超過上限的列）仍在 DOM 裡
  expect(container.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(n);
  fireEvent.click(screen.getByRole("button", { name: /^開啟可能獲得(?!.*說明)/ }));
  expect(screen.getAllByRole("row").length).toBe(11);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`顯示全部 ${n} 項`) }));
  expect(screen.getAllByRole("row").length).toBe(n + 1);
  fireEvent.change(screen.getByLabelText("搜尋寶箱內容"), { target: { value: "zzz" } });
  expect(screen.getByText(/找不到符合/)).toBeTruthy();
  unmount();

  const r2 = render(<MysteryContentsSection contents={getMysteryContents(24059)} />);
  fireEvent.click(screen.getByRole("button", { name: /^開啟可能獲得(?!.*說明)/ }));
  expect(screen.getAllByRole("table").length).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: /展開內容/ }));
  expect(screen.getAllByRole("table").length).toBe(2);
  r2.unmount();

  const r3 = render(<MysteryContentsSection contents={getMysteryContents(32862)} />);
  expect(screen.getByText("此寶箱內容由伺服器決定，客戶端資料未公開")).toBeTruthy();
  r3.unmount();

  const r4 = render(<MysterySourcesSection sources={getMysterySources(24980)} />);
  expect(document.body.textContent).toContain("×1–120");
  expect(document.body.textContent).toContain("合計");
  r4.unmount();

  const r5 = render(<MysteryContentsSection contents={getMysteryContents(24066)} />);
  expect(document.body.textContent).toContain("每次開出 2–4 樣");
  r5.unmount();

  // 內容取自官方公告的禮盒：有內容，說明寫出處
  const r6 = render(<MysteryContentsSection contents={getMysteryContents(34401)} />);
  expect(screen.getByText("27 項")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "開啟可能獲得（隨機）說明" }));
  expect(document.body.textContent).toContain("官方網站 2026-12-23 的公告");
  r6.unmount();
});
