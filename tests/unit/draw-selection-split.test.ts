// drawSelection() 的拆分（评审 r1 P3-1）：按层 class 识别，不按下标；结构不符时安全回退（不 throw）。CI 的单测层必跑，
// 升级 @codemirror/view 后拆分失效会在这里判红，而不是在运行期白屏。
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawSelection } from "@codemirror/view";
import { splitDrawSelection } from "../../src/draw-selection-split.ts";

const classOf = (part: unknown): string | null => {
  for (const item of Array.isArray(part) ? part : [part]) {
    const v = (item as { value?: { class?: unknown } } | null)?.value;
    if (v && typeof v.class === "string") return v.class;
  }
  return null;
};

test("当前 @codemirror/view 的 drawSelection：拆出的 layer 恰是 cm-selectionLayer，base 含 cm-cursorLayer、不含选区层", () => {
  const split = splitDrawSelection();
  assert.equal(split.ok, true, "结构变了：先核对 @codemirror/view 的 drawSelection 组成再改 src/draw-selection-split.ts");
  assert.equal(classOf(split.layer), "cm-selectionLayer");
  const base = split.base as unknown[];
  assert.equal(base.filter((p) => classOf(p) === "cm-cursorLayer").length, 1);
  assert.equal(base.filter((p) => classOf(p) === "cm-selectionLayer").length, 0);
  assert.equal(base.length + 1, (drawSelection() as unknown[]).length, "只拆掉一份");
});

test("换顺序仍拆对那一层（不按下标）；缺层 / 多层时回退整份、不抛错", () => {
  const parts = drawSelection() as unknown[];
  // 把选区层挪到末尾（按下标 2 拆就会拆错层）
  const selectionPart = parts.find((p) => classOf(p) === "cm-selectionLayer");
  const moved = [...parts.filter((p) => p !== selectionPart), selectionPart];
  const split = splitDrawSelection(moved);
  assert.equal(split.ok, true);
  assert.equal(classOf(split.layer), "cm-selectionLayer");
  const noLayer = parts.filter((p) => classOf(p) !== "cm-selectionLayer");
  const fallback = splitDrawSelection(noLayer);
  assert.equal(fallback.ok, false);
  assert.equal(fallback.layer, null);
  assert.equal(fallback.base, noLayer, "回退时 base 是整份原样");
  assert.equal(splitDrawSelection([...parts, parts.find((p) => classOf(p) === "cm-selectionLayer")]).ok, false, "两份选区层");
});
