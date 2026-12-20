// GFM 脚注的适配模块（change add-gfm-footnotes-dec19，design §1 / §3）。
//
// 下游（装饰层 livePreview、跟随链路 link-follow）只经本模块读脚注：语法树里的节点名只出现在
// 这里与解析扩展 ./footnote-syntax.ts（结构断言 tests/unit/footnote-structure.test.ts）。上游提供官方
// 脚注扩展时，换掉解析扩展、改下面两个节点名常量即可。
//
// 定义索引（D3 = A）：索引取自语法树。CodeMirror 只保证解析到视口附近，长文档的定义多在文末——
// 视口外未解析时由 `footnoteIndexPlugin` 在后台按每拍 ≤8ms 的工作预算把编辑器自己的解析推进到文末
// （与 src/preview/lists.ts 的 referenceParse 同一预算口径；沿 CodeMirror 的解析上下文推进，复用其增量片段），补齐后派发
// `footnoteIndexReady` 让装饰重建。补齐前引用点按「无定义」显示原文（外观如实）。按键路径不做全文
// 工作：文档改动后把后台推进推迟 120ms 再开始。点击 / ⌘⏎ 判定是一次性用户动作，
// 落在脚注上时才同步补齐（`completeFootnoteIndex`）。

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { StateEffect } from "@codemirror/state";
import type { ChangeDesc, EditorState, Text } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { scanFrontmatter } from "./frontmatter";

type Tree = ReturnType<typeof syntaxTree>;

/** 节点名映射（只在本模块与解析扩展里出现）。 */
const REFERENCE = "FootnoteReference";
const DEFINITION_LABEL = "FootnoteDefinitionLabel";

/** 一处脚注：引用点 `[^label]` 或定义标签 `[^label]:`。 */
export interface FootnoteSite {
  kind: "ref" | "def";
  /** 标签原文（`^` 与 `]` 之间，转义照原文）。 */
  label: string;
  /** 规范化标签（匹配键）。 */
  normalized: string;
  /** 链接样式与点击判定的区间：引用点为整段 `[^label]`，定义为 `[^label]:`。 */
  from: number;
  to: number;
  /** 定义正文起点（`]:` 之后首个非空白；正文为空时为 `:` 之后）；引用点为 `[` 之前（= from）。 */
  landing: number;
}

/** CommonMark 标签规范化（micromark `normalizeIdentifier` 同一规则：内部空白折叠、去首尾空白、大小写折叠）。 */
export function normalizeFootnoteLabel(raw: string): string {
  return raw.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "").toLowerCase().toUpperCase();
}

function siteOf(name: string, from: number, to: number, doc: Text): FootnoteSite | null {
  if (name === REFERENCE) {
    const label = doc.sliceString(from + 2, to - 1);
    return { kind: "ref", label, normalized: normalizeFootnoteLabel(label), from, to, landing: from };
  }
  if (name === DEFINITION_LABEL) {
    // 节点区间是 `[^label]:`。
    const label = doc.sliceString(from + 2, to - 2);
    const line = doc.lineAt(to);
    let landing = to;
    const rest = doc.sliceString(to, line.to);
    const skip = rest.length - rest.replace(/^[ \t]+/, "").length;
    if (skip < rest.length) landing = to + skip;
    return { kind: "def", label, normalized: normalizeFootnoteLabel(label), from, to, landing };
  }
  return null;
}

function frontmatterOf(doc: Text): { from: number; to: number } | null {
  return scanFrontmatter(doc);
}

/** 树中 [from, to) 内的全部脚注（文档序）；frontmatter 内的同形文本不算（spec：frontmatter 内 MUST NOT 识别）。 */
export function footnotesIn(tree: Tree, doc: Text, from = 0, to = doc.length): FootnoteSite[] {
  const fm = frontmatterOf(doc);
  const out: FootnoteSite[] = [];
  tree.iterate({
    from,
    to,
    enter(node: { name: string; from: number; to: number }) {
      if (fm !== null && node.from >= fm.from && node.to <= fm.to) return false;
      const site = siteOf(node.name, node.from, node.to, doc);
      if (site === null) return undefined;
      out.push(site);
      return false;
    },
  });
  return out;
}

/** 位置上的脚注（`from <= pos < to`）；不在脚注上返回 null。只读当前语法树的局部，不做全文工作。 */
export function footnoteSiteAt(state: EditorState, pos: number): FootnoteSite | null {
  const doc = state.doc;
  if (pos < 0 || pos > doc.length) return null;
  const tree = syntaxTree(state);
  for (let node: { name: string; from: number; to: number; parent: unknown } | null = tree.resolveInner(pos, 1); node !== null; node = node.parent as typeof node) {
    const site = siteOf(node.name, node.from, node.to, doc);
    if (site === null) continue;
    if (pos < site.from || pos >= site.to) return null;
    const fm = frontmatterOf(doc);
    if (fm !== null && site.from >= fm.from && site.to <= fm.to) return null;
    return site;
  }
  return null;
}

/** 定义索引：`complete` = 取自覆盖全文的树（为假时只含已解析部分）。 */
export interface FootnoteIndex {
  readonly doc: Text;
  readonly complete: boolean;
  /** 规范化标签 → 第一个定义（重复定义取第一个）。 */
  readonly defs: ReadonlyMap<string, FootnoteSite>;
  /** 规范化标签 → 全部引用点（文档序）。 */
  readonly refs: ReadonlyMap<string, readonly FootnoteSite[]>;
}

/** 全树重建次数（单测注入口：断言按键路径上不发生全树遍历）。 */
export const footnoteIndexStats = { fullBuilds: 0 };

export function buildFootnoteIndex(tree: Tree, doc: Text, complete = tree.length >= doc.length): FootnoteIndex {
  footnoteIndexStats.fullBuilds++;
  const defs = new Map<string, FootnoteSite>();
  const refs = new Map<string, FootnoteSite[]>();
  for (const site of footnotesIn(tree, doc, 0, Math.min(tree.length, doc.length))) {
    if (site.kind === "def") {
      if (!defs.has(site.normalized)) defs.set(site.normalized, site);
    } else {
      const list = refs.get(site.normalized);
      if (list === undefined) refs.set(site.normalized, [site]);
      else list.push(site);
    }
  }
  return { doc, complete, defs, refs };
}

/** 脚注在索引下是否可激活：引用点有对应定义；定义标签是该标签的第一个定义且至少有一处引用。 */
export function footnoteMatched(index: FootnoteIndex, site: FootnoteSite): boolean {
  if (site.kind === "ref") return index.defs.has(site.normalized);
  return index.defs.get(site.normalized)?.from === site.from && (index.refs.get(site.normalized)?.length ?? 0) > 0;
}

/** 跳转目标：引用点 → 定义（一项）；定义标签 → 全部匹配引用（文档序）。不可激活返回空数组。 */
export function footnoteTargets(index: FootnoteIndex, site: FootnoteSite): readonly FootnoteSite[] {
  if (!footnoteMatched(index, site)) return [];
  if (site.kind === "ref") return [index.defs.get(site.normalized)!];
  return index.refs.get(site.normalized) ?? [];
}

// ── 后台补齐（D3 = A）───────────────────────────────────────────────────────────

/** 每拍后台解析的工作预算（ms）：与 lists.ts 的 `referenceParseMs` 同值同口径——`advance()` 只在返回后检查
 *  deadline，是工作预算而不是硬耗时上限。 */
export const FOOTNOTE_PARSE_BUDGET_MS = 8;
/** 文档改动后推迟多久再启动后台解析（连续输入期间不反复从头推进）。 */
const RESTART_DELAY_MS = 120;

/** 后台补齐完成：装饰层据此重建（livePreview 的强制重建条件之一）。 */
export const footnoteIndexReady = StateEffect.define<null>();

/** 完整索引的缓存：键是文档值本身（不可变，改动即换新对象）。 */
const completeIndexes = new WeakMap<Text, FootnoteIndex>();

/** 当前状态下能拿到的索引：缓存的完整索引 > 覆盖全文的语法树 > 已解析部分。 */
function indexFromState(state: EditorState): FootnoteIndex {
  const cached = completeIndexes.get(state.doc);
  if (cached !== undefined) return cached;
  const index = buildFootnoteIndex(syntaxTree(state), state.doc);
  if (index.complete) completeIndexes.set(state.doc, index);
  return index;
}

/** 把编辑器自己的解析推进到文末，最多花 `budgetMs`；到达返回完整索引，否则 null。沿 CodeMirror 的解析上下文推进
 *  （`ensureSyntaxTree`），因此复用它的增量片段——编辑后的补齐只重解析改动附近，不从零解析全文。 */
function advanceToEnd(state: EditorState, budgetMs: number): FootnoteIndex | null {
  const cached = completeIndexes.get(state.doc);
  if (cached !== undefined) return cached;
  const tree = ensureSyntaxTree(state, state.doc.length, budgetMs);
  if (tree === null || tree.length < state.doc.length) return null;
  const index = buildFootnoteIndex(tree, state.doc, true);
  completeIndexes.set(state.doc, index);
  return index;
}

/**
 * 文档改动时的索引（按键路径，review r1 P1）：MUST NOT 全树遍历。旧索引的站点经 `changes` 映射到新文档，
 * 被改动范围触及的站点直接丢弃（标签可能已被改写，宁可暂按「无定义」显示，也不让它指向错误位置）；结果标为
 * 不完整，完整重建只在后台预算步里做。点击 / ⌘⏎ 仍以补齐后的完整树为准（completeFootnoteIndex）。
 * 代价 O(站点数)，与文档长度无关。
 */
export function mapFootnoteIndex(prev: FootnoteIndex, changes: ChangeDesc, doc: Text): FootnoteIndex {
  const touched: Array<[number, number]> = [];
  changes.iterChangedRanges((fromA, toA) => touched.push([fromA, toA]));
  const hit = (site: FootnoteSite): boolean => touched.some(([a, b]) => a <= site.to && b >= site.from);
  const move = (site: FootnoteSite): FootnoteSite | null => {
    if (hit(site)) return null;
    const from = changes.mapPos(site.from, 1);
    const to = changes.mapPos(site.to, -1);
    const landing = changes.mapPos(site.landing, 1);
    return { ...site, from, to, landing };
  };
  const defs = new Map<string, FootnoteSite>();
  for (const [key, site] of prev.defs) {
    const next = move(site);
    if (next !== null) defs.set(key, next);
  }
  const refs = new Map<string, FootnoteSite[]>();
  for (const [key, list] of prev.refs) {
    const next = list.map(move).filter((x): x is FootnoteSite => x !== null);
    if (next.length > 0) refs.set(key, next);
  }
  return { doc, complete: false, defs, refs };
}

/** 插件 update 在 docChanged 时的索引（单测直接调用；与插件同一份实现）。 */
export function indexAfterEdit(prev: FootnoteIndex, changes: ChangeDesc, state: EditorState): FootnoteIndex {
  const cached = completeIndexes.get(state.doc);
  if (cached !== undefined) return cached;
  // 整篇替换（打开 / 切换 / 外部重载把文档整体换掉）不是按键：旧索引映射后什么都不剩，若等后台步，新文档的脚注要晚
  // 120ms 才出链接样式（普查「重新进入面后同一个手形元素」判红的现场）。这里按初次打开同一口径从当前树直接建索引。
  if (replacesWholeDocument(changes)) return indexFromState(state);
  return mapFootnoteIndex(prev, changes, state.doc);
}

/** 改动是否把旧文档整体替换掉（唯一一段改动覆盖旧文档全长）。 */
function replacesWholeDocument(changes: ChangeDesc): boolean {
  let whole = false;
  let count = 0;
  changes.iterChangedRanges((fromA, toA) => {
    count++;
    whole = fromA === 0 && toA === changes.length;
  });
  return count === 1 && whole;
}

class FootnoteIndexer {
  index: FootnoteIndex;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private readonly view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
    this.index = indexFromState(view.state);
    this.schedule(0);
  }

  update(u: ViewUpdate): void {
    if (u.docChanged) {
      // 按键路径：只映射，不遍历全树（完整重建推迟到后台预算步）。
      this.index = indexAfterEdit(this.index, u.changes, u.state);
      this.schedule(RESTART_DELAY_MS);
      return;
    }
    // 解析树推进（CodeMirror 的后台解析）：不在 update 里重建，交给后台步。
    if (syntaxTree(u.state) !== syntaxTree(u.startState) && !this.index.complete) this.schedule(0);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
  }

  private schedule(delay: number): void {
    if (this.destroyed || this.index.complete) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.step();
    }, delay);
  }

  private step(): void {
    if (this.destroyed) return;
    const state = this.view.state;
    const done = advanceToEnd(state, FOOTNOTE_PARSE_BUDGET_MS);
    if (done === null) {
      this.schedule(16);
      return;
    }
    this.index = done;
    // 定时器里发布（不在 EditorView.update 内）：装饰层收到后重建。
    this.view.dispatch({ effects: footnoteIndexReady.of(null) });
  }
}

/** 编辑器扩展：维护当前视图的定义索引（livePreview 装配）。 */
export const footnoteIndexPlugin = ViewPlugin.fromClass(FootnoteIndexer);

/** 装饰用的当前索引（可能不完整）。插件不在场时退回当前语法树。 */
export function footnoteIndexOf(view: EditorView): FootnoteIndex {
  const plugin = view.plugin(footnoteIndexPlugin);
  if (plugin !== null && plugin.index.doc === view.state.doc) return plugin.index;
  return indexFromState(view.state);
}

/** 点击 / ⌘⏎ 判定用的完整索引：必要时同步补齐到文末（一次性用户动作，不在按键路径）。 */
export function completeFootnoteIndex(state: EditorState): FootnoteIndex {
  return advanceToEnd(state, 5_000) ?? indexFromState(state);
}

// ── 引用列表的片段 ──────────────────────────────────────────────────────────────

/** 显示宽度：东亚宽字符记 2，其余记 1（引用列表片段按显示宽度截断）。 */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += isWide(ch.codePointAt(0)!) ? 2 : 1;
  return width;
}

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** 引用处前后的正文片段：引用点本身完整保留，左侧最多 `before`、右侧最多 `after` 个显示宽度，被截处补「…」。 */
export function footnoteRefSnippet(doc: Text, site: FootnoteSite, before = 16, after = 24): string {
  const line = doc.lineAt(site.from);
  const left = [...doc.sliceString(line.from, site.from).replace(/^\s+/, "")];
  const right = [...doc.sliceString(site.to, line.to).replace(/\s+$/, "")];
  let leftText = "";
  let width = 0;
  for (let i = left.length - 1; i >= 0; i--) {
    const w = displayWidth(left[i]);
    if (width + w > before) {
      leftText = "…" + leftText;
      break;
    }
    width += w;
    leftText = left[i] + leftText;
  }
  let rightText = "";
  width = 0;
  for (const ch of right) {
    const w = displayWidth(ch);
    if (width + w > after) {
      rightText += "…";
      break;
    }
    width += w;
    rightText += ch;
  }
  return leftText + doc.sliceString(site.from, site.to) + rightText;
}