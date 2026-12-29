// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { createDefaultCharacter } from "@/lib/stat-character";
import type { CharacterStore } from "@/lib/types/stat-sim";
import { useCharacters } from "../use-characters";

const KEY = "genbu.characters";
const saved = () => JSON.parse(localStorage.getItem(KEY)!);
const mount = () => renderHook(() => useCharacters()).result;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("第一次來：建立並存下一隻預設角色；刻意清空的存檔不會被補一隻", () => {
  const first = mount();
  expect(first.current).toMatchObject({ loaded: true, error: null, saveFailed: false, active: { level: 1 } });
  expect(first.current.store.characters).toHaveLength(1);
  expect(saved()).toEqual(first.current.store);
  cleanup();

  const empty: CharacterStore = { version: 1, activeCharacterId: null, characters: [] };
  localStorage.setItem(KEY, JSON.stringify(empty));
  expect(mount().current).toMatchObject({ store: empty, active: null });
});

it("匯入：不合法的拒絕，合法的一次更新就加入並切過去", () => {
  const result = mount();
  const original = result.current.active!;
  const imported = createDefaultCharacter("匯入角色");
  expect(() => result.current.addImported({ ...imported, sectId: 1 } as never)).toThrow("匯入角色資料不合法");
  expect(result.current.store.characters).toEqual([original]);
  act(() => {
    result.current.addImported(imported);
  });
  expect(result.current.store.characters).toEqual([original, imported]);
  expect(result.current.active?.id).toBe(imported.id);
  expect(saved()).toEqual(result.current.store);
});

it("SSR 不碰 localStorage；載入既有存檔之前不會寫入（StrictMode）", () => {
  const character = createDefaultCharacter("已存角色");
  const store: CharacterStore = { version: 1, activeCharacterId: character.id, characters: [character] };
  localStorage.setItem(KEY, JSON.stringify(store));
  const read = vi.spyOn(Storage.prototype, "getItem");
  const write = vi.spyOn(Storage.prototype, "setItem");
  function ServerProbe() {
    expect(useCharacters()).toMatchObject({ loaded: false, active: null });
    return null;
  }
  renderToString(createElement(ServerProbe));
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();

  const { result } = renderHook(() => useCharacters(), {
    wrapper: ({ children }) => createElement(StrictMode, null, children),
  });
  expect(result.current.store).toEqual(store);
  for (const [, value] of write.mock.calls) expect(JSON.parse(value)).toEqual(store);
});

it("每隻角色的編輯互不影響，重新載入後還在", () => {
  const result = mount();
  const firstId = result.current.active!.id;
  act(() =>
    result.current.update(firstId, (c) => {
      c.attributes.str = 30;
      c.equipment.right = { itemId: 123, enhancementLevel: 5, manualBonuses: { atk: 20 } };
      c.manual.hero.hp = 100;
      return c;
    }),
  );
  act(() => {
    result.current.create("第二隻");
  });
  expect(result.current.active).toMatchObject({ name: "第二隻", attributes: { str: 1 }, equipment: { right: null } });
  const expected = result.current.store;
  cleanup();
  const reloaded = mount();
  expect(reloaded.current.store).toEqual(expected);
  act(() => reloaded.current.select(firstId));
  expect(reloaded.current.active).toMatchObject({
    attributes: { str: 30 },
    equipment: { right: { manualBonuses: { atk: 20 } } },
    manual: { hero: { hp: 100 } },
  });
});

it("複製是深拷貝；改名、刪除後選取仍有效，刪光時沒有選取", () => {
  const result = mount();
  const originalId = result.current.active!.id;
  act(() => result.current.rename(originalId, "本尊"));
  act(() => result.current.duplicate(originalId));
  const copyId = result.current.active!.id;
  expect(result.current.active!.name).toBe("本尊（副本）");
  act(() =>
    result.current.update(copyId, (c) => {
      c.attributes.str = 10;
      return c;
    }),
  );
  act(() => result.current.remove(copyId));
  expect(result.current.active).toMatchObject({ id: originalId, attributes: { str: 1 } });
  act(() => result.current.remove(originalId));
  expect(result.current.store).toEqual({ version: 1, activeCharacterId: null, characters: [] });
});

it("不存在的 id：複製、改名、刪除、選取、編輯都不動作", () => {
  const result = mount();
  const expected = result.current.store;
  act(() => {
    result.current.duplicate("missing");
    result.current.rename("missing", "不存在");
    result.current.remove("missing");
    result.current.select("missing");
    result.current.update("missing", () => {
      throw new Error("不該呼叫");
    });
  });
  expect(result.current.store).toEqual(expected);
});

const damagedCap = (bad: object) => {
  const c = createDefaultCharacter();
  const cap = { itemId: 55216, enhancementLevel: 0, manualBonuses: {}, ...bad };
  return JSON.stringify({ version: 1, activeCharacterId: c.id, characters: [{ ...c, equipment: { ...c.equipment, cap } }] });
};

it.each([
  ["corrupt", "{invalid json"],
  ["corrupt", JSON.stringify({ version: 1, characters: [], activeCharacterId: "missing" })],
  ["corrupt", damagedCap({ randomRolls: [{ attribute: "命中", value: "85" }] })],
  ["corrupt", damagedCap({ sockets: [{ recipeId: 10742, stat: "未知", value: 10 }] })],
  ["unknown-version", JSON.stringify({ version: 2, futureData: "不要覆蓋" })],
] as const)("%s 的存檔原封不動，編輯與匯入只留在記憶體，明確重設才覆寫（%#）", (error, raw) => {
  localStorage.setItem(KEY, raw);
  const write = vi.spyOn(Storage.prototype, "setItem");
  const result = mount();
  expect(result.current).toMatchObject({ error, loaded: true });
  act(() => result.current.rename(result.current.active!.id, "僅記憶體"));
  act(() => {
    result.current.addImported(createDefaultCharacter("匯入"));
  });
  expect(result.current.store.characters).toHaveLength(2);
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.getItem(KEY)).toBe(raw);
  act(() => result.current.resetCorrupt());
  expect(result.current.error).toBeNull();
  expect(result.current.store.characters).toHaveLength(1);
  expect(saved()).toEqual(result.current.store);
});

it("讀不到 localStorage（無痕模式）時不寫入", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("private mode");
  });
  const write = vi.spyOn(Storage.prototype, "setItem");
  expect(mount().current.error).toBe("storage-failed");
  expect(write).not.toHaveBeenCalled();
});

it("寫入失敗：回報、編輯留在記憶體，下次編輯再試", () => {
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("quota exceeded", "QuotaExceededError");
  });
  const result = mount();
  const id = result.current.active!.id;
  act(() => result.current.rename(id, "保存失敗也保留"));
  expect(result.current).toMatchObject({ saveFailed: true, error: null, active: { name: "保存失敗也保留" } });
  write.mockRestore();
  act(() => result.current.rename(id, "再次保存"));
  expect(result.current.saveFailed).toBe(false);
  expect(saved()).toEqual(result.current.store);
});
