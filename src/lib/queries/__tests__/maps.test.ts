import { describe, it, expect, vi, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as dbModule from "@/lib/db";
import type { Point } from "@/lib/guide-steps";
import {
  getStageMapImage,
  getNpcPlacementsForStage,
  getMonsterSpawnPositions,
  getNpcPositionsForStage,
  buildMonsterMarkers,
  walkPath,
  type StageMapImage,
} from "../maps";
import type { StageMonsterSpawn } from "@/lib/types/monster-spawn";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("地圖圖片與 NPC 位置", () => {
  it("有圖的地圖回尺寸與格數，沒圖的回 null", () => {
    expect(getStageMapImage("stage", 2)).toMatchObject({
      imgWidth: 4880,
      imgHeight: 6480,
      tilesW: 122,
      tilesH: 162,
      tilePx: 40,
    });
    expect(getStageMapImage("stage", 220)).toBeNull(); // 洛陽外城
  });

  it("NPC 用圖片像素座標（不是翻轉過的格子），帶名字與頭像；沒有 NPC 回空陣列", () => {
    const list = getNpcPlacementsForStage("stage", 2);
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) {
      expect(p.rawX >= 0 && p.rawX <= 4880).toBe(true);
      expect(p.rawY >= 0 && p.rawY <= 6480).toBe(true);
    }
    expect(Math.max(...list.map((p) => p.rawY))).toBeGreaterThan(162); // 像素，不是格子
    expect(list.some((p) => p.name)).toBe(true);
    expect(list.some((p) => p.image !== null)).toBe(true);
    expect(getNpcPlacementsForStage("stage", 42)).toEqual([]); // 凌霄閣
  });
});

describe("getMonsterSpawnPositions", () => {
  it("回傳怪物的像素座標；不存在的地圖回空陣列", () => {
    const own = getMonsterSpawnPositions("stage", 208).filter((p) => p.npcId === 5970);
    expect(own).toEqual([{ npcId: 5970, x: 1840, y: 2680 }]);
    expect(getMonsterSpawnPositions("stage", 999999)).toEqual([]);
  });

  /** 換成只有指定 monster_spawns 欄位的舊資料庫。 */
  function useOldDb(schema: string) {
    const mem = new Database(":memory:");
    mem.exec(schema);
    vi.spyOn(dbModule, "getDb").mockReturnValue(mem);
  }

  it("舊資料庫沒有這張表、或沒有 x/y 欄位時回空陣列", () => {
    useOldDb(`CREATE TABLE stages (kind TEXT, id INTEGER)`);
    expect(getMonsterSpawnPositions("stage", 1)).toEqual([]);
    useOldDb(
      `CREATE TABLE monster_spawns (id INTEGER, stage_kind TEXT, stage_id INTEGER, npc_id INTEGER);
       INSERT INTO monster_spawns VALUES (1, 'stage', 1, 100)`,
    );
    expect(getMonsterSpawnPositions("stage", 1)).toEqual([]);
  });

  it("容錯只針對 monster_spawns，其他 SQL 錯誤照常拋出", () => {
    useOldDb(`CREATE TABLE monster_spawns (id INTEGER, npc_id INTEGER, x INTEGER, y INTEGER)`);
    expect(() => getNpcPlacementsForStage("stage", 1)).toThrow(/no such table: map_placements/);
  });
});

// 謎霧之森（sestage 1931–1933）：category='npc'（葵、機關）與 'spawn'（怪物）兩種來源合併。
describe("getNpcPositionsForStage", () => {
  it("合併兩種來源並去重，只回查詢的那張地圖，查無的 id 不放進 Map", () => {
    const found = getNpcPositionsForStage("sestage", 1932, [11034, 7712, 7709, 999999999]);
    expect(found.get(11034)).toEqual([{ x: 480, y: 480 }]); // 兩張表都有同一座標
    expect(found.get(7712)).toEqual([{ x: 240, y: 1160 }]);
    expect(found.has(7709)).toBe(false); // 7709 在 1933
    expect(found.has(999999999)).toBe(false);
    const next = getNpcPositionsForStage("sestage", 1933, [7709, 11060]);
    expect(next.get(7709)).toEqual([{ x: 3400, y: 1431 }]);
    expect(next.get(11060)!.length).toBeGreaterThan(1);
    expect(getNpcPositionsForStage("sestage", 1932, []).size).toBe(0);
  });
});

describe("buildMonsterMarkers", () => {
  const baseImage: StageMapImage = {
    url: "https://img.hanshino.dev/x.webp",
    imgWidth: 100,
    imgHeight: 200,
    tilesW: 3,
    tilesH: 5,
    tilePx: 40,
  };

  function monster(overrides: Partial<StageMonsterSpawn>): StageMonsterSpawn {
    return { npcId: 1, name: "怪", level: 1, hp: 100, spawnPoints: 1, ...overrides };
  }

  /** 只給血量，回傳各怪物的倍率與標記；npcId 從 1 開始。 */
  const ratios = (...hps: (number | null)[]) =>
    buildMonsterMarkers(
      hps.map((hp, i) => monster({ npcId: i + 1, hp })),
      [],
      null,
    ).map((m) => [m.hpRatio, m.highHp]);

  it("座標換成百分比，依怪物分開、去重，保留清單順序與原始刷怪數", () => {
    const markers = buildMonsterMarkers(
      [monster({ npcId: 2, spawnPoints: 3 }), monster({ npcId: 1 })],
      [
        { npcId: 2, x: 10, y: 10 },
        { npcId: 2, x: 10, y: 10 },
        { npcId: 2, x: 20, y: 20 },
        { npcId: 999, x: 30, y: 30 }, // 不在清單裡
      ],
      baseImage,
    );
    expect(markers.map((m) => m.npcId)).toEqual([2, 1]);
    expect(markers[0].points).toEqual([
      { left: 10, top: 5 },
      { left: 20, top: 10 },
    ]);
    expect(markers[0].spawnPoints).toBe(3);
    expect(markers[1].points).toEqual([]);
    expect(buildMonsterMarkers([], [], null)).toEqual([]);
  });

  it("缺值、非有限值與超出圖片邊界的座標不畫", () => {
    const positions = [
      { npcId: 1, x: null, y: 50 },
      { npcId: 1, x: 50, y: null },
      { npcId: 1, x: Number.NaN, y: 50 },
      { npcId: 1, x: 50, y: Number.POSITIVE_INFINITY },
      { npcId: 1, x: -1, y: 10 },
      { npcId: 1, x: 10, y: -1 },
      { npcId: 1, x: 100, y: 10 }, // x === width
      { npcId: 1, x: 10, y: 200 }, // y === height
      { npcId: 1, x: 99, y: 199 },
    ];
    expect(buildMonsterMarkers([monster({})], positions, baseImage)[0].points).toEqual([
      { left: 99, top: 99.5 },
    ]);
  });

  it("沒有圖或圖片尺寸不合法時不畫點", () => {
    for (const image of [null, { ...baseImage, imgWidth: 0 }, { ...baseImage, imgHeight: Number.NaN }]) {
      const [marker] = buildMonsterMarkers([monster({})], [{ npcId: 1, x: 10, y: 10 }], image);
      expect(marker.points).toEqual([]);
    }
  });

  it("血量是其他怪物中位數的 10 倍以上才標記", () => {
    expect(ratios(100, 1000)).toEqual([
      [0.1, false],
      [10, true],
    ]);
    expect(ratios(100, 999)[1][1]).toBe(false);
    // 偶數個取中間兩個的平均，兩隻高血量的怪不會互相標記
    const even = ratios(10_000, 1_000_000, 1_000_000);
    expect(even[1][0]).toBeCloseTo(1_000_000 / 505_000, 10);
    expect(even.some(([, high]) => high)).toBe(false);
  });

  it("血量 0 或 null 不參與比較；只有一種怪不標記；重複的怪只算一次", () => {
    expect(ratios(0, null, 100, 100, 5000)).toEqual([
      [null, false],
      [null, false],
      [1 / 25.5, false],
      [1 / 25.5, false],
      [50, true],
    ]);
    expect(ratios(999_999)).toEqual([[null, false]]);
    const repeated = [
      monster({ npcId: 1, hp: 100 }),
      monster({ npcId: 1, hp: 100 }),
      monster({ npcId: 2, hp: 300 }),
      monster({ npcId: 3, hp: 5000 }),
    ];
    expect(buildMonsterMarkers(repeated, [], null).at(-1)!.hpRatio).toBe(25); // 中位數 200
  });
});

describe("walkPath", () => {
  // 5×3 格（每格 40px），row1/col2 是牆。
  const width = 5;
  const cells = Array.from({ length: 15 }, (_, i) => i).filter((i) => i !== 7);

  it("被牆擋住時繞道，頭尾是輸入的座標；沒有牆時只有頭尾兩點", () => {
    const a = { x: 20, y: 60 };
    const b = { x: 180, y: 60 };
    const path = walkPath(cells, width, a, b)!;
    expect(path[0]).toEqual(a);
    expect(path.at(-1)).toEqual(b);
    expect(path.some((p) => p.y !== 60)).toBe(true);
    const along = { x: 100, y: 20 };
    expect(walkPath(cells, width, { x: 20, y: 20 }, along)).toEqual([{ x: 20, y: 20 }, along]);
  });

  it("不連通、或端點附近沒有可走的格子時回 null", () => {
    const a = { x: 20, y: 20 };
    expect(walkPath([0, 1, 4], width, a, { x: 180, y: 20 })).toBeNull();
    expect(walkPath(cells, width, a, { x: 900, y: 900 })).toBeNull();
    expect(walkPath([1], width, a, { x: 60, y: 20 })).not.toBeNull(); // 旁邊一格可走就算
  });

  it("轉彎時離開內角，不貼著牆走最短路徑", () => {
    // 5 格寬的直角走廊：橫段 row0–4，直段 col15–19，內角在 col15,row4。
    const corridor: number[] = [];
    for (let r = 0; r < 40; r++) {
      for (let c = 0; c < 25; c++) if (r <= 4 || (c >= 15 && c <= 19)) corridor.push(r * 25 + c);
    }
    const path = walkPath(corridor, 25, { x: 100, y: 100 }, { x: 700, y: 1220 })!;
    const corner: Point = { x: 620, y: 180 };
    // 沿折線取樣，量離內角最近的距離；只求最短的走法會是 0。
    const distances = path.slice(1).flatMap((q, k) =>
      Array.from({ length: 21 }, (_, t) => {
        const p = path[k];
        const x = p.x + ((q.x - p.x) * t) / 20;
        const y = p.y + ((q.y - p.y) * t) / 20;
        return Math.hypot(x - corner.x, y - corner.y);
      }),
    );
    expect(Math.min(...distances)).toBeGreaterThan(40);
  });
});
