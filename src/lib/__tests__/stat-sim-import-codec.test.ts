// @vitest-environment node
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeImport, encodeImport, extractImportCode } from "../stat-sim-import-codec";
import { ImportError } from "../types/stat-sim-import";
import { ATTRIBUTE_KEYS, EQUIP_SLOTS } from "../types/stat-sim";

const bare = Object.fromEntries(ATTRIBUTE_KEYS.map((key) => [key, 1]));
const equipment: Record<string, unknown> = Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, null]));
function payload(overrides: Record<string, unknown> = {}) {
  return {
    v: 1, app: "proto", at: "2026-10-03T00:00:00Z", name: "測試角色", sect: 8, level: 190,
    bare, remainingPoints: 0, equipment, skills: {}, ...overrides,
  };
}

const roundTrip = async (overrides: Record<string, unknown>) => decodeImport(await encodeImport(payload(overrides)));
const rawCode = (json: string | Uint8Array) => `TTHOL1.${deflateRawSync(json).toString("base64url")}`;

async function expectError(code: string, errorCode: string, message = "") {
  const error = await decodeImport(code).then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ImportError);
  expect(error).toMatchObject({ code: errorCode, message: expect.stringContaining(message) });
}

afterEach(() => vi.unstubAllGlobals());

describe("TTHOL1 匯入 codec", () => {
  it.each(["止戰詩園-Lv190", "晨曦破空-Lv192"])("解碼實機樣本 %s 並正規化面板", async (name) => {
    const base = `docs/plans/stat-sim-import-samples/${name}`;
    const raw = JSON.parse(readFileSync(`${base}.json`, "utf8"));
    const { attributes, ...stats } = raw.panel;
    const expected = { ...raw, panel: { attributes, stats } };
    expect(await decodeImport(readFileSync(`${base}.txt`, "utf8"))).toEqual(expected);
    expect(await decodeImport(await encodeImport(raw))).toEqual(expected);
  });

  it("接受含前後空白的代碼與分享網址，只認 # 後面的參數", async () => {
    const code = await encodeImport(payload());
    const page = "https://genbu.hanshino.dev/tools/stat-sim";
    expect(extractImportCode(`  ${page}#import=${encodeURIComponent(code)}&other=1\n`)).toBe(code);
    expect(extractImportCode(` \n${code} `)).toBe(code);
    expect(extractImportCode(`${page}?import=${code}`)).toBe("");
  });

  it("拒絕未知的前綴版號與 JSON 版號", async () => {
    await expectError("TTHOL2.AAAA", "unsupported-version", "這個字串的格式版本是 v2，請更新網站");
    await expectError(await encodeImport(payload({ v: 3 })), "unsupported-version", "v3");
  });

  it.each([
    "garbage", "TTHOL1.", "TTHOL1.!!!!", "TTHOL1.A", "TTHOL1.AAAA", "TTHOL1.AAAA=",
    rawCode("{invalid json"), rawCode(new Uint8Array([0xff])),
  ])("拒絕損壞字串 %s", (code) => expectError(code, "bad-format", "字串不完整，請重新複製"));

  it("缺少 DecompressionStream 時提示更新瀏覽器", async () => {
    const code = await encodeImport(payload());
    vi.stubGlobal("DecompressionStream", undefined);
    await expectError(code, "no-decompression", "瀏覽器不支援解壓縮，請更新瀏覽器");
  });

  it("拒絕超過 64 KiB 的輸入，以及解壓後超過 256 KiB 的小檔", async () => {
    await expectError(`TTHOL1.${"A".repeat(64 * 1024)}`, "too-large");
    await expectError("漢".repeat(22 * 1024), "too-large"); // 算位元組，不是字數
    const bomb = await encodeImport(payload({ name: "A".repeat(256 * 1024) }));
    expect(bomb.length).toBeLessThan(64 * 1024);
    await expectError(bomb, "too-large");
  });

  it.each([
    ["id", 0], ["plus", 21], ["plus", -1], ["inlays", [0, 0, 0]], ["inlays", [0, 0, 0, -1]],
    ["stats", { extra_def: 10 }], ["stats", { weight: 10 }], ["stats", { hp: "10" }],
  ])("裝備 %s = %j 不合法時指出欄位", async (key, value) => {
    const cap = { id: 1, plus: 0, inlays: [0, 0, 0, 0], stats: {}, [key]: value };
    const code = await encodeImport(payload({ equipment: { ...equipment, cap } }));
    await expectError(code, "bad-format", `equipment.cap.${key}`);
  });

  it.each([
    ["app", 1], ["at", null], ["name", []], ["sect", 1.5],
    ["level", 0], ["level", 301], ["remainingPoints", -1],
    ["bare", { str: 1 }], ["bare", { ...bare, str: 0 }],
    ["equipment", []], ["equipment", { ...equipment, left: undefined }],
    ["skills", { "1.5": 1 }], ["skills", { abc: 1 }], ["skills", { "1": -1 }], ["skills", { "1": 0.5 }],
    ["panel", { hp: "10" }], ["panel", { attributes: { str: 0 } }],
  ])("欄位 %s = %j 不合法時指出欄位", async (field, value) => {
    await expectError(await encodeImport(payload({ [field]: value })), "bad-format", field);
  });

  it("技能編號正規化成數字、可以是 0 級；門派只檢查是整數", async () => {
    const decoded = await roundTrip({ skills: { "0021": 10, "1151": 0 }, sect: 256 });
    expect(decoded.skills).toEqual({ 21: 10, 1151: 0 });
    expect(decoded.sect).toBe(256);
  });

  it("面板可以只有一部分，不認得的欄位忽略", async () => {
    const panelOf = async (panel: unknown) => (await roundTrip({ panel })).panel;
    expect(await panelOf({ attributes: { str: 10, unknown: "x" }, hp: 123, run_speed: 2, unknown: {} })).toEqual({
      attributes: { str: 10 }, stats: { hp: 123, run_speed: 2 },
    });
    expect(await panelOf({ hp: 123 })).toEqual({ stats: { hp: 123 } });
    expect(await panelOf({})).toEqual({});
  });
});
