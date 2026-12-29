// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import {
  buildCurationSchema,
  normalizeCuration,
  curateWithClaude,
  curationToAiLayer,
  resolveAiPlan,
} from "../curate";
import type { AiDigest } from "../types";

const digest: AiDigest = {
  summary: { added: 2, changed: 100, removed: 0 },
  addedTables: [],
  removedTables: [],
  tables: [
    {
      table: "items",
      label: "道具",
      tier: "rich",
      counts: { added: 1, changed: 100, removed: 0 },
      addedSample: [{ name: "端午禮盒", fields: { 說明: "開箱可得晝夢冥鰩" } }],
      systematic: [{ label: "售價", from: "0", to: "1", count: 100 }],
    },
  ],
};

it("schema 的 table 限定為 digest 的表；沒有表時退回 string（空 enum 不合法）", () => {
  const tableOf = (keys: string[]) => buildCurationSchema(keys).properties.tables.items.properties.table;
  expect(tableOf(["items", "npc"])).toEqual({ type: "string", enum: ["items", "npc"] });
  expect(tableOf([])).toEqual({ type: "string" });
});

it("normalizeCuration 限制 highlights 數量；形狀壞掉丟錯，讓 CLI 降級", () => {
  const highlights = Array.from({ length: 20 }, (_, i) => `h${i}`);
  expect(normalizeCuration({ highlights, tables: [] }, ["items"]).highlights.length).toBeLessThanOrEqual(12);
  expect(() => normalizeCuration({ nope: true }, ["items"])).toThrow();
  expect(() => normalizeCuration(null, ["items"])).toThrow();
});

it("curateWithClaude 送出 prompt 與 schema，濾掉模型編出來的表", async () => {
  const items = { table: "items", mode: "summary", note: "售價批量調整" };
  const curate = vi.fn().mockResolvedValue({ highlights: ["端午活動上線"], tables: [items, { table: "ghost", mode: "detail" }] });
  expect(await curateWithClaude(digest, { client: { curate }, model: "some-model" })).toEqual({
    highlights: ["端午活動上線"],
    tables: [items],
  });
  expect(curate).toHaveBeenCalledWith(
    expect.objectContaining({
      model: "some-model",
      user: expect.stringContaining("端午禮盒"),
      schema: buildCurationSchema(["items"]),
    }),
  );
  await curateWithClaude(digest, { client: { curate } });
  expect(curate.mock.lastCall![0].model).toMatch(/^claude-/);
});

it("curationToAiLayer 轉成以表名為鍵，edited 預設 false", () => {
  const tables = [{ table: "items", mode: "summary" as const, note: "n" }, { table: "npc", mode: "detail" as const }];
  expect(curationToAiLayer({ highlights: ["a"], tables }, { model: "m" })).toEqual({
    model: "m",
    edited: false,
    highlights: ["a"],
    tables: { items: { mode: "summary", note: "n" }, npc: { mode: "detail" } },
  });
});

describe("resolveAiPlan", () => {
  it.each([
    [{ noAi: true, useSdk: true, apiKey: "sk-x" }, false],
    [{ noAi: false }, true], // 預設走 claude -p，不需要金鑰
    [{ noAi: false, useSdk: true }, false],
    [{ noAi: false, useSdk: true, apiKey: "sk-x" }, true],
  ])("%j → %s", (options, runAi) => {
    expect(resolveAiPlan({ apiKey: undefined, ...options }).runAi).toBe(runAi);
  });
});
