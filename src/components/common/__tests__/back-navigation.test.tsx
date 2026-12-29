import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

let pathname = "/items";
const back = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ back }),
}));

/** 依序走過 from（null 表示從站外直接進來）→ /items/1，回傳點連結後瀏覽器會不會照 href 走。 */
async function visit(from: string | null) {
  // nav-history 用 module 層變數記錄，每個測試重新載入才是乾淨狀態
  vi.resetModules();
  const { NavigationTracker } = await import("@/lib/nav-history");
  const { BackLink } = await import("../back-link");
  const { DetailBreadcrumb } = await import("../detail-breadcrumb");
  const go = (path: string) => {
    pathname = path;
    window.history.replaceState(null, "", path);
  };
  const page = () => (
    <>
      <NavigationTracker />
      <BackLink href="/items" />
      <DetailBreadcrumb parent={{ href: "/items", label: "道具" }} current="血風刃" />
    </>
  );
  go(from ?? "/items/1");
  const { rerender } = render(page());
  go("/items/1");
  rerender(page());
  return (name: string) => fireEvent.click(screen.getByRole("link", { name }));
}

beforeEach(() => {
  back.mockReset();
  const value = "https://www.google.com/";
  Object.defineProperty(document, "referrer", { value, configurable: true });
});

it("從站外直接進詳情頁：返回連結走 href，不會 history.back() 離開網站", async () => {
  const follows = await visit(null);
  expect(follows("返回上一頁")).toBe(true);
  expect(back).not.toHaveBeenCalled();
});

it("從列表點進詳情：麵包屑的列表連結 history.back() 還原篩選", async () => {
  const follows = await visit("/items?type=SWORD");
  expect(follows("道具")).toBe(false);
  expect(back).toHaveBeenCalledTimes(1);
  expect(screen.getByText("血風刃")).toHaveAttribute("aria-current", "page");
});

it("從其他詳情頁過來：麵包屑直接連到列表，不是倒回上一頁", async () => {
  const follows = await visit("/monsters/5");
  expect(follows("道具")).toBe(true);
  expect(back).not.toHaveBeenCalled();
});
