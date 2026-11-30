// 壳层滚动边界的静态合同（change fix-editor-overscroll-shell-nov30）。
//
// 判据是 CSS 文本层的**声明在场与禁则**：真机回弹只能由 WKWebView 的手势保持期像素判，
// 但「阻断声明是否还在」「有没有用 fixed / 全局 hidden 兜底」可以在机器层逐条钉住——
// 前者被删掉时结构视觉的计算值断言会红，这里给出更早、更直接的一层。
//
// 根链阻断：真机 A/B 坐实短文档零滚动范围时
// `.pane` / `.editor-pane .cm-scroller` 的 contain 虽在 wheel 路径上但范围 0、事件仍到
// html/body——根上 `overscroll-behavior: auto` 时 modeline 上移 63 CSS px，改 `none` 后
// 像素 delta 0。所以根的两级（html 与 body）都必须 `none`，不能只靠内层 contain。
//
// 反向必红：删掉 html/body 的 none、删掉 `.pane` / `.editor-pane .cm-scroller` 的
// overscroll-behavior、或给 `.modeline` 加 position: fixed，本文件逐条判红
// （见 tasks 的反向实测记录）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { declValues, parseCss } from "./css-rules.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rules = parseCss(readFileSync(path.join(root, "src/style.css"), "utf8"), "style.css");
const values = (selector: string, prop: string) =>
  declValues(rules, selector, prop).map((entry) => entry.value);

test("根链阻断声明在场：html 与 body 都是 overscroll-behavior: none", () => {
  for (const selector of ["html", "body"]) {
    const found = values(selector, "overscroll-behavior");
    assert.deepEqual(
      found,
      ["none"],
      `${selector} 的 overscroll-behavior 应为 none（缺省 auto 时短文档的越界会传到根），实际 ${JSON.stringify(found)}`,
    );
  }
});

test("阻断声明在场：.pane 与编辑器滚动器都是 overscroll-behavior: contain", () => {
  for (const selector of [".pane", ".editor-pane .cm-scroller"]) {
    const found = values(selector, "overscroll-behavior");
    assert.ok(found.length > 0, `${selector} 缺 overscroll-behavior（越界会继续向根链传播）`);
    assert.deepEqual(found, ["contain"], `${selector} 的 overscroll-behavior 应为 contain，实际 ${JSON.stringify(found)}`);
  }
});

test("modeline 不用 position: fixed 承载（合同否决项）", () => {
  const positions = values(".modeline", "position");
  assert.deepEqual(positions.filter((value) => value === "fixed"), [], `modeline 不得改 fixed，实际 ${JSON.stringify(positions)}`);
});

test("壳层不被全局 overflow 裁切或变成滚动器（合同否决项）", () => {
  for (const selector of ["html", "body", "#app", ".app-shell"]) {
    for (const prop of ["overflow", "overflow-x", "overflow-y"]) {
      for (const value of values(selector, prop)) {
        assert.match(
          value,
          /^(visible|clip)$/,
          `${selector} 的 ${prop} 只能是 visible / clip（合同否决全局 hidden / 滚动器），实际 ${value}`,
        );
      }
    }
  }
});

test("阻断声明不是滚动条声明：两个消费者不持有 scrollbar-width / ::-webkit-scrollbar", () => {
  for (const selector of [".pane", ".editor-pane .cm-scroller"]) {
    assert.deepEqual(values(selector, "scrollbar-width"), [], `${selector} 不得因本 change 获得 scrollbar-width`);
  }
  const webkit = rules.filter((rule) => rule.selector.includes("::-webkit-scrollbar"));
  for (const rule of webkit) {
    assert.ok(
      !rule.selectors.includes(".pane") && !rule.selectors.includes(".editor-pane .cm-scroller"),
      `${rule.selector} 把滚动条声明写到了阻断消费者上`,
    );
  }
});
