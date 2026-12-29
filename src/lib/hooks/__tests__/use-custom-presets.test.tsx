import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useCustomPresets } from "../use-custom-presets";

beforeEach(() => window.localStorage.clear());

describe("useCustomPresets", () => {
  it("saves and removes entries", () => {
    const { result } = renderHook(() => useCustomPresets());
    act(() =>
      result.current.save({
        name: "My 外功",
        type: "座騎",
        weights: { str: 11, atk: 1 },
      }),
    );
    expect(result.current.presets).toHaveLength(1);
    const { id } = result.current.presets[0];
    act(() => result.current.remove(id));
    expect(result.current.presets).toEqual([]);
  });

  it.each([
    ["not json", "not json"],
    ["非數字的權重", JSON.stringify([{ id: "bad", name: "Bad", type: "座騎", weights: { str: "eleven" } }])],
  ])("壞掉的存檔當成沒有：%s", (_label, raw) => {
    window.localStorage.setItem("genbu.ranking.customPresets", raw);
    expect(renderHook(() => useCustomPresets()).result.current.presets).toEqual([]);
  });
});
