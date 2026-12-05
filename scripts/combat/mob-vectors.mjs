// 用 tthol-emulator 的 Go 實作產生怪打玩家的黃金測資（見 mob_vectors.go）。
// 需要 ../tthol-emulator 與 go；用 -overlay 把產生器掛進 emulator 的 module，不在 emulator 寫檔。
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const emuGo = path.resolve(root, "../tthol-emulator/go");
const gen = path.resolve(root, "scripts/combat/mob_vectors.go");
const out = path.resolve(root, "src/lib/combat/__tests__/mob-vectors.json");

const dir = mkdtempSync(path.join(tmpdir(), "genbu-mobvec-"));
try {
  const target = path.join(emuGo, "cmd", "genbu-mob-vectors", "main.go");
  const overlay = path.join(dir, "overlay.json");
  writeFileSync(overlay, JSON.stringify({ Replace: { [target]: gen } }));
  const json = execFileSync("go", ["run", "-overlay", overlay, target], { cwd: emuGo, encoding: "utf8", maxBuffer: 64 << 20 });
  writeFileSync(out, json);
  console.log(`wrote ${path.relative(root, out)}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
