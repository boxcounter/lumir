// 显露消费者的按压快照守卫（change fix-reveal-press-snapshot-dec14）。
//
// 合同：openspec/specs/editor-live-preview/spec.md「live preview 装饰层」的 M259 段——
// 按压期间的落点判定 MUST NOT 跨布局，适用面是**全部选区驱动的显露**。缺陷形态（报告 C1）：
// 公式 / mermaid 在 2026-09 首版后直接读 `state.selection` 决定显露，没接后来的按压快照闸门，
// 而合同的适用面枚举又漏了它们，门禁因此没拦住。
//
// 判据反过来写：`src/preview/**` 里读 EditorState 的 `.selection` 的每一处，MUST 是
// `src/preview/reveal-gate.ts` 本身，或在下面 ALLOWED 里登记为「不决定显露」并写明理由。
// 决定显露的消费者只许经 reveal-gate 的入口（revealSelection / touchesSource / rangeRevealsSource，
// 或转调它们的 lists.ts lineTouchesSelection）拿判据选区；新增一处直读即判红，登记条目在源码里
// 找不到同样判红（僵尸）。定位用「文件 + 所属函数 + 次数」，不用行号。
//
// replace 构造一侧的对账在 tests/unit/replace-widget-registry.test.ts 的 `pressSnapshot` 栏。

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const GATE = "src/preview/reveal-gate.ts";

/** 不决定显露的直读：key = `文件 · 所属函数`，值 = 次数 + 理由。 */
const ALLOWED: Record<string, { count: number; reason: string }> = {
  "src/preview/frontmatter.ts · normalizeFrontmatterCaret": { count: 1, reason: "读空光标是否落在块边界以规范化光标位置；是否已显露仍经 touchesSource 判" },
  "src/preview/lists.ts · compositionend": { count: 1, reason: "组合结束后把最终 head 交给 compositionSettled 恢复列表，不判显露" },
  "src/preview/livePreview.ts · WikilinkWidget.toDOM": { count: 1, reason: "只读会话点击前记下选区，手势结束后原样还原；不判显露" },
  "src/preview/livePreview.ts · WikilinkWidget.toDOM.restoreSelection": { count: 1, reason: "同上：比较当前选区与按下前选区，决定是否还原" },
  "src/preview/livePreview.ts · tableFullscreenTarget.table": { count: 1, reason: "命令目标：光标所在表格（全屏命令），不判显露" },
  "src/preview/livePreview.ts · blockCopyTarget": { count: 1, reason: "命令目标：光标所在表格 / 代码块（块复制命令），不判显露" },
  "src/preview/livePreview.ts · focusBlockScroll.at": { count: 1, reason: "命令目标：光标所在块的横滚容器（聚焦命令），不判显露" },
  "src/preview/livePreview.ts · livePreview.mouseup": { count: 2, reason: "抬起时的空 cell 落点补正与语法包裹外扩：改写选区本身，并与解冻同事务；不判显露" },
  "src/preview/livePreview.ts · livePreview.focusin.anchor": { count: 1, reason: "横滚容器获焦时把 CM 选区写回 DOM 选区，不判显露" },
  "src/preview/livePreview.ts · livePreview.focusin.head": { count: 1, reason: "同上" },
  "src/preview/livePreview.ts · collectSyntaxDecorations.enter": {
    count: 1,
    reason: "行内代码药丸的选中段换底色（M295 pushInlineCodeMarks）：只改颜色不改布局，且须与活选区带同步；不撤隐藏、不显露源码",
  },
};

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function ownerOf(node: ts.Node): string {
  const names: string[] = [];
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isClassDeclaration(n)) && n.name && ts.isIdentifier(n.name)) names.unshift(n.name.text);
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer) || ts.isCallExpression(n.initializer))) names.unshift(n.name.text);
    else if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) names.unshift(n.name.text);
  }
  return names.join(".") || "(module)";
}

/** `<…state>.selection` / `<…State>.selection`：读 EditorState 的活选区（含 tr.startState / update.state）。 */
function isStateSelection(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== "selection") return false;
  const e = node.expression;
  const last = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "";
  return /(^s|S)tate$/.test(last);
}

export function scanDirectReads(sources: { file: string; text: string }[], includeGate = false): Map<string, number> {
  const hits = new Map<string, number>();
  for (const { file, text } of sources) {
    if (file === GATE && !includeGate) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node: ts.Node): void => {
      if (isStateSelection(node)) {
        const key = `${file} · ${ownerOf(node)}`;
        hits.set(key, (hits.get(key) ?? 0) + 1);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return hits;
}

function previewSources(): { file: string; text: string }[] {
  return files(path.join(root, "src/preview")).map((f) => ({ file: path.relative(root, f).replaceAll("\\", "/"), text: readFileSync(f, "utf8") }));
}

function problems(hits: Map<string, number>): string[] {
  const out: string[] = [];
  for (const [key, count] of hits) {
    const allowed = ALLOWED[key];
    if (!allowed) out.push(`未登记的选区直读（决定显露的消费者必须走 ${GATE} 的入口；确不决定显露则登记到 ALLOWED 并写理由）：${key} ×${count}`);
    else if (allowed.count !== count) out.push(`登记次数不符：${key} 登记 ${allowed.count}、源码 ${count}`);
  }
  for (const key of Object.keys(ALLOWED)) if (!hits.has(key)) out.push(`僵尸登记（源码里已无此直读）：${key}`);
  return out;
}

test("src/preview 的选区直读全部登记为「不决定显露」，显露消费者只经 reveal-gate", () => {
  const found = problems(scanDirectReads(previewSources()));
  assert.deepEqual(found, [], found.join("\n"));
});

test("反向输入：新增的直读（含 tr.startState / view.state / 解构前的 state）判红，reveal-gate 本身不计", () => {
  const hits = scanDirectReads([
    { file: "src/preview/new-widget.ts", text: "export function newWidgetSet(state) { return !state.selection.ranges.some((r) => r.from < 1); }" },
    { file: "src/preview/new-plugin.ts", text: "export const p = { update(u) { return u.view.state.selection.main.head + u.startState.selection.main.head; } };" },
    { file: GATE, text: "export function revealSelection(state) { return state.selection; }" },
    { file: "src/preview/ok.ts", text: "export function ok(state, draft) { return touchesSource(state, 0, 1) || draft.selection; }" },
  ]);
  assert.deepEqual([...hits.entries()].sort(), [
    ["src/preview/new-plugin.ts · update", 2],
    ["src/preview/new-widget.ts · newWidgetSet", 1],
  ]);
  assert.equal(problems(hits).filter((p) => p.startsWith("未登记的选区直读")).length, 2);
});

test("反向输入：僵尸登记与次数漂移判红", () => {
  const live = scanDirectReads(previewSources());
  const [first] = [...live.keys()];
  const shrunk = new Map(live);
  shrunk.delete(first);
  assert.ok(problems(shrunk).some((p) => p.startsWith("僵尸登记") && p.includes(first)));
  const bumped = new Map(live).set(first, (live.get(first) ?? 0) + 1);
  assert.ok(problems(bumped).some((p) => p.startsWith("登记次数不符")));
});
/** reveal-gate 自身：活选区只许在两处读——revealSelection（窗口外回落到活选区）与 beginPointerPress（冻快照）。
 *  再出现一个读活选区的导出函数（例如修前的 `shapeRevealSelection`：只剪形状、不取快照），就是给消费者开了绕开快照的后门。 */
const GATE_READS = new Map([
  [`${GATE} · revealSelection`, 1],
  [`${GATE} · beginPointerPress`, 1],
]);

export function gateProblems(text: string): string[] {
  const hits = scanDirectReads([{ file: GATE, text }], true);
  const out: string[] = [];
  for (const [key, count] of hits) if (GATE_READS.get(key) !== count) out.push(`reveal-gate 出现快照之外的活选区读取：${key} ×${count}`);
  for (const key of GATE_READS.keys()) if (!hits.has(key)) out.push(`reveal-gate 的快照入口不见了：${key}`);
  return out;
}

test("reveal-gate 只在快照入口读活选区", () => {
  const found = gateProblems(readFileSync(path.join(root, GATE), "utf8"));
  assert.deepEqual(found, [], found.join("\n"));
});

test("反向输入：reveal-gate 新增不取快照的导出函数判红", () => {
  const text = readFileSync(path.join(root, GATE), "utf8") +
    "\nexport function shapeRevealSelection(state) { return state.selection.main.empty ? state.selection : state.selection; }\n";
  assert.deepEqual(gateProblems(text), [`reveal-gate 出现快照之外的活选区读取：${GATE} · shapeRevealSelection ×3`]);
});
