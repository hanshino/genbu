import { expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { track } from "@/lib/analytics/track";
import { createDefaultCharacter } from "@/lib/stat-character";
import { computePanel } from "@/lib/stat-sim";
import type { GameData } from "@/lib/types/stat-sim";
import { DamageTab } from "../damage-tab";

vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));

it("傷害分頁不記錄 hydration 或輸入字元，只記錄選擇、按鈕和 blur commit", async () => {
  const monster = { id: 1, name: "測試怪", level: 1, hp: 100, extraDef: 0, magicDef: 0 };
  const json = async () => ({ skills: [], monsters: [monster] });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json }));
  const data: GameData = { itemsById: {}, enhancementsByPath: {}, passives: [], meridianIds: [] };
  const character = createDefaultCharacter();
  const user = userEvent.setup();
  render(
    <StrictMode>
      <DamageTab character={character} data={data} panel={computePanel(character, data)} />
    </StrictMode>,
  );
  const expectEdits = (...areas: string[]) => {
    expect(vi.mocked(track).mock.calls).toEqual(areas.map((area) => ["statsim_edit", { area }]));
    vi.mocked(track).mockClear();
  };
  await user.type(await screen.findByRole("combobox", { name: "目標怪物" }), "測試");
  expectEdits();
  await user.click(await screen.findByRole("option", { name: /測試怪/ }));
  await user.click(screen.getByRole("button", { name: "加入連段：普攻" }));
  expectEdits("target", "skill");
  for (const [name, value] of [[/^普攻次數/, "12"], [/普攻間隔/, "1.25"]] as const) {
    const input = screen.getByRole("spinbutton", { name });
    await user.clear(input);
    await user.type(input, value);
    expectEdits();
    await user.tab();
    expectEdits("skill");
  }
  const cycle = within(screen.getByRole("region", { name: "循環試算" }));
  await user.click(cycle.getByRole("button", { name: "清空" }));
  expectEdits("skill");
  vi.unstubAllGlobals();
});
