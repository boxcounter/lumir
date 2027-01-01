// harness composer 的 `@` 路径提及（change add-harness-at-path-jan01）：纯函数层，零 DOM / 零 IPC。
//
// 用户在 composer 里键入 `@` 加查询串，弹出 vault 内文件与目录的候选；接受后只在 composer 插入该条目的
// vault 相对路径**文本**——不附文件内容、不触发任何读取（Alex 2027-01-01 裁决：有时只是提到一个路径，
// 比如告诉 AI 某路径禁止读取）。面板只做接线（src/harness-panel.ts），本模块可被单测直接驱动。
//
// 三条口径（spec `harness`「composer 的 @ 路径提及」）：
//   1. **候选来源复用既有两份数据**：文件 = 快速打开的同一份索引（装配层的 `vaultFilePaths`），
//      目录 = 文件树模型里的目录（与目录路径链接同一份）。本模块不持索引、不另建第二份目录表；
//   2. **匹配复用 list-filter**（大小写折叠子串，与快速打开同一判据），结果按显示文本排序，至多
//      `PATH_MENTION_LIMIT` 条。折叠与排序只在候选来源变化时做一次（`createPathMentionIndexCache`），
//      按键只在预排好的索引上筛；没有 `@` 查询时根本不取来源（评审 r1 P2-2：10 万文件规模）；
//   3. **插入形态按 harness 路径链接口径**：文件插纯路径、目录带单个尾斜杠（两者都被面板的路径链接
//      识别）；路径含空白时整段包进行内代码（Alex 经编排方 2027-01-01 裁决：让模型看清路径的起止；
//      这类路径点不了是路径链接的既有边界，不改识别规则）。接受后补一个空格（与 Skill 候选同一先例）。
//
// 与 composer 图片卡片上的 `@` 钮（插入 `Image N`）无关：那是卡片上的按钮，本模块只认文本里键入的 `@`。
import { foldCase, isFoldedMatch } from "./list-filter";
import { moveCursor, popupNavIntent, type PopupNavKeyEvent } from "./popup-nav";

/** 候选渲染上限：与快速打开的 `CANDIDATE_LIMIT` 同值（DOM 成本闸，不影响匹配本身）。 */
export const PATH_MENTION_LIMIT = 100;

export type PathMentionKind = "file" | "dir";

export interface PathMentionToken {
  /** `@` 所在位置。 */
  from: number;
  /** 光标位置（查询串止点）。 */
  to: number;
  /** `@` 与光标之间的查询串。 */
  query: string;
}

export interface PathMentionItem {
  /** vault 相对路径（目录不带尾斜杠）。 */
  path: string;
  kind: PathMentionKind;
  /** 候选行的显示文本（目录带尾斜杠），也是匹配与排序的对象。 */
  label: string;
}

export interface PathMentionState {
  token: PathMentionToken;
  items: readonly PathMentionItem[];
  /** 唯一游标（items 非空时恒有效）：高亮即接受，与 Skill 候选同一合同。 */
  highlighted: number;
}

export interface PathMentionSources {
  files: readonly string[];
  dirs: readonly string[];
}

/**
 * `@` 前一个字符的**放行集**（评审 r1 P2-1：排除集会漏掉 URL 里的 `/@alice`、`:@` 与 `@@`）：
 * 空白、CJK 文字与 CJK / 全角标点（中文行文紧贴）、开括号与引号。其余一律不触发——邮箱 `a@b`、
 * URL 路径 `medium.com/@alice`、`x.com/@a`、连写 `@@a` 都在此列。行首 / 串首另行放行。
 */
const OPENER_BEFORE =
  /[\s([{<"'\u201C\u2018\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B\uFF5B]/u;

/**
 * 光标处的提及 token：从光标往回找 `@`，中间不得有空白或另一个 `@`；`@` 在行首 / 串首，或其前一个
 * 字符在放行集里（见 `OPENER_BEFORE`）。不成立返回 null。
 */
export function pathMentionTokenAt(text: string, caret: number): PathMentionToken | null {
  if (!Number.isInteger(caret) || caret < 0 || caret > text.length) return null;
  let at = caret - 1;
  while (at >= 0) {
    const char = text[at] as string;
    if (char === "@") break;
    if (/\s/.test(char)) return null;
    at -= 1;
  }
  if (at < 0) return null;
  if (at > 0 && !OPENER_BEFORE.test(text[at - 1] as string)) return null;
  return { from: at, to: caret, query: text.slice(at + 1, caret) };
}

function labelOf(path: string, kind: PathMentionKind): string {
  return kind === "dir" ? `${path}/` : path;
}

/** 预处理后的候选索引：文件与目录合并、去重、按显示文本的码元序排好（目录 `a/` 排在它的子项之前），
 *  每项的折叠文本算好一次。只随候选来源变化重建。 */
export interface PathMentionIndex {
  readonly items: readonly PathMentionItem[];
  readonly folded: readonly string[];
}

export function buildPathMentionIndex(sources: PathMentionSources): PathMentionIndex {
  const seen = new Set<string>();
  const items: PathMentionItem[] = [];
  const push = (path: string, kind: PathMentionKind): void => {
    if (path === "") return;
    const label = labelOf(path, kind);
    if (seen.has(label)) return;
    seen.add(label);
    items.push({ path, kind, label });
  };
  for (const dir of sources.dirs) push(dir, "dir");
  for (const file of sources.files) push(file, "file");
  items.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  return { items, folded: items.map((item) => foldCase(item.label)) };
}

/** 在索引里筛：查询为空即前 `PATH_MENTION_LIMIT` 条；否则按序扫，攒够上限即停。 */
export function queryPathMentionIndex(index: PathMentionIndex, query: string): PathMentionItem[] {
  if (query === "") return index.items.slice(0, PATH_MENTION_LIMIT);
  const foldedQuery = foldCase(query);
  const out: PathMentionItem[] = [];
  for (let i = 0; i < index.folded.length && out.length < PATH_MENTION_LIMIT; i += 1) {
    if (isFoldedMatch(index.folded[i] as string, foldedQuery)) out.push(index.items[i] as PathMentionItem);
  }
  return out;
}

/** 一次性口径（单测与小规模调用）：建索引再筛。面板走缓存，不用它。 */
export function buildPathMentionItems(sources: PathMentionSources, query: string): PathMentionItem[] {
  return queryPathMentionIndex(buildPathMentionIndex(sources), query);
}

/** 候选来源的惰性句柄：`key` 便宜（版本号拼串），`load` 才真正取清单。 */
export interface PathMentionSourceHandle {
  key: string;
  load(): PathMentionSources;
}

export interface PathMentionIndexCache {
  /** 同一 `key` 复用上次建好的索引；`key` 变了才 `load` 并重建。 */
  query(handle: PathMentionSourceHandle, query: string): PathMentionItem[];
  /** 只建索引、不查询（空闲时预热用）：key 未变时空动作，返回是否真的重建了。 */
  warm(handle: PathMentionSourceHandle): boolean;
  /** 只读：上次重建用的 key（测试与读数用）。 */
  readonly builtKey: string | null;
}

/**
 * 索引缓存（评审 r1 P2-2）：每键只在预排好的索引上筛，不重新折叠、不重新排序。重建（10 万条约 28ms）
 * 由面板在空闲时 `warm` 掉，不落在按键上；`@` 恰好打在预热之前时 `query` 同步补建（正确性兜底）。查询在上一次查询之后
 * 加字（`startsWith`）且上一轮没攒满上限时，结果只可能是上一轮结果的子集，直接在它里面筛——
 * 「零命中之后继续打字」因此不再扫全表。
 */
export function createPathMentionIndexCache(): PathMentionIndexCache {
  let key: string | null = null;
  let index: PathMentionIndex | null = null;
  let lastQuery: string | null = null;
  let lastItems: PathMentionItem[] = [];
  return {
    get builtKey() {
      return key;
    },
    warm(handle) {
      if (index !== null && handle.key === key) return false;
      index = buildPathMentionIndex(handle.load());
      key = handle.key;
      lastQuery = null;
      return true;
    },
    query(handle, query) {
      this.warm(handle);
      let items: PathMentionItem[];
      if (lastQuery !== null && lastQuery !== "" && query.startsWith(lastQuery) && lastItems.length < PATH_MENTION_LIMIT) {
        const foldedQuery = foldCase(query);
        items = lastItems.filter((item) => isFoldedMatch(foldCase(item.label), foldedQuery));
      } else {
        items = queryPathMentionIndex(index as PathMentionIndex, query);
      }
      lastQuery = query;
      lastItems = items;
      return items;
    },
  };
}

/**
 * 接受时插入的文本（不含随后补的空格）：文件 = 纯路径，目录 = 路径 + 单个尾斜杠；含空白时包进行内代码。
 * 路径本身含反引号时改用双反引号加内侧空格（CommonMark 行内代码的定界写法），保证整段仍是一个代码跨度。
 */
export function pathMentionInsertText(item: Pick<PathMentionItem, "path" | "kind">): string {
  const text = labelOf(item.path, item.kind);
  if (!/\s/.test(text)) return text;
  return text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/**
 * 状态同步（文档 / 选区变化与候选源变化共用）：先判 token，没有 `@` 查询时 MUST NOT 求候选
 * （`lookup` 不被调用）；游标按显示文本保留上一项，否则落首项；零命中 = null。
 * `text` / `caret` 可以只是光标所在行（token 不跨空白，跨不出一行），`offset` 把行内位置换回文档位置。
 */
export function syncPathMentionState(
  previous: PathMentionState | null,
  text: string,
  caret: number,
  lookup: PathMentionSources | ((query: string) => PathMentionItem[]),
  offset = 0,
): PathMentionState | null {
  const local = pathMentionTokenAt(text, caret);
  if (local === null) return null;
  const token = { from: local.from + offset, to: local.to + offset, query: local.query };
  const items = typeof lookup === "function" ? lookup(token.query) : buildPathMentionItems(lookup, token.query);
  if (items.length === 0) return null;
  const previousLabel = previous?.items[previous.highlighted]?.label ?? null;
  const sameToken = previous !== null && previous.token.from === token.from && previous.token.query === token.query;
  const kept = sameToken && previousLabel !== null ? items.findIndex((item) => item.label === previousLabel) : -1;
  return { token, items, highlighted: kept >= 0 ? kept : 0 };
}

/** 两次同步是否得到同一份状态（不重建 DOM 的判据）。 */
export function samePathMentionState(a: PathMentionState | null, b: PathMentionState | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.token.from !== b.token.from || a.token.to !== b.token.to || a.token.query !== b.token.query) return false;
  if (a.highlighted !== b.highlighted || a.items.length !== b.items.length) return false;
  return a.items.every((item, index) => item.label === b.items[index]?.label && item.kind === b.items[index]?.kind);
}

/** 游标移动：共用 helper（到端钳制；统一导航合同）。 */
export function movePathMention(state: PathMentionState, direction: 1 | -1): PathMentionState {
  const highlighted = moveCursor(state.items.length, state.highlighted, direction);
  return highlighted === state.highlighted ? state : { ...state, highlighted };
}

/** 点击接受前把游标挪到被点的那一行。指针悬停不改游标（与 wikilink 候选一致：面板只接 mousedown / click，
 *  不接 mousemove）。 */
export function hoverPathMention(state: PathMentionState, index: number): PathMentionState {
  if (index < 0 || index >= state.items.length || index === state.highlighted) return state;
  return { ...state, highlighted: index };
}

/** 候选导航键 → 位移；组合期（含 keyCode 229 的 WebKit 确认拍）不移动。 */
export function pathMentionNavigationDelta(event: PopupNavKeyEvent): 1 | -1 | null {
  const intent = popupNavIntent({
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    isComposing: event.isComposing,
    keyCode: event.keyCode,
  });
  if (intent === "next") return 1;
  if (intent === "prev") return -1;
  return null;
}

export interface PathMentionSelection {
  changes: { from: number; to: number; insert: string };
  selection: { anchor: number };
  userEvent: string;
}

/** 接受：把 `@查询` 换成插入文本 + 一个空格（其后已是空格则不重复），光标落在空格之后。 */
export function pathMentionSelectionSpec(text: string, state: PathMentionState): PathMentionSelection | null {
  const item = state.items[state.highlighted];
  if (item === undefined) return null;
  const to = state.token.to + (text[state.token.to] === " " ? 1 : 0);
  const insert = `${pathMentionInsertText(item)} `;
  return {
    changes: { from: state.token.from, to, insert },
    selection: { anchor: state.token.from + insert.length },
    userEvent: "input.path-mention",
  };
}
