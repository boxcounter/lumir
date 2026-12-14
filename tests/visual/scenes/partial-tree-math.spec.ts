import { expect, test } from "@playwright/test";
import type { ViteDevServer } from "vite";
import { startFixtureServer } from "./fixture-server";
// Guards: openspec:editor-live-preview/部分语法树的代码上下文判定
// Guards: openspec:editor-live-preview/块级数学随语法树推进重算
// Guards: openspec:editor-live-preview/围栏词法与源文件不变
// Guards: openspec:editor-live-preview/移动层的公式 span 与全文扫描一致

// Chromium 层回归（change fix-block-math-partial-tree-dec05）：
// - 首次 load 的 state 快照未覆盖深目标时，缩进 / HTML 代码块内的块公式不发布；
// - 围栏内 inline / wikilink（共享 code-context 判定）在未知时也不发布；
// - 树推进（forceParsing + 空事务，无 doc / selection 变化）后，合法围栏外公式发布，
//   代码上下文仍不发布；文档与选区不变。
// 真实 WKWebView 的同一判据归 acceptance 990 / 991；本场景是 Chromium 近似层。

let server: ViteDevServer;
let origin: string;

test.beforeAll(async ({}, workerInfo) => {
  ({ server, origin } = await startFixtureServer("fixtures/partial-tree-math/vite.config.ts", workerInfo.parallelIndex));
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
  targets: Record<string, { pos: number; line: number; covered: boolean; deco: string | null; sourceInCode: boolean; sourceInFence?: boolean }>;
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

test("同一 Text 的树推进 / 选区只词法分析一次，编辑后的新 Text 重新分析", async ({ page }) => {
  test.setTimeout(120_000);
  await openFixture(page);
  const counts = await page.evaluate(async () => {
    const api = (window as any).partialTree;
    api.resetLexCount();
    api.advance();
    const afterAdvance = api.lexCount();
    await api.scrollTo("fence");
    const afterScroll = api.lexCount();
    api.select(0);
    const afterSelect = api.lexCount();
    api.edit();
    const afterEdit = api.lexCount();
    return { afterAdvance, afterScroll, afterSelect, afterEdit };
  });
  expect(counts.afterAdvance, "树推进复用同一 Text 的缓存").toBe(0);
  expect(counts.afterScroll, "视口变化不触发词法分析").toBe(0);
  expect(counts.afterSelect, "选区变化复用同一 Text 的缓存").toBe(0);
  expect(counts.afterEdit, "编辑产生新 Text，必须重新分析一次").toBe(1);
});

test("公式位置已覆盖但文档末尾未覆盖时立即发布", async ({ page }) => {
  test.setTimeout(120_000);
  const { first } = await openFixture(page);
  const outsidePos = first.targets.outside.pos;
  const result = await page.evaluate((pos: number) => {
    const api = (window as any).partialTree;
    return api.advanceTo(pos + 1) as { ok: boolean; snapshot: Snapshot };
  }, outsidePos);
  expect(result.ok).toBe(true);
  expect(result.snapshot.treeLen, "本用例要求树只覆盖到公式、不覆盖文档末尾").toBeLessThan(result.snapshot.docLen);
  expect(result.snapshot.targets.outside.covered).toBe(true);
  expect(result.snapshot.targets.outside.deco, "已覆盖的合法公式应发布").toBe("block");
  expect(result.snapshot.targets.indent.deco).toBe(null);
  expect(result.snapshot.targets.html.deco).toBe(null);
});

test("表格表头公式在分隔行到达后不得残留块装饰", async ({ page }) => {
  test.setTimeout(120_000);
  await openFixture(page);
  const result = await page.evaluate(() => {
    const api = (window as any).partialTree;
    api.openText("| $$x$$ | y |\n");
    const before = api.decoAtPos(2) as string | null;
    api.insertAtEnd("| --- | --- |\n");
    const after = api.decoAtPos(2) as string | null;
    return { before, after };
  });
  expect(result.before, "分隔行未到达时表头公式暂按块级公式处理").toBe("block");
  expect(result.after, "表树就位后 tableAt 必须让块装饰退出（缓存不得绕过表格重算）").toBe(null);
});

test("新增 / 删除 $$ 与选区显露在词法缓存下不回归", async ({ page }) => {
  test.setTimeout(120_000);
  await openFixture(page);
  const result = await page.evaluate(() => {
    const api = (window as any).partialTree;
    api.openText("plain\n");
    const before = api.decoAtPos(6) as string | null;
    api.insertAtEnd("$$x$$");
    const afterInsert = api.decoAtPos(6) as string | null;
    api.select(7);
    const whileSelected = api.decoAtPos(6) as string | null;
    api.select(0);
    const afterDeselect = api.decoAtPos(6) as string | null;
    api.removeRange(6, 11);
    const afterRemove = api.decoAtPos(6) as string | null;
    return { before, afterInsert, whileSelected, afterDeselect, afterRemove };
  });
  expect(result.before).toBe(null);
  expect(result.afterInsert, "新增的 $$ 必须被新 Text 的分析看见").toBe("block");
  expect(result.whileSelected, "选区进入公式范围时显露源码").toBe(null);
  expect(result.afterDeselect, "选区离开后恢复装饰").toBe("block");
  expect(result.afterRemove, "删除 $$ 后装饰消失").toBe(null);
});
