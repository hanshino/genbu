import { describe, it, expect } from "vitest";
import { getStatusById } from "../status";

describe("getStatusById", () => {
  it("回名稱與群組；技能指到不存在的狀態時回 null", () => {
    expect(getStatusById(2061)).toMatchObject({ name: "照明", group: 29, order: 1 });
    expect(getStatusById(999999)).toBeNull();
  });
});
