// 验收实例的只读编辑器几何探针（只在验收实例的 Vite dev server 注入）。
//
// 边界：只读 EditorState / EditorView 的**当次几何**，不 dispatch、不改选区、不改文档；报告写
// 回 dev-server，由 runner 落到隔离 env。用途是给「软折行前提」这类排版判据一个真实
// WKWebView 的机器读数——源文件里的长文本 / 没有硬换行不能证明当前窗口真的折行（宽度、字体、
// 缩放任一变化都会让前提失效）。
//
// 协议：GET /__lumir-acceptance-layout/command（runner 下发的单条命令）→ 执行 →
// POST /__lumir-acceptance-layout/report。报告不含真实 vault 内容；fixture 是合成文本。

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
    return {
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
