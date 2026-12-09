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

  const runProbe = (cmd) => {
    const view = findView();
    if (!view) fatal("找不到编辑器 EditorView（.editor-pane .cm-content 无 cmTile）");
    const doc = view.state.doc.toString();
    const sel = view.state.selection.main;
    return {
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
