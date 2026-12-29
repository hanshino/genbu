import { useState } from "react";
import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EnhanceInput } from "@/components/items/enhance-input";

function Harness({ initial }: { initial: string[] }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <EnhanceInput value={value} onChange={setValue} />
      <output data-testid="value">{value.join(",")}</output>
    </>
  );
}
function setup(...initial: string[]) {
  const user = userEvent.setup();
  render(<Harness initial={initial} />);
  return {
    user,
    type: (text: string) => user.type(screen.getByRole("combobox", { name: "強化屬性" }), text),
    value: () => screen.getByTestId("value").textContent,
  };
}

it("屬性名加數值可點選或按 Enter 成標籤，存的是屬性 key；移除鈕拿掉對應的標籤", async () => {
  const { user, type, value } = setup();
  await type("內勁8");
  await user.click(await screen.findByRole("option", { name: "內勁 +8" }));
  await type("閃躲7{Enter}");
  expect(value()).toBe("matk:8,dodge:7");
  await user.click(screen.getAllByRole("button")[0]);
  expect(value()).toBe("dodge:7");
});

it("只打屬性名時提示要補數值；認不得的屬性不會硬存成標籤", async () => {
  const { user, type, value } = setup();
  await type("內");
  expect(screen.queryAllByRole("option")).toHaveLength(0);
  expect(await screen.findByText(/內勁、內力/)).toBeInTheDocument();
  await user.keyboard("{Backspace}香蕉9{Enter}");
  expect(value()).toBe("");
});

it("選過的屬性不再出現在建議裡", async () => {
  const { type } = setup("matk:8");
  await type("內6");
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["內力 +6"]);
});
