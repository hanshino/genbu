import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WeightEditor, sliderRangeFor } from "../weight-editor";
import { getPresetById } from "@/lib/scoring";
import { displayableAttributeKeys } from "@/lib/constants/i18n";

describe("sliderRangeFor", () => {
  it("體力、真氣用細刻度，血量配方的權重落在範圍內且對得上刻度", () => {
    const tank = getPresetById("tank")!.weights;
    for (const key of ["hp", "mp"] as const) {
      const r = sliderRangeFor(key);
      expect(r.step).toBe(0.01);
      expect(tank[key]).toBeGreaterThanOrEqual(r.min);
      expect(tank[key]).toBeLessThanOrEqual(r.max);
      // 0.07 / 0.01 是整數刻度（容許浮點誤差）
      expect(Math.abs(tank[key] / r.step - Math.round(tank[key] / r.step))).toBeLessThan(1e-9);
    }
  });

  it("其他屬性維持原本的 -2..15、0.25 刻度", () => {
    expect(sliderRangeFor("str")).toMatchObject({ min: -2, max: 15, step: 0.25, initial: 1 });
  });
});

describe("WeightEditor", () => {
  it("每個滑桿本身都有名稱（WCAG 4.1.2），群組標題綁到群組上", () => {
    render(<WeightEditor weights={{ str: 2, hp: 0.05 }} onChange={() => {}} />);
    // Base UI 的 range input 是視覺隱藏（clip-path），jsdom 判成不可見、也就不算它的名稱，
    // 所以這裡直接看 input 上的 aria-label；真瀏覽器的無障礙名稱另外用 Chromium 驗。
    const sliders = screen.getAllByRole("slider", { hidden: true });
    expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual(["外功 權重", "體力 權重"]);
    expect(screen.getByRole("group", { name: "權重" })).toBeTruthy();
  });

  it.each([
    ["hp", 0.05],
    ["str", 1],
  ])("新增屬性（%s）時用它自己的預設權重 %s", (key, expected) => {
    const onChange = vi.fn();
    // 除了 key 以外全部已加入：「新增屬性」只能加 key
    const weights = Object.fromEntries(
      displayableAttributeKeys.filter((k) => k !== key).map((k) => [k, 1]),
    );
    render(<WeightEditor weights={weights} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "+ 新增屬性" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0][key]).toBe(expected);
  });
});
