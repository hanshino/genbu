import type { ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { StepData, StepSkill } from "@/lib/guide-steps";
import { GRID_LAYOUT } from "@/lib/solvers/forest-matrix";
import {
  NineRoomGrid,
  RouteTab,
  RouteTabs,
  StepMap,
  StepProvider,
  StepTargets,
} from "../step-map";

const row = (id: number, withImage = true): StepData["groups"][number]["rows"][number] => ({
  id,
  name: "被汙染的機關",
  level: 165,
  hp: 2296154,
  def: 4800,
  mdef: 280,
  dodge: 520,
  weakenRes: 95,
  bleedRes: 100,
  image: withImage ? { url: `https://img.hanshino.dev/${id}.webp`, width: 80, height: 80 } : null,
  skills: [],
  onHit: null,
  count: 1,
});
const group = (n: number, tag: string, point: { x: number; y: number }, r = row(11033 + n)) => ({
  key: `g${n}`,
  tag,
  color: n,
  as: "pin" as const,
  map: true,
  rows: [r],
  points: [point],
});
type Mark = StepData["marks"][number];
const mark = (label: string, as: Mark["as"], x: number, y: number): Mark => ({
  key: label,
  id: null,
  name: "",
  label,
  as,
  tbd: false,
  image: null,
  points: [{ x, y }],
});

const data: StepData = {
  stageId: 1932,
  stageName: "謎霧之森・水源",
  image: {
    url: "https://img.hanshino.dev/ioocuj.webp",
    imgWidth: 6040,
    imgHeight: 2800,
    tilesW: 151,
    tilesH: 70,
    tilePx: 40,
  },
  crop: [150, 380, 1400, 1380],
  groups: [
    group(1, "高防禦", { x: 480, y: 480 }),
    group(2, "高護勁", { x: 1160, y: 840 }, row(11035, false)),
  ],
  marks: [
    { ...mark("葵", "npc", 240, 1160), name: "近衛隊長•葵" },
    { ...mark("", "ok", 520, 520), name: "水源淨化機關", label: null },
  ],
  hit: { dodge: 520, names: ["被汙染的機關"] },
  missing: [],
};

type Route = NonNullable<StepData["routes"]>[number];
/** spec 是依序經過的點，例如 "landing 200 500, boss 740 780" */
const route = (label: string, spec: string, box: Route["box"] = data.crop!): Route => {
  const points = spec.split(", ").map((p) => {
    const [as, x, y] = p.split(" ");
    return { as: as as Route["points"][number]["as"], x: Number(x), y: Number(y) };
  });
  return { label, note: null, points, box, segPaths: points.slice(1).map(() => null) };
};
const walkway = (label: string, x: number): NonNullable<StepData["walk"]>[number] => ({
  label,
  note: null,
  path: `M${x} 400 ${x + 400} 400 ${x + 400} 800 ${x} 800Z`,
  labelAt: { x: x + 200, y: 420 },
  portal: { x: x + 360, y: 760 },
  landing: { x: x + 40, y: 440 },
});

const renderStep = (d: StepData, extra?: ReactNode) =>
  render(
    <StepProvider data={d}>
      <StepMap />
      <StepTargets />
      {extra}
    </StepProvider>,
  );
const renderRoutes = (routes: Route[]) =>
  render(
    <StepProvider data={{ ...data, routes }}>
      <StepMap />
      <RouteTabs>
        <RouteTab label="甲島">甲島步驟</RouteTab>
        <RouteTab label="乙島">乙島步驟</RouteTab>
      </RouteTabs>
    </StepProvider>,
  );
/** 元素的 left / top 百分比 */
const at = (el: HTMLElement) => [el.style.left, el.style.top].map((v) => Math.round(parseFloat(v)));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const marker = (n: number) =>
  screen
    .getAllByRole("button", { name: new RegExp(`${n} 號`) })
    .find((e) => e.dataset.marker)!;

describe("StepMap", () => {
  it("預設只看本區塊，切換成完整地圖後標記換算座標並出現「本區塊」框", () => {
    renderStep(data);
    expect(screen.queryByTestId("step-frame")).toBeNull();
    expect(at(marker(1))).toEqual([26, 10]);
    expect(screen.getByRole("img", { name: "近衛隊長•葵" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /水源淨化機關：已完成/ })).toBeInTheDocument();

    fireEvent.click(button("查看完整地圖"));
    expect(button("只看本區塊")).toHaveAttribute("aria-pressed", "true");
    expect(at(screen.getByTestId("step-frame"))).toEqual([2, 14]);
    expect(at(marker(1))).toEqual([8, 17]);
  });

  it("通道：只看一條時藏起另一條的傳點與落點；隱藏通道後圖例停用", () => {
    renderStep({ ...data, walk: [walkway("甲通道", 200), walkway("乙通道", 800)] });
    expect(screen.getByText(/兩條通道互不相通/)).toBeInTheDocument();
    const marks = () =>
      screen
        .queryAllByRole("img", { name: /通道(傳點|落點)/ })
        .map((e) => e.getAttribute("aria-label"));
    expect(marks()).toHaveLength(4);
    expect(at(screen.getByRole("img", { name: "甲通道傳點" }))).toEqual([33, 38]);

    const only = button("只看甲通道");
    fireEvent.click(only);
    expect(marks().sort()).toEqual(["甲通道傳點", "甲通道落點"].sort());
    fireEvent.click(button("隱藏通道"));
    expect(marks()).toEqual([]);
    expect(only).toBeDisabled();
    expect(button("顯示通道")).toHaveAttribute("aria-pressed", "false");
  });

  it("只有一條通道時不說互不相通；危險區域可單獨看，隱藏通道後仍可用", () => {
    const { container } = renderStep({
      ...data,
      walk: [{ ...walkway("甲通道", 200), note: "外圈", landing: null }],
      marks: [mark("甲1", "switch", 400, 500), mark("甲2", "switch", 400, 700)],
      zones: [
        { box: [200, 560, 600, 620], label: "甲毒1", tone: "hazard" },
        { box: [900, 560, 1300, 620], label: "乙毒1", tone: "hazard" },
      ],
    });
    expect(screen.queryByText(/互不相通/)).toBeNull();
    expect(container.querySelector('[data-legend="mark-switch"]')).toHaveTextContent("甲1、甲2");
    // 左半邊的區塊標籤貼左緣 (200 → 4%)、右半邊貼右緣 (1300 → 92%)
    const zoneLabel = (l: string) =>
      at(container.querySelector<HTMLElement>(`[data-zone-label="${l}"]`)!);
    expect([zoneLabel("甲毒1"), zoneLabel("乙毒1")]).toEqual([
      [4, 21],
      [92, 21],
    ]);
    fireEvent.click(button("只看危險區域"));
    fireEvent.click(button("隱藏通道"));
    expect(button("只看危險區域")).toBeEnabled();
  });

  it("路線分頁：預設第一頁並放大到該路線；點總覽的落點切到那一頁並捲過去", () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const { container } = renderRoutes([
      route(
        "甲島",
        "landing 200 500, portal 300 500, landing 700 800, boss 740 780",
        [150, 380, 775, 880],
      ),
      route("乙島", "landing 900 500, boss 1300 600", [750, 380, 1350, 830]),
    ]);
    expect(container.querySelectorAll("[data-route-landing]")).toHaveLength(2);
    expect(at(button("甲島落點：看這裡的走法"))).toEqual([4, 12]);

    const layer = () => screen.getByTestId("route-layer");
    expect(layer()).toHaveAttribute("viewBox", "150 380 625 500");
    expect(layer().querySelectorAll('[data-seg="jump"]')).toHaveLength(1);
    expect(layer().querySelectorAll('[data-seg="walk"]')).toHaveLength(2);
    expect(at(screen.getByRole("img", { name: "甲島落點" }))).toEqual([8, 24]);
    expect(screen.getByRole("img", { name: "甲島第 1 個傳點" })).toHaveTextContent("1");
    expect(screen.getByText("甲島步驟")).toBeInTheDocument();

    fireEvent.click(button("乙島落點：看這裡的走法"));
    expect(screen.getByRole("tab", { name: "乙島" })).toHaveAttribute("aria-selected", "true");
    expect(layer()).toHaveAttribute("viewBox", "750 380 600 450");
    expect(screen.getByText("乙島步驟")).toBeInTheDocument();
    expect(scroll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("tab", { name: "甲島" }));
    expect(screen.getByText("甲島步驟")).toBeInTheDocument();
  });

  it("路線：傳送弧線繞開王，太短的線段不畫箭頭", () => {
    const { container } = renderRoutes([
      route("甲島", "portal 300 500, landing 700 500, portal 700 700, boss 800 800"),
      // 乙島的王剛好在甲島第一段預設往上彎的弧線中間
      route("乙島", "landing 900 1200, boss 500 444"),
    ]);
    const jump = screen.getByTestId("route-layer").querySelector('[data-seg="jump"] path')!;
    expect(Number(jump.getAttribute("d")!.match(/Q\S+ (\S+)/)![1])).toBeGreaterThan(500);
    // 只有 400 長的弧線有箭頭
    expect(container.querySelectorAll("[data-route-arrow]")).toHaveLength(1);
  });
});

describe("StepTargets", () => {
  it("沒有地圖圖檔時仍顯示表格：要求命中、抗性換算，沒頭像用圖示代替", () => {
    renderStep({ ...data, image: null });
    expect(screen.queryByRole("button", { name: "查看完整地圖" })).toBeNull();
    expect(screen.getByText(/本步驟要求命中：/)).toHaveTextContent("＞520（被汙染的機關）");
    const [r1, r2] = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(r1).toHaveTextContent("高防禦");
    expect(within(r1).getAllByRole("cell").at(-1)).toHaveTextContent("剩 5%／不可");
    expect(r1.querySelector("img")).not.toBeNull();
    expect(r2.querySelector("img")).toBeNull();
    expect(r2.querySelector("svg")).not.toBeNull();
  });

  it("有技能或附帶狀態的怪物多一列：攻擊技排前面，說明收在按鈕裡", () => {
    const common = { magicId: 709, level: 20, range: 7, extraStatus: null, time: null };
    const skills = [
      { ...common, name: "激攻靈壇", kind: "group-buff", multiplier: null, help: null },
      { ...common, name: "蓮蒼掌", kind: "ranged", multiplier: 26, help: "招式說明" },
    ] as StepSkill[];
    const boss = { ...row(11402), name: "飄渺生之難", onHit: { name: "麻痺", prob: 5 }, skills };
    const { container } = renderStep({
      ...data,
      groups: [group(1, "王", { x: 480, y: 480 }, boss), data.groups[1]],
    });
    expect(container.querySelectorAll("tr[data-skills]")).toHaveLength(1);
    expect(container.querySelector("tr[data-skills]")).toHaveTextContent("攻擊附帶 麻痺 5%");
    const list = within(screen.getByRole("list", { name: "飄渺生之難 的技能" }));
    const [attack, support] = list.getAllByRole("listitem");
    expect(attack).toHaveTextContent("蓮蒼掌Lv 20遠距・射程 7約 26 倍");
    expect(support).toHaveTextContent(/^激攻靈壇.*隊友增益$/);
    expect(within(support).queryByRole("button")).toBeNull();
    expect(within(attack).getByRole("link")).toHaveAttribute("href", "/skills/709");
    fireEvent.click(within(attack).getByRole("button", { name: "蓮蒼掌 說明" }));
    expect(screen.getByText("招式說明")).toBeInTheDocument();
  });

  it("表格列與地圖標記互相高亮（hover、按鈕、點標記）", () => {
    renderStep(data);
    const [r1, r2] = screen.getAllByRole("row").slice(1);
    fireEvent.mouseEnter(r1);
    expect(r1).toHaveAttribute("data-active");
    fireEvent.mouseLeave(r1);
    expect(r1).not.toHaveAttribute("data-active");

    fireEvent.click(within(r1).getByRole("button", { name: "在地圖上標出 1 號" }));
    expect(marker(1)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(marker(2));
    expect(r2).toHaveAttribute("data-active");
    expect(r1).not.toHaveAttribute("data-active");
  });
});

it("NineRoomGrid：依 GRID_LAYOUT 排列，格子與地圖上的房名互相亮起", () => {
  const rooms: StepData = {
    ...data,
    groups: [],
    hit: null,
    marks: GRID_LAYOUT.map((r, i) => mark(r, "room", 200 + (i % 3) * 400, 400 + i * 80)),
  };
  renderStep(rooms, <NineRoomGrid>規則說明</NineRoomGrid>);
  const cells = within(screen.getByRole("group", { name: "九宮格房名" })).getAllByRole("button");
  expect(cells.map((c) => c.textContent)).toEqual([...GRID_LAYOUT]);
  expect(screen.getByRole("link", { name: /解題工具/ })).toHaveAttribute("href", "/tools/160");

  fireEvent.click(cells[4]);
  expect(button("帝之間")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button("魁之間"));
  expect(cells.map((c) => c.getAttribute("aria-pressed") === "true").indexOf(true)).toBe(0);
  expect(cells[4]).toHaveAttribute("aria-pressed", "false");
});
