import { it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Server Component 從 "use client" 模組 import 常數時，拿到的是 client reference 代理函式，
// 不是真的值：拿去計算或切片會默默變成 NaN 或 0。所以 "use client" 模組只能匯出
// hook、元件與型別，共用常數放在一般模組（例如 src/lib/constants/）。

const SRC = join(process.cwd(), "src");

function hasUseClientDirective(content: string): boolean {
  const first = content.split("\n").find((l) => l.trim() !== "" && !/^\s*\/[/*]/.test(l));
  return /^\s*["']use client["'];?/.test(first ?? "");
}

function findValueExports(content: string): string[] {
  const out: string[] = [];
  // export const／let／var，右邊不是函式就算違規。
  for (const [, kind, name, rhs] of content.matchAll(
    /^export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(.*)$/gm,
  )) {
    const isFn =
      /^\s*(async\s+)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*[^=]+?)?=>/.test(rhs) ||
      /^\s*(async\s+)?function\b/.test(rhs);
    if (!isFn) out.push(`${kind} ${name}`);
  }
  // export { X } from "..."：轉出的值一樣會變成代理；型別編譯後就消失，不算。
  for (const [, type, names] of content.matchAll(
    /^export\s+(type\s+)?\{([^}]+)\}\s+from\s+["'][^"']+["']/gm,
  )) {
    if (type) continue;
    const values = names
      .split(",")
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith("type "));
    out.push(...values.map((n) => `re-export ${n}`));
  }
  return out;
}

it('"use client" 檔案只匯出 hook、元件與型別', () => {
  const clientFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts") && !f.includes("__tests__"))
    .map((file) => ({ file, content: readFileSync(join(SRC, file), "utf8") }))
    .filter(({ content }) => hasUseClientDirective(content));
  expect(clientFiles.length).toBeGreaterThan(0);
  const violations = clientFiles.flatMap(({ file, content }) =>
    findValueExports(content).map((v) => `${file}: ${v}`),
  );
  expect(violations).toEqual([]);
});

it("規則本身抓得到常數與轉出的值，放過函式與型別", () => {
  const sample = [
    "export const SIZE = 3;",
    "export const useThing = () => 1;",
    'export { A, type B } from "./x";',
    'export type { C } from "./y";',
  ].join("\n");
  expect(findValueExports(sample)).toEqual(["const SIZE", "re-export A"]);
});
