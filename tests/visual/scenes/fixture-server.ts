import { createServer, type ViteDevServer } from "vite";
import { fileURLToPath } from "node:url";

// 进程内 fixture dev server 的唯一入口（markdown-parser / partial-tree-math / wikilink-* 场景共用）。
//
// 为什么要统一：这几个 spec 各自在 beforeAll 里以仓库根为 root 起一个 vite dev server。并行跑道下
// 多个 worker 同时起服，默认共用 `node_modules/.vite` 作依赖预构建缓存，会并发重写同一个目录——
// 2026-12-14 的探针里出现 `ENOTEMPTY: rename .../.vite/deps_temp_xxx -> .../.vite/deps`，随后页面永远等不到
// fixture 挂上（120s 超时；.local 证据 visual-suite-governance-dec14/sigill/round1.log）。
// 按 worker 分开缓存目录即可消除竞争；同一 worker 内的多个 spec 串行执行，共用该 worker 的目录是安全的。

/** 起一个 fixture dev server；`configRelPath` 相对 tests/visual（例如 "fixtures/markdown-parser/vite.config.ts"）。 */
export async function startFixtureServer(configRelPath: string, workerIndex: number): Promise<{ server: ViteDevServer; origin: string }> {
  const server = await createServer({
    configFile: fileURLToPath(new URL(`../${configRelPath}`, import.meta.url)),
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    cacheDir: `node_modules/.vite-visual-fixture-w${workerIndex}`,
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  return { server, origin: server.resolvedUrls!.local[0].replace(/\/$/, "") };
}
