import { describe, expect, it } from "vitest";
import { composeDoll, composedUrls, dollParts, type DollLayerFrame, type DollLayerSlot, type DollLayerStrip, type DollLayout } from "../doll";

/** 一條動作圖：每格同一個 box、同一組掛點；frames 給 null 的位置是空格。 */
function strip(url: string, frames: (DollLayerFrame | null)[], cell = { w: 20, h: 30, ax: 10, ay: 25 }): DollLayerStrip {
  return {
    url,
    cellW: cell.w,
    cellH: cell.h,
    frames: frames.length,
    anchorX: cell.ax,
    anchorY: cell.ay,
    delays: frames.map(() => 6),
    layerFrames: frames,
  };
}
const full = (points: DollLayerFrame["points"] = []): DollLayerFrame => ({ box: [0, 0, 20, 30], points });

function layout(extra: Partial<DollLayout> = {}): DollLayout {
  const layer = (slot: DollLayerSlot, strips: Record<string, DollLayerStrip>) => ({ slot, strips });
  return {
    base: [1, 2, 3, 4],
    items: { 900: [5], 901: [6], 902: [7, 8], 903: [9] },
    layers: {
      1: layer("head", { wait: strip("head", [full()]) }),
      // 衣服：掛點 0 脖子 (0, 22)、2 右手 (-5, 10)
      2: layer("body", { wait: strip("body", [full([[0, 22], null, [-5, 10], [4, 9], null])]), attack1: strip("body2", [full([[0, 22]]), full([[1, 21]])]) }),
      // 褲子：掛點 0 腰 (0, 31)
      3: layer("foot", { wait: strip("foot", [full([[0, 31]])]), attack1: strip("foot", [full([[0, 31]])]) }),
      4: layer("right", { wait: strip("blade", [full()]) }),
      5: layer("body", { wait: strip("armor", [full([[0, 20], null, [-6, 10], null, null])]) }),
      6: layer("cap", { wait: strip("cap", [full()]) }),
      7: layer("right", { wait: strip("gloveR", [full()]) }),
      8: layer("left", { wait: strip("gloveL", [full()]) }),
      9: layer("left", { wait: strip("shield", [full()]) }),
    },
    z: { left: 0, foot: 3, body: 4, head: 5, cap: 6, right: 9 },
    ...extra,
  };
}

describe("dollParts：身上要畫哪些部位", () => {
  it("沒換裝 = 預設角色的部位", () => {
    expect(dollParts(layout(), null, [])).toEqual({ head: 1, body: 2, foot: 3, right: 4 });
  });

  it("防具蓋掉同部位；沒有外觀的防具（不在 items 裡）維持門派衣服", () => {
    expect(dollParts(layout(), null, [900, 901])).toEqual({ head: 1, body: 5, foot: 3, right: 4, cap: 6 });
    expect(dollParts(layout(), null, [12345])).toEqual({ head: 1, body: 2, foot: 3, right: 4 });
  });

  it("換武器時拿掉預設武器的兩隻手：拳套畫左右手，盾在之後蓋左手", () => {
    expect(dollParts(layout(), 902, [])).toEqual({ head: 1, body: 2, foot: 3, right: 7, left: 8 });
    expect(dollParts(layout(), 902, [903])).toMatchObject({ right: 7, left: 9 });
  });

  it("武器沒有外觀資料：留預設武器", () => {
    expect(dollParts(layout(), 999, [])).toMatchObject({ right: 4 });
  });
});

describe("composeDoll：照 compose_doll 的掛點疊", () => {
  it("褲子在腳底、衣服掛在褲子掛點 0、頭和武器掛在衣服的掛點；格子是所有圖的外框，腳底是錨點", () => {
    const a = composeDoll(layout(), { head: 1, body: 2, foot: 3, right: 4 }).wait;
    // 錨點（相對腳底）：褲 (0,0)；衣 (0,-31)；頭 (0,-53)；右手 (5,-41)。圖左上 = 錨點 - (10, 25)。
    expect(a.frames[0].map((d) => d.url)).toEqual(["foot", "body", "head", "blade"]); // z: 3, 4, 5, 9
    const left = -10;
    const top = -53 - 25;
    expect(a).toMatchObject({ anchorX: -left, anchorY: -top, cellW: 5 - 10 + 20 - left, cellH: 30 - 25 - top });
    const pos = Object.fromEntries(a.frames[0].map((d) => [d.url, [d.dx + left, d.dy + top]]));
    expect(pos).toEqual({ foot: [-10, -25], body: [-10, -56], head: [-10, -78], blade: [-5, -66] });
  });

  it("盾 z 最小，畫在最下面；只畫 box 範圍", () => {
    const a = composeDoll(layout(), { body: 2, foot: 3, left: 9 }).wait;
    expect(a.frames[0].map((d) => d.url)).toEqual(["shield", "foot", "body"]);
    const l2 = layout();
    l2.layers[9].strips.wait.layerFrames = [{ box: [4, 6, 15, 30], points: [] }];
    const b = composeDoll(l2, { body: 2, foot: 3, left: 9 }).wait.frames[0][0];
    expect([b.sx, b.sy, b.w, b.h]).toEqual([4, 6, 11, 24]);
  });

  it("其他部位缺某動作就沿用格數較少的最後一格；衣服沒有的動作不疊", () => {
    const out = composeDoll(layout(), { head: 1, body: 2, foot: 3 });
    expect(Object.keys(out).sort()).toEqual(["attack1", "wait"]);
    expect(out.attack1.frames).toHaveLength(2);
    expect(out.attack1.frames[1].map((d) => d.url)).toEqual(["foot", "body2"]); // 頭沒有 attack1
  });

  it("衣服或褲子某格是空的：整個動作不疊；其他部位的空格只是不畫", () => {
    const l = layout();
    l.layers[3].strips.attack1.layerFrames = [null];
    expect(composeDoll(l, { body: 2, foot: 3 }).attack1).toBeUndefined();
    l.layers[1].strips.wait.layerFrames = [null];
    expect(composeDoll(l, { head: 1, body: 2, foot: 3 }).wait.frames[0].map((d) => d.url)).toEqual(["foot", "body"]);
  });

  it("composedUrls 不重複", () => {
    expect(composedUrls(composeDoll(layout(), { head: 1, body: 2, foot: 3 })).sort()).toEqual(["body", "body2", "foot", "head"]);
  });
});
