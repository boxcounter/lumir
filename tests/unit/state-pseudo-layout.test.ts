// CSS 静态防线：状态伪类 / 状态 class / 状态属性规则不得声明会改变盒几何的属性
// （fix-eink-focus-shift-dec16；audit-state-layout-dec17 扩展到 class / 属性）。
//
// 缺陷：eink 在 :focus-within / :focus / :hover 里把 border-width 从 1px 加到 1.6px。
// WebKit DPR2 把 1.6px 取整成 1.5px，composer 盒高 +1px 并带动整块上移；Chromium DPR1
// 的视觉门禁把 1.6px 折成 1px，看不见这类回归。因此把判据放在样式源上：凡带状态的选择器，
// 其声明的属性不得影响布局几何——加粗请用 box-shadow / outline（不占盒尺寸）。
//
// 覆盖 scope：状态伪类（:focus / :focus-within / :focus-visible / :hover / :active），以及
// 状态 class / 属性（.is-* / [aria-pressed|selected|checked|expanded|current] / [data-activity]，
// audit-state-layout-dec17 扩展）。状态本身就是布局变化（折叠、显隐、换行模式、行内编辑）的
// 规则逐条登记在 CLASS_STATE_LAYOUT_ALLOW：键是精确选择器，只豁免列出的属性，并写理由；
// 新增未登记的状态规则改布局属性一律判红。
//
// 判据自身的区分度测试在文件末尾逐条做反向必红。

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseCss, type CssRule } from "./css-rules.ts";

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

const STATE_CLASS =
  /\.is-[a-z][\w-]*|\[aria-(?:pressed|selected|checked|expanded|current)\b|\[data-activity\b/;

interface LayoutException {
  readonly props: readonly string[];
  readonly reason: string;
}

// 状态 class / 属性规则的显式例外：键是规范化选择器（空白折成单空格），只豁免 props 列出的
// 布局属性；同一选择器将来新增别的布局属性仍判红。每条都写理由；选择器或任一所列属性不再
// 被判红时由「无僵尸条目」测试报出，迫使删掉这条豁免。
// 依据 audit-state-layout-dec17 的逐条审计：状态本身即布局变化 / 不在原位切换 / 固定盒内变化 /
// 随状态整体换内容归 B 类；需产品裁决的 C 类注明「暂豁免」，A 类缺陷不在此表豁免。
const CLASS_STATE_LAYOUT_ALLOW = new Map<string, LayoutException>([
  [".lumir-hp-toggle[data-activity=\"idle\"] .lumir-hp-toggle-dot", { props: ["display"], reason: "活动圆点绝对定位、border-box 固定 6×6，显隐不进流" }],
  [".lumir-hp-toggle:not([data-activity]) .lumir-hp-toggle-dot", { props: ["display"], reason: "同上" }],
  [".lumir-hp-toggle[data-activity=\"inflight\"] .lumir-hp-toggle-dot", { props: ["border"], reason: "同上（描边在固定盒内）" }],
  [".lumir-hp-table.is-wrapped", { props: ["table-layout", "width"], reason: "表格换行模式：状态本身就是布局变化" }],
  [".lumir-hp-table.is-wrapped th", { props: ["overflow-wrap", "vertical-align"], reason: "同上" }],
  [".lumir-hp-table.is-wrapped td", { props: ["overflow-wrap", "vertical-align"], reason: "同上" }],
  [".lumir-hp-script-compact-net.is-risk", { props: ["font-weight"], reason: "脚本授权范围在创建时定死（联网 / 离线两套摘要），不原位切换" }],
  [":root[data-theme=\"eink\"] .lumir-hp-perm-mark.is-off", { props: ["font-weight"], reason: "切到「无沙箱」时文字本身改变；加粗是 eink 第二通道" }],
  [".lumir-hp-ctx.is-warn", { props: ["font-weight"], reason: "等宽字体加粗不改字形步进" }],
  [".lumir-hp-copy.is-copied", { props: ["width", "padding", "white-space"], reason: "「已复制」反馈会临时撑宽：审计 C 类，待产品裁决，本 change 不修，暂豁免" }],
  [".lumir-hp-copy.is-copied::before", { props: ["left", "right", "width"], reason: "同上（底板随反馈宽度铺满）" }],
  [".lumir-hp-composer-box.is-expanded .lumir-hp-composer", { props: ["height"], reason: "composer 展开 / 收起：状态本身就是高度切换（40% ↔ 80%）" }],
  [".lumir-hp-composer.is-empty::before", { props: ["position", "top", "left"], reason: "空态占位提示：绝对定位，不进流" }],
  [".lumir-tp.is-collapsed .lumir-tp-list", { props: ["display"], reason: "折叠 / 展开" }],
  [".lumir-tp-plan-item.is-in_progress .lumir-tp-plan-text", { props: ["font-weight"], reason: "计划步骤进行中加粗：折行边界可能多一行：审计 C 类，待产品裁决，本 change 不修，暂豁免" }],
  [".lumir-tp-run.is-waiting .lumir-tp-state", { props: ["font-weight"], reason: "运行状态切换同时换状态文字，宽度变化来自内容" }],
  [".lumir-tp-run.is-partial .lumir-tp-state", { props: ["font-weight"], reason: "同上" }],
  [".lumir-tp-run.is-failed .lumir-tp-state", { props: ["font-weight"], reason: "同上" }],
  [".lumir-tp-run.is-stopped .lumir-tp-state", { props: ["font-weight"], reason: "同上" }],
  [".lumir-hp-tool-row.is-pointer .lumir-hp-tool-text", { props: ["display", "gap"], reason: "在跑 run 只留只读指针行，终态恢复完整工具行（内容与结构随状态整体替换）" }],
  [".lumir-hp-sesspop-row.is-current .lumir-hp-sesspop-name", { props: ["font-weight"], reason: "名称 flex 增长 + 省略号：加粗只改截断点，不推邻居" }],
  [".lumir-hp-sesspop-row.is-waiting .lumir-hp-sesspop-st", { props: ["font-weight"], reason: "状态切换同时换状态文字，宽度变化来自内容" }],
  [".lumir-hp-sesspop-row.is-unread .lumir-hp-sesspop-st", { props: ["font-weight"], reason: "同上" }],
  [".lumir-hp-sesspop-row.is-queued .lumir-hp-sesspop-ic", { props: ["font-weight"], reason: "状态切换同时换图标 / 状态文字，宽度变化来自内容" }],
  [".lumir-hp-sesspop-row.is-queued .lumir-hp-sesspop-st", { props: ["font-weight"], reason: "同上" }],
  [".lumir-set-banner.is-danger", { props: ["border-left-width"], reason: "色调变体：横幅按色调创建，不原位切换" }],
  [".lumir-set-banner-slot.is-sticky", { props: ["position", "top", "display"], reason: "粘顶容器：横幅出现时才挂，属布局事件" }],
  [".tab.is-dirty:not(.is-readonly)", { props: ["min-width"], reason: "只改收缩下限，为 dirty 点预留；空间充足时不生效" }],
  [".tab.is-readonly", { props: ["min-width"], reason: "同上（只读锁）" }],
  [".tab.is-dirty.is-readonly", { props: ["min-width"], reason: "同上（组合态）" }],
  [".tab.is-pinned:not(.is-dirty)", { props: ["min-width"], reason: "只改收缩下限，为 pin 图标（10 + gap 5）预留；pin 切换本身会多一枚图标" }],
  [".tab.is-pinned.is-dirty", { props: ["min-width"], reason: "同上（组合态）" }],
  [".tabstrip.is-cmd-held .tab-cmd-index", { props: ["display"], reason: "序号绝对定位于既有左内边距，不进流" }],
  [".cron-ic.is-wait::before", { props: ["width", "height", "border"], reason: "cron 状态图标伪元素：border-box 固定 7×7，父级固定 14×19，线宽只在盒内" }],
  [".cron-ic.is-next::before", { props: ["width", "height", "border"], reason: "同上" }],
  [".cron-ic.is-off::before", { props: ["width", "height", "border"], reason: "同上" }],
  [".cron-ic.is-run::before", { props: ["width", "height"], reason: "同上（实心点只用底色）" }],
  [".cron-ic.is-unfinished::before", { props: ["width", "height", "border"], reason: "同上" }],
  [":root[data-theme=\"eink\"] .cron-ic.is-wait::before", { props: ["border-width"], reason: "同上（eink 线宽在 border-box 内）" }],
  [":root[data-theme=\"eink\"] .cron-ic.is-next::before", { props: ["border-width"], reason: "同上（eink 线宽在 border-box 内）" }],
  [":root[data-theme=\"eink\"] .cron-ic.is-off::before", { props: ["border-width"], reason: "同上（eink 线宽在 border-box 内）" }],
  [":root[data-theme=\"eink\"] .cron-ic.is-unfinished::before", { props: ["border-width"], reason: "同上（eink 线宽在 border-box 内）" }],
  [".app-shell.is-sidebar-hidden", { props: ["grid-template-columns"], reason: "侧栏显隐" }],
  [".app-shell.is-sidebar-hidden .pane-filetree", { props: ["display"], reason: "同上" }],
  [".app-shell.is-sidebar-hidden .titlebar-traffic", { props: ["width"], reason: "同上" }],
  [".app-shell.is-sidebar-hidden .sidebar-divider", { props: ["display"], reason: "同上" }],
  [".lumir-set-banner.is-danger > :first-child::before", { props: ["font-weight", "margin-right"], reason: "同上（错误前缀）" }],
  [".ft-row.is-current", { props: ["font-weight"], reason: "行宽 100%、名称 flex:1 + 省略号；行盒与名称盒不变" }],
  [".lumir-bindings-capture-state.is-waiting", { props: ["padding-bottom", "border-bottom"], reason: "等待态与已捕获态是两套内容，属内容切换" }],
  [":root[data-theme=\"eink\"] .lumir-bindings-scope-button.is-selected", { props: ["border-width", "font-weight"], reason: "中文标签实测 Δ0，但写法同形潜在位移：审计 C 类，待产品裁决，本 change 不修，暂豁免" }],
  [".lumir-bindings-key.is-unbound", { props: ["border"], reason: "静态数据变体（命令是否有键），非交互切换；常态同为 1px" }],
  [":root[data-theme=\"eink\"] .lumir-bindings-key.is-unbound", { props: ["border-width"], reason: "同上" }],
  [".cm-lp-table.is-wrapped", { props: ["grid-template-columns", "inline-size"], reason: "表格换行模式" }],
  [".cm-lp-table.is-wrapped .cm-lp-table-cell", { props: ["min-inline-size"], reason: "同上" }],
  [".cm-lp-table.is-wrapped .cm-lp-table-row:not(:first-child) .cm-lp-table-cell[aria-colindex=\"1\"]", { props: ["white-space"], reason: "同上" }],
  [".lumir-toc-item.is-current", { props: ["font-weight"], reason: "块级行、固定高、省略号、无同行邻居；盒不变" }],
  [".vault-row.is-current .vault-row-name", { props: ["font-weight"], reason: "邻居不动，只改省略号截断点约 3px：审计 C 类，待产品裁决，本 change 不修，暂豁免" }],
  [".vault-row-activity[data-activity=\"inflight\"]", { props: ["border"], reason: "border-box 固定 6×6，描边在盒内" }],
  [".ft-row.is-editing", { props: ["height", "min-height"], reason: "进入行内改名：错误句需要第二行，属布局事件" }],
]);

// 标签激活字重（.tab.is-active { font-weight }）是「已预留宽度」的条件例外：只有同名、同激活
// 字重的 .tab-name::after 占位规则在场时才认可（激活切换前后标签宽不变）。占位不在时仍按违规
// 报出——产品修好前不能提前把 .tab.is-active 的字重缺陷从失败清单里抹掉。
const TAB_ACTIVE_SELECTOR = ".tab.is-active";
const TAB_NAME_RESERVATION_SELECTOR = ".tab-name::after";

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

function tabWeightReserved(rules: CssRule[]): boolean {
  const active = rules.find((rule) => rule.selectors.includes(TAB_ACTIVE_SELECTOR));
  const activeWeight = active?.decls.find((decl) => decl.prop.toLowerCase() === "font-weight")?.value;
  if (activeWeight === undefined) return false;
  return rules.some((rule) => {
    if (!rule.selectors.includes(TAB_NAME_RESERVATION_SELECTOR)) return false;
    const content = rule.decls
      .find((decl) => decl.prop.toLowerCase() === "content")
      ?.value.replace(/\s+/g, "");
    const weight = rule.decls.find((decl) => decl.prop.toLowerCase() === "font-weight")?.value;
    return content === "attr(data-label)" && weight === activeWeight;
  });
}

function auditClassStateCss(
  css: string,
  source: string,
  allow: ReadonlyMap<string, LayoutException> = CLASS_STATE_LAYOUT_ALLOW,
): Violation[] {
  const rules = parseCss(css, source);
  const reserved = tabWeightReserved(rules);
  const out: Violation[] = [];
  for (const rule of rules) {
    for (const raw of rule.selectors) {
      const selector = raw.replace(/\s+/g, " ").trim();
      if (!STATE_CLASS.test(selector)) continue;
      const exception = allow.get(selector);
      for (const decl of rule.decls) {
        const prop = decl.prop.toLowerCase();
        if (!LAYOUT_PROPS.has(prop)) continue;
        if (exception?.props.includes(prop)) continue;
        if (selector === TAB_ACTIVE_SELECTOR && prop === "font-weight" && reserved) continue;
        out.push({ source, selector, prop, value: decl.value });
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

test("src/**/*.css：状态 class / 属性规则不得声明布局属性（白名单之外）", () => {
  const problems = cssFiles(path.join(root, "src")).flatMap((file) =>
    auditClassStateCss(readFileSync(file, "utf8"), path.relative(root, file)),
  );
  assert.equal(problems.length, 0, `状态 class / 属性切换会移动布局；改用 box-shadow / outline / 同字重占位等不占盒尺寸的写法，或（状态本身就是布局变化时）登记进 CLASS_STATE_LAYOUT_ALLOW 并写理由（只列该选择器那几个属性）：\n${format(problems)}`);
});

test("状态 class 白名单无僵尸条目：每个豁免选择器仍在，且所列属性仍会被无豁免判红", () => {
  const rawProblems = cssFiles(path.join(root, "src")).flatMap((file) =>
    auditClassStateCss(readFileSync(file, "utf8"), path.relative(root, file), new Map()),
  );
  const flagged = new Set(rawProblems.map((v) => `${v.selector} :: ${v.prop}`));
  for (const [selector, exception] of CLASS_STATE_LAYOUT_ALLOW) {
    assert.equal(selector, selector.replace(/\s+/g, " ").trim(), `豁免键必须是规范化选择器：${selector}`);
    assert.ok(STATE_CLASS.test(selector), `豁免键必须是状态 class / 属性选择器：${selector}`);
    assert.ok(!selector.includes("*"), `不接受通配选择器豁免：${selector}`);
    assert.ok(exception.reason.trim().length > 0, `豁免必须写理由：${selector}`);
    assert.ok(exception.props.length > 0, `豁免必须列出属性：${selector}`);
    for (const prop of exception.props) {
      assert.ok(LAYOUT_PROPS.has(prop), `豁免了非布局属性：${selector} { ${prop} }`);
      assert.ok(flagged.has(`${selector} :: ${prop}`), `僵尸豁免（当前已无对应违规），请删掉该属性或整条：${selector} { ${prop} }`);
    }
  }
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

// ── 状态 class 判据的反向必红 ──────────────────────────────────────────────

const CLASS_RED_CASES: Array<{ name: string; css: string; prop: string }> = [
  { name: ".is-* 加粗", css: ".tab-x.is-active { font-weight: 600; }", prop: "font-weight" },
  { name: "eink 下 .is-* 改线宽", css: ':root[data-theme="eink"] .b.is-selected { border-width: 1.4px; }', prop: "border-width" },
  { name: "aria-pressed 改线宽", css: '.c[aria-pressed="true"] { border-width: 2px; }', prop: "border-width" },
  { name: "aria-selected 改高度", css: '.e[aria-selected="true"] { height: 20px; }', prop: "height" },
  { name: "aria-checked 改宽度", css: '.f[aria-checked="true"] { width: 20px; }', prop: "width" },
  { name: "aria-expanded 改尺寸", css: '.g[aria-expanded="true"] { min-height: 20px; }', prop: "min-height" },
  { name: "aria-current 改字重", css: '.h[aria-current="true"] { font-weight: 600; }', prop: "font-weight" },
  { name: "data-activity 改尺寸", css: '.d[data-activity="inflight"] { width: 8px; }', prop: "width" },
  { name: "白名单选择器的近似变体不豁免", css: ".lumir-tp.is-collapsed .lumir-tp-list-extra { display: none; }", prop: "display" },
  { name: "白名单选择器的未列属性仍判红", css: ".lumir-hp-copy.is-copied { border-width: 2px; }", prop: "border-width" },
];

for (const rc of CLASS_RED_CASES) {
  test(`反向必红（状态 class / 属性）：${rc.name}`, () => {
    const vs = auditClassStateCss(rc.css, "fixture.css");
    assert.ok(vs.some((v) => v.prop === rc.prop), `应判红 ${rc.prop}：${JSON.stringify(vs)}`);
  });
}

test("反向对照（状态 class / 属性）：paint-only 写法与非状态选择器不误报", () => {
  const css = [
    ".a.is-active { box-shadow: 0 0 0 0.4px var(--border); color: var(--text); background: var(--sel); text-shadow: 0.4px 0 0 currentColor; }",
    '.b[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--accent); }',
    ':root[data-theme="eink"] .c { border-width: 2px; }',
    ".d-isolated { width: 10px; }",
  ].join("\n");
  assert.deepEqual(auditClassStateCss(css, "fixture.css"), []);
});

test("反向必红：标签激活字重没有同名占位时仍判红", () => {
  const css = ".tab.is-active { font-weight: var(--fw-medium); }";
  assert.deepEqual(
    auditClassStateCss(css, "fixture.css").map((v) => `${v.selector} { ${v.prop} }`),
    [".tab.is-active { font-weight }"],
  );
});

test("反向对照：.tab-name::after 同名字重占位在场时，标签激活字重不算违规", () => {
  const css = [
    ".tab.is-active { font-weight: var(--fw-medium); }",
    ".tab-name::after { content: attr(data-label); height: 0; font-weight: var(--fw-medium); }",
  ].join("\n");
  assert.deepEqual(auditClassStateCss(css, "fixture.css"), []);
});

test("反向必红：占位字重或 content 对不上时不认可宽度预留", () => {
  const wrongWeight = [
    ".tab.is-active { font-weight: var(--fw-medium); }",
    ".tab-name::after { content: attr(data-label); height: 0; font-weight: 700; }",
  ].join("\n");
  assert.equal(auditClassStateCss(wrongWeight, "fixture.css").length, 1);
  const wrongContent = [
    ".tab.is-active { font-weight: var(--fw-medium); }",
    ".tab-name::after { content: attr(data-other); height: 0; font-weight: var(--fw-medium); }",
  ].join("\n");
  assert.equal(auditClassStateCss(wrongContent, "fixture.css").length, 1);
});
