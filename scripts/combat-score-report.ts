/**
 * 戰鬥評分（roadmap #5 第一段）的驗收報告：新舊排名差異表 + 同類流派的排名相關度。
 *
 *   node --import tsx scripts/combat-score-report.ts <輸出.html> [等級=200]
 *
 * 讀 genbu 根目錄的 tthol.sqlite（唯讀）。另外寫一份同名 .json 給後續分析。
 */
import { writeFileSync } from "node:fs";
import { BUILD_CATEGORIES, BUILDS, CATEGORY_DEFAULT_BUILD, candidateSkills, type BuildDef } from "@/lib/combat-score/builds";
import {
  makeContext,
  referenceLoadout,
  referenceTarget,
  slotsFor,
  toGearItem,
  evaluate,
  loadoutPanel,
  type GearItem,
} from "@/lib/combat-score/reference";
import { scoreSlot } from "@/lib/combat-score/score";
import { getEquipment, getMonsterStats, getScoreSkills } from "@/lib/queries/combat-score";
import { getItemRandsByIds } from "@/lib/queries/items";
import { groupRandsByItemId } from "@/lib/scoring/pool";
import { getPresetById } from "@/lib/scoring/presets";
import { scoreItem } from "@/lib/scoring/score";
import type { RankingItem } from "@/lib/ranking-payload";
import type { ItemRand } from "@/lib/types/item";

const out = process.argv[2];
const level = Number(process.argv[3] ?? 200);
if (!out) throw new Error("usage: combat-score-report.ts <out.html> [level]");

const POOLS = [
  { key: "horse", label: "座騎" },
  { key: "wing", label: "背飾" },
  { key: "ornament1", label: "左飾" },
  { key: "ornament2", label: "中飾" },
  { key: "ornament3", label: "右飾" },
] as const;

/** 每一類對照的舊配方（src/lib/scoring/presets.ts）。 */
const OLD_PRESET: Record<string, string> = {
  str: "pure-str",
  "wis-str": "wis-str",
  pow: "pure-pow",
  "wis-pow": "wis-pow",
  crit: "crit-blade",
  agi: "crit-blade",
  ranged: "gauntlet",
  vit: "medic",
};

const TOP = 30;

// ---------------------------------------------------------------------------
// 資料
// ---------------------------------------------------------------------------

const skills = getScoreSkills();
const target = referenceTarget(getMonsterStats(), level);
/**
 * 預設假設打得中目標（閃躲當 0）：命中超過閃躲沒有用，所以預設不給命中分數。
 * 不這樣做的話，沒有被動的參考角色有好幾個流派命中到不了代表怪的門檻，傷害整個是 0，排名沒有意義。
 * 代表怪的閃躲只拿來列「需要多少命中」；介面的目標怪選項選了真的怪才把命中曲線算進去。
 */
const scoringTarget = { ...target, baseDodge: 0 };
/** 被動都不算（使用者 2026-12-05）：經脈練滿會讓重擊封頂、命中遠超門檻，不是一般 Lv200 玩家的樣子。 */
const passive = {};

const rawCache = new Map<string, { items: RankingItem[]; rands: Map<number, ItemRand[]> }>();
function raw(type: string, slots: readonly string[]) {
  const key = `${type}|${slots.join(",")}`;
  let hit = rawCache.get(key);
  if (!hit) {
    const items = getEquipment(type, slots, level);
    hit = { items, rands: groupRandsByItemId(getItemRandsByIds(items.map((i) => i.id))) };
    rawCache.set(key, hit);
  }
  return hit;
}

function candidatesFor(build: BuildDef): Record<string, GearItem[]> {
  const out: Record<string, GearItem[]> = {};
  for (const spec of slotsFor(build.weaponType)) {
    const { items, rands } = raw(spec.type, spec.slots);
    out[spec.key] = items.map((it) => toGearItem(it, rands.get(it.id) ?? [], spec.role));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 計算
// ---------------------------------------------------------------------------

interface BuildResult {
  build: BuildDef;
  skills: string[];
  mainSkill: string | null;
  referenceDamage: number;
  panel: { atk: number; matk: number; hit: number; crit: number; hpMax: number };
  hitNeed: number;
  loadout: Record<string, string>;
  pools: Record<string, { id: number; name: string; level: number; gain: number; skill: string | null }[]>;
}

const results: BuildResult[] = [];
for (const build of BUILDS) {
  const ctx = makeContext(build, level, scoringTarget, skills, passive);
  const candidates = candidatesFor(build);
  const reference = referenceLoadout(ctx, candidates);
  const ref = evaluate(ctx, reference);
  const { panel } = loadoutPanel(ctx, reference);
  // 打代表怪要多少命中：技能是 命中 × func_hit_p1 % ≥ 閃躲（98 %）；普攻曲線在 1.0 倍是 84 %，列閃躲本身。
  const p1 = ctx.skills.find((s) => s.name === ref.skill)?.skill.funcHitP1 || 100;
  const hitNeed = Math.ceil((target.baseDodge * 100) / p1);
  const pools: BuildResult["pools"] = {};
  for (const pool of POOLS) {
    const items = candidates[pool.key] ?? [];
    const { scores } = scoreSlot(ctx, reference, pool.key, items);
    const byId = new Map(items.map((i) => [i.id, i]));
    pools[pool.key] = scores
      .map((s) => ({ ...s, name: byId.get(s.id)!.name, level: byId.get(s.id)!.level }))
      .sort((x, y) => y.gain - x.gain || y.level - x.level);
  }
  results.push({
    build,
    skills: ctx.skills.map((s) => s.name),
    mainSkill: ref.skill,
    referenceDamage: ref.damage,
    panel: { atk: panel.atk, matk: panel.matk, hit: panel.hit, crit: panel.crit, hpMax: panel.hpMax },
    hitNeed,
    loadout: Object.fromEntries(Object.entries(reference).map(([k, v]) => [k, v ? `${v.name}（Lv${v.level}）` : "—"])),
    pools,
  });
  console.error(`${build.label}: ${ref.skill ?? "普攻"} ${Math.round(ref.damage)}`);
}

/** 舊配方在某個裝備池的排名（1 起算）。 */
function oldRanking(presetId: string, poolKey: string): Map<number, number> {
  const spec = slotsFor("STAFF").find((s) => s.key === poolKey)!;
  const { items, rands } = raw(spec.type, spec.slots);
  const weights = getPresetById(presetId)!.weights;
  const scored = items
    .map((it) => ({ id: it.id, level: it.level ?? 0, score: scoreItem(it, rands.get(it.id) ?? [], weights).score }))
    .sort((x, y) => y.score - x.score || y.level - x.level);
  return new Map(scored.map((s, i) => [s.id, i + 1]));
}

/** 兩個排名在「兩邊前 50 名聯集」上的 Spearman 相關係數。 */
function spearman(a: BuildResult["pools"][string], b: BuildResult["pools"][string]): number {
  const rankA = new Map(a.map((x, i) => [x.id, i + 1]));
  const rankB = new Map(b.map((x, i) => [x.id, i + 1]));
  const ids = [...new Set([...a.slice(0, 50), ...b.slice(0, 50)].map((x) => x.id))];
  const n = ids.length;
  if (n < 3) return 1;
  const ra = ids.map((id) => rankA.get(id)!);
  const rb = ids.map((id) => rankB.get(id)!);
  const rerank = (xs: number[]) => {
    const order = xs.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(n);
    order.forEach(([, i], k) => (r[i] = k + 1));
    return r;
  };
  const x = rerank(ra);
  const y = rerank(rb);
  const d2 = x.reduce((s, xi, i) => s + (xi - y[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

// ---------------------------------------------------------------------------
// 輸出
// ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const pct = (g: number) => `${(g * 100).toFixed(2)}%`;

const html: string[] = [];
html.push(`<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>戰鬥評分差異表 Lv${level}</title>
<style>
body{font:14px/1.5 system-ui,"Microsoft JhengHei",sans-serif;margin:24px;color:#222;max-width:1400px}
h1{font-size:22px}h2{font-size:18px;margin-top:36px;border-bottom:2px solid #ccc}h3{font-size:15px;margin:20px 0 6px}
table{border-collapse:collapse;margin:6px 0 14px}td,th{border:1px solid #ddd;padding:2px 8px;text-align:left;vertical-align:top}
th{background:#f4f4f4}.num{text-align:right;font-variant-numeric:tabular-nums}.new{background:#fff6d6}.muted{color:#888}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
</style></head><body>`);
html.push(`<h1>戰鬥評分差異表（參考等級 Lv${level}）</h1>`);
html.push(`<p>代表怪（Lv${level - 9}～${level} 中位數）：防禦 ${target.extraDef}、護勁 ${target.magicDef}、閃躲 ${target.baseDodge}。
分數 = 參考角色該部位穿這件比空著，每下期望傷害的提升，佔整套參考裝備傷害的比例。
預設假設打得中（命中超過閃躲沒有用，所以命中不給分）；「打代表怪需要的命中」一欄列出差多少。
「舊排名」是同一類對照的舊配方在同一裝備池的名次；底色標出新前 ${TOP} 名裡、舊配方不在前 ${TOP} 名的。</p>`);

// 流派總覽
html.push(`<p>參考角色只算配點加裝備，收藏、經脈、成就等被動都不算（使用者決定）。</p>`);
html.push(`<h2>流派總覽</h2><table><tr><th>類型</th><th>流派</th><th>參考配點</th><th>候選主力招</th><th>參考裝備下的主力招</th><th class="num">每下期望傷害</th><th class="num">物攻</th><th class="num">內勁</th><th class="num">命中</th><th class="num">打代表怪需要的命中</th><th class="num">重擊</th><th class="num">體力</th></tr>`);
for (const r of results) {
  const cat = BUILD_CATEGORIES.find((c) => c.id === r.build.category)!.label;
  const alloc = Object.entries(r.build.alloc).filter(([, v]) => v > 1).map(([k, v]) => `${{ str: "外", pow: "內", vit: "根", agi: "身", dex: "技", wis: "玄" }[k]}${v}`).join(" ");
  html.push(`<tr><td>${cat}</td><td>${esc(r.build.label)}</td><td>${alloc}</td><td>${esc(r.skills.join("、") || "普攻")}</td><td>${esc(r.mainSkill ?? "普攻")}</td><td class="num">${Math.round(r.referenceDamage).toLocaleString()}</td>${(["atk", "matk", "hit"] as const).map((k) => `<td class="num">${Math.floor(r.panel[k]).toLocaleString()}</td>`).join("")}<td class="num">${r.hitNeed.toLocaleString()}</td>${(["crit", "hpMax"] as const).map((k) => `<td class="num">${Math.floor(r.panel[k]).toLocaleString()}</td>`).join("")}</tr>`);
}
html.push(`</table>`);

html.push(`<h2>參考裝備</h2><table><tr><th>流派</th>${slotsFor("BOW").concat(slotsFor("BLADE").filter((s) => s.key === "shield")).map((s) => `<th>${s.key}</th>`).join("")}</tr>`);
const slotKeys = [...slotsFor("BOW").map((s) => s.key), "shield"];
for (const r of results) {
  html.push(`<tr><td>${esc(r.build.label)}</td>${slotKeys.map((k) => `<td>${esc(r.loadout[k] ?? "")}</td>`).join("")}</tr>`);
}
html.push(`</table>`);

// 同類相關度
html.push(`<h2>同類流派的排名相關度</h2><p>每個裝備池算一次 Spearman（兩邊前 50 名的聯集），1 = 排名完全一樣。很接近的類型，介面可以只放類型。</p>`);
const corrRows: string[] = [];
for (const cat of BUILD_CATEGORIES) {
  const members = results.filter((r) => r.build.category === cat.id);
  if (members.length < 2) continue;
  const rep = members.find((m) => m.build.id === CATEGORY_DEFAULT_BUILD[cat.id])!;
  for (const m of members) {
    if (m === rep) continue;
    corrRows.push(`<tr><td>${cat.label}</td><td>${esc(rep.build.label)} vs ${esc(m.build.label)}</td>${POOLS.map((p) => `<td class="num">${spearman(rep.pools[p.key], m.pools[p.key]).toFixed(2)}</td>`).join("")}</tr>`);
  }
}
html.push(`<table><tr><th>類型</th><th>比較</th>${POOLS.map((p) => `<th>${p.label}</th>`).join("")}</tr>${corrRows.join("")}</table>`);

// 差異表
const json: Record<string, unknown> = { level, target, builds: results.map((r) => ({ ...r, build: r.build.id })) };
for (const cat of BUILD_CATEGORIES) {
  const rep = results.find((r) => r.build.id === CATEGORY_DEFAULT_BUILD[cat.id])!;
  const presetId = OLD_PRESET[cat.id];
  html.push(`<h2>${cat.label}（代表流派：${esc(rep.build.label)}；舊配方：${esc(getPresetById(presetId)!.label)}）</h2><div class="grid">`);
  for (const pool of POOLS) {
    const oldRank = oldRanking(presetId, pool.key);
    const list = rep.pools[pool.key].slice(0, TOP);
    const kept = list.filter((x) => (oldRank.get(x.id) ?? 9999) <= TOP).length;
    html.push(`<div><h3>${pool.label}　<span class="muted">新舊前 ${TOP} 重疊 ${kept} 件</span></h3><table><tr><th>#</th><th>裝備</th><th class="num">Lv</th><th class="num">提升</th><th class="num">舊排名</th></tr>`);
    list.forEach((x, i) => {
      const o = oldRank.get(x.id) ?? 0;
      html.push(`<tr class="${o > TOP ? "new" : ""}"><td class="num">${i + 1}</td><td>${esc(x.name)}</td><td class="num">${x.level}</td><td class="num">${pct(x.gain)}</td><td class="num">${o || "—"}</td></tr>`);
    });
    html.push(`</table></div>`);
  }
  html.push(`</div>`);
}

// 候選主力招的引擎支援
html.push(`<h2>主力招與傷害類型</h2><table><tr><th>流派</th><th>候選招（func_dmg）</th></tr>`);
for (const b of BUILDS) {
  const c = b.skills ? candidateSkills(b.skills, skills, level) : [];
  html.push(`<tr><td>${esc(b.label)}</td><td>${esc(c.map((x) => `${x.def.name} Lv${x.level}（${x.def.funcDmg}${x.skill.sureHit ? "，必中" : ""}）`).join("、") || "普攻")}</td></tr>`);
}
html.push(`</table></body></html>`);

writeFileSync(out, html.join("\n"), "utf8");
writeFileSync(out.replace(/\.html?$/, "") + ".json", JSON.stringify(json));
console.error(`wrote ${out}`);
