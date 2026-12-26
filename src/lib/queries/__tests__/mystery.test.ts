import { describe, expect, it } from "vitest";
import { getMysteryBoxInfo, getMysteryContents, getMysterySources } from "../mystery";
import { formatDrop, formatProb } from "@/components/items/mystery-sections";
import type { MysteryBoxContents } from "@/lib/types/mystery";
import { getDb } from "@/lib/db";
import { announcedBoxIds, getAnnouncedBox } from "@/lib/official-box-odds";

const byName = (c: MysteryBoxContents, name: string) => c.entries.find((e) => e.itemName === name);

describe("隨機寶箱內容", () => {
  it("31014 雲夢湖底寶箱（表 901）：10 項、每次 1 樣，依機率排序", () => {
    const c = getMysteryContents(31014)!;
    expect(c.info.mysteryId).toBe(901);
    expect(c.entries).toHaveLength(10);
    expect(formatDrop(c.info)).toBe("每次開出 1 樣");
    expect(byName(c, "大活絡藥")).toMatchObject({ qty: 20, prob: 0.21 });
    expect(byName(c, "不起眼的蛋")?.prob).toBeCloseTo(0.03);
    const probs = c.entries.map((e) => e.prob);
    expect(probs).toEqual([...probs].sort((a, b) => b - a));
  });

  it("24983 隨機青冥劍鞘：一品 50%、二品 46.9%、三品 3%、極品 0.1%", () => {
    const c = getMysteryContents(24983)!;
    const shown = Object.fromEntries(c.entries.map((e) => [e.itemName, formatProb(e.prob)]));
    expect(shown).toEqual({
      一品青冥劍鞘: "50%",
      二品青冥劍鞘: "46.9%",
      三品青冥劍鞘: "3%",
      極品青冥劍鞘: "0.1%",
    });
  });

  it("32403 北斗七星靈盤：大型寶箱的內容一項不漏", () => {
    const c = getMysteryContents(32403)!;
    // 項數隨資料更新變動，不寫死：對 mystery_box_items 獨立計數
    const { n } = getDb()
      .prepare(`SELECT COUNT(*) AS n FROM mystery_box_items WHERE mystery_id = ?`)
      .get(c.info.mysteryId) as { n: number };
    expect(n).toBeGreaterThan(100);
    expect(c.entries).toHaveLength(n);
  });

  it("24066 好運刮刮樂：每次開出 2–4 樣", () => {
    const info = getMysteryBoxInfo(24066)!;
    expect([info.minDrop, info.maxDrop]).toEqual([2, 4]);
    expect(formatDrop(info)).toBe("每次開出 2–4 樣");
  });

  it("24979 轉運金幣彩卷：24980 出現多次、數量各不相同，以 seq 區分不合併", () => {
    const rows = getMysteryContents(24979)!.entries.filter((e) => e.refId === 24980);
    expect(rows.length).toBeGreaterThan(1);
    expect(new Set(rows.map((r) => r.qty)).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(rows.length);
  });

  it("24059 紅包：巢狀展開會終止，且不重複展開祖先寶箱表", () => {
    const walk = (c: MysteryBoxContents, seen: number[]): number => {
      expect(seen).not.toContain(c.info.mysteryId);
      const path = [...seen, c.info.mysteryId as number];
      return 1 + c.entries.reduce((n, e) => n + (e.contents ? walk(e.contents, path) : 0), 0);
    };
    const c = getMysteryContents(24059)!;
    expect(walk(c, [])).toBeLessThanOrEqual(3);
    expect(c.entries[0].contents).not.toBeNull(); // 24059 → 27157 紅包 → 表 4
  });

  it("32862：客戶端沒有表、官方也沒公告，沒有內容", () => {
    const c = getMysteryContents(32862)!;
    expect(c.info.hasData).toBe(false);
    expect(c.info.announcedOn).toBeNull();
    expect(c.entries).toEqual([]);
  });

  it("不是隨機寶箱的道具回傳 null", () => {
    expect(getMysteryContents(24004)).toBeNull();
  });

  it("極小機率保留足夠小數位", () => {
    expect(formatProb(0.0001)).toBe("0.01%");
    expect(formatProb(0.00001)).toBe("0.001%");
    expect(formatProb(0.08805)).toBe("8.81%");
  });
});

describe("可從這些寶箱開出", () => {
  it("大活絡藥 24004：31014 會開出 ×20、21%，依機率排序", () => {
    const rows = getMysterySources(24004);
    expect(rows).toContainEqual(expect.objectContaining({ boxItemId: 31014, qty: 20, prob: 0.21 }));
    const probs = rows.map((r) => r.prob);
    expect(probs).toEqual([...probs].sort((a, b) => b - a));
  });

  it("24980：24979 的每個 seq 都回傳，不只一筆", () => {
    const rows = getMysterySources(24980).filter((r) => r.boxItemId === 24979);
    expect(rows.length).toBe(11);
  });

  it("一張表被多個寶箱道具共用時，每個寶箱都列出", () => {
    const rows = getMysterySources(24004);
    const byTable = new Map<number, Set<number>>();
    for (const r of rows) byTable.set(r.mysteryId, (byTable.get(r.mysteryId) ?? new Set()).add(r.boxItemId));
    expect([...byTable.values()].some((s) => s.size > 1)).toBe(true);
  });
});

describe("官方公告的禮盒機率", () => {
  it("34401 新年鈴禧禮盒：27 項、每次 1 樣，照公告的機率", () => {
    const c = getMysteryContents(34401)!;
    expect(c.info).toMatchObject({ hasData: true, announcedOn: "2026-12-23", entries: 27 });
    expect(formatDrop(c.info)).toBe("每次開出 1 樣");
    expect(c.entries).toHaveLength(27);
    expect(c.entries.find((e) => e.refId === 28986)).toMatchObject({ qty: 15, prob: 0.105 });
    const probs = c.entries.map((e) => e.prob);
    expect(probs).toEqual([...probs].sort((a, b) => b - a));
  });

  it("每一盒：道具都在 DB、機率合計 100%（公告四捨五入差 0.01%）", () => {
    expect(announcedBoxIds.length).toBeGreaterThan(90);
    for (const id of announcedBoxIds) {
      const c = getMysteryContents(id, 1)!;
      expect(c.entries.length, `${id}`).toBeGreaterThan(0);
      expect(c.entries.filter((e) => e.itemName == null), `${id}`).toEqual([]);
      const sum = c.entries.reduce((n, e) => n + e.prob, 0);
      expect(Math.abs(sum - 1), `${id}`).toBeLessThan(0.00011);
    }
  });

  it("客戶端已經有表的盒子不收（有的話重跑 npm run sync:boxes）", () => {
    const { ids } = getDb()
      .prepare(`SELECT json_group_array(box_item_id) AS ids FROM v_item_mystery WHERE has_data = 1`)
      .get() as { ids: string };
    const client = new Set(JSON.parse(ids) as number[]);
    expect(announcedBoxIds.filter((id) => client.has(id))).toEqual([]);
  });

  it("公告用英雄舊名的符令對到現在的道具（李大嘴符令 → 食魔星符令）", () => {
    expect(byName(getMysteryContents(33998)!, "食魔星符令")).toMatchObject({ refId: 33004, qty: 5, prob: 0.015 });
  });

  it("反查和正查一致：公告裡的每一項都查得到來源", () => {
    for (const id of announcedBoxIds.slice(-5)) {
      for (const e of getAnnouncedBox(id)!.entries) {
        expect(getMysterySources(e.itemId)).toContainEqual(
          expect.objectContaining({ boxItemId: id, seq: e.seq, qty: e.qty, prob: e.prob }),
        );
      }
    }
  });
});
