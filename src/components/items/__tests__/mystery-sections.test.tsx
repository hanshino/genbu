import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BoxJackpots, MysteryContentsSection, MysterySourcesSection } from "../mystery-sections";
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

it("禮盒頁列出大獎，內容表把大獎排最上面", () => {
  const contents = getMysteryContents(34401)!;
  render(<BoxJackpots contents={contents} />);
  expect(screen.getByRole("link", { name: "朱闕鈴禧" }).getAttribute("href")).toBe("/items/52056");
  render(<MysteryContentsSection contents={contents} />);
  const rows = [...document.querySelectorAll("tbody tr")].slice(0, 3).map((r) => r.textContent);
  expect(rows[0]).toContain("朱闕鈴禧大獎");
  expect(rows[1]).toContain("悠豚載歲大獎");
  expect(rows[2]).not.toContain("大獎");
});

it("道具來源：販售中的先列，其他收在後面；都沒在賣就照舊", () => {
  const sources = getMysterySources(21706); // 漂浮聖誕襪
  const { unmount } = render(<MysterySourcesSection sources={sources} />);
  const items = [...document.querySelectorAll("li")].map((li) => li.textContent);
  expect(items[0]).toContain("新年鈴禧禮盒");
  expect(items[0]).toContain("販售中");
  expect(items).toHaveLength(new Set(sources.map((s) => s.boxItemId)).size);
  expect(document.body.textContent).toContain(`商城沒在賣的 ${items.length - 1} 種`);
  unmount();
  render(<MysterySourcesSection sources={sources.map((s) => ({ ...s, saleGp: null }))} />);
  expect(document.body.textContent).toContain(`${items.length} 種`);
  expect(document.body.textContent).not.toContain("商城沒在賣的");
});
