// 合成分档 fixture 的生成器注册表（change fix-block-math-partial-tree-dec05）。
//
// 为什么单独一个模块：真机验收与 Chromium 视觉场景需要同一份「大文档 + 缩进 / HTML / 围栏 /
// 围栏外公式」形状；正文有 1MB 级，不能塞进 YAML 或场景文件。生成器只在 **prepareSeed /
// 视觉 fixture** 读取，纯字符串构建、零 Node IO，两个消费方共用同一份标记与结构（REVIEW.md
// 「同一语义两处真源」条）。
//
// 边界：`findMathSpans` 的围栏词法跳过是独立事实（本 change 不修）——围栏内的 `$$` 是排除性
// 对照，真正可达的是缩进代码块与 HTML 块；围栏外公式是「合法公式仍应发布」的正对照。

/** 目标标记与语义：kind=code 的位置在完整树下必须保持源码；kind=outside 必须渲染。 */
export const PARTIAL_TREE_TARGETS = {
  shallow: { marker: "\\text{PT-SHALLOW-BLOCK}", kind: "code", fence: true },
  shallowOutside: { marker: "\\text{PT-SHALLOW-OUT}", kind: "outside", fence: false },
  fence: { marker: "\\text{PT-BLOCK}", kind: "code", fence: true },
  indent: { marker: "\\text{PT-INDENT-BLOCK}", kind: "code", fence: false },
  html: { marker: "\\text{PT-HTML-BLOCK}", kind: "code", fence: false },
  outside: { marker: "\\text{PT-OUTSIDE}", kind: "outside", fence: false },
};

const filler = (n) =>
  `PT-FILLER ${String(n).padStart(6, "0")} Lumir partial-tree synthetic filler line; no markup, no dollar signs, no brackets.`;

/**
 * 生成 1MB 级合成文档。`fillerLines` 决定深目标之前的填充行数；调用方按自己的解析预算选
 * 足够大的值，使目标落在初始快照之外（真机探针 12000 行 ≈ 1.3MB；视觉 / 回归用 24000 行
 * 给不同机器留余量）。
 */
export function buildPartialTreeMathDoc({ fillerLines = 24000 } = {}) {
  if (!Number.isInteger(fillerLines) || fillerLines <= 0) {
    throw new Error(`fillerLines 需要正整数，收到 ${JSON.stringify(fillerLines)}`);
  }
  const lines = [];
  const push = (s = "") => lines.push(s);

  push("# PT-TOP-HEAD");
  push("");
  push("PT-TOP-INTRO synthetic top section for the partial-tree probe.");
  push("");
  push("```text");
  push("PT-SHALLOW-CODE");
  push("$$");
  push("\\text{PT-SHALLOW-BLOCK}");
  push("$$");
  push("[[PT-SHALLOW-WIKI]]");
  push("$PT-SHALLOW-INLINE$");
  push("PT-SHALLOW-END");
  push("```");
  push("");
  push("PT-SHALLOW-OUTSIDE-CONTROL");
  push("");
  push("$$");
  push("\\text{PT-SHALLOW-OUT}");
  push("$$");
  push("");
  push("PT-TOP-AFTER");
  push("");
  for (let n = 1; n <= fillerLines; n += 1) push(filler(n));
  push("");
  push("### PT-DEEP-TARGET");
  push("");
  push("PT-DEEP-ABOVE synthetic deep section; restored visible position should start here.");
  push("");
  push("```text");
  push("PT-CODE-BEGIN");
  push("$$");
  push("\\text{PT-BLOCK}");
  push("$$");
  push("[[PT-WIKI-CODE]]");
  push("$PT-INLINE-CODE$");
  push("PT-CODE-END");
  push("```");
  push("");
  push("    PT-INDENT-BEGIN");
  push("    $$");
  push("    \\text{PT-INDENT-BLOCK}");
  push("    $$");
  push("    [[PT-INDENT-WIKI]]");
  push("    $PT-INDENT-INLINE$");
  push("    PT-INDENT-END");
  push("");
  push("<div>");
  push("PT-HTML-BEGIN");
  push("$$");
  push("\\text{PT-HTML-BLOCK}");
  push("$$");
  push("[[PT-HTML-WIKI]]");
  push("$PT-HTML-INLINE$");
  push("</div>");
  push("");
  push("PT-OUTSIDE-CONTROL");
  push("");
  push("$$");
  push("\\text{PT-OUTSIDE}");
  push("$$");
  push("");
  push("PT-DEEP-AFTER");
  push("");
  for (let n = fillerLines + 1; n <= fillerLines + 600; n += 1) push(filler(n));
  push("");
  push("PT-EOF");
  push("");
  const content = `${lines.join("\n")}\n`;
  const textLines = content.split("\n");
  const lineStarts = [];
  let offset = 0;
  for (const line of textLines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  const locateLine = (needle) => {
    const index = textLines.findIndex((line) => line.includes(needle));
    if (index < 0) throw new Error(`生成器缺少标记：${needle}`);
    return { line: index + 1, from: lineStarts[index], text: textLines[index] };
  };
  const locateTarget = (name) => {
    const body = locateLine(PARTIAL_TREE_TARGETS[name].marker);
    const openLineNo = body.line - 1;
    const openText = textLines[openLineNo - 1] ?? "";
    return {
      bodyLine: body.line,
      bodyFrom: body.from,
      openLine: openLineNo,
      openFrom: lineStarts[openLineNo - 1] + Math.max(0, openText.indexOf("$$")),
      openText,
    };
  };

  const targets = {};
  for (const name of Object.keys(PARTIAL_TREE_TARGETS)) targets[name] = locateTarget(name);
  const deepHeading = locateLine("PT-DEEP-TARGET");
  return {
    content,
    meta: {
      bytes: new TextEncoder().encode(content).length,
      chars: content.length,
      lines: textLines.length - 1,
      deepAnchor: { line: deepHeading.line, from: deepHeading.from },
      targets,
    },
  };
}

/** 阅读位置种子：锚在深标题行首，y=24 给标题留出上缘。 */
export function buildPartialTreeMathPosition(meta, relativePath = "partial-tree-dec05.md") {
  return {
    version: 1,
    entries: {
      [relativePath]: {
        pos: meta.deepAnchor.from,
        y: 24,
        x: 0,
        at: 1764892800000,
      },
    },
  };
}

/** 场景 seed 的生成器入口：只返回内容，不碰磁盘（写盘由 prepareSeed 统一做）。 */
export function generateFixture(name, options = {}) {
  if (name !== "partial-tree-math") {
    throw new Error(`未知的合成 fixture 生成器：${JSON.stringify(name)}（可用：${GENERATED_FIXTURE_NAMES.join(" / ")}）`);
  }
  const filePath = options.path ?? "partial-tree-dec05.md";
  const fillerLines = options.fillerLines ?? 24000;
  const { content, meta } = buildPartialTreeMathDoc({ fillerLines });
  const positionPath = options.positionPath;
  const envFiles =
    positionPath === undefined || positionPath === null
      ? []
      : [
          {
            path: positionPath,
            content: `${JSON.stringify(buildPartialTreeMathPosition(meta, filePath), null, 2)}\n`,
          },
        ];
  return { files: [{ path: filePath, content }], envFiles, meta };
}

export const GENERATED_FIXTURE_NAMES = ["partial-tree-math"];
