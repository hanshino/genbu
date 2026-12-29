// 用 tthol-core 的 Go 戰鬥公式產生黃金測資（內容見 vectors.go）：npm run combat:vectors
// 需要 ../tthol-core 與 go；用 -overlay 把產生器掛進 core 的 module，不在 core 寫檔。
// 測資記下 core 的 commit，所以 go/combat 有沒 commit 的修改時直接拒絕。
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const core = path.resolve(root, "../tthol-core");
const coreGo = path.join(core, "go");
const outDir = path.resolve(root, "src/lib/combat/__tests__");
const git = (...args) => execFileSync("git", ["-C", core, ...args], { encoding: "utf8" }).trim();

if (git("status", "--porcelain", "--", "go/combat")) {
  throw new Error("tthol-core 的 go/combat 有沒 commit 的修改，先 commit 再產生測資");
}
// 記最後一次動到公式的 commit：core 改別的東西時，測資不會跟著變。
const commit = git("log", "-1", "--format=%H", "--", "go/combat");

const dir = mkdtempSync(path.join(tmpdir(), "genbu-vectors-"));
try {
  const target = path.join(coreGo, "cmd", "genbu-vectors", "main.go");
  const overlay = path.join(dir, "overlay.json");
  writeFileSync(overlay, JSON.stringify({ Replace: { [target]: path.resolve(root, "scripts/combat/vectors.go") } }));
  execFileSync("go", ["run", "-overlay", overlay, target, outDir, commit], { cwd: coreGo, stdio: "inherit" });
  console.log(`wrote vectors.json, mob-vectors.json (tthol-core ${commit.slice(0, 7)})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
