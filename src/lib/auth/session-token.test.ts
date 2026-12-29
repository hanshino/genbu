import { it, expect } from "vitest";
import { signSession, verifySession } from "./session-token";
import { safeReturnTo } from "./line";

const now = 1_800_000_000;
const sub = "U000000000000000000000000000a3f2c";
const token = signSession(sub, now + 60);
const [payload, mac] = token.split(".");

it("簽章後可正確驗回原本的 sub", () => {
  expect(verifySession(token, now)).toEqual({ sub });
});

it.each<[string, string, number]>([
  [
    "payload 被竄改",
    `${Buffer.from(JSON.stringify({ sub: "attacker", exp: now + 60 })).toString("base64url")}.${mac}`,
    now,
  ],
  ["mac 被竄改", `${payload}.${mac[0] === "A" ? "B" : "A"}${mac.slice(1)}`, now],
  ["剛好到期", token, now + 60],
  ["簽章時就已過期", signSession(sub, now - 1), now],
  ["格式不正確", "invalid", now],
  ["多餘片段", `${token}.extra`, now],
])("%s時拒絕", (_label, value, at) => {
  expect(verifySession(value, at)).toBeNull();
});

it("safeReturnTo：跨站或含控制字元的路徑回首頁，站內路徑原樣放行", () => {
  for (const value of ["https://evil.test", "//evil.test", "/\\evil.test", "/\n/evil.test", "/x/..//evil.test"]) {
    expect(safeReturnTo(value), value).toBe("/");
  }
  expect(safeReturnTo("/items/123?q=test#detail")).toBe("/items/123?q=test#detail");
});
