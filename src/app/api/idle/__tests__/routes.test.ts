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
import { advance } from "@/lib/idle/engine";
import { msToTicks, readSave } from "@/lib/idle-saves";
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
import { POST as gear } from "../gear/route";
import { POST as restock } from "../restock/route";

const dir = mkdtempSync(join(tmpdir(), "genbu-idle-routes-"));
const original = process.env.GENBU_USER_DB_PATH;
const T0 = Date.UTC(2026, 9, 18, 12, 0, 0);
const HOUR = 3600_000;
const forgetCachedConnection = () => delete (globalThis as { _userDb?: Database.Database })._userDb;

type Handler = (r: Request) => Promise<Response>;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = async (res: Response): Promise<Json> => (await res.json()) as Json;
const post = (handler: Handler, body: unknown) =>
  handler(new Request("http://localhost/api/idle/x", { method: "POST", body: JSON.stringify(body) }));
const stored = () => readSave("U_idle");

/** 移花宮・劍（男）Lv12 的存檔；over 改成其他開局。 */
function putState(over: Partial<IdleState> = {}): IdleState {
  const state = makeState({ weaponItemId: 20101, level: 12, lastSettledAt: T0, ...over });
  getUserDb()
    .prepare("INSERT OR REPLACE INTO idle_saves (sub, version, state, updated_at) VALUES (?, 1, ?, ?)")
    .run("U_idle", JSON.stringify(state), T0);
  return state;
}
const NOVICE: Partial<IdleState> = { presetId: 102, sectId: 1, weaponItemId: undefined, level: 9 };

/** 逐筆送出，每筆都要是 400、錯誤訊息相符，而且存檔完全沒動。 */
async function expectRejected(handler: Handler, cases: [Json, string][]) {
  const before = stored();
  for (const [payload, error] of cases) {
    const res = await post(handler, { saveCounter: 0, ...payload });
    expect([res.status, (await read(res)).error], JSON.stringify(payload)).toEqual([400, error]);
  }
  expect(stored()).toEqual(before);
}

beforeAll(() => {
  process.env.GENBU_USER_DB_PATH = join(dir, "user.sqlite");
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

describe.each<[string, Handler, Json]>([
  ["sync", sync, { clientTicks: 600 }],
  ["allocate", allocate, { attributes: { str: 1 } }],
  ["skill", skill, { skillId: null }],
  ["job-change", jobChange, { sectId: 4 }],
  ["weapon", weapon, { style: "palm" }],
  ["refine", refine, {}],
  ["awaken", awaken, { itemId: 20121 }],
  ["armory", armory, { itemId: 20102 }],
  ["gear", gear, { itemId: 21042 }],
  ["restock", restock, { itemId: 24001, keep: 5 }],
])("POST /api/idle/%s 的共同檢查", (_name, handler, payload) => {
  it("沒登入、不是 JSON 物件、缺 saveCounter、沒有存檔都被拒絕", async () => {
    sub = null;
    const denied = await post(handler, { saveCounter: 0, ...payload });
    expect([denied.status, denied.headers.get("Cache-Control")]).toEqual([400, "no-store"]);
    expect((await read(denied)).error).toBe("登入已過期，請重新登入。");
    sub = "U_idle";
    expect((await handler(new Request("http://localhost", { method: "POST", body: "nope" }))).status).toBe(400);
    const uncounted = await post(handler, payload);
    expect([uncounted.status, (await read(uncounted)).error]).toEqual([400, "缺少存檔計數。"]);
    expect((await post(handler, { saveCounter: 0, ...payload })).status).toBe(404);
  });

  it("舊的 saveCounter 回 409，帶目前的存檔且不推進", async () => {
    const saved = JSON.parse(JSON.stringify(putState())) as IdleState;
    vi.setSystemTime(T0 + 10_000);
    const res = await post(handler, { saveCounter: 5, ...payload });
    expect([res.status, res.headers.get("Cache-Control")]).toEqual([409, "no-store"]);
    expect((await read(res)).state).toEqual(saved);
    expect(stored()).toEqual(saved);
  });
});

describe("GET /api/idle", () => {
  it("沒登入 401，沒存檔回 state: null；全部 no-store", async () => {
    sub = null;
    const denied = await GET();
    expect([denied.status, denied.headers.get("Cache-Control")]).toEqual([401, "no-store"]);
    sub = "U_idle";
    const empty = await GET();
    expect(empty.headers.get("Cache-Control")).toBe("no-store");
    expect(await read(empty)).toEqual({ state: null });
  });

  it("離線結算寫回存檔，同一時間再讀不會重複領；上限 12 小時", async () => {
    putState();
    vi.setSystemTime(T0 + HOUR);
    const body = await read(await GET());
    expect(body.offlineSummary.ticks).toBe(msToTicks(HOUR));
    expect(body.offlineSummary.kills).toBeGreaterThan(0);
    expect(body.state).toMatchObject({ lastSettledAt: T0 + HOUR, saveCounter: 1, stats: { kills: body.offlineSummary.kills } });
    expect(body.options).toHaveProperty("skills");
    expect((await read(await GET())).offlineSummary.ticks).toBe(0);
    vi.setSystemTime(T0 + 49 * HOUR);
    expect((await read(await GET())).offlineSummary.ticks).toBe(msToTicks(OFFLINE_CAP_MS));
  });
});

describe("POST /api/idle/start", () => {
  const body = (over: Json = {}) => ({
    name: "江湖",
    gender: "m",
    attributes: { str: 3, pow: 1, vit: 1, agi: 1, dex: 4, wis: 1 },
    ...over,
  });

  it("只會建立 Lv1 入門弟子（男 102、女 103），presetId 被忽略；存進資料庫的與回應一致", async () => {
    const res = await post(start, body({ birthday: { month: 3, day: 14 }, presetId: 304 }));
    expect([res.status, res.headers.get("Cache-Control")]).toEqual([200, "no-store"]);
    const { state } = await read(res);
    expect(state).toMatchObject({
      name: "江湖",
      birthday: { month: 3, day: 14 },
      presetId: 102,
      sectId: 1,
      level: 1,
      money: 0,
      attributes: { str: 3, dex: 4 },
      unspentPoints: levelPoints(1) - 5,
      bag: { "24020": 5 },
      saveCounter: 0,
      lastSettledAt: T0,
    });
    expect(stored()).toEqual(state);

    sub = "U_other";
    const other = (await read(await post(start, body({ gender: "f" })))).state;
    expect(other).toMatchObject({ presetId: 103, gender: "f" });
    expect(other.seed).not.toBe(state.seed);
  });

  it("已經有存檔回 409，原本的存檔不變", async () => {
    const before = putState();
    expect((await post(start, body())).status).toBe(409);
    expect(stored()).toMatchObject({ level: before.level, presetId: before.presetId });
  });

  it("沒登入、格式錯誤、資料不合法（規則見 creation.test）都不建立存檔", async () => {
    sub = null;
    expect((await post(start, body())).status).toBe(400);
    sub = "U_idle";
    expect((await start(new Request("http://localhost", { method: "POST", body: "nope" }))).status).toBe(400);
    await expectRejected(start, [
      [body({ name: "小gM" }), "名字不能包含「GM」。"],
      [body({ attributes: { str: -5, pow: 12, vit: 1, agi: 1, dex: 1, wis: 1 } }), "屬性不能低於 1。"],
      [{ presetId: 304 }, "請選擇性別。"],
    ]);
    expect(stored()).toBeNull();
  });
});

describe("POST /api/idle/sync", () => {
  it("只給 min(瀏覽器回報, 實際經過)；少報的時間留給下次", async () => {
    putState();
    vi.setSystemTime(T0 + 10_000);
    const over = await read(await post(sync, { saveCounter: 0, clientTicks: 10_000_000 }));
    expect(over.summary.ticks).toBe(msToTicks(10_000));
    expect(over.state).toMatchObject({ saveCounter: 1, lastSettledAt: T0 + 10_000 });

    vi.setSystemTime(T0 + 60_000);
    const under = await read(await post(sync, { saveCounter: 1, clientTicks: 100 }));
    expect(under.summary.ticks).toBe(100);
    expect(under.state.lastSettledAt).toBeLessThan(T0 + 60_000);
    expect(under.state.lastSettledAt).toBeGreaterThanOrEqual(T0 + 10_000 + 1666);
  });

  it("離線超過 12 小時：一次領完上限，不能分次領走更早的時間", async () => {
    putState();
    vi.setSystemTime(T0 + 48 * HOUR);
    const first = await read(await post(sync, { saveCounter: 0, clientTicks: 1_000_000_000 }));
    expect(first.summary.ticks).toBe(msToTicks(OFFLINE_CAP_MS));
    expect(first.state.lastSettledAt).toBe(T0 + 48 * HOUR);
    const second = await read(await post(sync, { saveCounter: 1, clientTicks: 1_000_000_000 }));
    expect(second.summary.ticks).toBe(0);
  });

  it("結果由伺服器重跑引擎得到，瀏覽器送來的狀態不算數", async () => {
    const saved = putState();
    vi.setSystemTime(T0 + 600_000);
    const ticks = msToTicks(600_000);
    const body = await read(await post(sync, { saveCounter: 0, clientTicks: ticks, state: { money: 1e9 } }));
    const expected = advance(saved, ticks, loadIdleData(147, 304, 20101)!).state;
    expect(body.state).toMatchObject({ stats: expected.stats, seed: expected.seed, money: expected.money });
  });

  it("clientTicks 要是大於等於 0 的整數", async () => {
    putState();
    const error = "經過的時間必須是大於等於 0 的整數。";
    await expectRejected(sync, [{}, { clientTicks: -1 }, { clientTicks: 1.5 }, { clientTicks: "10" }].map((p) => [p, error]));
  });
});

describe("POST /api/idle/allocate", () => {
  it("成本隨屬性值遞增（10 → 12 花 2 + 2 點）；配點後解除命中不足的暫停", async () => {
    putState({
      attributes: { str: 10, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
      unspentPoints: 5,
      phase: { kind: "blocked", monsterId: 5408, required: 100 },
    });
    await expectRejected(allocate, [3, 1e9].map((str) => [{ attributes: { str } }, "可用點數不足。"]));
    const { state } = await read(await post(allocate, { saveCounter: 0, attributes: { str: 2 } }));
    expect(state).toMatchObject({ attributes: { str: 12 }, unspentPoints: 1, saveCounter: 1, phase: { kind: "searching" } });
  });

  it("點數可以剛好用完；沒有經過時間就只改屬性，不多推進", async () => {
    const saved = putState({ unspentPoints: 3 });
    const { state } = await read(await post(allocate, { saveCounter: 0, attributes: { vit: 3 } }));
    expect(state).toMatchObject({
      ...JSON.parse(JSON.stringify(saved)),
      attributes: { ...saved.attributes, vit: saved.attributes.vit + 3 },
      unspentPoints: 0,
      skillLevel: 1, // 衍生欄位會重算
      saveCounter: 1,
    });
  });

  it("先結算到現在再驗證：離線期間升級得到的點數可以用", async () => {
    putState({ level: 1 });
    vi.setSystemTime(T0 + HOUR);
    const { state, summary } = await read(await post(allocate, { saveCounter: 0, attributes: { str: 7 } }));
    expect(summary.levelUps).toBeGreaterThan(0);
    expect(state.unspentPoints).toBe(levelPoints(state.level) - 7);
  });

  it("負數、小數、未知屬性、空的加點都被拒絕", async () => {
    putState();
    await expectRejected(allocate, [
      [{ attributes: { str: -1 } }, "屬性點數必須是大於等於 0 的整數。"],
      [{ attributes: { str: 1.5 } }, "屬性點數必須是大於等於 0 的整數。"],
      [{ attributes: { luck: 1 } }, "不認得的屬性：luck。"],
      [{ attributes: { str: 0 } }, "請至少加 1 點屬性。"],
      [{ attributes: null }, "請提供要加的屬性點數。"],
    ]);
  });
});

describe("POST /api/idle/skill", () => {
  it("可以選學得到的招，技能等級取可學的最高級；武器不符或格式錯誤被拒絕", async () => {
    putState({ level: 15 });
    await expectRejected(skill, [
      [{ skillId: 114 }, "目前的等級或武器不能使用這個技能。"], // 掌法要空手
      [{ skillId: "112" }, "請選擇技能。"],
      [{}, "請選擇技能。"],
    ]);
    const { state, options } = await read(await post(skill, { saveCounter: 0, skillId: 112 }));
    expect(state).toMatchObject({ skillId: 112, skillLevel: 2 });
    expect(options.skills.map((o: Json) => o.skillId)).toContain(112);
  });
});

describe("轉職與武器流派", () => {
  it("Lv9 入門弟子轉職：預設角色依性別，換過的刀轉惡人谷照樣拿著，換流派再換回來也是", async () => {
    putState({ ...NOVICE, weapons: [20001, 20008], weaponItemId: 20008, skillId: 5 });
    const job = await read(await post(jobChange, { saveCounter: 0, sectId: 2 }));
    expect(job.state).toMatchObject({ presetId: 202, weaponItemId: 20008, sectId: 2, skillId: null, saveCounter: 1 });
    const trick = await read(await post(weapon, { saveCounter: 1, style: "trick" }));
    expect(trick.state).toMatchObject({ presetId: 200, weaponItemId: 20259 });
    // 技能選項跟著武器換：灑沙（詐招）102、血殺刀 105。
    const ids = trick.options.skills.map((o: Json) => o.skillId);
    expect([ids.includes(102), ids.includes(105)]).toEqual([true, false]);
    const blade = await read(await post(weapon, { saveCounter: 2, style: "blade" }));
    expect(blade.state).toMatchObject({ presetId: 202, weaponItemId: 20008 });
  });

  it("不能轉職：等級不到、已有門派、不能轉入的門派", async () => {
    putState({ ...NOVICE, level: 8 });
    await expectRejected(jobChange, [
      [{ sectId: 4 }, "需要到 9 級才能轉職。"],
      [{ sectId: 16 }, "請選擇要拜入的門派。"],
      [{ sectId: "4" }, "請選擇要拜入的門派。"],
    ]);
    putState();
    await expectRejected(jobChange, [[{ sectId: 2 }, "已經拜入門派，不能再轉職。"]]);
  });

  it("不能換武器流派：入門弟子、別的門派的流派、尚未開放、格式錯誤", async () => {
    putState(NOVICE);
    await expectRejected(weapon, [[{ style: "palm" }, "入門弟子還不能換武器，先轉職拜入門派吧。"]]);
    putState({ presetId: 406, weaponItemId: 20301, sectId: 8 });
    await expectRejected(weapon, [
      [{ style: "blade" }, "不認得這種武器。"],
      [{ style: "poison" }, "毒術：毒術流派（手套／拂塵）之後開放。"],
      [{ style: 1 }, "請選擇武器。"],
    ]);
  });
});

describe("煉化與兌換（規則細節見 armory.test）", () => {
  it("煉化全部或一格，照真實道具的煉化值", async () => {
    putState({ bag: { "24527": 2, "26069": 3, "26861": 1 }, refine: 5 });
    const one = await read(await post(refine, { saveCounter: 0, itemId: 26069 }));
    expect(one.state).toMatchObject({ bag: { "24527": 2, "26861": 1 }, refine: 5 + 3 * 67 });
    const all = await read(await post(refine, { saveCounter: 1 }));
    expect(all.state).toMatchObject({ bag: { "26861": 1 }, refine: 5 + 3 * 67 + 2 * 147 });
    putState({ bag: { "26861": 1 } });
    await expectRejected(refine, [
      [{ itemId: 26861 }, "魂石不能煉化，先收著。"],
      [{ itemId: "x" }, "請選擇要煉化的道具。"],
    ]);
  });

  it("覺醒：必成的級數升一級並扣費，由伺服器擲成敗", async () => {
    const holding = { weaponItemId: 20121, weapons: [20102, 20121] };
    putState({ ...holding, refine: 700 });
    const { state } = await read(await post(awaken, { saveCounter: 0, itemId: 20121 }));
    expect(state).toMatchObject({ awaken: { "20121": 1 }, refine: 200, saveCounter: 1 });
    // +6 成功率 60%：擲 60 次幾乎一定兩種結果都看得到，失敗退成 +4。
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      putState({ ...holding, refine: 30_000, awaken: { "20121": 5 } });
      seen.add((await read(await post(awaken, { saveCounter: 0, itemId: 20121 }))).state.awaken["20121"]);
    }
    expect([...seen].sort()).toEqual([4, 6]);
    putState({ ...holding, refine: 400 });
    await expectRejected(awaken, [[{ itemId: 20121 }, "煉化值不夠，還差 100。"], [{}, "請選擇要覺醒的兵器。"]]);
  });

  it("兌換武器：扣煉化值、換上、招式設定保留；要一把一把換", async () => {
    putState({ refine: 2000, skillId: 112 });
    await expectRejected(armory, [[{ itemId: 20121 }, "要先兌換秋水劍。"], [{}, "請選擇武器。"]]);
    const { state } = await read(await post(armory, { saveCounter: 0, itemId: 20102 }));
    expect(state).toMatchObject({ weaponItemId: 20102, weapons: [20102], refine: 530, skillId: 112 });
  });

  it("兌換防具：扣煉化值、穿上，體力截到新的上限", async () => {
    putState({ refine: 1000, hp: 99_999 });
    await expectRejected(gear, [[{ itemId: 21043 }, "要先兌換短皮衣。"], [{}, "請選擇防具。"]]);
    const { state } = await read(await post(gear, { saveCounter: 0, itemId: 21042 }));
    expect(state).toMatchObject({ gear: { body: 21042 }, armors: [21042], refine: 925 });
    expect(state.hp).toBeLessThan(99_999);
  });
});

describe("POST /api/idle/restock", () => {
  it("舊設定先結算，再照新設定用金錢補", async () => {
    putState({ money: 1000 });
    const { state } = await read(await post(restock, { saveCounter: 0, itemId: 24002, keep: 5 }));
    const spent = 31 * 10 + 77 * 5; // 預設小活絡藥 10 瓶，再補中活絡藥 5 瓶
    expect(state).toMatchObject({ restock: { itemId: 24002, keep: 5 }, bag: { 24001: 10, 24002: 5 }, money: 1000 - spent });
    expect(state.stats).toMatchObject({ bought: 15, spent });
  });

  it("藥鋪沒賣的藥、瓶數超出範圍或不是整數被拒絕", async () => {
    putState();
    const range = "保持的瓶數要在 0 到 99 之間。";
    await expectRejected(restock, [
      [{ itemId: 24016, keep: 5 }, "藥鋪沒有賣這種藥。"],
      [{ itemId: "24001", keep: 5 }, "藥鋪沒有賣這種藥。"],
      [{ itemId: 24001, keep: -1 }, range],
      [{ itemId: 24001, keep: 100 }, range],
      [{ itemId: 24001, keep: 2.5 }, range],
      [{ itemId: 24001 }, range],
    ]);
  });
});

describe("GET /api/idle/jobs", () => {
  const jobsFor = (gender: string) => jobs(new Request(`http://localhost/api/idle/jobs?gender=${gender}`));

  it("三個門派依性別挑預設角色，帶代表招式與動作圖；可以快取", async () => {
    const res = await jobsFor("m");
    expect(res.headers.get("Cache-Control")).toContain("public");
    const list = (await read(res)).jobs as Json[];
    expect(list.map((j) => [j.sectId, j.presetId])).toEqual([[2, 202], [4, 304], [8, 406]]);
    for (const job of list) {
      expect([1, 2, 3]).toContain(job.skills.length);
      expect(job.sprite.cellW).toBeGreaterThan(0);
    }
    expect((await read(await jobsFor("f"))).jobs.map((j: Json) => j.presetId)).toEqual([203, 305, 407]);
    expect((await jobsFor("x")).status).toBe(400);
  });
});

describe("GET /api/idle/data", () => {
  const get = (query: string) => idleData(new Request(`http://localhost/api/idle/data?${query}`));

  it("武器只接受這個預設角色武器線上的；沒指定時用預設武器或空手", async () => {
    const statuses: Record<string, number> = {
      "preset=300&weapon=20259": 200,
      "preset=304&weapon=20121": 200,
      "preset=300&weapon=20001": 404, // 空手外觀拿刀
      "preset=304&weapon=20011": 404, // 精工獵刀不是劍
      "preset=300&weapon=abc": 400,
      "preset=abc": 400,
    };
    for (const [query, status] of Object.entries(statuses)) expect((await get(query)).status, query).toBe(status);
    expect((await read(await get("preset=304&weapon=20121"))).data.weapon.id).toBe(20121);
    expect((await read(await get("preset=300"))).data.weapon).toBeNull();
    expect((await read(await get("preset=102"))).data.weapon.id).toBe(23004);
  });

  it("帶引擎要用的防具線、回血藥、藥鋪、掉寶與怪物反擊；拳套是雙手武器", async () => {
    const { data } = await read(await get("preset=304"));
    expect(new Set(data.gear.map((g: Json) => g.line))).toEqual(new Set(["armor", "robe", "cap", "foot", "shield"]));
    data.gear.slice(1).forEach((g: Json, i: number) => {
      const prev = data.gear[i];
      if (g.line === prev.line) expect(g.level, g.name).toBeGreaterThan(prev.level); // 一件一件往上換
    });
    expect(data.potions).toHaveProperty(String(data.shopPotions[0].itemId));
    expect(data.monsters[5408].drops.length).toBeGreaterThan(0);
    expect(data.monsters[5408].attack.swingTicks).toBeGreaterThan(0);
    expect([data.twoHanded, (await read(await get("preset=300&weapon=20259"))).data.twoHanded]).toEqual([false, true]);
  });
});
