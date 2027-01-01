import { createShell } from "./shell";
import { tableExtendGate } from "./table-extend";
import { createEditor } from "./editor";
import { isDocSession, setTableEditNotice, textModeOf } from "./editor";
import type { EditorHandle, EditorSession } from "./editor";
import { linkSuggestionIsOpen, linkSuggestionIsSettling } from "./link-suggest";
import { isImeKeydown } from "./ime-keys";
import { createImageViewer, imageModelineText } from "./image-viewer";
import type { ImageInfo, ImageViewerHandle } from "./image-viewer";
import type { EditorView } from "@codemirror/view";
import { applyKeyOverrides, BLOCK_SCROLL_CLASS, COMPOSER_TEXT_COMMAND_IDS, coversNativeInputHosts, EDITOR_COMMAND_IDS, isTextEntryHost, KEY_BINDINGS, Keymap, TAB_GOTO_IDS } from "./keys";
import type { CommandId, CommandRunner, CommandRuntime, EditorCommandId, KeyBinding, KeyOverrides } from "./keys";
import { selectAllOf } from "./overlay-select";
import { DEFAULT_SPLIT_RATIO, clampSplitRatio, createDividerDrag, createPaneLayout } from "./pane-layout";
import "./workspace-tips.css";
import { createWorkspaceTips } from "./workspace-tips";
import { createFirstRunClaim } from "./first-run-claim";
import type { DividerDrag, PaneId, PaneKind } from "./pane-layout";
import { DEFAULT_AUTO_INDENT } from "./enter-indent";
import { DEFAULT_FONT_SIZE } from "./typography";
import type { TextScaleDirection, TypographySettings } from "./typography";
import type { EditorMode } from "./bindings/EditorMode";
import { baseName, createFileTree, isTextOpenKind, linkableVaultPaths, openKind, patchFileIndex, shellPlanOf, vaultAbsolutePath } from "./tree";
import type { InlineEditRequest, OpenKind } from "./tree";
import {
  attachmentSemanticName,
  attachmentSemanticUndo,
  configSetUiValue,
  errorMessage,
  fsCreateDir,
  fsCreateFile,
  fsMoveEntry,
  fsListExternalDir,
  fsReadAttachment,
  fsReadExternal,
  fsReadSnapshot,
  fsRenameEntry,
  fsRevealInFinder,
  fsTrashEntry,
  fsWriteAttachment,
  fetchUrlTitle,
  appQuit,
  appDiscardAllQuit,
  documentSetDirty,
  isCommandError,
  onAttachmentNaming,
  onFsEntryChanged,
  onMenuCommand,
  onQuitBlocked,
  onVaultRestoreFinished,
  readingPositionGet,
  readingPositionPut,
  vaultCurrent,
  vaultCancelOpen,
  vaultCommitOpen,
  activeVaultGeneration,
  adoptVaultGeneration,
  vaultList,
  vaultOpen,
  vaultOpenPath,
  vaultRemap,
  vaultRemove,
  vaultRestore,
  vaultSessionGet,
  vaultSessionPut,
  wikilinkRetargetText,
} from "./ipc";
import type { NamingOutcome } from "./bindings/NamingOutcome";
import type { RemovedVault } from "./bindings/RemovedVault";
import type { SemanticNameTask } from "./paste-image";
import { createSaveController, SAVE_GUARD_TOAST_CLASS } from "./save-controller";
import {
  isClosable,
  lifetimeMs,
  mergeKey,
  pickEviction,
  toastKindOf,
  type StackEntry,
  type ToastKind,
  type ToastTone,
} from "./toast-stack";
import { createSaveAllBarrier, initialSaveAllLog } from "./save-all";
import { createQuitDialog } from "./quit-dialog";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getName, getVersion } from "@tauri-apps/api/app";
import { createToc, extractHeadings } from "./toc";
import { createImageLightbox } from "./lightbox";
import { createTableFullscreen } from "./table-fullscreen";
import type { SnapshotActivation } from "./table-fullscreen";
import { createEditorSnapshotActivation } from "./snapshot-activation";
import { createGotoLinePrompt } from "./goto-line";
import { gutterCopyItems } from "./gutter-copy";
import type { GutterCopyRequest } from "./gutter-copy";
import { createGutterCopyMenu } from "./gutter-copy-menu";
import { createQuickOpen } from "./quick-open";
import type { ExternalOpenOutcome } from "./quick-open";
import { createCodeBlockFullscreen } from "./code-block-fullscreen";
import { blockCopyTarget, codeBlockFullscreenTarget, tableFullscreenTarget } from "./preview/livePreview";
import { blockCopyText } from "./preview/block-copy";
import type { BlockCopyRange } from "./preview/block-copy";
import {
  createGuardPromptPresenter,
  createVaultLoadingIndicator,
  createVaultRemapPrompt,
  createVaultSwitcher,
  createVaultSwitchGate,
  samePath,
  vaultGuardText,
  vaultRemovedText,
  vaultRevealPlan,
} from "./vault-switcher";
import type { VaultSwitcherHandle } from "./vault-switcher";
import { createReadingPositionStore } from "./reading-position";
import {
  COPIED_PATH_TOAST,
  COPY_PATH_FAILED_TOAST,
  DIALOG_CANCEL,
  TRASH_CONFIRM_DIR_BODY,
  TRASH_CONFIRM_FILE_BODY,
  TRASH_CONFIRM_OK,
  TRASH_CONFIRM_TITLE,
  createConfirmDialog,
  createRenameEchoGuard,
  createTreeContextMenu,
} from "./tree-menu";
import type { TreeMenuAction, TreeMenuTarget } from "./tree-menu";
// M151：名字听不出归属的三块能力各自的模块（见各处装配点与模块头注释）。
// link-follow（解析缓存 + 链接跟随）、tabs（标签栏 DOM）、bindings-panel（键位查看面板）。
import { createLinkFollow } from "./link-follow";
import { createLinkMenu } from "./link-menu";
import { installModifierState } from "./modifier-state";
import * as navHistory from "./nav-history";
import type { NavPending } from "./nav-history";
import { createTabs, visibleTabsOf } from "./tabs";
import { appendPinsInOrder, applyStoredPins, isPinned, repinAtEnd } from "./tab-order";
import type { DocumentSwitchOptions, TabsHandle } from "./tabs";
import { shouldClaimFocus } from "./focus-claim";
import { createBindingsPanel } from "./bindings-panel";
import { createSettingsPanel } from "./settings-panel";
import {
  WIDTH_SAVE_FAILED_TEXT,
  WIDTH_VALUE_TEXT,
  bindContentWidthRange,
  createContentWidthGesture,
  createHarnessWidthControls,
} from "./content-width";
import type { ContentWidthControls } from "./content-width";
import { createContentWidthPopover } from "./content-width-popover";
import { createCronUi } from "./cron-panel";
import {
  landingDirtyDecision,
  landingModeIsPrompt,
  landingPlan,
  landingUnavailableMessage,
  resolveLandingHeading,
  runLandingOpen,
} from "./cron-landing";
import type { LandingTarget } from "./cron-landing";
import { createCronIcon } from "./cron-icon";
import { CronIndicatorGate, cronRejectionPlan, isCronClickRejection } from "./cron-rejection";
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_HIDDEN_CLASS,
  SIDEBAR_SAVE_FAILED_TEXT,
  SIDEBAR_WIDTH_MIN,
  SIDEBAR_WIDTH_TOKEN,
  clampSidebarWidth,
  clampSidebarWidthForViewport,
  createSidebarDrag,
  sidebarWidthLimit,
} from "./sidebar-width";
import { createTitlebarIdentity } from "./modeline";
import {
  THEME_INDICATOR_LABEL,
  THEME_SAVE_FAILED_TEXT,
  currentTheme,
  nextTheme,
} from "./theme";
import {
  LINE_NUMBERS_INDICATOR_LABEL,
  LINE_NUMBERS_SAVE_FAILED_TEXT,
  currentLineNumbers,
  nextLineNumbers,
} from "./line-numbers";
import {
  currentLanguage,
  errorText,
  formatNumber,
  languageTag,
  nextLanguage,
  onRelabel,
  runRelabels,
  t,
  tPlural,
} from "./copy";
import type { Language } from "./copy";
import { cronNoticeText, cronNoticeTone } from "./copy";
import { createStartupGate, ensureCronVaultWith } from "./cron-vault";
import type { CronNoticePayload } from "./copy";
import { invalidateMermaidTheme } from "./preview/mermaid";
import { logEvent, sampleCallback } from "./diagnostics";
import { consumeConfigSnapshot } from "./config-handoff";
import { startupSurface } from "./startup-surface";
import type { FsEntry } from "./bindings/FsEntry";
import type { UiTheme } from "./bindings/UiTheme";
import type { VaultInfo } from "./bindings/VaultInfo";
import type { VaultStatus } from "./bindings/VaultStatus";
import type { VaultListEntry } from "./bindings/VaultListEntry";
import { extensionOf, codeLanguageOfPath, isEditablePath, mimeTypeOf, resolveByNameUnique } from "./preview/attachments";
import { openSearch, openSearchReplace } from "./search";
import { createHarnessPanel } from "./harness-panel";
import { createVaultActivityStore } from "./harness-activity";
import { createSessionBook, mergeVaultReading } from "./harness-sessions";
import { escapeDisposition, installEscapeRouter } from "./escape-router";
import type { HarnessBlockFullscreenPort } from "./harness-panel";
import { linkDisposition, linkFlashesAfterOpen, openPathAtLine } from "./harness-path-link";
import type { PathJumpPlan } from "./harness-path-link";
import { duringViewportTransition } from "./scroll-position-view";
import { createQuoteGesture } from "./quote-gesture";
import { productionQuoteImagePorts, quoteImagesFromVault } from "./quote-image";
import type { QuoteImageSource } from "./quote-image";
import type { QuoteCard } from "./quote-card";
import "./style.css";
// 搜索 panel 的样式单列一个文件（M139）：与并行 mission 的 src/style.css 隔离，
// 本 mission 的搜索样式一律放这里。
import "./search-panel.css";
// harness 对话面板的样式同理单列（M303，change add-harness-probe）。
import "./harness-panel.css";
// 设置面板的样式单列一个文件（change add-model-automation-settings-oct24 tasks §5.10）。
import "./settings-panel.css";

/** 最近一次 applyVault 的会话恢复收尾信号（只 resolve 不 reject；change open-file-on-vault-reveal-dec14）。
 *  声明在文件顶部：启动期的 applyVault 早于本文件中段的顶层语句执行，放在中段会撞 TDZ。 */
let vaultRestoreDone: Promise<void> = Promise.resolve();

declare global {
  interface Window {
    /** 仅验收实例：由 vite.config.ts 的 vault-open 驱动调用，内部走 switchToVault 完整链路。
     *  普通 dev / production 不安装（DEV + 验收注入双约束）。 */
    __lumirAcceptanceVaultOpen?: (path: string) => Promise<void>;
  }
}

const app = document.querySelector<HTMLElement>("#app");
if (!app) {
  throw new Error("#app mount point missing");
}

// ---------------------------------------------------------------------------
// 本 change 新增的两条后端命令封装（change vault-open-ignore-set）
//
// **待收编**：按仓内既有分层，所有 command 调用应当经 `src/ipc.ts` 进出（那个文件头写着
// 「所有 command 调用与后端事件订阅经此模块进出」）。本 mission 的 scope 不含 `src/ipc.ts`
// ——与 M127 当年的处境同形（那次封装暂居 `src/save-ipc.ts`，M132 才收编回 ipc.ts，来历记在
// `src/ipc.ts` 的文件头）。照同一条办：两条封装暂居装配层，收编由后续 mission 完成。
// 这不是「多开一条通道」：命令名、参数名与后端 `commands.rs` 的定义逐字一致，形态与
// `ipc.ts` 里那三十来条封装完全同构。
// ---------------------------------------------------------------------------

/** 按需枚举一个目录的**一层**条目（后端 `fs_scan_dir`）：文件树展开惰性目录时的唯一取数通道。
 *  失败 reject 人话 `CommandError`（越界 / 不存在 / 不是目录 / 读失败），调用方负责提示。 */
function fsScanDir(dir: string): Promise<FsEntry[]> {
  return invoke<FsEntry[]>("fs_scan_dir", { dir });
}

/** 批量探测一组 vault 相对路径是否存在（后端 `fs_paths_exist`）：返回其中确实存在的那些。
 *  会话恢复与阅读位置共用这一个读口（一次命令、一次往返、N 次 stat）。 */
function fsPathsExist(paths: string[]): Promise<string[]> {
  return invoke<string[]>("fs_paths_exist", { paths });
}

/** 同步原生窗口底色（后端 `window_set_background_color`，M525）：`applyTheme` 的唯一伴生
 *  调用。色值由调用方从计算样式读取（CSS token 是唯一色值真源，本封装不判色值、不持色值表）。
 *  失败 reject 人话 `CommandError`；调用方按合同只降级记录（console 线索），不上屏。 */
function windowSetBackgroundColor(r: number, g: number, b: number): Promise<void> {
  return invoke<void>("window_set_background_color", { r, g, b });
}

// M1 装配：app-shell 三栏 + 编辑器内核 + 键位框架 + 全类型文件树
//（add-vault-workspace），M20 接上附件链路（add-editor-live-preview）。
// editor.ts 的 EditorHandle 由 editor 波持有，此处只消费，不改其签名。
const shell = createShell(app);

// ---------------------------------------------------------------------------
// 双 pane 装配（M316 建骨架，M317 完成标签级接线）：
// pane-layout 账本管 pane 生命周期、活跃指针与**标签归属**；每个 pane 一个 createEditor 实例
//（design §4「createEditor 双实例化」）。
//   - 账本既做 **pane 级**操作（split / close / activate），也做**标签级**归属登记
//    （openTab / closeTab / moveTab）。标签归属的对齐口径是 `reconcilePaneLedger`（M317 接线）：
//     账本按**对象引用**持有各实例的 EditorSession，与实例会话表对账（同一对象、path 活读），
//     装配层不另存第二份归属清单（REVIEW.md 「同一语义两处真源」条）。跨 pane 移动标签走 `moveSessionToPane`
//    （账本 moveTab + 源实例 closeSession + 目标实例 adoptSession，state 整体迁移不重建）；
//   - 「哪个会话在哪个 pane」的**现查**入口仍是 `paneEntryOfSession`（按实例会话表查，与账本
//     对账同源、互为兜底）；
//   - 既有消费者（保存链路 / toc / link-follow / 栏宽拖拽 / 浮层群 / 命令表）拿到的仍是
//     一个 EditorHandle——下面这份**复合句柄**：写类口径广播到全部 pane（能力一份值管
//     全部实例，与单实例时代语义一致），读类与动作类解析到**活跃 pane**，会话级操作按
//     属主 pane 路由，`sessions()` 给并集（退出守卫 / 会话落盘 / watch 处置因此结构上
//     免费成立）。
// ---------------------------------------------------------------------------

/** 一个 pane 的装配记录：DOM 槽（编辑器挂载元素 + 标题栏标签槽）与实例句柄。
 *  harness pane 无编辑器实例：handle 是 harness 分支（focus 落 composer），emptyEl 为 null、
 *  tabs 恒 undefined，标题栏槽 = 面板的 harness 段（seg）。 */
interface PaneAssembly {
  mountEl: HTMLElement;
  stripEl: HTMLElement;
  handle: PaneHandle;
  /** 空工作区表面（change make-no-tab-empty-workspace-nov28）：mountEl 内常驻的全 pane
   *  表面，`hidden` 切换在场 / 离场——唯一写点是 `renderAllTabStrips` 的
   *  `updateEmptyWorkspace`（标签集合 / 首启 tips / notice 状态都汇到那里）。
   *  harness pane 无此元素（null）——空工作区条款只适用文档 pane。 */
  emptyEl: HTMLElement | null;
  /** 该 pane 的标签条实例；root pane 在下方 tabs 装配块就位，pane B 在 split 时就位。 */
  tabs: TabsHandle | undefined;
  /** 该 pane 的图片查看面（M629）：**惰性建立**——首次有图片标签成为该 pane 的前台时才建，
   *  从未打开过图片的 pane 恒为 undefined（打开文档的路径上零新增 DOM）。 */
  imageViewer?: ImageViewerHandle;
  /** 该 pane 的订阅与监听的退订函数（disposePaneHandle 时整批跑掉）。 */
  unsubs: Array<() => void>;
}

/** pane 句柄的判别联合（ADR 0008 Decision 1：pane 承载文档标签组 或 harness 面板）。
 *  账本只持有不解释；装配层按 kind 分支消费。 */
type PaneHandle =
  | { kind: "doc"; editor: EditorHandle }
  | { kind: "harness"; focus(): void };

/** 全部 doc pane（账本 panes() 里 kind === "doc" 的那些）。harness pane 不参与
 *  编辑器广播 / 会话并集 / 快照入盘。 */
function docPanes() {
  return paneLayout.panes().filter((pane) => pane.handle.kind === "doc");
}

/** 「当前文档表面」的解析入口：活跃 pane 是 doc 就用它，否则（活跃是 harness pane）
 *  退回唯一的 doc pane。modeline / toc / 保存链路 / 上下文组装的「当前 TAB」因此恒指
 *  文档 pane——harness pane 持焦时这些读数不漂移（HP1 口径，与 M317「面板持焦不改
 *  pane 归属」同族）。 */
function activeDocPane() {
  const active = paneLayout.active();
  return active.handle.kind === "doc" ? active : docPanes()[0];
}

/** 活跃 doc pane 的编辑器句柄（editor 复合句柄的全部读类 / 动作类解析入口）。 */
function activeEditor(): EditorHandle {
  const pane = activeDocPane();
  return (pane.handle as { kind: "doc"; editor: EditorHandle }).editor;
}

/** 当前标签的顶行（1-based）：per-tab 历史的「离开位置」捕获口（change
 *  unify-document-navigation-dec06）。只在该 pane 的前台会话上调用——后台会话没有自己的视口。
 *  读不到（视图未就绪 / 没有可见范围）返回 undefined；entry 因此只存「可用」的位置。 */
function historyLineOf(session: EditorSession): number | undefined {
  const entry = paneEntryOfSession(session);
  if (entry === undefined || entry[1].handle.kind !== "doc") return undefined;
  const handle = entry[1].handle.editor;
  if (handle.activeSession() !== session) return undefined;
  const range = handle.view.visibleRanges[0];
  if (range === undefined) return undefined;
  return handle.view.state.doc.lineAt(range.from).number;
}

const paneAssemblies = new Map<PaneId, PaneAssembly>();

/** 把焦点交给某个 doc pane 的**入口**（change make-no-tab-empty-workspace-nov28）：
 *  首启 / 空工作区 ⇒ 静态 tips region（tabindex=-1，不进 Tab 序，也不冒充按钮）；
 *  有文档 ⇒ 正文的 `focusPreservingReadingPosition()`（M280 口径不变）。
 *  所有「交还焦点给文档 pane」的路径都走这里。 */
function focusDocPaneEntry(paneId: PaneId): void {
  const assembly = paneAssemblies.get(paneId);
  if (assembly !== undefined && assembly.handle.kind === "doc") {
    if (tipsCoversPane(assembly)) {
      firstRunTipsEl?.focus();
      return;
    }
    if (assembly.emptyEl !== null && !assembly.emptyEl.hidden) {
      assembly.emptyEl.focus();
      return;
    }
    assembly.handle.editor.focusPreservingReadingPosition();
    return;
  }
  activeEditor().focusPreservingReadingPosition();
}

/** 活跃 doc pane 的入口焦点（各浮层 / 面板关闭后的统一交还口）。 */
function focusActiveDocPaneEntry(): void {
  focusDocPaneEntry(activeDocPane().id);
}

// 配置期值的跟踪（新 pane 能力同步的真源）：全部只在文件末尾的配置装配块写一次，
// 运行期没有改它们的命令（与 editor.ts 各自的「装载时喂一次」口径同源）。初值与
// editor.ts 的实例初值逐项对齐——split 发生在配置到达之前时，pane B 因此与 root pane
// 同口径。折行 / 排版 / 栏宽不在这里跟踪：它们是运行期口径，split 时从既有 pane
//（donor）的只读快照现取（运行期步进后的当前值只有实例记账里有）。
let currentDefaultMode: EditorMode = "md";
let currentAutoIndent = DEFAULT_AUTO_INDENT;
let currentTypography: TypographySettings = {
  fontFamily: null,
  monoFontFamily: null,
  fontSize: DEFAULT_FONT_SIZE,
};
/** wikilink 解析器的当前值（applyVault 更新；新 pane 的注入重放读同一份）。 */
let currentResolver: Parameters<EditorHandle["setWikilinkResolver"]>[0] = null;

/** 编辑器能力注入的注册表（tasks 1.3「能力注入收敛为单一遍历全部 pane 入口」）：
 *  注册即对现存全部 pane 施加，新 pane 在 createPaneHandle 里全量重放——pane B 不靠
 *  调用方记得补注。 */
const editorInjections: Array<(handle: EditorHandle) => void> = [];
function forEachEditor(run: (handle: EditorHandle) => void): void {
  for (const pane of docPanes()) run((pane.handle as { kind: "doc"; editor: EditorHandle }).editor);
}
function injectEach(register: (handle: EditorHandle) => void): void {
  editorInjections.push(register);
  forEachEditor(register);
}

/** 「每个 pane 的 EditorView 本体」的挂钩注册表（M317 tasks 2.1）：与 `editorInjections`
 *  同构——注册即对现存 pane 的视图各挂一次，新 pane 在 `createPaneHandle` 里重放。用于需要
 *  视图对象本身、而不只是 EditorHandle 的消费者（当前唯一是 toc 的 updateListener：
 *  它要挂在**每个** pane 的视图上，才能在该 pane 成为活跃 pane 后捕获它自己的光标 / 滚动）。 */
const viewTrackers: Array<(view: EditorView) => void> = [];
function trackEachView(run: (view: EditorView) => void): void {
  viewTrackers.push(run);
  for (const pane of docPanes()) run((pane.handle as { kind: "doc"; editor: EditorHandle }).editor.view);
}

/** wikilink 解析器的施加（applyVault 唯一调用点）：更新当前值并广播到全部 pane——
 *  新 pane 在 createPaneHandle 里读同一份 currentResolver，两处因此不漂
 *（REVIEW.md 「同一语义两处真源」条）。 */
function applyWikilinkResolver(
  resolver: Parameters<EditorHandle["setWikilinkResolver"]>[0],
): void {
  currentResolver = resolver;
  forEachEditor((handle) => handle.setWikilinkResolver(resolver));
}

/** 编辑器事件订阅的注册表（onReady / onScroll / onDirty / …）：与注入同构——订阅对
 *  现存全部 pane 挂上、新 pane 自动挂上；返回的退订函数从全部 pane 上摘除。 */
const paneSubscribers: Array<(handle: EditorHandle) => () => void> = [];
function onEachEditor(subscribe: (handle: EditorHandle) => () => void): () => void {
  paneSubscribers.push(subscribe);
  const unsubs = docPanes().map((pane) =>
    subscribe((pane.handle as { kind: "doc"; editor: EditorHandle }).editor),
  );
  return () => {
    for (const unsub of unsubs) unsub();
  };
}

// 分隔条比例：内存态真源（初值与钳制区间取自 pane 模块的单一来源）。松手位置写会话文件
// （per-vault 布局即数据，M318 tasks 5.4）；**不复用 `ui.content_width` 全局键**——栏宽是
// 全局偏好、分栏比例是 vault 布局，两个真源各管一层（ADR 0008 Decision 2）。
let splitRatio = DEFAULT_SPLIT_RATIO;
/** 分隔条元素（split 时现建、close 时移除；单 pane DOM 里没有它）。 */
let dividerEl: HTMLElement | null = null;
/** 分隔条拖拽控制器（与 dividerEl 同生命周期；元素移除前先摘监听）。 */
let dividerDrag: DividerDrag | null = null;
/** 分隔条的读屏名（M319，文案 D368）：`role=separator` 需要一句可读的身份，元素在分栏时
 *  现建、close 时移除，因此没有「挂载时写死」的问题；语言切换由下方 onRelabel 重写
 *（design §5.2 的不变量：挂载后无法重写的语言相关文本 MUST NOT 存在）。 */
const SPLITTER_LABEL = (): string => t("D368");

/** 提示条堆叠容器的类名。**必须声明在 `createPaneLayout` 之前**：它在创建根 pane 句柄时就同步调用
 *  createPaneHandle → toastStackOf（pane 装配时建容器），模块级 const 晚于该调用声明会读到 TDZ / 未初始化值。 */
const TOAST_STACK_CLASS = "lumir-toast-stack";
/** cron 提示条堆叠的修饰类名（基础类 `lumir-toast-stack` 之外叠加）。同须早声明：装配期
 *  `installCronToastSync`（在 cronUi 之后立即调用）建空容器时就要读它。 */
const CRON_TOAST_STACK_CLASS = "lumir-toast-stack--cron";
/** 指示钮首次状态闸门（fix-cron-rejection-variant-dec22）：冷启动重放时被拒提示早于首次
 *  cron:state 到达，指示钮仍是初始隐藏态——闸门让提示等首次状态已知再判档，超时兜底不丢提示。 */
const cronIndicatorGate = new CronIndicatorGate();
/** 首次状态等待的兜底上限（ms）；超时后按当时状态上屏。 */
const CRON_INDICATOR_STATE_TIMEOUT_MS = 2000;

const paneLayout = createPaneLayout<EditorSession, PaneHandle>({
  createHandle: (paneId, kind) => createPaneHandle(paneId, kind),
  disposeHandle: (handle) => disposePaneHandle(handle),
});

/** 为一个 pane 建 DOM 槽与句柄（pane-layout 的 createHandle 注入点）。
 *  root pane（恒为 id 1、恒 doc）复用 shell 建好的挂载元素与标签槽——单 pane 像素与 M316 之前
 *  一致（零基线更新判据；change make-no-tab-empty-workspace-nov28 起 mountEl 内多一个常驻
 *  hidden 的空工作区表面，
 *  绝对定位 + hidden，零像素影响）；doc pane B 的挂载元素 / 标签槽 / 分隔条全部现建，
 *  close 时整批移除（见 disposePaneHandle）；harness pane 没有编辑器实例 / 引导 / 标签条——
 *  标题栏槽是面板的 harness 段（seg，面板侧长驻 hidden），面板本体经 attachTo 挂进 mountEl。 */
function createPaneHandle(paneId: PaneId, kind: PaneKind): PaneHandle {
  const rootSlot = paneId === 1;
  const mountEl = rootSlot ? shell.editorPane : document.createElement("div");
  if (kind === "harness") {
    // harness pane（HP1，change move-harness-to-pane-chat-frame）：无 createEditor、无
    // 能力注入 / 事件订阅重放（editor 注册表只覆盖 doc pane）、无空工作区。
    mountEl.className = "editor-pane";
    const divider = document.createElement("div");
    divider.className = "pane-divider";
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-orientation", "vertical");
    divider.setAttribute("aria-label", SPLITTER_LABEL()); // 读屏名（M319，D368）
    wireDividerDrag(divider);
    shell.editorRow.append(divider, mountEl);
    dividerEl = divider;
    const assembly: PaneAssembly = {
      mountEl,
      stripEl: harnessPanel.titlebarSegment(), // 面板已把它插进标题栏（hidden 长驻）
      handle: { kind: "harness", focus: () => harnessPanel.focusComposer() },
      emptyEl: null,
      tabs: undefined,
      unsubs: [],
    };
    paneAssemblies.set(paneId, assembly);
    harnessPanel.attachTo(mountEl);
    // 提示条堆叠容器随 pane 装配建好（live region 先于消息存在）。**必须在 attachTo 之后**：容器要排在
    // 面板内容之后（DOM 序 = Tab 序），否则从 composer 往后 Tab 够不到常驻提示的关闭钮——改前提示条是
    // 显示时才追加到挂载元素末尾，天然在面板之后（persistence-health V9 / V10 守这条）。
    toastStackOf(mountEl);
    return assembly.handle;
  }
  const stripEl = rootSlot ? shell.tabStrip : shell.createTabStrip();
  if (!rootSlot) {
    mountEl.className = "editor-pane";
    const divider = document.createElement("div");
    divider.className = "pane-divider";
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-orientation", "vertical");
    divider.setAttribute("aria-label", SPLITTER_LABEL()); // 读屏名（M319，D368）
    wireDividerDrag(divider);
    shell.editorRow.append(divider, mountEl);
    shell.tabStrip.after(stripEl);
    dividerEl = divider;
  }
  // 图片引用钮是**创建期依赖**（change add-image-quote-to-chat）：装饰层在首帧构建时读它，
  // 创建后注入会为启动文档里已渲染的图片多读一次字节（见 EditorCreateOptions 的注释）。
  const editor = createEditor(mountEl, undefined, undefined, { quoteImage: quoteImageFromImageButton });
  const handle: PaneHandle = { kind: "doc", editor };
  // 空工作区与首启共用同一块静态 tips（Alex 2026-11-28 重设计）：没有 Open / New 按钮。
  // region 以 tabindex=-1 承接焦点，点击与浮层归还都不会落到被覆盖的正文；文件树既有打开 /
  // 右键新建链路不变。root 与动态 pane 只改挂载点，不复制内容。
  const emptyEl = createWorkspaceTips(`workspace-pane-${paneId}`);
  emptyEl.classList.add("pane-empty-workspace");
  emptyEl.hidden = true;
  mountEl.append(emptyEl);
  toastStackOf(mountEl); // 提示条堆叠容器随 pane 装配建好（live region 先于消息存在）
  const assembly: PaneAssembly = { mountEl, stripEl, handle, emptyEl, tabs: undefined, unsubs: [] };
  paneAssemblies.set(paneId, assembly);
  if (!rootSlot) {
    // 新 pane 从一份独立的空工作区占位会话起步（与 root 同形态）：reset 让它的装载 / 就绪
    // 记账从零开始，不继承创建期的任何状态（M851 起初始会话本身已不再预置演示内容）。
    editor.reset();
    // 能力同步：配置期值读装配层跟踪，运行期口径（折行 / 排版 / 栏宽）读既有 pane
    //（donor）的只读快照。排版的两个成员各管一半：applyTypography 把 baseFontSize 锚回
    // 配置档（⌘0 回落语义），syncRuntimeTypography 把运行期步进值对齐进实例记账。
    const donor = (paneLayout.panes()[0].handle as { kind: "doc"; editor: EditorHandle }).editor;
    editor.setMode(currentDefaultMode);
    editor.setWrap(donor.wrapSettings());
    editor.setAutoIndent(currentAutoIndent);
    editor.applyTypography(currentTypography);
    editor.syncRuntimeTypography(donor.typographySettings());
    editor.setContentWidth(donor.contentWidth());
    // 行号开关是全局运行期口径：新 pane 从**唯一运行真源**（`<html data-line-numbers>`）读
    // 当前值，与既有 pane 同口径（MUST NOT 读装配层的跟踪变量——那会是第二处真源）。
    editor.setLineNumbers(currentLineNumbers(document.documentElement) === "on");
    editor.setWikilinkResolver(currentResolver);
  }
  // 能力注入与事件订阅全量重放（注册表口径，见上面几处注册表的注释）。
  for (const inject of editorInjections) inject(editor);
  for (const track of viewTrackers) track(editor.view);
  for (const subscribe of paneSubscribers) assembly.unsubs.push(subscribe(editor));
  // 焦点进入该 pane 的内容区 → 它成为活跃 pane；焦点移去 chrome 不翻指针
  //（pane-layout 的 activate 语义：「移出内容区不调用」）。
  const onFocusIn = (): void => activatePane(paneId);
  mountEl.addEventListener("focusin", onFocusIn);
  assembly.unsubs.push(() => mountEl.removeEventListener("focusin", onFocusIn));
  return handle;
}

/** 归还一个 pane 的句柄（pane-layout 的 disposeHandle 注入点）：摘订阅、销毁实例、拆 DOM 槽。
 *  root pane 的 DOM 槽是 shell 的常驻元素，只销毁实例不拆元素（close 流程恒收动态 pane，
 *  root 槽永不归还——该分支是防御性的）。harness pane 无实例可销毁：面板摘出 DOM
 * （attachTo(null)），段的 hidden 由面板侧随 attach 状态翻。 */
function disposePaneHandle(handle: PaneHandle): void {
  const entry = [...paneAssemblies.entries()].find(([, assembly]) => assembly.handle === handle);
  if (entry === undefined) return;
  const [paneId, assembly] = entry;
  for (const unsub of assembly.unsubs) unsub();
  // 标签条的销毁入口在编辑器之前（change harness-path-link-keep-position-nov23）：闪烁的计时器
  // 与「被闪的是哪个会话」的记账必须随 pane 一起清掉——MUST NOT 依赖「DOM 没了自然就好了」，
  // 否则计时回调会打到已销毁的节点上。root pane 的槽不归还，这一句对它是防御性的幂等清理。
  assembly.tabs?.dispose();
  if (handle.kind === "doc") {
    handle.editor.view.destroy();
  } else {
    harnessPanel.attachTo(null);
  }
  if (paneId !== 1) {
    dividerDrag?.destroy(); // 元素移除前先摘指针监听（元素随后才 remove）
    dividerDrag = null;
    assembly.mountEl.remove();
    assembly.stripEl.remove();
    dividerEl?.remove();
    dividerEl = null;
  }
  paneAssemblies.delete(paneId);
}

/** 活跃 pane 指针的唯一翻转点（焦点进入 / 标签条交互 / 跨 pane 激活共用）：翻完对齐
 *  一次表现层——modeline / 树高亮 / 大纲读的都是活跃 pane 的前台文档。
 *
 *  `options` 只在创建链路的激活链上非空（change focus-created-document-nov23），缺省 =
 *  既有行为（见 `DocumentSwitchOptions`）。 */
function activatePane(paneId: PaneId, options: DocumentSwitchOptions = {}): void {
  if (paneLayout.active().id === paneId) return;
  paneLayout.activate(paneId);
  syncActiveDocument(options);
}

/** 按一个 EditorView 找到它所属 pane 并翻成活跃 pane（M317 2.3 的鼠标路径：事件只带视图，
 *  不带 pane id）。找不到即视图不属于任何在场 pane（防御性），无操作。 */
function activatePaneForView(view: EditorView): void {
  for (const [paneId, assembly] of paneAssemblies) {
    if (assembly.handle.kind === "doc" && assembly.handle.editor.view === view) {
      activatePane(paneId);
      return;
    }
  }
}

/** 一个编辑器句柄所属的 pane（M317 2.9：遮罩的来源 pane）。 */
function paneIdOfHandle(handle: EditorHandle): PaneId | undefined {
  for (const [paneId, assembly] of paneAssemblies) {
    if (assembly.handle.kind === "doc" && assembly.handle.editor === handle) return paneId;
  }
  return undefined;
}

/** 把焦点交还给**指定 pane**（M317 2.9 的遮罩焦点归还例外）：遮罩打开后活跃 pane 可能已经
 *  切换，焦点要还到打开遮罩的那个 pane，而不是机械回当前活跃 pane。指定的 pane 已收起时
 *  （防御性）退化为活跃 doc pane。聚焦会触发该 pane 的 focusin，活跃指针随之翻回来——与「点选
 *  窗口即选中该窗口」一致。 */
function focusSourcePane(paneId: PaneId | undefined): void {
  const pane = paneId === undefined ? undefined : paneLayout.panes().find((p) => p.id === paneId);
  if (pane !== undefined && pane.handle.kind === "harness") {
    pane.handle.focus();
    return;
  }
  const targetPaneId = pane?.id ?? activeDocPane().id;
  const targetAssembly = paneAssemblies.get(targetPaneId);
  if (
    targetAssembly?.handle.kind === "doc" &&
    targetAssembly.emptyEl !== null &&
    !targetAssembly.emptyEl.hidden
  ) {
    // 目标 pane 是空工作区：正文不是焦点落点，直接交还静态 region；下面的选区兜底没有对象。
    focusDocPaneEntry(targetPaneId);
    return;
  }
  const handle = (pane?.handle.kind === "doc" ? pane.handle.editor : undefined) ?? activeEditor();
  const selection = handle.view.state.selection;
  handle.focusPreservingReadingPosition();
  // 浮层关闭、焦点交还编辑器时，浏览器偶尔会把 DOM 选区放到内容区起点并把 CM 的状态同步成
  // caret 0（M650 实测：遮罩里选中过文本时约 1/6 概率，300ms 内落定；CM 的 atElementStart
  // 护栏只挡「聚焦后的第一次 selectionchange」，前置事件会把它让过去）。这里在交还焦点后的
  // 短窗口里按**缺陷签名**兜一次：状态塌到 0 才写回捕获的选区，不覆盖用户的其他选择；
  // 窗口外与正常路径都不动作（`scrollIntoView` 不设，阅读位置不变量不受影响）。
  for (const delay of [0, 50, 150, 300]) {
    setTimeout(() => {
      if (!handle.view.dom.isConnected || !handle.view.hasFocus) return;
      const main = handle.view.state.selection.main;
      if (main.empty && main.head === 0 && !selection.eq(handle.view.state.selection)) {
        handle.view.dispatch({ selection });
      }
    }, delay);
  }
}

/** 活跃 **doc** pane 的标签条实例（harness pane 无标签条；harness 持焦时标签命令族
 *  仍作用于文档 pane）。未就位的唯一窗口是 splitActivePane 里 split() 与标签条创建之间的
 *  同步段——外部调用不可能插进去；缺位即接线错误，就地炸掉（同 pane-layout 的 paneById
 *  口径），不静默当成无操作。 */
function activeTabs(): TabsHandle {
  const assembly = paneAssemblies.get(activeDocPane().id);
  const tabs = assembly?.tabs;
  if (tabs === undefined) throw new Error("main: 活跃 doc pane 的标签条实例未就位"); // i18n-exempt: log
  return tabs;
}

/** 会话属主 pane 的装配记录（真源 = 各实例会话表，见块头注释）。harness pane 无会话表。 */
function paneEntryOfSession(session: EditorSession): [PaneId, PaneAssembly] | undefined {
  for (const entry of paneAssemblies.entries()) {
    const handle = entry[1].handle;
    if (handle.kind === "doc" && handle.editor.sessions().includes(session)) return entry;
  }
  return undefined;
}

/** 在属主 pane 激活一个会话并把活跃 pane 翻过去（不移动标签的场景：会话恢复激活等）。
 *
 *  `options` 沿创建链路的装载透传（change focus-created-document-nov23）：激活阶段的两个
 *  同步点（`activatePane` / `tabs.activateTab` 的注入）都必须在同一拍上知道「浮层被动关闭」，
 *  只改装载收尾挡不住这里的抢焦。 */
function activateSessionInOwnerPane(
  session: EditorSession,
  options: DocumentSwitchOptions = {},
): void {
  const entry = paneEntryOfSession(session);
  if (entry === undefined) return;
  activatePane(entry[0], options);
  entry[1].tabs?.activateTab(session, options);
}

/** 把一个会话**整体迁到**目标 pane（M317 tasks 4.1 / 4.2）：源实例摘除、目标实例接管。
 *  `adoptSession` 迁入的是**原 state 对象**（撤销史 / 语法树 / 选区 / 搜索查询随迁，M317 4.1
 *  已把三处 Compartment 提为模块级共享使之成立），MUST NOT 重建 state、MUST NOT 重新解析。
 *  账本一侧用 `moveTab` 同步归属；目标 pane 成为活跃 pane 且该标签成为其前台。
 *  移动**不制造撤销事件**（没有 dispatch 装载事务，只是 view.setState）。 */
function moveSessionToPane(session: EditorSession, targetPaneId: PaneId): void {
  const owner = paneEntryOfSession(session);
  const target = paneAssemblies.get(targetPaneId);
  if (target === undefined || target.handle.kind !== "doc") return;
  const targetEditor = target.handle.editor;
  if (owner !== undefined && owner[0] === targetPaneId) {
    // 已在该 pane：只激活（幂等分支）。
    activatePane(targetPaneId);
    target.tabs?.activateTab(session);
    return;
  }
  // 账本先动（此时标签已登记在册，reconcile 保证）：moveTab 把归属挪到目标 pane。
  paneLayout.moveTab(session, targetPaneId);
  (owner?.[1].handle as { kind: "doc"; editor: EditorHandle } | undefined)?.editor.closeSession(session); // 源实例摘除（不销毁 state；前台让位给邻居）
  targetEditor.adoptSession(session); // 目标实例接管原 state（不重建）
  // pin 状态随标签走；到达目标 pane 时追加在其 pin 顺序末尾（change add-pinned-tabs-dec19）。
  repinAtEnd(session);
  // 图片会话（M629）：字节归源 pane 的查看面（D3），移动即释放——目标 pane 的查看面按新
  // 落点重读一次。不回落标志的话，目标 pane 的同步点会以为「已装载」而什么都不显示。
  if (!isDocSession(session)) targetEditor.setSessionLoaded(session, false);
  renderAllTabStrips();
  activatePane(targetPaneId);
  targetEditor.activateSession(session); // view.setState(原 state)：撤销史 / 选区 / 滚动随行
  target.tabs?.renderTabs();
  syncActiveDocument();
}

/** 账本对账（M317 标签级接线）：把 pane-layout 的标签账本与各 pane 编辑器实例的会话表对齐。
 *
 *  为什么用「对账」而不是「openTab 作唯一创建通道」：编辑器实例内部也会建会话——`createEditor`
 *  的初始文档、`reset()` 的空文档都是实例内部行为，装配层看不到那些创建点，无法把它们都改道
 *  经 `openTab`。因此账本按**对象引用**与实例会话表对齐（同一 `EditorSession`，`path` 活读），
 *  两边天然不会各存一份归属真源。
 *
 *  对账用 `openTab` 登记（它按 path 判重、登记后不改已有归属——被登记的会话本就只属于当前
 *  pane）、`closeTab` 摘除、`activateTab` 对齐前台；对账过程会翻活跃指针，末尾还原。
 *  每次调用只对**差异**动手，稳态下是 O(panes × tabs) 的纯比较。 */
function reconcilePaneLedger(): void {
  const activeId = paneLayout.active().id;
  for (const pane of paneLayout.panes()) {
    if (pane.handle.kind !== "doc") continue; // harness pane 无实例会话表
    const editor = pane.handle.editor;
    const sessions = editor.sessions();
    for (const tab of [...pane.tabs]) {
      if (!sessions.includes(tab)) paneLayout.closeTab(tab);
    }
    for (const session of sessions) {
      if (paneLayout.paneOf(session) === undefined) {
        // create 只交回既有会话对象本身（对账不新建）；path 此刻已落定，判重键因此正确。
        paneLayout.openTab(session.path, () => session, pane.id);
      }
    }
    const foreground = editor.activeSession();
    if (sessions.includes(foreground)) paneLayout.activateTab(pane.id, foreground);
  }
  paneLayout.activate(activeId); // openTab / activateTab 会翻活跃指针，对账后还原
}

// 首启模式（change add-first-run-onboarding-nov25）的模块级状态。声明放在
// `renderAllTabStrips` 之前：该函数在模块求值早期就会被调用，读取 `firstRunTipsVisible`
// 时不能处在 TDZ。
//
// `firstRunPending` 是启动快照的一次性判定；`firstRunClaim` 在首个 `applyVault` 入口
// 领取（记录 vaultId，后续 applyVault 不覆盖）；`consume` 表示本次启动的 tips 已经出现
// （打开文档后不再回来），`clear` 在首个 applyVault 的恢复收尾清掉 claim。
let firstRunPending = false;
let firstRunCommandsBlocked = false;
// 只清理由**首启路径自己建立**的 #app 隔离：非首启恢复中设置面板可能先把同一个 #app 置为
// inert，启动面撤下时不能替它解除。
let firstRunIsolationActive = false;
let firstRunTipsVisible = false;
let firstRunTipsEl: HTMLElement | null = null;
const firstRunClaim = createFirstRunClaim();

/** 空工作区表面的在场判据与动作状态（change make-no-tab-empty-workspace-nov28）。
 *  在场 = 该 pane 没有带路径标签，且首启 tips / notice 覆盖层没有占位。`hasTabs` 由
 *  `renderAllTabStrips` 传入（同一读数）；notice / tips 的状态变化经 `syncEmptySurfaces`
 *  复用本函数，不复制「有没有标签」的表达式。 */
/** 首启 tips 只覆盖它**实际的宿主 doc pane**（`renderFirstRunTips` 挂在 `shell.editorPane`
 *  = root 的 mountEl）。别的 pane 的空工作区照常显示——全局 flag 只说明 tips 在场，不说明它
 *  盖住了哪个 pane（P2-2：首启收起 harness 再分栏时右 pane 曾是「无 tips、无动作、只读正文持焦」）。 */
function tipsCoversPane(assembly: PaneAssembly): boolean {
  return (
    firstRunTipsVisible &&
    firstRunTipsEl !== null &&
    firstRunTipsEl.parentElement === assembly.mountEl
  );
}

function updateEmptyWorkspace(assembly: PaneAssembly, hasTabs?: boolean): void {
  if (assembly.handle.kind !== "doc" || assembly.emptyEl === null) return;
  const paneHasTabs =
    hasTabs ?? visibleTabsOf(assembly.handle.editor.sessions()).length > 0;
  // notice 只覆盖它当前的宿主 pane（placeNotice 把元素移进 mountEl），别的 pane 的空工作区
  // 照常可用；隐藏的是「被覆盖的那一个」，不是全部。
  const coveredByNotice = !notice.hidden && notice.parentElement === assembly.mountEl;
  const tipsVisible = tipsCoversPane(assembly);
  const emptyVisible = !paneHasTabs && !tipsVisible && !coveredByNotice;
  assembly.emptyEl.hidden = !emptyVisible;
  // 被 tips 覆盖的编辑器不是文档表面：同时移出 Tab 序、程序焦点与读屏树；有文档后同一
  // 同步点恢复。inert 比仅改 tabindex 更强，杜绝「程序 focus 隐藏 cm-content」的旁路。
  assembly.handle.editor.view.dom.inert = emptyVisible || tipsVisible;
}

/** notice / tips 状态变化后重算全部 pane 的空工作区在场（幂等；不重跑标签重绘与 gutter）。 */
function syncEmptySurfaces(): void {
  for (const assembly of paneAssemblies.values()) updateEmptyWorkspace(assembly);
}

/** 全部 pane 的标签槽各重画一遍（dirty 跃迁 / 同步点）：dirty 点是逐标签的，
 *  后台 pane 的标签条也要跟着变。harness pane 显式跳过——它没有标签条 / 空工作区 / 编辑器
 *  可编辑性，「无标签即空工作区」条款只适用文档 pane（它的 composer 是合法输入落点，
 *  change move-harness-to-pane-chat-frame tasks 1.3）。 */
function renderAllTabStrips(): void {
  for (const assembly of paneAssemblies.values()) {
    if (assembly.handle.kind !== "doc") continue;
    const editor = assembly.handle.editor;
    assembly.tabs?.renderTabs();
    // 「有没有标签」是空工作区 / 行号 / 可编辑性的**同一读数**：标签条 visibleTabsOf 的口径
    // （有带路径的会话才算标签），不读账本（账本会登记 path=undefined 的空会话）。
    // 标签集合（开 / 关 / 移动经 syncActiveDocument）、首启 tips 与 dirty 全部汇到这个唯一写点。
    const hasTabs = visibleTabsOf(editor.sessions()).length > 0;
    // 行号 gutter 的 per-pane 输入（change fix-no-tab-empty-state-nov27）：无带路径标签的文档
    // pane 不显示行号（含 ⌥G 临时 gutter）。判据合成在 src/line-numbers.ts 的 `gutterVisible`
    // （唯一来源），这里只负责把值喂进去。
    editor.setPaneHasTabs(hasTabs);
    const foreground = editor.activeSession();
    // 结构性只读的两个来源：无路径的空工作区占位会话（change
    // make-no-tab-empty-workspace-nov28）与**该 pane 的**首启 tips 在场（change
    // add-first-run-onboarding-nov25）。输入拒收由 `setSessionEditable` 的 editable 维度承担；
    // 空工作区从 makeSession 起就不可编辑，这里是同一口径的运行期重算（打开文档后按路径复原）。
    // tips 判据按宿主 pane 收窄：全局 flag 不把别的 pane 的正文一并标成结构只读。
    const structuralReadOnly = foreground.path === undefined || tipsCoversPane(assembly);
    editor.setSessionEditable(
      foreground,
      !structuralReadOnly && isEditablePath(foreground.path),
      structuralReadOnly,
    );
    updateEmptyWorkspace(assembly, hasTabs);
  }
}

/** 每 pane 一个标签条实例（tabs per-pane，tasks 分组 3）：createTabs 的 editor / mount
 *  都传该 pane 自己的，会话子列表与标签槽因此天然 per-pane（模型就是实例会话表，
 *  不另存清单）。用户与该 pane 标签条的交互（点标签 / 关标签）同时把活跃 pane 翻过去——
 *  窗口级命令（⌘W / ⌃⇥ / ⌘1–9 / 右键菜单）作用于活跃 pane 的标签条（已裁形态）。 */
function createPaneTabs(paneId: PaneId, handle: EditorHandle, stripEl: HTMLElement): TabsHandle {
  const raw = createTabs({
    editor: handle,
    mount: stripEl,
    // 菜单挂点取 app-shell 根：标签栏是横向滚动容器（.tabstrip 的 overflow-x: auto），
    // 菜单挂进去会被它裁掉——与文件树菜单、vault 浮层同一条理由。
    overlayMount: shell.root,
    // 适配一层：tabs 只关心「选没选出口」，不关心 tone；tone 固定 neutral（关标签确认是
    // 警告语气，不是成功态）。
    toast: (text, actions, sticky, onDismiss) => {
      toast(text, actions, sticky, "neutral", onDismiss);
    },
    saveCurrent: () => {
      editor.flushDeferredUrlTitle();
      return save.save();
    },
    // 「放弃修改并关闭」这条出口不产生 dirty 跃迁（会话直接被摘掉），备份得由它显式清除。
    forgetBackup: (path) => save.forgetBackup(path),
    isBackupFailed: (path) => save.isRecoveryFailure(path),
    invalidateResolve: () => linkFollow.invalidate(),
    showEditor: () => showEditor(),
    syncActiveDocument: (options) => syncActiveDocument(options),
    // 「关闭全部标签」把标签全关完后没有标签可归还焦点：交给该 pane 的入口（有文档 → 正文；
    // 空工作区 → 静态 region），见 focusDocPaneEntry（M280 口径：不裸 view.focus()）。
    focusEditor: () => focusDocPaneEntry(paneId),
    // 标签条交互（点标签 / 点关闭钮）先把这个 pane 翻成活跃 pane（M329，bug 1）。调用点在
    // tabs.ts 的交互漏斗里（它的 DOM 监听自己绑），**不是**在这里覆写对外方法——覆写挡不住
    // DOM 点击路径，那正是「点非活跃 pane 的标签不装载内容」的成因。
    activatePane: (options) => activatePane(paneId, options),
    isActivePane: () => activeDocPane().id === paneId,
    // 树是下面 `let tree` 绑定的单例，赋值在 createPaneTabs 首次调用之后——闭包在动作
    // 发生时读，装配期不读，因此没有时序问题（与 M149 起就有的那条注释同款模式）。
    revealInTree: (path) => tree.revealPath(path),
    // vault 外只读标签的右键首项：用后端 canonicalize 后的真实路径解析文件所属的已注册
    // vault → 复用既有切换门（dirty 时保存 / 放弃 / 取消三出口）→ 切换成功后才在目标 vault
    // 的树里定位。判定与落点全在装配层，标签模块只转发会话（它没有注册表，也不该有第二条
    // 切换通道）。
    switchToVaultAndReveal: (session) => void switchToVaultAndReveal(session),
    keepMountWhenEmpty: () => paneLayout.isSplit(),
  });
  return raw;
}

/** 分隔条拖拽的接线（控制器本体在 src/pane-layout.ts，可脱浏览器单测）：指针每移一次实时
 *  重排（比例内存态，钳 `[SPLIT_RATIO_MIN, SPLIT_RATIO_MAX]`），**松手写盘一次**——写本 vault
 *  的会话文件（per-vault 布局即数据，M318 tasks 5.4），MUST NOT 复用 `ui.content_width`。
 *  拖拽全程只改比例与布局样式，不碰文档 / 撤销栈 / dirty（控制器依赖面里没有编辑器，
 *  见 `createDividerDrag` 的说明）。 */
function wireDividerDrag(divider: HTMLElement): void {
  dividerDrag = createDividerDrag({
    divider,
    measure: () => {
      const rect = shell.editor.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    },
    apply: () => applySplitRatio(),
    getRatio: () => splitRatio,
    setRatio: (ratio) => {
      splitRatio = ratio;
    },
    onCommit: () => {
      // 松手才排期落盘：拖拽过程零写盘请求（防抖窗口在 store 里）。switcher 在下面才建，
      // 但本回调只在拖拽发生时跑，那时它已就位（与 createPaneTabs 里 `tree` 的同一模式）。
      void switcher.sessionChanged();
    },
  });
}

/** 分隔条比例的施加：pane 挂载元素的 inline flexGrow 取 splitRatio（比例的唯一作用点）；单 pane
 *  时清空 inline 样式，回落 CSS 默认——几何与 M316 之前逐像素一致。
 *  本函数**不读布局**：拖拽每次 pointermove 都走这里，同步读矩形会在每次移动上多一次强制布局。
 *  标题栏两槽随后由 titlebarSlotObserver 对齐（左 pane 宽度变了 ⇒ 布局后、绘制前回调）；
 *  分栏开合这类结构变化由 applySplitChrome 同步对齐一次。
 *  细节：doc 标签槽的 margin-right（M257 的单 pane 间距）在分栏态归零——视觉间距由右槽
 *  自身的 padding-left 承担。 */
function applySplitRatio(): void {
  const split = paneLayout.isSplit();
  for (const [index, assembly] of [...paneAssemblies.values()].entries()) {
    if (!split) {
      assembly.mountEl.style.flexGrow = "";
      assembly.stripEl.style.flex = "";
      assembly.stripEl.style.marginRight = "";
      continue;
    }
    assembly.mountEl.style.flexGrow = String(index === 0 ? splitRatio : 1 - splitRatio);
    if (assembly.handle.kind === "doc") assembly.stripEl.style.marginRight = "0";
  }
}

/** 标题栏两槽与 pane 分隔条的对齐（change fix-titlebar-slot-align-jan01）：左槽宽 = 分隔条
 *  hairline 中线 − 左槽起点（traffic 区右缘），右槽吃满余下宽度，于是右槽左缘**恒落在
 *  hairline 中线上**。
 *  为什么量而不按比例算：旧做法让两槽与两 pane 挂同一份 flexGrow，但两边的参与者不同——
 *  pane 行里有分隔条（净占 1px），标签槽各带 6px padding-left（flex-basis 0 时 padding 不参与
 *  按比例分配），侧栏收起时 traffic 区按内容取宽（约 159px）而网格首列归 0。于是偏差随比例
 *  变化（0.3 时 +1.7px、0.72 时 −2.9px）；侧栏收起时偏差约为 traffic 宽 ×（1 − 比例）——
 *  1:1 时约 80px、0.72 时约 42px；与窗口宽度、DPR 无关。
 *  分隔条的实测位置是唯一真源，不再有第二份「按比例推算」的几何。
 *  已知边界：左槽是 border-box，宽度不会小于它的 6px padding-left。分隔条距 traffic 区右缘
 *  不足 6px 时（只在侧栏收起且窗口很窄时出现）左槽不能再窄，该域不保证对齐。 */
function alignTitlebarSlots(): void {
  const assemblies = [...paneAssemblies.values()];
  if (!paneLayout.isSplit() || assemblies.length < 2 || dividerEl === null) return;
  const [left, right] = assemblies;
  const slotStart = shell.titlebarTraffic.getBoundingClientRect().right;
  const divider = dividerEl.getBoundingClientRect();
  const boundary = divider.left + divider.width / 2;
  left.stripEl.style.flex = `0 0 ${Math.max(0, boundary - slotStart)}px`;
  right.stripEl.style.flex = "1 1 0px";
}

/** 标题栏两槽对齐的几何变化源（回调在布局后、绘制前执行，不在事件处理里强制布局）：
 *  - 左 pane 挂载元素（root pane 恒在左）：分隔条拖拽、窗口宽、侧栏宽度与收起都会改它的宽度；
 *  - traffic 区：侧栏收起时按内容取宽，产品标识块装载或换语言后会变宽，而 pane 行不动。
 *  回调只写标题栏槽的 flex，不改被观察元素的尺寸，不会自激。 */
const titlebarSlotObserver = new ResizeObserver(() => alignTitlebarSlots());
titlebarSlotObserver.observe(shell.editorPane);
titlebarSlotObserver.observe(shell.titlebarTraffic);

/** 分栏态的 chrome 切换：右簇退让（harness toggle 钮隐藏——HP1 后双 pane 恒含 harness，
 *  退让对象只剩这颗钮；产品标识块已移位 traffic 灯区、不再随 split 退让，modeline.ts 的
 *  setSplitRetreat 随本 change 移除）+ 两槽比例 + 标签槽重画。 */
function applySplitChrome(): void {
  const split = paneLayout.isSplit();
  harnessPanel.setChromeRetreat(split);
  applySplitRatio();
  renderAllTabStrips();
  // 分栏开合是结构变化（槽与分隔条刚进出 DOM）：同步对齐一次，首帧即对齐，不等观察回调。
  alignTitlebarSlots();
}

/** 自动分栏的默认宽度比（harness:文档 = 1:1，Alex 2026-10-10 裁决；原 1:2 系 2026-10-05
 *  裁决，本 change 按新裁决改为 1:1，与双文档 pane 的 DEFAULT_SPLIT_RATIO 取值对齐）——
 *  splitRatio 记文档侧占比，1/2 即两 pane 等宽。
 *  只在「本 vault 无存储比例」时生效（design §7）；恢复路径置 storedRatioApplied。 */
const HARNESS_DEFAULT_DOC_RATIO = 1 / 2;
/** 本 vault 是否已有存储的比例值（恢复路径置真；切 vault 复位）。 */
let storedRatioApplied = false;

/** 把 pane 布局设成存储的形状（恢复路径的当帧一步，M318 tasks 5.3；HP1 扩展 harness 位）：
 *  - `count` 为 **doc** pane 数（1 或 2）；`harnessPane` 为 true 时旁侧 pane 恢复成 harness
 *    （面板在场；会话内容不持久化，恢复出空会话——ADR 0008 Decision 6 的 Phase 2 消费）；
 *  - 存储是分栏而当前是单 pane → 补一次 split；存储是单 pane 而当前在分栏 → 收拢
 *    （切换 vault 时上一次的分栏拓扑不会残留到新 vault）；
 *  - 比例钳进合法区间后施加；`hasStoredLayout` 记本次是否真有存储值（默认宽度比的生效门）。
 *  已是目标形态时不动（不重复 split / 不无辜收起）。 */
function applyStoredLayout(
  count: number,
  ratio: number,
  harnessPane: boolean,
  hasStoredLayout: boolean,
): void {
  splitRatio = clampSplitRatio(ratio);
  if (hasStoredLayout) storedRatioApplied = true;
  if (harnessPane) {
    // harness 在场时 doc pane 至多一个：分栏且 pane B 是 doc → 先合并收拢（不丢标签），
    // 再开 harness pane。
    if (
      paneLayout.isSplit() &&
      paneLayout.panes()[1].handle.kind === "doc"
    ) {
      closeActivePane();
    }
    if (!paneLayout.isSplit()) addPane("harness"); // 恢复路径**不抢焦点**
  } else {
    // 目标无 harness：harness 在场先收——不收的话 isSplit() 恒真、doc pane 拓扑永远补不齐。
    if (paneLayout.panes().some((pane) => pane.handle.kind === "harness")) {
      closeHarnessPane(false);
    }
    if (count > 1) {
      if (!paneLayout.isSplit()) addPane(); // 恢复路径**不抢焦点**（焦点归用户，不进右 pane）
    } else if (paneLayout.isSplit()) {
      closeActivePane();
    }
  }
  applySplitChrome();
  syncActiveDocument();
  // 显式落定信号（change extend-harness-activity-across-vaults-nov23 design §4.4）：两条分支
  // （有 / 无 harness pane）都在这里发；**已是目标形态、本次无改动也照常发**——目标是「布局
  // 已落定」，不是「本次有改动」。已读清算只看这一条与面板挂载，不看切换瞬间的旧 DOM。
  harnessPanel.paneSettled(
    paneLayout.panes().some((pane) => pane.handle.kind === "harness"),
  );
}

/** 建一个新 pane（账本落点规则：恒在活跃 pane 右侧并即活跃）并补标签条实例与 chrome。
 *  `kind` 缺省 "doc"；`"harness"` 开 harness pane（面板挂载在 createPaneHandle 里完成）。
 *  能力同步与注入重放在 createPaneHandle 里完成。**不抢焦点**——`pane.split` 命令与恢复
 *  路径共用它，焦点由调用方决定（恢复路径不该在装载期把焦点丢进右 pane）。 */
function addPane(kind: PaneKind = "doc"): boolean {
  const pane = paneLayout.split(kind); // 上限二：null = 无操作、无提示（不变量 1）
  if (pane === null) return false;
  const assembly = paneAssemblies.get(pane.id);
  if (assembly !== undefined && pane.handle.kind === "doc") {
    assembly.tabs = createPaneTabs(
      pane.id,
      (pane.handle as { kind: "doc"; editor: EditorHandle }).editor,
      assembly.stripEl,
    );
  }
  applySplitChrome();
  return true;
}

/** `pane.split`：建右 pane、把焦点交给它（用户动作的落点），再对齐一次表现层。
 *  harness 在场时无操作（上限二：文档 + harness 已满，change move-harness-to-pane-chat-frame
 *  tasks 1.3）——split() 的 null 回落天然成立。 */
function splitActivePane(): void {
  if (!addPane()) return;
  // 新 pane 是空工作区：焦点落它的静态 region，不落正文。
  focusDocPaneEntry(paneLayout.active().id);
  syncActiveDocument();
}

/** `pane.other`（Emacs other-window 语义）：焦点落目标 pane——doc pane 走
 *  focusPreservingReadingPosition（M280 口径：聚焦不得把阅读位置拽回光标处），harness pane
 *  聚焦 composer。 */
function activateOtherPane(): void {
  if (!paneLayout.activateOther()) return;
  const active = paneLayout.active();
  if (active.handle.kind === "harness") active.handle.focus();
  else focusDocPaneEntry(active.id);
  syncActiveDocument();
}

/** ⌘⇧A / 标题栏 toggle 钮的路由（harness.toggle 命令同路径）：在场 → 收起，不在场 → 打开。 */
function toggleHarnessPane(): void {
  const harnessPane = paneLayout.panes().find((pane) => pane.handle.kind === "harness");
  if (harnessPane === undefined) openHarnessPane();
  else closeHarnessPane();
}

/** 打开 harness pane（旁侧 pane；harness:文档默认 1:1）：已有第二 doc pane 时先并标签收拢，
 *  再开 harness pane。`focusComposer` 缺省 true（显式打开 / toggle 的既有落点：焦点进输入区）；
 *  cron 结果通知点击传 false——那一步的意图是「看见这次运行的会话」，不是开始输入，正文的
 *  焦点与阅读位置 MUST NOT 被抢走（mission harness-navigation-nov21）。 */
function openHarnessPane(focusComposer = true): void {
  // 已有第二 doc pane：其标签并入 root（closeActivePane 的方案 A 口径，不丢标签）。
  if (paneLayout.isSplit() && paneLayout.panes()[1].handle.kind === "doc") {
    closeActivePane();
  }
  if (paneLayout.isSplit()) return; // 上限二兜底（harness 已在场等防御性情形；在场即可见，内容由调用方恢复）
  // 首开默认宽度比只在无存储值时生效（design §7）；拖拽/存储值沿用。
  if (!storedRatioApplied) splitRatio = HARNESS_DEFAULT_DOC_RATIO;
  addPane("harness");
  if (focusComposer) harnessPanel.focusComposer();
  syncActiveDocument();
  // 布局变化落盘（harness_pane 位 + 比例； Debounce 在 store 里）。
  switcher.sessionChanged();
}

/** 收起 harness pane（⌘⇧A 再按 / pane.close 于 harness pane / 面板内 Escape）：账本收 pane
 *  （disposeHandle 摘面板 + 段），焦点回 doc pane，布局落盘。`focusDoc` 为 false 是恢复路径
 *  （不抢焦点）。 */
function closeHarnessPane(focusDoc = true): void {
  const harnessPane = paneLayout.panes().find((pane) => pane.handle.kind === "harness");
  if (harnessPane === undefined) return;
  reconcilePaneLedger(); // harness pane 恒零标签：幂等对账，保 close() 的账本前提
  if (paneLayout.active().id !== harnessPane.id) paneLayout.activate(harnessPane.id);
  paneLayout.close();
  applySplitChrome();
  if (focusDoc) {
    const root = paneLayout.panes()[0];
    if (root.handle.kind === "doc") focusDocPaneEntry(root.id);
  }
  syncActiveDocument();
  switcher.sessionChanged();
}

/** `pane.close`（裁决点 2 = 方案 A：不丢标签、不弹关标签确认）：会话先过户、账本后收。
 *  HP1 语义修订（change move-harness-to-pane-chat-frame tasks 1.3）：活跃 pane 是 harness →
 *  收起 harness pane；活跃 doc pane 而旁侧是 harness → **无操作**（标签没有可去的 pane，
 *  丢标签不允许；关 harness 走 ⌘⇧A / toggle / pane.other 切过去再 ⌥W）。
 *  收尾占据 shell 槽的**恒为 root pane**——它复用 shell 的常驻 DOM 元素（单 pane 判据），
 *  因此被收的是 root 时先把活跃指针翻给动态 pane、再让账本收它：「被收 pane 的前台成为
 *  幸存 pane 前台」的语义不变，对齐的只是 DOM 槽位；标签顺序保持视觉上的从左到右
 *（root 的在前、并进来的在后）。 */
function closeActivePane(): void {
  if (!paneLayout.isSplit()) return;
  const active = paneLayout.active();
  if (active.handle.kind === "harness") {
    closeHarnessPane();
    return;
  }
  if (paneLayout.panes()[1].handle.kind === "harness") return; // 见函数头：无操作口径
  // 先把账本对齐再收（close() 依据 closing.tabs 把归属并入幸存 pane）：M317 标签级接线。
  reconcilePaneLedger();
  const root = paneLayout.panes()[0];
  const dynamic = paneLayout.panes()[1];
  const rootEditor = (root.handle as { kind: "doc"; editor: EditorHandle }).editor;
  const dynamicEditor = (dynamic.handle as { kind: "doc"; editor: EditorHandle }).editor;
  const closingForeground = dynamicEditor.activeSession();
  // pin 顺序（change add-pinned-tabs-dec19）：过户前取两边已 pin 标签的相对顺序，过户后重排——
  // root 的 pin 保持原顺序在前，动态 pane 的 pin 保持相对顺序追加在后（与未 pin 标签「root 在前、
  // 并入在后」的既有顺序同向）。
  const rootPinned = rootEditor.sessions().filter(isPinned);
  const dynamicPinned = dynamicEditor.sessions().filter(isPinned);
  // 动态 pane 的会话全量过户进 root：空工作区占位会话（无路径、结构性只读、恒 clean）
  // 丢弃无损失——目标 pane 的编辑器内核会保有自己的占位会话。
  for (const session of [...dynamicEditor.sessions()]) {
    if (session.path === undefined) continue;
    dynamicEditor.closeSession(session); // 源实例摘除（邻居激活等副作用随 view 销毁无害）
    rootEditor.adoptSession(session);
  }
  appendPinsInOrder(rootPinned);
  appendPinsInOrder(dynamicPinned);
  if (active.id === dynamic.id) {
    paneLayout.close();
    // 被收 pane 的前台成为幸存 pane 前台（干净空文档已被丢弃的除外——那时幸存 pane
    // 保持自己的前台）。
    if (rootEditor.sessions().includes(closingForeground)) {
      rootEditor.activateSession(closingForeground);
    }
  } else {
    // 被收的是 root：会话（含刚过户的）已全在 root、前台不动；把活跃指针翻给动态 pane
    // 再让账本收它，收尾 DOM 槽位恒落 root。
    paneLayout.activate(dynamic.id);
    paneLayout.close();
  }
  applySplitChrome();
  focusDocPaneEntry(root.id);
  syncActiveDocument();
}

// 既有消费者的统一入口（复合句柄，口径见本块头注释）。单 pane 时全部方法退化为对
// root pane 那一个实例的直转——逐语义不变的第一判据因此成立在结构上。
const editor: EditorHandle = {
  get view() {
    return activeEditor().view;
  },
  // 命令表在装配期预生成、**分发时**按活跃 pane 解析（tasks 分组 3）——下方命令表里的
  // `...editor.commands` 展开因此逐字不动。
  commands: Object.fromEntries(
    EDITOR_COMMAND_IDS.map((id) => [
      id,
      (event?: KeyboardEvent) => activeEditor().commands[id](event),
    ]),
  ) as Record<EditorCommandId, CommandRunner>,
  setMode: (mode) => {
    forEachEditor((handle) => handle.setMode(mode));
    },
  mode: () => activeEditor().mode(),
  setWrap: (next) => forEachEditor((handle) => handle.setWrap(next)),
  wrapSettings: () => activeEditor().wrapSettings(),
  setAutoIndent: (next) => forEachEditor((handle) => handle.setAutoIndent(next)),
  toggleLineWrap: () => forEachEditor((handle) => handle.toggleLineWrap()),
  toggleCodeBlockWrap: () => forEachEditor((handle) => handle.toggleCodeBlockWrap()),
  applyTypography: (settings) => {
    // warning 是配置值层面的（非法字族），各实例逐字相同——广播施加、只回第一份。
    let warnings: readonly string[] = [];
    forEachEditor((handle) => {
      const result = handle.applyTypography(settings);
      if (warnings.length === 0) warnings = result;
    });
    return warnings;
  },
  typographySettings: () => activeEditor().typographySettings(),
  syncRuntimeTypography: (settings) =>
    forEachEditor((handle) => handle.syncRuntimeTypography(settings)),
  // 字号是**一套设置**（M627）：广播到每个编辑器实例（各写一次 documentElement 上的 token，
  // 幂等，与 setContentWidth 同形），并把返回的缩放比交给 harness pane 同步施加。广播而非只
  // 施加活跃 pane，与「一份字号管全部会话」的既有口径一致（切标签不会回到旧字号）。
  textScale: (direction) => {
    let ratio = 1;
    forEachEditor((handle) => {
      ratio = handle.textScale(direction);
    });
    return ratio;
  },
  // 阅读栏宽是**全局 Markdown 单键**（`ui.content_width`，ADR 0008 Decision 2）：一份值管全部 pane 的 Markdown，
  // 单 key 不动（M317 2.5）。广播施加到每个实例（各写一次 documentElement 上的 token，幂等），
  // 并**逐 pane 各自 requestMeasure()**——CSS 变量变化不触发 CM 的 ResizeObserver（editor.ts
  // 的 setContentWidth 注释），只给 root 请求重测量会让另一个 pane 停在旧列宽上。CM 会把同帧
  // 多次 requestMeasure 合并成一次，重复请求无额外成本。
  setContentWidth: (width) => {
    forEachEditor((handle) => {
      handle.setContentWidth(width);
      handle.view.requestMeasure();
    });
    // 跟随态的 Harness 栏宽与编辑器栏宽「同一调用」同步（design §2：不靠 CSS var() 互引）。
    harnessWidthControls.editorWidthChanged();
  },
  contentWidth: () => activeEditor().contentWidth(),
  // 新会话落在**活跃 pane**（tasks 2.10 / 4.2 的打开落点）。
  createSession: () => activeEditor().createSession(),
  // 图片会话同样落活跃 pane（M629：图片标签与文本标签的落点口径一致）。
  createImageSession: (path, loaded) => activeEditor().createImageSession(path, loaded),
  // 归属 pane 路由：装载标志属于会话本身，与 reloadSession / closeSession 同一条路由口径。
  setSessionLoaded: (session, loaded) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).setSessionLoaded(
      session,
      loaded,
    );
  },
  // 复合句柄的这个方法恒落 root pane（EditorHandle 接口要求实现它）。**会话恢复不再走它**：
  // M318 起按 pane 恢复，恢复路径直接用目标 pane 的句柄（见 switcher deps 的 createShell）。
  // 新 pane 的空白档由 split 自己的 reset 提供。
  createShellSession: (path) =>
    (paneLayout.panes()[0].handle as { kind: "doc"; editor: EditorHandle }).editor.createShellSession(path),
  // vault 外只读会话只有在**活跃 pane** 打开这一条路径（M655），因此落活跃 pane 的实例。
  createExternalSession: (path) => activeEditor().createExternalSession(path),
  // 编辑尝试提示口（M655 的 D2 追加裁决 ③）：提示是**全局一处**的出口，但触发在各自 pane
  // 的视图上——因此与 createSession 等写类口径一致，广播到全部实例（后建 pane 经 injectEach
  // 重放，见下方装配点）。
  setExternalEditGuard: (guard) => forEachEditor((handle) => handle.setExternalEditGuard(guard)),
  reloadSession: (session, doc, path, requestId, deferReady) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).reloadSession(
      session,
      doc,
      path,
      requestId,
      deferReady,
    );
  },
  // 外部改动标记（change add-external-change-marks-jan01）：会话级的按属主 pane 路由（同 reloadSession）；
  // 前台动作（跳转 / 看过了）落活跃 pane；订阅与注入广播到全部 pane。
  reloadSessionExternally: (session, doc, path, requestId) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    return ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).reloadSessionExternally(
      session,
      doc,
      path,
      requestId,
    );
  },
  changeMarkCount: (session) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    return ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).changeMarkCount(session);
  },
  hasUnseenChanges: (session) => activeEditor().hasUnseenChanges(session),
  jumpToChange: (direction) => activeEditor().jumpToChange(direction),
  markChangesSeen: () => activeEditor().markChangesSeen(),
  clearChangeMarks: (session) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).clearChangeMarks(session);
  },
  setChangeMarkEditGuard: (guard) => forEachEditor((handle) => handle.setChangeMarkEditGuard(guard)),
  onChangeMarks: (listener) => onEachEditor((handle) => handle.onChangeMarks(listener)),
  // 通过属主 pane 路由（与 reloadSession / setSessionEditable 同口径）：会话的 state 与
  // 撤销栈归它所在的实例所有，别的实例拿不到它。
  applySessionChanges: (session, changes) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    if (owner === undefined || owner.kind !== "doc") return false;
    return owner.editor.applySessionChanges(session, changes);
  },
  remapSessionPaths: (from, to) =>
    docPanes().flatMap((pane) =>
      (pane.handle as { kind: "doc"; editor: EditorHandle }).editor.remapSessionPaths(from, to),
    ),
  // 可编辑性是**逐实例**的（藏在各 pane 自己的 modeCompartment 里），因此按属主 pane 路由——
  // 与 reloadSession / closeSession 同一条会话级路由口径。装配层点对点的调用走
  // `assembly.handle.setSessionEditable`（不用本复合句柄）；这一条只是接口完整性的实现。
  setSessionEditable: (session, editable, structuralReadOnly = false) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).setSessionEditable(
      session,
      editable,
      structuralReadOnly,
    );
  },
  flushDeferredUrlTitle: () => forEachEditor((handle) => handle.flushDeferredUrlTitle()),
  activateSession: (session) => {
    const entry = paneEntryOfSession(session);
    if (entry === undefined || entry[1].handle.kind !== "doc") return;
    entry[1].handle.editor.activateSession(session);
    activatePane(entry[0]);
  },
  activeSession: () => activeEditor().activeSession(),
  sessions: () =>
    docPanes().flatMap((pane) => (pane.handle as { kind: "doc"; editor: EditorHandle }).editor.sessions()),
  sessionForPath: (path) => {
    for (const pane of docPanes()) {
      const found = (pane.handle as { kind: "doc"; editor: EditorHandle }).editor.sessionForPath(path);
      if (found !== undefined) return found;
    }
    return undefined;
  },
  closeSession: (session) => {
    const owner = paneEntryOfSession(session)?.[1].handle;
    ((owner?.kind === "doc" ? owner.editor : undefined) ?? activeEditor()).closeSession(session);
  },
  adoptSession: (session) => activeEditor().adoptSession(session),
  markCleanOf: (path, content) => forEachEditor((handle) => handle.markCleanOf(path, content)),
  reset: () => forEachEditor((handle) => handle.reset()),
  setAttachmentProvider: (provider) =>
    forEachEditor((handle) => handle.setAttachmentProvider(provider)),
  setWikilinkResolver: (resolver) =>
    forEachEditor((handle) => handle.setWikilinkResolver(resolver)),
  setLinkSuggestFiles: (files) => forEachEditor((handle) => handle.setLinkSuggestFiles(files)),
  setLightbox: (lightbox) => forEachEditor((handle) => handle.setLightbox(lightbox)),
  collectImages: (state, from, to) => activeEditor().collectImages(state, from, to),
  setTableFullscreen: (fullscreen) =>
    forEachEditor((handle) => handle.setTableFullscreen(fullscreen)),
  setCodeBlockFullscreen: (port) =>
    forEachEditor((handle) => handle.setCodeBlockFullscreen(port)),
  setBlockCopy: (copy) => forEachEditor((handle) => handle.setBlockCopy(copy)),
  setPasteImagePort: (port) => forEachEditor((handle) => handle.setPasteImagePort(port)),
  setPasteUrlTitlePort: (port) => forEachEditor((handle) => handle.setPasteUrlTitlePort(port)),
  setGotoLinePrompt: (prompt) => forEachEditor((handle) => handle.setGotoLinePrompt(prompt)),
  setGutterCopy: (port) => forEachEditor((handle) => handle.setGutterCopy(port)),
  setLineNumbers: (on) => forEachEditor((handle) => handle.setLineNumbers(on)),
  // per-pane 输入（change fix-no-tab-empty-state-nov27）：装配层在 renderAllTabStrips 按 pane
  // 点对点调用 `assembly.handle.setPaneHasTabs`；这一条只是接口完整性的直转（活跃 pane），
  // 不得被当作「一次设置全部 pane」的广播入口。
  setPaneHasTabs: (hasTabs) => activeEditor().setPaneHasTabs(hasTabs),
  setGotoLineGutterVisible: (visible) =>
    forEachEditor((handle) => handle.setGotoLineGutterVisible(visible)),
  refreshPreview: () => forEachEditor((handle) => handle.refreshPreview()),
  revealLine: (line) => activeEditor().revealLine(line),
  highlightLineRange: (from, to) => activeEditor().highlightLineRange(from, to),
  jumpToLine: (line) => activeEditor().jumpToLine(line),
  readScrollPosition: () => activeEditor().readScrollPosition(),
  applyLoadedScrollPosition: (position) =>
    activeEditor().applyLoadedScrollPosition(position),
  applyScrollPosition: (position) => activeEditor().applyScrollPosition(position),
  // 各浮层 / 面板关闭后的统一交还口：空工作区落静态 region，有文档落正文（M280 口径）。
  focusPreservingReadingPosition: () => focusActiveDocPaneEntry(),
  isDirty: () => activeEditor().isDirty(),
  // 订阅全部经注册表（现存 + 未来 pane 都挂上；退订全局摘除）。onScroll / onDocChanged
  // 门控「仅活跃 pane」：滚动捕获与崩溃备份排期都按活跃 pane 的前台文档记账，非活跃
  // pane 的事件（程序化重载）进来会记错对象。onDirty / onSessionDirty 不门控——后台
  // 会话的 dirty 跃迁同样要重画它那 pane 的标签条与退出守卫镜像。
  onReady: (listener) => onEachEditor((handle) => handle.onReady(listener)),
  onScroll: (listener) =>
    onEachEditor((handle) =>
      handle.onScroll(() => {
        if (activeEditor() === handle) listener();
      }),
    ),
  onDirty: (listener) => onEachEditor((handle) => handle.onDirty(listener)),
  onSessionDirty: (listener) => onEachEditor((handle) => handle.onSessionDirty(listener)),
  onDocChanged: (listener) =>
    onEachEditor((handle) =>
      handle.onDocChanged(() => {
        if (activeEditor() === handle) listener();
      }),
    ),
};

// vault 文件索引：vault 内全部文件（不含目录 / 惰性条目）的 vault 相对路径。两个消费者：
// 附件解析（`resolveByName` 闭包活读它）与 harness 面板的路径链接存在性校验（经
// `setPathLinkIndex` 下发；面板只认可打开的文本类文件，过滤的判据在 `src/tree.ts` 的
// `linkableVaultPaths`——单一实现，本文件只调用）。
let vaultFilePaths: string[] = [];
/** `vaultFilePaths` 的版本号：装载时、以及增量批次让集合真的变化时递增；内容修改不递增（`@` 路径候选按它判断索引是否要重建）。 */
let vaultFileIndexVersion = 0;
injectEach((handle) => handle.setLinkSuggestFiles(() => vaultFilePaths));
/** 是否已有 vault 装载成功；onOpenVault 失败时据此决定空态还是浮条提示。 */
let vaultLoaded = false;
// 启动装载到终态的闸门（场景 252 冷启动 relaunch 竞态，见 src/cron-vault.ts）：首个 applyVault
// 发起恢复、或启动状态落到「无 vault / 读失败」时放行，此后恒为已放行。上限 15s：装载卡住时
// 不让点击永远挂起，到点记一条诊断后按当下状态照旧判定。
const startupVaultGate = createStartupGate({
  timeoutMs: 15_000,
  // 复用 slow_callback（name + ms 白名单）：一次性超时诊断不值得新开一个事件名。
  onTimeout: () => logEvent("slow_callback", { name: "cron_vault_startup_wait_timeout", ms: "15000" }),
});
const settleStartupVault = (): void => startupVaultGate.settle();
/** 已装载的 vault 根（`vaultLoaded` 为真时有效）：启动恢复有两条入口（完成信号与首次
 *  拉取），两者可能同时到达——同一个 vault 的重复响应只装载一次，避免重复走一遍
 *  装载副作用（编辑器整批复位、崩溃备份入口再弹一次）。 */
let loadedRoot: string | undefined;
/** 已装载 vault 的稳定 id（change fix-draft-vault-ownership-nov19）：与 `loadedRoot` 同一次
 *  装载写入，供「重载同一个 vault」的入口（cron 结果通知）向面板补回草稿归属。 */
let loadedVaultId: string | null = null;
/** 当前 vault 的显示名（= 目录 basename，M163）：切换器列表的当前项与 dirty
 *  守卫提示都读它。唯一赋值点是 applyVault——侧栏头的 vault 名由 src/tree.ts 的
 *  setVault 用同一个 baseName 派生，本文件不另存一份派生物。 */
let vaultName = "";

// 附件 provider：文件名匹配走 vault 索引（add-vault-workspace 裁决点 F），
// 字节读取走 ipc 的 fsReadAttachment 封装（裁决点 A，invoke + base64）。
// 索引未命中 → livePreview 出「附件未找到」占位；读取失败 → ImageWidget
// 原地换「图片读取失败」占位，都不抛错。MIME 取扩展名注册表（M130 收敛后
// main.ts 不再自维护一份 IMAGE_MIME）。
// M316 起全部能力注入走 injectEach 注册表（现存 pane 立即施加、新 pane 重放，见其上注释）。
//
// M629：provider 提成模块级单例而不是在注入闭包里现造——图片查看面（`src/image-viewer.ts`）
// 与文档内图片引用必须是**同一条**字节供给（同一 `fs_read_attachment` + 同一 `mimeTypeOf`
// 拼 data: URL，REVIEW.md「同一语义两处真源」条）。索引闭包活读 `vaultFilePaths`，vault
// 切换 / watch 增量就地更新，无需重注。
const attachmentProvider = {
  resolveByName: (name: string) => resolveByNameUnique(vaultFilePaths, name),
  async readDataUrl(path: string): Promise<string> {
    const base64 = await fsReadAttachment(path);
    const mime = mimeTypeOf(extensionOf(path)) ?? "application/octet-stream";
    return `data:${mime};base64,${base64}`;
  },
};
injectEach((handle) => handle.setAttachmentProvider(attachmentProvider));

// 图片放大查看（M184，双击内联图片 → 应用内遮罩）：能力与 DOM 在 src/lightbox.ts，装配侧只给
// 它两样看不到的东西——挂点（app-shell 根，与键位面板同款）与关闭后把焦点交还编辑器。
// 遮罩 DOM 惰性建立：文档打开路径与键入路径上零新增工作。
// **交还焦点走 `editor.focusPreservingReadingPosition()`，MUST NOT 写成裸 `editor.view.focus()`**
// （M280）：把焦点放进编辑器是浏览器接管的视口动作，裸 focus 会把视口拽回光标处——浮层关闭
// 「不得改变阅读位置」是硬条款（docs/design-parity-contract/overlay-close-reading-position.md）。
const lightbox = createImageLightbox({
  mount: shell.root,
  restoreFocus: () => focusActiveDocPaneEntry(),
});
injectEach((handle) => handle.setLightbox(lightbox));

// ---------------------------------------------------------------------------
// 图片查看面（M629，change add-image-file-preview）：每个 doc pane 一个**惰性建立**的
// `.image-viewer`（模块与三态在 src/image-viewer.ts）。
//
// 驱动点只有一个：`syncActiveDocument` 调 `syncImageViewer`，按**每个 pane 的前台会话**判
// 在场——图片标签成为前台 ⇒ 显示查看面并按需读一次字节；前台换成文本会话 ⇒ 隐藏并释放 src
// （D3：切回时重读一次）。
//
// 装载标志（`EditorSession.loaded`）是「字节是否已在场」的账本：false ⇒ 需要一次读取
//（首次前台化 / 切回重读）；true ⇒ 终态（成功或失败占位），同步点不再重读。释放时回落 false。
//
// 作用域说明（如实登记）：D3 的「只保留激活图片」以 **pane** 为作用域——分栏时每个 doc pane
// 各自保留自己前台的那一张（至多两张），后台标签一张都不留。与 `syncActiveDocument` 的
// 「前台」定义一致（活跃 pane 的前台标签）。
// ---------------------------------------------------------------------------

/** 该 pane 的查看面（惰性建立：首次有图片标签成为该 pane 前台时才挂进 mountEl）。 */
function ensureImageViewer(assembly: PaneAssembly): ImageViewerHandle {
  if (assembly.imageViewer !== undefined) return assembly.imageViewer;
  const viewer = createImageViewer(assembly.mountEl, {
    // 字节供给与文档内图片引用**同一条**（模块级 attachmentProvider，见其声明处）。
    readDataUrl: (path) => attachmentProvider.readDataUrl(path),
    lightbox: () => lightbox,
    onChange: () => syncModelineMeta(),
  });
  assembly.imageViewer = viewer;
  return viewer;
}

/** 释放一个 pane 的查看面（前台换成文本会话 / 关掉图片标签）：撤下 `<img>`、置空 src，
 *  并把该会话的装载标志回落——切回时重读一次（D3）。 */
function releaseImageViewer(handle: EditorHandle, viewer: ImageViewerHandle): void {
  const released = viewer.release();
  if (released === undefined) return;
  const session = handle.sessionForPath(released);
  if (session !== undefined && !isDocSession(session)) handle.setSessionLoaded(session, false);
}

/** 查看面的在场 / 离场与字节装载（唯一同步点的一部分，见上方模块注释）。 */
function syncImageViewer(): void {
  for (const assembly of paneAssemblies.values()) {
    if (assembly.handle.kind !== "doc") continue;
    const handle = assembly.handle.editor;
    const session = handle.activeSession();
    if (!isDocSession(session) && session.path !== undefined) {
      const viewer = ensureImageViewer(assembly);
      // 装载标志为真**且**查看面正是这一张 ⇒ 终态（含失败占位），同步点不重读。
      // 两头都要判：标志只说明「读过一次」，路径改名（remapSessionPaths）后查看面还停在
      // 旧路径的那张图上——那时必须按新路径重读。
      if (session.loaded && viewer.currentPath() === session.path) continue;
      const path = session.path;
      void viewer.show(path).then(() => {
        handle.setSessionLoaded(session, true);
        syncModelineMeta();
      });
      continue;
    }
    if (assembly.imageViewer !== undefined) releaseImageViewer(handle, assembly.imageViewer);
  }
}

/**
 * 遮罩的来源：关闭后焦点归还到**发起它的面**（M317 2.9 的 pane 档 + M634 的面板档）。
 *
 *  - `pane`：文档 pane（焦点经 `focusSourcePane` 回该 pane 的编辑器，带阅读位置不变量）；
 *  - `harness`：对话面板（焦点回**发起钮**——它还在 DOM 里时；流式重渲可能已把它替换掉，
 *    那时回 composer。MUST NOT 交给编辑器，design §4.2）。
 *
 *  **来源同时是主题 scope 的判据**（P2-1，r1 评审）：代码块遮罩的 `themeScopeSource()` 按
 * `kind` 推导，不另存一份可漂移的宿主变量——从面板开过之后再用编辑器命令开，取到的必然是
 * 编辑器根（面板档的触发器本身就在 transcript 里，遮罩的 scope 解析会自己走到那块宿主上）。
 *
 *  遮罩打开后活跃 pane 可能已切换，所以来源必须在打开那一刻记下，不能关闭时现取。 */
type OverlaySource =
  | { kind: "pane"; paneId: PaneId | undefined }
  | { kind: "harness"; trigger: HTMLElement };

function restoreOverlayFocus(source: OverlaySource): void {
  if (source.kind === "harness") {
    if (focusHarnessTrigger(source.trigger)) return;
    harnessPanel.focusComposer();
    return;
  }
  focusSourcePane(source.paneId);
}

/** 代码块遮罩的主题 scope 来源：面板档取**发起钮**（它是 transcript 的后代，`mirrorThemeScope`
 *  按「已镜像宿主」标记解析到 transcript，见 src/overlay-scope.ts），否则取编辑器根。
 *  单一判据是来源本身——没有第二条可忘记同步的路径（P2-1 的修法）。 */
function codeBlockThemeScopeSource(): HTMLElement {
  return codeBlockFullscreenSource.kind === "harness" ? codeBlockFullscreenSource.trigger : editor.view.dom;
}

/** 把焦点交给面板里的发起钮；交不出去（已不在 DOM / 不可聚焦）返回 false，由调用方退到 composer。
 *
 *  **静止态不可聚焦**是共享形态类的刻意口径（`visibility: hidden` + `opacity: 0`：不进读屏树、
 *  不可聚焦、不接收指针），而 `visibility: hidden` 的元素收不到 `focus()`——不先临时露出，焦点
 *  会掉到 `<body>`（「关掉了也走不了」）。露出用内联样式，失焦即还原：`:focus-visible` 本来就会
 *  让钮浮现，这里只补上「先能聚焦」这一步；内联样式因此不会留下常显的钮。 */
function focusHarnessTrigger(trigger: HTMLElement): boolean {
  if (!trigger.isConnected) return false;
  // 露出时顺带内联 transition:none：共享形态类的 visibility 0s linear var(--dur-hover)
  // 会把 hidden→visible 这一拍延迟到 --dur-hover 之后（内联改值不匹配 :hover / :focus-visible
  // 那条 transition-delay:0s 规则），focus() 因此在延迟期内仍看到 visibility:hidden 而落空、
  // 焦点退回 composer。关掉过渡让这一拍立即生效，失焦即还原（hover 的浮现节奏走共享类自己的
  // 规则，不经过这里的临时内联，不受影响）。
  trigger.style.transition = "none";
  trigger.style.visibility = "visible";
  trigger.style.opacity = "1";
  trigger.focus();
  if (document.activeElement === trigger) {
    trigger.addEventListener(
      "blur",
      () => {
        trigger.style.visibility = "";
        trigger.style.opacity = "";
        trigger.style.transition = "";
      },
      { once: true },
    );
    return true;
  }
  trigger.style.visibility = "";
  trigger.style.opacity = "";
  trigger.style.transition = "";
  return false;
}

// 表格放大全屏查看（M240，D3 双入口：命令 + 表格 hover 触发钮）：能力与 DOM 在
// src/table-fullscreen.ts，装配侧只给它两样看不到的东西——挂点（与 lightbox / 键位面板同款）
// 与关闭后把焦点交还编辑器。遮罩 DOM 惰性建立：文档打开路径与键入路径上零新增工作。
// **M280 补齐**：这里此前是裸 `editor.view.focus()`——同一形态的第 5 个落点，M240 当时漏改
// （M279 §6 必修第 1 条）。现在与代码块/图片遮罩/键位面板走同一份原语。
// M317 2.9：遮罩打开时的**来源 pane**——关闭时焦点归还到这里，而不是机械回活跃 pane
//（遮罩打开后活跃 pane 可能已切换；design §2 行 10 的显式例外）。两条打开入口（命令 /
// 触发钮端口）都在打开前记下发起 pane；源元素本身也已按 pane 取（命令路径取活跃 pane 的
// target，触发钮路径的 widget 本就在发起 pane 的 DOM 里）。
// M634：来源多一档「面板」（harness pane 里的代码块 / 表格），见上面 OverlaySource。
let tableFullscreenSource: OverlaySource = { kind: "pane", paneId: undefined };
const tableFullscreen = createTableFullscreen({
  mount: shell.root,
  restoreFocus: () => restoreOverlayFocus(tableFullscreenSource),
});
/** 快照里的链接 / 图片按编辑器同一份判定激活（change align-snapshot-link-activation-dec11）：命令入口与
 *  触发钮入口共用，视图取发起那一刻的。linkFollow / linkMenu 在文件后部创建，激活发生在点击那一刻，
 *  闭包此时早已可用。 */
function editorSnapshotActivation(view: EditorView): SnapshotActivation {
  return createEditorSnapshotActivation({
    view,
    link: { activateSnapshotLink: (request) => linkFollow.activateSnapshotLink(request) },
    openImage: (src, alt, restoreFocus, onClose) => lightbox.open(src, alt, { restoreFocus, onClose }),
    dismiss: () => linkMenu.close(false),
  });
}
injectEach((handle) =>
  handle.setTableFullscreen({
    open: (source, label) => {
      tableFullscreenSource = { kind: "pane", paneId: paneIdOfHandle(handle) };
      tableFullscreen.open(source, label, editorSnapshotActivation(handle.view));
    },
    close: (reason) => tableFullscreen.close(reason),
    isOpen: () => tableFullscreen.isOpen(),
    selectAll: () => tableFullscreen.selectAll(),
    canWrap: () => tableFullscreen.canWrap(),
    toggleWrap: () => tableFullscreen.toggleWrap(),
    isWrapped: () => tableFullscreen.isWrapped(),
  }),
);

// 代码块放大全屏查看（M277，change code-block-fullscreen；双入口：命令 +
// 代码块 hover 触发钮）。`restoreFocus` 与表格侧**形态一致**（M280 起两侧逐字同一份）：
// MUST NOT 照抄裸 `editor.view.focus()`——M274 实测证明 WebKit 下那次聚焦会把阅读位置拽回
// （scrollTop 2750 → 0，chromium 结构性看不见）。这里注入 editor 的原语（取阅读位置 → focus →
// 经编辑器滚动通道写回），见 src/scroll-position-view.ts 的 focusPreservingReadingPosition。
// M317 2.9：与表格侧同款——来源 pane 在打开时记下，关闭时焦点归还到它（不机械回活跃 pane）。
// M634：`themeScopeSource` 改按**来源**推导（`codeBlockThemeScopeSource`）——从面板打开时取
// 面板里的发起钮（它在 transcript 内，遮罩的 scope 解析会走到那块「已镜像宿主」上，见
// src/overlay-scope.ts），编辑器来源仍取编辑器根，行为逐字不变。判据只有来源这一处：
// 不再另存 「当前主题宿主」变量（P2-1：那种变量在编辑器命令入口漏清就会把面板的宿主
// 带进编辑器遮罩，`editor.code_block_wrap` 的折行档随之被改错）。
let codeBlockFullscreenSource: OverlaySource = { kind: "pane", paneId: undefined };
const codeBlockFullscreen = createCodeBlockFullscreen({
  mount: shell.root,
  restoreFocus: () => restoreOverlayFocus(codeBlockFullscreenSource),
  themeScopeSource: codeBlockThemeScopeSource,
});
// 装饰层拿到的是「按块起点打开」的**端口**（不是遮罩本体）：呈现计划在点击那一刻按当前
// `EditorState` 现取，读屏名复用文档内容器同一份生成处（见 livePreview 的 codeBlockLabel）。
// M316：端口闭包必须捕获**各 pane 自己的** view——`from` 是发起 pane 的 state 里的位置，
// 经复合句柄的活跃 view 现取会在「点非活跃 pane 的触发钮」时拿错文档。
injectEach((handle) =>
  handle.setCodeBlockFullscreen({
    open(from) {
      const target = codeBlockFullscreenTarget(handle.view, from);
      if (target === null) return;
      // 来源 pane 记录（M317 2.9）：触发钮在哪个 pane 的 DOM 里，焦点就还给哪个 pane。
      // 主题 scope 也随之回到编辑器（来源一翻，`codeBlockThemeScopeSource` 即翻）。
      codeBlockFullscreenSource = { kind: "pane", paneId: paneIdOfHandle(handle) };
      codeBlockFullscreen.open(target.render, target.label);
    },
  }),
);

// harness 面板里代码块 / 表格的全屏（M634，change add-harness-block-fullscreen）：面板只出
// 块级定位容器与悬停钮，遮罩、来源与焦点归还都在这里落。两个遮罩各只有**一个实例**——面板与
// 编辑器共用，同一时刻只有一个应用模态（从面板打开会顶掉编辑器里已开的同类遮罩，无叠加）。
// 打开时记来源为「面板」；再次点同一个钮是 toggle（与命令入口的 `toggle` 径同一语义）。
// 内容换代（会话切换 / 面板重载 / vault 切换）由面板经 `close` 显式关闭——只关**面板来源**的
// 那一份：编辑器里开的遮罩不因面板换会话而退场。
const harnessBlocks: HarnessBlockFullscreenPort = {
  openTable(source, label, trigger, activation) {
    if (tableFullscreen.isOpen() && tableFullscreenSource.kind === "harness" && tableFullscreenSource.trigger === trigger) {
      tableFullscreen.close("toggle");
      return;
    }
    tableFullscreenSource = { kind: "harness", trigger };
    tableFullscreen.open(source, label, activation);
  },
  openCodeBlock(render, label, trigger) {
    if (
      codeBlockFullscreen.isOpen() &&
      codeBlockFullscreenSource.kind === "harness" &&
      codeBlockFullscreenSource.trigger === trigger
    ) {
      codeBlockFullscreen.close("toggle");
      return;
    }
    codeBlockFullscreenSource = { kind: "harness", trigger };
    codeBlockFullscreen.open(render, label);
  },
  close() {
    if (tableFullscreenSource.kind === "harness") tableFullscreen.close("document");
    if (codeBlockFullscreenSource.kind === "harness") codeBlockFullscreen.close("document");
  },
};

// 块级复制（M277，change block-copy-affordance）：触发钮与 `block.copy` 命令共用一个口子，
// 内容口径只有一处（`src/preview/block-copy.ts`）。剪贴板走既有纯前端通道
// （navigator.clipboard.writeText，M244 已实证），零插件、零后端命令、零 capabilities 增量。
// M316：与代码块全屏端口同一条理由，复制口子的闭包捕获各 pane 自己的句柄（range 锚在
// 发起 pane 的 state 上）。
injectEach((handle) =>
  handle.setBlockCopy({
    copy: (range: BlockCopyRange) => void copyBlockContent(handle, range),
  }),
);

// 行号 gutter 右键菜单（change gutter-copy-menu-dec20）：装配层给编辑器它看不到的东西——菜单装配、
// 绝对路径取值（复用文件树「复制完整路径」的唯一拼法 vaultAbsolutePath）、剪贴板写入与 toast 反馈；
// 编辑器只上报右键落点锁定的源行号、会话路径 / external 与指针坐标（路径口径的唯一来源与
// modeline 同一份）。写剪贴板走既有纯前端通道（M244 已实证），零依赖、零后端命令。
injectEach((handle) =>
  handle.setGutterCopy({
    open: (request) => openGutterCopyMenu(request),
    close: () => gutterCopyMenu.close(true),
  }),
);

// 剪贴板贴图（M416，change paste-clipboard-image）：口令端口在装配层注册——`write` 走 ipc 的
// `fsWriteAttachment`（后端转码 + 内容寻址命名 + 全 vault 去重），`toast` 复用下面的既有实现
// （错误信封按 code 渲染，文案表见 `copy-data.ts` 的 `ERROR_COPY`，本文件不写第二份文案）。
// 拦截判定 / 落盘目录推导 / 插入事务都在 `src/editor.ts` 的 paste 处理器里（能力随编辑器走），
// 这里只给两样它看不到的东西：后端调用与提示出口。
//
// `semanticNamingEnabled` 是 `harness.attachment_naming.enabled` 的**粘贴时刻读数**
// （design §1 的生效时点）：启动装载时喂初值（配置装配块），之后只有改配置 + 重启才变——
// 与 `editor` / `ui` 的「装载时施加」同路，不提供运行期开关命令。方向不对称是 privacy 的
// 有意取舍：运行期**关掉**由后端现场读配置立即生效，**打开**需要重启（这个闸关着时前端
// 根本不投递任务）。
let semanticNamingEnabled = true;
injectEach((handle) =>
  handle.setPasteImagePort({
    write: (dirRel, dataBase64, sourceMime) =>
      fsWriteAttachment(dirRel, dataBase64, sourceMime),
    toast: (error) => {
      errorToast(errorText(error));
    },
    // 语义命名（change add-semantic-image-naming）：开关的粘贴时刻读数 + 投递口。两样都只是
    // 把装配层的能力交给编辑器，判据（开关 / 本次写盘）在 `src/paste-image.ts` 的纯函数里。
    semanticNaming: () => semanticNamingEnabled,
    name: (task) => void semanticName(task),
  }),
);

// 粘贴 URL 取标题（change add-url-paste-title-nov21）：编辑器只拿一个取标题的口子，网络 /
// 超时 / 响应状态 / HTML 解析全在 Rust 的 `fetch_url_title`（与 `open_external_url` 同一
// 信任边界：scheme 校验只在 Rust 一处）。失败由编辑器静默保留原始 URL，不弹 toast。
injectEach((handle) =>
  handle.setPasteUrlTitlePort({
    fetchTitle: (url) => fetchUrlTitle(url),
  }),
);

/** 文档代际变化（前台文档被就地重载）后，**内容取自旧一份文档**的浮层退出（M286）。
 *
 *  两份全屏遮罩的快照都是**打开那一刻**渲染态 DOM 的深克隆（`src/table-fullscreen.ts` /
 *  `src/code-block-fullscreen.ts` 的 load）：文档换代之后继续挂着就是展示一份已不存在的内容。
 *  改前这里只有遮罩自己的 blur 兜底，而注释声称它兜住「文档代际变化」——M279 的 T6 实测
 *  **从不触发**（重载不移动焦点，遮罩一直持焦）。现在是显式信号（`documentReplaced` 这条 dep）
 *  + 显式关闭，关闭路径是共用的 `document`（交还焦点，键盘回到正文，与三条用户路径同口径）。
 *
 *  关闭是空操作安全的：遮罩没开时 `close` 直接返回。
 *
 *  **图片遮罩（lightbox）不在这里**：它是同一族（放大图复用内联 `<img>` 的 src，文档换代后
 *  那份 DOM 可能已不在），但 `ImageLightbox` 的对外面只有 `open`——没有关闭口子，且它的状态机
 *  是 M184 留下的**第二份实现**（未走 src/overlay-state.ts）。收它要动公开接口与那份重复状态机，
 *  不在本 mission 的射程内，已按纪律登记残余（docs/backlog.md 的 M280 节）。 */
function closeDocumentOverlays(): void {
  tableFullscreen.close("document");
  codeBlockFullscreen.close("document");
}

// 跳转到行（M281，change goto-line-command）：能力与浮层 DOM 在 src/goto-line.ts，装配侧给它
// 三样看不到的东西——挂点（`shell.modeline`，与 .lumir-toc 同挂点同定位：浮层贴 modeline 上沿
// 向上展开）、确认回调（编辑器的 `jumpToLine`：先把焦点交还编辑器再走既有 `revealLine`，
// 落点算式只有一处）、以及取消 / 收起时的交还焦点（`focusPreservingReadingPosition`——
// **MUST NOT 裸 `editor.view.focus()`**：浮层关闭不得改变阅读位置，见 src/scroll-position-view.ts）。
// 浮层 DOM 随装配建立（一次性），打开 / 收起只是 hidden 翻转：文档打开路径与键入路径零新增工作。
// M317 2.8：`onJump` 解析到**活跃 pane** 的 `jumpToLine`（复合句柄）；输入条打开期间前台会话
// 变化（含**跨 pane 切换**）的失效路径复用既有「不跨会话跳转」口径——`syncActiveDocument` 是
// 唯一同步点，切 pane / 切标签都会 `gotoLine.close()`（收起且不跳转），cross-pane 因此天然走同
// 一条失效路径，不需要第二条判据。
/** 行号 gutter 的复制菜单（change gutter-copy-menu-dec20）：全应用一个实例（同一时刻只会有一个菜单在场）。 */
const gutterCopyMenu = createGutterCopyMenu();

const gotoLine = createGotoLinePrompt({
  mount: shell.modeline,
  onJump: (line) => editor.jumpToLine(line),
  restoreFocus: () => focusActiveDocPaneEntry(),
  // `off` 档（行号开关关闭）下 gutter 随输入条临时装 / 卸：装配层只做「把在场状态转给编辑器」
  // 这一件事，安装与卸除的判据在 editor.ts 的 `gutterExtensions()`（单一来源）。
  onVisibilityChange: (open) => editor.setGotoLineGutterVisible(open),
  // 临时 gutter 上的复制菜单会把焦点从输入条移进菜单（合同：打开即持焦）。那一次 focusout
  // 不算离开输入条——否则它会被收起、临时 gutter 随之卸除；菜单关闭后焦点回到输入条，
  // 菜单被动关闭时由装配层收起输入条（等价于它自己的 focusout 合同）。
  shouldKeepOpenOnFocusOut: (next) => gutterCopyMenu.owns(next),
});
injectEach((handle) => handle.setGotoLinePrompt(gotoLine));

// 外部只读会话的「编辑尝试」一次性提示（M655，change quick-open-file-oct23 的 D2 追加裁决 ③：
// 尝试编辑不生效**并给一次性提示**）。触发与去重都在编辑器层（`src/editor.ts` 的 contentDOM
// 探针：每会话一次），这里只给提示出口——瞬态 toast、非 sticky；内容由 D584 提供。
injectEach((handle) => handle.setExternalEditGuard(() => toast(t("D584"))));
// 有改动标记时的「编辑尝试」提示（change add-external-change-marks-jan01 节点 1 P3）：触发与「每段一次」的去重在
// 编辑器层，这里只给提示出口（瞬态 toast），内容 D1561。
injectEach((handle) => handle.setChangeMarkEditGuard(() => toast(t("D1561"))));
// 改动处数 / 未看标志变化：重绘 modeline 读数与标签条（空心圈）。
editor.onChangeMarks(() => {
  syncModelineChanges();
  renderAllTabStrips();
});
// change propose-table-selection-shape-dec09：表格多格编辑「操作没有执行」时的一句话说明（粘贴块放不下 / 结构后置校验不过 /
// 事务层兜底拒收用户发起的写入）——ADR 0009 Decision 8 的唯一例外；模块级单一出口，全部 pane 共用同一个 toast。
setTableEditNotice((text) => toast(text));

// ---------------------------------------------------------------------------
// 按路径快速打开（M655，change quick-open-file-oct23；D1 ⌘P / D2 vault 外只读 / D3 路径优先 +
// 子串候选 / D4 新标签 / D5 存在性优先后缀解析）。能力、解析纯函数与浮层 DOM 在
// src/quick-open.ts，装配侧给它六样它看不到的东西：挂点、当前 vault 根与文件索引、目录判定
// （文件树的只读查询，MUST NOT 另建目录索引）、索引外的存在探测、打开链路（vault 内 = 唯一
// 打开链路 + 行跳转编排；vault 外 = 只读会话）、以及提示与交还焦点的出口。
// ---------------------------------------------------------------------------
const quickOpen = createQuickOpen({
  mount: shell.modeline,
  root: () => loadedRoot,
  files: () => vaultFilePaths,
  // 目录判定复用装配层已有的那一份（`isVaultDirPath`：树未就绪时恒假，隔开构造时序窗口）。
  isDir: (path) => isVaultDirPath(path),
  probe: (paths) => fsPathsExist([...paths]),
  scanDirectory: (path, external) => external ? fsListExternalDir(path) : fsScanDir(path),
  // 打开意图取 "new"（D4：与文件树点击同落点）。行跳转走 `jumpPlanFor`，与 harness 路径点击
  // 共用同一份「打开 → 落点 → 下一帧复核」编排。
  openVaultPath: (path, line) => {
    const handle = activeEditor();
    return openPathAtLine(jumpPlanFor(handle, path, line), path, line);
  },
  openExternalPath: (path, line) => openExternalText(path, line),
  notice: (text) => showNotice(text),
  // 取消 / 收起：空工作区回静态 region，有文档回正文（change make-no-tab-empty-workspace-nov28）。
  restoreFocus: () => focusActiveDocPaneEntry(),
});

/** 块级复制的反馈文案（文案 deck D154 / D155）。块类型词只写一处：这里的「表格 / 代码块」与
 *  `block-trigger.ts` 的 `blockCopyLabel`（D153 读屏名）取自同一对词，读屏名与 toast 因此不会
 *  各写一份（改一处即两处同步）。 */
const COPIED_TABLE_TOAST = (): string => t("D154", { block: t("D203") });
const COPIED_CODE_BLOCK_TOAST = (): string => t("D154", { block: t("D204") });
const COPY_BLOCK_FAILED_TOAST = (reason: string): string => t("D155", { reason });

/**
 * 复制一个块的内容（M277）：内容在**触发那一刻**从当前 `EditorState` 现取（不缓存文本——
 * 装饰重建 / 外部重载后取到的就是最新文档），写剪贴板 + toast 反馈。
 *
 * 成功 = success tone 的 D154（与「已复制完整路径」D137 同族）；失败（剪贴板不可用 / 权限被拒）
 * 给 D155 的 toast 并另记一条 console 线索（M244 同款处置：诊断事件名是 Rust 侧白名单，
 * 不借一个语义不符的既有事件名）。MUST NOT 静默。
 */
async function copyBlockContent(handle: EditorHandle, range: BlockCopyRange): Promise<void> {
  const text = blockCopyText(handle.view.state, range);
  const done = range.kind === "table" ? COPIED_TABLE_TOAST() : COPIED_CODE_BLOCK_TOAST();
  // console 线索里那个块类型词与上屏同源（同一个表条目），只是日志面固定用中文取值——
  // 诊断文本不进语言面，但**不另写一份字面量**（同一条串两处真源正是 REVIEW.md 「同一语义两处真源」条要防的）。
  const noun = t(range.kind === "table" ? "D203" : "D204", undefined, "zh");
  try {
    await navigator.clipboard.writeText(text);
    toast(done, [], false, "success");
  } catch (e) {
    const reason = errorMessage(e);
    console.warn(`lumir: 复制${noun}失败：${reason}`); // i18n-exempt: log
    toast(COPY_BLOCK_FAILED_TOAST(reason));
  }
}

/**
 * 行号 gutter 复制菜单的反馈（change gutter-copy-menu-dec20）：
 * 与块级复制共用同一条剪贴板通道与 toast 机制。菜单项已带好逐字写出的串 `target`（`{path}:{line}`，
 * 拼法唯一真源在 `src/gutter-copy.ts`）；选择项后走这里。
 *
 * 成功 = success tone 的 D947，`{target}` 是逐字写入剪贴板的那串（回执与剪贴板同一份）；
 * 失败（剪贴板不可用 / 权限被拒）给 D155 的 toast 并另记一条 console 线索。MUST NOT 静默，
 * MUST NOT 在写失败时显示成功提示。失败诊断与上屏只写一份（`reportCopyFailure`）。
 * 无路径文档不弹菜单（`gutterCopyItems` 返回空清单）——防再犯的兜底，MUST NOT 编造路径。
 */
function reportCopyFailure(reason: string, target?: string): void {
  const what = target === undefined ? "行号位置" : ` ${target}`; // i18n-exempt: log
  console.warn(`lumir: 复制${what}失败：${reason}`); // i18n-exempt: log
  toast(t("D155", { reason }));
}

async function copyPathLine(target: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(target);
    toast(t("D947", { target }), [], false, "success");
  } catch (e) {
    reportCopyFailure(errorMessage(e), target);
  }
}

/**
 * 行号 gutter 右键菜单的装配（change gutter-copy-menu-dec20）：按会话类型取项集（vault 内
 * 相对 + 绝对、vault 外只读只有绝对），在指针处弹菜单；选中后走 copyPathLine 同一条
 * 剪贴板 + toast + 失败通道。无路径时项集为空：不弹菜单、不写剪贴板、不产生诊断。
 *
 * 主动关闭把焦点还给右键前的归属：落在编辑器正文里走该 pane 的 focusPreservingReadingPosition()
 * （M280 口径，MUST NOT 裸 view.focus()），其它可见元素原样聚焦（preventScroll）；不可用则回
 * 活跃文档 pane 入口。被动关闭不抢焦点，并在原归属是跳转输入条时收起它（等价于它自己的
 * focusout 合同；打开菜单时那次 focusout 由 goto-line 的 shouldKeepOpenOnFocusOut 放行，免得
 * 临时 gutter 随输入条一起被卸掉）。
 */
function openGutterCopyMenu(request: GutterCopyRequest): boolean {
  const items = gutterCopyItems(
    { path: request.path, external: request.external, line: request.line, root: loadedRoot },
    vaultAbsolutePath,
  );
  if (items.length === 0) return false;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const fromGotoInput = previous !== null && previous.closest(".lumir-goto") !== null;
  gutterCopyMenu.open({
    x: request.x,
    y: request.y,
    items: items.map((item) => ({ label: item.label, run: () => void copyPathLine(item.text) })),
    restoreFocus: () => restoreGutterCopyFocus(previous),
    onPassiveClose: () => {
      if (fromGotoInput && gotoLine.isOpen()) gotoLine.close(false);
    },
    // 行号格标记（change mark-gutter-menu-line-jan01）随菜单关闭撤掉：编辑器给的回调。
    onClose: request.onClose,
  });
  return true;
}

/** 菜单主动关闭后把焦点还给右键前的归属；编辑器正文走该 pane 的既有交还入口（M280）。 */
function restoreGutterCopyFocus(previous: HTMLElement | null): void {
  if (previous !== null && previous.isConnected) {
    for (const pane of docPanes()) {
      const handle = (pane.handle as { kind: "doc"; editor: EditorHandle }).editor;
      if (handle.view.contentDOM.contains(previous)) {
        handle.focusPreservingReadingPosition();
        return;
      }
    }
    previous.focus({ preventScroll: true });
    return;
  }
  focusActiveDocPaneEntry();
}

// 设置与 modeline 共用同一运行期栏宽；range 只记录各自手势起点，不复制当前值。
function commitContentWidth(width: number): void {
  configSetUiValue("content_width", width).catch((e: unknown) => {
    errorToast(WIDTH_SAVE_FAILED_TEXT(errorMessage(e)));
    logEvent("config_warning", { source: "content-width", message: errorMessage(e) });
  });
}

/** Harness 栏宽的唯一配置写通道（change widen-harness-reading-column-dec17）：取消勾选写 JSON null。 */
function commitHarnessContentWidth(value: number | null): void {
  configSetUiValue("harness_content_width", value).catch((e: unknown) => {
    // 写失败只降级为提示、不回滚运行期值（与编辑器栏宽同一手势合同）。
    errorToast(WIDTH_SAVE_FAILED_TEXT(errorMessage(e)));
    logEvent("config_warning", { source: "harness-content-width", message: errorMessage(e) });
  });
}

// Harness 栏宽运行期状态（null = 跟随编辑器栏宽）；浮层与设置「阅读」节共用这一份，
// 两个入口只登记 DOM，不各存当前值或草稿（spec「Harness 栏宽的入口与持久化」）。
const harnessWidthControls = createHarnessWidthControls({
  getEditorWidth: () => editor.contentWidth(),
  onCommit: commitHarnessContentWidth,
  onSync: () => contentWidthControls.sync(),
});

const contentWidthRanges: Array<{ range: HTMLInputElement; output: HTMLOutputElement }> = [];
const contentWidthControls: ContentWidthControls = {
  register(range, output) {
    const gesture = createContentWidthGesture({
      getWidth: () => editor.contentWidth(),
      setWidth: (width) => editor.setContentWidth(width),
      onCommit: commitContentWidth,
      onSync: () => contentWidthControls.sync(),
    });
    bindContentWidthRange(range, gesture);
    contentWidthRanges.push({ range, output });
    contentWidthControls.sync();
  },
  registerHarness(entry) {
    harnessWidthControls.register(entry);
  },
  sync() {
    const width = editor.contentWidth();
    for (const { range, output } of contentWidthRanges) {
      range.value = String(width);
      range.setAttribute("aria-valuetext", WIDTH_VALUE_TEXT(width));
      output.value = t("D1101", { width });
    }
    harnessWidthControls.sync();
  },
};
const contentWidthPopover = createContentWidthPopover({
  mount: document.body,
  trigger: shell.modelineContentWidth,
  controls: contentWidthControls,
});

// cron 指示钮与任务面板（change add-cron-task-visibility-dec20，v2）：打开会话复用结果通知
// 点击的恢复实现（handleCronOpenSession）。指示钮形态与面板结构见 src/cron-view.ts。
const cronUi = createCronUi({
  mount: document.body,
  trigger: shell.modelineCron,
  openSession: (vault, sessionId) => {
    void handleCronOpenSession({ vault, session_id: sessionId });
  },
  landAt: (vault, target) => void landAt(vault, target),
  onIndicatorChange: () => {
    // 首次状态已应用：唤醒等待它的被拒提示（冷启动重放早于首次 cron:state 的场景）。
    cronIndicatorGate.markKnown();
    syncCronToastNow();
  },
});

// cron 提示条堆叠与同步观察者（change fix-cron-rejection-notice-dec21）：装配期建空容器（live region
// 先于消息存在），并对面板 / 锚点 / modeline 右段 / 堆叠自身挂 ResizeObserver，任何几何变化都重同步。
installCronToastSync();

// 左栏宽度（change add-sidebar-resize-hide-and-root-create，design §1）——唯一运行期真源 =
// `documentElement` 上的 `--layout-sidebar-w`；`.app-shell` 的网格首列与 `.titlebar-traffic`
// 的宽读同一 token，两处因此像素对齐（不存在第二份宽度数值）。
//
// 两个量分工（design §1.2 的两层钳制）：`sidebarWidthIntent` 是**用户意图值**（静态区间
// [180, 480]，＝落盘值）；写进 token 的是**显示值**（再按窗口四成钳一次，不落盘）。窗口变窄
// 再变宽时按意图值重新施加，因此意图值 MUST NOT 被显示钳制改写。
let sidebarWidthIntent = DEFAULT_SIDEBAR_WIDTH;

/** 宽度的**唯一施加点**：写 token + 同步分隔条的 ARIA 值语义（显示值，不是意图值）。
 *  ARIA 的三个值跟着**当前可调区间**走（窗口过窄时上限是四成、下限跟着放宽）——否则
 *  `aria-valuenow` 会落在 `aria-valuemin` 之外，读屏读到一个自相矛盾的可调区间。 */
function applySidebarWidth(width: number): void {
  const limit = sidebarWidthLimit(window.innerWidth);
  const display = clampSidebarWidthForViewport(width, window.innerWidth);
  document.documentElement.style.setProperty(SIDEBAR_WIDTH_TOKEN, `${display}px`);
  shell.sidebarDivider.setAttribute("aria-valuemin", String(Math.min(SIDEBAR_WIDTH_MIN, limit)));
  shell.sidebarDivider.setAttribute("aria-valuemax", String(limit));
  shell.sidebarDivider.setAttribute("aria-valuenow", String(display));
}

/** 设置意图宽度（拖拽与启动装配共用）：存意图值 + 施加一次显示值。 */
function setSidebarWidth(width: number): void {
  sidebarWidthIntent = clampSidebarWidth(width);
  applySidebarWidth(sidebarWidthIntent);
}

// 分隔条拖拽（design §1.2）：拖拽期只写 token（rAF 合并、零 IPC），松手且值有变化时经既有
// 合并写通道落盘一次；写失败降级为 toast + 诊断日志，运行期宽度**不回滚**（与栏宽 D3 同口径）。
// 句柄的 destroy 只在重建 / 测试路径用得上，装配层没有第二套侧栏生命周期，因此不留引用。
createSidebarDrag({
  divider: shell.sidebarDivider,
  getWidth: () => sidebarWidthIntent,
  setWidth: (width) => setSidebarWidth(width),
  onCommit(width) {
    configSetUiValue("sidebar_width", width).catch((e: unknown) => {
      errorToast(SIDEBAR_SAVE_FAILED_TEXT(errorMessage(e)));
      logEvent("config_warning", { source: "sidebar-width", message: errorMessage(e) });
    });
  },
});

// 窗口尺寸变化：按同一式子重钳**显示值**（不写盘——盘上存的是用户意图值）。只读意图值，
// 不回写它：窗口恢复后侧栏自动回到用户拖出来的宽度。cron 提示堆叠也随窗口重同步（复用同一监听）。
window.addEventListener("resize", () => {
  applySidebarWidth(sidebarWidthIntent);
  syncCronToastNow();
});

// 编辑器区域的"暂不支持预览 / 错误提示"覆盖层：显示提示时藏起**该 doc pane** 的编辑器本体。
//
// M317 2.6：提示**点名跟随活跃 pane**——`showNotice` 的文案由打开动作给的 path 派生（打开 /
// 重载的落点就是活跃 pane）。change fix-no-tab-empty-state-nov27 起覆盖层也**挂进活跃 doc
// pane 的挂载元素**（原来挂 `shell.editorRow`、`inset:0` 会盖住 harness / composer）：它只覆盖
// 自己那个 pane，harness 面板与 composer 仍在场且可输入；切换活跃 pane 时由 `placeNotice`
// 在同一同步点换宿主。跨 pane 的批量提示（切 vault 守卫）维持既有「数量 + 当前 vault」口径，
// 取的是全部 pane 的 dirty 并集（save.vaultSwitchBlock），逐路径键控不变。
const notice = document.createElement("div");
notice.className = "editor-notice";
notice.hidden = true;
// 初态挂在 pane 行盒（change add-persistence-health-status-nov23 的层序前提）；首次显示时由
// `placeNotice` 移进活跃 doc pane 的 `.editor-pane`——那里是 `position: relative` 的定位包含块，
// `inset:0` 因此只覆盖该 pane。保持 hidden 时位置不影响任何像素。
shell.editorRow.append(notice);

/** 覆盖层当前藏起的编辑器（`view.dom.style.display = "none"` 的施加对象）。覆盖层换宿主 /
 *  撤下时 MUST 由这里恢复，不能按「当时的活跃 pane」现取——活跃 pane 可能已经变了。 */
let noticeHostEditor: EditorHandle | null = null;

/** 把覆盖层放到**活跃 doc pane** 里并藏起它的编辑器。幂等；未显示时是空操作。 */
function placeNotice(): void {
  if (notice.hidden) return;
  const pane = activeDocPane();
  const assembly = paneAssemblies.get(pane.id);
  const mountEl = assembly?.mountEl ?? shell.editorPane;
  if (notice.parentElement !== mountEl) mountEl.append(notice);
  const next = assembly?.handle.kind === "doc" ? assembly.handle.editor : null;
  if (noticeHostEditor === next) return;
  if (noticeHostEditor !== null) noticeHostEditor.view.dom.style.display = "";
  noticeHostEditor = next;
  if (noticeHostEditor !== null) noticeHostEditor.view.dom.style.display = "none";
}

/** 当前长驻表面的重绘钩子（首启 tips 在语言切换后按当前语言重建）：undefined = 没有长驻表面。 */
let relabelNotice: (() => void) | undefined;

/** 覆盖层的唯一渲染口：一句提示 + 可选的动作按钮（动作只在空态档出现）。 */
function renderNotice(text: string, action?: { label: string; run: () => void }): void {
  notice.replaceChildren();
  const line = document.createElement("p");
  line.className = "editor-notice-text";
  line.textContent = text;
  notice.append(line);
  if (action !== undefined) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "editor-notice-action";
    button.textContent = action.label;
    button.addEventListener("click", action.run);
    notice.append(button);
  }
  notice.hidden = false;
  placeNotice();
  // 覆盖层在场时宿主 pane 的空工作区让位：不可见按钮 MUST NOT 留在 Tab 序里。
  syncEmptySurfaces();
}

function showNotice(text: string) {
  relabelNotice = undefined;
  renderNotice(text);
}

/** 首启 tips 的 DOM 重绘（语言切换走 relabelNotice；不重开 harness、不改 flag）。 */
function renderFirstRunTips(): void {
  if (!firstRunTipsVisible) return;
  const hadFocus = firstRunTipsEl === document.activeElement;
  const next = createWorkspaceTips("first-run-workspace");
  if (firstRunTipsEl === null) shell.editorPane.append(next);
  else firstRunTipsEl.replaceWith(next);
  firstRunTipsEl = next;
  if (hadFocus) next.focus();
}

/** 首启空态：tips 挂 root doc pane（不是 editorRow 的 .editor-notice，后者会盖住 harness）。
 *  flag 先置真，`openHarnessPane(false)` 内部的 syncActiveDocument → renderAllTabStrips
 *  因此已经看到 tips 门，不会先点亮空工作区再撤下。 */
function showFirstRunTips(): void {
  firstRunTipsVisible = true;
  renderFirstRunTips();
  relabelNotice = renderFirstRunTips;
  renderAllTabStrips();
  firstRunTipsEl?.focus();
}

/** 撤下 tips：清 flag、移除 DOM、恢复可编辑性；由 showEditor 统一调用。 */
function hideFirstRunTips(): void {
  if (!firstRunTipsVisible) return;
  firstRunTipsVisible = false;
  firstRunTipsEl?.remove();
  firstRunTipsEl = null;
  renderAllTabStrips();
}

function showEditor() {
  if (firstRunTipsVisible) hideFirstRunTips();
  relabelNotice = undefined;
  notice.hidden = true;
  if (noticeHostEditor !== null) {
    noticeHostEditor.view.dom.style.display = "";
    noticeHostEditor = null;
  }
  // 覆盖层撤下后空工作区按「有没有标签」重新在场（有文档时仍隐藏）。
  syncEmptySurfaces();
}

// 瞬时提示（锚点缺失 / 创建结果 / 解析错误）：**发起它的 pane** 右下角浮条，自动消隐。
// M420：归属锚定（不跨 pane）——以前挂 `.pane-editor`（整个编辑器列），分栏态下编辑器列
// 的右下角就是右 pane（可能是 harness），于是「左 pane 里保存」的提示落在右 pane 上，
// UX 逻辑不准确（Alex 2026-10-10 原话）。现在锚到发起 pane 的挂载元素 `.editor-pane`；
// 单 pane 时 `.editor-pane` 与 `.pane-editor` 像素等价（零基线漂移），分栏时才分开。
// 归属判据收敛在下面的 toastOwnerMount / harnessPaneMount（单一来源，调用方不各判一次）。
// sticky 的提示（如退出被拦截）不自动消隐，点击浮条本体关闭——守卫类反馈
// 不允许在用户看到之前消失。同一 pane 的多条提示纵向堆叠在该 pane 右下角的容器里、互不遮盖
//（change propose-toast-stack-dec11，规则见 openspec ui-design-system「提示条的纵向堆叠、同文本
// 合并与瞬态数量上限」与 src/toast-stack.ts）：无动作的同文案同语气提示合并为一条并显示 ×N；
// 瞬态同时最多 3 条；带动作的常驻提示仍按文案去重（M107：连按 Cmd+Q 复用既有浮条，不显示计数）。
// tone "success" 给浮条加 ✓ 前缀（定稿 direction-c 屏 5 toast），只用于「用户
// 动作已成功完成」的确认；警告 / 纯信息保持 neutral 不带 ✓（语义口径，
// tower 裁决 2026-09-25）。tone "error"（change add-eink-error-markers-dec11）给后端失败（命令拒绝、
// 错误信封、后端事件携带的失败码；经 errorText 或 errorMessage 都算）：✕ 前缀 + 提示条内竖条 + 关闭钮
// + role="alert"，8 秒后自动消失（时长读 toast-stack 的唯一映射）；前端本地判定的一次性轻提示（含
// 浏览器剪贴板失败）保持原语气。归类门禁：tests/unit/error-toast-tone.test.ts。
//
// M254 起多一个尾部参数 `onDismiss`：**sticky 浮条被点掉**（用户没有选任何出口、只把
// 浮条关掉）时通知调用方。批量关闭（标签右键菜单的「关闭其他 / 右侧」）靠它知道该停手：
// 那条路径逐个问脏标签，用户点掉浮条等于「没答复」，后面的标签一律不动。动作钮的点击
// MUST NOT 走这一路（见下面的 stopPropagation），因此它只表示「浮条被点掉」这一种情形。
// 自动消隐的浮条不通知——它们没有「被用户点掉」以外的生命周期事件可报。

/** sticky 浮条的可选键盘关闭面（独立评审 P2-2）：只有显式传 `dismissible` 的调用才追加
 *  原生可聚焦关闭钮与 Escape 处理；不传时 DOM / 行为与旧调用逐字节一致（零基线漂移）。 */
interface ToastOptions {
  /** 追加一个原生 `<button>` 关闭钮（Tab 可达；Enter / Space 触发 click）。 */
  dismissible?: boolean;
  /** 关闭钮的读屏名（dismissible 时给出；缺省回落到英文 Close）。 */
  dismissLabel?: string;
  /** 关闭后若先前焦点已失效，回落的合理工作位置（不传则不移焦；旧调用零变化）。 */
  focusFallback?: () => HTMLElement | null;
  /** 归属的提示条堆叠容器（change fix-cron-rejection-notice-dec21 的 cron 提示专用）；
   *  不传时按 owner 找 / 建 pane 堆叠。 */
  stack?: HTMLElement;
  /** 文案之前的前置图标节点（cron 时钟）；缺省只有语气字形（success ✓ / error ✕）。 */
  leadingIcon?: HTMLElement;
  /** 整条提示不换行：文案（含其中的 vault 相对路径）与动作按钮都 `white-space: nowrap`，
   *  提示条自身随文案变宽。窄面板里按钮文字被拆成两行、路径在中间断开很难看（真机 2026-12-23
   *  现场），而且折行后 AX 暴露的文本不是连续串、验收场景读不到提示。**不拆 DOM**（文案仍是
   *  一个文本节点，AX 仍是一条连续串）；不传时 DOM 与旧调用逐字节一致。 */
  nowrap?: boolean;
}

/** toast 的归属挂载元素（M420）：提示锚定到**发起它的 pane** 右下角，不跨 pane。
 *
 *  归属判据（收敛在装配层这一处，调用方不各判一次——REVIEW.md 「同一语义两处真源」条）：
 *   - 默认 = **活跃 doc pane** 的挂载元素 `.editor-pane`：编辑器 / 保存 / 标签 / 大纲 /
 *     链接跟随 / 复制等提示都由「用户正在操作的那个文档 pane」发起，落它的右下角；
 *   - harness 面板发起的提示（摘录跳回失锚 D372）由调用方显式经 `harnessPaneMount()` 指定
 *     ——面板不是 doc pane，不在 `activeDocPane()` 的解析面里。
 *  定位包含块 = `.editor-pane`（`position: relative`，见 src/style.css）：它在从 toast 到根
 *  的整条祖先链上没有任何 `overflow` 裁切者（`.pane-editor` / `.app-shell` / body 都无），
 *  因此 overlay-visibility 合同的 O1/O3 结构上成立；单 pane 时它与旧包含块 `.pane-editor`
 *  像素等价（零基线漂移），分栏时才把提示收进各自的 pane。 */
function toastOwnerMount(): HTMLElement {
  return paneAssemblies.get(activeDocPane().id)?.mountEl ?? shell.editor;
}

/** harness pane 的挂载元素（面板触发的提示锚它，M420）；无 harness pane 时退回默认归属。 */
function harnessPaneMount(): HTMLElement {
  for (const assembly of paneAssemblies.values()) {
    if (assembly.handle.kind === "harness") return assembly.mountEl;
  }
  return toastOwnerMount();
}

function toast(
  text: string,
  actions: Array<{ label: string; run(): void }> = [],
  sticky = false,
  tone: ToastTone = "neutral",
  onDismiss?: () => void,
): HTMLElement {
  return showToast(toastOwnerMount(), text, actions, sticky, tone, onDismiss);
}

/** 失败出口的提示条（change add-eink-error-markers-dec11，tasks 4.2 归类规则）：**后端失败**（命令
 *  reject / 错误信封，无论经 `errorText` 取文案表还是经 `errorMessage` 套模板）走 error 语气（✕ +
 *  竖条 + 关闭钮，8 秒）。前端本地判定的一次性轻提示（含浏览器剪贴板失败）MUST NOT 走这里——
 *  它们保持原语气与原停留。 */
function errorToast(text: string): HTMLElement {
  return toast(text, [], false, "error");
}

/** 关闭 sticky 后的焦点回还（独立视觉复核 P2-2）：优先先前焦点；失效（断开 / 不再渲染）
 *  时用调用方给的合理工作位置；两者都没有时保持浏览器现状，不强行把焦点落到 `body`。 */
function restoreToastFocus(
  target: HTMLElement | null,
  fallback?: () => HTMLElement | null,
): void {
  if (target !== null && target.isConnected && target.getClientRects().length > 0) {
    target.focus();
    return;
  }
  const next = fallback?.() ?? null;
  if (next !== null && next.isConnected && next.getClientRects().length > 0) next.focus();
}

/** 每个 pane 的提示条堆叠容器（change propose-toast-stack-dec11）。所有提示条都进它，纵向排列、
 *  互不遮盖；容器是 live region（role="status"，aria-atomic="false"：新增一条只播新增的）。
 *  容器在 pane 装配时就建好（createPaneHandle），live region 要先于消息存在；这里找不到时同步补建，
 *  只是兜底（挂载元素被重建 / 回落到 `shell.editor` 的路径）。 */
function toastStackOf(owner: HTMLElement): HTMLElement {
  for (const child of owner.children) {
    if (child instanceof HTMLElement && child.classList.contains(TOAST_STACK_CLASS)) return child;
  }
  const stack = document.createElement("div");
  stack.className = TOAST_STACK_CLASS;
  stack.setAttribute("role", "status");
  stack.setAttribute("aria-atomic", "false");
  owner.append(stack);
  return stack;
}

/** 一条提示条的运行期记录（元素 → 记录，WeakMap：元素被外部直接 `remove()` 时随元素一起回收）。 */
interface ToastRecord {
  text: string;
  tone: ToastTone;
  kind: ToastKind;
  hasActions: boolean;
  /** 自动消失计时器；常驻型为 null。 */
  timer: number | null;
  /** 计时到期的时刻（Date.now 口径）；收起次序读它算剩余可见时间。 */
  expiresAt: number;
  count: number;
  textEl: HTMLElement;
  countEl: HTMLElement | null;
}
const toastRecords = new WeakMap<HTMLElement, ToastRecord>();

/** 移除一条提示条的**唯一出口**：自动消失、上限收起、关闭钮、点击常驻提示、动作钮点击都走这里。
 *  它负责取消该条的计时器——任何路径提前移除后都不会留下去操作已移除元素的悬空计时。 */
function removeToast(el: HTMLElement): void {
  const record = toastRecords.get(el);
  if (record !== undefined && record.timer !== null) {
    window.clearTimeout(record.timer);
    record.timer = null;
  }
  el.remove();
}

/** 起 / 重起自动消失计时（常驻型没有计时）。时长读 toast-stack 的唯一映射。 */
function armToast(el: HTMLElement, record: ToastRecord): void {
  if (record.kind === "persistent") return;
  if (record.timer !== null) window.clearTimeout(record.timer);
  const ms = lifetimeMs(record.tone, record.hasActions);
  record.expiresAt = Date.now() + ms;
  record.timer = window.setTimeout(() => removeToast(el), ms);
}

function toastCountText(count: number): string {
  return `×${count}`;
}

function showToast(
  owner: HTMLElement,
  text: string,
  actions: Array<{ label: string; run(): void }> = [],
  sticky = false,
  tone: ToastTone = "neutral",
  onDismiss?: () => void,
  options: ToastOptions = {},
): HTMLElement {
  const stack = options.stack ?? toastStackOf(owner);
  const hasActions = actions.length > 0;
  const kind = toastKindOf(sticky, hasActions);
  if (kind === "persistent" && hasActions) {
    // 带动作按钮的常驻提示（守卫类：保存冲突 / 外部修改 / 关标签确认等）沿用既有的按文案去重：
    // 返回旧元素，不显示计数。M254（reviewer r1 P2-1）：去重命中时返回的是**旧**元素，本次调用的
    // actions / onDismiss 一律不接上线。对「关标签确认」那条链路（`src/tabs.ts` 的 showCloseConfirm）
    // 这等于**本次提问拿不到自己的答复**：它在批量关闭里等的是「这个标签关掉了没有」，而答复挂在
    // 本次调用的回调上。就地调用 onDismiss 把这件事如实报回去——调用方按「没答复」处理
    //（`settle(false)`），批量在该标签之前干净停手，MUST NOT 静默挂起一个永不 resolve 的
    // 批量动作。其余调用方不传 onDismiss，行为一字不变。
    for (const el of shell.editor.querySelectorAll<HTMLElement>(".lumir-toast[data-sticky-text]")) {
      if (el.dataset.stickyText !== text) continue;
      onDismiss?.();
      return el;
    }
  }
  if (!hasActions) {
    // 同文本合并：同一堆叠里已有文案、语气、类别（常驻 / 瞬态）都相同的无动作提示条时不新建，
    // 在它上面显示 ×N，瞬态同时重置计时。类别必须相同：常驻提示不能被并进一条会自己消失的
    // 瞬态里，反之亦然。取代旧的「无动作常驻提示按文案去重」（那条只返回旧元素、不计数）；
    // onDismiss 仍就地调用，语义同旧去重（关标签批量流程靠它得知「没有答复」）。
    const key = mergeKey(text, tone);
    for (const el of stack.querySelectorAll<HTMLElement>(":scope > .lumir-toast")) {
      const record = toastRecords.get(el);
      if (record === undefined || record.hasActions || record.kind !== kind) continue;
      if (mergeKey(record.text, record.tone) !== key) continue;
      record.count += 1;
      if (record.countEl === null) {
        record.countEl = document.createElement("span");
        record.countEl.className = "toast-count";
        // 紧随文案 span：动作钮与关闭钮（若有）都在它之后。
        record.textEl.after(record.countEl);
      }
      record.countEl.textContent = toastCountText(record.count);
      armToast(el, record);
      onDismiss?.();
      return el;
    }
  }
  if (kind === "transient") {
    // 瞬态上限：同一堆叠里瞬态已达上限时，新的这条进入前先收起一条既有的（次序见 pickEviction）。
    const els: HTMLElement[] = [];
    const entries: StackEntry[] = [];
    for (const el of stack.querySelectorAll<HTMLElement>(":scope > .lumir-toast")) {
      const record = toastRecords.get(el);
      if (record === undefined) continue;
      entries.push({
        id: els.length,
        kind: record.kind,
        tone: record.tone,
        remainingMs: Math.max(0, record.expiresAt - Date.now()),
      });
      els.push(el);
    }
    const victim = pickEviction(entries);
    if (victim !== null) removeToast(els[victim]);
  }
  const el = document.createElement("div");
  el.className = "lumir-toast toast-surface";
  // 整条不换行（终态提示）：提示条随文案变宽，见 ToastOptions.nowrap。
  if (options.nowrap === true) el.classList.add("lumir-toast--nowrap");
  // 语气标记（change add-eink-error-markers-dec11）：样式挂 `data-tone`；播报档在创建元素时按 tone
  // 直接设：error 自带 role="alert"（assertive），neutral / success 不自带、靠堆叠容器的 status 播报
  //（toast-stack change design §5 的口径：只有一档，不另建映射函数）。neutral / success 不写任何属性，
  // DOM 与改前逐字节一致。嵌套 alert-in-status 是否重复播报未验证（没有读屏软件可测）。
  if (tone === "error") {
    el.dataset.tone = tone;
    el.setAttribute("role", "alert");
  }
  // 关闭钮 / Escape 的判据只在 toast-stack 一处：显式 dismissible 的 sticky，或 error 语气。
  const closable = isClosable(tone, sticky, options.dismissible === true);
  // 焦点回还的基线必须在浮条插入 DOM 之前取：插入本身不改焦点，但关闭钮的 Tab / 点击会。
  // 只对带关闭钮的提示条取；普通 toast / 旧 sticky 的 activeBeforeToast 恒 null，
  // dismiss 的清理动作与旧实现逐字节一致（独立视觉复核 P2-2）。
  const activeBeforeToast =
    closable &&
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body &&
    document.activeElement !== document.documentElement
      ? document.activeElement
      : null;
  const dismiss = (): void => {
    // error 提示条的焦点回还只在「焦点本来就在条内」时做（键盘关闭）：鼠标点 × 时焦点不在条内，
    // 不该把焦点从用户正在操作的地方挪走。显式 dismissible 的 sticky 照旧恒回还。
    const focusInside = el.contains(document.activeElement);
    removeToast(el);
    onDismiss?.();
    if (options.dismissible || (closable && focusInside)) {
      restoreToastFocus(activeBeforeToast, options.focusFallback);
    }
  };
  if (tone === "success") {
    const check = document.createElement("span");
    check.className = "toast-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    el.append(check);
  } else if (tone === "error") {
    // 与 ✓ 对称的前缀字形节点（对读屏隐藏，可见文本不依赖它）；竖条是 CSS 伪元素（style.css）。
    const glyph = document.createElement("span");
    glyph.className = "toast-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "✕";
    el.append(glyph);
  }
  if (options.leadingIcon !== undefined) {
    // cron 时钟图标（neutral 语气的被拒提示）：纯装饰，可访问名在文案里（「定时任务：」前缀）。
    options.leadingIcon.setAttribute("aria-hidden", "true");
    el.append(options.leadingIcon);
  }
  const span = document.createElement("span");
  span.textContent = text;
  if (options.nowrap === true) span.className = "toast-text--nowrap";
  el.append(span);
  const record: ToastRecord = {
    text,
    tone,
    kind,
    hasActions,
    timer: null,
    expiresAt: 0,
    count: 1,
    textEl: span,
    countEl: null,
  };
  toastRecords.set(el, record);
  for (const action of actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = action.label;
    btn.className = "toast-action";
    if (options.nowrap === true) btn.classList.add("toast-action--nowrap");
    btn.addEventListener("click", (event) => {
      // 动作钮的点击不得冒到浮条本体那条「点掉即关闭」的监听上（M254）：那条现在还要
      // 通知 onDismiss，而钮已经给出答复（选了某个出口）。少了这一行，「保存并关闭」这条
      // 异步出口会被紧随其后的 done(false) 抢先作废——批量关闭在保存落地前就停手了。
      event.stopPropagation();
      removeToast(el);
      action.run();
    });
    el.append(btn);
  }
  if (closable) {
    // 原生按钮（不是给 div 加 tabindex）：Tab 可达、Enter / Space 触发 click，读屏名由
    // aria-label 给出；可见像素是 × glyph。只在显式 dismissible 的 sticky 与 error 语气上追加，
    // 其余旧调用不传 options，DOM 与既有基线零变化（独立评审 P2-2）。关闭钮走 dismiss →
    // removeToast，同时取消自动消失计时（不留悬空计时）。error 的读屏名取文案表 D961「关闭提示」。
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", options.dismissLabel ?? (tone === "error" ? t("D961") : "Close"));
    const glyph = document.createElement("span");
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "×";
    close.append(glyph);
    close.addEventListener("click", (event) => {
      // 与动作钮同一条防冒泡：点击关闭钮不得再走浮条本体那条「点掉即关闭」的监听。
      event.stopPropagation();
      dismiss();
    });
    el.append(close);
    // Escape：复用项目唯一准入 escapeDisposition（不能只看 event.key）——
    //   组合期 / keyCode 229 = ignore（不关、不消费，交还输入法）；
    //   ⇧/⌘/⌃/⌥+Escape = swallow（只 preventDefault，不关 sticky）；
    //   普通 Escape = close（preventDefault 后关闭，顶层 escapeRouter 因 defaultPrevented 让路，
    //   不会连带关闭 harness 面板）。
    el.addEventListener("keydown", (event) => {
      const disposition = escapeDisposition(event);
      if (disposition === "ignore") return;
      if (disposition === "swallow") {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      dismiss();
    });
  }
  if (sticky) {
    el.dataset.stickyText = text;
    el.addEventListener("click", () => dismiss());
  }
  // 归属堆叠容器：发起 pane 的 `.editor-pane` 里那一个（容器自己 position: absolute，包含块
  // 仍是 `.editor-pane`；单条时几何与改前逐值相等，分栏时提示条仍收进各自的 pane）。
  stack.append(el);
  armToast(el, record);
  return el;
}

/** dirty 守卫提示的标识类与保存链路的其余决策都在 src/save-controller.ts；
 *  main.ts 只装配（M127）。原 fileRequest 与 documentGeneration 恒同增同减，
 *  已合并为 controller 的世代号，兼作 editor 装载（reloadSession）的 requestId。 */
const save = createSaveController({
  editor,
  container: shell.editor,
  toast,
  // 恢复新开目标，不能把等待期间的新输入当成允许被替换的内容。
  openFile: (path, intent) =>
    openFile(path, openKind(path), intent === "current" ? "current" : "new", false, undefined, {
      lateDirty: "abort",
      replacePinned: intent === "current",
    }),
  invalidateResolve: () => linkFollow.invalidate(),
  showEditor: () => showEditor(),
  isNoticeHidden: () => notice.hidden,
  // 外部改写 / 冲突放弃的**就地重载**（M286）：这一路不走 openFile，因此阅读位置与遮罩收口
  // 都必须在重载处补上——前者与 openFile 的 `restoreFor` 是同一个 store 的同一条口子，
  // 后者见下面 `closeDocumentOverlays` 的说明。
  restoreReadingPosition: (path) => readingPositions.restoreFor(path),
  documentReplaced: () => closeDocumentOverlays(),
});

// ---------------------------------------------------------------------------
// 崩溃备份失败的 sticky 横幅（change add-persistence-health-status-nov23 design §5.3）
// ---------------------------------------------------------------------------
//
// 位置：文档区顶部、标签条之下、正文之上。两个**相互独立**的子条件共用这一条横幅：
//   - 写失败子条件（`failedBackups` 非空）：受影响文档数 + 首个路径 + 「全部保存」；
//   - 枚举失败子条件（`recoveryListFailed`）：无法检查残留备份 + 「重新检查」。
// 在场 ⇔ 任一子条件成立；两个都清除才撤下。数据源只有 save-controller 的失败集合
// （本文件 MUST NOT 另存一份）。
//
// 布局：`.pane-editor` 是分栏容器；横幅 `flex: 0 0 100%`，容器 `flex-wrap: wrap` 让它在
// 首行独占一条、pane 落到第二行。`hidden` = `display:none` ⇒ 健康态零占位、零像素漂移。
const recoveryBanner = document.createElement("section");
recoveryBanner.className = "recovery-banner";
recoveryBanner.setAttribute("role", "status");
recoveryBanner.hidden = true;
shell.editor.prepend(recoveryBanner);

/** 横幅的一段子条件：文案 + 它自己的动作钮（两段可同时在场，各自带动作）。 */
function recoveryBannerSegment(
  text: string,
  actionLabel: string,
  run: () => void,
): HTMLElement {
  const segment = document.createElement("div");
  segment.className = "recovery-banner-segment";
  const label = document.createElement("span");
  label.textContent = text;
  const action = document.createElement("button");
  action.type = "button";
  action.className = "recovery-banner-action";
  action.textContent = actionLabel;
  action.addEventListener("click", run);
  segment.append(label, action);
  return segment;
}

/** 按双子条件重绘横幅（只在集合变化时调用一次；不重建编辑器 / transcript）。 */
function renderRecoveryBanner(): void {
  const failures = save.recoveryFailures();
  if (failures.paths.length === 0 && !failures.listFailed) {
    recoveryBanner.replaceChildren();
    recoveryBanner.hidden = true;
    return;
  }
  const segments: HTMLElement[] = [];
  if (failures.paths.length > 0) {
    segments.push(
      recoveryBannerSegment(
        t("D956", { n: String(failures.paths.length), path: failures.paths[0] }),
        t("D958"),
        () => void save.saveAllDirty(),
      ),
    );
  }
  if (failures.listFailed) {
    segments.push(
      recoveryBannerSegment(t("D957"), t("D959"), () => void save.checkRecovery()),
    );
  }
  recoveryBanner.replaceChildren(...segments);
  recoveryBanner.hidden = false;
}

save.onRecoveryFailureChange(() => {
  renderRecoveryBanner();
  // 标签读屏名 / 悬停提示的「备份失败」后缀跟着失败集合走（可见像素零变化）。
  renderAllTabStrips();
});
renderRecoveryBanner();

function emitReadiness(name: string, detail: object = {}): void {
  window.dispatchEvent(new CustomEvent(`lumir:${name}`, { detail }));
}

// 轻量大纲（M148）：modeline 左段的当前位置指示段 + ⌘⇧O 浮层。能力与浮层本体在 src/toc.ts，
// 装配侧只提供四样：编辑器视图、是否有当前文件（空态不显示指示段）、当前文档的模式与 code 语言
// （M197：md 走标题大纲、code 走符号大纲，语言名从扩展名注册表取——单一来源），以及无条目时的
// 提示出口（toast：D84 与 M197 的两条新文案）。指示段与浮层都挂 modeline（M211 从旧标题区迁来），
// 浮层向上展开、不动布局。
const toc = createToc({
  // M317 2.1：内容源活读**活跃 pane** 的 view（构造期不再钉死 root）。刷新挂钩经
  // trackEachView 挂到每个 pane 的视图上（含未来 pane），跨 pane 切换由 syncActiveDocument
  // 调 toc.sourceChanged() 即时换源。
  view: () => editor.view,
  indicator: shell.modelineSection,
  mount: shell.modeline,
  // 图片会话（M629）不是文本文档：没有大纲可给，指示段不显示（与「无当前文件」同一条出口）。
  // ⌘⇧O 的入口在命令层按 isDocSession 挡掉（见命令表的 toc.toggle）。
  hasFile: () => {
    const session = editor.activeSession();
    return isDocSession(session) && session.path !== undefined;
  },
  // 活读前台会话的模式与路径（切标签 / 切 vault 后自动跟上）：语言名只在这里派生一次，
  // toc 侧不再自己从路径推。模式经 textModeOf 投影——toc 只认 md / code 两档（图片会话
  // 永远走不到这里，hasFile 已为假）。
  context: () => {
    const session = editor.activeSession();
    return {
      mode: textModeOf(session.mode),
      language: session.path === undefined ? null : codeLanguageOfPath(session.path),
    };
  },
  toast,
});
// 大纲的视图更新挂钩挂到每个 pane 的视图上（现存 root + 未来 pane 由 viewTrackers 重放）：
// 非活跃 pane 的事件也挂着，等它成为活跃 pane 后立刻可捕获。
trackEachView((view) => toc.track(view));

editor.onReady((event) => {
  emitReadiness(event.phase, event);
});

// ---------------------------------------------------------------------------
// 标签（M149）：会话模型、标签栏 DOM、切换 / 关闭动作与标签右键菜单（M254）在
// src/tabs.ts，这里只装配——把本文件才知道的入口交给它（save / 解析缓存失效 / 覆盖层 /
// 同步点 / 浮层挂点 / 提示出口 / 树定位（M300），逐项见 TabsDeps）。
// M316 起实例恒经 createPaneTabs 产出（每 pane 一个，口径见该函数注释）；窗口级命令
// 走 activeTabs()（活跃 pane 的标签条），跨 pane 激活走 activateSessionInOwnerPane。
// ---------------------------------------------------------------------------

const rootPaneAssembly = paneAssemblies.get(1);
if (rootPaneAssembly === undefined || rootPaneAssembly.handle.kind !== "doc") {
  throw new Error("main: root pane 装配记录缺失"); // i18n-exempt: log
}
rootPaneAssembly.tabs = createPaneTabs(1, rootPaneAssembly.handle.editor, rootPaneAssembly.stripEl);

// ---------------------------------------------------------------------------
// 多 vault 切换器（M163，change multi-vault-workspaces 的 3.x / 4.x）：列表浮层、切换流程的
// 请求侧、按 vault 的标签会话与装载后恢复都在 src/vault-switcher.ts。这里只装配它看不到的
// 东西：树头部入口、当前 vault 的打开链路（dirty 前置门 + vault_open_path + 装载）、
// 会话的 ipc、以及恢复时装载内容的那条既有链路（openFile）。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 装载的即时反馈与阶段读数（M252，Alex 真机反馈原话：「切换 vault 时，会卡住几秒。我会愣住，
// 以为刚才点击没点中，然后才出现系统的转圈提示，我才明白在加载中」）
// ---------------------------------------------------------------------------

/** 装载指示：标题栏右端的无文案转圈（形态与口径在 src/vault-switcher.ts 的工厂里）。
 *  **常态 hidden**，只在「用户发起的装载 + 它之后的会话恢复」这一段出现——空闲态的标题栏
 *  布局与像素逐值不变。 */
const vaultLoading = createVaultLoadingIndicator(shell.titlebar);

/** 装载阶段的耗时读数（定位「几秒卡在哪一段」，读法见下面的 phaseMs）。
 *  阈值取 250ms：低于它的装载在真机上感知不到等待，记下来只会稀释日志。 */
const VAULT_PHASE_SLOW_MS = 250;

/** 把一段装载阶段的耗时落进诊断日志：只在超过阈值时写一条 `slow_callback`（既有事件名 +
 *  白名单字段 name/ms，不新增事件、不动 Rust 侧——与 src/toc.ts 的 code_structure_parse
 *  同一条通道）。读数落在 `<config>/lumir/logs/*.jsonl` 里 grep `vault_load` 即可，
 *  Alex 真实 vault 上的「几秒」也能因此就地量出来，不必等 agent 复现。
 *
 *  `always` 用于**本 change 动过的那一段**（恢复段，M283）：阈值口径下「变快了」会表现成
 *  「日志里没有这一行」，与「这一段没跑」不可区分——改动的卖点因此无法被读数证明。其余段
 *  （open / tree）沿用阈值：它们不因本 change 改变，读数用 release harness
 *  （`src-tauri/tests/vault_open_readings.rs`）量。 */
function phaseMs(startedAt: number, name: string, always = false): void {
  const ms = performance.now() - startedAt;
  if (!always && ms <= VAULT_PHASE_SLOW_MS) return;
  logEvent("slow_callback", { name, ms: ms.toFixed(1) });
}

/** 用户发起的装载共用一层壳：起指示 → run → 失败时立刻收（失败路径上不会有会话恢复，
 *  指示必须由这里撤下）。**成功路径的收口不在这里**——它挂在装载后的会话恢复跑完那一刻
 *  （见 applyVault 尾部）：会话恢复（建壳 + 激活项的内容装载）是异步的，而 M283 之前 Alex
 *  感知到的「卡住几秒」正落在「逐标签装载内容」这一段（现在只剩一次装载），
 *  指示要盖住它才算「加载完成才消失」。 */
async function loadUserVault(run: () => Promise<void>): Promise<void> {
  vaultLoading.begin();
  try {
    await run();
  } catch (e) {
    vaultLoading.end();
    throw e;
  }
}

/** 守卫类粘性提示的出口：先撤下既有守卫浮条再挂新的（M163 r1 P2-1——toast 的 sticky 去重按
 *  文案命中会复用旧元素，而守卫浮条的动作带着「切到哪一个」，复用等于把后一次请求的 proceed
 *  丢掉；来由见 src/vault-switcher.ts 的 createGuardPromptPresenter）。 */
const showGuardPrompt = createGuardPromptPresenter({
  clearPrevious: () => save.clearGuardToasts(),
  // 挂上守卫提示族的标识类：dirty 清除时由 save.clearGuardToasts 整批撤下。
  toast: (text, actions, sticky) =>
    void toast(text, actions, sticky).classList.add(SAVE_GUARD_TOAST_CLASS),
});

/** 切换流程的门与闸（M163 的 4.1–4.3；状态机与三动作在 src/vault-switcher.ts，可脱离
 *  DOM 单测）。判据来自 save-controller 的 vaultSwitchBlock（M149 口径原样）。 */
const switchGate = createVaultSwitchGate({
  block: () => save.vaultSwitchBlock(),
  // 「保存并切换」的写盘段：只在这里补一条读数（`vault_load_flush`，M283 的 1.1）。
  // 干净路径不走这里，因此不会出现这条读数——「有没有写盘」与「有没有这条读数」一一对应。
  saveAll: async () => {
    const startedAt = performance.now();
    try {
      editor.flushDeferredUrlTitle();
      return await save.saveAllDirty();
    } finally {
      phaseMs(startedAt, "vault_load_flush");
    }
  },
  // 写盘段的指示窗口（M283 的 2.1）：同一个引用计数与装载壳共用，因此「写盘 → 装载 → 会话
  // 恢复」是一个连续在场的窗口（两段之间的交接见 vault-switcher.ts 的 saveThenRun）。
  saveAllWindow: vaultLoading,
  currentName: () => vaultName,
  notify: (text, actions) => showGuardPrompt(text, actions),
  // `fail` 只收 errorText 渲染的失败（vault-switcher.ts 的调用点逐个核过）→ error 语气。
  fail: (message) => errorToast(message),
});

/** 「未注册目录 + 存在失效注册项」时的两出口浮条（M121/M126 既有形态；M163 r1 P1-1 起两个
 *  动作在**动作时点**也过 dirty 门——浮条 sticky、可无限期存活，期间产生的修改不许被静默
 *  丢弃；门在 vault_open_path 提交之前，见 src/vault-switcher.ts 的 createVaultRemapPrompt）。 */
const remapPrompt = createVaultRemapPrompt({
  guard: guardVaultSwitch,
  // 用普通 sticky 浮条（**不**挂守卫提示族的标识类）：它说的是「这个目录还没注册」，
  // 与 dirty 无关——挂上族标会让一次成功的保存把它一并撤下，用户手上那条路径确认提示就没了。
  notify: (text, actions) => void toast(text, actions, true),
  displayName: (path) => baseName(path),
  // 用户发起的装载：装载指示从「作为新 vault 打开」这个动作的时点起（M252）。
  openPath: async (path, check) => {
    await loadUserVault(async () => {
      const opened = await vaultOpenPath(path, true);
      await commitOpenedVault(opened, check);
    });
  },
  remap: async (id, path) => {
    await vaultRemap(id, path);
  },
  // `fail` 只收 errorText 渲染的失败 → error 语气。
  fail: (message) => errorToast(message),
});

/** 撤销一次 vault 移除（M646，spec「撤销恢复原注册项」）：按移除前的原值把注册项写回，再把
 *  列表刷新回同一份口径。
 *
 *  不打开、不切换：用户刚移除的东西回来了，不该顺手把他带走（清单里的那一行回来就够了）。
 *  浮层关着时 `refresh()` 是 no-op——下次打开本来就会重拉，这里不维护背景镜像。 */
async function undoVaultRemove(entry: RemovedVault): Promise<void> {
  try {
    await vaultRestore(entry);
  } catch (e) {
    errorToast(errorText(e));
    return;
  }
  switcher.refresh();
}

// 按 vault 键控的活动记录（change extend-harness-activity-across-vaults-nov23 design §4.1）：
// 装配层创建并注入面板与切换器——**一份**记录同时服务标题栏钮与行标记（单一生产者）。
// 它是纯内存、非持久化：应用重启 / webview 重载后从空 store 起算（未读水位不回放）。
const vaultActivity = createVaultActivityStore();
/** 同 vault 多会话的活动账本（change harness-multisession-dec16）：面板是唯一写者；切换器行的 vault 级
 *  读数在**读侧**把它与 `vaultActivity` 聚合（任一会话在途 ⇒ 在途；未读失败档优先）。 */
const sessionBook = createSessionBook();

/** 各 vault 的**实际后端打开根**（稳定 id → `VaultInfo.root`）：只由 `applyVault` 写入。
 *  显式删除 / 重定位时 `drop` 必须按它（`vault_list` / `RemovedVault.path` 是注册表原值，
 *  旧拼写与事件键不同，拿它清理会误删当前标题栏仍在用的记录）。取不到就**不 drop**——
 *  记录留到重载也不冒误删可见状态的风险（design §9.1）。 */
const actualVaultRoots = new Map<string, string>();

/** 行 / 删除载荷 → 实际后端打开根（取不到返回 null：宁可不 drop）。 */
function actualRootOf(row: { id: string; path: string }): string | null {
  const known = actualVaultRoots.get(row.id);
  if (known !== undefined) return known;
  // 兜底：本次装载的 vault 根与行路径逐字相同（同一份后端表示）时也可安全使用。
  if (loadedRoot !== undefined && samePath(row.path, loadedRoot)) return loadedRoot;
  return null;
}

const switcher: VaultSwitcherHandle = createVaultSwitcher({
  mount: shell.root, // 浮层挂点取 app-shell 根：左栏两个容器都 overflow:auto，挂进去会被裁掉
  entry: () => tree.vaultEntry(),
  toast,
  // 入盘快照的输入（M318）：逐 **doc** pane 的会话与前台路径 + 分隔比例 + harness 在场位，
  // 全部活读装配层的真实状态。前台路径取该 pane 的前台标签（与 `save.displayedPath()` 同源
  // ——它也是活跃 doc pane 的前台，只是这里**逐 pane** 取，不另存一份副本）。harness pane
  // 恒零标签，不进 panes 数组（ADR 0008 Decision 1/6）。
  layout: () => ({
    panes: docPanes().map((pane) => ({
      sessions: (pane.handle as { kind: "doc"; editor: EditorHandle }).editor.sessions(),
      activePath: (pane.handle as { kind: "doc"; editor: EditorHandle }).editor.activeSession()
        .path,
    })),
    ratio: splitRatio,
    harnessPane: paneLayout.panes().some((pane) => pane.handle.kind === "harness"),
  }),
  list: () => vaultList(),
  // 行级活动标记：与标题栏钮**同一份**按 vault 键控的记录。键是后端根路径；旧拼写对不上时
  // 按无记录处理（fail-closed，不显示标记、不猜映射）。
  activityOf: (path) => mergeVaultReading(vaultActivity.of(path), sessionBook.list(path)),
  subscribeActivity: (listener) => {
    const stopStore = vaultActivity.subscribe(listener);
    const stopBook = sessionBook.subscribe(listener);
    return () => {
      stopStore();
      stopBook();
    };
  },
  requestSwitch: (row) => guardVaultSwitch((check) => switchToVault(row.path, check)),
  requestAdd: () => requestAddVault(),
  requestRelocate: (row, siblings) => guardVaultSwitch((check) => requestRelocate(row, siblings, check)),
  // 移除（M646，spec「vault 移除」）：只删注册表项，盘上的目录 / 文件与 per-id 数据不动
  //（后端 `vault_remove` 是唯一写点）。
  requestRemove: async (row) => {
    let removed: RemovedVault | null;
    try {
      removed = await vaultRemove(row.id);
    } catch (e) {
      // 失败的两件事各归一层（reviewer r1 P1）：用户侧的人话提示在这里给（`vault_remove_current`
      // / `vault_remove_failed` 经 `ERROR_COPY` 取文案），浮层侧靠这次 **rethrow** 把该行从确认态
      // 还原。只 toast 不 rethrow 会让行停在确认态、看起来像删掉了；只 rethrow 不 toast 则用户
      // 只看到行弹回去、没有任何解释（D563 于是成了死文案）。
      errorToast(errorText(e));
      throw e;
    }
    // 记录随显式删除一起丢弃（change extend-harness-activity-across-vaults-nov23 §9.1）：
    // 只在能指名**实际后端打开根**时 drop——注册表原值在旧拼写下与事件键不同，按它清理会
    // 误删当前标题栏仍在用的记录（取不到实际根时宁可不 drop，记录留到重载）。
    const removedRoot = actualRootOf(row);
    if (removedRoot !== null) vaultActivity.drop(removedRoot);
    // null = 该注册项已经不在了（重复删除 / 竞态）：浮层照常重拉（那一行本来就会消失），
    // 但没有原值就没有撤销提示——MUST NOT 编一条指向不存在注册项的「撤销」。
    if (removed === null) return;
    // 非 sticky（8s 后自消）：多次移除各自的撤销互不顶掉；sticky 会按文案去重并一直挂着，
    // 正是这里不要的。
    toast(
      vaultRemovedText(row.name),
      [{ label: t("D561"), run: () => void undoVaultRemove(removed) }],
      false,
    );
  },
  expanded: (expanded) => tree.setVaultEntryExpanded(expanded),
  // 收起浮层后把焦点交还编辑器（M186）：这三条一起构成「交还焦点 MUST NOT 改变阅读位置」。
  // 滚动位置只存在于 scrollDOM、不属于 CM state。把焦点放进编辑器是**浏览器**接管的视口动作
  //（聚焦时保证光标可见），本应用左右不了它何时发生——用户「滚着读」时光标停在别处，那一刻就
  // 可能把整篇正文拽回光标处（表现为跳回篇首）。这里不预测它，只在前后把位置守住：先取快照、
  // 聚焦之后再写回。取 / 写都走 CM 自己的滚动快照通道（与切标签恢复滚动位置同一份实现）：
  // 直接写 scrollDOM.scrollTop 会被滚动锚点维护改掉（M149 实测差 242px）。
  readingPosition: () => editor.view.scrollSnapshot(),
  restoreReadingPosition: (snapshot) => editor.view.dispatch({ effects: snapshot }),
  // 收起浮层交还焦点走统一入口：空工作区落静态 region，有文档落正文（M186 的阅读位置快照
  // 仍由 vault-switcher 的 handOffFocus 在前后取 / 写，见其注释）。
  focusEditor: () => focusActiveDocPaneEntry(),
  getSession: (vaultId) => vaultSessionGet(vaultId),
  putSession: (vaultId, panes, ratio, harnessPane) =>
    vaultSessionPut(vaultId, panes, ratio, harnessPane),
  // 会话恢复的「在不在 vault 内」同样补一次批量存在探测（spec「装载后恢复标签列表」）：
  // 惰性条目不在枚举结果里，但它们是真文件——用户从 `.local` 打开的教程下次启动照常回来。
  pathsExist: (paths) => fsPathsExist(paths),
  // 恢复前把 pane 布局摆成存储的形状（M318 tasks 5.3 的第一步 + HP1 的 harness 位；
  // 单 pane 存储不出第二 pane，harness 在场与否照存储恢复）。
  applyPaneCount: applyStoredLayout,
  // 会话恢复的第一步（M283 的 3.2）：**当帧建壳**——为每个条目建一个「有路径、内容未装载」的
  // 标签，落进**它自己所属的那个 doc pane**（M318：按 pane 恢复；`pane` 是 doc pane 序数——
  // harness 在场时它不占序数位）。不可打开的文件类（binary）不成壳，交回 store 计入跳过数
  //（与它此前必然装载失败同口径，行为不变）。
  //
  // 图片（M629，design §1.4）：**放行**，建图片会话（`loaded === false`，不建文本壳）；
  // 字节装载留到它成为前台（`ensureActiveSessionLoaded` 的图片分支）。恢复失败（文件已被
  // 删除 / 超过上限）不在这里判——标签照建，失败由查看面显示占位（spec：MUST NOT 静默丢标签）。
  createShell: (path, pane) => {
    const plan = shellPlanOf(path);
    if (plan === "skip") return false;
    const target = docPanes()[pane];
    if (target === undefined || target.handle.kind !== "doc") return false;
    if (plan === "image") target.handle.editor.createImageSession(path);
    else target.handle.editor.createShellSession(path);
    return true;
  },
  // 恢复 pin 状态：按存储的 pin 顺序给该 pane 已建好的壳依次落 pin（change add-pinned-tabs-dec19）。
  applyPins: (pane, paths) => {
    const target = docPanes()[pane];
    if (target === undefined || target.handle.kind !== "doc") return;
    const sessions = target.handle.editor.sessions();
    applyStoredPins(
      paths.flatMap((path) => sessions.filter((session) => session.path === path)),
    );
  },
  // 壳建齐的一拍把标签栏刷成完整列表（`syncActiveDocument` 是渲染标签栏的唯一落点）。
  shellsBuilt: () => syncActiveDocument(),
  // 装载**文档内容**（恢复时只对激活项与它的退化候选调用；其余标签留到首次成为前台）：
  // 走既有打开链路，壳态标签落进它自己的会话（`openFile` 的壳态分支），不新建标签；
  // `quiet` 为真时不上屏失败覆盖层——批量路径的失败由一次计数提示承担。
  // 键名 `openPinned` 由 vault-switcher 的 deps 定；落点意图按 M254 的新口径取 "new"——
  // 每个文件新开一个标签（壳态命中时不新开：`openFile` 按 path 命中已在会话里的壳，装进它
  // 自己所属的 pane）。`pane` 是条目所属 doc pane 的序数（同 createShell），作为**显式落点**
  // 交给 openFile：恢复装载因此不走「打开意图落在活跃 pane」，标签归位原 pane（M321）。
  openPinned: (path, pane) => openFile(path, openKind(path), "new", true, pane),
  activate: (path) => {
    const session = editor.sessionForPath(path);
    if (session !== undefined) activateSessionInOwnerPane(session);
  },
  onEmptyVault: () => {
    // 一个标签都没恢复出来时的落点。两种到达方式（M283 起）：
    //   1. 会话里没有任何可用条目（或本来就没有历史）⇒ 标签栏本来就空（没有会话就一个壳都
    //      不建），正文呈统一**空工作区**（与首启共享四条产品特有 tips，无按钮）——空
    //      vault 与普通无 Tab 是同一个状态，不再有 D107 覆盖层这一套第二表面；
    //   2. 壳建出来了、但激活项与全部退化候选的正文都读不出来（例如会话里只有超过读取上限的
    //      大文件）⇒ 标签栏里确实有标签，**不说「还没有打开的文件」这句假话**，只撤下覆盖层
    //      让标签栏自己说话（每个标签的真实状态在它被点开时由打开链路的既有提示呈现——
    //      那时 `quiet=false`，失败会上屏）。
    if (editor.sessions().some((session) => session.path !== undefined)) {
      showEditor();
      return;
    }
    // 首启资格在 applyVault 入口领取；这里只消费「当前 vault 是首个领取者且未消费」的一次。
    // 首个 vault 恢复出标签时不会走到这里，资格在 applyVault 的恢复收尾被清掉，后续空
    // vault 不继承。
    if (loadedVaultId !== null && firstRunClaim.matches(loadedVaultId)) {
      firstRunClaim.consume();
      showFirstRunTips();
      openHarnessPane(false);
      renderAllTabStrips();
      return;
    }
    // 普通无 Tab：撤下可能残留的覆盖层，空工作区由同一同步点在所有 doc pane 上呈现。
    showEditor();
  },
  // `warn` 只收 errorText 渲染的失败（vault-switcher.ts 三处调用点）→ error 语气。
  warn: (text) => errorToast(text),
});

// ---------------------------------------------------------------------------
// 文件树条目操作（M244，change file-tree-context-menu；M530 起含拖拽移动）：右键菜单、内联
// 编辑提交、删除确认、拖拽移动
//
// 分工：菜单浮层 / 确认框 / 改名回响抑制在 src/tree-menu.ts（无 ipc 依赖、可单测），内联
// 编辑与拖拽的行 DOM 在 src/tree.ts，**动作**在这里——只有装配层同时拿着 vault 根、编辑器
// 会话与保存链路。四个共同点：
//   1. 全部经后端 command 落地（ADR 0002 §3：webview 不直接触文件系统），唯一例外是
//      「复制完整路径」（纯剪贴板，spec 明确零新命令）；
//   2. 成功后的**树**一律等 watcher 回响收敛（唯一收敛通道，不自绘补丁——design §4.7），
//      唯一例外是新建文件的自动打开（走读取链路，与树展示解耦）；
//   3. 失败一律 toast 人话（后端错误信封的 message 已是人话），MUST NOT 静默。
// ---------------------------------------------------------------------------

const renameEcho = createRenameEchoGuard();

// ---------------------------------------------------------------------------
// 图片语义命名（change add-semantic-image-naming，M577）
//
// 链路：粘贴落盘（暂存名）→ 前端投递 `attachment_semantic_name`（不 await）→ 后端异步改名 +
// 全 vault 引用改写 → 结果回来时对账打开中的会话 + 一条带「撤销」的 toast。
//
// **回声抑制为什么不能沿用「invoke 发起时登记」**：扫描之前前端不知道哪些笔记会被改写（那
// 只有后端知道）。后端在 rename 与逐篇写盘**之前**广播 `attachment:naming`（from → to +
// 笔记清单），前端收到即登记——与 `renameEcho` 同一守卫、同一消费点，只是登记时刻由事件驱动。
// 写盘批次的窗口比一次菜单改名长，登记带上更宽的 TTL。
// ---------------------------------------------------------------------------

/** 语义命名写盘批次的抑制窗口（ms）：一次改名 + 逐篇 CAS 改写都在一次后台任务里完成
 *  （模型调用已在扫描之前结束），15 秒对写盘 + FSEvents debounce 是宽裕的余量。 */
const SEMANTIC_ECHO_TIMEOUT_MS = 15_000;

const semanticEcho = createRenameEchoGuard();

/**
 * 每次命名任务的回声抑制句柄，按 `from`（图片的旧路径）键控。
 *
 * 后端的 `attachment:naming` 事件在写盘**之前**到达，因此登记在这里；任务收口（结果回来 /
 * IPC 失败 / 撤销失败）时**主动撤除**——design §5.3 的「结果返回并推进基准后撤除」那条，
 * 评审 r1 P2-3 判定缺失。只靠 TTL 会让窗口尾部到达的真实外部变更被一并吞掉。
 */
const semanticEchoHandles = new Map<string, Array<() => void>>();

function clearSemanticEchoes(from: string): void {
  for (const cancel of semanticEchoHandles.get(from) ?? []) cancel();
  semanticEchoHandles.delete(from);
}

/** 撤销失败时不知道 `from`（令牌只存在于后端），只能整批撤——撤销一次只有一个任务在途。 */
function clearAllSemanticEchoes(): void {
  for (const handles of semanticEchoHandles.values()) {
    for (const cancel of handles) cancel();
  }
  semanticEchoHandles.clear();
}

onAttachmentNaming((echo) => {
  const handles = semanticEchoHandles.get(echo.from) ?? [];
  handles.push(semanticEcho.register(echo.from, echo.to, SEMANTIC_ECHO_TIMEOUT_MS));
  for (const note of echo.notes) {
    handles.push(semanticEcho.register(note, note, SEMANTIC_ECHO_TIMEOUT_MS));
  }
  semanticEchoHandles.set(echo.from, handles);
}).catch(() => {}); // 无 Tauri 后端（纯浏览器预览）时静默忽略

/** 投递一次命名并消费结果（失败静默：命名是可选增强，后端已把业务失败收敛成 skipped）。 */
async function semanticName(task: SemanticNameTask): Promise<void> {
  let outcome: NamingOutcome;
  try {
    outcome = await attachmentSemanticName(task);
  } catch {
    clearSemanticEchoes(task.path);
    return;
  }
  // 对账（含基准推进）完成之后才撤除抑制：顺序反了的话，写盘事件可能落在「抑制已撤、
  // 基准还没推进」的窗口里，被当成外部修改（dirty 文档弹假冲突）。
  await reconcileNaming(outcome);
  clearSemanticEchoes(task.path);
  if (outcome.status !== "renamed" || outcome.new_name === null) return;
  const name = outcome.new_name;
  const token = outcome.undo_token;
  toast(
    t("D469", { name }),
    token === null ? [] : [{ label: t("D470"), run: () => void semanticUndo(token) }],
    false,
    "success",
  );
}

/** 撤销一次改名（toast 动作的唯一出口；失败必须有人话提示——用户显式动作，MUST NOT 静默）。 */
async function semanticUndo(token: string): Promise<void> {
  let outcome: NamingOutcome;
  try {
    outcome = await attachmentSemanticUndo(token);
  } catch (error) {
    clearAllSemanticEchoes();
    errorToast(errorText(error));
    return;
  }
  await reconcileNaming(outcome);
  if (outcome.old_path !== null) clearSemanticEchoes(outcome.old_path);
  else clearAllSemanticEchoes();
  if (outcome.status === "renamed" && outcome.new_name !== null) {
    toast(t("D472", { name: outcome.new_name }), [], false, "success");
  }
}

/**
 * 命名结果的对账（design §5.3 的表格）：
 *   - 图片文件在标签中打开 → `remapSessionPaths` + `save.noteRenamed`（与文件树改名同一条链路）；
 *   - dirty 的可编辑会话 → 用**当前内存文本**重算改写点（引用可能只存在于内存），按编辑事务
 *     应用；该路径若也被后端改过，推进 CAS 基准（否则下次 ⌘S 假冲突）；
 *   - clean 的已装载会话 → 按既有 reload 路径从磁盘重载（盘上已是最终内容）。
 *   - 被跳过（并发修改 / 读失败）的笔记 → 它的 watch 事件被抑制吞掉了，这里按普通外部变更
 *     重新处置（不静默丢一条真实变更；处置内部按 revision 判回声）。
 */
async function reconcileNaming(outcome: NamingOutcome): Promise<void> {
  const oldPath = outcome.old_path;
  const newPath = outcome.new_path;
  if (outcome.status !== "renamed" || oldPath === null || newPath === null) return;
  for (const remap of editor.remapSessionPaths(oldPath, newPath)) {
    save.noteRenamed(remap.from, remap.to);
  }
  const rewritten = new Map(outcome.rewritten.map((note) => [note.path, note.revision]));
  // dirty：内存重算 + 基准推进（每个会话一次 IPC，await 完再收口——基准没推进就撤抑制
  // 会让后续事件被当成外部修改）。
  const retargets: Array<Promise<void>> = [];
  for (const session of editor.sessions()) {
    const path = session.path;
    if (path === undefined || !session.loaded || !session.editable) continue;
    if (!session.dirty) continue; // clean 分支走下面的磁盘重载
    retargets.push(retargetSession(session, oldPath, newPath, rewritten.get(path)));
  }
  await Promise.all(retargets);
  for (const note of outcome.rewritten) {
    const session = editor.sessionForPath(note.path);
    if (session === undefined || !session.loaded || session.dirty) continue;
    await save.noteRewritten(note.path, note.revision);
  }
  for (const path of outcome.skipped) {
    if (editor.sessionForPath(path) !== undefined) save.handleExternalChange(path, "modified");
  }
  // 后端改写跳过的部分失败（用户的重命名只完成了一部分，需要注意）→ error 语气。
  if (outcome.skipped.length > 0) errorToast(t("D471", { count: outcome.skipped.length }));
}

/**
 * dirty 会话的内存对账（异步 IPC：改写点由 Rust 的 link_graph 算，前端不复制解析语义）。
 *
 * **快照复查**（评审 r1 P2-2）：IPC 往返期间事件循环会插入用户键入，按旧快照的偏移应用
 * 改写点会改错位置甚至越界抛错。因此 apply 前比对当前文本与快照，不一致就用**当前文本**
 * 重算一次；第二次仍不一致则放弃并落一条诊断——放弃意味着内存保留旧名、而下一次保存会把
 * 旧名写回磁盘（后端已改过磁盘引用），所以这条分支 MUST NOT 静默。
 */
async function retargetSession(
  session: EditorSession,
  fromPath: string,
  toPath: string,
  revision: string | undefined,
): Promise<void> {
  const path = session.path;
  if (path === undefined) return;
  let snapshot = session.state.doc.toString();
  let changes;
  try {
    changes = await wikilinkRetargetText(snapshot, fromPath, toPath);
    // IPC 在途期间会话可能被关闭 / 切走：对象已不在会话表里就放弃（不写一份孤儿文本）。
    if (!editor.sessions().includes(session)) return;
    if (session.state.doc.toString() !== snapshot) {
      // 文档变过：用当前文本重算一次（改写点的坐标只对产生它的那份文本成立）。
      snapshot = session.state.doc.toString();
      changes = await wikilinkRetargetText(snapshot, fromPath, toPath);
      if (!editor.sessions().includes(session)) return;
      if (session.state.doc.toString() !== snapshot) {
        logEvent("attachment_naming", { path, code: "memory_retarget_stale" });
        return;
      }
    }
  } catch {
    return;
  }
  if (changes.length > 0) editor.applySessionChanges(session, changes);
  if (revision !== undefined) save.noteRevisionAdvanced(path, revision);
}

const treeMenu = createTreeContextMenu({
  mount: shell.root, // 与 vault 浮层同一挂点：左栏容器 overflow:auto，挂进去会被裁掉
  onSelect: (action, target) => runTreeAction(action, target),
});

/** 确认框正在问的那一条（打开时写入，动作完成 / 取消后清空）。 */
let trashPending: TreeMenuTarget | undefined;

const trashConfirm = createConfirmDialog({
  mount: shell.root,
  onConfirm: () => {
    const target = trashPending;
    if (target !== undefined) void trashEntry(target.path);
  },
  // 焦点归还触发菜单的那一行（对话框关闭即调用；确认路径也在其列）。
  restoreFocus: () => trashPending?.anchor.focus(),
});

/** 菜单动作分发：每个动作只做「起编辑 / 起确认 / 调命令」三件事之一（判定不在这一层）。 */
function runTreeAction(action: TreeMenuAction, target: TreeMenuTarget): void {
  switch (action) {
    case "rename":
      tree.beginRename(target.path);
      return;
    case "new-file":
      tree.beginCreate(target.path, "file");
      return;
    case "new-dir":
      tree.beginCreate(target.path, "dir");
      return;
    case "copy-path":
      void copyVaultPath(target.path);
      return;
    case "reveal":
      void revealInFinder(target.path);
      return;
    case "trash":
      trashPending = target;
      trashConfirm.open({
        title: TRASH_CONFIRM_TITLE(),
        // 目录那一档明示「连同其中全部内容」（裁决点 2 的护栏：删除必须两步 + 可恢复）。
        body:
          target.kind === "dir"
            ? TRASH_CONFIRM_DIR_BODY(target.name)
            : TRASH_CONFIRM_FILE_BODY(target.name),
        confirmLabel: TRASH_CONFIRM_OK(),
        cancelLabel: DIALOG_CANCEL(),
      });
      return;
  }
}

// ---------------------------------------------------------------------------
// 左栏收起 / 展开（⌘B，change add-sidebar-resize-hide-and-root-create design §2）
// ---------------------------------------------------------------------------
// 状态 = `.app-shell` 上的 `is-sidebar-hidden` class（运行期态、不落盘，D2：收起不跨启动）；
// 几何在 src/style.css（首列 0 / 侧栏内容不显示 / traffic 区回到最小宽）。展开只移除 class——
// token 未被改写，宽度因此自动回到收起前的值，不需要单独记忆一份「收起前宽度」。
function sidebarHidden(): boolean {
  return shell.root.classList.contains(SIDEBAR_HIDDEN_CLASS);
}

/**
 * 收起是「隐藏用户可能正在操作的面」，因此先按固定顺序收掉在手状态，再施加 class：
 * ① 关闭树右键菜单；② 进行中的行内编辑按取消处理（不提交半截输入、不留临时行）；
 * ③ 焦点原本在左栏内时交还活跃文档 pane 的编辑器。顺序 MUST NOT 换——尤其焦点判定必须先做：
 * `cancelInlineEdit` 会把输入框从 DOM 里移除，之后 `document.activeElement` 退回 body，
 * 那时再判就读不到「焦点原本在左栏里」这一事实（键盘可用性底线：焦点 MUST NOT 留在不可见元素上）。
 */
function toggleSidebar(): void {
  if (sidebarHidden()) {
    shell.root.classList.remove(SIDEBAR_HIDDEN_CLASS);
    return;
  }
  const focusWasInSidebar =
    shell.fileTree.contains(document.activeElement) ||
    document.activeElement === shell.sidebarDivider ||
    treeMenu.isOpen();
  treeMenu.close(); // ① 菜单关闭（handle 的 close 缺省归还焦点：行元素 / 根菜单的 vault 名入口）
  tree.cancelInlineEdit(); // ② 行内重命名 / 新建按取消处理
  // ③ 交还焦点走 focusPreservingReadingPosition（M280 口径：聚焦不把阅读位置拽回光标处），
  // MUST NOT 写裸 `editor.view.focus()`。
  if (focusWasInSidebar) focusActiveDocPaneEntry();
  shell.root.classList.add(SIDEBAR_HIDDEN_CLASS); // ④ 施加 class
}

/**
 * 复制完整路径（裁决点 4 = 绝对路径）：纯前端剪贴板通道，零后端命令、零 capabilities
 * 增量（spec）。拼接只有一处（`tree.ts` 的 `vaultAbsolutePath`，MUST NOT 在这里再拼一次）。
 *
 * 失败（剪贴板不可用 / 权限被拒）给 toast 人话——不引剪贴板插件。design §5.2 的既定退路
 * 是「行为契约不变地换一条通道」（后端 command + 剪贴板插件），但那条路只在真机实证
 * WKWebView 拒绝时才走；真机场景 47 的剪贴板断言就是这条实证的落点。失败另记一条
 * console 线索：诊断事件名是 Rust 侧的白名单（`logging.rs`），新增名字不在本 change 的
 * 改动面内，因此不借一个语义不符的既有事件名。
 */
async function copyVaultPath(rel: string): Promise<void> {
  const root = loadedRoot;
  if (root === undefined) return; // 未装载 vault 时树不存在，菜单不可能出现（防御性）
  const absolute = vaultAbsolutePath(root, rel);
  try {
    await navigator.clipboard.writeText(absolute);
    toast(COPIED_PATH_TOAST(), [], false, "success");
  } catch (e) {
    const reason = errorMessage(e);
    console.warn(`lumir: 复制路径失败（${rel}）：${reason}`); // i18n-exempt: log
    toast(COPY_PATH_FAILED_TOAST(reason));
  }
}

/** 在 Finder 中显示（§3.4）：只读动作，无 watcher 联动（不产生文件系统变更）。 */
async function revealInFinder(rel: string): Promise<void> {
  try {
    await fsRevealInFinder(rel);
  } catch (e) {
    errorToast(errorMessage(e));
  }
}

/**
 * 移到废纸篓（裁决点 2）：删除经确认框已是两步，这里只负责调命令与失败提示。
 * 成功的**表现**由 watcher 的 deleted 统一收敛：树节点消失（级联子孙）、命中打开中的
 * 文档时走既有的 `handleExternalChange`（sticky「内容未丢失」，不特判、不抑制——
 * design §3.1）。失败则本就没有事件，提示里明说「未删除任何内容」。
 */
async function trashEntry(rel: string): Promise<void> {
  try {
    await fsTrashEntry(rel);
  } catch (e) {
    errorToast(errorMessage(e));
  }
}

/**
 * 拖拽移动（M530）：文件/目录行 drop 到目录行的落点动作。与 submitInlineEdit 的 rename
 * 分支同一套装配口径——改名是同目录移动的特例：
 *   - 回响抑制登记在 **invoke 发起时**（移动对打开中 dirty 文档同样产生 deleted:from +
 *     created:to 的 watcher 批次，不登记会被误报成「检测到外部修改」）；
 *   - 失败 toast 人话（沿用 tree-menu 动作的错误呈现：errorToast(errorMessage(e))，后端失败 → error 语气），并经
 *     tree.endMoveEntry(false) 撤销树侧的登记；
 *   - 成功不做树的自绘补丁（唯一收敛通道是 watcher 回响），只联动打开中的 session：
 *     remap 路径 + 保存链路换键（M244 裁决点 5 的同一理由）+ 表现层一次对齐。
 */
async function moveTreeEntry(from: string, to: string): Promise<void> {
  const cancelEcho = renameEcho.register(from, to);
  let moved: string;
  try {
    moved = await fsMoveEntry(from, to);
  } catch (e) {
    cancelEcho();
    tree.endMoveEntry(false);
    errorToast(errorMessage(e));
    return;
  }
  for (const remap of editor.remapSessionPaths(from, moved)) {
    save.noteRenamed(remap.from, remap.to);
  }
  // 文件 / 目录移动同样改路径键：per-tab 历史里的旧路径一并重映射（change
  // unify-document-navigation-dec06）。
  navHistory.remapAll(editor.sessions(), from, moved);
  syncActiveDocument();
}

/**
 * 内联编辑提交（重命名 / 新建共用）：不管成败都经 `tree.endInlineEdit` 回到那一行——
 * 成功退出编辑态（新名由 watcher 回响收敛），失败留在编辑态并标红（后端是权威，前端的
 * 即时校验只是先手）。重命名另有 tab 联动（裁决点 5），见下面两条分支的注释。
 */
async function submitInlineEdit(request: InlineEditRequest): Promise<void> {
  if (request.mode === "rename") {
    const predicted =
      request.parentRel === "" ? request.name : `${request.parentRel}/${request.name}`;
    // 抑制登记在 **invoke 发起时**（不是成功返回后）：in-flight 窗口内到达的真实外部事件
    // 必须照常归因，失败即撤（回滚消除乱序窗口）。登记的是预测的新路径——与后端
    // `rename_entry` 的返回值同一个公式（`join_rel(parent_rel, new_name)`）。
    const cancelEcho = renameEcho.register(request.path, predicted);
    let renamed: string;
    try {
      renamed = await fsRenameEntry(request.path, request.name);
    } catch (e) {
      cancelEcho();
      tree.endInlineEdit(false, errorMessage(e));
      return;
    }
    // 打开中的文档就地 remap（裁决点 5）：dirty 内容、revision 基准（改名不改字节，CAS
    // 依旧有效）、滚动与光标全部保留；扩展名变化时 mode / editable 由 remap 内部重裁。
    // 返回的路径对逐条喂给保存链路（M278 r1 的第五条路径）：它的 revision 基准与崩溃备份
    // 同样按路径键控，而改名换的正是那个键——不迁的话新路径会落到「未登记磁盘版本」的
    // 不可保存态，旧路径那份备份成为孤儿（下次启动弹一个打不开的恢复提示）。
    // 目录改名时 remap 逐会话给出前缀替换后的新路径，这里天然是批量。
    for (const remap of editor.remapSessionPaths(request.path, renamed)) {
      save.noteRenamed(remap.from, remap.to);
    }
    // 改名换的是路径键：历史 entry 同步迁移，Back / Forward 不会打开已不存在的旧路径。
    navHistory.remapAll(editor.sessions(), request.path, renamed);
    tree.endInlineEdit(true);
    // 表现层一次对齐：modeline 右段读数、标签栏可见文本与 `dataset.path`、树高亮、标签
    // 会话落盘、阅读位置 flush——「当前文档」在装配层的唯一同步点。
    syncActiveDocument();
    return;
  }

  try {
    if (request.mode === "create-file") {
      // 焦点判定（change focus-created-document-nov23）：`claim` 取在 `await` **之前**——此刻
      // 焦点在内联输入框上（`submitting` 已置位，失焦不会取消提交）。装载期间用户若把焦点移
      // 到仍在场的其它目标（树行 / composer / 编辑器），收尾判定据此放弃，不拽回。
      const claim = document.activeElement;
      const created = await fsCreateFile(request.parentRel, request.name);
      tree.endInlineEdit(true);
      // 新建文件成功即自动打开（§3.5）：**不等 watcher 回响**——打开走读取链路，与树的
      // 展示互不依赖。意图取 "new"：新建是用户的显式动作，值得一个自己的标签（M254 起
      // 「自己的标签」就是唯一的标签形态——预览机制已退场，但落点意图仍要显式写出来：
      // openFile 的默认值是 "current"，那是「就地替换前台文档」）。
      // md / 其余类型由 openKind 一处裁决。
      //
      // `passiveOverlayClose` 只为这条创建链路生效（默认 false）：装载**激活阶段**的同步点
      // 会把焦点交还「当前前台文档」，而那一刻前台已是新会话、正文还是旧的——被动关闭把
      // 焦点留给下面的收尾判定。参数必须覆盖激活阶段与装载收尾两段同步点（openFile 内部
      // 逐层透传），只改装载收尾挡不住那一拍。
      const opened = await openFile(created, openKind(created), "new", false, undefined, {
        passiveOverlayClose: true,
      });
      // 打开失败（dirty 守卫等）不聚焦——焦点不能交给一个没有打开成功的旧文档。判定为真
      // 才交还焦点：`body` / `null` / 仍是提交时那个输入框 = 用户没有把焦点移到任何新目标。
      // 走的必须是 M280 唯一合法的交还实现（`focusPreservingReadingPosition`，MUST NOT 裸
      // `view.focus()`）；新文档的阅读位置本来就在原点，写回是空动作，等价于「只聚焦」。
      if (opened && shouldClaimFocus(document.activeElement, claim, document.body)) {
        focusActiveDocPaneEntry();
      }
      return;
    }
    await fsCreateDir(request.parentRel, request.name);
    tree.endInlineEdit(true);
    // 新建子目录不自动展开、不自动打开（§3.6）：条目由 watcher 回响收敛进树。
  } catch (e) {
    tree.endInlineEdit(false, errorMessage(e));
  }
}

// ---------------------------------------------------------------------------
// 文档阅读位置（M194，change remember-reading-position 的 3.x / 4.x）：跨会话记住阅读位置的
// 捕获侧与恢复侧。判定、防抖、清理与上限都在 src/reading-position.ts（无 DOM、可单测），这里
// 只装配它看不到的东西：编辑器的两个口子、ipc、以及三个 flush 时点。
// ---------------------------------------------------------------------------

/** 阅读位置的存储。`activePath` 与标签会话取同一份（前台标签是哪一个），不再各自存副本。 */
const readingPositions = createReadingPositionStore({
  // 阅读位置只记**文本文档**（M629）：图片没有「上次读到哪里」，图片会话对它是空动作
  // （spec「独立查看 vault 图片文件」的「搜索 / 大纲 / 阅读位置三项为空动作」之一）。
  // vault 外只读会话同样不记（M655）：它的键不是 vault 相对路径，键空间与「换 vault 后相对
  // 路径仍有效」的前提都不成立（spec「外部只读标签不记也不恢复位置」）。
  activePath: () => {
    const session = editor.activeSession();
    if (!isDocSession(session) || session.external === true) return undefined;
    return session.path;
  },
  readPosition: () => editor.readScrollPosition(),
  // 装载口径（M280 拆开）：装载复位之后读数取在 scrollTop = 0 上，落点 ≤ 0 即「这条历史就是
  // 篇首」，静默不施加（保 M110 的页首内边距）。运行期那条（切标签 / 交还焦点）的口径不同，
  // 见 `applyScrollPosition`——两者不可互换。
  applyPosition: (position) => editor.applyLoadedScrollPosition(position),
  getPositions: (vaultId) => readingPositionGet(vaultId),
  putPositions: (vaultId, entries) => readingPositionPut(vaultId, entries),
  // 「这个路径还在不在 vault 里」的**批量**读口（change vault-open-ignore-set §4.11）：装载时的
  // 枚举结果不再是 vault 内文件的全集——被 vault 自己的忽略声明挡住的惰性文件在树里可见、
  // 可打开，却永不进枚举，它们的阅读位置 MUST NOT 每次装载都被剪掉。
  pathsExist: (paths) => fsPathsExist(paths),
  // `warn` 只收阅读位置写回的 IPC 失败（reading-position.ts 的唯一调用点）→ error 语气。
  warn: (text) => errorToast(text),
});

// 捕获侧的信号源：滚动容器一滚就通知（同步派发，防抖在 store 里）。订阅一次、挂全局——全应用
// 只有一个 EditorView，「前台文档是谁」由 activePath 活读，不随标签切换重新挂监听。
editor.onScroll(() => readingPositions.scrolled());

/** 前台会话变化后把周边表现层**一次**对齐：正文基准路径、modeline（路径 + 右段派生信息）、
 *  后端 dirty 镜像、大纲指示段、文件树高亮、标签栏。这是「当前文档」在装配层的唯一同步点——
 *  别处的读点一律改为问 editor.activeSession()，不再各自存副本。
 *
 *  `passiveOverlayClose`（change focus-created-document-nov23）只由创建链路的装载传入：
 *  为真时下面两处 `close()` 只收起浮层、不把焦点交还当前前台文档（默认行为逐字不变）。 */
function syncActiveDocument({ passiveOverlayClose = false }: DocumentSwitchOptions = {}): void {
  const session = editor.activeSession();
  // 跳转到行的输入条**不跨会话**（M281）：落点行号只对打开时那份文档有意义，前台文档一换就
  // 收起且不跳转（切标签 / 被外部打开请求置换两条路径都汇到这里）。收起时把焦点交还编辑器
  //（用户接下来的按键应落在新文档上；`focusPreservingReadingPosition` 不改变阅读位置）。
  // 创建链路的装载传入 passiveOverlayClose 时改成被动关闭：装载**激活阶段**的前台已是新会话、
  // 正文却还是旧的，此时交还焦点就是「在 openFile 返回前抢走用户焦点」，事后无法撤销。
  gotoLine.close(!passiveOverlayClose);
  // 按路径快速打开同理（M655 的 spec「前台会话切换时收起」）：输入串指向的是切换前那一刻的
  // 上下文，切换后 MUST NOT 打开任何文件。成功打开那一次也走这里（会话确实换了）——浮层因此
  // 在打开成功时才收起，失败时保持打开、输入内容保留。
  quickOpen.close(!passiveOverlayClose);
  // resolve 的 from 基准不在这里同步：它由 link-follow.ts 的 resolveBase() 活读前台会话
  //（见那边的注释，那份副本曾在装载时序上造成一整批 wikilink 停在 pending）。
  syncModelineMeta();
  syncModelineChanges();
  syncBackendDirty();
  // 指示段与文档同一帧到位（不落在 120ms 节流窗口之后）：见 TocHandle.refresh 的说明。
  toc.refresh();
  // 大纲浮层打开期间活跃 pane / 前台文档变化 ⇒ 内容源即时换源（M317 2.1；未打开时 no-op）。
  toc.sourceChanged();
  // 当前行 + 前台变化时的自动跟随（change tree-follow-jan01；判据与惰性例外都在 tree.ts）。
  tree.followActive(session.path);
  // 标签账本与各 pane 会话表对齐（M317 标签级接线）：这是「标签集合 / 归属变化」的唯一同步点，
  // 开 / 关 / 移动标签与实例内部建会话都汇到这里。
  reconcilePaneLedger();
  renderAllTabStrips();
  // 覆盖层跟随活跃 doc pane（change fix-no-tab-empty-state-nov27）：只在它可见时动作，
  // 换宿主 / 恢复旧 pane 的编辑器都在 placeNotice 里一次完成。
  placeNotice();
  // 标签集合 / 顺序 / 激活项变化后防抖落盘会话（M163）。挂在这个唯一同步点上：切标签、
  // 开文件、关标签都会经过它，别处不必各埋一个「记得写会话」的钩子。
  switcher.sessionChanged();
  // 阅读位置与标签会话同一批 flush（M194，task 3.4）：这是「切文件 / 切标签」在装配层的唯一
  // 同步点，滚动停止后的防抖是主路径、这里是补漏——MUST NOT 只依赖定时器（切走之后没有第二次
  // 机会），也 MUST NOT 只依赖退出路径（那条路径的 invoke 是异步的，可能赶不上界面拆除）。
  void readingPositions.flush();
  // 壳态标签（vault 会话恢复的第一步的产物）首次成为前台时装载它的内容（M283 的 3.5）。
  // 挂在这一个同步点上：标签点击 / ⌃⇥ 轮换 / 关标签后的相邻激活 / 树里点开一个已在会话里的
  // 文件，全部经过它——别处不必各埋一个「记得装载」的钩子。
  ensureActiveSessionLoaded();
  // 图片查看面的在场 / 离场 / 按需读字节（M629）：与「前台会话是谁」同一个同步点——
  // 切标签、关标签、开图片、跨 pane 切换全部汇到这里，别处不另埋钩子。
  syncImageViewer();
}

/** 装载完成后的表现层对齐（打开 / 重载共用）。
 *  解析缓存失效不在这里：它必须发生在装载**之前**（openFile 里 reloadSession 的前一句），
 *  否则会抹掉装载事务里刚发起的在途 resolve，mtime 到达后的重建会重复查询（M227）。 */
function afterLoad(options: DocumentSwitchOptions = {}): void {
  showEditor();
  syncActiveDocument(options);
}

/** 打开一张图片（M629，design §3.2）：命中已开的图片标签则前台化，否则在落点 pane 新建一个
 *  图片标签。
 *
 *  **没有「就地替换前台标签」这一态**：文本会话不能改判成图片会话，而 "current" 意图的两条
 *  来源（链接跟随 / 另存为）都只指向文本路径（`linkableVaultPaths` 与创建链路只产出 md /
 *  code / text）——图片一律新开标签，MUST NOT 为了这个意图把一份文本文档顶掉。
 *
 *  字节装载不在这里：`syncActiveDocument` 的同步点会经 `syncImageViewer` 让该 pane 的查看面
 *  读一次（与文档壳的按需装载同一挂点）。恢复失败（文件已删 / 超限）同样落在这里之后——
 *  标签照建，查看面显示占位。 */
function openImage(path: string, targetPane?: number): boolean {
  const existing = editor.sessionForPath(path);
  if (existing !== undefined) {
    // 与 openFile 的 existing 分支同一口径：恢复路径的显式落点命中他 pane 已开的同一张图时
    // 移动到目标 pane。
    const ownerId = paneEntryOfSession(existing)?.[0];
    const targetPaneId = targetPane === undefined ? activeDocPane().id : docPanes()[targetPane]?.id;
    if (targetPaneId !== undefined && ownerId !== undefined && ownerId !== targetPaneId) {
      moveSessionToPane(existing, targetPaneId);
    }
    activateSessionInOwnerPane(existing);
    showEditor(); // 撤下可能残留的「暂不支持预览」/ 读取错误覆盖层（图片不是二进制）
    syncActiveDocument();
    return true;
  }
  const pane = targetPane === undefined ? activeDocPane() : docPanes()[targetPane];
  if (pane === undefined || pane.handle.kind !== "doc") return false;
  const session = pane.handle.editor.createImageSession(path);
  activateSessionInOwnerPane(session);
  showEditor();
  syncActiveDocument();
  return true;
}

/** 装载口径 + 本次导航的历史凭据（change unify-document-navigation-dec06）。
 *  `navPending` 只由 openFile 的内部路径与 Back/Forward 传；表现层同步不消费它。 */
interface LoadOptions extends DocumentSwitchOptions {
  navPending?: NavPending;
  /** 读盘在途期间目标会话变 dirty 时的收口（change unify-document-navigation-dec06 r1）：
   *  - `new-tab`（缺省）：普通打开按 dirty 合同改落新标签，绝不覆盖；
   *  - `abort`：Back / Forward 安全放弃，文档 / 历史 / dirty 都不动；
   *  - `allow`：显式替换（另存为 / 恢复备份 / 壳态首次装载），dirty 是动作本身的前提。 */
  lateDirty?: "new-tab" | "abort" | "allow";
  /** 强制新建会话：迟到 dirty 退回新标签时 MUST NOT 复用 dirty 的空文档。 */
  forceNewSession?: boolean;
  /** 显式动作（另存为新文件 / 恢复崩溃备份 / Back·Forward）就地替换前台标签时，pin 标签也照常
   *  被替换并保留 pin（change add-pinned-tabs-dec19）；缺省 = 普通打开动作，pin 标签不被替换。 */
  replacePinned?: boolean;
}

// 打开文件：读出文本交给内核装载——模式裁决（以扩展名注册表为唯一事实源：
// .md/.markdown → md 模式；其余已打开的文件一律 code，含未知扩展与 basename
// 无点的文件，M130 方向 A）和附件相对路径解析依赖的 currentFilePath 都在内核里完成
//（spec「模式配置来源」）。不支持的二进制 → 提示而非报错弹窗。
//
// 可编辑性同源于注册表（editable-non-md-files）：md / code / text 三类进可编辑 code/md
// 模式并登记磁盘 revision；image 在下面早于文本装载分流（`openImage`，M629），binary 仍走
// `loadSessionContent` 里的 D25 分支——两条判定都不在这里重复（`kind` 取 `openKind` 一处分类）。
//
// 落点由 intent 决定（M254 起只剩两个取值；文件树与文档内链接的普通点击 / ⌘-点击在
// improve-file-open-harness-affordance-nov26 与 unify-document-navigation-dec06 起共用
// 同一套映射）：
//   - "current"（**默认值**）：当前标签跟随换文档——**文件树普通点击**、**文档内链接普通点击**、
//     另存为新文件 / 恢复备份都是「当前这份文档换个落点」，也是「不传就退化成 M149 之前的行为」
//     这个保守兜底；
//   - "new"：新开一个标签（**文件树 ⌘-点击**、**文档内链接 ⌘-点击 / ⌘⏎**、新建文件后的自动
//     打开、快速打开、会话恢复）。
//
// `targetPane`（pane 下标，缺省 undefined）是**显式落点**，只有会话恢复批量路径传它（M321）：
// 命中他 pane 已开的同文件时，落点取这个指定 pane 而不是活跃 pane——恢复期活跃 pane 是后建的
// 右 pane，用活跃 pane 判定会把左 pane 的激活项「打开即移动」抢走。缺省 = M317 4.2 的「一切
// 用户打开意图落在活跃 pane」。
//
// 返回「这次打开是否成功」——只有 M163 的会话恢复读它（M283 起：**只有激活项那一次**，失败时
// 按存储顺序退化到下一个候选；其余标签的内容留到首次成为前台）。
// `quiet` 为真时**不上屏失败覆盖层**：批量路径里单个文件的失败由一次计数提示承担
//（spec：跳过并给一次计数提示）；其余调用方沿用既有表现，不看返回值。
async function openFile(
  path: string,
  kind: OpenKind,
  intent: "new" | "current" = "current",
  quiet = false,
  targetPane?: number,
  // 创建链路的装载口径（change focus-created-document-nov23）：只有 `submitInlineEdit` 的
  // create-file 分支传 `{ passiveOverlayClose: true }`，其余调用方不传、行为逐字不变。
  // `navPending` 由 Back/Forward 或本函数下方的普通导航创建（change unify-document-navigation-dec06）。
  options: LoadOptions = {},
): Promise<boolean> {
  // 历史凭据只属于「这一次装载」：任何提前返回 / 失败路径都必须 abort（commit 在成功装载的
  // 收尾处，见 loadSessionContent）。`pending` 可能在下方被普通导航替换成 beginPush 的凭据。
  let pending = options.navPending;
  const abortPending = (): void => {
    if (pending !== undefined) navHistory.abort(pending.session, pending);
  };
  // 壳态标签（vault 会话恢复建出来、内容还没装载，M283 的 3.1）：把内容填进**它自己**的
  // 标签，不新建标签（标签栏点击那条路径另有触发点，见 ensureActiveSessionLoaded）。
  const existing = editor.sessionForPath(path);
  // dirty 守卫：无路径的空工作区结构性只读、恒 clean，这一门恒放行；有文件路径的标签之间是
  // 标签切换，不丢内容，因此也不设守卫（M149 的语义变化，见 openspec change add-multi-tabs 的
  // proposal「语义变化」一节）。`save.guard` 的通用 dirty 出口保留给有路径未登记 revision 的
  // 现状（fs-io 的「不可保存文档的保存反馈」）。
  //
  // 壳态分支排在它**之后**：走这条分支的动作（树里点开一个已在会话里的文件）与「点一个已打开
  // 的文件」是同一件事的两态，守卫口径必须一致；会话恢复那条批量路径进入时前台是装载刚复位出的
  // 空文档（clean），守卫照常放行。
  if (editor.activeSession().path === undefined && !save.guard(t("D209"))) {
    abortPending();
    return false;
  }
  // M317 4.2：在活跃 pane 里的「打开」意图命中**他 pane 已开的同文件**时执行**移动**（源 pane
  // 失去它、目标 pane 前台变为它），而不是只把活跃指针切过去；链接跟随命中已开文件同样移动并
  // 激活，当前标签保留。移动不重建 state（见 moveSessionToPane）。
  // M321：落点改用「显式 targetPane（会话恢复）或活跃 pane（用户打开）」——恢复装载条目都在
  // 自己所属的 pane 里建好了壳（owner === target），此判定因此不移动，标签归位原 pane。
  if (existing !== undefined) {
    const ownerId = paneEntryOfSession(existing)?.[0];
    // targetPane 是 **doc pane 序数**（恢复路径传的显式落点；harness pane 不占序数位）。
    const targetPaneId =
      targetPane === undefined ? activeDocPane().id : docPanes()[targetPane]?.id;
    if (targetPaneId !== undefined && ownerId !== undefined && ownerId !== targetPaneId) {
      moveSessionToPane(existing, targetPaneId);
    }
  }
  // 图片文件（M629，design §3.2）：不进文本装载链路——建 / 命中图片标签并前台化，字节装载
  // 由唯一同步点上的查看面触发。`kind === "binary"` 的 D25 分支逐字不变（PDF / 可执行文件
  // 仍在 loadSessionContent 里给提示）。
  if (kind === "image") {
    abortPending();
    return openImage(path, targetPane);
  }
  if (existing !== undefined && !existing.loaded) {
    // 经 `withSessionLoad` 登记在途：装载里的 `tabs.activateTab` 会经同步点回调到
    // `ensureActiveSessionLoaded`，不登记就会为同一个文件并发发起第二次装载。
    // 壳态标签的「首次装载」不是当前标签换文档：历史 index 不移动，凭据作废。
    abortPending();
    return withSessionLoad(existing, () =>
      // 壳态首次装载不是导航：不把（已作废的）凭据交给装载收尾；壳的内容本来就是空的，
      // 装载它就是动作本身（lateDirty allow）。
      loadSessionContent(() => existing, path, kind, quiet, {
        ...options,
        navPending: undefined,
        lateDirty: "allow",
      }),
    );
  }
  // 已经打开的文件一律切到既有标签：不重复开、也不重读（非 md 只读，重读只会把用户
  // 正在看的位置顶掉）。两种意图都适用（M254 之前还有一步「双击 / ⌘-点击一个已打开的
  // 预览标签 = 把它固定住」，预览机制退场后这一步自动消失）。
  //
  // 这一条必须放在 showNotice 与 beginSwitch 之前：切换是同步的，既不需要「正在打开」
  // 这一步，提前 return 也绝不会把「正在打开 / 暂不支持预览」覆盖层留在编辑器上
  //（M149 实测缺陷：留下过一次，`.editor-notice` 从此盖住整块正文且不再撤下，表现为
  //  此后所有点击都被它 intercept——视觉场景 wikilink.spec.ts 就是这样红的）。
  if (existing !== undefined) {
    showEditor(); // 撤下一次更早的、已被这次同步切换取代的「正在打开」覆盖层
    // 上面的移动分支已把「开在他 pane」的同文件移到活跃 pane 并激活；这一句覆盖剩余情形
    //（本就在活跃 pane）与移动分支之外的兜底，已是前台时是 no-op。
    activateSessionInOwnerPane(existing);
    // 目标已在某处打开：只激活 / 移动标签，不换当前标签的文档，也不写历史。
    abortPending();
    return true;
  }
  // 新开一个标签（"new"）或就地替换前台标签（"current"）：会话在快照读成之后才落点——
  // 读失败的请求不许留下一个多余的空标签。落点 = 活跃 pane 的标签条（已裁形态）。
  const active = editor.activeSession();
  const targetSession = options.forceNewSession
    ? editor.createSession()
    : activeTabs().targetSessionFor(intent, { replacePinned: options.replacePinned });
  const replacesCurrent = intent === "current" && targetSession === active;
  if (!replacesCurrent) {
    // 新标签（或图片会话无法就地换轨）：历史从空开始；Back/Forward 的凭据也不能跨到新标签。
    abortPending();
    pending = undefined;
    navHistory.clear(targetSession);
  } else if (pending === undefined && active.path !== path) {
    // 普通导航：当前 entry 的离开行在装载前捕获；进入目标成功后由 loadSessionContent commit。
    pending = navHistory.beginPush(
      targetSession,
      { path, external: false },
      historyLineOf(active),
    );
  }
  return loadSessionContent(() => targetSession, path, kind, quiet, {
    ...options,
    navPending: pending,
  });
}

// vault 外只读打开（M655，change quick-open-file-oct23 的 D2 倾向侧 / design §5.6）：
// 读 → 建只读会话 → reloadSession → afterLoad。**第二条装载入口**——MUST NOT 走
// `loadSessionContent`（它的每一步都假设 vault 相对路径：读快照、登记 revision、阅读位置）。
//
// 逐项不参与（都在别处显式跳过，这里只负责本次打开）：不保存 / 不登记 revision / 不写崩溃
// 备份 / 不参与 watch / 不记阅读位置 / 不入标签持久化 / 不提供链接解析基准 / 不取 mtime。

/** 外部只读会话 → **后端 canonicalize 后的真实路径**（`fs_read_external` 的 `path`）。
 *
 *  `session.path` 保留用户输入的原样绝对路径（标签悬停 / 原键查找 / 行号跳转按它）；这份
 *  映射承担已注册 vault 归属与跨别名去重：注册表存的是 canonicalize 后的根，用户从 Finder /
 *  命令行拿到的 `/tmp/...` 与注册表的 `/private/tmp/...` 是同一个文件。WeakMap 随会话对象
 *  回收，不另存一份可漂移的路径清单。
 *
 *  **缺这条映射时 MUST fail closed**：归属解析只认这里取到的值，MUST NOT 退回 `session.path`
 *  的原样输入兜底——原样输入（如 `/tmp/...`）可能命中另一条注册根，切到错误的 vault。 */
const externalCanonicalPaths = new WeakMap<EditorSession, string>();

/** 按 canonical 路径找已打开的外部会话（别名重复打开的去重：`/tmp/x` 与 `/private/tmp/x`
 *  是同一个文件，MUST NOT 留下两个标签）。缺 canonical 时 MUST NOT 命中任何会话：WeakMap
 *  对没有映射的会话恒返回 `undefined`，拿它直接比较会把任一内部会话判成「同一文件」。 */
function externalSessionForCanonicalPath(
  canonical: string | undefined,
): EditorSession | undefined {
  if (canonical === undefined) return undefined;
  for (const session of editor.sessions()) {
    if (externalCanonicalPaths.get(session) === canonical) return session;
  }
  return undefined;
}

async function openExternalText(path: string, line?: number): Promise<ExternalOpenOutcome> {
  // 外部只读只覆盖文本类（md / code / text）：图片与二进制给一句人话，不打开空标签。
  const kind = openKind(path);
  if (!isTextOpenKind(kind)) {
    return { kind: "failed", message: t("D580", { path }) };
  }

  /** 把一个已建好的外部会话落到前台并按需落行（去重路径与新开路径共用这一份收尾）。 */
  const showExternal = (session: EditorSession): ExternalOpenOutcome => {
    activateSessionInOwnerPane(session);
    afterLoad();
    if (line !== undefined) {
      // 行跳转与 vault 内**同一份**编排；`open` 恒真（文件已经打开了）。目标路径取会话
      // 自己的 `path`（不是本次输入）：同一文件可能用 `/tmp` 与 `/private/tmp` 两种写法
      // 打开，跳转规划必须落在会话实际持有的键上。
      const targetPath = session.path ?? path;
      void openPathAtLine(
        jumpPlanFor(activeEditor(), targetPath, line, () => Promise.resolve(true)),
        targetPath,
        line,
      );
    }
    return { kind: "opened" };
  };

  // 去重：同一绝对路径再次打开 = 切到既有标签（与 vault 内同一条语义；不重读——外部文件的
  // 内容是「打开那一刻的快照」，见 design §9 的已知边界）。
  const existing = editor.sessionForPath(path);
  if (existing !== undefined) return showExternal(existing);
  let snapshot;
  try {
    snapshot = await fsReadExternal(path);
  } catch (e) {
    // 三级分流（事件源头在 Rust，见 fs_io::read_external_text）：`fs_not_found` = 这一级候选
    // 不成立（`/tmp/x.md:12` 的第二级是 `/tmp/x.md`，必须继续试）；`fs_not_a_file` = 是目录；
    // 其余（超限 / 非法编码 / 读失败）按人话上屏、终态。
    if (isCommandError(e)) {
      if (e.code === "fs_not_found") return { kind: "missing" };
      if (e.code === "fs_not_a_file") return { kind: "dir" };
      return { kind: "failed", message: errorText(e) };
    }
    return { kind: "failed", message: errorMessage(e) };
  }
  // `fs_read_external` 的契约恒带 canonical `path`；这里仍按「可能缺失」读取（回归现场用
  // tauri-stub 的 `externalCanonicalPathMissing` 造缺字段应答）。缺了 MUST 跳过下面两条
  // canonical 去重查询：`sessionForPath(undefined)` 会命中首个无路径占位会话，把它错当成
  // 「同一文件」激活，目标外部标签根本不会创建；WeakMap 对无映射会话同样返回 undefined。
  // 缺映射的归属解析另走 fail-closed（见 switchToVaultAndReveal）。
  const canonicalPath: string | undefined = snapshot.path;
  // 读盘期间同一路径可能已经被打开（连按 Enter / 两个入口同时发起）：复查一次去重，
  // MUST NOT 为同一份外部文件留下第二个标签（判据与读盘前那次相同）。`canonicalPath`
  // 覆盖 `/tmp/x` 与 `/private/tmp/x` 这类别名写法：两次输入不同、文件是同一个。
  const racedByCanonical =
    canonicalPath === undefined
      ? undefined
      : (editor.sessionForPath(canonicalPath) ??
        externalSessionForCanonicalPath(canonicalPath));
  const raced = editor.sessionForPath(path) ?? racedByCanonical;
  if (raced !== undefined) return showExternal(raced);
  const handle = activeEditor();
  const session = handle.createExternalSession(path);
  // 缺 canonical 时不写映射：WeakMap 的值类型是真实路径，`undefined` 不是可存的身份。
  if (canonicalPath !== undefined) externalCanonicalPaths.set(session, canonicalPath);
  handle.reloadSession(session, snapshot.content, path);
  // 落的 pane = 活跃 doc pane（与 `openFile` 的「打开意图落在活跃 pane」同口径）。
  return showExternal(session);
}

/** 内容装载的共同体（M283 起被两条路径共用）：壳态标签的「填充」与新文件的「打开」是同一件事
 *  ——读快照 → 登记落盘基准 → 落到一个会话上 → 装载事务 → 恢复阅读位置。
 *
 *  `resolveSession` 在**快照读成之后**才调用（调用方据此决定落在哪个会话上：壳态标签是它自己，
 *  新打开是 `targetSessionFor`），因此读失败不会留下多余的空标签；它返回的会话必须仍在编辑器
 *  的会话表里——`isCurrent(request)` 的复查挡的就是「读在途期间 vault 被换掉
 *  （`editor.reset()` 清空了会话表）」那条路径。 */
async function loadSessionContent(
  resolveSession: () => EditorSession,
  path: string,
  // 图片不走本函数（`openFile` 在进入前已分流到 `openImage`）：类型层面关掉它，
  // 「文本装载器把一份空文本装进图片会话」这条路径因此不可能存在（design §1.2 的红线）。
  kind: Exclude<OpenKind, "image">,
  quiet: boolean,
  // 创建链路的装载口径（change focus-created-document-nov23）：沿激活链与装载收尾两段
  // 同步点原样透传；缺省 = 既有行为。`navPending` 的历史 commit 只在这一条成功收尾上发生
  //（change unify-document-navigation-dec06：所有真实「当前标签换文档」共用这一处）。
  options: LoadOptions = {},
): Promise<boolean> {
  const request = save.beginSwitch();
  const pending = options.navPending;
  const abortPending = (): void => {
    if (pending !== undefined) navHistory.abort(pending.session, pending);
  };
  if (kind === "binary") {
    abortPending();
    if (!quiet) showNotice(t("D25", { path }));
    return false;
  }
  showNotice(t("D205", { path }));
  try {
    const snapshot = await fsReadSnapshot(path);
    if (!save.isCurrent(request)) return false;
    // 守卫复查：请求在途期间前台可能已经换过（并发打开 / 用户切走）。
    if (editor.activeSession().path === undefined && !save.guard(t("D209"))) {
      abortPending();
      return false;
    }
    const session = resolveSession();
    // 成员复查（M283 r1 P2-1）：`resolveSession` 的两条路径都可能在读盘**之前**就绑定了会话对象
    // （壳态的两条装载路径——`openFile` 的壳态分支与 `ensureActiveSessionLoaded`——都是早绑定），
    // 而用户能在这次 IPC 在途期间关掉那个标签：`closeTabNow` 只动会话表与标签栏，**不碰**
    // `beginSwitch` 的 serial，因此上面那条 `isCurrent` 挡不住它。不复查的话随后的
    // `tabs.activateTab` 会把一个已脱离会话表的壳置为前台——正文显示已关闭标签的内容、标签栏里
    // 却没有它（无数据丢失，但状态机出格）。按失败收口：调用方（会话恢复）据此退化到下一个候选，
    // 用户看到的是一次正常的恢复。新标签路径（`tabs.targetSessionFor`）晚绑定，结构上不可能命中。
    if (!editor.sessions().includes(session)) {
      abortPending();
      showEditor();
      return false;
    }
    // 迟到 dirty 复核（r1）：动作发起时 clean 不等于收尾时 clean——用户可能在读盘在途期间切走、
    // 切回并输入。覆盖前必须按**目标会话本身**再判一次，而不是相信发起时的判定。
    if (options.lateDirty !== "allow" && session.dirty) {
      abortPending();
      if (options.lateDirty === "abort") {
        // 安全放弃也要撤下「正在打开」覆盖层：动作已经结束，不能把浮层留在正文上。
        showEditor();
        return false;
      }
      // 普通打开：按 dirty 合同改落新标签（重新读快照；正确性优先于多一次 IO）。
      // `lateDirty: allow` + `forceNewSession` 保证递归不再触发这条分支、且不复用 dirty 空文档。
      return openFile(path, kind, "new", quiet, undefined, {
        ...options,
        navPending: undefined,
        lateDirty: "allow",
        forceNewSession: true,
      });
    }
    // 可编辑文本类（注册表 md/code/text）进保存链路并登记磁盘 revision——dirty 有真实
    // 出口（Cmd+S / 冲突恢复 / 崩溃备份全部可达，editable-non-md-files 裁决 D3）。
    // 判据取 isEditablePath（与编辑器会话的 editable 标志同源同一真源），MUST NOT 另写集合。
    save.noteOpened(path, isEditablePath(path) ? snapshot.revision : undefined);
    // 新标签 / 后台壳先装内容、再切前台（change unify-document-navigation-dec06）：把
    // 视图先切到一份空的 / 结构性只读 state 再 dispatch 装载事务，会让按压窗口等 state
    // 字段在中间态上映射旧位置（实测 RangeError）；当前标签替换仍是先激活（no-op）后装载。
    // 内部文档后台装载的 ready 与篇首复位延到紧随其后的首次激活，普通切标签不重发。
    const wasActive = session === editor.activeSession();
    if (wasActive) activateSessionInOwnerPane(session, options); // 已在同一会话上时是 no-op
    // 解析缓存整批失效必须在装载**之前**（save-controller.ts 外部重载路径的同序写法）：
    // 装饰层在 reloadSession 的装载事务里首次构建并发起 link_graph_resolve（在途），
    // 装完再清会把在途标记一并抹掉——随后 mtime 到达触发的 previewRefresh 重建时，
    // 同名链接因 pending 已空、缓存已清而重复查询（M227 实证：同一 wikilink 一次打开
    // 打两次后端）。内容真变更的语义不变：每次装载仍然整批失效，只是次序先于首次构建。
    linkFollow.invalidate(); // 内容已换，按 from 键控的解析缓存整批失效
    // 装载走事务派生（editor.reloadSession）而不是新建 state：同一标签内换文件时
    // 搜索面板的查询与开合状态因此保留（M139 以来的既有行为）。
    editor.reloadSession(session, snapshot.content, path, request, true);
    if (!wasActive) {
      if (!editor.sessions().includes(session)) {
        abortPending();
        return false;
      }
      activateSessionInOwnerPane(session, options);
    }
    // 阅读位置恢复（M194）：**必须在装载复位之后**（reloadSession 内部的 `scrollTop = 0` 是
    // 既有的、有现场依据的复位，顺序与写法都不动），也必须在文档已经进入 view 之后——后台会话
    // 分支只换代 state，那里不恢复（design §5）。
    //
    // 挂点在这一条分支里（而不是在 openFile 之上）就是「已打开的标签不被盘上的位置拽走」这条
    // 判据的实现方式：同一个文件已经在某个标签里打开时，上面那个 short-circuit 直接 return，
    // 根本走不到这里。store 还会再核一次「它仍是前台文档」（装载是异步的，期间用户可能切走）。
    // M283 起它同样是**壳态标签首次成为前台**时恢复阅读位置的那一步（结果与今天一致，时间点
    // 从「装载完成时」后移到「首次成为前台时」——spec 已把这条写成可观察结果不变的边界）。
    readingPositions.restoreFor(path);
    afterLoad(options);
    // 进入新文档成功：只有这一刻才写历史（push 截断 Forward / traverse 移动 index）。
    if (pending !== undefined) navHistory.commit(session, pending);
    return true;
  } catch (e) {
    abortPending();
    if (!save.isCurrent(request)) return false;
    if (!quiet) showNotice(errorMessage(e));
    return false;
  }
}

/** 壳态标签的内容装载：唯一触发点是**它成为前台**（M283 的 3.5）。挂在唯一的同步点
 *  （`syncActiveDocument`）上——标签点击 / ⌃⇥ 轮换 / 关标签后的相邻激活 / 树里点开一个已在
 *  会话里的文件，都经过它。
 *
 *  在途用集合挡重入：`loadSessionContent` 自己会 `tabs.activateTab`，那又是一次同步点回调。
 *  **会话恢复那条路径也必须登记在途**（`withSessionLoad`）——不然它自己的装载会被这一次回调
 *  再发起一遍（同文件两次 IPC + 两次装载事务；M283 的探针里实测到它会把落点抢到别的标签上）。
 *  失败**不留失败标记**——下一次同步点会再试一次（用户再点一次这个标签就是一次重试），且失败
 *  按用户动作上屏（`quiet=false`：点标签是一次明确的用户动作，静默失败会让人以为文档是空的）。 */
function ensureActiveSessionLoaded(): void {
  const session = editor.activeSession();
  const path = session.path;
  if (path === undefined || session.loaded) return;
  // 图片会话的「装载」是查看面读字节（M629）：由同一个同步点上的 `syncImageViewer` 驱动
  // （它按每个 pane 的前台会话判在场，图片的可见性与装载只有一个驱动点）。本函数只管文本。
  if (!isDocSession(session)) return;
  if (shellLoadsInFlight.has(session)) return;
  const kind = openKind(path);
  if (kind === "image") return; // 类型收窄 + 防御：图片会话的前台永远不会走到这里
  void withSessionLoad(session, () => loadSessionContent(() => session, path, kind, false));
}

/** 登记「某个会话的内容装载在途」，跑完自动摘掉。所有发起装载的路径都必须经它——包括
 *  会话恢复（`openPinned` → `openFile` 的壳态分支），否则同步点上的按需触发会重复发起一次。 */
function withSessionLoad(session: EditorSession, run: () => Promise<boolean>): Promise<boolean> {
  shellLoadsInFlight.add(session);
  return run().finally(() => shellLoadsInFlight.delete(session));
}

/** 在途的壳态装载（按会话对象键控）。放在这里而不是会话对象上：它是一次装载过程的局部状态，
 *  不属于会话本身（`loaded` 才是装载的终态）。M316 起键从会话 id 换成对象本身——id 是
 *  逐编辑器实例自增的，双 pane 下两个实例的会话会撞号。 */
const shellLoadsInFlight = new Set<EditorSession>();

window.addEventListener("beforeunload", (event) => {
  // 退出前把标签会话 flush 掉（M163，MUST NOT 只依赖防抖定时器——正常退出与「放弃修改并
  // 退出」都走这条路）。尽力而为：invoke 是异步的，webview 拆除可能早于它完成；这是这条
  // 需求在现有钩子里能拿到的最好时点（没有「窗口即将关闭」的 await 通道）。
  void switcher.flush();
  // 阅读位置与标签会话同一批 flush（M194）。同样尽力而为：防抖写入是主路径，这里是补漏。
  void readingPositions.flush();
  // 判据是「任一标签有未保存修改」：多标签下只看前台文档会让后台标签的修改被静默丢弃。
  if (!editor.sessions().some((session) => session.dirty)) return;
  event.preventDefault();
  event.returnValue = t("D206");
});

// ---------------------------------------------------------------------------
// wikilink 与 Markdown 链接（M144 起外链，M145 扩到全形态）：解析缓存、跟随、一键创建在
// src/link-follow.ts，这里只装配——编辑器句柄、打开文档的落点（openFile）、提示出口。
// 解析缓存的失效入口由 linkFollow 暴露（invalidate / resetForVault），装配层不持副本。
// ---------------------------------------------------------------------------

/** 用户「打开 / 跟随」类动作的落点（change unify-document-navigation-dec06）：普通点击在当前
 *  标签换文档；当前标签 dirty 时退回新标签。这条 dirty 规则原来只写在文件树回调里
 *  （change improve-file-open-harness-affordance-nov26），现在文件树与正文链接共用这一处，
 *  MUST NOT 在 link-follow 或 tree 回调里再抄一份守卫。非导航动作（另存为 / 恢复备份）直接
 *  调 openFile，不经过这里。 */
function openFromNavigation(
  path: string,
  kind: OpenKind,
  intent: "current" | "new",
): Promise<boolean> {
  const resolved = intent === "current" && editor.activeSession().dirty ? "new" : intent;
  return openFile(path, kind, resolved);
}

/** Back / Forward（change unify-document-navigation-dec06）：只操作**当前标签**的文档替换。
 *  当前标签 dirty 时复用既有 save.guard（保存 / 撤销出口）拒绝——不能为了后退丢掉未保存内容；
 *  目标 entry 的离开行在装载成功后恢复。目标已在别处打开时 openFile 只激活 / 移动标签，历史
 *  index 不动（pending 由 openFile 的 existing 分支 abort）。 */
async function navigateHistory(direction: "back" | "forward"): Promise<void> {
  const session = editor.activeSession();
  if (session.path === undefined) return;
  // 先判「有没有可去的历史」：没有时按 MOVE_STOP 处理，不拿保存提示误导用户
  //（dirty + 无历史曾弹出与动作无关的保存警报）。
  const canMove = direction === "back" ? navHistory.canBack(session) : navHistory.canForward(session);
  if (!canMove) return;
  if (session.dirty) {
    save.guard(t(direction === "back" ? "D1129" : "D1130"));
    return;
  }
  const candidate = navHistory.beginTraverse(session, direction, historyLineOf(session));
  if (candidate === undefined) return;
  const entry = candidate.entry;
  if (entry.external) {
    // 外部只读 entry 在内存里；它的打开链路恒新开标签，不是当前标签换文档。
    navHistory.abort(session, candidate.pending);
    await openExternalText(entry.path, entry.line);
    return;
  }
  const opened = await openFile(entry.path, openKind(entry.path), "current", false, undefined, {
    navPending: candidate.pending,
    // Back / Forward 只操作当前标签：目标在途变 dirty 时安全放弃，不改落新标签。
    lateDirty: "abort",
    replacePinned: true,
  });
  const active = editor.activeSession();
  // 只有当前 session 自己换到了目标（对象不变）才恢复离开行；目标已在别的标签里被激活时
  // 不把那份标签的视口拽走。
  if (opened && active === session && active.path === entry.path && entry.line !== undefined) {
    editor.revealLine(entry.line);
  }
}

/**
 * 复制链接（链接菜单的「复制链接」项，change align-link-activation-dec11）：与块复制、行号复制
 * 同一条剪贴板通道（navigator.clipboard，零后端命令）与同一套反馈——成功 = success tone 的 D1179，
 * 失败 = D155 加一条 console 线索（诊断事件名是 Rust 侧白名单，不借语义不符的既有名字），MUST NOT 静默。
 */
async function copyLinkTarget(target: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(target);
    toast(t("D1179"), [], false, "success");
  } catch (e) {
    const reason = errorMessage(e);
    console.warn(`lumir: 复制链接失败：${reason}`); // i18n-exempt: log
    toast(t("D155", { reason }));
  }
}

/** 链接菜单（编辑面与 harness 面板共用同一个实例：同一时刻只会有一个菜单在场）。 */
const linkMenu = createLinkMenu({ copyText: (text) => void copyLinkTarget(text) });
// 修饰键镜像（⌃ 按住时可激活元素撤手形，ADR 0010 第 1 条）。
installModifierState(window);

const linkFollow = createLinkFollow({
  editor,
  linkMenu,
  // 手势 → 意图在 link-follow.ts 判定；dirty 退回新标签与文件树共用 openFromNavigation。
  openFile: async (path, kind, intent) => {
    await openFromNavigation(path, kind, intent);
  },
  toast,
  // M317 2.3：⌘-Click 挂到每个 pane 的视图上（与 toc 共用 viewTrackers 注册表，含未来 pane）；
  // 点击先按被点的视图把该 pane 翻成活跃 pane（鼠标事件早于 focusin，不先翻会让解析基准错位）。
  eachView: (attach) => trackEachView(attach),
  activateView: (view) => activatePaneForView(view),
});

// ---------------------------------------------------------------------------
// 主题（M237，change live-theme-switch）：运行期切换的单一施加点与循环命令。
//
// 真源分层（design §3.1）：`config.json` 的 `[ui] theme` = **启动真源**，`<html data-theme>` =
// **运行期唯一生效面**。不引入第三处「当前主题」状态——modeline 钮的文案由 applyTheme 唯一
// 写入，循环命令读的也是 data-theme（`src/theme.ts` 的 currentTheme）。主题的循环序与两条
// 可见文案同在 src/theme.ts（纯逻辑，单测在那层跑），本文件只管施加与接线。
//
// applyTheme 是**唯一完整施加点**：启动装配（本文件末尾配置装配块的最后一条）与运行期切换都经
// 它。首帧之前另有启动层的最小写入（src/boot.ts 只写 `<html data-theme>`，让启动面的首个内容帧
// 就在当前主题下，change app-splash-screen design §3.5）——两处的分工是「首帧前 / 首帧后」，
// 首帧后 MUST NOT 在它之外再写 `data-theme`（REVIEW.md 「同一语义两处真源」条）。
// ---------------------------------------------------------------------------

/** 施加主题：写 `<html data-theme>`（token 层三组块按它取色，chrome / CM 主题 / 两路语法高亮 /
 *  KaTeX 全部经 CSS 变量即时跟随，零重测量——字体与字号不随主题变）+ 刷新 modeline 指示钮。
 *  `theme` 取 Rust 侧 `UiTheme` 闭集合，前端不判非法值（合法性已由 Rust validate 保证，再判一次
 *  就是同一条语义的第二处真源）。 */
function applyTheme(theme: UiTheme): void {
  document.documentElement.dataset.theme = theme;
  shell.modelineTheme.textContent = theme;
  const label = THEME_INDICATOR_LABEL(theme);
  shell.modelineTheme.title = label;
  shell.modelineTheme.setAttribute("aria-label", label);
  shell.modelineTheme.hidden = false;
  syncWindowBackground();
}

/** 窗口底色同步（M525，openspec/specs/app-window「窗口底色跟随主题」）：data-theme 落盘后
 *  读 body 计算底色——它刚被本函数写成当前主题的 `--content-bg` 解析值（CSS token 是色值
 *  唯一真源，这里不查表、不判档）——经命令送达 Rust 更新原生窗口底色（webview 未绘制区
 *  的呈现色，含后台化/遮挡后的揭示重绘间隙）。**唯一写点**：启动装配与运行期切换都经
 *  applyTheme，MUST NOT 出现第二处同步调用（与 data-theme 写入同一条纪律）。
 *
 * 全程只降级：解析失败 / invoke 失败都只留 console 线索——底色不同步不影响任何功能，
 *  合同明确 MUST NOT 上屏报错，也 MUST NOT 让主题切换本身失败。 */
function syncWindowBackground(): void {
  let rgb: string;
  try {
    rgb = getComputedStyle(document.body).backgroundColor;
  } catch (e) {
    console.warn(`lumir: 读取窗口底色失败：${errorMessage(e)}`); // i18n-exempt: log
    return;
  }
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (m === null) {
    console.warn(`lumir: 解析窗口底色失败：${rgb}`); // i18n-exempt: log
    return;
  }
  windowSetBackgroundColor(Number(m[1]), Number(m[2]), Number(m[3])).catch((e: unknown) => {
    console.warn(`lumir: 窗口底色同步失败：${errorMessage(e)}`); // i18n-exempt: log
  });
}

/** 循环切换到下一档（命令 `view.theme-cycle` 与 modeline 主题钮的**同一条实现路径**，
 *  design §3.4：不调命令分发器，两处直接调它）。顺序是有意的：
 *    ① 施加新主题（写 data-theme，全部 CSS 变量着色面同步完成）；
 *    ② mermaid 按新主题失效（initialize 态 + 缓存 + 世代号）；
 *    ③ 派发 previewRefresh 让装饰重建——重建时 mermaid 缓存未命中，各块回落既有 pending
 *       占位并串行重渲，settle 后再次 previewRefresh。①②③ 的相对次序 MUST NOT 调换：
 *       失效必须发生在重建之前，否则重建会命中刚清空前的旧缓存。
 *    ④ 写回配置（不等结果）。
 *
 *  写回降级口径照栏宽拖拽（D3 裁决 + M228 的通用合并写 IPC）：applyTheme 已生效，写失败只是
 *  不持久——运行期主题**不回滚**，toast 告知重启后回到配置文件里的主题，另记一条诊断日志。 */
function cycleTheme(): void {
  const next = nextTheme(currentTheme(document.documentElement));
  applyTheme(next);
  invalidateMermaidTheme();
  editor.refreshPreview();
  configSetUiValue("theme", next).catch((e: unknown) => {
    errorToast(THEME_SAVE_FAILED_TEXT(errorMessage(e)));
    // 诊断出口复用既有的 config_warning（用 source 区分成因）——不为一条失败新造事件名，
    // 事件名与字段白名单的单一来源是 src-tauri/src/logging.rs。
    logEvent("config_warning", { source: "theme", message: errorMessage(e) });
  });
}

// modeline 主题钮的点击 = 同一条实现路径（click 事件本身不需要被消费，语义全在 cycleTheme 里）。
shell.modelineTheme.addEventListener("click", cycleTheme);

// ---------------------------------------------------------------------------
// 界面语言（M282，change ui-language-i18n 的 D1/D2/D3 裁决）：运行期切换的单一施加点与循环命令。
//
// 真源分层（design §5.1）：`config.json` 的 `[ui] language` = **启动真源**，`<html lang>` =
// **运行期唯一生效面**（顺带修掉 index.html 原先写死的 `lang="en"` 与全界面不符）。文案层的
// 取值一律读 `<html lang>`（src/copy.ts 的 currentLanguage），本文件**不另存一份当前语言**。
//
// applyLanguage 是**唯一施加点**：启动装配（本文件末尾配置装配块内）与运行期切换都经它，
// MUST NOT 出现第二处写 `<html lang>` 的地方（与 applyTheme 同款纪律，REVIEW.md 「同一语义两处真源」条）。
// 语言的派生物比主题多得多（全部可见字符串），因此施加点还要跑一遍 `runRelabels()`：长驻
// chrome 的模块在挂载时把串写死了，不重写就不会变（design §5.2 的不变量）。
// ---------------------------------------------------------------------------

/** 施加语言：写 `<html lang>`（`zh-Hans` / `en`，BCP-47）+ 按注册顺序跑长驻 chrome 的
 *  重绘 + 让编辑器重建预览装饰（widget 的文本在 `toDOM()` 里生成，表格降级归因句还经
 *  `data-degraded` 属性被 CSS `attr()` 取用——**属性不重建就不会变**）。
 *
 *  `lang` 取 Rust 侧 `UiLanguage` 闭集合，前端不判非法值（合法性已由 Rust validate 保证，
 *  再判一次就是同一条语义的第二处真源）。modeline 的语言指示钮已随
 *  slim-chrome-tips-modeline-dec19 删除；本函数是唯一施加点。 */
function applyLanguage(lang: Language): void {
  document.documentElement.lang = languageTag(lang);
  runRelabels();
  editor.refreshPreview();
}

/** 设置语言为指定档（命令 `view.language-cycle` 与设置页界面语言设置项的**同一条实现路径**，
 *  design §5.3：不调命令分发器，两处直接调它）。顺序是有意的：先施加（`<html lang>` 与全部
 *  长驻 chrome / 预览装饰都是新语言），再写回配置——写回失败只影响持久化，运行期语言**不回滚**
 *（与主题写回同款降级口径）。 */
function setLanguage(lang: Language): void {
  applyLanguage(lang);
  configSetUiValue("language", lang).catch((e: unknown) => {
    errorToast(t("D319", { reason: errorMessage(e) }));
    logEvent("config_warning", { source: "language", message: errorMessage(e) });
  });
}

/** 循环切换到另一档（命令 `view.language-cycle`）：只负责选下一档，施加与写回走 `setLanguage`。 */
function cycleLanguage(): void {
  setLanguage(nextLanguage(currentLanguage(document.documentElement)));
}

// ---------------------------------------------------------------------------
// 行号全局开关（change global-line-numbers-toggle-nov23）：md 与只读 code 共用一个开关。
//
// 真源分层（design §2）：`config.json` 的 `[ui] line_numbers` = **启动真源**，
// `<html data-line-numbers>` = **运行期唯一生效面**。不引入第三处「当前开关」状态——命令与
// modeline 钮读的是 data-line-numbers（`src/line-numbers.ts` 的 currentLineNumbers），
// 编辑器实例态只由 `applyLineNumbers` 经 `editor.setLineNumbers` 写入。
//
// applyLineNumbers 是**唯一施加点**（与 applyTheme 同构）：启动装配与运行期切换都经它；
// MUST NOT 出现第二处写 `data-line-numbers` 的代码（REVIEW.md「同一语义两处真源」条）。
// src/boot.ts 首帧前**不写**该属性：首帧没有编辑器，行号不可见，多一处写入者只会制造第二个真源。
// ---------------------------------------------------------------------------

/** 施加行号开关：写 `<html data-line-numbers>` + 把同一值写给全部文档 pane（含后台会话）+
 *  刷新 modeline 行号钮。`on` 由调用方从闭集合推出（启动装配读配置、切换读当前属性），
 *  本函数不判非法值。 */
function applyLineNumbers(on: boolean): void {
  document.documentElement.dataset.lineNumbers = on ? "on" : "off";
  editor.setLineNumbers(on);
  syncLineNumbersIndicator();
}

/** 刷新 modeline 行号钮（可见文本 = `on` / `off` 读数，悬停提示 / 读屏名走文案表 D974）。
 *  只在属性已施加后显示（宁可不显示，也不显示一个尚未生效的状态——与主题钮同口径）；
 *  语言切换后的重绘也走这里（`onRelabel`），它 MUST NOT 重配编辑器。 */
function syncLineNumbersIndicator(): void {
  const state = currentLineNumbers(document.documentElement);
  if (state === null) return;
  shell.modelineLineNumbers.textContent = state;
  const label = LINE_NUMBERS_INDICATOR_LABEL(state);
  shell.modelineLineNumbers.title = label;
  shell.modelineLineNumbers.setAttribute("aria-label", label);
  shell.modelineLineNumbers.hidden = false;
}

/** 切换开关（命令 `view.toggle-line-numbers` 与 modeline 行号钮的**同一条实现路径**，
 *  与 cycleTheme 同款：不调命令分发器，两处直接调它）。顺序是有意的：先施加（运行期即时
 *  生效，`data-line-numbers` 与全部 pane 的 gutter 同帧更新），再写回配置——写失败只影响
 *  持久化，运行期开关**不回滚**，toast 告知重启后回到配置文件里的值，另记一条诊断日志
 * （与主题 / 语言同一条降级口径）。 */
function toggleLineNumbers(): void {
  const next = nextLineNumbers(currentLineNumbers(document.documentElement));
  applyLineNumbers(next === "on");
  configSetUiValue("line_numbers", next).catch((e: unknown) => {
    errorToast(LINE_NUMBERS_SAVE_FAILED_TEXT(errorMessage(e)));
    // 诊断出口复用既有的 config_warning（用 source 区分成因），不为一条失败新造事件名。
    logEvent("config_warning", { source: "line-numbers", message: errorMessage(e) });
  });
}

// modeline 行号钮的点击 = 同一条实现路径（click 事件本身不需要被消费，语义全在 toggleLineNumbers 里）。
shell.modelineLineNumbers.addEventListener("click", toggleLineNumbers);

// ---------------------------------------------------------------------------
// Harness 对话面板（M303，change add-harness-probe；HP1 归位 pane，change
// move-harness-to-pane-chat-frame）：面板本体、流式渲染、上下文组装与批准闸都在
// src/harness-panel.ts（+ src/harness-context.ts / src/harness-panel.css），这里做装配——
// 把 shell、编辑器句柄与「开/合 harness pane」的装配层入口交给它。toggle 命令
//（harness.toggle）在下面的统一键位层登记，与标题栏 toggle 钮共用面板的同一条 toggle
// 路径（面板内经 deps.togglePane 路由回本文件的 openHarnessPane / closeHarnessPane）。
// ---------------------------------------------------------------------------
// M317 2.4：面板拿到的 `editor` 是复合句柄，`assembleHarnessContext(editor)` 读的
// `activeSession()` + `view.state/viewport` 因此都解析到**活跃 doc pane**——「当前 TAB」的
// 定义随活跃 doc pane 走（harness pane 持焦时解析到文档 pane，见 activeDocPane）。
// `HarnessContextSource`（harness-context.ts:31）的接口形状不变，改造面全在这一处注入
//（design §2 行 5）。
// 文件树的就绪开关（change harness-dir-link）：面板的目录判定闭包转给 `tree.hasDir`，而 `tree`
// 的声明与赋值都在面板构造之后（下方 `let tree!` 与 `createFileTree`）——未就绪时一律不链接化，
// 隔开这个时序窗口。闭包本身在渲染 / 点击发生时读，不违反「装配期不读」的既有模式。
let treeReady = false;
function isVaultDirPath(path: string): boolean {
  return treeReady && tree.hasDir(path);
}
/** 行跳转 plan 的**唯一装配点**（M655 的 design §1.2）：打开 → 转场窗口内落点 → 下一帧复核
 *  补发。harness 面板的路径点击与快速打开（`src/quick-open.ts`）共用这一份——MUST NOT 复制
 *  第二份「下一帧复核」判据（REVIEW.md「同一语义两处真源」条：复核条件一旦分叉，两处会给出
 *  不同的滚动行为）。
 *
 *  `open` 缺省是**vault 内**的唯一打开链路 + 新标签意图（与文件树点击同落点，D4）。vault 外
 *  只读会话传入「已经打开过了」的恒真实现（字节读取与建会话在 `openExternalText` 里完成）。
 *
 *  复核判据：前台仍是捕获时的那个 pane 的文书、选区仍停在目标行首、且目标行不在视口内才补发
 *  ——不跟用户抢滚动（与 editor.ts 的 healCollapsedReveal 同口径）。 */
function jumpPlanFor(
  handle: EditorHandle,
  path: string,
  line: number | undefined,
  open: (target: string) => Promise<boolean> = (target) =>
    openFile(target, openKind(target), "new"),
  focus = false,
): PathJumpPlan {
  return {
    open,
    // 落地位置回报（change add-cron-run-landing-dec22）：落地是用户动作的结果，落点后焦点交给
    // 目标编辑器——focus=true 时走 jumpToLine（先交还焦点再落点，复用 revealLineAt 的算式），
    // MUST NOT 另写第二个装配点。缺省 false（快速打开 / 面板路径点击只落点不抢焦点）。
    reveal: (at) => (focus ? handle.jumpToLine(at) : handle.revealLine(at)),
    // 瞬态行高亮（change add-path-line-target-highlight-nov02）：只有把 `lineEnd` 交给
    // `openPathAtLine` 的入口才会走到这里——面板正文路径链接。快速打开 / 外部只读打开 / 工具
    // 卡片都不传 `lineEnd`，行为逐字不变。
    highlight: (from, to) => handle.highlightLineRange(from, to),
    duringTransition: (run) => duringViewportTransition(run),
    nextFrame: (run) => requestAnimationFrame(run),
    needsRescroll: () => {
      if (line === undefined) return false;
      if (activeEditor() !== handle) return false; // 用户已切到别的 pane：不在后台抢滚动
      if (handle.activeSession().path !== path) return false;
      const view = handle.view;
      const doc = view.state.doc;
      const pos = doc.line(Math.max(1, Math.min(line, doc.lines))).from;
      if (view.state.selection.main.head !== pos) return false;
      const coords = view.coordsAtPos(pos);
      if (coords === null) return false;
      const rect = view.scrollDOM.getBoundingClientRect();
      return coords.bottom > rect.bottom + 1 || coords.top < rect.top - 1;
    },
  };
}

const harnessPanel = createHarnessPanel({  shell,
  editor,
  linkMenu,
  activity: vaultActivity,
  sessions: sessionBook,
  // 块级全屏（M634）：面板里的代码块 / 表格走既有两个单实例遮罩，来源记「面板」。
  blocks: harnessBlocks,
  // 图片卡放大（change add-harness-image-click-view-dec08）：复用同一个编辑器遮罩实例
  //（MUST NOT 建第二份——`escapeLayerId: "lightbox"` 重复登记会让层栈打架）。每次打开指定
  // 焦点归还目标与关闭释放点；`closeImage` 只服务面板的内容换代（清渲染面 / 摘 pane）——
  // 编辑器侧的关闭口子（`closeDocumentOverlays`）与遮罩状态机不动，见 docs/backlog.md。
  openImage: (src, alt, restoreFocus, onClose) => lightbox.open(src, alt, { restoreFocus, onClose }),
  closeImage: () => lightbox.close("document"),
  togglePane: toggleHarnessPane,
  // 面板发起的瞬态提示（消息摘录失锚 D443）走装配层的 showToast，锚 harness pane 右下角
  //（M420 合同 O4：提示锚定**发起它的 pane**）——toast 产出点单一来源，面板不自建。
  // `tone` 缺省 neutral；面板里后端错误信封经 errorText 的失败出口传 "error"（change
  // add-eink-error-markers-dec11 tasks 4.2）。
  toast: (text, tone) => void showToast(harnessPaneMount(), text, [], false, tone),
  // 留存健康的首次 history sticky（change add-persistence-health-status-nov23）：沿用装配层
  // 的 sticky 浮条（点击 / 键盘关闭只移除本次提示）；面板不自建浮条、不持有静音状态。
  // 独立评审 P2-2：只有这一条无动作 sticky 需要键盘关闭路径，显式传 dismissible —— 其他
  // 无动作 sticky 不传 options，DOM / 行为保持零变化。
  stickyToast: (text, options) =>
    void showToast(harnessPaneMount(), text, [], true, "neutral", undefined, {
      ...(options ?? {}),
      // 关闭后前一个焦点已失效（例如新会话重建了原元素）时，回落到面板的 composer——
      // 一个始终存在的合理工作位置，不把键盘用户丢到 body（独立视觉复核 P2-2）。
      focusFallback: () =>
        harnessPaneMount().querySelector<HTMLElement>(".lumir-hp-composer .cm-content"),
    }),
  // 面板里的 vault 路径点击（change harness-path-link）：唯一打开链路 + **新标签**意图；带行号
  // 时落点走 editor.revealLine（与 TOC 同一算式），整个视口动作经转场窗口守 CL-2。行跳转的
  // plan 由 `jumpPlanFor` 提供——与快速打开**同一份**（M655 的 design §1.2：复核判据一旦分叉，
  // 两处会给出不同的滚动行为）。`lineEnd` 只由正文候选带出：单行 / 行列形态等于 `line`，行范围
  // 形态是闭区间止行 ⇒ 点击后由编辑器给这一段一次瞬态行高亮。
  //
  // 分档（change harness-path-link-keep-position-nov23）：目标已是活跃 pane 的**前台文档**
  // 且链接**无行号锚**时只闪标签——短路 MUST NOT 调 `openFile` / `openPathAtLine`：即使
  // `openFile` 对已在前台的文件是 no-op，它仍会经过 `activateSessionInOwnerPane` /
  // `syncActiveDocument`（收起 goto-line / 快速打开等），这些副作用不属于「点一条路径看它在哪」；
  // 短路也不碰视口 / 选区 / 文档 / 撤销栈，只写 class 与计时器。其余情形保留既有链路，打开后
  // 若目标**已打开**再闪一次（未打开的新标签本身即反馈，不闪）。目录链接不走这里（见下方
  // `revealVaultDir`）。
  openVaultPath: (path, line, lineEnd) => {
    const existing = editor.sessionForPath(path);
    const foreground = existing !== undefined && existing === editor.activeSession();
    // 闪烁落在发起点击的那条标签条上：打开链路可能在 await 期间翻 pane / 重绘，回调里再解一次
    // 「活跃 pane」会把反馈送到别处（接线口径与 `jumpPlanFor` 捕获 handle 同一条）。
    const tabs = activeTabs();
    if (linkDisposition({ exists: existing !== undefined, foreground, line }) === "flash-only") {
      if (existing !== undefined) tabs.flash(existing);
      return;
    }
    const handle = activeEditor();
    const plan = jumpPlanFor(handle, path, line);
    const flashAfterOpen = linkFlashesAfterOpen(existing !== undefined);
    void openPathAtLine(plan, path, line, lineEnd).then((opened) => {
      if (opened && flashAfterOpen && existing !== undefined) tabs.flash(existing);
    });
  },
  // 目录路径的落点（change harness-dir-link）：只做左栏定位——展开祖先、滚动、短暂高亮；
  // 不打开文档、不切标签、不创建条目（点击语义的规格在 harness「输出中的 vault 路径可点击」，
  // 树侧语义在 file-tree「目录定位不动当前行」）。
  isVaultDir: (path) => isVaultDirPath(path),
  revealVaultDir: (path) => {
    if (!treeReady) return;
    tree.revealDir(path);
  },
  // composer 的 `@` 路径候选（change add-harness-at-path-jan01）：文件取快速打开的同一份索引，
  // 目录取文件树模型（与 `isVaultDir` 同一份；树未就绪时没有目录候选）。
  // 句柄的 key 是两份清单的版本号：文件清单在装载与每批增量后递增，目录按树模型版本号。
  mentionSources: () => ({
    key: `${vaultFileIndexVersion}:${treeReady ? tree.modelVersion() : -1}`,
    load: () => ({ files: vaultFilePaths, dirs: treeReady ? tree.dirPaths() : [] }),
  }),
  // 模型 chip 空态的「去设置」（design §8）：与 ⌘, 走同一条面板入口（settingsPanel 在下方
  // 声明；这条回调只在用户点击时求值，没有初始化顺序依赖）。
  openSettings: () => {
    contentWidthPopover.close();
    settingsPanel.open();
  },
});

// ---------------------------------------------------------------------------
// cron 运行桥（change add-cron-runtime-daemon §3.4 / §4.5）：`cron:run` 的**唯一**前端处理器
// ---------------------------------------------------------------------------
//
// 为什么只有这一处：打开 vault / 装配会话 / 发送 prompt 都由后端同一条运行实现承担
// （`harness_cron_run` 复用 `harness_send` 的 acquire + turn 路径），本文件不写第二套。
// 运行终态由后端经 `cron:run_finished` 投递，这里只把回执转交 `cron_run_result`——终态不在
// 前端判定（REVIEW.md「同一语义两处真源」条）。

/** `cron:run` 载荷：运行契约（`RunSpec`）+ 任务载荷（change add-harness-subagents design §2.4）。
 *
 * 契约字段与后端 `harness::run::RunSpec` 的序列化一一对应；任务字段（vault / prompt / 会话
 * 形态 / 模型覆盖）是 `RunSpec` 刻意不含的任务知识。会话槽位与批准语义只读契约枚举，不读
 * 字符串——`trigger` 只服务诊断。 */
type RunSpecPayload = {
  origin: { kind: "cron"; task: string; run_id: string };
  session_target: { kind: "interactive" } | { kind: "unattended"; key: string };
  tool_policy: { allow: string[] };
  budget: { max_rounds: number; max_tokens: number };
  approval_policy: { kind: "interactive" } | { kind: "reject_unavailable" };
  background: boolean;
};

type CronRunPayload = RunSpecPayload & {
  trigger: string;
  vault: string;
  prompt: string;
  session: "new" | "dedicated";
  session_id?: string | null;
  model?: string | null;
};

/** 确保目标 vault 已打开（无人值守运行不切换 vault，点击运行是显式意图）：走既有切换链路
 *  `switchToVault`（内部的 `vaultOpenPath` + 唯一装载实现 `applyVault`）。
 *
 *  三条判据都在这里：
 *   - 同一 vault（`samePath`，与切换链路同一份路径对比）不切换：不重装树、不作废标签，
 *     当前 TAB 状态原样保留（只等当前那份恢复 Promise，已收尾时零等待）；
 *   - 有未保存修改时**不切换**：`applyVault` 会 `editor.reset()` 掉全部标签，而点击通知是
 *     无人值守意图，不能拿用户的未保存内容当代价。判据与提示复用既有守卫
 *     （`vaultSwitchBlock` + D109 文案），本文件不写第二份；
 *   - 切换之后**不再复判**：`harness_cron_run` 按 canonicalize 判「目标 vault 是否当前 vault」，
 *     那是这条判定的单一真源（REVIEW.md「同一语义两处真源」条）。前端拿配置原值再判一次，
 *     会在尾斜杠 / 软链下把一次成功的切换判成失败——配置里存的是绝对路径原值，而 vault 根是
 *     后端规范化后的路径。 */
async function ensureCronVault(root: string): Promise<void> {
  let generation = activeVaultGeneration();
  // 返回前等目标 vault 的会话 / 布局恢复收尾（场景 170 竞态，见 src/cron-vault.ts）：否则晚到的
  // `applyStoredLayout` 会按存储布局把调用方随后打开的 harness pane 收起。
  await ensureCronVaultWith(
    {
      loadedRoot: () => loadedRoot,
      samePath,
      blockedText: () => {
        const blocked = save.vaultSwitchBlock();
        return blocked === null ? null : vaultGuardText(vaultName, blocked.dirtyCount);
      },
      switchToVault,
      restoreDone: () => {
        generation = activeVaultGeneration();
        return vaultRestoreDone;
      },
      startupSettled: () => startupVaultGate.wait(),
    },
    root,
  );
  if (generation !== activeVaultGeneration() || committingVault || vaultUncertain) throw new Error(t("D1472"));
}

/** `cron:run` 处理器：点击发起 → 交互槽位（用户看得见）；定时 / 拉取 → 运行槽位（独立
 *  runtime，事件不进当前 transcript）。 */
async function handleCronRun(payload: CronRunPayload): Promise<void> {
  const slot = payload.session_target.kind === "interactive" ? "interactive" : "run";
  // 本次切屏的**发起视图**（M612 r1 P2-1 × change extend-harness-activity-across-vaults-nov23
  // design §7）：`beginCronRun` 返回 resetView 之后的世代令牌，与当时的 vault 一起构成失败
  // 回滚的守卫——回包迟到、用户已切到 B 时只回滚 A，B 的视图 / 快照 MISS NOT 被复位。
  // null = 忙时未切屏（不动渲染面），失败回滚也必须跟着跳过（无条件 reloadSession 会
  // resetView 掉在途轮次的流式渲染）。
  let adopted: { targetVault: string; viewToken: number } | null = null;
  // **发起视图**（失败提示的归属）与 `adopted` 解耦：`adopted` 只决定「要不要回滚乐观切屏」，
  // 不兼任提示身份。忙时 `beginCronRun` 返回 null（不 adopt），请求照常发出——此时若用户切到
  // B 才失败，提示 MUST NOT 落到 B（r2 评审 P1-1）。捕获点在 `beginCronRun` 之后：它内部的
  // `resetView` 会推进世代，忙时早退、世代不变，两种情形都取到「这次动作所属的那一代」。
  let origin: { targetVault: string; viewToken: number } | null = null;
  try {
    await ensureCronVault(payload.vault);
    if (slot === "interactive") {
      openHarnessPane();
      // 点击发起 = 面板切到这次运行（M612，场景 170）：prompt 上屏 + 轮次闸门立刻打开。
      // MUST 在 invoke 之前——后端不为 cron 回合发 `sent` / `auto_turn_started`，晚开闸门会
      // 把先到的正文分片当「已结束轮次的迟到产出」丢掉（面板停在空占位就是这个形态）。
      const targetVault = loadedRoot ?? payload.vault;
      const viewToken = harnessPanel.beginCronRun(payload.prompt);
      origin = { targetVault, viewToken: harnessPanel.viewToken() };
      adopted = viewToken === null ? null : { targetVault, viewToken };
    } else {
      // 无人值守 / 定时：不切屏、不 adopt，但失败提示同样归属「发起时的视图」。
      origin = { targetVault: loadedRoot ?? payload.vault, viewToken: harnessPanel.viewToken() };
    }
    await invoke("harness_cron_run", {
      payload: {
        origin: payload.origin,
        session_target: payload.session_target,
        tool_policy: payload.tool_policy,
        budget: payload.budget,
        approval_policy: payload.approval_policy,
        background: payload.background,
        trigger: payload.trigger,
        target_vault: payload.vault,
        prompt: payload.prompt,
        session: payload.session,
        session_id: payload.session_id ?? null,
        model: payload.model ?? null,
      },
    });
  } catch (error) {
    // 发起失败也是终态：先把乐观切屏撤回（M612——面板回到后端真实会话，不留下没发出去的
    // prompt），再立即回执（cron_state 不写 last_fired、不误判 busy），并给人话提示。
    // 只在**本次确实切了屏**时回滚：忙时（交互轮次在途）面板原样未动，回滚反而会清掉流式泡。
    // **先判**发起视图是否仍当前，再回滚（回滚会推进视图世代，顺序反了会把「同一视图里的失败」
    // 也判成「已切走」而吞掉提示）。提示只在发起视图仍是当前视图时落地（独立评审 P1-1a：A 的
    // 失败提示 MUST NOT 写进用户已经切到的 B——toast 锚的是当前 pane）。`origin === null` =
    // `ensureCronVault` 就失败（还没切过 vault）：失败发生在用户当前所在的视图，提示照常给。
    const originCurrent =
      origin === null ||
      (harnessPanel.isViewCurrent(origin.viewToken) && loadedRoot === origin.targetVault);
    if (adopted !== null) harnessPanel.reloadSession(adopted);
    void invoke("cron_run_result", {
      run_id: payload.origin.run_id,
      ok: false,
      session_id: null,
      error: isCommandError(error) ? error.code : "cron_run_failed",
    }).catch(() => {});
    if (originCurrent) void showToast(harnessPaneMount(), errorText(error), [], false, "error");
  }
}

/** 结果通知点击：恢复该次运行的会话（走既有恢复链路；不重新运行）。
 *  焦点口径（mission harness-navigation-nov21）：本路径的落点是「看见这次运行的会话」，
 *  不是开始输入——`openHarnessPane(false)` 让 pane 在场 / 内容恢复，但正文原焦点与阅读位置
 *  MUST NOT 被抢走。显式打开 / 切换 harness 的 composer 聚焦行为（`openHarnessPane()` 缺省）
 *  逐字不变。 */
async function handleCronOpenSession(payload: { vault: string; session_id: string }): Promise<void> {
  // 恢复的目标在**发起之前**定格（经 `ensureCronVault` 的实际目标根）与视图世代：回包到达时
  // 用户可能已经在别的 vault，收口与失败提示都必须按这份定格（design §8：MUST NOT 在
  // resolve 后读当前会话 / 当前 vault）。`null` = 还没开始（ensureCronVault 就失败）。
  let target: { targetVault: string; viewToken: number } | null = null;
  try {
    await ensureCronVault(payload.vault);
    target = { targetVault: loadedRoot ?? payload.vault, viewToken: harnessPanel.viewToken() };
    const resume = (await invoke("harness_resume_session", {
      session_id: payload.session_id,
    })) as { switched: boolean };
    const stillCurrent =
      harnessPanel.isViewCurrent(target.viewToken) && loadedRoot === target.targetVault;
    // 真正切换才清目标 vault 的活动记录并复位视图；当前文件直切只打开面板。
    // 视图重载仍受目标 vault 与世代守卫，取代旧的 `vaultChanged` 空哨兵。
    if (resume.switched) harnessPanel.reloadSessionView(target);
    // 只在这一代视图里打开面板：切走后 MUST NOT 把 B 的 harness pane 打开（那会抢走用户
    // 正在看的东西）。A 的恢复内容留在后端会话里，切回 A 时由快照重建。
    if (stillCurrent) openHarnessPane(false);
  } catch (error) {
    // 失败提示只在发起视图仍是当前视图时落地（独立评审 P1-1a）：切到 B 之后 A 的恢复失败
    // MUST NOT 以 toast 的形式出现在 B 的 pane 上。
    const originCurrent =
      target === null ||
      (harnessPanel.isViewCurrent(target.viewToken) && loadedRoot === target.targetVault);
    if (originCurrent) void showToast(harnessPaneMount(), errorText(error), [], false, "error");
  }
}

// ---------------------------------------------------------------------------
// 落地位置（change add-cron-run-landing-dec22）：三个入口共用同一份落地实现
// ---------------------------------------------------------------------------

/** cron:landing 事件载荷：mode = prompt（终态提示动作）/ immediate（结果通知点击直接落地）。 */
type CronLandingPayload = {
  mode: "prompt" | "immediate";
  task: string;
  vault: string;
  path: string;
  heading?: string | null;
  line?: number | null;
  revision: string;
};

/** 落地（三个入口共用）：vault 就绪 → 读快照 → 三档降级 → 打开 + 落点。落地只移动光标与视口，
 *  MUST NOT 改写文件内容、不产生撤销步、不产生瞬态行高亮（spec「落地定位的三档降级与收口」）。
 *
 *  读完快照之后的「打开 + 落点」段 MUST NOT 静默失败：打开返回 false 与任何异常都经
 *  `runLandingOpen`（src/cron-landing.ts 的唯一实现）落成一句人话——真机 2026-12-23 现场是
 *  「点了通知、文件没开、也没有任何提示」（并发 vault 重载让 `loadSessionContent` 按
 *  `save.isCurrent` 早退返回 false，调用方既不看返回值也没有 try/catch）。 */
async function landAt(vault: string, target: LandingTarget): Promise<void> {
  const landingError = (text: string): void => {
    void showToast(harnessPaneMount(), text, [], false, "error");
  };
  // 1. vault 就绪（沿用既有切换前置门；当前有未保存修改时它抛错 → 提示、不落地）。
  try {
    await ensureCronVault(vault);
  } catch (error) {
    landingError(errorText(error));
    return;
  }
  const generation = activeVaultGeneration();
  const current = () => generation === activeVaultGeneration() && !committingVault && !vaultUncertain;
  if (!current()) return landingError(t("D1472"));
  // 2. 读当前盘上 revision（逃逸 / 不可读 → 收口，不做模糊匹配）。
  let snapshot: { content: string; revision: string };
  try {
    snapshot = await fsReadSnapshot(target.path);
  } catch (error) {
    if (!current()) return landingError(t("D1472"));
    // 读失败一律给一句人话：逃逸 / 不存在 / deny 收口成 D1440（不暴露 deny 目标是否存在）；其它读失败
    // （目标是目录、超限、非 UTF-8、IO）走既有错误文案，MUST NOT 静默返回。
    const message = landingUnavailableMessage(isCommandError(error) ? error.code : null);
    landingError(message !== null ? t(message) : errorText(error));
    return;
  }
  if (!current()) return landingError(t("D1472"));
  const open = async (path: string) => {
    if (!current()) return false;
    const opened = await openFile(path, openKind(path), "new");
    return opened && current() && activeEditor().activeSession().path === path;
  };
  // 3 之后的整段（「打开 + 落点」）：判定与装配阶段的同步异常同样收口成人话。
  try {
    const notOpenedText = t("D1472");
    // 3. 目标会话已打开且 dirty → 只打开不定位，不碰未保存内容。
    const existing = editor.sessionForPath(target.path);
    const dirty = landingDirtyDecision(existing !== undefined && existing.dirty);
    if (dirty.openOnly) {
      await runLandingOpen({
        open: () =>
          openPathAtLine(jumpPlanFor(activeEditor(), target.path, undefined, open), target.path),
        afterOpened: () => {
          if (dirty.message !== null) landingError(t(dirty.message));
        },
        onFailure: landingError,
        notOpenedText,
        errorText,
      });
      return;
    }
    // 三档降级判定（唯一实现，见 src/cron-landing.ts）：只判定、不打开。
    const plan = landingPlan({
      revisionMatch: snapshot.revision === target.revision,
      line: target.line,
      heading: target.heading,
      totalLines: snapshot.content.split("\n").length,
    });
    if (plan.kind === "line") {
      const handle = activeEditor();
      const jump = jumpPlanFor(handle, target.path, plan.line, open, true);
      await runLandingOpen({
        open: () => openPathAtLine(jump, target.path, plan.line),
        onFailure: landingError,
        notOpenedText,
        errorText,
      });
      return;
    }
    if (plan.kind === "heading") {
      await runLandingOpen({
        open: () =>
          openPathAtLine(jumpPlanFor(activeEditor(), target.path, undefined, open), target.path),
        afterOpened: () => {
          if (!current()) return landingError(notOpenedText);
          const handle = activeEditor();
          const resolution = resolveLandingHeading(
            extractHeadings(handle.view.state, true).map((heading) => ({
              text: heading.text,
              line: heading.line,
            })),
            target.heading as string,
          );
          if (resolution.kind === "line") {
            handle.jumpToLine(resolution.line);
          } else {
            landingError(t(resolution.message));
          }
        },
        onFailure: landingError,
        notOpenedText,
        errorText,
      });
      return;
    }
    // 只打开：带一句人话（message 为 null 时不提示）。
    await runLandingOpen({
      open: () =>
        openPathAtLine(jumpPlanFor(activeEditor(), target.path, undefined, open), target.path),
      afterOpened: () => {
        if (plan.message !== null) landingError(t(plan.message));
      },
      onFailure: landingError,
      notOpenedText,
      errorText,
    });
  } catch (error) {
    landingError(errorText(error));
  }
}

// ---------------------------------------------------------------------------
// cron 被拒点击提示（change fix-cron-rejection-notice-dec21）：两条点击被拒 code 换 cron 锚点，
// 归属定时任务（图标 + 「定时任务：」前缀），收口按「有无有效任务」分两档。
// ---------------------------------------------------------------------------

/** cron 提示的锚点：cron 指示钮在场（有有效任务）时锚它，不在场（无任何有效任务）时回退
 *  modeline 右段（始终存在）。MUST NOT 回落正文区（正文区底部正是本次要修的误读）。判据在
 *  src/cron-rejection.ts 的 cronRejectionPlan，这里只把结果落到 DOM。 */
function cronToastAnchor(): HTMLElement {
  const plan = cronRejectionPlan(!shell.modelineCron.hidden);
  if (plan.anchor === "indicator") return shell.modelineCron;
  const right = shell.modeline.querySelector<HTMLElement>(".modeline-right");
  return right ?? shell.modeline;
}

/** 找全 app 唯一的 cron 提示条堆叠（装配期已建好空容器；找不到返回 null）。 */
function getCronStack(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${TOAST_STACK_CLASS}.${CRON_TOAST_STACK_CLASS}`);
}

/** 建 cron 提示条堆叠（装配期调用，空容器 live region 先于消息存在——与 pane 堆叠同口径）：
 *  position: fixed 挂 document.body（与 cron 面板同坐标系），右对齐锚点右缘、自锚点上沿向上堆叠。 */
function cronToastStack(): HTMLElement {
  const existing = getCronStack();
  if (existing !== null) return existing;
  const stack = document.createElement("div");
  stack.className = `${TOAST_STACK_CLASS} ${CRON_TOAST_STACK_CLASS}`;
  stack.setAttribute("role", "status");
  stack.setAttribute("aria-atomic", "false");
  document.body.append(stack);
  return stack;
}

/** 面板当前是否打开（`:popover-open` 是唯一真源）。 */
function isCronPanelOpen(): boolean {
  const popover = document.getElementById("lumir-cron-popover");
  return popover !== null && popover.matches(":popover-open");
}

/** 按锚点定位 cron 堆叠：右下对齐锚点右缘与上沿；面板打开时让位到面板上方（间隙 var(--sp-4)）。 */
function syncCronToastStack(stack: HTMLElement): void {
  const anchor = cronToastAnchor();
  const anchorRect = anchor.getBoundingClientRect();
  stack.style.right = `${window.innerWidth - anchorRect.right}px`;
  if (isCronPanelOpen()) {
    const popover = document.getElementById("lumir-cron-popover");
    if (popover !== null) {
      const panelTop = popover.getBoundingClientRect().top;
      stack.style.bottom = `calc(${window.innerHeight - panelTop}px + var(--sp-4))`;
      return;
    }
  }
  stack.style.bottom = `${window.innerHeight - anchorRect.top}px`;
}

/** 更新 pane 堆叠让位（`--toast-cron-lift`）：cron 提示条 / 面板在 modeline 右端上方时，pane
 *  提示 bottom 上移避开它们，互不遮盖；两者都清空后恢复原值。挡位最高点相对 modeline 上沿的
 *  高度转成 CSS calc（`var(--sp-7)` 是 pane 堆叠默认 bottom、`var(--sp-4)` 是间距，JS 不写死像素）。 */
function syncPaneStackLift(): void {
  const modelineTop = shell.modeline.getBoundingClientRect().top;
  let obstructionTop = modelineTop;
  const cronStack = getCronStack();
  if (cronStack !== null && cronStack.childElementCount > 0) {
    obstructionTop = Math.min(obstructionTop, cronStack.getBoundingClientRect().top);
  }
  const popover = document.getElementById("lumir-cron-popover");
  if (popover !== null && popover.matches(":popover-open")) {
    obstructionTop = Math.min(obstructionTop, popover.getBoundingClientRect().top);
  }
  if (obstructionTop >= modelineTop) {
    document.documentElement.style.removeProperty("--toast-cron-lift");
    return;
  }
  const rise = modelineTop - obstructionTop;
  document.documentElement.style.setProperty(
    "--toast-cron-lift",
    `calc(${rise}px - var(--sp-7) + var(--sp-4))`,
  );
}

/** 重同步 cron 堆叠定位 + pane 堆叠让位（观察者 / 事件共用的唯一入口）。 */
function syncCronToastNow(): void {
  const stack = getCronStack();
  if (stack !== null) syncCronToastStack(stack);
  syncPaneStackLift();
}

/** 装配期接线（在 cronUi 之后立即调用）：建空 cron 堆叠 + 对面板 / 锚点 / modeline 右段 /
 *  堆叠自身挂观察者。任何几何变化都走 syncCronToastNow / syncPaneStackLift 重新同步。 */
function installCronToastSync(): void {
  const stack = cronToastStack();
  // 面板开合 / 内容填充（refresh 异步渲染改变高度）→ 重新定位 + 更新 pane 让位。
  const popover = document.getElementById("lumir-cron-popover");
  if (popover !== null) new ResizeObserver(() => syncCronToastNow()).observe(popover);
  // 锚点自身尺寸（指示钮显隐 / 徽标出现）→ 重新定位（锚点解析可能切换）。
  new ResizeObserver(() => syncCronToastNow()).observe(shell.modelineCron);
  // modeline 右段（主题名换字 / 行号钮显隐 / 窄窗版本号段进出导致锚点右缘位移）→ 重新定位。
  const right = shell.modeline.querySelector<HTMLElement>(".modeline-right");
  if (right !== null) new ResizeObserver(() => syncCronToastNow()).observe(right);
  // cron 堆叠自身尺寸（提示增删 / 合并）→ 更新 pane 堆叠让位。
  new ResizeObserver(() => syncPaneStackLift()).observe(stack);
}

/** 上屏一条被拒点击提示（neutral 语气）：图标 + 「定时任务：」前缀已含在文案里（D873 / D874）。
 *  有有效任务 → 带「打开定时任务」动作钮（neutral × 有动作 = 8 秒）；无有效任务 → 无动作钮 +
 *  sticky + dismissible（常驻可关闭，用户点关闭钮或 Esc 才消失）。 */
async function showCronRejectionToast(text: string): Promise<void> {
  // 冷启动重放（fix-cron-rejection-variant-dec22）：被拒提示可能早于首次 cron:state 到达，指示钮
  // 仍是初始隐藏态——等首次状态已知再判档；超时兜底后按当时状态上屏，MUST NOT 丢失提示。
  // 残余（已明账，不改逻辑）：状态事件丢失时每条被拒提示都要再等 2 秒兜底；首次状态迟到超过
  // 2 秒时提示以错档上屏且不自愈。正常路径 BridgeReady 必定在重放后 emit_indicator
  //（src-tauri/src/lib.rs:1467-1471），2 秒足够。
  if (!cronIndicatorGate.isKnown()) {
    await cronIndicatorGate.waitKnown(CRON_INDICATOR_STATE_TIMEOUT_MS);
  }
  const stack = cronToastStack();
  const icon = document.createElement("span");
  icon.className = "toast-cron-icon";
  icon.append(createCronIcon());
  const plan = cronRejectionPlan(!shell.modelineCron.hidden);
  if (plan.hasAction) {
    showToast(
      shell.modeline,
      text,
      [{ label: t("D1437"), run: () => cronUi.open() }],
      false,
      "neutral",
      undefined,
      { stack, leadingIcon: icon },
    );
  } else {
    showToast(shell.modeline, text, [], plan.sticky, "neutral", undefined, {
      stack,
      leadingIcon: icon,
      dismissible: plan.dismissible,
      dismissLabel: t("D961"),
    });
  }
  syncCronToastNow();
}

async function installCronBridge(): Promise<void> {
  // 四条订阅都装好之后才向 Rust 报告「接线层就绪」——`listen` 是异步注册，提前置位会让启动
  // 补跑的 `cron:run` 仍然落空。
  await Promise.all([
    listen<CronRunPayload>("cron:run", (event) => void handleCronRun(event.payload)).catch(() => {}),
    listen<{ vault: string; session_id: string }>("cron:open_session", (event) =>
      void handleCronOpenSession(event.payload),
    ).catch(() => {}),
    listen<{ run_id: string; ok: boolean; session_id?: string | null; error?: string | null }>(
      "cron:run_finished",
      (event) => {
        void invoke("cron_run_result", {
          run_id: event.payload.run_id,
          ok: event.payload.ok,
          session_id: event.payload.session_id ?? null,
          error: event.payload.error ?? null,
        }).catch(() => {});
      },
    ).catch(() => {}),
    // 脚本任务的结果通知点击（change add-cron-script-executor-dec22 §4.6）：后端发无参事件，只打开
    // 任务面板并展开「全部任务」；MUST NOT 切 vault、重跑或恢复会话。
    listen("cron:open_tasks", () => cronUi.openAllTasks()).catch(() => {}),
    listen<CronNoticePayload>("cron:notice", (event) => {
      const text = cronNoticeText(event.payload);
      // 空串不上屏：没有文案的提示等于一条空白 toast（`message` 缺省只可能来自构造疏漏）。
      if (text === "") return;
      // 按 code 分流：两条点击被拒 code 走 cron 锚点（归属定时任务）；其余（投递连续失败）仍走
      // harnessPaneMount()，保持原锚点与 error 语气（不在本 change 改动面内）。
      if (isCronClickRejection(event.payload.code)) {
        void showCronRejectionToast(text);
        return;
      }
      void showToast(harnessPaneMount(), text, [], false, cronNoticeTone(event.payload));
    }).catch(() => {}),
    // 落地位置（change add-cron-run-landing-dec22）：mode=prompt 给带动作的提示（用户点了才落地，
    // 不自动打开、不抢焦点）；mode=immediate 直接落地（结果通知点击本身是用户动作）。
    listen<CronLandingPayload>("cron:landing", (event) => {
      const payload = event.payload;
      const target: LandingTarget = {
        path: payload.path,
        heading: payload.heading ?? null,
        line: payload.line ?? null,
        revision: payload.revision,
      };
      if (landingModeIsPrompt(payload.mode)) {
        // 动作文案是 D1471「打开」（Alex 2026-12-23 裁决：按钮折行很难看，改为「打开」）；任务列表
        // 行的主动作仍是 D1438「打开并定位」，两者 MUST NOT 混用。按钮与路径片段都不换行——窄面板里
        // 按钮文字被拆成两行、路径在中间断开很难看（真机 2026-12-23 现场）。
        void showToast(
          harnessPaneMount(),
          t("D1439", { path: payload.path }),
          [{ label: t("D1471"), run: () => void landAt(payload.vault, target) }],
          false,
          "neutral",
          undefined,
          { nowrap: true },
        );
        return;
      }
      // immediate：结果通知点击本身就是用户动作，直接落地、不再提示。
      void landAt(payload.vault, target);
    }).catch(() => {}),
  ]);
}
void installCronBridge()
  // 告诉 Rust「cron:run 监听器已在场」：启动早期的无人值守派发会因此延后到这一步之后补跑
  // （webview JS 监听器未装好时 `app.emit` 会被静默丢弃）。
  .then(() => invoke("cron_bridge_ready"))
  .catch(() => {});

/** 字号步进的施加面（M627）：**两个内容面一起吃同一套字号**。编辑器内容字号是唯一的
 *  字号设置（`editor.textScale`），harness pane 按同一缩放比（当前字号 ÷ 配置基线）缩放自己
 *  的字号阶梯——两个面的基线字号不同，共用的是缩放级。焦点在哪都不影响结果：M378 的
 *  「焦点在哪个 pane 就只缩哪个 pane」路由已废止（Alex 2026-10-23 裁决「编辑器和 harness
 *  一起变，一套字号设置，无论焦点在哪」）。 */
function scaleTextEverywhere(direction: TextScaleDirection): void {
  harnessPanel.applyTextScale(editor.textScale(direction));
}

// 摘录手势与跳回（M344，change add-harness-quote-cards design §4/§5）：浮动钮的选区捕获与
// 失锚三层降级链 + 跳回高亮在 src/quote-gesture.ts，这里只做装配——把「最近活跃编辑器 pane」
// 的解析（复合句柄 / paneEntryOfSession，与本文件其余消费者同源）、打开链路与提示出口注进去。
// 摘录来源恒为最近活跃编辑器 pane（ADR 0008 Decision 3）：activeView/activePath 都活读活跃
// doc pane，harness 面板持焦不改变文档表面的解析（见 activeDocPane）。

/** 图片摘录事务的装配（change add-image-quote-to-chat design §3；失败契约见 M662）：读 vault → 写
 *  harness 存储 → 一次结构编辑步插入。两个入口共用它——图片上的引用钮（单张、无文本卡片）与
 *  跨图选区（卡片 + 多张图，按文档序）。失败项**随结果数组返回**（`QuoteImageOutcome` 的
 *  `ok:false`，不是只返回成功的那几张）：人话按调用点分码（引用语境的格式不支持读 D585、解码失败读
 *  D588（M686），不借用粘贴语境的「剪贴板」措辞），留痕是**持久态**（卡片出处行 / 输入区状态行，见
 *  D586），toast 只是逐张的原因；单张失败不整体回滚。 */
async function insertQuotedImages(
  card: QuoteCard | null,
  sources: readonly QuoteImageSource[],
): Promise<void> {
  // 事务起点定格视图世代（面板的 `viewToken` 是唯一判据，不另造 epoch）：读 vault → 写 harness
  // 存储是多次 IPC 往返，途中切 vault / 换会话后旧代的成功与失败都不得落到新 composer 或留痕。
  // 逐张失败 toast 也是人侧留痕，一并按同一令牌守。
  const viewToken = harnessPanel.viewToken();
  const images = await quoteImagesFromVault(
    sources,
    productionQuoteImagePorts((text, tone) => {
      if (harnessPanel.isViewCurrent(viewToken)) void showToast(harnessPaneMount(), text, [], false, tone);
    }),
  );
  if (card === null && images.length === 0) return;
  harnessPanel.insertQuoteWithImages(card, images, viewToken);
}

/** 图片上的引用钮（change add-image-quote-to-chat）：装饰层只报「哪个 vault 路径 + 哪条引用原文」，
 *  字节链路与插入都在装配层（与双击放大的接线同一分层）。作为**创建期依赖**交给 createEditor
 *  （见 `EditorCreateOptions` 的理由：创建后注入会为启动文档里已渲染的图片多读一次字节）。 */
function quoteImageFromImageButton(key: string, rawRef: string): void {
  void insertQuotedImages(null, [{ path: key, rawRef }]);
}

const quoteGesture = createQuoteGesture({
  activeView: () => editor.view,
  activeMount: () => paneAssemblies.get(activeDocPane().id)?.mountEl,
  // vault 外只读会话不能摘录（M655）：卡片按**vault 相对路径**寻址，外部文档的绝对路径
  // 在下游的链接解析里没有基准（点击卡片会落到「已失锚」）。因此 activePath 对它恒为
  // undefined（卡片永不产出）；但选区手势照常浮现浮动钮、处于禁用态并说明原因
  //（change disable-external-quote-jan01：不弹钮让人以为是 bug）——由 activeExternal 告知。
  activePath: () => {
    const session = editor.activeSession();
    return session.external === true ? undefined : session.path;
  },
  activeExternal: () => editor.activeSession().external === true,
  sessionForPath: (path) => editor.sessionForPath(path),
  viewOfSession: (session) => {
    const handle = paneEntryOfSession(session)?.[1].handle;
    return handle?.kind === "doc" ? handle.editor.view : undefined;
  },
  activateSession: (session) => editor.activateSession(session),
  // 降级链「目标文档未打开先在最近活跃编辑器 pane 打开」的入口；quiet=true：打开失败由本
  // 链路的第三层 toast（D372「该摘录已失锚」）收口，不再叠加通用的打开失败 notice。
  openFile: async (path) => openFile(path, openKind(path), "current", true),
  extractHeadings: (state) => extractHeadings(state, true),
  insertQuoteCard: (card) => harnessPanel.insertQuoteCard(card),
  collectImages: (state, from, to) => editor.collectImages(state, from, to),
  insertQuoteWithImages: (card, images) => void insertQuotedImages(card, images),
  // 失锚提示（D372）由**点卡片**触发，而卡片在 harness 面板里（jump 只经 setQuoteJumpHandler
  // 从面板进入）——归属是 harness pane，不是文档 pane（M420：toast 锚定发起它的区域）。
  toast: (text) => void showToast(harnessPaneMount(), text),
});
// composer 与 transcript 内的卡片点击（× 钮除外）都经这一个处理器：跳回 + 高亮，失锚 toast。
harnessPanel.setQuoteJumpHandler((card) => void quoteGesture.jump(card));

// ---------------------------------------------------------------------------
// 统一键位层（M131）：唯一分发表在 keys.ts，装配在这里——编辑器侧命令由 editor 提供，
// 装配侧命令（保存）在下面就地实现，链接跟随与标签那几条转各自模块的句柄（M151）。
// 原先散落的四条旁路（keys.ts 的 window trie、editor 的 CM keymap 与 domEventHandlers、
// 此处的裸 window 监听）已全部迁入；剩下的只有这一处 attach。
// ---------------------------------------------------------------------------
/** harness composer 输入区的 class（M447）：`text` 作用域的面判定选择器。 */
const COMPOSER_INPUT_CLASS = "lumir-hp-composer";

/** 一个 DOM 节点是否落在 harness composer 输入区内（M447；M627 从事件目标泛化到任意节点，
 *  菜单点击的焦点判定复用同一份）。`KeymapContext.isComposerEvent`、`text` 面命令的分派包装
 *  与菜单「全选」的落面判定**调同一个**助手——几处各写一遍判定就是第二个真源
 *（REVIEW.md 「同一语义两处真源」条）。面板未开 / harness pane 不在场时 composer 元素不在
 *  DOM 里，判定自然为假。 */
function isComposerNode(node: EventTarget | null | undefined): boolean {
  return node instanceof Element && node.closest(`.${COMPOSER_INPUT_CLASS}`) !== null;
}

/** 事件目标是否落在 harness composer 输入区内（M447）：键盘路径的 face 判定。 */
function isComposerTarget(event: KeyboardEvent | undefined): boolean {
  return isComposerNode(event?.target);
}

/** `text` 面命令的**一处**面内分派包装（M447，change composer-emacs-nav design §3.2）：事件
 *  目标在 composer 内时交给面板句柄的 composer 命令入口（模型层纯函数），否则走编辑器侧既有
 *  实现。MUST NOT 每条命令各写一遍面判定——这一处是唯一分派点。 */
function composerTextFaceCommands(): Partial<Record<CommandId, CommandRunner>> {
  const wrapped: Partial<Record<CommandId, CommandRunner>> = {};
  for (const id of COMPOSER_TEXT_COMMAND_IDS) {
    // ⌘A 的落面比 text 面宽（原生输入宿主，见 coversNativeInputHosts）：它由下面的
    // `editor.select-all` 显式条目统一分派，不由本包装再包一层——两处各写一遍面判定就是
    // 第二个真源（REVIEW.md『同一语义两处真源』条）。
    if (coversNativeInputHosts(id)) continue;
    const base = editor.commands[id];
    wrapped[id] = (event) => {
      if (isComposerTarget(event)) {
        harnessPanel.composerCommand(id);
        return;
      }
      base(event);
    };
  }
  return wrapped;
}

/** 已推给后端的 dirty 镜像值（M149）：只在**变化**时上报。
 *
 *  标签切换会频繁调用 syncActiveDocument → syncBackendDirty，每切换一次就 invoke 一遍
 *  是白费（后端是覆盖式写入，同一个值重复推没有语义），而且会破坏 M107 的「启动只推一次
 *  复位镜像」这条既有断言（它的意图正是「别在上报通道上乱喷」）。undefined = 还没推过，
 *  启动时必然推一次。 */
let pushedDirty: boolean | undefined;

/**
 * 保存全部的机器可读**状态日志**（change add-acceptance-installed-app-pause）：文本形如
 * `save-all-log s0:g0:idle s1:g1:running s2:g1:ok`，**视觉隐藏、AX 可达**。
 *
 * 为什么需要它（K3 P1-3 第二轮）：成功 toast（D1049）只活 3.5s，且每次成功都同一句文本；
 * 只看文本或只看「代次更大」都会让旧信号 / 跨代信号提前放行。日志是**追加**的：每次命令调用
 * 都留下 seq、操作代次与状态（running / ok / failed / busy）。验收通道在触发前读基线，触发后
 * 必须看到第一条新记录是 running 并锁定它的代次，随后只接受**同代次 ok**；无归属的更高代 ok、
 * busy 被别代 ok 覆盖都不成立。
 *
 * 视觉隐藏不改变任何像素（inline 样式，不占布局），也不进 toast / 文案表——它是机器日志，
 * 不是用户文案。
 */
const saveAllMarker = document.createElement("span");
saveAllMarker.style.cssText =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;";
saveAllMarker.textContent = initialSaveAllLog();
document.body.append(saveAllMarker);

/** 把后端 dirty 镜像 await 同步为 `dirty`；失败时清掉本地镜像缓存，让下一次同步重推。
 *  （既有 `syncBackendDirty` 是「变化才推」的 fire-and-forget；保存全部屏障需要真实往返。） */
async function pushDirtyMirror(dirty: boolean): Promise<void> {
  try {
    await documentSetDirty(dirty);
    pushedDirty = dirty;
  } catch (e) {
    pushedDirty = undefined;
    throw e;
  }
}

/**
 * 保存全部（change add-acceptance-installed-app-pause）：一条有终态、有代次的保存屏障。
 * 步骤与判据见 `src/save-all.ts` 的文件头与 `createSaveAllBarrier`——本处只装配真实依赖：
 *
 *   - `saveAllDirty` / `switcher.flush` / `readingPositions.flush`：前者的返回值是「全部闭环」，
 *     后两者的返回值是**真实落盘**（后端磁盘写失败 resolve false，warning 已记）。
 *   - `anyDirty`：全部 pane 的任一会话。
 *   - `syncDirty`：awaited `document_set_dirty`；失败即屏障失败。
 *   - `log`：机器可读的操作归属日志（验收通道的唯一成功判据）。
 *   - toast：用户可读的成功 / 失败 / 并发提示（D1049 / D1050 / D1051）。
 *
 * 只读会话（`external`）没有保存落点，但结构上不可能 dirty；图片会话同理（saveAllDirty 跳过）。
 */
const saveAll = createSaveAllBarrier({
  saveAllDirty: () => {
    editor.flushDeferredUrlTitle();
    return save.saveAllDirty();
  },
  flushSessions: () => switcher.flush(),
  flushPositions: () => readingPositions.flush(),
  anyDirty: () => editor.sessions().some((session) => session.dirty),
  syncDirty: (dirty) => pushDirtyMirror(dirty),
  log: (text) => {
    saveAllMarker.textContent = text;
  },
  toastSuccess: () => toast(t("D1049"), [], false, "success"),
  // 保存全部屏障任一步失败的终态（后端写盘失败的汇总）→ error 语气（change add-eink-error-markers-dec11）。
  toastFailure: () => errorToast(t("D1050")),
  toastBusy: () => toast(t("D1051")),
});

/**
 * 退出前的保存全部确认弹框（change add-quit-save-all-dialog-nov27）：后端退出守卫拦截
 * ⌘Q / 关窗后 emit `app:quit_blocked`，这里把它变成居中模态——旧路径的右下角 sticky toast
 * 在用户视线之外（焦点在左上角编辑器），已整条切断。
 *
 * 保存复用上面同一条 `saveAll` 屏障（`document.save-all` / 菜单 / 弹框三条入口同一实现，
 * REVIEW.md『同一语义两处真源』条）；退出只走受控的 `app_quit`（后端复核 dirty 镜像）。
 * `anyDirty` 与屏障的依赖同源：全部 pane 的任一会话。
 */
const quitDialog = createQuitDialog({
  mount: document.body,
  inertRoot: app,
  saveAll: () => saveAll.run(),
  anyDirty: () => editor.sessions().some((session) => session.dirty),
  quit: () => appQuit(),
  // 「放弃全部并退出」的两阶段出口（change quit-discard-all-dec06）：路径与 dirty 数实时取自
  // 全部 pane 的会话并集；有保存 / 写盘在途时拒绝开始；备份静默化在 save-controller 内完成，
  // 删除与清镜像只在后端显式命令里做。
  dirtyPaths: () =>
    editor
      .sessions()
      .filter((session) => session.path !== undefined && session.dirty)
      .map((session) => session.path as string),
  canDiscard: () => !saveAll.isRunning() && !save.hasInFlightSave(),
  prepareDiscard: (paths) => save.prepareDiscard(paths),
  discardQuit: (paths) => appDiscardAllQuit(paths),
  restoreBackupProtection: (paths) => save.restoreBackupProtection(paths),
  restoreFocus: () => focusActiveDocPaneEntry(),
});

const commands: CommandRuntime = {
  ...editor.commands,
  ...composerTextFaceCommands(),
  // 全选（⌘A 的键盘路径与 Edit 菜单的全选项共用这一处）。落面按**事件目标**（键盘）或
  // **当前焦点**（菜单）解析，四个面一条顺序：全屏遮罩 → composer → 编辑器 → 原生文本宿主。
  // MUST NOT 在各浮层 / 各输入框里再写一份就地分支（change fix-text-input-select-all-nov26）。
  "editor.select-all": (event) => selectAllAt(event?.target ?? document.activeElement),
  "document.save": () => {
    // vault 外只读会话没有保存落点（change quick-open-file-oct23 的 D2）：结构性只读已挡住
    // dirty，这里挡的是「保存链路按绝对路径直调后端」那条必然被拒的路径——用户不该看到一片
    // 红字（spec：⌘S 无落点、MUST NOT 出保存失败提示）。
    if (editor.activeSession().external === true) return;
    void save.save();
  },
  // 保存全部（change add-acceptance-installed-app-pause）：File → Save All 与验收通道
  // 共用的一条屏障实现（见 `saveAll`）。默认不绑键——菜单是鼠标入口，键盘入口留给
  // 用户在 [keys] 里自绑。
  "document.save-all": () => void saveAll.run(),
  // 外部改动标记的三条命令（change add-external-change-marks-jan01，默认不绑键）：作用于活跃 pane 的前台文档，
  // 无标记时为空动作。改动条的三个按钮走同一组实现（src/change-marks.ts）。
  "document.change-prev": () => void editor.jumpToChange(-1),
  "document.change-next": () => void editor.jumpToChange(1),
  "document.changes-seen": () => void editor.markChangesSeen(),
  // 轨道 A 原样迁入（键位与作用域不变）；M144 起跟随光标/选区处的链接——外链交系统
  // 浏览器、wikilink 走既有跳转链路；M145 补齐其余形态：相对路径 md 走应用内跳转、
  // vault 内非 md 交系统默认应用、纯锚点只提示。落在非链接处无操作（不假装有反馈）。
  "link.follow": () => linkFollow.followAt(editor.view.state.selection.main.head),
  // ⌥⏎：对光标处的 ↗︎ 类链接弹出链接菜单；不命中时 commandGate 已让事件原样放行，走到这里必命中。
  "link.actions": () => void linkFollow.menuAt(editor.view.state.selection.main.head),
  // 文档访问历史（change unify-document-navigation-dec06）：当前标签的 Back / Forward。
  "nav.back": () => void navigateHistory("back"),
  "nav.forward": () => void navigateHistory("forward"),
  // 键位查看面板（M133）：列出**生效中**的键位表（含 [keys] 覆盖的产物）。
  "app.describe-bindings": () => bindingsPanel.toggle(),
  // 设置面板（change add-model-automation-settings-oct24 tasks §5.1）：⌘, 与菜单「设置…」
  // 是同一条命令的键盘 / 鼠标两条路径（菜单项不带 accelerator，否则 [keys] 重绑会失效）。
  "app.settings-open": () => {
    contentWidthPopover.close();
    settingsPanel.toggle();
  },
  // 文件内搜索（M139）：能力与 panel 在 src/search.ts，此处只把编辑器视图交过去。
  // 作用域 global——焦点在文件树 / 搜索框里时同样要能开（⌘F 的 mac 惯例，理由见 keys.ts）。
  // M317 2.7：交出的是**活跃 pane** 的视图；panel 在构造期绑死这一个 view、此后只用它
  //（src/search.ts 的 LumirSearchPanel 持 `this.view`），面板持焦期间活跃 pane 不漂移
  //（focusin 只发生在 pane 的 contentDOM 上），搜索 / 替换目标因此不随焦点漂。
  "app.search-open": () => openSearch(editor.view),
  // ⌥⌘F 替换入口（change add-in-file-replace-dec19）：与 app.search-open 共用同一个面板与
  // 同一份查找 / 替换状态，只把焦点与选区放到替换输入框；面板已打开时不重建。
  "app.search-replace-open": () => openSearchReplace(editor.view),
  // 按路径快速打开（M655，change quick-open-file-oct23 的 D1/S1）：一条命令承担开与关
  //（输入面已打开时再按 ⌘P 收起——`⌘P` 是 chord，可编辑宿主守卫不拦它，命令必然到达这里）。
  // 未装载 vault 时只给提示、不打开空浮层；能力与浮层在 src/quick-open.ts。
  "app.quick-open": () => quickOpen.toggle(),
  // 轻量大纲（M148）：开→关 / 关→开，无标题文档只给提示（不弹空浮层）。
  // 图片会话（M629）：大纲对它是空动作——MUST NOT 打开浮层、MUST NOT 给「这份文档还没有标题」
  // 这类错误提示（图片没有「文档」可谈）。判据与其余「读 state 做语义」的入口同源。
  "toc.toggle": () => {
    if (isDocSession(editor.activeSession())) toc.toggle();
  },
  // vault 切换器（M163）：开→关 / 关→开；未装载 vault 时无操作（那时没有列表入口）。
  "vault.switcher": () => switcher.toggle(),
  // 折行开关（M180，change line-wrap-options 的 D1/D3 裁决）：翻转的是**应用运行期**的折行
  // 口径——全部会话（含当时不在前台的标签页）随即同步，新标签页取当前应用态；不写文档、
  // 不进撤销栈、不碰 dirty、不落盘（config.json 的内容与 mtime 逐字节不变）。
  // 两条都默认不绑键（登记在 keys.ts 的 KEYLESS_COMMAND_IDS），由 [keys] 绑定后可用；
  // 作用域 global，故 id 前缀取 `view.` 而不是 `editor.`（前缀与作用域不得互相打脸）。
  "view.toggle-line-wrap": () => editor.toggleLineWrap(),
  "view.toggle-code-block-wrap": () => editor.toggleCodeBlockWrap(),
  // 字号步进（M195，change typography-and-zoom）：改的是**文字**大小（Emacs 的
  // text-scale-adjust 的对应物），不是整体界面缩放——MUST NOT 启用 Tauri 的 webview 缩放
  // 热键（它会在统一键位表之外再注册一条 keydown 通路、接管同一批键，见 keymap-commands 的
  // delta）。能力（运行期真源 + 施加）在 editor 侧：一份值管全部会话、不落盘、不回写
  // config.json、不进撤销栈、不碰 dirty；⌘0 回到**配置字号**而不是出厂默认值（15px，D1 裁决）。
  // M627（Alex 2026-10-23 裁决「编辑器和 harness 一起变，一套字号设置」）：三条命令**同时**
  // 作用于编辑器与 harness pane——M378 的焦点路由（焦点在哪个 pane 就只缩哪个）已废止。
  // 编辑器内容字号是唯一的字号设置，harness pane 按同一缩放比缩放自己的字号阶梯
  //（--lumir-hp-scale），焦点在哪不影响结果。
  "view.text-scale-up": () => scaleTextEverywhere("up"),
  "view.text-scale-down": () => scaleTextEverywhere("down"),
  "view.text-scale-reset": () => scaleTextEverywhere("reset"),
  // 主题循环切换（M237，change live-theme-switch 的 D1/D2 裁决）：light → dark → eink 循环，
  // 命令实现就是上面的 cycleTheme（与 modeline 主题钮共用同一条路径，见那段注释）。
  // 默认键位 ⌘⇧T 在 keys.ts 的 KEY_BINDINGS 里（冲突核实与 token 形态见那一条的 doc）。
  "view.theme-cycle": () => cycleTheme(),
  // 界面语言循环切换（M282，change ui-language-i18n 的 D1/D2/D3 裁决）：en ↔ zh 循环，命令实现
  // 就是上面的 cycleLanguage（与设置页界面语言设置项共用 setLanguage 这一条路径，见那段注释）。
  // 默认键位 ⌘⇧L 在 keys.ts 的 KEY_BINDINGS 里（三条冲突来源的复核与 token 形态见那一条的
  // docKey 指向的表条目）。
  "view.language-cycle": () => cycleLanguage(),
  // 行号全局开关（change global-line-numbers-toggle-nov23）：md 与只读 code 共用同一个二元
  // 开关，命令实现就是上面的 toggleLineNumbers（与 modeline 行号钮共用同一条路径）。
  // 默认不绑键（change add-harness-new-session-key-jan01：⌘⇧N 让给 harness.new-session），
  // 用户可经 [keys] 自绑；鼠标入口是 modeline 行号钮。
  "view.toggle-line-numbers": () => toggleLineNumbers(),
  // 左栏收起 / 展开（M631，change add-sidebar-resize-hide-and-root-create design §2）：一个键
  // 往返切换（默认 ⌘B，冲突核实见表条目 D548，表即文档）。在手状态的收尾顺序与焦点交接见
  // toggleSidebar 的注释；几何在 src/style.css。
  "view.toggle-sidebar": () => toggleSidebar(),
  // harness 对话面板唤起 / 收起（M303，change add-harness-probe；HP1 改「旁侧 pane 打开/
  // 收起」，change move-harness-to-pane-chat-frame）：与标题栏 toggle 钮共用面板的同一条
  // toggle 路径（面板内经 deps.togglePane 路由到装配层的 openHarnessPane/closeHarnessPane）。
  // 默认键位 ⌘⇧A 在 keys.ts 的 KEY_BINDINGS 里（冲突核实见表条目 D345）。
  "harness.toggle": () => harnessPanel.toggle(),
  // harness 会话浮层（change add-harness-session-picker-key-dec15，⌘⇧H，来由见 D1306）：pane 未打开
  // 先打开（不抢 composer 焦点——落点归浮层），再走面板会话段的同一条 toggle。
  "harness.sessions": () => {
    if (!harnessPanel.isOpen()) openHarnessPane(false);
    harnessPanel.toggleSessions();
  },
  // 新建 harness 会话（change add-harness-new-session-key-jan01，⌘⇧N，来由见 D1600）：pane 未打开先打开
  // （不抢 composer 焦点——新建成功后由 startNewSession 把焦点交给 composer，失败 / 迟到回包不抢），
  // 再走标题栏「新会话」钮的同一个函数。
  "harness.new-session": () => {
    if (!harnessPanel.isOpen()) openHarnessPane(false);
    harnessPanel.startNewSession();
  },
  // 标签（M149）：能力与切换在 editor 的会话 API，装配层只做两件它才知道的事——
  // 切换后的表现层对齐（tabs.activateTab → syncActiveDocument）与关标签的确认（都在 src/tabs.ts）。
  // `tab.close` 关的是**前台**标签；逐标签关闭钮走同一条 closeTab（同一个确认）。
  // 表格放大全屏查看（M240，裁决点 1/2/4）：能力与遮罩 DOM 在 src/table-fullscreen.ts，
  // 命令只做「命中判定 + 两个动作」——遮罩已开 = 关闭（toggle，D4 的第三条关闭路径），否则把
  // 命中的那张表打开。命中条件不满足时什么都不做；**条件不满足时不消费事件**那条由下面
  // keymapContext 的命令级门承担（绑定层表达不了，理由见 keys.ts 的 KeymapContext）。
  "table.toggle-fullscreen": () => {
    if (tableFullscreen.isOpen()) {
      tableFullscreen.close("toggle");
      return;
    }
    const target = tableFullscreenTarget(editor.view);
    if (target === null) return;
    tableFullscreenSource = { kind: "pane", paneId: paneLayout.active().id }; // 焦点归还的来源 pane（M317 2.9）
    tableFullscreen.open(target.table, target.label, editorSnapshotActivation(editor.view));
  },
  // 代码块放大全屏查看（M277）：与表格侧同形——遮罩已开 = 关闭（toggle），否则按命中判据找块
  // （caret 在块内；容器持焦这条在命令的 gate 里另判）并打开。内容取自「打开那一刻」的
  // EditorState（codeBlockFullscreenTarget 现取整块源码 + 按行 / token 切分）。
  // 折行态切换（change propose-table-fullscreen-wrap-dec11）：与折行钮同一个 toggleWrap；钮不存在时
  // 是空操作（事件不被消费由 commandGate 承担）。
  "table.toggle-fullscreen-wrap": () => {
    tableFullscreen.toggleWrap();
  },
  "code-block.toggle-fullscreen": () => {
    if (codeBlockFullscreen.isOpen()) {
      codeBlockFullscreen.close("toggle");
      return;
    }
    const target = codeBlockFullscreenTarget(editor.view, editor.view.state.selection.main.head);
    if (target === null) return;
    codeBlockFullscreenSource = { kind: "pane", paneId: paneLayout.active().id }; // 焦点归还的来源 pane（M317 2.9）
    codeBlockFullscreen.open(target.render, target.label);
  },
  // 块级复制（M277）：命中判据不满足时什么都不做（事件不被消费由下面的命令级门承担）。
  // 命令实现本身在 editor.ts 的 commands 记录里（`block.copy` 的作用域是 editor，内核组；
  // 内容口径与复制钮逐字相同——都经 `copyBlockContent`）。
  "tab.close": () => {
    void activeTabs().closeTab(editor.activeSession());
  },
  // pin（change add-pinned-tabs-dec19）：切换活跃 pane 前台标签的 pin 状态；与右键菜单项同一实现
  // （tabs.togglePin）。空工作区 / vault 外只读前台为空动作（canPin 在 tab-order 里判）。
  "tab.toggle-pin": () => activeTabs().togglePin(editor.activeSession()),
  "tab.next": () => activeTabs().cycleTab(1),
  "tab.prev": () => activeTabs().cycleTab(-1),
  ...gotoTabCommands(),
  // 双栏（M316，change pane-system-split-view 分组 3）：三条容器命令——分栏 / 切到另一
  // pane / 收拢活跃 pane。默认都不绑键（登记在 keys.ts 的 KEYLESS_COMMAND_IDS，键位
  // 指配归收尾 mission），用户要键位就经 [keys] 绑；作用域 global（焦点在左栏 / 浮层
  // 里时同样要能切），故 id 前缀取 `pane.` 而不是 `editor.`。
  "pane.split": () => splitActivePane(),
  "pane.other": () => activateOtherPane(),
  "pane.close": () => closeActivePane(),
};

/** ⌘1–9 的九条命令：序号与命令 id 的映射唯一真源在 tabs.gotoCommands（TAB_GOTO_IDS
 *  同一次遍历），这里只做「分发时按活跃 pane 解析」的一层转发，不另写一份映射。 */
function gotoTabCommands(): Record<(typeof TAB_GOTO_IDS)[number], CommandRunner> {
  const table = {} as Record<(typeof TAB_GOTO_IDS)[number], CommandRunner>;
  for (const id of TAB_GOTO_IDS) {
    table[id] = () => activeTabs().gotoCommands()[id]();
  }
  return table;
}

// editor 作用域判定（M316 泛化）：事件目标落在**任一 pane** 的 contentDOM 内（含其中
// widget 与表格滚动容器）——边界不放宽到 chrome 焦点，只是从「那一个 view」换成
//「各 pane 的 view 任一」。用目标而非焦点，是因为轨道 D 的 widget 就在 contentDOM
// 里——焦点落在表格滚动容器上时命令照常生效；容器自己的滚动键由表内绑定用 `when`
// 收窄（M132），分发器入口另对已消费事件（defaultPrevented）让路。
const keymapContext = {
  isEditorEvent: (event: KeyboardEvent) => isEditorDomNode(event.target),
  // `text` 作用域的第二个面（M447）：事件目标在 harness composer 内。与上面那条包装同一
  // 个助手（单一真源），面板不在场时为假——族外 editor 命令与 chrome 上的按键照旧不命中。
  isComposerEvent: isComposerTarget,
  // ⌘A 的附加落面（change fix-text-input-select-all-nov26）：任意可编辑文本宿主——两处 CM 面
  // 之外还有浮层 / 内联编辑 / 设置里的原生输入框。只有 `inputHosts` 的绑定读它（见
  // keys.ts 的 KeymapContext.isTextInputEvent）；族内其余 text 命令不因它放宽。
  // 判据复用同一批助手：编辑器 / composer 两个面 + keys.ts 的 `isTextEntryHost`（结构化，
  // 单测可用替身驱动）；三处 MUST NOT 各写一份。
  isTextInputEvent: (event: KeyboardEvent) =>
    isEditorDomNode(event.target) || isComposerTarget(event) || isTextEntryHost(event.target),
  // 命令级命中条件（M240，理由见 keys.ts 的 KeymapContext.commandGate）：`table.toggle-fullscreen`
  // 的命中条件需要编辑器状态（caret 在不在渲染为 grid 的表内 / 容器是否持焦），而
  // `[keys]` 覆盖产出的绑定没有 `when` 字段——条件因此落在命令实现方。不满足时返回 false，
  // 分发器**不消费事件**、不 preventDefault，同名按键照旧走原生路径（spec 的
  // 「命中条件不满足时不消费事件」scenario）。
  // 首启模式的工作区命令总闸门（change add-first-run-onboarding-nov25）：启动面在场且
  // firstRunPending 时，所有已命中的绑定在 dispatch 前被拦下；默认表与 applyKeyConfig
  // 重装后的表共用这个 context，因此重绑路径同门。首启屏的「添加 vault」不走命令层。
  workspaceCommandsBlocked: () => firstRunCommandsBlocked || committingVault || vaultUncertain,
  // 遮罩已开时恒为真：「再执行一次同一命令关闭」这条关闭路径必须可达——无论 caret 当时在哪。
  // M277 的两条命令同款：`code-block.toggle-fullscreen` 在遮罩已开时恒真（toggle 关闭可达），
  // 否则要求命中一块代码块（caret 在块内或块的横滚容器持焦——容器持焦那条是 DOM 事实，
  // 与 tableFullscreenTarget 的入口 ① 同口径）；`block.copy` 要求命中一个可复制的块。
  commandGate: (command: CommandId, event: KeyboardEvent) => {
    if (
      (command === "editor.cursor-up" || command === "editor.cursor-down") &&
      linkSuggestionIsOpen(editor.view) && (linkSuggestionIsSettling(editor.view) || isImeKeydown(event))
    ) return false;
    // link.actions（change align-link-activation-dec11）：命中才消费——光标（选区 head）在外链 / vault
    // 内资产上。焦点在编辑器之外的文本输入宿主（composer / 输入框）时不抢这个键：那里没有链接上下文。
    if (command === "link.actions") {
      if (!isEditorDomNode(event.target) && isTextEntryHost(event.target)) return false;
      // 只读面（harness）上的元素自己处理 ⌥⏎（外链锚弹菜单，路径链接不消费）：焦点在 harness 内时
      // 不读编辑器选区，免得在编辑器里弹出一个与焦点无关的菜单（评审 r1 P3-5）。
      if (event.target instanceof Element && event.target.closest(".lumir-harness") !== null) return false;
      return linkFollow.hasMenuAt(editor.view.state.selection.main.head);
    }
    if (command === "table.toggle-fullscreen") {
      return tableFullscreen.isOpen() || tableFullscreenTarget(editor.view) !== null;
    }
    // 折行命令：遮罩已打开且折行钮存在才命中（放得下时钮不存在，命令同样不命中）。
    if (command === "table.toggle-fullscreen-wrap") {
      return tableFullscreen.canWrap();
    }
    // change propose-table-selection-shape-dec09：四条 ⇧ 方向键表格扩选只在 head 所在行是矩形且未降级的
    // grid 表格行时命中（与 grid Enter 同一份行相交规则，src/cell-geometry.ts）；不命中时不消费——段落 /
    // 列表 / 引用 / code 模式的 ⇧ 方向键逐值交回原生，从表外进入表格的那一步同样走原生。
    if (command === "editor.table-extend-forward" || command === "editor.table-extend-backward" ||
      command === "editor.table-extend-down" || command === "editor.table-extend-up") {
      return tableExtendGate(editor.view.state);
    }
    if (command === "code-block.toggle-fullscreen") {
      return codeBlockFullscreen.isOpen() || codeBlockCommandTarget() !== null;
    }
    if (command === "block.copy") {
      return blockCopyTarget(editor.view) !== null;
    }
    return true;
  },
};

/**
 * `code-block.toggle-fullscreen` 的命中判定：内容目标（caret 在块内），或**该块的横滚容器持焦**
 * （滑鼠用户点了容器时 caret 可能还在别处，与 `tableFullscreenTarget` 的入口 ① 同口径）。
 * 折行口径下块内没有容器，第二条自然为假——结构性事实，不模拟。
 */
function codeBlockCommandTarget() {
  const active = editor.view.dom.ownerDocument.activeElement;
  if (active instanceof Element && active.classList.contains(BLOCK_SCROLL_CLASS)) {
    const from = editor.view.posAtDOM(active, 0);
    const target = codeBlockFullscreenTarget(editor.view, from);
    if (target !== null) return target;
  }
  return codeBlockFullscreenTarget(editor.view, editor.view.state.selection.main.head);
}
let detachKeymap = new Keymap().attach(window, commands, keymapContext);

/** 窗口级 Escape 兜底（change fix-escape-overlay-close-oct24，design §3.1 的装配点）。
 *
 *  **顺序是硬约束**：必须在 `Keymap.attach` **之后**装，使它成为 window 冒泡阶段最后一个
 *  keydown 监听器。判据是「谁都没要」——键位表里的绑定（如 `editor.widget-escape`）命中时会
 *  `preventDefault`（src/keys.ts 的 handle），兜底排在它前面就会抢走在位绑定。配置重绑会
 * `detach` + 重新 `attach`，那时兜底也必须**先解绑再重装**（见 applyKeyConfig），否则它排到
 * 新分发器之前——顺序反了不会报错，只会静默抢键。 */
let detachEscapeRouter = installEscapeRouter(window);

/** 应用配置里的 [keys] 覆盖（M132）：先挂默认表、配置到位后重挂，避免「启动瞬间按键
 *  无响应」的竞态。覆盖只换「键 → 命令」的对应（作用域随命令归属，见 keys.ts）；
 *  未知命令 / 非法键位 / 多段 chord 都给 warning 并忽略该条，MUST NOT 抛错打断启动。
 *  warning 走 console（与 ConfigSnapshot.warnings 的既有口径一致：M1 以来配置 warning
 *  没有 UI 出口，本 change 不新增 UI 面），并另经 log_event 落一份诊断日志——
 *  dogfood 期排查「键位没生效」时 agent 能直接读事件，不必让人回忆 console 输出。 */
function applyKeyConfig(overrides: KeyOverrides | undefined): void {
  const { bindings, warnings } = applyKeyOverrides(overrides ?? {});
  for (const warning of warnings) {
    console.warn(`lumir: ${warning}`);
    logEvent("config_warning", { source: "keys", message: warning });
  }
  effectiveBindings = bindings; // 面板渲染这份产物，不自己重新合并一遍默认表
  if (Object.keys(overrides ?? {}).length === 0) return; // 无覆盖：默认表已在分发
  detachKeymap();
  // 兜底同样先解绑再重装：保持「最后装」（理由见上面 detachEscapeRouter 的注释）。
  detachEscapeRouter();
  detachKeymap = new Keymap(bindings).attach(window, commands, keymapContext);
  detachEscapeRouter = installEscapeRouter(window);
}

// ---------------------------------------------------------------------------
// 键位查看面板（M133，app.describe-bindings）：面板本体在 src/bindings-panel.ts——分组表、
// 关闭键、渲染与交互都在那边，这里只装配三样它看不到的东西：挂点、生效表的读取口、关闭
// 后把焦点交还编辑器。
// ---------------------------------------------------------------------------

/** 生效中的键位表：默认表，或默认表经 [keys] 覆盖后的产物（applyKeyConfig 写入）。
 *  bindings-panel 渲染这份产物，不自己重新合并一遍默认表。 */
let effectiveBindings: readonly KeyBinding[] = KEY_BINDINGS;

const bindingsPanel = createBindingsPanel({
  mount: shell.root,
  bindings: () => effectiveBindings,
  // 交还焦点同图片遮罩 / 表格全屏（M280 收口）：MUST NOT 裸 `editor.view.focus()`。
  restoreFocus: () => focusActiveDocPaneEntry(),
});

// ---------------------------------------------------------------------------
// 设置面板（change add-model-automation-settings-oct24 tasks §5；capability `settings`）
// ---------------------------------------------------------------------------
//
// 面板本体（两节内容、草稿状态机、删除保护、内联命名目标、ARIA / 焦点）在
// `src/settings-panel.ts`；这里只装三样它看不到的东西：挂点、背景 inert 的根、关闭后的
// chip 重取。
//
// **挂 `document.body` 而不是 `shell.root`**：spec 要求面板打开期间背景（编辑器 / 文件树 /
// composer / modeline）整体 `inert`；面板若挂在 `#app` 里，`inert` 会连面板自己一起关掉。
// 因此遮罩是 `#app` 的兄弟节点，`inertRoot` 指向 `#app`。
const settingsPanel = createSettingsPanel({
  mount: document.body,
  inertRoot: app,
  restoreFocus: () => focusActiveDocPaneEntry(),
  contentWidth: contentWidthControls,
  // 设置页界面语言设置项的端口：当前语言从运行期唯一真源 `<html lang>` 读，写入走共享的
  // `setLanguage`（同一施加点 + 同一 config_set_ui_value 写回；面板不另存语言状态、不自己写）。
  language: {
    current: () => currentLanguage(document.documentElement),
    set: (next) => setLanguage(next),
  },
  // design §8：面板关闭时发一次既有 configGet 重取（provider / configured 可能已变），
  // 不引入全局配置状态层。
  onClosed: () => {
    void harnessPanel.refreshConfigSelection();
  },
});

/** 事件目标 / 焦点是否落在**编辑器内容区**内（任一 doc pane 的 CM contentDOM，含 widget）。
 *  键位层的 `isEditorEvent` 与全选分派共用这一份判据（MUST NOT 两处各写一遍）。 */
function isEditorDomNode(node: EventTarget | null): boolean {
  return (
    node instanceof Node &&
    paneLayout.panes().some(
      (pane) => pane.handle.kind === "doc" && pane.handle.editor.view.contentDOM.contains(node),
    )
  );
}

/** 把 `host` 的全部文本设为当前选区；认领了目标返回 true。
 *
 *  两种实现：原生 `input` / `textarea` 走 `.select()`（同时聚焦、选区 0 → value.length）；
 *  contenteditable 走 DOM Range（内容不是 `value`，没有 `.select()` 可用）。判据
 *  `isTextEntryHost` 已排除勾选框 / 滑块一类没有「全部文本」语义的控件。 */
function selectAllInTextEntry(host: HTMLElement): boolean {
  if (host instanceof HTMLInputElement || host instanceof HTMLTextAreaElement) {
    host.select();
    return true;
  }
  if (host.isContentEditable) {
    selectAllOf(host);
    return true;
  }
  return false;
}

/** ⌘A 的**唯一**落面分派（change fix-text-input-select-all-nov26）：键盘路径传事件目标，
 *  菜单路径传当前焦点，两条路走同一个函数。顺序即优先级：
 *   ① 全屏遮罩开着 → 选遮罩内容（内容根归遮罩端口自己管，MUST NOT 在这里查遮罩 DOM）；
 *   ② composer 内 → composer 全选（CM 选区，卡片不参与）；
 *   ③ 编辑器内容区内 → 编辑器全选（CM 选区）；
 *   ④ 原生文本宿主（浮层输入框 / 内联重命名 / 设置 / 搜索框）→ 该宿主自己的全选；
 *   ⑤ 其余焦点（按钮 / 树行 / 空白 chrome）→ 编辑器整篇，与让位前的菜单口径一致。
 *
 *  判定助手都只有一份：`isComposerNode` / `isEditorDomNode` / `isTextEntryHost`。
 *  新增输入面**不需要**在这里加分支——凡支持整值选中的原生宿主（文本类 input / textarea /
 *  contenteditable）都落 ④；日期 / 时间族不在此列（平台不支持整值选中，见 keys.ts 的
 *  SELECTABLE_INPUT_TYPES），它们不命中 `inputHosts`，⌘A 落回平台。 */
function selectAllAt(target: EventTarget | null): void {
  if (tableFullscreen.isOpen()) {
    tableFullscreen.selectAll();
    return;
  }
  if (codeBlockFullscreen.isOpen()) {
    codeBlockFullscreen.selectAll();
    return;
  }
  if (isComposerNode(target)) {
    harnessPanel.composerCommand("editor.select-all");
    return;
  }
  if (isEditorDomNode(target)) {
    editor.commands["editor.select-all"]();
    return;
  }
  if (
    target instanceof Element &&
    isTextEntryHost(target) &&
    selectAllInTextEntry(target as HTMLElement)
  ) return;
  editor.commands["editor.select-all"]();
}

/** 菜单「全选」的入口（M627；M650 加遮罩档）：菜单点击没有键盘事件可判面，按**当前焦点**
 *  交给同一个 `selectAllAt`——焦点在输入框里时选中输入串，MUST NOT 落到编辑器正文
 *（change fix-text-input-select-all-nov26 之前，菜单路径只认 composer 与遮罩，其余一律
 *  选编辑器：重命名输入框持焦时会「抢错焦点」）。 */
function selectAllByFocusedFace(): void {
  selectAllAt(document.activeElement);
}

// 原生 Edit 菜单的撤销 / 重做 / 全选项与 File/Window 的关闭项（lib.rs 的自定义项，都不带
// accelerator）点击后经此事件回到前端——菜单与键盘走同一个命令层，不产生第二套实现。
// 取值口径见 lib.rs MENU_COMMAND_EVENT：菜单只说 undo / redo / close / selectAll 这类平台
// 术语，映射到命令 id 是前端的事。关闭项映射到 `tab.close`（M149：⌘W 归标签，菜单里的关闭项
// 因此也关标签而不是关窗，两者的语义必须一致）；全选按当前焦点交给统一分派 `selectAllAt`
//（M627：⌘A 让出加速键后，菜单项仍要能全选，且焦点在 composer 里时选 composer 全文；M650 起
// 全屏遮罩开着时选遮罩内容；change fix-text-input-select-all-nov26 起焦点在原生输入框时选输入串，
// 与键盘路径同一个函数）。
// M132：该通道从装配层直连 listen 收进 ipc.ts 的 onMenuCommand（同类事件走同一模块，
// M131 已把它记为待收编项）；ipc.ts 的这一族因此覆盖 invoke 与 listen 两条通道。
const MENU_COMMANDS: Record<string, CommandRunner | undefined> = {
  undo: commands["editor.undo"],
  redo: commands["editor.redo"],
  close: commands["tab.close"],
  selectAll: selectAllByFocusedFace,
  // change improve-keybindings-lookup-oct24：Help → Keyboard Shortcuts 走同一条命令实现
  // （`app.describe-bindings` 的 toggle），不新开第二条分发路径或第二个面板实例。
  "describe-bindings": () => bindingsPanel.toggle(),
  // change add-model-automation-settings-oct24：应用菜单「设置…」与 ⌘, 走同一条命令实现
  // （`app.settings-open` 的 toggle）；菜单项本身不带 accelerator（spec「设置面板入口」）。
  settings: () => {
    contentWidthPopover.close();
    settingsPanel.toggle();
  },
  // change add-acceptance-installed-app-pause：File → Save All 与命令层同一条实现
  // （`document.save-all`），不新开第二条保存链路或第二个屏障。
  saveAll: commands["document.save-all"],
};
onMenuCommand((payload) => {
  // 与键盘分发同一个总闸门：原生菜单（设置 / 键位速查 / 关闭 / 撤销 / 全选）在首启模式
  // 同样不得执行命令。菜单事件没有 DOM 事件可 preventDefault，早退即不执行。
  if (firstRunCommandsBlocked || committingVault || vaultUncertain) return;
  MENU_COMMANDS[payload]?.();
}).catch(() => {}); // 无 Tauri 后端（纯浏览器预览）时静默忽略

/** modeline 右段总行数 / 图片读数——design §4-2 的实现期结论，口径「**只读派生、
 *  零新状态**」；change slim-chrome-tips-modeline-dec19 起只保留总行数与图片读数（语法与编码、
 *  vault 外只读后缀已删，D208 原地改写为只含行数）：
 *
 *  - 行数取 `view.state.doc.lines`。它是 CM 的 Text rope 上**构造期算好的缓存字段**
 *    （`TextNode` 在构造时累加子节点的 lines、`TextLeaf` 恒为 1，见 @codemirror/state 的
 *    Text 实现），读它是 O(1)，**不引入全文档遍历**——ADR 0002 §6 对键入路径的约束因此
 *    不被这条新展示位破坏。
 *
 *  只在**值真的变化**时写 DOM（每次键入都会走这条路径，条件写避免无谓的布局失效）。
 *
 *  图片会话（M629，D5 裁决）走另一条分支：「图片 · 宽×高 · 文件大小」，读数取自该 pane 的
 *  查看面（宽度 / 高度 = `<img>` 的自然尺寸；文件大小由 data: URL 的字节数反推——不为此另开
 *  一次 IPC）。装载中 / 失败 / 查看面不在场时只有标签（D546），MUST NOT 用 0×0 冒充读数。
 *  无打开文件（session.path 未定义）时整个 meta 段清空——不显示行数（Alex 2026-12-19 裁决）。 */
/** modeline 右段的「N 处改动」（change add-external-change-marks-jan01 design §7.4）：前台文档有标记时显示，
 *  字色 --accent；无标记时整段隐藏。只在值变化时写 DOM。 */
function syncModelineChanges(): void {
  const session = editor.activeSession();
  const n = isDocSession(session) ? editor.changeMarkCount(session) : 0;
  const text = n > 0 ? tPlural("D1556", n, { n }) : "";
  if (shell.modelineChanges.textContent !== text) shell.modelineChanges.textContent = text;
  shell.modelineChanges.hidden = n === 0;
}

function syncModelineMeta(): void {
  const session = editor.activeSession();
  if (!isDocSession(session)) {
    const text = imageModelineText(activeImageViewerInfo(session));
    if (shell.modelineMeta.textContent !== text) shell.modelineMeta.textContent = text;
    return;
  }
  // 无打开文件（空工作区，session.path 未定义）时不显示行数（Alex 2026-12-19 裁决）：
  // 编辑器兜底的 1 行空文档不是「已打开文件的读数」。
  if (session.path === undefined) {
    if (shell.modelineMeta.textContent !== "") shell.modelineMeta.textContent = "";
    return;
  }
  const lines = editor.view.state.doc.lines;
  const text = tPlural("D208", lines, { lines: formatNumber(lines) });
  if (shell.modelineMeta.textContent !== text) shell.modelineMeta.textContent = text;
}

/** 前台图片会话的查看面读数（modeline 右段的数据源）。
 *
 *  「查看面在不在场」用 `currentPath() === session.path` 判：查看面只显示它所属 pane 的前台
 *  图片；切走瞬间（隐藏在前、同步在后）两者会短暂不一致，此时按「没有读数」渲染标签，
 *  不给上一张图的尺寸（REVIEW.md「读不到当成空」条的反面：读到的是别的图的读数更糟）。 */
function activeImageViewerInfo(session: EditorSession): ImageInfo | null {
  const viewer = paneEntryOfSession(session)?.[1].imageViewer;
  if (viewer === undefined || session.path === undefined) return null;
  if (viewer.currentPath() !== session.path) return null;
  return viewer.info();
}

// 语言切换后重写 modeline 右段的长驻文本（总行数 / 图片读数；左段大纲指示段由 src/toc.ts 自管）：
// 它是「文档变化时才写」的派生文本，不随语言自动更新，因此必须有一条能在运行期重跑它的
// 路径（design §5.2 的不变量）。同步主题 / 字号等重绘也走这里，避免各自为例外接线。
onRelabel(() => {
  syncModelineMeta();
  // 崩溃备份横幅是长驻文案（两个子条件各有动作）：语言切换后按当前失败集合重取。
  renderRecoveryBanner();
  // 主题钮的悬停提示 / 读屏名由 `applyTheme` 写，而它在启动块里跑在 `applyLanguage` **之前**
  //（那时 `<html lang>` 还没写，取值落到默认档）——这里按当前主题重写一遍。
  const theme = currentTheme(document.documentElement);
  if (theme !== null) applyTheme(theme);
  // 行号钮的悬停提示 / 读屏名同理（D974 含 `{state}`，随语言重取）；它只重写文案 / 显隐，
  // MUST NOT 重配编辑器——指示钮文案与 gutter 在场无关。
  syncLineNumbersIndicator();
  // 树空态那一行必须**重新取值**而不是重放旧字符串：`RESTORING_NOTICE()` 在显示的那一刻就
  // 解析成了字符串，重放等于把切换前的语言钉死（同族的还有后端透传的 notice，那是真值，原样重放）。
  // 恢复进行中时呈现面是启动态（change app-splash-screen）——阶段行走启动面的重绘，不在这里
  // 建空态（同一等待不两处呈现）；启动面已撤下（安全阀）时 `.ft-empty` 的重绘归树自己的注册。
  if (lastVaultStatus !== null && lastVaultStatus.vault === null && !vaultLoaded) {
    if (lastVaultStatus.restore_pending) startup?.setPhase(RESTORING_NOTICE());
    else tree.showEmpty(lastVaultStatus.notice);
  }
  // 首启 tips 与 notice 的动作标签同样是解析过的字符串，切换语言时按当前语言重建一次
  //（与树空态同一条 design §5.2 不变量）。
  relabelNotice?.();
  contentWidthControls.sync();
  // 分隔条的读屏名（M319，D368）：只在分栏态在场（dividerEl 非 null），切换语言时同样要重写。
  if (dividerEl !== null) dividerEl.setAttribute("aria-label", SPLITTER_LABEL());
  // 普通 / 双 pane 空态与首启共享同一文案源：原位重建全部常驻 region，保留 hidden 与焦点。
  for (const [paneId, assembly] of paneAssemblies) {
    const emptyEl = assembly.emptyEl;
    if (emptyEl === null) continue;
    const next = createWorkspaceTips(`workspace-pane-${paneId}`);
    next.classList.add("pane-empty-workspace");
    next.hidden = emptyEl.hidden;
    const hadFocus = emptyEl === document.activeElement;
    emptyEl.replaceWith(next);
    assembly.emptyEl = next;
    if (hadFocus) next.focus();
  }
});

/** 后端退出守卫（Cmd+Q / 关窗拦截）的 dirty 镜像：判据是「**任一**标签有未保存修改」。
 *  旧实现只有一个文档，取单个 dirty 即可；多标签下必须取并集，否则后台标签里的修改在
 *  退出时会被静默放行。无 Tauri 后端（纯浏览器预览）时同步失败无害，静默忽略。 */
function syncBackendDirty(): void {
  const any = editor.sessions().some((session) => session.dirty);
  if (any === pushedDirty) return;
  pushedDirty = any;
  documentSetDirty(any).catch(() => {});
}

editor.onDirty((dirty) => {
  // 内核在前台会话内容变化、或任何会话被标记为与磁盘同步时回调（见 editor.ts 的
  // updateDirty / setSessionDirty）。两种情形都要重画全部 pane 的标签栏：dirty 点是
  // 逐标签的（M316：后台 pane 的标签条同样要跟）。未保存的可见表达只有标签的 dirty 点
  //（change slim-modeline-path-jan01 删掉了 modeline 的「（未保存）」后缀）。
  renderAllTabStrips();
  // 保存成功（dirty→false）后所有 dirty 表现层必须一致清除：标签 dirty 点、
  // 后端退出守卫镜像，以及 dirty 期间弹出的守卫提示。sticky 提示按设计不自动
  // 消隐，不主动撤下会让「未保存」在保存成功后残留在右下角（桌面验收缺陷）。
  if (!dirty) save.clearGuardToasts();
  syncBackendDirty();
});

// modeline 的行数随文档变化（每次键入都可能改行数）。走内核已有的 onDocChanged，
// 不新开一条监听通道——行数是 rope 上的缓存字段，读一次 + 条件写 DOM 的代价不构成新的
// 键入路径负担。（M254 之前这条监听的注释还举了「预览标签首次输入即固定」这个同类消费者；
// 预览机制退场后它只剩行数这一个消费者，通道本身不动。）
editor.onDocChanged(() => syncModelineMeta());

// M254：这里原先还有一条「预览标签首次输入即固定」的 onDocChanged（编辑动作落在预览标签上
// 就把它提升为固定标签，并沿会话侧通知口防抖落盘）。预览机制随 change preview-tab-removal
// 退场后，标签只有一种形态，没有可提升的状态——整块删除，不留空壳监听。

// DirtyState 防滞留（M107）：后端的 dirty 镜像在 webview 重载（开发者刷新 /
// 崩溃重载）后可能滞留 stale true，退出守卫将永久拦截。前端是唯一事实源，
// 初始化后主动推送一次当前值复位镜像（启动时必为 false）；重载后用户再次
// 编辑仍走 onDirty 正常同步。无 Tauri 后端时失败无害，静默忽略。
syncBackendDirty();

// 退出/关窗被 dirty 守卫拦截时必须可见（M101）：后端 prevent_exit/prevent_close
// 本身无任何界面表现。change add-quit-save-all-dialog-nov27 起由**居中模态**承担（旧右下角
// sticky toast 在用户视线外）：说明 + 「保存全部并退出」/「取消」，重复事件不叠弹。
onQuitBlocked(() => quitDialog.open()).catch(() => {});
let tree!: ReturnType<typeof createFileTree>;

// ---------------------------------------------------------------------------
// vault 切换 / 新增 / 重新定位（M163 的 4.1–4.3、4.7、4.8；能力面在 src/vault-switcher.ts）
//
// 三条通道各自的第一步都是同一道 dirty 前置门（guardVaultSwitch）：判据原样来自
// save-controller 的 vaultSwitchBlock（M149：任一**有路径**的标签 dirty），提示与三条出口
// 摆在拦下它的地方。装载本身只有一处实现（applyVault），本文件不出现第二条装载通道。
// ---------------------------------------------------------------------------

// 只有确认时看到的那些未保存版本，才允许被这一次切换放弃。
// 同路径换标签或装载、继续编辑、在另一窗格新建修改都会使确认失效。
function captureSwitchSource() {
  const generation = activeVaultGeneration();
  const dirty = () => editor.sessions().filter((s) => s.path !== undefined && s.dirty);
  const originals = dirty().map((session) => ({ session, path: session.path!, doc: session.state.doc }));
  return (discard = false): string[] => {
    const live = dirty();
    const authorized = discard
      ? live.length === originals.length && originals.every(({ session, path, doc }) =>
          live.includes(session) && session.path === path && session.state.doc === doc)
      : live.length === 0;
    const composing = docPanes().some((pane) => pane.handle.kind === "doc" && pane.handle.editor.view.composing);
    if (!authorized || composing || generation !== activeVaultGeneration()) {
      throw new SwitchInvalidated();
    }
    return discard ? originals.map(({ path }) => path) : [];
  };
}

type SwitchCheck = () => string[];
type SwitchAction = (check: SwitchCheck) => void | Promise<void>;
class SwitchInvalidated extends Error {
  constructor() {
    super(t("D1550"));
  }
}
let committingVault = false;
let vaultUncertain = false;

function guardVaultSwitch(proceed: SwitchAction): boolean {
  if (committingVault || vaultUncertain) return false;
  const generation = activeVaultGeneration();
  const source = captureSwitchSource();
  return switchGate.request(async (discard) => {
    const check = () => source(discard);
    try {
      check();
      await proceed(check);
    } catch (error) {
      if (error instanceof SwitchInvalidated && save.vaultSwitchBlock()) {
        // 重新取得当下的修改集合，不能把前一次确认直接复用。
        setTimeout(() => {
          if (generation === activeVaultGeneration() && save.vaultSwitchBlock()) guardVaultSwitch(proceed);
        }, 0);
      }
      throw error;
    }
  });
}

/** 只在最终提交段阻止编辑。准备阶段可以继续输入，提交前需重新核对。 */
async function commitOpenedVault(candidate: VaultInfo, check: SwitchCheck): Promise<void> {
  const ticket = candidate.ticket;
  if (!ticket) throw new SwitchInvalidated();
  if (committingVault || vaultUncertain) {
    await vaultCancelOpen(ticket);
    throw new SwitchInvalidated();
  }
  const root = shell.editor;
  const wasInert = root.inert;
  let accepted = false;
  let prepared = false;
  committingVault = true;
  try {
    check();
    if (candidate.generation !== activeVaultGeneration() || saveAll.isRunning()) throw new SwitchInvalidated();
    prepared = await save.prepareVaultSwitch();
    if (!prepared) throw new SwitchInvalidated();
    check();
    root.inert = true;
    const paths = check();
    let result;
    try {
      result = await vaultCommitOpen(ticket, paths);
    } catch (error) {
      // 提交回包丢失：以实际装载为准，不重放可能已完成的清理。
      const status = await vaultCurrent().catch(() => null);
      if (status && (status.vault?.generation ?? 0) === candidate.generation) throw error;
      if (!status?.vault || status.vault.root !== candidate.root) {
        vaultUncertain = true;
        throw new Error(t("D1552"));
      }
      result = { info: status.vault, cleanup_failed: paths.length > 0 };
    }
    accepted = true;
    const { info, cleanup_failed } = result;
    try {
      await applyVault(info.root, info.entries, info.vault_id, false, info.generation);
    } catch (cause) {
      // 不能把装配异常当作旧库仍然可编辑。禁止盲目回切或重做源库清理。
      vaultUncertain = true;
      throw new Error(t("D1552"), { cause });
    }
    if (cleanup_failed) errorToast(t("D1551"));
  } finally {
    if (!accepted) {
      await vaultCancelOpen(ticket).catch(() => {});
      if (prepared && !vaultUncertain) save.abortVaultSwitch();
    }
    committingVault = false;
    if (!vaultUncertain) root.inert = wasInert;
  }
}

async function switchToVault(path: string, check: SwitchCheck = captureSwitchSource()): Promise<void> {
  await loadUserVault(async () => {
    const openedAt = performance.now();
    const info = await vaultOpenPath(path, false);
    phaseMs(openedAt, "vault_load_open");
    await commitOpenedVault(info, check);
  });
}

/** vault 外只读标签右键菜单的「切换到它所属的 vault 并定位」。
 *
 *  解析只认**已注册** vault（`vaultForPath` 的最长根匹配），且路径 MUST 取后端
 *  `fs_read_external` 返回的 canonical 真实路径：注册表存 canonicalize 后的根，用户输入的
 *  `/tmp/...` 与 `/private/tmp/...` 是同一个文件。会话缺这条 canonical 映射时 **fail
 *  closed**——MUST NOT 退回 `session.path` 用原样输入猜归属（spec「MUST NOT 用用户输入的
 *  原样路径」），原样输入可能命中另一条注册根，切到错误的 vault；此时与真正无归属同一档，
 *  只给一条人话提示。没有归属时 MUST NOT 新增注册项、MUST NOT 切走。已有归属时复用
 *  `switchToVault` 与 `guardVaultSwitch`——dirty 拦截、保存失败不继续、一次只处理一个切换
 *  这三条语义因此只有既有那一份实现。定位排在整个切换 **成功之后**：失败 / 用户取消时
 *  当前上下文原样保留，目标路径也不动树。 */
async function switchToVaultAndReveal(session: EditorSession): Promise<void> {
  if (session.external !== true || session.path === undefined) return;
  const path = externalCanonicalPaths.get(session);
  if (path === undefined) {
    toast(t("D1117"));
    return;
  }
  let vaults: VaultListEntry[];
  try {
    vaults = await vaultList();
  } catch (e) {
    errorToast(errorText(e));
    return;
  }
  const plan = vaultRevealPlan(path, vaults, loadedRoot);
  if (plan.kind === "unregistered") {
    toast(t("D1117"));
    return;
  }
  if (plan.kind === "reveal") {
    // 同 vault：外部只读标签仍在，用户没有丢失正在看的内容——只定位（spec 原条款）。
    tree.revealPath(plan.relativePath);
    return;
  }
  guardVaultSwitch(async (check) => {
    await switchToVault(plan.vault.path, check);
    tree.revealPath(plan.relativePath);
    // 跨 vault 切换会复位标签集合，外部只读标签随之消失；只定位不打开会让用户正在看的文件从
    // content pane 里消失（change open-file-on-vault-reveal-dec14）。先等会话恢复收尾（其末尾的
    // activate 会重设前台），再经 "new" 意图打开：已在会话里的同一文件激活既有标签。
    const restore = vaultRestoreDone;
    const switchedRoot = loadedRoot;
    await restore;
    // 等待期间若又换了 vault，相对路径已不属于当前 vault：放弃打开（r2 P3-2）。
    if (loadedRoot !== switchedRoot) return;
    try {
      await openFromNavigation(plan.relativePath, openKind(plan.relativePath), "new");
    } catch (e) {
      // 切换已成功：打开失败单独提示，不冒泡成「切换失败」。
      errorToast(errorText(e));
    }
  });
}

// 仅验收实例的首个 vault 打开桥（change add-first-run-onboarding-nov25）：vite.config.ts 的
// `apply:"serve"` 插件只在 LUMIR_ACCEPTANCE_PORT + LUMIR_ACCEPTANCE_VAULT_OPEN=1 时注入
// inline flag 与驱动脚本；main 只有同时满足 `import.meta.env.DEV` 与 flag 时才装桥。桥内部
// 就是 switchToVault（loadUserVault → vaultOpenPath → applyVault），不重启 / 不 reload，
// 因此保留本次启动的 firstRunPending；普通 dev 与 production 都不安装。
const acceptanceVaultOpenEnabled =
  import.meta.env.DEV &&
  (globalThis as { __LUMIR_ACCEPTANCE_VAULT_OPEN__?: boolean }).__LUMIR_ACCEPTANCE_VAULT_OPEN__ === true;
if (acceptanceVaultOpenEnabled) {
  window.__lumirAcceptanceVaultOpen = (path: string) => switchToVault(path);
}

/** 新增 vault（浮层底部的唯一新增入口）：先过 dirty 前置门，再走既有目录选择器链路。
 *  取消选择器不改变任何上下文；命中 remap 门时沿用既有两出口浮条，不因列表而绕过。 */
function requestAddVault(): void {
  guardVaultSwitch(pickVault);
}

/** 失效行「重新定位…」（spec「失效 vault 的处置」）：把该稳定 id 绑到用户新选的目录
 *  （vault_remap），成功后打开它（等价于一次切换）。
 *
 *  选择器只产生候选，拒绝路径时取消票据，不提前切换后端或覆盖最近打开的记录。 */
async function requestRelocate(
  row: VaultListEntry,
  siblings: readonly VaultListEntry[],
  check: SwitchCheck,
): Promise<void> {
  // 重定位前捕获旧的实际后端打开根（design §9.1）：成功后按它丢弃记录、**不迁移**到新路径
  // （用户刚显式改了身份）。取不到就不 drop。
  const previousRoot = actualRootOf(row);
  let picked: VaultInfo | null;
  try {
    picked = await vaultOpen(false);
  } catch (e) {
    errorToast(errorMessage(e));
    return;
  }
  if (picked === null) return; // 取消：上下文不变
  const occupied = siblings.find(
    (item) => item.id !== row.id && samePath(item.path, picked.root),
  );
  if (picked.remap_candidates.length === 0 || occupied !== undefined) {
    if (picked.ticket) await vaultCancelOpen(picked.ticket);
    toast(
      occupied !== undefined
        ? t("D105", { name: occupied.name })
        : t("D106", { name: row.name }),
    );
    return;
  }
  check();
  try {
    await vaultRemap(row.id, picked.root);
  } catch (e) {
    errorToast(errorMessage(e));
    return;
  }
  if (previousRoot !== null) vaultActivity.drop(previousRoot);
  await switchToVault(picked.root, check);
}

// 目录选择器入口（空态按钮与浮层底部的「新增 vault…」共用）。命中重映射候选时
//（spec：未注册路径 + 失效注册需显式确认）open_vault 按契约返回空 entries，
// 此时不得装载——否则用户看到 vault 名已换、树全空的死态（桌面验收缺陷）；
// 改为 sticky 提示给出两个出口（两个动作在**动作时点**过 dirty 门，见 remapPrompt）。
async function pickVault(check: SwitchCheck): Promise<void> {
  let info: VaultInfo | null;
  try {
    info = await vaultOpen(false);
  } catch (e) {
    if (vaultLoaded) errorToast(errorMessage(e));
    else tree.showEmpty(errorMessage(e));
    return;
  }
  if (info === null) return;
  if (info.remap_candidates.length > 0) {
    remapPrompt.present(info);
    return;
  }
  await loadUserVault(() => commitOpenedVault(info, check));
}

tree = createFileTree(shell.treeMount, {
  // 打开文件的落点：手势 → 意图的判定在树的 `treeOpenIntent` 一处（change
  // improve-file-open-harness-affordance-nov26）——普通点击 = 当前标签就地打开、
  // ⌘-点击 = 新开标签并保留当前标签；这里只按意图路由，不再自己读鼠标事件。
  //
  // 唯一的例外是**当前标签有未保存修改**：普通点击退回「新开一个」——就地替换会把那份修改
  // 连同标签一起丢掉，而「打开另一个文件不丢修改、也不弹拦截」是 M149 起的既有口径（save-guard
  // 场景判的就是它）。判定放在装配层（它持有 editor），树仍只报手势。
  onOpenFile: (path, kind, intent) => void openFromNavigation(path, kind, intent),
  // 空态按钮（未装载 vault 时唯一入口）与浮层底部的「新增 vault…」同一条链路。
  onOpenVault: () => requestAddVault(),
  // 树头部的常驻入口（形态 A）：展开 / 收起列表浮层。
  onOpenVaultSwitcher: () => switcher.toggle(),
  // 条目右键（M244）：菜单浮层与动作都在上面那两个装配块里；树只报「哪一行、什么条目、
  // 锚点是谁、指针在哪」。右键不改上下文（树不发 onOpenFile，装配层也不碰 currentPath）。
  onContextMenu: (target, at) => treeMenu.open(target, at),
  // 内联编辑提交（重命名 / 新建共用）。
  onInlineEditSubmit: (request) => void submitInlineEdit(request),
  // 拖拽移动提交（M530）：动作在 moveTreeEntry；树只报 from → to（目标路径由树侧
  // moveTargetPath 一处拼接），成功的树收敛交给 watcher 回响。
  onMoveEntry: (from, to) => void moveTreeEntry(from, to),
  // 惰性目录展开取数（design §4.3）：一次一层。失败**必须**透出去（提示 + reject），
  // 树据此不把它标记成「已取回」——吞成空数组会把一次失败渲染成「空目录」。
  onExpandLazyDir: async (path, origin) => {
    try {
      const entries = await fsScanDir(path);
      lazyDirFailureToasted.delete(path);
      return entries;
    } catch (e) {
      // 定位 / 自动跟随发起的取数，失败提示对同一路径只弹一次（评审 r1 P3-5）：失败不入已取回集合，
      // 切回该标签的跟随会重试，每次都弹会刷屏。用户手点展开（origin 为 manual）照常每次提示——
      // 那是一次明确的用户动作（评审 r2 N-4）。成功一次即复位；换 vault 时整表清空（见 applyVault）。
      if (origin !== "locate") {
        errorToast(errorMessage(e));
      } else if (!lazyDirFailureToasted.has(path)) {
        lazyDirFailureToasted.add(path);
        errorToast(errorMessage(e));
      }
      throw e;
    }
  },
});
// 树已就绪：面板的目录判定从这一行起可回答（见 `treeReady` 的注释）。
treeReady = true;

/** 定位 / 自动跟随发起的取数里，已经弹过失败提示的惰性目录（vault 相对路径）：同一路径只弹一次，
 *  换 vault 时清空。手点展开不查这张表。 */
const lazyDirFailureToasted = new Set<string>();

/** 装载 vault 的最后防线版（空态打开 / 启动恢复）：dirty 时拦下并就地给出三条出口，出口
 *  执行时经同一个 proceed 继续装载——守卫不清除 dirty，那三条出口必须能把它带过去（否则
 *  用户选了「放弃修改并切换」还会再被拦一次，等于把他的决定无声作废）。 */
function loadVault(info: VaultInfo): void {
  guardVaultSwitch(() => applyVault(info.root, info.entries, info.vault_id, true, info.generation));
}

/** 装载的唯一实现（切换 / 新增 / 重新定位 / 空态打开 / 启动恢复共用）：先换附件索引再装
 *  文件树，换 vault 前全量复位旧上下文（reviewer-switcher high finding）——否则旧文件的
 *  currentPath 会被当作新 vault 的 resolve/create from 基准，wikilink 一键创建会把文件误建
 *  到新 vault 的同名相对路径下。 */
async function applyVault(
  root: string,
  entries: FsEntry[],
  vaultId: string,
  restored: boolean,
  generation: number,
): Promise<void> {
  // 首启资格在**入口**领取，早于任何 await：后续 applyVault（快速切到第二个 vault）只能
  // 看到 `firstRunClaim.claimed === true`，不会覆盖首个 claim；第一个 applyVault 的恢复
  // 收尾无论有无标签都清 claim。这样第二个空 vault 即使先完成空态恢复也拿不到 tips /
  // 默认 harness。
  if (firstRunPending) firstRunClaim.claim(vaultId);
  // 切换前 flush 当前 vault 的会话（MUST NOT 只依赖防抖：切走之后再没有「当前 vault」这个
  // 上下文，写不成了）。启动路径上还没有当前 vault，flushSession 直接返回。阅读位置同一批
  // flush（M194）：键还是旧 vault 的 id，来得及写走。
  await switcher.flush();
  await readingPositions.flush();
  // 装载后读一次该 vault 的阅读位置并建内存镜像（M194，task 3.2）：这是「读一次、此后每次打开
  // 文档只查表」的那一次读。**位置放在树可用之前**：树一出现用户就可能点开文件，而装载路径上
  // 的恢复要查这份镜像（放在后面会留一个「镜像还没到」的窗口，视觉场景实测到过——初值在盘上
  // 的第一份文档点开时恢复不发生）。清理也搭在下面这一次既有的枚举上，零新增 IO。
  await readingPositions.onVaultLoaded(vaultId, entries);
  vaultLoaded = true;
  loadedRoot = root;
  loadedVaultId = vaultId;
  // 实际后端打开根（= `VaultInfo.root`）：显式删除 / 重定位的 `drop` 只认这个键。
  actualVaultRoots.set(vaultId, root);
  const name = baseName(root);
  vaultName = name;
  // `lumir:vault-ready` = **前端装载完成**（面向就绪管线/测试，全仓无消费者），与后端
  // `vault:restore_finished`（面向启动状态机：后端恢复任务结束，前端据此再拉一次状态）
  // 分工不同——两个名字太像，这里是唯一的区分点，改名/改语义前先读 design §6.2。
  emitReadiness("vault-ready", { root, vaultId, restored });
  save.noteVaultReset();
  // HP1：「本 vault 是否已有存储比例」的判定随 vault 切换复位——默认宽度比（harness:
  // 文档 = 1:1）只在无存储值时生效，恢复路径（applyStoredLayout）按存储值置回。
  storedRatioApplied = false;
  // 附件索引只由**主动枚举**的条目建出（design §4.6）：惰性条目在树里可见、可打开，但
  // 不进索引——索引的输入必须是磁盘 + 规则的纯函数，不能取决于用户点开过哪些目录
  //（`![[img.png]]` 指向惰性目录里的图片解析为找不到是已知边界）。
  vaultFilePaths = entries.filter((e) => e.kind === "file" && !e.lazy).map((e) => e.path);
  vaultFileIndexVersion += 1;
  harnessPanel.setPathLinkIndex(linkableVaultPaths(vaultFilePaths));
  // 链接索引已在后端随 vault 打开建立；换世代使旧 vault 的在途 resolve
  // 回调全部作废，解析缓存与单链接降级集合整批失效（两件事在 link-follow 里成对）。
  linkFollow.resetForVault();
  // 全部标签作废：内核只留一个空工作区占位会话（内部 currentFilePath 一并置空）。
  // M316：reset / resolver 都经复合句柄广播——双 pane 时两个实例一起复位。
  editor.reset();
  applyWikilinkResolver(linkFollow.resolver);
  // vault 名的展示位只有一处：侧栏头的切换器入口（tree.setVault 内部按同一个 baseName
  // 渲染），本文件不再往另一个元素上写一份副本。
  // 这一步是同步的整树重建，也是装载路径上**唯一**的主线程重活（大 vault 上可能数百 ms）：
  // 单独量一条读数，好与 Rust 侧的打开、会话恢复分开看（M252 的阶段定位）。
  const treeAt = performance.now();
  lazyDirFailureToasted.clear();
  tree.setVault(root, entries);
  adoptVaultGeneration(generation);
  phaseMs(treeAt, "vault_load_tree");
  // 启动态的第一个撤下信号（change app-splash-screen，design §2.2「终点 1」）：树已可交互，
  // 启动面没有理由继续在场。挂在既有收口上、不新造状态机；`dismiss` 幂等——用户此后每次换
  // vault 都会再走到这里，已撤下即空动作。（`startup` 在文件后段的启动恢复块里声明：模块
  // 求值先于任何装载调用，首次 `applyVault` 一定发生在那之后。）
  startup?.notifyTreeReady();
  // 表现层一次对齐：modeline 右段读数清空、标签栏隐藏（空态）、树高亮清空、
  // 大纲指示段收起、后端 dirty 镜像复位。放在 setVault 之后：setVault 重绘整棵树，
  // 之后再由它把树高亮刷成「无当前文件」的状态（无高亮行）。
  syncActiveDocument();
  showEditor(); // 旧 vault 的「暂不支持预览」覆盖层一并撤下
  // harness 面板换会话作用域（M312）：面板的会话状态在后端按 vault 分桶，而面板自己只在挂载时
  // 拉过一次快照——切 vault 后必须让它重拉（并丢掉旧 vault 的渲染面），否则面板上留着上一个
  // vault 的对话。放在这里而不是 applyVault 开头：编辑器与表现层都已对齐到新 vault，面板重拉
  // 时取的上下文 chip 因此是新 vault 的文档（不是旧 vault 残留的那个）。
  harnessPanel.vaultChanged(root, vaultId);
  // 残留崩溃备份的恢复入口（M127）：装载完成后才有 vault 上下文可定位备份。
  void save.checkRecovery();
  // 装载后恢复该 vault 的标签列表（M163；M283 起先按存储顺序建壳、内容只装激活项）：异步，
  // 不阻塞树与首帧；恢复途中若又换了一次 vault，本次恢复整体作废（vault-switcher 的世代号）。
  // 上面的位置镜像已经就绪，激活项的内容装载会走它自己那份阅读位置的恢复（其余标签在首次
  // 成为前台时各走一次）。
  //
  // 这个 Promise 也是「装载指示什么时候该消失」的唯一信号（M252）：它在「壳建齐 + 激活项内容
  // 装载完」那一刻 resolve（M283 起恢复段的等待与标签数脱钩，见 design §3.3），那一刻整窗
  // 上下文才真的就绪。启动恢复路径没有开指示，`end()` 在那里是 no-op（引用计数）。
  const restoreAt = performance.now();
  // 恢复 Promise 另存一份（change open-file-on-vault-reveal-dec14）：「切换并定位」要等恢复收尾的
  // activate 跑完再打开目标文件，否则新开的标签会被恢复的激活项顶回后台。
  vaultRestoreDone = switcher.onVaultLoaded(vaultId, entries).catch(() => undefined);
  settleStartupVault();
  void vaultRestoreDone.finally(() => {
    phaseMs(restoreAt, "vault_load_restore", true);
    vaultLoading.end();
    // 首个 applyVault 的恢复收尾：无论是否恢复出标签都消费资格，后续 vault 不得继承。
    firstRunClaim.clear(vaultId);
  });
}

// watch 增量事件流 → 附件索引与文件树同步打补丁（都不全量重扫）。
// 无 Tauri 后端的环境（如纯浏览器预览）下 listen 会 reject，静默忽略。
// 整段处理是「后台回调」（不在键入路径上），超 16ms 预算时采样记一条 slow_callback
// ——「文件一多就卡」这类毛刺正是 dogfood 要定位的东西。
onFsEntryChanged((changes) => {
  sampleCallback("fs_entry_changed", () => {
    // vault 文件索引的口径（「哪些事件能改索引」）是 `patchAttachmentPaths` 的纯函数那一份（经 `patchFileIndex`
    // 逐条应用）：惰性条目不进索引、deleted 无条件移除、其余文件条目照旧。装配层只把结果写回；面板的
    // 可点路径集随后同一批下发（同一份数组、同一个同步点，不另建集合语义）。版本号只在集合真的变了时推进
    //（内容修改不算，评审 r2 P3-2）。
    const patched = patchFileIndex(vaultFilePaths, changes);
    vaultFilePaths = patched.paths;
    if (patched.changed) vaultFileIndexVersion += 1;
    harnessPanel.setPathLinkIndex(linkableVaultPaths(vaultFilePaths));
    // 已打开文件被外部变更（Lumir ↔ Obsidian 来回编辑的高频路径，M124）：附件索引与
    // 文件树照常吃增量，文档内容另行处置（save 控制器内分流）。M149：判据是**全部**
    // 打开中的文档而不是前台那一个——多标签下后台标签被外部改写同样要处置（旧实现只查
    // displayedPath，后台标签的变更会静默漏报）。
    //
    // M244（design §3.2）：app 内改名的一次性归因抑制。菜单发起的重命名会让 watcher 回来
    // 「deleted:old + created:new」，不抑制就会把用户自己改的名报成外部变更（remap 之后
    // session.path 已是 new，真正命中 dirty 会话的是 `created:new` → 「检测到外部修改」）。
    // 抑制只作用在**会话链路**上：上面的附件索引与下面的树 / 链接索引照常收敛。
    //
    // 两套登记共用这一处消费：`renameEcho` = 菜单改名 / 拖拽移动；`semanticEcho` = 图片语义
    // 命名的写盘批次（登记来自后端 `attachment:naming` 事件，见上方同名段）。
    const renamed = renameEcho.consume(changes.map((c) => c.path));
    for (const path of semanticEcho.consume(changes.map((c) => c.path))) {
      renamed.add(path);
    }
    for (const session of editor.sessions()) {
      const path = session.path;
      if (path === undefined) continue;
      const hit = changes.find((c) => c.path === path);
      if (hit && !renamed.has(hit.path)) save.handleExternalChange(path, hit.kind);
    }
    renameEcho.settle();
    semanticEcho.settle();
    // 链接索引已由后端随事件流增量更新；前端清缓存重建装饰
    linkFollow.invalidate();
    editor.refreshPreview();
    tree.applyChanges(changes);
  });
}).catch(() => {});

// 启动恢复（M159，change startup-restore-off-main-thread）：后端把 last_vault 的自动恢复
// 移出了 setup 主线程，前端因此要能表达三态——**恢复中** / 已打开 / 未打开（+ 可选提示）。
//
// 顺序是契约的一部分：**先订阅完成信号、再拉一次权威状态**。反过来的话，恢复在两者之间
// 完成会既没有监听者、拉取又早于完成，界面永久停在恢复中态（design §4.1）。
// 事件只是唤醒信号（无载荷）；权威状态始终是 vault_current 的返回值——webview 挂载晚于
// 恢复完成时事件根本收不到，终态照样正确。

// 启动态（change app-splash-screen）：启动层已在首个内容帧画出启动面（src/boot.ts），本模块
// 负责把它接到既有收口上——「打开 vault」入口、两个撤下信号、安全阀撤下后的既有恢复中态。
// 句柄经 src/startup-surface.ts 的单例交接：主模块是动态装载的，拿不到启动层的局部变量。
const startup = startupSurface();
firstRunPending = startup?.firstRun === true;

// 首启模式在场期间工作区尚未进入：inert 根取 #app（与设置面板同一个 inertRoot），
// 并打开命令总闸门（inert 挡不住 window 键位与原生菜单）。撤下时在 onDismiss 里统一清。
if (firstRunPending && startup?.visible === true) {
  firstRunCommandsBlocked = true;
  firstRunIsolationActive = true;
  app.inert = true;
  app.setAttribute("aria-hidden", "true");
}

// 恢复中提示（文案-Copy.md D95）：启动态的阶段行（恢复进行中）与安全阀撤下后的既有恢复中态
// 共用这一句——同一等待只有一个文案真源，不新增文案条目。
const RESTORING_NOTICE = (): string => t("D95");

/** 拉一次权威 vault 状态：已打开就装载，否则按终态（恢复中 / 恢复失败 / 无 vault）显示空态。
 *
 *  两条「不降级」门（都是让位规则的前端侧，design §4.2）：① 同一个 vault 的响应只装载一次
 *  ——启动时完成信号与首次拉取可能同时到达，重复装载会白走一遍编辑器整批复位与崩溃备份入口；
 *  ② 尚未到终态的空态只在**没装载过**时呈现——装载之后再到达的「恢复中 / 无 vault」响应是
 *  更早那次拉取的迟到响应，不能把已装载的树降级成空态。 */
let lastVaultStatus: VaultStatus | null = null;

// 「打开 vault」入口（spec「启动态的上屏与撤下」）：与树空态按钮同一条链路——`requestAddVault`
// 先过 dirty 前置门再走既有目录选择器（`pickVault` → `loadUserVault` → `applyVault`），不新开
// 第二条打开链路。启动态期间打开成功的 vault 优先于进行中的恢复（既有让位规则逐字不变）。
startup?.setOpenHandler(() => requestAddVault());

// 安全阀撤下（design §6 的「安全阀超时」行）：撤下启动态并露出既有恢复中态（D95 + 打开入口），
// 用户可继续等或另选 vault。降级撤下不补这一层——那时既有启动路径由启动层 / 浏览器照常接管。
startup?.onDismiss((reason) => {
  firstRunCommandsBlocked = false;
  // 只有首启路径建立过 #app 隔离时才清；非首启恢复中设置面板的 inert 归设置 owner，
  // 启动面撤下 MUST NOT 替它解除（否则面板还开着、背景却已可交互）。
  if (firstRunIsolationActive) {
    firstRunIsolationActive = false;
    app.inert = false;
    app.removeAttribute("aria-hidden");
  }
  if (reason !== "timeout" || firstRunPending) return;
  if (lastVaultStatus === null || lastVaultStatus.restore_pending) tree.showEmpty(RESTORING_NOTICE());
});

function refreshVaultStatus(): Promise<void> {
  return vaultCurrent()
    .then((status) => {
      lastVaultStatus = status;
      if (status.vault) {
        if (status.vault.generation <= activeVaultGeneration() || committingVault) return;
        loadVault(status.vault);
      } else if (!vaultLoaded) {
        if (status.restore_pending) {
          // 恢复进行中：呈现面归启动态（change app-splash-screen 对 vault-workspace 的
          // MODIFIED），阶段行复用 D95——不再建未打开空态（同一等待不两处呈现）。
          startup?.setPhase(RESTORING_NOTICE());
        } else {
          // 未打开终态：非首启的第二个撤下信号，随后露出既有空态与提示。首启模式不撤下，
          // 也不铺树空态——启动面就是首启屏，直到用户添加首个 vault。
          startup?.notifyNoVault();
          settleStartupVault();
          if (!firstRunPending) tree.showEmpty(status.notice);
        }
      }
    })
    .catch((e) => {
      if (!vaultLoaded) {
        // 「读不到」不是「未打开终态」（REVIEW.md『读不到当成空』条）：首启模式先降级让路，
        // 再铺既有错误空态——错误必须可见，不能被启动面盖住。非首启同样只铺错误空态，
        // 不给启动态发 no_vault 信号（读失败由安全阀兜底）。
        if (firstRunPending) startup?.degrade();
        settleStartupVault();
        tree.showEmpty(errorMessage(e));
      }
    });
}

/** 恢复完成信号的处理（订阅见下）：让位规则——只有尚未成功装载任何 vault 时才应用它。
 *  `vaultLoaded` 只在 `loadVault` 里置 true，因此 picker 取消 / 打开异常 / remap 候选短路
 *  这三条失效路径都不会挡掉恢复结果，与后端「失败不产生世代跃迁」对称（design §4.2）。 */
function applyRestoreFinished(): void {
  if (!vaultLoaded) void refreshVaultStatus();
}

onVaultRestoreFinished(applyRestoreFinished).catch(() => {}); // 无 Tauri 后端（纯浏览器预览）时静默忽略
void refreshVaultStatus();

// 标题栏产品标识块（M236，change product-version-display）：启动时经 Tauri 内置 app 模块
// 读一次 productName / version（真源 = tauri.conf.json，前端 MUST NOT 硬编码第二份——
// REVIEW.md 「同一语义两处真源」条），写 DOM 的事全在 src/modeline.ts（含窄窗退让）。运行期不刷新
//（版本号构建期固化，没有可监听的变化源）。
// 失败降级（ACL 漏配 / 非 Tauri 环境如 chromium 视觉桩未路由时）：标识块整体 hidden +
// 一条 app_meta_unavailable 诊断日志——宁可不显示，MUST NOT 渲染假版本号。
const titlebarIdentity = createTitlebarIdentity({
  block: shell.titlebarIdentity.block,
  name: shell.titlebarIdentity.name,
  sep: shell.titlebarIdentity.sep,
  version: shell.titlebarIdentity.version,
  modelineVersion: shell.modelineVersion,
});
Promise.all([getName(), getVersion()])
  .then(([name, version]) => titlebarIdentity.show({ name, version }))
  .catch((e: unknown) => {
    titlebarIdentity.fail();
    logEvent("app_meta_unavailable", { message: errorMessage(e) });
  });

// 配置装配的读数来自启动层：`config_get` 由 src/boot.ts 在首帧之前发起一次，快照经
// `config-handoff` 交到这里（同一份配置 MUST NOT 两处各读一次，change app-splash-screen
// design §3.4）。消费到 null = 那次读取失败：整块按既有口径跳过（启动层已按默认主题出图，
// 与改造前 `.catch(() => {})` 的失败面一致）。
//
// editor.mode：只对没有文件上下文的文档（空态 / 新建）生效的默认模式；打开文件时
// 一律按扩展名裁决（M130 方向 A：非 md 只读 code），该配置对文件打开不再有影响。
// keys：单键重绑 / 解绑（M132），覆盖到位后重挂分发器（见 applyKeyConfig）。
consumeConfigSnapshot().then((snapshot) => {
  if (snapshot === null) return;
  currentDefaultMode = snapshot.config.editor.mode;
  editor.setMode(snapshot.config.editor.mode);
  // 图片语义命名开关（change add-semantic-image-naming，design §1）：装载时读一次，粘贴时
  // 取快照（`semanticNamingEnabled` 是那唯一一份读数，见其声明处）。键缺席 = 出厂 true。
  semanticNamingEnabled = snapshot.config.harness.attachment_naming?.enabled ?? true;
  // 折行口径（M180，change line-wrap-options；M247 起三项）：配置给的是**启动时的起点**——
  // 应用运行期的翻转由两条 `view.toggle-*` 命令承担，运行期 MUST NOT 回写这里（config.json 的
  // mtime 与内容在翻转前后逐字节不变）。放在 setMode 之后：mode 决定代码块内容级 class 有没有
  // 作用对象，两者一起重配（editor.setWrap 走的就是那条 modeAndWrapEffects 路径）。
  // 三项按模式分工：`line_wrap` / `code_block_wrap` 管 md 模式，`code_mode_line_wrap` 管 code
  // 模式——出厂即「md 折 / code 不折」的分叉（两键各自的默认值都来自 Rust 侧 `EditorConfig`）。
  editor.setWrap({
    lineWrap: snapshot.config.editor.line_wrap,
    codeBlockWrap: snapshot.config.editor.code_block_wrap,
    codeModeLineWrap: snapshot.config.editor.code_mode_line_wrap,
  });
  // Enter 自动缩进（change enter-auto-indent）：与上面三项同属「配置到位后施加一次」的启动
  // 装配落点区，**不新增第二条装载路径**（编辑器的唯一入口是 setAutoIndent）。键缺席时 Rust 侧
  // 取到的就是出厂 `true`（键不跟随任何别的键）；`false` 只回退本 change 新增的两处
  //（code 模式 / md 围栏与缩进代码块内），md 的列表 / 引用续行是上游行为、不受本键影响
  //（裁决 D5a 的显式不对称，spec 的「关闭自动缩进」scenario 有对应断言）。
  editor.setAutoIndent(snapshot.config.editor.auto_indent);
  currentAutoIndent = snapshot.config.editor.auto_indent;
  // 排版口径（M195，change typography-and-zoom）：配置给的是**启动时的基准**——字号在运行期
  // 由三条 `view.text-scale-*` 命令步进，运行期 MUST NOT 回写这里（config.json 的内容与 mtime
  // 在步进前后逐字节不变）。字体族只在启动读一次（本 change 不做热重载，改字体需重启）。
  // warning 走与 [keys] 覆盖同一条出口（console + 诊断日志）——本模块不新造一个出口。
  // currentTypography 是 M316 新 pane 能力同步的真源（baseFontSize 的锚，见 createPaneHandle）。
  currentTypography = {
    fontFamily: snapshot.config.editor.font_family,
    monoFontFamily: snapshot.config.editor.mono_font_family,
    fontSize: snapshot.config.editor.font_size,
  };
  for (const warning of editor.applyTypography(currentTypography)) {
    console.warn(`lumir: ${warning}`);
    logEvent("config_warning", { source: "typography", message: warning });
  }
  applyKeyConfig(snapshot.config.keys);
  // 配置 warning（含 [keys] 的逐项回退）：M1 以来没有 UI 出口，如实记到 console，
  // 不新增 UI 面（避免启动浮条与既有启动视觉冲突）；同一份 warning 另落诊断日志
  // （config_warning 事件），让读日志的 agent 直接看到配置面出了什么问题。
  for (const warning of snapshot.warnings) {
    console.warn(`lumir: ${warning}`);
    logEvent("config_warning", { source: "config", message: warning });
  }
  // 阅读栏宽：配置给启动初值；设置与 modeline 的 range 推进并回写同一配置键。
  // 前端不判区间（Rust 侧 validate 已越界回落默认 + warning，与主题同口径）。
  // Harness 栏宽（widen-harness-reading-column-dec17）：缺省 / null = 跟随编辑器栏宽；
  // 必须在 setContentWidth 之前装入，后续同一调用的 setContentWidth 才会按该态施加 token。
  harnessWidthControls.restore(snapshot.config.ui.harness_content_width ?? null);
  editor.setContentWidth(snapshot.config.ui.content_width);
  contentWidthControls.sync();
  shell.modelineContentWidth.hidden = false;
  // 左栏宽度（change add-sidebar-resize-hide-and-root-create）：配置给的是**启动时的意图值**
  // ——运行期由分隔条拖拽推进并回写 `ui.sidebar_width`，因此不存在「运行期态 vs 配置默认」的
  // 双真源。前端不判静态区间（Rust 侧 validate 已越界回落默认 + warning）；窗口四成的显示
  // 钳制在 applySidebarWidth 里做。**收起状态不在这里施加**：它不跨启动（D2：每次启动都显示
  // 左栏），`.app-shell` 上没有 `is-sidebar-hidden` 即展开态。
  setSidebarWidth(snapshot.config.ui.sidebar_width);
  // 行号全局开关（change global-line-numbers-toggle-nov23）：`[ui] line_numbers` 是**启动真源**，
  // md 与只读 code 共用同一条口径。装载时经 applyLineNumbers 施加——写 `<html data-line-numbers>`、
  // 把同一值写给全部文档 pane 的编辑器、刷新 modeline 行号钮；运行期由
  // `view.toggle-line-numbers`（默认不绑键，可经 [keys] 自绑）/ modeline 行号钮推进并回写配置文件，两处都走那个
  // **唯一施加点**。**前端不判非法值**：取值是闭集合（on|off），合法性已由 Rust 侧 validate
  // 保证（非法值 warning + 回落 off，REVIEW.md 「同一语义两处真源」条）。
  applyLineNumbers(snapshot.config.ui.line_numbers === "on");
  // 主题（restyle-ui-tokens-v1 的启动真源 + M237 的运行期切换）：`[ui] theme` 是**启动真源**，
  // 装载时经 applyTheme 施加到 `<html data-theme>`——token 层的三组块按这个属性取色，全部着色面
  // 即时跟随。运行期由 `view.theme-cycle`（⌘⇧T）/ modeline 主题钮推进并回写配置文件，因此不存在
  //「运行期态 vs 配置默认」的双真源；两处都走上面那个**唯一施加点** applyTheme。与上面几步同属
  //「配置到位后施加一次」的启动装配落点区。**前端不判非法值**：取值是闭集合，合法性已由
  // Rust 侧 validate 保证（light|dark|eink 之外 warning + 回落 light），前端再判一次就是
  // 同一条语义的第二处真源（REVIEW.md 「同一语义两处真源」条）。不跟随系统主题（非目标）。
  //
  // 放在本块**最后一条**是有意的：`config_get` 的拿到 `ui` 是契约（Rust 的 AppConfig 里
  // `ui` 不是 Option，序列化必带），但桩环境可能落后于契约——若断言在块首，桩缺 `ui` 时
  // 抛出的异常会让后面所有配置项（模式 / 折行 / 排版 / [keys]）一起被 `.catch` 静默吞掉，
  // 症状是「一大片场景以不相干的理由变红」。放最后则退化为「主题没施加」（浅色默认块照常
  // 生效，modeline 主题钮停在初始 hidden），失败面收窄到真正依赖主题的地方。测试桩的补齐见
  // tests/visual/scenes/tauri-stub.ts。
  applyTheme(snapshot.config.ui.theme);
  // 界面语言（change ui-language-i18n，M282）：`[ui] language` 是**启动真源**，装载时经
  // applyLanguage 施加到 `<html lang>` 并由文案层按它取值；运行期由 `view.language-cycle`
  // （⌘⇧L）/ modeline 语言钮推进并回写配置文件，两处都走上面那个**唯一施加点**。
  // **前端不判非法值**：取值是闭集合（en|zh），合法性已由 Rust 侧 validate 保证
  //（非法值 warning + 回落 en，REVIEW.md 「同一语义两处真源」条）。不跟随系统语言（非目标）。
  //
  // 与 applyTheme 相邻、同属块内末尾一族（design §5.1）：桩环境缺 `ui` 表时只让语言不施加，
  // 失败面收窄到真正依赖语言的地方（文案层回落到 DEFAULT_LANGUAGE，不抛错）。
  applyLanguage(snapshot.config.ui.language);
}).catch(() => {});

// app-ready 只表示 webview/application shell 已挂载，不等价于 vault 恢复或编辑器首帧。
const now = performance.now();
console.log(`lumir: webview editor mounted at ${now.toFixed(1)}ms`);
emitReadiness("app-ready", { time: now });
