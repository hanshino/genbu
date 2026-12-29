import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { SalonClient } from "./salon-client";

const { track, replace } = vi.hoisted(() => ({ track: vi.fn(), replace: vi.fn() }));
vi.mock("@/lib/analytics/track", () => ({ track }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("./doll-preview", () => ({ DollPreview: () => <div />, buildDollLayers: () => [] }));

const look = {
  key: "right:1",
  slot: "right" as const,
  layers: [{ slot: "right" as const, sequence: 1 }],
  offhandLayers: [{ slot: "left" as const, sequence: 1 }],
  icon: null,
  items: [{ itemId: 123, name: "測試武器", isExtra: false }],
  hasImage: true,
};
const props: ComponentProps<typeof SalonClient> = {
  gender: "m",
  slots: [{ slot: "right", label: "武器", sortOrder: 0, replaces: null }],
  counts: { right: 1 },
  heads: [1, 2].map((sequence) => ({ sequence, label: `頭型 ${sequence}`, itemId: sequence })),
  hairColors: [1, 2].map((sequence) => ({ sequence, color: 1, label: "紅色", r: 1, g: 0, b: 0 })),
  initialHair: 0,
  rules: [],
  initialFrames: [1, 2].flatMap((sequence) => [0, 1].map((color) => ({
    slot: "head" as const, sequence, color, dir: 7, action: "wait" as const,
    url: "/test.png", width: 10, height: 10, anchorX: 0, anchorY: 0, points: null,
  }))),
  initialTab: "right",
  initialLooks: [look],
  initialWorn: { right: { itemId: 123, look } },
  defaultWorn: {},
  initialHead: 1,
  defaultHead: 1,
  initialDir: 7,
  initialHand: "r",
  base: {},
};
const label = (text: string) => fireEvent.click(screen.getByLabelText(text));
const option = (name: string) => fireEvent.click(screen.getByRole("option", { name }));
const inGroup = (name: string, text: string) =>
  fireEvent.click(within(screen.getByRole("group", { name })).getByText(text));

beforeEach(() => {
  vi.clearAllMocks();
  render(<SalonClient {...props} />);
});

describe("SalonClient analytics", () => {
  it("還原網址、搜尋、選到原本的值與重設都不記錄", () => {
    const search = screen.getByRole("textbox", { name: "搜尋武器" });
    fireEvent.change(search, { target: { value: "測試" } });
    label("頭型 1");
    label("方向 正面");
    inGroup("性別", "男");
    fireEvent.click(screen.getByRole("button", { name: "重設" }));
    option("不穿武器");
    expect(track).not.toHaveBeenCalled();
  });

  it("每次改變外觀記一筆，只帶控制項與性別；長按與輸入框裡的方向鍵不算", () => {
    label("頭型 2");
    label("髮色：紅色");
    inGroup("武器拿在哪一手", "左手");
    option("測試武器"); // 已穿著：再點一次脫下
    option("測試武器");
    option("不穿武器");
    label("方向 右側");
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowRight", repeat: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "搜尋武器" }), { key: "ArrowLeft" });
    inGroup("性別", "女");
    const calls = "head hair hand right right right dir dir".split(" ").map((c) => [c, "m"]);
    expect(track.mock.calls).toEqual(
      [...calls, ["gender", "f"]].map(([control, gender]) => ["salon_change", { control, gender }]),
    );
    expect(replace).toHaveBeenCalledOnce();
  });

  it("剪貼簿寫入成功才記錄分享，失敗改用 prompt", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    fireEvent.click(screen.getByRole("button", { name: "複製分享連結" }));
    expect(track).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "已複製連結" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/tools/salon?"));
    await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
    expect(track.mock.calls).toEqual([["salon_share", { gender: "m" }]]);
    vi.unstubAllGlobals();
  });
});
