import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { Blob as NodeBlob } from "node:buffer";
import { deflateRawSync } from "node:zlib";
import { CompressionStream, DecompressionStream } from "node:stream/web";
import userEvent from "@testing-library/user-event";
import { StatSimClient } from "../stat-sim-client";
import type { GameData, UiControl, UiWindowLayout } from "@/lib/types/stat-sim";
import { EQUIP_SLOTS } from "@/lib/types/stat-sim";
import { track } from "@/lib/analytics/track";

vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));

const ctrl = (ctrlId: number, x: number, y: number, over: Partial<UiControl>): UiControl => ({
  ctrlId,
  class: "STATIC",
  x,
  y,
  width: 28,
  height: 15,
  title: null,
  field: null,
  comment: null,
  color: "#000000",
  iconUrl: null,
  ...over,
});
/** 只留測試用得到的控制項，座標取自真實 ui_controls。 */
const attribute: UiWindowLayout = {
  window: "Attribute",
  name: "基本屬性",
  width: 400,
  height: 162,
  backgroundUrl: "/attr.png",
  controls: [
    ctrl(6, 215, 29, { class: "BUTTON", iconUrl: "/up.png" }),
    ctrl(214, 158, 28, { title: "外功" }),
    ctrl(222, 350, 48, { title: "屬性點" }),
    ctrl(223, 153, 86, { title: "物攻" }),
    ctrl(264, 184, 28, { field: "外功" }),
    ctrl(819, 230, 28, { field: "外功+" }),
    ctrl(948, 351, 64, { field: "屬性點" }),
    ctrl(949, 188, 86, { field: "物攻" }),
  ],
};
const equipment: UiWindowLayout = {
  window: "accoutrements_A",
  name: "裝備欄",
  width: 200,
  height: 318,
  backgroundUrl: "/eq.png",
  equipSlots: [{ slot: "cap", label: "帽子", ctrlId: 292, x: 36, y: 26, width: 40, height: 40 }],
  controls: [ctrl(292, 36, 26, { class: "BUTTON", comment: "BTN-8-N-帽子" })],
};

type Passive = GameData["passives"][number];
const passive = (id: number, name: string, group: Passive["group"], over: Partial<Passive>) => ({
  id,
  name,
  group,
  clan: null,
  maxLevel: 3,
  learnLevels: [0, -1, -1, -1],
  iconUrl: null,
  cumulative: [{}, { str: 1 }, { str: 2 }, { str: 3 }],
  ...over,
});
const data: GameData = {
  itemsById: {
    501: {
      id: 501,
      name: "測試帽",
      level: 10,
      typeName: "HELMET",
      slotHint: ["cap"],
      iconUrl: null,
      stats: { str: 5 },
      strongPathId: null,
    },
  },
  enhancementsByPath: {},
  meridianIds: [],
  passives: [
    // 惡人谷（預設角色）的主門派技能，Lv1 就能學滿
    passive(13, "測試刀法", "main", {
      clan: "CLASS_BAD",
      maxLevel: 2,
      learnLevels: [0, 1, 1],
      cumulative: [{}, { atk: 4 }, { atk: 8 }],
    }),
  ],
};

beforeEach(() => {
  vi.mocked(track).mockClear();
  localStorage.clear();
  window.history.replaceState(null, "", "/tools/stat-sim");
});
afterEach(() => vi.unstubAllGlobals());

const STORE = "genbu.characters";
const store = () => JSON.parse(localStorage.getItem(STORE)!);
const saved = () => store().characters[0];
/** 斷言到目前為止只記了這些事件，並清空重新計。 */
const expectTracked = (...calls: unknown[][]) => {
  expect(vi.mocked(track).mock.calls).toEqual(calls);
  vi.mocked(track).mockClear();
};
const edit = (area: string) => ["statsim_edit", { area }];
const button = (name: string | RegExp) => screen.getByRole("button", { name });

async function setup(gameData = data) {
  const user = userEvent.setup();
  render(<StatSimClient data={gameData} windows={{ attribute, equipment }} />, {
    wrapper: StrictMode,
  });
  await screen.findByTestId("source-total");
  const equipHat = async (action: "套用" | "卸下") => {
    await user.click(button(/^帽子：/));
    const dialog = within(await screen.findByRole("dialog"));
    if (action === "套用") await user.click(dialog.getByRole("option", { name: "測試帽" }));
    await user.click(dialog.getByRole("button", { name: action }));
  };
  return { user, equipHat };
}

describe("StatSimClient 匯入", () => {
  function importCode() {
    vi.stubGlobal("Blob", NodeBlob);
    vi.stubGlobal("CompressionStream", CompressionStream);
    vi.stubGlobal("DecompressionStream", DecompressionStream);
    const payload = {
      v: 1,
      app: "proto",
      at: "2026-10-03T00:00:00Z",
      name: "匯入測試",
      sect: 2,
      level: 1,
      bare: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
      remainingPoints: 6,
      equipment: Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, null])),
      skills: { 13: 1, 855: 3 },
      panel: { attributes: { str: 1 }, hp: 100 },
    };
    return `TTHOL1.${deflateRawSync(JSON.stringify(payload)).toString("base64url")}`;
  }
  async function paste(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.click(button("匯入"));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("貼上匯入字串"), { target: { value } });
    await user.click(dialog.getByRole("button", { name: "匯入" }));
  }

  it("貼上：新增一隻角色並顯示結果與面板對照，切換角色時隱藏", async () => {
    const code = importCode();
    const { user } = await setup({ ...data, meridianIds: [855] });
    await paste(user, code);
    await screen.findByRole("region", { name: "匯入結果" });
    expectTracked(["statsim_import", { ok: true, via: "paste" }]);
    expect(screen.getByRole("region", { name: "遊戲當時面板 vs 目前模擬" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "在經脈模擬器開啟" });
    expect(link).toHaveAttribute("href", "/tools/meridian?p=855.3");
    expect(store().characters).toHaveLength(2);
    expect(store().activeCharacterId).toBe(store().characters[1].id);
    await user.click(button(/新角色.*Lv1/));
    expect(screen.queryByRole("region", { name: /匯入結果|遊戲當時面板/ })).toBeNull();
  });

  it("hash：StrictMode 下只匯入一次，清除 fragment 並保留 path/query", async () => {
    window.history.replaceState(null, "", `/tools/stat-sim?keep=1#import=${importCode()}`);
    await setup();
    await screen.findByRole("region", { name: "匯入結果" });
    await waitFor(() => expect(store().characters).toHaveLength(2));
    expect(window.location.href).toMatch(/\/tools\/stat-sim\?keep=1$/);
    expectTracked(["statsim_import", { ok: true, via: "hash" }]);
  });

  it("貼上失敗：保留原角色與輸入內容", async () => {
    const { user } = await setup();
    const before = localStorage.getItem(STORE);
    await paste(user, "TTHOL2.invalid");
    expect(await screen.findByRole("alert")).toHaveTextContent("格式版本是 v2，請更新網站");
    expect(screen.getByLabelText("貼上匯入字串")).toHaveValue("TTHOL2.invalid");
    expect(localStorage.getItem(STORE)).toBe(before);
    expectTracked(["statsim_import", { ok: false, via: "paste" }]);
  });

  it("hash 失敗：開啟預填對話框，空清單不新增角色", async () => {
    const empty = { version: 1, activeCharacterId: null, characters: [] };
    localStorage.setItem(STORE, JSON.stringify(empty));
    window.history.replaceState(null, "", "/tools/stat-sim#import=TTHOL2.invalid");
    render(<StatSimClient data={data} windows={{ attribute, equipment }} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("格式版本是 v2");
    expect(screen.getByLabelText("貼上匯入字串")).toHaveDisplayValue(/#import=TTHOL2\.invalid/);
    expect(window.location.hash).toBe("");
    expect(store().characters).toHaveLength(0);
    expectTracked(["statsim_import", { ok: false, via: "hash" }]);
  });
});

describe("StatSimClient 編輯", () => {
  it("加點、換裝、點被動都會即時更新面板並存檔，各記錄一次事件", async () => {
    const { user, equipHat } = await setup();
    // 預設角色 Lv1：升級點數 6，六圍都是 1 → 物攻 3
    const total = () => screen.getByTestId("source-total");
    expect(total()).toHaveTextContent("3");
    expectTracked();
    await user.click(button("外功加 1 點（需要 1 點）"));
    expect(total()).toHaveTextContent("6");
    expect(screen.getByTestId("remaining-points")).toHaveTextContent("5");
    expectTracked(edit("stats"));

    // 帽子 +5 外功：不含裝 2 → 含裝 7，物攻 floor(21 + 0.4 × 2) = 21
    await equipHat("套用");
    await waitFor(() => expect(total()).toHaveTextContent("21"));
    expectTracked(edit("equipment"));

    // 被動全滿：測試刀法 Lv2 物攻 +8
    await user.click(screen.getByRole("tab", { name: /被動與加成/ }));
    await user.click(await screen.findByRole("button", { name: /全部點滿/ }));
    expect(total()).toHaveTextContent("29");
    expectTracked(edit("passive"));
    expect(saved().attributes.str).toBe(2); // 存的是不含裝外功
    expect(saved().equipment.cap.itemId).toBe(501);
  });

  it("成就全滿／選級、收藏值換算；含裝輸入扣掉被動加成", async () => {
    const { user } = await setup({
      ...data,
      passives: [
        ...data.passives,
        passive(1189, "成就外功", "achievement", { obtainableMax: 2 }),
        passive(1151, "收藏體力", "collection", {}),
      ],
      collectionThresholds: [
        { value: 50, magicId: 1151, level: 1 },
        { value: 100, magicId: 1151, level: 2 },
      ],
    });
    await user.click(screen.getByRole("tab", { name: /被動與加成/ }));
    await user.click(within(screen.getByLabelText("成就")).getByRole("button", { name: "全滿" }));
    expect(button(/^外功 3/)).toBeInTheDocument();
    screen.getByRole("combobox", { name: "成就外功等級" }).focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Lv1" }));
    expect(button(/^外功 2/)).toBeInTheDocument();

    vi.mocked(track).mockClear();
    const value = screen.getByRole("spinbutton", { name: "收藏值" });
    await user.type(value, "100");
    expectTracked();
    const perSkill = screen.getByRole("spinbutton", { name: "收藏體力等級" });
    expect(perSkill).toHaveValue(2);
    await user.click(button(/^外功 4/));
    expectTracked(edit("passive"));
    const attr = screen.getByRole("textbox", { name: "輸入含裝外功" });
    await user.clear(attr);
    await user.type(attr, "10{Enter}");
    expectTracked(edit("stats"));
    expect(saved().attributes.str).toBe(7); // 10 − 成就1 − 收藏2
    expect(saved().passiveLevels).toMatchObject({ 1189: 1, 1151: 2 });

    await user.clear(perSkill);
    await user.type(perSkill, "1");
    expect(value).toHaveValue(null);
    expect(saved().passiveLevels[1151]).toBe(1);
  });

  it("等級與角色操作只在確認時記錄，不記錄改名字元或取消刪除", async () => {
    const { user } = await setup();
    // 等級輸入在 blur 後才記錄一次；未變更不記錄
    const level = screen.getByRole("spinbutton", { name: "等級" });
    await user.type(level, "123");
    expectTracked();
    await user.tab();
    await user.click(level);
    await user.tab();
    expectTracked(edit("stats"));
    const action = (name: string) => ["statsim_character", { action: name }];
    await user.click(button("新增"));
    await user.click(button("複製"));
    await user.click(screen.getAllByRole("button", { name: /^新角色.*Lv1/ })[0]);
    expectTracked(action("add"), action("duplicate"), action("switch"));
    await user.click(button("改名"));
    await user.type(screen.getByRole("textbox", { name: "角色名稱" }), "測試");
    expectTracked();
    await user.click(button("儲存"));
    expectTracked(action("rename"));
    await user.click(button("刪除角色"));
    await user.click(button("取消"));
    expectTracked();
    await user.click(button("刪除角色"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "刪除" }));
    expectTracked(action("remove"));
  });

  it("含裝模式換裝後可選擇維持剛才填的含裝數值，或照新裝備計算", async () => {
    const { user, equipHat } = await setup();
    const prompt = () => screen.queryByText(/裝備變了，要維持/);
    // 點數值就全選，直接打字覆蓋
    await user.click(button(/^外功 1/));
    await user.keyboard("7{Enter}");
    expect(saved().attributes.str).toBe(7);

    // 帽子 +5 外功：維持含裝 7 → 不含裝 7 − 5 = 2
    await equipHat("套用");
    await user.click(await screen.findByRole("button", { name: "維持含裝數值" }));
    expect(saved().attributes.str).toBe(2);
    expect(button(/^外功 7/)).toBeInTheDocument();
    expect(prompt()).toBeNull();

    // 卸下帽子再跳一次；照新裝備計算 → 不含裝維持 2
    await equipHat("卸下");
    await user.click(await screen.findByRole("button", { name: "照新裝備計算" }));
    expect(prompt()).toBeNull();
    expect(saved().attributes.str).toBe(2);

    // 新裝備的六圍（+5）超過填的含裝值時不能維持
    await user.click(button(/^外功 2/));
    await user.keyboard("3{Enter}");
    await equipHat("套用");
    await user.click(await screen.findByRole("button", { name: "維持含裝數值" }));
    expect(screen.getByRole("alert")).toHaveTextContent("換算後不含裝會小於 1");
    expect(saved().attributes.str).toBe(3);
  });
});
