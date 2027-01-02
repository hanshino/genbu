import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";

const auth = vi.hoisted(() => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/auth/require-auth", () => auth);
const store = vi.hoisted(() => ({ saveAlert: vi.fn(), deleteAlert: vi.fn(), setPaused: vi.fn() }));
vi.mock("@/lib/queries/price-alerts", () => store);
import { PUT } from "./route";

// 用真的遊戲資料庫查道具，欄位對錯才測得出來。
const GEAR = 20095; // 幻羽刀
const MATERIAL = 28657; // 冷伶水晶
const noTrade = (
  getDb().prepare("SELECT id FROM items WHERE no_trade = 1 LIMIT 1").get() as { id: number }
).id;

const put = (body: unknown) =>
  PUT(
    new Request("http://localhost/api/market/alerts", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  );
const valid = { server: "fish", itemId: GEAR, price: 650_000 };

beforeEach(() => {
  vi.stubEnv("LINE_BOT_ACCESS_TOKEN", "test-token");
  auth.requireAuth.mockResolvedValue({ sub: "U1" });
  store.saveAlert.mockReset().mockReturnValue(true);
});
afterEach(() => vi.unstubAllEnvs());

it("裝備預設不含強化，其他道具一律比對", async () => {
  expect((await put(valid)).status).toBe(200);
  await put({ ...valid, itemId: MATERIAL });
  expect(store.saveAlert.mock.calls.map(([, a]) => a.includeModified)).toEqual([false, true]);
});

it("沒設 token 時關閉；不合法的內容、不可交易、滿 20 件都擋下", async () => {
  const bad = [
    null,
    { ...valid, server: "x" },
    { ...valid, itemId: noTrade },
    { ...valid, itemId: 999_999_999 },
  ];
  const prices = [0, 1.5, "650000", 99_990_000].map((price) => ({ ...valid, price }));
  for (const body of [...bad, ...prices]) expect((await put(body)).status).toBe(400);
  vi.stubEnv("LINE_BOT_ACCESS_TOKEN", "");
  expect((await put(valid)).status).toBe(503);
  expect(store.saveAlert).not.toHaveBeenCalled();

  vi.stubEnv("LINE_BOT_ACCESS_TOKEN", "test-token");
  store.saveAlert.mockReturnValue(false);
  expect(await (await put(valid)).json()).toEqual({
    error: expect.stringContaining("最多設 20 件"),
  });
});
