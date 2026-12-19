// 多 vault 切换器（M163，change multi-vault-workspaces 的 3.x / 4.x）：树头部入口（形态 A）
// 打开的列表浮层、切换流程的门与闸、按 vault 的标签会话落盘与装载后恢复。
//
// 模块边界（谁在哪）：
//   - 入口 DOM 与空态在 src/tree.ts（树头部是它的领地）；浮层与定位在这里，与 .lumir-toc
//     同一手法：绝对定位、不占常驻行高、关闭即消失。挂点取 app-shell 根——左栏的两个容器
//     （.pane-filetree / .tree-pane）都是 overflow:auto，浮层挂进去会被裁掉，而口径 12 明确
//     允许它溢出左栏（320px 宽 vs 244px 栏宽）。挂点矩形同时是定位的**夹取范围**：入口本身在
//     左栏的滚动容器里，被滚出视口时浮层必须照样完整可见（M252 修的那条，见 place）。
//   - 打开链路（vault_open_path / vault_open + 整窗复位）在装配层 main.ts：它是唯一知道
//     「当前 vault 是什么、树与编辑器怎么复位」的地方。本模块只**发请求**（requestSwitch /
//     requestAdd / requestRelocate）并把列表行交过去，不自己调后端命令。
//   - 列表**每次打开重新拉取**（MUST NOT 维护常驻镜像——注册表是唯一真源）；排序由后端给出
//     （最近打开倒序 + 不可用项沉底），前端不重排（同一语义不做两处真源）。
//   - 会话（有序 vault 相对路径 + 激活项）与切换流程的三动作都在本模块，且都做成**无 DOM**
//     的纯逻辑（`createVaultSessionStore` / `createVaultSwitchGate` + 几个纯函数），DOM 只留在
//     浮层那一层。这样「预览不入盘 / 越界丢弃 / 激活项退化 / 跳过计数 / 三动作状态机 / 切换
//     进行中忽略新请求」这些判定能直接单测（tests/unit/vault-switcher.test.ts），不必靠浏览器
//     场景间接兜底（M153 的教训：判定落不到可复现的断言上就等于没有）。
//
// 浮层内的 ↑↓ / ⌃N⌃P / Enter / Esc / Delete / Backspace 就地消费、**不进** keys.ts 的统一表：
// 表的不变量是「一个 token 一条绑定」，而 ↑↓ 与 ⌃N⌃P 已归 editor.cursor-*、Esc 已归
// editor.widget-escape（带 when 条件）。浮层打开期间持有焦点，editor 作用域因「事件目标不在
// contentDOM 内」不命中；就地消费后 preventDefault，window 上的分发器对已消费事件让路——与
// M148 大纲浮层、M133 键位面板、M139 搜索 panel 同一套口径（D86）。Delete / Backspace 另受
// 「焦点在筛选输入框 + 查询为空」两道门约束（见 removeFromKeyboard），否则它们仍是输入框的编辑键。
//
// 输入筛选（change list-filter，M199）：浮层第一行是真输入框（`role=combobox`），焦点打开即落到
// 它上面，打字即筛。匹配语义与交互口径**引用** toc-outline 的两条 ADDED requirement（
// `openspec/changes/list-filter/specs/vault-workspace/spec.md`），实现上共用 src/list-filter.ts
// 那一份匹配与状态——本模块只写 vault 侧的作用面：匹配**显示名**、失效行同样参与筛选、分隔线与
// 「新增 vault…」不被筛掉、`rowEntries` 保持**完整列表**（「重新定位…」的占用判定要用它，收窄成
// 结果集会让被筛掉的 vault 不再参与判定）。

import type { FsEntry } from "./bindings/FsEntry";
import type { VaultListEntry } from "./bindings/VaultListEntry";
import type { VaultSession } from "./bindings/VaultSession";
import type { EditorSession, ScrollSnapshot } from "./editor";
import { bindImeLifecycle, imeEnterAdmission } from "./ime-keys";
import { bindPopupNav, pointerRowIndex, type PopupNavSpec } from "./popup-nav";
import {
  escapeRouter,
  isCloseKey,
  registerEscapeLayer,
  unregisterEscapeLayer,
} from "./escape-router";
import { FILTER_LABEL, FILTER_PLACEHOLDER, NO_MATCH_TEXT, createListFilter } from "./list-filter";
import { errorText, formatRelative, onRelabel, t, tPlural } from "./copy";
import { activityKind, activityStatusKey } from "./harness-activity";
import type { ActivityState } from "./harness-activity";
// 诊断读数出口（见本文件 diagnostics）：前端唯一的日志通道，落盘在 Rust 侧。
import { logEvent } from "./diagnostics";
import type { ListFilter } from "./list-filter";
// pane 数上限与比例缺省取自 pane 模块的单一来源（REVIEW.md 「同一语义两处真源」条）：本模块不另抄一份。
import { DEFAULT_SPLIT_RATIO, MAX_PANES } from "./pane-layout";
import { pinnedPaths } from "./tab-order";
import type { ToastAction, VaultSwitchBlock } from "./save-controller";

/** 会话落盘的防抖窗口（ms）：标签集合 / 顺序 / 激活项变化后合并到这一档。
 *  比崩溃备份窗口（2s，`RECOVERY_DEBOUNCE_MS`）短：会话只有几百字节，且它是「下次打开恢复什么」的唯一凭据，
 *  丢一次就是一段可感知的体验落差。切换前与退出前另有 flush（MUST NOT 只依赖它）。 */
export const SESSION_WRITE_DEBOUNCE_MS = 1000;

// ---------------------------------------------------------------------------
// 文案（单一来源 文案-Copy.md：浮层与恢复侧 D97–D104、D108 与切换拦截 D109–D110 在本文件，
//  入口 D96 在 src/tree.ts，空工作区的两个动作与重定位的两条拒绝 D105–D106 在装配层 main.ts）
// ---------------------------------------------------------------------------

/** D97 浮层读屏名。 */
const POPOVER_LABEL = (): string => t("D97");
/** D98 当前项的唯一标记。 */
const CURRENT_FLAG = (): string => t("D98");
/** D99 行摘要：当前项说「现在打开」，没有历史的行单独给 D101 的串。 */
const SUMMARY_CURRENT = (): string => t("D99.2");
/** D101 没有标签历史的摘要。 */
const NO_TABS_TEXT = (): string => t("D101");
/** D102 失效行的成因。 */
const MISSING_TEXT = (): string => t("D102");
/** D103 失效行的动作。 */
const RELOCATE_TEXT = (): string => t("D103");
/** D104 浮层底部新增入口（形态 A 下浮层内唯一的新增入口）。 */
const ADD_TEXT = (): string => t("D104.1");
const ADD_TITLE = (): string => t("D104.2");
/** 常驻键位提示行（统一导航合同「键位提示」条）。 */
const KEYS_TEXT = (): string => t("D1199");
/** D557 行尾移除钮的读屏名（点名这一行的显示名）。 */
const REMOVE_LABEL = (name: string): string => t("D557", { name });
/** D558 行内确认句：点名显示名，并写明盘上的东西不受影响（用户最担心的那一件事）。 */
const REMOVE_CONFIRM = (name: string): string => t("D558", { name });
/** D559 确认态里的破坏侧按钮。 */
const REMOVE_CONFIRM_YES = (): string => t("D559");
/** D136 确认态里的取消钮（与 M406 会话删除同一选择：破坏性动作的默认落点必须是安全项）。 */
const CANCEL_TEXT = (): string => t("D136");
/** D560 移除成功后的提示（装配层发，撤销动作见 D561）——点名被移除的那一行。 */
export function vaultRemovedText(name: string): string {
  return t("D560", { name });
}
/** D108 恢复时跳过缺失文件的计数提示（一次一条，MUST NOT 逐个报错）。 */
export function skippedText(count: number): string {
  return tPlural("D108", count, { n: count });
}

/** D99 行摘要的模板（入参是后端给的 `tab_count` 与 `last_opened_at`）。 */
export function summaryText(
  tabCount: number,
  lastOpenedAt: number | null,
  now: number,
  current: boolean,
): string {
  if (tabCount === 0) return NO_TABS_TEXT();
  if (current) return tPlural("D99.1", tabCount, { n: tabCount, when: SUMMARY_CURRENT() });
  const when = relativeTime(lastOpenedAt, now);
  // 没有打开记录的老注册项（M163 之前登记的）：只给数字，不编一个时间出来。
  return when === "" ? tPlural("D99.3", tabCount, { n: tabCount }) : tPlural("D99.1", tabCount, { n: tabCount, when });
}

/** 浮层条目 id 前缀（aria-activedescendant 用；同页唯一即可）。 */
const ITEM_ID_PREFIX = "lumir-vault-opt-";
/** 列表的 id（输入框的 `aria-controls` 指认它）。 */
const LIST_ID = "lumir-vault-list";
/** 本浮层在 `escapeRouter` 里的层 id：确认态的 Esc 只在它是栈顶时撤确认（见 `onKeydown`）。 */
const ESCAPE_LAYER_ID = "vault-switcher";

// ---------------------------------------------------------------------------
// 纯函数：会话快照 / 恢复计划 / 摘要里的时间与路径
// ---------------------------------------------------------------------------

/** 一个 pane 的入盘内容：有序 vault 相对路径 + 激活项（= 后端 `PaneSession` 的形状）。 */
export interface StoredPane {
  tabs: string[];
  /** pin 顺序（change add-pinned-tabs-dec19）：`tabs` 的有序子集；缺省 = 全部未 pin。 */
  pinned: string[];
  active: string | null;
}

/** 入盘内容的形状：各 **doc** pane 的会话（按横向顺序）+ 分隔条比例 + harness pane 在场位。
 *  pane 数即存储的文档布局：1 = 单 pane 常态，2 = 文档分栏（schema 上限见 pane 模块的
 *  `MAX_PANES`）。harness pane 不入 panes 数组（它恒零标签）——在场与否由 harnessPane 表达
 *  （change move-harness-to-pane-chat-frame，ADR 0008 Decision 6）。 */
export interface SessionSnapshot {
  panes: StoredPane[];
  ratio: number;
  harnessPane: boolean;
}

/** 一个 pane 的快照输入：装配层活读该 pane 的会话表与前台路径。 */
export interface PaneSnapshotInput {
  sessions: readonly EditorSession[];
  activePath: string | undefined;
}

/** 构造单个 pane 的入盘内容（**唯一**构造点的一部分）。三条口径都在这里：
 *   - 全部**有路径**的 vault 内标签都入盘，按打开顺序（M254 之前这里还过滤掉「预览（临时）
 *     标签」——预览机制随 change preview-tab-removal 退场后，标签只有一种形态，没有
 *     「随时会被顶掉的槽位」这回事）；
 *   - **唯一例外是 vault 外只读标签**（change quick-open-file-oct23 的 D2：`session.external`）：
 *     它没有 vault 相对路径、不参与保存与恢复，MUST NOT 入盘、MUST NOT 出现在列表行的标签数里。
 *     判据只在这里出现一次（`vault-workspace` 的两条 MODIFIED 认领的是同一个例外）；
 *   - 激活项不在入盘集合里时落为 null（例如前台是没有路径的空文档、或前台是外部只读标签）
 *     ——恢复侧据此退化到第一个可打开的标签，不在盘上留一个指向不存在条目的值。 */
export function paneSnapshot(input: PaneSnapshotInput): StoredPane {
  const tabs = input.sessions
    .filter((session) => session.path !== undefined && session.external !== true)
    .map((session) => session.path as string);
  const active =
    input.activePath !== undefined && tabs.includes(input.activePath) ? input.activePath : null;
  // pin 顺序入盘（写侧恒写 pinned，可为空）：vault 外只读标签不能 pin，pinnedPaths 已排除。
  return { tabs, pinned: pinnedPaths(input.sessions), active };
}

/** 构造整份入盘内容（各 doc pane + 分隔比例 + harness 在场位）。 */
export function sessionSnapshot(
  panes: readonly PaneSnapshotInput[],
  ratio: number,
  harnessPane: boolean,
): SessionSnapshot {
  return { panes: panes.map(paneSnapshot), ratio, harnessPane };
}

/** 两份入盘内容是否逐项一致（决定要不要写盘：内容没变就不排期）。pane 逐项、顺序也参与比较，
 *  比例与 harnessPane 是其中的项（分隔条松手改的就是比例，开合 harness 改的就是 harnessPane）。 */
export function sameSnapshot(a: SessionSnapshot, b: SessionSnapshot): boolean {
  if (a.ratio !== b.ratio || a.harnessPane !== b.harnessPane || a.panes.length !== b.panes.length) {
    return false;
  }
  return a.panes.every((pane, index) => {
    const other = b.panes[index];
    if (other === undefined) return false;
    if (pane.active !== other.active || pane.tabs.length !== other.tabs.length) return false;
    const pinned = pane.pinned;
    const otherPinned = other.pinned;
    if (pinned.length !== otherPinned.length || !pinned.every((path, i) => path === otherPinned[i])) {
      return false;
    }
    return pane.tabs.every((path, i) => path === other.tabs[i]);
  });
}

/** 恢复计划：按存储顺序给出「可以打开的条目」、被跳过的条目数、要激活的条目。 */
export interface RestorePlan {
  open: string[];
  skipped: number;
  active: string | null;
}

/** `available` 是**本次枚举出来的 vault 条目集合**（文件树的那一份），`present` 是
 *  「不在枚举集里、但经批量存在探测确认仍在 vault 内」的补集（可缺省 = 空集）。
 *
 *  为什么需要第二个集合（change vault-open-ignore-set 的 spec「装载后恢复标签列表」）：
 *  被 vault 自己的 VCS 忽略声明挡住、因而未进枚举结果的条目**同样是 vault 内文件**——
 *  它们在文件树里可见、可打开，只是不进索引。只看 `available` 会把用户从 `.local` 打开的
 *  教程判成「已删除」并跳过，下次启动标签就没了。
 *
 *  所有过滤仍归结为「在不在这个并集里」：
 *   - 已删除 / 已移出 vault 的条目 → 两边都不在 → 跳过；
 *   - 绝对路径、含 `..`、越出 vault 的条目（会话文件在配置目录里，可被手工改写）→ 探测也
 *     不会把它们报成存在（探测与读取路径共用同源的 vault 内校验）→ 跳过，MUST NOT 被打开
 *     （ADR 0003 的边界不因会话文件放宽）。
 *  前端**不**另写一份「合法 vault 相对路径」的判定：那是后端 `vault_session::sanitize` 的
 *  语义（REVIEW.md 「同一语义两处真源」条），集合归属已经完整覆盖它。
 *
 *  激活项不可用（不在恢复出来的集合里）时退化为第一个可打开的条目；一个都打不开时为 null
 *  （调用方呈现空 vault 首入态）。**按 pane 算**：调用方对存储的每个 pane 各算一份。 */
export function restorePlan(
  pane: StoredPane | null,
  available: ReadonlySet<string>,
  present: ReadonlySet<string> = new Set(),
): RestorePlan {
  const stored = pane?.tabs ?? [];
  const open = stored.filter((path) => available.has(path) || present.has(path));
  const storedActive = pane?.active ?? null;
  const usable = storedActive !== null && open.includes(storedActive);
  return {
    open,
    skipped: stored.length - open.length,
    active: usable ? storedActive : open[0] ?? null,
  };
}

/** 上次打开时间 → 摘要里的相对时间（D100）：比绝对时间好读，也比一直往下数好读——
 *  一小时以上按小时、一天以上按天、两天以上说「昨天」、一周以上给绝对日期。
 *  时钟回拨（记录时间在将来）落进「刚刚」，不产出负数。 */
export function relativeTime(at: number | null, now: number): string {
  if (at === null) return "";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t("D100.1");
  if (minutes < 60) return formatRelative(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatRelative(-hours, "hour");
  if (hours < 48) return formatRelative(-1, "day");
  const days = Math.floor(hours / 24);
  if (days < 7) return formatRelative(-days, "day");
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 路径尾部三段（口径 5）：行宽只够三段，靠它区分同名的两个目录。 */
export function shortPath(path: string, segments = 3): string {
  const parts = path.split("/").filter((part) => part !== "");
  if (parts.length <= segments) return path;
  return `…/${parts.slice(-segments).join("/")}`;
}

function stripTrailingSlash(value: string): string {
  return value.length > 1 ? value.replace(/\/+$/, "") : value;
}

/** 两个路径是否指同一处（重定位的占用判定）。只归一去尾斜杠——更强的比较要在文件系统上做
 *  （canonicalize），那是后端的语义（vault_registry.rs 的 find_by_path），前端不复制一份近似实现。
 *  已知边界：注册表存的是 canonicalize 后的路径，系统目录选择器给出的是原样路径，走 /tmp
 *  这类软链接的 vault 上两者可能不相等。 */
export function samePath(a: string, b: string): boolean {
  return stripTrailingSlash(a) === stripTrailingSlash(b);
}

/**
 * 绝对路径 → 某个 vault 根下的相对路径（`file-tree` 的 `revealPath` / 会话持久化都用这一套
 * 键）。**根边界按整段比**：`/vault` 不能把 `/vault-2026/a.md` 吃成大根下的文件。
 * 路径就是根本身（目录，不是文件）或根本不含这个前缀时返回 undefined。
 *
 * 这是「绝对路径 ↔ vault 相对路径」在前端的唯一一份前缀判定，外部只读标签的
 * 「切换到它所属的 vault 并定位」与 `vaultForPath` 共用它——两处各写一套前缀逻辑会
 * 在嵌套根 / 尾斜杠上给出不同答案（REVIEW.md「同一语义两处真源」条）。
 */
export function vaultRelativePath(path: string, root: string): string | undefined {
  const base = stripTrailingSlash(root);
  if (base === "/") {
    if (!path.startsWith("/")) return undefined;
    const rest = path.replace(/^\/+/, "");
    return rest === "" ? undefined : rest;
  }
  if (!path.startsWith(`${base}/`)) return undefined;
  return path.slice(base.length + 1);
}

/**
 * 一个绝对路径属于哪个**已注册** vault：按最长根匹配（嵌套注册时子 vault 胜过父 vault）。
 * 返回注册表行本身（调用方要拿它的 `path` 去切换 / 拿 `id` 记活动）。
 *
 * 只做纯字符串前缀，不 canonicalize：注册表存的是后端规范化后的路径，而外部只读标签的
 * 路径来自快速打开的原样输入；软链 / 大小写差异下的不相等是已知边界（与 `samePath` 同一
 * 口径，前端不复制一份后端语义）。
 */
export function vaultForPath(
  path: string,
  vaults: readonly VaultListEntry[],
): VaultListEntry | undefined {
  let best: VaultListEntry | undefined;
  let bestLength = -1;
  for (const vault of vaults) {
    if (vaultRelativePath(path, vault.path) === undefined) continue;
    const length = stripTrailingSlash(vault.path).length;
    if (length > bestLength) {
      best = vault;
      bestLength = length;
    }
  }
  return best;
}

/** 外部只读标签「切换并定位」的目标判定（纯函数，单测覆盖三条出口）。 */
export type VaultRevealPlan =
  | { kind: "reveal"; vault: VaultListEntry; relativePath: string }
  | { kind: "switch"; vault: VaultListEntry; relativePath: string }
  | { kind: "unregistered" };

/**
 * 外部文件路径 → 该做什么：已在当前 vault 里就只定位（不重载、不丢标签）；属于另一个
 * **已注册** vault 就切换后定位；不属于任何注册项时返回 `unregistered`——调用方据此给
 * 人话反馈并保留现场，MUST NOT 把它当成「新增 vault」的入口。
 */
export function vaultRevealPlan(
  path: string,
  vaults: readonly VaultListEntry[],
  currentRoot: string | undefined,
): VaultRevealPlan {
  const vault = vaultForPath(path, vaults);
  if (vault === undefined) return { kind: "unregistered" };
  const relativePath = vaultRelativePath(path, vault.path);
  if (relativePath === undefined) return { kind: "unregistered" };
  if (currentRoot !== undefined && samePath(currentRoot, vault.path)) {
    return { kind: "reveal", vault, relativePath };
  }
  return { kind: "switch", vault, relativePath };
}

// ---------------------------------------------------------------------------
// 切换流程的门与闸（4.1–4.3）：dirty 前置检查的三动作状态机 + 「一次只处理一个切换」
// ---------------------------------------------------------------------------

/** D109 切换 vault 的 dirty 拦截提示：点名**当前** vault 与它有未保存修改的标签数。
 *  未保存修改属于当前 vault、不属于切换目标（M158 r1 的修正）；哪些标签脏由标签栏逐标签的
 *  dirty 点承担（D90），因此这里不逐个列文件（那会变成第二处真源）。数量是「要不要放弃」
 *  这个决定的度量，判据又是全体标签，所以给数量而非文件名。 */
export function vaultGuardText(vaultName: string, dirtyCount: number): string {
  return tPlural("D109", dirtyCount, { vault: vaultName, n: dirtyCount });
}

export interface VaultSwitchGateDeps {
  /** dirty 前置判据（装配层注入 save-controller 的 vaultSwitchBlock）；null = 可以切换。 */
  block(): VaultSwitchBlock | null;
  /** 保存**全部**可保存的脏标签；返回是否已全部闭环（false 时 MUST NOT 继续切换）。 */
  saveAll(): Promise<boolean>;
  /** 「保存并切换」写盘段的指示窗口（M283 修的反馈缺口，对应 spec「保存并切换：SHALL 在开始
   *  保存全部脏标签**之前**就出现指示」）。
   *
   *  指示的起点必须在**出口被选定的那一刻**：写盘发生在 `proceed()` 之前，而装载指示原先起于
   *  `proceed()` 内的装载壳里——两者之间是一段零反馈（M265 survey §五-1：dirty 时用户已经选
   *  了「保存并切换」，界面却与「什么都没发生」不可区分）。
   *
   *  开关经 deps 注入（装配层传装载指示的句柄；不接指示的环境传 no-op），本模块仍是可脱离 DOM
   *  单测的纯状态机——它只调 begin/end，不认识 DOM。begin/end 在这里成对收口：写盘一结束就
   *  撤下，紧跟着的 `proceed()` 会在同一批微任务里接管（见 saveThenRun 的注释）。 */
  saveAllWindow: VaultLoadingIndicator;
  /** 当前 vault 的显示名（提示点名用）。 */
  currentName(): string;
  /** 拦下时的人话提示（sticky 三动作浮条；守卫提示的标识类由装配层补）。 */
  notify(text: string, actions: ToastAction[]): void;
  /** 「继续」这一步抛错时的一条人话提示。proceed 自己处置过的错误不该再抛到这里。 */
  fail(message: string): void;
}

export interface VaultSwitchGate {
  /** 请求一次切换。`proceed` = 「继续」这一步（打开目标并装载），成功与否由它自己的
   *  Promise 表达——在途窗口就是它。返回是否放行：false 表示被拦下（已给出三动作）或被
   *  忽略（已有一次切换在途）。 */
  request(proceed: () => Promise<void> | void): boolean;
}

/** 切换流程的门与闸：三条出口的各自动作、保存未闭环不继续、一次只处理一个切换。
 *  纯逻辑（无 DOM）：提示只经 `notify` 出去，因此可以脱离浏览器单测状态迁移。 */
export function createVaultSwitchGate(deps: VaultSwitchGateDeps): VaultSwitchGate {
  /** 切换在途（含「保存并切换」的保存阶段）：期间再来的请求直接忽略——两个 in-flight 切换
   *  会互相覆盖（先完成的装载上下文、后完成的又覆盖一次），还会与「落盘当前 vault 的会话」
   *  交错。忽略第二次请求是最省且可解释的口径。 */
  let inFlight = false;

  async function claim(): Promise<boolean> {
    if (inFlight) return false;
    inFlight = true;
    return true;
  }

  async function run(proceed: () => Promise<void> | void): Promise<void> {
    if (!(await claim())) return;
    try {
      await proceed();
    } catch (e) {
      deps.fail(errorText(e));
    } finally {
      inFlight = false;
    }
  }

  async function saveThenRun(proceed: () => Promise<void> | void): Promise<void> {
    if (!(await claim())) return;
    try {
      // 写盘段是用户选定这条出口之后在等的活：指示从**这里**起（M283），覆盖整个写盘过程。
      // begin/end 在这一小段里成对收口——写盘一结束就撤下，紧接着 `proceed()` 的装载壳
      // （`loadUserVault`）在同一批微任务里 `begin()` 接管，中间不让出浏览器渲染，因此
      // 指示不会闪一下再亮；写盘未闭环（冲突 / 写失败 / 无落盘基准）或写盘抛错时它就此
      // 撤下，与「不继续切换」同一条路（spec「保存未闭环时指示撤下」）。
      deps.saveAllWindow.begin();
      let saved: boolean;
      try {
        // 保存未闭环就不继续切换：保存链路已经给出提示与出口，这里再切等于替用户做了
        // 他没做的决定。
        saved = await deps.saveAll();
      } finally {
        deps.saveAllWindow.end();
      }
      if (!saved) return;
      await proceed();
    } catch (e) {
      deps.fail(errorText(e));
    } finally {
      inFlight = false;
    }
  }

  return {
    request(proceed) {
      if (inFlight) return false;
      const block = deps.block();
      if (block === null) {
        void run(proceed);
        return true;
      }
      const actions: ToastAction[] = [];
      // 不可保存的脏标签不给「保存并切换」：那是一条走不通的建议（无落盘基准的内容没有任何
      // 保存路径能写回磁盘），只留「放弃」与「取消」两条真出口。
      if (!block.hasUnsaveable) {
        actions.push({ label: t("D110.1"), run: () => void saveThenRun(proceed) });
      }
      actions.push(
        { label: t("D110.2"), run: () => void run(proceed) },
        { label: t("D110.3"), run: () => {} },
      );
      deps.notify(vaultGuardText(deps.currentName(), block.dirtyCount), actions);
      return false;
    },
  };
}

/** 守卫类粘性提示的呈现（M163 r1 P2-1）：**先撤下既有守卫浮条再挂新的**。
 *
 *  装配层的 toast 对 sticky 按文案去重并直接复用既有元素（M107 为「连按 ⌘Q 同一守卫」设计，
 *  那时动作没有载荷）。守卫浮条的动作带着「切到哪一个」：文案刻意只点名当前 vault 与脏标签
 *  数（M158 r1），于是「dirty 拦下点 B → 不处置 → 再点 C」两次文案逐字相同，去重命中后 C 的
 *  proceed 被丢弃，用户看到的仍是绑着 B 的三条动作——一次静默的错目标切换。撤下旧的再挂新的
 *  是最小修法：同一文案的第二次请求必须换一份带着新 proceed 的浮条。 */
export function createGuardPromptPresenter(deps: {
  clearPrevious(): void;
  toast(text: string, actions: ToastAction[], sticky: boolean): unknown;
}): (text: string, actions: ToastAction[]) => void {
  return (text, actions) => {
    deps.clearPrevious();
    deps.toast(text, actions, true);
  };
}

/** remap 门短路回执里本模块要用的字段（不把整个 VaultInfo 拖进来）。 */
export interface VaultRemapInfo {
  root: string;
  remap_candidates: ReadonlyArray<{ id: string; path: string }>;
}

export interface VaultRemapPromptDeps {
  /** dirty 前置门（装配层的 switchGate.request）。 */
  guard(proceed: () => Promise<void> | void): boolean;
  /** 粘性两出口浮条的出口（装配层的守卫提示呈现）。 */
  notify(text: string, actions: ToastAction[]): void;
  /** 路径的显示名（= 目录 basename；装配层注入，本模块不依赖文件树模块）。 */
  displayName(path: string): string;
  /** 按已知路径重开并装载（`vault_open_path` + 装载的封装）。 */
  openPath(path: string): Promise<void>;
  /** 把某个注册项 id 绑到新路径（`vault_remap` 的封装）。 */
  remap(id: string, path: string): Promise<void>;
  /** 打开失败 / 绑定失败的人话提示。 */
  fail(message: string): void;
}

export interface VaultRemapPrompt {
  /** 摆出两个出口（M121/M126 既有形态）：作为新 vault 打开 / 确认映射到此路径。 */
  present(info: VaultRemapInfo): void;
}

/** 「未注册目录 + 存在失效注册项」时摆出的两个出口（既有形态）。
 *
 *  M163 r1 P1-1：两个动作都**必须在动作时点过 dirty 门**。这张浮条是 sticky、可无限期存活，
 *  期间用户照常编辑会产生 dirty，而两个动作最终都会经 `editor.reset()` 把全部标签一起作废
 *  ——不过门就等于静默丢弃未保存修改（spec「vault 切换与整窗上下文替换」）。
 *
 *  门还必须摆在 `openPath`（后端提交）**之前**：`vault_open_path` 一旦返回，后端就已经切到
 *  新 vault 了，那时再拦只会留下「后端在新 vault、前端显示旧的」的半切换态（此后相对路径的
 *  保存会落到错误的 vault 上）——这是装配层「先拦后开」那条不变量的同款。
 *
 *  「确认映射到此路径」先做 `remap` 再 `reopen`：remap 是用户显式确认的注册表修正、不丢内容，
 *  门拦在它之后（拦的是重开）语义无害。 */
export function createVaultRemapPrompt(deps: VaultRemapPromptDeps): VaultRemapPrompt {
  function reopen(root: string): void {
    deps.guard(() => deps.openPath(root).catch((e) => deps.fail(errorText(e))));
  }

  return {
    present(info) {
      const top = info.remap_candidates[0];
      // 调用方只在有候选时摆浮条；空数组不摆（不产出没有出口的提示）。
      if (top === undefined) return;
      deps.notify(
        t("D243", { name: deps.displayName(info.root), candidate: top.path }),
        [
          { label: t("D244"), run: () => reopen(info.root) },
          {
            label: t("D245"),
            run: () => {
              void deps
                .remap(top.id, info.root)
                .then(() => reopen(info.root))
                .catch((e) => deps.fail(errorText(e)));
            },
          },
        ],
      );
    },
  };
}

// ---------------------------------------------------------------------------
// 会话存储（4.4 / 4.5）：防抖写、切换前与退出前 flush、装载后按会话恢复标签
// ---------------------------------------------------------------------------

export interface VaultSessionStoreDeps {
  /** 当前各 **doc** pane 的会话与前台路径 + 分隔条比例 + harness pane 在场位（入盘快照的
   *  输入，都活读装配层的真实状态）。pane 数即文档布局：1 = 单 pane 常态，2 = 文档分栏。
   *  harness pane 恒零标签，不进 panes 数组（ADR 0008 Decision 1/6）。 */
  layout(): { panes: readonly PaneSnapshotInput[]; ratio: number; harnessPane: boolean };
  /** 读 / 写某 vault 的 pane 布局会话（装配层给 ipc 封装）。 */
  getSession(vaultId: string): Promise<VaultSession | null>;
  /** 写一份会话；resolve 的布尔值是**真实落盘结果**（磁盘写失败 = false，warning 由后端记）。
   *  普通调用方（防抖写 / 切换 / 退出）忽略它；`document.save-all` 的屏障据此判失败。 */
  putSession(
    vaultId: string,
    panes: StoredPane[],
    ratio: number,
    harnessPane: boolean,
  ): Promise<boolean>;
  /** 一组 vault 相对路径的**批量**存在探测（后端 `fs_paths_exist`），返回其中确实存在的那些。
   *
   *  存在探测而不是「在枚举集合里」的原因见 [`restorePlan`]；**批量**而不是逐条是因为候选数
   *  不小（会话条目数），逐条走 IPC 会把 N 次往返叠在装载路径上。MUST NOT 逐条发起。
   *  探测失败（后端不可用等）由调用方按「都不存在」处置——与只看枚举集合的旧行为一致；
   *  M515 起先在调用方**重试一次**再降级，并留一条诊断读数（见 [`restore`] 的探测段）。 */
  pathsExist(paths: string[]): Promise<string[]>;
  /** 为会话里的一个条目**建壳**（M283，change vault-switch-restore-perf 的 3.1/3.2）：同步、
   *  当帧，产出「有路径、内容未装载」的标签，落在第 `pane` 个 pane（M318：按 pane 恢复）。
   *  返回是否建成——不可打开的文件类（image/binary）返回 false，由调用方计入跳过数
   *  （与它此前走 `openPinned` 必然失败同口径，行为不变）。
   *
   *  这是「标签的存在」与「文档内容的装载」拆成两步的落点：建壳是同步的，所以标签栏、
   *  顺序、激活项与会话快照在装载完成的那一帧就是完整列表所应有的样子，**等待不再随标签数
   *  增长**（恢复段的成本从 N 次内容装载降为 1 次）。 */
  createShell(path: string, pane: number): boolean;
  /** 恢复 pin 状态（change add-pinned-tabs-dec19）：按存储的 pin 顺序给第 `pane` 个 doc pane 里已建好
   *  的壳依次落 pin。入参只含真建成壳的路径。 */
  applyPins(pane: number, paths: readonly string[]): void;
  /** 恢复前把 pane 布局设成存储的形状（当帧、同步）：`count` 为 **doc** pane 数（1 或 2），
   *  `ratio` 进布局；`harnessPane` 为 true 时旁侧 pane 恢复成 harness（面板在场与否，会话
   *  内容不恢复）；`hasStoredLayout` 记本次恢复是否真有存储值（自动分栏的默认宽度比只在
   *  无存储值时生效，change move-harness-to-pane-chat-frame design §7）。
   *  单 pane 存储（或全部条目不可用）时确保不 split——「单 pane 存储恢复不出第二 pane」；
   *  harness 在场时 doc pane 至多一个（上限二：文档 + harness）。 */
  applyPaneCount(count: number, ratio: number, harnessPane: boolean, hasStoredLayout: boolean): void;
  /** 装载某个条目的**文档内容**并激活它（走既有打开链路 `openFile`）；返回是否成功。
   *  M283 起只对「存储的激活项」与它失败时的退化候选调用，其余标签留到首次成为前台。
   *
   *  `pane` 是条目所属 pane 的下标（与 `createShell` 同一个落点，M321）——装载**只填进
   *  它自己那个 pane**，不走「打开意图落在活跃 pane」（M317 4.2）。缺了它，恢复期活跃 pane
   *  是后建的右 pane，条目会被「打开即移动」抢到右 pane（真机会话回写变成 panes:[[],[…]]）。 */
  openPinned(path: string, pane: number): Promise<boolean>;
  /** 激活某个已打开的标签（恢复存储的激活项，或内容装载时已激活）。 */
  activate(path: string): void;
  /** 恢复结束、一个标签都没恢复出来：空 vault 首入态。 */
  onEmptyVault(): void;
  /** 一条提示（恢复跳过的计数提示）。 */
  toast(text: string): void;
  /** 建壳完成、内容装载开始前的一拍（M283）：装配层据此把标签栏刷成完整列表——壳已经在编辑器
   *  的会话表里，但「渲染」是下一个同步点的事，不刷的话标签栏要等到激活项的内容装载完才齐，
   *  spec 的「装载完成的那一帧标签栏就是完整的」就落不到画面上。无 DOM 的实现传 no-op。 */
  shellsBuilt(): void;
  /** 会话读写失败的人话提示（只降级，不拦停动作）。 */
  warn(text: string): void;
}

export interface VaultSessionStore {
  /** 标签集合 / 顺序 / 激活项变化后调用（防抖落盘）。 */
  sessionChanged(): void;
  /** 把待写内容立刻落盘（切换前 / 退出前）。没有待写内容也会写一份当前快照——退出路径上
   *  没有第二次机会，多写一次几百字节比漏一次便宜。
   *
   *  返回是否真的写成功（`false` = 后端拒写 / IO 失败，warning 已由 `deps.warn` 给出）。
   *  既有调用方（退出 / 切换）按 `void` 忽略它，语义不变；`document.save-all` 的屏障拿它
   *  作为「会话真的落盘了」的判据——写失败时不得把一次保存全部报成成功。 */
  flush(): Promise<boolean>;
  /** 当前 vault 装载完成：登记当前项（写盘的键），按会话**先建壳、再装载激活项的正文**
   *  （M283 的 3.2：标签栏当帧齐，内容按需）。
   *  返回的 Promise 在「壳建齐 + 激活项内容装载完 + 跳过计数给出」那一刻 resolve（测试与
   *  「装载完成」这类观察点要用它——它也决定装载指示什么时候退场）。 */
  onVaultLoaded(vaultId: string, entries: readonly FsEntry[]): Promise<void>;
}

/** 本模块的诊断读数出口。事件名与字段白名单的唯一来源是 `src-tauri/src/logging.rs`；前端
 *  「不新增事件」的现成通道是它给读数留的那条 `slow_callback`（白名单就是 name / ms，与
 *  `src/main.ts` 的 phaseMs、`src/toc.ts` 的 sampleCallback 同款）——加一个新事件要动 Rust
 *  侧与 ts-rs 导出面，不在本 mission 的改动面里。因此读数名与它的负载编在同一个 `name` 里：
 *  `<读数名> <key=value>…`（读法 `grep vault_restore_ <config>/lumir/logs/*.jsonl`），
 *  `ms` 是这段动作的真实耗时。负载 MUST NOT 带路径或文件名原文（隐私边界与 logging.rs 同
 *  口径：只记计数与**分类后**的错误码）。
 *
 *  **孪生**：`src/reading-position.ts`（M546）——同一通道、同一读数名与负载形状（读数名前缀
 *  `reading_position_`）；下面这三个小函数与探测段的「失败重试一次再降级」口径**改动须两侧
 *  同步**。收敛成一个共享模块的提案见 finding
 *  `20261016-worker-readpos-improve-reading-position-vault-switcher.md`（尚未立项）。 */
function diagnostics(name: string, startedAt: number): void {
  logEvent("slow_callback", { name, ms: (performance.now() - startedAt).toFixed(1) });
}

/** 探测失败的**分类**错误码（不记原文：后端错误文本可能带上路径）。截断只为保证整条读数
 *  不因超长的值被白名单拒掉——被拒掉又是一次静默丢失，而这条读数的存在理由正是「不再静默」。 */
function probeErrorCode(e: unknown): string {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code.slice(0, 64) : "unknown";
}

/** 批量存在探测的一次尝试：成功给「确实存在」的那些路径，失败给分类后的错误码。
 *  失败不抛——重试与降级的处置归调用方（`restore` 的探测段）。 */
type ProbeAttempt = { ok: true; paths: string[] } | { ok: false; code: string };

/** 会话存储：无 DOM，可脱离浏览器单测（防抖窗口 / flush 时机 / 恢复的过滤与跳过）。 */
export function createVaultSessionStore(deps: VaultSessionStoreDeps): VaultSessionStore {
  /** 写盘的键：当前 vault 的稳定 id。没有它（启动早期）时一切写操作都是 no-op。 */
  let currentId: string | undefined;
  /** 待写内容与防抖定时器。 */
  let pending: SessionSnapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 恢复世代：每次装载自增。建壳之后的**内容装载**是异步的，用户可能在恢复途中切走——旧 vault 的
   *  标签绝不许落到新 vault 的编辑器里，因此每一步都复查世代（M156 的让位规则同族：
   *  被让位的那次恢复整体丢弃，而不是只丢一半）。 */
  let restoreGen = 0;

  function snapshot(): SessionSnapshot {
    const { panes, ratio, harnessPane } = deps.layout();
    return sessionSnapshot(panes, ratio, harnessPane);
  }

  function cancelTimer(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  async function write(vaultId: string, payload: SessionSnapshot): Promise<boolean> {
    try {
      // 后端把磁盘写失败降级成 resolved `false`（warning 已在 Rust 侧记）；IPC 本身失败才是 reject。
      // 两者都必须让保存全部屏障看见 false——普通调用方照旧忽略返回值。
      return await deps.putSession(vaultId, payload.panes, payload.ratio, payload.harnessPane);
    } catch (e) {
      // 写失败只降级（与 last_vault 写失败同口径）：会话只影响「下次打开恢复什么」，
      // 不值得拦停用户的一次切换或退出。返回值只给需要「真实落盘」判据的调用方
      //（document.save-all 的屏障），其余调用方照旧忽略。
      deps.warn(errorText(e));
      return false;
    }
  }

  /** 批量存在探测的一次尝试（M515）：失败不抛，转成分类错误码交给调用方处置（重试 / 降级）。 */
  async function probePaths(paths: readonly string[]): Promise<ProbeAttempt> {
    try {
      return { ok: true, paths: await deps.pathsExist([...paths]) };
    } catch (e) {
      return { ok: false, code: probeErrorCode(e) };
    }
  }

  async function restore(vaultId: string, gen: number, entries: readonly FsEntry[]): Promise<void> {
    const restoreStartedAt = performance.now();
    let session: VaultSession | null = null;
    try {
      session = await deps.getSession(vaultId);
    } catch {
      session = null; // 会话读不到等价于「没有标签历史」，不影响这次打开
    }
    if (gen !== restoreGen) return;
    const available = new Set(
      entries.filter((entry) => entry.kind === "file").map((entry) => entry.path),
    );
    const storedAll = session?.panes ?? [];
    // harness pane 在场（ADR 0008 Decision 6 的 Phase 2 消费位）：doc pane 至多一个——
    // 超出上限的存储 pane（foreign/旧写的形状）其标签并入第一个 pane（去重、保序），
    // 不静默丢弃。旧版会话文件无 harness_pane 字段：Rust 读取侧已按 false 落好，
    // 这里的 ?? false 再兜一层（桩/宽容解析同 inCurrentVault 一族口径）。
    const harnessPane = session?.harness_pane ?? false;
    let stored: StoredPane[];
    if (harnessPane) {
      const first: StoredPane = storedAll[0] ?? { tabs: [], pinned: [], active: null };
      const seen = new Set(first.tabs);
      const extra: string[] = [];
      const extraPinned: string[] = [];
      for (const pane of storedAll.slice(1)) {
        for (const path of pane.tabs) {
          if (!seen.has(path)) {
            seen.add(path);
            extra.push(path);
            if (pane.pinned.includes(path)) extraPinned.push(path);
          }
        }
      }
      stored =
        extra.length === 0
          ? [first]
          : [
              {
                tabs: [...first.tabs, ...extra],
                pinned: [...first.pinned, ...extraPinned],
                active: first.active,
              },
            ];
    } else {
      stored = storedAll;
    }
    const ratio = session?.pane_split_ratio ?? DEFAULT_SPLIT_RATIO;
    // 存储的 doc pane 数（1 或 2）：单 pane 存储恢复不出第二 pane；没有历史时也退到 1。
    const paneCount = Math.min(MAX_PANES, Math.max(1, stored.length));
    const hasStoredLayout = session !== null;
    // 不在枚举集里的条目先过一次**批量**存在探测：惰性条目（被 vault 自己的忽略声明挡住、
    // 因而未进枚举）同样是 vault 内文件，在文件树里可见可打开（spec「装载后恢复标签列表」）。
    // 探测是**批**语义、跨全部 pane 合并发起（MUST NOT 逐 pane / 逐条）。探测（含失败后的那次
    // 重试）都是新的 await，之后必须**再查一次世代**——用户可能在探测途中切走，那次恢复的结果
    // 整体作废。
    const considered = stored.slice(0, paneCount).flatMap((pane) => pane.tabs);
    const missing = considered.filter((path) => !available.has(path));
    let present = new Set<string>();
    if (missing.length > 0) {
      const probeStartedAt = performance.now();
      // 探测失败**重试一次**再降级（M515）：旧口径把一次失败静默当成「都不在 vault 内」——
      // 探测在启动恢复窗口里抖一下（M513 场景 49 的实测现场）就无声丢掉恢复条目，无重试、
      // 无告警、无日志。重试同批同参、不放大探测面（仍是一次批量 IPC），只在失败路径上多
      // 一次往返。**孪生**：`src/reading-position.ts`（M546）的装载探测段同口径——改这里要
      // 一并改那边（收敛见本文件 `diagnostics` 处的 finding 指针）。
      let attempt = await probePaths(missing);
      if (!attempt.ok) {
        // 世代复查：重试是又一个新的 await，用户可能已经切走——让位时不再发第二次探测。
        if (gen !== restoreGen) return;
        // 首次失败**留痕**：重试成功时，这一行正是「这个窗口里探测会抖」的唯一现场证据。
        diagnostics(
          `vault_restore_probe_retry count=${missing.length} err=${attempt.code}`,
          probeStartedAt,
        );
        attempt = await probePaths(missing);
      }
      if (attempt.ok) {
        present = new Set(attempt.paths);
      } else {
        // 两次都失败：降级口径与旧行为逐字一致（按「都不存在」处置，跳过计数与 toast 不变），
        // 但这一次留下读数——「丢了几条、什么错」不再只能靠猜。
        diagnostics(
          `vault_restore_probe_failed dropped=${missing.length} err=${attempt.code}`,
          probeStartedAt,
        );
      }
      if (gen !== restoreGen) return;
    }
    const plans: RestorePlan[] = [];
    for (let i = 0; i < paneCount; i++) {
      plans.push(restorePlan(stored[i] ?? null, available, present));
    }
    const openCount = plans.reduce((n, plan) => n + plan.open.length, 0);
    const storedSkipped = plans.reduce((n, plan) => n + plan.skipped, 0);
    // 恢复对账读数（M515）：`stored` 是本次恢复**考虑过**的存储条目数，`shells` 是真建成壳的
    // 数——两者不等就是「会话里有 N 条、标签栏只有 M 条」，M513 场景 49 的现场（46 stored /
    // 43 shells）靠这一行直接读出，不必再从标签栏或盘侧会话反推。三处收口各记一条（正常收口 +
    // 两条空态回落），「一条都没恢复出来」也有读数。不设阈值：恢复是低频动作，而「日志里没有
    // 这一行」与「这一段没跑」不可区分（同 M283 给恢复段 phaseMs 的 always 口径）。
    const reconcile = (shells: number, skipped: number): void => {
      diagnostics(
        `vault_restore_reconcile stored=${considered.length} shells=${shells} skipped=${skipped}`,
        restoreStartedAt,
      );
    };
    if (openCount === 0) {
      reconcile(0, storedSkipped);
      // 全部条目都不在 vault 内（或本来就没有历史）：**单 doc pane** 空 vault 首入态——不建任何壳，
      // 标签栏因此隐藏（MUST NOT 伪造内容）；上一 vault 留下的分栏拓扑也在这里收拢回 root。
      // harness pane 不受「零可开条目」影响（它本就是空会话面板）——在场与否照存储恢复。
      deps.applyPaneCount(1, ratio, harnessPane, hasStoredLayout);
      if (storedSkipped > 0) deps.toast(skippedText(storedSkipped));
      deps.onEmptyVault();
      return;
    }
    // 第一步（同步、当帧）：布局先就位（建 pane 与标签条 / harness 段），再**逐 doc pane**按
    // 存储顺序建壳。标签的存在 / 顺序 / 路径 / 激活项与会话快照在这一刻就位——「所有标签一次
    // 回来」这条外部契约因此与内容装载的耗时脱钩（M283 的 3.2）。建不成壳的（不可打开的文件类）
    // 计入跳过数。
    deps.applyPaneCount(paneCount, ratio, harnessPane, hasStoredLayout);
    const shells: string[][] = [];
    for (let i = 0; i < paneCount; i++) {
      const per: string[] = [];
      for (const path of plans[i].open) {
        if (deps.createShell(path, i)) per.push(path);
      }
      shells.push(per);
      // pin 顺序恢复（change add-pinned-tabs-dec19）：只对**真建成壳**的条目落 pin，按存储的 pin 顺序；
      // 不可用条目连同它的 pin 条目一并丢弃，其余 pin 的相对顺序不变。
      const pins = (stored[i]?.pinned ?? []).filter((path) => per.includes(path));
      if (pins.length > 0) deps.applyPins(i, pins);
    }
    const shellCount = shells.reduce((n, per) => n + per.length, 0);
    if (shellCount === 0) {
      // 条目都在 vault 里、却一个壳都建不成（不可打开的文件类）：同样回落**单 doc pane** 空态。
      deps.applyPaneCount(1, ratio, harnessPane, hasStoredLayout);
      const skipped = storedSkipped + (openCount - shellCount);
      reconcile(0, skipped);
      if (skipped > 0) deps.toast(skippedText(skipped));
      deps.onEmptyVault();
      return;
    }
    // 建壳完成的一拍：装配层把标签栏刷成完整列表（这一刻的 HTML 就是终态所应有的样子）。
    deps.shellsBuilt();

    // 第二步：**逐 pane** 装载**文档内容**——每个 pane 的存储激活项当场装载；它不可读时在该
    // pane 内按存储顺序退化为下一个能读的（「激活项不可用 → 退化为第一个可打开的标签」）。
    // 其余标签的内容留到它们首次成为前台（M283 的 3.5：`openFile` 里那条既有链路各自恢复阅读
    // 位置——分栏后这条路径对每个 pane 都成立，无需另写一份）。
    let failed = 0;
    let loadedCount = 0;
    let rootLoaded: string | null = null;
    for (let i = 0; i < paneCount; i++) {
      if (gen !== restoreGen) return;
      const per = shells[i];
      if (per.length === 0) continue;
      const plan = plans[i];
      const order =
        plan.active === null ? per : [plan.active, ...per.filter((path) => path !== plan.active)];
      let loaded: string | null = null;
      for (const path of order) {
        if (gen !== restoreGen) return;
        // 落点 = 条目所属 pane（i），不是活跃 pane——见 deps.openPinned 的 M321 说明。
        if (await deps.openPinned(path, i)) {
          loaded = path;
          break;
        }
        failed += 1;
      }
      if (loaded !== null) {
        loadedCount += 1;
        if (i === 0) rootLoaded = loaded;
      }
    }
    if (gen !== restoreGen) return;
    // 一次计数提示：不在 vault 的条目 + 建不成壳的 + 内容装载失败过的那几个（MUST NOT 逐个报错，
    // 也 MUST NOT 因为内容推迟装载而推迟或消失）。退化循环里**失败过的每一次**都计入。
    const skipped = storedSkipped + (openCount - shellCount) + failed;
    reconcile(shellCount, skipped);
    if (skipped > 0) deps.toast(skippedText(skipped));
    if (loadedCount === 0) {
      // 一个都没装载成功：标签栏里留着的壳是**合法**的会话条目（路径确实来自会话，只是内容
      // 读不出来）。交给装配层分两种呈现（见 main.ts 的 onEmptyVault）。
      deps.onEmptyVault();
      return;
    }
    // 活跃 pane 定格在 **root**：装载是逐 pane 顺序做的，最后一次 `openPinned` 会把活跃指针留到
    // 最后一个 pane；schema 里没有「哪个 pane 活跃」这一位（design §7 的 panes 只有 tabs/active），
    // 取 root（左）为活跃——把 root 装载成功的那一条再激活一次把指针带回去（已是前台时是 no-op）。
    // 单 pane 下这一调与 M283 之前的收口逐字一致（`activate` 是「让前台标签就位」的既有出口）；
    // 分栏下它额外承担「把活跃指针带回 root」的职责。
    if (rootLoaded !== null) deps.activate(rootLoaded);
  }

  function sessionChanged(): void {
    if (currentId === undefined) return;
    const next = snapshot();
    // 与待写内容相同就不排期：切标签会经装配层的同步点反复回调到这里，内容没变时反复
    // 重置定时器等于永不落盘。
    if (pending !== null && sameSnapshot(pending, next)) return;
    pending = next;
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, SESSION_WRITE_DEBOUNCE_MS);
  }

  async function flush(): Promise<boolean> {
    cancelTimer();
    const payload = pending ?? snapshot();
    pending = null;
    const vaultId = currentId;
    if (vaultId === undefined) return true; // 还没有 vault（启动路径）：没有可写的键，也没有待落盘内容
    return write(vaultId, payload);
  }

  async function onVaultLoaded(vaultId: string, entries: readonly FsEntry[]): Promise<void> {
    currentId = vaultId;
    cancelTimer();
    // 上一次装载留下的待写内容属于上一个 vault：键已经换了，直接丢弃（它已由那次切换前的
    // flush 写走，或随那次装载作废）。
    pending = null;
    const gen = ++restoreGen;
    await restore(vaultId, gen, entries);
  }

  return { sessionChanged, flush, onVaultLoaded };
}

// ---------------------------------------------------------------------------
// 浮层（DOM）与入口同步
// ---------------------------------------------------------------------------

export interface VaultSwitcherDeps extends VaultSessionStoreDeps {
  /** 浮层的挂点与定位块（app-shell 根，见文件头：左栏容器都带 overflow）。 */
  mount: HTMLElement;
  /** 树头部入口（src/tree.ts 建，形态 A）；未装载 vault 时为 undefined。 */
  entry(): HTMLElement | undefined;
  /** 列表来源（每次打开重新拉取，MUST NOT 常驻镜像）。 */
  list(): Promise<VaultListEntry[]>;
  /**
   * 该行 vault 的活动记录（change extend-harness-activity-across-vaults-nov23）：与标题栏钮
   * **同一份**按 vault 键控的 store。键是后端根路径 / 当前 vault 根；行数据里的 `path` 是
   * 注册表原值，旧拼写与事件键对不上时按**无记录**处理（fail-closed：不显示标记，不猜映射）。
   */
  activityOf(path: string): ActivityState;
  /** 记录跃迁通知：浮层打开时就地更新行标记（不重新拉取、不重排、不改游标），关闭时零 DOM。 */
  subscribeActivity(listener: () => void): () => void;
  /** 切换请求（装配层给 dirty 前置门 + vault_open_path + 装载）。 */
  requestSwitch(row: VaultListEntry): void;
  /** 新增 vault 请求（目录选择器 + remap 门的既有两出口）。 */
  requestAdd(): void;
  /** 失效项「重新定位…」请求；siblings 是本次渲染的整份列表（占用判定用它，不重新拉取）。 */
  requestRelocate(row: VaultListEntry, siblings: readonly VaultListEntry[]): void;
  /** 移除某一行（M646）：只删注册表项，盘上的数据不动。**reject = 移除失败**——浮层据此把
   *  该行还原，人话提示由装配层给（浮层不写第二份文案）。 */
  requestRemove(row: VaultListEntry): Promise<void>;
  /** 同步入口的展开态（`aria-expanded`：入口 DOM 归树模块，展开态归浮层）。 */
  expanded(expanded: boolean): void;
  /** 焦点交还编辑器（浮层里按 Esc / Enter 关闭后）。MUST NOT 改变正文的阅读位置——
   *  位置由 `readingPosition` / `restoreReadingPosition` 在这一步前后守住，见 handOffFocus。 */
  focusEditor(): void;
  /** 收起之前的阅读位置（`close` 在聚焦之前取，见 handOffFocus）。 */
  readingPosition(): ScrollSnapshot;
  /** 把阅读位置写回（与 readingPosition 同一份通道；装配层注入，本模块不解释它的形状）。 */
  restoreReadingPosition(snapshot: ScrollSnapshot): void;
}

export interface VaultSwitcherHandle extends VaultSessionStore {
  /** 打开 / 收起浮层（⌘O 命令与入口点击共用）。未装载 vault 时无操作。 */
  toggle(): void;
  /** 按同一份口径重拉列表（M646：移除 / 撤销之后由装配层调）。浮层关着时是 no-op——下次
   *  打开本来就会重新拉取，这里 MUST NOT 维护一份背景镜像。 */
  refresh(): void;
}

/** 装配多 vault 切换器（浮层 + 会话）；返回命令层与装配层要的入口。 */
export function createVaultSwitcher(deps: VaultSwitcherDeps): VaultSwitcherHandle {
  return new VaultSwitcher(deps);
}

/** 一行在确认态期间的「暂时移出游标空间」记录（`suspendRow` → `resumeRow` / `commitRemove`
 *  共用同一份形状）：原下标与「它原本是不是游标行」。 */
interface SuspendedRow {
  index: number;
  wasActive: boolean;
}

class VaultSwitcher implements VaultSwitcherHandle {
  private readonly deps: VaultSwitcherDeps;
  private readonly store: VaultSessionStore;
  private readonly popover: HTMLDivElement;
  private readonly input: HTMLInputElement;
  /** 就地键的 IME 准入（组合期 + WebKit end-first 确认窗），与契约 T4 同一份实现。 */
  private readonly ime = imeEnterAdmission();
  private readonly list: HTMLDivElement;
  private readonly empty: HTMLParagraphElement;
  private readonly addRow: HTMLButtonElement;
  /** 底部新增入口的可见文本（D104 的前半）：构造期写死，打开时重写（同 popover 的其余静态文案）。 */
  private readonly addLabel: HTMLSpanElement;
  /** 浮层底部的常驻键位提示行（D1199）：每次打开重写，语言切换后随之更新。 */
  private readonly keysRow: HTMLParagraphElement;
  private readonly separator: HTMLDivElement;
  /** 匹配与查询状态的唯一实现（与大纲浮层共用同一份，见文件头）。 */
  private readonly filter: ListFilter = createListFilter();

  /** 浮层状态：打开态、结果集（源下标）、可选中行（供 ↑↓ 使用）、键盘游标（rows 下标）与当前项 id。 */
  private open = false;
  /** 结果集：本次拉取到的条目数组的下标（升序）——筛选后**唯一**的「哪些行可见」真源。 */
  private visible: readonly number[] = [];
  /** 键盘游标空间（本次渲染的全部行，含失效行，顺序 = DOM 序）：`↑↓` 走它、`Delete` 取它。 */
  private rows: HTMLButtonElement[] = [];
  private rowEntries: VaultListEntry[] = [];
  private activeIndex = -1;
  /** 输入法组合进行中：组合期不刷新结果集（同大纲浮层，拼音串必然零命中）。 */
  private composing = false;
  /**
   * 上一次按查询串重建结果集时的输入值：`compositionend` 之后引擎补发的同值 `input` 按它去重，
   * 保证组合结束只刷新一次（change fix-selector-ime-aria-nov25）。
   */
  private lastRenderedQuery: string | null = null;
  /** 打开请求的令牌：拉取是异步的，回来时若已被关闭 / 又开过一次，本次结果整体丢弃。 */
  private openToken = 0;
  /** 当前 vault 的 id（列表里的当前项标记）。 */
  private currentId: string | undefined;
  /** 浮层自身改行 DOM 的进行度（见 `rebuild`）：这期间收到的 `focusout` 不是用户意图。 */
  private rebuilding = 0;
  /** 每行活动标记的视图（行标记就地更新用）：切换钮 → { 行数据, 行壳, 顶行容器, 标记节点,
   *  移除钮 }。只服务**当前这份行 DOM**（随 `render` 重建），不是注册表镜像——活动的唯一真源
   *  仍是 store。`wrap` / `del` 供键盘删除入口（Delete / Backspace）就地进入同一套两步确认
   *  （见 `removeFromKeyboard`）。 */
  private rowViews = new Map<
    HTMLButtonElement,
    {
      row: VaultListEntry;
      wrap: HTMLDivElement;
      top: HTMLElement;
      marker: HTMLElement | null;
      del: HTMLButtonElement | null;
    }
  >();

  /** 行内确认态（单一，见 `enterConfirm`）：`commit` 是 Delete / Backspace 第二次按下，
   *  `cancel` 是取消（Esc 第一次按下 / 游标移动 / 点取消钮）。确认态把切换钮移出了游标空间，
   *  没有「游标行」可按——两个动作只存在于当前这份 DOM 里，随任何重建（`render` / `close` /
   *  取消 / 提交）一起作废。`rowId` 是确认行的身份：浮层被外部事件重建行 DOM 时按它把游标放回
   *  原行（`render` 的 keepId），MUST NOT 让第二次按下落到重建后策略起点那一行。 */
  private pendingConfirm: { rowId: string; commit(): void; cancel(): void } | null = null;

  constructor(deps: VaultSwitcherDeps) {
    this.deps = deps;
    this.store = createVaultSessionStore(deps);
    // 活动记录跃迁 → 就地更新行标记（浮层关闭时回调直接返回：零 DOM 工作）。订阅与浮层
    // 同生命周期（两者都长驻到应用退出），退订函数因此不持有。
    deps.subscribeActivity(() => this.refreshActivity());
    // 语言切换 → 行 `title` 里的状态词随语言重绘（独立评审 P1-4b）：浮层保持打开时切语言，
    // 行上的「处理中 / 有新的回复 / 有失败结果」MUST NOT 停在旧语言。浮层关闭时回调零 DOM。
    onRelabel(() => this.refreshActivity());

    const popover = document.createElement("div");
    popover.className = "vault-pop";
    popover.hidden = true;
    // 输入行（固定行，列向 flex 的第一个子项）：真输入框是输入法的 composition 目标，也是筛选
    // 可发现性的唯一出口（本浮层没有提示行，靠占位文案 D118）。ARIA 组合框语义：持焦点的是它。
    const input = document.createElement("input");
    input.type = "text";
    input.className = "vault-filter";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", LIST_ID);
    input.setAttribute("aria-label", FILTER_LABEL());
    input.placeholder = FILTER_PLACEHOLDER();
    input.autocomplete = "off";
    input.spellcheck = false;
    const list = document.createElement("div");
    list.className = "vault-list";
    list.id = LIST_ID;
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", POPOVER_LABEL());
    list.tabIndex = -1;
    // 无命中态的一行提示（D117）：列表让位给它，浮层保持打开、「新增 vault…」照常可用。
    const empty = document.createElement("p");
    empty.className = "vault-empty";
    empty.textContent = NO_MATCH_TEXT();
    empty.hidden = true;
    const separator = document.createElement("div");
    separator.className = "vault-sep";
    const addRow = document.createElement("button");
    addRow.type = "button";
    addRow.className = "vault-add";
    addRow.title = ADD_TITLE();
    addRow.setAttribute("aria-label", ADD_TITLE());
    const plus = document.createElement("span");
    plus.className = "vault-add-plus";
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "＋"; // i18n-exempt: glyph
    const addLabel = document.createElement("span");
    addLabel.textContent = ADD_TEXT();
    addRow.append(plus, addLabel);
    this.addLabel = addLabel;
    const keysRow = document.createElement("p");
    keysRow.className = "lumir-vault-keys";
    keysRow.textContent = KEYS_TEXT();
    this.keysRow = keysRow;
    popover.append(input, list, empty, separator, addRow, keysRow);
    deps.mount.append(popover);
    this.popover = popover;
    this.input = input;
    this.list = list;
    this.empty = empty;
    this.separator = separator;
    this.addRow = addRow;

    // 列表内导航：↑↓ / ⌃N⌃P 移动，Enter 切换，Esc 关闭。挂点在**浮层容器**上：持焦点的是输入框，
    // 它的键冒泡到这里；行为口径一字不改（仍是就地消费 + preventDefault）。
    bindImeLifecycle(popover, this.ime);
    bindPopupNav(popover, this.navSpec());
    // 输入即筛（组合期不刷新，见 composing 的说明）。组合结束按**最终串**刷一次；引擎在
    // `compositionend` 之后补发的同值 `input` 按 `lastRenderedQuery` 去重（不刷第二次）。
    input.addEventListener("compositionstart", () => {
      this.composing = true;
    });
    input.addEventListener("compositionend", () => {
      this.composing = false;
      if (this.input.value !== this.lastRenderedQuery) this.render(this.rowEntries);
    });
    input.addEventListener("input", (event) => {
      if (this.composing || (event as InputEvent).isComposing) return;
      if (this.input.value === this.lastRenderedQuery) return;
      this.render(this.rowEntries);
    });
    // 浮层内的行不夺焦点（与 .lumir-toc 的条目、标签栏同一手法）：mousedown 一旦夺焦，
    // 输入框会失焦、随后的 click 落在已 display:none 的元素上，那一行的动作就永远不会执行
    // ——点击路径必须活到 click。**输入框必须排除在外**：浮层级 preventDefault 会让它点不动
    //（现象：点了没反应、指针进不去、随后的键入落不到查询上）。
    popover.addEventListener("mousedown", (event) => {
      if (event.target === input) return;
      event.preventDefault();
    });
    // 焦点离开**浮层**才收起（Tab 出去、点到别处、窗口失活都走这条）——挂点必须外移到容器：
    // 挂在列表上时焦点从输入框 Tab 出去会留下「浮层还在、焦点已在外」的状态。这条路径不抢焦点。
    // 自身重建期间的 `focusout` 不算「离开」（见 `rebuild`）：浏览器在持焦节点被移除 / 被禁用时
    // 把焦点送回 body 并派发它，那是浮层自己弄丢的焦点，不是用户的选择。
    popover.addEventListener("focusout", (event) => {
      if (this.rebuilding > 0) return;
      const next = event.relatedTarget;
      if (next instanceof Node && popover.contains(next)) return;
      this.close(false);
    });
    // 点击浮层与入口之外收起（编辑器、文件树、toast…）。入口要排除：它是「开→关」的切换点，
    // 第一次点击就收起会让随后的 click 走 toggle 又开一次（视觉上闪一下，aria-expanded 假翻），
    // 与 .lumir-toc 排除它的指示段同一手法。
    document.addEventListener("mousedown", (event) => {
      if (!this.open) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      const entry = deps.entry();
      if (popover.contains(target) || (entry !== undefined && entry.contains(target))) return;
      this.close(false);
    });
    addRow.addEventListener("click", () => {
      this.close(false);
      deps.requestAdd();
    });
  }

  // 会话能力整批转给无 DOM 的 store：装配层与命令层只与 Handle 打交道，浮层不参与会话。
  sessionChanged(): void {
    this.store.sessionChanged();
  }

  flush(): Promise<boolean> {
    return this.store.flush();
  }

  async onVaultLoaded(vaultId: string, entries: readonly FsEntry[]): Promise<void> {
    this.currentId = vaultId;
    // 当前项一变，**身份标记**必须立即按新身份重算（独立评审 P1-4a）：`ensureCronVault` 这类
    // 程序化切 vault 不关浮层。✓ / 「当前」flag / `is-current` / `aria-current` 与移除钮的有无
    // 全部由 currentId 派生（`renderRow`），只刷活动标记会让这四处停在旧行——整份行 DOM 按新
    // 身份重建。查询与游标起点仍走 `render` 的既有口径，**但游标按 id 保位**：装载（含同一 vault
    // 的重新装载）MUST NOT 把用户挪开的游标抢回当前项——否则确认态刚被这次重建丢弃、下一次
    // Delete 落在新落点那一行，用户按的是「刚才那一行」而删掉的却是另一行。确认态在场时按确认行
    // 保位（它才是用户此刻指着的那一行）。浮层关闭时零 DOM 工作：下次打开会重拉。
    if (this.open) {
      const keepId = this.pendingConfirm?.rowId ?? this.activeRow()?.id;
      this.render(this.rowEntries, keepId);
    }
    await this.store.onVaultLoaded(vaultId, entries);
  }

  toggle(): void {
    if (this.open) {
      this.close();
      return;
    }
    const entry = this.deps.entry();
    if (entry === undefined) return; // 未装载 vault：没有列表入口，命令也无操作
    const token = ++this.openToken;
    // 浮层壳的静态文案（列表读屏名 / 筛选框的读屏名与占位 / 底部新增入口的提示）在**构造期**
    // 写在 DOM 上，而构造早于配置到位——每次打开重写一遍（design §5.2 的不变量；打开是它
    // 唯一可见的时刻，因此这是最省的「可重跑写入路径」）。
    this.list.setAttribute("aria-label", POPOVER_LABEL());
    this.input.setAttribute("aria-label", FILTER_LABEL());
    this.input.placeholder = FILTER_PLACEHOLDER();
    this.addRow.title = ADD_TITLE();
    this.addRow.setAttribute("aria-label", ADD_TITLE());
    this.addLabel.textContent = ADD_TEXT();
    this.keysRow.textContent = KEYS_TEXT();
    this.empty.textContent = NO_MATCH_TEXT();
    // 打开 = 空查询 + 全量态起点：查询随关闭丢弃（spec），这里显式清一遍。
    this.input.value = "";
    this.filter.reset();
    void this.deps
      .list()
      .then((rows) => {
        if (token !== this.openToken || this.open) return;
        this.render(rows);
        this.open = true;
        this.popover.hidden = false;
        // 层栈登记与开合同源（change fix-escape-overlay-close-oct24）：注销在 close()。
        registerEscapeLayer(ESCAPE_LAYER_ID, () => this.close());
        this.deps.expanded(true);
        this.place(entry);
        // 焦点落到输入框（不是列表）：打开即可打字，且就地键经它的冒泡照常生效。
        this.input.focus();
      })
      .catch((e) => {
        if (token !== this.openToken) return;
        // 列表读不到：只给一条人话提示，不弹空浮层（空列表会被误读成「一个 vault 都没有」）。
        this.deps.warn(errorText(e));
      });
  }

  /** 收起浮层。`restoreFocus` 为假时不抢焦点——焦点本来就去了别处（Tab 到别的控件、点了
   *  别的窗口、切换已接管上下文）时把焦点拽回编辑器是无礼的。 */
  close(restoreFocus = true): void {
    if (!this.open) return;
    this.open = false;
    unregisterEscapeLayer(ESCAPE_LAYER_ID);
    this.popover.hidden = true;
    this.deps.expanded(false);
    // 查询与游标随关闭丢弃（spec）：下次打开从空查询与全量态起点开始。
    this.input.value = "";
    this.filter.reset();
    this.lastRenderedQuery = null;
    this.pendingConfirm = null;
    // 关闭态不保留「游标指向谁」的 ARIA 关系（下次打开会重建）。
    this.input.removeAttribute("aria-activedescendant");
    if (restoreFocus) this.handOffFocus();
  }

  /** 把焦点交还编辑器，并**保住阅读位置**（M186）。
   *
   *  滚动位置是读者的位置，不是焦点的一部分：收起浮层不该让人丢掉刚才读到哪里。顺序本身就是
   *  口径：
   *   - 取快照 MUST 在聚焦之前——把焦点放进编辑器是**浏览器**接管的视口动作（聚焦时保证光标
   *     可见），它一旦把视口移走，聚焦后再取、取到的就是被改过的值（缺陷本身）；
   *   - 写回走编辑器自己的滚动通道（装配层注入），本模块不解释快照的形状、也不碰 DOM 滚动；
   *   - 位置本来没动时，写回是一次空动作（同一份快照报回同一处）。
   *  收起来自 `blur` / 点浮层外（`close(false)`）的不走这里：那条路上焦点归用户点的那个东西，
   *  不由我们接管，也 MUST NOT 拿旧位置把视口拽回去。 */
  private handOffFocus(): void {
    const position = this.deps.readingPosition();
    this.deps.focusEditor();
    this.deps.restoreReadingPosition(position);
  }

  // -------------------------------------------------------------------------
  // 渲染与交互
  // -------------------------------------------------------------------------

  /**
   * 浮层内部改行 DOM 的唯一收口（M668，缺陷现场见 M667 真机报告）：**先**把焦点收到不会被
   * 重建的筛选输入框上，改完再核一次焦点是否还在浮层内，不在就接回输入框；期间的 `focusout`
   * 一律不当作「用户离开浮层」（见构造期的监听）。
   *
   * 为什么必须这么做：浏览器在**持焦节点被移除 / 被禁用**时把焦点送回 body 并派发 `focusout`
   *（chromium 与真机 WKWebView 都派发；Playwright WebKit 不派发——按引擎分支不是解，正确做法
   * 是让重建根本不碰持焦节点）。不这么做时，确认移除后的 `reload`/`render` 用
   * `list.replaceChildren(...)` 换掉整份行 DOM，那条 `focusout` 被「焦点离开即收起」读成用户
   * 意图，浮层整个收起、撤销行随之不可达（M667 场景 226 的现场：截图里浮层不在，只剩提示）。
   *
   * **任何**浮层自身的行重建都走这里——确认态进入 / 取消还原 / 重拉列表 / 输入筛选是同一类
   * 重建，漏掉任意一条，同一缺陷就会从那条路径再现。
   */
  private rebuild(action: () => void): void {
    if (!this.open) {
      action();
      return;
    }
    this.input.focus();
    this.rebuilding += 1;
    try {
      action();
    } finally {
      this.rebuilding -= 1;
    }
    if (!this.popover.contains(document.activeElement)) this.input.focus();
  }

  /**
   * 按当前查询重建结果集与它的行 DOM。
   *
   * `rowEntries` 是**完整列表**（本次拉取的全部行，顺序不动），筛选只决定哪些行进 DOM——它还有
   * 第二个消费者：「重新定位…」把它当 `siblings` 传给占用判定（`requestRelocate`），收窄成结果集
   * 会让被筛掉的 vault 不再参与判定（design §2.4 的静默身份合并）。
   *
   * `rows` 是**键盘游标空间**：本次渲染的全部行（顺序 = DOM 顺序），失效行也在其中——它有两件
   * 事可做（`Enter` = 重新定位，`Delete` / `Backspace` = 清理），把它关在键盘之外等于让「清理
   * 失效项」这个主用例只剩指针一条路（change fix-selector-ime-aria-nov25 第三轮）。可用性只
   * 影响 `is-missing` / `aria-disabled` 与 `Enter` 的分支，不影响可达性。
   *
   * `keepId` 是**按身份保位**的入口（`onVaultLoaded` 用）：该行仍在游标空间里时游标回到它，
   * 否则回落到策略起点（当前项 / 首条命中）。重建本身丢弃确认态，所以「保位」是让下一次
   * Delete / Backspace 仍指向用户刚才那一行的唯一办法。
   */
  private render(list: readonly VaultListEntry[], keepId?: string): void {
    const now = Date.now();
    this.rowEntries = [...list];
    this.rows = [];
    this.rowViews.clear();
    this.activeIndex = -1;
    // 确认态只存在于当前这份 DOM（见 enterConfirm）：任何重建都丢弃它。
    this.pendingConfirm = null;
    this.visible = this.filter.setQuery(
      this.input.value,
      this.rowEntries.map((row) => row.name),
    );
    this.lastRenderedQuery = this.input.value;
    // 换整份行 DOM 是浮层自己发起的最大的那次重建：走 `rebuild` 的收口（M668）。
    this.rebuild(() =>
      this.list.replaceChildren(
        ...this.visible.map((source) => this.renderRow(this.rowEntries[source] as VaultListEntry, source, now)),
      ),
    );
    // 无命中态：查询非空且结果集为空 → 浮层保持打开、列表区给一行提示（D117）；分隔线与
    // 「新增 vault…」不受筛选影响，仍照常给出（它是摆脱空结果的唯一入口）。
    const empty = this.visible.length === 0;
    this.list.hidden = empty;
    this.empty.hidden = !empty;
    // 新增入口是浮层内**唯一**的新增入口（形态 A），列表为空时也照常给出。
    this.separator.hidden = this.rowEntries.length === 0;
    // 默认游标落在当前项（列表按最近打开倒序，当前项本来就在首位；这里不假定位置）。
    // 游标下标是 `this.rows` 的下标（全部行，含失效行）。
    const currentIndex = this.rows.findIndex((el) => el.dataset.vault === this.currentId);
    // 查询非空时游标落在**首条命中**（与 toc-outline 的「首条命中为起点」同一条规则）；查询为空
    // 时回到全量态起点（当前项，无则首条）。给了 keepId 且那一行还在游标空间里时优先保位
    // （见 render 的说明）。
    const kept = keepId === undefined ? -1 : this.rows.findIndex((el) => el.dataset.vault === keepId);
    const start =
      this.rows.length === 0
        ? -1
        : kept >= 0
          ? kept
          : this.filter.query === ""
            ? Math.max(0, currentIndex)
            : 0;
    this.setActive(start);
  }

  /** 一行：显示名 + 摘要次行（M217 起路径次行裁掉，gap 表 #12 Alex 裁决）；失效行改给成因与
   *  「重新定位…」。失效行**不发起打开**（点击与 Enter 都走重定位），可用行点击即请求切换。
   *
   *  行的 DOM 形态（M646，change vault-and-session-removal）：`div.vault-row-wrap` 纯布局壳 +
   *  切换钮与移除钮两个**兄弟**——WKWebView 把嵌套 button 当叶子、AX 树不暴露内层（M351
   *  finding，会话浮层的删除钮是同一形态）。行距与底色仍留在 `button.vault-row` 上：它是
   *  flex:1 的子项，当前项没有移除钮，宽度与底色因此逐像素不变。 */
  private renderRow(row: VaultListEntry, source: number, now: number): HTMLDivElement {
    const current = row.id === this.currentId;
    const wrap = document.createElement("div");
    wrap.className = "vault-row-wrap";
    const el = document.createElement("button");
    el.type = "button";
    el.className = "vault-row";
    el.setAttribute("role", "option");
    // `aria-selected` 只表示键盘游标（由 setActive 更新）；当前 vault 是另一件事，用 aria-current
    // 与既有 ✓ / 「当前」标记表示（change fix-selector-ime-aria-nov25 的选择器合同）。
    el.setAttribute("aria-selected", "false");
    el.setAttribute("aria-current", String(current));
    // listbox 里的原生 button 会让 Tab 在浮层内形成不可预测遍历（行按钮 + 删除钮的个数随行而变）：
    // 行与删除钮一律不进 Tab 序列，指针点击与键盘 Enter 的语义不变。
    el.tabIndex = -1;
    el.dataset.vault = row.id;
    // 每个 option 都要有唯一 id（含失效行）：`aria-activedescendant` 只能指向 option，失效行同样
    // 可以被游标指向（见下），它的 id 因此是两个用途共用的一份（游标与读屏逐项浏览）。
    el.id = `${ITEM_ID_PREFIX}${source}`;
    // 键盘游标空间 = **全部行**（change fix-selector-ime-aria-nov25 第三轮）：失效行同样可被
    // 指向——它有两件事可做（Enter = 重新定位，Delete / Backspace = 清理），把唯一能清理它的
    // 入口留给指针等于把「清理失效项」这个主用例关在键盘之外。`aria-disabled` 只表示「不能切换
    // 过去」，不表示「不可聚焦」（与原生 `disabled` 不同）：行的可用性仍由 `is-missing` /
    // `aria-disabled` 与可见的成因行表达，是否可切换由 Enter 的分支表达。
    this.rows.push(el);
    if (!row.available) {
      // 不可用：仍是列表里的一行（指针可点、读屏可逐项浏览），语义是「不能切换到它」，点击 /
      // Enter 走重定位（spec「失效 vault 的处置与清理」）。
      el.classList.add("is-missing");
      el.setAttribute("aria-disabled", "true");
    }
    // 「当前」是**身份**维度，与可用性无关：当前 vault 的目录被移走时该行仍是当前项（✓ /「当前」/
    // is-current / aria-current 都在），同时带 `aria-disabled`（不能切换过去）。
    if (current) el.classList.add("is-current");

    const top = document.createElement("span");
    top.className = "vault-row-top";
    // 12px ✓ 槽位（定稿 .p-check，index.html:705-707）：当前行 accent ✓，非当前行空槽。
    const dot = document.createElement("span");
    dot.className = "vault-dot";
    dot.setAttribute("aria-hidden", "true");
    if (current) dot.textContent = "✓";
    const name = document.createElement("span");
    name.className = "vault-row-name";
    name.textContent = row.name;
    top.append(dot, name);
    if (current) {
      const flag = document.createElement("span");
      flag.className = "vault-row-flag";
      flag.textContent = CURRENT_FLAG();
      top.append(flag);
    }
    el.append(top, this.subLine(summaryText(row.tab_count, row.last_opened_at, now, current)));
    // 行级活动标记（change extend-harness-activity-across-vaults-nov23 tasks 5.2）：只在**非当前**
    // 可用行、且有状态时出现；当前行由标题栏钮承载（同一状态 MUST NOT 两处出现）。
    // 标记本身无文本、`aria-hidden`（不进入可访问名）；状态词只写进该行切换钮的 `title`
    // （AX 的 `help=` 是真机可达的判据通道）。空闲 / 当前行不建节点、不设 title。

    if (row.available) {
      // 路径次行按 Alex 裁决裁掉（M217，gap 表 #12）：单行制收敛后路径不再上屏；
      // shortPath 本体留着（单测钉着它的口径），同名目录的区分暂由摘要与悬浮提示承担。
      el.addEventListener("click", () => {
        this.close(false);
        this.deps.requestSwitch(row);
      });
    } else {
      el.append(this.subLine(MISSING_TEXT(), "is-warn"));
      const action = document.createElement("span");
      action.className = "vault-row-act";
      action.textContent = RELOCATE_TEXT();
      el.append(action);
      // 键盘路径与鼠标路径共用同一个落点（同一份 siblings 供占用判定）。
      el.addEventListener("click", () => {
        this.close(false);
        this.deps.requestRelocate(row, this.rowEntries);
      });
    }
    wrap.append(el);
    // 当前 vault 那一行**不渲染**移除钮（spec「当前项没有移除入口」）：隐藏只是呈现，后端
    // `vault_remove` 按稳定 id 拒绝才是防线（IPC 可被任意调用）。失效行同样有——它是清理
    // 失效项这个主用例的落点。
    let del: HTMLButtonElement | null = null;
    if (!current) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "vault-row-del";
      remove.setAttribute("aria-label", REMOVE_LABEL(row.name));
      remove.title = REMOVE_LABEL(row.name);
      remove.tabIndex = -1;
      remove.textContent = "×"; // i18n-exempt: glyph（乘号图形，非文案）
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        this.enterConfirm(wrap, row, el, remove);
      });
      wrap.append(remove);
      del = remove;
    }
    // 视图登记放在移除钮建好之后：键盘删除入口要用同一对 wrap / del 进入确认态。
    const view = { row, wrap, top, marker: null as HTMLElement | null, del };
    this.rowViews.set(el, view);
    this.applyRowActivity(el, view);
    return wrap;
  }

  /** 单行的活动标记施加（唯一实现：`renderRow` 建行与订阅回调的就地更新共用一份）。
   *
   *  - 非当前、可用、状态非空 ⇒ 建 / 更新 `span.vault-row-activity` 并把状态词写进行 `title`；
   *  - 其它情形（空闲 / 当前行 / 失效行）⇒ 移除可能残留的节点与 `title`（行由非当前变当前时
   *    不得留痕）。 */
  private applyRowActivity(
    button: HTMLButtonElement,
    view: { row: VaultListEntry; top: HTMLElement; marker: HTMLElement | null },
  ): void {
    const current = view.row.id === this.currentId;
    const state = view.row.available && !current ? this.deps.activityOf(view.row.path) : null;
    const kind = state === null ? "idle" : activityKind(state);
    if (kind === "idle") {
      if (view.marker !== null) {
        view.marker.remove();
        view.marker = null;
      }
      button.removeAttribute("title");
      return;
    }
    if (view.marker === null) {
      const marker = document.createElement("span");
      marker.className = "vault-row-activity";
      marker.setAttribute("aria-hidden", "true");
      view.top.append(marker);
      view.marker = marker;
    }
    view.marker.dataset.activity = kind;
    const key = state === null ? null : activityStatusKey(state);
    button.title = key === null ? view.row.name : `${view.row.name} · ${t(key)}`;
  }

  /** 活动记录跃迁时的就地更新：只遍历**当前这份行 DOM**（≤ 注册表条目数），不重新拉取列表、
   *  不重排、不改游标；浮层关闭时零 DOM 工作。 */
  private refreshActivity(): void {
    if (!this.open) return;
    for (const [button, view] of this.rowViews) this.applyRowActivity(button, view);
  }

  /** 行内两步确认（M646，与 M406 会话删除同一套语汇）：把行壳的两个子元素换成「确认句 +
   *  移除 + 取消」三个兄弟。
   *
   *  确认态**不参与键盘游标**：任何 `render()`（输入筛选、列表刷新、`onVaultLoaded` 重建）都
   *  重建行，确认态随之丢弃——它只存在于当前这份 DOM，不引入「确认中的行」这个要跨渲染维护的
   *  状态。进入时把切换钮移出 `rows`：它已不在 DOM 里，留着的话 Enter 会照旧请求切换（用户以为
   *  自己在确认，却整窗换了一个 vault）。
   *
   *  确认态的键盘出口有三个，都必须可发现（change fix-selector-ime-aria-nov25）：第二次
   *  `Delete` / `Backspace` 提交；`Esc` 第一次取消（`aria-keyshortcuts` 写在取消钮上）；取消钮
   *  本身可点（`tabindex=-1`，指针可达，且不再是纯键盘的唯一出口）。游标移动同样取消确认
   *  （见 `move`）——确认属于**那一行**，光标挪走就是放弃。 */
  private enterConfirm(
    wrap: HTMLDivElement,
    row: VaultListEntry,
    switchButton: HTMLButtonElement,
    del: HTMLButtonElement,
  ): void {
    // 确认态**唯一**（change fix-selector-ime-aria-nov25 第三轮）：指针仍可能先后对 A、B 两行点
    // ×——先前那份确认先撤掉（该行逐字还原），后进入的替换它。屏幕上因此永远只有一处确认，
    // 「移除」的提交路径（点确认钮 / 第二次 Delete）也只可能有一条。
    if (this.pendingConfirm !== null) this.pendingConfirm.cancel();
    const position = this.suspendRow(switchButton);
    const prompt = document.createElement("span");
    prompt.className = "vault-row-confirm";
    prompt.textContent = REMOVE_CONFIRM(row.name);
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "vault-row-confirm-yes";
    yes.tabIndex = -1;
    yes.textContent = REMOVE_CONFIRM_YES();
    const no = document.createElement("button");
    no.type = "button";
    no.className = "vault-row-confirm-no";
    no.tabIndex = -1;
    // 可发现性：取消钮在 Tab 序列之外，读屏把它读成「取消，Escape」——Esc 撤确认这条键盘出口
    // 因此不是只能从文档得知的口径（aria-keyshortcuts 是声明式提示，真实按键由 onKeydown 处理）。
    no.setAttribute("aria-keyshortcuts", "Escape");
    no.textContent = CANCEL_TEXT();
    const restoreRow = (): void => {
      this.pendingConfirm = null;
      this.rebuild(() => wrap.replaceChildren(switchButton, del));
      this.resumeRow(switchButton, position);
    };
    /** 确认移除（点击「移除」与键盘第二次 Delete / Backspace 共用这一个动作）。 */
    const confirmYes = (): void => {
      // 一次确认只发一次请求：双击 / 连点不该排出第二个移除。`disabled` 在真实 DOM 上就
      // 不再派发 click，这一行是让「只一次」成为处理函数自己的不变量（不依赖浏览器）。
      if (yes.disabled) return;
      this.pendingConfirm = null;
      // 禁用是**浮层自己的 DOM 改动**：持焦钮被禁用时浏览器同样把焦点送回 body 并派发
      // focusout（chromium 实测），走同一条收口（见 rebuild）。
      this.rebuild(() => {
        yes.disabled = true;
      });
      void this.commitRemove(row, position, restoreRow);
    };
    no.addEventListener("click", (event) => {
      event.stopPropagation();
      // 取消逐字还原该行——不重拉列表（列表没变，重拉只会闪一下）。
      restoreRow();
    });
    yes.addEventListener("click", (event) => {
      event.stopPropagation();
      confirmYes();
    });
    this.rebuild(() => wrap.replaceChildren(prompt, yes, no));
    // 键盘的第二次 Delete / Backspace 提交同一个动作、Esc 第一次取消同一个确认：确认态的
    // 按钮都在 Tab 序列之外，纯键盘没有别的出口（见 removeFromKeyboard / onKeydown）。
    this.pendingConfirm = { rowId: row.id, commit: confirmYes, cancel: restoreRow };
  }

  /** 确认后的收口：调装配层移除 → 成功按同一份口径重拉列表；失败把该行还原（人话提示由
   *  装配层给，浮层只恢复行——本模块不写第二份文案）。 */
  private async commitRemove(
    row: VaultListEntry,
    position: SuspendedRow,
    restoreRow: () => void,
  ): Promise<void> {
    try {
      await this.deps.requestRemove(row);
    } catch {
      restoreRow();
      return;
    }
    // 游标锚点：suspendRow 把确认行移出游标空间后 activeIndex 可能是 -1（确认行原本在游标上）
    // ——那时用它的原下标，被移除行下方的行上移到该位置，正好是「原下标位置那一行」。
    await this.reload(this.activeIndex >= 0 ? this.activeIndex : position.index);
  }

  /** 把一行暂时移出键盘游标空间（确认态期间），返回它在 `rows` 里的原下标与「它原本是不是
   *  游标行」。 */
  private suspendRow(row: HTMLButtonElement): SuspendedRow {
    const index = this.rows.indexOf(row);
    if (index < 0) return { index: -1, wasActive: false };
    const wasActive = this.activeIndex === index;
    this.rows.splice(index, 1);
    if (wasActive) {
      this.activeIndex = -1;
      row.classList.remove("is-active");
      row.setAttribute("aria-selected", "false");
      this.input.removeAttribute("aria-activedescendant");
    } else if (this.activeIndex > index) {
      this.activeIndex -= 1;
    }
    return { index, wasActive };
  }

  /** 取消确认：把该行按原下标放回游标空间。原来就是游标行时重新成为游标；游标在别处时
   *  MUST NOT 把视觉游标搬到这一行——取消只撤确认，不改变「现在在哪」（随后可能还有一次
   *  游标移动，见 `move`）。 */
  private resumeRow(row: HTMLButtonElement, position: SuspendedRow): void {
    if (position.index < 0) return;
    const at = Math.min(position.index, this.rows.length);
    this.rows.splice(at, 0, row);
    if (position.wasActive) {
      this.setActive(at);
      return;
    }
    if (this.activeIndex >= at) this.activeIndex += 1;
  }

  /** 重拉列表并按原下标摆放游标（M646 §3.3）：MUST NOT 就地改 `rowEntries`——注册表是唯一
   *  真源。查询串与筛选状态不 reset（`render` 用的是输入框当前值）。 */
  private async reload(anchor: number): Promise<void> {
    if (!this.open) return;
    const token = ++this.openToken;
    let rows: readonly VaultListEntry[];
    try {
      rows = await this.deps.list();
    } catch (e) {
      // 令牌已过期（期间又刷新过 / 浮层收起）：这一次的结果整体丢弃，不报一条过期提示。
      if (token !== this.openToken || !this.open) return;
      this.deps.warn(errorText(e));
      return;
    }
    if (token !== this.openToken || !this.open) return;
    this.render(rows);
    // 游标落在「原下标位置那一行」：被移除行下方的行上移到该位置，连续清理多个失效项时游标
    // 不跳回当前项。列表里当前 vault 一定还在（它不可移除），因此不会是空列表。
    if (anchor >= 0 && this.rows.length > 0) {
      this.setActive(Math.min(anchor, this.rows.length - 1));
    }
  }

  refresh(): void {
    void this.reload(this.activeIndex);
  }

  private subLine(text: string, extraClass?: string): HTMLSpanElement {
    const el = document.createElement("span");
    el.className = extraClass === undefined ? "vault-row-sub" : `vault-row-sub ${extraClass}`;
    el.textContent = text;
    return el;
  }

  private setActive(index: number): void {
    const previous = this.rows[this.activeIndex];
    if (previous) {
      previous.classList.remove("is-active");
      previous.setAttribute("aria-selected", "false");
    }
    this.activeIndex = index;
    const row = this.rows[index];
    if (!row) {
      this.input.removeAttribute("aria-activedescendant");
      return;
    }
    row.classList.add("is-active");
    row.setAttribute("aria-selected", "true");
    // 挂在**持焦点**的输入框上（ARIA 要求 aria-activedescendant 落在焦点元素上）；列表靠
    // `aria-controls` 指认，不再持有该属性。
    this.input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }

  /** 把浮层对到入口下方（左端与入口对齐，右端不越出窗口），纵向**夹在挂点矩形内**。
   *
   *  为什么要夹（M252，Alex 真机反馈 4）：入口（树头部的 `.ft-vault`）在左栏的滚动容器里、
   *  不是 sticky——左栏滚到中部时它的视口矩形整个跑到挂点上方，旧的算式
   *  `anchor.bottom - host.top + 4` 于是给出一个远在窗口之上的负 top，浮层整块落在视口外：
   *  用户看不见列表，也就切不到任何 vault。夹进 [0, 挂点高 - 浮层高 - 边距] 之后：
   *   - 入口在视口内（含部分可见）时，结果与夹之前逐像素一致——正常情形不引入任何位移；
   *   - 入口被滚出视口时浮层贴在视口上沿，列表完整可见、自身可滚（`.vault-list` 的 overflow）。
   *
   *  浮层高度取实测值：常态上限是 CSS 的 60vh；纵向余量比它还小时（窗口很矮 / 入口很靠下）
   *  再把 max-height 压到实测可用空间。写 inline 的 max-height 前先清空一次——否则上一次
   *  打开时留下的压缩值会被当成本次的内容高度量进去（浮层会一直矮着）。 */
  private place(entry: HTMLElement): void {
    const anchor = entry.getBoundingClientRect();
    const host = this.deps.mount.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    // 先回到 CSS 的高度上限再量：inline 的 max-height 是上一次打开的残留（见上）。
    this.popover.style.maxHeight = "";
    const height = this.popover.offsetHeight || 0;
    // 横向：与入口左端对齐，右端不越出挂点（宽度允许溢出左栏，见 style.css 的口径 12）。
    const maxLeft = Math.max(0, host.width - this.popover.offsetWidth - margin);
    this.popover.style.left = `${Math.min(Math.max(anchor.left - host.left, 0), maxLeft)}px`;
    // 纵向：入口下沿起、夹在挂点内（负 top 就是这次要修的那条）。
    const top = Math.min(
      Math.max(anchor.bottom - host.top + gap, 0),
      Math.max(0, host.height - height - margin),
    );
    this.popover.style.top = `${top}px`;
    const room = host.height - top - margin;
    if (height > room) this.popover.style.maxHeight = `${Math.max(0, room)}px`;
  }

  /** 键盘游标（rows 下标）映射回列表行。`rows` 是本次渲染的全部行（含失效行），所以游标停在
   *  失效行上时同样能取到它——`Enter` 的重定位分支依赖这一条。 */
  private activeRow(): VaultListEntry | undefined {
    const el = this.rows[this.activeIndex];
    if (el === undefined) return undefined;
    return this.rowEntries.find((row) => row.id === el.dataset.vault);
  }

  /** Delete / Backspace 的删除语义（纯键盘删除 vault 的唯一入口）。返回是否接管该键。
   *
   *  行切换钮、行尾删除钮与确认态的两个按钮都不进 Tab 序列（见 renderRow / enterConfirm），
   *  纯键盘因此没有指针那条「行 → × → 移除」的路径；这条就地键补上同一套两步确认：
   *   - **焦点必须在筛选输入框上**（`document.activeElement`）：keydown 挂在浮层容器上，Tab 到
   *     「新增 vault…」后按键照样冒泡到这里——那时 Delete / Backspace 是那个控件的原生键，
   *     浮层 MUST NOT 把它读成「删掉某一行的请求」（用户没指着任何一行）；
   *   - 查询为空（非空时这两个键是输入框的编辑键）；
   *   - 确认态在场 ⇒ 第二次按下就是点「移除」（`pendingConfirm.commit`）；
   *   - 其余情形取游标行：**任何非当前行**都可删，可用与失效一样（失效行同样在游标空间里，
   *     见 renderRow）。当前 vault 没有移除入口（行上不渲染删除钮，后端 `vault_remove` 同样按
   *     稳定 id 拒绝），游标停在它上面时 MUST NOT 猜一个「旁边的」行当目标。
   */
  private removeFromKeyboard(): boolean {
    // 焦点不在筛选输入框上时不接管（见上）。
    if (document.activeElement !== this.input) return false;
    // 查询非空 = 用户在编辑筛选串：Delete / Backspace 归输入框，浮层 MUST NOT 抢。
    if (this.input.value !== "") return false;
    if (this.pendingConfirm !== null) {
      this.pendingConfirm.commit();
      return true;
    }
    const el = this.rows[this.activeIndex];
    const view = el === undefined ? undefined : this.rowViews.get(el);
    if (el === undefined || view === undefined || view.del === null) return false;
    this.enterConfirm(view.wrap, view.row, el, view.del);
    return true;
  }

  /**
   * 浮层的导航声明（交给共用 helper `bindPopupNav`，change propose-popup-nav-contract-dec11）：
   * ↑↓ ≡ ⌃N/⌃P、Enter、Esc ≡ ⌃G、组合期让路都在 `src/popup-nav.ts`，本文件不再有第二份游标移动。
   * 本浮层自己的三件事经声明字段接入，行为口径一字不改：
   *  - `blocks`：筛选输入框的 IME 确认窗（WebKit end-first 序，text-input-faces T4）；
   *  - `beforeMove`：游标移动取消确认态（change fix-selector-ime-aria-nov25）——确认属于**那一行**，
   *    用户把游标挪走就是放弃；留着它的话下一次 Delete / Backspace 删的是「刚才确认过的行」，而不是眼下
   *    游标指着的这一行，是最贵的一类误删。先取消再移动：取消把该行按原位放回，位移从那里算起；
   *  - `preempt`：确认态在场时 Esc / ⌃G **只撤确认**（第一次按下）。准入与窗口兜底同一份
   *    （`isCloseKey`：组合期与带修饰键的口径逐字一致）。这一步不能下沉到 `escapeRouter`：它关层后无条件
   *    把该层移出栈，撤确认与关层必须是两次独立的按键。**层栈顶**判据（同 bindings-panel / settings-panel
   *    的既有准入）：别的层（后开的 hover 提示等）在本浮层之上时，这一拍归路由——先关栈顶，MUST NOT
   *    抢着撤确认；栈顶是本层（或栈意外为空）时才轮到确认态；
   *  - `extra`：Delete / Backspace 的纯键盘删除入口（见 removeFromKeyboard）。未接管时不消费：退格仍是输入框的编辑键。
   *
   * ⌘A 不在此列（change fix-text-input-select-all-nov26）：全选由统一键位层的 `editor.select-all`
   * （`inputHosts` 附加面）落到筛选框本身，浮层 MUST NOT 再写一份就地 `input.select()`。
   */
  private navSpec(): PopupNavSpec {
    return {
      count: () => this.rows.length,
      cursor: () => this.activeIndex,
      setCursor: (index) => this.setActive(index),
      blocks: (event) => this.ime.blocks(event),
      beforeMove: () => {
        if (this.pendingConfirm !== null) this.pendingConfirm.cancel();
      },
      preempt: (event) => {
        const topLayer = escapeRouter.top();
        if (
          this.pendingConfirm !== null &&
          (topLayer === null || topLayer.id === ESCAPE_LAYER_ID) &&
          isCloseKey(event)
        ) {
          event.preventDefault();
          this.pendingConfirm.cancel();
          return true;
        }
        return false;
      },
      accept: () => {
        const row = this.activeRow();
        if (row === undefined) return false;
        if (!row.available) {
          this.close(false);
          this.deps.requestRelocate(row, this.rowEntries);
        } else if (row.id === this.currentId) {
          this.close(); // 切到自己没有语义：只收起浮层，不做一次无谓的重载
        } else {
          this.close(false);
          this.deps.requestSwitch(row);
        }
        return true;
      },
      extra: (_event, token) => (token === "Delete" || token === "Backspace") && this.removeFromKeyboard(),
      // 指针真实移动接管游标（change popup-nav-pointer-cursor-dec16）。按行外壳匹配：行右侧的删除钮不在
      // `.vault-row` 里、却在行的视觉范围内，指针走到 × 上仍是「在这一行上」。失效行（aria-disabled）属游标空间，
      // 照常接管；游标移动前的 `beforeMove` 取消确认态，与键盘移动同口径。
      pointerTarget: (target) =>
        pointerRowIndex(
          target,
          this.rows.map((row) => row.parentElement),
          ".vault-row-wrap",
        ),
    };
  }
}

// ---------------------------------------------------------------------------
// 装载指示（M252，Alex 真机反馈 2）：标题栏右段的**无文案**转圈
// ---------------------------------------------------------------------------

/** 装载指示的读写面。`begin` / `end` 成对使用；未配对的 `end` 是 no-op。
 *
 *  两个使用面（第二个是 M283 加的）：**装载窗口**（装载本身与它之后的会话恢复各算一次）
 *  与**「保存并切换」的写盘窗口**（切换门在写盘前起、写盘后收）。两者共用同一个引用计数，
 *  因此切换流程里「写盘 → 装载 → 恢复」三段是连续在场的一个窗口，中间不闪。 */
export interface VaultLoadingIndicator {
  /** 一次窗口开始（可叠：写盘、装载、会话恢复各算一次，见上面的说明）。 */
  begin(): void;
  /** 一次窗口结束。没有在途窗口时是 no-op。 */
  end(): void;
}

/** 建立装载指示：`host` 末端追加一个转圈元素（标题栏右段、产品标识块右侧）。
 *
 *  口径与来由（设计依据见 openspec/changes/vault-switch-feedback/design.md）：
 *   - **无文案**：只有一圈旋转的描边，不新增任何用户可见文本，也不给读屏名（文案 deck 是单一
 *     来源，本指示不对应其中任何一条；由此带来的可访问性缺口记在该 change 的「已知边界」）。
 *   - **常态 `hidden`**（`display:none`）：不占宽度、不影响标题栏任何既有元素的排布——空闲态
 *     的像素与基线逐像素不变（起停期间才有像素变化）。
 *   - **引用计数而非布尔**：指示覆盖「保存并切换的写盘段 + 打开目标 vault + 装载后的会话恢复」
 *     三段（M283 起第一段也计入），而它们都在同一批微任务链上——用户在一次恢复途中再切一次时
 *     两段会叠，计数保证前一段结束时不会把后一段的指示一并撤下（后一段的总时长才是用户感知的等待）。
 *   - 元素落在标题栏的拖拽区内，**不挂任何事件监听**（REVIEW.md 「标题栏 preventDefault」条：标题栏内元素的
 *     监听会静默打断窗口拖拽，本元素没有交互面，也就不需要监听）。 */
export function createVaultLoadingIndicator(host: HTMLElement): VaultLoadingIndicator {
  const el = document.createElement("span");
  el.className = "vault-loading";
  // role=progressbar：转圈本身就是「不确定进度」的指示，用它保住 AT 面的语义。**不给读屏名**
  // （无文案口径）——代价与边界见 change design 的「已知边界」。
  el.setAttribute("role", "progressbar");
  el.hidden = true;
  host.append(el);
  let pending = 0;
  return {
    begin(): void {
      pending += 1;
      el.hidden = false;
    },
    end(): void {
      if (pending === 0) return;
      pending -= 1;
      if (pending === 0) el.hidden = true;
    },
  };
}
