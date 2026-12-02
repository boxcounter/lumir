// 有序列表显示编号的纯判定单测（change change-commonmark-ordered-list-display-dec02）：
// **CommonMark 口径**——每组的起始编号取该组首项的源码数字，组内按位置递增（第 k 项 =
// 起始 + k − 1），不读后续项的源码数字，不拼父项编号。
//
// 为什么这条口径能在本层测：编号只经 `src/preview/lists.ts` 的组扫描（`createGroupScan` /
// `advanceGroupScan`）与纯函数 `orderedItemLabel` 产出，两者都只读解析树与文档文本，不碰
// view / DOM（与 tests/unit/list-group-estimate.test.ts 同一形态）。「陈旧组重扫」与
// 「渲染不改文档字节」要真 EditorState / DOM，归 chromium 场景 tests/visual/scenes/lists.spec.ts。
//
// 取代的旧口径（本 change 明示替代，不是暗改）：M218 C3 的「组内序号 + 父项复合编号」
//（`1.1` / `1.5.1`，L2/L3 拼接），以及 change rework-list-tab-line-model-nov27 design §3 ③
// 记录的「显示编号按组序计算、不读源码字面数字」这一接受差异——现在首项源码数字是显示起点。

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
  orderedItemLabel,
  type ListGroup,
} from "../../src/preview/lists.ts";

const parser = (markdownLanguage.parser as MarkdownParser).configure(GFM);
type Node = ReturnType<MarkdownParser["parse"]>["topNode"];

/** 按文档序扫出每个列表组的显示编号（只收有序组；无序组由 bulletGlyph 单测覆盖）。
 *
 *  自顶向下逐组建祖先 Group：组扫描的缩进 / 深度依赖祖先已算好的 body（与 `ListLayout`
 *  的 enqueue 同序），因此不能对子组单独立扫。 */
function orderedGroupLabels(doc: string): string[][] {
  const tree = parser.parse(doc);
  const text = Text.of(doc.split("\n"));
  const lists: Node[] = [];
  const parents = new Map<number, Node | null>();
  const walk = (node: Node, listAncestor: Node | null): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.name === "BulletList" || child.name === "OrderedList") {
        lists.push(child);
        parents.set(child.from, listAncestor);
        walk(child, child);
      } else {
        walk(child, listAncestor);
      }
    }
  };
  walk(tree.topNode, null);
  assert.ok(lists.some((list) => list.name === "OrderedList"), `${JSON.stringify(doc)} 必须有有序列表`);

  const groups = new Map<number, ListGroup>();
  const labels: string[][] = [];
  for (const list of lists) {
    const parent = parents.get(list.from) ?? null;
    const ancestor = parent === null ? null : groups.get(parent.from);
    assert.ok(parent === null || ancestor, `${JSON.stringify(doc)} 的祖先组必须先算好`);
    const scan = createGroupScan(list, text, ancestor ?? null);
    advanceGroupScan(scan, text, Number.POSITIVE_INFINITY);
    assert.equal(scan.item, null, `${JSON.stringify(doc)} 的组必须扫完`);
    groups.set(list.from, { width: scan.width, body: scan.indent + scan.width, depth: scan.depth, labels: scan.labels });
    if (list.name === "OrderedList") {
      labels.push([...scan.labels.entries()].sort((a, b) => a[0] - b[0]).map(([, label]) => label));
    }
  }
  return labels;
}

test("orderedItemLabel：第 k 项 = 组首项源码数字 + k − 1，恒带尾点", () => {
  assert.equal(orderedItemLabel(1, 1), "1.");
  assert.equal(orderedItemLabel(1, 12), "12.");
  assert.equal(orderedItemLabel(5, 1), "5.");
  assert.equal(orderedItemLabel(5, 2), "6.");
  assert.equal(orderedItemLabel(9, 3), "11.");
  assert.equal(orderedItemLabel(12, 1), "12.");
  // 属性扫描：起始编号 × 组内位置的全部组合都等于算术式，没有任何拼接通道。
  for (const start of [1, 2, 5, 9, 10, 99, 18000]) {
    for (let index = 1; index <= 12; index++) {
      assert.equal(orderedItemLabel(start, index), `${start + index - 1}.`, `start=${start} index=${index}`);
    }
  }
});

test("组起始编号取首项源码数字：start=5 的组显示 5/6/7", () => {
  assert.deepEqual(orderedGroupLabels("5. alpha\n6. beta\n7. gamma"), [["5.", "6.", "7."]]);
  // 源码数字不连续 / 重复 1：只有首项的源码数字参与，后续项按位置递增。
  assert.deepEqual(orderedGroupLabels("5. alpha\n1. beta\n1. gamma"), [["5.", "6.", "7."]]);
  assert.deepEqual(orderedGroupLabels("9. alpha\n10. beta\n100. gamma"), [["9.", "10.", "11."]]);
  assert.deepEqual(orderedGroupLabels("3) alpha\n9) beta"), [["3.", "4."]]);
});

test("重复源码 1 的组按位置递增：1/2/3，不显示 1/1/1", () => {
  assert.deepEqual(orderedGroupLabels("1. alpha\n1. beta\n1. gamma"), [["1.", "2.", "3."]]);
});

test("嵌套有序组各自起算，不拼父项编号", () => {
  // 父 1 下子项源码 1/2 → 子组显示 1/2（旧口径是 1.1 / 1.2）。
  assert.deepEqual(orderedGroupLabels("1. parent\n   1. child\n   2. child two"), [["1."], ["1.", "2."]]);
  // 父 5 下子项源码 3/9 → 子组显示 3/4（既不拼 5，也不读第二项的 9）。
  assert.deepEqual(orderedGroupLabels("5. parent\n   3. child\n   9. child two"), [["5."], ["3.", "4."]]);
});

test("三层嵌套：每层只由自己的首项源码数字起算", () => {
  const doc = "2. a\n   4. b\n      7. c\n      1. d";
  assert.deepEqual(orderedGroupLabels(doc), [["2."], ["4."], ["7.", "8."]]);
});

test("混合 ul / ol：ol 组与 ul 父项无关，编号只由 ol 组自己的首项决定", () => {
  // ul 项内容与子 ol 之间留空行：CommonMark 里非 1 起号的有序列表不能打断段落
  //（`- bullet\n  7. seven` 会被解析成段落续行，不是列表——那是解析语义，不在本条判据内）。
  assert.deepEqual(orderedGroupLabels("- bullet\n\n  7. seven\n  1. next"), [["7.", "8."]]);
  assert.deepEqual(orderedGroupLabels("5. five\n   - bullet\n\n     1. nested\n     1. nested two"), [["5."], ["1.", "2."]]);
});

test("新组首帧估算与扫描同式（含 start>1 与嵌套）", () => {
  for (const doc of ["7. only", "2) only", "5. parent\n   9. child", "- bullet\n\n  4. child"]) {
    const tree = parser.parse(doc);
    const text = Text.of(doc.split("\n"));
    const lists: Node[] = [];
    const parents = new Map<number, Node | null>();
    const walk = (node: Node, listAncestor: Node | null): void => {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "BulletList" || child.name === "OrderedList") {
          lists.push(child);
          parents.set(child.from, listAncestor);
          walk(child, child);
        } else {
          walk(child, listAncestor);
        }
      }
    };
    walk(tree.topNode, null);
    const groups = new Map<number, ListGroup>();
    for (const list of lists) {
      const parent = parents.get(list.from) ?? null;
      const ancestor = parent === null ? null : groups.get(parent.from);
      const scan = createGroupScan(list, text, ancestor ?? null);
      advanceGroupScan(scan, text, Number.POSITIVE_INFINITY);
      const scanned: ListGroup = { width: scan.width, body: scan.indent + scan.width, depth: scan.depth, labels: scan.labels };
      groups.set(list.from, scanned);
      const first = list.firstChild as Node | null;
      assert.ok(first?.name === "ListItem");
      if (first.nextSibling === null) {
        const estimate = estimateGroup(list, text, first, ancestor ?? null);
        assert.deepEqual(estimate, scanned, `${JSON.stringify(doc)} 的单组首帧估算必须等于扫描`);
      }
    }
  }
});
