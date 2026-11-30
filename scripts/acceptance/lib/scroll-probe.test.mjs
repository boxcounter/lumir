// `scroll-probe.mjs` 的归因摘要自测（node:test，零新增依赖）。
//
// 判据不是「能跑」，而是**区分度**：同一份 66px 的 modeline 漂移，必须按根溢出 / 壳整体位移 /
// 视口偏移 / 未归类四档给出不同 verdict；缺 modeline 时 MUST 归 inconclusive，不得落成
// `no-displacement`（REVIEW.md「读不到当成空」条）。跑法（经 check-suite.sh 进 quick 与 docs CI）：
//   node --test scripts/acceptance/lib/scroll-probe.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

import { formatScrollSummary, SCROLL_PROBE_CHAIN, summarizeScrollProbe } from "./scroll-probe.mjs";

const rect = (top, height = 25) => ({ x: 0, y: top, top, bottom: top + height, width: 1200, height });

function reading(overrides = {}) {
  return {
    present: true,
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 800,
    clientHeight: 800,
    scrollWidth: 1200,
    clientWidth: 1200,
    rect: rect(0),
    overflowX: "visible",
    overflowY: "visible",
    overscrollX: "auto",
    overscrollY: "auto",
    position: "static",
    ...overrides,
  };
}

/** 一份合成采样：默认「modeline 贴底 800、无任何位移」。 */
function sample({
  ts = 0,
  modelineBottom = 800,
  modelinePresent = true,
  shellTop = 0,
  rootScrollTop = 0,
  rootScrollHeight = 800,
  rootClientHeight = 800,
  windowScrollY = 0,
  vvOffsetTop = 0,
  cmScrollTop = 0,
  cmPresent = true,
} = {}) {
  return {
    ts,
    viewport: { innerHeight: 800, scrollY: windowScrollY, vvOffsetTop },
    elements: {
      root: reading({ scrollTop: rootScrollTop, scrollHeight: rootScrollHeight, clientHeight: rootClientHeight }),
      shell: reading({ rect: rect(shellTop, 800) }),
      modeline: modelinePresent ? reading({ rect: rect(modelineBottom - 25, 25) }) : { present: false },
      cmScroller: cmPresent
        ? reading({ scrollTop: cmScrollTop, scrollHeight: 2400, clientHeight: 700 })
        : { present: false },
    },
  };
}

test("链条清单覆盖 root / shell / modeline / scroller，且 panes 是 all 项", () => {
  const keys = new Set(SCROLL_PROBE_CHAIN.map((entry) => entry.key));
  for (const key of ["root", "shell", "modeline", "cmScroller", "paneEditor", "treePane"]) {
    assert.ok(keys.has(key), `缺 ${key}`);
  }
  assert.equal(SCROLL_PROBE_CHAIN.find((entry) => entry.key === "panes")?.all, true);
});

test("静止 + 正常滚动：modeline 不动 ⇒ no-displacement，内层确实滚了", () => {
  const summary = summarizeScrollProbe([sample({ ts: 0, cmScrollTop: 0 }), sample({ ts: 500, cmScrollTop: 600 })]);
  assert.equal(summary.verdict, "no-displacement");
  assert.equal(summary.modelinePinned, true);
  assert.equal(summary.modeline.bottom.span, 0);
  assert.equal(summary.cmScroller.scrollTop.span, 600);
  assert.deepEqual(summary.requiredMissing, []);
});

test("modeline 漂 66px + 根真实溢出 ⇒ root-overflow", () => {
  const summary = summarizeScrollProbe([
    sample({ ts: 0 }),
    sample({ ts: 100, modelineBottom: 734, shellTop: -66, rootScrollTop: 66, rootScrollHeight: 866, windowScrollY: 66 }),
  ]);
  assert.equal(summary.verdict, "root-overflow");
  assert.equal(summary.modeline.bottom.span, 66);
  assert.equal(summary.root.scrollableMax, 66);
  assert.equal(summary.modelinePinned, false);
});

test("modeline 漂 66px + 壳整体位移、根无溢出 ⇒ shell-displacement", () => {
  const summary = summarizeScrollProbe([
    sample({ ts: 0 }),
    sample({ ts: 100, modelineBottom: 734, shellTop: -66 }),
  ]);
  assert.equal(summary.verdict, "shell-displacement");
});

test("modeline 漂 66px + 可视视口偏移、根无溢出 ⇒ viewport-rubber-band", () => {
  const summary = summarizeScrollProbe([
    sample({ ts: 0 }),
    sample({ ts: 100, modelineBottom: 734, vvOffsetTop: -66 }),
  ]);
  assert.equal(summary.verdict, "viewport-rubber-band");
});

test("modeline 漂 66px 但三路读数都平 ⇒ drift-unclassified（不冒充已归因）", () => {
  const summary = summarizeScrollProbe([sample({ ts: 0 }), sample({ ts: 100, modelineBottom: 734 })]);
  assert.equal(summary.verdict, "drift-unclassified");
});

test("缺 modeline ⇒ inconclusive-missing-elements，且不得落成 no-displacement", () => {
  const summary = summarizeScrollProbe([sample({ ts: 0, modelinePresent: false }), sample({ ts: 100, modelinePresent: false })]);
  assert.equal(summary.verdict, "inconclusive-missing-elements");
  assert.ok(summary.requiredMissing.includes("modeline"));
  assert.equal(summary.modelinePinned, null);
  assert.equal(summary.modeline.bottom.span, null);
});

test("缺 cm-scroller 同样 inconclusive（必需链条元素不可少）", () => {
  const summary = summarizeScrollProbe([sample({ ts: 0, cmPresent: false }), sample({ ts: 100, cmPresent: false })]);
  assert.equal(summary.verdict, "inconclusive-missing-elements");
  assert.ok(summary.requiredMissing.includes("cmScroller"));
});

test("双 pane：取全部 cm-scroller 的最大 scrollTop 与最大可滚动量", () => {
  const first = sample({ ts: 0 });
  first.elements.cmScrollers = [
    reading({ scrollTop: 0, scrollHeight: 733, clientHeight: 733 }),
    reading({ scrollTop: 0, scrollHeight: 2400, clientHeight: 700 }),
  ];
  const second = sample({ ts: 100 });
  second.elements.cmScrollers = [
    reading({ scrollTop: 0, scrollHeight: 733, clientHeight: 733 }),
    reading({ scrollTop: 900, scrollHeight: 2400, clientHeight: 700 }),
  ];
  const summary = summarizeScrollProbe([first, second]);
  assert.equal(summary.cmScroller.scrollTop.span, 900);
  assert.equal(summary.cmScroller.scrollableMax, 1700);
  assert.ok(!summary.requiredMissing.includes("cmScroller"));
});

test("单采样不伪造漂移：span 为 0、duration 为 0", () => {
  const summary = summarizeScrollProbe([sample({ ts: 42 })]);
  assert.equal(summary.modeline.bottom.span, 0);
  assert.equal(summary.durationMs, 0);
  assert.equal(summary.sampleCount, 1);
});

test("空采样数组直接报错，不返回空摘要", () => {
  assert.throws(() => summarizeScrollProbe([]), /非空采样数组/);
});

test("人读摘要写明 verdict 与缺元素，缺读数不显示为 0", () => {
  const missing = formatScrollSummary(summarizeScrollProbe([sample({ ts: 0, modelinePresent: false })]));
  assert.match(missing, /verdict=inconclusive-missing-elements/);
  assert.match(missing, /缺元素：modeline/);
  assert.match(missing, /bottom span=不可读/);
  const pinned = formatScrollSummary(summarizeScrollProbe([sample({ ts: 0 })]));
  assert.match(pinned, /verdict=no-displacement/);
  assert.match(pinned, /modeline\.bottom span=0\.00px/);
});
