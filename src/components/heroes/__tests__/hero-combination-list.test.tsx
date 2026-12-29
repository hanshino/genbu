import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { HeroCombinationList } from "../hero-combination-list";
import type { HeroCombination } from "@/lib/types/hero";

const none = { mp: 0, matk: null, def: null, mdef: null, dodge: null, hit: null };
const combo: HeroCombination = {
  id: 1,
  name: "酸酸甜甜",
  help: "組合加成說明",
  heroCount: 2,
  members: [
    { slot: 1, heroId: 13, name: "夥伴英雄" },
    { slot: 2, heroId: 1, name: "本頁英雄" },
  ],
  bonus: { ...none, hp: 4170, atk: 155 },
};

it("只列有值的加成；標出本頁英雄、其他成員連到英雄頁；沒有組合時顯示空狀態", () => {
  const { container, rerender } = render(
    <HeroCombinationList combinations={[combo]} currentHeroId={1} />,
  );
  expect(container).toHaveTextContent("4,170");
  // 0 與 null 都不該出現，避免缺值被讀成加成為零
  for (const label of ["真氣", "內勁", "命中"]) expect(container).not.toHaveTextContent(label);
  expect(container).toHaveTextContent("本頁英雄（本頁）");
  expect(screen.getByRole("link", { name: "夥伴英雄" })).toHaveAttribute("href", "/heroes/13");
  rerender(<HeroCombinationList combinations={[]} currentHeroId={1} />);
  expect(container).toHaveTextContent("沒有相惜組合");
});
