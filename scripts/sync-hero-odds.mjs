// 從官方公告「2023/03/16 英雄培養詳細機率公告」與客戶端的培養清單（HERODEVELOPLIST_C.INI，每一級的花費）
// 產出 src/data/hero-odds.json。
//
// 使用： npm run sync:heroes            （清單預設讀 ../tthol_data/assets）
//        npm run sync:heroes -- <HERODEVELOPLIST_C.INI 路徑>
//
// 公告寫的是英雄現在的名字，等於 hero.name「稱號。名字」的後半段；不是英雄的一般卡片不收。
// 公告之後才出的英雄不在表裡，頁面寫「沒有公布」，不推估。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const NEWS_URL = "https://tthol.uj.com.tw/News_content.aspx?news_id=0002328&news_kind=0000000001";
const NEWS_DATE = "2023-03-16";
const TOTAL = 10000;
/** 公告的門派順序；曼陀羅和麒麟共用一張。 */
const CLANS = [
  ["CLASS_BAD"],
  ["CLASS_FLOWER"],
  ["CLASS_SKY"],
  ["CLASS_FOX"],
  ["CLASS_MONTO", "CLASS_MONTO_KYLIN"],
  ["CLASS_FOX_SNOW"],
];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIST = path.resolve(
  process.argv[2] ?? path.join(ROOT, "..", "tthol_data", "assets", "HERODEVELOPLIST_C.INI"),
);
const OUT = path.join(ROOT, "src", "data", "hero-odds.json");

const db = new Database(path.join(ROOT, "tthol.sqlite"), { readonly: true });
const heroes = new Map(db.prepare("SELECT id, name FROM hero").all().map((h) => [h.name.split("。").at(-1), h.id]));

const tiers = new TextDecoder("big5")
  .decode(fs.readFileSync(LIST))
  .split("[LIST]")
  .slice(1)
  .map((block) => {
    const get = (key) => block.match(new RegExp(`^${key}\\s*=\\s*(.*?)\\s*(//.*)?$`, "m"))?.[1];
    return { name: get("Name"), clan: get("Clan"), price: Number(get("Price")) };
  });

const response = await fetch(NEWS_URL);
if (!response.ok) throw new Error(`公告抓不到：HTTP ${response.status}`);
const lines = (await response.text())
  .replace(/<\/(td|th)>/gi, "\t")
  .replace(/<\/(tr|p|div)>|<br[^>]*>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ")
  .split("\n")
  .map((s) => s.trim())
  .filter(Boolean);

// 每張表：表頭最後一行是「物品 數量 機率」，再往前一行是培養對象的名字。
const tables = [];
let head = [];
let table = null;
for (const line of lines) {
  const m = line.match(/^(\S+)\s+\d+\s+([\d.]+)\s*[％%]/);
  if (!m) {
    if (table) head = [];
    table = null;
    head.push(line);
    continue;
  }
  if (!table) {
    table = { head: head.filter((h) => !["物品", "數量", "機率"].includes(h)).at(-1), rows: [] };
    tables.push(table);
  }
  table.rows.push([m[1], Math.round(Number(m[2]) * 100)]);
}

const errors = [];
if (tables.length !== CLANS.length * 5) errors.push(`公告有 ${tables.length} 張表，應該是 ${CLANS.length * 5} 張`);
const out = {};
tables.forEach(({ head: title, rows }, i) => {
  const clans = CLANS[Math.floor(i / 5)];
  const own = tiers.filter((t) => t.clan === clans[0]);
  const tier = own[i % 5];
  if (!title.endsWith(tier.name)) errors.push(`第 ${i + 1} 張表是「${title}」，清單是「${tier.name}」`);
  const sum = rows.reduce((n, r) => n + r[1], 0);
  if (sum !== TOTAL) errors.push(`${title}：機率合計 ${sum / 100}%`);
  for (const [name, weight] of rows) {
    const id = heroes.get(name);
    if (id !== undefined) (out[id] ??= []).push([i % 5, Math.floor(i / 5), weight]);
  }
});
for (let i = 0; i < CLANS.length; i++) {
  for (const clan of CLANS[i]) {
    const prices = tiers.filter((t) => t.clan === clan).map((t) => t.price);
    const base = tiers.filter((t) => t.clan === CLANS[0][0]).map((t) => t.price);
    if (String(prices) !== String(base)) errors.push(`${clan} 的花費和其他門派不同`);
  }
}
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

const prices = tiers.filter((t) => t.clan === CLANS[0][0]).map((t) => t.price);
const body = Object.entries(out).map(([id, rows]) => `    "${id}": ${JSON.stringify(rows)}`);
fs.writeFileSync(
  OUT,
  `{
  "source": ${JSON.stringify({ url: NEWS_URL, date: NEWS_DATE })},
  "prices": ${JSON.stringify(prices)},
  "clans": ${JSON.stringify(CLANS)},
  "heroes": {
${body.join(",\n")}
  }
}
`,
);
console.log(`${body.length} 位英雄 → ${path.relative(ROOT, OUT)}`);
