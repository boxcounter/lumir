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
//      `PATH_MENTION_LIMIT` 条；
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

/** `@` 之前的字符若是这些，就不是提及（避开邮箱 `a@b.com` 与 `x@y` 一类写法）；中文可紧贴。 */
const WORD_BEFORE = /[A-Za-z0-9_.\-]/;

/**
 * 光标处的提及 token：从光标往回找 `@`，中间不得有空白或另一个 `@`；`@` 在行首 / 串首，或其前一个
 * 字符不是 ASCII 字母数字与 `_` `.` `-`。不成立返回 null。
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
  if (at > 0 && WORD_BEFORE.test(text[at - 1] as string)) return null;
  return { from: at, to: caret, query: text.slice(at + 1, caret) };
}

function labelOf(path: string, kind: PathMentionKind): string {
  return kind === "dir" ? `${path}/` : path;
}

/** 候选：文件与目录合并、按显示文本的码元序排序（目录 `a/` 排在它的子项之前），查询为空即全量。 */
export function buildPathMentionItems(sources: PathMentionSources, query: string): PathMentionItem[] {
  const foldedQuery = foldCase(query);
  const seen = new Set<string>();
  const items: PathMentionItem[] = [];
  const push = (path: string, kind: PathMentionKind): void => {
    if (path === "") return;
    const label = labelOf(path, kind);
    if (seen.has(label)) return;
    seen.add(label);
    if (query !== "" && !isFoldedMatch(foldCase(label), foldedQuery)) return;
    items.push({ path, kind, label });
  };
  for (const dir of sources.dirs) push(dir, "dir");
  for (const file of sources.files) push(file, "file");
  items.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  return items.slice(0, PATH_MENTION_LIMIT);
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

/** 状态同步（文档 / 选区变化与候选源变化共用）：游标按显示文本保留上一项，否则落首项；零命中 = null。 */
export function syncPathMentionState(
  previous: PathMentionState | null,
  text: string,
  caret: number,
  sources: PathMentionSources,
): PathMentionState | null {
  const token = pathMentionTokenAt(text, caret);
  if (token === null) return null;
  const items = buildPathMentionItems(sources, token.query);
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

/** 指针选意（真实移动的坐标判据在面板侧，与 Skill 候选同一份 `pointerCoordsChanged`）。 */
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
