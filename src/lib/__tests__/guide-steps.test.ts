import { describe, it, expect } from "vitest";
import {
  buildStepData,
  formatStatusResistance,
  cropFrame,
  fullFrameBox,
  inCrop,
  routeBox,
  ROUTE_ASPECT,
  toPercent,
  type BuildStepDataInput,
  type Crop,
  type Point,
  type StepStatInput,
} from "../guide-steps";
import { getStepData } from "../guide-steps.server";
import { regionPath, walkRegion, type StageMapImage } from "@/lib/queries/maps";

const IMG: StageMapImage = {
  url: "https://img.hanshino.dev/ioocuj.webp",
  imgWidth: 6040,
  imgHeight: 2800,
  tilesW: 151,
  tilesH: 70,
  tilePx: 40,
};
const CROP: Crop = [150, 380, 1400, 1380];

describe("裁切與座標換算（謎霧之森外圍）", () => {
  it("cropFrame／fullFrameBox 的位置與大小", () => {
    const frame = cropFrame(IMG, CROP);
    expect(frame.aspect).toBeCloseTo(1.25, 6);
    expect(frame.width).toBeCloseTo(483.2, 5);
    expect(frame.left).toBeCloseTo(-12, 5);
    expect(frame.top).toBeCloseTo(-38, 5);
    const box = fullFrameBox(IMG, CROP);
    expect(box.left).toBeCloseTo(2.483, 2);
    expect(box.top).toBeCloseTo(13.571, 2);
    expect(box.width).toBeCloseTo(20.695, 2);
    expect(box.height).toBeCloseTo(35.714, 2);
  });

  it("toPercent 相對本區塊，沒裁切時相對整張圖", () => {
    const cropped = toPercent({ x: 480, y: 480 }, IMG, CROP);
    expect(cropped.left).toBeCloseTo(26.4, 5);
    expect(cropped.top).toBeCloseTo(10, 5);
    const full = toPercent({ x: 604, y: 700 }, IMG, null);
    expect(full.left).toBeCloseTo(10, 6);
    expect(full.top).toBeCloseTo(25, 6);
  });

  it("inCrop 含邊界，四個方向超出都不算，沒裁切時一律算", () => {
    expect(inCrop({ x: 150, y: 380 }, CROP)).toBe(true);
    expect(inCrop({ x: 1400, y: 1380 }, CROP)).toBe(true);
    for (const [x, y] of [
      [149, 480],
      [1401, 480],
      [480, 379],
      [480, 1381],
    ]) {
      expect(inCrop({ x, y }, CROP)).toBe(false);
    }
    expect(inCrop({ x: -999, y: 999999 }, null)).toBe(true);
  });
});

it("formatStatusResistance：抗性換成玩家看得懂的說法", () => {
  expect([100, 95, 0, null, 101].map(formatStatusResistance)).toEqual([
    "不可",
    "剩 5%",
    "可",
    "待確認",
    "待確認",
  ]);
});

describe("buildStepData", () => {
  /** npcs 是資料庫查到的數值，points 是座標；沒列到的 id 等於查無資料。 */
  function build(
    npcs: Record<number, Partial<StepStatInput>>,
    points: Record<number, [number, number][]>,
    input: Partial<BuildStepDataInput>,
  ) {
    const stats = new Map(
      Object.entries(npcs).map(([id, overrides]): [number, StepStatInput] => [
        Number(id),
        {
          id: Number(id),
          name: "被汙染的機關",
          level: 165,
          hp: 2296154,
          def: 4800,
          mdef: 280,
          dodge: 520,
          weakenRes: 100,
          bleedRes: 100,
          image: null,
          skills: [],
          onHit: null,
          ...overrides,
        },
      ]),
    );
    const positions = new Map(
      Object.entries(points).map(([id, list]): [number, Point[]] => [
        Number(id),
        list.map(([x, y]) => ({ x, y })),
      ]),
    );
    return buildStepData({
      stageId: 1932,
      stageName: "謎霧之森",
      image: IMG,
      crop: CROP,
      groups: [],
      marks: [],
      stats,
      points: positions,
      ...input,
    });
  }

  it("只留區塊內的座標並去重；整個都在區塊外的 id 算缺漏", () => {
    const npcs = { 1: {}, 2: { name: "葵" } };
    const points: Record<number, [number, number][]> = {
      1: [
        [480, 480],
        [480, 480],
        [500, 500],
      ],
      2: [[0, 0]],
    };
    const cropped = build(npcs, points, { groups: [{ ids: [1, 2] }] });
    expect(cropped.groups[0].points).toEqual([
      { x: 480, y: 480 },
      { x: 500, y: 500 },
    ]);
    expect(cropped.missing).toEqual([2]);
    expect(build(npcs, points, { crop: null, groups: [{ ids: [1, 2] }] }).missing).toEqual([]);
  });

  it("數值完全相同的併成一列計數，任一數值或抗性不同就分列", () => {
    const { groups } = build(
      { 1: {}, 2: {}, 3: { hp: 1 }, 4: { weakenRes: 95 }, 5: { bleedRes: 95 } },
      {},
      { groups: [{ ids: [1, 2, 3, 4, 5], map: false }] },
    );
    expect(groups[0].rows.map((r) => [r.id, r.count, r.weakenRes, r.bleedRes])).toEqual([
      [1, 2, 100, 100],
      [3, 1, 100, 100],
      [4, 1, 95, 100],
      [5, 1, 100, 95],
    ]);
  });

  it("命中門檻取各組最高閃躲，同高的名稱都列一次；沒有閃躲資料就是 null", () => {
    const npcs = {
      1: { name: "貝", dodge: 500 },
      2: { name: "龜", dodge: 500 },
      3: { name: "機關", dodge: 447 },
      4: { name: "水晶", dodge: null },
    };
    const groups = [
      { ids: [1, 3], map: false },
      { ids: [2, 4], map: false },
    ];
    const data = build(npcs, {}, { groups });
    expect(data.hit).toEqual({ dodge: 500, names: ["貝", "龜"] });
    expect(data.groups.map((g) => g.color)).toEqual([1, 2]); // 顏色照組別順序
    expect(build(npcs, {}, { groups: [{ ids: [4], map: false }] }).hit).toBeNull();
  });

  it("查無資料或沒有座標算缺漏；map: false 的組與 tbd 標記不檢查座標", () => {
    const data = build(
      { 1: {}, 2: {}, 3: {} },
      {},
      {
        groups: [{ ids: [1, 91] }, { ids: [2], map: false }],
        marks: [
          { id: 3, as: "npc", tbd: true },
          { id: 92, as: "npc" },
        ],
      },
    );
    expect([...data.missing].sort((a, b) => a - b)).toEqual([1, 91, 92]);
    expect(data.groups[1].map).toBe(false);
    expect(data.marks[0].tbd).toBe(true);
  });
});

describe("可行走通道", () => {
  it("regionPath：斜角相接與中空環都畫成封閉外框", () => {
    // 3×3 中空環 → 外框＋洞兩個環；兩格斜角相接 → 在共用頂點串成一個 8 字環
    expect(regionPath([0, 1, 2, 3, 5, 6, 7, 8], 3)).toBe(
      "M0 0 120 0 120 120 0 120ZM80 40 40 40 40 80 80 80Z",
    );
    expect(regionPath([0, 3], 2)).toBe("M0 0 40 0 40 40 80 40 80 80 40 80 40 40 0 40Z");
    expect(walkRegion("1001", 2, 2, 10, 10)).toEqual([0, 3]); // 八鄰接：斜向算相連
    expect(walkRegion("0000", 2, 2, 10, 10)).toBeNull();
  });

  // 烈漠禁地第二層：金甲、銅甲兩條通道互不相通。
  const crop: Crop = [300, 1050, 2500, 2900];
  const gold = { at: [2044, 2604] as [number, number], label: "金甲通道" };

  it("兩個起點各成一條通道；起點不可走就略過；名稱位置可指定，沒給就放在區塊內", () => {
    const walk = getStepData({
      stage: 1723,
      crop,
      walk: [
        { ...gold, labelAt: [1500, 2500] },
        { at: [1774, 2108], label: "銅甲通道" },
        { at: [20, 20], label: "空白處" },
      ],
    }).walk!;
    expect(walk.map((w) => w.label)).toEqual(["金甲通道", "銅甲通道"]);
    expect(walk[0].path).toMatch(/^M[\d ]+Z/);
    expect(walk[0].path).not.toBe(walk[1].path);
    expect(walk[0].labelAt).toEqual({ x: 1500, y: 2500 });
    expect(inCrop(walk[1].labelAt, crop)).toBe(true);
  });

  it("落點要在同一條通道、傳點與落點都要在本區塊內，否則不畫", () => {
    const portal = { x: 2044, y: 2604 };
    const landing = { x: 708, y: 1326 };
    const draw = (at: [number, number] | undefined, c: Crop) => {
      const [w] = getStepData({ stage: 1723, crop: c, walk: [{ ...gold, landing: at }] }).walk!;
      return { portal: w.portal, landing: w.landing };
    };
    expect(draw([708, 1326], crop)).toEqual({ portal, landing });
    expect(draw(undefined, crop)).toEqual({ portal, landing: null });
    expect(draw([505, 1170], crop)).toEqual({ portal, landing: null }); // 銅甲通道的落點
    expect(draw([708, 1326], [300, 2000, 2500, 2900])).toEqual({ portal, landing: null });
    expect(draw([708, 1326], [300, 1050, 2500, 2000])).toEqual({ portal: null, landing });
  });
});

describe("路線", () => {
  it("routeBox：包住點再加一圈邊、固定比例、推回區塊內；太大時縮進區塊", () => {
    const bounds: Crop = [0, 0, 2800, 2550];
    const ratio = ([x0, y0, x1, y1]: Crop) => (x1 - x0) / (y1 - y0);
    const box = routeBox(
      [
        { x: 100, y: 100 },
        { x: 500, y: 300 },
      ],
      bounds,
    );
    expect(ratio(box)).toBeCloseTo(ROUTE_ASPECT, 2);
    expect(box.slice(0, 2)).toEqual([0, 0]);
    expect(box[2]).toBeGreaterThanOrEqual(500 + 180);
    expect(box[3]).toBeGreaterThanOrEqual(300 + 180);

    const big = routeBox(
      [
        { x: 0, y: 0 },
        { x: 2800, y: 2550 },
      ],
      bounds,
    );
    expect(ratio(big)).toBeCloseTo(ROUTE_ASPECT, 2);
    expect(inCrop({ x: big[0], y: big[1] }, bounds)).toBe(true);
    expect(inCrop({ x: big[2], y: big[3] }, bounds)).toBe(true);
  });

  it("烈漠禁地第四層：點要全在區塊內、步行段要走得到，否則整條略過；可以停在傳點", () => {
    const crop: Crop = [250, 2700, 5050, 5250];
    const { routes } = getStepData({
      stage: 1723,
      crop,
      routes: [
        {
          label: "鬼爪島",
          note: "跳一次",
          points: [
            ["landing", 440, 3296],
            ["portal", 632, 3177],
            ["landing", 627, 3928],
          ],
        },
        {
          label: "區塊外",
          points: [
            ["landing", 100, 100],
            ["boss", 1040, 3600],
          ],
        },
        {
          label: "不同島",
          points: [
            ["landing", 440, 3296],
            ["boss", 2760, 3640],
          ],
        },
        {
          label: "出口",
          points: [
            ["landing", 440, 3296],
            ["portal", 632, 3177],
          ],
        },
      ],
    });
    expect(routes?.map((r) => r.label)).toEqual(["鬼爪島", "出口"]);
    const [claw] = routes!;
    expect(claw.note).toBe("跳一次");
    expect(claw.points[0]).toEqual({ as: "landing", x: 440, y: 3296 });
    expect(claw.segPaths.map((s) => s !== null)).toEqual([true, false]); // 傳送段由前端畫弧線
    for (const p of claw.points) expect(inCrop(p, claw.box)).toBe(true);
  });
});
