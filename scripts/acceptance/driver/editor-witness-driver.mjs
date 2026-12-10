// 验收实例的只读编辑器文档见证探针（只在验收实例的 Vite dev server 注入）。
//
// 用途：给「视图 / 源码发散」类缺陷（AX 显示新文本、⌘S 却写旧内容、dirty 标记缺席）一个
// 机器读数，区分三类根因：
//   (a) 编辑从未进 CM 状态（WebKit 原生插入绕过 CM，纯 DOM 变更）；
//   (b) 编辑进了 CM 但未标 dirty / 保存写旧内容（save/dirty 缺陷）；
//   (c) 输入没被投递成真键盘事件（driver/environment）。
// 判据是 ⌘S 保存链路读的同一份 source of truth——`view.state.doc.toString()` 全文——
// 加上主选区、FNV-1a 哈希与 declaredRoute（场景声明的输入通道标签，cgevent / press_key / type_text）。
// **严格只读**：只读 EditorState / EditorView，不 dispatch、不改选区、不改文档、不改焦点。
// 报告写回 dev-server，由 runner 落到隔离 env，场景用 file.jsonl 断言。

const ENDPOINT = "/__lumir-acceptance-editor-witness";
const POLL_MS = 150;

if (!globalThis.__lumirAcceptanceEditorWitness) {
  globalThis.__lumirAcceptanceEditorWitness = true;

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

  const hashDoc = (text) => {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };

  // 光标落点读数（change propose-table-selection-shape-dec09「空 cell 的编辑位置」）：原生 DOM 选区焦点所在的 grid cell
  //（`L<行号>C<列号>`，列号 = aria-colindex；焦点不是 cell 内的文本节点时 null）与绘制光标是否落在该 cell 盒内、高 ≤ 行高。
  // 只读 DOM 几何，不改选区 / 焦点。输入法把 marked text 写在原生 DOM 选区处——caret_cell 就是 IME 会落字的那一格。
  const caretProbe = (view) => {
    const sel = document.getSelection();
    const focus = sel?.focusNode ?? null;
    const textNode = focus !== null && focus.nodeType === Node.TEXT_NODE;
    const cell = textNode ? focus.parentElement?.closest(".cm-lp-table-cell") ?? null : null;
    let caretCell = null;
    if (cell) {
      const line = cell.closest(".cm-line");
      const lineNo = line ? view.state.doc.lineAt(view.posAtDOM(line, 0)).number : 0;
      caretCell = `L${lineNo}C${cell.getAttribute("aria-colindex")}`;
    }
    const cursor = view.dom.querySelector(".cm-cursorLayer .cm-cursor");
    const c = cursor ? cursor.getBoundingClientRect() : null;
    const box = cell ? cell.getBoundingClientRect() : null;
    const lh = cell ? parseFloat(getComputedStyle(cell).lineHeight) : null;
    const cursorInCell = c !== null && box !== null && lh !== null
      ? c.left >= box.left - 1 && c.right <= box.right + 1 && c.top >= box.top - 1 && c.bottom <= box.bottom + 1 && c.height >= 1 && c.height <= lh + 1
      : null;
    return {
      caret_text_node: textNode,
      caret_cell: caretCell,
      cursor_in_cell: cursorInCell,
      cursor_h: c ? Math.round(c.height * 100) / 100 : null,
      cell_line_h: lh,
    };
  };

  // 事务序探针（change propose-table-selection-shape-dec09 tasks 6.5b；Alex 2026-12-11 真机：矩形上拼音提交后要 ⌘Z 三次、
  // Esc 取消后两格停在清空态）：记录真实组合期间编辑器收到的每个事务（userEvent / addToHistory / 是否改文档 / 改动 / 选区 /
  // 组合状态 / 事务后的撤销栈深度）与输入相关的 DOM 事件（keydown keyCode、composition*、beforeinput / input 的 inputType /
  // data / isComposing）。**只读**：包一层 view.update 记账后原样转交（不改事务、不 dispatch）；监听只用 capture 观察、不拦截。
  // 每次报告带出上次报告以来的记录并清空（上限 400 条，超出只留最新）。文本只取合成 fixture 的改动片段（≤ 40 字符）。
  const TRACE_MAX = 400;
  let trace = [];
  let traceStart = performance.now();
  const historyDepth = (state) => {
    const hist = (state.values ?? []).find((v) => v && typeof v === "object" && Array.isArray(v.done) && Array.isArray(v.undone));
    return hist ? { undo: hist.done.length, redo: hist.undone.length } : { undo: null, redo: null };
  };
  const pushTrace = (entry) => {
    trace.push({ t: Math.round(performance.now() - traceStart), ...entry });
    if (trace.length > TRACE_MAX) trace = trace.slice(trace.length - TRACE_MAX);
  };
  const tapView = (view) => {
    if (view.__lumirWitnessTap) return;
    view.__lumirWitnessTap = true;
    const original = view.update.bind(view);
    view.update = (transactions) => {
      for (const tr of transactions) {
        const Tr = tr.constructor;
        const changes = [];
        tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => changes.push([fromA, toA, inserted.toString().slice(0, 40)]));
        const main = tr.state.selection.main;
        const depth = historyDepth(tr.state);
        pushTrace({
          kind: "tx",
          user: tr.annotation(Tr.userEvent) ?? null,
          hist: tr.annotation(Tr.addToHistory) ?? null,
          doc: tr.docChanged,
          changes,
          sel: [main.anchor, main.head, main.assoc],
          selSet: tr.selection !== undefined,
          composing: view.composing,
          compStarted: view.compositionStarted,
          undo: depth.undo,
          redo: depth.redo,
        });
      }
      return original(transactions);
    };
    for (const type of ["keydown", "compositionstart", "compositionupdate", "compositionend", "beforeinput", "input"]) {
      view.contentDOM.addEventListener(type, (event) => {
        pushTrace({
          kind: "ev",
          type,
          keyCode: type === "keydown" ? event.keyCode : undefined,
          key: type === "keydown" ? event.key : undefined,
          inputType: event.inputType,
          data: typeof event.data === "string" ? event.data.slice(0, 40) : event.data ?? null,
          isComposing: event.isComposing,
          trusted: event.isTrusted,
        });
      }, { capture: true });
    }
  };

  const runProbe = (cmd) => {
    const view = findView();
    if (!view) fatal("找不到编辑器 EditorView（.editor-pane .cm-content 无 cmTile）");
    const doc = view.state.doc.toString();
    const sel = view.state.selection.main;
    const depth = historyDepth(view.state);
    const traced = trace;
    trace = [];
    traceStart = performance.now();
    return {
      ...caretProbe(view),
      undo_depth: depth.undo,
      redo_depth: depth.redo,
      trace: traced,
      id: cmd.id,
      declaredRoute: cmd.declaredRoute,
      doc,
      doc_len: doc.length,
      lines: view.state.doc.lines,
      head: sel.head,
      anchor: sel.anchor,
      from: sel.from,
      to: sel.to,
      empty: sel.empty,
      doc_hash: hashDoc(doc),
      focused: view.hasFocus,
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
      const tapped = findView();
      if (tapped) tapView(tapped);
      const response = await fetch(`${ENDPOINT}/command`, { cache: "no-store" });
      if (response.status !== 200) return;
      const cmd = await response.json();
      if (!cmd || cmd.id === lastId) return;
      lastId = cmd.id;
      let report;
      try {
        report = runProbe(cmd);
      } catch (error) {
        report = { id: cmd.id, declaredRoute: cmd.declaredRoute, fatal: true, error: String(error?.message ?? error) };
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
  console.log("[lumir-editor-witness] ready");
}
