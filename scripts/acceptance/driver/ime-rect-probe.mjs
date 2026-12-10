// 探针 1.1（change propose-table-selection-shape-dec09，tasks 1.1）：WKWebView 上在 cell 矩形选区开始 IME 组合。
//
// dev-only：只由 ime-driver.mjs 在 rect-* case 上动态 import（验收实例的 Vite dev server 注入，
// apply:"serve"，dist/ 零标识）。本文件**不是产品实现**：矩形形状、收拢、事务层兜底、组合标志都是
// 本探针自带的**原型**（fixture 形态的最小行切分：首尾管道、无转义），用来回答三条路径在真实
// WKWebView 里的 JS 侧可行性；产品实现按探针结论另写（tasks 2.x / 6.5）。
//
// 证据边界（与 271 同口径）：CompositionEvent / InputEvent 全部 isTrusted:false，marked text 的 DOM
// 默认动作由本文件用 Range/文本节点执行。它证明「CM + 原型挂点在真实 WKWebView 里按该序列的结果」，
// **不证明原生 TSM 是否跟随收拢后的位置组合**（README「native WKWebView IME 不可达」条）。原生终判走
// 场景正文的人工矩阵：rect-arm-* case 只装原型并建矩形选区，随后由人用真实输入法操作。
//
// 路径（design.md §12）：
//   main   —— 挂点（compositionstart 或 keydown 229）上 dispatch「清空被覆盖格 + 光标到左上格内容起点」；
//   select —— 挂点上只 dispatch 选区（选中左上格内容），不改文档；
//   refuse —— keydown 229 / compositionstart 上 preventDefault，不收拢。
// 三条路径都装同一个原型事务层兜底：矩形仍在时，不带原型标记、且改文档的事务一律拒收（返回 []）。
// *-early 变体：marked text 在挂点**之前**就进了 DOM（模拟 WebKit 先改 DOM），读兜底拒收后 DOM 是否重新同步回 state。
// rect-compose-trailing：折叠光标停在行尾管道之外开始组合，原型归一过滤器带组合标志门控，记录组合期
// 每个事务「门控后改写次数」与「不门控时会改写的次数」。

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const fatal = (message) => {
  const error = new Error(message);
  error.fatal = true;
  throw error;
};

const inputEvent = (type, inputType, data, isComposing, cancelable = true) => {
  const event = new InputEvent(type, { bubbles: true, cancelable, composed: true, data: data ?? null, isComposing: Boolean(isComposing) });
  if (event.inputType !== inputType) Object.defineProperty(event, "inputType", { value: inputType });
  if (event.isComposing !== Boolean(isComposing)) Object.defineProperty(event, "isComposing", { value: Boolean(isComposing) });
  return event;
};
const compositionEvent = (type, data = "") => new CompositionEvent(type, { bubbles: true, cancelable: true, composed: true, data });
const keydown229 = () => {
  const event = new KeyboardEvent("keydown", { key: "Process", bubbles: true, cancelable: true, isComposing: false });
  Object.defineProperty(event, "keyCode", { get: () => 229 });
  return event;
};

/** 与应用同一实例的 CM 模块：动态 bare import 经 Vite 改写为同一 deps URL；instanceof 不成立即 fatal。 */
async function modules(view) {
  if (globalThis.__lumirRectProbe?.mods) return globalThis.__lumirRectProbe.mods;
  const [state, viewMod, commands] = await Promise.all([
    import("@codemirror/state"),
    import("@codemirror/view"),
    import("@codemirror/commands"),
  ]);
  if (!(view.state instanceof state.EditorState) || !(view instanceof viewMod.EditorView)) {
    fatal("探针取到的 @codemirror/state|view 与应用不是同一实例（Vite deps URL 不一致）");
  }
  return { state, view: viewMod, commands };
}

/** fixture 形态的最小行切分（首尾管道、无转义）：slot = 相邻两根管道之间；content = 去两侧空白。 */
function rowCells(doc, lineNo) {
  const line = doc.line(lineNo);
  const text = line.text;
  const pipes = [];
  for (let i = 0; i < text.length; i += 1) if (text[i] === "|") pipes.push(i);
  if (pipes.length < 2 || text.trimStart()[0] !== "|") fatal("目标行不是首尾管道的表格行：" + JSON.stringify(text));
  const cells = [];
  for (let k = 0; k + 1 < pipes.length; k += 1) {
    const from = line.from + pipes[k] + 1;
    const to = line.from + pipes[k + 1];
    const slot = text.slice(pipes[k] + 1, pipes[k + 1]);
    const lead = slot.length - slot.trimStart().length;
    const trail = slot.length - slot.trimEnd().length;
    cells.push({ from, to, cfrom: from + lead, cto: to - trail });
  }
  return { line, cells, firstPipe: line.from + pipes[0], lastPipe: line.from + pipes[pipes.length - 1] };
}

function install(view, mods) {
  const probe = globalThis.__lumirRectProbe ?? (globalThis.__lumirRectProbe = {});
  if (probe.installed) return probe;
  const { StateEffect, StateField, Annotation, Compartment, EditorState, Prec } = mods.state;
  probe.mods = mods;
  probe.compartment = new Compartment();
  probe.edit = Annotation.define();
  probe.composingEffect = StateEffect.define();
  probe.composingField = StateField.define({
    create: () => false,
    update(value, tr) {
      for (const effect of tr.effects) if (effect.is(probe.composingEffect)) return effect.value;
      return value;
    },
  });
  probe.log = [];
  probe.rect = null;
  probe.rectActive = false;
  probe.rejected = 0;
  probe.hookFired = null;
  // 记录层：每个经过过滤器的事务（最后一个看到）。
  const logger = Prec.lowest(EditorState.transactionFilter.of((tr) => {
    const sel = tr.selection ? tr.selection.main : null;
    probe.log.push({
      t: Math.round(performance.now()),
      userEvent: tr.annotation(mods.state.Transaction.userEvent) ?? null,
      docChanged: tr.docChanged,
      sel: sel ? [sel.anchor, sel.head] : null,
      composing: view.compositionStarted,
      field: tr.startState.field(probe.composingField, false) ?? null,
      probeEdit: tr.annotation(probe.edit) === true,
    });
    return tr;
  }));
  view.dispatch({ effects: StateEffect.appendConfig.of([probe.composingField, probe.compartment.of([]), logger]) });
  probe.installed = true;
  return probe;
}

function collapse(view, probe, mode) {
  const rect = probe.rect;
  const top = rect.cells[0];
  if (mode === "main") {
    const changes = rect.cells.filter((c) => c.cfrom < c.cto).map((c) => ({ from: c.cfrom, to: c.cto }));
    view.dispatch({ changes, selection: { anchor: top.cfrom }, annotations: [probe.edit.of(true)], userEvent: "input.type" });
  } else if (mode === "select") {
    view.dispatch({ selection: { anchor: top.cfrom, head: top.cto }, annotations: [probe.edit.of(true)] });
  }
  probe.rectActive = false;
}

function pathExtension(view, probe, path, hook) {
  const { EditorState, Prec } = probe.mods.state;
  const { EditorView } = probe.mods.view;
  // 原型事务层兜底：矩形仍在时拒收不带原型标记、改文档的事务（产品 tasks 6.1a 的同形）。
  const guard = EditorState.transactionFilter.of((tr) => {
    if (!probe.rectActive || !tr.docChanged || tr.annotation(probe.edit) === true) return tr;
    probe.rejected += 1;
    return [];
  });
  const fire = (event, at) => {
    if (!probe.rectActive) return false;
    probe.hookFired = { at, prevented: false };
    if (path === "refuse") {
      event.preventDefault();
      probe.hookFired.prevented = event.defaultPrevented;
      return true;
    }
    collapse(view, probe, path);
    return false;
  };
  const handlers = Prec.highest(EditorView.domEventHandlers({
    keydown: (event) => (event.keyCode === 229 && (hook === "keydown" || path === "refuse") ? fire(event, "keydown229") : false),
    compositionstart: (event) => (hook === "compositionstart" ? fire(event, "compositionstart") : false),
  }));
  return [guard, handlers];
}

/** 原型归一过滤器 + 组合标志（design.md §5.1 的门控）：只对非空 main 选区、端点在行尾管道之外 / 行首管道之前时钳进末 / 首格。 */
function normalizeExtension(view, probe, lineNo) {
  const { EditorState } = probe.mods.state;
  const { EditorView } = probe.mods.view;
  probe.norm = { gatedRewrites: 0, ungatedWouldRewrite: 0, composingTrs: 0, flagWrites: [] };
  const clampSel = (state) => {
    const main = state.selection.main;
    if (main.empty) return null;
    let row;
    try { row = rowCells(state.doc, lineNo); } catch { return null; }
    const clampPos = (pos) => {
      if (state.doc.lineAt(pos).number !== lineNo) return pos;
      if (pos > row.lastPipe) return row.cells[row.cells.length - 1].cto;
      if (pos <= row.firstPipe) return row.cells[0].cfrom;
      return pos;
    };
    const anchor = clampPos(main.anchor);
    const head = clampPos(main.head);
    return anchor === main.anchor && head === main.head ? null : { anchor, head };
  };
  const filter = EditorState.transactionFilter.of((tr) => {
    const composing = tr.startState.field(probe.composingField) || tr.state.field(probe.composingField);
    const target = tr.selection || tr.docChanged ? clampSel(tr.state) : null;
    if (composing) {
      probe.norm.composingTrs += 1;
      if (target) probe.norm.ungatedWouldRewrite += 1;
      return tr;
    }
    if (!target) return tr;
    probe.norm.gatedRewrites += 1;
    return [tr, { selection: target, sequential: true }];
  });
  const flag = EditorView.domEventObservers({
    compositionstart: (_e, v) => { probe.norm.flagWrites.push("start"); v.dispatch({ effects: probe.composingEffect.of(true) }); },
    compositionend: (_e, v) => { probe.norm.flagWrites.push("end"); setTimeout(() => v.dispatch({ effects: probe.composingEffect.of(false) }), 0); },
  });
  return [filter, flag];
}

function syncDomSelection(view) {
  const main = view.state.selection.main;
  const a = view.domAtPos(main.anchor);
  const h = view.domAtPos(main.head);
  const selection = window.getSelection();
  selection.setBaseAndExtent(a.node, a.offset, h.node, h.offset);
}

/** marked text 进 DOM：替换当前 DOM 选区（WebKit 以选中范围为组合起点的近似），返回文本节点。 */
function insertMarked(text) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) fatal("没有 DOM Selection，无法放 marked text");
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  const after = document.createRange();
  after.setStart(node, node.nodeValue.length);
  after.collapse(true);
  selection.removeAllRanges();
  selection.addRange(after);
  return node;
}

const lineElement = (view, lineNo) => {
  const line = view.state.doc.line(lineNo);
  const dom = view.domAtPos(line.from).node;
  const el = dom.nodeType === 1 ? dom : dom.parentElement;
  return el?.closest(".cm-line") ?? null;
};

async function settle(view, minMs = 350, timeoutMs = 4000) {
  const started = performance.now();
  let last = null;
  let stable = 0;
  while (performance.now() - started < timeoutMs) {
    await nextFrame();
    const doc = view.state.doc.toString();
    stable = doc === last ? stable + 1 : 0;
    last = doc;
    if (!view.compositionStarted && stable >= 2 && performance.now() - started >= minMs) return false;
    await sleep(16);
  }
  return true;
}

function posOfNode(view, node) {
  try { return node && node.isConnected ? view.posAtDOM(node, 0) : null; } catch { return null; }
}

export async function runRectCase(cmd, findView) {
  const view = findView();
  if (!view) fatal("找不到编辑器 EditorView");
  const mods = await modules(view);
  const probe = install(view, mods);
  const { undo, redo, undoDepth } = mods.commands;
  const name = cmd.case;
  const lineNo = cmd.line;
  // 基线：每个 case 开始前把文档重置为场景打开时的 fixture 原文（不进撤销历史），选区与原型同时复位。
  probe.base ??= view.state.doc.toString();
  const base = probe.base;
  if (view.state.doc.toString() !== base) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: base }, annotations: [mods.state.Transaction.addToHistory.of(false), probe.edit.of(true)] });
  }
  probe.rectActive = false;
  view.dispatch({ effects: probe.compartment.reconfigure([]) });
  await nextFrame();

  const report = { id: cmd.id, run_tag: cmd.runTag, case: name, fatal: false, error: "", synthetic: true, probe: "table-rect-ime-1.1",
    path: null, hook: null, early: false, doc_before: base, event_sequence: [] };
  const content = view.contentDOM;
  view.focus();

  if (name === "rect-compose-trailing") {
    const row = rowCells(view.state.doc, lineNo);
    view.dispatch({ effects: probe.compartment.reconfigure(normalizeExtension(view, probe, lineNo)) });
    const caret = row.line.to;
    view.dispatch({ selection: { anchor: caret } });
    await nextFrame();
    syncDomSelection(view);
    await nextFrame();
    probe.log = [];
    const t0 = Math.round(performance.now());
    content.dispatchEvent(keydown229());
    content.dispatchEvent(compositionEvent("compositionstart"));
    await nextFrame();
    content.dispatchEvent(inputEvent("beforeinput", "insertCompositionText", cmd.text, true));
    const marked = insertMarked(cmd.text);
    content.dispatchEvent(inputEvent("input", "insertCompositionText", cmd.text, true));
    await sleep(120);
    report.sel_during = [view.state.selection.main.anchor, view.state.selection.main.head];
    report.doc_during = view.state.doc.toString();
    content.dispatchEvent(inputEvent("beforeinput", "insertFromComposition", cmd.commit, true));
    marked.nodeValue = cmd.commit;
    content.dispatchEvent(inputEvent("input", "insertFromComposition", cmd.commit, true));
    content.dispatchEvent(compositionEvent("compositionend"));
    report.settle_timeout = await settle(view);
    report.path = "normalize-gated";
    report.start_caret = caret;
    report.doc_final = view.state.doc.toString();
    report.sel_final = [view.state.selection.main.anchor, view.state.selection.main.head];
    report.composing_trs = probe.norm.composingTrs;
    report.gated_rewrites_during_composition = 0; // 门控分支对组合期事务恒原样返回；下一行是实测的组合期外改写次数
    report.rewrites_outside_composition = probe.norm.gatedRewrites;
    report.ungated_would_rewrite = probe.norm.ungatedWouldRewrite;
    report.flag_writes = probe.norm.flagWrites;
    report.tr_log = probe.log.filter((e) => e.t >= t0);
    report.field_final = view.state.field(probe.composingField);
    view.dispatch({ effects: probe.compartment.reconfigure([]) });
    return report;
  }

  if (name === "rect-control-cell") {
    // 对照组：不建矩形、不装原型，折叠光标在首格内容中间（c|x）组合——今天的 cell 内组合路径。
    // 用来区分「矩形路径的读数」与「合成驱动在 grid cell 里本身能否把 marked text 留在 DOM」。
    const row = rowCells(view.state.doc, lineNo);
    const caret = row.cells[0].cfrom + 1;
    view.dispatch({ selection: { anchor: caret } });
    await nextFrame();
    syncDomSelection(view);
    await nextFrame();
    const depth0 = undoDepth(view.state);
    content.dispatchEvent(keydown229());
    content.dispatchEvent(compositionEvent("compositionstart"));
    await nextFrame();
    content.dispatchEvent(inputEvent("beforeinput", "insertCompositionText", cmd.text, true));
    const marked = insertMarked(cmd.text);
    content.dispatchEvent(inputEvent("input", "insertCompositionText", cmd.text, true));
    await sleep(120);
    report.path = "control";
    report.marked_connected = marked.isConnected;
    report.marked_pos = posOfNode(view, marked);
    report.doc_during = view.state.doc.toString();
    content.dispatchEvent(inputEvent("beforeinput", "insertFromComposition", cmd.commit, true));
    if (marked.isConnected) marked.nodeValue = cmd.commit;
    content.dispatchEvent(inputEvent("input", "insertFromComposition", cmd.commit, true));
    content.dispatchEvent(compositionEvent("compositionend"));
    report.settle_timeout = await settle(view);
    report.doc_final = view.state.doc.toString();
    report.row_state = view.state.doc.line(lineNo).text;
    report.row_dom = lineElement(view, lineNo)?.textContent ?? null;
    report.undo_depth_added = undoDepth(view.state) - depth0;
    return report;
  }

  const arm = name.startsWith("rect-arm-");
  const parts = name.replace(/^rect-(arm-)?/, "").split("-");
  const path = parts[0];
  if (!["main", "select", "refuse"].includes(path)) fatal("未知 rect case " + name);
  const hook = parts.includes("keydown") ? "keydown" : "compositionstart";
  const early = parts.includes("early");
  const cancel = parts.includes("cancel");
  Object.assign(report, { path, hook, early, cancel });

  const row = rowCells(view.state.doc, lineNo);
  // 矩形 = 同一行首两格：anchor 在首格内容起点、head 在第二格内容末端（跨一根隐藏管道符）。
  const rectCells = row.cells.slice(0, 2);
  probe.rect = { cells: rectCells };
  view.dispatch({ effects: probe.compartment.reconfigure(pathExtension(view, probe, path, hook)) });
  view.dispatch({ selection: { anchor: rectCells[0].cfrom, head: rectCells[1].cto } });
  await nextFrame();
  syncDomSelection(view);
  await nextFrame();
  probe.rectActive = true;
  probe.rejected = 0;
  probe.hookFired = null;
  probe.log = [];
  report.rect_sel = [view.state.selection.main.anchor, view.state.selection.main.head];
  report.rect_slice = view.state.sliceDoc(rectCells[0].cfrom, rectCells[1].cto);
  const depth0 = undoDepth(view.state);
  if (arm) {
    // 人工矩阵：只装原型、建矩形，留给真实输入法；不派发任何合成事件。
    report.armed = true;
    report.depth0 = depth0;
    probe.armDepth0 = depth0;
    return report;
  }

  let marked = null;
  if (early) {
    marked = insertMarked(cmd.text);
    report.event_sequence.push("dom:marked-before-hook");
  }
  const kd = keydown229();
  content.dispatchEvent(kd);
  report.keydown_prevented = kd.defaultPrevented;
  report.event_sequence.push("keydown229");
  const cs = compositionEvent("compositionstart");
  content.dispatchEvent(cs);
  report.compositionstart_prevented = cs.defaultPrevented;
  report.event_sequence.push("compositionstart");
  await nextFrame();
  report.composition_started_after_hook = view.compositionStarted;
  report.hook_fired = probe.hookFired;
  report.doc_after_hook = view.state.doc.toString();
  report.sel_after_hook = [view.state.selection.main.anchor, view.state.selection.main.head];
  if (!early) {
    content.dispatchEvent(inputEvent("beforeinput", "insertCompositionText", cmd.text, true));
    marked = insertMarked(cmd.text);
    content.dispatchEvent(inputEvent("input", "insertCompositionText", cmd.text, true));
    report.event_sequence.push("insertCompositionText");
  } else {
    content.dispatchEvent(inputEvent("input", "insertCompositionText", cmd.text, true));
    report.event_sequence.push("input:insertCompositionText(early)");
  }
  await sleep(120);
  report.marked_pos = posOfNode(view, marked);
  report.marked_connected = Boolean(marked?.isConnected);
  report.doc_during = view.state.doc.toString();
  report.sel_during = [view.state.selection.main.anchor, view.state.selection.main.head];
  const expectedText = cancel ? null : cmd.commit;
  if (cancel) {
    if (marked?.isConnected) marked.nodeValue = "";
    content.dispatchEvent(inputEvent("input", "deleteCompositionText", null, true));
    content.dispatchEvent(compositionEvent("compositionend"));
    report.event_sequence.push("cancel", "compositionend");
  } else {
    content.dispatchEvent(inputEvent("beforeinput", "insertFromComposition", cmd.commit, true));
    if (marked?.isConnected) marked.nodeValue = cmd.commit;
    content.dispatchEvent(inputEvent("input", "insertFromComposition", cmd.commit, true));
    content.dispatchEvent(compositionEvent("compositionend"));
    report.event_sequence.push("insertFromComposition", "compositionend");
  }
  report.settle_timeout = await settle(view);
  const finalDoc = view.state.doc.toString();
  report.doc_final = finalDoc;
  report.sel_final = [view.state.selection.main.anchor, view.state.selection.main.head];
  report.row_state = view.state.doc.line(lineNo).text;
  const rowEl = lineElement(view, lineNo);
  report.row_dom = rowEl?.textContent ?? null;
  const probeText = expectedText ?? cmd.text;
  report.state_has_text = report.row_state.includes(probeText);
  report.dom_has_text = (report.row_dom ?? "").includes(probeText) || (marked?.isConnected === true && (marked.nodeValue ?? "") !== "");
  report.dom_state_divergent = report.state_has_text !== report.dom_has_text;
  report.rejected_trs = probe.rejected;
  report.undo_depth_added = undoDepth(view.state) - depth0;
  // 一次撤销能否回到矩形前的文档与矩形选区（收拢 + 提交合成一个撤销步 / 取消后撤回收拢）
  undo(view);
  await nextFrame();
  report.after_one_undo_doc_is_base = view.state.doc.toString() === base;
  report.after_one_undo_sel = [view.state.selection.main.anchor, view.state.selection.main.head];
  redo(view);
  await nextFrame();
  report.redo_restores_final = view.state.doc.toString() === finalDoc;
  report.tr_log = probe.log;
  probe.rectActive = false;
  view.dispatch({ effects: probe.compartment.reconfigure([]) });
  return report;
}

/** rect-arm-* 之后的人工读数：不派发事件，只读文档 / 选区 / 兜底拒收次数 / 撤销深度。 */
export async function readArmed(cmd, findView) {
  const view = findView();
  const probe = globalThis.__lumirRectProbe;
  if (!view || !probe?.installed) fatal("rect-read 之前没有 rect-arm-*");
  const { undoDepth } = probe.mods.commands;
  return { id: cmd.id, run_tag: cmd.runTag, case: cmd.case, fatal: false, error: "", synthetic: false, probe: "table-rect-ime-1.1",
    doc_before: probe.base, doc_final: view.state.doc.toString(), sel_final: [view.state.selection.main.anchor, view.state.selection.main.head],
    row_state: view.state.doc.line(cmd.line).text, row_dom: lineElement(view, cmd.line)?.textContent ?? null,
    rejected_trs: probe.rejected, hook_fired: probe.hookFired, undo_depth_added: undoDepth(view.state) - (probe.armDepth0 ?? 0), tr_log: probe.log };
}
