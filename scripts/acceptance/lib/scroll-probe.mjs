// 壳层滚动边界的测量采集器（change fix-editor-overscroll-shell-nov30 的实现前置）。
//
// 两层：
//   1. `collectScrollProbe(chain)` 在**页面上下文**运行（WKWebView 验收驱动 / chromium 自证 / 手调
//      Web Inspector 都用这一份），只读——不写 DOM、不滚页面、不改任何产品状态；
//   2. `summarizeScrollProbe(samples)` 在 Node 侧把一串采样折成判据读数与归因提示。
//
// 归因只给「提示」，不给结论：可视视口回弹在 WebKit 里可能表现为合成层位移而 `scrollY` /
// `visualViewport.offsetTop` 都不动，探针只能把「根真实溢出 / 壳整体位移 / 视口偏移 / 未归类漂移」
// 分开；真机回弹是否成立仍以 tasks 的实测读数为准（README「读不到当成空」条：缺元素一律归
// inconclusive，MUST NOT 当成 0 漂移）。

/** 链条清单：key 是读数里的字段名，selector 为 null 表示 document.scrollingElement。 */
export const SCROLL_PROBE_CHAIN = [
  { key: "root", selector: null, note: "document.scrollingElement" },
  { key: "body", selector: "body" },
  { key: "app", selector: "#app" },
  { key: "shell", selector: ".app-shell" },
  { key: "modeline", selector: ".modeline" },
  { key: "paneEditor", selector: ".pane-editor" },
  { key: "editorRow", selector: ".editor-pane-row" },
  { key: "editorPane", selector: ".editor-pane" },
  { key: "cmEditor", selector: ".cm-editor" },
  { key: "cmScroller", selector: ".cm-scroller" },
  { key: "cmScrollers", selector: ".cm-scroller", all: true, note: "全部编辑器滚动器（双 pane 时各一个）" },
  { key: "cmContent", selector: ".cm-content" },
  { key: "cmLinks", selector: ".cm-lp-link", all: true, note: "编辑器实时预览外链（title=目标 URL）" },
  { key: "treePane", selector: ".pane-filetree" },
  { key: "tree", selector: ".tree-pane" },
  { key: "panes", selector: ".pane", all: true, note: "全部 pane（含侧栏）" },
  // 全屏滚动原点不变量（change fix-fullscreen-scroll-origin-dec11）：表格 / 代码块全屏的滚动壳，
  // 场景用 do=fsScrollOrigin 断言其 scrollLeft / scrollTop 为原点。
  { key: "tableFsPanel", selector: ".lumir-table-fs-panel", note: "表格全屏滚动壳" },
  { key: "codeBlockFsPanel", selector: ".lumir-codeblock-fs-panel", note: "代码块全屏滚动壳" },
];

const REQUIRED_KEYS = ["root", "shell", "modeline", "cmScroller"];

/**
 * 页面侧采集。MUST 保持为**可序列化的独立函数**（Playwright `page.evaluate(fn, chain)` 会把函数
 * 源码送进页面，闭包变量不可用），因此 chain 必须由调用方传入，不引用模块级绑定。
 */
export function collectScrollProbe(chain) {
  const read = (el) => {
    if (!el) return { present: false };
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      present: true,
      title: el.getAttribute("title") ?? null,
      scrollTop: el.scrollTop,
      scrollLeft: el.scrollLeft,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      rect: { x: rect.x, y: rect.y, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      overscrollX: style.overscrollBehaviorX,
      overscrollY: style.overscrollBehaviorY,
      position: style.position,
    };
  };

  const viewport = window.visualViewport;
  const elements = {};
  for (const entry of chain) {
    if (entry.all) {
      elements[entry.key] = [...document.querySelectorAll(entry.selector)].map(read);
      continue;
    }
    const el = entry.selector === null ? document.scrollingElement : document.querySelector(entry.selector);
    elements[entry.key] = read(el);
  }

  return {
    ts: Date.now(),
    href: location.href,
    wheelEvents: Array.isArray(globalThis.__lumirScrollWheelEvents)
      ? globalThis.__lumirScrollWheelEvents.map((event) => ({ ...event }))
      : [],
    viewport: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      vvOffsetTop: viewport ? viewport.offsetTop : null,
      vvOffsetLeft: viewport ? viewport.offsetLeft : null,
      vvWidth: viewport ? viewport.width : null,
      vvHeight: viewport ? viewport.height : null,
      vvScale: viewport ? viewport.scale : null,
    },
    elements,
  };
}

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const nums = (values) => values.filter(finite);
const minMaxSpan = (values) => {
  const xs = nums(values);
  if (xs.length === 0) return { min: null, max: null, span: null };
  return { min: Math.min(...xs), max: Math.max(...xs), span: Math.max(...xs) - Math.min(...xs) };
};
const maxOf = (values) => {
  const xs = nums(values);
  return xs.length === 0 ? null : Math.max(...xs);
};

/** 一串采样 → 判据读数 + 归因提示。缺必需元素时 verdict 为 inconclusive，不把缺失当 0。 */
export function summarizeScrollProbe(samples) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error("summarizeScrollProbe 需要非空采样数组");

  const element = (sample, key) => sample?.elements?.[key] ?? { present: false };
  const presentIn = (key) => samples.every((sample) => element(sample, key).present === true);
  // 双 pane 时每个 pane 各有一个 `.cm-scroller`；只读 `querySelector` 的第一个会漏掉右侧 pane
  // （889 的实测现场）。`cmScrollers` 是全部实例，优先用它；单 pane / 旧采样回落到单数键。
  const scrollers = (sample) => {
    const all = sample?.elements?.cmScrollers;
    if (Array.isArray(all) && all.length > 0) return all.filter((entry) => entry?.present === true);
    const one = element(sample, "cmScroller");
    return one.present === true ? [one] : [];
  };
  const scrollersPresent = (sample) => scrollers(sample).length > 0;
  const requiredMissing = REQUIRED_KEYS.filter((key) => !presentIn(key));
  if (!samples.every(scrollersPresent)) requiredMissing.push("cmScroller");

  const rootScrollable = maxOf(
    samples.map((sample) => {
      const root = element(sample, "root");
      return root.present ? root.scrollHeight - root.clientHeight : null;
    }),
  );
  const rootScrollTop = minMaxSpan(samples.map((sample) => element(sample, "root").scrollTop));
  const windowScrollY = minMaxSpan(samples.map((sample) => sample?.viewport?.scrollY));
  const vvOffsetTop = minMaxSpan(samples.map((sample) => sample?.viewport?.vvOffsetTop));
  const innerHeight = minMaxSpan(samples.map((sample) => sample?.viewport?.innerHeight));

  const modelineBottom = minMaxSpan(samples.map((sample) => element(sample, "modeline").rect?.bottom));
  const modelineHeight = minMaxSpan(samples.map((sample) => element(sample, "modeline").rect?.height));
  const bottomVsViewport = maxOf(
    samples.map((sample) => {
      const bottom = element(sample, "modeline").rect?.bottom;
      const height = sample?.viewport?.innerHeight;
      return finite(bottom) && finite(height) ? Math.abs(bottom - height) : null;
    }),
  );

  const shellTop = minMaxSpan(samples.map((sample) => element(sample, "shell").rect?.top));
  const shellBottom = minMaxSpan(samples.map((sample) => element(sample, "shell").rect?.bottom));
  const cmScrollTop = minMaxSpan(
    samples.map((sample) => maxOf(scrollers(sample).map((scroller) => scroller.scrollTop))),
  );
  const cmScrollable = maxOf(
    samples.map((sample) =>
      maxOf(scrollers(sample).map((scroller) => scroller.scrollHeight - scroller.clientHeight)),
    ),
  );

  let verdict = "no-displacement";
  if (requiredMissing.length > 0) {
    verdict = "inconclusive-missing-elements";
  } else if (modelineBottom.span === null) {
    verdict = "inconclusive-missing-elements";
  } else if (modelineBottom.span > 1) {
    if ((rootScrollable ?? 0) > 0 && (rootScrollTop.span ?? 0) > 0) verdict = "root-overflow";
    else if ((shellTop.span ?? 0) > 1 || (shellBottom.span ?? 0) > 1) verdict = "shell-displacement";
    else if ((vvOffsetTop.span ?? 0) > 0.5) verdict = "viewport-rubber-band";
    else verdict = "drift-unclassified";
  }

  const rows = samples.map((sample) => ({
    ts: sample.ts,
    modelineBottom: element(sample, "modeline").rect?.bottom ?? null,
    shellTop: element(sample, "shell").rect?.top ?? null,
    rootScrollTop: element(sample, "root").scrollTop ?? null,
    windowScrollY: sample?.viewport?.scrollY ?? null,
    cmScrollTop: element(sample, "cmScroller").scrollTop ?? null,
  }));

  return {
    sampleCount: samples.length,
    durationMs: samples.length > 1 ? samples[samples.length - 1].ts - samples[0].ts : 0,
    requiredMissing,
    viewport: { innerHeight, scrollY: windowScrollY, vvOffsetTop },
    root: { scrollableMax: rootScrollable, scrollTop: rootScrollTop },
    shell: { top: shellTop, bottom: shellBottom },
    modeline: { bottom: modelineBottom, height: modelineHeight, bottomVsViewportMax: bottomVsViewport },
    cmScroller: { scrollTop: cmScrollTop, scrollableMax: cmScrollable },
    modelinePinned: requiredMissing.length === 0 && modelineBottom.span !== null ? modelineBottom.span <= 1 : null,
    verdict,
    rows,
  };
}

/** 人读摘要。缺元素时明确写「不可判定」，不给 0 漂移的假象。 */
export function formatScrollSummary(summary) {
  const n = (value, digits = 2) => (finite(value) ? value.toFixed(digits) : "不可读");
  const lines = [
    `samples=${summary.sampleCount} duration=${summary.durationMs}ms verdict=${summary.verdict}`,
    `modeline.bottom span=${n(summary.modeline.bottom.span)}px  bottom-vs-viewport max=${n(summary.modeline.bottomVsViewportMax)}px`,
    `shell.top span=${n(summary.shell.top.span)}px  shell.bottom span=${n(summary.shell.bottom.span)}px`,
    `root.scrollable=${n(summary.root.scrollableMax, 0)}px  root.scrollTop span=${n(summary.root.scrollTop.span)}px  window.scrollY span=${n(summary.viewport.scrollY.span)}px`,
    `visualViewport.offsetTop span=${n(summary.viewport.vvOffsetTop.span)}px`,
    `cm-scroller.scrollTop span=${n(summary.cmScroller.scrollTop.span)}px  scrollable=${n(summary.cmScroller.scrollableMax, 0)}px`,
  ];
  if (summary.requiredMissing.length > 0) lines.push(`缺元素：${summary.requiredMissing.join(", ")}（缺失不当作 0 漂移）`);
  return lines.join("\n");
}
