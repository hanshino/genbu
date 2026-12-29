// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  START_POINTS,
  birthdayProblem,
  nameBytes,
  nameProblem,
  normalizeName,
  parseBirthdayInput,
  parseNewCharacter,
  startAttributes,
  startAttributesProblem,
} from "../creation";

describe("名字", () => {
  it("ASCII 算 1、其他字元算 2，最長 15 位元組", () => {
    expect(["abc", "a江b", ""].map(nameBytes)).toEqual([3, 4, 0]);
    expect(nameProblem("江".repeat(7) + "a")).toBeNull();
    expect(nameProblem("a".repeat(16))).toBe("名字最長 15 位元組（英數字算 1、中文字算 2），目前 16。");
  });

  it("可以用的名字：沒列在禁用清單的符號、中間的空白、全形字", () => {
    for (const name of ["江湖", "Hanshino", "a b", "ＡＢ", "a-b_c.d", "a<b>[c]"]) expect(nameProblem(name), name).toBeNull();
    expect(normalizeName("  江湖 ")).toBe("江湖");
  });

  it("空白、禁用符號、控制字元、Big5 沒有的字元都不行", () => {
    expect(nameProblem(normalizeName("   "))).toBe("請輸入名字。");
    for (const ch of "~!@#$%^&*()=+|?/,'{}\"\\;") expect(nameProblem(`a${ch}b`)).toBe(`名字不能包含「${ch}」。`);
    expect(nameProblem("a\nb")).toBe("名字不能包含控制字元。");
    for (const ch of ["😀", "あ", "爱"]) expect(nameProblem(`劍${ch}`)).toBe(`遊戲不支援「${ch}」這個字元。`);
  });

  it("不能包含 GM：不分大小寫與全形，而且比長度先檢查", () => {
    for (const name of ["GM", "小gM", "ＧＭ", `GM${"a".repeat(20)}`]) expect(nameProblem(name), name).toBe("名字不能包含「GM」。");
  });
});

describe("生日", () => {
  it("日要是該月有的日子（2/29 有效，沒有年份）", () => {
    for (const [month, day] of [[1, 31], [2, 29], [12, 31]]) expect(birthdayProblem(month, day)).toBeNull();
    for (const month of [0, 13, 1.5]) expect(birthdayProblem(month, 1)).toBe("生日的月份要在 1 到 12 之間。");
    expect(birthdayProblem(2, 30)).toBe("2 月沒有 30 日。");
    expect(birthdayProblem(4, 0)).toBe("4 月沒有 0 日。");
  });

  it("畫面輸入：兩格都空 = 不填；只填一格、非數字、不合法都有錯誤", () => {
    expect(parseBirthdayInput("", " ")).toEqual({ ok: true, birthday: null });
    expect(parseBirthdayInput("3", "14")).toEqual({ ok: true, birthday: { month: 3, day: 14 } });
    expect(parseBirthdayInput("3", "")).toEqual({ ok: false, error: "生日要同時填月和日，或兩格都留空。" });
    expect(parseBirthdayInput("x", "1")).toEqual({ ok: false, error: "生日請填數字。" });
    expect(parseBirthdayInput("2", "30")).toEqual({ ok: false, error: "2 月沒有 30 日。" });
  });
});

it("初始加點：最多 6 點，每項是大於等於 1 的整數，六項不多不少", () => {
  const problem = (over: Record<string, unknown>) => startAttributesProblem({ ...startAttributes(), ...over });
  expect(problem({})).toBeNull();
  expect(problem({ str: 3, dex: 3, wis: 3 })).toBeNull();
  expect(problem({ str: 5, dex: 4 })).toBe(`屬性點最多只能用 ${START_POINTS} 點。`);
  expect(problem({ str: -3, dex: 9 })).toBe("屬性不能低於 1。"); // 用負數換點數
  expect(problem({ str: 1.5 })).toBe("屬性必須是整數。");
  expect(problem({ str: "2" })).toBe("屬性必須是整數。");
  expect(problem({ luck: 1 })).toBe("屬性名稱不正確。");
  for (const bad of [{ str: 1 }, null, []]) expect(startAttributesProblem(bad)).toBe("請提供六項屬性。");
});

describe("parseNewCharacter", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    name: "  江湖 ",
    gender: "m",
    attributes: { ...startAttributes(), str: 4 },
    ...over,
  });

  it("成功：名字去掉頭尾空白，剩餘點數 = 6 − 已用；生日可以不給", () => {
    expect(parseNewCharacter(body({ birthday: { month: 2, day: 29 } }))).toEqual({
      ok: true,
      character: {
        name: "江湖",
        gender: "m",
        attributes: { str: 4, pow: 1, vit: 1, agi: 1, dex: 1, wis: 1 },
        birthday: { month: 2, day: 29 },
        unspentPoints: 3,
      },
    });
    const res = parseNewCharacter(body({ birthday: null }));
    expect(res.ok && !("birthday" in res.character)).toBe(true);
  });

  it.each([
    [{ gender: "x" }, "請選擇性別。"],
    [{ name: 5 }, "請輸入名字。"],
    [{ name: "GM江" }, "名字不能包含「GM」。"],
    [{ attributes: { ...startAttributes(), str: 9 } }, `屬性點最多只能用 ${START_POINTS} 點。`],
    [{ birthday: { month: 13, day: 1 } }, "生日的月份要在 1 到 12 之間。"],
    [{ birthday: { month: "3", day: 1 } }, "生日格式不正確。"],
    [{ birthday: "3/1" }, "生日格式不正確。"],
  ])("拒絕 %j", (over, error) => {
    expect(parseNewCharacter(body(over))).toEqual({ ok: false, error });
  });
});
