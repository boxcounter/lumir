import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import { fileURLToPath } from "node:url";

// Chromium 层回归（change fix-block-math-partial-tree-dec05）：
// - 首次 load 的 state 快照未覆盖深目标时，缩进 / HTML 代码块内的块公式不发布；
// - 围栏内 inline / wikilink（共享 code-context 判定）在未知时也不发布；
// - 树推进（forceParsing + 空事务，无 doc / selection 变化）后，合法围栏外公式发布，
//   代码上下文仍不发布；文档与选区不变。
// 真实 WKWebView 的同一判据归 acceptance 990 / 991；本场景是 Chromium 近似层。

let server: ViteDevServer;
let origin: string;

test.beforeAll(async () => {
  server = await createServer({
    configFile: fileURLToPath(new URL("../fixtures/partial-tree-math/vite.config.ts", import.meta.url)),
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    server: { port: 0, strictPort: false },
  });
  await server.listen();
  origin = server.resolvedUrls!.local[0].replace(/\/$/, "");
});

test.afterAll(async () => {
  await server?.close();
});

type Snapshot = {
  treeLen: number;
  docLen: number;
  snapshotPartial: boolean;
  docHash: number;
  selectionHead: number;
  targets: Record<string, { covered: boolean; deco: string | null; sourceInCode: boolean }>;
  dom: Record<string, boolean>;
};

async function openFixture(page: import("@playwright/test").Page): Promise<{ first: Snapshot; setup: any }> {
  await page.goto(`${origin}/tests/visual/fixtures/partial-tree-math/index.html`);
  await page.waitForFunction(() => (window as any).partialTree !== undefined);
  return page.evaluate(() => {
    const api = (window as any).partialTree;
    const first = api.open({ fillerLines: 24000 }) as Snapshot;
    return { first, setup: first };
  });
}

test("部分快照：代码上下文未知时不发布块数学 / inline / wikilink", async ({ page }) => {
  test.setTimeout(120_000);
  const { first } = await openFixture(page);

  expect(first.snapshotPartial, `首次 load 快照应未覆盖深目标（treeLen=${first.treeLen}, docLen=${first.docLen}）`).toBe(true);
  for (const name of ["indent", "html", "fence", "outside"]) {
    expect(first.targets[name].covered, `${name} 应在快照之外`).toBe(false);
    expect(first.targets[name].deco, `${name} 在 unknown 时不得发布块数学`).toBe(null);
  }
  expect(first.dom.indentBlock, "缩进代码块在 unknown 时不得渲染块公式").toBe(false);
  expect(first.dom.htmlBlock, "HTML 块在 unknown 时不得渲染块公式").toBe(false);
  expect(first.dom.fenceInline, "围栏内 inline 在 unknown 时不得渲染").toBe(false);
  expect(first.dom.fenceWiki, "围栏内 wikilink 在 unknown 时不得渲染").toBe(false);

  // 篇首浅层目标已覆盖：围栏内三种构造保持源码，围栏外合法公式正常发布。
  expect(first.targets.shallow.covered).toBe(true);
  expect(first.targets.shallow.deco).toBe(null);
  expect(first.targets.shallowOutside.deco).toBe("block");
  expect(first.dom.shallowBlock).toBe(false);
  expect(first.dom.shallowInline).toBe(false);
  expect(first.dom.shallowWiki).toBe(false);
});

test("树推进：无 doc / selection 重算，合法公式收敛、代码上下文保持", async ({ page }) => {
  test.setTimeout(120_000);
  await openFixture(page);

  // 先把视口推到深围栏：ViewPlugin 在部分树 + unknown 下不得发布 inline / wikilink。
  const deep = await page.evaluate(async () => {
    const api = (window as any).partialTree;
    return (await api.scrollTo("fence")) as Snapshot;
  });
  expect(deep.dom.fenceInline, "视口进入未知围栏时 inline 仍不得发布").toBe(false);
  expect(deep.dom.fenceWiki, "视口进入未知围栏时 wikilink 仍不得发布").toBe(false);

  const result = await page.evaluate(() => {
    const api = (window as any).partialTree;
    const before = api.snapshot() as Snapshot;
    const after = api.advance() as { ok: boolean; docSame: boolean; selectionSame: boolean; snapshot: Snapshot };
    return { before, after };
  });

  expect(result.after.ok, "forceParsing 应覆盖整篇").toBe(true);
  expect(result.after.docSame, "树推进不得改写文档").toBe(true);
  expect(result.after.selectionSame, "树推进不得改写选区").toBe(true);
  expect(result.after.snapshot.treeLen).toBe(result.after.snapshot.docLen);
  expect(result.after.snapshot.docHash).toBe(result.before.docHash);
  expect(result.after.snapshot.selectionHead).toBe(result.before.selectionHead);

  expect(result.after.snapshot.targets.outside.deco, "覆盖后合法围栏外公式必须发布").toBe("block");
  for (const name of ["indent", "html", "fence"]) {
    expect(result.after.snapshot.targets[name].deco, `覆盖后 ${name} 代码上下文不得发布块数学`).toBe(null);
  }
  expect(result.after.snapshot.dom.fenceInline, "覆盖后围栏内 inline 仍不得发布").toBe(false);
  expect(result.after.snapshot.dom.fenceWiki, "覆盖后围栏内 wikilink 仍不得发布").toBe(false);
});
