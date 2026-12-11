// src/draw-selection-split.ts — 把 CodeMirror 的 drawSelection() 拆成「选区层」与「其余部分」（change propose-table-selection-shape-dec09 第 3 组；
// 评审 r1 P3-1 改为按结构识别 + 安全回退）。
//
// md 模式要用按形状绘制的选区层（src/selection-paint.ts）替换 CM 的选区层，而 CM 不导出它。早先按下标 2 拆、长度不对就在模块加载时
// throw——升级 CM 时整个应用白屏，且「同长度、换顺序」会静默拆错层。现在按层的 class（`layer()` 的配置经 FacetProvider 带出）
// 识别：找到恰好一个 `cm-selectionLayer` 与一个 `cm-cursorLayer` 才拆，否则不拆（ok=false，调用方装整份 drawSelection 并记一条诊断，
// 选区可能画两层，但不白屏）。结构判据由 tests/unit/draw-selection-split.test.ts 钉住（CI 必跑）。
// 纪律：strip-only 语法（单测层直接加载）。
import { drawSelection } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

function layerClassOf(part: unknown): string | null {
  const items = Array.isArray(part) ? part : [part];
  for (const item of items) {
    const value = (item as { value?: unknown } | null)?.value;
    if (value !== null && typeof value === "object" && typeof (value as { class?: unknown }).class === "string") return (value as { class: string }).class;
  }
  return null;
}

export interface DrawSelectionSplit {
  /** 拆成功：base = 除选区层外的全部（光标层、隐藏原生选区等），layer = CM 自己的选区层。失败：base = 整份 drawSelection()，layer = null。 */
  base: Extension;
  layer: Extension | null;
  ok: boolean;
}

export function splitDrawSelection(parts: unknown = drawSelection()): DrawSelectionSplit {
  if (!Array.isArray(parts)) return { base: parts as Extension, layer: null, ok: false };
  const classes = parts.map(layerClassOf);
  const selection = classes.filter((c) => c === "cm-selectionLayer").length;
  const cursor = classes.filter((c) => c === "cm-cursorLayer").length;
  if (selection !== 1 || cursor !== 1) return { base: parts as Extension, layer: null, ok: false };
  const index = classes.indexOf("cm-selectionLayer");
  return { base: parts.filter((_, i) => i !== index) as Extension, layer: parts[index] as Extension, ok: true };
}
