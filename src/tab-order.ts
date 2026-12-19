// 标签的显示顺序与 pin 状态（change add-pinned-tabs-dec19）。
//
// 数据模型：会话表（`editor.sessions()`）的数组序 = **打开顺序**，pin / unpin 不改它；
// 每个标签的 `pinOrder` 记 pin 状态与 pin 顺序（先 pin 的小）。**显示顺序**是两者的派生：
// pinned 组按 pinOrder 升序在前 + 未 pin 组按打开顺序在后。标签栏渲染、⌘1–9、⌃⇥ 循环、
// 按住 Command 的序号、Close Tabs to the Right / Others / All 的目标集全经 `visibleTabsOf`
// 取这一份派生，不各 sort 一次（REVIEW.md 「同一语义两处真源」条）。

import type { EditorSession } from "./editor";

/** pin 序号的单调计数。只用于比较大小（同一 pane 内的相对次序），不落盘、不跨重启。 */
let pinSerial = 0;

export function isPinned(session: EditorSession): boolean {
  return session.pinOrder !== undefined;
}

/** 能不能被 pin：有路径的 vault 内标签。vault 外只读标签与无路径的空工作区占位会话不能 pin
 *  （节点 1 P1：仅内存 pin 与 vault 内 pin 的重启行为不一致，会让用户困惑）。 */
export function canPin(session: EditorSession): boolean {
  return session.path !== undefined && session.external !== true;
}

/** 把一个标签 pin 到本 pane pin 顺序末尾。已 pin / 不可 pin 为空动作，返回是否发生变化。 */
export function pinSession(session: EditorSession): boolean {
  if (!canPin(session) || isPinned(session)) return false;
  session.pinOrder = ++pinSerial;
  return true;
}

/** unpin：从 pin 顺序移出，回到未 pin 组按打开顺序的位置（打开顺序本就没动）。未 pin 为空动作。 */
export function unpinSession(session: EditorSession): boolean {
  if (!isPinned(session)) return false;
  session.pinOrder = undefined;
  return true;
}

/** 切换 pin 状态（右键菜单与 `tab.toggle-pin` 共用的唯一实现）。不可 pin 的标签为空动作。 */
export function togglePin(session: EditorSession): boolean {
  return isPinned(session) ? unpinSession(session) : pinSession(session);
}

/** 若已 pin，把它重新追加到 pin 顺序末尾（跨 pane 移动到达目标 pane 时用）。 */
export function repinAtEnd(session: EditorSession): void {
  if (isPinned(session)) session.pinOrder = ++pinSerial;
}

/** 并 pane：把一批标签里已 pin 的按其**现有相对顺序**重新追加到 pin 顺序末尾
 *  （被并 pane 的 pin 排在幸存 pane 的 pin 之后）。未 pin 的成员被忽略。 */
export function appendPinsInOrder(sessions: readonly EditorSession[]): void {
  for (const session of sortByPin(sessions.filter(isPinned))) session.pinOrder = ++pinSerial;
}

/** 恢复：按存储的 pin 顺序给已建好的标签依次落 pin 序号。 */
export function applyStoredPins(sessions: readonly EditorSession[]): void {
  for (const session of sessions) pinSession(session);
}

function sortByPin(sessions: readonly EditorSession[]): EditorSession[] {
  return [...sessions].sort((a, b) => (a.pinOrder as number) - (b.pinOrder as number));
}

/** 显示顺序：pinned（pin 顺序）在前 + 未 pin（打开顺序，即入参数组序）在后。只收有路径的会话。 */
export function displayOrder(sessions: readonly EditorSession[]): EditorSession[] {
  const tabs = sessions.filter((session) => session.path !== undefined);
  return [...sortByPin(tabs.filter(isPinned)), ...tabs.filter((session) => !isPinned(session))];
}

/** 落盘用的 pin 顺序：已 pin 且可入盘（有路径、非 vault 外）的路径，按 pin 顺序。 */
export function pinnedPaths(sessions: readonly EditorSession[]): string[] {
  return sortByPin(sessions.filter((s) => isPinned(s) && canPin(s))).map((s) => s.path as string);
}
