import { describe, expect, it } from "vitest";
import { getMysteryBoxInfo, getMysteryContents, getMysterySources, getSaleSourceMap } from "../mystery";
import { formatDrop } from "@/components/items/mystery-sections";
import { formatProb } from "@/lib/format-prob";
import { getJackpots, jackpotNames } from "@/lib/mystery-jackpot";
import { getSalePrice, onSaleBoxIds } from "@/lib/shop-sale";
import type { MysteryBoxContents } from "@/lib/types/mystery";
import { getDb } from "@/lib/db";
import { announcedBoxIds, getAnnouncedBox } from "@/lib/official-box-odds";

const isDescending = (rows: { prob: number }[]) =>
  rows.every((r, i) => i === 0 || rows[i - 1].prob >= r.prob);

describe("隨機寶箱內容", () => {
  it("客戶端有表的寶箱：全部列出，依機率排序（31014 雲夢湖底寶箱）", () => {
    const c = getMysteryContents(31014)!;
    const { n } = getDb().prepare(`SELECT COUNT(*) AS n FROM mystery_box_items WHERE mystery_id = 901`).get() as {
      n: number;
    };
    expect(c.info.mysteryId).toBe(901);
    expect(c.entries).toHaveLength(n);
    expect(c.entries.find((e) => e.itemName === "大活絡藥")).toMatchObject({ qty: 20, prob: 0.21 });
    expect(isDescending(c.entries)).toBe(true);
    expect(formatDrop(c.info)).toBe("每次開出 1 樣");
    expect(formatProb(0.00001)).toBe("0.001%"); // 極小機率保留足夠小數位
    expect(formatProb(0.08805)).toBe("8.81%");
    expect(formatDrop(getMysteryBoxInfo(24066)!)).toBe("每次開出 2–4 樣"); // 好運刮刮樂
  });

  it("同一道具不同數量各列一項（24979 轉運金幣彩卷），反查也是", () => {
    const rows = getMysteryContents(24979)!.entries.filter((e) => e.refId === 24980);
    expect(rows.length).toBeGreaterThan(1);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(rows.length);
    expect(getMysterySources(24980).filter((r) => r.boxItemId === 24979)).toHaveLength(rows.length);
  });

  it("寶箱開出寶箱時往下展開，不重複展開祖先（24059 紅包）", () => {
    const walk = (c: MysteryBoxContents, seen: number[]): void => {
      expect(seen).not.toContain(c.info.mysteryId);
      const path = [...seen, c.info.mysteryId as number];
      for (const e of c.entries) if (e.contents) walk(e.contents, path);
    };
    const c = getMysteryContents(24059)!;
    expect(c.entries[0].contents).not.toBeNull();
    walk(c, []);
  });

  it("客戶端沒有表、官方也沒公告時內容是空的；不是隨機寶箱回 null", () => {
    const c = getMysteryContents(32862)!;
    expect(c.info).toMatchObject({ hasData: false, announcedOn: null });
    expect(c.entries).toEqual([]);
    expect(getMysteryContents(24004)).toBeNull();
  });

  it("反查依機率排序，共用同一張表的寶箱每個都列", () => {
    const rows = getMysterySources(24004); // 大活絡藥
    expect(rows).toContainEqual(expect.objectContaining({ boxItemId: 31014, qty: 20, prob: 0.21 }));
    expect(isDescending(rows)).toBe(true);
    const boxes = new Set(rows.map((r) => r.boxItemId));
    expect(boxes.size).toBeGreaterThan(new Set(rows.map((r) => r.mysteryId)).size);
  });
});

describe("官方公告的禮盒機率", () => {
  it("每一盒：道具都在 DB、機率合計 100%（公告四捨五入差 0.01%）、依機率排序", () => {
    expect(announcedBoxIds.length).toBeGreaterThan(0);
    for (const id of announcedBoxIds) {
      const c = getMysteryContents(id, 1)!;
      expect(c.info, `${id}`).toMatchObject({ hasData: true, entries: c.entries.length });
      expect(c.info.announcedOn, `${id}`).toBeTruthy();
      expect(c.entries.filter((e) => e.itemName == null), `${id}`).toEqual([]);
      expect(Math.abs(c.entries.reduce((n, e) => n + e.prob, 0) - 1), `${id}`).toBeLessThan(0.00011);
      expect(isDescending(c.entries), `${id}`).toBe(true);
    }
  });

  it("客戶端已經有表的盒子不收（有的話重跑 npm run sync:boxes）", () => {
    const rows = getDb().prepare(`SELECT box_item_id AS id FROM v_item_mystery WHERE has_data = 1`).all();
    const client = new Set((rows as { id: number }[]).map((r) => r.id));
    expect(announcedBoxIds.filter((id) => client.has(id))).toEqual([]);
  });

  it("公告用英雄舊名的符令對到現在的道具（李大嘴符令 → 食魔星符令），反查也找得到", () => {
    expect(getMysteryContents(33998)!.entries).toContainEqual(
      expect.objectContaining({ refId: 33004, itemName: "食魔星符令" }),
    );
    const { itemId, ...entry } = getAnnouncedBox(33998)!.entries[0];
    expect(getMysterySources(itemId)).toContainEqual(expect.objectContaining({ boxItemId: 33998, prob: entry.prob }));
  });

});

describe("商城販售中", () => {
  it("清單上的每一盒都有價格和內容；沒在賣的沒有價格", () => {
    expect(onSaleBoxIds.length).toBeGreaterThan(0);
    for (const id of onSaleBoxIds) {
      expect(getSalePrice(id), `${id}`).toBeGreaterThan(0);
      expect(getMysteryBoxInfo(id)?.hasData, `${id}（沒有內容的話更新 emulator 的公告機率再跑 npm run sync:boxes）`).toBe(true);
    }
    expect(getSalePrice(28912)).toBeNull(); // 聖誕絢爛禮盒（2011）
  });

  it("getSaleSourceMap 跟反查一致：同一盒的機率加總，取最高的那盒", () => {
    const map = getSaleSourceMap();
    expect(map.size).toBeGreaterThan(0);
    for (const [itemId, s] of map) {
      const byBox = new Map<number, number>();
      for (const r of getMysterySources(itemId)) {
        if (r.saleGp != null && r.prob > 0) byBox.set(r.boxItemId, (byBox.get(r.boxItemId) ?? 0) + r.prob);
      }
      expect(s.boxCount, `${itemId}`).toBe(byBox.size);
      expect(s.prob, `${itemId}`).toBeCloseTo(Math.max(...byBox.values()), 10);
      expect(byBox.get(s.boxItemId), `${itemId}`).toBeCloseTo(s.prob, 10);
    }
  });
});

describe("禮盒大獎", () => {
  it("機率最低的，同機率並列；0% 的不算；都一樣或沒有內容時沒有大獎", () => {
    const [a, b] = getMysteryContents(31014)!.entries;
    const low = { ...a, prob: 0.1 };
    const tied = { ...b, prob: 0.1 };
    const high = { ...b, prob: 0.8 };
    expect(getJackpots([{ ...a, prob: 0 }, low, tied, high])).toEqual([low, tied]);
    expect(jackpotNames([low, tied])).toBe(`${a.itemName}、${b.itemName}`);
    expect(getJackpots([low, tied])).toEqual([]);
    expect(getJackpots([])).toEqual([]);
    // 並列太多時只寫第一個和種數（副門技能寶袋）
    const many = getJackpots(getMysteryContents(31315, 1)!.entries);
    expect(jackpotNames(many)).toBe(`${many[0].itemName}等 ${many.length} 種`);
  });

});
