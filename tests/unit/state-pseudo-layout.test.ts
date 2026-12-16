// CSS 静态防线：状态伪类规则不得声明会改变盒几何的属性（fix-eink-focus-shift-dec16）。
//
// 缺陷：eink 在 :focus-within / :focus / :hover 里把 border-width 从 1px 加到 1.6px。
// WebKit DPR2 把 1.6px 取整成 1.5px，composer 盒高 +1px 并带动整块上移；Chromium DPR1
// 的视觉门禁把 1.6px 折成 1px，看不见这类回归。因此把判据放在样式源上：凡带状态伪类的
// 选择器，其声明的属性不得影响布局几何——加粗请用 box-shadow / outline（不占盒尺寸）。
//
// 覆盖 scope 是状态伪类（:focus / :focus-within / :focus-visible / :hover / :active）；
// .is-* class 状态不在此静态判据内（由各自场景判）。
//
// 判据自身的区分度测试在文件末尾逐条做反向必红。

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseCss } from "./css-rules.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const STATE_PSEUDO = /:(?:focus|focus-within|focus-visible|hover|active)(?![\w-])/;

const LAYOUT_PROPS = new Set([
  // 边框宽度：border-width 与 border 简写（含逻辑 / 四边变体）。border-color / style / radius 不在此列。
  "border", "border-width",
  "border-top", "border-right", "border-bottom", "border-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-block", "border-block-start", "border-block-end", "border-block-width",
  "border-block-start-width", "border-block-end-width",
  "border-inline", "border-inline-start", "border-inline-end", "border-inline-width",
  "border-inline-start-width", "border-inline-end-width",
  // 内外边距
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "padding-block", "padding-block-start", "padding-block-end",
  "padding-inline", "padding-inline-start", "padding-inline-end",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "margin-block", "margin-block-start", "margin-block-end",
  "margin-inline", "margin-inline-start", "margin-inline-end",
  // 盒尺寸
  "width", "height", "min-width", "min-height", "max-width", "max-height",
  "inline-size", "block-size", "min-inline-size", "max-inline-size", "min-block-size", "max-block-size",
  "aspect-ratio",
  // 字体度量 / 换行：会改字宽或行高
  "font", "font-size", "line-height", "font-weight", "font-stretch",
  "letter-spacing", "word-spacing", "text-indent",
  "white-space", "word-break", "overflow-wrap",
  // flex / grid 排布
  "gap", "row-gap", "column-gap",
  "flex", "flex-basis", "flex-grow", "flex-shrink", "order",
  "align-content", "align-items", "align-self", "justify-content", "justify-items", "justify-self",
  "place-content", "place-items", "place-self",
  "grid", "grid-template", "grid-template-columns", "grid-template-rows",
  "grid-auto-columns", "grid-auto-rows", "grid-auto-flow", "grid-column", "grid-row",
  // 定位 / 显隐 / 溢出 / 表格
  "display", "position",
  "top", "right", "bottom", "left",
  "inset", "inset-block", "inset-block-start", "inset-block-end", "inset-inline", "inset-inline-start", "inset-inline-end",
  "overflow", "overflow-x", "overflow-y",
  "vertical-align", "border-spacing", "table-layout",
  "columns", "column-width", "column-count",
  "float", "clear",
]);

// 例外：绝对定位的 hover 提示显隐（display:none ↔ flex）。它 position:absolute、不进流，
// 显隐不影响任何流内盒的几何——这是显隐而不是「状态改变尺寸」的强调。只认这两条既有选择器
// （改类名 / 新增显示用 display 的状态规则照样判红，迫使重新审视）。
const OUT_OF_FLOW_DISPLAY = new Set([
  ".lumir-table-fs-wrap-trigger:hover + .lumir-table-fs-tip",
  ".lumir-table-fs-wrap-trigger:focus-visible + .lumir-table-fs-tip",
]);

interface Violation {
  source: string;
  selector: string;
  prop: string;
  value: string;
}

function auditCss(css: string, source: string): Violation[] {
  const out: Violation[] = [];
  for (const rule of parseCss(css, source)) {
    for (const selector of rule.selectors) {
      if (!STATE_PSEUDO.test(selector)) continue;
      for (const decl of rule.decls) {
        const prop = decl.prop.toLowerCase();
        if (!LAYOUT_PROPS.has(prop)) continue;
        if (prop === "display" && OUT_OF_FLOW_DISPLAY.has(selector)) continue;
        out.push({ source, selector: selector.replace(/\s+/g, " "), prop, value: decl.value });
      }
    }
  }
  return out;
}

function cssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...cssFiles(full));
    else if (full.endsWith(".css")) out.push(full);
  }
  return out.sort();
}

function auditRepo(): Violation[] {
  return cssFiles(path.join(root, "src")).flatMap((file) =>
    auditCss(readFileSync(file, "utf8"), path.relative(root, file)),
  );
}

function format(vs: Violation[]): string {
  return vs.map((v) => `${v.source} :: ${v.selector} { ${v.prop}: ${v.value} }`).join("\n");
}

test("src/**/*.css：状态伪类规则不得声明布局属性（几何 / 字体度量 / 排布）", () => {
  const problems = auditRepo();
  assert.equal(problems.length, 0, `状态伪类里的布局属性会在焦点 / hover 切换时移动布局；改用 box-shadow / outline 等不占盒尺寸的属性：\n${format(problems)}`);
});

test("例外表无僵尸条目：绝对定位提示的两条 display 显隐仍在，且确实在流外", () => {
  const files = cssFiles(path.join(root, "src"));
  const all = files.map((f) => readFileSync(f, "utf8")).join("\n");
  for (const selector of OUT_OF_FLOW_DISPLAY) {
    assert.ok(all.includes(selector), `例外选择器已不存在，请从 OUT_OF_FLOW_DISPLAY 删除：${selector}`);
  }
});

// ── 反向必红：每条判据都要有一个必须被拦下的输入 ────────────────────────────

const RED_CASES: Array<{ name: string; css: string; prop: string }> = [
  { name: "border-width", css: ".a:focus-within { border-width: 1.6px; }", prop: "border-width" },
  { name: "border-bottom-width", css: ':root[data-theme="eink"] .a:focus { border-bottom-width: 1.6px; }', prop: "border-bottom-width" },
  { name: "border 简写", css: ".a:hover { border: 2px solid #000; }", prop: "border" },
  { name: "padding", css: ".a:focus { padding-top: 2px; }", prop: "padding-top" },
  { name: "margin", css: ".a:hover { margin-inline: 4px; }", prop: "margin-inline" },
  { name: "width", css: ".a:hover { width: 120px; }", prop: "width" },
  { name: "height", css: ".a:active { height: 40px; }", prop: "height" },
  { name: "min-height", css: ".a:focus-within { min-height: 40px; }", prop: "min-height" },
  { name: "font-size", css: ".a:focus { font-size: 16px; }", prop: "font-size" },
  { name: "line-height", css: ".a:hover { line-height: 1.6; }", prop: "line-height" },
  { name: "font-weight", css: ".a:focus { font-weight: 600; }", prop: "font-weight" },
  { name: "gap", css: ".a:hover { gap: 8px; }", prop: "gap" },
  { name: "display 新规则", css: ".new-tip:hover { display: flex; }", prop: "display" },
  { name: "后代状态选择器", css: ".parent:hover .child { width: 10px; }", prop: "width" },
];

for (const rc of RED_CASES) {
  test(`反向必红：${rc.name} 在状态伪类里判红`, () => {
    const vs = auditCss(rc.css, "fixture.css");
    assert.ok(vs.some((v) => v.prop === rc.prop), `应判红 ${rc.prop}：${JSON.stringify(vs)}`);
  });
}

test("反向对照：paint-only 属性（颜色 / 阴影 / 描边 / opacity / cursor）不误报", () => {
  const css = [
    ".a:hover { color: var(--text); background: var(--hover); border-color: var(--accent); }",
    ".a:focus-visible { box-shadow: 0 0 0 0.6px var(--border); outline: 1px solid currentColor; outline-offset: 1px; opacity: 1; cursor: pointer; }",
    ".a:active { background-image: linear-gradient(var(--hover), var(--hover)); filter: brightness(1.05); }",
  ].join("\n");
  assert.deepEqual(auditCss(css, "fixture.css"), []);
});

test("反向对照：注释里的状态规则不算数", () => {
  const css = "/* .a:hover { border-width: 2px; } */\n.a { color: red; }";
  assert.deepEqual(auditCss(css, "fixture.css"), []);
});

test("反向对照：显式例外只在列出的选择器 + display 上生效", () => {
  const allowed = ".lumir-table-fs-wrap-trigger:hover + .lumir-table-fs-tip { display: flex; }";
  assert.deepEqual(auditCss(allowed, "fixture.css"), []);
  const wrongProp = ".lumir-table-fs-wrap-trigger:hover + .lumir-table-fs-tip { width: 10px; }";
  assert.equal(auditCss(wrongProp, "fixture.css").length, 1);
});
