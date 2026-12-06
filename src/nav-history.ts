// 每个标签自己的**文档访问历史**（change unify-document-navigation-dec06）。
//
// 分层：本模块是纯状态机，不碰 DOM / 编辑器 / IPC；`src/main.ts` 在既有 `openFile` 成功路径上
// 调用它，Back / Forward 只消费它给出的目标。身份模型用 `WeakMap<EditorSession, HistoryState>`：
//   - 当前标签就地换文档时会话对象保留（`reloadSession` 换 state、不换对象）⇒ 历史随会话走；
//   - 跨 pane 移动标签时对象保留（`adoptSession`）⇒ 历史随迁；
//   - 关标签 / vault 复位后会话对象被丢弃 ⇒ 历史随 WeakMap 一起消失，不需要显式清理；
//   - 新标签 / 会话恢复建出的会话对象是新的 ⇒ 空历史，重启不恢复（明确 Non-goal）。
//
// 写入纪律：**真实进入新文档之后**才 commit；失败 / 被更新的操作取代只 abort，不动 entries。
// 普通导航在 commit 时才截断 Forward；Back / Forward 用 beginTraverse + commit 移动 index，
// 不 push 新 entry。所有 pending 带 token，迟到或被取代的应答整体作废（快速连点不会写乱序）。
//
// entry 的 `line` 是**离开时**的顶行（1-based，通道可用时由装配层捕获）：Back / Forward 回到
// 该 entry 时由调用方 revealLine 恢复。没有 path 的空工作区占位不产生 entry。

import type { EditorSession } from "./editor";

/** 一条文档访问记录。`external` = vault 外只读（绝对路径）；它只存在内存里，不落盘。 */
export interface NavEntry {
  path: string;
  external: boolean;
  /** 离开该文档时的顶行（1-based）；通道不支持 / 从未离开过时为 undefined。 */
  line?: number;
}

/** 一次在途导航的凭据：commit / abort 只认当前 pending 的 token，旧应答整体作废。 */
export interface NavPending {
  readonly token: number;
  readonly session: EditorSession;
  readonly kind: "push" | "traverse";
}

interface PendingState {
  token: number;
  kind: "push" | "traverse";
  target: NavEntry;
  targetIndex?: number;
}

interface HistoryState {
  entries: NavEntry[];
  /** 当前文档在 entries 里的下标；空历史为 -1。 */
  index: number;
  nextToken: number;
  pending: PendingState | null;
}

const histories = new WeakMap<EditorSession, HistoryState>();

function stateOf(session: EditorSession): HistoryState {
  let state = histories.get(session);
  if (state === undefined) {
    state = { entries: [], index: -1, nextToken: 0, pending: null };
    histories.set(session, state);
  }
  return state;
}

function copyEntry(entry: NavEntry): NavEntry {
  return entry.line === undefined
    ? { path: entry.path, external: entry.external }
    : { path: entry.path, external: entry.external, line: entry.line };
}

function sameEntry(a: NavEntry, b: NavEntry): boolean {
  return a.path === b.path && a.external === b.external;
}

/** 用**活会话**的当前路径写回某条 entry；`line` 缺省时保留原值（读不到位置不等于没位置）。 */
function syncEntry(entry: NavEntry, session: EditorSession, line: number | undefined): NavEntry {
  const next: NavEntry = {
    path: session.path ?? entry.path,
    external: session.external === true,
  };
  const kept = line ?? entry.line;
  if (kept !== undefined) next.line = kept;
  return next;
}

function currentEntry(state: HistoryState): NavEntry | undefined {
  return state.index >= 0 && state.index < state.entries.length
    ? state.entries[state.index]
    : undefined;
}

/**
 * 开始一次**普通导航**（当前标签将换文档）。捕获当前 entry 的 path / external / 离开行；
 * 历史为空且当前会话有路径时，先把当前文档种成 index 0（第一次导航后 Back 才回得去）。
 * 返回的凭据必须交给 commit / abort——只有真正进入目标之后才 push 并截断 Forward。
 */
export function beginPush(
  session: EditorSession,
  target: NavEntry,
  currentLine?: number,
): NavPending {
  const state = stateOf(session);
  const token = ++state.nextToken;
  state.pending = { token, kind: "push", target: copyEntry(target) };
  if (session.path !== undefined) {
    const current = currentEntry(state);
    if (current === undefined) {
      state.entries.push(syncEntry({ path: session.path, external: session.external === true }, session, currentLine));
      state.index = 0;
    } else {
      state.entries[state.index] = syncEntry(current, session, currentLine);
    }
  }
  return { token, session, kind: "push" };
}

/**
 * 开始一次 Back / Forward：先把当前 entry 的离开行写回，再算目标下标。没有可去的历史返回
 * undefined（不产生 pending）。目标 entry 是快照；成功后 commit 只移动 index，不 push。
 */
export function beginTraverse(
  session: EditorSession,
  direction: "back" | "forward",
  currentLine?: number,
): { pending: NavPending; entry: NavEntry } | undefined {
  const state = stateOf(session);
  const current = currentEntry(state);
  if (current !== undefined) {
    state.entries[state.index] = syncEntry(current, session, currentLine);
  }
  const targetIndex = state.index + (direction === "back" ? -1 : 1);
  if (targetIndex < 0 || targetIndex >= state.entries.length) return undefined;
  const token = ++state.nextToken;
  const target = copyEntry(state.entries[targetIndex]);
  state.pending = { token, kind: "traverse", target: copyEntry(target), targetIndex };
  return { pending: { token, session, kind: "traverse" }, entry: target };
}

/** 进入目标成功：push 截断 Forward 后追加（同目标去重）；traverse 移动 index。旧 token 一律 no-op。 */
export function commit(session: EditorSession, pending: NavPending): void {
  const state = histories.get(session);
  if (state === undefined || pending.session !== session) return;
  const current = state.pending;
  if (current === null || current.token !== pending.token) return;
  state.pending = null;
  if (current.kind === "traverse") {
    if (
      current.targetIndex !== undefined &&
      current.targetIndex >= 0 &&
      current.targetIndex < state.entries.length
    ) {
      state.index = current.targetIndex;
    }
    return;
  }
  const at = currentEntry(state);
  if (at !== undefined && sameEntry(at, current.target)) {
    // 同一目标不重复入栈（普通导航本应在 openFile 的 existing 分支短路；这里兜底）。
    state.entries[state.index] = {
      ...at,
      path: current.target.path,
      external: current.target.external,
    };
    return;
  }
  state.entries = state.entries.slice(0, state.index + 1);
  state.entries.push(copyEntry(current.target));
  state.index = state.entries.length - 1;
}

/** 失败 / 被更新的导航取代：只作废 pending，当前 entry（含离开行）保持不动。 */
export function abort(session: EditorSession, pending: NavPending): void {
  const state = histories.get(session);
  if (state === undefined || pending.session !== session) return;
  if (state.pending?.token === pending.token) state.pending = null;
}

/** 新标签 / 关闭 / vault 复位：整条历史丢弃。 */
export function clear(session: EditorSession): void {
  histories.delete(session);
}

/** 改名 / 目录移动后的路径重映射：只改内部相对路径；外部只读的绝对路径不参与。 */
export function remapAll(
  sessions: readonly EditorSession[],
  from: string,
  to: string,
): void {
  const remap = (path: string): string =>
    path === from ? to : path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
  for (const session of sessions) {
    const state = histories.get(session);
    if (state === undefined) continue;
    for (const entry of state.entries) {
      if (!entry.external) entry.path = remap(entry.path);
    }
    if (state.pending !== null && !state.pending.target.external) {
      state.pending.target.path = remap(state.pending.target.path);
    }
  }
}

export function canBack(session: EditorSession): boolean {
  const state = histories.get(session);
  return state !== undefined && state.index > 0;
}

export function canForward(session: EditorSession): boolean {
  const state = histories.get(session);
  return state !== undefined && state.index >= 0 && state.index < state.entries.length - 1;
}

/** 当前 entry 的快照（诊断 / 单测用；调用方 MUST NOT 改它来影响状态机）。 */
export function current(session: EditorSession): NavEntry | undefined {
  const state = histories.get(session);
  const entry = state === undefined ? undefined : currentEntry(state);
  return entry === undefined ? undefined : copyEntry(entry);
}
