import { describe, expect, it } from "vitest";
import { getPortalExits, getStageMapImage } from "../maps";

describe("getPortalExits — 真實 tthol.sqlite", () => {
  it("stage 1 的三個出口各自保留目的地、落點與中心", () => {
    const exits = getPortalExits("stage", 1);
    expect(
      exits.map(({ eventTag, part, parts, options }) => [
        eventTag, part, parts, options.map((o) => [o.dest?.id, o.dest?.name, o.landings.length]),
      ]),
    ).toEqual([
      [256, 1, 1, [[2, "莫愁谷村莊", 2]]],
      [257, 1, 1, [[3, "崑崙草原", 3]]],
      [258, 1, 1, [[44, "莫愁谷市集", 3]]],
    ]);
    const [exit] = exits;
    expect(exit.options[0].dest?.image).toEqual(getStageMapImage("stage", 2));
    const mean = (axis: 0 | 1) =>
      exit.cells.reduce((sum, cell) => sum + cell[axis], 0) / exit.cells.length;
    expect(exit.center).toEqual([mean(0), mean(1)]);
  });

  it("sestage 1827 的 tag 256 拆成兩區，共用對話選項與提示", () => {
    const zones = getPortalExits("sestage", 1827).filter((exit) => exit.eventTag === 256);
    expect(zones.map((exit) => [exit.part, exit.parts])).toEqual([[1, 2], [2, 2]]);
    expect(zones[0].key).not.toBe(zones[1].key);
    expect(zones[0].options).toBe(zones[1].options);
    expect(zones[0].prompt).toBe("要回到流星村火島何處呢？");
    expect(zones[1].prompt).toBe(zones[0].prompt);
    expect(zones[0].options.map((o) => [o.label, o.dest?.id, o.landings.length])).toEqual(
      expect.arrayContaining([
        ["回到流星冰島˙南", 57, 3],
        ["前往莫愁谷", 1, 0],
      ]),
    );
  });

  it("不存在的地圖回傳空陣列", () => {
    expect(getPortalExits("stage", 999999)).toEqual([]);
  });
});
