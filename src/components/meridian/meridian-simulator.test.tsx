import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { track } from "@/lib/analytics/track";
import type { MeridianData, UiImage } from "@/lib/types/meridian";
import { MeridianSimulator } from "./meridian-simulator";

vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));

const image: UiImage = {
  iconId: 1, state: "normal", frame: 0, url: "/meridian.png",
  width: 100, height: 100, posX: 0, posY: 0, anchorX: 0, anchorY: 0,
};
const data: MeridianData = {
  channels: [{ channelNo: 1, name: "任脈", tabImage: image, baseImage: image, baseX: 0, baseY: 0 }],
  points: [{
    id: 855, name: "承漿", channelNo: 1, maxLevel: 3, isRoot: true, slot: 1, btnX: 100, btnY: 100,
    levels: [1, 2, 3].map((level) => ({
      level, cost: level === 1 ? null : 10, prob: 100, prereqs: [], stats: [], help: null,
    })),
  }],
  images: {},
};

function setup(query = "") {
  window.history.replaceState(null, "", `/tools/meridian${query}`);
  render(<MeridianSimulator data={data} />, { wrapper: query ? undefined : StrictMode });
  const user = userEvent.setup();
  return {
    user,
    press: async (...names: string[]) => {
      for (const name of names) await user.click(screen.getByRole("button", { name }));
    },
  };
}
const events = () => vi.mocked(track).mock.calls;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(track).mockClear();
});

describe("MeridianSimulator analytics", () => {
  it("規劃模式：從網址還原不記錄；升降級、全滿、清空、分享各記錄一次", async () => {
    const { press } = setup("?p=855.2");
    const tab = screen.getByRole("tab", { name: "規劃模式" });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(track).not.toHaveBeenCalled();
    await press("承漿 升一級", "承漿 降一級", "本脈全滿", "本脈清空", "全滿", "複製分享連結", "清空");
    expect(events()).toEqual([
      ["meridian_point", { action: "add" }],
      ["meridian_point", { action: "remove" }],
      ["meridian_fill", { scope: "channel" }],
      ["meridian_reset", { mode: "plan", scope: "channel" }],
      ["meridian_fill", { scope: "all" }],
      ["meridian_share", { via: "clipboard" }],
      ["meridian_reset", { mode: "plan", scope: "all" }],
    ]);
  });

  it("體驗模式：輸入丹田不記錄；套用、兌換、打通、重來及模式切換記錄事件", async () => {
    const { user, press } = setup();
    const energy = screen.getByRole("spinbutton", { name: "起始丹田" });
    await user.clear(energy);
    await user.type(energy, "123");
    expect(track).not.toHaveBeenCalled();
    await press("套用並重來", "用經驗換", "打通經脈", "重來");
    await user.click(screen.getByRole("tab", { name: "規劃模式" }));
    expect(events()).toEqual([
      ["meridian_reset", { mode: "play" }],
      ["meridian_convert_exp"],
      ["meridian_attempt", { outcome: "success" }],
      ["meridian_reset", { mode: "play" }],
      ["meridian_mode", { mode: "plan" }],
    ]);
  });

  it("滑桿一次調級只記一筆；剪貼簿被拒時改用 prompt 分享", async () => {
    const { user, press } = setup("?p=855.1");
    // jsdom 沒有 layout；Base UI thumb 在量到尺寸前維持 visibility:hidden。
    const group = within(screen.getByRole("group", { name: "承漿 等級" }));
    act(() => group.getByRole("slider", { hidden: true }).focus());
    await user.keyboard("{ArrowRight}");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
    const prompt = vi.spyOn(window, "prompt").mockReturnValue(null);
    await press("複製分享連結");
    expect(events()).toEqual([
      ["meridian_point", { action: "add" }],
      ["meridian_share", { via: "prompt" }],
    ]);
    prompt.mockRestore();
  });
});
