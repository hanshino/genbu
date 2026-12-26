import data from "@/data/official-box-odds.json";

// 官方公告的禮盒機率（scripts/sync-official-box-odds.mjs 產生）：只收客戶端沒有內容表的隨機禮盒，每盒開一次抽一列。

export interface AnnouncedEntry {
  seq: number;
  itemId: number;
  qty: number;
  prob: number;
}

export interface AnnouncedBox {
  boxItemId: number;
  /** 公告日期 YYYY-MM-DD */
  date: string;
  entries: AnnouncedEntry[];
}

const byBox = new Map<number, AnnouncedBox>();
const byItem = new Map<number, Array<AnnouncedEntry & { boxItemId: number }>>();

for (const [id, box] of Object.entries(data.boxes)) {
  const boxItemId = Number(id);
  const entries = box.rows.map(([itemId, qty, weight], seq) => ({ seq, itemId, qty, prob: weight / 10000 }));
  byBox.set(boxItemId, { boxItemId, date: box.date, entries });
  for (const e of entries) {
    const list = byItem.get(e.itemId);
    if (list) list.push({ ...e, boxItemId });
    else byItem.set(e.itemId, [{ ...e, boxItemId }]);
  }
}

export const announcedBoxIds: number[] = [...byBox.keys()];

export function getAnnouncedBox(boxItemId: number): AnnouncedBox | null {
  return byBox.get(boxItemId) ?? null;
}

export function announcedBoxesContaining(itemId: number): Array<AnnouncedEntry & { boxItemId: number }> {
  return byItem.get(itemId) ?? [];
}
