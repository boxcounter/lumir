// WKWebView 合成 IME 序列驱动（只在验收实例的 Vite dev server 注入）。
//
// 边界：本文件派发的 CompositionEvent / InputEvent 全部 `isTrusted: false`；DOM 默认动作由
// 驱动自己用 Range/文本节点执行。它证明产品 JS 路径（nativeEditGate 的 deleteCompositionText
// 接管、scheduleCompositionSettle 恢复链、有界解析）在真实 WKWebView 里按观测到的序列工作，
// **不是**原生 TSM / 候选窗 / marked text 的替代。组合期冻结分支不在此序列的区分范围内
// （M1 去冻结后仍 PASS：组合期 state 语法树未跟上 list），冻结承诺归 156 / 262 人工矩阵。
//
// 协议：GET /__lumir-ime/command（runner 下发的单条命令）→ 执行 → POST /__lumir-ime/report。
// 报告不含真实 vault 内容；fixture 是合成文本。

const ENDPOINT = "/__lumir-ime";
const POLL_MS = 150;
const RENDER_FRAME_MS = 16;
// 收束判定的最小观察窗：必须覆盖恢复链 16ms / 100ms / 250ms 三档重试周期里最低的
// 250ms，留一帧余量。只看「连续两拍稳定」会在 100 / 250ms 的错误重建之前就返回。
const MIN_SETTLE_WINDOW_MS = 300;
// 组合期冻结观察窗：至少覆盖 ListLayout 16ms 后台 timer 的发布延迟。
const COMPOSING_OBSERVE_MS = 120;

if (!globalThis.__lumirImeDriver) {
  globalThis.__lumirImeDriver = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const fatal = (message) => {
    const error = new Error(message);
    error.fatal = true;
    throw error;
  };

  const findView = () => {
    const contents = [...document.querySelectorAll(".editor-pane .cm-content")];
    const views = contents.map((el) => el.cmTile?.root?.view).filter(Boolean);
    return (
      views.find((view) => view.hasFocus) ??
      views.find((view) => view.state.doc.toString().includes("词汇")) ??
      views[0] ??
      null
    );
  };

  const lineAt = (view, lineNo) => {
    const doc = view.state.doc;
    if (!Number.isInteger(lineNo) || lineNo < 1 || lineNo > doc.lines) fatal(`目标行 ${lineNo} 不在文档里（共 ${doc.lines} 行）`);
    const line = doc.line(lineNo);
    // fixture 的目标行是 `- `：内容起点在 marker + 一个空格之后；空项也钳到行末。
    const pos = Math.min(line.to, line.from + 2);
    return { line, pos };
  };

  const lineElement = (view, lineNo) => view.contentDOM.querySelectorAll(".cm-line")[lineNo - 1] ?? null;
  const lineText = (view, lineNo) => lineElement(view, lineNo)?.textContent ?? "";
  const markerCount = (view, lineNo) => lineElement(view, lineNo)?.querySelectorAll(".cm-lp-list-marker").length ?? 0;

  const treeAvailable = (view, pos) => {
    const values = view.state.values ?? [];
    const lang = values.find((value) => value && typeof value === "object" && "context" in value && "tree" in value);
    return Boolean(lang?.context?.isDone?.(Math.min(pos, view.state.doc.length)));
  };

  const sample = (view, lineNo, targetPos) => {
    const doc = view.state.doc;
    return {
      doc: doc.toString(),
      doc_len: doc.length,
      marker: markerCount(view, lineNo),
      prev_dom: lineText(view, lineNo - 1),
      target_dom: lineText(view, lineNo),
      next_dom: lineText(view, lineNo + 1),
      head: view.state.selection.main.head,
      target_pos: targetPos,
      composing: view.compositionStarted,
      available: treeAvailable(view, doc.line(lineNo).to),
    };
  };

  const focusAt = async (view, pos) => {
    view.focus();
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    await nextFrame();
    // CM 的模型选区更新与 DOM Selection 不一定同一拍；显式把 DOM Selection 放到目标位，
    // 否则连续 case 会沿用上一 case 留下的 DOM 位置（实测 delete-empty 的 s 落在行首）。
    const dom = view.domAtPos(pos);
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(dom.node, dom.offset);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    await nextFrame();
    if (!selection || selection.rangeCount === 0 || !view.contentDOM.contains(selection.anchorNode)) {
      fatal("DOM Selection 未落在编辑器 contentDOM 内（焦点/选区前置失败）");
    }
    if (view.state.selection.main.head !== pos) {
      fatal(`DOM Selection 已设置但模型选区 head=${view.state.selection.main.head}，期望 ${pos}`);
    }
  };

  const inputEvent = (type, inputType, data, isComposing, cancelable = true) => {
    const event = new InputEvent(type, {
      bubbles: true,
      cancelable,
      composed: true,
      data: data ?? null,
      isComposing: Boolean(isComposing),
    });
    if (event.inputType !== inputType) Object.defineProperty(event, "inputType", { value: inputType });
    if (event.isComposing !== Boolean(isComposing)) Object.defineProperty(event, "isComposing", { value: Boolean(isComposing) });
    return event;
  };

  const compositionEvent = (type, data = "") =>
    new CompositionEvent(type, { bubbles: true, cancelable: true, composed: true, data });

  const insertTextAtSelection = (view, text) => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) fatal("没有 DOM Selection，无法改 DOM Range");
    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(true);
    const node = document.createTextNode(text);
    range.insertNode(node);
    const after = document.createRange();
    after.setStart(node, node.nodeValue.length);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    return node;
  };

  const replaceMarkedText = (node, text) => {
    if (!node || !node.isConnected) fatal("marked text 文本节点已失联，无法替换");
    node.nodeValue = text;
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(node, node.nodeValue.length);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const hasShield = (view, lineNo) => Boolean(lineElement(view, lineNo)?.querySelector(".cm-lp-source-shield"));

  /** 模拟不可取消 pending delete 的浏览器默认动作：向后删 caret 前的可编辑文本。
   *  shield 存在时没有可删文本，返回 false（证明原子 widget 阻止了默认删除）。 */
  const simulatePendingDelete = (view, lineNo) => {
    const line = lineElement(view, lineNo);
    if (!line || line.querySelector(".cm-lp-source-shield")) return false;
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let text = null;
    while (walker.nextNode()) text = walker.currentNode;
    if (text && typeof text.nodeValue === "string" && text.nodeValue.endsWith("- ")) {
      text.nodeValue = text.nodeValue.slice(0, -2);
      return true;
    }
    return false;
  };

  const deleteLastGrapheme = (node) => {
    if (!node || !node.isConnected) return false;
    const chars = Array.from(node.nodeValue ?? "");
    if (chars.length === 0) return false;
    node.nodeValue = chars.slice(0, -1).join("");
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStart(node, node.nodeValue.length);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  };

  /** 组合期逐帧采样目标行 marker：冻结若失效，16ms 后台 timer 发布的 widget 会被这里读到，
   *  而不是被 compositionend 后的收束掩盖。 */
  const observeComposing = async (view, lineNo, timeoutMs = COMPOSING_OBSERVE_MS) => {
    const started = performance.now();
    let peak = 0;
    while (performance.now() - started < timeoutMs) {
      await nextFrame();
      peak = Math.max(peak, markerCount(view, lineNo));
      await sleep(RENDER_FRAME_MS);
    }
    return peak;
  };

  const waitDoc = async (view, predicate, timeoutMs = 3000) => {
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      if (predicate(view.state.doc.toString())) return true;
      await nextFrame();
    }
    return false;
  };

  const waitSettled = async (view, lineNo, expectedMarker, timeoutMs) => {
    const started = performance.now();
    let lastDoc = null;
    let stable = 0;
    let peak = 0;
    let prevMinLen = Infinity;
    let prevFinal = "";
    let nextFinal = "";
    let settleTimeout = false;
    while (performance.now() - started < timeoutMs) {
      await nextFrame();
      const reading = sample(view, lineNo, 0);
      peak = Math.max(peak, reading.marker);
      prevMinLen = Math.min(prevMinLen, reading.prev_dom.length);
      prevFinal = reading.prev_dom;
      nextFinal = reading.next_dom;
      if (reading.doc === lastDoc) stable += 1;
      else {
        stable = 0;
        lastDoc = reading.doc;
      }
      if (!view.compositionStarted && stable >= 2 && reading.marker === expectedMarker &&
          performance.now() - started >= MIN_SETTLE_WINDOW_MS) {
        return { peak, prevMinLen, prevFinal, nextFinal, settleMs: performance.now() - started, settleTimeout: false };
      }
      await sleep(RENDER_FRAME_MS);
    }
    settleTimeout = true;
    const final = sample(view, lineNo, 0);
    return {
      peak,
      prevMinLen: prevMinLen === Infinity ? 0 : prevMinLen,
      prevFinal: prevFinal || final.prev_dom,
      nextFinal: nextFinal || final.next_dom,
      settleMs: performance.now() - started,
      settleTimeout,
    };
  };

  /** 原生输入框的就地键 IME 序列（change fix-input-face-ime-keys-dec02）。
   *  合成事件 + DOM 事实读取；不证明原生 TSM / 候选窗（边界见场景正文）。 */
  const NATIVE_READ_MS = 350;
  const runNativeCase = async (cmd) => {
    const selector = typeof cmd.selector === "string" ? cmd.selector : "";
    const sequence = cmd.sequence;
    const report = {
      id: cmd.id,
      run_tag: cmd.runTag,
      case: cmd.case,
      sequence,
      selector,
      synthetic: true,
      fatal: false,
      error: "",
      element_found: false,
      prevented: null,
      value_before: null,
      element_present_after: false,
      value_after: null,
      focused_after: false,
      search_count: null,
      status_text: null,
      origin_rows: null,
      editor_head: null,
    };
    const target = selector === "" ? null : document.querySelector(selector);
    if (!(target instanceof HTMLElement)) fatal(`找不到原生输入目标：${selector}`);
    report.element_found = true;
    const readValue = (el) =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : null;
    report.value_before = readValue(target);
    const composition = (type) =>
      target.dispatchEvent(new CompositionEvent(type, { bubbles: true, cancelable: true }));
    const key = (init) => {
      const event = new KeyboardEvent("keydown", {
        key: init.key,
        bubbles: true,
        cancelable: true,
        isComposing: init.isComposing === true,
        shiftKey: init.shiftKey === true,
        metaKey: init.metaKey === true,
        ctrlKey: init.ctrlKey === true,
        altKey: init.altKey === true,
      });
      Object.defineProperty(event, "keyCode", { get: () => init.keyCode });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    switch (sequence) {
      case "composing-229":
        composition("compositionstart");
        report.prevented = key({ key: "Enter", isComposing: true, keyCode: 229 });
        break;
      case "resolved-229":
        composition("compositionstart");
        report.prevented = key({ key: "Enter", isComposing: false, keyCode: 229 });
        break;
      case "end-first":
        composition("compositionstart");
        composition("compositionend");
        report.prevented = key({ key: "Enter", isComposing: false, keyCode: 13 });
        break;
      case "plain-enter":
        report.prevented = key({ key: "Enter", isComposing: false, keyCode: 13 });
        break;
      case "composing-escape":
        composition("compositionstart");
        report.prevented = key({ key: "Escape", isComposing: true, keyCode: 229 });
        break;
      case "plain-escape":
        report.prevented = key({ key: "Escape", isComposing: false, keyCode: 27 });
        break;
      default:
        fatal(`未知 native sequence ${sequence}`);
    }
    await sleep(NATIVE_READ_MS);
    const after = document.querySelector(selector);
    report.element_present_after = after !== null;
    report.value_after = readValue(after);
    report.focused_after = after !== null && document.activeElement === after;
    const countEl = document.querySelector(".lumir-search-count");
    report.search_count = countEl ? countEl.textContent : null;
    const statusEl = document.querySelector(".lumir-set-status");
    report.status_text = statusEl ? statusEl.textContent : null;
    report.origin_rows = document.querySelectorAll("[data-web-origin-remove]").length;
    const view = findView();
    report.editor_head = view ? view.state.selection.main.head : null;
    return report;
  };

  const runCase = async (cmd) => {
    if (cmd.case === "native-input") return await runNativeCase(cmd);
    // 探针 1.1（change propose-table-selection-shape-dec09）：矩形选区上的组合，原型与读数全在
    // ime-rect-probe.mjs（动态 import，只有 rect-* case 才加载，既有 case 零影响）。
    if (cmd.case.startsWith("rect-")) {
      const probe = await import("./ime-rect-probe.mjs");
      return cmd.case === "rect-read" ? await probe.readArmed(cmd, findView) : await probe.runRectCase(cmd, findView);
    }
    const view = findView();
    if (!view) fatal("找不到编辑器 EditorView（.editor-pane .cm-content 无 cmTile）");
    const { line, pos } = lineAt(view, cmd.line);
    const targetLine = cmd.line;
    const base = view.state.doc.toString();
    const report = {
      id: cmd.id,
      run_tag: cmd.runTag,
      case: cmd.case,
      fatal: false,
      error: "",
      synthetic: true,
      event_sequence: [],
      saw_composition_start: false,
      saw_insert_composition_text: false,
      saw_insert_from_composition: false,
      saw_composition_end: false,
      target_line: targetLine,
      target_line_text: line.text,
      target_pos: pos,
      start_pos: pos,
      doc_before: base,
      doc_during: base,
      doc_final: base,
      marker_before: markerCount(view, targetLine),
      marker_during: markerCount(view, targetLine),
      marker_composing_peak: 0,
      marker_peak: 0,
      marker_final: 0,
      prev_dom_during: lineText(view, targetLine - 1),
      prev_dom_final: lineText(view, targetLine - 1),
      prev_min_len: Infinity,
      prev_never_empty: false,
      next_dom_final: lineText(view, targetLine + 1),
      settle_ms: 0,
      settle_timeout: false,
      parse_pending_at_end: false,
      delete_prevented: null,
      uncancelable: false,
      shield_present: false,
      default_delete_attempted: false,
      commit_prevented: null,
      commit_via_insert_text: false,
      model_updated_after_commit: false,
      dom_edit: "range",
    };

    await focusAt(view, pos);
    const content = view.contentDOM;
    content.dispatchEvent(compositionEvent("compositionstart"));
    await nextFrame();
    if (!view.compositionStarted) fatal("compositionstart 后 view.compositionStarted 仍为 false");
    report.saw_composition_start = true;
    report.event_sequence.push("compositionstart");

    const beforeInput = inputEvent("beforeinput", "insertCompositionText", cmd.case === "commit" ? "是" : "s", true);
    const insertNotPrevented = content.dispatchEvent(beforeInput);
    if (!insertNotPrevented) fatal("insertCompositionText 被 preventDefault（不在预期路径上）");
    report.event_sequence.push("beforeinput:insertCompositionText");
    report.saw_insert_composition_text = true;
    const text = cmd.text;
    const marked = insertTextAtSelection(view, text);
    content.dispatchEvent(inputEvent("input", "insertCompositionText", text, true));
    report.event_sequence.push("input:insertCompositionText");
    if (!(await waitDoc(view, (doc) => doc.length > base.length))) fatal("insertCompositionText 后模型 doc 未更新");
    report.doc_during = view.state.doc.toString();
    report.marker_during = markerCount(view, targetLine);
    report.prev_dom_during = lineText(view, targetLine - 1);
    report.marker_composing_peak = await observeComposing(view, targetLine);

    if (cmd.case === "compose") {
      // 取消组合：撤掉 marked text，再结束组合；doc MUST 回到基线。
      marked.nodeValue = "";
      content.dispatchEvent(inputEvent("input", "deleteCompositionText", null, true));
      content.dispatchEvent(compositionEvent("compositionend"));
      report.saw_composition_end = true;
      report.event_sequence.push("compositionend");
    } else if (cmd.case === "delete-empty") {
      const before = inputEvent("beforeinput", "deleteCompositionText", null, true);
      const notPrevented = content.dispatchEvent(before);
      report.delete_prevented = !notPrevented;
      report.event_sequence.push("beforeinput:deleteCompositionText");
      if (notPrevented) {
        deleteLastGrapheme(marked);
        content.dispatchEvent(inputEvent("input", "deleteCompositionText", null, true));
        report.event_sequence.push("input:deleteCompositionText");
      }
      content.dispatchEvent(compositionEvent("compositionend"));
      report.saw_composition_end = true;
      report.event_sequence.push("compositionend");
    } else if (cmd.case === "delete-uncancelable") {
      // WKWebView 的 pending composition 删除不可取消：派发 cancelable:false 的 beforeinput，
      // 产品 gate 仍会显式删除组合文本；随后由驱动模拟浏览器默认动作（向后删可编辑文本）。
      const before = inputEvent("beforeinput", "deleteCompositionText", null, true, false);
      const notPrevented = content.dispatchEvent(before);
      report.delete_prevented = !notPrevented; // 非 cancelable：恒 false
      report.uncancelable = true;
      report.shield_present = hasShield(view, targetLine);
      report.event_sequence.push("beforeinput:deleteCompositionText");
      if (notPrevented) {
        report.default_delete_attempted = simulatePendingDelete(view, targetLine);
        content.dispatchEvent(inputEvent("input", "deleteCompositionText", null, true));
        report.event_sequence.push("input:deleteCompositionText");
        await nextFrame();
      }
      content.dispatchEvent(compositionEvent("compositionend"));
      report.saw_composition_end = true;
      report.event_sequence.push("compositionend");
    } else if (cmd.case === "commit-inserttext") {
      // WKWebView 候选以 insertText（isComposing:false）提交且不发 compositionend；
      // 产品在 input insertText 上补一次 end 信号。驱动只复刻原生事件，不补 end。
      const commit = cmd.commit;
      if (typeof commit !== "string" || commit === "") fatal("commit-inserttext case 缺少候选项文本");
      const before = inputEvent("beforeinput", "insertText", commit, false);
      const notPrevented = content.dispatchEvent(before);
      report.commit_prevented = !notPrevented;
      report.commit_via_insert_text = true;
      report.event_sequence.push("beforeinput:insertText");
      if (notPrevented) {
        replaceMarkedText(marked, commit);
        content.dispatchEvent(inputEvent("input", "insertText", commit, false));
        report.event_sequence.push("input:insertText");
      }
    } else if (cmd.case === "commit") {
      const commit = cmd.commit;
      if (typeof commit !== "string" || commit === "") fatal("commit case 缺少候选项文本");
      const before = inputEvent("beforeinput", "insertFromComposition", commit, true);
      const notPrevented = content.dispatchEvent(before);
      report.commit_prevented = !notPrevented;
      report.event_sequence.push("beforeinput:insertFromComposition");
      report.saw_insert_from_composition = true;
      if (notPrevented) {
        replaceMarkedText(marked, commit);
        content.dispatchEvent(inputEvent("input", "insertFromComposition", commit, true));
        report.event_sequence.push("input:insertFromComposition");
      }
      // 同一任务内结束组合：不得 await/requestAnimationFrame，否则 CM 的 MutationObserver
      // 先 flush，scheduleCompositionSettle 的 pending 竞态消失。
      content.dispatchEvent(compositionEvent("compositionend"));
      report.saw_composition_end = true;
      report.event_sequence.push("compositionend");
    } else {
      fatal(`未知 case ${cmd.case}`);
    }

    const expectedMarker = cmd.case === "commit" || cmd.case === "commit-inserttext" ? 1 : 0;
    const settled = await waitSettled(view, targetLine, expectedMarker, cmd.timeoutMs);
    const final = sample(view, targetLine, pos);
    report.doc_final = final.doc;
    report.marker_final = final.marker;
    report.marker_peak = Math.max(report.marker_during, report.marker_composing_peak, settled.peak, final.marker);
    report.prev_dom_final = settled.prevFinal;
    report.prev_min_len = settled.prevMinLen;
    report.prev_never_empty = settled.prevMinLen > 0;
    report.next_dom_final = settled.nextFinal;
    report.settle_ms = Math.round(settled.settleMs);
    report.settle_timeout = settled.settleTimeout;
    report.parse_pending_at_end = !final.available;
    report.model_updated_after_commit = cmd.case !== "commit" || final.doc.includes("是");
    return report;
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
        report = await runCase(cmd);
      } catch (error) {
        report = {
          id: cmd.id,
          run_tag: cmd.runTag,
          case: cmd.case,
          fatal: true,
          error: String(error?.message ?? error),
          synthetic: true,
          event_sequence: [],
        };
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
  console.log("[lumir-ime-driver] ready");
}
