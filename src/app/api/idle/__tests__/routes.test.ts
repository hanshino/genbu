// @vitest-environment node
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { OFFLINE_CAP_MS } from "@/configs/idle";
import { levelPoints } from "@/lib/stat-sim";
import { makeState } from "@/lib/idle/__tests__/fixtures";
import { wornGear } from "@/lib/idle/character";
import { msToTicks, startSave as writeNewSave } from "@/lib/idle-saves";
import { loadIdleData } from "@/lib/queries/idle";
import { getUserDb } from "@/lib/user-db";
import type { IdleState } from "@/lib/idle/types";

// requireAuth / getSession 會讀 cookie 與 origin，這裡換成可控的登入身分。
let sub: string | null = "U_idle";
vi.mock("@/lib/auth/require-auth", () => ({
  requireAuth: async () => (sub ? { sub } : NextResponse.json({ error: "登入已過期，請重新登入。" }, { status: 400 })),
}));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => (sub ? { sub } : null),
}));

import { GET } from "../route";
import { POST as start } from "../start/route";
import { POST as sync } from "../sync/route";
import { POST as allocate } from "../allocate/route";
import { POST as skill } from "../skill/route";
import { POST as jobChange } from "../job-change/route";
import { GET as jobs } from "../jobs/route";
import { POST as weapon } from "../weapon/route";
import { GET as idleData } from "../data/route";
import { POST as refine } from "../refine/route";
import { POST as armory } from "../armory/route";
import { POST as awaken } from "../awaken/route";
import { POST as gearRoute } from "../gear/route";
import { POST as restockRoute } from "../restock/route";

const dir = mkdtempSync(join(tmpdir(), "genbu-idle-routes-"));
const file = join(dir, "user.sqlite");
const original = process.env.GENBU_USER_DB_PATH;
const T0 = Date.UTC(2026, 9, 18, 12, 0, 0);

const SWORD = 304; // 移花宮・劍（男）
const forgetCachedConnection = () => delete (globalThis as { _userDb?: Database.Database })._userDb;

const post = (handler: (r: Request) => Promise<Response>, body: unknown) =>
  handler(new Request("http://localhost/api/idle/x", { method: "POST", body: JSON.stringify(body) }));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = async (res: Response): Promise<Json> => (await res.json()) as Json;

/**
 * 直接準備某個預設角色的 Lv1 存檔（走 idle-saves 的寫入函式）。
 * POST /api/idle/start 只會建立入門弟子，其他門派的測試靠這個開局。
 */
function seedSave(presetId: number, owner: string | null = sub): IdleState {
  const data = loadIdleData(147, presetId);
  if (!data || !owner) throw new Error(`無法準備預設角色 ${presetId} 的存檔`);
  const result = writeNewSave(owner, data, 12345, Date.now());
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

/** 直接寫存檔，用來準備高等級或命中不足這種開局狀態。 */
function putState(state: IdleState) {
  getUserDb()
    .prepare("INSERT OR REPLACE INTO idle_saves (sub, version, state, updated_at) VALUES (?, 1, ?, ?)")
    .run(sub, JSON.stringify(state), T0);
}

beforeAll(() => {
  process.env.GENBU_USER_DB_PATH = file;
  forgetCachedConnection();
});

afterAll(() => {
  getUserDb().close();
  forgetCachedConnection();
  if (original == null) delete process.env.GENBU_USER_DB_PATH;
  else process.env.GENBU_USER_DB_PATH = original;
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  sub = "U_idle";
  getUserDb().prepare("DELETE FROM idle_saves").run();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("idle_saves 資料表", () => {
  it("用 CREATE TABLE IF NOT EXISTS 建立", () => {
    const columns = (getUserDb().pragma("table_info(idle_saves)") as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(["sub", "version", "state", "updated_at"]);
  });
});

describe("GET /api/idle", () => {
  it("沒登入 401，沒存檔回 state: null；全部 no-store", async () => {
    sub = null;
    const denied = await GET();
    expect(denied.status).toBe(401);
    expect(denied.headers.get("Cache-Control")).toBe("no-store");
    sub = "U_idle";
    const empty = await GET();
    expect(empty.headers.get("Cache-Control")).toBe("no-store");
    expect(await read(empty)).toEqual({ state: null });
  });

  it("離線結算：依 now − lastSettledAt 重跑並寫回，回傳摘要與技能選項", async () => {
    seedSave(SWORD);
    vi.setSystemTime(T0 + 3600_000);
    const body = await read(await GET());
    expect(body.offlineSummary.ticks).toBe(msToTicks(3600_000));
    expect(body.offlineSummary.kills).toBeGreaterThan(0);
    expect(body.state.stats.kills).toBe(body.offlineSummary.kills);
    expect(body.state.lastSettledAt).toBe(T0 + 3600_000);
    expect(body.state.saveCounter).toBe(1);
    expect(body.options).toHaveProperty("skills");
    // 再讀一次：同一時間不再有離線時間。
    const again = await read(await GET());
    expect(again.offlineSummary.ticks).toBe(0);
    expect(again.state.stats.kills).toBe(body.state.stats.kills);
  });

  it("離線結算上限 12 小時", async () => {
    seedSave(SWORD);
    vi.setSystemTime(T0 + 48 * 3600_000);
    const body = await read(await GET());
    expect(body.offlineSummary.ticks).toBe(msToTicks(OFFLINE_CAP_MS));
  });
});

describe("POST /api/idle/start", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    name: "江湖",
    gender: "m",
    attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
    ...over,
  });

  it("建立入門弟子・刀（男）：Lv1、名字、屬性與剩餘點數照請求、seed 來自 crypto", async () => {
    const res = await post(start, body({ attributes: { str: 3, pow: 1, vit: 1, agi: 1, dex: 4, wis: 1 }, birthday: { month: 3, day: 14 } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const json = await read(res);
    expect(json.state).toMatchObject({
      name: "江湖",
      birthday: { month: 3, day: 14 },
      presetId: 102,
      gender: "m",
      sectId: 1,
      level: 1,
      exp: 0,
      money: 0,
      attributes: { str: 3, pow: 1, vit: 1, agi: 1, dex: 4, wis: 1 },
      unspentPoints: levelPoints(1) - 5,
      skillId: null,
      stageId: 147,
      saveCounter: 0,
      lastSettledAt: T0,
      phase: { kind: "searching" },
    });
    expect(json.state.weaponItemId).toBeUndefined(); // 入門弟子的武器由資料層固定為 23004
    // 新手裝：背包裡有初心丸 ×5；沒有 gear 欄位 = 穿著新手用布衣、草鞋、圓盾，滿血（含裝備的體力上限）。
    expect(json.state.bag).toEqual({ "24020": 5 });
    expect(json.state.gear).toBeUndefined();
    const data = loadIdleData(147, 102)!;
    expect(wornGear(json.state, data).map((g) => g.id)).toEqual([23002, 23001, 23003]);
    expect(Number.isInteger(json.state.seed)).toBe(true);
    expect(json.options.skills).toEqual([]);
    // 存進資料庫的內容與回應一致。
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toEqual(json.state);
  });

  it("女性用 103；沒填生日就沒有 birthday；名字頭尾空白會去掉；點數可以不用完", async () => {
    const json = await read(await post(start, body({ gender: "f", name: "  Lily ", birthday: null })));
    expect(json.state).toMatchObject({ presetId: 103, gender: "f", sectId: 1, name: "Lily", unspentPoints: levelPoints(1) });
    expect("birthday" in json.state).toBe(false);
  });

  it("兩個存檔的種子不同", async () => {
    const a = await read(await post(start, body()));
    sub = "U_other";
    const b = await read(await post(start, body()));
    expect(a.state.seed).not.toBe(b.state.seed);
    getUserDb().prepare("DELETE FROM idle_saves WHERE sub = 'U_other'").run();
  });

  it("已經有存檔回 409，原本的存檔不變", async () => {
    const first = await read(await post(start, body()));
    const second = await post(start, body({ name: "另一個人", gender: "f" }));
    expect(second.status).toBe(409);
    expect((await read(second)).error).toBe("已經有存檔了。");
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toEqual(first.state);
  });

  it.each([
    ["空的名字", { name: "" }, "請輸入名字。"],
    ["純空白的名字", { name: "   " }, "請輸入名字。"],
    ["沒有名字", { name: undefined }, "請輸入名字。"],
    ["超過 15 位元組", { name: "江".repeat(8) }, "名字最長 15 位元組（英數字算 1、中文字算 2），目前 16。"],
    ["禁用符號 ;", { name: "a;b" }, "名字不能包含「;」。"],
    ["禁用符號 反斜線", { name: "a\\b" }, "名字不能包含「\\」。"],
    ["含 GM（不分大小寫）", { name: "小gM" }, "名字不能包含「GM」。"],
    ["Big5 沒有的字元", { name: "劍😀" }, "遊戲不支援「😀」這個字元。"],
    ["屬性點超過 6 點", { attributes: { str: 8, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 } }, "屬性點最多只能用 6 點。"],
    ["屬性分散後仍超過", { attributes: { str: 4, pow: 4, vit: 1, agi: 1, dex: 1, wis: 2 } }, "屬性點最多只能用 6 點。"],
    ["屬性低於 1", { attributes: { str: 0, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 } }, "屬性不能低於 1。"],
    ["屬性是負數（想用負數換出點數）", { attributes: { str: -5, pow: 12, vit: 1, agi: 1, dex: 1, wis: 1 } }, "屬性不能低於 1。"],
    ["屬性不是整數", { attributes: { str: 1.5, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 } }, "屬性必須是整數。"],
    ["少一項屬性", { attributes: { str: 1, pow: 1, vit: 1, agi: 1, dex: 1 } }, "請提供六項屬性。"],
    ["性別不是 m / f", { gender: "x" }, "請選擇性別。"],
    ["沒有性別", { gender: undefined }, "請選擇性別。"],
    ["生日月份不對", { birthday: { month: 13, day: 1 } }, "生日的月份要在 1 到 12 之間。"],
    ["生日日期不對", { birthday: { month: 2, day: 30 } }, "2 月沒有 30 日。"],
    ["生日格式不對", { birthday: { month: "2", day: 3 } }, "生日格式不正確。"],
  ])("拒絕：%s", async (_label, over, error) => {
    const res = await post(start, body(over));
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await read(res)).error).toBe(error);
    // 被拒絕就不建立存檔。
    expect(await read(await GET())).toEqual({ state: null });
  });

  it("不能再用 presetId 指定角色：舊的請求格式一律被拒絕", async () => {
    for (const presetId of [102, 304, 1220]) {
      const res = await post(start, { presetId });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe("請選擇性別。");
    }
    // 帶著合法欄位也一樣：presetId 被忽略，只會建立入門弟子。
    const json = await read(await post(start, body({ presetId: 304 })));
    expect(json.state).toMatchObject({ presetId: 102, sectId: 1 });
  });

  it("沒登入時回 requireAuth 的錯誤，且 no-store；不會建立存檔", async () => {
    sub = null;
    const res = await post(start, body());
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await read(res)).error).toBe("登入已過期，請重新登入。");
    sub = "U_idle";
    expect(await read(await GET())).toEqual({ state: null });
  });

  it("請求不是 JSON 物件", async () => {
    const res = await start(new Request("http://localhost", { method: "POST", body: "nope" }));
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("請求格式不正確。");
  });
});

describe("POST /api/idle/sync", () => {
  it("伺服器 ticks = min(瀏覽器回報, 實際經過)：回報太多被壓低，回報較少照回報", async () => {
    const s0 = seedSave(SWORD);
    vi.setSystemTime(T0 + 10_000);
    const over = await read(await post(sync, { saveCounter: s0.saveCounter, clientTicks: 10_000_000 }));
    expect(over.summary.ticks).toBe(msToTicks(10_000));
    expect(over.state.saveCounter).toBe(1);
    expect(over.state.lastSettledAt).toBe(T0 + 10_000);

    vi.setSystemTime(T0 + 60_000);
    const under = await read(await post(sync, { saveCounter: 1, clientTicks: 100 }));
    expect(under.summary.ticks).toBe(100);
    expect(under.state.saveCounter).toBe(2);
    // 沒用掉的時間留給下次，不會被吃掉。
    expect(under.state.lastSettledAt).toBeLessThan(T0 + 60_000);
    expect(under.state.lastSettledAt).toBeGreaterThanOrEqual(T0 + 10_000 + 1666);
  });

  it("離線超過 12 小時：sync 一次領完上限，不能分次領走更早的時間", async () => {
    const s0 = seedSave(SWORD);
    const now = T0 + 48 * 3600_000;
    vi.setSystemTime(now);
    const first = await read(await post(sync, { saveCounter: s0.saveCounter, clientTicks: 1_000_000_000 }));
    expect(first.summary.ticks).toBe(msToTicks(OFFLINE_CAP_MS));
    expect(first.state.lastSettledAt).toBe(now);
    const second = await read(await post(sync, { saveCounter: 1, clientTicks: 1_000_000_000 }));
    expect(second.summary.ticks).toBe(0);
  });

  it("結果與直接重跑引擎相同（瀏覽器只送時間、不送結果）", async () => {
    const s0 = seedSave(SWORD);
    vi.setSystemTime(T0 + 600_000);
    const body = await read(await post(sync, { saveCounter: s0.saveCounter, clientTicks: msToTicks(600_000) }));
    const { advance } = await import("@/lib/idle/engine");
    const { loadIdleData } = await import("@/lib/queries/idle");
    const expected = advance(s0, msToTicks(600_000), loadIdleData(147, SWORD)!);
    expect(body.state.stats).toEqual(expected.state.stats);
    expect(body.state.seed).toBe(expected.state.seed);
    expect(body.state.level).toBe(expected.state.level);
  });

  it("saveCounter 不符回 409，帶目前的存檔且不推進", async () => {
    const s0 = seedSave(SWORD);
    vi.setSystemTime(T0 + 10_000);
    const res = await post(sync, { saveCounter: s0.saveCounter + 5, clientTicks: 600 });
    expect(res.status).toBe(409);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await read(res);
    expect(body.error).toContain("重新載入");
    expect(body.state).toEqual(s0);
    const stored = await read(await GET());
    expect(stored.state.saveCounter).toBe(s0.saveCounter + 1); // 這次 GET 才 + 1，前面的 409 沒有寫入
  });

  it.each([
    [{ clientTicks: 10 }],
    [{ saveCounter: 0, clientTicks: -1 }],
    [{ saveCounter: 0, clientTicks: 1.5 }],
    [{ saveCounter: 0, clientTicks: "10" }],
  ])("驗證 %j", async (payload) => {
    seedSave(SWORD);
    const res = await post(sync, payload);
    expect(res.status).toBe(400);
  });

  it("沒有存檔回 404", async () => {
    const res = await post(sync, { saveCounter: 0, clientTicks: 0 });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/idle/allocate", () => {
  it("加點：扣掉成本（1→5 共 4 點），saveCounter + 1", async () => {
    const s0 = seedSave(SWORD);
    const res = await post(allocate, { saveCounter: s0.saveCounter, attributes: { dex: 4 } });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.state.attributes.dex).toBe(5);
    expect(body.state.unspentPoints).toBe(levelPoints(1) - 4);
    expect(body.state.saveCounter).toBe(s0.saveCounter + 1);
  });

  it("點數不夠、負數、小數、未知屬性、空的加點都被拒絕，且不寫入", async () => {
    const s0 = seedSave(SWORD);
    const cases: [unknown, string][] = [
      [{ str: 7 }, "可用點數不足。"],
      [{ str: 3, dex: 4 }, "可用點數不足。"],
      [{ str: -1 }, "屬性點數必須是大於等於 0 的整數。"],
      [{ str: 1.5 }, "屬性點數必須是大於等於 0 的整數。"],
      [{ luck: 1 }, "不認得的屬性：luck。"],
      [{}, "請至少加 1 點屬性。"],
      [{ str: 0 }, "請至少加 1 點屬性。"],
      [null, "請提供要加的屬性點數。"],
    ];
    for (const [attributes, error] of cases) {
      const res = await post(allocate, { saveCounter: s0.saveCounter, attributes });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored.saveCounter).toBe(s0.saveCounter);
    expect(stored.unspentPoints).toBe(levelPoints(1));
  });

  it("先結算到現在再驗證：離線期間升級得到的點數可以用", async () => {
    const s0 = seedSave(SWORD);
    vi.setSystemTime(T0 + 3600_000);
    const res = await post(allocate, { saveCounter: s0.saveCounter, attributes: { str: 7 } });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.state.level).toBeGreaterThan(1);
    expect(body.state.attributes.str).toBe(8);
    expect(body.state.unspentPoints).toBe(levelPoints(body.state.level) - 7);
    expect(body.summary.levelUps).toBe(body.state.level - 1);
  });

  it("成本隨屬性值遞增（nextCost）：10 → 12 花 2 + 2 點，再多一點就不夠", async () => {
    seedSave(SWORD);
    putState(makeState({ attributes: { str: 10, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 }, unspentPoints: 5, lastSettledAt: T0 }));
    const tooMany = await post(allocate, { saveCounter: 0, attributes: { str: 3 } });
    expect(tooMany.status).toBe(400);
    expect((await read(tooMany)).error).toBe("可用點數不足。");
    const ok = await read(await post(allocate, { saveCounter: 0, attributes: { str: 2 } }));
    expect(ok.state.attributes.str).toBe(12);
    expect(ok.state.unspentPoints).toBe(1);
  });

  it("saveCounter 不符回 409", async () => {
    const s0 = seedSave(SWORD);
    const res = await post(allocate, { saveCounter: s0.saveCounter + 1, attributes: { str: 1 } });
    expect(res.status).toBe(409);
    expect((await read(res)).state).toEqual(s0);
  });

  it("命中不足暫停中，配點後解除暫停", async () => {
    seedSave(SWORD);
    putState(
      makeState({
        lastSettledAt: T0,
        phase: { kind: "blocked", monsterId: 5408, required: 100 },
      }),
    );
    const res = await post(allocate, { saveCounter: 0, attributes: { dex: 1 } });
    const body = await read(res);
    expect(body.state.phase).toEqual({ kind: "searching", remaining: 180 });
  });
});

describe("POST /api/idle/skill", () => {
  it("Lv1 沒有可學的技能：指定技能被拒絕，null（自動）可以", async () => {
    seedSave(SWORD);
    const bad = await post(skill, { saveCounter: 0, skillId: 112 });
    expect(bad.status).toBe(400);
    expect((await read(bad)).error).toBe("目前的等級或武器不能使用這個技能。");
    const ok = await post(skill, { saveCounter: 0, skillId: null });
    expect(ok.status).toBe(200);
  });

  it("Lv15 拿劍可以選星雲劍法，技能等級取可學的最高級；武器不符的掌法被拒絕", async () => {
    seedSave(SWORD);
    putState(
      makeState({
        level: 15,
        unspentPoints: 0,
        attributes: { str: 20, pow: 1, vit: 1, agi: 1, dex: 20, wis: 1 },
        lastSettledAt: T0,
      }),
    );
    const bad = await post(skill, { saveCounter: 0, skillId: 114 });
    expect(bad.status).toBe(400);
    const ok = await read(await post(skill, { saveCounter: 0, skillId: 112 }));
    expect(ok.state.skillId).toBe(112);
    expect(ok.state.skillLevel).toBe(2);
    expect(ok.options.skills.map((o: { skillId: number }) => o.skillId)).toContain(112);
    expect(typeof ok.options.defaultSkillId).toBe("number");
  });

  it("驗證請求內容", async () => {
    seedSave(SWORD);
    expect((await post(skill, { saveCounter: 0, skillId: "112" })).status).toBe(400);
    expect((await post(skill, { saveCounter: 0 })).status).toBe(400);
    expect((await post(skill, { skillId: null })).status).toBe(400);
  });
});

describe("POST /api/idle/job-change", () => {
  const novice = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 102, sectId: 1, gender: "m", level: 9, unspentPoints: 0, lastSettledAt: T0, ...over });

  it("Lv9 的入門弟子轉入移花宮：換預設角色、技能重設，技能選項來自新門派", async () => {
    putState(novice({ skillId: null }));
    const res = await post(jobChange, { saveCounter: 0, sectId: 4 });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await read(res);
    expect(body.state).toMatchObject({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", skillId: null, saveCounter: 1 });
    expect(body.state.skillLevel).toBeGreaterThan(0);
    const ids = body.options.skills.map((o: { skillId: number }) => o.skillId);
    expect(ids).toContain(112); // 星雲劍法，Lv9 可學
    expect(typeof body.options.defaultSkillId).toBe("number");
  });

  it("依性別挑預設角色：女性惡人谷 203、天外天 407", async () => {
    putState(novice({ presetId: 103, gender: "f" }));
    const bad = await read(await post(jobChange, { saveCounter: 0, sectId: 2 }));
    expect(bad.state).toMatchObject({ presetId: 203, sectId: 2, gender: "f" });
    putState(novice({ presetId: 103, gender: "f" }));
    const sky = await read(await post(jobChange, { saveCounter: 0, sectId: 8 }));
    expect(sky.state).toMatchObject({ presetId: 407, sectId: 8 });
  });

  it("沒到 9 級被拒絕，且不寫入", async () => {
    putState(novice({ level: 8 }));
    const res = await post(jobChange, { saveCounter: 0, sectId: 4 });
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("需要到 9 級才能轉職。");
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toMatchObject({ presetId: 102, sectId: 1, saveCounter: 0 });
  });

  it("已經有門派不能再轉職", async () => {
    putState(makeState({ level: 20, lastSettledAt: T0 }));
    const res = await post(jobChange, { saveCounter: 0, sectId: 2 });
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("已經拜入門派，不能再轉職。");
  });

  it.each([[{}], [{ sectId: 1 }], [{ sectId: 16 }], [{ sectId: "4" }], [{ sectId: null }]])(
    "不能轉入的門派 %j 被拒絕",
    async (extra) => {
      putState(novice());
      const res = await post(jobChange, { saveCounter: 0, ...extra });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe("請選擇要拜入的門派。");
    },
  );

  it("缺少 saveCounter 回 400；舊的 saveCounter 回 409 並帶目前的存檔", async () => {
    putState(novice());
    expect((await post(jobChange, { sectId: 4 })).status).toBe(400);
    const stale = await post(jobChange, { saveCounter: 3, sectId: 4 });
    expect(stale.status).toBe(409);
    expect(stale.headers.get("Cache-Control")).toBe("no-store");
    const body = await read(stale);
    expect(body.state).toMatchObject({ presetId: 102, sectId: 1 });
  });

  it("沒有存檔回 404", async () => {
    const res = await post(jobChange, { saveCounter: 0, sectId: 4 });
    expect(res.status).toBe(404);
  });
});

describe("GET /api/idle/jobs", () => {
  const jobsFor = (gender: string) => jobs(new Request(`http://localhost/api/idle/jobs?gender=${gender}`));

  it("三個門派：名稱、預設角色、武器、代表招式與預覽動作圖；可以快取", async () => {
    const res = await jobsFor("m");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("public");
    const body = await read(res);
    expect(body.jobs.map((j: Json) => [j.sectId, j.sectName, j.presetId, j.weaponName])).toEqual([
      [2, "惡人谷", 202, "青銅刀"],
      [4, "移花宮", 304, "長劍"],
      [8, "天外天", 406, "匕首"],
    ]);
    for (const job of body.jobs as Json[]) {
      expect(job.presetLabel).toContain("・");
      expect(job.skills.length).toBeGreaterThan(0);
      expect(job.skills.length).toBeLessThanOrEqual(3);
      const levels = job.skills.map((s: Json) => s.learnLevel);
      expect(levels).toEqual([...levels].sort((a: number, b: number) => a - b));
      expect(job.sprite.url).toEqual(expect.any(String));
      expect(job.sprite.cellW).toBeGreaterThan(0);
    }
    expect(body.jobs.map((j: Json) => j.styles.map((s: Json) => [s.key, s.enabled]))).toEqual([
      [["blade", true], ["trick", true]],
      [["sword", true], ["palm", true]],
      [["sting", true], ["poison", false]],
    ]);
    // 移花宮拿劍：掌法（要空手）不列在代表招式裡。
    const flower = (body.jobs as Json[]).find((j) => j.sectId === 4)!;
    expect(flower.skills.map((s: Json) => s.name)).not.toContain("無相明玉掌");
  });

  it("女性用女性預設角色", async () => {
    const body = await read(await jobsFor("f"));
    expect(body.jobs.map((j: Json) => j.presetId)).toEqual([203, 305, 407]);
  });

  it.each(["", "x"])("性別 %j 回 400", async (gender) => {
    expect((await jobsFor(gender)).status).toBe(400);
  });
});

describe("POST /api/idle/weapon", () => {
  const flower = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 15, unspentPoints: 0, lastSettledAt: T0, ...over });
  const ids = (body: Json) => body.options.skills.map((o: { skillId: number }) => o.skillId);

  it("移花宮換手套練掌法：換空手外觀、指定武器、技能改回自動，技能選項換成掌法", async () => {
    putState(flower({ skillId: 112, skillLevel: 2 }));
    const res = await post(weapon, { saveCounter: 0, style: "palm" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await read(res);
    expect(body.state).toMatchObject({ presetId: 300, weaponItemId: 20259, sectId: 4, skillId: null, saveCounter: 1 });
    expect(ids(body)).toContain(114); // 無相明玉掌
    expect(ids(body)).not.toContain(112); // 星雲劍法要拿劍
    // 換回劍。
    const back = await read(await post(weapon, { saveCounter: 1, style: "sword" }));
    expect(back.state).toMatchObject({ presetId: 304, weaponItemId: 20101, skillId: null });
    expect(ids(back)).toContain(112);
    expect(ids(back)).not.toContain(114);
  });

  it("惡人谷：詐招要拿手套，刀法拿刀；女性用女性外觀", async () => {
    putState(flower({ presetId: 203, weaponItemId: 20001, sectId: 2, gender: "f" }));
    const bladeBody = await read(await post(weapon, { saveCounter: 0, style: "blade" })); // 已經是刀法：同樣可以
    expect(bladeBody.state).toMatchObject({ presetId: 203, weaponItemId: 20001 });
    expect(ids(bladeBody)).toContain(105); // 血殺刀
    const trick = await read(await post(weapon, { saveCounter: 1, style: "trick" }));
    expect(trick.state).toMatchObject({ presetId: 201, weaponItemId: 20259, sectId: 2, gender: "f" });
    expect(ids(trick)).toContain(102); // 灑沙（詐招）
    expect(ids(trick)).not.toContain(105);
  });

  it("入門弟子被拒絕", async () => {
    putState(makeState({ presetId: 102, sectId: 1, gender: "m", level: 9, lastSettledAt: T0 }));
    const res = await post(weapon, { saveCounter: 0, style: "palm" });
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("入門弟子還不能換武器，先轉職拜入門派吧。");
  });

  it("不認得的武器、別的門派的武器、尚未開放的毒術都被拒絕，且不寫入", async () => {
    putState(makeState({ presetId: 406, weaponItemId: 20301, sectId: 8, gender: "m", level: 15, lastSettledAt: T0 }));
    const cases: [unknown, string][] = [
      [{ style: "blade" }, "不認得這種武器。"], // 惡人谷的流派
      [{ style: "nope" }, "不認得這種武器。"],
      [{ style: "poison" }, "毒術：毒術流派（手套／拂塵）之後開放。"],
      [{ style: 1 }, "請選擇武器。"],
      [{}, "請選擇武器。"],
    ];
    for (const [extra, error] of cases) {
      const res = await post(weapon, { saveCounter: 0, ...(extra as object) });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toMatchObject({ presetId: 406, saveCounter: 0 });
  });

  it("缺少 saveCounter 回 400；舊的 saveCounter 回 409；沒有存檔回 404", async () => {
    expect((await post(weapon, { style: "palm" })).status).toBe(400);
    expect((await post(weapon, { saveCounter: 0, style: "palm" })).status).toBe(404);
    putState(flower());
    const stale = await post(weapon, { saveCounter: 4, style: "palm" });
    expect(stale.status).toBe(409);
    expect((await read(stale)).state).toMatchObject({ presetId: 304 });
  });

  it("轉職後預設流派寫進存檔（刀法 20001），再換武器不需要重新轉職", async () => {
    putState(makeState({ presetId: 102, sectId: 1, gender: "m", level: 9, lastSettledAt: T0 }));
    const changed = await read(await post(jobChange, { saveCounter: 0, sectId: 2 }));
    expect(changed.state).toMatchObject({ presetId: 202, weaponItemId: 20001 });
    const trick = await read(await post(weapon, { saveCounter: 1, style: "trick" }));
    expect(trick.state).toMatchObject({ presetId: 200, weaponItemId: 20259 });
  });
});

describe("GET /api/idle/data 的 weapon 參數", () => {
  const get = (query: string) => idleData(new Request(`http://localhost/api/idle/data?${query}`));

  it("空手外觀的預設角色拿指定武器；不是武器流派的組合被拒絕", async () => {
    const ok = await get("preset=300&weapon=20259");
    expect(ok.status).toBe(200);
    const body = await read(ok);
    expect(body.data.weapon).toMatchObject({ id: 20259, typeName: "PUNCHER" });
    expect(body.data.skills.length).toBeGreaterThan(0);
    expect((await get("preset=300&weapon=20001")).status).toBe(404);
    expect((await get("preset=304&weapon=20259")).status).toBe(404);
    expect((await get("preset=300&weapon=abc")).status).toBe(400);
    expect((await read(await get("preset=300"))).data.weapon).toBeNull(); // 沒指定：預設角色沒有武器
  });
});

describe("GET /api/idle/data 的武器線與掉寶", () => {
  const get = (query: string) => idleData(new Request(`http://localhost/api/idle/data?${query}`));

  it("移花宮劍法：武器線是長劍起頭的劍；可以載入武器線上的武器，別的類型被拒絕", async () => {
    const body = await read(await get("preset=304"));
    expect(body.data.armory[0]).toMatchObject({ id: 20101, free: true, level: 5 });
    expect(body.data.armory.slice(1).every((w: { free: boolean }) => !w.free)).toBe(true);
    const upgraded = await get("preset=304&weapon=20121");
    expect(upgraded.status).toBe(200);
    expect((await read(upgraded)).data.weapon).toMatchObject({ id: 20121, name: "精工秋水劍" });
    expect((await get("preset=304&weapon=20011")).status).toBe(404); // 精工獵刀是刀
  });

  it("入門弟子：預設新手用青銅刀，武器線是刀；拳套武器線用 pdamage", async () => {
    const novice = await read(await get("preset=102"));
    expect(novice.data.weapon).toMatchObject({ id: 23004 });
    expect(novice.data.armory.map((w: { id: number }) => w.id).slice(0, 3)).toEqual([23004, 20001, 20008]);
    const palm = await read(await get("preset=300&weapon=20259"));
    expect(palm.data.armory[0]).toMatchObject({ id: 20259, free: true, damage: [15, 17] });
  });

  it("雷島淺灘的怪帶掉寶表，掉落物有名稱與煉化值", async () => {
    const body = await read(await get("preset=304"));
    const turtle = body.data.monsters[5408];
    expect(turtle.drops.length).toBeGreaterThan(3);
    expect(turtle.drops.every((d: { itemId: number; weight: number }) => d.itemId !== 0 && d.weight > 0)).toBe(true);
    expect(body.data.items[24527]).toMatchObject({ name: "龜殼", value: 147 });
  });
});

describe("POST /api/idle/refine", () => {
  const flower = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 12, lastSettledAt: T0, ...over });

  it("全部煉化：照 items.value 換成煉化值，背包清空", async () => {
    putState(flower({ bag: { "24527": 2, "26069": 3 }, refine: 5 }));
    const res = await post(refine, { saveCounter: 0 });
    expect(res.status).toBe(200);
    expect((await read(res)).state).toMatchObject({ bag: {}, refine: 5 + 2 * 147 + 3 * 67, saveCounter: 1 });
  });

  it("魂石先收著：全部煉化跳過它，指定它會被拒絕", async () => {
    putState(flower({ bag: { "24527": 2, "26861": 1 } }));
    const body = await read(await post(refine, { saveCounter: 0 }));
    expect(body.state).toMatchObject({ bag: { "26861": 1 }, refine: 2 * 147 });
    const res = await post(refine, { saveCounter: 1, itemId: 26861 });
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("魂石不能煉化，先收著。");
  });

  it("只煉一格", async () => {
    putState(flower({ bag: { "24527": 2, "26069": 3 } }));
    const body = await read(await post(refine, { saveCounter: 0, itemId: 26069 }));
    expect(body.state).toMatchObject({ bag: { "24527": 2 }, refine: 201 });
  });

  it("空背包、沒有的道具、格式錯誤被拒絕；舊的 saveCounter 回 409", async () => {
    putState(flower({ bag: { "24527": 1 } }));
    expect((await read(await post(refine, { saveCounter: 0, itemId: 26069 }))).error).toBe("背包裡沒有這個道具。");
    expect((await post(refine, { saveCounter: 0, itemId: "x" })).status).toBe(400);
    expect((await post(refine, {})).status).toBe(400);
    expect((await post(refine, { saveCounter: 3 })).status).toBe(409);
    putState(flower());
    expect((await read(await post(refine, { saveCounter: 0 }))).error).toBe("背包是空的。");
  });
});

describe("POST /api/idle/awaken", () => {
  // 拿著精工秋水劍（Lv10，可覺醒）的移花宮。
  const holding = (over: Partial<IdleState> = {}) =>
    makeState({
      presetId: 304,
      weaponItemId: 20121,
      weapons: [20102, 20121],
      sectId: 4,
      gender: "m",
      level: 12,
      lastSettledAt: T0,
      ...over,
    });

  it("+1 到 +3 必定成功：扣煉化值、等級記在這把；回傳的面板資料不用換", async () => {
    putState(holding({ refine: 7000 }));
    let counter = 0;
    for (const [level, left] of [[1, 6500], [2, 5500], [3, 500]] as const) {
      const res = await post(awaken, { saveCounter: counter, itemId: 20121 });
      expect(res.status).toBe(200);
      const body = await read(res);
      expect(body.state).toMatchObject({ awaken: { "20121": level }, refine: left, saveCounter: counter + 1 });
      counter += 1;
    }
  });

  it("+4 起有失敗：不論成敗都扣費用；成功升一級，失敗等級不變（+5 以內）", async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 40 && seen.size < 2; i++) {
      putState(holding({ refine: 10_000, awaken: { "20121": 3 } }));
      const body = await read(await post(awaken, { saveCounter: 0, itemId: 20121 }));
      expect(body.state.refine).toBe(0);
      seen.add(body.state.awaken["20121"]);
    }
    // 90% 成功：40 次裡幾乎一定兩種結果都看得到；不會出現 3、4 以外的等級。
    expect([...seen].every((l) => l === 3 || l === 4)).toBe(true);
  });

  it("+6 失敗退一階：+5 擲到失敗時變成 +4（擲 60 次，至少一次退階、沒有其他結果）", async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 60 && !seen.has(4); i++) {
      putState(holding({ refine: 30_000, awaken: { "20121": 5 } }));
      const body = await read(await post(awaken, { saveCounter: 0, itemId: 20121 }));
      seen.add(body.state.awaken["20121"]);
    }
    expect(seen.has(4)).toBe(true);
    expect([...seen].every((l) => l === 4 || l === 6)).toBe(true);
  });

  it("拒絕且不寫入：不是身上的、不能覺醒的、到頂、煉化值不夠、格式錯誤；舊的 saveCounter 回 409", async () => {
    putState(holding({ refine: 100_000, awaken: { "20121": 7 } }));
    const cases: [number, string][] = [
      [20102, "只能覺醒身上的兵器。"],
      [20121, "精工秋水劍已經覺醒到頂了。"],
    ];
    for (const [itemId, error] of cases) {
      const res = await post(awaken, { saveCounter: 0, itemId });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    putState(holding({ weaponItemId: 20102, refine: 100_000 }));
    expect((await read(await post(awaken, { saveCounter: 0, itemId: 20102 }))).error).toBe("只有精工兵器能覺醒。");
    putState(holding({ refine: 400 }));
    expect((await read(await post(awaken, { saveCounter: 0, itemId: 20121 }))).error).toBe("煉化值不夠，還差 100。");
    expect((await post(awaken, { saveCounter: 0 })).status).toBe(400);
    expect((await post(awaken, { itemId: 20121 })).status).toBe(400);
    expect((await post(awaken, { saveCounter: 5, itemId: 20121 })).status).toBe(409);
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toMatchObject({ refine: 400, saveCounter: 0 });
    expect(stored.awaken).toBeUndefined();
  });
});

describe("POST /api/idle/armory", () => {
  const flower = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 12, lastSettledAt: T0, ...over });

  it("兌換秋水劍：扣煉化值、進武器庫、換上；招式設定保留", async () => {
    putState(flower({ refine: 2000, skillId: 112, skillLevel: 1 }));
    const res = await post(armory, { saveCounter: 0, itemId: 20102 });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.state).toMatchObject({ weaponItemId: 20102, weapons: [20102], refine: 2000 - 1470, skillId: 112, saveCounter: 1 });
    // 換回預設的長劍不用煉化值。
    const back = await read(await post(armory, { saveCounter: 1, itemId: 20101 }));
    expect(back.state).toMatchObject({ weaponItemId: 20101, weapons: [20102], refine: 530 });
  });

  it("要一把一把換：沒有秋水劍不能直接換精工秋水劍；等級不足、煉化值不夠、別的類型都被拒絕且不寫入", async () => {
    putState(flower({ refine: 100_000 }));
    const cases: [number, string][] = [
      [20121, "要先兌換秋水劍。"],
      [20103, "需要 Lv15 才能使用避邪劍。"],
      [20011, "目前的武器流派不能用這把武器。"],
    ];
    for (const [itemId, error] of cases) {
      const res = await post(armory, { saveCounter: 0, itemId });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    putState(flower({ refine: 100 }));
    expect((await read(await post(armory, { saveCounter: 0, itemId: 20102 }))).error).toBe("煉化值不夠，還差 1370。");
    const stored = JSON.parse(
      (getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state,
    ) as IdleState;
    expect(stored).toMatchObject({ weaponItemId: 20101, refine: 100, saveCounter: 0 });
  });

  it("入門弟子可以換刀；轉入惡人谷刀法時拿著換到的最好那把，換流派再換回來也是", async () => {
    putState(makeState({ presetId: 102, sectId: 1, gender: "m", level: 9, refine: 5000, lastSettledAt: T0 }));
    const a = await read(await post(armory, { saveCounter: 0, itemId: 20001 }));
    expect(a.state).toMatchObject({ weaponItemId: 20001, weapons: [20001] });
    const b = await read(await post(armory, { saveCounter: 1, itemId: 20008 }));
    expect(b.state).toMatchObject({ weaponItemId: 20008, weapons: [20001, 20008], refine: 5000 - 216 - 1020 });
    const job = await read(await post(jobChange, { saveCounter: 2, sectId: 2 }));
    expect(job.state).toMatchObject({ presetId: 202, weaponItemId: 20008 });
    const trick = await read(await post(weapon, { saveCounter: 3, style: "trick" }));
    expect(trick.state).toMatchObject({ presetId: 200, weaponItemId: 20259 });
    const blade = await read(await post(weapon, { saveCounter: 4, style: "blade" }));
    expect(blade.state).toMatchObject({ presetId: 202, weaponItemId: 20008 });
  });

  it("轉入移花宮：入門換的刀用不到，拿預設長劍", async () => {
    putState(makeState({ presetId: 102, sectId: 1, gender: "m", level: 9, weapons: [20001], weaponItemId: 20001, lastSettledAt: T0 }));
    const job = await read(await post(jobChange, { saveCounter: 0, sectId: 4 }));
    expect(job.state).toMatchObject({ presetId: 304, weaponItemId: 20101, weapons: [20001] });
  });

  it("格式錯誤回 400；沒有存檔回 404", async () => {
    expect((await post(armory, { saveCounter: 0 })).status).toBe(400);
    expect((await post(armory, { saveCounter: 0, itemId: 20102 })).status).toBe(404);
  });
});

describe("GET /api/idle/data 的防具、回血藥與怪物反擊（真資料）", () => {
  const get = (query: string) => idleData(new Request(`http://localhost/api/idle/data?${query}`));

  it("防具線：甲、袍、頭、腳、盾各自依等級排列，數值照 items；甲、鞋、盾的第一件是新手裝", async () => {
    const { data } = await read(await get("preset=304"));
    const line = (l: string) => data.gear.filter((g: { line: string }) => g.line === l).map((g: { id: number }) => g.id);
    expect(line("armor")).toEqual([23002, 21042, 21043, 21044, 21045]);
    expect(line("robe")).toEqual([21062, 21063, 21064, 21065]);
    expect(line("cap")).toEqual([20901, 20902, 20903, 20904, 20905]);
    expect(line("foot")).toEqual([23001, 21143, 21144, 21145, 21146]);
    expect(line("shield")).toEqual([23003, 20801, 20802, 20803, 20804]);
    expect(data.gear.find((g: { id: number }) => g.id === 23002)).toMatchObject({ name: "新手用布衣", level: 1, stats: { def: 20 } });
    const leather = data.gear.find((g: { id: number }) => g.id === 21042);
    expect(leather).toMatchObject({ name: "短皮衣", slot: "body", level: 7, value: 75, stats: { def: 27, mdef: 14 } });
    expect(data.gear.find((g: { id: number }) => g.id === 20902).stats).toMatchObject({ hit: 1 });
    expect(data.twoHanded).toBe(false);
  });

  it("拳套是雙手武器；五苓散回 30、新手的初心丸回 20、藥鋪四種活絡藥照最低價；海馬、龜會反擊（龜攻速 1 比較慢）", async () => {
    expect((await read(await get("preset=300&weapon=20259"))).data.twoHanded).toBe(true);
    const { data } = await read(await get("preset=304"));
    expect(data.potions).toEqual({ 24001: 50, 24002: 100, 24003: 200, 24004: 350, 24016: 30, 24020: 20 });
    expect(data.items[24020].name).toBe("初心丸");
    expect(data.items[24001].name).toBe("小活絡藥");
    expect(data.shopPotions).toEqual([
      { itemId: 24001, price: 31 },
      { itemId: 24002, price: 77 },
      { itemId: 24003, price: 187 },
      { itemId: 24004, price: 425 },
    ]);
    expect(data.monsters[5407].attack).toEqual({ damageMin: 17, damageMax: 18, hit: 46, critical: 1, swingTicks: 60 });
    expect(data.monsters[5408].attack).toEqual({ damageMin: 19, damageMax: 21, hit: 48, critical: 2, swingTicks: 72 });
  });
});

describe("POST /api/idle/gear", () => {
  const flower = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 12, lastSettledAt: T0, ...over });
  const stored = () =>
    JSON.parse((getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state) as IdleState;

  it("兌換短皮衣：扣煉化值、記進已兌換、穿上；再換袍線的藤布袍，短皮衣留著可以換回來", async () => {
    putState(flower({ refine: 1000 }));
    const a = await read(await post(gearRoute, { saveCounter: 0, itemId: 21042 }));
    expect(a.state).toMatchObject({ gear: { body: 21042 }, armors: [21042], refine: 925, saveCounter: 1 });
    const b = await read(await post(gearRoute, { saveCounter: 1, itemId: 21062 }));
    expect(b.state).toMatchObject({ gear: { body: 21062 }, armors: [21042, 21062], refine: 850 });
    const c = await read(await post(gearRoute, { saveCounter: 2, itemId: 21042 }));
    expect(c.state).toMatchObject({ gear: { body: 21042 }, armors: [21042, 21062], refine: 850 });
  });

  it("各部位分開穿；要一件一件換、等級要到；煉化值不夠被拒絕且不寫入", async () => {
    putState(flower({ refine: 100_000 }));
    const cap = await read(await post(gearRoute, { saveCounter: 0, itemId: 20901 }));
    const foot = await read(await post(gearRoute, { saveCounter: 1, itemId: 21143 }));
    // 第一次換防具時，預設的新手裝一起寫進存檔（衣、盾還穿著）。
    expect(foot.state.gear).toEqual({ body: 23002, left: 23003, cap: 20901, foot: 21143 });
    expect(cap.state.refine - foot.state.refine).toBe(22);
    const cases: [number, string][] = [
      [21043, "要先兌換短皮衣。"],
      [21044, "需要 Lv17 才能穿軟皮衣。"],
      [21143, "已經穿著布鞋了。"],
      [20101, "這件防具不能兌換。"],
    ];
    for (const [itemId, error] of cases) {
      const res = await post(gearRoute, { saveCounter: 2, itemId });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    putState(flower({ refine: 10 }));
    expect((await read(await post(gearRoute, { saveCounter: 0, itemId: 21042 }))).error).toBe("煉化值不夠，還差 65。");
    expect(stored()).toMatchObject({ refine: 10, saveCounter: 0 });
    expect(stored().gear).toBeUndefined();
  });

  it("拳套不能裝盾；拿劍裝了盾之後換成掌法，盾還在存檔裡但不計入", async () => {
    putState(makeState({ presetId: 300, weaponItemId: 20259, sectId: 4, gender: "m", level: 12, refine: 1000, lastSettledAt: T0 }));
    expect((await read(await post(gearRoute, { saveCounter: 0, itemId: 20801 }))).error).toBe("拳套用雙手，不能裝盾。");
    putState(flower({ refine: 1000 }));
    const shield = await read(await post(gearRoute, { saveCounter: 0, itemId: 20801 }));
    expect(shield.state.gear).toEqual({ body: 23002, foot: 23001, left: 20801 });
    const palm = await read(await post(weapon, { saveCounter: 1, style: "palm" }));
    expect(palm.state).toMatchObject({ presetId: 300, gear: { left: 20801 } });
  });

  it("穿上防具後回傳的存檔體力不超過新的上限；格式錯誤 400、沒存檔 404、舊計數 409", async () => {
    putState(flower({ refine: 1000, hp: 99_999 }));
    const body = await read(await post(gearRoute, { saveCounter: 0, itemId: 21042 }));
    expect(body.state.hp).toBeLessThan(99_999);
    expect((await post(gearRoute, { saveCounter: 0 })).status).toBe(400);
    expect((await post(gearRoute, { saveCounter: 9, itemId: 21062 })).status).toBe(409);
    getUserDb().prepare("DELETE FROM idle_saves").run();
    expect((await post(gearRoute, { saveCounter: 0, itemId: 21042 })).status).toBe(404);
  });
});

describe("回血藥不煉化", () => {
  it("全部煉化跳過五苓散，指定煉五苓散被拒絕", async () => {
    putState(makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 12, lastSettledAt: T0, bag: { "24016": 3, "24527": 1 } }));
    const body = await read(await post(refine, { saveCounter: 0 }));
    expect(body.state).toMatchObject({ bag: { "24016": 3 }, refine: 147 });
    const res = await post(refine, { saveCounter: 1, itemId: 24016 });
    expect(res.status).toBe(400);
    expect((await read(res)).error).toBe("五苓散留著自動喝，不能煉化。");
  });
});

describe("POST /api/idle/restock", () => {
  const flower = (over: Partial<IdleState> = {}) =>
    makeState({ presetId: 304, weaponItemId: 20101, sectId: 4, gender: "m", level: 12, lastSettledAt: T0, ...over });

  it("沒設定的存檔照預設補小活絡藥 10 瓶；改成中活絡藥 5 瓶馬上用金錢補到 5 瓶", async () => {
    putState(flower({ money: 1000 }));
    const a = await read(await post(restockRoute, { saveCounter: 0, itemId: 24002, keep: 5 }));
    // 改設定前先結算（0 tick）：舊設定（預設小活絡藥 10 瓶）先補，再照新設定補中活絡藥。
    expect(a.state).toMatchObject({
      restock: { itemId: 24002, keep: 5 },
      bag: { 24001: 10, 24002: 5 },
      money: 1000 - 31 * 10 - 77 * 5,
      saveCounter: 1,
    });
    expect(a.state.stats).toMatchObject({ bought: 15, spent: 31 * 10 + 77 * 5 });
  });

  it("keep 0 = 不買；錢不夠買得起幾瓶算幾瓶", async () => {
    putState(flower({ money: 100, restock: { itemId: 24001, keep: 0 } }));
    const off = await read(await post(restockRoute, { saveCounter: 0, itemId: 24003, keep: 0 }));
    expect(off.state).toMatchObject({ money: 100, restock: { itemId: 24003, keep: 0 } });
    expect(off.state.bag ?? {}).toEqual({});
    const some = await read(await post(restockRoute, { saveCounter: 1, itemId: 24001, keep: 20 }));
    expect(some.state).toMatchObject({ money: 100 - 31 * 3, bag: { 24001: 3 } });
  });

  it("驗證請求內容：藥鋪沒賣的藥、瓶數超出範圍或不是整數、缺 saveCounter、舊的 saveCounter、沒有存檔", async () => {
    putState(flower({ money: 0 }));
    const cases: [unknown, unknown, string][] = [
      [24016, 5, "藥鋪沒有賣這種藥。"],
      [20101, 5, "藥鋪沒有賣這種藥。"],
      ["24001", 5, "藥鋪沒有賣這種藥。"],
      [24001, -1, "保持的瓶數要在 0 到 99 之間。"],
      [24001, 100, "保持的瓶數要在 0 到 99 之間。"],
      [24001, 2.5, "保持的瓶數要在 0 到 99 之間。"],
      [24001, undefined, "保持的瓶數要在 0 到 99 之間。"],
    ];
    for (const [itemId, keep, error] of cases) {
      const res = await post(restockRoute, { saveCounter: 0, itemId, keep });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toBe(error);
    }
    const saved = JSON.parse((getUserDb().prepare("SELECT state FROM idle_saves WHERE sub = ?").get(sub) as { state: string }).state);
    expect(saved).toMatchObject({ saveCounter: 0 });
    expect(saved.restock).toBeUndefined();
    expect((await post(restockRoute, { itemId: 24001, keep: 5 })).status).toBe(400);
    expect((await post(restockRoute, { saveCounter: 9, itemId: 24001, keep: 5 })).status).toBe(409);
    getUserDb().prepare("DELETE FROM idle_saves").run();
    expect((await post(restockRoute, { saveCounter: 0, itemId: 24001, keep: 5 })).status).toBe(404);
  });
});
