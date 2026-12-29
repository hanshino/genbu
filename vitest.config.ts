import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    // 整庫掃描的測試在電腦忙的時候會超過預設的 5 秒。
    testTimeout: 20_000,
    // Node 25 起內建的 localStorage 會蓋掉 jsdom 的（沒給檔案時是 undefined）。
    execArgv: ["--no-experimental-webstorage"],
    env: {
      // session-token.ts throws at module load without this; other test
      // files never import it so this is a no-op for them.
      SESSION_SECRET: "vitest-only-secret",
    },
    // 只有畫面測試（.test.tsx）才開 jsdom：查詢和純函式的測試用不到，每個檔案卻要多等 1 秒多。
    // 需要 DOM 的 .test.ts 在檔案第一行寫 `// @vitest-environment jsdom`。
    projects: [
      {
        extends: true,
        test: { name: "node", environment: "node", include: ["src/**/*.{test,spec}.ts"] },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["./vitest.setup.ts"],
          include: ["src/**/*.{test,spec}.tsx"],
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
