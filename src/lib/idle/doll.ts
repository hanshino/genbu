// 掛機角色的紙娃娃：把各部位（頭、衣、褲、帽、武器、盾）的動作圖照原作的掛點疊成一組動作圖，
// 換防具時外觀才會跟著變。圖層資料由 tthol_data scripts/build_skill_effects.py 第 3b 步輸出
// （actor_strip_images kind = 'layer'），疊法照 compose_actors.compose_doll：
//   每一格 i 以衣服的動作為準（格數、停留時間），其他部位取 min(i, 該部位格數 - 1)；
//   褲子的錨點 = 腳底；衣服的錨點 = 褲子錨點 - 褲子掛點 0；其他部位的錨點 = 衣服錨點 - 衣服掛點 N
//   （頭、帽 0，右手 2，左手 3）；圖層順序照 doll_slot_rules.z_order（方向 1）。
// 這裡只算位置（純函式，可測）；畫到畫布上的是 components/idle/caster-doll.ts。

/** 圖層的部位（doll_parts.slot）。掛機只用到這幾個。 */
export type DollLayerSlot = "head" | "cap" | "body" | "foot" | "right" | "left";

/** 衣服身上的掛點索引（褲子用 0 接衣服）。 */
const ATTACH: Record<Exclude<DollLayerSlot, "body" | "foot">, number> = { head: 0, cap: 0, right: 2, left: 3 };

/** 掛點：相對於錨點、y 向上（點 = 錨點 - (x, y)）。 */
export type DollPoint = [number, number];

/** 一個部位某個動作的動作圖（方向 1）。每格的錨點都在格子的 (anchorX, anchorY)。 */
export interface DollLayerStrip {
  url: string;
  cellW: number;
  cellH: number;
  frames: number;
  anchorX: number;
  anchorY: number;
  delays: number[];
  /** 每一格：null = 這格沒有圖（nullshp）。 */
  layerFrames: (DollLayerFrame | null)[];
}

export interface DollLayerFrame {
  /** 圖在格子裡實際的範圍 [左, 上, 右, 下]（格子是所有格的聯集；合成格的大小照這個算，才跟預設角色一樣緊）。 */
  box: [number, number, number, number];
  /** 掛點（索引 = 掛點種類，沒有的為 null）。只有衣服和褲子的會用到，其他部位傳空陣列。 */
  points: (DollPoint | null)[];
}

export interface DollLayer {
  slot: DollLayerSlot;
  /** 動作名（小寫）→ 動作圖。 */
  strips: Record<string, DollLayerStrip>;
}

/** 一個預設角色（同性別）疊紙娃娃需要的全部資料；/api/idle/data 一起送，可以快取。 */
export interface DollLayout {
  /** 預設角色本身畫的部位（頭、門派衣褲、預設武器），doll_parts.sequence。 */
  base: number[];
  /** 這個性別能穿的防具與武器：items.id → 畫的部位（item_doll main / pair）。沒有外觀的道具不在表裡。 */
  items: Record<number, number[]>;
  /** doll_parts.sequence → 圖層。 */
  layers: Record<number, DollLayer>;
  /** 部位 → 圖層順序（小的先畫）。 */
  z: Partial<Record<DollLayerSlot, number>>;
}

/**
 * 身上要畫的部位：預設角色的頭與門派衣褲，換上身上的武器（沒有外觀資料就留預設武器），
 * 再蓋上身上防具的外觀。防具沒有外觀（oicon 0，不在 items 裡）就維持門派的衣褲。
 * 武器佔雙手（拳套）時左手畫武器，不畫盾（wornGear 已經把盾拿掉）。
 */
export function dollParts(
  layout: DollLayout,
  weaponItemId: number | null,
  gearItemIds: readonly number[],
): Partial<Record<DollLayerSlot, number>> {
  const parts: Partial<Record<DollLayerSlot, number>> = {};
  for (const seq of layout.base) {
    const layer = layout.layers[seq];
    if (layer) parts[layer.slot] = seq;
  }
  const weapon = weaponItemId == null ? undefined : layout.items[weaponItemId];
  if (weapon) {
    delete parts.right;
    delete parts.left;
    for (const seq of weapon) {
      const layer = layout.layers[seq];
      if (layer) parts[layer.slot] = seq;
    }
  }
  for (const id of gearItemIds) {
    for (const seq of layout.items[id] ?? []) {
      const layer = layout.layers[seq];
      if (layer) parts[layer.slot] = seq;
    }
  }
  return parts;
}

/** 疊好的一格裡的一層：從 url 的第 srcIndex 格（srcW x srcH）畫到合成格的 (dx, dy)。 */
export interface DollDraw {
  url: string;
  /** 來源（圖層動作圖）裡的範圍。 */
  sx: number;
  sy: number;
  w: number;
  h: number;
  /** 畫到合成格的左上角。 */
  dx: number;
  dy: number;
}

/** 疊好的一個動作：格子大小、腳底在格子裡的位置，每一格要畫的圖層（已照圖層順序）。 */
export interface ComposedAction {
  cellW: number;
  cellH: number;
  anchorX: number;
  anchorY: number;
  delays: number[];
  frames: DollDraw[][];
}

/**
 * 依 compose_doll 的規則疊出每個動作。衣服沒有這個動作、或某一格衣服 / 褲子沒有圖時，整個動作不疊
 * （跟預設角色的動作圖一樣缺這個動作）。
 */
export function composeDoll(
  layout: DollLayout,
  parts: Partial<Record<DollLayerSlot, number>>,
): Record<string, ComposedAction> {
  const out: Record<string, ComposedAction> = {};
  const bodyLayer = parts.body == null ? undefined : layout.layers[parts.body];
  const footLayer = parts.foot == null ? undefined : layout.layers[parts.foot];
  if (!bodyLayer || !footLayer) return out;
  const others = (Object.keys(parts) as DollLayerSlot[])
    .filter((slot) => slot !== "body" && slot !== "foot")
    .map((slot) => ({ slot, layer: layout.layers[parts[slot]!] }))
    .filter((o): o is { slot: Exclude<DollLayerSlot, "body" | "foot">; layer: DollLayer } => o.layer !== undefined);

  for (const [action, body] of Object.entries(bodyLayer.strips)) {
    const foot = footLayer.strips[action];
    if (!foot) continue;
    const frames: { z: number; draw: DollDraw }[][] = [];
    let complete = true;
    for (let i = 0; i < body.frames; i++) {
      const fi = Math.min(i, foot.frames - 1);
      const footFrame = foot.layerFrames[fi];
      const bodyFrame = body.layerFrames[i];
      if (footFrame == null || bodyFrame == null) {
        complete = false;
        break;
      }
      const fp0 = footFrame.points[0] ?? [0, 0];
      const bx = -fp0[0];
      const by = -fp0[1];
      const placed: { z: number; draw: DollDraw }[] = [];
      // (x, y) = 這個部位的錨點，相對於腳底。
      const place = (slot: DollLayerSlot, strip: DollLayerStrip, index: number, frame: DollLayerFrame, x: number, y: number) => {
        const [l, t, r, b] = frame.box;
        placed.push({
          z: layout.z[slot] ?? 0,
          draw: { url: strip.url, sx: index * strip.cellW + l, sy: t, w: r - l, h: b - t, dx: x - strip.anchorX + l, dy: y - strip.anchorY + t },
        });
      };
      place("foot", foot, fi, footFrame, 0, 0);
      place("body", body, i, bodyFrame, bx, by);
      for (const { slot, layer } of others) {
        const strip = layer.strips[action];
        if (!strip) continue;
        const si = Math.min(i, strip.frames - 1);
        const frame = strip.layerFrames[si];
        if (frame == null) continue;
        const p = bodyFrame.points[ATTACH[slot]] ?? [0, 0];
        place(slot, strip, si, frame, bx - p[0], by - p[1]);
      }
      // 同一個 z 保持放進去的順序（Python sorted 是穩定排序）。
      frames.push(placed.map((p, k) => ({ ...p, k })).sort((a, b) => a.z - b.z || a.k - b.k));
    }
    if (!complete || frames.length === 0) continue;
    const draws = frames.flat().map((p) => p.draw);
    const left = Math.min(...draws.map((d) => d.dx));
    const top = Math.min(...draws.map((d) => d.dy));
    const right = Math.max(...draws.map((d) => d.dx + d.w));
    const bottom = Math.max(...draws.map((d) => d.dy + d.h));
    out[action] = {
      cellW: right - left,
      cellH: bottom - top,
      anchorX: -left,
      anchorY: -top,
      delays: body.delays,
      frames: frames.map((f) => f.map(({ draw }) => ({ ...draw, dx: draw.dx - left, dy: draw.dy - top }))),
    };
  }
  return out;
}

/** 疊好的動作圖用的所有圖片網址（全部載好才合成）。 */
export function composedUrls(actions: Record<string, ComposedAction>): string[] {
  return [...new Set(Object.values(actions).flatMap((a) => a.frames.flatMap((f) => f.map((d) => d.url))))];
}
