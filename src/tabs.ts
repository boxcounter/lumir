// 标签（M149）：模型就是 editor 的会话列表（顺序 = 打开顺序），本模块只多维护标签栏
// DOM。选中 / 关闭 / 切换都经内核的会话 API，这里不自己存第二份文档清单
//（REVIEW.md 「同一语义两处真源」条：同一语义不要两处真源）。
//
// M254（两个 change 同批）：**预览标签机制退场**（change preview-tab-removal，Alex
// 2026-09-27 反馈「第一个 TAB 名是斜体」）——单击树文件也开正式标签，「可复用标签」的
// 挑选与 `is-preview` 一并删除，落点意图因此只剩 `"new"`（新开）/ `"current"`（就地替换）。
// 同批**新增标签的右键菜单**（change tab-strip-context-menu）：四条关闭路径 Close /
// Close Other Tabs / Close Tabs to the Right / Close All Tabs（末条由 change
// close-all-tabs-nov21 追加），脏标签复用 M149 的 sticky 确认（见
// closeEach / showCloseConfirm 的说明）。菜单浮层与文件树菜单共用一套皮肤（`style.css` 的
// `.ft-menu` / `.tab-menu` 选择器对），机制各写各的——理由见该 change 的 design。
//
// M300（change tab-reveal-in-tree）：菜单**新增首项定位项**（文案 D322，Alex 2026-10-01 的需求
// 原话「在左栏中定位到此文件」；同日裁决把它的上屏文案锁定为英文 `Reveal in File Tree`）——把这一条
// 标签的文件交给文件树的 `revealPath`（装配层经 `revealInTree` 注入，见 TabsDeps 该字段的说明）。
// 定位项排在首位、三条关闭项的相对顺序不变，顺序的理由见 `tabMenuItems`。
//
// M151 从 main.ts 抽出（M127 的拆分判据「main.ts 收敛为装配层」的续作）。抽出的判据：
// 会话模型的读写全在 editor 的会话 API，本模块不持有任何**会话模型**状态，只是「会话列表 →
// 标签栏 DOM + 切换/关闭动作」这一层表现与交互；唯一的运行期记账是标签的瞬态导航高亮
//（`.is-flash`，按会话对象记，见 `flash()` / `dispose()`，change
// harness-path-link-keep-position-nov23）。装配侧注入的入口每一个都只有一个职责，
// 且都是本模块看不到的事实：
//   - saveCurrent：保存链路在 save-controller（关标签前的「保存并关闭」）；
//   - invalidateResolve：解析缓存的 from 基准随前台文档而变，能力在 link-follow.ts；
//   - showEditor：撤下「暂不支持预览」覆盖层（覆盖层属装配层的编辑器区）；
//   - syncActiveDocument：前台文档变化后的表现层**一次**对齐，它在装配层（要同时对齐
//     modeline / 文件树 / 大纲 / 标签栏），因此 activateTab 与 closeTabNow 末了都要回调它。
//     这条回调与 renderTabs 构成一次「本模块 → 装配层 → 本模块」的往返，与抽出前
//     两个函数同处一个文件时的调用关系逐字相同。
//   - revealInTree（M300）：树的句柄在装配层（`tree` 是 `let` 绑定的单例，赋值晚于本模块的
//     构造），标签模块够不到，因此定位是**唯一**一条绕装配层的菜单动作——与树菜单「浮层在
//     tree-menu.ts、动作在 main.ts」同形。
//
// 无路径的空工作区占位会话不是标签：⌘W / 逐标签关闭钮对它是空操作（resolveClose 的守卫）。

import type { EditorHandle, EditorSession } from "./editor";
import { isDocSession } from "./session-kind";
import { TAB_GOTO_IDS } from "./keys";
import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { bindFocusLeave, bindPopupNav, pointerRowIndex } from "./popup-nav";
import type { CommandRunner } from "./keys";
import { NAVIGATION_HIGHLIGHT_MS } from "./navigation-highlight";
import { baseName } from "./tree";
import { canPin, displayOrder, isPinned, togglePin } from "./tab-order";

/** pin 图标（change add-pinned-tabs-dec19）：与上面的只读锁同一细线工艺（10×10、currentColor、
 *  1.3px 描边、圆头圆角）；图形只表达状态，可访问名由 aria-label 的已固定后缀承担，图标 aria-hidden。 */
const PIN_SVG =
  '<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M4.2 1.6h3.6M5 1.6v3.1L3.4 6.6h5.2L7 4.7V1.6M6 6.6v3.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
import { onRelabel, t } from "./copy";

/** vault 外只读标签的锁形图标（M660 #7，Alex 2026-10-24：「TAB 上显示 read-only，但区分度不够，
 *  是否有其他图像化表达，比如 TAB 上能改为一个小图标」）：10×10 细线 SVG，与目录 / vault 的
 *  caret 同一工艺（stroke = currentColor、1.3px、圆头圆角）。图形只表达状态——可访问名仍由
 *  按钮的 aria-label（D579）承担，图标带 `aria-hidden`，不进读屏树。字节是静态常量、无插值。
 *  旧的可见文字后缀（D578「· 只读」）随本改动退场：零消费者的文案条目按「变更默认直接切断」
 *  从 deck 与 copy-data 一并删除，编号不复用。 */
const READONLY_LOCK_SVG =
  '<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><rect x="2.6" y="5.3" width="6.8" height="5.2" rx="1.1" stroke="currentColor" stroke-width="1.3"/><path d="M4.2 5.3V3.9a1.8 1.8 0 0 1 3.6 0v1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

// ---------------------------------------------------------------------------
// 文案（编号见 文案-Copy.md 的 D148 起；本模块是它们唯一一份字面量）
// ---------------------------------------------------------------------------

/** 标签右键菜单的读屏名（`role=menu` 的 aria-label）。不叫「右键菜单」：键盘路径也能开，
 *  读屏用户没有「右键」这个概念（与 D125 文件树菜单同口径）。 */
export const TAB_MENU_LABEL = (): string => t("D148");

/** 定位项（D322，M300 / change tab-reveal-in-tree）：把这一条标签的文件在左栏树里显现出来
 *  （展开祖先 + 滚进视口 + 标成当前行，能力在 `src/tree.ts` 的 `revealPath`）。
 *  **这与 D128「在 Finder 中显示」不是同一个动作**：那一条的对象是系统文件管理器。
 *  与下面三条关闭项同一口径：**上屏列锁定 en**（Alex 2026-10-01 裁决「菜单内语言统一」），
 *  无论界面语言都取 English 列——`zh` 界面下整条菜单因此都是英文（中文措辞留在
 *  `文案-Copy.md` 的 zh 列作沿革备查）。 */
export const TAB_MENU_REVEAL = (): string => t("D322");
/** vault 外只读标签的定位项（change external-vault-tab-navigation-dec06，D1116）：这一条
 *  的文件不在当前 vault 里，普通 `Reveal in File Tree` 在当前的树上**必然找不到**它。
 *  动作因此是「先切到它所属的已注册 vault，再在目标树里定位」；文案把切换这层意图写明，
 *  不留下一条看起来只是定位、实际会换整窗上下文的菜单项。与 D322 / 三条关闭项同一条
 *  **上屏列锁定 en** 口径（`zh` 界面下整条菜单仍是英文）。 */
export const TAB_MENU_SWITCH_VAULT_REVEAL = (): string => t("D1116");
/** 菜单四条关闭项（D149–D151、D946）。**上屏英文是 Alex 2026-09-27 的裁决**（M254 菜单初上屏为中文，
 *  Alex 答复「上屏」给英文）：Close / Close Other Tabs / Close Tabs to the Right 是 Alex 给的
 *  原文、逐字保留（D946 由 change close-all-tabs-nov21 按同一措辞口径追加）。M282 起这些条目在
 *  文案表里是**上屏列锁定**条目（`lock: "en"`）——无论界面语言都取 English 列，`zh` 界面下因此
 *  仍是英文（MUST NOT 回落到中文列的沿革备查措辞）。 */
export const TAB_MENU_CLOSE = (): string => t("D149");
export const TAB_MENU_CLOSE_OTHERS = (): string => t("D150");
export const TAB_MENU_CLOSE_RIGHT = (): string => t("D151");
/** 「关闭全部标签」（D946，change close-all-tabs-nov21）：关闭范围是**本 pane 标签条上的全部
 *  标签**（右键那一条也在内；另一个 pane 的标签不受影响——每个 pane 一个本模块实例，
 *  `editor.sessions()` 就是该 pane 的会话表）。 */
export const TAB_MENU_CLOSE_ALL = (): string => t("D946");
/** Pin / Unpin 项（change add-pinned-tabs-dec19）：同一口径，**上屏列锁定 en**。按右键目标的当前
 *  状态二选一；vault 外只读标签恒为 Pin Tab 且禁用（不隐藏）。 */
export const TAB_MENU_PIN = (): string => t("D1354");
export const TAB_MENU_UNPIN = (): string => t("D1355");

export type TabMenuAction =
  | "reveal-in-tree"
  | "switch-vault-and-reveal"
  | "toggle-pin"
  | "close"
  | "close-others"
  | "close-right"
  | "close-all";

export interface TabMenuItem {
  action: TabMenuAction;
  label: string;
  /** 禁用（可见不隐藏）：键盘游标跳过、不可执行（vault 外只读标签的 Pin Tab）。 */
  disabled?: boolean;
}

/** 项集（菜单渲染、单测、验收断言三处同源，与文件树菜单的 `menuItemsFor` 同一纪律）。
 *
 *  **首项按目标会话分流**（change external-vault-tab-navigation-dec06）：vault 内标签是
 *  `Reveal in File Tree`（D322，定位当前树）；vault 外只读标签改为
 *  `Switch to Its Vault and Reveal…`（D1116）——它的文件不在当前 vault 的树里，普通定位
 *  必然落空，动作必须先切到文件所属的已注册 vault。四条关闭项与顺序在两态下完全一致。
 *
 *  **定位项在首位**（M300）：标签菜单没有分隔线，顺序因此是唯一的分组表达方式——非破坏性项
 *  在前、四条关闭路径仍是尾部连续的一块。方向与文件树条目菜单一致（`tree-menu.ts` 的项集里
 *  `reveal` 排在 `trash` 之前）。副作用：默认游标（首项）从 `Close` 变成定位项，右键后直接
 *  回车不再关标签。
 *
 *  **「关闭全部标签」排在关闭块末尾**（change close-all-tabs-nov21）：范围最大的那条放在三条
 *  有锚点的路径之后，既有四条项的相对顺序因此一个都没动（基线与肌肉记忆不受影响）。 */
export function tabMenuItems(session: EditorSession): TabMenuItem[] {
  const reveal: TabMenuItem =
    session.external === true
      ? { action: "switch-vault-and-reveal", label: TAB_MENU_SWITCH_VAULT_REVEAL() }
      : { action: "reveal-in-tree", label: TAB_MENU_REVEAL() };
  const pin: TabMenuItem = isPinned(session)
    ? { action: "toggle-pin", label: TAB_MENU_UNPIN() }
    : { action: "toggle-pin", label: TAB_MENU_PIN(), ...(canPin(session) ? {} : { disabled: true }) };
  return [
    reveal,
    pin,
    { action: "close", label: TAB_MENU_CLOSE() },
    { action: "close-others", label: TAB_MENU_CLOSE_OTHERS() },
    { action: "close-right", label: TAB_MENU_CLOSE_RIGHT() },
    { action: "close-all", label: TAB_MENU_CLOSE_ALL() },
  ];
}

/** 可见标签（有文件路径的会话），按打开顺序。标签栏、⌘1–9、⌃⇥、两条「批量关闭」与装配
 *  层的「有没有标签」共用这一份口径——无路径的空工作区占位会话不是标签，
 *  所以一律经这里过滤。 */
export function visibleTabsOf(sessions: readonly EditorSession[]): EditorSession[] {
  // 显示顺序（pinned 组按 pin 顺序在前 + 未 pin 组按打开顺序在后）的唯一派生点在 tab-order.ts。
  return displayOrder(sessions);
}

/** 「关闭其他标签」的目标：除目标之外的全部可见标签。
 *  **本版不做任何保留**：标签只有一种（预览机制已退场），没有 pinned 一说——目标是哪一条，
 *  留下的就是哪一条，与它是不是当前激活项无关（右键不改上下文，见 renderTabs 的注释）。 */
export function closeOtherTargets(
  sessions: readonly EditorSession[],
  target: EditorSession,
): EditorSession[] {
  return visibleTabsOf(sessions).filter((session) => session !== target && !isPinned(session));
}

/** 「关闭右侧标签」的目标：标签栏里排在目标**严格右侧**的全部可见标签（与浏览器同口径，
 *  目标是哪一条由右键落在哪一条上决定，不由激活项决定）。目标不在列表里（已被别处关掉）
 *  时无目标，返回空。 */
export function closeRightTargets(
  sessions: readonly EditorSession[],
  target: EditorSession,
): EditorSession[] {
  const tabs = visibleTabsOf(sessions);
  const index = tabs.indexOf(target);
  return index < 0 ? [] : tabs.slice(index + 1).filter((session) => !isPinned(session));
}

/** 「关闭全部标签」的目标：**本 pane 标签条上的全部可见标签**（含右键那一条），按打开顺序。
 *
 *  范围由实例决定而不是由右键落在哪一条决定：每个 pane 一个 `createTabs` 实例，
 *  `sessions` 传进来的就是这个 pane 的会话表——双 pane 时另一个 pane 的标签不在其中，
 *  「关闭范围与右键所在 pane 的标签组一致」因此是实例边界，不需要额外参数。
 *  没有路径的空工作区占位会话不是标签，与 `visibleTabsOf` 的其他消费者同一口径：
 *  它们 MUST NOT 进入目标集（没有「关闭」这个语义，见 closeTab 的占位会话守卫）。 */
export function closeAllTargets(sessions: readonly EditorSession[]): EditorSession[] {
  return visibleTabsOf(sessions).filter((session) => !isPinned(session));
}

/** 顺序关闭一批标签：**逐个等前一个落地再动下一个**。
 *
 *  这条顺序不是排版偏好，是正确性要求：脏标签的关闭要弹 M149 的 sticky 确认，一次只该问
 *  一个（同时弹两条确认浮条会让用户不知道自己在答复哪一个；后弹的那条还会把前一条挤在
 *  同一个浮条区里）。`closeOne` 返回 false（用户取消 / 保存未闭环 / 点掉浮条没答复）即停手，
 *  剩下的标签原样不动——批量关闭 MUST NOT 在用户还没答复时就关掉后面的。
 *
 *  单测覆盖它的两个性质：顺序（前一个 resolve 之前不调下一个）与停手（false 之后不再调）。 */
export async function closeEach(
  targets: readonly EditorSession[],
  closeOne: (session: EditorSession) => Promise<boolean>,
): Promise<void> {
  for (const session of targets) {
    if (!(await closeOne(session))) return;
  }
}

/** 表现层同步 / 标签激活的可选口径（change focus-created-document-nov23）。
 *
 *  `passiveOverlayClose` 为真时，这一拍上 `syncActiveDocument` 关闭 quick-open / goto-line
 *  只收起浮层、**不把焦点交还当前前台文档**——焦点落回 `body`，交给创建链路的收尾判定
 *  （新建文件装载完成后把焦点交给新文档）。默认 `false` = 既有行为逐字不变；唯一传 `true`
 *  的是 `submitInlineEdit` 的 create-file 分支，且必须沿**完整激活链**透传（激活阶段与装载
 *  收尾的每个同步点），只改装载收尾挡不住激活阶段那次抢焦。 */
export interface DocumentSwitchOptions {
  passiveOverlayClose?: boolean;
}

export interface TabsDeps {
  editor: EditorHandle;
  /** 标签栏容器（shell.tabStrip）。 */
  mount: HTMLElement;  /** 右键菜单的挂点（app-shell 根）：标签栏自己是横向滚动容器（overflow-x: auto），
   *  菜单挂进去会被裁掉——与文件树菜单同一条理由。 */
  overlayMount: HTMLElement;
  /** 提示出口（关标签确认用的是 sticky 提示）。第 4 个参数是「sticky 浮条被点掉、用户没有
   *  选任何出口」——批量关闭靠它知道该停手（见 closeEach）。 */
  toast: (
    text: string,
    actions: Array<{ label: string; run(): void }>,
    sticky?: boolean,
    onDismiss?: () => void,
  ) => void;
  /** 保存**前台**文档（main 的 save.save）；关标签确认里的「保存并关闭」用它。 */
  saveCurrent: () => Promise<void>;
  /** 清除某路径的崩溃备份（main 的 save.forgetBackup）：「放弃修改并关闭」把会话直接摘掉，
   *  没有 dirty 转 clean 的跃迁可挂，备份只能由这条出口显式清除（M278）。 */
  forgetBackup: (path: string) => void;
  /** 某路径的崩溃备份是否处于写失败子条件（change add-persistence-health-status-nov23
   *  design §5.4）：只追加读屏名 / 悬停提示后缀，MUST NOT 改可见像素、图标或标签宽度。 */
  isBackupFailed: (path: string) => boolean;
  /** wikilink 解析缓存整批失效（from 基准随前台文档而变，能力在 src/link-follow.ts）。 */
  invalidateResolve: () => void;
  /** 撤下「暂不支持预览」覆盖层（切换 / 关闭标签后）。 */
  showEditor: () => void;
  /** 前台文档变化后的表现层一次对齐（装配层的 syncActiveDocument）。
   *  `options` 由激活链透传（见 {@link DocumentSwitchOptions}），缺省 = 既有行为。 */
  syncActiveDocument: (options?: DocumentSwitchOptions) => void;
  /** 把焦点交给这个 pane 的入口（装配层按「有没有标签」解析：有文档 → 正文；
   *  空工作区 → 静态 region）。
   *
   *  消费者是「关闭全部标签」的批量收尾：**全关完与中途停手都要动一次焦点**——确认浮条的
   *  动作钮随答复从 DOM 移除，浏览器会把焦点送回 body（review r1 P2-1）；全关完时前台是
   *  空工作区、停手时前台是当前标签，两者的键盘落点由装配层同一入口给出。
   *  注入而不是在模块内够 `editor.view`：交还焦点的口径与实现全仓只有装配层那一份。 */
  focusEditor: () => void;
  /** 让**这条标签条所属的 pane** 成为活跃 pane（装配层的 activatePane）。
   *
   *  为什么是这里的一等依赖（M329，Alex 2026-10-05 dogfood bug 1）：本模块的每个实例属于
   *  一个 pane，而「活跃 pane 是哪个」的真源在装配层。用户与本条标签条的交互（点标签 / 点
   *  关闭钮）必须先把这个 pane 翻成活跃 pane——`syncActiveDocument` 按**活跃 pane** 的前台
   *  文档解析（会话装载 `ensureActiveSessionLoaded` 挂在它上面），pane 没先翻过去，同步点
   *  解到的是另一个 pane 的会话，被点的标签永远等不到装载（真机现象：点非活跃 pane 的标签
   *  不加载内容，要先点一下正文把它激活）。
   *
   *  **调用点在 DOM 交互的漏斗里**（`activateTab` / `closeTab`），不只在对外方法上：DOM 监听
   *  绑在本模块内部（标签条是它渲染的），如果只在装配层包一层覆写，点击路径会绕过那一层——
   *  这正是本缺陷的成因。
   *
   *  条款居所（living spec）：`openspec/specs/pane-layout/spec.md` 的「标签条交互的活跃 pane
   *  落点」。 */
  activatePane: (options?: DocumentSwitchOptions) => void;
  /** 「在左栏中定位到此文件」（M300）：把这一个路径交给文件树的 `revealPath`。
   *  **注入而不是让本模块自己够到树**：树在装配层是 `let` 绑定的单例（赋值晚于 createTabs），
   *  而标签模块没有、也不该有树的句柄——与 `syncActiveDocument` 同一条接线模式（闭包在动作
   *  发生时读，不在装配时读）。 */
  revealInTree: (path: string) => void;
  /** vault 外只读标签的「切换到它所属的 vault 并定位」：解析注册归属、复用装配层的 dirty
   *  前置门与切换链路，成功后才在目标 vault 的树里定位。标签模块只转发**会话本体**——注册表、
   *  后端 canonicalize 后的真实路径、`tree` 与切换门都在装配层，这里 MUST NOT 长出第二条
   *  切换通道，也 MUST NOT 拿 `session.path` 近似真实路径（别名会判错归属）。 */
  switchToVaultAndReveal: (session: EditorSession) => void;
  /** 本标签条是否属于标签命令的目标 pane（按住 Command 的序号只落在该 pane）。真源由装配层
   *  的 activeDocPane 提供；Harness 持焦时与 ⌘1–9 一样回退文档 pane，MUST NOT 另存活跃指针。 */
  isActivePane: () => boolean;
  /** 空槽占位（M316 双 pane）：双栏时**没有可见标签的 pane 的标签槽也必须占位**——两槽
   *  宽度比例与 pane 分隔条同源，空槽一 hidden，另一槽的比例就跟着漂。返回 true 时空态
   *  不 hidden；单 pane 不传本字段，行为与 M149 起逐字相同（空态整条隐藏）。 */
  keepMountWhenEmpty?: () => boolean;
}

export interface TabsHandle {
  /** 从会话列表**全量重建**标签栏（前台会话 / 会话集合变化后调用）。 */
  renderTabs(): void;
  /** 切换前台会话（已是前台时只重绘标签栏）。`options` 沿创建链路的激活透传
   *  （见 {@link DocumentSwitchOptions}）；缺省 = 既有行为。 */
  activateTab(session: EditorSession, options?: DocumentSwitchOptions): void;
  /** 关标签：有未保存修改的先给三个出口确认。 */
  closeTab(session: EditorSession): Promise<void>;
  /** 按意图挑落点会话（只决定「落到哪个标签」，内容装载在 openFile 里做）：`"new"` = 新开
   *  一个标签（有可以落地的空会话就复用它），`"current"` = 就地替换前台会话。 */
  targetSessionFor(intent: "new" | "current", options?: { replacePinned?: boolean }): EditorSession;
  /** 切换某标签的 pin 状态（`tab.toggle-pin` 命令与右键菜单共用的实现）；不可 pin 的标签为空动作。 */
  togglePin(session: EditorSession): void;
  /** 循环切换（⌃⇥ / ⌃⇧⇥）：首尾回卷。 */
  cycleTab(delta: number): void;
  /** ⌘1–9 的九条命令实现（用 TAB_GOTO_IDS 生成，序号与命令 id 出自同一次遍历）。 */
  gotoCommands(): Record<(typeof TAB_GOTO_IDS)[number], CommandRunner>;
  /** 给某个会话的标签一次**短暂导航高亮**（change harness-path-link-keep-position-nov23）：
   *  已打开的路径被再次点开时，标签闪一次告诉用户「它在这里」。按**会话对象**记账——
   *  全量重建后同一会话的新标签仍带 class；重复命中重置消退计时；同一时刻至多一个标签闪。
   *  MUST NOT 改激活态 / dirty 点 / 关闭钮 / 读屏名。 */
  flash(session: EditorSession): void;
  /** 销毁标签条：清闪烁计时器与状态、移除残留 class。装配层在销毁编辑器**之前**调用
   *  （见 `disposePaneHandle`）——MUST NOT 依赖「DOM 没了自然就好了」。 */
  dispose(): void;
}

interface CommandInputState {
  held: Set<string>;
  listeners: Set<() => void>;
  refs: number;
  cleanup(): void;
}

const commandInputStates = new WeakMap<Window, CommandInputState>();

/** 物理 Meta 状态属于 window，而不是某个后来才创建的 pane；序号是否显示仍由各实例的
 *  isActivePane 判定。最后一个实例销毁时解绑并清空，不让输入监听或按键状态泄漏。 */
function subscribeCommandInput(listener: () => void): () => void {
  let state = commandInputStates.get(window);
  if (state === undefined) {
    const created: CommandInputState = { held: new Set(), listeners: new Set(), refs: 0, cleanup: () => {} };
    const publish = (): void => {
      for (const notify of created.listeners) notify();
    };
    const clear = (): void => {
      created.held.clear();
      publish();
    };
    const keydown = (event: KeyboardEvent): void => {
      if (event.key !== "Meta") return;
      created.held.add(event.code || "Meta");
      publish();
    };
    const keyup = (event: KeyboardEvent): void => {
      if (event.key !== "Meta") return;
      created.held.delete(event.code || "Meta");
      publish();
    };
    const visibilitychange = (): void => {
      if (document.hidden) clear();
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", visibilitychange);
    created.cleanup = () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", visibilitychange);
      created.held.clear();
      created.listeners.clear();
      commandInputStates.delete(window);
    };
    commandInputStates.set(window, created);
    state = created;
  }
  const active = state;
  active.refs += 1;
  active.listeners.add(listener);
  listener();
  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    active.listeners.delete(listener);
    active.refs -= 1;
    if (active.refs === 0) active.cleanup();
  };
}

export function createTabs(deps: TabsDeps): TabsHandle {
  const {
    editor,
    mount,
    overlayMount,
    toast,
    saveCurrent,
    forgetBackup,
    invalidateResolve,
    showEditor,
    syncActiveDocument,
    focusEditor,
    activatePane,
    revealInTree,
    switchToVaultAndReveal,
  } = deps;

  // 右键菜单本体（M254）：菜单与确认框的界面形态在本模块，动作也在这里——与文件树菜单的
  // 分工不同（那边的动作在装配层，因为它要 vault 根、后端命令与树的内联编辑；标签的四条
  // 动作里三条关闭只要会话 API 与提示出口，本模块全都有，绕一趟装配层只会多一层转发）。
  // M300 起的例外是定位项：它要文件树的句柄，那一份只有装配层有（见 TabsDeps.revealInTree）。
  const tabMenu = createTabContextMenu({
    mount: overlayMount,
    onSelect: (action, session) => runTabMenuAction(action, session),
    restoreFocus: (session) => focusTab(session),
  });

  // 短暂导航高亮（change harness-path-link-keep-position-nov23）：**按会话对象记账**，不把状态
  // 只存在 DOM 节点上——`renderTabs` 是全量重建，只挂 class 的话下一次重建就把反馈弄丢。
  // `tabEls` 是本次渲染出的 DOM 索引（重建时整批替换），class 的施加 / 清除都走它，不做
  // 选择器查询（路径里可能有引号，也不该让 DOM 结构成为第二真源）。
  let flashed: EditorSession | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  const tabEls = new Map<EditorSession, HTMLElement>();

  // 按住 Command 的序号是纯展示状态：输入状态按 window 共享，是否可见按本实例的 pane 判定。
  let disposed = false;
  function syncCommandIndexes(): void {
    const held = commandInputStates.get(window)?.held.size ?? 0;
    mount.classList.toggle("is-cmd-held", !disposed && held > 0 && deps.isActivePane());
  }
  const unsubscribeCommandInput = subscribeCommandInput(syncCommandIndexes);

  function clearFlashTimer(): void {
    if (flashTimer === null) return;
    clearTimeout(flashTimer);
    flashTimer = null;
  }

  /** 清计时器、清会话记账、摘掉所有残留 class（计时到点 / 会话关闭 / dispose 共用）。 */
  function clearFlash(): void {
    clearFlashTimer();
    flashed = null;
    for (const tab of tabEls.values()) tab.classList.remove("is-flash");
  }

  /** 闪烁一次：重复命中先整块清旧状态再施加（同一时刻至多一个标签闪）。时长复用行高亮的
   *  `NAVIGATION_HIGHLIGHT_MS`（1400ms）——不新造第三个时长值，两者同拍消退。 */
  function flash(session: EditorSession): void {
    clearFlash();
    flashed = session;
    tabEls.get(session)?.classList.add("is-flash");
    flashTimer = setTimeout(() => {
      // 到点先清状态再退出：槽已卸载（DOM 被摘走、dispose 尚未跑到）时也必须把记账清干净，
      // 否则之后的一次 renderTabs 会把闪烁重新挂上（残留 / 幽灵反馈）。
      flashTimer = null;
      clearFlash();
    }, NAVIGATION_HIGHLIGHT_MS);
  }

  /** 标签栏渲染：从会话列表**全量重建**。标签数量是人的注意力量级（几到十几个），全量重建
   *  比增量 diff 简单，也天然不会漂。空态（没有任何带路径的会话）整条隐藏——它在网格里
   *  不占行高，所以空态布局与多标签之前逐像素一致（整页基线的空态对照因此不需要更新）。
   *  标签可见文本是路径末段：basename 派生全前端只有一份（`src/tree.ts` 的 baseName，
   *  REVIEW.md 「同一语义两处真源」条），标签栏、文件树、侧栏头的 vault 名与切换器列表共用它。 */
  function renderTabs(): void {
    // 双 pane 收拢后本实例的标签槽已从 DOM 摘除（onRelabel 的注册表不可退订，copy.ts
    // 不在本 mission 改动面）——对不在场的槽重绘既无意义也可能碰到已销毁的 view。
    if (!mount.isConnected) return;
    const sessions = visibleTabs();
    // 被闪烁的会话已经不在了（关闭 / 迁走）：立即清计时器与记账，别让它在别的标签上复活。
    if (flashed !== null && !sessions.includes(flashed)) clearFlash();
    tabEls.clear();
    const active = editor.activeSession();
    mount.hidden = sessions.length === 0 && deps.keepMountWhenEmpty?.() !== true;
    mount.replaceChildren(
      ...sessions.map((session, sessionIndex) => {
        const path = session.path as string;
        const name = baseName(path);
        const isActive = session === active;

        const tab = document.createElement("div");
        tab.className = "tab";
        tab.dataset.path = path;
        tab.classList.toggle("is-active", isActive);
        // 收缩下限的状态面（change adaptive-tab-width-dec06）：dirty / vault 外只读。
        // 两者当前互斥（外部会话恒不 dirty），CSS 仍为未来组合留了 69px 基数的规则。
        tab.classList.toggle("is-dirty", session.dirty);
        tab.classList.toggle("is-readonly", session.external === true);
        tab.classList.toggle("is-pinned", isPinned(session));
        // 未看改动圈（change add-external-change-marks-jan01 design §6）：后台被外部改动、还没成为过前台。
        // 前台标签不出圈（成为前台即清，见 editor.ts 的 activate）；判据只在编辑器层一处。
        const unseen = !isActive && editor.hasUnseenChanges(session);
        tab.classList.toggle("is-unseen", unseen);
        // 闪烁态按会话对象重新施加：`renderTabs` 是全量重建，不能只靠上一次挂上的 class。
        if (session === flashed) tab.classList.add("is-flash");
        tabEls.set(session, tab);
        // 整区可点（M238，Alex 2026-09-26 报告）：点标签的**任意区域**都切换，只有 × 除外。
        // 当时的现场是「只有点文件名文字才切换」——动作绑在 `.tab-open` 上，而那个按钮的
        // 盒被 `.tab` 的 `align-items: center` 压成行高、又不覆盖标签的左右内边距，实测
        // 只有中间那块 54×15 的文字盒是热的（标签 103×29，四条边都是死区）。
        //
        // 为什么绑容器不绑按钮：按钮的盒由 flex 布局算，「撑满标签」的两种做法都动几何——
        // 负 margin 方案实测能补上左侧 12px 与上下的行高，但**标签右内边距（12px）与 1px
        // 透明边框仍是死区**（打开的盒右缘只到 x=321，而标签到 345、× 到 332），且它靠
        // 「改 flex 基础尺寸」换来的覆盖要逐处核基线；把按钮移出文档流则会打断标签宽度的
        // 计算。绑在容器上对布局零改动：命中的是整个 `.tab` 盒，× 的 click 自己
        // stopPropagation（下一段），因此 × 仍是独立控件。
        //
        // **这里只绑 click，不绑 mousedown**（M238 真机实测，别照抄按钮上那条 preventDefault）：
        // 给 `.tab` 加 `mousedown` + `preventDefault()` 之后，真机验收场景 39 的「标识块上按下
        // 拖拽窗口成立」稳定失败（`window.moved` 判红、窗口坐标 Δ=(0,0)，1/1 复现；去掉这一条
        // 即 2/2 PASS——同一次实验里 click 那条一直保留）。拖拽落点在窗口 (1160,21)，是标题栏
        // 右端的标识块、根本不经过标签，因此成因**未定位**；结论按实测走：不加它，标签的空白区
        // 照样切换（本 change 的断言覆盖），代价只是从空白区按下时不再阻止默认行为（焦点 / 选择）。
        // 想把它加回来的人：先跑 `node scripts/acceptance/run.mjs 39`。
        tab.addEventListener("click", () => activateTab(session));

        // 标签的右键菜单（M254，change tab-strip-context-menu）：右键**不改上下文**——这里
        // 不调 activateTab，菜单里的三条有锚点的关闭项都作用于「指针下这一个标签」，与激活项无必然关系
        //（与文件树菜单同一条口径：右键即改选中的代价不对称，且「关闭右侧」需要一个不由
        // 激活项决定的锚点）。
        //
        // 监听绑在标签元素上而不是容器上（M251 把文件树的挪到了容器，理由不同）：`.tab` 的
        // 盒就是用户眼里的「这一条」，标签栏的 padding 与标签之间的间隙不属于任何一条，在
        // 那些位置右键本就不该给出「某个标签的菜单」。
        tab.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          tabMenu.open(session, { x: event.clientX, y: event.clientY });
        });

        const open = document.createElement("button");
        open.type = "button";
        open.className = "tab-open";
        open.setAttribute("role", "tab");
        open.setAttribute("aria-selected", String(isActive));
        // 读屏名点名文件名 + 它自己的状态：vault 外只读标签（change quick-open-file-oct23 的
        // D2 追加裁决）追加「vault 外只读」一句，未保存变体沿用 D90。M660 #7 起可见侧改成锁形
        // 图标（见下面的 lock）：图形语义不会自动进可访问名，只读这件事必须继续留在这条
        // aria-label 上——它是读屏用户唯一的来源。
        // 备份写失败后缀（change add-persistence-health-status-nov23 design §5.4）：与 D90
        // 「（未保存）」同族，只进读屏名与悬停提示——可见像素零变化（不加图标、不改宽度）。
        const backupFailed = session.path !== undefined && deps.isBackupFailed(session.path);
        // 后缀前留一个空格：中文全角括号本身有视觉间隔，英文 `(backup failed)` 需要分隔。
        const backupSuffix = backupFailed ? ` ${t("D960")}` : "";
        const stateLabel =
          session.external === true ? t("D579", { name }) : session.dirty ? t("D90", { name }) : name;
        // 已固定后缀（D1357）：pin 只进读屏名（图标 aria-hidden），可见文字不加后缀。
        const pinnedLabel = isPinned(session) ? `${stateLabel} ${t("D1357")}` : stateLabel;
        // 未看改动后缀（D1562）：读屏名与悬停提示同加（design §6）；圈本身 aria-hidden。
        const unseenSuffix = unseen ? t("D1562") : "";
        const baseLabel = `${pinnedLabel}${unseenSuffix}`;
        open.setAttribute("aria-label", `${baseLabel}${backupSuffix}`);
        // 悬停提示给完整路径（同名文件分散在不同目录时要能分辨，文案 D91）。vault 外只读会话的
        // path 就是**绝对路径**：这条 tooltip 因此天然满足「hover 显示完整绝对路径」。
        // change external-vault-tab-navigation-dec06：外部标签在路径之后追加一句明确原因
        // （D1115「文件不在当前 vault，因此只读」）——只看到锁形图标时，用户不知道只读是
        // 因为文件不在当前 vault，容易以为应用坏了。读屏名（D579）不变，原因只进悬停提示。
        const externalReason = session.external === true ? ` — ${t("D1115")}` : "";
        open.title = `${path}${backupSuffix}${externalReason}`;
        if (unseen) open.title += unseenSuffix;
        // 按钮上的这条与 M149 起逐字相同（点标签不该抢编辑器焦点、不拖出选区）。它不在
        // 拖拽问题的那条路径上（拖拽落点在标题栏右端的标识块），保留原样。
        open.addEventListener("mousedown", (event) => event.preventDefault());

        const dot = document.createElement("span");
        dot.className = "tab-dirty";
        dot.hidden = !session.dirty;
        // vault 外只读的可见标记（M660 #7，Alex 2026-10-24：可见文字「只读」的区分度不够，
        // 改为图形表达）：一枚锁形图标排在文件名之前——`.tab-name` 是 flex 增长项，图标放在它
        // 后面会被推到关闭钮一侧，因此排在名称前（读作「锁形图标 + 文件名」）。图标 aria-hidden、不参与
        // 可访问名；只读语义由上面的 D579 读屏名承担，可见文字里不再出现「只读」二字。
        // 已知边界：外部会话恒不 dirty（dot 恒隐藏），两者不会同时占位。
        const lock = session.external === true ? document.createElement("span") : null;
        if (lock !== null) {
          lock.className = "tab-readonly";
          lock.setAttribute("aria-hidden", "true");
          lock.innerHTML = READONLY_LOCK_SVG;
        }
        const label = document.createElement("span");
        label.className = "tab-name";
        label.textContent = name;
        label.dataset.label = name; // .tab-name::after 按激活字重预留自然宽度。
        open.append(dot);
        // pin 图标排在文件名之前（只读锁之前；两者互斥——vault 外只读标签不能 pin）。
        if (isPinned(session)) {
          const pin = document.createElement("span");
          pin.className = "tab-pin";
          pin.setAttribute("aria-hidden", "true");
          pin.innerHTML = PIN_SVG;
          open.append(pin);
        }
        if (lock !== null) open.append(lock);
        // 空心圈排在文件名之前、pin 图标之后（design §7.4）。
        if (unseen) {
          const ring = document.createElement("span");
          ring.className = "tab-unseen";
          ring.setAttribute("aria-hidden", "true");
          open.append(ring);
        }
        open.append(label);

        const close = document.createElement("button");
        close.type = "button";
        close.className = "tab-close";
        close.textContent = "×";
        close.title = t("D89", { name });
        close.setAttribute("aria-label", t("D89", { name }));
        close.addEventListener("mousedown", (event) => event.preventDefault());
        close.addEventListener("click", (event) => {
          event.stopPropagation();
          void closeTab(session);
        });

        tab.append(open, close);
        if (sessionIndex < 9) {
          const commandIndex = document.createElement("span");
          commandIndex.className = "tab-cmd-index";
          commandIndex.setAttribute("aria-hidden", "true");
          commandIndex.textContent = String(sessionIndex + 1);
          tab.append(commandIndex);
        }
        return tab;
      }),
    );
    syncCommandIndexes();
    // 标签栏出现 / 消失会改变编辑器列的高度，通知 CM 立刻重新测量一次：否则它要等浏览器
    // resize 观察器的回调，滚动锚点会在之后的某一拍才被修正——那一拍落在用户操作之间时，
    // 表现为「莫名其妙跳了几个像素」。m118 的「cell 内 Ctrl+E」场景按 1px 容差断言
    // 「内容不下挫」，实测就是被这一拍打红的（全量跑 3px、单跑 ≤1px，典型的竞态形态）。
    // requestMeasure 由 CM 合并，代价只有一次测量。
    editor.view.requestMeasure();
    // 全量重建之后活跃标签可能落在滚动视口之外（键盘切换 / 新建标签都不会自带横向滚动），
    // 这里的对齐是「活跃标签必须完整可见」这条不变量的唯一落点。
    ensureActiveVisible();
  }

  /** 活跃标签完整可见于标签栏的滚动视口（M238）。溢出由 `.tabstrip` 的横向滚动承载，
   *  而**只有**用户手势或浏览器默认行为会滚动它：⌘1–9 / ⌃⇥ / ⌘W 后的落点 / 新建标签都会
   *  让活跃标签停在视口外——用户看到的是「切了，但看不出切到哪」（Alex 2026-09-26 现场，
   *  红箭头指向的正是被裁掉的那一条）。
   *
   *  判据用矩形而不是 `scrollWidth`：算的是真实可视区（padding 盒，`clientLeft` 之外的
   *  `clientWidth` 段），左内边距与当前滚动位置都自动落进去。只朝**需要的那一侧**补差
   *  （`nearest` 语义）——活跃标签已在视口内时一个像素都不动，否则每次重绘都会把用户
   *  手动滚出来的位置抹掉。 */
  function ensureActiveVisible(): void {
    const active = mount.querySelector<HTMLElement>(".tab.is-active");
    if (active === null || mount.clientWidth === 0) return;
    const box = mount.getBoundingClientRect();
    const viewLeft = box.left + mount.clientLeft;
    const viewRight = viewLeft + mount.clientWidth;
    const rect = active.getBoundingClientRect();
    if (rect.left < viewLeft) mount.scrollLeft -= viewLeft - rect.left;
    else if (rect.right > viewRight) mount.scrollLeft += rect.right - viewRight;
  }

  function activateTab(session: EditorSession, options?: DocumentSwitchOptions): void {
    // 先让所属 pane 成为活跃 pane（M329，bug 1）：同步点按活跃 pane 解析前台，少了这一步
    // 时「点非活跃 pane 的标签」不装载内容——本句是那条不变量的唯一落点，DOM 监听与对外
    // 方法（cycleTab / gotoCommands / saveThenClose）都走这里。
    // 创建链路（focus-created-document-nov23）里所属 pane 已被 `activateSessionInOwnerPane`
    // 先翻好，这一句因此是 no-op；仍把 options 透传，避免「将来某条路径先翻 pane 并触发默认
    // 同步」时静默抢焦。
    activatePane(options);
    if (session !== editor.activeSession()) {
      editor.activateSession(session);
      invalidateResolve(); // from 变了（多半是另一篇文档），按 from 键控的缓存整批失效
      showEditor();
    }
    // 已经是前台时也要重绘：调用方可能在本次调用前改过会话的可见属性（路径 / 未保存状态），
    // 标签栏必须跟着变。
    syncActiveDocument(options);
  }

  /** 关标签：有未保存修改的先给三个出口确认（文案 D92 / D93）。
   *
   * **无路径的空工作区占位会话不是标签**：⌘W 与逐标签关闭钮对它一律无操作。它不是一份
   * 可编辑文档（结构性只读、恒 clean），根本没有「关掉」这个语义——不加这条守卫时，冷启动
   * 的空工作区会被静默换成另一份空会话。spec 与 proposal 都写「零标签时 ⌘W 无操作」，
   * 这条守卫就是它的落点。
   *
   * M254：返回值在用户选定出口（或点掉浮条）之后才 resolve——批量关闭（closeEach）靠这个
   * 顺序逐个问、逐个关。⌘W 与 × 那条单标签路径照样 `void` 调用，用户可见行为不变。 */
  async function closeTab(session: EditorSession): Promise<void> {
    // 与 activateTab 同一条不变量（点 / 关都是该 pane 标签条的交互 ⇒ 该 pane 变活跃）：
    // 关闭钮的 DOM 监听也绑在本模块内部，覆写对外方法挡不住它。
    activatePane();
    const wasTab = session.path !== undefined;
    await resolveClose(session);
    // 单条关闭（⌘W / ×）关掉最后一个可见标签 = 该 pane 回到空工作区：正文不是焦点落点
    //（change make-no-tab-empty-workspace-nov28），交还给空工作区静态 region。批量关闭不在这里
    // 交还——它的收尾自己调一次 focusEditor（避免同一次动作动两遍焦点）。
    if (wasTab && visibleTabs().length === 0) focusEditor();
  }

  /** 关一个标签并等它**真的**关掉：干净的直接关，脏的弹 M149 的既有确认。
   *  返回值 = 「这个标签已经关掉了」，批量关闭据此决定继续还是停手。 */
  function resolveClose(session: EditorSession): Promise<boolean> {
    const path = session.path;
    if (path === undefined) return Promise.resolve(false);
    // 已经不在了（被前一个动作带走 / 别处关掉）：那不是失败，继续下一个。
    if (!editor.sessions().includes(session)) return Promise.resolve(true);
    // 图片会话（M629）：恒无未保存内容，直接关。判据**显式**写出来而不是靠 `dirty` 恒 false
    // 这一条隐含事实——任何把图片会话做成可 dirty 的改动都会打开「关标签前保存 → 把空文本
    // 写回图片」的链路（design §1.2 的红线），本行是那条链路的闸门。
    if (!isDocSession(session) || !session.dirty) {
      closeTabNow(session);
      return Promise.resolve(true);
    }
    return new Promise((resolve) => showCloseConfirm(session, path, resolve));
  }

  /** 关标签的确认（文案 D92 / D93）：M149 的既有 sticky 浮条与三个出口原样复用——批量关闭
   *  MUST NOT 自造第二套确认 UI。`done(closed)` 在用户选定出口**或点掉浮条**后恰好调用一次；
   *  点掉浮条按「没答复」处理（closed = false），批量关闭因此停手，后面的标签原样不动。
   *
   *  浮条本体的点击与动作钮的点击靠 main.ts 的 `toast` 里那条 `stopPropagation` 分开：动作钮
   *  已经给出答复，不该再走「点掉浮条」这一路——「保存并关闭」的保存是异步的，早一步的
   *  `done(false)` 会让批量关闭在保存落地之前就停手。 */
  function showCloseConfirm(
    session: EditorSession,
    path: string,
    done: (closed: boolean) => void,
  ): void {
    let answered = false;
    const settle = (closed: boolean): void => {
      if (answered) return;
      answered = true;
      done(closed);
    };
    toast(
      t("D92", { path }),
      [
        { label: t("D93.1"), run: () => void saveThenClose(session).then(() => settle(!session.dirty)) },
        {
          label: t("D93.2"),
          run: () => {
            // 放弃修改 = 内存内容不再要了：该路径的崩溃备份同步作废，否则下次启动会追问
            // 要不要恢复一份用户刚明确丢弃的内容（备份的生命周期与 dirty 对齐，M278）。
            forgetBackup(path);
            closeTabNow(session);
            settle(true);
          },
        },
        { label: t("D93.3"), run: () => settle(false) },
      ],
      true,
      () => settle(false),
    );
  }

  /** 保存链路以「前台文档」为落点，所以先把要关的这一个切到前台再存——顺序是有意的，
   *  不是随手切的。保存未闭环（冲突 / 写失败 / 无落盘基准）时不关：用户还没处置完。 */
  async function saveThenClose(session: EditorSession): Promise<void> {
    activateTab(session);
    await saveCurrent();
    if (session.dirty) return;
    closeTabNow(session);
  }

  function closeTabNow(session: EditorSession): void {
    // 关掉的若是被闪烁的会话：先清计时器与记账（与 editor 的清行高亮同口径——关闭后它的
    // state 不再被任何 view 显示，但计时器仍会到点，不清会留下一个指向已作废会话的回调）。
    if (session === flashed) clearFlash();
    const wasActive = session === editor.activeSession();
    editor.closeSession(session);
    if (wasActive) {
      invalidateResolve(); // 前台文档被关掉：它的 from 基准一并作废
      showEditor(); // 关掉最后一个标签会落在空工作区上，撤下「暂不支持预览」覆盖层
    }
    syncActiveDocument();
  }

  /** 菜单五项的落点。定位项只把路径交给树（不改前台、不开不关，见 tabMenuItems 的顺序说明）；
   *  vault 外只读标签的首项换成「切换到它所属的 vault 并定位」——同样不改前台、不开关标签，
   *  只把会话本体交给装配层（读取 canonical 映射、解析注册归属 + 复用切换门，成功后才定位）。
   *  四条关闭路径都经
   *  `resolveClose`：脏标签一律复用 M149 的 sticky 确认，不新造确认 UI。
   *  「关闭其他 / 右侧 / 全部」是**批量**——交 closeEach 顺序关，用户取消即停手（停手后剩下的
   *  标签还在，脏内容一个字节都不动；已经关掉的不回滚）。 */
  function runTabMenuAction(action: TabMenuAction, session: EditorSession): void {
    if (action === "reveal-in-tree") {
      // 标签一定有路径（visibleTabsOf 的口径），这条守卫只是把「没有路径的会话」这条路封死——
      // 定位的对象是磁盘上的一个文件，没有路径就没有可定位的东西。
      if (session.path !== undefined) revealInTree(session.path);
      return;
    }
    if (action === "switch-vault-and-reveal") {
      // 判据再核一次 `external`：这一项只对 vault 外只读标签成立；内部标签即使拿到这条动作
      // （菜单不会生成）也 MUST NOT 触发一次整窗 vault 切换。
      if (session.path !== undefined && session.external === true) {
        switchToVaultAndReveal(session);
      }
      return;
    }
    if (action === "toggle-pin") {
      // 右键不改前台、不激活 pane：只改 pin 状态并重绘（syncActiveDocument 一并触发会话落盘）。
      if (togglePin(session)) syncActiveDocument();
      return;
    }
    if (action === "close") {
      void closeTab(session);
      return;
    }
    const sessions = editor.sessions();
    if (action === "close-all") {
      // 与 closeTab 同一条不变量（M329）：菜单动作是这条标签条的交互 ⇒ 该 pane 变活跃。
      // 批量路径里没有 closeTab 那个漏斗（它们直接调 resolveClose），少了这一步时非活跃 pane
      // 的批量关闭会让随后的 syncActiveDocument 解到另一个 pane 的前台。
      activatePane();
      void closeEach(closeAllTargets(sessions), resolveClose).then(() => {
        // 批量结束（全关完或中途停手）都要归还一次焦点：确认浮条的动作钮在答复那一刻就随
        // 浮条从 DOM 移除，浏览器会把焦点送回 body（review r1 P2-1 的实测形态）。`focusEditor`
        // 是装配层的 pane 入口，落点按该 pane 有没有带路径标签解析，都在本 pane 内——另一个
        // pane MUST NOT 接管焦点：
        //   - 还有带路径标签的文档会话 → 编辑器正文（M280 口径不改变阅读位置；保存冲突 /
        //     写失败的提示是非模态浮条，既有合同就是「不夺焦」）；
        //   - 全关完（空工作区）→ 静态 region（正文不是焦点落点）；
        //   - 图片会话（编辑器是哨兵只读面）→ 那一条标签的按钮。
        const active = editor.activeSession();
        if (isDocSession(active)) focusEditor();
        else focusTab(active);
      });
      return;
    }
    const targets =
      action === "close-others"
        ? closeOtherTargets(sessions, session)
        : closeRightTargets(sessions, session);
    void closeEach(targets, resolveClose);
  }

  /** 菜单关闭后把焦点还给触发它的那个标签。**按路径现查**而不是存元素引用：renderTabs 是
   *  全量重建（replaceChildren），菜单动作里关掉任何标签都会让打开时抓住的元素脱离文档，
   *  存下来的引用 focus() 落在一个不在场的节点上（等于没还）。
   *  那个标签已经不在了（被这次动作关掉）就落到当前激活的标签上——焦点不该掉回 body。 */
  function focusTab(session: EditorSession): void {
    const mine = session.path === undefined ? null : tabOpenElement(session.path);
    (mine ?? mount.querySelector<HTMLElement>(".tab.is-active .tab-open"))?.focus();
  }

  /** 某个路径的标签本体按钮（焦点归还的锚点）。按 `data-path` 逐条比对而不是拼选择器：
   *  路径里可能出现引号等需要转义 / 值得避免的字符。 */
  function tabOpenElement(path: string): HTMLElement | null {
    for (const tab of mount.querySelectorAll<HTMLElement>(".tab")) {
      if (tab.dataset.path === path) return tab.querySelector<HTMLElement>(".tab-open");
    }
    return null;
  }

  /** 按意图挑落点会话（只决定「落到哪个标签」，内容装载在 openFile 里做）：
   *  - "current"：前台会话就地换文档（跟随链接 / 另存为新文件 / 恢复崩溃备份 / 文件树普通点击）；
   *  - "new"：新开一个标签（文件树 ⌘-点击、新建文件后的自动打开、快速打开、会话恢复）。
   *
   *  文件树的手势 → 意图判定只在 `src/tree.ts` 的 `treeOpenIntent` 一处（change
   *  improve-file-open-harness-affordance-nov26），本函数只按意图挑会话。
   *
   *  空态里那个**没有文件**的占位会话不是一个标签（冷启动 / 关掉最后一个标签后的空工作区），
   *  它就是「还没有打开任何文件」这个状态本身，因此就地复用它——否则每次单击都会在会话
   *  列表里留下一份看不见的空会话。占位会话结构性只读、恒 clean（change
   *  make-no-tab-empty-workspace-nov28），没有需要保护的草稿，复用无条件成立。 */
  function targetSessionFor(
    intent: "new" | "current",
    options: { replacePinned?: boolean } = {},
  ): EditorSession {
    if (intent === "current") {
      const active = editor.activeSession();
      // pin 标签不被普通打开动作（单击文件树 / 点击文档内链接）就地替换：退回新开一个标签。
      // 「另存为新文件 / 恢复崩溃备份」是显式动作，经 replacePinned 仍就地替换并保留 pin。
      if (isPinned(active) && options.replacePinned !== true) {
        return editor.sessions().find((session) => session.path === undefined) ?? editor.createSession();
      }
      // 图片会话不能改判成文本会话（`reloadSession` 对非 doc 会话是空操作）：就地替换
      // 只会留下一个图片前台 + 空正文的假象。当前标签是图片会话时退回「新开一个」——
      // 与 `openImage` 恒新开（文本不能改判成图片）是同一条边界的另一侧。
      if (isDocSession(active)) return active;
    }
    const reusable = editor.sessions().find((session) => session.path === undefined);
    return reusable ?? editor.createSession();
  }

  /** 可见标签（有文件路径的会话），按打开顺序。标签栏、⌘1–9、⌃⇥ 共用这一份口径——
   *  未命名文档不是标签（空态就是它），所以一律经这里过滤。 */
  function visibleTabs(): EditorSession[] {
    return visibleTabsOf(editor.sessions());
  }

  /** 序号落点（⌘1–9 / 循环切换的唯一解析点）：越界返回 undefined，调用方无操作。
   *  **不做**「越界就跳到最后一个」这类隐式兜底——⌘7 在只有 3 个标签时不该有动作。 */
  function sessionAt(index: number): EditorSession | undefined {
    return visibleTabs()[index];
  }

  function activateTabByIndex(index: number): void {
    const session = sessionAt(index);
    if (session !== undefined) activateTab(session);
  }

  /** 循环切换（⌃⇥ / ⌃⇧⇥）：首尾回卷。0 或 1 个标签时什么都不做——「下一个」不存在，
   *  回卷到自己只会产生一次无意义的标签栏重绘。 */
  function cycleTab(delta: number): void {
    const tabs = visibleTabs();
    if (tabs.length < 2) return;
    const current = tabs.indexOf(editor.activeSession());
    activateTab(tabs[(current + delta + tabs.length) % tabs.length]);
  }

  /** ⌘1–9 的九条命令实现。用 TAB_GOTO_IDS 生成而不是手写九遍：序号与命令 id 出自同一次
   *  遍历，不可能错位（手抄一处错的表现是「某个 ⌘N 静默不动」，最难发现的一类 bug）。 */
  function gotoCommands(): Record<(typeof TAB_GOTO_IDS)[number], CommandRunner> {
    const table = {} as Record<(typeof TAB_GOTO_IDS)[number], CommandRunner>;
    TAB_GOTO_IDS.forEach((id, index) => {
      table[id] = () => activateTabByIndex(index);
    });
    return table;
  }

  // 语言切换后重画标签栏：逐标签的读屏名 / 悬停提示（含「（未保存）」与「关闭 {名字}」）
  // 都是挂载时写死的长驻文本（design §5.2 的不变量）。renderTabs 是全量重建，天然可重跑。
  onRelabel(renderTabs);

  return {
    renderTabs,
    activateTab,
    closeTab,
    targetSessionFor,
    togglePin(session) {
      if (togglePin(session)) syncActiveDocument();
    },
    cycleTab,
    gotoCommands,
    flash,
    dispose() {
      disposed = true;
      unsubscribeCommandInput();
      mount.classList.remove("is-cmd-held");
      clearFlash();
      tabEls.clear();
    },
  };
}

// ---------------------------------------------------------------------------
// 标签右键菜单浮层（M254，change tab-strip-context-menu）
//
// 形态与口径与文件树菜单（src/tree-menu.ts 的 TreeContextMenu）同源：`role=menu` / 项级
// `role=menuitem`、↑↓ 与 ⌃N⌃P 等价导航、Enter 触发、Esc 或外部点击关闭、打开即持焦点、
// 关闭把焦点归还触发它的那一条。就地消费按键、**不进** keys.ts 的统一表——那张表的不变量是
// 「一个 token 一条绑定」，而 ↑↓ / ⌃N⌃P / Enter / Esc 已分别归 editor.cursor-* 与
// editor.widget-escape；浮层持焦点时 editor 作用域因「事件目标不在 contentDOM 内」不命中，
// 就地消费 + preventDefault 让 window 上的分发器让路（与树菜单 / 大纲浮层 / vault 浮层同一套口径）。
//
// **为什么没有把两处菜单的机制抽成共用底层**（tower 提醒②问过，裁决记在这里）：
//   1. 文件范围：本 mission 的改动面不含 src/tree-menu.ts，抽底层要改它的导出面与类内部，
//      属另一次改动（跨 mission 的重构不该夹在一个功能 change 里）；
//   2. 差异不在细节而在**项集来源**：树菜单的项集随条目类型分流（文件 / 目录两套，含分隔线
//      与破坏性项档），标签菜单是五条固定项（M300 起此前为四条、更早三条；关闭全部项由
//      change close-all-tabs-nov21 追加）；菜单渲染、动作派发与作用
//      元素标记都挂在这个差异上，
//      能共用的只有「容器 + 定位 + 键盘游标 + 外点关闭」这一层（约 60 行），抽出来的收益小于
//      两处同时改动带来的回归面（树菜单有它自己的单测与两条元素基线）；
//   3. **皮肤是共用的**：外观只有一份声明（`src/style.css` 里 `.ft-menu` / `.tab-menu` 的
//      选择器对），两处菜单长得一样、改一处同时影响两处，这才是「同一语义不要两处真源」在
//      外观层的要求。机制层的两份实现各自被自己的测试覆盖（tests/unit/tree-menu.test.ts /
//      tests/unit/tab-menu.test.ts）。
// ---------------------------------------------------------------------------

export interface TabContextMenuDeps {
  /** 浮层挂点（app-shell 根）：标签栏容器 overflow-x: auto，挂进去会被裁掉。 */
  mount: HTMLElement;
  onSelect(action: TabMenuAction, session: EditorSession): void;
  /** 关闭后焦点归还：装配侧按会话现查那一条标签（DOM 是全量重建的，存元素引用会失效）。 */
  restoreFocus(session: EditorSession): void;
}

export interface TabContextMenuHandle {
  open(session: EditorSession, at: { x: number; y: number }): void;
  close(restoreFocus?: boolean): void;
  isOpen(): boolean;
  /** 菜单元素（断言口；内容随每次打开重建）。 */
  element(): HTMLElement;
}

const TAB_ITEM_ID_PREFIX = "tab-menu-item-";

class TabContextMenu implements TabContextMenuHandle {
  private readonly deps: TabContextMenuDeps;
  private readonly menu: HTMLDivElement;
  private items: HTMLButtonElement[] = [];
  private actions: TabMenuAction[] = [];
  private disabled: boolean[] = [];
  private activeIndex = -1;
  private target: EditorSession | undefined;
  private open_ = false;

  constructor(deps: TabContextMenuDeps) {
    this.deps = deps;
    const menu = document.createElement("div");
    // 语义类 `.tab-menu`（皮肤由 style.css 的 `.ft-menu, .tab-menu` 选择器对给出——同一套声明
    // 两个名字，因此这里 MUST NOT 再带 `ft-menu`：带上它会让两份菜单同时命中 `.ft-menu`
    // 这个选择器，任何按类名找菜单的断言（tree-menu.spec.ts 的 openMenu）都会变成 strict
    // mode violation——实测过，12 条树菜单用例一起红）。
    menu.className = "tab-menu";
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", TAB_MENU_LABEL());
    menu.tabIndex = -1;
    // 导航键（↑↓ ≡ ⌃N/⌃P、Enter）、Esc ≡ ⌃G、组合期让路都在共用 helper 里（change
    // propose-popup-nav-contract-dec11，`src/popup-nav.ts`）：菜单里 MUST NOT 有第二套下标逻辑。
    // 菜单没有输入框，组合期准入同样生效（不以「菜单里不会有组合」为由省略）。Tab 不接管（原生焦点
    // 遍历），焦点移出菜单即被动关闭且不抢焦点。
    bindPopupNav(menu, {
      count: () => this.items.length,
      cursor: () => this.activeIndex,
      setCursor: (index) => this.setActive(index),
      accept: (index) => this.activate(index),
      // 禁用项（vault 外只读标签的 Pin Tab）：游标跳过，指针也不接管。
      enabled: (index) => this.disabled[index] !== true,
      // 指针真实移动接管游标（change popup-nav-pointer-cursor-dec16）。
      pointerTarget: (target) => pointerRowIndex(target, this.items, ".ft-menu-item"),
    });
    bindFocusLeave(menu, () => this.close(false));
    // 菜单里的项不夺焦点（与树菜单同一手法）：mousedown 一旦夺焦，随后的 click 落在已
    // hidden 的菜单上，那一项就永远不会执行——点击路径必须活到 click。
    menu.addEventListener("mousedown", (event) => event.preventDefault());
    document.addEventListener("mousedown", (event) => {
      if (!this.open_) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menu.contains(target)) return;
      this.close(false);
    });
    deps.mount.append(menu);
    this.menu = menu;
  }

  open(session: EditorSession, at: { x: number; y: number }): void {
    this.target = session;
    // 菜单壳的读屏名在**构造期**写在 DOM 上（挂载早于配置到位），每次打开重写一遍——
    // 打开是它唯一可见的时刻（M282 的 design §5.2 不变量）。
    this.menu.setAttribute("aria-label", TAB_MENU_LABEL());
    this.render();
    this.open_ = true;
    this.menu.hidden = false;
    // 层栈登记与开合同源（change fix-escape-overlay-close-oct24）：注销在 close()。
    registerEscapeLayer("tab-menu", () => this.close());
    // 先落到原点再量尺寸：菜单在别处量到的 offsetWidth / offsetHeight 取决于上一次打开的内容。
    this.menu.style.left = "0px";
    this.menu.style.top = "0px";
    this.place(at.x, at.y);
    this.setActive(0);
    // 焦点落到容器（不是项）：键盘游标经 aria-activedescendant 表达，与树菜单同形。
    this.menu.focus();
  }

  close(restoreFocus = true): void {
    if (!this.open_) return;
    this.open_ = false;
    this.menu.hidden = true;
    unregisterEscapeLayer("tab-menu");
    this.menu.replaceChildren();
    this.items = [];
    this.actions = [];
    this.activeIndex = -1;
    const target = this.target;
    this.target = undefined;
    if (!restoreFocus || target === undefined) return;
    this.deps.restoreFocus(target);
  }

  isOpen(): boolean {
    return this.open_;
  }

  element(): HTMLElement {
    return this.menu;
  }

  private render(): void {
    this.items = [];
    this.actions = [];
    this.disabled = [];
    const children: HTMLElement[] = [];
    const target = this.target;
    // `open()` 先写 target 再 render；这里的守卫只防「将来有别的调用点提前 render」。
    if (target === undefined) return;
    tabMenuItems(target).forEach((item, index) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "ft-menu-item";
      el.setAttribute("role", "menuitem");
      el.id = `${TAB_ITEM_ID_PREFIX}${index}`;
      el.tabIndex = -1;
      el.textContent = item.label;
      if (item.disabled === true) {
        el.disabled = true;
        el.setAttribute("aria-disabled", "true");
        el.classList.add("is-disabled");
      }
      el.addEventListener("click", () => this.activate(index));
      this.items.push(el);
      this.actions.push(item.action);
      this.disabled.push(item.disabled === true);
      children.push(el);
    });
    this.menu.replaceChildren(...children);
  }

  /**
   * 把菜单放到指针位置（`clientX/clientY`，视口坐标），并按挂点边界翻转：右端不越出挂点，
   * 下方空间不够就整块翻到指针上方（算式与树菜单逐字相同——两处的锚点都是指针）。
   */
  private place(x: number, y: number): void {
    const host = this.deps.mount.getBoundingClientRect();
    const width = this.menu.offsetWidth;
    const height = this.menu.offsetHeight;
    const localX = x - host.left;
    const localY = y - host.top;
    const maxLeft = Math.max(0, host.width - width - 8);
    const left = Math.min(Math.max(localX, 0), maxLeft);
    const top = localY + height <= host.height ? Math.max(localY, 0) : Math.max(0, localY - height);
    this.menu.style.left = `${left}px`;
    this.menu.style.top = `${top}px`;
  }

  private setActive(index: number): void {
    const previous = this.items[this.activeIndex];
    if (previous) previous.classList.remove("is-active");
    this.activeIndex = index;
    const item = this.items[index];
    if (!item) {
      this.menu.removeAttribute("aria-activedescendant");
      return;
    }
    item.classList.add("is-active");
    this.menu.setAttribute("aria-activedescendant", item.id);
    item.scrollIntoView({ block: "nearest" });
  }

  private activate(index: number): void {
    const action = this.actions[index];
    const target = this.target;
    if (action === undefined || target === undefined) return;
    if (this.disabled[index] === true) return; // 禁用项不可执行（菜单保持打开）
    // 先收起再发请求：动作会弹确认浮条 / 重绘标签栏，菜单必须已经不在场。close 会把 target
    // 清掉，所以先把请求值取出来。
    //
    // **焦点归还放在动作之后**（与树菜单的顺序相反，理由是实测的）：标签的关闭会重绘整条
    // 标签栏（renderTabs 是全量 replaceChildren），动作之前归还的焦点会跟着被换掉的那个元素
    // 一起消失——实测「关闭一个标签后焦点落在 body 上」。装配侧的归还实现本来就是「按路径
    // 现查，查不到就落到当前激活标签」，所以放在动作之后才有意义。
    this.close(false);
    this.deps.onSelect(action, target);
    this.deps.restoreFocus(target);
  }
}

export function createTabContextMenu(deps: TabContextMenuDeps): TabContextMenuHandle {
  return new TabContextMenu(deps);
}
