// 输入法组合删空不越过组合起点：真 EditorView 上 state 与 DOM 同判（change retire-bare-marker-editing-state；
// 合同 docs/specs/lists.md L6「组合删除不越过组合起点」；实现 src/composition-prefix-guard.ts；单元层
// tests/unit/composition-prefix-guard.test.ts）。
//
// 本层补单元层造不出来的那一半：CM 的 DOM 回读。合成 CompositionEvent / InputEvent 按 2026-12-13 真机 999r P2 记录的
// WKWebView 事务序重放——beforeinput deleteCompositionText（不可取消）→ 删 marked text → input → **再删组合前的可编辑
// 文本**（WebKit 默认动作，这里由测试直接改 DOM 模拟）→ compositionend。断言：state 回到原文、光标在组合起点、DOM 行文本
// 与 state 行文本一致（被 WebKit 从 DOM 删掉的那段已重绘回来）、之后普通键入照常落在组合起点。
// 合成事件不证明原生 IME：WKWebView 原生终判归真机 999t（Alex 2026-12-13 复现）。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/列表内容起点输入的跨层一致性
// Guards: docs/specs/lists.md#L6 — 列表项内容起点输入的跨层一致性（M830）

async function open(page: Page, text: string) {
  await stubTauri(page, { entries: [{ path: "guard.md", kind: "file", size: text.length, mtime_ms: 0 }], files: { "guard.md": text } });
  await page.goto("/");
  await page.locator('.ft-row[title="guard.md"]').click();
  await expectCurrentDoc(page, "guard.md");
}

/** 重放 999r P2 的 WKWebView 组合删空事务序（含 WebKit 吞前缀的默认动作），返回读数。 */
async function swallowSequence(page: Page, doc: string) {
return page.locator(".cm-content").evaluate(async (el, docLen) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: docLen } });
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    const task = () => new Promise((r) => setTimeout(r, 0));
    await frame(); await frame();
    const lineFrom = view.state.doc.lineAt(docLen).from;
    const lineEl = [...el.querySelectorAll<HTMLElement>(".cm-line")].find((l) => view.posAtDOM(l, 0) === lineFrom)!;
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
    let node: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest('[contenteditable="false"]')) node = n as Text;
    if (!node) throw new Error("目标行没有可编辑文本节点");
    const compositionEvent = (type: string) => new CompositionEvent(type, { bubbles: true, data: "" });
    const inputEvent = (type: string, inputType: string, data: string | null, cancelable = true) =>
      new InputEvent(type, { bubbles: true, cancelable, inputType, data, isComposing: true });
    const caretAt = (n: Text, offset: number) => {
      const sel = getSelection()!;
      const range = document.createRange();
      range.setStart(n, offset);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    };
    const before = node.nodeValue ?? "";
    el.dispatchEvent(compositionEvent("compositionstart"));
    el.dispatchEvent(inputEvent("beforeinput", "insertCompositionText", "p"));
    node.nodeValue = before + "p";
    caretAt(node, node.nodeValue.length);
    el.dispatchEvent(inputEvent("input", "insertCompositionText", "p"));
    await frame(); await frame();
    const during = view.state.doc.toString();
    el.dispatchEvent(inputEvent("beforeinput", "deleteCompositionText", null, false));
    node.nodeValue = before;
    caretAt(node, before.length);
    await task();
    el.dispatchEvent(inputEvent("input", "deleteCompositionText", null));
    // WebKit 的默认动作：连带删掉组合前紧邻的可编辑文本（999r P2 / 999t c2 实测删到不可编辑边界为止）。
    node.nodeValue = "";
    caretAt(node, 0);
    await task();
    el.dispatchEvent(compositionEvent("compositionend"));
    for (let i = 0; i < 10; i += 1) await frame();
    const state = view.state;
    const line = state.doc.lineAt(Math.min(docLen, state.doc.length));
    const domLine = [...el.querySelectorAll<HTMLElement>(".cm-line")].find((l) => view.posAtDOM(l, 0) === line.from)!;
    const clone = domLine.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[contenteditable="false"]').forEach((n) => n.remove());
    return { before, during, doc: state.doc.toString(), head: state.selection.main.head, stateLine: line.text, domLine: clone.textContent ?? "" };
}, doc.length);
}

// 末三格（change show-quote-leading-whitespace-dec13）：容器链行的行首空白改为可见文本后，组合起点前紧邻的是可编辑空白——
// 引用里的列表续行（`>` 之后）、列表项里的引用行（`>` 之前的项缩进）、引用段落的 lazy 行；同一道守卫按位置约束，不读行类型。
const DOCS = ["- a\n  1. ", "- a\n  ab ", "- [ ] a\n  1. ", "- a\n  2. x", "para\n1. ", "para\nab ", "> para\n> 1. ", "> - a\n>   2. x", "> - a\n>   b ", "- a\n  > q ", "> a\n  q "] as const;

for (const doc of DOCS) {
  test("组合删空不越过组合起点：" + JSON.stringify(doc), async ({ page }) => {
    await open(page, doc);
    const out = await swallowSequence(page, doc);
    expect(out.during, "组合文本进入 state（序列真的发生了）").toBe(doc + "p");
    expect(out.doc, "组合删空后组合起点之前的源码逐字节不变").toBe(doc);
    expect(out.head, "光标落在组合起点").toBe(doc.length);
    // 引用前缀 / 列表 marker 在非编辑行上会被装饰替换；目标行是光标所在行，比较去掉不可编辑节点后的可见文本与源码尾部。
    // 引用标记 `>` 与其分隔空格可能被隐藏，其余行首空白（列表项缩进等）可见（change show-quote-leading-whitespace-dec13）：两侧都剥掉 `>` 段再比。
    const unquote = (text: string) => text.replace(/>[ ]?/g, "");
    expect(unquote(out.stateLine).endsWith(unquote(out.domLine)) || out.domLine === out.stateLine, "DOM 行与 state 行一致（被删的那段已重绘）：" + JSON.stringify(out)).toBe(true);
    expect(out.domLine.trimEnd().length, "DOM 行没有丢字：" + JSON.stringify(out)).toBeGreaterThanOrEqual(out.before.trimEnd().length);
    await page.keyboard.type("x");
    await expect.poll(() => readDocument(page)).toBe(doc + "x");
  });
}

test("删空后再组合并提交：`- a` 下的 `  1. ` 成为嵌套有序列表（999r P2 的后半，Chromium CDP 真引擎组合）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP 只存在于 Chromium；WKWebView 原生组合归真机 999r / 999t");
  const doc = "- a\n  1. ";
  await open(page, doc);
  const out = await swallowSequence(page, doc);
  expect(out.doc, "删空后 `  1. ` 保留（本 change 的防线）").toBe(doc);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "pingguo", selectionStart: 7, selectionEnd: 7 });
  await expect.poll(() => readDocument(page)).toBe(doc + "pingguo");
  const line = page.locator(".cm-line").nth(1);
  await page.waitForTimeout(80);
  await expect(line.locator(".cm-lp-list-marker"), "组合期间仍是原文").toHaveCount(0);
  await cdp.send("Input.insertText", { text: "苹果" });
  await expect.poll(() => readDocument(page)).toBe(doc + "苹果");
  await expect(line.locator(".cm-lp-list-marker"), "提交后成为嵌套有序列表项").toHaveCount(1);
  await expect(line).toHaveClass(/cm-lp-list-line/);
  await expect(line.locator(".cm-lp-list-marker")).toHaveText("1.");
});
