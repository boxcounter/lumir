import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTreeAvailable } from "@codemirror/language";
import {
  acceptTargetForPath,
  buildLinkSuggestions,
  findLinkSuggestTrigger,
} from "../../src/link-suggest.ts";
import { completeTree } from "./syntax-tree.ts";

type StateOptions = { anchor?: number; readOnly?: boolean };

/** 只构造、不补解析：state 构造时的初始解析只有 20ms 墙钟预算，机器忙时快照停在半截。仅供
 *  「语法树暂不可用」这类**有意**读残缺树的用例；其余一律走 `stateAt`。 */
function rawStateAt(doc: string, head = doc.length, options: StateOptions = {}): EditorState {
  const extensions: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];
  if (options.readOnly) extensions.push(EditorState.readOnly.of(true));
  return EditorState.create({
    doc,
    selection: { anchor: options.anchor ?? head, head },
    extensions,
  });
}

/** 触发判定读 `syntaxTreeAvailable` 与 `syntaxTree`：断言前必须先过 completeTree，否则初始 20ms 预算
 *  落空时被测函数返回 null——正例假红（2027-01-01 gate 现场），负例假绿（期望 null，其实没判）。
 *  构造故意放在 `starved` 里：每次都走「初始预算落空」这条路，completeTree 是否在场每次都判得出，
 *  不再靠机器负载碰运气（漏掉 completeTree 时正例确定判红，见下方「解析预算落空」用例）。 */
function stateAt(doc: string, head = doc.length, options: StateOptions = {}): EditorState {
  return completeTree(starved(() => rawStateAt(doc, head, options)));
}

/** 解析预算落空的注入（与 quote-prefix-reveal-dec14 同一写法）：`fn` 执行期间每读一次 `Date.now` 墙钟
 *  快进 1s，CodeMirror 的每个解析时限都只够推进一步，快照停在半截——机器忙时被抢占的形态，但每次都发生。 */
function starved<T>(fn: () => T): T {
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => (t += 1000);
  try {
    return fn();
  } finally {
    Date.now = realNow;
  }
}

function pathsOf(paths: readonly string[], query = ""): string[] {
  return buildLinkSuggestions(paths, query).map((item) => item.path);
}

test("触发：只认普通行内 [[，查询直接来自正文", () => {
  const trigger = findLinkSuggestTrigger(stateAt("before [[Café"), { focused: true });
  assert.deepEqual(trigger, { openerFrom: 7, queryFrom: 9, head: 13, query: "Café" });
  assert.equal(findLinkSuggestTrigger(stateAt("before [[x]]"), { focused: false }), null);
  assert.equal(findLinkSuggestTrigger(stateAt("before [[x]]"), { focused: true, composing: true }), null);
});

test("解析预算落空：构造出的快照残缺时判不出触发，completeTree 之后判出——stateAt 的前提每次都被检验", () => {
  // 反向必红的现场：state 构造时初始解析预算耗尽（机器忙时被抢占的形态），快照停在半截，
  // `syntaxTreeAvailable` 为假，被测函数按合同返回 null。这一条钉住注入确实生效；
  // 若注入失效（CodeMirror 改了预算计法），stateAt 的「每次都走落空路径」就成了空话，这里先红。
  const doc = "before [[Café";
  const starvedState = starved(() => rawStateAt(doc));
  assert.equal(syntaxTreeAvailable(starvedState, doc.length), false, "注入未生效：快照已完整");
  assert.equal(findLinkSuggestTrigger(starvedState, { focused: true }), null);
  assert.deepEqual(findLinkSuggestTrigger(completeTree(starvedState), { focused: true }), {
    openerFrom: 7,
    queryFrom: 9,
    head: 13,
    query: "Café",
  });
});

test("触发负例：embed、保留字符、完整链接内部、非空选区与只读", () => {
  const cases: Array<[string, number, { anchor?: number; readOnly?: boolean }?]> = [
    ["![[alp", 5],
    ["[[a|b", 5],
    ["[[a#b", 5],
    ["[[a[b", 5],
    ["[[a]b", 5],
    ["[[a\nb", 4],
    ["x [[note]] y", 8],
    ["[[alp", 5, { anchor: 2 }],
    ["[[alp", 5, { readOnly: true }],
  ];
  for (const [doc, head, options] of cases) {
    assert.equal(findLinkSuggestTrigger(stateAt(doc, head, options), { focused: true }), null, doc);
  }
});

test("触发负例：frontmatter、行内代码、围栏与缩进代码", () => {
  const docs = [
    "---\ntitle: [[alp\n---\nbody",
    "`[[alp`",
    "``[[alp``",
    "```md\n[[alp\n```",
    "~~~\n[[alp\n~~~",
    "    [[alp",
  ];
  for (const doc of docs) {
    const head = doc.indexOf("alp") + 3;
    assert.equal(findLinkSuggestTrigger(stateAt(doc, head), { focused: true }), null, doc);
  }
});

test("触发负例：标准 Link / Image 与未闭合 label / alt，Enter 不得有候选可接受", () => {
  const docs = [
    "[see [[alp](https://example.invalid)",
    "![alt [[alp](image.png)",
    "[see [[alp](https://example.invalid) tail",
    "![alt [[alp](image.png) tail",
    "[see [[alp]",
    "![alt [[alp]",
    // 上面六个都先被 insideUnclosedLabel 的字符串扫描拦下，走不到 Link 节点判据（评审 r1 P3-1）。
    // 下面两个的 `[[` 在 URL 里：label 已闭合，只有 insideStandardLink 认得出它在 Link 节点内。
    "[x](https://e.invalid/[[alp)",
    "[x](<[[alp>)",
  ];
  for (const doc of docs) {
    const head = doc.indexOf("alp") + 3;
    const state = stateAt(doc, head);
    assert.equal(findLinkSuggestTrigger(state, { focused: true }), null, doc);
  }
});

test("来源：只收大小写不敏感 .md，排除 .markdown、其他文件与不可表示路径", () => {
  const paths = [
    "notes/readme.markdown",
    "notes/readme.md",
    "notes/upper.MD",
    "notes/image.png",
    "bad|pipe.md",
    "bad#hash.md",
    "bad[bracket.md",
    "bad]bracket.md",
    "bad\nline.md",
    " leading.md",
    "trailing.md ",
    "./dot.md",
    "../up.md",
    "a//empty.md",
    ".md",
  ];
  assert.deepEqual(pathsOf(paths), ["notes/readme.md", "notes/upper.MD", ".md"]);
});

test("完整路径去重是精确大小写语义，大小写敏感卷上的两项都保留", () => {
  const paths = ["a/note.md", "a/note.md", "a/note.MD", "a/Note.md"];
  assert.deepEqual(pathsOf(paths), ["a/note.md", "a/note.MD", "a/Note.md"]);
  assert.equal(acceptTargetForPath(paths, "a/note.md"), "a/note.md");
  assert.equal(acceptTargetForPath(paths, "a/note.MD"), "a/note.MD");
});

test("稳定分层：精确 stem、折叠 stem、前缀、完整路径子串；层内保序且不打分", () => {
  const paths = [
    "z/alpha-suffix.md",
    "z/Alpha.md",
    "z/alpha.md",
    "z/other-alpha.md",
    "z/alphabet.md",
    "z/ALPHA.md",
    "z/none.md",
  ];
  assert.deepEqual(pathsOf(paths, "alpha"), [
    "z/alpha.md",
    "z/Alpha.md",
    "z/ALPHA.md",
    "z/alpha-suffix.md",
    "z/alphabet.md",
    "z/other-alpha.md",
  ]);
});

test("空查询不额外分层，全部命中保序；结果最多 100 条", () => {
  const paths = ["z/z.md", "a/a.md", "m/m.md"];
  assert.deepEqual(pathsOf(paths), paths);
  const many = Array.from({ length: 130 }, (_, index) => `n/${String(index).padStart(3, "0")}.md`);
  assert.equal(buildLinkSuggestions(many, "").length, 100);
  assert.deepEqual(pathsOf(many).slice(0, 3), ["n/000.md", "n/001.md", "n/002.md"]);
  assert.deepEqual(pathsOf(paths, "missing"), []);
});

test("Unicode 查询与插入目标逐字保留，包括组合字符、CJK、西里尔与 emoji ZWJ", () => {
  const paths = ["Café.md", "Cafe\u0301.md", "笔记/中文.md", "путь/заметка.MD", "family/👩‍👩‍👧‍👦.md"];
  for (const path of paths) {
    assert.equal(acceptTargetForPath(paths, path), path);
    assert.ok(pathsOf(paths, path.slice(0, path.lastIndexOf("/") + 1 || undefined)).includes(path));
  }
  assert.deepEqual(pathsOf(paths, "中文"), ["笔记/中文.md"]);
  assert.deepEqual(pathsOf(paths, "👩‍👩‍👧‍👦"), ["family/👩‍👩‍👧‍👦.md"]);
});

test("foo.md.md 不去扩展名、不重定向；重复扩展名矩阵分别精确接受", () => {
  for (const paths of [
    ["foo.md", "foo.md.md"],
    ["dir/foo.md", "dir/foo.md.md"],
    ["foo.md", "dir/foo.md.md"],
  ]) {
    for (const path of paths) {
      if (!path.includes("/") && paths.some((other) => other !== path && other.split("/").pop() === path)) continue;
      assert.equal(acceptTargetForPath(paths, path), path);
    }
    assert.notEqual(acceptTargetForPath(paths, "foo.md.md"), "foo.md");
  }
});

test("根文件只有完整文件名精确同名才拒绝，folded 变体不过度拒绝", () => {
  assert.equal(acceptTargetForPath(["foo.md", "dir/foo.md"], "foo.md"), null);
  assert.equal(acceptTargetForPath(["foo.md", "dir/foo.md"], "dir/foo.md"), "dir/foo.md");
  assert.equal(acceptTargetForPath(["note.md", "dir/note.MD"], "note.md"), "note.md");
  assert.equal(acceptTargetForPath(["a/Note.md", "b/note.md"], "a/Note.md"), "a/Note.md");
  assert.equal(acceptTargetForPath(["a/Note.md", "b/note.md"], "b/note.md"), "b/note.md");
});

test("过滤索引保留精确重复与不可表示同名路径的接受证书边界", () => {
  assert.deepEqual(buildLinkSuggestions(["foo.md", "foo.md"], "foo.md"), [{ path: "foo.md", target: "foo.md" }]);
  assert.deepEqual(buildLinkSuggestions(["foo.md", "dir//foo.md"], "foo.md"), [{ path: "foo.md", target: null }]);
});

test("接受前重读索引：路径消失、扩展名全集变化或根文件变歧义都使证书失效", () => {
  const initial = ["note.md", "dir/other.md"];
  assert.equal(acceptTargetForPath(initial, "note.md"), "note.md");
  assert.equal(acceptTargetForPath(["dir/other.md"], "note.md"), null);
  assert.equal(acceptTargetForPath(["note.markdown", "dir/other.md"], "note.md"), null);
  assert.equal(acceptTargetForPath(["note.md", "dir/note.md"], "note.md"), null);
});

test("已有候选时语法树暂不可用仍重算 query，且不绕过关闭条件", () => {
  const prefix = "ordinary text\n".repeat(10_000);
  const previous = rawStateAt(`${prefix}[[s`);
  assert.equal(findLinkSuggestTrigger(previous, { focused: true, allowUnavailableSyntax: true })?.query, "s");
  const opened = previous.update({
    changes: { from: previous.doc.length, insert: "i" },
    selection: { anchor: previous.doc.length + 1 },
  }).state;
  const head = opened.selection.main.head;
  assert.equal(syntaxTreeAvailable(opened, head), false);
  assert.equal(findLinkSuggestTrigger(opened, { focused: true }), null);
  assert.deepEqual(findLinkSuggestTrigger(opened, { focused: true, allowUnavailableSyntax: true }), {
    openerFrom: prefix.length,
    queryFrom: prefix.length + 2,
    head,
    query: "si",
  });

  // 迭代到解析完成的判据：单次墙钟预算在机器忙时落空（2026-12-08 现场）就会让
  // `syntaxTreeAvailable` 假 false、或快照仍残缺让被测函数返回 null。completeTree 分片重试
  // 到整篇、用空事务把 field 快照刷到解析结果，并断言快照身份 === context 树（长度相等
  // 证明不了刷新，见 tests/unit/syntax-tree.ts 文件头）。
  const parsed = completeTree(opened);
  assert.equal(syntaxTreeAvailable(parsed, head), true);
  assert.equal(findLinkSuggestTrigger(parsed, { focused: true })?.query, "si");

  for (const suffix of ["[", "![[si", "[[s|i"]) {
    const closed = rawStateAt(`${prefix}${suffix}`);
    assert.equal(syntaxTreeAvailable(closed, closed.selection.main.head), false, suffix);
    assert.equal(findLinkSuggestTrigger(closed, { focused: true, allowUnavailableSyntax: true }), null, suffix);
  }
});

// 计时预算的依据（change fix-link-suggest-timing-budget-dec06；Alex 2026-12-06 同意「接受提高预算」）。
// 实测：2026-12-06，Apple M6（Mac18,1，12 核）/ macOS 27.2.1 / Node v26.13.1，两个批次各 N=30 次。
//   整套并发（`node tests/unit/run.mjs`，170 个测试文件并发；机器被套件自身压满，load 18-27）：
//     万文件过滤 min 3.01 / median 4.23 / p95 49.94 / max 69.61 ms
//     当前行触发 min 0.04 / median 0.05 / p95 0.06 / max 0.76 ms
//   单文件（只跑本文件，无套件并发）：
//     万文件过滤 min 2.12 / median 2.20 / p95 2.39 / max 2.44 ms
//     当前行触发 min 0.03 / median 0.03 / p95 0.04 / max 0.04 ms
// 过滤的尾部完全来自调度争用：同一份代码，单文件 max 2.44ms vs 整套 max 69.61ms（28 倍）。
// 原 25ms 预算因此在机器一忙就假红（2026-12-06 实测到 41.56 / 55.48 / 58.13ms，而被测代码未改）。
// 预算 = 实测 p95 × 2：过滤 49.94 × 2 = 99.88 → 取 100ms。
// 触发侧 p95 × 2 = 0.12ms，低于实测 max（0.76ms）也低于原 16ms——照公式收紧只会制造新的
// 负载敏感假红，与本 change 的目的相反，故触发预算保持 16ms（对实测 max 仍有约 21 倍余量）。
// 原始读数与驱动脚本（git 外，可 ls）：
//   /Users/boxcounter/Code/Boxcounter/lumir/.local/probes/link-suggest-timing-dec06/
//   （distribution.json / timings.jsonl / timings-single.jsonl / raw-samples*.txt / measure*.sh /
//     probe-link-suggest.test.ts）
// 已知代价：预算放宽后，本断言只拦得住「过滤退化到 100ms 量级」，拦不住十倍以内的真实退化；
// 想要更紧的护栏应另做「N 次取中位数 + 按中位数分布重设预算」，不在本 change 范围内。
const FILTER_BUDGET_MS = 100;
const TRIGGER_BUDGET_MS = 16;

test("大库与 1MB 文档：万文件过滤保持在 100ms 内、当前行触发保持在 16ms 内", () => {
  const files = Array.from({ length: 10_000 }, (_, index) => `dir-${index % 40}/note-${index}.md`);
  const started = performance.now();
  const suggestions = buildLinkSuggestions(files, "note-9999");
  const filterMs = performance.now() - started;
  assert.deepEqual(suggestions.map((item) => item.path), ["dir-39/note-9999.md"]);
  assert.ok(filterMs < FILTER_BUDGET_MS, `万文件过滤 ${filterMs.toFixed(2)}ms 超过预算 ${FILTER_BUDGET_MS}ms`);

  const prefix = "ordinary text\n".repeat(76_000);
  const doc = `${prefix}[[note`;
  // 解析完成必须先于计时且与负载解耦：单次 `ensureSyntaxTree(..., 1000)` 在机器忙时预算落空，
  // 快照 / `syntaxTreeAvailable` 随之不可用，被测函数返回 null，断言就在 `trigger?.query` 上
  // 读 undefined（2026-12-08 观察到 2291ms 的那次）。completeTree 分片重试到整篇、把快照刷到
  // 解析结果并断言身份一致；计时仍只量 `findLinkSuggestTrigger` 本身，不含解析。
  const parsed = stateAt(doc);
  const triggerStarted = performance.now();
  const trigger = findLinkSuggestTrigger(parsed, { focused: true });
  const triggerMs = performance.now() - triggerStarted;
  assert.equal(trigger?.query, "note");
  assert.ok(triggerMs < TRIGGER_BUDGET_MS, `1MB 文档当前行触发 ${triggerMs.toFixed(2)}ms 超过预算 ${TRIGGER_BUDGET_MS}ms`);
});
