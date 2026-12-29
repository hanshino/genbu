import { describe, it, expect } from "vitest";
import {
  getDollSlots,
  getDollRules,
  getDollHeads,
  getDollLooks,
  getDollLookByItem,
  getDollFrames,
  getItemDoll,
  getDollDefaults,
  getDollBase,
  getDollHairColors,
  type DollGender,
  type DollSlot,
} from "../doll";
import { GET } from "@/app/api/doll/looks/route";
import { buildDollLayers } from "@/components/doll/doll-preview";
import type { DollLook, DollFrame, DollPart } from "../doll";

// 真實 id（存在於 tthol.sqlite）
const BODY_ITEM_ID = 55376; // 鬼道陰陽衣：男 body 102872
const WING_ITEM_ID = 22082; // 熊貓背袱：男 104090、女 304090
const SWORD_ITEM_ID = 20101; // 長劍：只有 prepare 圖
const HEAD_SEQUENCE = 100001;
const ITEM_WITHOUT_PART = 23838; // 麋鹿女頭：has_part=0
const ITEM_WITHOUT_IMAGE = 20413; // 國王的新武器：有 part，沒有圖

describe("doll.ts", () => {
  it("每個部位有八個方向的規則，方向 4 鏡像方向 2", () => {
    const rules = getDollRules();
    expect(rules).toHaveLength(new Set(rules.map((rule) => rule.slot)).size * 8);
    expect(rules.filter((rule) => rule.dir === 4).every((rule) => rule.mirrorOf === 2)).toBe(true);
  });

  it.each(["m", "f"] as const)("%s 頭型、染髮與預設底裝都有圖", (gender) => {
    const heads = getDollHeads(gender);
    expect(heads.map((head) => head.label)).toEqual(heads.map((_, i) => `頭型 ${i + 1}`));
    expect(heads.map((head) => head.itemId)).toEqual(
      heads.map((head) => head.itemId).sort((a, b) => a - b),
    );
    const colors = getDollHairColors(gender);
    for (const { sequence } of heads) {
      expect(getDollFrames(gender, [{ slot: "head", sequence }]).length).toBeGreaterThan(0);
      expect(colors.filter((c) => c.sequence === sequence).map((c) => c.color)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ]);
    }
    expect(getDollDefaults(gender)).toEqual({ head: heads[0].sequence, items: {} });
    const base = getDollBase(gender);
    expect(Object.keys(base)).toEqual(["body", "foot"]);
    const drawn = getDollFrames(gender, Object.values(base)).map((f) => `${f.slot}:${f.action}`);
    expect(new Set(drawn).size).toBe(4); // 上衣、褲子各有 wait 與 prepare
  });

  it("getItemDoll 列出性別與部位；缺 part 或缺圖時 hasImage 為 false", () => {
    expect(getItemDoll(WING_ITEM_ID)).toEqual([
      { gender: "f", slot: "wing", sequence: 304090, hasImage: true },
      { gender: "m", slot: "wing", sequence: 104090, hasImage: true },
    ]);
    for (const itemId of [ITEM_WITHOUT_PART, ITEM_WITHOUT_IMAGE]) {
      expect(getItemDoll(itemId).map((part) => part.hasImage)).toEqual([false, false]);
    }
    expect(getItemDoll(999999999)).toEqual([]);
  });

  it("裝備部位照 sortOrder 排，不含 head；坐騎取代褲子", () => {
    const slots = getDollSlots();
    const order = slots.map((info) => info.sortOrder);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(slots.some((info) => info.slot === "head")).toBe(false);
    expect(slots.find((info) => info.slot === "horse")?.replaces).toBe("foot");
  });

  it("成對武器一起畫，單手武器另外提供 offhand", () => {
    expect(getDollLookByItem("m", 20086)).toMatchObject({
      layers: [
        { slot: "right", sequence: 211018 },
        { slot: "left", sequence: 261018 },
      ],
      offhandLayers: null,
    }); // 幻龍手套
    expect(getDollLookByItem("m", 20001)).toMatchObject({
      layers: [{ slot: "right", sequence: 201001 }],
      offhandLayers: [{ slot: "left", sequence: 251001 }],
    }); // 青銅刀
  });

  it("只有其中一種姿勢的圖也能試穿", () => {
    const actions = (parts: DollPart[]) =>
      new Set(getDollFrames("m", parts).map((frame) => frame.action));
    const sword = getDollLookByItem("m", SWORD_ITEM_ID)!;
    expect(sword.hasImage).toBe(true);
    expect(actions(sword.layers)).toEqual(new Set(["prepare"]));
    expect(actions([{ slot: "foot", sequence: 103225 }])).toEqual(new Set(["wait"]));
  });

  it("同圖的道具共用一個外觀；性別不符、缺 part、底裝與擺攤布查不到", () => {
    const look = getDollLookByItem("f", 21047)!; // 藍錦布甲
    expect(look.items.map((item) => item.itemId)).toEqual(expect.arrayContaining([21047, 21057]));
    expect(getDollLookByItem("f", 21057)).toEqual(look);
    expect(getDollLookByItem("f", BODY_ITEM_ID)).toBeNull();
    for (const id of [ITEM_WITHOUT_PART, 999999999, 20900, 29101, 29001]) {
      expect(getDollLookByItem("m", id), String(id)).toBeNull();
    }
  });

  it("外觀清單：道具不重複、外裝有標記，有圖的排前面，再依道具數多到少", () => {
    const looks = getDollLooks("m", "body");
    const ids = looks.flatMap((look) => look.items.map((item) => item.itemId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(looks.find((look) => look.key === "body:102872")?.items).toContainEqual({
      itemId: BODY_ITEM_ID,
      name: "鬼道陰陽衣",
      isExtra: true,
    });
    const rank = looks.map((look) => (look.hasImage ? 10_000 : 0) + look.items.length);
    expect(rank).toEqual([...rank].sort((a, b) => b - a));
  });

  it("getDollFrames：頭型帶全部髮色，其他部位只有原色；按部位配對、去重、可分塊", () => {
    const head = { slot: "head" as const, sequence: HEAD_SEQUENCE };
    const body = { slot: "body" as const, sequence: 102872 };
    const heads = getDollFrames("m", [head]);
    expect(new Set(heads.map((frame) => frame.color)).size).toBe(11);
    expect(heads.every((frame) => frame.points === null)).toBe(true);
    const frames = getDollFrames("m", [head, body, head, { slot: "wing", sequence: HEAD_SEQUENCE }]);
    expect(new Set(frames.map((frame) => frame.slot))).toEqual(new Set(["head", "body"]));
    expect(frames.filter((frame) => frame.slot === "head")).toEqual(heads);
    expect(frames.every((frame) => frame.slot === "head" || frame.color === 0)).toBe(true);
    const many = Array.from({ length: 950 }, (_, i) => ({ ...head, sequence: 900000000 + i }));
    expect(getDollFrames("m", [...many, head])).toEqual(heads);
  });

  it("空輸入、不合法性別、部位與編號安全回傳", () => {
    const badGender = "m' OR 1=1 --" as DollGender;
    const badSlot = "body' OR 1=1 --" as DollSlot;
    expect(getDollHeads(badGender)).toEqual([]);
    expect(getDollHairColors(badGender)).toEqual([]);
    expect(getDollLooks(badGender, "body")).toEqual([]);
    expect(getDollLooks("m", badSlot)).toEqual([]);
    expect(getDollLooks("m", "head")).toEqual([]);
    expect(getDollLookByItem(badGender, BODY_ITEM_ID)).toBeNull();
    expect(getDollDefaults(badGender)).toEqual({ head: 0, items: {} });
    expect(getDollBase(badGender)).toEqual({});
    expect(getDollFrames(badGender, [{ slot: "head", sequence: HEAD_SEQUENCE }])).toEqual([]);
    expect(getDollFrames("m", [])).toEqual([]);
    expect(getDollFrames("m", [{ slot: badSlot, sequence: HEAD_SEQUENCE }])).toEqual([]);
    for (const id of [NaN, -1, 1.5]) {
      expect(getDollFrames("m", [{ slot: "head", sequence: id }])).toEqual([]);
      expect(getItemDoll(id)).toEqual([]);
      expect(getDollLookByItem("m", id)).toBeNull();
    }
  });
});

describe("buildDollLayers", () => {
  const rules = getDollRules();
  const find = (layers: ReturnType<typeof buildDollLayers>, slot: DollSlot) =>
    layers.find((layer) => layer.frame.slot === slot)!;
  // 把貼圖位置還原成 anchor，再減掉 root 的 anchor，不依賴舞台原點的絕對值。
  const anchor = (layer: ReturnType<typeof buildDollLayers>[number]) => [
    layer.left + (layer.mirrored ? layer.frame.width - layer.frame.anchorX : layer.frame.anchorX),
    layer.top + layer.frame.anchorY,
  ];
  const offset = (layers: ReturnType<typeof buildDollLayers>, slot: DollSlot, root: DollSlot) => {
    const [x, y] = anchor(find(layers, slot));
    const [rx, ry] = anchor(find(layers, root));
    return [x - rx, y - ry];
  };

  it.each([7, 6])("方向 %s 只有頭型依髮色選圖，沒有那個顏色時退回原色", (dir) => {
    const parts: DollPart[] = [
      { slot: "head", sequence: HEAD_SEQUENCE },
      ...Object.values(getDollBase("m")),
      ...getDollLookByItem("m", SWORD_ITEM_ID)!.layers,
    ];
    const frames = getDollFrames("m", parts);
    const dyed = buildDollLayers(frames, rules, dir, parts, 3);
    expect(find(dyed, "head").frame).toMatchObject({
      color: 3,
      action: "prepare", // 拿武器時全身換備戰姿勢
      dir: dir === 6 ? 8 : 7,
    });
    expect(find(dyed, "head").mirrored).toBe(dir === 6);
    expect(find(dyed, "body").frame.color).toBe(0);
    const undyed = buildDollLayers(frames, rules, dir, parts);
    expect(buildDollLayers(frames, rules, dir, parts, 99)).toEqual(undyed);
    const unarmed = parts.filter((part) => part.slot !== "right");
    expect(find(buildDollLayers(frames, rules, dir, unarmed, 3), "head").frame.action).toBe("wait");
  });

  it("非頭型的圖層只用原色，沒有原色時跳過", () => {
    const parts = Object.values(getDollBase("m"));
    const dyed = getDollFrames("m", parts).map((frame) => ({ ...frame, color: 3 }));
    expect(buildDollLayers(dyed, rules, 7, parts, 3)).toEqual([]);
  });

  it("外裝坐騎改用同方向褲子的層級，其他圖層不變", () => {
    const parts: DollPart[] = [
      { slot: "horse", sequence: 303382 },
      ...Object.values(getDollBase("f")),
    ];
    const frames = getDollFrames("f", parts);
    for (const dir of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const footZ = rules.find((rule) => rule.slot === "foot" && rule.dir === dir)!.zOrder;
      expect(buildDollLayers(frames, rules, dir, parts, 0, true)).toEqual(
        buildDollLayers(frames, rules, dir, parts).map((layer) =>
          layer.frame.slot === "horse" ? { ...layer, zIndex: footZ } : layer,
        ),
      );
    }
  });

  it.each([
    [303382, 7, 1, -61],
    [303370, 6, -34, -118], // 鏡像方向
  ])("騎乘 %s 方向 %s：不畫褲子，身體掛在坐騎的掛點", (sequence, dir, dx, dy) => {
    const parts: DollPart[] = [
      { slot: "horse", sequence },
      { slot: "body", sequence: 302032 },
      { slot: "foot", sequence: 303032 },
    ];
    const layers = buildDollLayers(getDollFrames("f", parts), rules, dir, parts);
    expect(layers.some((layer) => layer.frame.slot === "foot")).toBe(false);
    expect(offset(layers, "body", "horse")).toEqual([dx, dy]);
  });

  it("步行：身體掛在褲子、頭掛在身體；拿武器時改用備戰圖的掛點", () => {
    const parts: DollPart[] = [
      { slot: "foot", sequence: 303032 },
      { slot: "body", sequence: 302032 },
      { slot: "head", sequence: 300001 },
    ];
    const standing = buildDollLayers(getDollFrames("f", parts), rules, 8, parts);
    expect(offset(standing, "body", "foot")).toEqual([0, -31]);
    expect(offset(standing, "head", "foot")).toEqual([0, -53]);
    const armedParts = [...parts, ...getDollLookByItem("f", SWORD_ITEM_ID)!.layers];
    const armed = buildDollLayers(getDollFrames("f", armedParts), rules, 8, armedParts);
    expect(offset(armed, "body", "foot")).toEqual([-2, -31]);
    expect(offset(armed, "head", "foot")).toEqual([-1, -53]);
  });

  it("缺備戰圖的褲子退回站立圖；缺掛點時不位移", () => {
    const parts: DollPart[] = [
      { slot: "foot", sequence: 103225 },
      { slot: "body", sequence: 102032 },
      ...getDollLookByItem("m", SWORD_ITEM_ID)!.layers,
    ];
    const frames = getDollFrames("m", parts);
    const layers = buildDollLayers(frames, rules, 8, parts);
    expect(find(layers, "foot").frame.action).toBe("wait");
    expect(find(layers, "body").frame.action).toBe("prepare");
    const bare = frames.map((frame) => ({ ...frame, points: null }));
    expect(offset(buildDollLayers(bare, rules, 8, parts), "body", "foot")).toEqual([0, 0]);
  });
});

describe("GET /api/doll/looks", () => {
  const get = (query: string) => GET(new Request(`http://localhost/api/doll/looks?${query}`));

  it("不合法參數回 400，不快取", () => {
    for (const query of ["g=m&slot=bad", "g=x&slot=cap", "g=m&slot=head", "slot=cap", "g=m"]) {
      const response = get(query);
      expect(response.status, query).toBe(400);
      expect(response.headers.get("Cache-Control")).toBeNull();
    }
  });

  it("回傳外觀與所有圖層（含副手）的圖和掛點，允許快取", async () => {
    const response = get("g=m&slot=right");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=86400");
    const data = (await response.json()) as { looks: DollLook[]; frames: DollFrame[] };
    expect(data.looks).toEqual(getDollLooks("m", "right"));
    const layers = data.looks.flatMap((look) => [...look.layers, ...(look.offhandLayers ?? [])]);
    expect(data.frames).toEqual(getDollFrames("m", layers));
    const horses = (await get("g=f&slot=horse").json()) as { frames: DollFrame[] };
    expect(horses.frames.find((f) => f.sequence === 303382 && f.dir === 7)?.points).toEqual([
      [-1, 61], null, null, null, null,
    ]);
  });
});
