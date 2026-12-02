// 合同（change refine-list-hanging-indent-dec02）：嵌套列表的内容列按**单位数**递推——
// 顶层项 = 本组 marker 宽；嵌套项 = 父组内容列 + 1 个 marker 宽度单位 + 本组 marker 宽
//（`src/preview/lists.ts` 的 groupContext）。单位 = 当前层标记字号下数字 "0" 的宽度，
// 像素换算在渲染层（`--lp-list-body × unit`），本层只测递推本身。
//
// 为什么断言「绝对递推」而不是「组内一致 / 层级递增」：后两者在 +1 与 +2 两种实现下都成立，
// 对本次改动没有区分度（REVIEW.md「断言等价于子串，没有区分度」条）。`body − width −
// parent.body` 必须恰为 1 个单位——实现退回 +2 时它就是 2，本文件的用例逐条变红。
import { test } from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import type { MarkdownParser } from "@lezer/markdown";
import {
  advanceGroupScan,
  createGroupScan,
  estimateGroup,
  type ListGroup,
} from "../../src/preview/lists.ts";

const parser = (markdownLanguage.parser as MarkdownParser).configure(GFM);
type Node = ReturnType<MarkdownParser["parse"]>["topNode"];

interface Entry {
  readonly list: Node;
  readonly item: Node;
  readonly group: ListGroup;
  readonly parent: Entry | null;
}

const isList = (node: Node) => node.name === "BulletList" || node.name === "OrderedList";

/** 文档序求出每个列表组（祖先组显式传入扫描；嵌套组的 indent 依赖它）。 */
function groupsOf(doc: string): { text: Text; entries: Entry[] } {
  const tree = parser.parse(doc);
  const text = Text.of(doc.split("\n"));
  const entries: Entry[] = [];
  const walk = (node: Node, parent: Entry | null): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (isList(child)) {
        const scan = createGroupScan(child, text, parent ? parent.group : null);
        advanceGroupScan(scan, text, Number.POSITIVE_INFINITY);
        assert.equal(scan.item, null, "组扫描应覆盖全部项");
        const group: ListGroup = {
          width: scan.width,
          body: scan.indent + scan.width,
          depth: scan.depth,
          labels: scan.labels,
        };
        const entry: Entry = { list: child, item: child.firstChild as Node, group, parent };
        entries.push(entry);
        walk(child, entry);
        continue;
      }
      walk(child, parent);
    }
  };
  walk(tree.topNode, null);
  return { text, entries };
}

/** 递推本体 + 区分度判据。返回文档序的组，供用例再断言宽度 / 层级。 */
function assertRecursion(doc: string): Entry[] {
  const { text, entries } = groupsOf(doc);
  assert.equal(text.toString(), doc, "组扫描 MUST NOT 改写文档");
  assert.ok(entries.length > 0, `${JSON.stringify(doc)} 必须解析出列表`);
  for (const entry of entries) {
    const { group, parent } = entry;
    const where = `depth ${group.depth} / width ${group.width}`;
    assert.equal(
      group.body,
      (parent ? parent.group.body + 1 : 0) + group.width,
      `${where}：内容列 = ${parent ? "父内容列 + 1 个单位" : "0"} + 本组 marker 宽`,
    );
    assert.equal(group.depth, parent ? parent.group.depth + 1 : 1, `${where}：深度逐层 +1`);
    if (parent) {
      assert.equal(
        group.body - group.width - parent.group.body,
        1,
        `${where}：父内容列 → 子 marker 左缘 MUST 恰为 1 个 marker 宽度单位`,
      );
    }
  }
  return entries;
}

const byDepths = (entries: Entry[]) => entries.map((entry) => entry.group.depth);
const byWidths = (entries: Entry[]) => entries.map((entry) => entry.group.width);

test("1–4 层 ul：每层递增 1 个单位，深度 1/2/3/4", () => {
  const entries = assertRecursion("- L1\n  - L2\n    - L3\n      - L4");
  assert.deepEqual(byDepths(entries), [1, 2, 3, 4]);
  assert.deepEqual(byWidths(entries), [2, 2, 2, 2], "ul 组宽 = glyph 1 字符 + 1 单位");
});

test("1–4 层 ol：每层递增 1 个单位，marker 宽 3 个单位", () => {
  const entries = assertRecursion("1. L1\n   1. L2\n      1. L3\n         1. L4");
  assert.deepEqual(byDepths(entries), [1, 2, 3, 4]);
  assert.deepEqual(byWidths(entries), [3, 3, 3, 3], "`1.` = 2 字符 + 1 单位");
});

test("1–4 层任务项：任务标记的 3.5 单位计入组宽，不改变 +1 系数", () => {
  const entries = assertRecursion("- [ ] T1\n  - [x] T2\n    - [ ] T3\n      - [x] T4");
  assert.deepEqual(byDepths(entries), [1, 2, 3, 4]);
  assert.deepEqual(byWidths(entries), [5.5, 5.5, 5.5, 5.5], "glyph 1 + 任务 3.5 + 尾 1");
});

test("多位 marker（1/9/10/100）：逐层只加 1 个单位，组宽随位数增长", () => {
  const entries = assertRecursion("1. one\n   9. nine\n      10. ten\n          100. hundred");
  assert.deepEqual(byDepths(entries), [1, 2, 3, 4]);
  assert.deepEqual(byWidths(entries), [3, 3, 4, 5], "`1.` / `9.` = 3，`10.` = 4，`100.` = 5");
});

test("混合类型 + 长 marker：ul / ol / task 同一条递推", () => {
  const entries = assertRecursion("100. hundred\n     10. ten\n         9. nine\n            - [x] task");
  assert.deepEqual(byDepths(entries), [1, 2, 3, 4]);
  assert.deepEqual(byWidths(entries), [5, 4, 3, 5.5]);
});

test("同组混排 9./10./100.：组宽取组内最大显示 marker，组内各项内容列一致", () => {
  // 显示编号是 CommonMark 口径（9./10./11.）：组宽按**显示** marker 预分配（"11." = 4 个单位），
  // 不按后续项的源码数字（`100.` 的源码不参与显示，也不撑宽组）。
  const entries = assertRecursion("9. nine\n10. ten\n100. hundred");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].group.width, 4, "组宽 = 最大显示 marker（`11.` = 4 个单位）");
  assert.deepEqual([...entries[0].group.labels.values()], ["9.", "10.", "11."]);
});

test("父组宽度由后一项的显示编号决定时，子组仍按父组内容列递推", () => {
  // 父组 9./10.：第二项显示 `10.`（4 个单位），组宽取最大（4）；子组的内容列按 4 递推。
  const entries = assertRecursion("9. a\n10. b\n    1. child");
  assert.equal(entries.length, 2);
  assert.deepEqual(byWidths(entries), [4, 3]);
  assert.equal(entries[1].group.body, 4 + 1 + 3);
});

test("单项组的首帧估算与扫描同式（含嵌套）", () => {
  for (const doc of [
    "- L1\n  - L2\n    - L3\n      - L4",
    "1. one\n   9. nine\n      10. ten\n          100. hundred",
    "- [ ] T1\n  - [x] T2",
  ]) {
    const { text, entries } = groupsOf(doc);
    for (const entry of entries) {
      assert.equal(entry.list.firstChild?.nextSibling, null, `${JSON.stringify(doc)} 各组应为单项`);
      const estimate = estimateGroup(entry.list, text, entry.item, entry.parent ? entry.parent.group : null);
      assert.ok(estimate, `${JSON.stringify(doc)} depth ${entry.group.depth} 应有首帧估算`);
      assert.equal(estimate.body, entry.group.body, "估算 body 与扫描同式");
      assert.equal(estimate.width, entry.group.width, "估算 width 与扫描同式");
      assert.equal(estimate.depth, entry.group.depth, "估算 depth 与扫描同式");
      assert.deepEqual([...estimate.labels], [...entry.group.labels], "估算 labels 与扫描同式");
    }
  }
});
