// 注入落地自验的**纯函数**（`programs.mjs` 用 `toString()` 把同一份源码嵌进发往能力侧的程序，
// 单测则直接跑行为——不允许另写一份「断言生成代码文本形状」的判据：2026-12-07 的返修现场正是
// 「单测断言文本形状、判据没跑在真实树形态上」，差点放走一条把整条焦点链的祖先当目标的 P1
// （REVIEW.md「断言等价于子串 / 没有区分度」条同族）。
//
// **每个函数都必须自包含**（不引用模块级标识符）：它们的源码会被原样嵌进 DSH 的 REPL 程序里。

/**
 * 取目标行：给了 `wanted`（elementId）就取那一行；否则取 focused 链的**叶子**。
 *
 * 能力侧把**整条焦点链**（祖先 + 叶子）都标 `focused`（`ax-render.mjs` 的 `hasFocusedDescendant`
 * 正是为此存在），所以「文档序第一个带 focused 的行」会取到最外层祖先——那行的 value 不随键入变化，
 * 会把「注入落地了」判成没落地。这里取**缩进最深**的那一行（叶子）。
 */
export function pickTargetLine(tree, wanted) {
  const lines = String(tree).split("\n");
  const isNode = (l) => /^\s*- \[\d+\] /.test(l);
  if (wanted !== null && wanted !== undefined) {
    const re = new RegExp("^\\s*- \\[" + wanted + "\\] ");
    return lines.find((l) => re.test(l)) ?? null;
  }
  let best = null;
  let bestIndent = -1;
  for (const l of lines) {
    if (!isNode(l) || !/ focused\b/.test(l)) continue;
    const indent = /^(\s*)/.exec(l)[1].length;
    if (indent > bestIndent) {
      best = l;
      bestIndent = indent;
    }
  }
  return best;
}

/**
 * 目标控件的 value；目标行取不到 `= "…"` 时回 `null`（**不拿整行余串**——整行余串是稳定的，
 * 正是它制造假红），交给调用方的 `??` 落到子树 / 整树指纹。
 */
export function pickTargetValue(tree, wanted) {
  const line = pickTargetLine(tree, wanted);
  if (line === null) return null;
  const v = / = "((?:[^"\\]|\\.)*)"/.exec(line);
  return v ? v[1] : null;
}

/**
 * 目标**子树**的 `role|value` 指纹（目标行 + 缩进更深的行）。
 *
 * 为什么不是整树：整树指纹在绿的方向上太松——注入没落地但别的节点 value 变了（modeline
 * `"12 行"` → `"13 行"`）也会算「落地」。子树指纹把范围收在目标控件自己身上。
 */
export function subtreeFingerprint(tree, wanted) {
  const lines = String(tree).split("\n");
  const target = pickTargetLine(tree, wanted);
  if (target === null) return null;
  const start = lines.indexOf(target);
  const indent = /^(\s*)/.exec(target)[1].length;
  const out = [];
  for (let i = start; i < lines.length; i += 1) {
    const m = /^(\s*)- \[\d+\] /.exec(lines[i]);
    if (m === null) continue;
    if (i > start && m[1].length <= indent) break;
    const role = /- \[\d+\] (AX[A-Za-z0-9_]*)/.exec(lines[i]);
    const v = / = "((?:[^"\\]|\\.)*)"/.exec(lines[i]);
    out.push((role ? role[1] : "?") + "|" + (v ? v[1] : "-"));
  }
  return out.join(";");
}

/**
 * 把元素 bbox 的落点夹到「元素与窗口的可见交集」内（**驱动侧纯函数**，type_text 的 index 分支用）。
 *
 * 为什么需要它：能力侧 `win.click(elementId)` 用**元素整框中心**，而编辑器的 AXTextArea 框高 =
 * 文档内容总高——长文滚动后框中心可落到窗口外（2026-12-09 全量扫掠：场景 50 的 tabs-long 中心
 * y≈1362、场景 100 的顶边 -1503 中心 y≈-158），能力侧直接报
 * `INVALID_ARGUMENT: Point is outside the selected window`。这里取交集中心：整框在窗口内时就是
 * 原中心；整框高于 / 偏出窗口时落在可见段中间（编辑器仍能拿到焦点）；完全无交集时把元素中心
 * 夹进窗口（1pt 内缩），至少保证落点合法。
 *
 * 输入 / 输出都是**全局点**；窗口矩形与元素 bbox 必须来自同一坐标系（能力侧 details:true 的
 * bounds 是全局点）。返回 null 表示**落点不可用**：参数缺失，或元素与窗口**完全无交集**
 * （2026-12-10 评审 P2-1）——调用方必须退回 `win.click(elementId)`，由能力侧如实报
 * `INVALID_ARGUMENT: Point is outside the selected window`、不投递任何输入；**不得**把元素中心
 * 夹到窗口边缘盲点，那会点到标题栏 / 标签栏 / modeline 并触发后续注入（本函数的旧行为）。
 * 自包含（不引用模块级标识符）——它可能被 `toString()` 嵌进程序，单测直接跑行为。
 */
export function clampPointToWindow(bounds, windowBounds) {
  const b = bounds ?? {};
  const w = windowBounds ?? {};
  const bx = Number(b.x);
  const by = Number(b.y);
  const bw = Number(b.w);
  const bh = Number(b.h);
  const wx = Number(w.x);
  const wy = Number(w.y);
  const ww = Number(w.w);
  const wh = Number(w.h);
  if (![bx, by, bw, bh, wx, wy, ww, wh].every(Number.isFinite)) return null;
  if (bw <= 0 || bh <= 0 || ww <= 0 || wh <= 0) return null;
  const x0 = Math.max(bx, wx + 1);
  const y0 = Math.max(by, wy + 1);
  const x1 = Math.min(bx + bw, wx + ww - 1);
  const y1 = Math.min(by + bh, wy + wh - 1);
  if (x1 > x0 && y1 > y0) return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  // 完全无交集：回 null（调用方退回元素中心点击 / 如实报错），绝不盲点窗口边缘。
  return null;
}

/**
 * 整树 `role|value` 指纹——**best-effort 兜底**：只在目标行根本定位不到（既没有 elementId、
 * 树里也没有 focused 节点）时才用，它**不当作「落地」的证明**（别的节点 value 变了也会算落地）。
 */
export function treeFingerprint(tree) {
  return String(tree)
    .split("\n")
    .filter((l) => /^\s*- \[\d+\] /.test(l))
    .map((l) => {
      const role = /- \[\d+\] (AX[A-Za-z0-9_]*)/.exec(l);
      const v = / = "((?:[^"\\]|\\.)*)"/.exec(l);
      return (role ? role[1] : "?") + "|" + (v ? v[1] : "-");
    })
    .join(";");
}