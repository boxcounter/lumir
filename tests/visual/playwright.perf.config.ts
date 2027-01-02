import { defineConfig } from "@playwright/test";
import { REAL_WEBKIT_UA, webkitRealuaPresent } from "./webkit-env";
if (!webkitRealuaPresent) console.log("[perf] 跳过 WebKit 输入法预算：未安装 WebKit 构建");

// 性能档的浏览器端点（docs/specs/perf-measurement.md §6）。与视觉档（playwright.config.ts）分开：
// testDir 只含 ./perf，视觉整档因此不会收进这里的用例。入口是 scripts/perf/dense-list.mjs
// （等负载、端口检查、串行），不要直接跑本配置当门禁读数。
// 用例本身的耗时不是判据：低负载下约 29s（.local/missions/jan01/integrate/100k-reruns.log），
// 视觉档时期的 30s 上限就是被它顶穿的。这里给 5 分钟，只防挂死。
const port = Number(process.env.LUMIR_PERF_PORT ?? 4373);

export default defineConfig({
  testDir: "./perf",
  outputDir: "./test-results/perf",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1200, height: 800 },
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    ...(webkitRealuaPresent ? [{
      name: "webkit-realua", testMatch: /ime-settle-budget.spec.ts$/,
      use: { browserName: "webkit" as const, userAgent: REAL_WEBKIT_UA },
    }] : []),
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${port} --strictPort`,
    cwd: "../..",
    url: `http://127.0.0.1:${port}`,
    // 必须跑在本次 dist 上：端口被占由 dense-list.mjs 起跑前拒绝，这里也不复用。
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
