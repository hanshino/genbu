import { runInNewContext } from "node:vm";
import { StrictMode, type ComponentProps } from "react";
import { act, render } from "@testing-library/react";
import Script from "next/script";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPendingEvents, track } from "@/lib/analytics/track";
import { SearchBeacon } from "./search-beacon";
import { UmamiAnalytics } from "./umami";

vi.mock("@/lib/analytics/track", { spy: true });
vi.mock("next/script", () => ({ default: vi.fn(() => null) }));

it("Umami before-send 只丟掉連續同路徑的 pageview，不丟自訂事件", () => {
  const { container } = render(<UmamiAnalytics />);
  const [tracker] = vi.mocked(Script).mock.calls[0];
  expect(tracker).toHaveProperty("data-before-send", "__umamiBeforeSend");
  type Send = (type: string, payload: object) => object | false;
  const window = {
    location: { href: "https://genbu.hanshino.dev/tools/salon" },
    __umamiBeforeSend: undefined as unknown as Send,
  };
  const inline = container.querySelector("script#umami-before-send")!;
  runInNewContext(inline.textContent!, { window, URL });
  const sent = (url: string, type = "event", extra = {}) =>
    window.__umamiBeforeSend(type, { url, ...extra }) !== false;

  expect(sent("https://genbu.hanshino.dev/tools/salon?q=first")).toBe(true);
  expect(sent("/tools/salon?q=next#result")).toBe(false);
  expect(sent("/items", "event", { name: "search_submit" })).toBe(true);
  expect(sent("/items", "event", { name: "" })).toBe(true);
  expect(sent("/items", "performance")).toBe(true);
  expect(sent("/tools/salon#other")).toBe(false); // 上面幾種都不算換頁
  expect(sent("/items?q=極")).toBe(true);
  expect(sent("/tools/salon")).toBe(true);
});

it("Umami 載入前的事件先存著，載入後補送一次", () => {
  render(<UmamiAnalytics />);
  const onLoad = vi.mocked(Script).mock.lastCall![0].onLoad as typeof flushPendingEvents;
  track("login_success", { first_login: true });
  const send = vi.fn();
  vi.stubGlobal("umami", { track: send });
  onLoad();
  onLoad();
  vi.unstubAllGlobals();
  expect(send.mock.calls).toEqual([["login_success", { first_login: true }]]);
});

describe("SearchBeacon", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(track).mockClear();
  });
  afterEach(() => vi.useRealTimers());
  const beacon = (over: Partial<ComponentProps<typeof SearchBeacon>>) => (
    <StrictMode>
      <SearchBeacon scope="items" query="極" hasFilter={false} resultCount={8} {...over} />
    </StrictMode>
  );
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const submit = (query: string, has_filter: boolean, result_count: number) => [
    "search_submit",
    { scope: "items", query, has_filter, result_count },
  ];

  it("輸入停下來才送出最後的查詢；離開頁面就取消", () => {
    const { rerender, unmount } = render(beacon({ query: "四" }));
    advance(1000);
    rerender(beacon({ query: "四極", resultCount: 2 }));
    advance(1499);
    expect(track).not.toHaveBeenCalled();
    advance(1);
    expect(vi.mocked(track).mock.calls).toEqual([submit("四極", false, 2)]);
    rerender(beacon({ query: "五" }));
    advance(1000);
    unmount();
    advance(1500);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("沒結果時多送一筆且不重複；空搜尋不送，只有篩選時只送 submit", () => {
    const { rerender } = render(beacon({ query: " ", resultCount: 0 }));
    advance(1500);
    expect(track).not.toHaveBeenCalled();
    rerender(beacon({ query: " ", hasFilter: true, resultCount: 0 }));
    advance(1500);
    rerender(beacon({ query: " 極 ", resultCount: 0 }));
    advance(1500);
    rerender(beacon({ resultCount: 0 }));
    advance(1500);
    expect(vi.mocked(track).mock.calls).toEqual([
      submit("", true, 0),
      submit("極", false, 0),
      ["search_no_result", { scope: "items", query: "極" }],
    ]);
  });
});
