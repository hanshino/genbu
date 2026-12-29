import { it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HeroTeamBuilder } from "../hero-team-builder";
import type { HeroTeamResult } from "@/lib/hero-team-optimizer";
import type { HeroCombination } from "@/lib/types/hero";

/**
 * 錄下每一次 render 實際傳進結果卡的 result。
 * jsdom 下 DOM 在事件結束前就 settle，事後檢查會漏掉 useDeferredValue 的 pending 幀，
 * 因此改在 render 邊界攔截。
 */
const renderedResults: HeroTeamResult[] = [];
vi.mock("@/components/heroes/hero-team-result-card", async () => {
  const actual = await vi.importActual<typeof import("../hero-team-result-card")>(
    "../hero-team-result-card",
  );
  return {
    ...actual,
    HeroTeamResultCard: (props: Parameters<typeof actual.HeroTeamResultCard>[0]) => {
      renderedResults.push(props.result);
      return actual.HeroTeamResultCard(props);
    },
  };
});
beforeEach(() => {
  renderedResults.length = 0;
});

const heroes = ["甲英雄", "乙英雄", "丙英雄", "丁英雄"].map((name, i) => ({
  id: i + 1,
  groupId: "1",
  name,
  starUp: 100,
  combinationCount: 1,
}));
const combo = (id: number, name: string, memberIds: number[], hp: number | null, atk = 0) =>
  ({
    id,
    name,
    help: "",
    heroCount: memberIds.length,
    members: memberIds.map((heroId, i) => ({ slot: i + 1, heroId, name: heroes[heroId - 1].name })),
    bonus: { hp, atk, mp: null, matk: null, def: null, mdef: null, dodge: null, hit: null },
  }) as HeroCombination;

const combinations = [
  combo(1, "甲乙同心", [1, 2], 500),
  combo(2, "乙丙相惜", [2, 3], 300),
  combo(3, "丙丁夜話", [3, 4], null, 90),
];
const rivals = [combo(1, "甲乙同心", [1, 2], 500), combo(2, "甲丙同心", [1, 3], 900)];

function setup(combos = combinations) {
  const user = userEvent.setup();
  render(<HeroTeamBuilder heroes={heroes} combinations={combos} />);
  const radio = (name: string | RegExp) => user.click(screen.getByRole("radio", { name }));
  /** 打開名冊勾選或取消勾選 */
  const toggle = async (...names: string[]) => {
    await user.click(screen.getAllByRole("button", { name: "管理可使用英雄" })[0]);
    for (const name of names)
      await user.click(await screen.findByRole("checkbox", { name: new RegExp(name) }));
    await user.click(screen.getByRole("button", { name: "完成" }));
  };
  return { user, radio, toggle };
}

it("預設用全部英雄、以體力為目標；明細分開列出含主英雄與相惜英雄彼此的連結", async () => {
  const { user } = setup();
  // 甲 + 乙丙：甲乙同心(500) + 乙丙相惜(300)
  expect((await screen.findAllByText("+800")).length).toBeGreaterThan(0);
  expect(screen.getByTestId("hero-team-results")).toHaveAttribute("aria-busy", "false");
  for (const name of ["可使用英雄範圍", "目標屬性", "相惜英雄數量"])
    expect(screen.getByRole("radiogroup", { name })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "主英雄" })).toBeInTheDocument();

  await user.click(screen.getAllByRole("button", { name: /展開啟動連結明細/ })[0]);
  expect(screen.getByText(/含主英雄的連結（1）/)).toBeInTheDocument();
  expect(screen.getByText(/相惜英雄彼此連結（1）/)).toBeInTheDocument();
});

it("切換目標屬性會重排，中間任何一幀都不出現舊目標的結果", async () => {
  const { radio } = setup();
  await screen.findAllByText("+800");
  renderedResults.length = 0;
  await radio("物攻");
  expect((await screen.findAllByText("+90")).length).toBeGreaterThan(0);
  expect(renderedResults.length).toBeGreaterThan(0);
  expect(renderedResults.filter((r) => r.targetScore === 800)).toEqual([]);
});

it("人數足夠但湊不出完整連結時，顯示的不是「英雄不足」", async () => {
  const { radio } = setup([combo(9, "孤例", [1, 2, 3, 4], 10)]);
  await radio("1 位");
  expect(await screen.findByText("沒有可完整啟動的連結")).toBeInTheDocument();
  expect(screen.queryByText("可使用英雄不足")).toBeNull();
});

it("受限模式：只用勾選的英雄；未持有的只出現在建議，切回全部可用後建議消失", async () => {
  const { radio, toggle } = setup(rivals);
  await radio(/只用我勾選的英雄/);
  await radio("1 位");
  expect(await screen.findByText("可使用英雄不足")).toBeInTheDocument();
  expect(screen.queryByText("沒有可完整啟動的連結")).toBeNull();

  await toggle("乙英雄");
  expect((await screen.findAllByText("+500")).length).toBeGreaterThan(0);
  expect(screen.queryByText("可使用英雄不足")).toBeNull();
  expect(screen.queryByText("+900")).toBeNull();
  expect(screen.getByText("再多一位會更好")).toBeInTheDocument();
  expect(screen.getByText(/可解鎖：甲丙同心/)).toBeInTheDocument();
  expect(screen.getByText("+400")).toBeInTheDocument();

  await radio(/全部 4 位皆可用/);
  await waitFor(() => expect(screen.queryByText("再多一位會更好")).toBeNull());
});

it("取消勾選已使用的英雄後，中間任何一幀都不再出現該英雄", async () => {
  const { user, radio, toggle } = setup(rivals);
  await radio(/只用我勾選的英雄/);
  await radio("1 位");
  await toggle("乙英雄", "丙英雄");
  const companions = () => renderedResults.flatMap((r) => r.companionIds);
  await waitFor(() => expect(companions()).toContain(3));

  // 開啟名冊本身不改設定，從「取消勾選」那一刻才開始錄
  await user.click(screen.getAllByRole("button", { name: "管理可使用英雄" })[0]);
  const checkbox = await screen.findByRole("checkbox", { name: /丙英雄/ });
  renderedResults.length = 0;
  await user.click(checkbox);
  await waitFor(() => expect(companions()).toContain(2));
  expect(companions()).not.toContain(3);
});
