// 验收实例的只读编辑器几何探针（只在验收实例的 Vite dev server 注入）。
//
// 边界：只读 EditorState / EditorView 的**当次几何**，不 dispatch、不改选区、不改文档；报告写
// 回 dev-server，由 runner 落到隔离 env。用途是给「软折行前提」这类排版判据一个真实
// WKWebView 的机器读数——源文件里的长文本 / 没有硬换行不能证明当前窗口真的折行（宽度、字体、
// 缩放任一变化都会让前提失效）。
//
// 协议：GET /__lumir-acceptance-layout/command（runner 下发的单条命令）→ 执行 →
// POST /__lumir-acceptance-layout/report。报告不含真实 vault 内容；fixture 是合成文本。
//
// 可选 `indent`（change show-list-leading-whitespace-dec12，docs/specs/lists.md L1）：目标行是项内段落行时，
// 按场景给的 k / bodyUnits / markerLine 把行首空白字符两侧间隙 widget `.cm-lp-ws-gap` 的**元素矩形**（列边界）与 X(j) 逐个对照，并读
// 绘制光标的元素矩形。只用元素矩形、不用 `coordsAtPos`：WKWebView 对文本 run 的 `coordsAtPos` / Range 矩形
// 做整数截断（探针实测 407 vs 元素矩形 407.17）。判定只算偏差、不改任何状态。

// 可选 `container`（change show-quote-leading-whitespace-dec13，editor-live-preview「引用与 callout 容器链里的行首空白可见与列带几何」）：
// 目标行在引用 / callout 容器链里时，读竖线（行盒左缘）、内容左缘（行盒 + 竖线 + 内距）、列表项带右缘（项缩进最后一个间隙的
// 元素矩形右缘）与正文首字符 x，按场景给的期望（`markerLine` 的 marker 盒右缘 = 项正文列 B；`quoteList` 时按 X(c) 从引用内容
// 左缘起量；否则正文 = 内容左缘 + `extra` 个空格的自然宽）判偏差。坐标一律相对正文左缘（.cm-content 内容边）。
const ENDPOINT = "/__lumir-acceptance-layout";
const POLL_MS = 150;

if (!globalThis.__lumirAcceptanceLayoutProbe) {
  globalThis.__lumirAcceptanceLayoutProbe = true;

  const fatal = (message) => {
    const error = new Error(message);
    error.fatal = true;
    throw error;
  };

  const findView = () => {
    const contents = [...document.querySelectorAll(".editor-pane .cm-content")];
    const views = contents.map((el) => el.cmTile?.root?.view).filter(Boolean);
    return views.find((view) => view.hasFocus) ?? views[0] ?? null;
  };

  /** 一道逻辑行在当前窗口里的屏行行首序列。用 CM 自己的 `moveToLineBoundary(includeWrap)`
   *  取折行点：这是真实排版结果，不是按字符数 / 源文本长度推算。 */
  const rowStarts = (view, line) => {
    const EditorSelection = view.state.selection.constructor;
    const starts = [line.from];
    let pos = line.from;
    for (;;) {
      const next = view.moveToLineBoundary(EditorSelection.cursor(pos), true, true).head;
      if (next <= pos || next >= line.to) break;
      starts.push(next);
      pos = next;
    }
    return starts;
  };

  const cols = (text) => { let c = 0; for (const ch of text) c += ch === "\t" ? 4 - (c % 4) : 1; return c; };
  const round = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
  const lineElementAt = (view, pos) => {
    let node = view.domAtPos(pos).node;
    while (node && !(node.classList && node.classList.contains("cm-line"))) node = node.parentNode;
    return node ?? null;
  };

  /** 项内段落行的列映射读数：X(j) = j·B/k（j ≤ k），B + (j − k)·u（j > k）；B = 所属项 marker 盒右缘 −
   *  行盒左缘，u = B / bodyUnits（场景按 fixture 给出 k 与本项正文列的单位数，独立于生产判定）。 */
  const indentReport = (view, line, spec) => {
    const doc = view.state.doc;
    if (!Number.isInteger(spec.markerLine) || spec.markerLine < 1 || spec.markerLine > doc.lines) fatal(`indent.markerLine ${spec.markerLine} 不在文档里`);
    const lineEl = lineElementAt(view, line.from);
    const markerLine = doc.line(spec.markerLine);
    const markerLineEl = lineElementAt(view, markerLine.from);
    const marker = markerLineEl?.querySelector(".cm-lp-list-marker") ?? null;
    if (!lineEl || !markerLineEl || !marker) fatal(`第 ${line.number} 行或其 marker 行（第 ${spec.markerLine} 行）未渲染 / 无 marker widget`);
    const origin = lineEl.getBoundingClientRect().left;
    const B = marker.getBoundingClientRect().right - markerLineEl.getBoundingClientRect().left;
    const k = spec.k;
    const u = B / spec.bodyUnits;
    const X = (j) => (j <= k ? (j * B) / k : B + (j - k) * u);
    const lead = /^[ \t]*/.exec(line.text)[0];
    // 行首空白字符两侧的间隙 widget（.cm-lp-ws-gap）：前半左缘 = 起始列边界，后半右缘 = 终止列边界，
    // data-col 是列号（change show-list-leading-whitespace-dec12 评审 r1 后的实现）。
    const gaps = [...lineEl.querySelectorAll(".cm-lp-ws-gap")];
    let maxDev = 0;
    let end = 0;
    let order = gaps.length === 2 * lead.length;
    let walk = 0;
    gaps.forEach((gap, i) => {
      const rect = gap.getBoundingClientRect();
      const isLead = gap.classList.contains("cm-lp-ws-gap-lead");
      const col = Number(gap.dataset.col);
      const x = (isLead ? rect.left : rect.right) - origin;
      maxDev = Math.max(maxDev, Math.abs(x - X(col)));
      if (!isLead) end = x;
      const ch = lead[Math.floor(i / 2)];
      const want = isLead ? walk : walk + (ch === "\t" ? 4 - (walk % 4) : 1);
      if (col !== want || isLead !== (i % 2 === 0)) order = false;
      if (!isLead) walk = want;
    });
    // 正文前几个字符（组合期即候选）的宽度对照同字体下的自然宽：候选不得被拉宽（评审 r1 P2-2）。
    let headText = "";
    let headWidth = null;
    let headNatural = null;
    let headLeft = null;
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest(".cm-lp-ws-gap, .cm-lp-list-marker")) continue;
      const i = n.data.search(/[^ \t]/);
      if (i < 0) continue;
      const len = Math.min(3, n.data.length - i);
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + len);
      const box = r.getBoundingClientRect();
      headText = n.data.slice(i, i + len);
      headWidth = box.width;
      headLeft = box.left - origin;
      const ref = document.createElement("span");
      const cs = getComputedStyle(n.parentElement);
      ref.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
      for (const prop of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontFeatureSettings", "fontVariationSettings", "fontKerning"]) ref.style[prop] = cs[prop];
      ref.textContent = headText;
      document.body.appendChild(ref);
      headNatural = ref.getBoundingClientRect().width;
      ref.remove();
      break;
    }
    const head = view.state.selection.main.head;
    const onLead = head >= line.from && head <= line.from + lead.length;
    const caretCol = onLead ? cols(line.text.slice(0, head - line.from)) : null;
    const caret = view.dom.querySelector(".cm-cursor-primary");
    // 光标的绘制位置取元素矩形的**中线**：CM 的光标是 1.2px 宽、margin-left −0.6px 的竖条，中线才是它画的 x
    //（左缘恒比落点小 0.6px，真机首轮读数即此）。
    const caretRect = caret ? caret.getBoundingClientRect() : null;
    const caretLeft = caretRect ? caretRect.left + caretRect.width / 2 - origin : null;
    const caretDev = caretCol === null || caretLeft === null ? null : Math.abs(caretLeft - X(caretCol));
    return {
      indent_cols: cols(lead),
      indent_k: k,
      indent_b: round(B),
      indent_end: round(end),
      indent_x_end: round(X(cols(lead))),
      indent_gaps: gaps.length,
      indent_max_dev: round(maxDev),
      // 每个行首空白字符两侧各一个间隙、列号连续，且每个列边界与 X 相差 ≤ 0.5px；c = 0 时没有间隙。
      indent_ok: order && maxDev <= 0.5,
      composing: view.composing === true,
      head_text: headText,
      head_left: round(headLeft),
      head_width: round(headWidth),
      head_natural: round(headNatural),
      // 正文头部（组合期即候选）按自然宽显示、从 X(c) 起（偏差 ≤ 0.5px / 截断误差 1.05px）。
      head_natural_ok: headWidth !== null && headNatural !== null && Math.abs(headWidth - headNatural) <= 1.05,
      head_at_xc: headLeft !== null && Math.abs(headLeft - X(cols(lead))) <= 1.05,
      caret_col: caretCol,
      caret_left: round(caretLeft),
      caret_dev: round(caretDev),
      // 绘制光标允许 WKWebView 的整数截断误差（≤ 1.1px，修订前同样存在，探针 44/45 ≤ 1px、最大 −1.04px）。
      caret_ok: caretDev !== null && caretDev <= 1.1,
    };
  };

  /** 容器链行的列带读数（见文件头 `container`）。正文首字符取它所在文本节点的 Range：节点从正文首字符起（列带
   *  装饰把行首空白切成独立节点）时取节点矩形（WebKit 下也是分数精度），否则退到单字符 Range（WebKit 截断 ≤ 1px）。 */
  const containerReport = (view, line, spec) => {
    const doc = view.state.doc;
    const lineEl = lineElementAt(view, line.from);
    if (!lineEl) fatal(`第 ${line.number} 行未渲染`);
    const content = view.contentDOM;
    const origin = content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft);
    const cs = getComputedStyle(lineEl);
    const box = lineEl.getBoundingClientRect().left - origin;
    const contentLeft = box + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const prefix = /^[ \t>]*/.exec(line.text)[0];
    let textX = null;
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest("[contenteditable=false]")) continue;
      const i = n.data.search(/[^ \t>]/);
      if (i < 0) continue;
      const r = document.createRange();
      if (i === 0) r.selectNodeContents(n); else { r.setStart(n, i); r.setEnd(n, i + 1); }
      textX = r.getBoundingClientRect().left - origin;
      break;
    }
    const trails = [...lineEl.querySelectorAll(".cm-lp-ws-gap-trail")].filter((g) => g.dataset.col !== "-1");
    const band = trails.length ? Math.max(...trails.map((g) => g.getBoundingClientRect().right)) - origin : null;
    let B = null;
    let markerLeft = null;
    if (Number.isInteger(spec.markerLine)) {
      const markerLineEl = lineElementAt(view, doc.line(spec.markerLine).from);
      const marker = markerLineEl?.querySelector(".cm-lp-list-marker") ?? null;
      if (!marker) fatal(`第 ${spec.markerLine} 行没有 marker widget`);
      B = marker.getBoundingClientRect().right - origin;
      markerLeft = marker.getBoundingClientRect().left - origin;
    }
    const ref = document.createElement("span");
    ref.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
    for (const prop of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontFeatureSettings", "fontVariationSettings", "fontKerning"]) ref.style[prop] = cs[prop];
    ref.textContent = " ".repeat(20);
    document.body.appendChild(ref);
    const natural = ref.getBoundingClientRect().width / 20;
    ref.remove();
    let want;
    if (spec.quoteList) {
      const q = /^((?: {0,3}> ?)+)/.exec(line.text)?.[1] ?? "";
      const c = cols(prefix) - cols(q);
      const b = B - markerLeft;
      const u = b / spec.bodyUnits;
      want = markerLeft + (c <= spec.k ? (c * b) / spec.k : b + (c - spec.k) * u);
    } else {
      want = contentLeft + natural * (spec.extra ?? 0);
    }
    const head = view.state.selection.main.head;
    const caret = view.dom.querySelector(".cm-cursor-primary");
    const caretRect = caret ? caret.getBoundingClientRect() : null;
    return {
      container_prefix: JSON.stringify(prefix),
      container_box: round(box),
      container_content: round(contentLeft),
      container_text: round(textX),
      container_want: round(want),
      container_band: round(band),
      container_b: round(B),
      container_natural: round(natural),
      // 正文首字符落点（WebKit 单字符 Range 截断 ≤ 1px，容差 1.05）。
      container_text_ok: textX !== null && Math.abs(textX - want) <= 1.05,
      // 列表项里的引用行：竖线（行盒左缘）落在项正文列 B；列表项带右缘 = B（只在本行有项缩进时）。
      container_bar_ok: spec.bar === true ? B !== null && Math.abs(box - B) <= 0.5 : null,
      container_band_ok: spec.band === true ? band !== null && B !== null && Math.abs(band - B) <= 0.5 : null,
      container_caret_col: head >= line.from && head <= line.to ? cols(line.text.slice(0, head - line.from)) : null,
      container_caret_left: caretRect ? round(caretRect.left + caretRect.width / 2 - origin) : null,
    };
  };

  // 可选 `wsMarks: true`（change blank-line-whitespace-markers-dec19）：空白字符标记的只读读数。
  // 读 .cm-content 全部已渲染的 .cm-ws-mark（ws_count / ws_space / ws_tab / ws_sequence / ws_glyphs），
  // 以及目标行内的计数（ws_in_line）；ws_color 归一成 #rrggbb，ws_rects 为元素矩形。只读 DOM，不 dispatch。
  const wsMarksReport = (view, line) => {
    const lineEl = lineElementAt(view, line.from);
    const lineMarks = lineEl ? [...lineEl.querySelectorAll(".cm-ws-mark")] : [];
    const allMarks = [...view.contentDOM.querySelectorAll(".cm-ws-mark")];
    const norm = (c) => {
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
      return m ? "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("") : c;
    };
    const glyphOf = (el) => {
      const raw = getComputedStyle(el, "::before").content;
      return raw === "none" || raw === "normal" ? raw : raw.replace(/^["']|["']$/g, "");
    };
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height) };
    };
    return {
      ws_count: allMarks.length,
      ws_in_line: lineMarks.length,
      ws_space: allMarks.filter((el) => el.dataset.ws === "space").length,
      ws_tab: allMarks.filter((el) => el.dataset.ws === "tab").length,
      // 逐字符映射用空格分隔的字符串（file.jsonl 只接受标量值）。
      ws_sequence: lineMarks.map((el) => el.dataset.ws).join(" "),
      ws_glyphs: lineMarks.map(glyphOf).join(" "),
      ws_color: lineMarks.length ? norm(getComputedStyle(lineMarks[0]).color) : null,
      ws_rects: lineMarks.map(rectOf),
    };
  };

  // 可选 `reveal`（change native-drag-reveal-scenario-dec14）：按压期间布局不动的读数。
  //   anchor：目标行里的参照文字（首次出现处的首字符）；报它的屏幕坐标（`view.coordsAtPos`，视口坐标）。
  //   widgets：CSS 选择器清单，报各自在场个数（渲染态构造 widget 的在场性）。
  //   save / against：save 把本次 anchor 坐标存进驱动内存（按名），against 报与已存坐标的差 dx / dy。
  // 只读 DOM / 几何，不 dispatch。WKWebView 的 coordsAtPos 有 ≤1px 截断，判「不动」按 |Δ| ≤ 1。
  const saved = (globalThis.__lumirRevealSaved ??= {});
  const revealReport = (view, line, spec) => {
    const at = line.text.indexOf(spec.anchor);
    if (at < 0) fatal(`第 ${line.number} 行里找不到参照文字 ${JSON.stringify(spec.anchor)}`);
    const rect = view.coordsAtPos(line.from + at, 1);
    if (!rect) fatal(`参照文字 ${JSON.stringify(spec.anchor)} 不在视口里（coordsAtPos 为 null）`);
    const x = round(rect.left);
    const y = round(rect.top);
    const out = { reveal_anchor_x: x, reveal_anchor_y: y, reveal_widgets: {} };
    for (const sel of spec.widgets ?? []) out.reveal_widgets[sel] = view.contentDOM.querySelectorAll(sel).length;
    out.reveal_widget_total = Object.values(out.reveal_widgets).reduce((a, b) => a + b, 0);
    out.reveal_sel_empty = view.state.selection.main.empty;
    if (spec.save) saved[spec.save] = { x, y };
    if (spec.against) {
      const base = saved[spec.against];
      if (!base) fatal(`没有名为 ${spec.against} 的已存坐标（先用 save 存基线）`);
      out.reveal_dx = round(x - base.x);
      out.reveal_dy = round(y - base.y);
      out.reveal_still = Math.abs(x - base.x) <= 1 && Math.abs(y - base.y) <= 1;
    }
    const cr = view.contentDOM.getBoundingClientRect();
    out.reveal_content_left = round(cr.left);
    out.reveal_content_top = round(cr.top);
    out.reveal_head = view.state.selection.main.head;
    out.reveal_anchor_sel = view.state.selection.main.anchor;
    return out;
  };

  const runProbe = (cmd) => {
    const view = findView();
    if (!view) fatal("找不到编辑器 EditorView（.editor-pane .cm-content 无 cmTile）");
    const doc = view.state.doc;
    const lineNo = cmd.line;
    if (!Number.isInteger(lineNo) || lineNo < 1 || lineNo > doc.lines) fatal(`目标行 ${lineNo} 不在文档里（共 ${doc.lines} 行）`);
    const line = doc.line(lineNo);
    const starts = rowStarts(view, line);
    // 行元素的高与行高的比值是第二重佐证（屏行序列已由 CM 自己给出，这里防止把「一行元素
    // 恰好很高」误读成折行）；取不到元素时如实记 null，不用 0 冒充。
    const element = view.contentDOM.querySelectorAll(".cm-line")[lineNo - 1] ?? null;
    const height = element ? element.getBoundingClientRect().height : null;
    const lineHeight = view.defaultLineHeight;
    const indent = cmd.indent ? indentReport(view, line, cmd.indent) : {};
    const container = cmd.container ? containerReport(view, line, cmd.container) : {};
    const reveal = cmd.reveal ? revealReport(view, line, cmd.reveal) : {};
    const wsMarks = cmd.wsMarks ? wsMarksReport(view, line) : {};
    return {
      ...indent,
      ...container,
      ...reveal,
      ...wsMarks,
      id: cmd.id,
      line: lineNo,
      from: line.from,
      to: line.to,
      text_len: line.text.length,
      row_starts: starts,
      row_count: starts.length,
      line_height: Math.round(lineHeight * 100) / 100,
      line_element_height: height === null ? null : Math.round(height * 100) / 100,
      wrapped: starts.length > 1 && (height === null || height > lineHeight * 1.5),
      doc_len: doc.length,
      head: view.state.selection.main.head,
      // 目标行上的列表 marker widget 数与组合态（change retire-bare-marker-editing-state 的转换时刻探针：
      // 段落后的 `1. ` 在组合期应为 0、提交后为 1，docs/specs/lists.md S4）。只读 DOM。
      marker_count: lineElementAt(view, line.from)?.querySelectorAll(".cm-lp-list-marker").length ?? null,
      composing_now: view.composing === true,
    };
  };

  const postReport = async (report) => {
    await fetch(`${ENDPOINT}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(report),
    }).catch(() => {});
  };

  let lastId = null;
  let running = false;
  const poll = async () => {
    if (running) return;
    running = true;
    try {
      const response = await fetch(`${ENDPOINT}/command`, { cache: "no-store" });
      if (response.status !== 200) return;
      const cmd = await response.json();
      if (!cmd || cmd.id === lastId) return;
      lastId = cmd.id;
      let report;
      try {
        report = runProbe(cmd);
      } catch (error) {
        report = { id: cmd.id, fatal: true, error: String(error?.message ?? error) };
      }
      await postReport(report);
    } catch {
      // 端点暂不可达 / 页面正在卸载：下一次轮询重试。
    } finally {
      running = false;
    }
  };

  fetch(`${ENDPOINT}/ready`, { method: "POST" }).catch(() => {});
  setInterval(() => void poll(), POLL_MS);
  void poll();
  console.log("[lumir-layout-probe] ready");
}
