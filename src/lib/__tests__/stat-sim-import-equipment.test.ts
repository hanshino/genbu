import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getStatSimData } from "@/lib/queries/stat-sim";
import { createDefaultCharacter } from "@/lib/stat-character";
import { computePanel } from "@/lib/stat-sim";
import { decomposeEquipment } from "@/lib/stat-sim-import-equipment";
import {
  IMPORT_STAT_KEYS, type ImportEquipEntry, type ImportStats,
} from "@/lib/types/stat-sim-import";
import type { EquipSlot, GameData, SimItem, SocketRecipe, ValueRange } from "@/lib/types/stat-sim";

function fixture(overrides: Partial<SimItem> = {}, recipes: SocketRecipe[] = []): GameData {
  return {
    itemsById: { 1: {
      id: 1, name: "測試裝備", level: 1, typeName: "SWORD", slotHint: ["right"],
      strongPathId: null, stats: {}, socketCount: 2, socketCategory: 1, ...overrides,
    } },
    enhancementsByPath: {}, passives: [], meridianIds: [],
    socketRecipes: Object.fromEntries(recipes.map((recipe) => [recipe.id, recipe])),
    socketRecipeIdsByCategory: { 1: recipes.map((recipe) => recipe.id) },
  };
}
const recipe = (id: number, ranges: ValueRange[] = [[2, 6]]): SocketRecipe => ({
  id, name: `配方 ${id}`, effects: [{ stat: "atk", ranges }],
});
const randomAtk = (...ranges: ValueRange[]): Partial<SimItem> =>
  ({ randomOptions: [{ attribute: "物攻", stat: "atk", ranges }] });
const entry = (stats: ImportStats = {}, inlays: ImportEquipEntry["inlays"] = [0, 0, 0, 0]): ImportEquipEntry => ({
  id: 1, plus: 0, stats, inlays,
});

/** 拆解後檢查：各來源加回去等於匯入值、引擎不認為有不合法的值。 */
function run(input: ImportEquipEntry, data: GameData, slot: EquipSlot = "right") {
  const { equipment, diagnostics } = decomposeEquipment(input, slot, data);
  const item = data.itemsById[input.id];
  for (const stat of IMPORT_STAT_KEYS) {
    const sockets = (equipment.sockets ?? []).filter((fill) => fill?.stat === stat).map((fill) => fill!.value);
    const rolls = (equipment.randomRolls ?? [])
      .filter((roll) => item?.randomOptions?.find((o) => o.attribute === roll.attribute)?.stat === stat)
      .map((roll) => roll.value);
    const total = [item?.stats[stat] ?? 0, equipment.manualBonuses[stat] ?? 0, ...sockets, ...rolls]
      .reduce((sum, value) => sum + value, 0);
    expect(total, `${input.id} ${stat} 加總`).toBe(input.stats[stat] ?? 0);
  }
  expect(equipment.enhancementLevel).toBe(input.plus);
  const character = createDefaultCharacter();
  character.equipment[slot] = equipment;
  expect(computePanel(character, data).issues.filter((issue) => issue.code.startsWith("invalid-"))).toEqual([]);
  return {
    ...equipment,
    diagnostics,
    codes: diagnostics.map((d) => d.code),
    socketValues: equipment.sockets?.map((fill) => fill?.value),
    random: equipment.randomRolls?.[0]?.value ?? 0,
  };
}

describe("decomposeEquipment", () => {
  it("查不到的道具保留 id、強化等級與匯入數值，並警告", () => {
    const result = run({ ...entry({ atk: 17 }), id: 999, plus: 5 }, fixture());
    expect(result).toMatchObject({ itemId: 999, enhancementLevel: 5, manualBonuses: { atk: 17 } });
    expect(result.diagnostics).toEqual([expect.objectContaining({ code: "missing-item", severity: "warning", slot: "right", itemId: 999 })]);
  });

  it("匯入值比資料庫低時手動加值為負；遊戲沒匯出的重量不扣也不猜", () => {
    const result = run(entry({ atk: 7 }), fixture({ stats: { atk: 10, hp: 20, weight: 300 } }));
    expect(result.manualBonuses).toEqual({ atk: -3, hp: -20 });
    expect(result.codes).toEqual(["data-mismatch", "data-mismatch"]);
    expect(result.diagnostics[0].message).toContain("可能資料版本不一致");

    const heavy = fixture({ stats: { weight: 300 }, randomOptions: [{ attribute: "重量", stat: "weight", ranges: [[1, 10]] }] },
      [{ id: 10, name: "重量", effects: [{ stat: "weight", ranges: [[5, 5]] }] }]);
    const input = entry({}, [0, 0, 0, 10]);
    Object.assign(input.stats, { weight: 999 });
    expect(run(input, heavy)).toMatchObject({ manualBonuses: {}, randomRolls: [], sockets: [null, null], codes: ["undecomposable"] });
  });

  it("插槽：配方不存在或類別不對留空格，去掉 0 後依序排，超出槽數的丟掉", () => {
    const missing = run(entry({ atk: 4 }, [0, 99, 0, 10]), fixture({ socketCount: 3 }, [recipe(10, [[4, 4]])]));
    expect(missing.sockets).toEqual([null, { recipeId: 10, stat: "atk", value: 4 }, null]);
    expect(missing.codes).toEqual(["missing-socket-recipe"]);
    const data = fixture({ socketCount: 1 }, [recipe(10)]);
    data.socketRecipeIdsByCategory = { 2: [10] };
    const wrong = run(entry({}, [0, 10, 10, 10]), data);
    expect(wrong.sockets).toEqual([null]);
    expect(wrong.codes).toEqual(["invalid-socket-category", "invalid-socket-index", "invalid-socket-index"]);
  });

  it("沒有隨機素質時平均分配，餘數依槽位順序，各槽不低於下限並避開區間缺口", () => {
    const even = run(entry({ atk: 11 }, [0, 0, 10, 10]), fixture({}, [recipe(10, [[1, 10]])]));
    expect(even.socketValues).toEqual([6, 5]);
    const constrained = run(entry({ atk: 11 }, [0, 10, 11, 11]), fixture({ socketCount: 3 }, [recipe(10, [[10, 20]]), recipe(11, [[0, 20]])]));
    expect(constrained.socketValues).toEqual([10, 1, 0]);
    const gap = run(entry({ atk: 7 }, [0, 0, 10, 10]), fixture({}, [recipe(10, [[1, 2], [5, 6]])]));
    expect(gap.socketValues).toEqual([5, 2]);
  });

  it("多效果配方會看後面的槽再決定用哪個屬性", () => {
    const multi: SocketRecipe = { id: 10, name: "多效果", effects: [
      { stat: "def", ranges: [[4, 6]] }, { stat: "atk", ranges: [[4, 6]] },
    ] };
    const stats = (input: ImportEquipEntry, recipes: SocketRecipe[]) =>
      run(input, fixture({}, recipes)).sockets?.map((fill) => fill?.stat);
    expect(stats(entry({ atk: 4, def: 4 }, [0, 0, 0, 10]), [multi])).toEqual(["atk", undefined]);
    expect(stats(entry({ atk: 4, def: 4 }, [0, 0, 10, 11]), [multi, recipe(11, [[3, 5]])])).toEqual(["def", "atk"]);
    expect(stats(entry({ atk: 2, def: 4 }, [0, 0, 0, 10]), [multi])).toEqual(["def", undefined]);
  });

  it("湊不出來時插槽取最小值，差額記成手動加值並說明是哪件、哪個屬性", () => {
    const data = fixture({}, [recipe(10, [[2, 2], [4, 4]])]);
    for (const atk of [1, 20]) {
      expect(run(entry({ atk }, [0, 0, 10, 10]), data)).toMatchObject({
        socketValues: [2, 2], manualBonuses: { atk: atk - 4 }, codes: ["undecomposable"],
      });
    }
    // 固定值配方一定照扣，超過匯入值的部分變成負的手動加值
    const over = run(entry({ atk: 10 }, [0, 0, 0, 10]), fixture({}, [recipe(10, [[25, 25]])]));
    expect(over).toMatchObject({ manualBonuses: { atk: -15 }, codes: ["undecomposable"] });
    const low = run(entry({ atk: 2, hp: 17 }), fixture(randomAtk([5, 10])));
    expect(low).toMatchObject({ manualBonuses: { hp: 17, atk: 2 }, randomRolls: [], codes: ["unmatched-residual", "undecomposable"] });
    expect(low.diagnostics[0].message).toMatch(/測試裝備.*體力/);
  });

  it("引擎不接受拆解結果時退回只留固定值插槽", () => {
    // 同名隨機屬性是資料不一致，由引擎擋下。
    const data = fixture({ randomOptions: [
      { attribute: "重複", stat: "atk", ranges: [[1, 10]] },
      { attribute: "重複", stat: "def", ranges: [[1, 10]] },
    ] }, [recipe(10, [[2, 2]]), recipe(11)]);
    const result = run(entry({ atk: 10, def: 4 }, [0, 0, 10, 11]), data);
    expect(result.sockets).toEqual([{ recipeId: 10, stat: "atk", value: 2 }, null]);
    expect(result).toMatchObject({ randomRolls: [], manualBonuses: { atk: 8, def: 4 }, codes: ["undecomposable"] });
    expect(result.diagnostics[0].message).toContain("invalid-random-roll");
  });

  it("區間很大時不逐一枚舉，也不改動輸入", () => {
    const data = fixture(randomAtk([1, 1_000_000_000]), [recipe(10, [[1, 1_000_000_000]])]);
    const input = entry({ atk: 2_000_000_001 }, [0, 0, 10, 10]);
    const before = structuredClone({ data, input });
    expect(run(input, data)).toMatchObject({ socketValues: [1_000_000_000, 1], random: 1_000_000_000 });
    expect({ data, input }).toEqual(before);
  });

  it("小範圍窮舉：有解就一定找到，且隨機值最大、其次第一槽最大", () => {
    const data = fixture(randomAtk([2, 3], [6, 7]), [recipe(10, [[1, 2], [5, 6]]), recipe(11, [[2, 3], [7, 7]])]);
    for (let total = -2; total <= 24; total++) {
      const [best] = [1, 2, 5, 6].flatMap((a) => [2, 3, 7].flatMap((b) =>
        [0, 2, 3, 6, 7].filter((r) => a + b + r === total).map((r) => ({ a, r }))))
        .sort((x, y) => y.r - x.r || y.a - x.a);
      const result = run(entry({ atk: total }, [0, 0, 10, 11]), data);
      expect(result.codes.includes("undecomposable"), `總和 ${total}`).toBe(!best);
      if (best) expect(result.random).toBe(best.r);
      if (best?.r) expect(result.socketValues?.[0]).toBe(best.a);
    }
  });
});

it.each(["止戰詩園-Lv190", "晨曦破空-Lv192"])("實機樣本 %s：每件都完整拆解，沒有警告也不用手動加值", (name) => {
  const data = getStatSimData();
  const sample = JSON.parse(readFileSync(`docs/plans/stat-sim-import-samples/${name}.json`, "utf8")) as {
    equipment: Record<EquipSlot, ImportEquipEntry | null>;
  };
  const aliases: Record<string, string> = { extra_def: "def", magic_def: "mdef", critical_hit: "critical" };
  const decompose = (slot: EquipSlot) => {
    const raw = sample.equipment[slot]!;
    const stats = Object.fromEntries(Object.entries(raw.stats).map(([key, value]) => [aliases[key] ?? key, value]));
    return run({ ...raw, stats }, data, slot);
  };
  for (const slot of Object.keys(sample.equipment) as EquipSlot[]) {
    if (sample.equipment[slot]) expect(decompose(slot), slot).toMatchObject({ codes: [], manualBonuses: {} });
  }
  const body = decompose("body");
  expect(body.sockets).toEqual(Array(2).fill({ recipeId: 10641, stat: "def", value: 25 }));
  expect(Object.fromEntries(body.randomRolls!.map((roll) => [roll.attribute, roll.value]))).toEqual(name.startsWith("止戰")
    ? { 體力: 2375, 真氣: 1563, 防禦: 411, 護勁: 355 }
    : { 體力: 2379, 真氣: 1163, 防禦: 471, 護勁: 408 });
  if (name.startsWith("晨曦")) {
    // 外功是 str，不是物攻 atk
    const right = decompose("right");
    expect(right.sockets).toEqual(Array(2).fill({ recipeId: 11142, stat: "str", value: 9 }));
    expect(right.randomRolls).toContainEqual({ attribute: "外功", value: 6 });
  }
});
