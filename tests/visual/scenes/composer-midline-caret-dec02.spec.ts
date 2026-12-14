import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: docs/specs/harness-composer.md#HC7 — 行中 / 行尾卡片锚点的 caret 归属
// Guards: docs/specs/harness-composer.md#HC8 — composer 行首标点不悬挂
// Guards: openspec:harness/CM composer 的 Emacs 文本导航族

// 行中卡片锚点的原生 caret 归属（change fix-composer-midline-card-caret-dec02）。
//
// 判据是**原生 DOM Selection**：卡片是零长度 block widget，同一文档偏移在视觉上把文字拆成
// 上下两行；模型 head 对了不代表原生 caret 在卡片下方（缺陷签名：head=2 而 focusNode 落在
// 卡片上方 AA 行行尾）。因此每条用例都读 document.getSelection() 的节点 / offset / 矩形，
// 模型 state 只作辅助读数。两个 project（chromium / webkit-realua）都跑——Chromium 与 WKWebView
// 的选区 DOM 同步是同一段 CM 代码，但只有真 WebKit 引擎能证明真机分支。

const QUOTED = "CW-CARD-A";
const DOC = `# inline cards\n\n${QUOTED}\n`;
const VAULT: VaultFixture = {
  entries: [{ path: "inline.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "inline.md": DOC },
  links: {},
};
const QUOTE = {
  kind: "quote",
  card: { file: "inline.md", heading: "inline cards", headingPath: "inline cards", lines: "3-3", text: QUOTED },
};
const EMPTY_STATE = {
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

interface Draft {
  text: string;
  caret: number;
  cards: Array<{ card: typeof QUOTE; at: number }>;
}

interface NodeReading {
  nodeName: string;
  text: string | null;
  offset: number;
  lineIndex: number;
  lineText: string | null;
}

interface NativeSelectionReading {
  collapsed: boolean;
  anchor: NodeReading | null;
  focus: NodeReading | null;
  rect: { top: number; bottom: number; height: number } | null;
  lines: Array<{ text: string | null; top: number; bottom: number }>;
}

async function openComposerDraft(page: Page, draft: Draft): Promise<void> {
  await stubTauri(page, VAULT);
  await page.addInitScript(
    ({ providers, draft: seed, emptyState }) => {
      const w = window as unknown as Record<string, any>;
      w.__sentMessages = [];
      const invoke = w.__TAURI_INTERNALS__.invoke;
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_send") {
          w.__sentMessages.push(args.parts_json);
          return null;
        }
        if (cmd === "harness_state") return JSON.stringify(emptyState);
        if (cmd === "harness_draft_get") return JSON.stringify({ version: 3, skills: [], ...seed });
        if (cmd === "harness_draft_put") return null;
        const result = await invoke(cmd, args);
        if (cmd === "config_get" && result?.config) {
          result.config.harness = {
            provider: "mock",
            providers,
            permissions: { allow: [], deny: [] },
            loop_max: 8,
            warn_ctx_pct: 85,
            auto_compact: true,
          };
        }
        return result;
      };
    },
    { providers: standardProviders(), draft, emptyState: EMPTY_STATE },
  );
  await page.goto("/");
  await page.locator('.ft-row[title="inline.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  const content = page.locator(".lumir-hp-composer .cm-content");
  await expect(content).toBeVisible();
  await expect(content.locator(".lumir-hp-cwidget")).toHaveCount(draft.cards.length === 0 ? 0 : 1);
  // 真焦点：真实 mousedown 才能让 CM 的 contentDOM 持焦，否则 updateSelection 不写 DOM。
  await content.locator(".cm-line").last().click();
  await page.evaluate((caret) => {
    const view = (document.querySelector(".lumir-hp-composer .cm-content") as unknown as {
      cmTile: { root: { view: any } };
    }).cmTile.root.view;
    view.dispatch({ selection: { anchor: caret } });
  }, draft.caret);
  await settle(page);
}

/** CM 的 updateSelection 在 dispatch 内同步写 DOM，enforceCursorAssoc 在紧随的 measure 里复核。 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

async function composerState(page: Page): Promise<{ doc: string; head: number; anchor: number; assoc: number }> {
  return page.evaluate(() => {
    const view = (document.querySelector(".lumir-hp-composer .cm-content") as unknown as {
      cmTile: { root: { view: any } };
    }).cmTile.root.view;
    const main = view.state.selection.main;
    return { doc: view.state.doc.toString(), head: main.head, anchor: main.anchor, assoc: main.assoc };
  });
}

async function nativeSelection(page: Page): Promise<NativeSelectionReading | null> {
  return page.evaluate(() => {
    const content = document.querySelector<HTMLElement>(".lumir-hp-composer .cm-content");
    const selection = document.getSelection();
    if (content === null || selection === null) return null;
    const lines = [...content.querySelectorAll<HTMLElement>(".cm-line")];
    const describe = (node: Node | null, offset: number) => {
      if (node === null) return null;
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement);
      const line = element?.closest<HTMLElement>(".cm-line") ?? null;
      return {
        nodeName: node.nodeName,
        text: node.textContent,
        offset,
        lineIndex: line === null ? -1 : lines.indexOf(line),
        lineText: line?.textContent ?? null,
      };
    };
    const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const box = range === null ? null : (range.getClientRects()[0] ?? range.getBoundingClientRect());
    return {
      collapsed: selection.isCollapsed,
      anchor: describe(selection.anchorNode, selection.anchorOffset),
      focus: describe(selection.focusNode, selection.focusOffset),
      rect: box === null ? null : { top: box.top, bottom: box.bottom, height: box.height },
      lines: lines.map((line) => {
        const rect = line.getBoundingClientRect();
        return { text: line.textContent, top: rect.top, bottom: rect.bottom };
      }),
    };
  });
}

/** 折叠 caret 落在目标行行首：节点在目标 .cm-line、offset 0、矩形在该行的几何带内。 */
async function expectCaretOnLine(page: Page, lineText: string, offset: number): Promise<NativeSelectionReading> {
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  // soft：节点 / offset / 矩形是三条独立判据，红态要一次看全（不只停在第一条）。
  expect.soft(sel.collapsed).toBe(true);
  expect.soft(sel.focus).not.toBeNull();
  expect.soft(sel.focus?.lineText).toBe(lineText);
  expect.soft(sel.focus?.offset).toBe(offset);
  const target = sel.lines.find((line) => line.text === lineText);
  expect.soft(target).toBeDefined();
  expect.soft(sel.rect).not.toBeNull();
  if (target !== undefined && sel.rect !== null) {
    expect.soft(sel.rect.top).toBeGreaterThanOrEqual(target.top - 1);
    expect.soft(sel.rect.bottom).toBeLessThanOrEqual(target.bottom + 1);
  }
  return sel;
}

async function typeProbe(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await settle(page);
}

/** 直接设 composer 选区。空 caret 需要显式 assoc 时必须包成 EditorSelection——transaction 规格里的
 *  SelectionRange 会按 anchor / head 重建并丢掉 assoc。 */
async function setComposerSelection(page: Page, anchor: number, head: number, assoc?: number): Promise<void> {
  await page.evaluate(({ anchor, head, assoc }) => {
    const view = (document.querySelector(".lumir-hp-composer .cm-content") as unknown as {
      cmTile: { root: { view: any } };
    }).cmTile.root.view;
    const EditorSelection = view.state.selection.constructor as {
      create(ranges: unknown[], mainIndex?: number): unknown;
      range(anchor: number, head: number, goalColumn?: number, bidiLevel?: number, assoc?: number): unknown;
    };
    view.dispatch({
      selection: EditorSelection.create([EditorSelection.range(anchor, head, undefined, undefined, assoc)]),
    });
  }, { anchor, head, assoc });
  await settle(page);
}

const MID_DRAFT: Draft = { text: "AABB", caret: 3, cards: [{ card: QUOTE, at: 2 }] };

test("行中卡片锚点：⌃B 后原生 caret 在卡片下方行首", async ({ page }) => {
  await openComposerDraft(page, MID_DRAFT);
  await page.keyboard.press("Control+b");
  await settle(page);
  // 模型读数：后移目标 head=2 不变，assoc 归一到卡片下方侧。
  await expectCaretOnLine(page, "BB", 0);
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 2, anchor: 2, assoc: -1 });
});

test("行中卡片锚点：← 与 ⌃B 同源，原生 caret 在卡片下方行首", async ({ page }) => {
  await openComposerDraft(page, MID_DRAFT);
  await page.keyboard.press("ArrowLeft");
  await settle(page);
  await expectCaretOnLine(page, "BB", 0);
  expect(await composerState(page)).toMatchObject({ head: 2, assoc: -1 });
});

test("行中卡片锚点：⌃F 前进后原生 caret 在卡片下方行首", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 2 }] });
  await page.keyboard.press("Control+f");
  await settle(page);
  await expectCaretOnLine(page, "BB", 0);
  expect(await composerState(page)).toMatchObject({ head: 2, assoc: -1 });
});

test("行中卡片锚点：⇧⌃B 扩选后折叠，原生 caret 在卡片下方行首", async ({ page }) => {
  await openComposerDraft(page, MID_DRAFT);
  await page.keyboard.press("Shift+Control+b");
  await settle(page);
  // 非空选区保持 CM 端点语义：anchor 在卡片下方行、head 在锚点（上方侧）。
  expect(await composerState(page)).toMatchObject({ anchor: 3, head: 2 });
  await page.keyboard.press("Control+b");
  await settle(page);
  await expectCaretOnLine(page, "BB", 0);
  expect(await composerState(page)).toMatchObject({ head: 2, assoc: -1 });
});

test("行中卡片锚点：⇧⌃F 扩选焦点在卡片下方行首，anchor 在上方行", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 2 }] });
  await page.keyboard.press("Shift+Control+f");
  await settle(page);
  expect(await composerState(page)).toMatchObject({ anchor: 1, head: 2, assoc: -1 });
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  expect(sel.collapsed).toBe(false);
  expect(sel.anchor?.lineText).toBe("AA");
  expect(sel.anchor?.offset).toBe(1);
  expect(sel.focus?.lineText).toBe("BB");
  expect(sel.focus?.offset).toBe(0);
});

test("行中卡片锚点：⇧⌃B 扩选的端点语义不变（anchor 在下方行、焦点在上方行尾）", async ({ page }) => {
  await openComposerDraft(page, MID_DRAFT);
  await page.keyboard.press("Shift+Control+b");
  await settle(page);
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  expect(sel.collapsed).toBe(false);
  expect(sel.anchor?.lineText).toBe("BB");
  expect(sel.anchor?.offset).toBe(1);
  expect(sel.focus?.lineText).toBe("AA");
  expect(sel.focus?.offset).toBe(2);
});

test("行首卡片锚点不被归一：⌃B 回到锚点，原生 caret 在同一可见行行首", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 0 }] });
  await page.keyboard.press("Control+b");
  await settle(page);
  await expectCaretOnLine(page, "AABB", 0);
  expect(await composerState(page)).toMatchObject({ head: 0, assoc: -1 });
});

test("无卡文本不被归一：⌃B 回退到同一行的字符边界", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 3, cards: [] });
  await page.keyboard.press("Control+b");
  await settle(page);
  await expectCaretOnLine(page, "AABB", 2);
  expect(await composerState(page)).toMatchObject({ head: 2, assoc: 1 });
});

test("多卡同锚：⌃B 后原生 caret 仍在卡片下方行首", async ({ page }) => {
  await openComposerDraft(page, {
    text: "AABB",
    caret: 3,
    cards: [{ card: QUOTE, at: 2 }, { card: QUOTE, at: 2 }],
  });
  await page.keyboard.press("Control+b");
  await settle(page);
  await expectCaretOnLine(page, "BB", 0);
  expect(await composerState(page)).toMatchObject({ head: 2, assoc: -1 });
});

test("输入落点：⌃B 后键入字符落在卡片下方", async ({ page }) => {
  await openComposerDraft(page, MID_DRAFT);
  await page.keyboard.press("Control+b");
  await settle(page);
  await typeProbe(page, "X");
  expect(await composerState(page)).toMatchObject({ doc: "AAXBB" });
  const order = await page.locator(".lumir-hp-composer .cm-content").evaluate((el) => (
    [...el.children].flatMap((child) => {
      if (child.classList.contains("lumir-hp-cwidget")) return [["card"]];
      if (child.classList.contains("cm-line")) return [["text", child.textContent]];
      return [];
    })
  ));
  expect(order).toEqual([["text", "AA"], ["card"], ["text", "XBB"]]);
});

// ── fix-composer-caret-boundaries-dec03 ───────────────────────────────────
// 两条判据：
// ① composer 行首标点不得悬挂：首个字形（直引号）左缘 = 内容盒左缘，⌃A 的原生 caret 与逻辑
//    行首一致。Chromium 不支持 `hanging-punctuation`，这条几何断言在 chromium 修前修后都绿——
//    判别力只在 webkit-realua；chromium 保留作模型 / DOM offset 对照。
// ② 行尾卡片锚点与行中同属 HC7：⌃E / ⇧⌃E 的折叠落点归一到 assoc=-1，原生 caret 在卡片下方
//    行首，而不是卡片上方行尾。两引擎都复现，两个 project 都判。

interface ComposerGeometry {
  contentLeft: number;
  firstCharText: string | null;
  firstCharLeft: number | null;
}

async function composerFirstCharGeometry(page: Page): Promise<ComposerGeometry> {
  return page.evaluate(() => {
    const content = document.querySelector<HTMLElement>(".lumir-hp-composer .cm-content");
    if (content === null) return { contentLeft: 0, firstCharText: null, firstCharLeft: null };
    const style = getComputedStyle(content);
    const contentLeft = content.getBoundingClientRect().left + (Number.parseFloat(style.paddingLeft) || 0);
    const line = content.querySelector<HTMLElement>(".cm-line");
    let firstCharText: string | null = null;
    let firstCharLeft: number | null = null;
    if (line !== null) {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const textNode = walker.nextNode() as Text | null;
      if (textNode !== null && textNode.nodeValue !== null && textNode.nodeValue.length > 0) {
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, 1);
        firstCharText = textNode.nodeValue.slice(0, 1);
        firstCharLeft = range.getBoundingClientRect().left;
      }
    }
    return { contentLeft, firstCharText, firstCharLeft };
  });
}

async function widgetBounds(page: Page): Promise<Array<{ top: number; bottom: number }>> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".lumir-hp-composer .lumir-hp-cwidget")]
    .map((widget) => {
      const rect = widget.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    }));
}

/** 折叠 caret 在卡片下方行首：焦点节点属于卡片之后的第一条 .cm-line（空行），offset 0。 */
async function expectCaretBelowCard(page: Page, lineIndex: number): Promise<NativeSelectionReading> {
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  expect.soft(sel.collapsed).toBe(true);
  expect.soft(sel.focus).not.toBeNull();
  expect.soft(sel.focus?.lineIndex).toBe(lineIndex);
  expect.soft(sel.focus?.offset).toBe(0);
  expect.soft(sel.focus?.lineText).toBe("");
  const widgets = await widgetBounds(page);
  expect.soft(widgets).toHaveLength(1);
  expect.soft(sel.lines[lineIndex]?.top).toBeGreaterThanOrEqual((widgets[0]?.bottom ?? 0) - 1);
  return sel;
}

test("行首直引号不悬挂：⌃A 后首字符与内容盒左缘对齐，原生 caret 在逻辑行首", async ({ page }) => {
  await openComposerDraft(page, { text: '"AB"', caret: 3, cards: [] });
  await page.keyboard.press("Control+a");
  await settle(page);
  // 原生 / 几何判据先跑：模型断言在红态可能提前终止，不能让它挡住 caret 判据的取证。
  const selection = await nativeSelection(page);
  expect(selection).not.toBeNull();
  const sel = selection as NativeSelectionReading;
  expect(sel.collapsed).toBe(true);
  expect(sel.focus?.lineText).toBe('"AB"');
  expect(sel.focus?.offset).toBe(0);
  const geometry = await composerFirstCharGeometry(page);
  expect(geometry.firstCharText).toBe('"');
  expect(geometry.firstCharLeft).not.toBeNull();
  expect(Math.abs((geometry.firstCharLeft as number) - geometry.contentLeft)).toBeLessThanOrEqual(1);
  expect(await composerState(page)).toMatchObject({ doc: '"AB"', head: 0, anchor: 0 });
});

test("行尾卡片锚点：⌃E 后模型 assoc=-1，原生 caret 在卡片下方行首（文末）", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  await page.keyboard.press("Control+e");
  await settle(page);
  await expectCaretBelowCard(page, 1);
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 4, anchor: 4, assoc: -1 });
});

test("行尾卡片锚点：⌃E 后原生 caret 在卡片下方行首（后接文本行）", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB\nCC", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  await page.keyboard.press("Control+e");
  await settle(page);
  await expectCaretBelowCard(page, 1);
  expect(await composerState(page)).toMatchObject({ doc: "AABB\nCC", head: 4, anchor: 4, assoc: -1 });
});

test("行尾卡片锚点：⇧⌃E 扩选后焦点在卡片下方行首，anchor 不动", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  await page.keyboard.press("Shift+Control+e");
  await settle(page);
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  expect(sel.collapsed).toBe(false);
  expect(sel.anchor?.lineText).toBe("AABB");
  expect(sel.anchor?.offset).toBe(1);
  expect(sel.focus?.lineIndex).toBe(1);
  expect(sel.focus?.offset).toBe(0);
  expect(sel.focus?.lineText).toBe("");
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 4, anchor: 1, assoc: -1 });
});

test("行尾卡片锚点：初始 caret 已在锚点，⇧⌃E 仍把原生 caret 归到卡片下方", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  // assoc=+1 的折叠 caret 解析到卡片上方行尾——这是缺陷现场，也是本用例的前提。
  await setComposerSelection(page, 4, 4, 1);
  const before = await nativeSelection(page);
  expect(before?.collapsed).toBe(true);
  expect(before?.focus?.lineText).toBe("AABB");
  expect(before?.focus?.offset).toBe(4);
  await page.keyboard.press("Shift+Control+e");
  await settle(page);
  await expectCaretBelowCard(page, 1);
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 4, anchor: 4, assoc: -1 });
});

test("行尾卡片锚点：反向非空选区 ⇧⌃E 保持 stock 端点 assoc", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB\nCC", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  await setComposerSelection(page, 6, 1);
  await page.keyboard.press("Shift+Control+e");
  await settle(page);
  const reading = await nativeSelection(page);
  expect(reading).not.toBeNull();
  const sel = reading as NativeSelectionReading;
  expect(sel.collapsed).toBe(false);
  expect(sel.anchor?.lineText).toBe("CC");
  expect(sel.anchor?.offset).toBe(1);
  expect(sel.focus?.lineText).toBe("AABB");
  expect(sel.focus?.offset).toBe(4);
  expect(await composerState(page)).toMatchObject({ doc: "AABB\nCC", anchor: 6, head: 4, assoc: 1 });
});

test("行尾卡片锚点：⌃E 后键入落在卡片下方", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [{ card: QUOTE, at: 4 }] });
  await page.keyboard.press("Control+e");
  await settle(page);
  await typeProbe(page, "X");
  expect(await composerState(page)).toMatchObject({ doc: "AABBX" });
  const order = await page.locator(".lumir-hp-composer .cm-content").evaluate((el) => (
    [...el.children].flatMap((child) => {
      if (child.classList.contains("lumir-hp-cwidget")) return [["card"]];
      if (child.classList.contains("cm-line")) return [["text", child.textContent]];
      return [];
    })
  ));
  expect(order).toEqual([["text", "AABB"], ["card"], ["text", "X"]]);
});

test("行首锚点 / 无卡文本不被行尾归一：⌃A 与 ⌃E 行为不变", async ({ page }) => {
  await openComposerDraft(page, { text: "AABB", caret: 3, cards: [{ card: QUOTE, at: 0 }] });
  await page.keyboard.press("Control+a");
  await settle(page);
  await expectCaretOnLine(page, "AABB", 0);
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 0, anchor: 0 });

  await openComposerDraft(page, { text: "AABB", caret: 1, cards: [] });
  await page.keyboard.press("Control+e");
  await settle(page);
  await expectCaretOnLine(page, "AABB", 4);
  expect(await composerState(page)).toMatchObject({ doc: "AABB", head: 4, anchor: 4, assoc: 1 });
});
