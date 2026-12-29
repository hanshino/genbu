// /daily 的場景圖：從遊戲地圖裁出角色站在原地的畫面，存成 public/events/{name}.webp。
//
// 使用： node scripts/event-scenes/build.mjs [名稱…]（不給就全部重做）
// 需要 uv、../tthol_data 與解開的遊戲檔（取角色正面圖，見 front.py）。
//
// scenes.json 每筆：
//   name   輸出檔名；副本用 missions.id，活動用 EventKey，t- 開頭是週表縮圖
//   stage  [地圖種類, 地圖編號]
//   npc    主角的 npc.id，位置預設取 map_placements
//   at     地圖上沒擺這個角色、或要指定某一個站位時的座標
//   size   輸出寬高，預設 720x450
//   x      主角的水平位置，預設 0.5
//   crop   裁切高度（地圖像素），預設依角色高度決定

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import sharp from "sharp";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const OUT = path.join(ROOT, "public", "events");

const only = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(path.join(HERE, "scenes.json"), "utf8")).filter(
  (s) => only.length === 0 || only.includes(s.name),
);
const db = new Database(path.join(ROOT, "tthol.sqlite"), { readonly: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "event-scenes-"));

const pic = db.prepare("SELECT pic FROM npc WHERE id = ?").pluck();
const pics = [...new Set(scenes.map((s) => s.npc))].map((id) => `${id} ${pic.get(id)}`);
fs.writeFileSync(path.join(tmp, "pics.txt"), pics.join("\n"));
execFileSync(
  "uv",
  [
    "run",
    "--with",
    "pillow",
    "python",
    path.join(HERE, "front.py"),
    path.join(tmp, "pics.txt"),
    tmp,
  ],
  { stdio: ["ignore", "inherit", "inherit"] },
);

const mapImage = db.prepare("SELECT * FROM map_images WHERE stage_kind = ? AND stage_id = ?");
const placement = db.prepare(
  "SELECT raw_x AS x, raw_y AS y FROM map_placements WHERE stage_kind = ? AND stage_id = ? AND npc_id = ? ORDER BY id LIMIT 1",
);
const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)));

fs.mkdirSync(OUT, { recursive: true });
let cached = { url: "", data: null };
for (const s of scenes.toSorted((a, b) => String(a.stage).localeCompare(String(b.stage)))) {
  const map = mapImage.get(...s.stage);
  const at = s.at ? { x: s.at[0], y: s.at[1] } : placement.get(...s.stage, s.npc);
  if (!map || !at) throw new Error(`${s.name}：找不到地圖或角色站位`);
  if (cached.url !== map.url) {
    const res = await fetch(map.url);
    if (!res.ok) throw new Error(`${s.name}：地圖下載失敗 ${res.status}`);
    cached = { url: map.url, data: Buffer.from(await res.arrayBuffer()) };
  }
  const sprite = path.join(tmp, `${s.npc}.png`);
  const body = await sharp(sprite).metadata();
  const [width, height] = s.size ?? [720, 450];
  const ch = s.crop ?? clamp(body.height * 2, 260, 450);
  const cw = Math.round((ch * width) / height);
  // 腳底落在畫面八成高的位置
  const left = clamp(at.x - cw * (s.x ?? 0.5), 0, map.img_width - cw);
  const top = clamp(at.y - ch * 0.8, 0, map.img_height - ch);
  const ground = await sharp(cached.data, { limitInputPixels: false })
    .extract({ left, top, width: cw, height: ch })
    .png()
    .toBuffer();
  const scene = await sharp(ground)
    .composite([
      {
        input: sprite,
        left: Math.max(0, Math.round(at.x - left - body.width / 2)),
        top: Math.max(0, Math.round(at.y - top - body.height)),
      },
    ])
    .png()
    .toBuffer();
  const info = await sharp(scene)
    .resize(width, height)
    .webp({ quality: 80 })
    .toFile(path.join(OUT, `${s.name}.webp`));
  console.log(`${s.name}.webp  ${(info.size / 1024).toFixed(1)} KB`);
}
fs.rmSync(tmp, { recursive: true });
