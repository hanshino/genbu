import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StageMapViewer, clusterPoints, letterTag, type MapMonster } from "../stage-map-viewer";
import type { StageMapImage, NpcPlacement, PortalExit } from "@/lib/queries/maps";

const image: StageMapImage = {
  url: "https://img.hanshino.dev/test.webp",
  imgWidth: 4880,
  imgHeight: 6480,
  tilesW: 122,
  tilesH: 162,
  tilePx: 40,
};
const placements: NpcPlacement[] = [
  { placementId: 101, npcId: 6074, name: "打鐵舖伙計", rawX: 2640, rawY: 5000, x: 66, y: 37, image: null },
  { placementId: 102, npcId: 6566, name: "珍品商人", rawX: 3960, rawY: 400, x: 99, y: 152, image: null },
];
const monster = (npcId: number, name: string, level: number, lefts: number[]): MapMonster => ({
  npcId,
  name,
  level,
  hp: 9829,
  spawnPoints: lefts.length,
  highHp: false,
  hpRatio: 1,
  points: lefts.map((left) => ({ left, top: left })),
});
const monsters: MapMonster[] = [
  monster(5901, "▲餓鬼", 76, [10, 20]),
  monster(5902, "羅剎", 79, [50]),
  { ...monster(5903, "千年狐妖", 80, []), spawnPoints: 4 },
  { ...monster(5970, "●影修羅", 81, [73]), hp: 1182004, highHp: true, hpRatio: 120.3 },
];
const base = { stageName: "極之淵", image, placements };

// 傳點卡片的縮圖 alt 是「… 地圖縮圖」，這裡只抓主地圖。
const figure = () => within(screen.getByRole("img", { name: / 地圖$/ }).closest("figure")!);
const markerLabels = () =>
  figure()
    .queryAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));

it("clusterPoints：距離小於門檻的點合成一群取質心；門檻 0 時連同座標也不合併", () => {
  const near = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ];
  const groups = clusterPoints([...near, { x: 100, y: 100 }], 24);
  expect(groups.map((g) => [g.x, g.y, g.members.length])).toEqual([
    [5, 0, 2],
    [100, 100, 1],
  ]);
  expect(clusterPoints([near[0], near[0]], 0)).toHaveLength(2);
});

it("letterTag：A..Z 之後接 AA、AB", () => {
  expect([0, 25, 26, 27, 52].map(letterTag)).toEqual(["A", "Z", "AA", "AB", "BA"]);
});

describe("<StageMapViewer>", () => {
  it("深連結重新顯示被隱藏的圖層，只標亮並聚焦指定的點；無效 id 不影響顯示", async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll; // jsdom 沒有這個方法
    const props = {
      ...base,
      placements: [...placements, { ...placements[0], placementId: 103, rawX: 100 }],
    };
    const { container, rerender } = render(<StageMapViewer {...props} focusedPlacementId={999} />);
    expect(container.querySelector("[data-dimmed]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "全部隱藏" }));
    expect(markerLabels()).toEqual([]);

    rerender(<StageMapViewer {...props} focusedPlacementId={103} />);
    const target = container.querySelector('[data-point-id="n:6074#103"]')!;
    expect(target).not.toHaveAttribute("data-dimmed");
    expect(container.querySelector('[data-point-id="n:6074#101"]')).toHaveAttribute("data-dimmed");
    expect(target).toHaveFocus();
    expect(scroll).toHaveBeenCalled();
    expect(markerLabels()).not.toContain("珍品商人");
  });

  it("沒有任何內容時不渲染；只有右欄時仍渲染右欄", () => {
    const empty = { stageName: "空地圖", image: null, placements: [] };
    const { container, rerender } = render(<StageMapViewer {...empty} />);
    expect(container.firstChild).toBeNull();
    rerender(<StageMapViewer {...empty} aside={<p>相關任務</p>} />);
    expect(screen.getByText("相關任務")).toBeInTheDocument();
  });

  it("預設顯示全部標記；可隱藏單一種或整個 NPC 區塊，再一鍵全部顯示", async () => {
    const user = userEvent.setup();
    render(<StageMapViewer {...base} monsters={monsters} />);
    const all = [
      "▲餓鬼 Lv 76（刷怪點 1/2）",
      "▲餓鬼 Lv 76（刷怪點 2/2）",
      "羅剎 Lv 79",
      "●影修羅 Lv 81",
      "打鐵舖伙計",
      "珍品商人",
    ];
    expect(markerLabels()).toEqual(all);
    expect(figure().getByRole("button", { name: "珍品商人" })).toHaveTextContent("B");

    const eye = screen.getByRole("button", { name: "在地圖上顯示 ▲餓鬼 Lv 76" });
    await user.click(eye);
    expect(eye).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getAllByRole("button", { name: "全部隱藏" })[1]);
    expect(markerLabels()).toEqual(["羅剎 Lv 79", "●影修羅 Lv 81"]);
    expect(screen.getByText(/已隱藏 3 項/)).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "全部顯示" })[0]);
    expect(markerLabels()).toEqual(all);
  });

  it("點清單列標亮該種、其餘變淡；可取消，隱藏被標亮的種類也會取消", async () => {
    const user = userEvent.setup();
    render(<StageMapViewer {...base} monsters={monsters} />);
    const npc = figure().getByRole("button", { name: "打鐵舖伙計" });
    await user.click(screen.getByText("羅剎"));
    expect(figure().getByRole("button", { name: "羅剎 Lv 79" })).not.toHaveAttribute("data-dimmed");
    expect(npc).toHaveAttribute("data-dimmed");
    await user.click(screen.getByRole("button", { name: "取消標亮" }));
    expect(npc).not.toHaveAttribute("data-dimmed");

    await user.click(screen.getByText("羅剎"));
    await user.click(screen.getByRole("button", { name: "在地圖上顯示 羅剎 Lv 79" }));
    expect(npc).not.toHaveAttribute("data-dimmed");
    // 點眼睛本身不能又觸發整列的標亮。
    expect(screen.queryByRole("button", { name: "取消標亮" })).toBeNull();
  });

  it("鍵盤開啟怪物點的資訊；無座標的怪物不能標亮、眼睛停用", async () => {
    const user = userEvent.setup();
    render(<StageMapViewer {...base} monsters={monsters} />);
    expect(screen.getByRole("button", { name: "在地圖上顯示 千年狐妖 Lv 80" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "在地圖上標亮 千年狐妖 Lv 80" })).toBeNull();
    expect(screen.getByText("0/4 點")).toBeInTheDocument();

    figure().getByRole("button", { name: "●影修羅 Lv 81" }).focus();
    await user.keyboard("{Enter}");
    const detail = await screen.findByRole("link", { name: /^怪物資料/ });
    expect(detail).toHaveAttribute("href", "/monsters/5970");
    expect(screen.getByText(/菁英：.*120 倍/)).toBeInTheDocument();
    expect(screen.getByText("HP 1,182,004")).toBeInTheDocument();
  });

  it("無地圖圖片時只有清單與連結，沒有眼睛或標亮", () => {
    render(<StageMapViewer {...base} image={null} monsters={monsters} aside="同區域" />);
    expect(screen.queryByRole("button", { name: /在地圖上/ })).toBeNull();
    const link = screen.getByRole("link", { name: "千年狐妖 Lv 80 怪物資料" });
    expect(link).toHaveAttribute("href", "/monsters/5903");
    expect(screen.getByText("4 點")).toBeInTheDocument();
    expect(screen.getByRole("complementary")).toHaveTextContent("同區域");
    expect(screen.getByText("打鐵舖伙計")).toBeInTheDocument();
  });
});

describe("<StageMapViewer> 傳點", () => {
  const destImage: StageMapImage = { ...image, imgWidth: 3200, imgHeight: 2400 };
  const option = (
    id: number,
    name: string,
    landings: [number, number][],
    over: Partial<PortalExit["options"][number]> = {},
    img = destImage,
  ): PortalExit["options"][number] => ({
    key: String(id),
    label: null,
    dest: { id, kind: "stage", name, image: img },
    landings,
    instance: false,
    ...over,
  });
  const exit = (
    eventTag: number,
    options: PortalExit["options"],
    over: Partial<PortalExit> = {},
  ): PortalExit => ({
    key: `${eventTag}-${over.part ?? 1}`,
    eventTag,
    part: 1,
    parts: 1,
    cells: [[2000, 2000]],
    center: [2000, 2000],
    prompt: null,
    options,
    ...over,
  });
  const direct = exit(256, [option(2, "莫愁谷村莊", [[320, 2136], [280, 2056]])]);
  const menu = (part: number) =>
    exit(
      300,
      [
        option(57, "流星村", [[1555, 1692]], { label: "回到流星冰島˙南", instance: true }),
        option(1, "莫愁谷入口", [], { label: "前往莫愁谷" }),
      ],
      { part, parts: 2, prompt: "要回到流星村火島何處呢？", center: [part * 1500, 3000] },
    );
  const renderPortals = (...portals: PortalExit[]) =>
    render(
      <StageMapViewer {...base} placements={[]} portals={portals} stageKind="stage" stageId={99} />,
    );
  const thumb = () => document.querySelector<HTMLElement>("[data-portal-thumb]");
  const portal = (name: string) => figure().getByRole("button", { name: `傳點：${name}` });
  const menuTitle = (part: number) => `對話選擇（2 個目的地）・第 ${part} 區／共 2 區`;
  const close = () => screen.getByRole("button", { name: "關閉傳點資訊" });

  it("單一目的地：點開直接顯示縮圖、落點與前往連結；隱藏該傳點會關掉卡片", async () => {
    const user = userEvent.setup();
    renderPortals(direct, menu(1));
    await user.click(screen.getByRole("button", { name: "開啟傳點資訊 往莫愁谷村莊" }));
    const go = await screen.findByRole("link", { name: "前往莫愁谷村莊" });
    expect(go).toHaveAttribute("href", "/maps/2");
    expect(thumb()!.querySelectorAll("[data-portal-landing]")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "在地圖上顯示 往莫愁谷村莊" }));
    expect(thumb()).toBeNull();
    expect(markerLabels()).toEqual([`傳點：${menuTitle(1)}`]);
  });

  it("對話選單：不預選；選了才顯示目的地；換開另一區時清掉先前的選項", async () => {
    const user = userEvent.setup();
    renderPortals(menu(1), menu(2));
    await user.click(portal(menuTitle(1)));
    expect(await screen.findByText("選一個選項來看目的地")).toBeInTheDocument();
    expect(thumb()).toBeNull();

    await user.click(screen.getByRole("button", { name: /前往莫愁谷/ }));
    expect(screen.getByText("落點未收錄")).toBeInTheDocument();
    expect(screen.queryByText("副本")).toBeNull();
    await user.click(screen.getByRole("button", { name: /回到流星冰島˙南/ }));
    expect(screen.getByText("副本")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "前往流星村" })).toHaveAttribute("href", "/maps/57");

    await user.click(close());
    await user.click(portal(menuTitle(2)));
    expect(await screen.findByText("選一個選項來看目的地")).toBeInTheDocument();
    expect(thumb()).toBeNull();
  });

  it("目的地是本圖：不放縮圖，改在地圖上畫弧線與落點；關閉後焦點回到傳點", async () => {
    const user = userEvent.setup();
    renderPortals(exit(400, [option(99, "極之淵", [[2400, 3000]], {}, image)]));
    const arc = () => document.querySelector("[data-portal-arc]");
    await user.click(portal("往極之淵"));
    await waitFor(() => expect(arc()).not.toBeNull());
    expect(figure().getByRole("img", { name: "落點 1" })).toBeInTheDocument();
    expect(thumb()).toBeNull();
    expect(screen.queryByRole("link", { name: /^前往/ })).toBeNull();
    await user.click(close());
    expect(arc()).toBeNull();
    expect(portal("往極之淵")).toHaveFocus();
  });

  it("手機寬度：卡片放在地圖下方，只掛一份縮圖", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: false,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderPortals(direct);
    await user.click(portal("往莫愁谷村莊"));
    const panel = screen.getByRole("region", { name: "傳點資訊" });
    expect(within(panel).getByRole("link", { name: "前往莫愁谷村莊" })).toBeInTheDocument();
    expect(document.querySelectorAll("[data-portal-thumb]")).toHaveLength(1);
    await user.click(close());
    expect(screen.queryByRole("region", { name: "傳點資訊" })).toBeNull();
    vi.unstubAllGlobals();
  });

  it("長圖縮圖：視窗夾在圖內、落點置中；可切全圖再切回", async () => {
    const user = userEvent.setup();
    const tall: StageMapImage = { ...image, imgWidth: 2400, imgHeight: 8000 };
    renderPortals(exit(1, [option(231, "杭州城", [[280, 6656]], {}, tall)]));
    await user.click(portal("往杭州城"));
    const frame = thumb()!;
    const style = (el: HTMLElement, k: "left" | "top" | "width") => parseFloat(el.style[k]);
    const img = () => within(frame).getByRole("img", { name: "杭州城 地圖縮圖" });
    // 視窗 60 格 × 40px = 2400 寬（等於圖寬）、1800 高；上緣 6656 − 900 = 5756。
    expect(style(img(), "left")).toBeCloseTo(0);
    expect(style(img(), "top")).toBeCloseTo((-5756 / 1800) * 100);
    const dot = frame.querySelector<HTMLElement>("[data-portal-landing]")!;
    expect(style(dot, "left")).toBeCloseTo((280 / 2400) * 100);
    expect(style(dot, "top")).toBeCloseTo(50);

    await user.click(within(frame).getByRole("button", { name: "全圖" }));
    // 高度撐滿，寬度 2400 / (8000 × 4/3) = 22.5%，水平置中。
    expect(style(img(), "width")).toBeCloseTo(22.5);
    expect(style(img(), "left")).toBeCloseTo(38.75);
    await user.click(within(frame).getByRole("button", { name: "落點附近" }));
    expect(frame).toHaveAttribute("data-view", "landings");
  });
});
