// 從 tthol-emulator 的 shop-boxes.json（官方公告的「物品 數量 機率」表）產出
// src/data/official-box-odds.json：只留客戶端沒有內容表的隨機禮盒。
//
// 使用： npm run sync:boxes            （預設讀 ../tthol-emulator）
//        npm run sync:boxes -- <shop-boxes.json 路徑>
//
// 同時產出 src/data/shop-sale.json：商城現在賣的隨機禮盒與價格，取自客戶端的商城清單
// （shopcity.ini，每次改版會換；讀 ../tthol-core/go/gamedata/shopcity.json）。
//
// 還有 src/data/box-years.json：禮盒推出的年份，取自官方公告第一次提到它的日期
// （emulator 的 go/tools/shop/box-years.json）。查不到的不列，不用編號猜。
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
const SHOP = path.resolve(ROOT, "..", "tthol-core", "go", "gamedata", "shopcity.json");
const SHOP_OUT = path.join(ROOT, "src", "data", "shop-sale.json");
const YEARS = path.resolve(ROOT, "..", "tthol-emulator", "go", "tools", "shop", "box-years.json");
const YEARS_OUT = path.join(ROOT, "src", "data", "box-years.json");
/** 舊禮盒的機率表是 2023 年以後才補公告的：只有機率表日期時，跟編號最近的禮盒差超過這麼多天就不採用。 */
const TRUST_DAYS = 400;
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

const shop = JSON.parse(fs.readFileSync(SHOP, "utf8"));
const col = (name) => {
  const i = shop.columns.indexOf(name);
  if (i < 0) throw new Error(`shopcity.json 沒有 ${name} 欄`);
  return i;
};
const [ITEM, NUM, GP] = ["ITEM_ID", "ITEM_NUM", "BUY_GP"].map(col);
// 同一盒有單買和多入特價時，顯示單買（數量最少）的價格。
const sale = new Map();
for (const row of shop.rows) {
  // 遊戲會略過這三欄不是正數的列
  if (!(row[ITEM] > 0 && row[NUM] > 0 && row[GP] > 0) || !boxInfo.get(row[ITEM])) continue;
  const cur = sale.get(row[ITEM]);
  if (!cur || row[NUM] < cur.num) sale.set(row[ITEM], { num: row[NUM], gp: row[GP] });
}
if (sale.size === 0) errors.push("商城清單裡沒有任何隨機禮盒");
for (const [id, { num }] of sale) if (num !== 1) errors.push(`商城的 #${id} 只有 ${num} 入，沒有單買價`);

const mentions = new Map(Object.entries(JSON.parse(fs.readFileSync(YEARS, "utf8")).dates).map(([id, d]) => [Number(id), d]));
const releases = new Map(mentions);
for (const [key, box] of Object.entries(boxes)) {
  const id = Number(key);
  if (!box.date) continue;
  const seen = mentions.get(id);
  if (seen) {
    if (box.date < seen) releases.set(id, box.date);
    continue;
  }
  const near = [...mentions.keys()].reduce((a, b) => (Math.abs(b - id) < Math.abs(a - id) ? b : a));
  const days = Math.abs(Date.parse(box.date) - Date.parse(mentions.get(near))) / 86_400_000;
  if (days <= TRUST_DAYS) releases.set(id, box.date);
}
for (const id of releases.keys()) if (!boxInfo.get(id)) errors.push(`box-years.json 的 #${id}：DB 裡沒有這個隨機禮盒`);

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

const saleLines = [...sale].sort((a, b) => a[0] - b[0]).map(([id, { gp }]) => `    "${id}": ${gp}`);
const saleSource =
  "商城現在賣的隨機禮盒，由 scripts/sync-official-box-odds.mjs 從客戶端的 shopcity.ini 產生，不要手改。code = 清單版本；boxes = 道具 id → 單買價（購物金）。";
fs.writeFileSync(
  SHOP_OUT,
  `{\n  "_source": ${JSON.stringify(saleSource)},\n  "code": ${JSON.stringify(shop.control.code)},\n  "boxes": {\n${saleLines.join(",\n")}\n  }\n}\n`,
);
console.log(`${path.relative(ROOT, SHOP_OUT)}：販售中 ${sale.size} 種（清單 ${shop.control.code}）`);

const yearLines = [...releases].sort((a, b) => a[0] - b[0]).map(([id, date]) => `    "${id}": ${date.slice(0, 4)}`);
const yearSource =
  "禮盒推出的年份，由 scripts/sync-official-box-odds.mjs 從官方公告第一次提到它的日期產生，不要手改。查不到的不列。";
fs.writeFileSync(YEARS_OUT, `{\n  "_source": ${JSON.stringify(yearSource)},\n  "years": {\n${yearLines.join(",\n")}\n  }\n}\n`);
console.log(`${path.relative(ROOT, YEARS_OUT)}：${releases.size} 種有年份`);
