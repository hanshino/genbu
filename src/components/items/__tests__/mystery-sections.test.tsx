import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BoxJackpots, MysteryContentsSection, MysterySourcesSection } from "../mystery-sections";
import { getMysteryContents, getMysterySources } from "@/lib/queries/mystery";

const contentsOf = (id: number) => <MysteryContentsSection contents={getMysteryContents(id)} />;
const expand = () =>
  fireEvent.click(screen.getByRole("button", { name: /^開啟可能獲得(?!.*說明)/ }));

it("寶箱內容：先列 10 項、可全部展開、可搜尋", () => {
  const n = getMysteryContents(32403)!.entries.length;
  const { container } = render(contentsOf(32403));
  // 區塊預設收合，但內容（含超過上限的列）仍在 DOM 裡
  expect(container.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(n);
  expand();
  expect(screen.getAllByRole("row")).toHaveLength(11);
  fireEvent.click(screen.getByRole("button", { name: `顯示全部 ${n} 項` }));
  expect(screen.getAllByRole("row")).toHaveLength(n + 1);
  fireEvent.change(screen.getByLabelText("搜尋寶箱內容"), { target: { value: "zzz" } });
  expect(screen.getByText(/找不到符合/)).toBeInTheDocument();
});

it("巢狀箱可再展開；未公開、數量分布、官方公告來源各有說明", () => {
  const { container, rerender } = render(contentsOf(24059));
  expand();
  fireEvent.click(screen.getByRole("button", { name: /展開內容/ }));
  expect(screen.getAllByRole("table")).toHaveLength(2);
  rerender(contentsOf(32862));
  expect(container).toHaveTextContent("客戶端資料未公開");
  rerender(contentsOf(24066));
  expect(container).toHaveTextContent("每次開出 2–4 樣");
  rerender(contentsOf(34401));
  fireEvent.click(screen.getByRole("button", { name: "開啟可能獲得（隨機）說明" }));
  expect(document.body).toHaveTextContent(/官方網站 \d{4}-\d{2}-\d{2} 的公告/);
  rerender(<MysterySourcesSection sources={getMysterySources(24980)} />);
  expect(container).toHaveTextContent("×1–120");
});

it("禮盒頁列出大獎，內容表把大獎排最上面", () => {
  const contents = getMysteryContents(34401)!;
  const { container } = render(<BoxJackpots contents={contents} />);
  const jackpots = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  expect(jackpots.length).toBeGreaterThan(0);
  render(contentsOf(34401));
  const rows = [...document.querySelectorAll("tbody tr")];
  const marked = rows.map((r) => r.textContent!.includes("大獎"));
  expect(marked.lastIndexOf(true)).toBe(jackpots.length - 1);
  expect(marked.slice(0, jackpots.length)).not.toContain(false);
});

it("道具來源：販售中的先列，其他收在後面；都沒在賣就照舊", () => {
  const sources = getMysterySources(21706); // 漂浮聖誕襪
  const onSale = sources.map((s, i) => ({ ...s, saleGp: i === sources.length - 1 ? 99 : null }));
  const { container, rerender } = render(<MysterySourcesSection sources={onSale} />);
  const items = container.querySelectorAll("li");
  expect(items[0]).toHaveTextContent("販售中");
  expect(container).toHaveTextContent(`商城沒在賣的 ${items.length - 1} 種`);
  rerender(<MysterySourcesSection sources={sources.map((s) => ({ ...s, saleGp: null }))} />);
  expect(container).toHaveTextContent(`${items.length} 種`);
  expect(container).not.toHaveTextContent("商城沒在賣的");
});
