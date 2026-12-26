// 從 tthol-emulator 的 shop-boxes.json（官方公告的「物品 數量 機率」表）產出
// src/data/official-box-odds.json：只留客戶端沒有內容表的隨機禮盒。
//
// 使用： npm run sync:boxes            （預設讀 ../tthol-emulator）
//        npm run sync:boxes -- <shop-boxes.json 路徑>
//
// 不帶進來的：`added`（emulator 自訂的獎項，官方沒有）和 guessed-boxes.json（猜測表）。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.resolve(
  process.argv[2] ??
    path.join(ROOT, "..", "tthol-emulator", "go", "internal", "official", "shop-boxes.json"),
);
const OUT = path.join(ROOT, "src", "data", "official-box-odds.json");
const TOTAL = 10000;

const db = new Database(path.join(ROOT, "tthol.sqlite"), { readonly: true });
const boxInfo = db.prepare("SELECT has_data AS hasData FROM v_item_mystery WHERE box_item_id = ?");
const itemExists = db.prepare("SELECT 1 FROM items WHERE id = ?");
// 公告的符令用英雄舊名（李大嘴符令），道具已改成新名（食魔星符令）：
// 英雄代碼的名字 → 使用後給該英雄符令的道具。
const tokenItems = db.prepare(
  `SELECT DISTINCT i.id FROM hero_codes hc
   JOIN item_box_rewards r ON r.reward_type = 'hero_token' AND r.ref_id = hc.id AND r.is_gm = 0
   JOIN items i ON i.id = r.box_item_id
   WHERE hc.name = ? AND i.name LIKE '%符令'`,
);

const errors = [];
const lines = [];
const { boxes } = JSON.parse(fs.readFileSync(SOURCE, "utf8"));
for (const [id, box] of Object.entries(boxes).sort((a, b) => a[0] - b[0])) {
  const label = `${id} ${box.name}`;
  const info = boxInfo.get(Number(id));
  if (!info) {
    errors.push(`${label}：DB 裡沒有這個隨機禮盒`);
    continue;
  }
  if (info.hasData) continue;

  const rows = [...box.rows];
  for (const [name, qty, weight] of box.dropped ?? []) {
    const found = name.endsWith("符令") ? tokenItems.all(name.slice(0, -2)) : [];
    if (found.length === 1) rows.push([found[0].id, qty, weight]);
    else errors.push(`${label}：獎品「${name}」對不到道具`);
  }
  for (const [itemId] of rows)
    if (!itemExists.get(itemId)) errors.push(`${label}：道具 #${itemId} 不在 DB`);
  const sum = rows.reduce((n, r) => n + r[2], 0);
  // 公告自己的四捨五入會差 1
  if (Math.abs(sum - TOTAL) > 1) errors.push(`${label}：機率合計 ${sum / 100}%`);

  lines.push(`    "${id}": ${JSON.stringify({ name: box.name, newsId: box.news_id, date: box.date, rows })}`);
}

if (errors.length > 0) {
  console.error(`沒有寫入，先處理這些：\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}
const source =
  "官方公告的物品／數量／機率表，由 scripts/sync-official-box-odds.mjs 產生，不要手改。rows = [道具 id, 數量, 機率% × 100]，每盒抽一列。";
fs.writeFileSync(
  OUT,
  `{\n  "_source": ${JSON.stringify(source)},\n  "boxes": {\n${lines.join(",\n")}\n  }\n}\n`,
);
console.log(`${path.relative(ROOT, OUT)}：${lines.length} 種禮盒`);
