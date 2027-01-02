// 验收实例的只读「消息摘录片段跳回」几何探针（change fix-message-quote-fragment-dec02）。
//
// 为什么需要：真机 WKWebView 不向 AX 暴露 transcript 的 scrollTop，也不给静态文本 bbox；
// 「引文 Range 是否落在 transcript 可视带内」在 AX 层读不到。本驱动在**真实 WKWebView 页面**
// 里用独立实现的渲染文本投影找到卡片摘录对应的 Range，读它与 transcript 客户盒的几何，回传
// runner。它不点任何东西、不改 DOM、不改选区、不改滚动——只读（与 layout-probe 同一纪律）。
//
// 协议：GET /__lumir-acceptance-quote/command（runner 下发的单条命令）→ 执行 →
// POST /__lumir-acceptance-quote/report。报告不含摘录原文，只含长度与几何读数。

const ENDPOINT = "/__lumir-acceptance-quote";
const POLL_MS = 150;

if (!globalThis.__lumirAcceptanceQuoteProbe) {
  globalThis.__lumirAcceptanceQuoteProbe = true;

  const fatal = (message) => {
    const error = new Error(message);
    error.fatal = true;
    throw error;
  };

  const BLOCK = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIV", "DL", "DT",
    "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5",
    "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY",
    "TABLE", "TBODY", "TFOOT", "THEAD", "TR", "UL",
  ]);
  const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "NOSCRIPT", "TEMPLATE"]);

  /** 渲染文本投影（独立于产品实现；规则由 2026-12-02 的 Chromium / WKWebView 探针实测）。 */
  const project = (roots) => {
    let text = "";
    const segments = [];
    const walk = (node) => {
      if (node.nodeType === 3) {
        const value = node.data;
        const start = text.length;
        text += value;
        if (value !== "") segments.push({ start, end: text.length, node });
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toUpperCase();
      if (SKIP.has(tag)) return;
      if (node.classList?.contains("lumir-hp-qcard")) return;
      if (tag === "BR") {
        text += "\n";
        return;
      }
      const cell = tag === "TD" || tag === "TH";
      if (cell) {
        if (text !== "" && !text.endsWith("\n") && !text.endsWith("\t")) text += "\t";
      } else if (BLOCK.has(tag)) {
        if (text !== "" && !text.endsWith("\n")) text += "\n";
      }
      for (const child of Array.from(node.childNodes)) walk(child);
      if (!cell && BLOCK.has(tag) && text !== "" && !text.endsWith("\n")) text += "\n";
    };
    roots.forEach((root, index) => {
      if (index > 0 && text !== "") {
        if (text.endsWith("\n\n")) {
          // 已有空行
        } else if (text.endsWith("\n")) {
          text += "\n";
        } else {
          text += "\n\n";
        }
      }
      walk(root);
    });
    return { text, segments };
  };

  const occurrences = (haystack, needle) => {
    const out = [];
    if (needle === "") return out;
    let index = 0;
    for (;;) {
      const at = haystack.indexOf(needle, index);
      if (at < 0) break;
      out.push(at);
      index = at + 1;
    }
    return out;
  };

  const collapse = (value) => {
    let text = "";
    const map = [];
    let index = 0;
    while (index < value.length) {
      if (/\s/.test(value[index])) {
        const start = index;
        while (index < value.length && /\s/.test(value[index])) index += 1;
        text += " ";
        map.push(start);
        continue;
      }
      text += value[index];
      map.push(index);
      index += 1;
    }
    return { text, map };
  };

  const locate = (roots, quote) => {
    const p = project(roots);
    let hits = occurrences(p.text, quote).map((at) => ({ from: at, to: at + quote.length }));
    if (hits.length === 0) {
      const wanted = collapse(quote.trim());
      const projected = collapse(p.text);
      hits = occurrences(projected.text, wanted.text).map((at) => ({
        from: projected.map[at],
        to: projected.map[at + wanted.text.length - 1] + 1,
      }));
    }
    if (hits.length === 0) return { kind: "missing" };
    if (hits.length > 1) return { kind: "ambiguous", count: hits.length };
    const hit = hits[0];
    const start = p.segments.find((segment) => hit.from >= segment.start && hit.from < segment.end);
    const end = p.segments.find((segment) => hit.to - 1 >= segment.start && hit.to - 1 < segment.end);
    if (start === undefined || end === undefined) return { kind: "missing" };
    const range = document.createRange();
    range.setStart(start.node, hit.from - start.start);
    range.setEnd(end.node, hit.to - end.start);
    return { kind: "unique", range };
  };

  const round = (value) => Math.round(value * 100) / 100;

  const runProbe = (cmd) => {
    // 发送后卡片沉淀在 transcript（跳回入口）；未发送的草稿卡在 composer。优先 transcript。
    let cards = [...document.querySelectorAll(".lumir-hp-transcript .lumir-hp-qcard.lumir-hp-msgquote")];
    if (cards.length === 0) {
      cards = [...document.querySelectorAll(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote")];
    }
    if (cards.length === 0) fatal("transcript / composer 里没有消息摘录卡片");
    const cardIndex = cmd.cardIndex >= 0 ? cmd.cardIndex : cards.length - 1;
    const card = cards[cardIndex];
    if (!card) fatal(`卡片下标 ${cardIndex} 越界（共 ${cards.length} 张）`);
    const excerptEl = card.querySelector(".lumir-hp-qc-ex");
    const excerpt = excerptEl?.getAttribute("data-excerpt") ?? excerptEl?.textContent ?? "";
    if (excerpt === "") fatal("卡片没有 data-excerpt");

    const transcript = document.querySelector(".lumir-hp-transcript");
    if (!transcript) fatal("找不到 .lumir-hp-transcript");
    const messages = [...transcript.querySelectorAll(".lumir-hp-msg")];
    if (messages.length === 0) fatal("transcript 没有消息");

    const candidates = [];
    for (const message of messages) {
      const bodies = [...message.querySelectorAll(".lumir-hp-body")];
      const found = locate(bodies, excerpt);
      if (found.kind !== "missing") candidates.push({ message, found });
    }

    const unique = candidates.filter((candidate) => candidate.found.kind === "unique");
    const ambiguous = candidates.some((candidate) => candidate.found.kind === "ambiguous");
    const kind = ambiguous || unique.length > 1 ? "ambiguous" : unique.length === 1 ? "unique" : "missing";
    const hit = kind === "unique" ? unique[0] : null;
    const tr = transcript.getBoundingClientRect();
    const message = hit?.message ?? null;
    const msgRect = message === null ? null : message.getBoundingClientRect();

    let quoteRect = null;
    if (hit !== null) quoteRect = hit.found.range.getBoundingClientRect();
    const quoteTop = quoteRect === null ? null : round(quoteRect.top - tr.top);
    const quoteBottom = quoteRect === null ? null : round(quoteRect.bottom - tr.top);
    const fullyVisible =
      quoteRect === null ? false : quoteRect.top >= tr.top - 0.5 && quoteRect.bottom <= tr.bottom + 0.5;
    const visible = quoteRect === null ? false : quoteRect.bottom > tr.top && quoteRect.top < tr.bottom;

    return {
      id: cmd.id,
      card_index: cardIndex,
      card_count: cards.length,
      excerpt_len: excerpt.length,
      message_count: messages.length,
      candidate_count: candidates.length,
      kind,
      quote_top: quoteTop,
      quote_bottom: quoteBottom,
      quote_height: quoteRect === null ? null : round(quoteRect.height),
      transcript_height: round(tr.height),
      client_height: transcript.clientHeight,
      scroll_top: round(transcript.scrollTop),
      scroll_height: transcript.scrollHeight,
      quote_visible: visible,
      quote_fully_visible: fullyVisible,
      message_top: msgRect === null ? null : round(msgRect.top - tr.top),
      message_bottom: msgRect === null ? null : round(msgRect.bottom - tr.top),
      flash: message === null ? false : message.classList.contains("is-jump-flash"),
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
  console.log("[lumir-quote-probe] ready");
}
