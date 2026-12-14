import { createServer, type ViteDevServer } from "vite";
import { fileURLToPath } from "node:url";

// 进程内 fixture dev server 的唯一入口（markdown-parser / partial-tree-math / wikilink-* 场景共用）。
//
// 为什么要统一：这几个 spec 各自在 beforeAll 里以仓库根为 root 起一个 vite dev server。并行跑道下
// 多个 worker 同时起服，默认共用 `node_modules/.vite` 作依赖预构建缓存，会并发重写同一个目录——
// 2026-12-14 的探针里出现 `ENOTEMPTY: rename .../.vite/deps_temp_xxx -> .../.vite/deps`，随后页面永远等不到
// fixture 挂上（120s 超时；本地证据 .local/reviews/visual-suite-governance-dec14/sigill/round1.log，git 外）。
// 按并行槽位（Playwright 的 parallelIndex：同一时刻唯一，worker 重启后复用同一编号）分开缓存目录即可消除
// 竞争，跨 run 还能复用预构建结果；同一槽位内的 spec 串行执行，共用目录是安全的。

/** 起一个 fixture dev server；`configRelPath` 相对 tests/visual（例如 "fixtures/markdown-parser/vite.config.ts"）。 */
export async function startFixtureServer(configRelPath: string, parallelIndex: number): Promise<{ server: ViteDevServer; origin: string }> {
  const server = await createServer({
    configFile: fileURLToPath(new URL(`../${configRelPath}`, import.meta.url)),
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    cacheDir: `node_modules/.vite-visual-fixture-p${parallelIndex}`,
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  return { server, origin: server.resolvedUrls!.local[0].replace(/\/$/, "") };
}
