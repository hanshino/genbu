import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import Database from "better-sqlite3";
import * as dbModule from "@/lib/db";
import { getDb } from "@/lib/db";
import {
  getMonstersAtStage,
  getStagesForMonster,
  getStagesForMonsters,
  getTrainingSpots,
  parseTrainingLevel,
} from "../monster-spawns";
import type { StageKind } from "@/lib/types/stage";

const key = (s: { stageKind: StageKind; stageId: number }) => `${s.stageKind}:${s.stageId}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseTrainingLevel", () => {
  it("只接受 1–200 的十進位整數字串，其餘回 null、不 clamp", () => {
    expect(["1", "200", " 80 "].map(parseTrainingLevel)).toEqual([1, 200, 80]);
    const invalid = [undefined, "", "   ", "0", "-1", "201", "80.5", "abc", "1e2", "+80", "0x50"];
    for (const value of invalid) expect(parseTrainingLevel(value), String(value)).toBeNull();
  });
});

describe("真實資料", () => {
  it("練功對象看 drop_exp，不看血量：城鎮不算，練功窟算", () => {
    // 檀泉別苑（sestage 1958）的 NPC 血量 134k–181k，比真練功怪高一個數量級，用 hp 門檻會混進來。
    const spots = getTrainingSpots(80).map(key);
    expect(spots).not.toContain("sestage:1958");
    expect(spots).toContain("stage:39"); // 八門八窟一層
  });

  it("getTrainingSpots 固定 3 個 query，不隨候選數成長（N+1 guard）", () => {
    const prepare = vi.spyOn(getDb(), "prepare");
    expect(getTrainingSpots(10).length).toBeGreaterThan(3);
    expect(prepare).toHaveBeenCalledTimes(3); // 聚合、怪物名單、立繪
  });

  it("getMonstersAtStage 標出觸發才出現的怪（塞外沙漠南的黑衣人）", () => {
    const scripted = getMonstersAtStage("stage", 71).filter((m) => m.scripted);
    expect(scripted.some((m) => m.name.includes("黑衣人"))).toBe(true);
  });
});

describe("小型資料庫", () => {
  let mem: Database.Database;

  // 怪物 id 就是等級，另有三隻特例。
  const UNKNOWN = 900; // level 0
  const TOWN = 901; // Lv80 但 drop_exp = 1
  const SCRIPTED = 902; // Lv81，只由腳本叫出來（重生間隔 0）

  /** [kind, stage, npc, 重生間隔]；每個刷怪點 3 隻。 */
  const SPAWNS: [StageKind, number, number, number?][] = [
    ["stage", 1, 90], ["stage", 1, 80], ["stage", 1, 80], ["stage", 1, 80, 0],
    ["stage", 1, UNKNOWN], ["stage", 1, UNKNOWN], ["stage", 1, SCRIPTED, 0],
    ["stage", 3, 82], ["stage", 3, 82],
    ["stage", 2, 82], ["stage", 2, 82],
    ["sestage", 9, 82], ["sestage", 9, 82],
    ["stage", 4, 80], ["stage", 4, 80],
    ["stage", 5, 80], ["stage", 5, 80], ["stage", 5, 80],
    ["stage", 6, UNKNOWN],
    ["stage", 7, TOWN],
    ["stage", 8, 80],
    ["stage", 10, 74], ["stage", 10, 75], ["stage", 10, 85], ["stage", 10, 86],
  ];

  beforeEach(() => {
    mem = new Database(":memory:");
    mem.exec(`
      CREATE TABLE stages (kind TEXT, id INTEGER, name TEXT, [group] INTEGER, min_level_require INTEGER);
      CREATE TABLE npc (id INTEGER, name TEXT, level INTEGER, hp INTEGER, base_dodge INTEGER);
      CREATE TABLE monsters (id INTEGER, drop_exp INTEGER);
      CREATE TABLE monster_spawns (stage_kind TEXT, stage_id INTEGER, npc_id INTEGER, record_idx INTEGER);
      CREATE TABLE map_placements (stage_kind TEXT, stage_id INTEGER, record_idx INTEGER, category TEXT, spawn_count INTEGER, respawn_interval INTEGER);
      CREATE TABLE npc_images (npc_id INTEGER, url TEXT, width INTEGER, height INTEGER);
      INSERT INTO npc_images VALUES (80, 'https://img/80.png', 10, 20);
    `);
    const stage = mem.prepare("INSERT INTO stages VALUES (?, ?, ?, 7, 1)");
    for (const id of [1, 2, 3, 4, 5, 6, 7, 10]) stage.run("stage", id, `地圖${id}`);
    stage.run("stage", 8, null);
    stage.run("sestage", 9, "地圖9");
    const npc = mem.prepare("INSERT INTO npc VALUES (?, ?, ?, 9000, 200)");
    const monster = mem.prepare("INSERT INTO monsters VALUES (?, ?)");
    const levels = [74, 75, 80, 82, 85, 86, 90].map((level) => [level, level]);
    for (const [id, level] of [...levels, [UNKNOWN, 0], [TOWN, 80], [SCRIPTED, 81]]) {
      npc.run(id, `怪${id}`, level);
      monster.run(id, id === TOWN ? 1 : 5000);
    }
    const spawn = mem.prepare("INSERT INTO monster_spawns VALUES (?, ?, ?, ?)");
    const placement = mem.prepare("INSERT INTO map_placements VALUES (?, ?, ?, 'spawn', 3, ?)");
    SPAWNS.forEach(([kind, stageId, npcId, interval = 600], i) => {
      spawn.run(kind, stageId, npcId, i);
      placement.run(kind, stageId, i, interval);
    });
    vi.spyOn(dbModule, "getDb").mockReturnValue(mem);
  });

  afterEach(() => mem.close());

  it("依集中度、刷怪點數、平均等差、kind、id 排序；無名、城鎮、等級不明的地圖不列", () => {
    expect(getTrainingSpots(80).map(key)).toEqual([
      "stage:5", // 100%，3 點
      "stage:4", // 100%，2 點，等差 0
      "sestage:9", // 100%，2 點，等差 2；同分比 kind 再比 id
      "stage:2",
      "stage:3",
      "stage:1", // 67%
      "stage:10", // 50%
    ]);
  });

  it("聚合：重複刷怪點逐點計、怪物種類去重；等級 0 與腳本怪不進分母", () => {
    const spot = getTrainingSpots(80).find((s) => key(s) === "stage:1")!;
    expect(spot).toMatchObject({
      monsterLevelMin: 80,
      monsterLevelMax: 90,
      suitableLevelMin: 80,
      suitableLevelMax: 80,
      monsterCount: 2,
      suitableMonsterCount: 1,
      spawnPoints: 3,
      suitableSpawnPoints: 2,
      suitableMobCount: 6,
      unknownLevelSpawnPoints: 2,
    });
    expect(spot.fitPercent).toBeCloseTo(200 / 3);
    expect(spot.averageLevelDistance).toBeCloseTo(10 / 3); // 等級 0 沒被當成差 80 級
    expect(spot.suitableMonsters.map((m) => [m.npcId, m.image?.url])).toEqual([
      [80, "https://img/80.png"],
    ]);
  });

  it("適配窗口是玩家等級 ±5（含端點）；查無立繪為 null；無效等級回空陣列", () => {
    const spot = getTrainingSpots(80).find((s) => key(s) === "stage:10")!;
    expect(spot.suitableMonsters.map((m) => [m.level, m.image])).toEqual([[75, null], [85, null]]);
    expect(getTrainingSpots(20)).toEqual([]);
    for (const level of [0, 201, 80.5, NaN]) expect(getTrainingSpots(level)).toEqual([]);
  });

  it("getStagesForMonster 依刷怪點數排序，批次版結果相同", () => {
    expect(getStagesForMonster(80).map((s) => [key(s), s.spawnPoints])).toEqual([
      ["stage:1", 3], ["stage:5", 3], ["stage:4", 2], ["stage:8", 1],
    ]);
    const batch = getStagesForMonsters([80, 82, 12345]);
    expect([...batch.keys()]).toEqual([80, 82]);
    for (const [id, stages] of batch) expect(stages).toEqual(getStagesForMonster(id));
    expect(getStagesForMonsters([]).size).toBe(0);
  });

  it("getMonstersAtStage 每種怪一筆、依等級排序，只有全由腳本叫出來的才算 scripted", () => {
    expect(
      getMonstersAtStage("stage", 1).map((m) => [m.npcId, m.spawnPoints, m.scripted]),
    ).toEqual([[UNKNOWN, 2, false], [80, 3, false], [SCRIPTED, 1, true], [90, 1, false]]);
  });
});
