// 「拿到覆盖整篇的语法树快照」的共享 helper（M520）。
//
// 坑（两份 finding 钉死，2026-10-12 / 2026-10-13）：`syntaxTree(state)` 读的是 `Language.state`
// 字段在 **state 构造时**定格的快照，不是正在推进的 ParseContext。`LanguageState.init` 给初始
// 解析的预算只有 **20ms 墙钟**；机器有负载（多 worktree 并发）时被抢占超预算，快照就停在文档
// 的一部分。`ensureSyntaxTree` 只推进共享的 ParseContext 并返回 `parse.tree`，**不刷新**这份
// field 快照——于是 `assert.ok(ensureSyntaxTree(...) !== null)` 这条守卫守的是另一棵树：守卫过了，
// 被测函数内部读 `syntaxTree(state)` 仍是半截树（假红，实测并发跑 3/12 红）；节点缺失还会让
// 期望 `null` 的负向断言假绿（跑过但其实没跑）。同一份 `syntaxTreeAvailable` 在快照残缺时也报 true。
//
// 刷新机制：`LanguageState.apply()` 在 `this.tree != this.context.tree` 时拿 `context.tree` 重建
// field——`ensureSyntaxTree` 已把 context.tree 推到全篇，走一次空事务即可让快照跟进。空事务不改
// 文档、不改选区（`tr.changes.empty === true`），且不进撤销栈（history 只在有 changes / effects
// 时记事件）。
//
// 确定性验证（M520 探针：人为让 20ms 预算落空，4000 行列表 doc）：
//   docLen 66889 → 初始快照 14 / ensureSyntaxTree 66889 / 快照仍 14（syntaxTreeAvailable=true）
//                → 空事务后快照 66889
//
// 结论：凡测试里把 state 喂给「读语法树」的代码（src/preview/block-copy、preview/lists、
// preview/links、cell-geometry、list-indent、enter-indent）的地方，都先过这个 helper；
// 不要再写 `ensureSyntaxTree(...) !== null` 当守卫。
//
// 2026-12-08 复发（tests/unit/link-suggest.test.ts 的 1MB 计时用例）：单次
// `ensureSyntaxTree(state, doc.length, 1000)` 在机器忙时 1000ms 预算落空（实测跑到 2291ms），
// 整篇没解析完 → 被测函数读快照 / `syntaxTreeAvailable` 拿到不可用 → 返回 null，断言在
// `trigger?.query` 上静默读到 undefined（当天三次，机器负载下偶发）。所以在**单次墙钟窗口**上
// 等解析完成本身就不可靠：本 helper 改为「分片重试直到完成」——每次时间片至少推进一步
// （`ParseContext.work` 先 `advance()` 再查 deadline），完成与否只取决于累计 CPU，而不是某一次
// 调度窗口；上限只是防解析器卡死无限挂住，触发时判红而不是吞掉。

import assert from "node:assert/strict";
import type { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, language, syntaxTree } from "@codemirror/language";

/** 单次 `ensureSyntaxTree` 的时间片；没完成就换下一片继续（见文件头 2026-12-08 段）。 */
const PARSE_SLICE_MS = 1000;
/**
 * 重试总时限，只作为「解析器卡死」的保险：1MB Markdown 实测整篇约 130ms CPU，30s 墙钟相当于
 * 230 倍争用余量。判据是「累计进度」，不是某一时间片是否够用；走到这里说明解析没在推进。
 */
const PARSE_DEADLINE_MS = 30_000;

/**
 * 把解析推进到文档末尾、刷新 `Language.state` 的 field 快照，返回快照已覆盖整篇的 state。
 *
 * 「完成」按分片重试判，不押在某一次墙钟预算上：每次 `ensureSyntaxTree` 至少推进一步，机器忙时
 * 只是多花几片，不会因为某一窗口被抢占就判解析失败（2026-12-08 的 1MB 用例现场见文件头）。
 *
 * 「快照真的刷新了」用**身份判据**（`syntaxTree(refreshed) === tree`，`tree` 是 context 树），
 * 不是只比长度：对「整篇一个段落」的 Markdown 文档，未刷新的初始残缺快照长度也等于文档长度，
 * 只比长度在无负载时恒真、什么都不判（2026-12-08 评审 r1 P3-1 的变异实测）。`ensureSyntaxTree`
 * 返回非 null 只说明 context 解析到整篇；漏掉空事务刷新时，快照仍是旧树——这正是本 helper 要堵
 * 的「快照 ≠ context」坑。
 */
export function completeTree(state: EditorState): EditorState {
  // 无语言扩展的 state（如纯文本 code 模式的用例：extensions 里没有 language）没有
  // `Language.state` 字段，也不存在可读的快照——原样返回。此时被测代码读 `syntaxTree`
  // 拿到的是空树，红会落在业务断言上，不会被这里静默吞掉。
  if (state.facet(language) === null) return state;
  const full = state.doc.length;
  const deadline = performance.now() + PARSE_DEADLINE_MS;
  let tree = ensureSyntaxTree(state, full, PARSE_SLICE_MS);
  let slices = 1;
  while (tree === null) {
    assert.ok(
      performance.now() < deadline,
      `${slices} 个 ${PARSE_SLICE_MS}ms 时间片 / ${PARSE_DEADLINE_MS}ms 内仍未覆盖整篇（解析器疑似卡死）`,
    );
    tree = ensureSyntaxTree(state, full, PARSE_SLICE_MS);
    slices += 1;
  }
  const refreshed = state.update({}).state;
  assert.equal(
    syntaxTree(refreshed),
    tree,
    "field 快照未刷新到解析结果（快照 ≠ context）——快照长度相等证明不了刷新",
  );
  assert.equal(tree.length, full, "解析结果未覆盖整篇（context 树长度 ≠ 文档长度）");
  return refreshed;
}
