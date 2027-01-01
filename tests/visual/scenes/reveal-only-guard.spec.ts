// 守门 chromium 层：屏幕上的结构只来自语法树，与光标无关（ADR 0012「编辑层只显露、不预演」第 7 条；
// change retire-bare-marker-editing-state；单元层见 tests/unit/reveal-only-guard.test.ts）。
//
// 为什么要这一层：标题 / 强调 / 链接 / 表格 / wikilink / 公式的装饰在 src/preview/livePreview.ts，Node 层
// import 不了（参数属性，见 src/enter-indent.ts 文件头），只能在真 EditorView 上读。
//
// 输入分布（ADR 0012 第 7 条）：列表 marker 形态 × 前一行（段落 / 列表项 / 引用 / 空行）× 空项 / 带正文；
// ** / * / ~~ / ` 闭合与未闭合；# 后有无空格；围栏闭合与未闭合；表格有无分隔行；[a](b) / [a]( / [a]；
// [[a / [[a]]；$a / $a$。每个文档对正文每个字符边界与「不在正文」各放一次光标。
//
// 读法：逐个 .cm-line，用 view.posAtDOM 把每个可见文本字符（不在 contenteditable=false 的 widget 里）
// 映射回源码位置，得到「被隐藏的源码字符」；同时记行级结构类、列表 marker 数与加粗字形。
// 期望值来自测试进程里只读 @lezer/markdown（+ GFM）语法树的独立模型（allowedHidden / boldAllowed），
// 树外语法（wikilink、公式）用独立的正则近似识别区间，不调用生产识别函数。
//
// 断言一（显示不越过树）：每个被隐藏的源码字符都落在模型允许隐藏的语法字符内；每个结构行类都能在
//   模型树里指名对应节点；加粗字形只出现在 StrongEmphasis / 标题 / 表头里。
// 断言二（结构与光标无关）：同一文档在全部光标位置下的结构签名（结构行类 + 列表 marker 数）相同；
//   唯一允许变的是 S1（活动无空格真空项显示原文）。
// 断言三（按键同判）：单元层对生产命令体做全分布 F1；本层另抽代表格走**真键盘**（真 keymap 分派链）复核 F1——
//   非结构行上 Enter / Backspace 的文档与光标终态，与把 marker 形文本换成同长字母后同位置同键的终态逐字节相同。
//   单元层的 Backspace 链是手工拼的上游命令，keymap 里若有人重新加回按 marker 分派的条目，只有这一格拦得住。

import { expect, test, type Page } from "@playwright/test";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/Markdown 结构的显示与按键共用语法树判定
// Guards: openspec:editor-live-preview/真列表无空格空项的活动呈现
// Guards: docs/specs/lists.md#S2
// Guards: docs/specs/lists.md#S3
// Guards: adr:0012

const PARSER = markdown({ base: markdownLanguage, extensions: [GFM] }).language.parser;
const PATH = "reveal-only-guard.md";
const INTRO = "intro";

const BODIES: readonly string[] = [
  // 列表 marker 形态 × 前一行
  "para\n1. ", "para\n2. x", "para\n+ ", "para\n1.", "para\n1. x",
  "- a\n  1. ", "- a\n  2. x", "- a\n 2. x", "- a\n2. x", "- a\n  1. x",
  "> para\n> 1. ", "> - a\n>   2. x",
  "1. ", "1.", "- a\n- ", "- [ ] a\n  1. ",
  // 强调 / 删除线 / 行内代码
  "**粗", "**粗**", "*斜", "*斜*", "~~删", "~~删~~", "`code", "`code`",
  // 标题
  "#标题", "# 标题",
  // 围栏
  "```\ncode", "```\ncode\n```",
  // 表格
  "| a | b |", "| a | b |\n| --- | --- |\n| c | d |",
  // 链接
  "[a](b)", "[a](", "[a]",
  // wikilink / 公式（树外语法）
  "[[a", "[[a]]", "$a", "$a$",
];

type Tree = ReturnType<typeof PARSER.parse>;

interface Model {
  /** 允许被渲染层隐藏（替换）的源码位置。 */
  hidden: Set<number>;
  /** 允许以加粗字形显示的源码位置。 */
  bold: Set<number>;
  /** 每行（0 基）允许出现的结构行类前缀。 */
  lineKinds: Array<Set<string>>;
  /** S1：语法树已认定的无空格真空有序项所在行（光标驻留时显示原文，签名可变）。 */
  revealLines: Set<number>;
}

const STRUCTURAL = /^(cm-lp-list-line|cm-lp-list-first|cm-lp-h\d|cm-lp-table|cm-lp-codeblock|cm-lp-hr|cm-lp-quote|cm-lp-callout|cm-lp-container)/;

function lineStarts(doc: string): number[] {
  const out = [0];
  for (let i = 0; i < doc.length; i += 1) if (doc[i] === "\n") out.push(i + 1);
  return out;
}

function modelOf(doc: string): Model {
  const tree: Tree = PARSER.parse(doc);
  const starts = lineStarts(doc);
  const lineOf = (pos: number) => { let n = 0; while (n + 1 < starts.length && starts[n + 1] <= pos) n += 1; return n; };
  const lineEnd = (n: number) => (n + 1 < starts.length ? starts[n + 1] - 1 : doc.length);
  const hidden = new Set<number>();
  const bold = new Set<number>();
  const lineKinds = starts.map(() => new Set<string>());
  const revealLines = new Set<number>();
  const addRange = (set: Set<number>, from: number, to: number) => { for (let p = from; p < to; p += 1) set.add(p); };
  const addLines = (kind: string, from: number, to: number) => { for (let n = lineOf(from); n <= lineOf(Math.max(from, to - 1)); n += 1) lineKinds[n].add(kind); };
  tree.iterate({
    enter(node) {
      const { name, from, to } = node;
      if (name === "ListMark") {
        // 项首行：行首 → marker（含任务框）之后的全部空白。
        const n = lineOf(from);
        let end = to;
        const task = node.node.parent?.getChild("Task")?.getChild("TaskMarker");
        if (task && lineOf(task.from) === n) end = task.to;
        while (end < lineEnd(n) && /[ \t]/.test(doc[end])) end += 1;
        addRange(hidden, starts[n], end);
        addLines("cm-lp-list", from, to);
        const text = doc.slice(from, to);
        if (/^\d{1,9}[.)]$/.test(text) && (to >= lineEnd(n) || !/[ \t]/.test(doc[to]))) revealLines.add(n);
      }
      if (name === "ListItem") {
        // 引用里的项内段落行：只有容器前缀的语法字符（每层 `>` 与其后一个空格）可隐藏，其后空白可见
        // （change show-quote-leading-whitespace-dec13；此前模型含 `>` 后的全部缩进）。
        for (let n = lineOf(from) + 1; n <= lineOf(Math.max(from, to - 1)); n += 1) {
          const text = doc.slice(starts[n], lineEnd(n));
          const m = /^((?: {0,3}> ?)+)/.exec(text);
          if (m) { addRange(hidden, starts[n], starts[n] + m[1].length); lineKinds[n].add("cm-lp-list"); }
        }
      }
      if (name === "QuoteMark") { addRange(hidden, from, Math.min(to + 1, doc.length)); addLines("cm-lp-quote", from, to); addLines("cm-lp-container", from, to); }
      if (name.startsWith("ATXHeading")) {
        addLines("cm-lp-h", from, to);
        addRange(bold, from, to);
      }
      if (name.startsWith("SetextHeading")) addRange(bold, from, to);
      if (name === "HeaderMark") addRange(hidden, from, Math.min(to + 1, doc.length));
      if (name === "EmphasisMark" || name === "CodeMark" || name === "StrikethroughMark" || name === "LinkMark" || name === "URL" || name === "LinkTitle" || name === "CodeInfo") addRange(hidden, from, to);
      if (name === "StrongEmphasis") addRange(bold, from, to);
      if (name === "Table") { addRange(hidden, from, to); addLines("cm-lp-table", from, to); }
      if (name === "TableHeader") addRange(bold, from, to);
      if (name === "FencedCode" || name === "CodeBlock") { addLines("cm-lp-codeblock", from, to); }
      if (name === "HorizontalRule") { addRange(hidden, from, to); addLines("cm-lp-hr", from, to); }
    },
  });
  // 树外语法的独立近似：闭合的 [[...]] 与 $...$ 整段可被 widget 替换。
  for (const re of [/\[\[[^\]\n]+\]\]/g, /\$[^$\n]+\$/g]) {
    for (const m of doc.matchAll(re)) addRange(hidden, m.index!, m.index! + m[0].length);
  }
  return { hidden, bold, lineKinds, revealLines };
}

interface LineRead {
  line: number;
  kinds: string[];
  markers: number;
  hidden: number[];
  bold: number[];
}

async function open(page: Page, text: string): Promise<void> {
  await stubTauri(page, { entries: [{ path: PATH, kind: "file", size: text.length, mtime_ms: 0 }], files: { [PATH]: text } });
  await page.goto("/");
  await page.locator('.ft-row[title="' + PATH + '"]').click();
  await expectCurrentDoc(page, PATH);
}

async function setCaret(page: Page, pos: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: p } });
  }, pos);
}

async function readLines(page: Page): Promise<LineRead[]> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const doc = view.state.doc;
    const out: LineRead[] = [];
    for (const lineEl of el.querySelectorAll<HTMLElement>(".cm-line")) {
      const lineNo = doc.lineAt(view.posAtDOM(lineEl, 0)).number - 1;
      const line = doc.line(lineNo + 1);
      const visible = new Set<number>();
      const bold: number[] = [];
      const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('[contenteditable="false"]')) continue;
        const text = node.textContent ?? "";
        const weight = Number(getComputedStyle(node.parentElement!).fontWeight);
        for (let i = 0; i < text.length; i += 1) {
          const pos = view.posAtDOM(node, i);
          visible.add(pos);
          if (weight >= 600 && !/\s/.test(text[i])) bold.push(pos);
        }
      }
      const hidden: number[] = [];
      for (let p = line.from; p < line.to; p += 1) if (!visible.has(p)) hidden.push(p);
      out.push({
        line: lineNo,
        kinds: [...lineEl.classList].filter((c) => /^(cm-lp-list-line|cm-lp-list-first|cm-lp-h\d|cm-lp-table|cm-lp-codeblock|cm-lp-hr|cm-lp-quote|cm-lp-callout|cm-lp-container)/.test(c)).sort(),
        markers: lineEl.querySelectorAll(".cm-lp-list-marker").length,
        hidden,
        bold,
      });
    }
    return out;
  });
}

async function settled(page: Page): Promise<LineRead[]> {
  let previous = await readLines(page);
  for (let i = 0; i < 60; i += 1) {
    await page.waitForTimeout(16);
    const next = await readLines(page);
    if (JSON.stringify(next) === JSON.stringify(previous)) return next;
    previous = next;
  }
  return previous;
}

function kindAllowed(kind: string, allowed: Set<string>): boolean {
  for (const prefix of allowed) if (kind.startsWith(prefix)) return true;
  return false;
}

test("守门：结构装饰只来自语法树，与光标无关（全部构造 × 每个光标位置）", async ({ page }) => {
  test.setTimeout(300_000);
  const failures: string[] = [];
  // 读数自检：读法若坏成「什么都读不到」，上面的断言会空转全绿——累计量必须都大于 0。
  const seen = { hidden: 0, markers: 0, bold: 0, kinds: new Set<string>() };
  for (const body of BODIES) {
    const doc = INTRO + "\n\n" + body;
    const model = modelOf(doc);
    await open(page, doc);
    const offset = INTRO.length + 2;
    const carets = [0];
    for (let p = offset; p <= doc.length; p += 1) carets.push(p);
    let signature: string | null = null;
    for (const caret of carets) {
      await setCaret(page, caret);
      const lines = await settled(page);
      const tag = JSON.stringify(body) + " caret " + caret;
      for (const row of lines) {
        seen.hidden += row.hidden.length;
        seen.markers += row.markers;
        seen.bold += row.bold.length;
        for (const kind of row.kinds) seen.kinds.add(kind.replace(/\d+$/, ""));
        for (const p of row.hidden) if (!model.hidden.has(p)) failures.push(tag + "：第 " + row.line + " 行隐藏了树外字符 " + JSON.stringify(doc[p]) + "@" + p);
        for (const p of row.bold) if (!model.bold.has(p)) failures.push(tag + "：第 " + row.line + " 行字符 " + JSON.stringify(doc[p]) + "@" + p + " 加粗但不在 StrongEmphasis / 标题 / 表头里");
        for (const kind of row.kinds) if (!kindAllowed(kind, model.lineKinds[row.line] ?? new Set())) failures.push(tag + "：第 " + row.line + " 行结构类 " + kind + " 在树里没有对应节点");
        if (row.markers > 0 && !(model.lineKinds[row.line] ?? new Set()).has("cm-lp-list")) failures.push(tag + "：第 " + row.line + " 行有 marker widget 但不是列表项");
      }
      const sigAll = JSON.stringify(lines.filter((row) => !model.revealLines.has(row.line)).map((row) => [row.line, row.kinds, row.markers]));
      if (signature === null) signature = sigAll;
      else if (sigAll !== signature) failures.push(tag + "：结构签名随光标变化 " + sigAll + " vs " + signature);
    }
  }
  expect(seen.hidden, "读到的隐藏字符总数").toBeGreaterThan(0);
  expect(seen.markers, "读到的 marker widget 总数").toBeGreaterThan(0);
  expect(seen.bold, "读到的加粗字形总数").toBeGreaterThan(0);
  for (const kind of ["cm-lp-list-line", "cm-lp-h"]) expect([...seen.kinds], "读到的结构行类").toContain(kind);
  expect(failures.slice(0, 12), failures.length + " 处违例").toEqual([]);
});

/** F1 的真键盘格：非结构行（已知边界 8 之外的形态）× 光标在行尾 / 内容起点 × Enter / Backspace。 */
const F1_DOCS = ["para\n1. ", "para\n2. x", "para\n+ ", "- a\n  1. ", "- a\n  2. x", "> para\n> 1. ", "> - a\n>   2. x"] as const;

function letterTwin(doc: string): string {
  const lineFrom = doc.lastIndexOf("\n") + 1;
  const line = doc.slice(lineFrom);
  const m = /^((?:> ?)*[ \t]*)(\d+[.)]|[-+*])/.exec(line);
  if (!m) throw new Error("fixture 不是 marker 形文本：" + JSON.stringify(doc));
  const from = lineFrom + m[1].length;
  return doc.slice(0, from) + "a".repeat(m[2].length) + doc.slice(from + m[2].length);
}

async function readState(page: Page): Promise<{ doc: string; head: number }> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return { doc: view.state.doc.toString(), head: view.state.selection.main.head };
  });
}

test("守门 F1（真键盘）：非结构行上 Enter / Backspace 与同位置普通字母逐字节相同", async ({ page }) => {
  test.setTimeout(180_000);
  const failures: string[] = [];
  let compared = 0;
  for (const doc of F1_DOCS) {
    const twin = letterTwin(doc);
    const lineFrom = doc.lastIndexOf("\n") + 1;
    const content = lineFrom + (/^((?:> ?)*[ \t]*(?:\d+[.)]|[-+*])[ \t])/.exec(doc.slice(lineFrom))?.[1].length ?? 0);
    for (const caret of [...new Set([doc.length, content])]) {
      for (const key of ["Enter", "Backspace"] as const) {
        const results: Array<{ doc: string; head: number }> = [];
        for (const source of [doc, twin]) {
          await open(page, source);
          await setCaret(page, caret);
          await page.keyboard.press(key);
          await page.waitForTimeout(30);
          results.push(await readState(page));
        }
        compared += 1;
        const [real, other] = results;
        // 字母对照的结果把字母换回 marker 后应与真实结果逐字节相同。
        const markerText = /^((?:> ?)*[ \t]*)(\d+[.)]|[-+*])/.exec(doc.slice(lineFrom))![2];
        const restore = (text: string) => {
          const at = text.indexOf("a".repeat(markerText.length), lineFrom);
          return at < 0 ? text : text.slice(0, at) + markerText + text.slice(at + markerText.length);
        };
        if (real.doc !== restore(other.doc) || real.head !== other.head) {
          failures.push(JSON.stringify(doc) + " " + key + "@" + caret + "：" + JSON.stringify(real) + " vs 字母 " + JSON.stringify(other));
        }
      }
    }
  }
  expect(compared, "对拍格数（7 种形态，行尾与内容起点重合时去重）").toBe(20);
  expect(failures, failures.length + " 格不同").toEqual([]);
});
