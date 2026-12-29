// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as scans from "@/lib/queries/market-scans";
import { POST } from "./route";

const item = { owner: "0123abcd", itemId: 100, count: 1, price: 500, strengthen: 0, data: null };
const stall = { owner: "0123abcd", name: "某攤主", sign: "招牌", x: 1, y: 2 };
const body = { scanId: 1, server: "fish", started: 1_800_000_000.25, ended: null, items: [item] };

const send = (payload: string, authorization: string | null = "Bearer test-token") =>
  POST(
    new Request("http://localhost/api/market/scans", {
      method: "POST",
      headers: authorization === null ? {} : { Authorization: authorization },
      body: payload,
    }),
  );

beforeEach(() => {
  vi.stubEnv("GENBU_INGEST_TOKEN", "test-token");
  vi.spyOn(scans, "ingestScan").mockReturnValue({ scanId: 1, inserted: 1, duplicate: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("伺服器沒設定 token 回 503；憑證缺少或不符回 401；都不存取 DB", async () => {
  for (const auth of [null, "Basic test-token", "Bearer bad", "Bearer wrong-token", "Bearer "]) {
    expect((await send(JSON.stringify(body), auth)).status, `${auth}`).toBe(401);
  }
  vi.stubEnv("GENBU_INGEST_TOKEN", undefined);
  expect((await send(JSON.stringify(body))).status).toBe(503);
  expect(scans.ingestScan).not.toHaveBeenCalled();
});

it("只要 Bearer token 就能匯入；stage、stalls 可以不給", async () => {
  const stalls = [
    stall,
    { owner: "0123abce", name: null, sign: "", x: null, y: null },
    { owner: "0123abcf", name: "a".repeat(32), sign: ` ${"招".repeat(64)} `, x: 0, y: 0 },
  ];
  for (const payload of [body, { ...body, stage: 173, stalls }]) {
    const response = await send(JSON.stringify(payload));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ scanId: 1, inserted: 1, duplicate: false });
    expect(scans.ingestScan).toHaveBeenLastCalledWith(payload);
  }
});

// 每個欄位的不合法值；undefined 會在 JSON 裡消失 = 少了這個欄位。
const badScan: Record<string, unknown[]> = {
  stage: [0, 1.5, "173"],
  stalls: [{}, "[]", Array(5_001).fill(stall), [null], [[]]],
  scanId: [0, 1.5, "1", Number.MAX_SAFE_INTEGER + 1],
  server: ["unknown"],
  started: ["100", null],
  ended: ["100", undefined],
  items: [null, Array(50_001).fill(item), [null], [[]]],
};
const badStall: Record<string, unknown[]> = {
  owner: ["", "not-hex"],
  name: ["", "a".repeat(33), 123, undefined],
  sign: [null, undefined, "a".repeat(65)],
  x: [null, -1, "1", undefined], // 座標要嘛都有，要嘛都是 null
  y: [null, 1.5],
};
const badItem: Record<string, unknown[]> = {
  owner: ["", "not-hex", 123],
  itemId: [0, 1.5],
  count: [0, "1"],
  price: [-1, 1.5],
  strengthen: [-1, undefined],
  data: [[], "{}", undefined],
};
const expand = (base: object, bad: Record<string, unknown[]>, wrap: (x: object) => object = (x) => x) =>
  Object.entries(bad).flatMap(([key, values]) =>
    values.map((value, i): [string, string] => [`${key} #${i}`, JSON.stringify(wrap({ ...base, [key]: value }))]),
  );

it.each<[string, [string, string][]]>([
  ["掃描", expand(body, badScan)],
  ["攤位", expand(stall, badStall, (s) => ({ ...body, stalls: [s] }))],
  ["道具", expand(item, badItem, (x) => ({ ...body, items: [x] }))],
  ["整份內容", ["null", "[]", "{", JSON.stringify(body).replace("1800000000.25", "1e400")].map((raw) => [raw, raw])],
])("%s的欄位不合法回 400，不存取 DB", async (_label, cases) => {
  for (const [label, payload] of cases) {
    const response = await send(payload);
    expect(response.status, label).toBe(400);
    expect(await response.json(), label).toEqual({ error: expect.stringMatching(/[\u4e00-\u9fff]/) });
  }
  expect(scans.ingestScan).not.toHaveBeenCalled();
});
