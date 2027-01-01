// 改文档事务的 userEvent 词表对账（change propose-table-selection-shape-dec09 评审 r1-delta / r1-delta2；合同 editor-live-preview「cell 矩形
// 选区上的编辑」的事务层兜底段）：cell 矩形上的兜底只拦用户直接输入族（src/rect-guard.ts 的 DIRECT_INPUT_EVENTS）。本约束只覆盖
// **带 userEvent 的改文档事务**——不带 userEvent 的改文档事务不经兜底的 userEvent 判定、本测试也扫不到，MUST 带 rectEdit / appRewrite
// annotation 或在允许清单登记（见 spec 兜底段）。带 userEvent 的新增改文档命令 MUST 先问形状，或以直接输入族派发；两样都不是的，
// MUST 在下面的允许清单里登记理由。本测试扫 src/** 里写在 `userEvent` 上与传给编辑落点函数（deleteRange / killRange / applyShapeEdit）
// 的事件名，未归类即红、清单里的僵尸条目也红。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DIRECT_INPUT_EVENTS } from "../../src/rect-guard.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** 既不问形状、也不用直接输入族的改文档事件名：每条写明为什么不会按跨隐藏管道符的源码区间改表。 */
const ALLOW: Record<string, string> = {
  "input.rewrite": "改名对账（applySessionChanges）：应用改写，带 appRewrite；只替换链接目标文本，不碰管道符",
  "input.yank": "⌃Y：applyShapeEdit 先问形状，矩形 / 组合上按粘贴口径交给矩形编辑核；线性形状按（归一后的）线性选区",
  "input": "grid Enter / 自动缩进（src/enter-indent.ts）：与 grid 表相交的非空选区只消费、不写文档",
  "input.indent": "TAB 列表缩进：行集只写列表行，表格行从不进行集",
  "input.outdent": "SHIFT+TAB 列表凸排：同上",
  "move.transpose": "⌃T：有选区时不动文档；折叠光标在 cell 内按内容区钳，不跨隐藏管道符",
  "input.card-insert": "harness composer 的卡片插入：composer 不是 md 编辑器、没有表格",
  "input.card-remove": "harness composer 的卡片移除：同上",
  "input.skill": "harness composer 的 Skill 插入：同上",
  "input.path-mention": "harness composer 的 @ 路径插入（change add-harness-at-path-jan01）：同上，composer 没有表格",
  "input.replace": "文件内搜索「替换」（change add-in-file-replace-dec19）：用户显式触发的字面替换，只改匹配区间、不碰管道符；与矩形选区形状无关（R3 直接替换当前 / 下一处）",
  "input.replace.all": "文件内搜索「全部替换」（change add-in-file-replace-dec19）：用户显式触发的整文档字面替换，单事务；只改匹配区间，范围与选区形状无关（R4）",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return name === "bindings" ? [] : walk(p);
    return name.endsWith(".ts") ? [p] : [];
  });
}

function eventNames(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const EVENT = /"((?:input|delete|move|select)(?:\.[a-z][a-z-]*)*)"/g;
  for (const file of walk(path.join(root, "src"))) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/userEvent|deleteRange\(|killRange\(|applyShapeEdit\(/.test(line)) return;
      for (const m of line.matchAll(EVENT)) {
        const at = path.relative(root, file) + ":" + (i + 1);
        found.set(m[1], [...(found.get(m[1]) ?? []), at]);
      }
    });
  }
  return found;
}

const isDirect = (name: string) => DIRECT_INPUT_EVENTS.some((e) => name === e || name.startsWith(e + "."));
// 只改选区的 move 事件按**确切名**列出（不按 move.* 前缀放行）：CM 的 moveLineUp / moveLineDown 用 `move.line` 改文档，
// 前缀放行会把它误判成只改选区（评审 r1-delta R3-P3-2）。select / select.* 恒只改选区（CM 从不用它改文档）。
const SELECTION_ONLY_MOVES = new Set([
  "move",
  "move.char.backward",
  "move.char.forward",
  "move.line.down",
  "move.line.end",
  "move.line.start",
  "move.line.up",
]);
const isSelectionOnly = (name: string) => name === "select" || name.startsWith("select.") || SELECTION_ONLY_MOVES.has(name);

test("改文档的 userEvent 都归了类：直接输入族 / 只改选区 / 允许清单（带理由），未归类即红", () => {
  const found = eventNames();
  assert.ok(found.size > 10, "扫描器至少应找到十余个事件名（找到 " + found.size + "）");
  const unclassified = [...found].filter(([name]) => !isDirect(name) && !isSelectionOnly(name) && !(name in ALLOW));
  assert.deepEqual(unclassified.map(([n, at]) => n + " @ " + at.join(", ")), [], "新增的改文档命令须先问形状或用直接输入族；否则在 ALLOW 里登记理由");
});

test("允许清单里没有僵尸条目（每条都还在源码里出现）", () => {
  const found = eventNames();
  assert.deepEqual(Object.keys(ALLOW).filter((name) => !found.has(name)), []);
});

test("扫描器反向输入：一行写着新事件名的源码会被判为未归类", () => {
  const line = 'view.dispatch({ changes, userEvent: "input.format" });';
  const names = [...line.matchAll(/"((?:input|delete|move|select)(?:\.[a-z][a-z-]*)*)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["input.format"]);
  assert.equal(isDirect("input.format") || isSelectionOnly("input.format") || "input.format" in ALLOW, false);
});

test("move.line（CM moveLineUp / moveLineDown 改文档）不被误判成只改选区", () => {
  assert.equal(isSelectionOnly("move.line"), false);
  assert.equal(isSelectionOnly("move.line.down"), true);
  assert.equal(isSelectionOnly("move.line.start"), true);
});
