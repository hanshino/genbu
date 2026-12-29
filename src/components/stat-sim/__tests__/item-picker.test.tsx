import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ItemPicker } from "../item-picker";
import {
  EQUIP_SLOTS,
  type EquipSlot,
  type EquippedItem,
  type GameData,
} from "@/lib/types/stat-sim";

const helmet = { level: 1, typeName: "HELMET", slotHint: ["cap" as const], strongPathId: null };
type Recipe = NonNullable<GameData["socketRecipes"]>[number];
const recipe = (id: number, name: string, ...effects: Recipe["effects"]) => [
  id,
  { id, name, effects },
];
const eff = (stat: "atk" | "def" | "hit", ...ranges: [number, number][]) => ({ stat, ranges });

const data: GameData = {
  itemsById: {
    601: {
      ...helmet,
      id: 601,
      name: "聖龍盔",
      stats: {},
      strongPathId: 1,
      randomOptions: [
        { attribute: "命中", ...eff("hit", [50, 85]) },
        { attribute: "防禦", ...eff("def", [55, 100], [101, 165]) },
      ],
      randomCount: [0, 1],
      socketCount: 2,
      socketMin: 1,
      socketCategory: 1,
    },
    602: { ...helmet, id: 602, name: "布帽", stats: { def: 2 } },
    603: {
      ...helmet,
      id: 603,
      name: "五行冠",
      stats: {},
      randomOptions: [{ attribute: "命中", ...eff("hit", [1, 9]) }],
      randomCount: [1, 1],
      socketCount: 1,
      socketMin: 1,
    },
  },
  enhancementsByPath: { 1: { maxLevel: 2, levels: [{}, { def: 10 }, { def: 20, hp: 50 }] } },
  passives: [],
  meridianIds: [],
  socketRecipes: Object.fromEntries([
    recipe(10, "獵人強化裝備", eff("hit", [7, 7])),
    recipe(11, "吉魂珠強化", eff("atk", [25, 30], [10, 14], [15, 19], [20, 24])),
    recipe(12, "玄武魂珠強化", eff("atk", [10, 30]), eff("def", [5, 9])),
    recipe(13, "獵人小真元強化", eff("hit", [7, 7])),
    recipe(14, "赤血巨蠍強化裝備", eff("atk", [30, 30])),
    recipe(15, "幽靈侍衛強化裝備", eff("def", [11, 11])),
    // 不在這個類別：舊存檔仍要能顯示
    recipe(90, "絕版魂石", eff("hit", [3, 3])),
  ]),
  socketRecipeIdsByCategory: { 1: [10, 11, 12, 13, 14, 15] },
};

const fresh = (extra: Partial<EquippedItem> = {}): EquippedItem => ({
  itemId: 601,
  enhancementLevel: 0,
  manualBonuses: {},
  ...extra,
});

function setup(cap: EquippedItem) {
  const user = userEvent.setup();
  const onApply = vi.fn<(slot: EquipSlot, value: EquippedItem | null) => void>();
  const onClose = vi.fn();
  const empty = Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null]));
  render(
    <ItemPicker
      slot="cap"
      data={data}
      equipment={{ ...empty, cap } as Record<EquipSlot, EquippedItem | null>}
      onSlotChange={() => {}}
      onClose={onClose}
      onApply={onApply}
    />,
  );
  const click = (role: string, name: string | RegExp) =>
    user.click(screen.getByRole(role, { name }));
  const pick = async (combobox: string, option: string) => {
    await click("combobox", combobox);
    await user.click(await screen.findByRole("option", { name: option }));
  };
  /** 打開第 N 槽的配方選單，回傳 popup 內的查詢工具。 */
  const openRecipes = async (slot: string) => {
    await click("combobox", `${slot}配方`);
    return within(await screen.findByLabelText(`${slot}配方清單`));
  };
  const pickRecipe = async (slot: string, stem: string) => {
    const pop = await openRecipes(slot);
    await user.click(pop.getByRole("option", { name: new RegExp(`^${stem}`) }));
  };
  const retype = async (name: string, value: string) => {
    await user.clear(screen.getByRole("textbox", { name }));
    await user.type(screen.getByRole("textbox", { name }), value);
  };
  const apply = async () => {
    await click("button", "套用");
    return onApply.mock.lastCall?.[1];
  };
  return { user, onApply, onClose, click, pick, openRecipes, pickRecipe, retype, apply };
}
const region = (name: string) => within(screen.getByRole("region", { name }));

describe("ItemPicker 裝備編輯", () => {
  it("隨機素質：勾選預填最小值、超出範圍擋住套用，修正後寫入 randomRolls", async () => {
    const { click, pick, retype, apply } = setup(fresh());
    const hit = screen.getByRole("textbox", { name: "命中數值" });
    expect(hit).toBeDisabled();
    expect(screen.getByText("55–165")).toBeInTheDocument(); // 相連區段合併

    await click("checkbox", /^命中/);
    expect(hit).toHaveValue("50");
    await retype("命中數值", "92");
    expect(hit).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("需介於 50–85")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "套用" })).toBeDisabled();
    expect(region("本件合計").getByText("數值待修正")).toBeInTheDocument();

    await retype("命中數值", "72");
    await pick("強化等級", "+2");
    expect(await apply()).toEqual(
      fresh({ enhancementLevel: 2, randomRolls: [{ attribute: "命中", value: 72 }] }),
    );
  });

  it("插槽：多屬性可選、固定效果唯讀、隨機填值顯示檔位，合計列出來源", async () => {
    const { pick, pickRecipe, retype, apply } = setup(
      fresh({ randomRolls: [{ attribute: "命中", value: 72 }] }),
    );
    // 多屬性配方：換屬性會重填該屬性的最小值
    await pickRecipe("第 1 槽", "玄武魂珠");
    expect(screen.getByRole("textbox", { name: "第 1 槽數值" })).toHaveValue("10");
    await pick("第 1 槽屬性", "防禦");
    expect(screen.getByRole("textbox", { name: "第 1 槽數值" })).toHaveValue("5");
    await pickRecipe("第 1 槽", "獵人");
    expect(screen.queryByRole("textbox", { name: "第 1 槽數值" })).toBeNull();
    await pickRecipe("第 2 槽", "吉魂珠");
    expect(screen.getByRole("textbox", { name: "第 2 槽數值" })).toHaveValue("10");
    await retype("第 2 槽數值", "22");
    expect(screen.getByText("20–24（目前）")).toBeInTheDocument();
    expect(region("本件合計").getByText("隨機 72 ＋ 插槽 7")).toBeInTheDocument();
    expect((await apply())?.sockets).toEqual([
      { recipeId: 10, stat: "hit", value: 7 },
      { recipeId: 11, stat: "atk", value: 22 },
    ]);
  });

  it("換成別件裝備會清掉舊件的內容，挑回原件則還原；舊版手動合計可清除", async () => {
    const randomRolls = [{ attribute: "命中", value: 60 }];
    const { click, apply } = setup(fresh({ manualBonuses: { atk: 40 }, randomRolls }));
    await click("option", "布帽");
    expect(screen.queryByRole("region", { name: "隨機素質" })).toBeNull();
    expect(screen.queryByText(/舊版手動合計/)).toBeNull();
    expect(await apply()).toEqual(fresh({ itemId: 602 }));

    await click("option", "聖龍盔");
    expect(screen.getByRole("textbox", { name: "命中數值" })).toHaveValue("60");
    expect(screen.getByText(/舊版手動合計（物攻 \+40）/)).toBeInTheDocument();
    await click("button", "清除舊合計");
    expect(await apply()).toEqual(fresh({ randomRolls }));
  });

  it("條數提示：勾太多只提醒、不擋套用", async () => {
    const { click, apply } = setup(fresh());
    expect(region("隨機素質").getByText(/會出現 0–1 條/)).toBeInTheDocument();
    expect(region("插槽").getByText(/有 1–2 個插槽/)).toBeInTheDocument();
    expect(region("隨機素質").queryByRole("status")).toBeNull();
    await click("checkbox", /^命中/);
    await click("checkbox", /^防禦/);
    expect(region("隨機素質").getByRole("status")).toHaveTextContent("超過這件最多 1 條");
    expect((await apply())?.randomRolls).toHaveLength(2);
  });

  it("固定條數：少勾時提示；取消不會套用草稿", async () => {
    const { click, onApply, onClose } = setup(fresh({ itemId: 603 }));
    expect(region("隨機素質").getByText(/固定出現 1 條/)).toBeInTheDocument();
    expect(region("隨機素質").getByRole("status")).toHaveTextContent("這件應該有 1 條");
    await click("checkbox", /^命中/);
    expect(region("隨機素質").queryByRole("status")).toBeNull();
    await click("button", "取消");
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe("插槽配方選單", () => {
  const texts = (options: HTMLElement[]) => options.map((o) => o.textContent);

  it("同怪物、效果相同的配方合併成一筆，舊存檔的配方 id 也能顯示", async () => {
    const { openRecipes } = setup(
      fresh({
        sockets: [
          { recipeId: 13, stat: "hit", value: 7 },
          { recipeId: 90, stat: "hit", value: 3 },
        ],
      }),
    );
    expect(screen.getByRole("combobox", { name: "第 2 槽配方" })).toHaveTextContent("絕版魂石");
    const pop = await openRecipes("第 1 槽");
    const hunter = pop.getByRole("option", { name: /^獵人/ });
    expect(hunter).toHaveTextContent("小真元強化／強化裝備");
    expect(hunter).toHaveAttribute("aria-selected", "true");
    expect(pop.getByTestId("recipe-count")).toHaveTextContent("全部 · 5 筆");
  });

  it("屬性 chip 篩選後依數值排序；搜尋怪物或屬性，查無結果時保留搜尋框與 chip", async () => {
    const { openRecipes, user } = setup(fresh());
    const pop = await openRecipes("第 1 槽");
    const chips = within(pop.getByRole("group", { name: "屬性篩選" }));
    expect(texts(chips.getAllByRole("button"))).toEqual(["全部", "物攻", "命中", "防禦"]);
    await user.click(chips.getByRole("button", { name: "物攻" }));
    expect(pop.getByTestId("recipe-count")).toHaveTextContent("物攻 · 3 筆");
    expect(texts(pop.getAllByRole("option"))[1]).toBe("赤血巨蠍僅強化裝備物攻 +30");

    await user.click(chips.getByRole("button", { name: "全部" }));
    const search = pop.getByRole("combobox", { name: "搜尋配方" });
    await user.type(search, "幽靈");
    expect(texts(pop.getAllByRole("option"))).toEqual([
      "空槽不插配方",
      "幽靈侍衛僅強化裝備防禦 +11",
    ]);
    await user.clear(search);
    await user.type(search, "防禦");
    expect(pop.getAllByRole("option")).toHaveLength(3); // 空槽、幽靈侍衛、玄武魂珠
    await user.clear(search);
    await user.type(search, "麒麟");
    expect(pop.getByText(/找不到符合的配方/)).toBeInTheDocument();
    expect(pop.getByRole("group", { name: "屬性篩選" })).toBeInTheDocument();
  });

  it("鍵盤：方向鍵移動、Enter 選取；Esc 只關選單，不關整個視窗", async () => {
    const { openRecipes, user, apply } = setup(fresh());
    const closed = (slot: string) =>
      waitFor(() => expect(screen.queryByLabelText(`${slot}配方清單`)).toBeNull());
    await openRecipes("第 1 槽");
    await user.keyboard("獵人{ArrowDown}{ArrowDown}{Enter}");
    await closed("第 1 槽");
    await openRecipes("第 2 槽");
    await user.keyboard("{Escape}");
    await closed("第 2 槽");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect((await apply())?.sockets).toEqual([{ recipeId: 10, stat: "hit", value: 7 }, null]);
  });
});
