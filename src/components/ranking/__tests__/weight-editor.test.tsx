import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WeightEditor, sliderRangeFor } from "../weight-editor";
import { getPresetById } from "@/lib/scoring";
import { displayableAttributeKeys } from "@/lib/constants/i18n";

it("體力、真氣用細刻度，血量配方的權重落在範圍內且對得上刻度", () => {
  const tank = getPresetById("tank")!.weights;
  for (const key of ["hp", "mp"] as const) {
    const { min, max, step } = sliderRangeFor(key);
    expect(tank[key]).toBeGreaterThanOrEqual(min);
    expect(tank[key]).toBeLessThanOrEqual(max);
    expect(tank[key] / step).toBeCloseTo(Math.round(tank[key] / step), 9);
  }
  expect(sliderRangeFor("str").step).toBe(0.25);
});

it("每個滑桿本身都有名稱（WCAG 4.1.2），群組標題綁到群組上", () => {
  render(<WeightEditor weights={{ str: 2, hp: 0.05 }} onChange={() => {}} />);
  // Base UI 的 range input 是視覺隱藏（clip-path），jsdom 判成不可見、也就不算它的名稱，
  // 所以這裡直接看 input 上的 aria-label；真瀏覽器的無障礙名稱另外用 Chromium 驗。
  const sliders = screen.getAllByRole("slider", { hidden: true });
  expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual(["外功 權重", "體力 權重"]);
  expect(screen.getByRole("group", { name: "權重" })).toBeInTheDocument();
});

it("新增屬性時用它自己的預設權重", () => {
  const added = (key: string) => {
    const onChange = vi.fn();
    // 除了 key 以外全部已加入：「新增屬性」只能加 key
    const rest = displayableAttributeKeys.filter((k) => k !== key).map((k) => [k, 1]);
    const { unmount } = render(
      <WeightEditor weights={Object.fromEntries(rest)} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "新增屬性" }));
    unmount();
    return onChange.mock.calls[0][0][key];
  };
  expect([added("hp"), added("str")]).toEqual([0.05, 1]);
});
