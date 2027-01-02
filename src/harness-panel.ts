// Harness 对话面板（M303，change add-harness-probe，design §10 面板 UI；HP1 归位 pane，
// change move-harness-to-pane-chat-frame）。
//
// 形态（HP1 起）：**pane 内容件**——装配层在 harness pane 分栏时把面板挂进该 pane 的挂载
// 元素（attachTo），收起时摘除（面板元素长驻内存，订阅与流式态不随摘出丢失）；dock 列
// （网格第三列 / .dock-open）随本 change 移除。面板不再有头部栏：会话身份（名下拉）与
// 新建会话钮上移进标题栏的 harness 段（.lumir-hp-seg，仅 harness 在场时出现，宽度由装配层
// 按分隔条的实测位置给定、左缘与分隔条对齐）；ctx% 读数与常驻警示句随头部栏移除（读数迁入 composer
// 控制行是后续 mission 的面——M347 已迁入：控制行 = [模型 chip][模式 chip][上下文标签][ctx 读数][展开钮][发送钮]，
// 超阈值读数高亮 + 警示说明浮层；M370 起读数 = 「XX% · YY%」（+cache hit rate，分隔符小圆点
// 按 Alex 复裁决改 U+00B7、与 modeline 同款——原话写作 •，以复裁决为准）、ⓘ 钮移除
// 改 hover 浮层（Alex 2026-10-07），常驻警示句按 Alex 2026-10-06 裁决移除；M378 起浮层改
// 带当时实际值的多行（第一行 context window usage 走 D395）
// 并按面板边界收编（窄 pane 左缘被 overflow:hidden 裁掉是「显示不全」的根因）；发送钮两态
// idle=发送 / 处理中=停止，停止钩子为 M348 对接面的明确桩）。标题栏 toggle 钮仍由本模块自建，
// 钉标题栏右端（产品标识块已移位 traffic 灯区）；双 pane 时隐藏（退让条款），⌘⇧A 照走。
// M370 起钮面 = 原型同款火花 SVG 图标（可见文字 D326 退场，悬停/读屏名 D327 不变）。
//
// 开合语义：面板的开/关 = harness pane 的分/收，是**装配层**动作（账本 + DOM 槽 + 焦点
// 移交）——本模块经 deps.togglePane 把 toggle 钮 / Escape / ⌘⇧A 的路由交回装配层，
// isOpen() = 是否已挂载（pane 在场）。
//
// 分层纪律（ADR 0007 Decision 3）：
//   - 上下文组装在 src/harness-context.ts（只依赖 EditorHandle，本模块是它的唯一消费者）；
//   - 全部后端进出经 src/ipc.ts 的薄封装（tower 钉死的 harness_* 契约）；
//   - 面板只是渲染器：会话状态在 Rust，webview 重载后经 harness_state() 快照恢复渲染。
//
// 渲染纪律（spec harness「对话面板」+ design §10）：
//   - 流式渲染走 rAF 合帧：text_chunk 先进缓冲，rAF 里一次落地——不触碰 CodeMirror 状态，
//     keypress-to-paint 路径零新增（ADR 0002 §6）；纯 DOM，不挂 CodeMirror。
//   - assistant 消息按 Markdown 渲染：解析用已在依赖里的 @lezer/markdown（GFM extension，
//     零新 npm 依赖——选型记录见 mission notes，基准 = GFM 基本面 + 零 XSS 面）；产出全部
//     经 DOM API + textContent 注入，本模块没有任何 innerHTML / outerHTML 赋值——XSS 面
//     因此无由发生（模型输出里的 HTML 块按转义文本展示，永不解析成标记）。
//   - 代码高亮复用既有体系：highlightCode（src/preview/code.ts）出 token、cm-lp-tok-* 类名
//     与编辑器同源；色值经 mirrorThemeScope（src/overlay-scope.ts）把 preview 主题的 scope
//     类镜像到 transcript 容器上——规则值仍只有 src/preview/theme.ts 一处（单一来源），
//     与表格 / 代码块全屏浮层同一条机制。
//   - 流式期间按块增量重渲：已完成块渲染一次不再动，只有进行中的末块随 chunk 重渲；
//     done 到达后对**每个文本段**的完整源做一次全量重渲（增量渲染在「跨空行的松散列表」
//     这类形态上是近似，全量重渲是收敛点——近似只存在于流式期间）。轮内工具清单与
//     文本段按到达序交错排布（M374）：工具行留在它发生的那处文本段之前，定稿重渲只
//     作用于文本段容器，不挪动工具块。
//
// 文案：全部取值经 src/copy.ts 的 t()（D327–D330 / D332–D348 / D375–D387，D334 / D335 于
// M347 改形、M370 再起改形（双读数 + hover 浮层）、M373 起 hover 浮层常驻含义句（D395）、
// 越线时追加警示句 D335；D98 复用为 provider 浮层当前项标记（harness 消费点随合并浮层于 M373 退役——合并浮层
// 改用勾选格 + tint 底；vault 切换器的 D98 消费点保留）、
// D383 为 M348 中断标注、D385–D387 为 M351 消息 meta 行与工具折叠摘要、D388–D392 为 M363
// 思考块折叠行与思考 chip 三句 + 浮层读屏名（D389 / D391 随双 chip 于 M373 退役、D390 沿用、
// D392 复用为合并浮层 effort 段标签）、D393–D399 为 M373 合并选择器（chip 读屏名支持态 /
// effort 不支持 hover hint / ctx 读数含义 hint / 浮层段标签 ×2 / 浮层读屏名 / chip 读屏名
// 未知态降级 D399）、D400 为 M374 停止中阶段行（stopping 相位即时反馈）、D401 为 M378
// hover hint 第二行（cache hit rate 带值；M533 起并入 D465 退场）、D402 / D403 为 M381 config-only 空清单提示态
//（浮层模型段占位句 + chip 读屏名空态——不伪造模型条目）；D405–D408 为批准终态行
//（结果词 / 详情入口 / 原因句——M406 起挂在收敛后的同一工具行上）；D412–D416 为 M406
// 批准卡问句分工与副句、待决行尾注（D343/D344 的工具行整句模板随人话化三段式退场，
// 编号停用；D414 的命令类副句随 M540 删除，命令类卡片无副句）；
// D417–D419 为 M406 会话删除（行内删除钮读屏名 / 确认句 / 确认钮）；D409–D411 为 M391 登记的会话恢复
// 三错误码（harness_session_unreadable / _invalid / _vault_mismatch）——M392 恢复选择器的
// 消费点：恢复失败经 src/copy.ts 的 errorText 按 code 渲染上错误行（D348 的 {message}）；
// 选择器行本身不新造文案（无历史会话 = 不渲染清单容器，会话名缺原文回落 D330「新会话」））；
// D423–D434 为 M414 权限 chip 与批准卡次级动作（chip 短名 ×3 / chip 读屏名 / 浮层全名 ×3 /
// 浮层释义 ×3 / 浮层读屏名 / 「采纳且本会话不再问」——文案分两级见 design §7）、D435 为
// vault_delete 批准卡的后果说明（design §5.1 的面板半边）；D442–D444 为消息摘录卡片
//（change harness-message-excerpt：出处行模板 / 失锚 toast / transcript 卡跳回读屏名），
// 消息摘录手势与跳回在 src/message-quote-gesture.ts；D456 为 composer 草稿保存失败 warning
//（change composer-draft-persistence：防抖写控制器在 src/harness-draft.ts、落盘在 Rust 的
// harness::draft、text/caret/cards ⟺ 草稿 JSON 在 src/quote-card.ts——本模块只挂时点：编辑后防抖、
// 输入区失焦 / 面板关闭 / 窗口失焦或退出前 flush、装载 vault 后恢复、发送成功后清除）；
// M378 起面板内容字号可缩放（--lumir-hp-scale）；M627 起它由**一套字号**驱动——比值来自
// 编辑器当前字号 ÷ 配置基线，随每条 ⌘+/-/0 同步施加（与内容 pane 一起变，焦点在哪无关；
// 计算与路由在装配层 src/main.ts，面板不认焦点、不自持档位）；
// 长驻元素（toggle 钮 / harness 段 / 输入框 placeholder / 按钮 / 上下文 chip / ctx 读数 /
// 合并选择器 chip / 待决批准项）注册 onRelabel，
// 语言切换时从已存状态重渲（design §5.2 的不变量）；transcript 里的消息正文（用户与模型说的话）
// 不随语言改写，正文以外的界面词——含已上屏的状态标注（已停止 / 已按你的消息转向 / 未完成 /
// 压缩标记 / 写冲突块）——随语言重取（Alex 2027-01-02 裁决「标注跟着语言换」）。复制钮的 ✓ 反馈与
// provider 浮层是交互件（前者每次点击现取、后者每次打开现建），天然跟当前语言走。

import { GFM, parser as commonmarkParser } from "@lezer/markdown";
import { EditorView } from "@codemirror/view";
import {
  appendComposerAttachments,
  composerAttachmentsField,
  composerBlocks,
  composerContentOf,
  composerImageOrdinals,
  composerInlineCards,
  composerIsEmpty,
  composerSkillEffect,
  composerSkillsField,
  composerSkillsJson,
  createComposerState,
  insertComposerText,
  mergeRejectedComposerContent,
  mergeWithdrawnComposerContent,
  projectComposerDelivery,
  removeComposerAttachment,
  runComposerCommand as runCmComposerCommand,
} from "./harness-composer";
import type { ComposerContent, ComposerContentInput, PlacedAttachment, PlacedAttachmentInput } from "./harness-composer";
import { createComposerImeCoordinator } from "./harness-composer-ime";
import { currentLanguage, errorText, formatDate, formatRelative, onRelabel, t, tPlural } from "./copy";
import { hourlyScheduleText } from "./cron-schedule";
import { createWorkspaceTips } from "./workspace-tips";
import { byteSizeText } from "./byte-size";
import type { CopyKey, Language } from "./copy";
import type { ToastTone } from "./toast-stack";
import { progressTailView } from "./harness-progress-tail";
import { createToolIcon } from "./tool-icon";
export { stageCopyKey } from "./harness-progress-tail";
import {
  configGet,
  configSetValue,
  errorMessage,
  harnessAbort,
  harnessApprove,
  harnessDeleteSession,
  harnessDraftGet,
  harnessDraftPut,
  harnessListSessions,
  harnessNewSession,
  harnessNotifySession,
  harnessTurnGate,
  harnessPathDenied,
  harnessSandboxState,
  harnessReadImage,
  harnessResumeSession,
  harnessRetry,
  harnessSend,
  harnessSetSandbox,
  harnessSetThinkingEffort,
  harnessSetTier,
  harnessSkillsList,
  harnessState,
  harnessSteer,
  harnessSteerCancel,
  harnessSubagentContinue,
  harnessSubagentStop,
  harnessWithdraw,
  harnessWriteImage,
  onHarnessEvent,
  onHarnessNotificationClick,
  openExternalUrl,
  setHarnessSessionTokenSource,
  uncoveredEventType,
} from "./ipc";
import type { TurnGateStats } from "./ipc";
import {
  createSessionBook,
  isLiveRec,
  mergeVaultReading,
  rowStatusOf,
} from "./harness-sessions";
import type { RowStatus, SessionBook, SessionEvent } from "./harness-sessions";
import type { HarnessEvent, HarnessSandboxState } from "./ipc";
import { createConfirmDialog } from "./tree-menu";
import type { ConfirmDialogHandle } from "./tree-menu";
import type { SessionWithdrawInfo } from "./bindings/SessionWithdrawInfo";
import type { WithdrawnComposer } from "./bindings/WithdrawnComposer";
import type { DecisionReason } from "./bindings/DecisionReason";
import type { WebApprovalPayload } from "./bindings/WebApprovalPayload";
import type { WebProviderStatus } from "./bindings/WebProviderStatus";
import {
  parseWebAudit,
  parseWebPanelInput,
  webAuditFromPanelText,
  webInputText,
  withWebPanelInput,
} from "./web-audit";
import type { WebAuditMetadata, WebPanelInput } from "./web-audit";
import type { ThinkingEffort } from "./bindings/ThinkingEffort";
import {
  assembleHarnessContext,
  collapseMiddleDirs,
  serializeHarnessContext,
} from "./harness-context";
import type { HarnessContextBlock, HarnessContextSource } from "./harness-context";
import { createHarnessDraftStore } from "./harness-draft";
import { hoverSkillHighlight, moveSkillHighlight, sameSkillMenuState, skillMenuNavigationDelta, skillSelectionSpec, skillTokenAt, syncSkillMenuState } from "./skill-menu";
import { isFullyVisibleWithin, revealElementWithin } from "./selector-reveal";
import { scheduleCompositionSettle, cancelCompositionSettle } from "./composition-settle";
import {
  imeGateCompositionEnd,
  imeGateCompositionStart,
  imeGateKeydown,
  imeKeyGate,
  isImeKeydown,
} from "./ime-keys";
import type { ImeKeyGate } from "./ime-keys";
import type { LinkMenuHandle } from "./link-menu";
import { markActivatable } from "./table-fullscreen";
import type { SnapshotActivation, SnapshotGesture, SnapshotHost } from "./table-fullscreen";
import { elementClickOutcome, elementKeyOutcome, elementPressOf, elementReleaseOf } from "./pointer-gesture";
import type { ElementPress } from "./pointer-gesture";
import type { SkillMenuState } from "./skill-menu";
import {
  createPathMentionIndexCache,
  hoverPathMention,
  movePathMention,
  pathMentionNavigationDelta,
  pathMentionSelectionSpec,
  samePathMentionState,
  syncPathMentionState,
} from "./path-mention";
import type { PathMentionSourceHandle, PathMentionState } from "./path-mention";
import { skillCatalogRefreshEffect, skillChips } from "./skill-chips";
import type { SkillSummary } from "./bindings/SkillSummary";
import {
  activityDisplayed,
  activityKind,
  activityStatusKey,
  enterSnapshotApplies,
  INITIAL_ACTIVITY,
} from "./harness-activity";
import type {
  ActivityState,
  ActivityToken,
  VaultActivityEvent,
  VaultActivityStore,
} from "./harness-activity";
import { createFollowController } from "./harness-scroll-lock";
import { escapeRouter, quitDisposition, registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { bindFocusLeave, bindPopupNav, isCtrlLineKey, pointerCoordsChanged, pointerRowIndex } from "./popup-nav";
import type { FollowState } from "./harness-scroll-lock";
import {
  applyOverlayPlacement,
  isLayoutCapable,
  measureOverlayNaturalWidth,
  overlayFontSize,
  placeOverlay,
} from "./overlay-placement";
import type { OverlayTier } from "./overlay-placement";
import {
  findPathCandidates,
  findShorthandSuffixes,
  shortPathLabels,
  wholeShorthand,
  isWellFormedVaultPath,
  parseToolArgs,
  splitToolText,
  toolPathTargets,
} from "./harness-path-link";
import type { PathTargetIndex, ShorthandCandidate, ToolPathTarget } from "./harness-path-link";
import {
  createMessageQuoteCard,
  createQuoteCard,
  isMessageQuoteCard,
  parseMessageAt,
} from "./quote-card";
import type { ComposerAttachment, ComposerBlock, ImageCard, MessageQuoteCard, QuoteCard } from "./quote-card";
import { blobToBase64, firstImageFileIndex } from "./paste-image";
import { ImageThumbCache } from "./image-thumb-cache";
import type { ImageThumbCacheLimits } from "./image-thumb-cache";
import type { QuoteImageOutcome, QuotedImage } from "./quote-image";
import {
  createMessageQuoteGesture,
  MESSAGE_QUOTE_FLASH_MS,
  resolveMessageAnchor,
  type MessageAnchor,
} from "./message-quote-gesture";
import {
  fragmentScrollTop,
  locateRenderedFragment,
  messageScrollTop,
  projectRenderedText,
  rangeForFragment,
} from "./message-quote-fragment";
import { highlightCode } from "./preview/code";
import { attachmentMimeOfName, countExcerptImageRefs } from "./preview/attachments";
import { inlineTargetOf, urlNodeTarget } from "./preview/links";
import type { InlineTarget } from "./preview/links";
import { BLOCK_TRIGGER_CLASS, CODEBLOCK_FS_TRIGGER_LABEL, CORNERS_ICON_SVG } from "./preview/block-trigger";
import { TABLE_TRIGGER_LABEL } from "./preview/table-trigger";
import { planCodeBlockOfDocument } from "./preview/code-block-content";
import type { CodeBlockRender } from "./preview/code-block-content";
import { imageMentionText, imageOrdinals } from "./quote-card";
import type { CommandId } from "./keys";
import { mirrorThemeScope, THEME_SCOPE_HOST_CLASS } from "./overlay-scope";
import type { AppShell } from "./shell";

/** 面板对编辑器句柄的结构需求：上下文组装（HarnessContextSource）+ 关面板时的焦点归还 +
 *  主题 scope 镜像的源元素（view.dom）。写成窄接口，不消费 EditorHandle 的其余面。 */
export interface HarnessPanelEditor extends HarnessContextSource {
  view: HarnessContextSource["view"] & { dom: HTMLElement; focus(): void };
}

/**
 * 块级全屏的接线面（装配层注入，change add-harness-block-fullscreen §4）。
 *
 * 三个动作都由装配层落到**既有的**两个单实例遮罩上（`src/table-fullscreen.ts` /
 * `src/code-block-fullscreen.ts`）：关闭路径、主题镜像、读屏语义、焦点归还因此与 content pane
 * 逐条同源（REVIEW.md「同一语义两处真源」条）。
 */
export interface HarnessBlockFullscreenPort {
  /** 表格：`source` 是刚渲染出的 `<table>`（遮罩深克隆它）；`label` 是该表的读屏名
   *  （`Markdown 表格 N`，N = 本条消息内同类块的序号）；`trigger` 是发起钮（再次触发 = toggle，
   *  关闭后焦点归还给它）；`activation` 是快照里外链与路径链接的激活装配（change
   *  align-snapshot-link-activation-dec11），原样交给遮罩。 */
  openTable(source: HTMLElement, label: string, trigger: HTMLElement, activation: SnapshotActivation): void;
  /** 代码块：`render` 是**点击那一刻**按块源码现取的呈现计划（D4：打开即快照，后续流式增量
   *  不回灌）；`trigger` 既是 toggle 判据与焦点落点，也是遮罩主题 scope 的解析起点（它在
   *  transcript 内，遮罩会走到那块「已镜像宿主」上，见 src/overlay-scope.ts）。 */
  openCodeBlock(render: CodeBlockRender, label: string, trigger: HTMLElement): void;
  /** 内容换代（会话切换 / 面板重载 / 快照重取）：遮罩里的快照已不存在，显式关闭
   *  （spec「内容换代时遮罩自动关闭」；关闭路径与既有 `closeDocumentOverlays` 同族）。 */
  close(): void;
}

/** 渲染期的接线面（模块层的渲染件不认识面板根：装配边界只绑端口与标签，scope 宿主由
 *  装配层按来源推导——trigger 本身就在面板里）。 */
export interface HarnessBlockOpeners {
  code(render: CodeBlockRender, label: string, trigger: HTMLElement): void;
  table(source: HTMLElement, label: string, trigger: HTMLElement): void;
}

export interface HarnessPanelDeps {
  shell: AppShell;
  editor: HarnessPanelEditor;
  /** 链接菜单（change align-link-activation-dec11）：与编辑面共用同一个实例，harness 外链的普通点击 /
   *  Enter / ⌥⏎ 弹它（只读面：无「编辑链接」项）。装配层创建并注入；未注入时链接照常渲染、
   *  普通点击无动作——与上面 `blocks` / `openImage` 的「opener 未接线」同口径。 */
  linkMenu?: LinkMenuHandle;
  /**
   * 按 vault 键控的活动记录（change extend-harness-activity-across-vaults-nov23 design §3.1）：
   * 面板是它唯一的写者（发送 / 停止 / 终态 / 快照 / 视图复位），标题栏钮与 vault 切换器行
   * 都只读它。由装配层创建并注入——切换器读的是**同一份**（单一生产者，MUST NOT 两处各写）。
   */
  activity: VaultActivityStore;
  /**
   * 按会话键控的活动账本（change harness-multisession-dec16 design D3）：同一 vault 内多会话的
   * 在途 / 待批 / 排队 / 未读 / 失败读数，面板是唯一写者；vault 级读数（标题栏钮、切换器行）在
   * **读侧**把它与 `activity` 聚合（`mergeVaultReading`）。装配层注入同一份给切换器；未注入时
   * 面板自建一份（单测 / 预览）。
   */
  sessions?: SessionBook;
  /** 块级全屏（代码块 / 表格）的接线面（change add-harness-block-fullscreen）：面板负责块的
   *  定位容器与悬停钮，遮罩本体、来源与焦点归还全在装配层（复用既有两个单实例遮罩）。
   *  未注入时钮照常渲染、点击无动作——与触发钮 widget 的「opener 未接线返回 null」同口径。 */
  blocks?: HarnessBlockFullscreenPort;
  /**
   * 图片放大查看（change add-harness-image-click-view-dec08）：transcript / composer 两类图片卡
   *  **已加载**的缩略图打开既有遮罩（同一 blob URL，不重读字节）。未注入时缩略图照常渲染、
   *  点击无动作——与上面 `blocks` 的「opener 未接线」同口径，面板不造第二套遮罩。
   *
   *  `restoreFocus` 是关闭后焦点归还本次触发缩略图（卡已重建时按名重查）的回调；
   *  `onClose` 是遮罩每次关闭（含焦点兜底 blur）的释放点——面板在这里解掉打开期间钉住的
   *  缩略图名，MUST NOT 在这里抢焦点。
   */
  openImage?(src: string, alt: string, restoreFocus: () => void, onClose: () => void): void;
  /**
   * 内容换代关闭（清渲染面 / 摘面板）：遮罩里的图属于上一代内容，且随后的缓存 prune / clear
   *  会 revoke 它的 blob URL——必须**先关、再 revoke**。与 `blocks.close` 同一条代际口径；
   *  未注入时是空操作。**只有本面板打开中的遮罩才会调用它**（面板按 `imageViewOwned` 守门）：
   *  共享遮罩也服务编辑器，编辑器里打开的 lightbox 不因 harness 换代而退出。编辑器那侧仍没有
   *  自己的换代关闭口，见 docs/backlog.md「lightbox 不随文档代际退出」，本 change 不动它。
   */
  closeImage?(): void;
  /** 开/合 harness pane 的装配层入口（账本 split/close + DOM 槽 + 焦点移交）：toggle 钮、
   *  面板内 Escape、摘录插入的「未开先开」都经这一条路径——面板自己不碰 pane 账本
   *  （HP1，change move-harness-to-pane-chat-frame；⌘⇧A 命令表也在装配层）。 */
  togglePane(): void;
  /** 面板发起的瞬态提示出口（装配层的 `showToast`，锚 harness pane 右下角——M420 合同 O4）。
   *  消息摘录失锚（D443）经它上屏；面板**不自建** toast 产出点（toast 归属单一来源，M423
   *  按 tower 裁决从面板自持实现收回装配层）。`tone` 缺省 neutral；后端失败（经 errorText 或
   *  errorMessage）传 "error"（change add-eink-error-markers-dec11 tasks 4.2）。 */
  toast(text: string, tone?: ToastTone): void;
  /** 本逻辑会话首次进入 `severity=history`（含 `annotation→history` 升级）或 `history_gap`
   *  首次 present 时的一条 sticky 提示（change add-persistence-health-status-nov23 design
   *  §4.7 / V2）。装配层接到既有 sticky 浮条：点击 / 键盘关闭只移除本次提示，不撤警示块、
   *  不清缺口、不构成静音（面板不持有静音状态，也不写配置）。`options.dismissible` 只给
   *  这条无动作 sticky 追加原生可聚焦关闭钮（独立评审 P2-2）；不传 options 的旧调用零变化。 */
  stickyToast(
    text: string,
    options?: { dismissible?: boolean; dismissLabel?: string },
  ): void;
  /**
   * 点击 vault 路径的落点（change harness-path-link）：装配层经既有唯一打开链路以「新标签」
   * 意图打开，可选 1-based 行号落点。`lineEnd` 是正文路径链接的闭区间止行（单行 / 行列形态等于
   * `line`）：带它时点击后给该区间一次瞬态行高亮（change add-path-line-target-highlight-nov02）；
   * 工具卡片等其它调用方不传，因此行为不变。面板不自己开文件、不判文件系统——路径的合法性与
   * 落点全在装配层与编辑器侧。
   */
  openVaultPath(path: string, line?: number, lineEnd?: number): void;
  /**
   * 渲染期的目录判定（change harness-dir-link）：装配层把它接到文件树的只读查询上，面板
   * 只查表、不持有目录状态。与 `openVaultPath` 并列——目录可点性与左栏定位因此使用同一份
   * 模型（文件树），不存在「可点但定位不到」的第二份判据。
   */
  isVaultDir(path: string): boolean;
  /**
   * 目录路径的落点（change harness-dir-link）：在左栏文件树里定位（展开祖先 + 滚动 + 短暂
   * 高亮）。**不打开文档、不切标签、不创建条目**——目录不是文档，落点归树。
   */
  revealVaultDir(path: string): void;
  /**
   * composer 里 `@` 路径候选的来源（change add-harness-at-path-jan01）：文件 = 快速打开的同一份
   * vault 文件索引，目录 = 文件树模型里的目录（与 `isVaultDir` 同一份）。返回一个惰性句柄：`key`
   * 是两份清单的版本（便宜），`load` 才取清单。面板只在文本里有 `@` 查询时调它，按 `key` 缓存
   * 折叠排序后的索引（评审 r1 P2-2）。缺省（单测替身）= 无候选。
   */
  mentionSources?(): PathMentionSourceHandle;
  /** 「去设置」的落面（design §8）：打开设置面板（与 ⌘, 同一条命令路径；面板本体、写通道与
   *  焦点交还全在 settings-panel / 装配层，面板不自己实现第二套设置入口）。 */
  openSettings(): void;
  /**
   * 缩略图缓存容量（内部资源治理，2026-11-23）：默认 64 MiB / 256 条。生产不配置；
   * 单测注入小值，用几十字节的合成图驱动「超预算淘汰」而不必造 64MiB 夹具。
   */
  imageThumbCacheLimits?: ImageThumbCacheLimits;
}

export interface HarnessPanelHandle {
  /** 唤起 / 收起（harness.toggle 命令、标题栏 toggle 钮、面板内 Escape 共用这一条路径——
   *  实际开合经 `deps.togglePane` 交装配层执行）。 */
  toggle(): void;
  /** 展开 / 收起会话浮层（harness.sessions 命令，change add-harness-session-picker-key-dec15）：
   *  与点击会话段同一条 toggle 路径；展开后焦点进当前项（浮层既有的打开即持焦合同）。
   *  pane 未打开时由装配层先打开再调用。 */
  toggleSessions(): void;
  /** 新建会话（harness.new-session 命令，change add-harness-new-session-key-jan01）：与标题栏 harness 段
   *  「新会话」钮**同一个函数**（startNewSession），成功后的焦点 / composer 保留 / 原会话转后台口径全在
   *  那里。pane 未打开时由装配层先打开再调用。 */
  startNewSession(): void;
  /** 面板是否已挂进 harness pane（= pane 在场）。 */
  isOpen(): boolean;
  /** 重新读一次 `config_get` 里的 provider / configured 读数（设置面板关闭后由装配层调用，
   *  design §8：面板保存可能改了 provider 条目或当前项，chip 必须立即跟上；不引入全局配置
   *  状态层，也不重建 transcript）。 */
  refreshConfigSelection(): void;
  /** 挂载 / 摘除：装配层在 harness pane 分栏时把该 pane 的挂载元素传入（面板挂进去并显形），
   *  收起时传 null（面板摘出 DOM、长驻内存——订阅与流式态不丢，下次 attach 续用）。 */
  attachTo(mount: HTMLElement | null): void;
  /** 把焦点交给 composer（pane.other 切到 harness pane 时的落点；面板句柄经它聚焦）。 */
  focusComposer(): void;
  /** 标题栏 harness 段（.lumir-hp-seg）：长驻元素，装配层在 harness pane 分栏时插进
   *  标题栏、按分隔条实测位置定宽（左缘与分隔条对齐，main.ts 的 alignTitlebarSlots）；hidden 由 attach 状态驱动。 */
  titlebarSegment(): HTMLElement;
  /** 装载新 vault 之后由装配层调用（M312）：把面板的会话作用域切到新 vault——丢掉旧 vault 的
   *  渲染面与本地态，并按当前 vault 重拉一次 `harness_state`。同一个 vault 重复调用是空操作。
   *  `vaultId` 是该 vault 的稳定 id（草稿归属：面板把它交给草稿 store 绑定，`null` = 无 vault）。 */
  vaultChanged(root: string, vaultId: string | null): void;
  /** cron 点击发起运行的面板切屏（M612，场景 170）：清渲染面、把本次 prompt 作为用户消息
   *  上屏、立刻打开轮次闸门与发送相位。装配层 MUST 在 `harness_cron_run` **之前**调用——
   *  后端不为 cron 回合发 `sent` / `auto_turn_started`，晚开闸门会把先到的正文分片丢掉。
   *  返回**发起视图的世代令牌** = 本次确实切了屏（失败回滚用它 + 目标 vault 作为守卫）；
   *  `null` = 交互轮次在途（活动相位非 idle），此时后端必 busy 拒单、乐观切屏注定被回滚，
   *  故**不动渲染面**（M612 r1 P2-1：先清屏再回滚会把在途轮次的流式泡清掉、关掉轮次闸门，
   *  后续分片被当迟到产出丢弃）。令牌由 `beginCronRun` 内部的 `resetView` 推进之后捕获，
   *  调用方 MUST NOT 在调用前自己取（那一代已经作废）。 */
  beginCronRun(prompt: string): number | null;
  /**
   * cron 点击运行**发起失败**的回滚通道（M612）：撤回乐观切屏、面板回到后端真实会话。
   *  `{ targetVault, viewToken }` 是 `beginCronRun` 返回值与当时的当前 vault——函数内部
   *  MUST NOT 读 `currentVault` 决定清谁（change extend-harness-activity-across-vaults-nov23
   *  design §8：切走后只清目标记录，B 的视图与快照一概不碰）。
   */
  reloadSession(options: { targetVault: string; viewToken: number }): void;
  /**
   * 结果通知点击的会话重取通道（change extend-harness-activity-across-vaults-nov23 §8）：
   * 清**目标 vault** 的活动记录，且只在目标仍当前、世代未变时复位视图并重取快照。
   * 取代既有的 `vaultChanged("", null)` + `vaultChanged(root)` 空哨兵（那会破坏显示门、
   * 触发两次完整重建）。参数语义与 `reloadSession` 相同，差别只在用途（这里是「用户要求
   * 看这个会话」的重取，失败回滚是另一条）。
   */
  reloadSessionView(options: { targetVault: string; viewToken: number }): void;
  /**
   * 布局落定信号（change extend-harness-activity-across-vaults-nov23 design §4.4）：装配层的
   * `applyStoredLayout` 在两条分支末尾（`applySplitChrome` / `syncActiveDocument` 之后）都调，
   * 传入「本 vault 的存储布局里有没有 harness pane」。`true` ⇒ 当前 vault 的 transcript 真的
   * 在屏幕上 ⇒ 已读清算；`false` ⇒ 未读保留（转由标题栏钮承载）。幂等。
   */
  paneSettled(present: boolean): void;
  /**
   * 下发**可点的 vault 文件路径集**（change harness-path-link）：装载 vault 时一次、watch
   * 增量后一次。面板用它做存在性校验（路径候选只有命中它才可点）；集合内容由装配层按
   * 「文件 + 非惰性 + 可打开（非图片/二进制）」过滤，面板不重复判定文件类型。
   */
  setPathLinkIndex(paths: readonly string[]): void;
  /** 双栏退让（M316 机制，HP1 修订语义）：split（harness 在场）时隐藏标题栏 toggle 钮
   *  （标题栏腾给文档标签槽与 harness 段按比分宽）；⌘⇧A 的命令路径不受影响
   *  （它走 `toggle()`，不经过这颗钮）。 */
  setChromeRetreat(on: boolean): void;
  /**
   * 摘录卡片按 caret 落位：必要时拆行，插入后 caret 在卡下方；面板未开时先经 `deps.togglePane`
   * 打开再插入并聚焦 CM 文本面。卡片数据（含 lines 非空校验）由调用方经 `createQuoteCard` 产出。
   */
  insertQuoteCard(card: QuoteCard): void;
  /**
   * 图片摘录入 composer（change add-image-quote-to-chat design §4.1；失败留痕见 M662）：
   * 卡片可为 null（选区只有图片时不造空文本卡，D4）；结果数组里成功的图片按文档序紧接卡片
   * 之后插入，整次插入是**一个**结构编辑步（一次 ⌘Z 撤掉整次引用）。面板未开时先开。来源路径
   * （`QuotedImage.source`）只落缩略图 hover title，不进块模型 / 序列化 / 草稿（design §4.2）。
   *
   * 失败条目（`ok: false`）**不是**一次静默：有文本卡片时在卡片的出处行留「N 张图片未能引用」
   * （D586），没有卡片时落在输入区的状态行——持久可见，不是 3 秒 toast（Alex 2026-10-24 现场）。
   *
   * `viewToken` 是发起方在**开始等待前**取的视图世代（见 [`viewToken`]）：事务里的读 / 写是
   * 多次 IPC 往返，途中切 vault / 新会话后旧代的成功与失败都不得落到新 composer 或留痕——
   * 旧代整条作废（附件早已落在原 vault，保留、不补偿写）。
   */
  insertQuoteWithImages(
    card: QuoteCard | null,
    outcomes: readonly QuoteImageOutcome[],
    viewToken: number,
  ): void;
  /**
   * **视图世代令牌**（跨模块的最小口子）：异步事务（图片摘录）在开始等待前取一次，
   * 回包落地时用 [`isViewCurrent`] 校验。世代本身是面板 `resetView` 的换代号（切 vault /
   * 新会话 / cron 切屏 / 恢复会话），调用方 MUST NOT 另造第二套 epoch。
   */
  viewToken(): number;
  /** 令牌仍属于当前视图：旧代回包（成功 / 失败）整条作废，不插卡、不留痕、不弹 toast。 */
  isViewCurrent(token: number): boolean;
  /**
   * 注册「点击卡片跳回原文」处理器（M343 为 M344/QC3 留的挂载点）：composer 与 transcript
   *  内的卡片点击（× 钮除外）都经它；未注册时点击无操作。消息身份严格 role + at 唯一、片段级
   *  定位 / 消息级降级与跳回高亮由 QC3 实现（change fix-message-quote-fragment-dec02）。
   */
  setQuoteJumpHandler(handler: ((card: QuoteCard) => void) | null): void;
  /**
   * 注册「停止」处理器（M347 定义的 M348 对接面）：处理中点击发送钮（= 停止态）时调用。
   *  M348 已接通——面板创建即默认接上真实 handler（调 harness_abort）；本接口保留给
   *  装配层 / 测试覆盖，传 null 回到「点击只走状态机」的桩行为。
   *  签名即对接面：无参、同步调用、幂等（stopping 子态挡连点由状态机保证，处理器不会因
   *  双击收到第二次）。
   */
  setStopHandler(handler: (() => void) | null): void;
  /** 施加**一套字号**的缩放级（M627）：`ratio` = 编辑器当前字号 ÷ 配置基线（1 = 基线），
   *  由装配层在每条 view.text-scale-* 命令里算出后传入（面板不自持字号档位、不认方向）。
   *  缩放经 --lumir-hp-scale 施加到面板全部内容字号（单一写入路径）；运行期不落盘。
   *  `ratio` 非有限正数时按基线处理（异常输入不放大、不抛错）。 */
  applyTextScale(ratio: number): void;
  /**
   * composer 侧的文本面命令入口（M447，change composer-emacs-nav design §3.2）：按命令 id 分派
   * 到 composer 的模型层动作（移动 / 扩选 / 删除 / kill-yank / 转置）。**命中即消费**——装配层的
   * 分派包装在事件目标落在 composer 内时调它，而分发器命中绑定即 `preventDefault`（命中即吞默认
   * 行为），因此本入口**不返回**「是否消费」；「该处无动作」按**无操作**处理，MUST NOT 放行原生
   * 路径（放行会让段首 ⌥⌫ 退回引擎原生词删除，绕过共享词法与 kill 槽）。命令实现是 CM
   * 命令适配，不认识「事件目标」。
   */
  composerCommand(command: CommandId): void;
}

/**
 * 会话作用域判据（M312）：载荷（`harness:event` 的事件信封 / `harness_state` 快照）自带的
 * vault 标识，必须与**当前 vault** 一致才归本面板渲染。
 *
 * 两种「不一致」的处置口径：
 * - 载荷没带标识（`undefined`）→ **放行**：桩环境与早期载荷形态不带它，按「归属未知」处理
 *   （宽容解析，与 `harness_state` 缺键即空态同一条纪律）；
 * - 当前 vault 未知（`null`，尚未装载）而载荷带了标识 → **丢弃**：装载路径紧跟着就会拉一次
 *   快照，宁可不显示也不显示错的那个 vault（误显示的代价是「用户以为在 B 提问，回答来自 A」）。
 *
 * 比较是**逐字节**的：两侧都是后端那个 `PathBuf::display()` 串（`VaultInfo.root` 与
 * `VaultScope::key()` 同一个表达式），不存在归一化差异。判据本身因此是 fail-closed 的
 * ——两侧真漂了，症状是面板不再显示事件（可见、可复现），而不是跨 vault 串台（静默）。
 */
export function inCurrentVault(payloadVault: unknown, currentVault: string | null): boolean {
  return typeof payloadVault !== "string" || payloadVault === currentVault;
}

/** 重建保焦的「段」：审批档位、沙箱级别、provider、model、effort（change fix-escape-overlay-close-oct24
 *  design §3.3 / 裁决 D3；档位与沙箱浮层的两组由 change replace-permission-modes-with-review-tiers-dec12
 *  取代原先的单段 `perm`）。 */
export type RebuildSegment = "tier" | "sandbox" | "provider" | "model" | "effort";

/** 重建后的一项（纯值）：段名、该项 id、是否为该段的当前项。 */
export interface RebuildItem {
  seg: RebuildSegment;
  id: string;
  current: boolean;
}

/** 语义键：段 + 该项 id。 */
export interface RebuildKey {
  seg: RebuildSegment;
  id: string;
}

/**
 * 重建后应当落焦的那一项（纯逻辑，单测直接断言；DOM 映射在 `focusRebuiltItem`）：
 *
 * 1. 先按「段 + 该项 id」精确找——成功路径上 id 已写进状态，找到的就是**新选中**的那一项；
 * 2. 找不到（切 provider 后 model 段换了内容、或该 id 已不存在）时落回**该段的当前项**
 *    （`aria-checked` / `is-current` 的同一读数）；
 * 3. 整段都不在（没有这个段）时返回 `null`——调用方回落触发钮。
 *
 * 键 MUST 由**重建时的当前状态**产出（`permState.tier` / `permState.sandbox` / `selSelection.provider` /
 * `models[provider].current` / `thinkLevel`），MUST NOT 用点击目标：写回失败回滚后的重建要落回
 * 回滚项，用点击目标会把焦点留在失败的新项上——正是本 change 要修的那种形态。
 */
export function pickRebuildFocus<T extends RebuildItem>(items: readonly T[], key: RebuildKey): T | null {
  const exact = items.find((item) => item.seg === key.seg && item.id === key.id);
  if (exact !== undefined) return exact;
  return items.find((item) => item.seg === key.seg && item.current) ?? null;
}

// ── 序列化消息的解析（transcript 快照恢复用） ──────────────────────────────

/** XML 实体单次左到右消解（&amp; 先不解，避免把 &amp;lt; 解成 <——那是用户原文 "&lt;"）。
 *  String.replace 的函数形式对每次匹配只消费一次，链式转义（&amp;amp;）因此正确收敛。 */
export function unescapeXmlEntities(value: string): string {
  const table: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };
  return value.replace(/&(amp|lt|gt|quot);/g, (_match, entity: string) => table[entity] ?? _match);
}

/** 错误信封的 code 取值（与 src/copy.ts 的 isErrorEnvelope 同口径）——发送闸
 *  （harness_image_unsupported）的界面分派判据；非信封返回空串。 */
export function errorCodeOf(e: unknown): string {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string"
    ? (e as { code: string }).code
    : "";
}

const QUOTE_OPEN_RE = /^<quote file="([^"]*)" heading="([^"]*)" lines="([^"]*)">/;
// 消息摘录元素（change harness-message-excerpt）：role 必选、at 可缺（role-only 出处）。
const MSG_QUOTE_OPEN_RE = /^<msg-quote role="([^"]*)"(?: at="([^"]*)")?>/;
// 图片占位元素（change harness-composer-image-paste design §4.2）：自闭合单行，
// 属性恒在序 ref / type / width / height（尺寸从 wire 引用恢复时后两个缺席）。
const IMAGE_RE =
  /^<image ref="([^"]*)" type="([^"]*)"(?: width="([0-9]+)" height="([0-9]+)")?\/>/;

/**
 * 把序列化消息（serializeQuoteMessage 的产物，design §3–§4）解析回块序列——快照恢复
 * （webview 重载 / 切 vault 回填）时 transcript 同构呈现用。格式的可解析性由序列化侧
 * 的不变量保证：属性值与文本节点转义 ⇒ 输出里的裸 `<quote `/`<msg-quote ` 行首与闭合标签
 * 只可能是真标签；连续非元素行合并为一个段落（软换行段落与多段落序列化同形，视觉等价）。
 * 解析宽容：不成形的行（含 role 非法 / 缺 role 的 `<msg-quote>`）按段落落地，**内容守恒、
 * 不抛错**——不识别即不还原，但 MUST NOT 静默丢文。
 *
 * 图片占位元素（`<image ref="…" type="…"/>`，自闭合单行）还原为 `{kind:"image"}` 块
 * （change harness-composer-image-paste §7）；它同时是段落分隔符（占位元素前后各自成段）。
 */
export function parseQuoteMessage(text: string): ComposerBlock[] {
  const blocks: ComposerBlock[] = [];
  const lines = text.split("\n");
  const isElementStart = (line: string): boolean =>
    QUOTE_OPEN_RE.test(line) || MSG_QUOTE_OPEN_RE.test(line) || IMAGE_RE.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const image = IMAGE_RE.exec(line);
    if (image !== null && line === image[0]) {
      // 整行恰是占位元素（自闭合）：还原图片块。属性值转义还原；尺寸缺席 = 从 wire
      // 引用恢复的旧形态，卡片只显 `Image N`（ImageCard.width/height 可选，读回后补记宽高）。
      const width = image[3] === undefined ? undefined : Number(image[3]);
      const height = image[4] === undefined ? undefined : Number(image[4]);
      blocks.push({
        kind: "image",
        card: {
          name: unescapeXmlEntities(image[1]),
          sourceMime: unescapeXmlEntities(image[2]),
          width,
          height,
        },
      });
      i += 1;
      continue;
    }
    const open = QUOTE_OPEN_RE.exec(line);
    if (open !== null) {
      const start = i;
      let body = line.slice(open[0].length);
      let end = body.indexOf("</quote>");
      while (end === -1 && i + 1 < lines.length) {
        i += 1;
        body += `\n${lines[i]}`;
        end = body.indexOf("</quote>");
      }
      if (end === -1) {
        // 没有闭合标签：不是合法引用行——吃掉的原样吐回（内容守恒），按段落落地。
        blocks.push({ kind: "paragraph", text: lines.slice(start, i + 1).join("\n") });
        i += 1;
        continue;
      }
      const excerpt = body.slice(0, end);
      blocks.push({
        kind: "quote",
        card: {
          file: unescapeXmlEntities(open[1]),
          heading: unescapeXmlEntities(open[2]),
          headingPath: unescapeXmlEntities(open[2]),
          lines: unescapeXmlEntities(open[3]),
          text: unescapeXmlEntities(excerpt),
        },
      });
      i += 1;
      continue;
    }
    const msg = MSG_QUOTE_OPEN_RE.exec(line);
    // role 合法才还原为卡片；role 非法 / 缺失落下面的段落分支（内容守恒，不静默丢文）。
    if (msg !== null && (msg[1] === "user" || msg[1] === "assistant")) {
      const start = i;
      let body = line.slice(msg[0].length);
      let end = body.indexOf("</msg-quote>");
      while (end === -1 && i + 1 < lines.length) {
        i += 1;
        body += `\n${lines[i]}`;
        end = body.indexOf("</msg-quote>");
      }
      if (end === -1) {
        blocks.push({ kind: "paragraph", text: lines.slice(start, i + 1).join("\n") });
        i += 1;
        continue;
      }
      const excerpt = body.slice(0, end);
      const atAttr = msg[2];
      blocks.push({
        kind: "msgquote",
        card: {
          role: msg[1],
          at: atAttr === undefined ? null : parseMessageAt(unescapeXmlEntities(atAttr)),
          text: unescapeXmlEntities(excerpt),
        },
      });
      i += 1;
      continue;
    }
    const paragraphLines = [line];
    i += 1;
    while (i < lines.length && isElementStart(lines[i]) === false) {
      paragraphLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paragraphLines.join("\n") });
  }
  return blocks;
}

/**
 * 消息序列化文本 → composer 内容（change add-harness-message-withdraw-nov26 的撤回回填）。
 *
 * 与 [`parseQuoteMessage`] / `projectDelivery` 同一条投影链：卡片按整行元素拆块、段落还原
 * XML 实体（`projectDelivery` 转义过，这里必须还原一次——否则用户改完再发会把 `&lt;` 二次
 * 转义）；卡片锚点落在它前面那段文本的末尾，与 `composerBlocks` 的「卡片前去掉一个换行」
 * 互逆；连续卡片共用同一锚点。`skills` 只给名字，位置按 `/name` 在文本里的首次出现还原——
 * 找不到即不还原（不伪造位置）。
 */
export function composerContentFromMessage(
  text: string,
  skills: readonly string[] = [],
): ComposerContentInput {
  const blocks = parseQuoteMessage(text);
  let out = "";
  const cards: PlacedAttachmentInput[] = [];
  // 卡片的锚点 = 它**后面那一段文本**开始处的换行之前：序列化时卡片自成一行，`composerBlocks`
  // 反过来把卡片前的一个换行剥给前一段。因此「卡在末尾」时不补换行，「卡后还有文本」时补一个。
  let pending: PlacedAttachmentInput["card"][] = [];
  const flushPending = (): void => {
    if (pending.length === 0) return;
    if (out !== "") out += "\n";
    for (const card of pending) cards.push({ card, anchor: out.length });
    pending = [];
  };
  for (const block of blocks) {
    if (block.kind === "paragraph") {
      flushPending();
      out += unescapeXmlEntities(block.text);
      continue;
    }
    pending.push(block);
  }
  // 末尾的卡片（卡后没有文本）：锚点就是文本末尾，不补换行。
  for (const card of pending) cards.push({ card, anchor: out.length });
  const refs = skills
    .map((name) => {
      const from = out.indexOf(`/${name}`);
      return from < 0 ? null : { name, from };
    })
    .filter((ref): ref is { name: string; from: number } => ref !== null);
  return { text: out, caret: out.length, cards, skills: refs };
}

// ── 图片卡片元信息行（design §3；M449 补恢复路径）────────────────────────────
/** 图片卡片元信息行文案：`Image N · W×H`（change propose-image-card-label-dec11）。`Image N`
 *  走文案表 D447（两列同形、固定英文，与 @ 插入文本 / 投递标签逐字一致）；宽高缺席（快照从 wire
 *  引用恢复的旧卡片，M440 可选字段）只显 `Image N`。编号 `null` 是防御分支，回落不带编号的
 *  字面 `Image`，不再回落内容寻址文件名（文件名不进任何界面面）。渲染首帧与缩略图 load 后的
 *  补记共用这一份（单一来源，REVIEW.md 「同一语义两处真源」条）。 */
export function imageCardMetaText(
  ordinal: number | null,
  width: number | undefined,
  height: number | undefined,
): string {
  const label = ordinal === null ? "Image" : t("D447", { n: String(ordinal) });
  return width !== undefined && height !== undefined ? `${label} · ${width}×${height}` : label;
}

/** 缩略图 `<img>` load 后补记宽高的口径（M449）：naturalWidth/naturalHeight 是**有限正
 *  整数**才作数——加载失败（natural 全 0）与未就绪（NaN / 非有限 / 非正）一律 null，调用方
 *  据此保持元信息行只显 `Image N`，绝不把 0 / NaN / undefined 写进文案。 */
export function imageDimensionsFromNatural(
  naturalWidth: number,
  naturalHeight: number,
): { width: number; height: number } | null {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return null;
  if (naturalWidth <= 0 || naturalHeight <= 0) return null;
  return { width: naturalWidth, height: naturalHeight };
}

/** 图片卡片当前已知宽高的读数（change propose-image-card-label-dec11）：宽高不再只来自卡片模型
 *  （从留存恢复的卡没有 width/height），读回补记的宽高记在卡片元素的 dataset 上——update 与读回
 *  回调都从这份读数重算文字行，避免「update 用空宽高覆盖读回补记」与「读回回调写回旧编号」两处
 *  漂移（单一来源）。缺失任一侧 / 非正 / 非有限一律 null，绝不把 0 / NaN 写进文案。 */
export function imageCardDimsFromEl(el: HTMLElement): { width: number; height: number } | null {
  const w = el.dataset.imageWidth;
  const h = el.dataset.imageHeight;
  if (w === undefined || h === undefined) return null;
  const width = Number(w);
  const height = Number(h);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

// ---------------------------------------------------------------------------
// composer 控制行的纯模型层（M347）：模型 chip / ctx 读数 / 发送钮两态。
// 与 composer 同一条分层纪律：判据与状态机是纯函数（零 DOM 环境直接驱动，
// tests/unit/harness-panel-control.test.ts），DOM 只是渲染面。
// ---------------------------------------------------------------------------

/** provider 的规范顺序（design §5.1 / §8：预设顺序 `kimi` → `deepseek` → `generic`，同组内按
 *  id 字典序；`mock` 不参与列表）。这条顺序与 Rust `canonical_provider_ids` 同一条规则——前端
 *  手里只有 `config_get` 的 raw 对象，没有后端排好序的列表，因此在这里镜像一次；取值域本身
 *  （有哪些 preset）仍来自配置与 `ProviderPreset`，MUST NOT 在前端再写一份预设表。
 *  `tests/unit/harness-panel-control.test.ts` 钉住它。 */
const PRESET_RANK: Record<string, number> = { kimi: 0, deepseek: 1, generic: 2, mock: 3 };

/** 模型维度的一条可选项（与 Rust 侧 `HarnessModelSpec` 同形的宽容提取：id 必须是非空
 *  字符串；effort 严格取 true；window 取有限正数——缺键 / 坏形状的那一项不上屏）。 */
export interface ModelOption {
  id: string;
  /** 该模型是否支持思考程度调节（浮层 effort 段置灰判据 + hover hint 判据）。 */
  effort: boolean;
  /** 上下文窗口（tokens，ctx% 分母；前端目前只透传不展示）。 */
  window: number;
}

/** 单个 provider 的 model 维度提取结果。 */
export interface ModelSelection {
  /** 当前 model（配置值即读数；不在 options 里时照实显示）。 */
  current: string;
  /** 可选 model 档（schema 声明顺序）。 */
  options: ModelOption[];
}

/** 一个 provider 的读数（动态 id 之后唯一真源是配置对象本身：id 是映射键，协议由条目自带的
 *  `preset` 决定；`configured` 是后端派生读数，前端只读不重算）。 */
export interface ProviderSelection {
  id: string;
  preset: string | null;
  /** 后端 `derive_configured` 的读数；缺键（旧桩 / 手改）按未配置处理，不猜。 */
  configured: boolean;
  model: string;
  models: ModelOption[];
  isMock: boolean;
}

/** 合并选择器的提取结果（`harnessSelection` 的返回形）。 */
export interface HarnessSelection {
  /** 当前 provider（配置值即读数；指向不存在的 id 时照实显示）。 */
  provider: string;
  /** 全部合法条目（规范顺序；mock 也在这里——当前项可能正是它。可选列表另见
   *  `providerOptions`，那里才过滤 mock）。 */
  providers: ProviderSelection[];
  /** chip 浮层的可选 provider 档 = configured ∪ 当前项，按规范顺序；mock 恒被过滤。
   *  当前项即使未配置也保留——否则 chip 会消失，用户看不到自己正处在一个坏配置上。 */
  providerOptions: string[];
  /** 各 provider 的 model 维度（按 id 键控，mock 不出现）。 */
  models: Record<string, ModelSelection>;
  /** 当前 provider 的条目（可能未配置；不存在时为 null）。 */
  current: ProviderSelection | null;
  /** 没有任何可用 provider（没有任何条目，或没有 configured 条目且无当前项）——chip 空态。 */
  empty: boolean;
}

/**
 * 合并选择器的读数与选项（`config.harness` 的宽容提取，配置即数据、缺键不伪造）：
 * - harness 段缺失 / providers 不是对象 → null（桩环境、旧配置、config_get 失败）——
 *   调用方隐藏 chip，不显示一个读不到的读数；
 * - 条目逐个宽容提取：坏的项丢弃（id 必须是非空字符串），`preset` / `configured` 只读；
 * - mock（`preset === "mock"` 或保留 id）在可选列表与模型维度里被过滤（Alex 裁决
 *   「界面上隐藏，代码保留」）。
 */
export function harnessSelection(harness: unknown): HarnessSelection | null {
  if (typeof harness !== "object" || harness === null) return null;
  const rawProviders = (harness as { providers?: unknown }).providers;
  if (typeof rawProviders !== "object" || rawProviders === null || Array.isArray(rawProviders)) return null;
  const currentValue = (harness as { provider?: unknown }).provider;
  const provider = typeof currentValue === "string" ? currentValue : "";

  const providers: ProviderSelection[] = [];
  const models: Record<string, ModelSelection> = {};
  for (const [id, raw] of Object.entries(rawProviders as Record<string, unknown>)) {
    if (id.trim() === "" || typeof raw !== "object" || raw === null) continue;
    const entry = raw as { preset?: unknown; configured?: unknown; model?: unknown; models?: unknown };
    const preset = typeof entry.preset === "string" ? entry.preset : null;
    const isMock = preset === "mock" || id === "mock";
    const model = typeof entry.model === "string" ? entry.model : "";
    const options: ModelOption[] = [];
    if (Array.isArray(entry.models)) {
      for (const item of entry.models) {
        if (typeof item !== "object" || item === null) continue;
        const spec = item as { id?: unknown; effort?: unknown; window?: unknown };
        if (typeof spec.id !== "string" || spec.id.trim() === "") continue;
        const window =
          typeof spec.window === "number" && Number.isFinite(spec.window) && spec.window > 0 ? spec.window : 0;
        options.push({ id: spec.id, effort: spec.effort === true, window });
      }
    }
    if (!isMock) models[id] = { current: model, options };
    providers.push({ id, preset, configured: entry.configured === true, model, models: options, isMock });
  }
  providers.sort((left, right) => {
    const rank = (PRESET_RANK[left.preset ?? ""] ?? 4) - (PRESET_RANK[right.preset ?? ""] ?? 4);
    return rank !== 0 ? rank : left.id.localeCompare(right.id);
  });
  const visible = providers.filter((item) => !item.isMock);
  const current = providers.find((item) => item.id === provider) ?? null;
  const providerOptions = visible.filter((item) => item.configured || item.id === provider).map((item) => item.id);
  return {
    provider,
    providers,
    providerOptions,
    models,
    current,
    // 空态判据（design §8）：没有任何条目，或没有任何 configured 条目且无当前项。只剩 mock
    // 条目不算空态——当前项仍在（chip 保持读数），只是它不进可选列表。
    empty: providers.length === 0 || (visible.every((item) => !item.configured) && current === null),
  };
}

/**
 * chip 的 model 读数（合并 chip = 「model · effort」，model 名的上屏值）：
 * - 生效模型 = 显式 `providers.<id>.model` 优先（不在清单里也照实显示），否则清单首项；
 * - 两者皆无（清单为空，或 mock 这类没有模型维度的条目）→ 空串：不伪造读数——调用方收起
 *   model 名与分隔符，读屏名改走 D403，浮层模型段给 D402 提示态。
 */
/** 当前 provider 的条目（按 `provider` 现算，不读 `current` 快照）：切 provider 只改
 *  `provider` 一个字段，派生读数随之重算——两处各存一份就会出现「切了但 chip 还显示旧值」。 */
export function currentProvider(selection: HarnessSelection): ProviderSelection | null {
  return selection.providers.find((item) => item.id === selection.provider) ?? null;
}

export function chipModelReading(selection: HarnessSelection): string {
  const current = currentProvider(selection);
  if (current === null) return "";
  // `models` 记录是模型维度的**可变读数面**（selectModel 只改那里）；`ProviderSelection.model`
  // 是提取时的快照。读数优先取记录，切模型后 chip 立即翻转。
  const dim = selection.models[current.id];
  const modelValue = dim?.current ?? current.model;
  if (modelValue !== "") return modelValue;
  const first = dim?.options[0]?.id ?? current.models[0]?.id;
  if (first !== undefined) return first;
  // mock 是验收专用档、没有模型维度：回落 provider id 本身，保持「model · effort」双读数
  // 不变形（M373 的既有口径；验收场景 90 按它断言）。
  return current.isMock ? current.id : "";
}

// ── 审批档位与沙箱级别的纯模型层（change replace-permission-modes-with-review-tiers-dec12 design §2；
//    前身是 M414 的三档权限模式）──────────────────────────────────────────────────────────
// 与合并选择器同一条分层纪律：映射与读数抽取是纯函数（零 DOM，tests/unit 直接驱动），DOM 只是渲染面。
// 判定语义（谁决定越界动作、沙箱的读写边界）全在 Rust 侧（permissions.rs / sandbox_spec.rs），
// 前端只管「读当前档与级别 / 显示 / 写回」，不复制任何判定。两个设置**相互独立**：9 种组合都合法。

/** 审批档位闭集合（与策略文件 `tier` 同值域；取值校验在 Rust 侧完成）。 */
export const TIERS = ["review", "ask", "full"] as const;
export type Tier = (typeof TIERS)[number];

/** 沙箱级别闭集合（与策略文件 `sandbox` 同值域）。 */
export const SANDBOX_LEVELS = ["strict", "permissive", "off"] as const;
export type SandboxLevel = (typeof SANDBOX_LEVELS)[number];

/** 控件读数：档位与级别。`sandbox === null` = 级别未知（策略文件非法 / 沙箱建不起来）：chip 不追加标记、
 *  浮层「沙箱」组没有选中项——不伪造一个级别。 */
export interface PermissionControlState {
  tier: Tier;
  sandbox: SandboxLevel | null;
}

/**
 * 控件读数的宽容提取（`harness_sandbox_state` 的回包，档位与级别同一来源、同一次装配）：`tier` 不是闭集合内的
 * 取值（旧后端缺键 / 策略文件非法时的 null / 坏形状）⇒ `null`，chip 隐藏——档位没有「未知」可显示，
 * 读不到就不伪造（与模型 chip 的「读不到就不显示」同口径）。
 */
export function permissionControlOf(state: HarnessSandboxState | null): PermissionControlState | null {
  if (state === null) return null;
  const tier = TIERS.find((candidate) => candidate === state.tier);
  if (tier === undefined) return null;
  const sandbox = SANDBOX_LEVELS.find((candidate) => candidate === state.level) ?? null;
  return { tier, sandbox };
}

/** chip 上的档位短名（D1255–D1257；控制行空间紧，chip 只放短名，全名与释义在浮层里）。 */
export function tierShortName(tier: Tier): string {
  return t(tier === "review" ? "D1255" : tier === "ask" ? "D1256" : "D1257");
}

/** 浮层里的档位全名（D1266–D1268）——同时是 chip 读屏名（D1261）的 {tier} 取值。 */
export function tierFullName(tier: Tier): string {
  return t(tier === "review" ? "D1266" : tier === "ask" ? "D1267" : "D1268");
}

/** 浮层里每档一行的释义（D1269–D1271）。也是 chip 悬停提示（D1261）与批准卡判定依据（D1285）的
 *  `{desc}` 取值——同一档的承诺只写一份（REVIEW.md「同一语义两处真源」条）。 */
export function tierDescription(tier: Tier): string {
  return t(tier === "review" ? "D1269" : tier === "ask" ? "D1270" : "D1271");
}

/** 浮层里的沙箱级别全名（D1258–D1260）。`permissive` 的全名同时是 chip 标记（「· 宽松」）。 */
export function sandboxFullName(level: SandboxLevel): string {
  return t(level === "strict" ? "D1258" : level === "permissive" ? "D1259" : "D1260");
}

/** 浮层里每个级别一行的释义（D1272–D1274）。 */
export function sandboxDescription(level: SandboxLevel): string {
  return t(level === "strict" ? "D1272" : level === "permissive" ? "D1273" : "D1274");
}

/**
 * chip 在档位短名之后追加的级别标记（design §2）：`strict`（缺省）与未知 ⇒ `null`（不追加）；
 * `permissive` ⇒ 「宽松」；`off` ⇒ 「无沙箱」（D1248，与 cli_run 工具行的「无沙箱」尾注同一条文案，
 * 呈现为醒目色——见 `.lumir-hp-perm-mark.is-off`）。
 */
export function sandboxMarker(level: SandboxLevel | null): { text: string; attention: boolean } | null {
  if (level === "permissive") return { text: t("D1259"), attention: false };
  if (level === "off") return { text: t("D1248"), attention: true };
  return null;
}

/** chip 的读屏名 / 悬停提示：当前档全名 + 该档释义 +（级别已知时）级别全名。悬停与读屏同一份文本。 */
export function permissionChipLabel(state: PermissionControlState): string {
  const head = t("D1261", { tier: tierFullName(state.tier), desc: tierDescription(state.tier) });
  return state.sandbox === null ? head : `${head} · ${t("D1262", { sandbox: sandboxFullName(state.sandbox) })}`;
}

/** 选择这一项是否须先弹确认（design §2）：切到 `full` 档、切到沙箱 `off`（已经在该值上则不弹——那是空操作）。 */
export function permissionSwitchNeedsConfirm(
  target: { seg: "tier"; id: Tier } | { seg: "sandbox"; id: SandboxLevel },
  current: PermissionControlState,
): boolean {
  if (target.seg === "tier") return target.id === "full" && current.tier !== "full";
  return target.id === "off" && current.sandbox !== "off";
}

/** 工具卡审查结论行的数据（`done` 事件与面板消息的 `review` 键同源同形）。形状不合 / 缺键 ⇒ `null`（不出该行）。 */
export interface ReviewVerdict {
  allowed: boolean;
  rationale: string;
}
export function parseReviewVerdict(value: unknown): ReviewVerdict | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as { decision?: unknown; rationale?: unknown };
  if (raw.decision !== "allow" && raw.decision !== "deny") return null;
  return { allowed: raw.decision === "allow", rationale: typeof raw.rationale === "string" ? raw.rationale.trim() : "" };
}

/** 理由首句：到第一个句末标点（。！？ 或后随空白 / 结尾的 . ! ?）为止；没有句末标点时取全文。 */
export function firstSentence(text: string): string {
  const match = /^[\s\S]*?(?:[。！？]|[.!?](?=\s|$))/.exec(text.trim());
  return (match === null ? text.trim() : match[0]).trim();
}

/** 审查结论行的文案：放行 = 「已由审查模型放行：<理由首句>」，拒绝 = 「审查未通过：<理由全文>」（design §6）。 */
export function reviewLineText(verdict: ReviewVerdict): string {
  return verdict.allowed
    ? t("D1289", { rationale: firstSentence(verdict.rationale) })
    : t("D1290", { rationale: verdict.rationale });
}

/** 判定依据的宽容解析（M459，事件与快照两条入口同一份判据）：只认**可上卡**的 kind——`tier_ask` /
 *  `review_unavailable`（带成因）、`user_requested`、`policy_change`、`cron_change`，外加 Web 策略
 *  `web_access_policy`（Rust `DecisionReason` 的 `deny_rule` / `command_forbidden` 只进回送文案、不产批准卡，
 *  故不认；已退役的 `dangerous_wrapper` / `dangerous_command` / `mode_default` 同理）。形状不合一律
 *  `undefined`——调用方据此不出该行，MUST NOT 伪造依据（旧载荷 / 未来新增 kind 的降级面）。 */
export function parseDecisionReason(value: unknown): DecisionReason | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as { kind?: unknown; cause?: unknown; rule?: unknown; approval?: unknown; failure?: unknown };
  const cause =
    raw.cause === "rule" ||
    raw.cause === "unsegmentable" ||
    raw.cause === "escalate" ||
    raw.cause === "delete"
      ? raw.cause
      : undefined;
  const rule = typeof raw.rule === "string" && raw.rule !== "" ? raw.rule : undefined;
  switch (raw.kind) {
    case "tier_ask":
      if (cause === undefined) return undefined;
      return rule === undefined ? { kind: raw.kind, cause } : { kind: raw.kind, cause, rule };
    case "review_unavailable": {
      if (cause === undefined) return undefined;
      // 失败大类（change harden-review-output-dec21）：未知取值按缺席处理，退回通用文案。
      const failure =
        raw.failure === "timeout" || raw.failure === "call_failed" || raw.failure === "invalid_output"
          ? raw.failure
          : undefined;
      return {
        kind: "review_unavailable",
        cause,
        ...(rule === undefined ? {} : { rule }),
        ...(failure === undefined ? {} : { failure }),
      };
    }
    case "user_requested":
      return { kind: "user_requested" };
    case "cron_change":
      return { kind: "cron_change" };
    case "policy_change":
      return { kind: "policy_change" };
    case "settings_change":
      return { kind: "settings_change" };
    case "web_access_policy":
      return raw.approval === "ask" ? { kind: "web_access_policy", approval: "ask" } : undefined;
    default:
      return undefined;
  }
}

/** 越界动作的成因句（D1280–D1284）：`rule` 带规则原文时点名规则，缺席时不点名（不伪造）。 */
function boundaryCauseText(cause: "rule" | "unsegmentable" | "escalate" | "delete", rule: string | undefined): string {
  switch (cause) {
    case "rule":
      return rule === undefined ? t("D1281") : t("D1280", { rule });
    case "unsegmentable":
      return t("D1282");
    case "escalate":
      return t("D1283");
    case "delete":
      return t("D1284");
  }
}

/** 判定依据行的文案（M459，change add-approval-decision-reason design §4.1；新集合见 change
 *  replace-permission-modes-with-review-tiers-dec12 design §6）：层级由 Rust 判定管线产出、前端只做
 *  「kind → 模板」映射（MUST NOT 自行推导层级）。`tier_ask` 带出当时档位与该档释义（与浮层、chip 悬停提示同源）。
 *  无依据（`undefined` / 不可上卡的 kind）返回 `null`——调用方不出该行。 */
export function approvalReasonText(reason: DecisionReason | undefined): string | null {
  if (reason === undefined) return null;
  switch (reason.kind) {
    case "web_access_policy":
      return t("D1013");
    case "policy_change":
      return t("D1234");
    case "settings_change":
      return t("D1310");
    case "tier_ask":
      return t("D1285", {
        cause: boundaryCauseText(reason.cause, reason.rule),
        tier: tierFullName("ask"),
        desc: tierDescription("ask"),
      });
    case "review_unavailable": {
      const cause = boundaryCauseText(reason.cause, reason.rule);
      switch (reason.failure) {
        case "timeout":
          return t("D1446", { cause });
        case "call_failed":
          return t("D1447", { cause });
        case "invalid_output":
          return t("D1448", { cause });
        default:
          return t("D1286", { cause });
      }
    }
    case "user_requested":
      return t("D1287");
    case "cron_change":
      return t("D1288");
    default:
      return null;
  }
}

const WEB_PROVIDER_STATUSES: readonly WebProviderStatus[] = [
  "ready",
  "not_evaluated",
  "missing",
  "missing_key",
  "ambiguous",
  "custom_base_url",
];

export function parseWebApprovalPreview(value: unknown): WebApprovalPayload | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  const operation = raw.operation === "search" ? "search" : raw.operation === "fetch" ? "fetch" : undefined;
  if (operation === undefined) return undefined;
  if (operation === "search" && typeof raw.query !== "string") return undefined;
  if (operation === "fetch" && (typeof raw.url !== "string" || typeof raw.origin !== "string")) return undefined;
  if (raw.provider !== null && typeof raw.provider !== "string") return undefined;
  if (raw.provider_id !== null && typeof raw.provider_id !== "string") return undefined;
  if (!WEB_PROVIDER_STATUSES.includes(raw.provider_status as WebProviderStatus)) return undefined;
  if (raw.trust !== "untrusted") return undefined;
  if (typeof raw.local_precheck !== "boolean" || typeof raw.provider_fetch !== "boolean") return undefined;
  if (raw.cost_per_1000_success_cny !== 5) return undefined;
  const mode =
    raw.mode === "full" || raw.mode === "selected_chunks" ? raw.mode : undefined;
  return {
    operation,
    query: typeof raw.query === "string" ? raw.query : undefined,
    url: operation === "fetch" ? (raw.url as string) : undefined,
    origin: operation === "fetch" ? (raw.origin as string) : undefined,
    mode,
    provider: raw.provider === null ? null : (raw.provider as string),
    provider_id: raw.provider_id === null ? null : (raw.provider_id as string),
    provider_status: raw.provider_status as WebProviderStatus,
    trust: "untrusted",
    local_precheck: raw.local_precheck,
    provider_fetch: raw.provider_fetch,
    cost_per_1000_success_cny: 5,
  };
}

function renderWebApprovalBlock(el: HTMLElement, preview: WebApprovalPayload): void {
  el.replaceChildren();
  const kv = document.createElement("dl");
  kv.className = "lumir-hp-cron-kv";
  const addRow = (label: CopyKey, value: string | null): void => {
    if (value === null || value === "") return;
    const dt = document.createElement("dt");
    dt.textContent = t(label);
    const dd = document.createElement("dd");
    dd.textContent = value;
    kv.append(dt, dd);
  };
  if (preview.operation === "search") {
    addRow("D1016", preview.query ?? null);
  } else {
    addRow("D1018", preview.origin ?? null);
    if (preview.mode === "selected_chunks") {
      addRow("D1016", preview.query ?? null);
    }
  }
  addRow("D1019", preview.provider_id ?? t("D1020"));
  el.append(kv);
  if (preview.operation === "search" && preview.query !== undefined) {
    const pre = document.createElement("pre");
    pre.className = "lumir-hp-argv";
    pre.textContent = preview.query;
    el.append(pre);
  } else if (preview.operation === "fetch" && preview.url !== undefined) {
    const pre = document.createElement("pre");
    pre.className = "lumir-hp-argv";
    pre.setAttribute("aria-label", t("D1017"));
    pre.textContent = preview.url;
    el.append(pre);
  }
  // 外发与计费按**实际解析的后端**取文案（change add-harness-web-tavily-dec08）：
  // provider 为 null 时沿用 DeepSeek 文案（既有 870 场景的「未解析」读数）。
  const tavily = preview.provider === "tavily";
  const egress = document.createElement("p");
  egress.className = "lumir-hp-approval-note";
  egress.textContent =
    preview.operation === "search"
      ? t(tavily ? "D1152" : "D1021")
      : preview.mode === "selected_chunks"
        ? `${t(tavily ? "D1153" : "D1022")} ${t(tavily ? "D1154" : "D1087")}`
        : t(tavily ? "D1153" : "D1022");
  const trust = document.createElement("p");
  trust.className = "lumir-hp-approval-note";
  trust.textContent = t("D1023");
  el.append(egress, trust);
}

function createWebAuditBlock(metadata: WebAuditMetadata): HTMLElement {
  const el = document.createElement("section");
  el.className = "lumir-hp-web-audit";
  el.dataset.webAudit = metadata.operation;
  const kv = document.createElement("dl");
  kv.className = "lumir-hp-cron-kv";
  const addRow = (label: CopyKey, value: string | null): void => {
    if (value === null || value === "") return;
    const dt = document.createElement("dt");
    dt.textContent = t(label);
    const dd = document.createElement("dd");
    dd.textContent = value;
    kv.append(dt, dd);
  };
  addRow("D1019", metadata.provider_id ?? t("D1020"));
  addRow("D1024", String(metadata.attempts));
  if (metadata.truncated) addRow("D1025", metadata.truncated_fields.join(", "));
  if (metadata.operation === "fetch" && metadata.mode === "selected_chunks") {
    addRow("D1085", metadata.mode);
  }
  if (
    metadata.operation === "fetch" &&
    metadata.mode === "selected_chunks" &&
    metadata.query !== null &&
    metadata.query !== ""
  ) {
    addRow("D1086", metadata.query);
  }
  if (metadata.content_scope !== null) addRow("D1080", metadata.content_scope);
  if (metadata.coverage !== null) addRow("D1081", metadata.coverage);
  if (metadata.fetched_by !== null) addRow("D1082", metadata.fetched_by);
  if (metadata.binding !== null) addRow("D1083", metadata.binding);
  if (metadata.final_url !== null) addRow("D1084", metadata.final_url);
  el.append(kv);
  const input = metadata.operation === "search" ? metadata.query : metadata.url;
  if (input !== null && input !== "") {
    const pre = document.createElement("pre");
    pre.className = "lumir-hp-argv";
    pre.setAttribute("aria-label", t(metadata.operation === "search" ? "D1016" : "D1017"));
    pre.textContent = input;
    el.append(pre);
  }
  const egress = document.createElement("p");
  egress.className = "lumir-hp-approval-note";
  // 只陈述**实际发生**的外发路径：未配置 / 权限拒绝 / 参数非法时 query 与 URL 都没有离开
  // 本机；预检失败时 URL 到了本地预检但没有发往 DeepSeek。两种情形都不渲染外发说明，
  // 避免把「将要」写成「已经」（预览卡仍按路线描述，见 renderWebApprovalBlock）。
  // 后端名按实际解析值取文案（change add-harness-web-tavily-dec08）：null / deepseek 沿用
  // DeepSeek 文案，Tavily 用同义句，不出现「DeepSeek 专用」措辞。
  const tavily = metadata.provider === "tavily";
  const egressKey: CopyKey | null =
    metadata.operation === "search"
      ? metadata.provider_fetch
        ? tavily
          ? "D1152"
          : "D1021"
        : null
      : metadata.fetched_by === "provider"
        ? tavily
          ? "D1153"
          : "D1022"
        : null;
  const trust = document.createElement("p");
  trust.className = "lumir-hp-approval-note";
  trust.textContent = t("D1023");
  if (egressKey !== null) {
    egress.textContent = t(egressKey);
    el.append(egress, trust);
  } else {
    el.append(trust);
  }
  return el;
}

/** Web 搜索结果健康摘要（change compact-web-search-result-summary-nov26）：只有「成功 Search +
 *  两个读数都是合法整数」才渲染。N = 预算裁剪后实际回送模型的结果条数；`size` = 最终保留结果
 *  title / snippet / summary / content 的 UTF-8 字节和（后端单点计算）。
 *
 *  四种形态：正常 / 字段截断 / 结果裁剪 / 真正成功的空结果。失败、非 Search、缺读数 → null，
 *  MUST NOT 用 `0 条结果` / `0 B` 冒充（旧留存缺键即走这条降级）。 */
function webHealthText(metadata: WebAuditMetadata): string | null {
  if (metadata.operation === "fetch") {
    // 失败或没有正文形态时不显示徽标；MUST NOT 由 local_precheck / attempts 反推。
    if (metadata.code !== null || metadata.content_scope === null) return null;
    let text =
      metadata.content_scope === "full" ? t("D1076") : t("D1077");
    if (metadata.coverage === "bounded") text += ` · ${t("D1078")}`;
    if (metadata.truncated_fields.includes("content")) text += ` · ${t("D1079")}`;
    return text;
  }
  if (metadata.operation !== "search" || metadata.code !== null) return null;
  if (metadata.result_count === null || metadata.result_text_bytes === null) return null;
  const count = metadata.result_count;
  const size = byteSizeText(metadata.result_text_bytes);
  if (metadata.truncated_fields.includes("results")) {
    return tPlural("D1033", count, { count, size });
  }
  if (count === 0) return t("D1031");
  if (metadata.truncated) return tPlural("D1032", count, { count, size });
  return tPlural("D1030", count, { count, size });
}

/** 定时任务批准预览（change add-cron-conversational-registration design §6.3 契约）：形状由
 *  Rust 侧批准载荷给出（事件与快照同源同形），前端只呈现、不推导——`skip_today` 是线程按
 *  自己的时钟算好的结果，MUST NOT 在前端重算。`op = "remove"` 时只有 `id` 与 `at`
 *  （任务可能已不存在 ⇒ `at` 缺席）。 */
export interface CronTaskPreview {
  op: "create" | "remove" | "confirm_script";
  id: string;
  at?: string | undefined;
  days?: string[] | undefined;
  every_hours?: number | undefined;
  delivery?: string | undefined;
  session?: string | undefined;
  vault?: string | undefined;
  prompt?: string | undefined;
  skip_today?: boolean | undefined;
  /** 脚本任务预览（change add-cron-script-executor-dec22，与 script-consent 约定的形状）：
   *  `executor = "script"` 时在场；形状不全或互相矛盾时 `invalid = true`——卡片 MUST 禁用采纳、
   *  只留拒绝（关键授权说明缺失时不降级呈现）。 */
  script?: ScriptTaskPreview | undefined;
}

export type ScriptNetwork = "offline" | "outbound_unrestricted";
export interface ScriptTaskPreview {
  invalid: boolean;
  name: string;
  interpreter: string;
  args: string[];
  timeout: number | undefined;
  write_dirs: string[];
  net_hosts: string[];
  network: ScriptNetwork;
  explanation: string;
  scan: { status: "ok" | "failed"; hits: { line: number; command: string }[] };
  body: string;
  change?: {
    kind: "new" | "content" | "expand";
    added_write_dirs: string[];
    network_from: ScriptNetwork;
    network_to: ScriptNetwork;
  } | undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((item) => typeof item === "string") ? (value as string[]) : undefined;
}
function scriptNetwork(value: unknown): ScriptNetwork | undefined {
  return value === "offline" || value === "outbound_unrestricted" ? value : undefined;
}

/** 脚本预览解析：权限字段（write_dirs / net_hosts / network）、脚本名与正文缺一即 invalid；
 *  network 与 net_hosts 空 / 非空不一致、change 与 network 不一致也判 invalid。invalid 时网络一律按
 *  「不受限」呈现（宁严）。扫描缺失或失败只是提示，不影响 invalid。 */
export function parseScriptTaskPreview(value: unknown, op: CronTaskPreview["op"]): ScriptTaskPreview {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  let invalid = typeof value !== "object" || value === null;
  const name = typeof raw.name === "string" ? raw.name : "";
  const body = typeof raw.body === "string" ? raw.body : "";
  if (name === "" || typeof raw.body !== "string") invalid = true;
  const writeDirs = stringArray(raw.write_dirs);
  const netHosts = stringArray(raw.net_hosts);
  const declared = scriptNetwork(raw.network);
  if (writeDirs === undefined || netHosts === undefined || declared === undefined) invalid = true;
  if (declared !== undefined && netHosts !== undefined) {
    if ((declared === "offline") !== (netHosts.length === 0)) invalid = true;
  }
  const args = stringArray(raw.args ?? []);
  if (args === undefined) invalid = true;
  const timeout =
    typeof raw.timeout === "number" && Number.isInteger(raw.timeout) && raw.timeout >= 1 && raw.timeout <= 1800
      ? raw.timeout
      : undefined;
  if (raw.timeout !== undefined && timeout === undefined) invalid = true;
  const scanRaw = typeof raw.scan === "object" && raw.scan !== null ? (raw.scan as Record<string, unknown>) : {};
  const hits = Array.isArray(scanRaw.hits)
    ? scanRaw.hits.flatMap((hit) => {
        if (typeof hit !== "object" || hit === null) return [];
        const h = hit as Record<string, unknown>;
        return typeof h.line === "number" && typeof h.command === "string"
          ? [{ line: h.line, command: h.command }]
          : [];
      })
    : [];
  const scanStatus = scanRaw.status === "ok" && Array.isArray(scanRaw.hits) ? "ok" : "failed";
  let change: ScriptTaskPreview["change"];
  if (raw.change !== undefined) {
    const c = typeof raw.change === "object" && raw.change !== null ? (raw.change as Record<string, unknown>) : {};
    const kind = c.kind === "new" || c.kind === "content" || c.kind === "expand" ? c.kind : undefined;
    const added = stringArray(c.added_write_dirs ?? []);
    const from = scriptNetwork(c.network_from);
    const to = scriptNetwork(c.network_to);
    if (kind === undefined || added === undefined || from === undefined || to === undefined) {
      invalid = true;
    } else {
      if (declared !== undefined && to !== declared) invalid = true;
      // content = 能力未扩大：不新增目录；网络不变，或只从不受限收窄到离线（宿主已原子收窄）。
      // 离线 → 不受限必须走 expand，以 content 下发即矛盾。
      if (kind === "content" && (added.length > 0 || (from !== to && !(from === "outbound_unrestricted" && to === "offline")))) invalid = true;
      if (kind === "expand" && added.length === 0 && !(from === "offline" && to === "outbound_unrestricted")) invalid = true;
      change = { kind, added_write_dirs: added, network_from: from, network_to: to };
    }
  } else if (op === "confirm_script") {
    // 重新确认必须带宿主算好的批准对象；缺了就说不清在批什么。
    invalid = true;
  }
  return {
    invalid,
    name,
    interpreter: typeof raw.interpreter === "string" ? raw.interpreter : "",
    args: args ?? [],
    timeout,
    write_dirs: writeDirs ?? [],
    net_hosts: netHosts ?? [],
    network: invalid ? "outbound_unrestricted" : (declared ?? "outbound_unrestricted"),
    explanation: typeof raw.explanation === "string" ? raw.explanation : "",
    scan: { status: scanStatus, hits },
    body,
    change,
  };
}

/** 定时任务预览的宽容解析（事件 / 快照两条入口同一份）：形状不合 / 未知 op ⇒ `undefined`
 *  （调用方不建块，MUST NOT 伪造）；缺键按缺席处理，空值由渲染层跳过该行。 */
export function parseCronTaskPreview(value: unknown): CronTaskPreview | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  const op =
    raw.op === "create"
      ? "create"
      : raw.op === "remove"
        ? "remove"
        : raw.op === "confirm_script"
          ? "confirm_script"
          : undefined;
  if (op === undefined) return undefined;
  const isScript = raw.executor === "script" || raw.script !== undefined || op === "confirm_script";
  return {
    script: isScript ? parseScriptTaskPreview(raw.script, op) : undefined,
    op,
    id: typeof raw.id === "string" ? raw.id : "",
    at: typeof raw.at === "string" ? raw.at : undefined,
    days: Array.isArray(raw.days)
      ? raw.days.filter((day): day is string => typeof day === "string")
      : undefined,
    every_hours:
      typeof raw.every_hours === "number" &&
      Number.isInteger(raw.every_hours) &&
      raw.every_hours >= 1 &&
      raw.every_hours <= 23
        ? raw.every_hours
        : undefined,
    delivery: typeof raw.delivery === "string" ? raw.delivery : undefined,
    session: typeof raw.session === "string" ? raw.session : undefined,
    vault: typeof raw.vault === "string" ? raw.vault : undefined,
    prompt: typeof raw.prompt === "string" ? raw.prompt : undefined,
    skip_today: typeof raw.skip_today === "boolean" ? raw.skip_today : undefined,
  };
}

/** 策略变更批准预览（change add-vault-permission-policy-dec12 design §5.2）：形状由 Rust 侧批准载荷
 *  给出（事件与快照同源同形）。`matches` 是后端按**当前磁盘**算好的文件数——新增条目 = 当前匹配数，
 *  移除条目 = 移除后将对 agent 可见的数；前端只呈现、不重算。 */
export interface PolicyChangeEntry {
  op: "add" | "remove";
  pattern: string;
  matches: number;
}
/** 授权条目（change add-cli-run-sandbox-dec12 design §5）：路径 / access / 指向的已登记 vault / 目录里包含的
 *  vault / 「主目录或其上层」提示——全部由后端算好，前端只呈现。 */
export interface PolicyGrantEntry {
  op: "add_grant" | "remove_grant";
  path: string;
  access: "read" | "write";
  vault: { name: string; denies: number | null; inside: boolean } | null;
  containsVaults: string[];
  broad: boolean;
}
/** 档位 / 沙箱级别切换条目（change replace-permission-modes-with-review-tiers-dec12 design §2）：写明切换前后的
 *  值；切到 `full` 档时 `warning` 为 true（卡上附 D1291 警示句——文案由前端按界面语言取，后端的中文原句不上屏）。 */
export interface PolicySwitchEntry {
  op: "set_tier" | "set_sandbox";
  from: string;
  to: string;
  warning: boolean;
}
/** 命令规则条目（`add_command` / `remove_command`）：模式原文 + 结论。 */
export interface PolicyCommandEntry {
  op: "add_command" | "remove_command";
  pattern: string;
  decision: string;
}
/** 配置修改条目（change add-harness-self-knowledge，`settings_update` 的批准卡）：键 + 旧值 → 新值（JSON 原值，
 *  `null` = 文件里没有该键）+ 生效时机；`reset` = 删键恢复默认。载体沿用 `policy_change`，逐条由后端算好，前端只呈现。 */
export interface PolicySettingEntry {
  op: "set_setting";
  key: string;
  from: unknown;
  /** 变更前的生效值（键缺席时是出厂默认）；`from` 缺席时卡上用它显示旧值并标「默认」。 */
  fromEffective: unknown;
  to: unknown;
  reset: boolean;
  applies: "immediate" | "restart";
}
export type PolicyChange =
  | PolicyChangeEntry
  | PolicyGrantEntry
  | PolicySwitchEntry
  | PolicyCommandEntry
  | PolicySettingEntry;
export interface PolicyChangePreview {
  changes: PolicyChange[];
}

/** 沙箱状态的宽容解析（`harness_sandbox_state` 的回包，同载审批档位）：形状不合 ⇒ null（不显示任何提示 / 控件，不伪造）。 */
export function parseSandboxState(value: unknown): HarnessSandboxState | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const level = raw.level;
  if (
    level !== "strict" &&
    level !== "permissive" &&
    level !== "off" &&
    level !== "invalid" &&
    level !== "unavailable"
  ) {
    return null;
  }
  // `tier`：缺键（旧后端）/ null（策略文件非法）/ 闭集合外 ⇒ null（控件隐藏，不伪造档位）。
  const tier = TIERS.find((candidate) => candidate === raw.tier) ?? null;
  const warnings: HarnessSandboxState["warnings"] = [];
  if (Array.isArray(raw.warnings)) {
    for (const item of raw.warnings) {
      if (typeof item !== "object" || item === null) continue;
      const w = item as Record<string, unknown>;
      if (typeof w.kind !== "string" || typeof w.vault !== "string") continue;
      warnings.push({
        kind: w.kind,
        vault: w.vault,
        path: typeof w.path === "string" ? w.path : "",
        reason: typeof w.reason === "string" ? w.reason : "",
      });
    }
  }
  return { level, warnings, tier };
}

/** 沙箱提示块要显示的行（纯函数）：级别 off ⇒ D1247 常驻提示；被授权 vault 策略非法 ⇒ D1249 告警。
 *  其余状态（permissive / invalid / unavailable / 未知）不产行——invalid 与 unavailable 已有各自的错误行。 */
export function sandboxNoteLines(state: HarnessSandboxState | null): string[] {
  if (state === null) return [];
  const lines: string[] = [];
  if (state.level === "off") lines.push(t("D1247"));
  for (const warning of state.warnings) {
    if (warning.kind === "granted_vault_invalid") {
      lines.push(t("D1249", { vault: warning.vault, reason: warning.reason }));
    }
  }
  return lines;
}

/** cli_run 结果信封（工具行 `text` / 事件）是否带「无沙箱」标记。 */
export function resultMarksNoSandbox(text: unknown): boolean {
  if (typeof text !== "string") return false;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && (value as Record<string, unknown>).sandbox === "off";
  } catch {
    return false;
  }
}

export function isPolicySettingEntry(change: PolicyChange): change is PolicySettingEntry {
  return change.op === "set_setting";
}
export function isPolicySwitchEntry(change: PolicyChange): change is PolicySwitchEntry {
  return change.op === "set_tier" || change.op === "set_sandbox";
}
export function isPolicyCommandEntry(change: PolicyChange): change is PolicyCommandEntry {
  return change.op === "add_command" || change.op === "remove_command";
}
/** deny 条目（`add` / `remove`）：其余三类之外的那一类。 */
export function isPolicyDenyEntry(change: PolicyChange): change is PolicyChangeEntry {
  return change.op === "add" || change.op === "remove";
}
export function isPolicyGrantEntry(change: PolicyChange): change is PolicyGrantEntry {
  return change.op === "add_grant" || change.op === "remove_grant";
}

function parseGrantVault(value: unknown): PolicyGrantEntry["vault"] {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.name !== "string" || raw.name === "") return null;
  return {
    name: raw.name,
    denies: typeof raw.denies === "number" && Number.isFinite(raw.denies) ? raw.denies : null,
    inside: raw.inside === true,
  };
}

/** 策略变更预览的宽容解析（事件 / 快照两条入口同一份）：形状不合 ⇒ `undefined`（调用方不建块）；
 *  非法的单条逐条丢弃，不整体伪造。 */
export function parsePolicyChangePreview(value: unknown): PolicyChangePreview | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.changes)) return undefined;
  const changes: PolicyChange[] = [];
  for (const item of raw.changes) {
    if (typeof item !== "object" || item === null) continue;
    const entry = item as Record<string, unknown>;
    if (entry.op === "set_setting") {
      if (typeof entry.key !== "string" || entry.key === "") continue;
      changes.push({
        op: "set_setting",
        key: entry.key,
        from: entry.from ?? null,
        fromEffective: entry.from_effective ?? null,
        to: entry.to ?? null,
        reset: entry.reset === true,
        applies: entry.applies === "restart" ? "restart" : "immediate",
      });
      continue;
    }
    if (entry.op === "set_tier" || entry.op === "set_sandbox") {
      if (typeof entry.from !== "string" || typeof entry.to !== "string") continue;
      changes.push({ op: entry.op, from: entry.from, to: entry.to, warning: typeof entry.warning === "string" && entry.warning !== "" });
      continue;
    }
    if (entry.op === "add_command" || entry.op === "remove_command") {
      if (typeof entry.pattern !== "string" || entry.pattern === "" || typeof entry.decision !== "string") continue;
      changes.push({ op: entry.op, pattern: entry.pattern, decision: entry.decision });
      continue;
    }
    if (entry.op === "add_grant" || entry.op === "remove_grant") {
      if (typeof entry.path !== "string" || entry.path === "") continue;
      const vault = parseGrantVault(entry.vault);
      changes.push({
        op: entry.op,
        path: entry.path,
        access: entry.access === "write" ? "write" : "read",
        vault,
        containsVaults: Array.isArray(entry.contains_vaults)
          ? entry.contains_vaults.filter((name): name is string => typeof name === "string")
          : [],
        broad: entry.broad === true,
      });
      continue;
    }
    const op = entry.op === "add" ? "add" : entry.op === "remove" ? "remove" : undefined;
    if (op === undefined || typeof entry.pattern !== "string" || entry.pattern === "") continue;
    const matches =
      typeof entry.matches === "number" && Number.isFinite(entry.matches) ? entry.matches : 0;
    changes.push({ op, pattern: entry.pattern, matches });
  }
  if (changes.length === 0) return undefined;
  return { changes };
}

/** 策略变更批准块：逐条一行「变更 + 效果」；新增条目匹配数为 0 时附一行拼写提示。纯呈现——
 *  数字只来自批准载荷；随语言重绘由 `relabelApproval` 重跑本函数（元素不重建）。 */
function renderPolicyChangeBlock(el: HTMLElement, preview: PolicyChangePreview): void {
  const list = document.createElement("ul");
  list.className = "lumir-hp-policy-changes";
  for (const change of preview.changes) {
    if (isPolicyGrantEntry(change)) {
      list.append(renderPolicyGrantItem(change));
      continue;
    }
    if (isPolicySettingEntry(change)) {
      list.append(renderPolicySettingItem(change));
      continue;
    }
    if (isPolicySwitchEntry(change)) {
      list.append(renderPolicySwitchItem(change));
      continue;
    }
    if (isPolicyCommandEntry(change)) {
      list.append(renderPolicyCommandItem(change));
      continue;
    }
    if (!isPolicyDenyEntry(change)) continue;
    const item = document.createElement("li");
    item.className = change.op === "add" ? "lumir-hp-policy-add" : "lumir-hp-policy-remove";
    item.textContent = tPlural(change.op === "add" ? "D1231" : "D1233", change.matches, {
      pattern: change.pattern,
      count: change.matches,
    });
    if (change.op === "add" && change.matches === 0) {
      const hint = document.createElement("div");
      hint.className = "lumir-hp-policy-hint";
      hint.textContent = t("D1232");
      item.append(hint);
    }
    list.append(item);
  }
  const nodes: Node[] = [list];
  // 新增 deny 的脚注：deny 只保护路径本身，已入 git 历史 / 备份的副本需另行处理。
  if (preview.changes.some((change) => change.op === "add")) {
    const note = document.createElement("div");
    note.className = "lumir-hp-policy-hint lumir-hp-policy-footnote";
    note.textContent = t("D1250");
    nodes.push(note);
  }
  el.replaceChildren(...nodes);
}

/** 配置值的展示串：缺席 / null 写「未设置」，其余按 JSON 原样（字符串带引号，区分 `"18"` 与 `18`）。 */
export function settingValueText(value: unknown): string {
  if (value === null || value === undefined) return t("D1313");
  return JSON.stringify(value);
}

/** 卡上的旧值：文件里没有该键时显示生效默认值并标「默认」（默认配置的用户看到「15（默认） → 18」，不是
 *  「未设置 → 18」）；有文件值显示文件值；连默认都没有（如字体族缺省 null）才写「未设置」。 */
export function settingOldValueText(change: Pick<PolicySettingEntry, "from" | "fromEffective">): string {
  const absent = change.from === null || change.from === undefined;
  if (absent && change.fromEffective !== null && change.fromEffective !== undefined) {
    return t("D1318", { value: settingValueText(change.fromEffective) });
  }
  return settingValueText(change.from);
}

/** 配置修改条目：「键：旧值 → 新值」，需重启的键附一行提示。 */
function renderPolicySettingItem(change: PolicySettingEntry): HTMLElement {
  const item = document.createElement("li");
  item.className = "lumir-hp-policy-switch";
  const from = settingOldValueText(change);
  item.textContent = t(change.reset ? "D1312" : "D1311", {
    key: change.key,
    from,
    to: settingValueText(change.to),
  });
  if (change.applies === "restart") {
    const hint = document.createElement("div");
    hint.className = "lumir-hp-policy-hint";
    hint.textContent = t("D1314");
    item.append(hint);
  }
  return item;
}

/** 档位 / 沙箱切换条目：「审批档位：A → B」（取值按闭集合译成全名，闭集合外原样上屏）；切到 `full` 附警示句。 */
function renderPolicySwitchItem(change: PolicySwitchEntry): HTMLElement {
  const item = document.createElement("li");
  item.className = "lumir-hp-policy-switch";
  const name = (value: string): string =>
    change.op === "set_tier"
      ? (TIERS.find((tier) => tier === value) ?? null) !== null
        ? tierFullName(value as Tier)
        : value
      : (SANDBOX_LEVELS.find((level) => level === value) ?? null) !== null
        ? sandboxFullName(value as SandboxLevel)
        : value;
  item.textContent = t(change.op === "set_tier" ? "D1292" : "D1293", { from: name(change.from), to: name(change.to) });
  if (change.warning) {
    const warn = document.createElement("div");
    warn.className = "lumir-hp-policy-hint lumir-hp-policy-warn";
    warn.textContent = t("D1291");
    item.append(warn);
  }
  return item;
}

/** 命令规则条目：「新增命令规则：<模式>（必审）」；结论按闭集合译成词，闭集合外原样上屏。 */
function renderPolicyCommandItem(change: PolicyCommandEntry): HTMLElement {
  const item = document.createElement("li");
  item.className = change.op === "add_command" ? "lumir-hp-policy-add" : "lumir-hp-policy-remove";
  const word =
    change.decision === "forbid" ? t("D1296") : change.decision === "review" ? t("D1297") : change.decision === "allow" ? t("D1298") : change.decision;
  item.textContent = t(change.op === "add_command" ? "D1294" : "D1295", { pattern: change.pattern, decision: word });
  return item;
}

/** 授权条目的一行 + 次级说明行（design §5）：路径 / 指向的已登记 vault（名称与仍然生效的 deny 条数）/
 *  目录里包含的 vault / 过宽提示。只呈现后端给的事实，不在前端推导。 */
function renderPolicyGrantItem(grant: PolicyGrantEntry): HTMLElement {
  const item = document.createElement("li");
  item.className = grant.op === "add_grant" ? "lumir-hp-policy-grant-add" : "lumir-hp-policy-grant-remove";
  const add = grant.op === "add_grant";
  item.textContent = t(grant.access === "write" ? (add ? "D1299" : "D1300") : add ? "D1240" : "D1241", { path: grant.path });
  const note = (text: string, className = "lumir-hp-policy-hint"): void => {
    const line = document.createElement("div");
    line.className = className;
    line.textContent = text;
    item.append(line);
  };
  if (grant.vault !== null) {
    const { name, denies, inside } = grant.vault;
    if (denies === null) note(t("D1243", { name }));
    else note(tPlural(inside ? "D1244" : "D1242", denies, { name, count: denies }));
  }
  if (grant.containsVaults.length > 0) {
    note(t("D1245", { names: grant.containsVaults.join(" / ") }));
  }
  if (grant.broad) note(t("D1246"), "lumir-hp-policy-hint lumir-hp-policy-warn");
  return item;
}

/** 任务要素的档位词（design §6.3：键名走文案表，取值按闭集合译成同一张表里的措辞；
 *  闭集合外的值原样上屏——不猜、不吞掉模型给的东西）。 */
const CRON_DELIVERY_COPY: Record<string, CopyKey> = {
  "notify-then-run": "D529",
  "run-then-notify": "D530",
  "silent-run": "D531",
};
const CRON_SESSION_COPY: Record<string, CopyKey> = { new: "D532", dedicated: "D533" };
const CRON_DAY_COPY: Record<string, CopyKey> = {
  mon: "D537",
  tue: "D538",
  wed: "D539",
  thu: "D540",
  fri: "D541",
  sat: "D542",
  sun: "D543",
};

function cronValueLabel(copy: Record<string, CopyKey>, value: string): string {
  const key = copy[value];
  return key === undefined ? value : t(key);
}

function cronDaysLabel(days: readonly string[]): string {
  return days.map((day) => cronValueLabel(CRON_DAY_COPY, day)).join(" / ");
}

/** 批准卡与行内摘录共用的调度要素标签（小时级与每日同一取值点）：小时级 = D1467「每 N 小时
 * （自 HH:MM 起）」，每日 = 仅 `at`。与列表 `frequencyLabel`（cron-view.ts）同语义，但批准卡把
 * 星期单列一行、行内摘录只出调度要素，故这里不拼星期——卡内频率与行内摘要 MUST 同源。 */
function cronScheduleLabel(preview: CronTaskPreview): string | undefined {
  if (preview.at === undefined || preview.at === "") return undefined;
  if (preview.every_hours !== undefined) {
    return hourlyScheduleText(preview.every_hours, preview.at);
  }
  return preview.at;
}

/** 定时任务批准块（design §6.3）：两列键值 + prompt 全文 + 注册日口径。纯呈现——取值只来自
 *  批准载荷；空值不建行（不伪造）。随语言重绘由 `relabelApproval` 重跑本函数（元素不重建）。 */
function renderCronTaskBlock(el: HTMLElement, preview: CronTaskPreview): void {
  const nodes: Node[] = [];
  const kv = document.createElement("dl");
  kv.className = "lumir-hp-cron-kv";
  const addRow = (label: CopyKey, value: string | undefined): void => {
    if (value === undefined || value === "") return;
    const dt = document.createElement("dt");
    dt.textContent = t(label);
    const dd = document.createElement("dd");
    dd.textContent = value;
    kv.append(dt, dd);
  };
  if (preview.op === "create") {
    addRow("D523", cronScheduleLabel(preview));
    addRow("D524", preview.days === undefined ? undefined : cronDaysLabel(preview.days));
    addRow(
      "D525",
      preview.delivery === undefined
        ? undefined
        : cronValueLabel(CRON_DELIVERY_COPY, preview.delivery),
    );
    addRow(
      "D526",
      preview.session === undefined
        ? undefined
        : cronValueLabel(CRON_SESSION_COPY, preview.session),
    );
    addRow("D527", preview.vault);
  } else if (preview.op === "confirm_script") {
    addRow("D528", preview.id);
    addRow("D527", preview.vault);
  } else {
    addRow("D528", preview.id);
    addRow("D523", preview.at);
  }
  const script = preview.script;
  if (script !== undefined) {
    addRow("D1507", script.name);
  }
  if (kv.childElementCount > 0) nodes.push(kv);
  if (script !== undefined) {
    // 卡内只放紧凑摘要（窄栏也看得清）；完整授权事项在「查看并确认」打开的宽预览里。
    nodes.push(renderScriptCompact(script));
    el.replaceChildren(...nodes);
    return;
  }
  if (preview.op === "create" && preview.prompt !== undefined && preview.prompt !== "") {
    const pre = document.createElement("pre");
    pre.className = "lumir-hp-argv lumir-hp-cron-prompt";
    pre.textContent = preview.prompt;
    nodes.push(pre);
  }
  // 注册日口径（design §8）：true / false 才有话可说，缺键（旧载荷）不伪造。小时级不以「今天」
  // 为粒度——D534/D535 是每日口径，小时级改读 D1476（不补跑已过点的时刻，从下一个符合条件
  // 的时刻开始）；每日与删除保持原样。
  const noteKey =
    preview.op === "remove"
      ? "D536"
      : preview.skip_today === undefined
        ? null
        : preview.every_hours !== undefined
          ? "D1476"
          : preview.skip_today === true
            ? "D534"
            : "D535";
  if (noteKey !== null) {
    const note = document.createElement("div");
    note.className = "lumir-hp-cron-note";
    note.textContent = t(noteKey);
    nodes.push(note);
  }
  el.replaceChildren(...nodes);
}

/** 撤卡 / 清面前关掉该卡挂着的模态预览（不留顶层残影与惰性页面）。 */
function closeScriptDialog(card: HTMLElement): void {
  const dialog = card.querySelector<HTMLDialogElement>(".lumir-hp-script-dialog");
  if (dialog?.open === true) dialog.close();
}

/** 卡内紧凑摘要：网络档（不受限时醒目）+ 可写目录数 + 「须先查看」提示。卡上没有采纳钮，
 *  采纳只在宽预览里（防窄栏误批准）。 */
function renderScriptCompact(script: ScriptTaskPreview): HTMLElement {
  const box = document.createElement("div");
  box.className = "lumir-hp-script-compact";
  const net = document.createElement("div");
  net.className = script.network === "offline" ? "lumir-hp-script-compact-net" : "lumir-hp-script-compact-net is-risk";
  net.textContent = script.network === "offline" ? t("D1546") : t("D1497");
  const dirs = document.createElement("div");
  dirs.className = "lumir-hp-script-compact-dirs";
  dirs.textContent = t("D1545", { count: script.write_dirs.length });
  const hint = document.createElement("div");
  hint.className = "lumir-hp-script-compact-hint";
  hint.textContent = script.invalid ? t("D1518") : t("D1547");
  box.append(net, dirs, hint);
  return box;
}

/** 宽预览的正文：任务要素键值 + 完整脚本块。与卡内同一份载荷；随语言重跑。 */
function renderScriptDetail(host: HTMLElement, preview: CronTaskPreview, script: ScriptTaskPreview): void {
  // 授权事项在前（打开即见），任务要素在后。
  const blocks = renderScriptBlock(host, script);
  const nodes: Node[] = blocks.slice(0, -1);
  const probe = document.createElement("div");
  renderCronTaskBlock(probe, { ...preview, script: undefined, prompt: undefined });
  nodes.push(...Array.from(probe.childNodes));
  const kv = document.createElement("dl");
  kv.className = "lumir-hp-cron-kv";
  const add = (label: CopyKey, value: string | undefined): void => {
    if (value === undefined || value === "") return;
    const dt = document.createElement("dt");
    dt.textContent = t(label);
    const dd = document.createElement("dd");
    dd.textContent = value;
    kv.append(dt, dd);
  };
  add("D1507", script.name);
  add("D1508", script.interpreter);
  add("D1509", script.args.length > 0 ? formatArgv(script.args) : undefined);
  add("D1510", script.timeout === undefined ? undefined : t("D1511", { seconds: script.timeout }));
  nodes.push(kv, blocks[blocks.length - 1]!);
  host.replaceChildren(...nodes);
}

/** 脚本任务批准块（change add-cron-script-executor-dec22，spec「脚本任务的批准卡呈现」四项）：
 *  能力清单（逐项标注是否运行时强制；不受限网络醒目警示，主机列表只作用途声明）→ 批准对象 →
 *  agent 说明（固定标注）→ 敏感命令提示（仅提示）→ 默认折叠的脚本全文（原生 <details>）。
 *  纯呈现：取值只来自批准载荷。随语言重跑时保留全文展开态。 */
function renderScriptBlock(host: HTMLElement, script: ScriptTaskPreview): Node[] {
  const wasOpen = host.querySelector<HTMLDetailsElement>(".lumir-hp-script-body")?.open ?? false;
  const nodes: Node[] = [];
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  if (script.invalid) {
    const bad = mk("div", "lumir-hp-script-invalid", t("D1518"));
    bad.setAttribute("role", "alert");
    nodes.push(bad);
  }
  // 能力清单
  const caps = mk("section", "lumir-hp-script-caps");
  caps.append(mk("div", "lumir-hp-script-head", t("D1491")));
  const list = mk("ul", "lumir-hp-script-cap-list");
  if (script.write_dirs.length === 0) {
    list.append(mk("li", "lumir-hp-script-cap is-enforced", t("D1494")));
  } else {
    for (const dir of script.write_dirs) {
      const li = mk("li", "lumir-hp-script-cap is-enforced");
      li.dataset.cap = "write";
      li.append(
        mk("span", "lumir-hp-script-cap-kind", t("D1492")),
        mk("code", "lumir-hp-script-cap-val", dir),
        mk("span", "lumir-hp-script-cap-tag", t("D1493")),
      );
      list.append(li);
    }
  }
  caps.append(list);
  // 可读范围（design §5.3）：读不收窄——本机大部分文件，不只本库；MUST NOT 承诺只读本库。
  const read = mk("div", "lumir-hp-script-cap");
  read.dataset.cap = "read";
  read.append(mk("span", "lumir-hp-script-cap-kind", t("D1541")), mk("span", "lumir-hp-script-cap-val", t("D1542")));
  caps.append(read);
  if (script.network === "offline") {
    const net = mk("div", "lumir-hp-script-net is-offline", t("D1496"));
    net.dataset.network = "offline";
    caps.append(net);
  } else {
    const risk = mk("div", "lumir-hp-script-risk");
    risk.dataset.network = "outbound_unrestricted";
    risk.append(mk("strong", "lumir-hp-script-risk-main", t("D1497")), mk("div", "lumir-hp-script-risk-sub", t("D1498")));
    if (script.net_hosts.length > 0) {
      risk.append(mk("div", "lumir-hp-script-hosts", t("D1499", { hosts: script.net_hosts.join(", ") })));
    }
    caps.append(risk);
  }
  nodes.push(caps);
  // 批准对象（重新确认时由宿主比对授权记录算好；创建卡缺 change 时即「新建」）
  const kind = script.change?.kind ?? "new";
  const subject = mk("section", "lumir-hp-script-subject");
  subject.dataset.kind = kind;
  subject.append(mk("div", "lumir-hp-script-head", t("D1512")));
  if (kind === "new") subject.append(mk("div", "lumir-hp-script-subject-item", t("D1513")));
  else if (kind === "content") subject.append(mk("div", "lumir-hp-script-subject-item", t("D1514")));
  else {
    subject.append(mk("div", "lumir-hp-script-subject-item", t("D1515")));
    const added = script.change?.added_write_dirs ?? [];
    if (added.length > 0) subject.append(mk("div", "lumir-hp-script-subject-item is-added", t("D1516", { dirs: added.join(", ") })));
    if (script.change?.network_from === "offline" && script.change.network_to === "outbound_unrestricted") {
      subject.append(mk("div", "lumir-hp-script-subject-item is-added is-risk", t("D1517")));
    }
  }
  nodes.push(subject);
  // agent 说明
  const explain = mk("section", "lumir-hp-script-explain");
  const head = mk("div", "lumir-hp-script-head", t("D1500"));
  head.append(mk("span", "lumir-hp-script-disclaimer", t("D1501")));
  explain.append(head, mk("div", "lumir-hp-script-explain-text", script.explanation === "" ? "—" : script.explanation));
  nodes.push(explain);
  // 敏感命令（仅提示）
  const scan = mk("section", "lumir-hp-script-scan");
  scan.dataset.status = script.scan.status;
  scan.append(mk("div", "lumir-hp-script-head", t("D1502")));
  if (script.scan.status === "failed") scan.append(mk("div", "lumir-hp-script-scan-note", t("D1504")));
  else if (script.scan.hits.length === 0) scan.append(mk("div", "lumir-hp-script-scan-note", t("D1503")));
  else {
    const ul = mk("ul", "lumir-hp-script-scan-list");
    for (const hit of script.scan.hits) ul.append(mk("li", "lumir-hp-script-hit", t("D1505", { line: hit.line, command: hit.command })));
    scan.append(ul);
  }
  nodes.push(scan);
  // 脚本全文：默认折叠（原生 details，可被页内查找命中）
  const details = mk("details", "lumir-hp-script-body");
  details.open = wasOpen;
  details.append(mk("summary", "lumir-hp-script-summary", t("D1506")), mk("pre", "lumir-hp-script-pre", script.body));
  nodes.push(details);
  return nodes;
}

/** 命令拆段时的连接符（长者在前：`&&` 必须先于 `&`、`||` 先于 `|` 命中）。 */
const COMMAND_CONNECTORS = ["&&", "||", "\r\n", "|", ";", "&", "\n"] as const;

function commandConnectorAt(text: string, index: number): string | null {
  for (const connector of COMMAND_CONNECTORS) {
    if (text.startsWith(connector, index)) return connector;
  }
  return null;
}

/**
 * 组合命令的呈现拆段（design §3.4 / §8：Alex「是否有可能在询问我的时候也把命令做排版上的
 * 格式化，让人工检查轻松一些」——`cmd1; cmd2 && cmd3`、管道、解释器 eval 是人工检查最费力
 * 的形态）。按连接符切行：**第一行不带连接符，其后每行以连接符起首**。
 *
 * 不变量：`segments.join("") === text`（逐字符无增减、无重排——拆段只是把同一串换行排版，
 * 批准人看到的仍是命令原文，这一条是「呈现层不改内容」的判据，单测钉死）。引号内的连接符
 * 同样拆：模型把复合命令塞进 `bash -c "…"` 单个参数正是最需要拆的一类。
 *
 * **纯呈现层，不参与判定**：分类 / 重定向 / 黑名单只看 argv（Rust 侧），本函数只在批准卡里
 * 决定怎么换行。
 */
export function splitCommandSegments(text: string): string[] {
  const segments: string[] = [];
  let current = "";
  let index = 0;
  while (index < text.length) {
    const connector = commandConnectorAt(text, index);
    if (connector !== null) {
      segments.push(current);
      current = connector;
      index += connector.length;
      continue;
    }
    current += text[index];
    index += 1;
  }
  segments.push(current);
  return segments;
}

/** ctx% 读数的高亮判据：越过（≥）警示阈值即高亮。阈值是配置值（`warn_ctx_pct`，缺省 85）；
 *  边界取高亮侧——读数是压缩行为的前瞻信号，85/85 时下一轮就会触发压缩，按「已越线」呈现。 */
export function usageOverWarn(ctxPct: number, warnPct: number): boolean {
  return ctxPct >= warnPct;
}

// ── usage 载荷的读数映射（M443，change harness-cache-metrics §5.3）────────────────
// 事件载荷与 `harness_state` 快照的 `usage` 字段**同一份键名与缺省口径**，只在这里映射一次
// （REVIEW.md 「同一语义两处真源」条：跨层同一条语义只应有一处产出）。缺键 / 非数值一律落 `null`——
// 「读不到」不等于「为 0」，回落单读数与气泡缺行都由消费方按 null 处理（REVIEW.md 「读不到当成空」条：
// 不许把「读不到」当「为空」下结论）。

/** usage 载荷映射出的读数（`null` = 该键缺失 / 非数值）。 */
export interface UsageReadings {
  /** 上下文窗口占用 %（最近一次请求）。 */
  ctx: number | null;
  /** 会话累计命中率（控制行主读数）。 */
  cacheSession: number | null;
  /** 本回合单回合命中率（M443；**M533 起无气泡消费点**——载荷投影保留）。 */
  cacheTurn: number | null;
  /** 本回合成因标注（后端判定值，前端只按值取文案；**M533 起无气泡消费点**）。 */
  cacheNote: "cold_start" | "block_dilution" | null;
  /** 本回合缓存写入 tokens（**M533 起无气泡消费点**）。 */
  cacheWrite: number | null;
  /** 本逻辑会话累计缓存写入 tokens（**M533 起无气泡消费点**）。 */
  cacheWriteSession: number | null;
  /** 最近一次请求的 input tokens（M526，气泡「上下文已用」绝对值）。 */
  inputTokens: number | null;
  /** 最近一次请求的 cached tokens（M526；**M533 起无气泡消费点**）。 */
  cachedTokens: number | null;
  /** 本逻辑会话累计 cached tokens（M526；**M533 起无气泡消费点**——命中率行只出百分比）。 */
  cachedTokensSession: number | null;
  /** ctx% 的分母（模型窗口；0 = 无上限值，气泡降级不显示百分比与上限）。 */
  contextWindow: number | null;
  /** 是否已有带 usage 的往返（M526：false ⇒ 从未发过请求，读数区整体隐藏）。 */
  hasUsage: boolean | null;
}

/** `usage` 载荷 → 读数（键名映射的唯一一处）。 */
export function usageReadings(payload: unknown): UsageReadings {
  const source =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  const number = (key: string): number | null => {
    const value = source?.[key];
    // 只认有限数值：`NaN` / `Infinity` 不是读数（渲染成「NaN%」比缺失更糟），落 null ⇒
    // 消费方走回落分支。
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const note = source?.cache_note;
  const hasUsage = source?.has_usage;
  return {
    ctx: number("ctx_pct"),
    cacheSession: number("cache_pct_session"),
    cacheTurn: number("cache_pct_turn"),
    cacheNote: note === "cold_start" || note === "block_dilution" ? note : null,
    cacheWrite: number("cache_write_tokens"),
    cacheWriteSession: number("cache_write_tokens_session"),
    inputTokens: number("input_tokens"),
    cachedTokens: number("cached_tokens"),
    cachedTokensSession: number("cached_tokens_session"),
    contextWindow: number("context_window"),
    // 只认真假两值：缺键 / 非布尔（旧后端载荷）落 null ⇒ 消费方维持旧行为（读数按 ctx 键呈现），
    // MUST NOT 把「读不到」当 false（那会让旧载荷的读数被整体隐藏）。
    hasUsage: typeof hasUsage === "boolean" ? hasUsage : null,
  };
}

// ── token 计数的人可读单位（M532）────────────────────────────────────────────────

/**
 * token 计数 → 人可读单位串（M532，Alex 原话「token 的最小单位是 k，如果超过 1000k，就升级
 * 成 m。让数字更加人可读好理解」）：≥1,000,000 走 `m`、≥1,000 走 `k`、不足 1,000 原值直出。
 * 千位以下直出是这条规则唯一的一处偏离：k 档在这个区间只会更难读也更不准（999 → `0.9k`、
 * 0 → `0k`），故「最小单位 k」只在 k 能如实表达时生效（口径原文见 openspec/specs/harness
 * 的气泡条款，边界由 tests/unit/harness-cache-metrics.test.ts 钉死）。
 *
 * 小数位**截断**到 0.1 档（不四舍五入）：读数偏小不会让人误判「离上限还有距离」或「命中更多」，
 * 同时 999,999 落在 `999.9k`、1,000,000 落在 `1m`——k 档永不出现「1000k」。末尾 `.0` 去掉
 * （`1k` 而非 `1.0k`）。非读数（负值 / 非有限数）原样透传：本函数不是读数来源，不编造也不吞掉。
 */
export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return String(tokens);
  if (tokens < 1_000) return String(Math.trunc(tokens));
  const useMega = tokens >= 1_000_000;
  // `tenths` = 0.1 档的整数个数（k 档每 100 tokens 记 0.1k、m 档每 100000 tokens 记 0.1m）——
  // 截断点直接落在整数上：999,999 → 9999 → `999.9k`、1,000,000 → 10 → `1m`。
  const tenths = Math.floor(tokens / (useMega ? 100_000 : 100));
  return `${(tenths / 10).toFixed(1).replace(/\.0$/, "")}${useMega ? "m" : "k"}`;
}

/** ctx hover 气泡的一行（纯模型层产出，M526：渲染面与单测同一处——行文本在此拼装，
 *  buildCtxPop 只负责落 DOM）。`cls` = 行的样式类（沿用 buildCtxPop 既有类名）。 */
export interface CtxPopRow {
  cls: string;
  text: string;
}

/** ctx hover 气泡行文本（M526 抽纯）：**行集 M533 精简为两行含义句 + 越线警示行**——
 *  ①usage 行（绝对值与上限在场 ⇒ tokens 形态 D463；上限为 0 ⇒ 无上限降级 D464；绝对值缺键
 *  （旧载荷）⇒ 百分比形态 D395）②会话缓存命中率行（只百分比，D465）③越线时警示句（D335）
 *  追加在最后（M378 起的追加行为与恒在末尾的行序不变）。本回合命中行 / 缓存写入行 / 成因句
 *  随 M533 退场（Alex 2026-10-16：「气泡内容太冗余了。只需要这些信息」）——本回合值与缓存写入
 *  仍进 wire 留存（`llm_response.usage`），只是不再上屏。
 *  M532：气泡内的 tokens 数字（只存在于 usage 行的已用 / 上限）过 `formatTokenCount`（k/m
 *  单位）——只换数字形态，在场 / 降级判定一行不动。
 *  数据纪律不变：MUST NOT 编造读数；`hasUsage === false`（从未发过请求）返回空行集
 *  （读数区整体隐藏是 applyUsage 的判定，这里是第二道防线）。 */
export function ctxPopRows(r: UsageReadings, warnPct: number): CtxPopRow[] {
  if (r.hasUsage === false || r.ctx === null) return [];
  const rows: CtxPopRow[] = [];
  // 第一行：上下文窗口占用。绝对值 + 上限在场 ⇒ tokens 形态；上限为 0（无上限值）⇒ 降级；
  // 绝对值缺键（旧载荷）⇒ 百分比形态（M378 原句）。
  if (r.inputTokens !== null && r.contextWindow !== null && r.contextWindow > 0) {
    rows.push({
      cls: "lumir-hp-ctxpop-meaning",
      text: t("D463", {
        used: formatTokenCount(r.inputTokens),
        limit: formatTokenCount(r.contextWindow),
        ctx: Math.round(r.ctx),
      }),
    });
  } else if (r.inputTokens !== null) {
    rows.push({
      cls: "lumir-hp-ctxpop-meaning",
      text: t("D464", { used: formatTokenCount(r.inputTokens) }),
    });
  } else {
    rows.push({
      cls: "lumir-hp-ctxpop-meaning",
      text: t("D395", { ctx: Math.round(r.ctx) }),
    });
  }
  // 第二行：会话缓存命中率（控制行主读数的含义句）。M533 起只出百分比——M526 的 tokens
  // 形态退场，D401 的百分比回落形态随之并入本条（一个口径一条串）。
  if (r.cacheSession !== null) {
    rows.push({
      cls: "lumir-hp-ctxpop-cache",
      text: t("D465", { cache: Math.round(r.cacheSession) }),
    });
  }
  if (usageOverWarn(r.ctx, warnPct)) {
    rows.push({
      cls: "lumir-hp-ctxpop-warn",
      text: t("D335", { warn: Math.round(warnPct) }),
    });
  }
  return rows;
}

// ── harness pane 内容字号（M378；M627 起由「一套字号」驱动）────────────────────
// 面板不自持字号档位：缩放比由装配层从**编辑器的那一套字号**算出（src/typography.ts 的
// textScaleRatio），面板只把比值施加到自己的字号阶梯（--lumir-hp-scale）。两个内容面的
// 基线字号不同（编辑器 15px 起、面板 --fs-ui 13px 起），共用的是缩放级而不是绝对值——⌘0
// 回到配置值时两处同时回各自的基线。纯函数 `nextFontSize` / `textScaleRatio` 在 typography.ts。

/** 消息 when 的相对时间（M351，change harness-pane-visual-fidelity design §4）：上屏打戳 →
 *  分档标签。「刚刚」复用 D100.1（同一语义单一真源），其余档经 Intl（formatRelative
 *  narrow 式，与 vault 切换器的 D100 族同一机制——narrow：zh「10秒前」贴合原型
 *  「12 秒前」（long 式会产出「10秒钟前」）、en「10s ago」，micro 字号紧凑位）。分档：「<10s 刚刚 / <60s N 秒前 / <60min N 分钟前 /
 *  <24h N 小时前 / 否则昨天」——会话是内存态、重启清空，更老的值实际上不出现，「昨天」
 *  已是兜底；时钟回拨（打戳在将来）clamp 进「刚刚」，不产出负数。 */
export function relativeWhen(at: number, now: number, lang: Language = currentLanguage()): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 10) return t("D100.1", undefined, lang);
  if (seconds < 60) return formatRelative(-seconds, "second", lang, "narrow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return formatRelative(-minutes, "minute", lang, "narrow");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatRelative(-hours, "hour", lang, "narrow");
  return formatRelative(-1, "day", lang, "narrow");
}

// ---------------------------------------------------------------------------
// 会话恢复选择器的纯模型层（M392，change reshape-harness-session-recording design §6.1）：
// 极简选择器——列表 + 点击恢复，无重命名 / 删除 / 搜索 / 分组（探针期完整形态不做）。
// 与上面几层同一条分层纪律：截断 / 清单解析 / 时间读数是纯函数（零 DOM 环境直接驱动，
// tests/unit/harness-session-picker.test.ts），DOM 只是渲染面。
// ---------------------------------------------------------------------------

/** 会话名截断长度（约 20 字）。截断口径的单一真源：标题栏会话名与恢复选择器的会话行
 *  共用（design §6.1：同一口径），按码点截断——emoji / CJK 都按 1 字计。 */
export const SESSION_NAME_MAX = 20;

/** 会话名上屏形态：超长按码点截断 + 「…」；不超原样返回（含首尾空白——名是用户原文，
 *  不改写）。 */
export function truncateSessionName(text: string, max: number = SESSION_NAME_MAX): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : text;
}

/** 会话名的素材优先级（change add-session-auto-naming，design D11）：有效标题 → 首条用户消息
 *  → null（调用方回落 D330「新会话」）。标题栏会话名与历史浮层行名共用这一处口径——前端
 *  MUST NOT 自行生成或猜测标题（标题值只来自后端读取）。 */
export function sessionNameSource(
  title: string | null | undefined,
  firstUserText: string | null | undefined,
): string | null {
  if (typeof title === "string" && title.trim() !== "") return title;
  if (typeof firstUserText === "string" && firstUserText.trim() !== "") return firstUserText;
  return null;
}

/**
 * 消息块序列 →「首条用户消息的原始问题文本」：第一个非空**段落**块的文字（XML 序列化前的原始
 * 输入——卡片与序列化标签不作名），空白折叠成单空格、去首尾空白；没有非空段落 → null。
 *
 * **同一语义的两层实现之一**（M662，change quote-pipeline-consistency-oct24）：后端读留存时
 * 只有 wire 文本（没有块结构），`src-tauri/src/harness.rs` 的 `first_paragraph_text` 按同一
 * 口径从 wire 反推。两侧共用 `tests/unit/fixtures/session-name-fallback.json` 的期望值
 * （本模块的 tests/unit/session-name-fallback.test.ts 与 harness.rs 的单测各读一遍）——
 * 跨语言两层共享不了代码，能共享的是同一份素材 + 同一组期望。
 *
 * 为什么这段口径重要：历史浮层行名与恢复会话都吃后端回落值，而标题事件到达时浮层里「当前
 * 会话」那行是按**上屏名**匹配改名的（`retitleOpenSessRows`）。两侧口径一致时旧名相等、
 * 改名命中；不一致时那行就停在旧名上（Alex 2026-10-24 现场：行里留着 `<quote file="…`）。
 */
export function firstUserTextOf(blocks: readonly ComposerBlock[]): string | null {
  const para = blocks.find((block) => block.kind === "paragraph" && block.text.trim() !== "");
  if (para === undefined || para.kind !== "paragraph") return null;
  return para.text.replace(/\s+/g, " ").trim();
}

/** 历史会话清单的一条（`harness_list_sessions` 的宽容提取结果；合同形状
 *  `SessionSummary` = { session_id, first_user_text, ts, title?, last_activity_ts? }，
 *  解析只认这五个键）。 */
export interface SessionEntry {
  /** `sessions/<vault 稳定 id>/<id>.jsonl` 的文件名（恢复命令的入参）。 */
  sessionId: string;
  /** 首条用户消息原文（会话名回落口径的数据源）；null = 无用户消息（回落 D330「新会话」）。 */
  firstUserText: string | null;
  /** 首行 `session_open` 信封的 unix 秒；null = 缺读数不伪造（时间不显示）。 */
  ts: number | null;
  /** 会话有效标题（change add-session-auto-naming，design D11）：后端 `SessionSummary.title`
   *  的唯一读取口径；null = 无标题记录（旧文件安静回落首条用户消息）。 */
  title: string | null;
  /** 该文件的最后活动时间（change rank-harness-sessions-by-last-activity-nov23）：
   *  后端沿 `restored_from` 链算好的 `last_activity_ts`；null = 链上与文件自身都没有可信
   *  信封 ts（行时间格退回 `ts`，两者皆空则不渲染）。 */
  lastActivityTs: number | null;
  /** 驻留会话的逻辑令牌（change harness-multisession-dec16）：非 null = 该行对应一个仍在内存里的
   *  会话（当前或后台），状态读数按它查会话账本；null = 纯历史文件行。 */
  sessionToken: number | null;
  /** 驻留会话此刻是否有轮次在途 / 排队 / 待批（重载后账本对账用）；缺键 = false。 */
  busy: boolean;
  /** 驻留会话的待批项数；缺键 = 0。 */
  waiting: number;
}

/**
 * `harness_list_sessions` 载荷的宽容解析（M392 + M395 合同 + change add-session-auto-naming 的
 * `title` + change rank-harness-sessions-by-last-activity-nov23 的 `last_activity_ts`）：string 先
 * JSON.parse，非数组 / 坏 JSON → 空清单（桩环境、M395 合并前的旧后端、读取失败不报错打断浮层）；
 * 逐项提取只认五个键——`session_id` 必须是非空字符串（缺 / 空串 / 非字符串的项丢弃，没有 id
 * 就无法恢复，留着也是死项）；`first_user_text` / `title` 缺 / null / 空白串 → null；
 * `ts` / `last_activity_ts` 缺 / 非数 / 非正 → null。
 *
 * 顺序：**原样保持后端数组序**。排序只在后端 `harness_list_sessions` 一处产生
 * （`last_activity_ts` 倒序 → 同值 session id 倒序 → 无值最后）；前端 MUST NOT 重排、
 * MUST NOT 维护第二份排序口径（REVIEW.md「同一语义两处真源」条）。
 */
export function sessionEntriesOf(payload: unknown): SessionEntry[] {
  let value: unknown = payload;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: SessionEntry[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.session_id !== "string" || rec.session_id === "") continue;
    const text = rec.first_user_text;
    const title = rec.title;
    const ts = rec.ts;
    const activity = rec.last_activity_ts;
    out.push({
      sessionId: rec.session_id,
      firstUserText: typeof text === "string" && text.trim() !== "" ? text : null,
      ts: typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts : null,
      title: typeof title === "string" && title.trim() !== "" ? title : null,
      lastActivityTs:
        typeof activity === "number" && Number.isFinite(activity) && activity > 0 ? activity : null,
      sessionToken: persistenceSessionTokenOf(rec.session_token),
      busy: rec.busy === true,
      waiting:
        typeof rec.waiting === "number" && Number.isFinite(rec.waiting) && rec.waiting > 0 ? rec.waiting : 0,
    });
  }
  return out;
}

/** 选择器行的时间读数（unix 秒）：同日给相对时间（「5 分钟前」，narrow 与消息 when 行
 *  同 formatter）；跨天 / 更老给短日期（与文档日期同 formatter，Intl 承载语言规则）。
 *  ts 为 null 时调用方不渲染时间格（sessionEntriesOf 已不伪造读数）。 */
export function sessionWhen(ts: number, now: number, lang: Language = currentLanguage()): string {
  const at = ts * 1000;
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return formatRelative(-seconds, "second", lang, "narrow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return formatRelative(-minutes, "minute", lang, "narrow");
  const hours = Math.floor(minutes / 60);
  if (hours < 24 && sameDay) return formatRelative(-hours, "hour", lang, "narrow");
  return formatDate(new Date(at), "short", lang);
}

/** 消息时间读数的形态（M460）：
 *  - `live` = 上屏打戳的消息（本轮刚发的）——沿用 M351 的分档（见 [`relativeWhen`]，含「刚刚」
 *    与「昨天」兜底），读数一定新；
 *  - `restored` = 恢复重放 / 快照重建的消息——读数来自留存，可以跨天甚至跨周，「昨天」对一周前
 *    的消息是错读数，故按 [`sessionWhen`] 同族口径：同日窄相对、跨天短日期。
 *  两种形态并存是刻意的：live 档的「刚刚」是 M351 定下的观感（sessionWhen 的 `0秒前` 更差），
 *  而 restored 档必须能表达「很久以前」。 */
export type WhenForm = "live" | "restored";

/** 消息 meta 行的时间读数文本（`· ` + 读数）：首绘与 30s 刷新 / 语言切换共用这一个出口——
 *  两处各算一次会让重绘与首绘漂（REVIEW.md 「同一语义两处真源」条）。 */
export function whenTextOf(
  at: number,
  now: number,
  form: WhenForm = "live",
  lang: Language = currentLanguage(),
): string {
  const body =
    form === "restored"
      ? sessionWhen(Math.floor(at / 1000), now, lang)
      : relativeWhen(at, now, lang);
  return `· ${body}`;
}

/** 消息底部操作行的时间读数（change harness-message-clock-dec17，Alex 2026-12-17 裁决）：
 *  绝对时刻 `MM-DD HH:mm`（24 小时制、本地时区）；与 now 不同年时前缀年份
 *  `YYYY-MM-DD HH:mm`。数字格式与语言无关，live / restored 两种来源同一形态。 */
export function messageClock(at: number, now: number): string {
  const d = new Date(at);
  const p2 = (n: number): string => String(n).padStart(2, "0");
  const md = `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}-${md}`;
}

/** 会话浮层取数结果（M442，`harness_list_sessions` 往返的三种终态）。 */
export type SessListOutcome =
  | { kind: "entries"; count: number; hasUsage?: boolean } // 取数成功，清单有 count 条
  | { kind: "empty"; hasUsage?: boolean } // 取数成功但清单为空
  | { kind: "failed" }; // 取数失败（后端不可用 / 命令未注册 / 读取报错）

/** 会话浮层的揭示决策（O5，合同 docs/specs/overlay-visibility.md）：取数结果 → 揭示与否 +
 *  是否给用户可感知反馈。纯函数——DOM 层（`buildSessList`）唯一消费点，单测矩阵直接驱动它。 */
export interface SessPopDecision {
  /** 是否揭示浮层——唯一前提是「内容已确认为非空」。 */
  visible: boolean;
  /** 是否给用户可感知反馈——空 / 失败路径 MUST NOT 静默（O5 的「不得静默」半边）。 */
  notify: boolean;
}

/**
 * 会话浮层揭示决策（M442）：**内容已确认为非空**才揭示；空清单与取数失败一律不揭示且需反馈。
 * 不变量（O5）：`visible` ⟹ 取数成功且 `count > 0`——「可见但无内容」的中间态因此不可达
 * （这正是 M442 现场：浮层先以空盒画出、IPC 往返后因空清单收起 = 「闪现即消失」）。
 */
export function sessPopDecision(outcome: SessListOutcome): SessPopDecision {
  // 内容 = 历史会话行 **或** 按需用量段（M822：会话聚合的入口在这里）；取数失败仍不揭示。
  const hasContent =
    outcome.kind !== "failed" &&
    ((outcome.kind === "entries" && outcome.count > 0) || outcome.hasUsage === true);
  return { visible: hasContent, notify: !hasContent };
}

/**
 * 可见态 → 两个 DOM 面（`hidden` 与 `aria-expanded`）。**两面 MUST 同源派生**（单一来源，
 * REVIEW.md 「同一语义两处真源」条）：分开写正是 M442 的形态——`aria-expanded` 按「展开意图」翻 true，而
 * 浮层因空清单实际未揭示，属性与真实可见态脱节。M442 起 `setSessPop` 的一切跃迁都经
 * `applySessPop` 这一个写入口，两面恒相等。
 */
export function sessPopDom(visible: boolean): { hidden: boolean; ariaExpanded: "true" | "false" } {
  return { hidden: !visible, ariaExpanded: visible ? "true" : "false" };
}

/**
 * 发送钮两态状态机（M347）：idle = 可发送；running = 处理中（钮面 = 停止态，点击走
 * 停止钩子）；stopping = 停止已请求、等后端终态（连点幂等——第二次 stop-clicked 被吞，
 * 停止钩子不会重复发出）。终态统一经 finished 收口回 idle（done 与 error 都是
 * 「这一轮结束了」——事件层已把两者导向同一出口，机器因此不需要区分）。
 */
export type SendPhase = "idle" | "running" | "stopping";
export type SendEvent = { type: "sent" } | { type: "stop-clicked" } | { type: "finished" };
export function reduceSendPhase(phase: SendPhase, event: SendEvent): SendPhase {
  switch (event.type) {
    case "sent":
      // 忙时重复发送被 busy 协议挡在门外（机器不前移，调用方的相位检查是第一道闸）。
      return phase === "idle" ? "running" : phase;
    case "stop-clicked":
      return phase === "running" ? "stopping" : phase;
    case "finished":
      return "idle";
  }
}

// ---------------------------------------------------------------------------
// 思考块 + 思考程度的纯模型层（M363，change add-harness-thinking-display-and-effort
// 的面板半边；档位 / reasoning_chunk 事件 / thinking 快照字段的契约 = M362 的 core 半边）。
// 与上面几层同一条分层纪律：累加 / 时长 / 档位读数判定是纯函数（零 DOM 环境直接驱动，
// tests/unit/harness-thinking.test.ts），DOM 只是渲染面。
// ---------------------------------------------------------------------------

/** 思考程度三档（与 src/bindings/ThinkingEffort.ts 同值域的运行期可遍历表——ts-rs 联合
 *  类型只是编译期别名，浮层渲染与快照解析要一份闭集合；取值校验在 Rust 侧完成）。 */
export const THINKING_EFFORTS = ["low", "high", "max"] as const;

/** 一块思考的累计数据（reasoning_chunk 事件的累加面）。 */
export interface ThinkingBlock {
  /** 块序号（后端 reasoning_block 计数，0 起；工具循环多轮 = 多块，序号从前到后递增）。 */
  index: number;
  /** 块文本：同 index 的多个分片按到达序拼接。 */
  text: string;
  /** 块首分片的墙钟（epoch ms）——时长起点。 */
  startedAt: number;
  /** 末分片的墙钟——时长终点；轮次结束不再有新分片，读数因此定格。 */
  lastAt: number;
}

/**
 * reasoning_chunk → 思考块序列的累加器：同 index 的分片并进同一块（text 追加、lastAt
 * 前进到新分片的到达时刻）；新 index 开新块、按块序号序插入（防御乱序到达——后端
 * 按序发出，前端排序是渲染序的兜底，不是第二真源）。返回落入的那块（新建或更新）。
 */
export function accumulateThinkingBlock(
  blocks: readonly ThinkingBlock[],
  index: number,
  text: string,
  at: number,
): { blocks: ThinkingBlock[]; block: ThinkingBlock } {
  const existing = blocks.find((b) => b.index === index);
  if (existing !== undefined) {
    const next: ThinkingBlock = { ...existing, text: existing.text + text, lastAt: at };
    return { blocks: blocks.map((b) => (b.index === index ? next : b)), block: next };
  }
  const block: ThinkingBlock = { index, text, startedAt: at, lastAt: at };
  return { blocks: [...blocks, block].sort((a, b) => a.index - b.index), block };
}

/** 思考块时长（秒）：块首分片到末分片的墙钟差，四舍五入、不为负。前端计时（core 不引入
 *  计时状态，M362）——流式期间随时长分片到达前进，轮次结束自然定格。 */
export function thinkingDurationSec(block: ThinkingBlock): number {
  return Math.max(0, Math.round((block.lastAt - block.startedAt) / 1000));
}

/** 思考块折叠行文案（D388）：chevron + 「思考过程 · N 秒」。时长是数据读数，模板整串走表。 */
export function thinkingHeadText(block: ThinkingBlock, lang: Language = currentLanguage()): string {
  return t("D388", { sec: thinkingDurationSec(block) }, lang);
}

/** 思考程度档位名的上屏形态：后端给的是小写原词（"low"/"high"/"max"，绑定序列化即原词），
 *  档位名是专有名词（Alex 2026-10-06 裁决：zh/en 均英文原文），上屏首字母大写。 */
export function effortLabel(level: string): string {
  return level === "" ? level : level.charAt(0).toUpperCase() + level.slice(1);
}

/**
 * `harness_state` 快照 `thinking` 字段的宽容提取（M362 契约：`{level, supported}`）：
 * - 缺字段 / 形状不对 → null——桩环境、旧后端不伪造读数，思考 chip 按模型 chip 同纪律隐藏；
 * - level 不是三档之一 → 同样 null（闭集合纪律：前端不猜档位）；
 * - supported 严格取 true（缺键 = 不支持——置灰是安全侧：宁可禁用一个能调的模型，
 *   也不对一个不支持的模型放行）。
 *
 * 空态（无会话）快照也带本字段（Rust 侧 `StateSnapshot::empty` 同形，supported 按当前
 * provider + model 现算），chip 空态照显。
 */
export function thinkingStateOf(snapshot: unknown): { level: string; supported: boolean } | null {
  if (typeof snapshot !== "object" || snapshot === null) return null;
  const thinking = (snapshot as { thinking?: unknown }).thinking;
  if (typeof thinking !== "object" || thinking === null) return null;
  const level = (thinking as { level?: unknown }).level;
  if (typeof level !== "string" || !(THINKING_EFFORTS as readonly string[]).includes(level)) {
    return null;
  }
  return { level, supported: (thinking as { supported?: unknown }).supported === true };
}

// ---------------------------------------------------------------------------
// 工具行终态摘要 + 快照恢复记录的纯判定（M368）。真源与合同：
//   - 终态摘要的形状（成功 = 调用参数摘要、失败 = `状态 · 错误码: 消息`）由 core 决定
//     （src-tauri/src/harness/turn.rs 的 handle_call 与 summarize_args / summarize_result），
//     面板持久化的那份与 live `started` 事件的那份同源（M367）；
//   - 空正文 assistant 记录的形状与「不再落」的合同见 openspec/specs/harness/spec.md
//     「消息呈现」的「工具轮快照保真」场景（M367 落在 core 侧，这里的判定是**旧快照防御**）。
// 与上面几层同一条分层纪律：判定是纯函数（零 DOM 环境直接驱动，
// tests/unit/harness-restore.test.ts），DOM 只是渲染面。
// ---------------------------------------------------------------------------

/**
 * `done` 事件里**失败摘要**的形状：core 的 `summarize_result` 失败分支固定为
 * `{细分状态} · {错误码}: {消息}`（turn.rs：状态是 denied / rejected / error，
 * 错误码是 ASCII 码字，分隔符是中点 U+00B7）。
 *
 * 前端判成功/失败时**只认失败这一侧的形状**，不认识成功侧的文案：成功时 core 发的是它自己的
 * 固定串，而真正有信息量的**参数摘要**在 live 路径只由 `started` 事件携带（与面板持久化的
 * 那份同源，M367）——「`done` 的摘要不是失败形状」即「这次调用成功」。
 *
 * 形状（而非固定状态词清单）是有意的：core 将来加细分状态时前端不用同批改；认不出的摘要
 * （桩环境 / 视觉场景直接 fire 的自定义摘要）走「不是失败」那一支——不伪造、不吞信息。
 *
 * 这是跨层字符串耦合（REVIEW.md 「同一语义两处真源」条的口味，同族：前端认 core 的摘要格式）。根治办法是
 * core 把 live `done` 事件的 summary 也换成持久化的那份（成功 = 参数摘要），前端零判定；
 * 已作为后续项上报，未落之前先在这里判定一次，不各算一份摘要。
 */
const TOOL_FAILED_SUMMARY = /^[a-z]+ · [a-z0-9_]+: /;

const WEB_TOOL_NAMES = new Set(["web_search", "web_fetch"]);

/**
 * Web 失败行的尾注：live 摘要带 `error · ` / `denied · ` 状态前缀，恢复路径的
 * `failureTextOf` 不带——两者同形是 change compact-web-search-result-summary-nov26 的合同
 * （稳定错误码 + 人话原因直接可见，不显示条数 / 大小）。非 Web 工具逐字不变。
 */
function webFailureTail(name: string, summary: string): string {
  return WEB_TOOL_NAMES.has(name) ? summary.replace(/^(?:error|denied|rejected) · /, "") : summary;
}

/** 恢复行的 Web 参数格：持久化完整输入 → 审计投影 → 参数摘要（纯 query / URL / JSON）。
 *  失败摘要（`状态 · code: message`）不是参数，`toolArgsText` 会返回空串——旧记录因此安全
 *  降级为空，MUST NOT 把错误原因抄进参数格。 */
function restoredWebArgsText(
  name: string,
  summary: string,
  input: WebPanelInput | undefined,
  audit: WebAuditMetadata | undefined,
): string {
  if (!WEB_TOOL_NAMES.has(name)) return toolArgsText(name, summary);
  const web = webInputText(input, audit);
  return web !== "" ? web : toolArgsText(name, summary);
}

/** 乱序 live done 的参数格：优先用同一 done 事件里的 Web 审计输入（含完整 query / URL），
 *  没有再按严格摘要口径回落。非 Web 工具行为不变。 */
function doneWebArgsText(
  name: string,
  summary: string,
  audit: WebAuditMetadata | undefined,
): string {
  if (WEB_TOOL_NAMES.has(name)) {
    const web = webInputText(undefined, audit);
    if (web !== "") return web;
  }
  return humanizeToolArgsStrict(name, summary);
}

/**
 * 快照恢复路径上一条 assistant 记录的正文：缺 `text` / 非字符串 / 空白串 → `null`
 * （MUST NOT 渲染）。模型只发工具调用、无正文的轮次在 M367 之前会落一条 `text: Some("")`
 * 的面板记录，渲染出来就是「只有角色 meta 行、body 为空」的空气泡（Alex 2026-10-07 现场
 * 「连续出现 Agent · 19m ago 的字样」）。core 侧 M367 起不再落这类记录（新快照由它根治），
 * 这里是**旧快照的防御**：面板消息活在 core 内存里，升级前起的会话在重载 / 切 vault 回来时
 * 仍可能带它回来——渲染面要能吃掉这个形状。
 *
 * `trim()` 而非 `=== ""`：空白正文经 Markdown 渲染后同样是空 body，光秃 who 行照旧。
 */
export function restoredAssistantText(record: unknown): string | null {
  if (typeof record !== "object" || record === null) return null;
  const text = (record as { text?: unknown }).text;
  if (typeof text !== "string") return null;
  return text.trim() === "" ? null : text;
}

/**
 * 恢复路径上一条 assistant 记录的思考展示文本（M398，`PanelMessage.reasoning`）：缺字段 /
 * 非字符串 / 空白串 → `null`（无 reasoning 明文就不建思考块，不伪造）。core 侧只在 wire 的
 * reasoning 回放项取得到**明文**时才带值（kimi 的不透明 `encrypted_content` 项取不到 → 缺席），
 * 故这里与 [`restoredAssistantText`] 同口径宽容判空。空白串经思考块渲染后是空 body，一并跳过。
 */
export function restoredReasoningText(record: unknown): string | null {
  if (typeof record !== "object" || record === null) return null;
  const reasoning = (record as { reasoning?: unknown }).reasoning;
  if (typeof reasoning !== "string") return null;
  return reasoning.trim() === "" ? null : reasoning;
}

// ---------------------------------------------------------------------------
// 工具行摘要人话化 + argv 拼接 + 拒绝原因提取的纯函数层（M406，harness 面板改进批次）。
// 数据口径：`started` 事件的 summary 来自 core 的 `summarize_args`
// （src-tauri/src/harness/turn.rs 是单一真源，MUST NOT 前端另算一份参数）。它**不是**
// 「参数 JSON 原文」一种形态——M528 起非 cli 工具与解析失败仍回落原文截断，而 cli_run
// 的摘要是 core 拼好的**成品人话文本**（`command + args`，命令恒在最前、超长只截拼接串），
// 因为 arguments 的键序由模型现写、原文截断会把排在 `args` 后面的 `command` 切掉。
// 故这一层是**双形态消费方**：先按工具名做展示层提取（JSON 路径，见下），取不到就按原文
// 上屏（正好是 core 那份成品）——两种形态都可能在，判据见 [`humanizeToolArgs`] 与
// [`toolArgsText`]（后者是「参数格取哪一份」的取值口径）。
// 人话化是**展示层提取**（按工具名取关键参数：cli_run=完整命令、vault_*=路径、
// vault_search=查询词、skill_load / explicit_skill=技能名），截断 / 非 JSON / 未知工具一律回落原文，
// 不伪造。gated 调用的完整参数在 approval_request 载荷里（argv 数组 / diff 头文件名），
// 到达后取代截断摘要。与上面几层同一条分层纪律：纯函数零 DOM（tests/unit 直接驱动）。
// ---------------------------------------------------------------------------

/** argv → 单行命令文本（纯展示拼接）：含空白或引号的参数加双引号，内层 " 与 \ 转义。 */
export function formatArgv(argv: readonly string[]): string {
  return argv
    .map((arg) =>
      /[\s"']/.test(arg) ? `"${arg.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : arg,
    )
    .join(" ");
}

/** 从解析后的工具参数 JSON 提取关键参数（工具参数 schema 的单一真源在 core 的 tools.rs）。
 *  取不到 → null（调用方回落原文）。 */
function keyArgOf(name: string, args: Record<string, unknown>): string | null {
  switch (name) {
    case "cli_run": {
      const command = typeof args.command === "string" ? args.command : "";
      if (command === "") return null;
      const rest = Array.isArray(args.args)
        ? args.args.filter((a): a is string => typeof a === "string")
        : [];
      return formatArgv([command, ...rest]);
    }
    case "vault_read":
    case "vault_create":
    case "vault_patch":
    case "vault_delete":
      return typeof args.path === "string" && args.path !== "" ? args.path : null;
    case "vault_move": {
      // 移动 = 「源 → 目标」路径对（与批准预览的路径对同口径，M414；缺任一段回落原文）。
      const from = args.path;
      const to = args.new_path;
      if (typeof from !== "string" || from === "" || typeof to !== "string" || to === "") return null;
      return `${from} → ${to}`; // i18n-exempt: glyph（路径对的连接箭头，非文案）
    }
    case "vault_list":
      return typeof args.path === "string" && args.path !== "" ? args.path : "/";
    case "vault_search":
      return typeof args.query === "string" && args.query !== "" ? args.query : null;
    // Web 工具只上屏纯 query / URL（change compact-web-search-result-summary-nov26）：
    // 旧快照的 summary 仍是 arguments JSON，默认参数（count / need_content）不进 running 行。
    case "web_search":
      return typeof args.query === "string" && args.query !== "" ? args.query : null;
    case "web_fetch":
      return typeof args.url === "string" && args.url !== "" ? args.url : null;
    case "skill_load":
      return typeof args.name === "string" && args.name !== "" ? args.name : null;
    // 显式 Skill 痕迹（change add-explicit-skill-trace-nov26）：痕迹行的参数摘要恒为
    // {"name": <技能名>}（成功与失败同一形态）；工具名与模型自主的 skill_load 区分。
    case "explicit_skill":
      return typeof args.name === "string" && args.name !== "" ? args.name : null;
    default:
      return null;
  }
}

/** started / done 事件 summary 的人话化（见段头注释）：JSON 参数按工具名提取关键参数；
 *  截断串 / 非 JSON / 未知工具 / 缺关键字段 → 原文返回（不伪造、不吞信息）。 */
export function humanizeToolArgs(name: string, summary: string): string {
  if (summary === "") return "";
  const strict = humanizeToolArgsStrict(name, summary);
  return strict !== "" ? strict : summary;
}

/** 严格版人话化：只在 JSON 完整且关键参数取得到时返回值，否则 ""（调用方据此判「这份 summary
 *  里取不出关键参数」——如持久化失败摘要、恢复路径拒绝行的 args 格留空）。
 *
 *  **`""` 不等于「它不是参数摘要」（M528 r1）**：core 的成品人话摘要（cli_run = `command + args`）
 *  也不是 JSON，严格版照旧取空。凡「这份 summary 就是参数那一份、要把该显示的取出来」的地方，
 *  走 [`toolArgsText`]（判据是「不是失败形状」，不是「是 JSON」）——改用严格版会让成品摘要
 *  那一格整格空掉（r1 P1-1 的现场）。 */
export function humanizeToolArgsStrict(name: string, summary: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(summary);
  } catch {
    return ""; // 80 字截断的 JSON 半边、持久化失败摘要、桩环境的自定义摘要
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return "";
  return keyArgOf(name, parsed as Record<string, unknown>) ?? "";
}

/**
 * 工具行**参数格**的文本（M528）：这份 summary 是 core 给的参数摘要时取出该显示的那串，
 * 不是参数（失败摘要 / 空）时返回 ""（参数格留空）。
 *
 * 为什么不能直接用 [`humanizeToolArgsStrict`]：M528 起 core 的 `summarize_args` 直接给出
 * **成品**人话摘要（cli_run = `command + args` 拼接，命令恒在最前），summary 不再是 JSON——
 * 严格版会把「不是 JSON」一律判成「没有参数」，参数格（含恢复路径的「已采纳」行）就此空掉。
 * 故这里的判据是「**不是失败形状**」而非「是 JSON」：失败摘要（`状态 · 错误码: 消息`）不是
 * 参数，其余一律交给 [`humanizeToolArgs`]——它先试 JSON（旧快照 / 非 cli 工具仍是 JSON），
 * 取不到就按原文上屏（正好是 core 那份成品）。
 */
export function toolArgsText(name: string, summary: string): string {
  if (summary === "" || TOOL_FAILED_SUMMARY.test(summary)) return "";
  return humanizeToolArgs(name, summary);
}

/**
 * 显式 Skill 痕迹行的**成功终态词**（change add-explicit-skill-trace-nov26 评审 P1-1）：
 * 痕迹行必须有**可见且 AX 可读**的终态，不能只靠 `aria-hidden` 的勾图标（图标是纯装饰，
 * 读屏与文本判据都读不到）。失败侧已由失败尾注承担，这里只补成功侧；其余工具行保持既有
 * 三段式（成功不加尾注）。live 与恢复两条路径共用本函数，两侧不会各写一套终态词。
 */
export function explicitSkillSuccessTail(
  name: string,
  failed: boolean,
): string | undefined {
  return !failed && name === "explicit_skill" ? t("D1029") : undefined;
}

/** unified diff 的文件名（core diff.rs 头两行 `--- a/{path}` / `+++ b/{path}`；取不到 → null）。 */
export function diffPathOf(diff: string): string | null {
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) return line.slice("+++ b/".length);
  }
  return null;
}

/** 恢复路径的批准闸决定（M414，M413 契约的消费点）：tool 面板记录的 `decision` 字段——
 *  **只有进过批准闸的调用**带它（approved / rejected），allow / deny / 重定向路径没有批准
 *  动作、字段缺席。旧快照的兜底读法是 `status === "rejected"`（那条路径上拒绝是 status 而
 *  非 decision）。返回值 = 该工具行在恢复渲染里的终态；null = 未进过闸（成功 / 失败行各走
 *  原判据）。 */
export function restoredApprovalOutcome(record: unknown): "approved" | "rejected" | null {
  if (typeof record !== "object" || record === null) return null;
  const decision = (record as { decision?: unknown }).decision;
  if (decision === "approved") return "approved";
  if (decision === "rejected") return "rejected";
  return (record as { status?: unknown }).status === "rejected" ? "rejected" : null;
}

/** 恢复路径的拒绝原因（M406）：tool 面板记录的 text 是工具输出 JSON——approval_rejected
 *  的 message 即用户拒绝原因全文（summary 里那份被 80 字截断，不取）。形状不符 → null
 *  （不伪造原因行）。 */
export function rejectedReasonOf(record: unknown): string | null {
  if (typeof record !== "object" || record === null) return null;
  const text = (record as { text?: unknown }).text;
  if (typeof text !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const out = value as { code?: unknown; message?: unknown };
  if (out.code === "approval_rejected" && typeof out.message === "string" && out.message.trim() !== "") {
    return out.message;
  }
  return null;
}

/** 恢复路径的失败详情（M406）：tool 面板记录的 text 是工具输出 JSON——denied / error
 *  终态行尾注用 `{code}: {message}` 全文（summary 里那份被 80 字截断，不取）。输出非
 *  失败形状 → null（不伪造尾注）。 */
export function failureTextOf(record: unknown): string | null {
  if (typeof record !== "object" || record === null) return null;
  const text = (record as { text?: unknown }).text;
  if (typeof text !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const out = value as { ok?: unknown; code?: unknown; message?: unknown };
  if (out.ok !== false || typeof out.code !== "string") return null;
  const message = typeof out.message === "string" ? out.message : "";
  return message === "" ? out.code : `${out.code}: ${message}`;
}

/** gated 调用批准载荷的关键参数全文（行内人话化的「完整版」数据源）：cli_run = argv 拼接；
 *  写工具 = diff 头文件名；调度工具 = `id` + 调度要素标签（`at` 或小时级「每 N 小时（自 HH:MM 起）」
 *  ——与卡内频率同源；id 即通知标题，必须在行上看得见）；都无 → ""。 */
export function approvalArgsText(request: {
  diff?: string | undefined;
  argv?: readonly string[] | undefined;
  cronTask?: CronTaskPreview | undefined;
  policyChange?: PolicyChangePreview | undefined;
  web?: WebApprovalPayload | undefined;
}): string {
  if (request.web?.operation === "search") return request.web.query ?? "";
  if (request.web?.operation === "fetch") return request.web.url ?? "";
  if (request.argv !== undefined) return formatArgv(request.argv);
  if (request.diff !== undefined) return diffPathOf(request.diff) ?? "";
  if (request.cronTask !== undefined) {
    const { id, script } = request.cronTask;
    const schedule = cronScheduleLabel(request.cronTask);
    const base = schedule !== undefined ? `${id} ${schedule}` : id;
    if (script === undefined) return base;
    // 脚本任务：行内摘要带脚本名；网络不受限（含载荷不全按宁严处理）时加醒目后缀，与卡内同源。
    const named = script.name !== "" ? `${base} ${script.name}` : base;
    return script.network === "outbound_unrestricted" ? `${named} · ${t("D1519")}` : named;
  }
  // 策略变更：行上给出增删的模式（`+finance/ -people/`），与批准卡逐条列表同源。
  if (request.policyChange !== undefined) {
    return request.policyChange.changes
      .map((change) => {
        if (isPolicySettingEntry(change)) return change.key;
        if (isPolicySwitchEntry(change)) return `${change.op === "set_tier" ? "tier" : "sandbox"}=${change.to}`;
        const sign = change.op === "add" || change.op === "add_grant" || change.op === "add_command" ? "+" : "-";
        return `${sign}${"path" in change ? change.path : change.pattern}`;
      })
      .join(" ");
  }
  return "";
}

/** 工具行的路径目标（change harness-path-link）：从 summary 的结构化参数里取，解析失败
 *  （含 80 字截断的摘要）→ 空。MUST NOT 对展示文本做路径正则——卡片上的命令 / 截断 JSON
 *  不冒充路径。 */
function toolPathTargetsOf(name: string, summary: string): ToolPathTarget[] {
  return toolPathTargets(name, parseToolArgs(summary));
}

/** 批准卡的路径目标：只有 diff 头（写类工具）提供文件名；argv（cli_run）不产路径目标。 */
function approvalPathTargets(request: { diff?: string | undefined }): ToolPathTarget[] {
  if (request.diff === undefined) return [];
  const path = diffPathOf(request.diff);
  return path !== null && isWellFormedVaultPath(path) ? [{ path }] : [];
}



// ---------------------------------------------------------------------------
// Markdown → DOM（零 XSS：纯 DOM API + textContent；解析器 = @lezer/markdown 的 GFM 配置）
// ---------------------------------------------------------------------------

const mdParser = commonmarkParser.configure([GFM]);

/** @lezer/common 不是直接依赖，SyntaxNode 类型从解析器返回值派生。 */
type MdSyntaxNode = ReturnType<typeof mdParser.parse>["topNode"];

/** 不产出的节点：各类「标记」（** 的星号、代码围栏的 ```、链接的 []()、引用的 > 等）与
 *  链接定义行。它们是有名子节点，跳过即可；节点之间的纯文本由间隙填充承担（见
 *  renderInlineChildren——lezer 不给纯文本包节点，有名子节点之间的区间就是文本）。
 *  **`URL` 不在此列**（M460）：裸 URL 是 GFM 产出的**顶层节点**（段落、表格 cell 里都是），
 *  跳过它等于把消息里的 URL 整段吃掉；它在 `Link` / `Autolink` **之下**时仍须跳过（那是
 *  `[文字](url)` 括号里那段，由宿主分支取作 href），该区分见 renderInlineNode 的 URL 分支。 */
const SKIP_NODES = new Set([
  "EmphasisMark",
  "CodeMark",
  "StrikethroughMark",
  "LinkMark",
  "LinkTitle",
  "HeaderMark",
  "QuoteMark",
  "ListMark",
  "LinkReference",
  "Comment",
]);

function textOf(doc: string, node: MdSyntaxNode): string {
  return doc.slice(node.from, node.to);
}

/** 路径链接化的渲染上下文（change harness-path-link；目录目标见 change harness-dir-link）：
 *  单参透传，不引入模块级可变状态——流式尾块每帧重渲、单测并行，模块状态会让两次渲染互相污染。
 *  `isFile` / `isDir` 是**唯一判据**（文件索引 / 文件树目录模型），`openFile` / `revealDir`
 *  是两条互不相同的落点：前者打开文档，后者只在左栏定位。 */
export interface PathLinkRenderContext extends PathTargetIndex {
  openFile(path: string, line?: number, lineEnd?: number): void;
  revealDir(path: string): void;
  /** 行号简写的绑定游标（change harness-path-shorthand-jan01）：**每条消息一份**，记文档序上最近一个
   *  正文文件链接。缺省时 `renderMarkdownInto` 为这一次渲染新建一份（单次渲染 = 一条消息）。 */
  cursor?: PathLinkCursor;
}

/** 行号简写的绑定游标：只由正文文件链接推进（目录、工具卡片、代码块、锚内文本都不推进）。 */
export interface PathLinkCursor {
  lastFile: string | null;
}

/** 一次点击的目标：路径 + 类型（目录不带行号）。`lineEnd` 是闭区间止行（单行 / 行列形态等于
 *  `line`）；只有正文候选带它——工具卡片目标没有行范围，因此点击卡片不产生行高亮
 *（change add-path-line-target-highlight-nov02）。 */
interface PathLinkTarget {
  path: string;
  kind: "file" | "dir";
  line?: number;
  lineEnd?: number;
}

/** 路径链接元素 → 它的激活函数（同一个出口：`ctx.openFile` / `ctx.revealDir`）。表格全屏快照是深克隆、
 *  不带监听；克隆时按同构配对把克隆元素映射回这里（change align-snapshot-link-activation-dec11），
 *  遮罩根的委托监听因此走与面板正文**同一个**出口，快照侧不重判文件 / 目录。 */
const pathLinkActivators = new WeakMap<HTMLElement, () => void>();
/** 克隆元素 → 其源路径链接的激活函数（见 harnessSnapshotActivation.decorate）。 */
const snapshotPathActivators = new WeakMap<HTMLElement, () => void>();
const SNAPSHOT_HREF_ATTR = "data-lumir-href";

/** 可点路径元素：button 而非 `<a href>`——不引入 webview 的默认导航与中键点击路径；可聚焦、
 *  Enter 触发；可见文本与 title 逐字等于模型原文（含行号后缀 / 目录引用的尾斜杠）。候选来自
 *  模型输出，这里只持有已通过索引校验的目标，落点交给装配层（面板不拼路径、不判文件系统）。 */
function createPathLinkEl(
  text: string,
  target: PathLinkTarget,
  ctx: PathLinkRenderContext,
  body?: BodyPathLinkDisplay,
): HTMLElement {
  const activate = (): void => {
    if (target.kind === "dir") ctx.revealDir(target.path);
    else ctx.openFile(target.path, target.line, target.lineEnd);
  };
  const el = document.createElement("button");
  el.type = "button";
  el.className = "lumir-hp-pathlink";
  // 只读面的键盘路径（ADR 0010 第 4 条）：<button> 本就可聚焦，仍显式写出，不依赖元素类型的默认。
  el.tabIndex = 0;
  el.textContent = text;
  el.title = text;
  if (body !== undefined) applyBodyDisplay(el, body);
  // 焦点留在发起点击的 harness composer（change harness-path-link-keep-position-nov23）：路径
  // 元素是 `<button>`，鼠标按下会先把它聚焦，`click` 阶段的 `preventDefault()` 救不回来。
  // 因此按钮级拦下 mousedown 的默认行为（不 `stopPropagation`、MUST NOT 挂容器级监听——
  // REVIEW.md「标题栏 preventDefault」条的同族纪律：容器级 mousedown preventDefault 曾静默
  // 打断窗口拖拽）。`click` 与 Enter 两条激活路径保持不变。
  pathLinkActivators.set(el, activate);
  // 按下记录只存坐标（位移判据用）；preventDefault 保持元素级（见上）。
  let press: ElementPress | null = null;
  el.addEventListener("mousedown", (event) => {
    press = elementPressOf(event);
    event.preventDefault();
  });
  el.addEventListener("click", (event) => {
    event.preventDefault();
    const start = press;
    press = null;
    // 修饰键 / 位移 / 非主键 / 键盘合成 click 一律走共用判据（src/pointer-gesture.ts）：⌃-点击让回系统次级点击、
    // ⇧ / ⌥-点击与元素内拖拽让回原生选区，MUST NOT 激活；路径链接没有菜单，⌘-点击与普通点击同结果。
    if (elementClickOutcome(start, elementReleaseOf(event)) === "ignore") return;
    activate();
  });
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    // 无修饰 Enter 与 ⌘⏎ 激活；⌥⏎ / ⌃⏎ / ⇧⏎ 不打开文件——路径链接不是 ↗︎ 类，⌥⏎ 不消费。
    // 一律 preventDefault：免得 <button> 的原生 Enter 激活把带修饰的按键变成一次点击，也让窗口级分发器让路
    // （它的 link.actions 只认编辑器光标）。
    event.preventDefault();
    const outcome = elementKeyOutcome(event);
    if (outcome === "plain" || outcome === "cmd") activate();
  });
  return el;
}

/** 正文路径链接的显示口径（change harness-path-shorthand-jan01）：可见文本短、悬停 / 读屏 / 复制完整。
 *  - `path` 在场 = 参与短名计算的文件 / 目录链接（可见文本 = 短名 + `rest`，`rest` 是原文的行号后缀或尾斜杠）；
 *  - `path` 缺省 = 行号简写（可见文本保持原文，如 `:16`）。
 *  `full` = 完整 vault 相对路径 + 原文后缀，悬停提示、可访问名与复制都用它。 */
interface BodyPathLinkDisplay {
  full: string;
  path?: string;
  rest?: string;
  kind?: PathLinkTarget["kind"];
}

function applyBodyDisplay(el: HTMLElement, body: BodyPathLinkDisplay): void {
  el.title = body.full;
  el.setAttribute("aria-label", body.full);
  el.dataset.lumirFull = body.full;
  if (body.kind !== undefined) el.dataset.lumirKind = body.kind;
  if (body.path !== undefined) {
    el.dataset.lumirPath = body.path;
    el.dataset.lumirRest = body.rest ?? "";
    el.textContent = (body.path.split("/").pop() ?? body.path) + (body.rest ?? "");
  }
  el.dataset.lumirShown = el.textContent ?? "";
}

/** 按根节点内全部正文路径链接重算短名（同名的不同路径逐级加父目录）。`root` 取**整条消息**时
 *  才是规格口径；`renderMarkdownInto` 也对自己的容器跑一次，消息级调用随后覆盖。 */
export function applyShortPathLabels(root: HTMLElement): void {
  const links = [...root.querySelectorAll<HTMLElement>(".lumir-hp-pathlink")].filter(
    (el) => el.dataset.lumirPath !== undefined,
  );
  if (links.length === 0) return;
  const labels = shortPathLabels(links.map((el) => el.dataset.lumirPath!));
  for (const el of links) {
    const shown = labels.get(el.dataset.lumirPath!)! + (el.dataset.lumirRest ?? "");
    if (el.textContent !== shown) el.textContent = shown;
    el.dataset.lumirShown = shown;
  }
}

/** 正文复制拿完整路径：把完整落在选区里的链接临时换成完整文本，读出选区纯文本后还原。
 *  只换链接自己的子文本节点，选区端点在链接之外，读数不受影响；同步完成，中间不重绘。 */
export function readWithFullPaths(links: readonly HTMLElement[], read: () => string): string {
  for (const el of links) el.textContent = el.dataset.lumirFull ?? el.textContent;
  try {
    return read();
  } finally {
    for (const el of links) el.textContent = el.dataset.lumirShown ?? el.textContent;
  }
}

/** 纯文本落地：有上下文时按候选切段（未命中的部分仍是文本节点），否则原样一个文本节点。
 *  `prevChar` = 该文本之前的那一个源字符（块首为 `""`），只用于行号简写的边界判据。
 *  `shorthand = false`：不扫行号简写（行内代码只认「全部内容恰好是后缀」，见 renderInlineNode）。 */
function appendText(
  container: HTMLElement,
  text: string,
  ctx?: PathLinkRenderContext,
  prevChar = "",
  shorthand = true,
): void {
  if (ctx === undefined) {
    container.append(document.createTextNode(text));
    return;
  }
  const cursor = ctx.cursor;
  const paths = findPathCandidates(text, ctx);
  const shorthands =
    cursor === undefined || !shorthand
      ? []
      : findShorthandSuffixes(text, prevChar).filter(
          (s) => !paths.some((p) => s.from < p.to && p.from < s.to),
        );
  const items = [
    ...paths.map((candidate) => ({ from: candidate.from, to: candidate.to, candidate })),
    ...shorthands.map((shorthand) => ({ from: shorthand.from, to: shorthand.to, shorthand })),
  ].sort((a, b) => a.from - b.from);
  let pos = 0;
  for (const item of items) {
    if (item.from > pos) {
      container.append(document.createTextNode(text.slice(pos, item.from)));
    }
    if ("candidate" in item) {
      const candidate = item.candidate;
      container.append(
        createPathLinkEl(candidate.text, candidate, ctx, {
          full: candidate.text,
          path: candidate.path,
          rest: candidate.text.slice(candidate.path.length),
          kind: candidate.kind,
        }),
      );
      if (candidate.kind === "file" && cursor !== undefined) cursor.lastFile = candidate.path;
    } else {
      appendShorthand(container, item.shorthand, ctx);
    }
    pos = item.to;
  }
  if (pos < text.length) container.append(document.createTextNode(text.slice(pos)));
}

/** 行号简写上屏：绑定到游标上的最近文件；没有对象时保持纯文本。点击与 `路径:行号` 同一个出口。 */
function appendShorthand(
  container: HTMLElement,
  shorthand: ShorthandCandidate,
  ctx: PathLinkRenderContext,
): void {
  const file = ctx.cursor?.lastFile ?? null;
  if (file === null) {
    container.append(document.createTextNode(shorthand.text));
    return;
  }
  container.append(
    createPathLinkEl(
      shorthand.text,
      { path: file, kind: "file", line: shorthand.line, lineEnd: shorthand.lineEnd },
      ctx,
      { full: file + shorthand.text },
    ),
  );
}

/** 行内渲染：有名子节点逐个交给 renderInlineNode，节点间隙是纯文本直接落地。
 *  `inAnchor`：正在锚（标准链接的显示文本）内部——里面的 URL / 自动链接只落文本，MUST NOT 再产锚（嵌套锚不合法）。 */
function renderInlineChildren(
  container: HTMLElement,
  node: MdSyntaxNode,
  doc: string,
  ctx?: PathLinkRenderContext,
  inAnchor = false,
): void {
  let pos = node.from;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.from > pos) appendText(container, doc.slice(pos, child.from), ctx, charBefore(doc, pos));
    renderInlineNode(container, child, doc, ctx, inAnchor);
    pos = Math.max(pos, child.to);
  }
  if (node.to > pos) appendText(container, doc.slice(pos, node.to), ctx, charBefore(doc, pos));
}

/** 源里 `pos` 之前的那一个字符（文首为 `""`）：行号简写的边界判据按整段源判，不按文本片段判。 */
function charBefore(doc: string, pos: number): string {
  return pos > 0 ? doc[pos - 1] : "";
}

/** 行内链接 / 图片的 `(target)` 判据——与编辑器同一份（src/preview/links.ts 的 `inlineTargetOf`，change
 *  fix-harness-bracket-link-dec12；REVIEW.md「同一语义两处真源」条）：`]` 之后紧跟 `(`，目标取 `(` 之后的 `URL`。
 *  只看「有没有 `URL` 子节点」是错的：lezer 把方括号文本里的裸 URL 也挂成 `Link` / `Image` 的 `URL` 子节点，
 *  `[https://a](https://b)` 还有两个。 */
function inlineTargetIn(node: MdSyntaxNode, doc: string): InlineTarget | null {
  return inlineTargetOf(node, (from, to) => doc.slice(from, to));
}

/** 裸 URL 上屏为锚（文本 = URL 原文）；锚内部（`inAnchor`）只落文本。
 *
 *  **文本边界**（change fix-panel-bare-url-cjk-dec13）：GFM 的 `URL` 节点会把紧跟的 CJK / 全角字符吞进来（路径段
 *  `[^\s<]*`）。锚的目标与文本只取节点原文里**首个 CJK / 全角字符之前**的前缀，之后的尾部按正文落地（与正文里的
 *  文字同口径：路径候选照常扫描）。判据是编辑器同一份（src/preview/links.ts 的 `urlNodeTarget`）——面板 MUST NOT
 *  另写一份。锚内部（标准链接的显示文本）里的 URL 本来就只是文本，整段原样落地，收窄与否文本都一样。 */
function appendLiteralUrl(
  container: HTMLElement,
  node: MdSyntaxNode,
  doc: string,
  inAnchor: boolean,
  ctx?: PathLinkRenderContext,
): void {
  const raw = textOf(doc, node);
  if (inAnchor) {
    container.append(document.createTextNode(raw));
    return;
  }
  const url = urlNodeTarget(node, raw);
  if (url !== "") {
    const el = createLinkEl(url);
    el.textContent = url; // 裸 URL 的可见文本就是 URL（没有「显示文本」之说）
    container.append(el);
  }
  if (url.length < raw.length) appendText(container, raw.slice(url.length), ctx, raw[url.length - 1] ?? "");
}

/** 方括号文本（`Link` / `Image` 节点里 `]` 后没有紧跟 `(target)` 的那些：`[S]`、引用点 `[S][r]`、`![S]`……）：
 *  按 CommonMark 它们不是链接 / 图片，方括号与后缀（`LinkMark` / `LinkLabel` / `LinkTitle`）是正文，原文可见；S 按正文
 *  渲染——里面的裸 URL / 自动链接走面板既有的字面 URL 规则（一个只含 URL 的锚），路径候选与正文同口径。 */
function renderBracketText(
  container: HTMLElement,
  node: MdSyntaxNode,
  doc: string,
  ctx: PathLinkRenderContext | undefined,
  inAnchor: boolean,
): void {
  let pos = node.from;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.from > pos) appendText(container, doc.slice(pos, child.from), ctx, charBefore(doc, pos));
    if (child.name === "LinkMark" || child.name === "LinkLabel" || child.name === "LinkTitle") {
      appendText(container, textOf(doc, child), ctx, charBefore(doc, child.from));
    } else if (child.name === "URL") {
      appendLiteralUrl(container, child, doc, inAnchor, ctx);
    } else {
      renderInlineNode(container, child, doc, ctx, inAnchor);
    }
    pos = Math.max(pos, child.to);
  }
  if (node.to > pos) appendText(container, doc.slice(pos, node.to), ctx, charBefore(doc, pos));
}

/** 标准链接的显示文本：只渲染 `[` 与 `]` 之间的内容（目标 `(…)` 不上屏）。标签里的 URL 是显示文本的一部分，
 *  按文本落地（锚内部不再产可点元素）——它不是链接目标，目标取 `(` 之后的那个。 */
function renderLinkLabel(el: HTMLElement, target: InlineTarget, doc: string): void {
  let pos = target.open.to;
  for (let child = target.open.nextSibling; child !== null && child.from < target.close.from; child = child.nextSibling) {
    if (child.from > pos) appendText(el, doc.slice(pos, child.from));
    if (child.name === "URL") appendLiteralUrl(el, child, doc, true);
    else renderInlineNode(el, child, doc, undefined, true);
    pos = Math.max(pos, child.to);
  }
  if (target.close.from > pos) appendText(el, doc.slice(pos, target.close.from));
}

/** 链接元素（三种入口共用：`Link` / `Autolink` / 裸 `URL` 节点）。href 只作展示与 title，
 *  导航一律被拦下交给 openExternalUrl（scheme 白名单在 Rust 侧判定，前端不自行判能不能开
 *  ——与编辑器内外链同一条信任边界）。三条入口共用这一个出口是刻意的：信任边界只有一份。 */
function createLinkEl(href: string): HTMLAnchorElement {
  const el = document.createElement("a");
  el.className = "lumir-hp-link";
  el.href = href;
  el.title = href;
  // 只读面的键盘路径（ADR 0010 第 4 条）：显式可聚焦，MUST NOT 依赖 WebKit「Tab 到链接」的系统设置。
  el.tabIndex = 0;
  // 手势表（activatable-elements「主动作与手势表」）：普通点击 / Enter / ⌥⏎ 弹链接菜单（无编辑项），
  // ⌘-点击 / ⌘⏎ 直达既有外链打开命令，⌃-点击显式让开，⇧ / ⌥-点击与拖拽不激活。
  // 抬起（click）时判定；按下只记位置——拖选文字也会派发 click，位移超过点击抖动即视为拖拽。
  let press: ElementPress | null = null;
  el.addEventListener("mousedown", (event) => {
    press = elementPressOf(event);
  });
  el.addEventListener("click", (event) => {
    // 浏览器默认导航一律拦下（href 只作展示与 title）；⌃-点击同样拦——不依赖浏览器是否为它派发 click。
    event.preventDefault();
    const start = press;
    press = null;
    if (href === "") return;
    // 修饰键 / 位移判据与其余只读面元素共用同一份（src/pointer-gesture.ts）。
    const outcome = elementClickOutcome(start, elementReleaseOf(event));
    if (outcome === "cmd") openLinkDirect(href);
    else if (outcome === "plain") openLinkMenu(el, href);
  });
  el.addEventListener("keydown", (event) => {
    if (isImeKeydown(event) || href === "") return;
    // Enter = 普通点击，⌥⏎ = link.actions（同一个菜单），⌘⏎ = ⌘-点击。preventDefault 同时让
    // 窗口级键位分发器让路（其 link.follow / link.actions 只认编辑器光标，不该在这里再触发一次）。
    const outcome = elementKeyOutcome(event);
    if (outcome === "cmd") {
      event.preventDefault();
      openLinkDirect(href);
    } else if (outcome === "plain" || outcome === "alt") {
      event.preventDefault();
      openLinkMenu(el, href);
    }
  });
  return el;
}

/** harness 表格全屏快照里外链与路径链接的激活装配（change align-snapshot-link-activation-dec11，
 *  ADR 0010）：外链走面板正文同一对出口（`openLinkMenu` / `openLinkDirect`，只读面菜单无「编辑链接」），
 *  路径链接走面板正文同一个 `ctx.openFile / revealDir`；先收起遮罩（它盖在面板与标签之上）再打开。
 *  克隆里的 `<a href>` 摘掉 href、改记到数据属性——快照里没有任何可导航的元素，webview 不可能因它导航。 */
const harnessSnapshotActivation: SnapshotActivation = {
  decorate(source, clone) {
    const links = [...source.querySelectorAll<HTMLElement>("a.lumir-hp-link")];
    const copies = [...clone.querySelectorAll<HTMLElement>("a.lumir-hp-link")];
    if (links.length === copies.length) {
      links.forEach((link, i) => {
        copies[i].setAttribute(SNAPSHOT_HREF_ATTR, link.getAttribute("href") ?? "");
        copies[i].removeAttribute("href");
        markActivatable(copies[i], "link");
      });
    }
    const paths = [...source.querySelectorAll<HTMLElement>(".lumir-hp-pathlink")];
    const pathCopies = [...clone.querySelectorAll<HTMLElement>(".lumir-hp-pathlink")];
    if (paths.length === pathCopies.length) {
      paths.forEach((path, i) => {
        const activate = pathLinkActivators.get(path);
        if (activate === undefined) return;
        snapshotPathActivators.set(pathCopies[i], activate);
        markActivatable(pathCopies[i], "path");
      });
    }
  },
  activate(el: HTMLElement, gesture: SnapshotGesture, host: SnapshotHost) {
    const activate = snapshotPathActivators.get(el);
    if (activate !== undefined) {
      // 路径链接不是 ↗︎ 类：⌥⏎ 不消费（遮罩保持原样）。
      if (gesture === "alt") return;
      host.close();
      activate();
      return;
    }
    const href = el.getAttribute(SNAPSHOT_HREF_ATTR) ?? "";
    if (href === "") return;
    if (gesture === "direct") openLinkDirect(href);
    else openLinkMenu(el, href);
  },
  dismiss() {
    linkMenuPort?.close(false);
  },
};

/** 链接菜单的装配口（createHarnessPanel 注入；面板未创建时 null——纯渲染单测不点链接）。 */
let linkMenuPort: LinkMenuHandle | null = null;
/** 菜单主动关闭后元素已被重绘摘除时的焦点回落点（面板的输入框）。 */
let linkMenuFallbackFocus: (() => void) | null = null;

/** ⌘-点击 / ⌘⏎：直达打开，不经菜单（scheme 白名单在 Rust 侧判定，前端不自行判能不能开）。 */
function openLinkDirect(href: string): void {
  openExternalUrl(href).catch(() => {});
}

function openLinkMenu(el: HTMLElement, href: string): void {
  const menu = linkMenuPort;
  if (menu === null) return;
  const rect = el.getClientRects()[0] ?? el.getBoundingClientRect();
  menu.open({
    target: href,
    openKind: /^mailto:/i.test(href) ? "mail" : "browser",
    anchor: { left: rect.left, top: rect.top, bottom: rect.bottom },
    currentAnchor: () => {
      if (!el.isConnected) return null;
      const r = el.getClientRects()[0];
      return r === undefined ? null : { left: r.left, top: r.top, bottom: r.bottom };
    },
    bounds: () => {
      const r = (el.closest(".lumir-harness") ?? document.documentElement).getBoundingClientRect();
      return {
        left: Math.max(r.left, 0),
        top: Math.max(r.top, 0),
        right: Math.min(r.right, window.innerWidth),
        bottom: Math.min(r.bottom, window.innerHeight),
      };
    },
    open: () => openLinkDirect(href),
    // 只读面没有「编辑链接」项。主动关闭后焦点回发起的元素；流式重绘已把它摘掉时落到输入框。
    restoreFocus: () => {
      if (el.isConnected) el.focus({ preventScroll: true });
      else linkMenuFallbackFocus?.();
    },
  });
}

function renderInlineNode(
  container: HTMLElement,
  node: MdSyntaxNode,
  doc: string,
  ctx?: PathLinkRenderContext,
  inAnchor = false,
): void {
  switch (node.name) {
    case "Emphasis": {
      const el = document.createElement("em");
      container.append(el);
      renderInlineChildren(el, node, doc, ctx, inAnchor);
      return;
    }
    case "StrongEmphasis": {
      const el = document.createElement("strong");
      container.append(el);
      renderInlineChildren(el, node, doc, ctx, inAnchor);
      return;
    }
    case "Strikethrough": {
      const el = document.createElement("s");
      container.append(el);
      renderInlineChildren(el, node, doc, ctx, inAnchor);
      return;
    }
    case "InlineCode": {
      // 类名与编辑器行内代码同源（cm-lp-inline-code）：镜像的 preview 主题把同一颗
      // 药丸样式带进来，面板与正文读起来是同一个东西（REVIEW.md 「同一语义两处真源」条：不另造第二套）。
      // 行内代码里的路径同样链接化（change harness-path-link 起草期取值 2：agent 最常用反引号
      // 写路径；目录与噪音仍被存在性校验挡住）。
      const el = document.createElement("code");
      el.className = "cm-lp-inline-code";
      const codeText = node.getChild("CodeText");
      const inner = codeText !== null ? textOf(doc, codeText) : textOf(doc, node).replace(/^`|`$/g, "");
      // 行内代码的全部内容恰好是一个行号后缀（`:35`）= 行号简写（change harness-path-shorthand-jan01）；
      // 否则只切路径候选（文件链接照常推进游标），不扫简写：`a :35`、`:35 行` 都不认。
      const whole = ctx?.cursor !== undefined ? wholeShorthand(inner) : null;
      if (whole !== null) appendShorthand(el, whole, ctx!);
      else appendText(el, inner, ctx, "`", false);
      container.append(el);
      return;
    }
    case "Autolink": {
      // `<url>` 自动链接：文本 = URL（无尖括号）。锚内部（标准链接的显示文本里）只落文本。
      const text = textOf(doc, node).replace(/^<|>$/g, "");
      if (inAnchor) {
        container.append(document.createTextNode(text));
        return;
      }
      const urlNode = node.getChild("URL");
      const el = createLinkEl(urlNode !== null ? textOf(doc, urlNode) : "");
      el.textContent = text;
      container.append(el);
      return;
    }
    case "Link": {
      // 是不是标准链接只认 `]` 后紧跟 `(target)`（inlineTargetIn，与编辑器同一判据）；不是的 `Link`
      // 是方括号文本（含引用点 `[S][r]` 与 wikilink 形态 `[[S]]` 的内层——面板没有 wikilink 语义）：
      // 方括号原文可见、不产锚，里面的裸 URL 走字面 URL 规则。
      const target = inlineTargetIn(node, doc);
      if (target === null) {
        renderBracketText(container, node, doc, ctx, inAnchor);
        return;
      }
      if (inAnchor) {
        // 锚里不再嵌锚（lezer 不产嵌套 Link，防御性）：只落显示文本。
        renderLinkLabel(container, target, doc);
        return;
      }
      const el = createLinkEl(textOf(doc, target.url));
      // 锚内部不再产可点元素：嵌套锚在 HTML 里不合法，且这段文本已有自己的导航语义。
      // 不传上下文（而不是传一个「永远不可点」的上下文）——省掉一次无谓的候选扫描。
      renderLinkLabel(el, target, doc);
      container.append(el);
      return;
    }
    case "URL": {
      // 裸 URL（M460）：GFM 对 `https://…` / `www.…` / 邮箱字面量直接产 `URL` 节点——段落与
      // 表格 cell 里都是**顶层**节点（父节点是 Paragraph / TableCell 一类宿主）。它必须上屏
      // 为链接，否则整段 URL 在面板里隐身（Alex 2026-10-12 dogfood：表格里的链接没渲染出来）。
      // 作为 `Link` / `Autolink` / `Image` 的**直接子节点**时由宿主分支处理（标准链接取作 href、
      // 方括号文本里的取作字面 URL），此处不重复上屏。
      if (node.parent !== null && (node.parent.name === "Link" || node.parent.name === "Autolink" || node.parent.name === "Image")) {
        return;
      }
      appendLiteralUrl(container, node, doc, inAnchor, ctx);
      return;
    }
    case "Image": {
      if (inlineTargetIn(node, doc) === null) {
        // 没有 `(target)` 的 `![S]` 按 CommonMark 不是图片：`!` 与方括号是正文，S 按方括号文本渲染。
        renderBracketText(container, node, doc, ctx, inAnchor);
        return;
      }
      // 不加载模型给出的图片 URL（隐私与 CSP 双重考量）：按转义文本展示引用原文。
      container.append(document.createTextNode(textOf(doc, node)));
      return;
    }
    case "HardBreak": {
      container.append(document.createElement("br"));
      return;
    }
    case "Escape": {
      // Escape 节点覆盖 `\x` 两个字符，上屏的是被转义的那个字符。
      container.append(document.createTextNode(doc.slice(node.from + 1, node.to)));
      return;
    }
    default: {
      if (SKIP_NODES.has(node.name)) return;
      if (node.firstChild !== null) {
        renderInlineChildren(container, node, doc, ctx);
      } else {
        appendText(container, textOf(doc, node), ctx, charBefore(doc, node.from));
      }
    }
  }
}

/** 代码块（围栏 / 缩进共用）：highlightCode 出 token，span + cm-lp-tok-* 类（与编辑器
 *  代码块同一张 role 表、同一份色值——镜像 scope 后 theme.ts 的规则直接命中）。 */
function buildCodeBlock(code: string, info: string): HTMLElement {
  const pre = document.createElement("pre");
  pre.className = "lumir-hp-codeblock";
  const codeEl = document.createElement("code");
  pre.append(codeEl);
  const tokens = highlightCode(code, info);
  let pos = 0;
  for (const token of tokens) {
    if (token.from > pos) codeEl.append(document.createTextNode(code.slice(pos, token.from)));
    const span = document.createElement("span");
    span.className = token.cls;
    span.textContent = code.slice(token.from, token.to);
    codeEl.append(span);
    pos = token.to;
  }
  if (code.length > pos) codeEl.append(document.createTextNode(code.slice(pos)));
  return pre;
}

// ---------------------------------------------------------------------------
// 块级全屏入口（change add-harness-block-fullscreen）：定位容器 + 悬停钮
// ---------------------------------------------------------------------------

/** SVG 命名空间（模块无 innerHTML 的渲染纪律：全部图标经 DOM API 内联构建）。 */
const SVG_NS = "http://www.w3.org/2000/svg";

/** 会话状态图标（形状承载语义；颜色只做增强，eink 靠形状 + 状态词）：14×14，`currentColor`。 */
function createStatusIcon(status: RowStatus): SVGSVGElement | HTMLElement {
  if (status === "unread") {
    const dot = document.createElement("span");
    dot.className = "lumir-hp-dot";
    return dot;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const add = (tag: string, attrs: Record<string, string>): void => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    svg.append(node);
  };
  switch (status) {
    case "running":
      svg.classList.add("lumir-hp-spin");
      add("circle", { cx: "7", cy: "7", r: "5", "stroke-opacity": "0.3" });
      add("path", { d: "M7 2a5 5 0 0 1 5 5" });
      break;
    case "waiting":
      add("path", { d: "M5 3.5v7M9 3.5v7" });
      break;
    case "queued":
      add("circle", { cx: "7", cy: "7", r: "5" });
      add("path", { d: "M7 4.2V7l2 1.4" });
      break;
    case "failed":
      add("path", { d: "M4 4l6 6M10 4l-6 6" });
      break;
    case "done":
      add("path", { d: "M3.5 7.5l2.5 2.5 4.5-5" });
      break;
    default:
      break;
  }
  return svg;
}

/** 状态词文案键与参数（会话列表行）；`idle` 无状态词。 */
function rowStatusWord(status: RowStatus, waiting: number): string | null {
  switch (status) {
    case "running":
      return t("D1328");
    case "waiting":
      return t("D1329", { count: String(waiting) });
    case "unread":
      return t("D1330");
    case "done":
      return t("D1331");
    case "failed":
      return t("D1332");
    case "queued":
      return t("D1333");
    default:
      return null;
  }
}

/** 面板实例序号：`aria-describedby` 要指向**唯一** id，面板在测试里可以造多份。 */
let panelSeq = 0;

/** 四角框图标元素：字形与画笔属性取 `src/preview/block-trigger.ts` 的唯一一份
 *  （`CORNERS_ICON_SVG`），本模块用 DOM API 建——渲染纪律是本模块零 innerHTML 赋值
 *  （全部内容经 DOM API + textContent 注入），不是另画一个图标。 */
function createCornersIcon(): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [name, value] of Object.entries(CORNERS_ICON_SVG.attrs)) svg.setAttribute(name, value);
  for (const d of CORNERS_ICON_SVG.paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/** 悬停钮的读屏名：与 content pane 的块级动作钮同一份词条（D124 / D156，零新增编号）。
 *  块序数不下沉到钮面文字（遮罩自己的读屏名带序号，见 `blockFullscreenLabel`）。 */
function blockTriggerLabel(kind: "code" | "table"): string {
  return kind === "table" ? TABLE_TRIGGER_LABEL() : CODEBLOCK_FS_TRIGGER_LABEL();
}

/** 遮罩读屏名（D5）：`Markdown 表格 N` / `Markdown 代码块 N`（D211 / D212——与文档内容器
 *  同一份词条）。N = **本条消息内**同类块的 1-based 序号：点击那一刻从 DOM 现数的纯派生读数，
 *  不进任何数据模型、不持久化。 */
function blockFullscreenLabel(slot: HTMLElement, kind: "code" | "table"): string {
  return t(kind === "table" ? "D211" : "D212", { index: blockOrdinal(slot, kind) });
}

/** 消息内序号：从块容器向上找消息根（`.lumir-hp-msg`），数同类块的 DOM 序。消息根缺席
 *  （单测 / 嵌入式渲染件）时退回父节点——序号退化为 1，不抛错。 */
function blockOrdinal(slot: HTMLElement, kind: "code" | "table"): number {
  const root: Element | null = slot.closest(".lumir-hp-msg") ?? slot.parentElement ?? null;
  if (root === null) return 1;
  const same = [...root.querySelectorAll(".lumir-hp-block-slot")].filter(
    (el) => (el as HTMLElement).dataset.hpBlock === kind,
  );
  const index = same.indexOf(slot);
  return index < 0 ? 1 : index + 1;
}

/**
 * 代码块 / 表格的块级全屏入口：包一层 `.lumir-hp-block-slot`（零足迹定位容器），内挂悬停钮。
 *
 * 为什么包 slot 而不是给 `<pre>` / `<table>` 加 `position: relative`：两者都是内容盒（面板的
 * 代码块自带横向滚动），给块本体加定位会让钮跟着内容横滚走——slot 在滚动容器**之外**，
 * 与 content pane 的 `.cm-lp-codeblock-slot` / `.cm-lp-table-slot` 是同一条理由
 * （src/preview/block-trigger.ts 的文件头）。
 *
 * 钮只带共享形态类 `.lumir-block-trigger` + 一个位置 class（壳 / 尺寸 / 热态 / eink 规则
 * 在 src/style.css 只有一份）。点击 `preventDefault` + `stopPropagation`：消息容器可能挂着
 * 摘录手势，钮的点击不得被它接走。
 */
function blockSlot(
  block: HTMLElement,
  kind: "code" | "table",
  open: (trigger: HTMLElement, slot: HTMLElement) => void,
): HTMLElement {
  const slot = document.createElement("div");
  slot.className = "lumir-hp-block-slot";
  slot.dataset.hpBlock = kind;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${BLOCK_TRIGGER_CLASS} lumir-hp-block-fs-trigger`;
  button.setAttribute("aria-label", blockTriggerLabel(kind));
  button.append(createCornersIcon());
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    open(button, slot);
  });
  slot.append(block, button);
  return slot;
}

/** 一行表格行的列位分布：`cells[k]` = 第 k 列的 cell（空位 `undefined`）。 */
interface TableRowPlan {
  header: boolean;
  cells: Array<MdSyntaxNode | undefined>;
}

/**
 * GFM 表格的矩形化布局（M528）。
 *
 * lezer 对**空单元格不产 `TableCell` 节点**——只产相邻的两个 `TableDelimiter`。只按
 * `TableCell` 子节点渲染就会把空格吃掉、后续列整体左移（Alex 2026-10-16 dogfood 现场：
 * 「第一行的第一列应该是一个空白格，但渲染出来的时候第一行少了它，从原本的 3 列变成了
 * 2 列」）。故列位按**分隔符序号**判定：一个 cell 落在**第 k 与第 k+1 个分隔符之间**即第 k 列
 * （行首无 pipe 的写法下第一个 cell 没有前导分隔符，故扣掉那个首分隔符），空位补空 cell。
 *
 * 列数取 **delimiter 行的列数**（GFM 的列数以 delimiter 行为准）——它是表格里唯一不受空
 * 单元格影响的行（`| --- | --- |` 逐格都是实槽）。短行（cell 少于该列数）按列数补齐，
 * 与 `docs/specs/table-reading.md` §2 的同一条矩形性合同一致（「短行尾部补空列」）。
 *
 * 更宽的那侧不砍：某行 cell 超出 delimiter 行列数时（GFM 是 excess ignored）整表按更宽的
 * 那个列数渲染——表格渲染不吃掉 parser 已产出的 cell，同时保持每行等宽。
 */
function tableRowsOf(node: MdSyntaxNode, doc: string): TableRowPlan[] {
  const plans: TableRowPlan[] = [];
  let delimiterCols = 0;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === "TableDelimiter") {
      // delimiter 行是一个叶子节点，列数 = 其中的 `-` 串个数（比数 pipe 稳：首尾 pipe
      // 有无都不影响；`|:---|:---:|---:|` 这类对齐写法同样是三条）。
      delimiterCols = Math.max(delimiterCols, (textOf(doc, child).match(/-+/g) ?? []).length);
      continue;
    }
    if (child.name !== "TableHeader" && child.name !== "TableRow") continue;
    plans.push({ header: child.name === "TableHeader", cells: tableRowSlotsOf(child) });
  }
  const cols = Math.max(delimiterCols, 0, ...plans.map((plan) => plan.cells.length));
  for (const plan of plans) {
    while (plan.cells.length < cols) plan.cells.push(undefined);
  }
  return plans;
}

/** 单行的列位分布（[`tableRowsOf`] 的判列位一半）：分隔符序号定列位，空槽留洞。 */
function tableRowSlotsOf(row: MdSyntaxNode): Array<MdSyntaxNode | undefined> {
  const cells: Array<MdSyntaxNode | undefined> = [];
  // 行首是分隔符时列位从 0 起算（第一个 cell 已经吃过一个分隔符）；无首 pipe 的写法下
  // 第一个 cell 直接落 0 号位。两种写法下 `delimiters - leading` 都不会为负。
  const leading = row.firstChild !== null && row.firstChild.name === "TableDelimiter" ? 1 : 0;
  let delimiters = 0;
  for (let child = row.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === "TableDelimiter") {
      delimiters++;
      continue;
    }
    if (child.name !== "TableCell") continue;
    cells[delimiters - leading] = child;
  }
  return cells;
}

/** 块级渲染：top-level 节点 → 块元素。不认识的块按转义文本段落落地（可见但惰性）。
 *  `ctx` 只作用于行内文本落地；代码块（围栏 / 缩进）不经过它——代码里的路径不链接化。
 *  `openers` 是代码块 / 表格的全屏接线面（缺省 = 钮照常渲染、点击无动作，见 HarnessBlockOpeners）。 */
function renderBlock(
  container: HTMLElement,
  node: MdSyntaxNode,
  doc: string,
  ctx?: PathLinkRenderContext,
  openers?: HarnessBlockOpeners,
): void {
  const heading = /^ATXHeading([1-6])$/.exec(node.name);
  if (heading !== null || node.name === "SetextHeading1" || node.name === "SetextHeading2") {
    const level = heading !== null ? heading[1] : node.name === "SetextHeading1" ? "1" : "2";
    const el = document.createElement(`h${level}`);
    renderInlineChildren(el, node, doc, ctx);
    container.append(el);
    return;
  }
  switch (node.name) {
    case "Paragraph": {
      const el = document.createElement("p");
      renderInlineChildren(el, node, doc, ctx);
      container.append(el);
      return;
    }
    case "BulletList":
    case "OrderedList": {
      const el = document.createElement(node.name === "BulletList" ? "ul" : "ol");
      for (let child = node.firstChild; child !== null; child = child.nextSibling) {
        if (child.name !== "ListItem") continue;
        const li = document.createElement("li");
        for (let item = child.firstChild; item !== null; item = item.nextSibling) {
          if (item.name === "TaskMarker") {
            const marker = document.createElement("span");
            marker.className = "lumir-hp-task";
            marker.textContent = textOf(doc, item);
            li.append(marker, document.createTextNode(" "));
            continue;
          }
          renderBlock(li, item, doc, ctx, openers);
        }
        el.append(li);
      }
      container.append(el);
      return;
    }
    case "Blockquote": {
      const el = document.createElement("blockquote");
      for (let child = node.firstChild; child !== null; child = child.nextSibling) {
        renderBlock(el, child, doc, ctx, openers);
      }
      container.append(el);
      return;
    }
    case "FencedCode": {
      const infoNode = node.getChild("CodeInfo");
      const textNode = node.getChild("CodeText");
      const pre = buildCodeBlock(
        textNode !== null ? textOf(doc, textNode) : "",
        infoNode !== null ? textOf(doc, infoNode).trim() : "",
      );
      // 围栏**闭合**后才有入口：@lezer/markdown 把未闭合的围栏也解析成 FencedCode（实测），
      // 「语法上还不是代码块」不成立——判据取块自己的尾 `CodeMark`，仍是解析事实（不是一条
      // 要维护的开关）。闭合那一帧起尾块重渲即带钮（design §1.2 / spec「围栏未闭合时没有入口」）。
      const closed = node.lastChild !== null && node.lastChild.name === "CodeMark";
      container.append(
        closed
          ? blockSlot(pre, "code", (trigger, slot) => {
              openers?.code(planCodeBlockOfDocument(doc, node), blockFullscreenLabel(slot, "code"), trigger);
            })
          : pre,
      );
      return;
    }
    case "CodeBlock": {
      const pre = buildCodeBlock(textOf(doc, node), "");
      container.append(
        blockSlot(pre, "code", (trigger, slot) => {
          openers?.code(planCodeBlockOfDocument(doc, node), blockFullscreenLabel(slot, "code"), trigger);
        }),
      );
      return;
    }
    case "Table": {
      const table = document.createElement("table");
      table.className = "lumir-hp-table";
      const thead = document.createElement("thead");
      const tbody = document.createElement("tbody");
      for (const plan of tableRowsOf(node, doc)) {
        const row = document.createElement("tr");
        for (const cell of plan.cells) {
          const cellEl = document.createElement(plan.header ? "th" : "td");
          if (cell !== undefined) renderInlineChildren(cellEl, cell, doc, ctx);
          row.append(cellEl);
        }
        (plan.header ? thead : tbody).append(row);
      }
      if (thead.childElementCount > 0) table.append(thead);
      if (tbody.childElementCount > 0) table.append(tbody);
      // 固有宽 + 局部横滚（change harness-table-horizontal-scroll-oct24）：表按内容自然宽布局，
      // 超出正文栏的部分只在 wrapper 内滚。两半缺一不可——只包 wrapper 时表仍被 auto 表布局
      // 压回（wrapper 永不溢出），只给表加 max-content 时溢出抬高整个 transcript 列。
      // 结构必须是 slot > wrapper > table：slot（全屏钮的定位容器）在横滚容器之外，横滚时钮不动；
      // 全屏入口仍收 table 本身，遮罩快照里因此不出现 wrapper 层。
      const scroller = document.createElement("div");
      scroller.className = "lumir-hp-table-scroll";
      scroller.append(table);
      container.append(
        blockSlot(scroller, "table", (trigger, slot) => {
          openers?.table(table, blockFullscreenLabel(slot, "table"), trigger);
        }),
      );
      return;
    }
    case "HorizontalRule": {
      container.append(document.createElement("hr"));
      return;
    }
    case "HTMLBlock":
    case "CommentBlock": {
      // 模型输出里的 HTML：转义成文本展示（MUST NOT 直插 HTML——它永不解析成标记）。
      const pre = document.createElement("pre");
      pre.className = "lumir-hp-codeblock lumir-hp-rawhtml";
      pre.textContent = textOf(doc, node);
      container.append(pre);
      return;
    }
    default: {
      if (SKIP_NODES.has(node.name)) return;
      if (node.name === "Document") {
        let child = node.firstChild;
        while (child !== null) {
          renderBlock(container, child, doc, ctx, openers);
          child = child.nextSibling;
        }
        return;
      }
      const el = document.createElement("p");
      el.textContent = textOf(doc, node);
      container.append(el);
    }
  }
}

/** 一段完整 Markdown → 追加渲染到容器（多块）。导出是为了让单测用最小 DOM 替身驱动**这份
 *  真渲染件**（tests/unit/harness-transcript-render.test.ts：裸 URL 上屏为锚、Link 之下的
 *  URL 不重复上屏、vault 路径可点）——纯函数层驱动不到 DOM 面，重建一份渲染器则失去判据
 *  （REVIEW.md 「同一语义两处真源」条）。
 *
 *  `ctx` 缺省 = 不做路径链接化（单测与既有调用逐字不变）；面板内部传入自己的上下文。
 *  `openers` 缺省 = 代码块 / 表格照常带全屏钮、点击无动作（与 `ctx` 同一条缺省口径）。 */
export function renderMarkdownInto(
  container: HTMLElement,
  source: string,
  ctx?: PathLinkRenderContext,
  openers?: HarnessBlockOpeners,
): void {
  const tree = mdParser.parse(source);
  const scoped = ctx !== undefined && ctx.cursor === undefined ? { ...ctx, cursor: { lastFile: null } } : ctx;
  renderBlock(container, tree.topNode, source, scoped, openers);
  if (scoped !== undefined) applyShortPathLabels(container);
}

/**
 * 流式源 → 「已完成块 / 进行中尾块」切分：块边界 = 代码围栏之外的空行。列表内部与末尾列表
 * 之后的空行只作候选：后续缩进续段仍可能属于该列表，须等后续顶层块确认列表关闭后才定稿。
 *
 * 返回的边界恒 ≤ source.length：它是下一片尾块的起点（`slice` 起点 / `renderedFinalized`
 * 游标），越界就会把下一片的首字符切掉。`split("\n")` 在源以换行结尾时会多产出一个空串行，
 * 按它算出的边界是 source.length + 1——必须在出口夹住。
 */
export function finalizedUpTo(source: string): number {
  let inFence: string | null = null;
  const boundaries: number[] = [];
  let offset = 0;
  for (const line of source.split("\n")) {
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence !== null) {
      if (inFence === null) inFence = fence[1][0];
      else if (fence[1][0] === inFence) inFence = null;
    } else if (inFence === null && line.trim() === "") {
      boundaries.push(offset + line.length + 1);
    }
    offset += line.length + 1;
  }
  return Math.min(finalizedBoundaryFromTop(boundaries, mdParser.parse(source).topNode), source.length);
}

export function finalizedBoundaryFromTop(boundaries: readonly number[], top: MdSyntaxNode): number {
  let node = top.lastChild;
  for (let index = boundaries.length - 1; index >= 0; index--) {
    const boundary = boundaries[index];
    while (
      node !== null &&
      ((node.name !== "BulletList" && node.name !== "OrderedList") || node.from >= boundary)
    ) {
      node = node.prevSibling;
    }
    if (
      node !== null &&
      node.from < boundary &&
      (node.nextSibling === null || boundary <= node.to)
    ) {
      continue;
    }
    return boundary;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// 面板本体
// ---------------------------------------------------------------------------

/** 待决批准项的已存数据（relabel 时据此重渲，不丢按钮状态）。M406 收敛单行生命周期
 *（原型 harness-tool-card-merge variant B）：批准卡就地挂在该调用工具行的下方
 *（.lumir-hp-pend 壳 = 行 + 卡同一单元），row = 挂点行（就地升级为「等待批准」）、
 * argsText = 批准载荷的关键参数全文（终态行沿用同一份，不再退回截断摘要）。 */
interface PendingApproval {
  id: string;
  /** 该调用在 live `tool_call started` 事件里的模型调用身份（后端 `call_id`）。
   *  批准请求自己的 id 是 `park_approval` 生成的 `ap-N`，**不等于** call_id；live 路径靠
   *  「批准卡升级的就是那条 started 行」把两者关联起来（不改后端协议）。快照恢复的待批没有
   *  这个值（`PendingApprovalSnapshot` 不带 call_id），决策后走同名 + 调用顺序 FIFO 兜底。 */
  callId?: string | undefined;
  /** 待批项的到达序（`appendApproval` 分配）：快照兜底按**到达顺序**配对 done，而不是按
   *  用户决策顺序（决策可乱序，后端执行仍按调用序）。 */
  arrivalSeq: number;
  tool: string;
  diff?: string | undefined;
  argv?: string[] | undefined;
  /** 模型自述的用途句（M407 契约字段，可缺席——阅读辅助，不替代命令原文）。 */
  purpose?: string | undefined;
  /** 判定依据（M459 契约字段，可缺席 = 旧载荷 / 不可上卡的层）：批准卡「判定依据」行的数据源，
   *  层级由 Rust 判定管线产出，前端只按 kind 取文案。 */
  reason?: DecisionReason | undefined;
  /** 定时任务预览（change add-cron-conversational-registration §6.3，可缺席）：任务要素块的
   *  数据源，随语言重绘时按它重跑 `renderCronTaskBlock`。 */
  cronTask?: CronTaskPreview | undefined;
  /** 策略变更预览（change add-vault-permission-policy-dec12，可缺席）：随语言重绘时按它重跑
   *  `renderPolicyChangeBlock`。 */
  policyChange?: PolicyChangePreview | undefined;
  web?: WebApprovalPayload | undefined;
  argsText: string;
  /** 参数里取到的路径目标（change harness-path-link）：行内重渲 / 终态行复用，不在重渲时重解析。 */
  targets: readonly ToolPathTarget[];
  element: HTMLElement;
  row: HTMLElement;
  wrap: HTMLElement;
}

// ---------------------------------------------------------------------------
// 子代理任务区（change add-harness-subagents tasks §10，M590）
//
// 这一层只放**纯映射**：事件 → run 视图、视图 → 读数文案。DOM 在面板本体的任务区段维护，
// 单测在零 DOM 环境驱动前者（tests/unit/harness-subagents.test.ts），后者归真机 AX 场景
// （§8.19 / §8.21）。状态词与触顶原因词的唯一产出点是 `subrunStatusWord` /
// `subrunStoppedByWord`——渲染点 MUST NOT 另写词表（REVIEW.md「同一语义两处真源」条）。
// ---------------------------------------------------------------------------

/** 任务行状态。`waiting` 不是后端值：它由「该 run 有挂起的批准项」派生（design §19.1）。 */
export type SubrunStatus = "running" | "waiting" | "done" | "partial" | "failed" | "stopped";

export interface SubrunStep {
  tool: string;
  summary: string;
}

/** 段基线（resume 段累加的基底）：新段开始时把旧视图的累计读数记在这里，段内 progress /
 *  finished 的读数加回基线——`rounds` / `toolCalls` / 三个 token 字段因此跨段累计，第二段不会
 *  从 0 重来（审计 finding：同一 run 的两段曾被讲成两个子代理）。 */
export interface SegmentBase {
  rounds: number;
  toolCalls: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
}

/** 面板一行的数据面（`subagent_*` 事件与快照的合并视图；MUST NOT 进 transcript）。 */
export interface SubrunView {
  runId: string;
  agent: string;
  description: string;
  model: string;
  background: boolean;
  status: SubrunStatus;
  rounds: number;
  toolCalls: number;
  lastTool: string | null;
  steps: SubrunStep[];
  /** 运行中来自 `subagent_progress.elapsed_ms`，收尾后被 `duration_ms` 覆盖。 */
  elapsedMs: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  /** 该 run 已开始的段数（resume 每起一段 +1；行详情与用量区的读数）。 */
  segments: number;
  /** resume 段的累计基线（null = 首段；见 {@link SegmentBase}）。 */
  segmentBase: SegmentBase | null;
  stoppedBy: string | null;
  deniedCalls: number;
  summaryChars: number;
  /** 摘要正文（来自通知 / task 工具结果；事件只带 `summary_chars`，无正文时不伪造）。 */
  summary: string | null;
  /** 挂在该 run 上的批准请求 id（按到达序）。 */
  approvalIds: string[];
}

/** 子运行透传的批准请求（事件 / 快照两条通道的公共形状；`source` 已在外面分派掉）。 */
export interface TaskApprovalRequest {
  id: string;
  tool: string;
  diff?: string | undefined;
  argv?: string[] | undefined;
  purpose?: string | undefined;
  reason?: DecisionReason | undefined;
  /** 定时任务预览（change add-cron-conversational-registration §6.3；子运行不可达这类工具）。 */
  cronTask?: CronTaskPreview | undefined;
  /** 策略变更预览（子运行不可达策略工具，只有交互主会话的卡带它）。 */
  policyChange?: PolicyChangePreview | undefined;
  web?: WebApprovalPayload | undefined;
}

/** 任务行已建的 DOM 骨架（就地更新用：重建会丢批准卡里正在输入的原因）。 */
interface RunRowEls {
  el: HTMLElement;
  head: HTMLButtonElement;
  icon: HTMLElement;
  desc: HTMLElement;
  flag: HTMLElement;
  read: HTMLElement;
  stateWord: HTMLElement;
  body: HTMLElement;
  meta: HTMLElement;
  latest: HTMLElement;
  summary: HTMLElement;
  /** 被拒调用读数（D1327；0 次 hidden）。 */
  denied: HTMLElement;
  /** 单次用量行（D876；无真读数时 hidden）。 */
  usage: HTMLElement;
  actions: HTMLElement;
  decisions: HTMLElement;
  approvals: HTMLElement;
  /** 该行当前渲染的批准卡（id → 元素；决策后就地移入终态记录）。 */
  cards: Map<string, HTMLElement>;
}

/** transcript 里一条 `task` 工具行的绑定（design §19.1：历史任务的详情从这里点开）。
 *  行由工具事件创建、由 run 事件更新；绑定以 **`call_id` 为第一身份**（见 `taskRowFor`），
 *  agent 名 / FIFO 只兜底没有 `call_id` 的旧事件。行点击展开由 `bindTaskRowToggle` 绑定。 */
interface TaskRowEntry {
  /** 行 + 详情的外壳（折叠时整体隐藏，随工具块收尾）。 */
  wrap: HTMLElement;
  row: HTMLElement;
  detail: HTMLElement;
  /** `task` 调用的参数摘要原文（JSON，可能被 80 字截断）。 */
  argsSummary: string;
  /** 绑定的 run（null = 尚未绑定；被闸拒的调用保持 null 并 settled）。 */
  runId: string | null;
  /** 已落终态且没有 run 可绑（拒绝 / 参数非法）：不再参与绑定。 */
  settled: boolean;
  open: boolean;
  /** 自定义详情渲染（恢复路径用信封 JSON；null = 走 run 视图的默认渲染）。 */
  renderDetail: (() => void) | null;
  /** 恢复行的原始信封（快照 `subrun_runs` 对账 running → 终态时用它改写）。 */
  restoredEnvelope: Record<string, unknown> | null;
  /** 触发本次调用的身份（`tool_call.call_id`）；null = 旧后端 / 恢复出的旧记录。 */
  callId: string | null;
  /** 恢复行的 per-run 累计用量（多段合并 / 逐 run 汇总对账后的真值）。 */
  restoredUsage: { input: number; cached: number; output: number } | null;
}

/** 任务区消费的事件子集（`HarnessEvent` 的结构子集：单测可构造，不依赖 ipc）。
 *  `subagent_started.segment` 是 resume 判重的唯一依据（1 起、每段递增）：生产事件必带；
 *  这里是可选字段，只为让既有纯函数单测能构造不带段号的旧形态——不带段号 = 无判重依据，
 *  归约层按旧行为 resume（见 {@link isNewSegment}）。`subagent_progress` / `subagent_step` /
 *  `subagent_finished` 的 `segment` 同口径（生产必带；不带段号 = 无判重依据，按旧行为归约）。 */
export type SubrunEvent =
  | { type: "subagent_started"; run_id: string; segment?: number; agent: string; description: string; model: string; background: boolean }
  | { type: "subagent_progress"; run_id: string; segment?: number; rounds: number; tool_calls: number; last_tool: string | null; elapsed_ms: number }
  | { type: "subagent_step"; run_id: string; segment?: number; tool: string; summary: string }
  | { type: "subagent_finished"; run_id: string; segment?: number; agent: string; status: string; stopped_by?: string; rounds: number; model: string; input_tokens: number; cached_tokens: number; output_tokens: number; denied_calls: number; duration_ms: number; summary_chars: number; summary?: string };

/** 后端终态 → 行状态。`completed` / `aborted` 是后端的词，`done` / `stopped` 是行状态的词；
 *  未知值返回 null（调用方丢弃，不猜）。 */
export function subrunStatusOf(raw: unknown): SubrunStatus | null {
  switch (raw) {
    case "running":
      return "running";
    case "completed":
      return "done";
    case "partial":
      return "partial";
    case "failed":
      return "failed";
    case "aborted":
      return "stopped";
    default:
      return null;
  }
}

/** 面板只列运行中 / 等待批准的 run（历史任务在 transcript 的 `task` 工具行里）。 */
export function isLiveSubrun(run: SubrunView): boolean {
  return run.status === "running" || run.status === "waiting";
}

/** `subagent_started` 的段号是否构成该 run 的新段（resume 判定的唯一实现：事件接线层与归约层
 *  共用这一份，避免两处语义分叉）。没有同 run 的视图 = 新 run；有则**只有段号更大**才是新段——
 *  同段重复 / 旧段重放都返回 false。段号缺失（纯函数单测构造的旧形态）无判重依据，按旧行为视为
 *  新段。判据与 {@link mergeLiveSubruns} 的陈旧快照防线同口径（段号不增 = 旧回包）。 */
function isNewSegment(run: SubrunView | undefined, segment: number | undefined): boolean {
  return run === undefined || segment === undefined || segment > run.segments;
}

/** 过程 / 终态事件（progress / step / finished）的段号是否属于旧段：事件带段号且**小于**该 run
 *  的活跃段。这是 {@link isNewSegment} 的另一半——started 的「段号更大才是新段」与这三类的
 *  「段号更小才是旧段」都对着 `run.segments` 判，事件接线层 MUST NOT 另写一份。
 *  同段 = 当前活跃段，照常归约；更大段（started 尚未到达的乱序）不在此丢弃，保持既有归约行为
 *  （段基线重置是另一个议题，需单独立项）。 */
function isStaleSegmentEvent(run: SubrunView | undefined, segment: number | undefined): boolean {
  return run !== undefined && segment !== undefined && segment < run.segments;
}

/** 终态行（done / partial / failed / stopped）是否应冻结该过程事件：仅**同段**与**无段号**
 *  的迟到 progress / step——终态读数只由 finished 定稿。段号**大于**活跃段的乱序过程事件
 *  不在此列：它是本 change 的 non-goal，SHALL 保持 base 的既有归约行为，MUST NOT 被终态
 *  冻结丢弃。旧段（更小段号）由 {@link isStaleSegmentEvent} 先挡，这里不重复判更小段。 */
function isTerminalFrozenEvent(run: SubrunView, segment: number | undefined): boolean {
  return !isLiveSubrun(run) && (segment === undefined || segment === run.segments);
}

/** 事件归约（唯一的状态迁移点）：started 建行 / resume 段合并；progress / step 就地更新；
 *  finished 落终态。未知 run 的 progress / step / finished 一律忽略——重载后的迟到事件不得
 *  凭空造行。事件段号小于该 run 活跃段的 progress / step / finished 是旧段重放，同样原样忽略：
 *  MUST NOT 把在跑的新段翻成终态、MUST NOT 以新段基线再叠一份旧段读数（段号判定见
 *  {@link isNewSegment} / {@link isStaleSegmentEvent}）。终态行（done / partial / failed /
 *  stopped）迟到的**同段 / 无段号** progress / step 也原样忽略——终态读数只由 finished 写入，
 *  否则行读数会随迟到事件漂移、与 finished 汇总矛盾；段号**大于**活跃段的乱序过程事件不在
 *  终态冻结内，保持 base 归约（终态判定见 {@link isTerminalFrozenEvent}，与
 *  {@link attachRunApproval} 的「已收尾不翻回等待」同一 isLiveSubrun 口径）。 */
export function reduceSubruns(runs: readonly SubrunView[], event: SubrunEvent): SubrunView[] {
  switch (event.type) {
    case "subagent_started": {
      const existing = runs.find((run) => run.runId === event.run_id);
      // 同段重复 / 旧段的 started：段号不增即不是新段，原样返回——MUST NOT 复活已收尾的 run、
      //  不加段、不清读数与待批关联（重复投递不得制造非法状态；判重口径见 isNewSegment）。
      if (!isNewSegment(existing, event.segment)) return [...runs];
      if (existing !== undefined) {
        // resume 段：同一 run 的第二段。保留累计读数（记进段基线）、累加段数、回到运行态——
        // MUST NOT 清空读数或另立一行（审计：两段曾被讲成两个子代理）。
        return runs.map((run) =>
          run.runId !== event.run_id
            ? run
            : {
                ...run,
                agent: event.agent,
                description: event.description,
                model: event.model,
                background: event.background,
                status: "running",
                // 上一段的触顶原因不得延续到新段（design §4.1）；读数保留、原因复位。
                stoppedBy: null,
                // 段数取「现有 + 1」与事件段号的大者（跳段时以事件为准），与快照合并同口径。
                segments: Math.max(run.segments + 1, event.segment ?? 0),
                segmentBase: {
                  rounds: run.rounds,
                  toolCalls: run.toolCalls,
                  inputTokens: run.inputTokens,
                  cachedTokens: run.cachedTokens,
                  outputTokens: run.outputTokens,
                },
                approvalIds: [],
              },
        );
      }
      const next = runs.filter((run) => run.runId !== event.run_id);
      next.push({
        runId: event.run_id,
        agent: event.agent,
        description: event.description,
        model: event.model,
        background: event.background,
        status: "running",
        rounds: 0,
        toolCalls: 0,
        lastTool: null,
        steps: [],
        elapsedMs: 0,
        inputTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        // 段号以事件为准（与快照恢复 parseLiveSubruns 同口径）：首见即段 N 时不得谎报 1 段。
        segments: Math.max(1, event.segment ?? 1),
        segmentBase: null,
        stoppedBy: null,
        deniedCalls: 0,
        summaryChars: 0,
        summary: null,
        approvalIds: [],
      });
      return next;
    }
    case "subagent_progress":
      // 终态行迟到的同段 / 无段号 progress：读数只由 finished 定稿，原样返回；更大段保持 base
      // 归约（终态冻结口径见 isTerminalFrozenEvent）。
      return runs.map((run) =>
        run.runId !== event.run_id ||
        isStaleSegmentEvent(run, event.segment) ||
        isTerminalFrozenEvent(run, event.segment)
          ? run
          : {
              ...run,
              rounds: (run.segmentBase?.rounds ?? 0) + event.rounds,
              toolCalls: (run.segmentBase?.toolCalls ?? 0) + event.tool_calls,
              lastTool: event.last_tool,
              elapsedMs: event.elapsed_ms,
            },
      );
    case "subagent_step":
      // 终态行迟到的同段 / 无段号 step：不得往已收尾行追加步骤；更大段保持 base 归约
      // （终态冻结口径见 isTerminalFrozenEvent）。
      return runs.map((run) =>
        run.runId !== event.run_id ||
        isStaleSegmentEvent(run, event.segment) ||
        isTerminalFrozenEvent(run, event.segment)
          ? run
          : {
              ...run,
              lastTool: event.tool,
              steps: [...run.steps, { tool: event.tool, summary: event.summary }].slice(-20),
            },
      );
    case "subagent_finished": {
      const status = subrunStatusOf(event.status);
      if (status === null) return [...runs];
      return runs.map((run) =>
        run.runId !== event.run_id || isStaleSegmentEvent(run, event.segment)
          ? run
          : {
              ...run,
              agent: event.agent,
              model: event.model,
              status,
              stoppedBy: event.stopped_by ?? null,
              rounds: (run.segmentBase?.rounds ?? 0) + event.rounds,
              inputTokens: (run.segmentBase?.inputTokens ?? 0) + event.input_tokens,
              cachedTokens: (run.segmentBase?.cachedTokens ?? 0) + event.cached_tokens,
              outputTokens: (run.segmentBase?.outputTokens ?? 0) + event.output_tokens,
              deniedCalls: event.denied_calls,
              elapsedMs: event.duration_ms,
              summaryChars: event.summary_chars,
              summary: event.summary ?? run.summary,
              approvalIds: [],
            },
      );
    }
  }
}

/** 挂起批准项 → 行状态（waiting）+ 关联 id。已有终态的 run 不再翻回等待（事件乱序的防线）。 */
export function attachRunApproval(
  runs: readonly SubrunView[],
  runId: string,
  approvalId: string,
): SubrunView[] {
  return runs.map((run) => {
    if (run.runId !== runId) return run;
    if (!isLiveSubrun(run)) return run;
    return {
      ...run,
      status: "waiting",
      approvalIds: run.approvalIds.includes(approvalId)
        ? run.approvalIds
        : [...run.approvalIds, approvalId],
    };
  });
}

/** 决策 / 收回后的关联清理：最后一个待批项消失时行状态回到 running（design §19.2：
 *  拒绝后行状态从「等待批准」回到「运行中」，子运行继续）。 */
export function detachRunApproval(
  runs: readonly SubrunView[],
  approvalId: string,
): SubrunView[] {
  return runs.map((run) => {
    if (!run.approvalIds.includes(approvalId)) return run;
    const approvalIds = run.approvalIds.filter((id) => id !== approvalId);
    const status = approvalIds.length === 0 && run.status === "waiting" ? "running" : run.status;
    return { ...run, approvalIds, status };
  });
}

/** 后台 run 的异常终态（partial / failed / stopped）且用户尚未确认：控制区保留该行直到
 *  「知道了」——后台失败不得静默消失。 */
export function isUnconfirmedFailure(
  run: SubrunView,
  acknowledged: ReadonlySet<string>,
): boolean {
  return (
    !isLiveSubrun(run) &&
    run.background &&
    (run.status === "partial" || run.status === "failed" || run.status === "stopped") &&
    !acknowledged.has(run.runId)
  );
}

/** 进展条子任务段的可见集（唯一判据）：全部在跑的 run（含单个前台 run——change
 *  harness-plan-progress-dec16 推翻了「单前台 run 只住对话流」）+ 未确认的后台异常终态。 */
export function taskAreaRuns(
  runs: readonly SubrunView[],
  acknowledged: ReadonlySet<string>,
): SubrunView[] {
  return runs.filter((run) => isLiveSubrun(run) || isUnconfirmedFailure(run, acknowledged));
}

/** 计划条目的前端视图（`plan` 事件 / 快照 `plan` 字段；与 `src/bindings/PlanItem.ts` 同形，
 *  键名 snake_case 在这里转 camelCase）。宽容解析：形状不对的项丢弃。 */
export interface PlanItemView {
  content: string;
  activeForm: string;
  status: "pending" | "in_progress" | "completed";
}

export function parsePlan(raw: unknown): PlanItemView[] {
  if (!Array.isArray(raw)) return [];
  const items: PlanItemView[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const value = entry as Record<string, unknown>;
    const status = value.status;
    if (status !== "pending" && status !== "in_progress" && status !== "completed") continue;
    if (typeof value.content !== "string" || value.content === "") continue;
    const activeForm =
      typeof value.active_form === "string" && value.active_form !== ""
        ? value.active_form
        : value.content;
    items.push({ content: value.content, activeForm, status });
  }
  return items;
}

/** 进展条折叠态读数（唯一出口）：`done` = 已完成项数（Alex 2026-12-16 裁决：n 是完成数）。 */
export interface ProgressSummary {
  /** 折叠行主文案：当前进行项的 activeForm；无计划 / 无进行项时为 `fallback`（相位文案）。 */
  title: string;
  done: number;
  total: number;
  subtasks: number;
  pending: number;
  unconfirmed: number;
}

export function progressSummary(
  plan: readonly PlanItemView[],
  visibleRuns: readonly SubrunView[],
  fallback: string,
): ProgressSummary {
  const active = plan.find((item) => item.status === "in_progress");
  const live = visibleRuns.filter(isLiveSubrun);
  return {
    title: active !== undefined ? active.activeForm : fallback,
    done: plan.filter((item) => item.status === "completed").length,
    total: plan.length,
    subtasks: live.length,
    pending: live.filter((run) => run.status === "waiting").length,
    unconfirmed: visibleRuns.length - live.length,
  };
}

/** 进展条是否出现：本轮在跑且计划未全部完成，或有 live run / 待批 / 未确认失败（`visibleRuns` 非空）。
 *  全部收敛且本轮结束 → 不出现（变体 A：不常驻完成汇总）。 */
export function progressVisible(
  inFlight: boolean,
  plan: readonly PlanItemView[],
  visibleRuns: readonly SubrunView[],
): boolean {
  // 本轮在跑但既无计划也无子任务时，进展条只会复述阶段行（等待响应 / 生成中），不出现；
  // 上一轮留下的计划若已全部完成，下一轮的单问答也不得把它翻出来（全部完成即视为收起）。
  const planOpen = plan.length > 0 && plan.some((item) => item.status !== "completed");
  return (inFlight && planOpen) || visibleRuns.length > 0;
}

/** 自动展开判据：注意项里出现**新成员**才展开一次；同一批注意项在后续渲染里 MUST NOT 把用户手动折叠的
 *  进展条再顶开。 */
export function shouldAutoExpand(attention: readonly string[], seen: ReadonlySet<string>): boolean {
  return attention.some((id) => !seen.has(id));
}

/** 需要自动展开的注意项 id 集（待批 run + 未确认失败 run）；出现新成员时进展条自动展开
 *  一次，之后允许用户手动折叠。 */
export function attentionRunIds(
  visibleRuns: readonly SubrunView[],
  acknowledged: ReadonlySet<string>,
): string[] {
  return visibleRuns
    .filter((run) => run.status === "waiting" || isUnconfirmedFailure(run, acknowledged))
    .map((run) => run.runId);
}

/** 父会话快照的 live run 列表（`harness_state.live_subruns`）→ 任务行视图。切回 vault 时
 *  在跑的 run 只能从这份快照重建（事件在切走期间被 vault 过滤丢弃）。 */
export function parseLiveSubruns(raw: unknown): SubrunView[] {
  if (!Array.isArray(raw)) return [];
  const views: SubrunView[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const value = entry as Record<string, unknown>;
    if (typeof value.run_id !== "string" || value.run_id === "") continue;
    const number = (key: string): number => {
      const rawValue = value[key];
      return typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : 0;
    };
    const segment = number("segment");
    views.push({
      runId: value.run_id,
      agent: typeof value.agent === "string" ? value.agent : "",
      description: typeof value.description === "string" ? value.description : "",
      model: typeof value.model === "string" ? value.model : "",
      background: value.background === true,
      status: "running",
      rounds: number("rounds"),
      toolCalls: number("tool_calls"),
      lastTool: typeof value.last_tool === "string" ? value.last_tool : null,
      steps: [],
      elapsedMs: number("elapsed_ms"),
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      segments: segment > 0 ? segment : 1,
      segmentBase: null,
      stoppedBy: null,
      deniedCalls: 0,
      summaryChars: 0,
      summary: null,
      approvalIds: [],
    });
  }
  return views;
}

/** 快照的逐 run 终态汇总（`harness_state.subrun_runs`）→ 终态视图。恢复行对账与会话切回后的
 *  「后台异常待确认」都靠它；`running` 记录跳过（终态真源里不应出现在跑的 run）。 */
export function parseSubrunRuns(raw: unknown): SubrunView[] {
  if (!Array.isArray(raw)) return [];
  const views: SubrunView[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const value = entry as Record<string, unknown>;
    if (typeof value.run_id !== "string" || value.run_id === "") continue;
    const status = subrunStatusOf(value.status);
    if (status === null || status === "running" || status === "waiting") continue;
    const number = (key: string): number => {
      const rawValue = value[key];
      return typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : 0;
    };
    views.push({
      runId: value.run_id,
      agent: typeof value.agent === "string" ? value.agent : "",
      description: typeof value.description === "string" ? value.description : "",
      model: typeof value.model === "string" ? value.model : "",
      background: value.background === true,
      status,
      rounds: number("rounds"),
      toolCalls: number("tool_calls"),
      lastTool: null,
      steps: [],
      elapsedMs: number("duration_ms"),
      inputTokens: number("input_tokens"),
      cachedTokens: number("cached_tokens"),
      outputTokens: number("output_tokens"),
      segments: Math.max(1, number("segments")),
      segmentBase: null,
      stoppedBy: typeof value.stopped_by === "string" ? value.stopped_by : null,
      deniedCalls: 0,
      summaryChars: 0,
      summary: null,
      approvalIds: [],
    });
  }
  return views;
}

/** 逐 run 终态汇总并入本地视图：已有终态行以汇总的累计读数为准（保留事件带来的 steps /
 *  摘要）；在跑行不动（它的段基线由 `mergeLiveSubruns` 从这份终态行取）。 */
export function mergeTerminalSubruns(
  previous: readonly SubrunView[],
  terminal: readonly SubrunView[],
): SubrunView[] {
  const merged = new Map<string, SubrunView>();
  for (const run of previous) merged.set(run.runId, run);
  for (const fresh of terminal) {
    const old = merged.get(fresh.runId);
    if (old === undefined) {
      merged.set(fresh.runId, fresh);
      continue;
    }
    if (isLiveSubrun(old)) continue;
    merged.set(fresh.runId, {
      ...old,
      background: fresh.background,
      status: fresh.status,
      stoppedBy: fresh.stoppedBy,
      rounds: fresh.rounds,
      toolCalls: fresh.toolCalls,
      segments: Math.max(old.segments, fresh.segments),
      inputTokens: fresh.inputTokens,
      cachedTokens: fresh.cachedTokens,
      outputTokens: fresh.outputTokens,
      elapsedMs: fresh.elapsedMs || old.elapsedMs,
    });
  }
  return [...merged.values()];
}

/** 快照 live 列表与本地视图的合并（`applyTaskReadings` 的唯一入口）：在跑行以快照为权威——
 *  快照有 → 建行 / 更新读数；快照无 → 立即移除（切走期间收尾的 run 不得以运行中复活）。
 *  后台异常终态行（待确认）不在 live 列表里，原样保留。 */
export function mergeLiveSubruns(
  previous: readonly SubrunView[],
  live: readonly SubrunView[],
): SubrunView[] {
  const liveIds = new Set(live.map((run) => run.runId));
  const merged = new Map<string, SubrunView>();
  for (const run of previous) {
    if (isLiveSubrun(run) && !liveIds.has(run.runId)) continue;
    if (!isLiveSubrun(run)) merged.set(run.runId, run);
  }
  for (const fresh of live) {
    const old = merged.get(fresh.runId) ?? previous.find((run) => run.runId === fresh.runId);
    if (old === undefined) {
      merged.set(fresh.runId, fresh);
      continue;
    }
    if (isLiveSubrun(old)) {
      // 更早段的迟到快照不得回退读数（段号小 = 旧回包）：保留 existing 视图。
      if (fresh.segments < old.segments) {
        merged.set(fresh.runId, old);
        continue;
      }
      const resumed = fresh.segments > old.segments;
      // 快照里的 rounds / tool_calls 是**段内**值；累计 = 段基线 + 本段段内值。基线来自
      // 上一段终态汇总（首次 resume）或本视图已建立的 segmentBase。MUST NOT 与累计值取
      // Math.max——那会让第二次快照后读数冻结（评审 r2 P1-2）。
      const base = resumed
        ? {
            rounds: old.rounds,
            toolCalls: old.toolCalls,
            inputTokens: old.inputTokens,
            cachedTokens: old.cachedTokens,
            outputTokens: old.outputTokens,
          }
        : (old.segmentBase ?? {
            rounds: 0,
            toolCalls: 0,
            inputTokens: 0,
            cachedTokens: 0,
            outputTokens: 0,
          });
      merged.set(fresh.runId, {
        ...old,
        agent: fresh.agent || old.agent,
        description: fresh.description || old.description,
        model: fresh.model || old.model,
        background: fresh.background,
        rounds: base.rounds + fresh.rounds,
        toolCalls: base.toolCalls + fresh.toolCalls,
        lastTool: fresh.lastTool ?? old.lastTool,
        // 用时按当前段快照（首次与后续同口径）：上一段的 duration 不得延续。
        elapsedMs: fresh.elapsedMs,
        segments: fresh.segments,
        segmentBase: resumed ? base : old.segmentBase,
        inputTokens: base.inputTokens,
        cachedTokens: base.cachedTokens,
        outputTokens: base.outputTokens,
      });
      continue;
    }
    // 陈旧快照防线：同一段的迟到回包不得把已收尾的 run 复活成「新段」。resume 段的段号必然
    // 更大，因此只有 fresh.segments 更大时才按 resume 续上。
    if (fresh.segments <= old.segments) continue;
    // 上一段已收尾、新段在跑（切走期间发生 resume）：同一身份续上，段数 +1、读数从段基线起。
    merged.set(fresh.runId, {
      ...old,
      agent: fresh.agent || old.agent,
      description: fresh.description || old.description,
      model: fresh.model || old.model,
      background: fresh.background,
      status: "running",
      stoppedBy: null,
      // 快照里的 live 读数是**段内**值：跨段累计 = 上一段汇总 + 本段已到达的读数。
      rounds: old.rounds + fresh.rounds,
      toolCalls: old.toolCalls + fresh.toolCalls,
      // 本段用时取快照；上一段的 duration 不得延续（评审 r2 P1-2）。
      elapsedMs: fresh.elapsedMs,
      segments: Math.max(old.segments + 1, fresh.segments),
      segmentBase: {
        rounds: old.rounds,
        toolCalls: old.toolCalls,
        inputTokens: old.inputTokens,
        cachedTokens: old.cachedTokens,
        outputTokens: old.outputTokens,
      },
      approvalIds: [],
    });
  }
  return [...merged.values()];
}

/** 恢复路径的同一 run 多段信封合并（M822 / 评审 r3 P1-2）：恢复后只保留**一个任务身份**，
 *  段数取最大、rounds / steps / tokens / 用时求和，终态与摘要取最近一段。纯函数，单测直接驱动。 */
export function mergeRestoredEnvelopes(
previous: Record<string, unknown>,
next: Record<string, unknown>,
): Record<string, unknown> {
const number = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const prevSegment = number(previous.segment);
const nextSegment = number(next.segment);
const latest = nextSegment >= prevSegment ? next : previous;
const pick = (key: string): unknown =>
  typeof latest[key] === "string" && (latest[key] as string) !== ""
    ? latest[key]
    : previous[key];
const calls: Record<string, number> = {};
for (const source of [previous.tool_calls, next.tool_calls]) {
  if (typeof source !== "object" || source === null) continue;
  for (const [tool, count] of Object.entries(source as Record<string, unknown>)) {
    const value = number(count);
    calls[tool] = (calls[tool] ?? 0) + value;
  }
}
const usageSum = (key: string): number => {
  const read = (source: unknown): number => {
    if (typeof source !== "object" || source === null) return 0;
    return number((source as Record<string, unknown>)[key]);
  };
  return read(previous.usage) + read(next.usage);
};
return {
  ...previous,
  ...latest,
  agent: pick("agent"),
  model: pick("model"),
  segment: Math.max(prevSegment, nextSegment),
  status: latest.status,
  stopped_by: latest.stopped_by,
  ok: latest.ok,
  code: latest.code,
  message: latest.message,
  summary: typeof latest.summary === "string" ? latest.summary : previous.summary,
  call_id: latest.call_id ?? previous.call_id,
  rounds: number(previous.rounds) + number(next.rounds),
  tool_calls: calls,
  usage: {
    input_tokens: usageSum("input_tokens"),
    cached_tokens: usageSum("cached_tokens"),
    output_tokens: usageSum("output_tokens"),
  },
  duration_ms: number(previous.duration_ms) + number(next.duration_ms),
};
}

/** 信封里的 per-run 用量（合并后的信封同样适用）。 */
function envelopeUsageOf(
envelope: Record<string, unknown>,
): { input: number; cached: number; output: number } {
const usage =
  typeof envelope.usage === "object" && envelope.usage !== null
    ? (envelope.usage as Record<string, unknown>)
    : null;
const read = (key: string): number => {
  const value = usage?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};
return {
  input: read("input_tokens"),
  cached: read("cached_tokens"),
  output: read("output_tokens"),
};
}

/** 行状态词（终态词永不截断；running 的脉冲点只承载颜色，词始终可读）。 */
export function subrunStatusWord(status: SubrunStatus, lang: Language = currentLanguage()): string {
  switch (status) {
    case "running":
      return t("D484", undefined, lang);
    case "waiting":
      return t("D416", undefined, lang);
    case "done":
      return t("D485", undefined, lang);
    case "partial":
      return t("D486", undefined, lang);
    case "failed":
      return t("D487", undefined, lang);
    case "stopped":
      return t("D488", undefined, lang);
  }
}

/** 触顶原因词（`stopped_by` 的值域；未知值原样返回，不吞掉信息——诊断可知、界面可见）。 */
export function subrunStoppedByWord(reason: string, lang: Language = currentLanguage()): string {
  switch (reason) {
    case "rounds":
      return t("D501", undefined, lang);
    case "tokens":
      return t("D502", undefined, lang);
    case "time":
      return t("D503", undefined, lang);
    case "quota":
      return t("D504", undefined, lang);
    case "error":
      return t("D505", undefined, lang);
    default:
      return reason;
  }
}

/** 自动回合触顶提示行的文案（tasks §10.8）：`blocked` 的两种值各一句；点过「继续」后
 *  同一行换成结果句（不再显示按钮）。未触顶返回 null（提示行整行不出现）。 */
export function autoWakeAlertText(
  blocked: string | null,
  max: number,
  continued: boolean,
  lang: Language = currentLanguage(),
): string | null {
  if (continued) return t("D494", undefined, lang);
  if (blocked === "chain_limit") return t("D492", { max }, lang);
  if (blocked === "stopped") return t("D493", undefined, lang);
  return null;
}

/** 用时读数（短串：`48s` / `1m12s` / `1h05m`）。 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const pad = (value: number): string => String(value).padStart(2, "0");
  if (hours > 0) return `${hours}h${pad(minutes)}m`;
  if (minutes > 0) return `${minutes}m${pad(seconds)}s`;
  return `${seconds}s`;
}

/** 按模型用量区的一行（tasks §10.6）：键 = 模型 id，值 = `subrun_usage` 的一个桶。 */
export interface SubrunUsageRow {
  model: string;
  text: string;
}

/** `subrun_usage`（快照字段）→ 读数行。缺键 / 形状不识别的桶跳过（不伪造 0 读数）。 */
export function subrunUsageRows(
  usage: unknown,
  lang: Language = currentLanguage(),
): SubrunUsageRow[] {
  if (typeof usage !== "object" || usage === null) return [];
  const rows: SubrunUsageRow[] = [];
  for (const [model, bucket] of Object.entries(usage as Record<string, unknown>)) {
    if (typeof bucket !== "object" || bucket === null) continue;
    const value = bucket as Record<string, unknown>;
    const number = (key: string): number | null => {
      const raw = value[key];
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    };
    const input = number("input");
    const output = number("output");
    if (input === null || output === null) continue;
    rows.push({
      model,
      text: t(
        "D507",
        {
          input: formatTokenCount(input),
          cached: formatTokenCount(number("cached") ?? 0),
          output: formatTokenCount(output),
          segments: number("segments") ?? 0,
        },
        lang,
      ),
    });
  }
  rows.sort((a, b) => a.model.localeCompare(b.model));
  return rows;
}

/** 会话聚合的呈现形态：单桶不分桶（只给总量，模型名隐去）；≥2 桶才按模型分组。 */
export interface SubrunUsageSummary {
  grouped: boolean;
  rows: SubrunUsageRow[];
}

export function subrunUsageSummary(
  usage: unknown,
  lang: Language = currentLanguage(),
): SubrunUsageSummary {
  const rows = subrunUsageRows(usage, lang);
  if (rows.length <= 1) {
    return { grouped: false, rows: rows.map((row) => ({ model: "", text: row.text })) };
  }
  return { grouped: true, rows };
}

/** 单次用量读数（transcript `task` 行详情；live 与恢复同一行文案）。全零 = 没有真读数 → 空串
 *  （不伪造 0）。 */
export function subrunUsageLine(
  usage: {
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
  },
  lang: Language = currentLanguage(),
): string {
  const total = usage.inputTokens + usage.cachedTokens + usage.outputTokens;
  if (total <= 0) return "";
  return t(
    "D876",
    {
      input: formatTokenCount(usage.inputTokens),
      cached: formatTokenCount(usage.cachedTokens),
      output: formatTokenCount(usage.outputTokens),
    },
    lang,
  );
}

/** 行详情的元信息段（模型 · 步数 · 用时 · 触顶原因）。`rounds` 只在 `stopped_by = rounds`
 *  时作为原因出现——它是预算词，不是进度读数。 */
export function subrunDetailMeta(
  run: SubrunView,
  lang: Language = currentLanguage(),
): string[] {
  const parts: string[] = [];
  if (run.model !== "") parts.push(t("D495", { model: run.model }, lang));
  parts.push(t("D875", { steps: run.toolCalls || run.steps.length }, lang));
  if (run.elapsedMs > 0) parts.push(t("D497", { duration: formatDuration(run.elapsedMs) }, lang));
  if (run.stoppedBy === "rounds") {
    parts.push(t("D878", { rounds: run.rounds }, lang));
  } else if (run.stoppedBy !== null) {
    parts.push(t("D498", { reason: subrunStoppedByWord(run.stoppedBy, lang) }, lang));
  }
  return parts;
}

/** 后台完成通知的一个 run 行（`notice` 事件的 `runs[]`）。 */
export interface NoticeRunView {
  runId: string;
  agent: string;
  description: string;
  status: string;
  stoppedBy: string | null;
  summary: string;
}

/** `notice` 事件 / 快照通知行的载荷宽容解析。 */
export function noticeRunsOf(raw: unknown): NoticeRunView[] {
  if (!Array.isArray(raw)) return [];
  const runs: NoticeRunView[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.agent !== "string") continue;
    runs.push({
      runId: typeof item.run_id === "string" ? item.run_id : "",
      agent: item.agent,
      description: typeof item.description === "string" ? item.description : "",
      status: typeof item.status === "string" ? item.status : "",
      stoppedBy: typeof item.stopped_by === "string" ? item.stopped_by : null,
      summary: typeof item.summary === "string" ? item.summary : "",
    });
  }
  return runs;
}

/** 通知头：单条点名 agent，多条说明「已合并为一条」（design §19.3）。 */
export function noticeHeadline(runs: readonly NoticeRunView[], lang: Language = currentLanguage()): string {
  if (runs.length === 1) return t("D514", { agent: runs[0]?.agent ?? "" }, lang);
  return t("D515", { count: runs.length }, lang);
}

/** 通知里的单个 run 行：`agent · description — 状态（触顶原因）— 摘要首行`。
 *  状态词与行状态共用 `subrunStatusWord`，不另写一份。 */
export function noticeLineText(run: NoticeRunView, lang: Language = currentLanguage()): string {
  const status = subrunStatusOf(run.status);
  const statusWord = status === null ? run.status : subrunStatusWord(status, lang);
  const statusPart =
    run.stoppedBy !== null
      ? t("D518", { status: statusWord, reason: subrunStoppedByWord(run.stoppedBy, lang) }, lang)
      : statusWord;
  const summary = run.summary.trim();
  const head = run.description === "" ? run.agent : `${run.agent} · ${run.description}`;
  return summary === "" ? `${head} — ${statusPart}` : `${head} — ${statusPart} — ${summary}`;
}

/** 快照恢复路径的通知正文解析（`role: "notice"` 的 `text` 是后端渲染好的展示串：
 *  固定前缀一句 + 每个 run 一行 `- agent（description）：status — summary` + 固定收尾一句）。
 *  解析失败（零 `- ` 行）时返回空数组，调用方回落「整段原文上屏」——不丢内容、不伪造结构。 */
export function parseNoticeDisplayText(text: string): NoticeRunView[] {
  const runs: NoticeRunView[] = [];
  for (const line of text.split("\n")) {
    const match = /^-\s*(.+?)（(.*?)）：(.*)$/.exec(line.trim());
    if (match === null) continue;
    const [, agent, description, tail] = match;
    const split = /^(.*?)(（(.+)）)?(?:\s+—\s+(.*))?$/.exec(tail);
    const statusText = (split?.[1] ?? tail).trim();
    const stoppedBy = split?.[3] ?? null;
    const summary = (split?.[4] ?? "").trim();
    runs.push({
      runId: "",
      agent: agent ?? "",
      description: description ?? "",
      status: statusText,
      stoppedBy,
      summary,
    });
  }
  return runs;
}

/** 批准请求的发起者（ipc 的 `ApprovalSource` 结构子集；宽容解析）。 */
export function parseApprovalSource(value: unknown):
  | { kind: "interactive" }
  | { kind: "subrun"; agent: string; run_id: string; description: string }
  | null {
  if (typeof value !== "object" || value === null) return null;
  const source = value as Record<string, unknown>;
  if (source.kind === "interactive") return { kind: "interactive" };
  if (source.kind === "subrun" && typeof source.run_id === "string") {
    return {
      kind: "subrun",
      agent: typeof source.agent === "string" ? source.agent : "",
      run_id: source.run_id,
      description: typeof source.description === "string" ? source.description : "",
    };
  }
  return null;
}

/** 留存健康读数（change add-persistence-health-status-nov23 design §4.4 / §4.7）。
 *
 * 快照 `persistence` 与 `persistence` 事件同键同值，本函数是**两路共用的唯一解析**：
 * 缺 `persistence` / `history_gap` / `history_written` 键按旧后端宽容（`ok` /
 * `present=false` / `history_written=true`，不误报「尚未落盘」），MUST NOT 因缺键显示状态行。
 */
export interface PersistenceView {
  state: "ok" | "degraded";
  severity: "history" | "annotation" | null;
  historyWritten: boolean;
  gap: boolean;
}

export function persistenceViewOf(raw: unknown): PersistenceView {
  const fallback: PersistenceView = {
    state: "ok",
    severity: null,
    historyWritten: true,
    gap: false,
  };
  if (typeof raw !== "object" || raw === null) return fallback;
  const object = raw as Record<string, unknown>;
  const gapRaw = object.history_gap;
  const gap =
    typeof gapRaw === "object" &&
    gapRaw !== null &&
    (gapRaw as Record<string, unknown>).present === true;
  const state = object.state === "degraded" ? "degraded" : "ok";
  const severity =
    object.severity === "history"
      ? "history"
      : object.severity === "annotation"
        ? "annotation"
        : null;
  const historyWritten =
    typeof object.history_written === "boolean" ? object.history_written : true;
  return { state, severity, historyWritten, gap };
}

/** 警示块文案（缺口优先；`history_written=false` 且存在告警时追加直白的退出风险句）。
 *  健康（`ok` 且无缺口）返回 null ⇒ 元素 `hidden`。 */
export function persistenceText(view: PersistenceView): string | null {
  let text: string;
  if (view.gap) {
    text = view.state === "ok" ? t("D950") : t("D951");
  } else if (view.state === "degraded") {
    text = view.severity === "annotation" ? t("D953") : t("D952");
  } else {
    return null;
  }
  return view.historyWritten ? text : `${text} ${t("D954")}`;
}

/** 本逻辑会话是否该给一条首次 history sticky：仅当进入 history（含缺口首次出现）且该 vault
 *  的「已提示」标记尚未置位。`annotation` 只亮状态行，不触发 sticky。 */
export function persistenceStickyDue(
  view: PersistenceView,
  vault: string | null,
  shown: ReadonlySet<string>,
): boolean {
  const historyNow =
    view.gap || (view.state === "degraded" && view.severity === "history");
  return historyNow && !shown.has(vault ?? "");
}

// 会话令牌准入的三条纯函数与「按 vault 分账」的水位账本在独立模块（change
// add-harness-message-withdraw-nov26 / K3 复审 P1-1）：单例水位会让切到 token 更小的 vault 后
// 的合法事件被持续误判。这里只消费，并保留原有导出面（`harness-persistence.test.ts` 与既有
// 调用方按原路径取用）。
import {
  createSessionTokenLedger,
  persistenceEventAdmitted,
  persistenceSessionTokenOf,
  persistenceSnapshotAdmitted,
} from "./harness-session-tokens";
export { persistenceEventAdmitted, persistenceSessionTokenOf, persistenceSnapshotAdmitted };

export function createHarnessPanel(deps: HarnessPanelDeps): HarnessPanelHandle {
  const { shell, editor } = deps;
  linkMenuPort = deps.linkMenu ?? null;
  linkMenuFallbackFocus = () => composerView.focus();

  // SVG 命名空间在模块层（`SVG_NS`）：块级全屏钮的四角框图标由模块层的渲染件建，
  // toggle 火花 / 发送钮两态 glyph / 工具 ✓ / 思考 chevron 与本函数共用同一份常量。

  // ── DOM：toggle 钮（标题栏动作钮槽位，钉右端；HP1 起产品标识块在 traffic 灯区，
  // 右端只有这颗钮）─────────────────────────────────────────────────────────
  const toggleButton = document.createElement("button");
  toggleButton.type = "button";
  toggleButton.className = "titlebar-action lumir-hp-toggle";
  toggleButton.setAttribute("aria-pressed", "false");
  // 钮面 = 原型同款火花 SVG（四角星，viewBox 16，原型 phase2-harness-chat index.html 的
  // #harness-toggle；4e011d6 原型目录已退役，SVG 经 DOM API 内联构建——本模块无 innerHTML
  // 的渲染纪律不变）。可见文本 D326 随图标化退场（编号停用）；悬停提示 / 读屏名仍走
  // D327（M370，Alex「Chat 字样用图标吧，像原型那样」）。开态 accent 高亮沿用
  // .titlebar-action[aria-pressed="true"] 的既有条款（与原型 :1184 同方案）。
  // 本钮不需要 mousedown preventDefault：click 后经 deps.togglePane 交装配层开合（焦点移交
  // 在那一边），按钮瞬时持焦无所谓；「别抢焦点」的 preventDefault 若真需要，
  // MUST NOT 挂容器级元素（REVIEW.md 「标题栏 preventDefault」条）。
  const toggleSpark = document.createElementNS(SVG_NS, "svg");
  toggleSpark.setAttribute("width", "14");
  toggleSpark.setAttribute("height", "14");
  toggleSpark.setAttribute("viewBox", "0 0 16 16");
  toggleSpark.setAttribute("fill", "currentColor");
  toggleSpark.setAttribute("aria-hidden", "true");
  const toggleSparkPath = document.createElementNS(SVG_NS, "path");
  toggleSparkPath.setAttribute("d", "M8 1.5 9.6 6.4 14.5 8 9.6 9.6 8 14.5 6.4 9.6 1.5 8l4.9-1.6z");
  toggleSpark.append(toggleSparkPath);
  // 活动状态点（change add-harness-activity-presence D1）：常驻 DOM、锚在钮内右下角，
  // 空闲态由 CSS（`[data-activity="idle"]` 下的 `display:none`）不产生任何上屏像素——
  // 既有整页基线因此零漂移，三态的「在场」由结构断言守卫（design §2 零漂移）。
  const toggleDot = document.createElement("span");
  toggleDot.className = "lumir-hp-toggle-dot";
  toggleDot.setAttribute("aria-hidden", "true");
  toggleButton.append(toggleSpark, toggleDot);
  shell.titlebar.append(toggleButton);
  // 状态的可读承载（spec「可访问性」）：钮的可访问描述经 `aria-describedby` 指向这段**视觉
  // 隐藏**的状态文本——6px 的点在 AX 里不可见，三态必须同时可读（不单靠颜色）。
  // 终态到达经 `aria-live="polite"` 播报一次；在途开始不播报（用户刚按下发送，他知道）。
  const activityStatus = document.createElement("span");
  activityStatus.className = "lumir-hp-toggle-status";
  activityStatus.id = `lumir-hp-activity-status-${(panelSeq += 1)}`;
  activityStatus.setAttribute("aria-live", "polite");
  toggleButton.setAttribute("aria-describedby", activityStatus.id);
  // 挂**钮内**（不是标题栏的同级节点）：标题栏的子节点集合是骨架合同的一部分
  // （`m149-tabs` / `restyle-skeleton` 断言空态只有 traffic 区 + 动作钮两枚可见子节点），
  // 多一枚同级节点会把「零漂移」变成「标题栏多了一个孩子」。绝对定位 + clip 隐藏 ⇒ 不占版面、
  // 不上屏，也不进 `offsetParent` 那类可见性判据。
  toggleButton.append(activityStatus);

  // ── DOM：标题栏 harness 段（.lumir-hp-seg，HP1，Alex 点子 1）────────────────
  // 面板不再有头部栏：会话身份（名下拉）与新建会话钮上移进标题栏，与编辑器 pane 的标签段
  // 同构。段是长驻元素（hidden 随 attach 状态翻），装配层在 harness pane 分栏时插进标题栏
  // 并管宽度（按分隔条的实测位置定宽——段左缘与分隔条对齐，见 main.ts 的 alignTitlebarSlots）。
  const seg = document.createElement("div");
  seg.className = "lumir-hp-seg";
  // ⌃G 的焦点所在 pane 判据（src/escape-router.ts 的 focusPaneOf）：标题栏上的会话段不在面板子树里，单独标注。
  seg.dataset.lumirPane = "harness";
  seg.setAttribute("role", "group");
  seg.hidden = true;
  // 会话名钮 + 浮层同挂一层 wrapper（M351，finding 20261006-worker-hp4）：浮层 MUST NOT 嵌在
  // <button> 内——WKWebView 把「嵌在 button 里的 button」当叶子，AX 树不暴露浮层项。
  // wrapper 是 absolute 定位的包含块（紧贴按钮，坐标语义与「锚在钮内」等价）。
  const sessionWrap = document.createElement("span");
  sessionWrap.className = "lumir-hp-sessionwrap";
  const sessionButton = document.createElement("button");
  sessionButton.type = "button";
  sessionButton.className = "lumir-hp-session";
  sessionButton.setAttribute("aria-haspopup", "menu");
  sessionButton.setAttribute("aria-expanded", "false");
  const sname = document.createElement("span");
  sname.className = "lumir-hp-sname";
  const schev = document.createElement("span");
  schev.className = "lumir-hp-schev";
  schev.setAttribute("aria-hidden", "true");
  schev.textContent = "▾"; // i18n-exempt: glyph（下指 chevron 图形，非文案）
  sessionButton.append(sname, schev);
  // 待批状态词（change fix-harness-approval-visibility-nov23 design §6.1）：标题栏是**滚动区
  // 之外**的审批信号——面板打开（分栏）时 toggle 钮按既有退让条款隐藏，段是此刻唯一在场且
  // 可见的标题栏承载。`role="status"` 隐式 polite；与 toggle 的 aria-live **互斥可见**，
  // 同一时刻只有一个 live 区域在场。文本与显隐都由 applyActivityBadge 一处写（与 toggle 同源、
  // 同 D416 串）。非待批时 `[hidden]` 零像素、不占 flex 间距；TEXT 是信号本身，不加底色 / 边框。
  const segStatus = document.createElement("span");
  segStatus.className = "lumir-hp-seg-status";
  segStatus.setAttribute("role", "status");
  segStatus.hidden = true;
  const segNew = document.createElement("button");
  segNew.type = "button";
  segNew.className = "lumir-hp-seg-new";
  const segNewPlus = document.createElement("span");
  segNewPlus.className = "lumir-hp-plus";
  segNewPlus.setAttribute("aria-hidden", "true");
  segNewPlus.textContent = "＋"; // i18n-exempt: glyph（全角加号图形，非文案）
  segNew.append(segNewPlus); // M406：纯加号图标钮（可见文字退场，悬停/读屏名 D330 见 applyLabels）
  // 会话浮层（M406）：只有本 vault 历史会话选择器（原「新建会话」动作项退场——新建归首行
  // 加号钮，两个入口一个语义收窄为一个）。清单每次打开现拉现建（会话在对话进行中持续增长，
  // 不囤旧清单）；每行 = 恢复钮 + 删除钮（行内确认，M406 会话删除）；空历史时浮层不开。
  const sessPop = document.createElement("div");
  sessPop.className = "lumir-hp-sesspop";
  sessPop.setAttribute("role", "menu");
  // 初始收起态也走唯一写入口（M442）：`hidden` 与 `aria-expanded` 两面同源派生。
  applySessPop(false);
  const sessList = document.createElement("div");
  sessList.className = "lumir-hp-sesspop-list";
  sessList.hidden = true;
  // 并发脚注（change harness-multisession-dec16）：只在有排队会话时出现。
  const sessFoot = document.createElement("div");
  sessFoot.className = "lumir-hp-sesspop-cap";
  sessFoot.hidden = true;
  sessPop.append(sessList, sessFoot);
  sessionWrap.append(sessionButton, sessPop);
  // 位置合同（design §6.1）：会话名 → 状态词 → 加号钮。状态词 `flex: none`，让会话名链路先
  // 收缩 / 省略（窄段下状态词与加号钮 MUST NOT 被段的 overflow 裁掉）。
  seg.append(sessionWrap, segStatus, segNew);
  // 段进标题栏（toggle 钮之前；hidden 长驻，在场与否随 attach 状态翻）——装配层只管宽度
  //（applySplitRatio 把它当 harness pane 的标题栏槽设 flexGrow）。
  shell.titlebar.insertBefore(seg, toggleButton);

  // ── DOM：面板本体（pane 内容件；挂载目标由装配层经 attachTo 给，dock 列已移除）──
  const panel = document.createElement("aside");
  panel.className = "lumir-harness";
  panel.dataset.lumirPane = "harness";
  panel.hidden = true;

  // HP1：头部栏整条上移进标题栏 harness 段（见上方 .lumir-hp-seg），面板本体从 transcript
  // 开始；ctx% 读数与常驻警示句随头部栏退场（读数迁入 composer 控制行是后续 mission 的面）。

  // ── transcript 视口层 + 「回到底部」浮钮（M644，change improve-harness-streaming-scroll §4）──
  // 浮钮 MUST NOT 放进 `.lumir-hp-transcript` 内容流：那是滚动容器，绝对定位的子节点会随内容
  // 滚出视口（消息摘录钮是「跟选区走」的相反需求，定位口径不可复用）。因此 transcript 外包一层
  // 视口层做定位基准——盒模型逐值不动（视口层接管 transcript 原来的 flex 位，transcript 在层内
  // 继续吃满），既有视觉基线在浮钮 hidden 时零像素漂移。
  const transcriptViewport = document.createElement("div");
  transcriptViewport.className = "lumir-hp-transcript-viewport";

  const transcript = document.createElement("div");
  transcript.className = "lumir-hp-transcript";
  // preview 主题 scope 镜像：cm-lp-tok-* 着色与 cm-lp-inline-code 药丸的规则值只定义在
  // src/preview/theme.ts 一处，这里只搬 scope 类（机制与守卫见 src/overlay-scope.ts）。
  mirrorThemeScope(editor.view.dom, transcript, "lumir-hp-transcript");
  // 面板里的块级全屏（M634）来源在编辑器根之外：transcript 带上「已镜像宿主」标记，遮罩的
  // 主题 scope 据此取到同一批 CM 生成类（解析见 src/overlay-scope.ts）。标记必须在镜像之后
  // 加——`mirrorThemeScope` 会按「基类 + 镜像类」重写容器的 className。
  transcript.classList.add(THEME_SCOPE_HOST_CLASS);

  // 「回到底部」浮钮（M644）：脱离态的常驻导航件，浮在视口层右下角、不随内容滚动。默认
  // hidden（只有脱离态才出现，D2）；可键盘聚焦（Tab 到它 + Enter 回底，D4 不新增键位）。
  const jumpBottom = document.createElement("button");
  jumpBottom.type = "button";
  jumpBottom.className = "lumir-hp-jumpbottom";
  jumpBottom.hidden = true;
  // 图标 = ↓（DOM API 构造，本模块无 innerHTML 的渲染纪律；与发送钮 glyph 同一条构造口径）。
  const jumpBottomIcon = document.createElementNS(SVG_NS, "svg");
  jumpBottomIcon.setAttribute("width", "11");
  jumpBottomIcon.setAttribute("height", "11");
  jumpBottomIcon.setAttribute("viewBox", "0 0 12 12");
  jumpBottomIcon.setAttribute("fill", "none");
  jumpBottomIcon.setAttribute("stroke", "currentColor");
  jumpBottomIcon.setAttribute("stroke-width", "1.6");
  jumpBottomIcon.setAttribute("stroke-linecap", "round");
  jumpBottomIcon.setAttribute("stroke-linejoin", "round");
  jumpBottomIcon.setAttribute("aria-hidden", "true");
  const jumpBottomPath = document.createElementNS(SVG_NS, "path");
  jumpBottomPath.setAttribute("d", "M6 2v8M2.5 6.5 6 10l3.5-3.5");
  jumpBottomIcon.append(jumpBottomPath);
  // 未读圆点（D3）：布尔提示，不是计数；`aria-hidden`——可访问名随未读态变化，屏幕阅读器
  // 从名字感知（design §4.3）。
  const jumpBottomDot = document.createElement("span");
  jumpBottomDot.className = "lumir-hp-jumpbottom-dot";
  jumpBottomDot.setAttribute("aria-hidden", "true");
  jumpBottom.append(jumpBottomIcon, jumpBottomDot);
  transcriptViewport.append(transcript, jumpBottom);

  // 块级全屏的渲染期接线（change add-harness-block-fullscreen）：模块层的渲染件不认识面板根，
  // 装配层按**来源**（发起钮）推导主题 scope 宿主——trigger 在 transcript 内，遮罩自己会走到
  // 上面那块「已镜像宿主」。
  // 端口未注入时 `deps.blocks` 为空——钮照常渲染、点击无动作（与触发钮 widget 的 opener 同口径）。
  const blockOpeners: HarnessBlockOpeners = {
    code: (render, label, trigger) => deps.blocks?.openCodeBlock(render, label, trigger),
    table: (source, label, trigger) => deps.blocks?.openTable(source, label, trigger, harnessSnapshotActivation),
  };

  const emptyHint = document.createElement("div");
  emptyHint.className = "lumir-hp-empty";
  // 空 transcript 的 tips（change harness-composer-and-tips-dec17）：与 content pane 共用
  // createWorkspaceTips 的结构 / 样式，只放 Harness 面板、Harness 会话与新建会话三条；内容在 applyEmptyTips
  // 里按当前语言整块重建。

  // 上下文标签（chip）：change harness-composer-and-tips-dec17 起挂在 composer 底栏（.lumir-hp-ctl）里，
  // 与模型 / 模式选择器同一行（此前 M370 起是 composerBox 上方独立一行）。发送前可核对的读数仍与输入同区。
  const chip = document.createElement("div");
  chip.className = "lumir-hp-chip";

  // ── composer 区（M351 视觉还原，change harness-pane-visual-fidelity design §2.5/§3.2）──
  // 原型形态：输入区与控制行收进同一个圆角卡片容器（.lumir-hp-composer-box，原型 .h-box），
  // 控制行在容器底 = [模型 chip][ctx 读数][spacer][图标发送钮]。空间紧（原型实测约
  // 346px）：chip 与读数都是小体量只读件，输入区吃剩余弹性宽。上下文 chip 现已在控制行内。
  const composerArea = document.createElement("div");
  composerArea.className = "lumir-hp-composer-area";
  const composerBox = document.createElement("div");
  composerBox.className = "lumir-hp-composer-box";
  const ctl = document.createElement("div");
  ctl.className = "lumir-hp-ctl";

  // 合并选择器 chip（M373，harness-selector-merge；原型 design/prototypes/harness-selector-merge，已删，见 git 历史）：
  // 可见文本 = 「model · effort」双读数（U+00B7 分隔，Alex 裁决「不需要显示 provider，只需要
  // model · effort」）；provider 不进 chip 读数，只在浮层里选。形态逐值沿用现行 chip 配方
  // （无边框小标签、24px 高、r5、fs-label-s、text-2、hover 给底、chevron ▾；max-width 96px →
  // 224px，双 chip 合一格的空间账见原型 NOTES）。截断纪律（Alex 裁决「只截 model 名，保住
  // effort」）：model 名单独 min-width:0 + ellipsis，分隔符 / effort / chevron 三格 flex:none。
  // chip 本体永不禁用——effort 不支持时仅 effort 读数置灰（text-3）+ hover hint（D394）。
  // chip + 浮层 + hint 泡同挂 wrapper（M351，finding 20261006-worker-hp4，与会话名钮同一条
  // 修复）：浮层挪出 <button>，WKWebView 的 AX 树才暴露浮层项；wrapper 是 absolute 定位的包含块。
  const modelWrap = document.createElement("span");
  modelWrap.className = "lumir-hp-modelwrap";
  const modelChip = document.createElement("button");
  modelChip.type = "button";
  modelChip.className = "lumir-hp-model";
  modelChip.setAttribute("aria-haspopup", "menu");
  modelChip.setAttribute("aria-expanded", "false");
  modelChip.hidden = true;
  const modelName = document.createElement("span");
  modelName.className = "lumir-hp-model-name";
  const modelSep = document.createElement("span");
  modelSep.className = "lumir-hp-model-sep";
  modelSep.textContent = "·"; // i18n-exempt: 分隔符图形（U+00B7，modeline 同款小圆点，复裁决）
  modelSep.setAttribute("aria-hidden", "true");
  const effReading = document.createElement("span");
  effReading.className = "lumir-hp-eff-reading";
  const modelChev = document.createElement("span");
  modelChev.className = "lumir-hp-model-chev";
  modelChev.setAttribute("aria-hidden", "true");
  modelChev.textContent = "▾"; // i18n-exempt: glyph（下指 chevron 图形，非文案）
  // 合并浮层：单浮层三维分段（Provider / 模型 / 思考程度，原型 .hp-pop），hairline 分隔、
  // 段标签 fs-micro；项 = menuitemradio + 14px check 格 + 当前项 accent-tint 底（think pop
  // 配方，三维统一一种「当前」表达）。三维独立可选、选定不自动关（Alex 裁决）——点 chip /
  // 空白 / Esc 关。effort 不支持时 effort 段整段禁用 + D390 说明句。
  const selPop = document.createElement("div");
  selPop.className = "lumir-hp-selpop";
  selPop.setAttribute("role", "menu");
  // 可聚焦但不在 Tab 序里（-1）：重建窗口内的焦点停靠点，见 rebuildFocusKey 的说明。
  selPop.tabIndex = -1;
  selPop.hidden = true;
  // effort 不支持的 hover hint（D394，ctxPop 同款 hover 泡）：只挂读数那一格，mouseenter
  // 翻出、mouseleave 收回。
  const effHint = document.createElement("div");
  effHint.className = "lumir-hp-effhint";
  effHint.hidden = true;
  modelChip.append(modelName, modelSep, effReading, modelChev);
  modelWrap.append(modelChip, selPop, effHint);

  // 档位与沙箱控件（change replace-permission-modes-with-review-tiers-dec12 design §2；取代 M414 的权限
  // chip）：控制行**第三位**（合并选择器 chip 之后、ctx 读数之前）。chip 面 = 档位**短名**（D1255–D1257：
  // 审查 / 问我 / 放开）+ 沙箱不是严格时的级别标记（「· 宽松」；「· 无沙箱」醒目色），点开的浮层分「审批」
  //「沙箱」两组，每项全名 + 一行释义（Alex 2026-10-09 裁决沿用：控制行要被两个 chip 与 ctx 读数共同挤占，
  // 短名才保证完整显示）。形态逐值沿用合并 chip 配方（无边框小标签、24px 高、r5、fs-label-s、text-2、
  // hover 给底、chevron ▾），chip + 浮层同挂 wrapper（M351 的 a11y 修复口径：浮层 MUST NOT 嵌在 <button>
  // 内，WKWebView 才暴露浮层项）。
  // chip 隐藏判据 = 后端没有给出档位（`harness_sandbox_state` 失败 / 策略文件非法 / 桩环境）——档位不伪造。
  const permWrap = document.createElement("span");
  permWrap.className = "lumir-hp-permwrap";
  const permChip = document.createElement("button");
  permChip.type = "button";
  permChip.className = "lumir-hp-perm";
  permChip.setAttribute("aria-haspopup", "menu");
  permChip.setAttribute("aria-expanded", "false");
  permChip.hidden = true; // 状态到达前不显示（harness_sandbox_state 的回包里翻）
  const permName = document.createElement("span");
  permName.className = "lumir-hp-perm-name";
  // 级别标记（「· 宽松」/「· 无沙箱」）：与档位短名同一个 chip、不同 span，醒目色只落在 off 的标记上。
  const permMark = document.createElement("span");
  permMark.className = "lumir-hp-perm-mark";
  permMark.hidden = true;
  const permChev = document.createElement("span");
  permChev.className = "lumir-hp-perm-chev";
  permChev.setAttribute("aria-hidden", "true");
  permChev.textContent = "▾"; // i18n-exempt: glyph（下指 chevron 图形，非文案）
  // 档位与沙箱浮层：单浮层两组单选（与合并浮层同一视觉语言——项 = menuitemradio + check 格 +
  // 当前项 accent-tint 底），每项一行释义挂全名之下。
  const permPop = document.createElement("div");
  permPop.className = "lumir-hp-permpop";
  permPop.setAttribute("role", "menu");
  // 可聚焦但不在 Tab 序里（-1）：重建窗口内的焦点停靠点，见 rebuildFocusKey 的说明。
  permPop.tabIndex = -1;
  permPop.hidden = true;
  permChip.append(permName, permMark, permChev);
  permWrap.append(permChip, permPop);

  // 不定态进度条 + 阶段指示一行（M347）：只在处理中态可见；无百分比——本轮剩余工作量
  // 前端不知道。eink 下转明度表达（见 css 的 keyframes 分叉）。
  const progress = document.createElement("div");
  progress.className = "lumir-hp-progress";
  progress.setAttribute("hidden", "");
  const stageLine = document.createElement("div");
  stageLine.className = "lumir-hp-stage";
  const barTrack = document.createElement("div");
  barTrack.className = "lumir-hp-bar";
  const barFill = document.createElement("div");
  barFill.className = "lumir-hp-bar-fill";
  barTrack.append(barFill);
  progress.append(stageLine, barTrack);

  // ctx% 读数（M347，自 HP1 退场的头部栏读数迁入）：usage 事件 / 快照同源消费。
  // M370 改形（Alex 2026-10-07）：读数 = 「XX% · YY%」（XX = ctx%、YY = cache hit rate，分隔符
  // 小圆点 U+00B7 与 modeline 同款（复裁决）；
  // cache_pct 纯前端消费）；越过警示阈值 → 读数高亮 + hover 读数浮出 D335 气泡——ⓘ 钮
  // （.lumir-hp-ctx-info）随原话「去掉感叹号」移除，浮层改 hover 形态（mouseenter/leave
  // 翻转，替代旧 click 翻转）。
  const ctxWrap = document.createElement("span");
  ctxWrap.className = "lumir-hp-ctxwrap";
  const ctxRead = document.createElement("span");
  ctxRead.className = "lumir-hp-ctx";
  const ctxPop = document.createElement("div");
  ctxPop.className = "lumir-hp-ctxpop";
  ctxPop.hidden = true;
  ctxWrap.append(ctxRead, ctxPop);

  // 最小 CM6 文本面；附件是文档精确偏移处的零长度 block widget。
  const composer = document.createElement("div");
  composer.className = "lumir-hp-composer";
  composer.setAttribute("role", "group");
  composer.setAttribute("aria-label", t("D328"));
  const ctlSpacer = document.createElement("span");
  ctlSpacer.className = "lumir-hp-ctl-spacer";
  // 发送钮（M351 图标化，原型 .h-send）：26×26 accent 实心。change add-harness-steer-message-dec06
  // 起**恒为发送动作**：glyph 恒为 13×13 的 ↑（MUST NOT 再切 ■ 态），处理中仍可点（点击 = steer），
  // MUST NOT 加 is-busy 脉冲（脉冲会读成「忙 / 不可点」）。可读名与悬停恒为 D329。
  // glyph 取自原型 SVG，经 DOM API 构建（本模块无 innerHTML 的渲染纪律不变）。
  const sendButton = document.createElement("button");
  sendButton.type = "button";
  sendButton.className = "lumir-hp-send";
  const sendGo = document.createElementNS(SVG_NS, "svg");
  sendGo.setAttribute("width", "13");
  sendGo.setAttribute("height", "13");
  sendGo.setAttribute("viewBox", "0 0 14 14");
  sendGo.setAttribute("fill", "none");
  sendGo.setAttribute("stroke", "currentColor");
  sendGo.setAttribute("stroke-width", "1.6");
  sendGo.setAttribute("stroke-linecap", "round");
  sendGo.setAttribute("stroke-linejoin", "round");
  sendGo.classList.add("lumir-hp-send-go");
  sendGo.setAttribute("aria-hidden", "true");
  const sendGoPath = document.createElementNS(SVG_NS, "path");
  sendGoPath.setAttribute("d", "M7 11.5v-9M3.5 6 7 2.5 10.5 6");
  sendGo.append(sendGoPath);
  sendButton.append(sendGo);
  // 停止钮（change add-harness-steer-message-dec06，design §5）：独立的一颗钮，插在发送钮**左侧**，
  // 26×26、r6、**描边非实心**（与实心发送钮分主次）；glyph 沿用现行 10×10 的 ■（rect 8×8 / rx 1.5），
  // 颜色取次级文本色；hover 底 --hover。仅在相位非 idle 时可见（idle 时 hidden，零像素占位）；
  // stopping 时 :disabled。运行中的脉冲环移到这里。
  const stopButton = document.createElement("button");
  stopButton.type = "button";
  stopButton.className = "lumir-hp-stop";
  stopButton.hidden = true;
  const stopGlyph = document.createElementNS(SVG_NS, "svg");
  stopGlyph.setAttribute("width", "10");
  stopGlyph.setAttribute("height", "10");
  stopGlyph.setAttribute("viewBox", "0 0 12 12");
  stopGlyph.setAttribute("fill", "currentColor");
  stopGlyph.setAttribute("aria-hidden", "true");
  const stopRect = document.createElementNS(SVG_NS, "rect");
  stopRect.setAttribute("x", "2");
  stopRect.setAttribute("y", "2");
  stopRect.setAttribute("width", "8");
  stopRect.setAttribute("height", "8");
  stopRect.setAttribute("rx", "1.5");
  stopGlyph.append(stopRect);
  stopButton.append(stopGlyph);
  // 展开 / 收起钮（change harness-composer-and-tips-dec17）：运行期 UI 状态，不入配置 / 会话 / 草稿。
  // 原生 button、可 Tab 聚焦；pointer 按下不抢 composer 焦点（mousedown preventDefault），
  // 所以点击前后光标 / 选区 / 撤销历史原样；键盘触发走 click，不动焦点。
  const expandButton = document.createElement("button");
  expandButton.type = "button";
  expandButton.className = "lumir-hp-expand";
  const expandGlyph = document.createElementNS(SVG_NS, "svg");
  expandGlyph.setAttribute("width", "13");
  expandGlyph.setAttribute("height", "13");
  expandGlyph.setAttribute("viewBox", "0 0 14 14");
  expandGlyph.setAttribute("fill", "none");
  expandGlyph.setAttribute("stroke", "currentColor");
  expandGlyph.setAttribute("stroke-width", "1.4");
  expandGlyph.setAttribute("stroke-linecap", "round");
  expandGlyph.setAttribute("stroke-linejoin", "round");
  expandGlyph.setAttribute("aria-hidden", "true");
  const expandGlyphPath = document.createElementNS(SVG_NS, "path");
  expandGlyph.append(expandGlyphPath);
  expandButton.append(expandGlyph);
  // 控制行子项顺序（change harness-composer-and-tips-dec17）：modelWrap → permWrap → 上下文标签 chip →
  // ctxWrap → ctlSpacer → 展开钮 → 停止钮 → 发送钮。chip 从 composerBox 上方的独立一行移进本行。
  ctl.append(modelWrap, permWrap, chip, ctxWrap, ctlSpacer, expandButton, stopButton, sendButton);
  // 引用失败的持久留痕（M662，Alex 2026-10-24 反馈 #3 / survey §2.4）：卡片能挂留痕时挂在
  // 卡片的出处行（D586），但「只有图片、没有文本卡片」的引用（图片悬停引用钮 / 只选图片）
  // 没有可挂的卡——状态行落在输入区上方，直到下一次引用 / 发送 / 切会话。呈现复用出处行的
  // 小字样式（不新增样式面），`role="status"` 让读屏也听到。
  const quoteNote = document.createElement("div");
  quoteNote.className = "lumir-hp-qc-src lumir-hp-quote-note";
  quoteNote.setAttribute("role", "status");
  quoteNote.hidden = true;
  // 留存健康的常驻警示块（change add-persistence-health-status-nov23；Alex 2026-11-23 裁决）：
  // composer 上方的紧凑警示块，独立类（浅警示底 + 左侧警示边条 + 正文色），不复用引用失败
  // 状态行的小字样式。`role="status"` 让读屏也听到。健康时 hidden、不自动消隐、无关闭按钮；
  // 缺口文案与当前失败文案共用这一条元素，不叠加两条。
  const persistenceNote = document.createElement("div");
  persistenceNote.className = "lumir-hp-persist-warning";
  persistenceNote.setAttribute("role", "status");
  persistenceNote.dataset.persistenceHealth = "true";
  persistenceNote.hidden = true;
  composerBox.append(composer, ctl);
  composerArea.append(quoteNote, persistenceNote, composerBox);
  // 沙箱状态常驻块（change add-cli-run-sandbox-dec12 design §2a / §3）：级别 off 时「沙箱已关闭」不可关闭，
  // 随级别改回自动消失；被授权 vault 的策略非法告警同块显示。样式复用留存健康警示块。
  const sandboxNote = document.createElement("div");
  sandboxNote.className = "lumir-hp-persist-warning lumir-hp-sandbox-note";
  sandboxNote.setAttribute("role", "status");
  sandboxNote.hidden = true;
  let sandboxState: HarnessSandboxState | null = null;
  let sandboxSeq = 0;
  composerArea.insertBefore(sandboxNote, composerBox);

  function renderSandboxNote(): void {
    const lines = sandboxNoteLines(sandboxState);
    sandboxNote.replaceChildren(
      ...lines.map((text) => {
        const line = document.createElement("div");
        line.textContent = text;
        return line;
      }),
    );
    sandboxNote.hidden = lines.length === 0;
  }

  /** 向后端重取沙箱状态（异步，回包按序号去陈旧；命令不可用 / 失败 ⇒ 不显示，真正的拦截在后端）。 */
  function refreshSandboxState(): void {
    const seq = (sandboxSeq += 1);
    harnessSandboxState().then(
      (state) => {
        if (seq !== sandboxSeq) return;
        setSandboxState(parseSandboxState(state));
      },
      () => {},
    );
  }

  /** 沙箱状态的唯一落点：常驻提示块与档位 / 沙箱控件读同一份回包（同一次装配，不会一个已变一个未变）。
   *  有写回在途时不覆盖控件读数（乐观更新优先；全部写回结束后会再重取一次）。 */
  function setSandboxState(next: HarnessSandboxState | null): void {
    sandboxState = next;
    renderSandboxNote();
    if (permWritesInFlight > 0) return;
    permState = permissionControlOf(next);
    applyPermChip();
    rebuildPermPopIfOpen();
  }

  /** 状态行按当前读数重取文案（`applyPersistence` 与语言切换的 relabel 共用这一份）。 */
  function renderPersistenceLine(): void {
    if (persistenceLineHidden) {
      persistenceNote.textContent = "";
      persistenceNote.hidden = true;
      return;
    }
    const text = persistenceText(persistenceView);
    persistenceNote.textContent = text ?? "";
    persistenceNote.hidden = text === null;
  }

  /** 应用一次两维读数：状态行就地更新（不重建 transcript / 不动滚动焦点）；本逻辑会话首次
   *  进入 history 或首次出现缺口时给一条 sticky（按 vault 键控，每个逻辑会话只一条）。 */
  function applyPersistence(view: PersistenceView): void {
    persistenceView = view;
    persistenceLineHidden = false;
    renderPersistenceLine();
    if (!persistenceStickyDue(view, currentVault, historyStickyShown)) return;
    historyStickyShown.add(currentVault ?? "");
    deps.stickyToast(t("D955"), { dismissible: true, dismissLabel: t("D961") });
  }

  /** 应用一次完整快照的 persistence 读数（快照是重置 / 恢复 / 切回 vault 时的地板）。
   *
   *  两道准入：
   *  1. `eventMarkAtRequest` 必须仍是当前事件序号——请求期间若有新事件到达，快照可能
   *     比事件旧（同一 token 也会发生），MUST NOT 覆盖；
   *  2. token 新旧准入：空会话 / 已退役 / 更旧 token 的快照不得清掉已接纳的新 token。
   *  返回是否落地；调用方可在 false 时丢弃并重读。 */
  function applyPersistenceSnapshot(
    rawToken: unknown,
    rawPersistence: unknown,
    eventMarkAtRequest: number,
  ): boolean {
    if (eventMarkAtRequest !== persistenceEventRevision) return false;
    const token = persistenceSessionTokenOf(rawToken);
    // 快照按**当前 vault** 的水位准入：切到 token 更小的 vault 时它自己的水位为空，快照直接
    // 落地并立为该 vault 的地板（K3 复审 P1-1：单例水位会让这一步被误拒，且无法自行纠偏）。
    if (!sessionTokens.snapshotAdmitted(currentVault, token)) {
      return false;
    }
    applyPersistence(persistenceViewOf(rawPersistence));
    return true;
  }

  /** 只取 persistence 的完整快照（新会话 / 从历史恢复后的地板；不重放消息 / 不改相位）。
   *  陈旧快照丢弃后重读一次（复审 P1：空会话快照晚于新 token 事件到达的现场）。 */
  function fetchPersistenceSnapshot(retry = false): void {
    const seq = ++persistenceSnapshotSeq;
    const eventMark = persistenceEventRevision;
    void harnessState()
      .then((json) => {
        if (seq !== persistenceSnapshotSeq) return;
        const state = parseSnapshot(json);
        if (state === null) return;
        const applied = applyPersistenceSnapshot(
          state.session_token,
          state.persistence,
          eventMark,
        );
        if (!applied && !retry) {
          window.setTimeout(() => fetchPersistenceSnapshot(true), 0);
        }
      })
      .catch(() => {});
  }

  /** 显式「新会话」/ 从历史恢复：旧逻辑会话的 token、健康读数与「已提示」标记一并作废。
   *  后端新会话本身从空健康起算，这里只清渲染面与一次性提示的节流键。
   *  `previousToken` = 动作发起时捕获的旧会话身份：在途期间新会话的事件可能已把水位推进到
   *  新 token，MUST NOT 把它一并退役。 */
  function resetPersistenceView(previousToken: number | null): void {
    sessionTokens.retire(currentVault, previousToken);
    persistenceView = {
      state: "ok",
      severity: null,
      historyWritten: true,
      gap: false,
    };
    persistenceLineHidden = true;
    renderPersistenceLine();
    historyStickyShown.delete(currentVault ?? "");
  }

  /** 切 vault：只藏当前状态行（新 vault 的快照随后带回它自己的读数）；MUST NOT 清除
   *  后端健康，也 MUST NOT 清「已提示」标记——切回同一会话时缺口仍在显示。 */
  function hidePersistenceLine(): void {
    persistenceLineHidden = true;
    renderPersistenceLine();
  }

  /** 输入区失败状态行：`text` = 已渲染的人话（D586），null = 收起。面板生命周期内只由引用
   *  事务与发送 / 切会话改写（不做自动消隐——「持久可见」正是本条的目的）。 */
  function applyQuoteFailureNotice(text: string | null): void {
    quoteNote.textContent = text ?? "";
    quoteNote.hidden = text === null;
  }

  /** 引用失败的人话读数（D586）：卡片出处行与输入区状态行共用同一份渲染。 */
  function quoteFailureText(count: number): string {
    return tPlural("D586", count, { n: String(count) });
  }

  // ── 任务控制区（change add-harness-subagents §19；M822 收窄为「只在需要你动手时出现的控制条」）──
  // 位置：composer 之上、transcript 之下。出现条件唯一由 `taskAreaRuns` 决定：≥2 在跑 / 后台 /
  // 待批 / 未确认的后台异常终态。单个前台 run 只住在 transcript 的 `task` 行里（行内可停止），
  // 空闲态整块不出现（无完成数汇总、无常驻用量表）。触顶提示已移入对话流（见 renderWakeNotice）。
  const taskArea = document.createElement("section");
  taskArea.className = "lumir-tp";
  taskArea.hidden = true;
  const taskHead = document.createElement("button");
  taskHead.type = "button";
  taskHead.className = "lumir-tp-head";
  const taskTitle = document.createElement("span");
  taskTitle.className = "lumir-tp-title";
  const taskCounts = document.createElement("span");
  taskCounts.className = "lumir-tp-counts";
  const taskChev = document.createElement("span");
  taskChev.className = "lumir-tp-chev";
  taskChev.setAttribute("aria-hidden", "true");
  taskHead.append(taskTitle, taskCounts, taskChev);
  const taskList = document.createElement("div");
  taskList.className = "lumir-tp-list";
  // 计划段与子任务段标题常驻在列表里（子任务行按 data-run 追加其后；纵深对账只清行节点）。
  const planSection = document.createElement("div");
  planSection.className = "lumir-tp-sec lumir-tp-plan";
  const planLabel = document.createElement("div");
  planLabel.className = "lumir-tp-sec-label";
  const planListEl = document.createElement("ul");
  planListEl.className = "lumir-tp-plan-list";
  planSection.append(planLabel, planListEl);
  const runsLabel = document.createElement("div");
  runsLabel.className = "lumir-tp-sec lumir-tp-sec-label lumir-tp-runs-label";
  taskList.append(planSection, runsLabel);
  taskArea.append(taskHead, taskList);

  // 「N 个会话等你」入口条（change harness-multisession-dec16 design D8）：只数**非当前**且有待批的
  // 会话；当前会话的待批由标题栏「等待批准」承担，不重复计数。
  const attnStrip = document.createElement("button");
  attnStrip.type = "button";
  attnStrip.className = "lumir-hp-attn";
  attnStrip.hidden = true;
  const attnIcon = document.createElement("span");
  attnIcon.className = "lumir-hp-attn-ic";
  attnIcon.setAttribute("aria-hidden", "true");
  attnIcon.append(createStatusIcon("waiting"));
  const attnText = document.createElement("span");
  attnText.className = "lumir-hp-attn-txt";
  const attnTitle = document.createElement("b");
  const attnSub = document.createElement("span");
  attnSub.className = "lumir-hp-attn-sub";
  attnText.append(attnTitle, attnSub);
  const attnGo = document.createElement("span");
  attnGo.className = "lumir-hp-attn-go";
  attnStrip.append(attnIcon, attnText, attnGo);
  let attnTarget: number | null = null;
  attnStrip.addEventListener("click", () => {
    if (attnTarget !== null) switchToLive(attnTarget, true);
  });
  function renderAttention(): void {
    const waiting = currentVault === null ? [] : sessionBook.awaiting(currentVault, viewToken);
    if (waiting.length === 0) {
      attnTarget = null;
      if (!attnStrip.hidden) attnStrip.hidden = true;
      return;
    }
    const first = waiting[0];
    attnTarget = first.token;
    attnTitle.textContent = tPlural("D1334", waiting.length, { count: String(waiting.length) });
    attnSub.textContent = t("D1336", {
      name: nameOfSession(first.token),
      count: String(first.waiting),
    });
    attnGo.textContent = t("D1335") + " →"; // i18n-exempt: glyph（箭头图形）
    attnStrip.hidden = false;
  }
  panel.append(attnStrip, transcriptViewport, taskArea, composerArea);

  // ── 跟随滚动控制器（M644，change improve-harness-streaming-scroll design §2/§3）──────────
  // 判据与写底编排全在 `src/harness-scroll-lock.ts`（纯模型层，单一真源）：这里只是适配器——
  // 读三个滚动读数、写回唯一入口、把写底推迟到 rAF、把态 / 未读交给浮钮呈现。面板里 MUST NOT
  // 再写一份阈值或比较（REVIEW.md「同一语义两处真源」条）。
  const follow = createFollowController({
    read: () => ({
      scrollTop: transcript.scrollTop,
      clientHeight: transcript.clientHeight,
      scrollHeight: transcript.scrollHeight,
    }),
    writeScrollTop: (top) => {
      transcript.scrollTop = top;
    },
    schedule: (cb) => {
      requestAnimationFrame(cb);
    },
    render: applyJumpBottomState,
  });

  /** 浮钮的唯一施加点（态 / 未读每次变化只走这里；`applyLabels` 重取文案时也走这里）。 */
  function applyJumpBottomState(state: FollowState): void {
    jumpBottom.hidden = state.phase !== "detached"; // D2：脱离即显示，无论有没有新内容
    jumpBottom.classList.toggle("is-unread", state.unread);
    const label = state.unread ? t("D556") : t("D555");
    jumpBottom.title = label;
    jumpBottom.setAttribute("aria-label", label);
  }

  // scroll 监听的唯一用途 = 按几何位置换态（passive：不阻止滚动、不进键盘路径；ADR 0002 §6）。
  // MUST NOT 在事件回调里同步写底——那会把写底挪到 scroll 事件之前（design §3.2）。
  transcript.addEventListener("scroll", () => follow.onScroll(), { passive: true });
  // 正文复制拿完整路径（change harness-path-shorthand-jan01）：完整落在选区里的正文路径链接以
  // 「完整路径 + 后缀」写进剪贴板；选区里没有这类链接时不接管（浏览器默认，含富文本）。
  transcript.addEventListener("copy", (event: ClipboardEvent) => {
    const selection = document.getSelection();
    if (event.clipboardData === null || selection === null || selection.isCollapsed) return;
    const links = [...transcript.querySelectorAll<HTMLElement>(".lumir-hp-body .lumir-hp-pathlink")].filter(
      (el) => el.dataset.lumirFull !== undefined && selection.containsNode(el, false),
    );
    if (links.length === 0) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", readWithFullPaths(links, () => selection.toString()));
  });

  // 视口尺寸变化（窗口缩放 / 分栏拖拽 / 左栏宽度变化引起的重排）：跟随态补一次贴底，脱离态
  // 零写入。观察 transcript **自身的盒**——内容高度增长不改变盒尺寸，因此不与流式 rAF 的
  // 未读补扫重复（design §3.4）。面板单例长驻，构造期注册、不随 attach / detach 增删。
  const transcriptResize = new ResizeObserver(() => follow.viewportChanged());
  transcriptResize.observe(transcript);

  jumpBottom.addEventListener("click", () => {
    const wasFocused = document.activeElement === jumpBottom;
    follow.jumpToBottom();
    // 钮点击后自身隐藏；隐藏前若持有焦点（键盘 Enter / Chromium 下鼠标点击都会让钮获焦），
    // 把焦点交还 composer——否则焦点落到 body，键盘用户失去键入落点（design §4.3）。
    if (wasFocused) composerView.focus();
  });

  // ── 状态 ─────────────────────────────────────────────────────────────────
  /** 面板挂载的 pane 槽（null = 收起/未开）。pane 在场与否由装配层管，面板只记录挂在哪。 */
  let mountEl: HTMLElement | null = null;
  /** 活动记录（change add-harness-activity-presence §3 × extend-harness-activity-across-vaults-nov23：
   *  按 vault 键控的 store，装配层注入）。相位 + 未读由 `src/harness-activity.ts` 的纯函数模型
   *  产出——**本项目内禁止就地写相位**，一切跃迁经 `accountActivity`（记录）与
   *  `projectActivity`（当前视图的闸门 / DOM 投影）。相位的定义仍是 M347 的三态机
   *  （idle / running / stopping），模型逐条委托 `reduceSendPhase`。 */
  const activity = deps.activity;
  /** 会话账本（change harness-multisession-dec16 design D3）：同 vault 多会话各自的档位。 */
  const sessionBook: SessionBook = deps.sessions ?? createSessionBook();
  /** 视图绑定的逻辑会话令牌（一份视图只绑定一个会话）。`null` = 还没有会话（空槽）。会话级命令
   *  经 `setHarnessSessionTokenSource` 带上它，后端据此钉住会话；切走当前会话不改变在途会话。 */
  let viewToken: number | null = null;
  /** 空槽里刚发出首条消息、尚未得知令牌的窗口（保留作诊断；收养判据见 `routesToView`）。 */
  let adoptWindow = false;
  /** 视图会话令牌的唯一写点：改了令牌，入口条的「非当前」口径随之变，必须重画（账本没变化时订阅不会触发）。 */
  function setViewToken(next: number | null): void {
    if (viewToken === next) return;
    viewToken = next;
    renderAttention();
    refreshOpenSessRows();
  }
  setHarnessSessionTokenSource(() => viewToken);
  // 账本变化 → 入口条、标题栏聚合读数、已打开的会话浮层行（函数声明提升，晚于此处定义的面板元素
  // 在首次回调时已就绪：订阅只在事件到达后才触发）。
  sessionBook.subscribe(() => {
    renderAttention();
    applyActivityBadge();
    refreshOpenSessRows();
  });
  /** 当前并发闸读数（`turn_queued` / `turn_dequeued` 事件携带；会话列表脚注用，列表打开时另行现拉）。 */
  let gateStats: TurnGateStats | null = null;
  /** 通知去重（design D7）：同一会话同一事件种类只通知一次；点击 / 查看后撤销。键 = `令牌:种类`。 */
  const notified = new Set<string>();
  /** 排队说明行（transcript 内，排队中的轮次拿到名额 / 收口时撤掉）。 */
  let queueNoteEl: HTMLElement | null = null;
  function clearQueueNote(): void {
    queueNoteEl?.remove();
    queueNoteEl = null;
  }
  function showQueueNote(limit: number, resumed: boolean): void {
    clearQueueNote();
    const note = document.createElement("div");
    note.className = "lumir-hp-queue-note";
    note.setAttribute("role", "status");
    note.dataset.resumed = resumed ? "1" : "0";
    note.textContent = t("D1338", { limit: String(limit) });
    queueNoteEl = note;
    appendTranscriptNode(note);
    follow.contentGrew();
  }
  /** 已知会话名（令牌 → 展示名）：通知标题与入口条用。视图会话在 `applySessionName` 更新，
   *  清单取数时批量更新；未知回落 D330。 */
  const sessionNames = new Map<number, string>();
  function nameOfSession(token: number): string {
    return sessionNames.get(token) ?? t("D330");
  }
  /** 应用是否在前台（失焦判据）：窗口无焦点或页面不可见都算失焦。 */
  function appInForeground(): boolean {
    return document.hasFocus() && document.visibilityState === "visible";
  }
  /** 事件是否属于视图会话（design D3）：当前 vault + 令牌吻合；令牌缺失（旧后端 / 单测）按视图会话；
   *  空槽里刚发出首条消息的窗口内，第一条**账本里没见过**的令牌被收养为视图会话。 */
  function routesToView(vault: string, token: number | null, eventType: HarnessEvent["type"]): boolean {
    if (!inCurrentVault(vault, currentVault)) return false;
    if (token === null || viewToken === token) return true;
    // 收养只发生在**视图自己发起的动作窗口内**（`adoptWindow`：空槽首发 / 发送 / 恢复 / 新会话 /
    // 撤回 / cron 点击运行在途）：账本里没见过的令牌，且比视图令牌更新（令牌进程内单调；回执可能晚
    // 于新会话的第一条事件，V6 的现场）。窗口外的未知令牌一律按后台会话处理——重载 / 切 vault 后
    // 先用驻留清单把账本填满（`seedSessionBook`），后台会话的事件因此不会改写视图会话。
    if (
      adoptWindow &&
      sessionBook.vaultOf(token) === null &&
      (viewToken === null || token > viewToken)
    ) {
      setViewToken(token);
      adoptWindow = false;
      // 只有轮次内容类事件才表示「这个会话在跑」；留存健康等旁路事件不改账本档位。
      const turnEvent =
        eventType === "text_chunk" ||
        eventType === "reasoning_chunk" ||
        eventType === "tool_call" ||
        eventType === "approval_request" ||
        eventType === "turn_queued" ||
        eventType === "auto_turn_started";
      if (turnEvent && currentVault !== null) {
        sessionBook.dispatch(currentVault, token, { type: "turn_started" });
      }
      return true;
    }
    return false;
  }
  /** 事件 → 会话账本（所有会话，含后台与别的 vault）+ 系统通知。视图会话的相位仍由既有 store
   *  经 `accountEventOf` 记账，账本只管「每个会话处在哪一档」。 */
  function bookEvent(event: HarnessEvent, vault: string, token: number | null, onView: boolean): void {
    if (token === null) return;
    const displayed = onView && activityDisplayed(vault, currentVault, panePresent);
    const dispatch = (e: SessionEvent): void => sessionBook.dispatch(vault, token, e);
    switch (event.type) {
      case "auto_turn_started":
        dispatch({ type: "turn_started" });
        break;
      case "turn_queued":
        gateStats = { running: event.running, queued: event.queued, limit: event.limit };
        dispatch({ type: "queued", resumed: event.resumed === true });
        break;
      case "turn_dequeued":
        gateStats = { running: event.running, queued: event.queued, limit: event.limit };
        dispatch({ type: "turn_started" });
        break;
      case "approval_request":
        dispatch({ type: "approval_request" });
        maybeNotify(vault, token, "approval", onView);
        break;
      case "done":
        dispatch({ type: "terminal", kind: "done", displayed });
        maybeNotify(vault, token, "done", onView);
        break;
      case "error":
        dispatch({ type: "terminal", kind: "error", displayed });
        maybeNotify(vault, token, "failed", onView);
        break;
      case "aborted":
        dispatch({ type: "terminal", kind: "aborted", displayed });
        break;
      default:
        break;
    }
  }
  /** 系统通知触发（design D7）：应用失焦 **或** 事件不属于当前会话；同会话同种类只发一次
   *  （点击 / 查看后撤销）。停止（aborted）不通知。授权被拒 / 平台不可用静默——入口条与列表
   *  状态才是权威。 */
  function maybeNotify(
    vault: string,
    token: number,
    kind: "approval" | "done" | "failed",
    onView: boolean,
  ): void {
    const onScreen = onView && vault === currentVault;
    if (onScreen && appInForeground()) return;
    const key = `${token}:${kind}`;
    if (notified.has(key)) return;
    notified.add(key);
    const rec = sessionBook.of(vault, token);
    const body =
      kind === "approval"
        ? t("D1343", { count: String(Math.max(1, rec.waiting)) })
        : kind === "done"
          ? t("D1344")
          : t("D1345");
    void harnessNotifySession(token, kind, nameOfSession(token), body).catch(() => {});
  }
  /** 撤销某会话的待发通知标记（查看 / 点击后同种类可再次通知）。 */
  function clearNotified(token: number): void {
    for (const key of [...notified]) if (key.startsWith(`${token}:`)) notified.delete(key);
  }
  /** 当前会话相位只由 store 驱动。切入尚未显示的会话时，账本可能仍有未读。 */
  function toggleReading(): ActivityState {
    const base = currentActivity();
    if (currentVault === null) return base;
    const readings = sessionBook.list(currentVault).filter(({ token, rec }) =>
      token !== viewToken || (rec.phase === "idle" && rec.unread !== null),
    );
    return mergeVaultReading(base, readings);
  }
  /** 当前视图已投影的相位（`renderActivity` 的差分基准）：与 `activity.of(当前 vault).phase`
   *  可能短暂不同——切 vault 后由进入快照回填，投影只落一次 DOM。 */
  let renderedPhase: ActivityState["phase"] = INITIAL_ACTIVITY.phase;
  /** 显示门（change extend-harness-activity-across-vaults-nov23 design §4.1）：harness pane 对
   *  **当前 vault** 是否在场、布局是否已落定。三个写点——`attachTo`（挂载 / 摘除）、
   *  `vaultChanged`（切换时先置假，布局落定前不按旧 DOM 判定）、`paneSettled`（装配层在
   *  `applyStoredLayout` 末尾给出的落定信号）。已读判据 = `activityDisplayed(vault, currentVault,
   *  panePresent)`（单一辅助，MUST NOT 在别处再写一遍）。 */
  let panePresent = false;
  // 切入驻留会话时，命令先按新令牌寻址，正文要等进入快照。此时重开空面板不算查看。
  let awaitingLiveTranscript = false;
  function acknowledgeDisplayedSession(): void {
    if (viewToken === null || awaitingLiveTranscript) return;
    const vault = sessionBook.vaultOf(viewToken);
    if (vault === null || !activityDisplayed(vault, currentVault, panePresent)) return;
    sessionBook.dispatch(vault, viewToken, { type: "viewed" });
  }
  /** 相位世代（design §4）：任何**经事件**推进的相位变化 +1；发起快照请求时记下当时的
   *  epoch，响应 epoch 不一致时**按档位分开**——进入档只丢相位（消息 / usage 照旧应用），
   *  只内容档整条丢弃（清面 + 重放会清掉请求之后乐观上屏的新消息）。它防「请求在发送前发出、
   *  响应在发送后回来」，与 `snapshotSeq`（防旧响应覆盖新响应；**视图换代也推进它**，防上一代
   *  视图的回包回填到新视图）分工不同。 */
  let phaseEpoch = 0;
  /** 「中途接管」标志（design §5）：进入快照把相位拉到 running 时置位——切走期间的正文分片
   *  在事件过滤时就丢了，因此该轮终态到达时要按后端快照对账一次渲染面，把残缺的流式泡换成
   *  留存里的完整消息。`sent` / 终态 / 进入快照报不在途都清它。 */
  let midTakeover = false;
  let stageWaiting = true; // 首个 reasoning / tool / text 产出前 = 「等待响应」，之后 = 「生成中」。
  /** 停止钩子（M348 对接面）：处理中点击发送钮（= 停止态）时调用。面板创建即接上真实
   *  handler（调 harness_abort，中断语义 = 「不再继续」，收口等后端 aborted 终态事件）；
   *  setStopHandler 保留给装配层/测试覆盖，未注册时点击只走状态机。
   *
   *  按 vault 收口（change extend-harness-activity-across-vaults-nov23 §6.4）：点击时**同步**
   *  捕获停止时的 vault 与视图世代——`harness_abort` 的回包可能在切走之后到达。记录只收口
   *  停止时那一轮（`finishIfStopping` 在已 idle / 已开新轮时 no-op），错误行只写回发起停止的
   *  那一代视图（切走后 MUST NOT 写进 B）。 */
  let stopHandler: (() => void) | null = () => {
    const stopVault = currentVault;
    const stopViewGeneration = viewGeneration;
    harnessAbort().catch((e: unknown) => {
      // harness_not_running = 轮次刚好结束的竞态（终态事件随后就到）；其余错误如实上错误行。
      // 两种情形都收口**停止时那个 vault** 的记录：后端既说「没有在途轮次」，idle 就是真值相位。
      const settled = stopVault === null ? false : activity.finishIfStopping(stopVault);
      if (settled && stopVault !== null && stopVault === currentVault) {
        turnOpen = activity.of(stopVault).phase !== "idle";
        midTakeover = false;
        renderActivity();
        closeOrphanedTail();
      }
      if (stopViewGeneration !== viewGeneration) return;
      appendError(() => t("D348", { message: errorMessage(e) }));
    });
  };
  /** ctx% 读数（usage 事件 / 快照同源消费；null = 尚无读数，读数件整体隐藏）。 */
  let lastUsage: number | null = null;
  /** cache 主读数 = **本逻辑会话累计命中率**（M443 改准语义，原 M370 的单回合值；usage 事件 /
   *  快照的 `cache_pct_session` 字段消费；null = 读数缺失（旧事件 / 桩）——回落单读数
   *  「{ctx}%」，不伪造 cache 值）。 */
  let lastCache: number | null = null;
  /** 本回合单回合命中率（M443；**M533 起无上屏消费点**——降级到只随 wire 留存可查，
   *  控制行与气泡都不显示；读数映射保留原位，前端投影仍是载荷的完整一份）。 */
  let lastCacheTurn: number | null = null;
  /** 本回合成因标注（M443，后端判定的值：`cold_start` / `block_dilution`；M533 起无上屏
   *  消费点——成因句随本回合行一并退场）。 */
  let lastCacheNote: "cold_start" | "block_dilution" | null = null;
  /** 本回合缓存写入 tokens 与本文逻辑会话累计（M443；**M533 起无上屏消费点**——缓存写入行
   *  退场，两个数仍随 `llm_response.usage` 进 wire 留存）。 */
  let lastCacheWrite: number | null = null;
  let lastCacheWriteSession: number | null = null;
  /** 最近一次往返的 input tokens（M526，气泡「上下文已用」绝对值；null = 旧载荷缺键，气泡
   *  降级回百分比形态 D395，不编造 tokens）。 */
  let lastInputTokens: number | null = null;
  /** 最近一次往返的 cached tokens（M526；**M533 起无上屏消费点**——本回合命中行退场）。 */
  let lastCachedTokens: number | null = null;
  /** 本逻辑会话累计 cached tokens（M526；**M533 起无上屏消费点**——命中率行只出百分比）。 */
  let lastCachedTokensSession: number | null = null;
  /** ctx% 的分母（M526：当时算读数用的模型上下文窗口；null = 旧载荷缺键；0 = 无上限值——
   *  气泡不显示百分比与上限，走降级文案）。 */
  let lastContextWindow: number | null = null;
  /** 是否已有带 usage 的往返（M526，载荷 `has_usage`；false = 从未发过请求的会话——六键零值
   *  是缺省不是读数，读数区整体隐藏，否则即成「0% · 0%」虚报；null = 旧载荷缺键，维持旧行为）。 */
  let lastHasUsage: boolean | null = null;
  /** 上下文用量警示阈值（快照 warn_ctx_pct，缺省 85——与 Rust 侧 DEFAULT_WARN_CTX_PCT 同值）。 */
  let warnCtxPct = 85;
  /** 面板当前生效的字号缩放比（M627）：由装配层按**编辑器的那一套字号**给出
   *  （`textScaleRatio(当前字号, 配置基线)`，1 = 基线），面板不再自持字号档位——「一套字号
   *  设置，无论焦点在哪，两个 pane 一起变」。经 --lumir-hp-scale 施加（单一写入路径，见
   *  writeTextScale）：css 的全部 font-size 声明 calc 乘该变量（缺省 1 = 零缩放，逐字节
   *  不改基线观感）。运行期态、不落盘、不回写 config。 */
  let hpScale = 1;
  // ── 撤回最近一条用户消息（change add-harness-message-withdraw-nov26；
  //    clarify-harness-withdraw-scope-nov27 补入口图标、完整后果提示与预览）───────────────
  /** 最近一条用户消息的 DOM：撤回钮的宿主（清面 / 换会话时置空）。 */
  let lastUserMessageEl: HTMLElement | null = null;
  let withdrawButtonEl: HTMLButtonElement | null = null;
  /** 工具确认条（有工具副作用时插在消息下方；同一时刻至多一条）。 */
  let withdrawConfirmEl: HTMLElement | null = null;
  /** 后端快照的 `withdrawable`（本进程发起的交互轮 / 重试轮，或恢复出来、本进程尚未跑过任何轮
   *  时的恢复目标）：只决定钮的可见性。真正的判定（busy / 来源闸 / 目标项 / 派生会话）由撤回
   *  命令在动作时点复跑——前端不复制那套判据。恢复回执的 `withdrawable` 走同一取值。 */
  let withdrawable = false;
  /** 撤回命令在途：连点 / 确认后重复触发只发一次（后端幂等，但第二次会回「不可撤回」的错误行）。 */
  let withdrawInFlight = false;
  /** 撤回预览（change clarify-harness-withdraw-scope-nov27）：hover / 键盘聚焦入口时，对
   *  **将被移除的那一段**（最后一条用户消息 + 其后的回答 / 工具块 / 错误行）标的顶层节点。
   *  只作视觉预览，不参与撤回判定；清理挂点见 [`clearWithdrawPreview`] 的调用方。
   *
   *  两个激活源**分别跟踪**（K3 终审 P2-1）：指针悬停与键盘焦点各自独立，任一仍成立就保留
   *  预览；只有两者都退出、或强制清理（Escape / 在途 / 视图换代 / 动作开始）才撤。 */
  let withdrawPreviewEls: HTMLElement[] = [];
  let withdrawPreviewActive = false;
  let withdrawPreviewPointer = false;
  let withdrawPreviewFocus = false;
  /** 合并选择器状态（config_get 宽容提取的 HarnessSelection；null = 未配置/读不到——
   *  桩环境 / 旧配置 / 读取失败不伪造读数，chip 隐藏）。 */
  let selSelection: HarnessSelection | null = null;
  /** 思考程度状态（M363，harness_state 快照 `thinking` 字段的宽容提取；档位会话内
   *  生效、不写回配置；随合并 chip 呈现，thinkConfigured = false 时 effort 读数留空）。 */
  let thinkConfigured = false;
  let thinkLevel = "";
  let thinkSupported = false;
  /** 审批档位与沙箱级别状态（change replace-permission-modes-with-review-tiers-dec12）：读自
   *  `harness_sandbox_state`（与 `cli_run` 共用同一个装配函数，策略文件是唯一真源）；`null` = 后端没有给出
   *  档位（chip 隐藏，不显示一个读不到的档）。写回失败回滚本值。 */
  let permState: PermissionControlState | null = null;
  /** 在途写回的个数：非零时 `harness_sandbox_state` 的回包不覆盖读数（先发的重取回包不得盖掉后发的选择）。 */
  let permWritesInFlight = 0;
  /** vault 代际：每次切 vault +1。写回 / 确认框都在发起时记下代际，回来时代际已变 ⇒ 整条 no-op——后端按**当前**
   *  VaultState 写策略文件，旧 vault 上弹出的确认框若在切换后才被确认，会把 full / off 写到新 vault 上
   *  （review-c-ui-r1 UI-P3-2）；在途计数也按代际收口，不会被切换清零后再减成负数。 */
  let permEpoch = 0;
  let lastChip: HarnessContextBlock | null | "none" = null;
  /** 已由后端确认「受 vault 权限策略 deny 保护」的当前文件路径（change add-vault-permission-policy-dec12）：
   *  与 `lastChip.path` 相等时 chip 显示「未注入」。判定在后端（`harness_path_denied` 与发送闸共用
   *  `policy::rel_denied`），前端只缓存结果、不匹配路径。 */
  let chipDeniedPath: string | null = null;
  /** 上下文标签的窄宽度降级态（只显示文件名）；由 syncChipFit 决定，renderChipText 消费。 */
  let chipCompact = false;
  let chipDeniedSeq = 0;
  /** 当前逻辑会话的首条用户消息原文（会话名回落口径：截断约 20 字上屏；null = 未发消息，
   *  显示「新会话」）。自动压缩开新逻辑会话后归 null，按同口径重算（design §3）。 */
  let firstUserText: string | null = null;
  /** 当前逻辑会话的有效标题（change add-session-auto-naming，design D11）：唯一来源是后端
   *  （`harness_state.title` 快照 / `title` 事件 / 会话清单 `title`）——前端 MUST NOT 自行
   *  生成或猜测。非空时优先于 `firstUserText` 显示（标题已受 20 码点硬上限，不带省略号）。 */
  let sessionTitle: string | null = null;
  /** 留存健康读数（change add-persistence-health-status-nov23）：快照 / `persistence` 事件
   *  两路解析成同一形状（纯函数在模块层导出，本层只持有一次性提示的键控集合）。 */
  /** 本逻辑会话是否已给过 history sticky（键 = 当前 vault；每个逻辑会话只一条；切 vault /
   *  新会话 / 从历史恢复的处置见 `applyPersistence` 与两个 reset 出口）。 */
  const historyStickyShown = new Set<string>();
  /** 状态行的当前读数与显隐（语言切换时按这份状态重取文案；`hidden` 单独记，避免切 vault
   *  后一次 relabel 把旧 vault 的读数重新显示出来）。 */
  let persistenceView: PersistenceView = {
    state: "ok",
    severity: null,
    historyWritten: true,
    gap: false,
  };
  let persistenceLineHidden = true;
  /** 逻辑会话令牌账本（按 vault 分账 + 全局退役集合）：当前会话身份与旧事件准入共用它。 */
  const sessionTokens = createSessionTokenLedger();
  /** 只取 persistence 的轻量快照请求世代（重置 / 恢复后的完整快照为地板）。 */
  let persistenceSnapshotSeq = 0;
  /** 已接纳的 persistence 事件序号：快照请求在结束后若发现期间有新事件，说明快照可能
   *  比事件旧（同一 token 也会发生），丢弃该快照的 persistence 部分。 */
  let persistenceEventRevision = 0;
  let streamingEl: HTMLElement | null = null;
  /** 本轮完整正文源（全部文本段的拼接）——复制源用；分段渲染不改变它。 */
  let streamingText = "";
  /** 轮次闸门（M374）：sent 开、done / aborted / error 关。关闭期间到达的内容事件
   *  （text_chunk / reasoning_chunk / tool_call / usage / compact）一律丢弃——已取消
   *  （或已结束）的轮次迟到产出不得再进消息流。已知边界：webview 重载后在途轮次没有
   *  快照标记可重建本闸门，该轮的流式产出会被丢弃（如实登记，不伪造「正在运行」）。 */
  let turnOpen = false;
  /** cron 点击运行的面板切屏态（M612）：`beginCronRun` 置位，done 收尾后据此按后端快照重载
   *  一次（专用会话的历史回屏）。它不是会话状态，只是「这一轮由点击发起」的登记。 */
  let cronRunAdopted = false;
  /** 本轮的思考块（M363）：reasoning_chunk 事件的累加数据与「有待 rAF 重渲」脏标记。
   *  轮次终态经 finalizeStreamingMessage 定格（数据引用释放，DOM 元素留在消息内）。 */
  let thinkingBlocks: ThinkingBlock[] = [];
  let thinkingDirty = false;
  /** Web 附属单元（change compact-web-search-result-summary-nov26）：健康摘要 + 默认关闭的
   *  「查看详情」。按已存 metadata 重渲（语言切换），元素随 transcript 清面一起丢弃。 */
  interface WebAuditUnitEntry {
    unit: HTMLElement;
    metadata: WebAuditMetadata;
  }
  let webAuditUnits: WebAuditUnitEntry[] = [];
  /** 内容事件的到达序号（M383）：text_chunk / reasoning_chunk 各领一个单调递增号——思考块
   *  视图与正文段的**结构性创建**按到达序合并落位（「DOM 序 = 事件序」合同，见
   *  flushPendingStructures；旧实现把思考块一律锚到首个正文段之前，交错时倒置）。 */
  let arrivalSeq = 0;
  /** 有待落位的思考块视图创建（块序号 + 首分片到达序）；元素创建仍守 rAF 合帧纪律，
   *  在 flush 时按 seq 与正文段创建合并排序。 */
  let pendingThinkCreates: Array<{ index: number; seq: number }> = [];
  /** 缓冲正文首 chunk 的到达序：正文段创建的排序位次（null = 缓冲为空）。同帧内
   *  text↔think 交错到达时，段位次与思考块位次按 seq 排序决定谁先落位。 */
  let pendingSegSeq: number | null = null;
  /** 文本段（M374）：消息本体是「文本段 + 工具块」按到达序交错的序列——工具行留在
   *  它发生的那处文本段之前，不再被整体挪到消息末尾（M368 挂消息级的挂点是末尾，
   *  与「工具先于正文发生」的真实时序倒挂）。段容器 = .lumir-hp-body（样式同源），
   *  内部维持「已完成块冻结 + 末块随 chunk 重渲」的增量渲染。 */
  interface TextSegment {
    el: HTMLElement;
    tailEl: HTMLElement;
    source: string;
    renderedFinalized: number;
  }
  let textSegments: TextSegment[] = [];
  /** 当前文本段（正文 chunk 的落点）。工具块在场后首个 chunk 开出新段（落在工具块
   *  之后）；null = 本轮尚无正文（工具先行 / 纯思考 / 零产出是常态）。 */
  let currentSeg: TextSegment | null = null;
  let chunkBuffer = "";
  let flushScheduled = false;
  const pendingApprovals = new Map<string, PendingApproval>();
  /** 待批项的到达序（单调；只在 appendApproval 分配）。 */
  let approvalArrivalSeq = 0;
  /** 已决策批准项的记录视图（M384）：决策后卡片收敛为终态记录，但记录里的结果词 / 相对
   *  时间 / 详情摘要随语言与 30s 时钟重绘——保留重渲所需的字段引用（与 PendingApproval
   *  的 relabel 口径同：交互中的 UI 跟语言走，已上屏正文不改写）。 */
  interface DecidedApproval {
    id: string;
    tool: string;
    approved: boolean;
    reason: string | undefined;
    ts: number;
    element: HTMLElement;
    outcomeEl: HTMLElement;
    whenEl: HTMLElement;
    reasonEl: HTMLElement | null;
    summaryEl: HTMLElement | null;
  }
  const decidedApprovals = new Map<string, DecidedApproval>();
  // ── 子代理任务区状态（tasks §10，M590）────────────────────────────────────
  /** 本会话可见的 run（按 started 到达序；终态只保留「后台异常待确认」的那几条）。 */
  let subruns: SubrunView[] = [];
  /** 已点过「知道了」的后台异常终态（按 runId）。持久化在 webview localStorage：
   *  跑 id 全局唯一，完整重载 / 切 vault 后不再要求确认（评审 r3 P1-3：MUST NOT 只存在
   *  进程内）。读取失败按空集处理，不阻断面板。 */
  const ACK_STORAGE_KEY = "lumir.harness.acknowledged-subruns";
  const acknowledgedRuns = loadAcknowledgedRuns();

  function loadAcknowledgedRuns(): Set<string> {
    try {
      const raw = localStorage.getItem(ACK_STORAGE_KEY);
      if (raw === null) return new Set();
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((id): id is string => typeof id === "string" && id !== ""));
    } catch {
      return new Set();
    }
  }

  function persistAcknowledgedRuns(): void {
    try {
      localStorage.setItem(ACK_STORAGE_KEY, JSON.stringify([...acknowledgedRuns]));
    } catch {
      // 存储不可用（配额 / 隐私模式）：本次进程内仍然生效，不阻断交互。
    }
  }
  /** 对话流的触顶提示（`auto_wake.blocked` 的宿主；随 transcript 换代清空）。 */
  let wakeNotice: { el: HTMLElement; text: HTMLElement; button: HTMLButtonElement } | null = null;
  /** 展开中的行（点击行头切换；待批行强制展开——阻塞决策不藏在折叠区里）。 */
  const openRuns = new Set<string>();
  /** 进展条折叠态（标题行仍在；默认折叠成一行；待批 / 未确认失败新出现时自动展开一次，
   *  之后用户可手动折叠——Alex 2026-12-16 裁决）。 */
  let taskCollapsed = true;
  /** 上一次渲染时的注意项 id 集：出现新成员才触发自动展开（折叠后不被每次渲染顶开）。 */
  let seenAttention = new Set<string>();
  /** 计划清单（`plan` 事件全量替换；快照 `plan` 字段重建；会话内存态）。 */
  let plan: PlanItemView[] = [];
  /** 子运行透传的批准项（id → runId + 元素）；与父会话的 `pendingApprovals` 分表管理——
   *  两条呈现路径（transcript 卡 / 任务行卡）互不干扰。 */
  const taskApprovals = new Map<string, { runId: string; request: TaskApprovalRequest }>();
  /** 已决策的子运行批准（行内终态记录；run 收尾后随行消失）。 */
  const taskDecisions = new Map<string, Array<{ tool: string; approved: boolean; reason?: string }>>();
  /** 已决策 / 已失效的批准 id：快照刷新可能比后端处理决策更早返回，不得把旧卡再挂回来。 */
  const taskDecidedApprovals = new Set<string>();
  /** 任务区已建的行元素（按 runId；行头 + 详情两段，就地更新不重建）。 */
  const runRowEls = new Map<string, RunRowEls>();
  /** 自动唤醒快照（`harness_state.auto_wake`；提示行的数据源）。 */
  let autoWake: { chain: number; max: number; blocked: string | null } = {
    chain: 0,
    max: 5,
    blocked: null,
  };
  /** 点了「继续」后的就地结果句（提示行换文案、按钮退场；下一次触顶再恢复）。 */
  let wakeContinued = false;
  /** 子运行用量分桶（`harness_state.subrun_usage`；父会话控制行读数不掺这些数字）。 */
  let subrunUsage: unknown = null;
  /** transcript 里 `task` 工具行的绑定表（runId ↔ 行；历史任务详情的挂点）。 */
  const taskRowEntries: TaskRowEntry[] = [];
  /** 快照刷新世代（任务区状态与 transcript 分开刷新：只应用读数类字段，不重放消息）。 */
  let taskStateSeq = 0;
  /** 当前轮次的工具清单块（M351 还原原型屏 4 清单形态，change harness-pane-visual-fidelity
   *  design §3.3）：挂进当前 agent 消息（它发生的位置——段之间或消息尾）；一轮一块；
   *  轮次终态经 collapseTools 收尾（≥2 行折叠为一行摘要，单行保持展开）。 */
  interface ToolsBlock {
    el: HTMLElement;
    rows: HTMLElement[];
    running: HTMLElement | null;
    /** 附属单元（Web 健康摘要 + 默认关闭的审计）：随组折叠 / 展开显隐，**不计入**
     *  `rows`（组摘要只数真实工具调用）。 */
    extras: HTMLElement[];
    /** 组摘要是否处于收起态（append 时给新附属单元定初始显隐）。 */
    collapsed: boolean;
  }
  let activeTools: ToolsBlock | null = null;
  /** 已封板的工具块（开出新文本段时旧块封板）——定稿时与在途块一起折叠。 */
  let sealedToolBlocks: ToolsBlock[] = [];
  /** when 的低频刷新定时器（30s；attach 起、detach 清——meta chrome，不在
   *  keypress-to-paint 路径，ADR 0002 §6）。 */
  let whenTimer: number | null = null;
  /** 上下文 chip 的会话身份看守（M370）：refreshChip 的旧触发集（composer 获焦 / 发送 /
   *  切 vault / 挂载）不含**文档打开与标签切换**——装配层没有现成的事件通道向面板广播
   *  活跃会话变化，而面板能稳定读到的只有 editor.activeSession()（复合句柄，活跃 pane
   *  解析）。最小钩子因此是**身份比对看守**：attach 期间每 400ms 比一次会话引用，
   *  变了才 refreshChip（读取 + 比对是冷路径上的微量工作；chromium 事件通道 / CM 热路径
   *  零新增消费者）。 */
  let chipWatchTimer: number | null = null;
  let watchedSession: unknown = null;
  /** 看守的第二维：**同一个会话对象**也可能就地换文档（普通点击当前标签 / 链接跟随），
   *  只比引用会让 chip 停在旧路径（change improve-file-open-harness-affordance-nov26 起
   *  普通点击走的就是这条路径，m303 的「上下文 chip 随文档切换刷新」即其判据）。 */
  let watchedPath: string | undefined;
  /** 错误去重（design §6，finding 20261006-tower-bug-harness-pane）：最后一条错误行与
   *  其文案——同文案就地滚回视野，不追加堆叠。 */
  let lastErrorEl: HTMLElement | null = null;
  let lastErrorText = "";
  /** 可重试失败的动作状态（change add-harness-turn-retry-nov23 design §9）：
   *  - `retryTurn` = 当前动作绑定的轮次（null = 无动作）；
   *  - `retryTailEl` = 快照重建的尾部动作行（恰好一条；错误行上的动作由 `errorRetryEl` 承担，
   *    两者由 `setRetryTurn` 统一收口，**同一时刻最多一个可点动作**）；
   *  - `retryInFlight` = 点击已发出、等待后端回执（防连点）；
   *  - `errorRetryEl` = 错误行内的动作钮（同文案去重时就地重绑）。 */
  let retryTurn: number | null = null;
  let retryTailEl: HTMLElement | null = null;
  let errorRetryEl: HTMLButtonElement | null = null;
  let retryInFlight = false;
  /** 当前 vault 根路径（会话作用域基准：事件过滤与快照准入都用它；null = 尚未装载 vault）。
   *  由装配层在每次装载 vault 后经 `vaultChanged` 传入（src/main.ts 的 applyVault）。 */
  let currentVault: string | null = null;
  /** 当前 vault 的稳定 id（草稿归属；null = 尚未装载 vault）。与 `currentVault` 同一个来源、
   *  同一次调用传入——草稿读写只认它，晚到的旧操作因此不会落到新 vault（change
   *  fix-draft-vault-ownership-nov19）。 */
  let currentVaultId: string | null = null;
  /** 可点 vault 文件路径索引（change harness-path-link）：装配层经 `setPathLinkIndex` 下发，
   *  渲染时同步查询（零 IPC——流式尾块每帧重渲，逐帧 IPC 会闪烁）。空集 = 不链接化（未装载 /
   *  单测）。集合语义（文件 + 非惰性 + 可打开）由装配层按既有索引与打开分类裁定，面板只查表。
   *  目录不走这份集合（change harness-dir-link）：`isDir` 直接问装配层注入的文件树查询——
   *  目录可点性与左栏定位使用同一份模型，不另维护第二份索引。 */
  let pathLinkPaths: ReadonlySet<string> = new Set();
  const pathLinks: PathLinkRenderContext = {
    isFile: (path) => pathLinkPaths.has(path),
    isDir: (path) => deps.isVaultDir(path),
    openFile: (path, line, lineEnd) => deps.openVaultPath(path, line, lineEnd),
    revealDir: (path) => deps.revealVaultDir(path),
  };
  /** 行号简写的绑定游标（change harness-path-shorthand-jan01）：取消息正文里**已上屏**的最后一个
   *  文件链接。调用方保证被渲染的位置之后没有别的正文（流式的当前段恒在消息末尾；尾块先清空再取）。
   *  工具卡片路径不带 `data-lumir-kind`，天然不计入。 */
  function bodyCursorOf(msg: HTMLElement | null): PathLinkCursor {
    let lastFile: string | null = null;
    if (msg !== null) {
      for (const el of msg.querySelectorAll<HTMLElement>(".lumir-hp-body .lumir-hp-pathlink")) {
        if (el.dataset.lumirKind === "file" && el.dataset.lumirPath !== undefined) lastFile = el.dataset.lumirPath;
      }
    }
    return { lastFile };
  }

  /** 工具卡片目标 → 类型（文件先、目录后，与候选层的解析顺序同一口径）。结构化参数里的路径
   *  不做尾斜杠归一（参数是精确值）；目录参数只可能在参数恰好写成目录路径时出现。 */
  function pathKindOf(path: string): PathLinkTarget["kind"] | null {
    if (pathLinks.isFile(path)) return "file";
    return pathLinks.isDir(path) ? "dir" : null;
  }
  /** 快照请求的世代号：只应用**最新一次**请求的结果。挂载那一次拉取与切 vault 的那一次可能
   *  同时在飞——迟到的旧响应会把已经清空的 transcript 又灌回旧 vault 的消息，或把同一份
   *  消息追加两遍（两条都是可见的错乱）。
   *  `resetView`（视图换代：新建会话 / 切 vault / cron 切屏 / 恢复会话）也推进它：上一代视图的
   *  在途回包一律作废，落地不得回填进新视图（相位在 idle → idle 的复位里不推进，epoch 挡不住）。 */
  let snapshotSeq = 0;
  /** **视图世代**：每次视图换代（`resetView`，切 vault / 新会话 / cron 切屏 / 恢复会话）推进。
   *  发送的拒绝回包只对**发出时那一代视图**生效——换代之后到达的旧回包属于上一段会话，任何
   *  相位 / 渲染 / 草稿动作都会打到新视图上（迟到的 A 拒绝会关掉 B 的 `turnOpen`、写进 A 的
   *  错误行 / toast、把 A 的输入区灌回 B）。与 `snapshotSeq` 分开：后者还被每次快照**请求**
   *  推进（请求噪声不是视图换代），借用它会把合法的同步拒绝误判成旧代。 */
  let viewGeneration = 0;

  /** 令牌是否仍属于当前视图（见 `viewGeneration` 的注释；`viewToken` / `isViewCurrent`
   *  是给装配层异步事务的**最小**口子——MUST NOT 在调用方另造第二套 epoch）。 */
  function isViewCurrent(token: number): boolean {
    return token === viewGeneration;
  }

  // ── CM6 composer 状态 ──
  const cardData = new WeakMap<Element, QuoteCard | MessageQuoteCard | ImageCard>();
  let imeGateState = imeKeyGate();
  let quoteJumpHandler: ((card: QuoteCard) => void) | null = null;
  const skillMenuEl = document.createElement("div");
  skillMenuEl.className = "lumir-hp-skill-menu";
  skillMenuEl.hidden = true;
  skillMenuEl.setAttribute("role", "listbox");
  // 读屏名（D978）不在构造期写：面板构造时界面语言可能还没就绪、之后也可能被切换。唯一写点在
  // `applyLabels`（经 `onRelabel` 随语言重跑；REVIEW.md「构造期写一次」条）。
  composerArea.append(skillMenuEl);
  let skillMenuState: SkillMenuState | null = null;
  let skillCatalog: readonly SkillSummary[] | null = null;
  /** 上一次指针选意事件的视口坐标。WKWebView 在候选滚动 / 重排后会对**静止指针**补发
   *  mousemove（clientX/Y 与上次相同，目标却是滚动后的新行）；同坐标不是新的指针移动，
   *  MUST NOT 据此改游标（C6「hover 不得抹掉游标」的机器口径）。 */
  let skillPointerX: number | null = null;
  let skillPointerY: number | null = null;
  let skillCatalogEpoch = 0;
  let skillTokenFrom: number | null = null;
  let skillMenuIntentFrom: number | null = null;
  let skillCatalogInFlight: { vault: string | null; epoch: number } | null = null;
  let programmaticComposerReset = 0;
  /** 上一次放置确立的滚动位置与游标可见性——`if-clipped` 的「原本完整可见」判据。 */
  let skillMenuPlacedScrollTop = 0;
  let skillMenuPlacedActiveVisible = false;

  function hideSkillMenu(): void {
    skillMenuState = null;
    skillMenuPlacedActiveVisible = false;
    skillMenuEl.hidden = true;
    skillMenuEl.replaceChildren();
    skillMenuEl.removeAttribute("data-armed");
    unregisterEscapeLayer("harness-skill-menu");
    composerView?.contentDOM.removeAttribute("aria-activedescendant");
  }

  function closeSkillMenu(): void {
    hideSkillMenu();
    skillMenuIntentFrom = null;
    skillTokenFrom = null;
  }

  function resetSkillCatalog(): void {
    closeSkillMenu();
    skillCatalog = null;
    skillTokenFrom = null;
    skillCatalogInFlight = null;
    skillCatalogEpoch += 1;
  }

  /** 候选盒的垂直夹取宿主要是**面板**（`.lumir-harness`，它才是 `overflow: hidden` 的裁切者），
   *  不是 composer 区；允许向上覆盖 transcript。max-height 的上限唯一真源是 CSS
   *  （`.lumir-hp-skill-menu`），这里只按可用空间再收缩，MUST NOT 另留一份硬编码上限。 */
  const SKILL_MENU_PANEL_MARGIN = 8;
  const SKILL_MENU_CARET_GAP = 4;

  /** 实测行高（随 --lumir-hp-scale 变）：用于判断一侧空间是否还放得下一整行。 */
  function skillMenuRowHeight(): number {
    const first = skillMenuEl.firstElementChild;
    return first === null ? 0 : first.getBoundingClientRect().height;
  }

  /** 真实可见带 = menuRect ∩ panelRect ∩ viewport（合同 selector-contract C2）。
   *  菜单自身的 `clientHeight` 看不见祖先裁切——用它当视口会让「盒内、屏外」的项被判为可见。 */
  function skillMenuClip(menuRect: DOMRect, panelRect: DOMRect): { top: number; bottom: number } {
    return {
      top: Math.max(menuRect.top, panelRect.top, 0),
      bottom: Math.min(menuRect.bottom, panelRect.bottom, window.innerHeight),
    };
  }

  function updateSkillMenuHighlight(): void {
    const state = skillMenuState;
    if (state === null) return;
    const highlighted = state.highlighted;
    Array.from(skillMenuEl.children).forEach((option, index) => {
      const selected = highlighted === index;
      option.classList.toggle("is-selected", selected);
      option.setAttribute("aria-selected", String(selected));
    });
    skillMenuEl.dataset.armed = state.armed ? "true" : "false";
    composerView.contentDOM.setAttribute("aria-activedescendant", `lumir-hp-skill-option-${highlighted}`);
    relayoutSkillMenu("cursor");
  }

  /** 只重排几何，不重建 items：resize / 分隔条拖动 / 同状态回包都只需要新的位置。
   *  与 `renderSkillMenu`（重建 DOM）分开，状态去重才不会连带跳过几何（C2：盒必须等于真实 clip）。
   *
   *  揭示分两种（C3）：
   *  - `cursor`：游标刚变，按合同必揭示（越界才滚，带内不动）。
   *  - `if-clipped`：游标没变。只揭示「上一次放置时完整可见、被新几何挤出带」的游标——可见性
   *    判据取上一次放置确立的几何（`skillMenuActiveVisibleAtLastPlacement`），不取此刻的 clip：
   *    面板 / 视口收缩的事件到达时浏览器已经把新尺寸应用到 clip 上。用户手动滚开的阅读位置
   *    MUST NOT 被同状态回包 / resize 拉回游标项（那不是几何变化造成的，是用户在读别处）。 */
  function relayoutSkillMenu(reveal: "cursor" | "if-clipped"): void {
    const state = skillMenuState;
    if (state === null || skillMenuEl.hidden) return;
    const option = skillMenuEl.children[state.highlighted] as HTMLElement | undefined;
    if (option === undefined) {
      placeSkillMenu();
      skillMenuPlacedActiveVisible = false;
      return;
    }
    // 「原本完整可见」按上一次放置确立的几何判，不按此刻的 clip：面板 / 视口收缩的事件到达时
    // 浏览器已把新尺寸应用到 clip 上，此刻读到的往往已经是「被裁掉」，正分支永远不会触发（N5）。
    const wasFullyVisible = reveal === "if-clipped" && skillMenuActiveVisibleAtLastPlacement();
    const clip = placeSkillMenu();
    if (clip === null) {
      skillMenuPlacedActiveVisible = false;
      return;
    }
    if (reveal === "cursor" || wasFullyVisible) revealElementWithin(skillMenuEl, option, clip);
    // 本次放置确立的几何：下一次 if-clipped 的「原本完整可见」判据。
    skillMenuPlacedScrollTop = skillMenuEl.scrollTop;
    skillMenuPlacedActiveVisible = isFullyVisibleWithin(skillMenuEl, option, clip);
  }

  /** `if-clipped` 的判据：上次放置时游标完整可见，且此后用户没有滚动过候选（位置仍是我们留下的）。
   *  可见性变化只能来自几何 ⇒ 该揭示；用户滚开 ⇒ 那是阅读位置，重排 MUST NOT 拉回（N1）。 */
  function skillMenuActiveVisibleAtLastPlacement(): boolean {
    return skillMenuPlacedActiveVisible &&
      Math.abs(skillMenuEl.scrollTop - skillMenuPlacedScrollTop) <= 0.5;
  }

  function highlightSkillMenuItem(index: number): void {
    if (skillMenuState === null) return;
    const hovered = hoverSkillHighlight(skillMenuState, index);
    if (hovered === skillMenuState) return;
    skillMenuState = hovered;
    updateSkillMenuHighlight();
  }

  /** 指针选意只认**真实指针移动**（`mousemove` 且 `clientX/Y` 相对上次变化），不认 `mouseenter`：
   *  揭示滚动会把另一行搬到静止指针下面。Chromium 不为此补发事件，WKWebView 会补发一条**同坐标**
   *  mousemove——只认目标就会在那一刻改掉键盘刚选中的游标（合同 C6「hover 不得抹掉游标」）。
   *  整表只挂一个监听，option 重建时不重复注册。 */
  skillMenuEl.addEventListener("mousemove", (event) => {
    // 「真实移动」的坐标判据与持焦列表类同一份（popup-nav.ts pointerCoordsChanged；行为逐字不变）。
    if (!pointerCoordsChanged(skillPointerX, skillPointerY, event.clientX, event.clientY)) return;
    skillPointerX = event.clientX;
    skillPointerY = event.clientY;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const option = target.closest(".lumir-hp-skill-option");
    if (option === null) return;
    const index = Array.from(skillMenuEl.children).indexOf(option);
    if (index >= 0) highlightSkillMenuItem(index);
  });

  function renderSkillMenu(): void {
    const state = skillMenuState;
    if (state === null) {
      hideSkillMenu();
      return;
    }
    skillMenuEl.hidden = false;
    registerEscapeLayer("harness-skill-menu", closeSkillMenu, "popup", "harness");
    skillMenuEl.replaceChildren();
    state.items.forEach((item, index) => {
      const option = document.createElement("div");
      option.className = "lumir-hp-skill-option";
      option.id = `lumir-hp-skill-option-${index}`;
      option.setAttribute("role", "option");
      const name = document.createElement("span");
      name.className = "lumir-hp-skill-name";
      name.textContent = item.name;
      const description = document.createElement("span");
      description.className = "lumir-hp-skill-description";
      description.textContent = item.description;
      option.append(name, description);
      option.addEventListener("mousedown", (event) => event.preventDefault());
      option.addEventListener("click", () => selectSkillMenuItem(index));
      skillMenuEl.append(option);
    });
    updateSkillMenuHighlight();
  }

  function moveSkillMenu(delta: number): void {
    if (skillMenuState === null) return;
    skillMenuState = moveSkillHighlight(skillMenuState, delta);
    updateSkillMenuHighlight();
  }

  function placeSkillMenu(): { top: number; bottom: number } | null {
    const state = skillMenuState;
    if (state === null || !isLayoutCapable(skillMenuEl)) return null;
    const caret = composerView.coordsAtPos(composerView.state.selection.main.head);
    const host = composerArea.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    if (caret === null) return null;
    const fontSize = overlayFontSize(skillMenuEl);
    const avail = Math.max(0, host.width - 16);
    const width = placeOverlay({
      tier: "list",
      natural: measureOverlayNaturalWidth(skillMenuEl),
      host: host.width,
      hostLeft: host.left,
      fontSize,
      maxEm: 48,
      minWidth: Math.max(200, 0.85 * avail),
      anchor: { left: caret.left, right: caret.right },
      preferred: "left",
    });
    skillMenuEl.style.width = `${width.width}px`;
    skillMenuEl.style.left = `${width.left - host.left}px`;

    // 盒先归位再谈揭示：菜单只能往上覆盖 transcript，不能被 composer 区或面板裁掉。
    // max-height 上限的唯一真源是 CSS；这里不解析 getComputedStyle 的字符串（百分比等非 px
    // 计算值会被 parseFloat 静默误读），改为清空 inline 上限后**实测**受 CSS 约束的高度——
    // 单位由浏览器负责，JS 只按可用空间再收缩（收缩值必小于实测高度，不会越过 CSS 上限）。
    // 清空上限会让菜单瞬时展开、浏览器把 scrollTop 钳到新 maxScroll：先记下来，定高后恢复，
    // 否则 reveal 会按被钳小的位置判「已可见」而不回滚（C3 带内不动）。
    const preservedScrollTop = skillMenuEl.scrollTop;
    skillMenuEl.style.maxHeight = "";
    const rowHeight = skillMenuRowHeight();
    const naturalHeight = skillMenuEl.getBoundingClientRect().height;
    const limitTop = Math.max(panelRect.top, 0) + SKILL_MENU_PANEL_MARGIN;
    const limitBottom = Math.min(panelRect.bottom, window.innerHeight) - SKILL_MENU_PANEL_MARGIN;
    // 下方放置以控制行（模型 chip / 发送钮等常驻可交互件）的顶缘为界：候选不得压住它。
    const belowTop = caret.bottom + SKILL_MENU_CARET_GAP;
    const belowLimit = Math.min(limitBottom, ctl.getBoundingClientRect().top - SKILL_MENU_CARET_GAP);
    const aboveBottom = caret.top - SKILL_MENU_CARET_GAP;
    const belowSpace = Math.max(0, belowLimit - belowTop);
    const aboveSpace = Math.max(0, aboveBottom - limitTop);
    // 放置优先级：下方放得下 ⇒ 下方；否则上方放得下 ⇒ 上方；都放不下时优先收缩上方，
    // 上方连一行都放不下才用下方（同样收缩到控制行顶缘以上）。上翻后盒底不越过 caret。
    let below: boolean;
    let available: number;
    if (naturalHeight <= belowSpace) {
      below = true;
      available = naturalHeight;
    } else if (naturalHeight <= aboveSpace) {
      below = false;
      available = naturalHeight;
    } else if (aboveSpace > 0 && aboveSpace >= rowHeight) {
      below = false;
      available = aboveSpace;
    } else if (belowSpace > 0 && belowSpace >= rowHeight) {
      below = true;
      available = belowSpace;
    } else if (aboveSpace >= belowSpace) {
      below = false;
      available = aboveSpace;
    } else {
      below = true;
      available = belowSpace;
    }
    if (available < naturalHeight) skillMenuEl.style.maxHeight = `${available}px`;
    const height = skillMenuEl.getBoundingClientRect().height;
    const top = below ? belowTop : aboveBottom - height;
    const clamped = Math.min(Math.max(top, limitTop), Math.max(limitTop, limitBottom - height));
    skillMenuEl.style.top = `${clamped - host.top}px`;
    // 定高之后再恢复：展开读数期间被钳掉的滚动位置只允许存在于这一拍内部，揭示仍按真实带判定。
    skillMenuEl.scrollTop = preservedScrollTop;
    return skillMenuClip(skillMenuEl.getBoundingClientRect(), panelRect);
  }

  function syncSkillMenu(forceCatalog = false, fromCatalog = false): void {
    if (programmaticComposerReset > 0 || composerIsComposing()) {
      closeSkillMenu();
      return;
    }
    const token = skillTokenAt(
      composerView.state.doc.toString(),
      composerView.state.selection.main.head,
    );
    if (token === null) {
      closeSkillMenu();
      return;
    }
    if (fromCatalog && skillMenuIntentFrom !== token.from) {
      closeSkillMenu();
      return;
    }
    if (!fromCatalog) skillMenuIntentFrom = token.from;
    const newToken = token.from !== skillTokenFrom;
    skillTokenFrom = token.from;
    if (forceCatalog || newToken) {
      refreshSkillCatalog(true);
    }
    const next = syncSkillMenuState(
      skillMenuState,
      composerView.state.doc.toString(),
      composerView.state.selection.main.head,
      skillCatalog ?? [],
    );
    // IME settle、catalog 回包与文档回调可能对同一份最终文档各算一次：状态没变就不重建 DOM，
    // 但几何仍要重排——面板尺寸 / 位置可能已变（resize 后回包），盒必须仍等于真实 clip。
    if (sameSkillMenuState(skillMenuState, next)) {
      relayoutSkillMenu("if-clipped");
      return;
    }
    skillMenuState = next;
    renderSkillMenu();
  }

  function refreshSkillCatalog(force: boolean): void {
    if (skillCatalogInFlight !== null || (!force && skillCatalog !== null)) return;
    const vault = currentVault;
    const epoch = ++skillCatalogEpoch;
    const request = { vault, epoch };
    skillCatalogInFlight = request;
    void harnessSkillsList().then((items) => {
      if (epoch !== skillCatalogEpoch || vault !== currentVault) return;
      skillCatalog = items;
      composerView.dispatch({ effects: skillCatalogRefreshEffect.of(null) });
      syncSkillMenu(false, true);
    }).catch(() => {
      // 最新成功清单保留；初次失败仍是 null，refs chip 不误标 missing/disabled。
    }).finally(() => {
      if (skillCatalogInFlight === request) skillCatalogInFlight = null;
    });
  }

  function selectSkillMenuItem(index?: number): void {
    if (skillMenuState === null) return;
    if (index !== undefined) {
      // 指针点击先按落点更新游标，再走与键盘同一个接受路径（高亮即接受）。
      const next = hoverSkillHighlight(skillMenuState, index);
      if (next !== skillMenuState) {
        skillMenuState = next;
        updateSkillMenuHighlight();
      }
    }
    if (skillMenuState === null) return;
    const selected = skillSelectionSpec(composerView.state.doc.toString(), skillMenuState);
    if (selected === null) return;
    const { skill, ...spec } = selected;
    composerView.dispatch({
      ...spec,
      effects: composerSkillEffect.of({ type: "add", ref: skill }),
    });
    closeSkillMenu();
    composerView.focus();
  }

  // ── `@` 路径候选（change add-harness-at-path-jan01）──────────────────────────────
  // 键入 `@` 加查询串弹出 vault 内文件与目录；接受后只插入 vault 相对路径**文本**（不附内容、
  // 不读文件）。判定与插入形态全在 src/path-mention.ts；这里只做接线。浮层复用 wikilink 候选
  // （src/link-suggest.ts）的既有建议浮层体系：同一组类名、同一份 CSS 与列表游标行样式，因此不新增
  // 滚动容器档位与视觉 token；挂在 body 上、`position: fixed`，定位按 composer 光标与面板裁切计算
  // （与 Skill 候选同一放置优先级：下方放得下先下方，否则上方，且不压住控制行）。
  // 与图片卡片上的 `@` 钮（插入 `Image N`）互不相干：那是按钮，这里只认文本里键入的 `@`。
  const PATH_MENU_MAX_HEIGHT = 272;
  const pathMenuEl = document.createElement("div");
  pathMenuEl.className = "lumir-link-suggest lumir-hp-path-menu";
  pathMenuEl.hidden = true;
  const pathMenuList = document.createElement("div");
  pathMenuList.className = "lumir-link-suggest-list";
  pathMenuList.setAttribute("role", "listbox");
  // 读屏名（D1580）同 Skill 候选：唯一写点在 `applyLabels`，不在构造期写死。
  pathMenuEl.append(pathMenuList);
  let pathMenuState: PathMentionState | null = null;
  const pathMentionIndex = createPathMentionIndexCache();

  function closePathMenu(): void {
    if (pathMenuState === null && pathMenuEl.hidden) return;
    pathMenuState = null;
    pathMenuEl.hidden = true;
    pathMenuEl.remove();
    pathMenuList.replaceChildren();
    unregisterEscapeLayer("harness-path-mention");
    composerView?.contentDOM.removeAttribute("aria-activedescendant");
  }

  const NO_MENTION_SOURCES: PathMentionSourceHandle = { key: "none", load: () => ({ files: [], dirs: [] }) };
  /** 只在已确认有 `@` 查询时被调用（`syncPathMentionState` 先判 token）。 */
  function lookupPathMention(query: string) {
    return pathMentionIndex.query(deps.mentionSources?.() ?? NO_MENTION_SOURCES, query);
  }
  /** 空闲预热：composer 持焦、来源版本变了时排一次空闲任务重建索引，让打 @ 那一键不付重建代价。
   *  只比版本号（O(1)），不取清单；同一时刻最多排一个。 */
  let pathMentionWarmPending = false;
  function schedulePathMentionWarm(): void {
    const source = deps.mentionSources;
    if (pathMentionWarmPending || source === undefined) return;
    if (source().key === pathMentionIndex.builtKey) return;
    pathMentionWarmPending = true;
    const run = (): void => {
      pathMentionWarmPending = false;
      pathMentionIndex.warm(source());
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof idle === "function") idle(run, { timeout: 1000 });
    else setTimeout(run, 50);
  }

  function renderPathMenu(): void {
    const state = pathMenuState;
    if (state === null) {
      closePathMenu();
      return;
    }
    if (!pathMenuEl.isConnected) document.body.append(pathMenuEl);
    pathMenuEl.hidden = false;
    registerEscapeLayer("harness-path-mention", closePathMenu, "popup", "harness");
    pathMenuList.replaceChildren();
    state.items.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "lumir-link-suggest-item";
      row.id = `lumir-hp-path-option-${index}`;
      row.title = item.label;
      row.setAttribute("role", "option");
      // 目录的显示文本带尾斜杠：按去尾斜杠的路径切「目录段 / 末段」，末段保留尾斜杠。
      const slash = item.path.lastIndexOf("/");
      const dirs = document.createElement("span");
      dirs.className = "lumir-link-suggest-dirs";
      dirs.textContent = slash < 0 ? "" : item.path.slice(0, slash + 1);
      const name = document.createElement("span");
      name.className = "lumir-link-suggest-name";
      name.textContent = item.label.slice(slash + 1);
      row.append(dirs, name);
      row.addEventListener("mousedown", (event) => event.preventDefault());
      row.addEventListener("click", () => selectPathMenuItem(index));
      pathMenuList.append(row);
    });
    updatePathMenuHighlight();
  }

  function updatePathMenuHighlight(): void {
    const state = pathMenuState;
    if (state === null) return;
    Array.from(pathMenuList.children).forEach((row, index) => {
      const selected = index === state.highlighted;
      row.classList.toggle("is-active", selected);
      row.setAttribute("aria-selected", String(selected));
    });
    composerView.contentDOM.setAttribute("aria-activedescendant", `lumir-hp-path-option-${state.highlighted}`);
    relayoutPathMenu(true);
  }

  /** 放置：水平按 caret 锚定（placeOverlay 的 list 档），垂直在面板内夹取、不压控制行；
   *  `reveal` 为真时把游标行揭示进真实可见带（带内不动）。 */
  function relayoutPathMenu(reveal: boolean): void {
    const state = pathMenuState;
    if (state === null || pathMenuEl.hidden || !isLayoutCapable(pathMenuEl)) return;
    const caret = composerView.coordsAtPos(composerView.state.selection.main.head);
    if (caret === null) return;
    const host = composerArea.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const placement = placeOverlay({
      tier: "list",
      natural: measureOverlayNaturalWidth(pathMenuEl),
      host: host.width,
      hostLeft: host.left,
      fontSize: overlayFontSize(pathMenuEl),
      anchor: { left: caret.left, right: caret.right },
      preferred: "left",
    });
    applyOverlayPlacement(pathMenuEl, placement, 0);
    const preservedScrollTop = pathMenuList.scrollTop;
    pathMenuEl.style.maxHeight = `${PATH_MENU_MAX_HEIGHT}px`;
    const naturalHeight = pathMenuEl.getBoundingClientRect().height;
    const limitTop = Math.max(panelRect.top, 0) + SKILL_MENU_PANEL_MARGIN;
    const limitBottom = Math.min(panelRect.bottom, window.innerHeight) - SKILL_MENU_PANEL_MARGIN;
    const belowTop = caret.bottom + SKILL_MENU_CARET_GAP;
    const belowLimit = Math.min(limitBottom, ctl.getBoundingClientRect().top - SKILL_MENU_CARET_GAP);
    const aboveBottom = caret.top - SKILL_MENU_CARET_GAP;
    const belowSpace = Math.max(0, belowLimit - belowTop);
    const aboveSpace = Math.max(0, aboveBottom - limitTop);
    const below = naturalHeight <= belowSpace || (naturalHeight > aboveSpace && belowSpace > aboveSpace);
    const available = Math.min(naturalHeight, below ? belowSpace : aboveSpace);
    pathMenuEl.style.maxHeight = `${available}px`;
    const height = pathMenuEl.getBoundingClientRect().height;
    const top = below ? belowTop : aboveBottom - height;
    pathMenuEl.style.top = `${Math.min(Math.max(top, limitTop), Math.max(limitTop, limitBottom - height))}px`;
    pathMenuList.scrollTop = preservedScrollTop;
    const row = pathMenuList.children[state.highlighted] as HTMLElement | undefined;
    if (reveal && row !== undefined) revealElementWithin(pathMenuList, row, skillMenuClip(pathMenuEl.getBoundingClientRect(), panelRect));
  }

  function syncPathMenu(): void {
    if (programmaticComposerReset > 0 || composerIsComposing() || !composerView.hasFocus) {
      closePathMenu();
      return;
    }
    schedulePathMentionWarm();
    // 只取光标所在行：token 不跨空白、跨不出一行；不在每键上 doc.toString() 整篇。
    const head = composerView.state.selection.main.head;
    const line = composerView.state.doc.lineAt(head);
    const next = syncPathMentionState(pathMenuState, line.text, head - line.from, lookupPathMention, line.from);
    if (next === null) {
      closePathMenu();
      return;
    }
    if (samePathMentionState(pathMenuState, next)) {
      relayoutPathMenu(false);
      return;
    }
    pathMenuState = next;
    renderPathMenu();
  }

  function movePathMenu(delta: 1 | -1): void {
    if (pathMenuState === null) return;
    pathMenuState = movePathMention(pathMenuState, delta);
    updatePathMenuHighlight();
  }

  function selectPathMenuItem(index?: number): void {
    if (pathMenuState === null) return;
    if (index !== undefined) pathMenuState = hoverPathMention(pathMenuState, index);
    const spec = pathMentionSelectionSpec(composerView.state.doc.toString(), pathMenuState);
    if (spec === null) return;
    composerView.dispatch(spec);
    closePathMenu();
    composerView.focus();
  }

  /** composer 卡组的读屏名（部件 `label` 与 `relabelComposerCards` 共用这一份）。 */
  function composerCardsLabel(attachments: readonly PlacedAttachment[], ordinals: ReadonlyMap<number, number>): string {
    return attachments.map((attachment) => {
      if (attachment.card.kind === "quote") return t("D374");
      if (attachment.card.kind === "msgquote") return t("D444");
      return t("D447", { n: String(ordinals.get(attachment.id) ?? 0) });
    }).join(" / ");
  }

  const composerViewExtensions = [
    EditorView.lineWrapping,
    composerInlineCards({
      create(attachment, ordinal) {
        return createCardEl(attachment.card.card, "composer", ordinal);
      },
      update(element, attachment, ordinal) {
        if (attachment.card.kind !== "image" || ordinal === null) return;
        const label = t("D447", { n: String(ordinal) });
        const badge = element.querySelector<HTMLElement>(".lumir-hp-qc-ord");
        if (badge !== null) appendHiddenGlyph(badge, String(ordinal));
        badge?.setAttribute("aria-label", label);
        // 缩略图按钮的读屏名与徽标同源（徽标重编时一起重编；放大遮罩的 alt 也读这一份）。
        element.querySelector<HTMLElement>(".lumir-hp-qc-thumb")?.setAttribute("aria-label", label);
        // 文字行（data-glyph + 隐藏 span）与单卡组名随编号一起重编（change
        // propose-image-card-label-dec11：删除前一张卡后，徽标 / 读屏名 / 文字行三者同步，
        // MUST NOT 只重编徽标而文字行仍写旧编号）。宽高取元素 dataset 上的当前已知值（含读回
        // 补记），不用卡片模型里的 width/height（恢复的卡没有，会覆盖读回补记）。
        const src = element.querySelector<HTMLElement>(".lumir-hp-qc-src");
        if (src !== null) {
          refreshImageCardMeta(element, src, ordinal, imageCardDimsFromEl(element), "composer");
        }
      },
      label: (attachments, ordinals) => composerCardsLabel(attachments, ordinals),
      prune: () => imageThumbCache.prune(),
    }),
    skillChips(() => skillCatalog, {
      missing: t("D979"),
      userDisabled: t("D980"),
      invalid: t("D981"),
    }),
    EditorView.contentAttributes.of({
      "aria-label": t("D328"),
      "aria-multiline": "true",
      "aria-autocomplete": "list",
      spellcheck: "false",
    }),
    EditorView.updateListener.of((update) => {
      const cardsChanged = update.startState.field(composerAttachmentsField)
        !== update.state.field(composerAttachmentsField);
      syncComposerAriaValue();
      if (cardsChanged) {
        refreshChip();
        if (update.startState.field(composerAttachmentsField).length !== update.state.field(composerAttachmentsField).length && !update.view.compositionStarted) {
          requestAnimationFrame(() => (update.view as unknown as { measure(): void }).measure());
        }
      }
      const skillsChanged = update.startState.field(composerSkillsField)
        !== update.state.field(composerSkillsField);
      if (update.docChanged || update.selectionSet || cardsChanged || skillsChanged) {
        updateEmptyClass();
        markDraft();
      }
      if (update.docChanged || (update.selectionSet && skillMenuState !== null)) syncSkillMenu();
      if (update.docChanged || (update.selectionSet && pathMenuState !== null)) syncPathMenu();
    }),
  ];
  const composerView = new EditorView({
    parent: composer,
    state: createComposerState({ text: "", caret: 0, cards: [], skills: [] }, composerViewExtensions),
  });

  // ── composer 草稿（change composer-draft-persistence，design §4/§5/§7）──────────────
  /** 防抖写控制器（零 DOM 逻辑在 `src/harness-draft.ts`，这里只接三个口子：读
   *  `harness_draft_get` / 写 `harness_draft_put` / 失败提示走装配层 toast——错误信封按 code
   *  取 D456，本面板不自造文案）。归属 vault 由 store 在 `load` 时绑定（`currentVaultId`），
   *  读写都带 id 下发——落点不再取决于后端执行时的当前 scope。 */
  const draft = createHarnessDraftStore({
    getDraft: (vaultId) => harnessDraftGet(vaultId),
    putDraft: (draftJson, vaultId) => harnessDraftPut(vaultId, draftJson),
    warn: (e) => deps.toast(errorText(e), "error"),
  });
  /** 草稿装载世代：读盘在途时又切了一次 vault，旧结果作废（与快照的 snapshotSeq 同口径——
   *  store 内部另有一道世代守它自己的状态，这条守的是**渲染**）。 */
  let draftSeq = 0;

  /**
   * 会话切换（新建 / 选择 / 恢复 / 重载）保留输入区：只作废在途的草稿恢复，不动 composer。
   *
   * change preserve-composer-across-sessions-nov26（Alex 2026-11-26「采纳」）：这些切换 MUST NOT
   * 复位 composer、MUST NOT 清除盘上草稿——文字 / 卡片 / Skill / 光标 / 撤销历史原样保留，下一次
   * 发送进入当前选中会话；草稿只在发送成功或用户手动删除时清除。在途读回属于切换前的输入区：
   * 它落地时会 `resetComposer(loaded)`（新建 `EditorState`、换掉 history），必须整条作废。
   *
   * 切 vault **不走这里**：它本来就该换输入区并按自己的 vault 读回草稿（见 `vaultChanged` 与
   * `restoreDraft`）。作废点也 MUST NOT 放进 `resetView`——`vaultChanged` 随后就要 `restoreDraft()`，
   * 语义不该依赖调用顺序。
   */
  function preserveComposerAcrossSessionSwitch(): void {
    draftSeq += 1;
  }

  function markDraft(): void {
    const content = composerContentOf(composerView.state);
    draft.schedule(content.text, content.caret, content.cards, content.skills);
  }

  /** 离散 flush：把待写内容立刻落盘（输入区失焦 / 面板关闭 / 窗口失焦 / 退出）。防抖是主
   *  路径，这些是补漏——切走之后就再没有「当前 vault」这个上下文可写了（design §4）。
   *
   *  **为什么 flush 挂点在离开输入区这一类时点、而不是 `vaultChanged` 里**：`vaultChanged`
   *  由装配层在**后端已经切完 vault 之后**调用（`applyVault` 跑在 `vault_open_path` 之后），
   *  那一刻 store 的归属已经绑定到**新** vault（change fix-draft-vault-ownership-nov19：写
   *  带显式 id，落点只认绑定），旧 vault 的待写会被记到新 vault 名下（跨 vault 串台）。而
   *  「待写存在」蕴含「输入区持焦」——落盘由编辑触发、编辑要求输入区持焦，且任何一次离焦
   *  都会走本函数写走——于是切 vault 必经的「先离开输入区」就是那个时点。
   *  `vaultChanged` 里因此只做「丢弃旧 vault 的待写 + 装载新 vault 的草稿」。 */
  function flushDraft(): void {
    void draft.flush();
  }

  function composerIsPristine(): boolean {
    return composerIsEmpty(composerView.state);
  }

  // 窗口级离散 flush（design §4 的「窗口失焦 / 退出」）：面板是长驻单例，这两条监听随构造
  // 注册一次，与装配层 `src/main.ts` 的 beforeunload（标签会话 / 阅读位置同一批）并列——
  // 各模块 flush 自己那份状态，互不代管。best-effort：invoke 是异步的，webview 拆除可能早于
  // 它完成（与装配层那条同一条边界，防抖写入是主路径）。
  window.addEventListener("blur", flushDraft);
  window.addEventListener("beforeunload", flushDraft);

  /** 出处行（文档名 · 最近一级标题；摘录在首个标题之前时仅文档名——裁决点 7）。 */
  function cardSourceText(card: QuoteCard): string {
    const doc = card.file.split("/").pop() ?? card.file;
    return card.heading === "" ? doc : `${doc} · ${card.heading}`;
  }

  /** hover title：完整摘录 + 完整标题链（headingPath 人侧专用字段，design §3）。 */
  function cardHoverTitle(card: QuoteCard): string {
    const chain = card.headingPath !== "" ? card.headingPath : card.heading !== "" ? card.heading : card.file;
    return `${card.text} —— ${chain}`;
  }

  /**
   * 消息摘录卡的出处行（change harness-message-excerpt design §7）：「对话 · 角色」。角色词复用
   * who 行同一份 D385/D386（同一语义一条串——换新词就是在同一面板里给同一角色起第二个名字）。
   */
  function messageQuoteSourceText(card: MessageQuoteCard): string {
    return t("D442", { role: t(card.role === "user" ? "D385" : "D386") });
  }

  /** 消息摘录卡的 hover title：完整摘录 + 来源消息绝对时间（本地化短格式；无 at 时只给摘录）。 */
  function messageQuoteHoverTitle(card: MessageQuoteCard): string {
    if (card.at === null) return card.text;
    return `${card.text} —— ${formatDate(new Date(card.at), "short")}`;
  }

  // ── 图片卡片（change harness-composer-image-paste design §3/§7/§8） ──────────
  /** 卡片数据判别：`sourceMime` 是 ImageCard 独有字段（QuoteCard / MessageQuoteCard 无）。 */
  function isImageCard(card: QuoteCard | MessageQuoteCard | ImageCard): card is ImageCard {
    return "sourceMime" in card;
  }

  /** 当前面板 DOM 里的缩略图名（缓存 active 判据）：只认 panel 子树，不认 `isConnected`——
   *  面板收起时子树仍持有 `<img>`（重新挂回不重读），按「未连接」淘汰会在重开时整面坏图。
   *  调用点都在 DOM 更新之后（先清 / 先重建，再 prune），因此子树即「当前仍在场」的准确面。 */
  function activeImageThumbNames(): ReadonlySet<string> {
    const names = new Set<string>();
    for (const thumb of panel.querySelectorAll<HTMLElement>("[data-thumb-name]")) {
      const name = thumb.dataset.thumbName;
      if (name !== undefined) names.add(name);
    }
    // 打开中的放大图不在面板子树里（遮罩挂在 shell 根上），流式重渲还可能把卡片暂时移出——
    // 打开期间按名钉住，关闭时由 onClose 解掉（change add-harness-image-click-view-dec08 §4）。
    for (const pinned of pinnedImageNames) names.add(pinned);
    return names;
  }

  /** 放大遮罩打开期间钉住的缩略图名（activeNames 的并集来源；只由打开 / 关闭两处写）。 */
  const pinnedImageNames = new Set<string>();

  /** 当前打开的遮罩是否**由本面板**打开（P2-1）：共享遮罩同时服务编辑器与 harness，内容换代
   *  只能关自己打开的那一份；编辑器里打开的 lightbox 在面板换代时必须原样留着。 */
  let imageViewOwned = false;

  /** 内容换代时关遮罩：只关本面板打开中的那一份（未打开 / 已关闭时是零调用）。 */
  function closeOwnedImageOnTurnover(): void {
    if (!imageViewOwned) return;
    deps.closeImage?.();
  }

  /** 按名重查当前面板里的缩略图入口：卡片在关闭前可能已被整面重渲替换（design §3）。 */
  function imageThumbByName(name: string): HTMLButtonElement | null {
    for (const thumb of panel.querySelectorAll<HTMLButtonElement>(".lumir-hp-qc-thumb[data-thumb-name]")) {
      if (thumb.dataset.thumbName === name) return thumb;
    }
    return null;
  }

  /** 放大关闭后的焦点归还：优先回**触发它的那个**缩略图（同一张图可能同时出现在 transcript 与
   *  composer 卡上，按名字重查会命中另一张）；卡已重建（旧元素脱离文档）时再按名字重查，
   *  仍找不到 / 面板摘除时回 composer（面板既有焦点回落点）。MUST NOT 对已脱离文档的节点调
   *  focus（那等于把焦点丢给 <body>），MUST NOT 回编辑器正文。 */
  function restoreAfterImageClose(name: string, trigger: HTMLButtonElement): void {
    if (trigger.isConnected) {
      trigger.focus();
      return;
    }
    const current = imageThumbByName(name);
    if (current !== null && current.isConnected) {
      current.focus();
      return;
    }
    if (composerView.contentDOM.isConnected) composerView.focus();
  }

  /** 缩略图入口被触发（单击 / Enter / Space 经原生 button 的 click）：只在已挂出可用图像源时
   *  打开遮罩。没有 `data-thumb-url`（加载中 / 读回失败 / 已 revoke）就没有调用——
   *  这是结构性保证，不靠开关。 */
  function openImageFromThumb(name: string, alt: string, thumb: HTMLButtonElement): void {
    if (deps.openImage === undefined) return;
    const src = thumb.dataset.thumbUrl;
    if (src === undefined) return;
    pinnedImageNames.add(name);
    imageViewOwned = true;
    deps.openImage(src, alt, () => restoreAfterImageClose(name, thumb), () => {
      pinnedImageNames.delete(name);
      imageViewOwned = false;
    });
  }

  /** 缩略图 blob URL 缓存（有界 LRU，2026-11-23 内部资源治理）：渲染每次整面重跑（逐键击），
   *  读回命令必须只发一次——成功缓存 URL、失败缓存 null（占位 + 每图仅一次的 toast）。
   *  与旧 `Map` 的差异：非活跃项超预算时淘汰并 revokeObjectURL（卡片移除 / 切会话 / 切
   *  vault 不再泄漏字节）；活跃项（当前 DOM 里的缩略图）永不淘汰，单张 50MB 的图正在显示时
   *  不会被误删。生产初值 64 MiB / 256 条；单测经 `imageThumbCacheLimits` 注小值驱动淘汰。 */
  const imageThumbCache = new ImageThumbCache({
    maxBytes: deps.imageThumbCacheLimits?.maxBytes ?? 64 * 1024 * 1024,
    maxEntries: deps.imageThumbCacheLimits?.maxEntries ?? 256,
    activeNames: activeImageThumbNames,
  });
  /** 缩略图读回的世代：`vaultChanged` 切到新 vault 时递增。读回命令只对**发出时那个 vault**
   *  有效——旧代结果（成功 / 失败）落地时整条作废，不得建 URL、写缓存、apply 或 toast；
   *  否则 clear 之后旧图会被重新塞回新 vault 的缓存，失败还会给新 vault 弹旧 vault 的错。 */
  let imageThumbEpoch = 0;
  /** 引用来源（图片名 → vault 相对路径，change add-image-quote-to-chat design §4.2）：人侧
   *  hover title 专用，面板生命周期内有效；不进卡片数据 / 序列化 / 投递 / 草稿。内容寻址名
   *  相同 = 同字节，同一名字被粘贴与引用各来一次时显示哪个来源都对人不构成误导。 */
  const imageSourceOf = new Map<string, string>();
  /** 能力闸拒绝过的图片名（design §6 的错误态）：渲染整面重跑会把 DOM class 丢掉，
   *  错误态因此按名记在模型侧，卡片重建（键入触发重渲）后依旧标出；发送成功才清除。 */
  const imageGateErrored = new Set<string>();
  /** 引用失败的张数（quote 卡片对象 → 未引用张数；M662）：与 `imageSourceOf` 同档的人侧
   *  呈现态——卡片数据模型不存它（design §4.2 的「图片块只有一种形态」不变），tray 重投影按
   *  同一份表重建留痕；草稿 / 会话留存不带它（恢复出的卡片没有「刚刚失败」这回事）。 */
  const quoteImageFailures = new WeakMap<QuoteCard, number>();

  /** 图片卡片的缩略图字节加载（harness_read_image → base64 → blob URL，异步）。`onImgLoad`
   *  在成功挂出的 `<img>` load 后回调（恢复路径补记宽高用，见 createImageCardEl）。
   *
   *  **读回落地的三道复核**（有界缓存的并发 / 生命周期面）：
   *  1. **读回世代**：切 vault 后旧代结果整条 no-op（`imageThumbEpoch`）；
   *  2. **同名并发读回**：tray 整面重渲 / 同图重复粘贴时，两张卡可能都在条目落地前各发一次
   *     读回；后到的结果若直接覆盖条目，`put` 会 revoke 先落地的 URL——而那张 URL 正被另一张
   *     卡的 `<img>` 使用。故已有 URL 就复用（不重建、不替换），已有 null 才让成功结果覆盖；
   *  3. **写入即淘汰**：`put` 内部 prune 后条目可能已不在（已摘下的旧缩略图 + 超预算），
   *     此时按无缓存处理，不让已 revoke 的 URL 挂上屏。 */
  function loadImageThumb(
    name: string,
    thumb: HTMLButtonElement,
    onImgLoad: (img: HTMLImageElement) => void,
  ): void {
    const cached = imageThumbCache.get(name);
    if (cached !== undefined) {
      applyImageThumb(name, cached, thumb, onImgLoad);
      return;
    }
    thumb.classList.add("is-loading");
    const epoch = imageThumbEpoch;
    harnessReadImage(name)
      .then((base64: string) => {
        // 世代检查排在一切副作用之前（createObjectURL / put / apply / toast）。从这里的检查到
        // 落盘没有 await，JS 单线程下 epoch 不可能在中间变化；若将来在中间引入 await，发现
        // 过期时若 URL 已创建，MUST 就地 revoke 后再返回。
        if (epoch !== imageThumbEpoch) return;
        const raced = imageThumbCache.get(name);
        if (typeof raced === "string") {
          applyImageThumb(name, raced, thumb, onImgLoad);
          return;
        }
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
        // 回读 MIME 走注册表派生（`attachmentMimeOfName`，与后端 `mime_of_name` 同一份落盘
        // 扩展名表）——M662 起不再在这里写 `endsWith(".jpg") ? jpeg : webp` 的第二份判定。
        imageThumbCache.put(name, bytes, attachmentMimeOfName(name));
        // put 内部 prune：刚写入的条目若不属于当前面板（已摘下的旧缩略图）且超预算，会当场
        // 淘汰——此时拿到的 undefined 按无缓存处理，不让已 revoke 的 URL 继续挂上屏。
        applyImageThumb(name, imageThumbCache.get(name) ?? null, thumb, onImgLoad);
      })
      .catch((e: unknown) => {
        if (epoch !== imageThumbEpoch) return;
        const raced = imageThumbCache.get(name);
        if (typeof raced === "string") {
          applyImageThumb(name, raced, thumb, onImgLoad);
          return;
        }
        imageThumbCache.putFailure(name);
        applyImageThumb(name, null, thumb, onImgLoad);
        // 缩略图读取是后端命令（harness_read_image）失败 → error 语气（change add-eink-error-markers-dec11）。
        deps.toast(t("D446", { reason: errorMessage(e) }), "error");
      });
  }

  /** 缩略图加载的落盘面：成功换 <img>，失败/无缓存给可见占位（零高度空白不接受，design §8）。 */
  function applyImageThumb(
    name: string,
    url: string | null,
    thumb: HTMLButtonElement,
    onImgLoad: (img: HTMLImageElement) => void,
  ): void {
    // 渲染整面重跑后元素可能已换——按缓存名校验：读回完成时 thumb 已重建则只写缓存。
    if (thumb.dataset.thumbName !== name) return;
    thumb.classList.remove("is-loading");
    // 只清掉上一次的缩略内容，**保留编号徽标**（徽标是卡片结构的一部分，不是缩略内容）。
    for (const child of [...thumb.children]) {
      if (!child.classList.contains("lumir-hp-qc-ord")) child.remove();
    }
    if (url !== null) {
      const img = document.createElement("img");
      img.className = "lumir-hp-qc-img";
      img.src = url;
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      img.addEventListener("load", () => onImgLoad(img));
      thumb.append(img);
      // 打开入口的**结构性存在判据**：只有成功挂出可用图像源的缩略图才带 data-thumb-url 且可聚焦
      //（加载中 / 失败不可聚焦、没有点击路径；change add-harness-image-click-view-dec08 §2.4）。
      thumb.dataset.thumbUrl = url;
      thumb.disabled = false;
      thumb.tabIndex = 0;
    } else {
      // 读回失败占位：CSS 画虚线框 + 「?」（零高度空白不接受，design §8）。
      thumb.classList.add("is-broken");
      delete thumb.dataset.thumbUrl;
      thumb.disabled = true;
      thumb.tabIndex = -1;
    }
  }

  function appendHiddenGlyph(element: HTMLElement, glyph: string): void {
    element.dataset.glyph = glyph;
    const visual = document.createElement("span");
    visual.hidden = true;
    visual.setAttribute("aria-hidden", "true");
    visual.textContent = glyph;
    element.replaceChildren(visual);
  }

  /** 编号徽标（change composer-image-mention design §8）：缩略图角上的裸编号 `1` / `2`；读屏名与
   *  缩略图按钮 / transcript 卡片的可访问名同一文案（D447 = `Image {n}`，change
   *  propose-image-card-label-dec11 起不再含文件名）。编号是块序列的派生读数，非卡片字段。 */
  function createImageOrdinalBadge(ordinal: number): HTMLElement {
    const badge = document.createElement("span");
    badge.className = "lumir-hp-qc-ord";
    appendHiddenGlyph(badge, String(ordinal));
    badge.setAttribute("aria-label", t("D447", { n: String(ordinal) }));
    return badge;
  }

  /**
   * 图片卡片的「插入引用」钮（`@` 形态；change composer-image-mention design §4）：点击在**当前
   * 当前文本选区插入普通 `Image N` 文本（N = 该卡在点击时的编号），不拆段，
   * 插入后光标落文本之后。事件处置与 × 钮同款，不夺 CM 选区。
   */
  function createImageMentionButton(el: HTMLElement): HTMLButtonElement {
    const at = document.createElement("button");
    at.type = "button";
    at.className = "lumir-hp-qc-at";
    at.tabIndex = -1;
    at.setAttribute("aria-label", t("D457"));
    appendHiddenGlyph(at, "@");
    // 让卡片级 mousedown preventDefault 生效（不 stopPropagation）——点 `@` 不夺走 composer 的
    // 选区/焦点，CM state 因此保留用户点 `@` 之前的文本选区。
    at.addEventListener("mousedown", (event) => event.preventDefault());
    at.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = Number(el.dataset.attachmentId);
      if (!Number.isInteger(id) || id < 0) return;
      const ordinal = composerImageOrdinals(composerView.state).get(id);
      if (ordinal === undefined) return;
      insertComposerText(composerView, imageMentionText(ordinal), "input.image-mention");
      composerView.focus();
    });
    return at;
  }

  /** 图片卡文字行 + composer 单卡组名的唯一重算点（change propose-image-card-label-dec11）：
   *  文字行（transcript 是 textContent、composer 是 data-glyph + 隐藏 span）与 composer 单卡组名
   *  都从「当前编号 + 当前已知宽高」派生，单一来源——update 与读回回调共用这一份，绝不各自另写。 */
  function refreshImageCardMeta(
    el: HTMLElement,
    source: HTMLElement,
    ordinal: number | null,
    dims: { width: number; height: number } | null,
    mode: "composer" | "transcript",
  ): void {
    const meta = imageCardMetaText(ordinal, dims?.width, dims?.height);
    source.textContent = meta;
    if (mode === "composer") {
      appendHiddenGlyph(source, meta);
      el.setAttribute("aria-label", meta);
    }
  }

  /** composer 图片卡当前编号的读数（change propose-image-card-label-dec11）：编号是块序列的派生
   *  读数，删除前面的卡会即时重编。读回回调不能再用创建时的闭包编号——延迟读回期间删一张，闭包
   *  编号已过期（徽标已重编、文字行仍写旧编号，spec MUST NOT 的状态）。 */
  function composerImageOrdinalOf(el: HTMLElement): number | null {
    const id = Number(el.dataset.attachmentId);
    if (!Number.isInteger(id) || id < 0) return null;
    return composerImageOrdinals(composerView.state).get(id) ?? null;
  }

  /**
   * 图片卡片 DOM（composer / transcript 两态；design §8：复用 .lumir-hp-qcard 整族样式——
   * 边框 / 圆角 / 底色同族，**不画引号竖条**（缩略图本身是左锚，这条差异是显式视觉决定））。
   * 缩略图经读回命令按需取字节（数据模型与快照里不落 base64）；能力闸拒绝时卡片标
   * is-error（既有 error 语义色，design §6）。`ordinal` 是块序列的派生编号（`imageOrdinals`），
   * 渲染编号徽标；composer 态另挂「插入引用」钮（`@`）。
   */
  function createImageCardEl(
    card: ImageCard,
    mode: "composer" | "transcript",
    ordinal: number | null,
  ): HTMLElement {
    const el = document.createElement("div");
    el.className = "lumir-hp-qcard lumir-hp-imgcard";
    if (mode === "composer" && imageGateErrored.has(card.name)) el.classList.add("is-error");
    cardData.set(el, card);
    // 已知宽高记在卡片元素 dataset 上（change propose-image-card-label-dec11）：恢复的卡没有
    // width/height，读回后补记；update 与读回回调都从这份读数重算文字行（单一来源）。
    if (card.width !== undefined && card.height !== undefined) {
      el.dataset.imageWidth = String(card.width);
      el.dataset.imageHeight = String(card.height);
    }
    const main = document.createElement("div");
    main.className = "lumir-hp-qc-main";
    // 缩略图容器是**原生 button**（change add-harness-image-click-view-dec08 §2.3）：单击 / Enter /
    // Space 打开既有遮罩（单击，不是整卡；不是双击——双击是编辑器内图片的既有手势）。加载中 /
    // 读回失败时 disabled：不可聚焦、不可点，入口只随「成功挂出可用图像源」出现（§2.4）。
    const thumb = document.createElement("button");
    thumb.type = "button";
    thumb.className = "lumir-hp-qc-thumb";
    thumb.dataset.thumbName = card.name;
    thumb.disabled = true;
    // 显式 tabindex：macOS WebKit 在系统「键盘导航」关闭时未必把未显式声明 tabindex 的 button
    // 放进 Tab 序（P3-1）；加载中 / 失败 disabled 仍跳过，成功挂出图像源时置 0。
    thumb.tabIndex = -1;
    // 来源标注（change add-image-quote-to-chat design §4.2）：只有引用进来的图才有来源；
    // 文案取 deck 的裸路径模板 D91（deck 没有「来自 …」模板，而裸路径已满足 spec 的
    // 「悬停提示含来源的 vault 相对路径」）。该文本不进序列化 / 投递 / 草稿。
    const sourcePath = imageSourceOf.get(card.name);
    if (sourcePath !== undefined) thumb.title = t("D91", { path: sourcePath });
    // 读屏名与卡内既有可访问名同源（D447 = `Image {n}`；transcript 卡与 composer 卡同一份文案，
    // MUST NOT 起第二套编号文案）。ordinal 的 null 分支是防御面（回落不带编号的字面 `Image`，
    // 不再回落文件名）。
    thumb.setAttribute(
      "aria-label",
      ordinal === null ? "Image" : t("D447", { n: String(ordinal) }),
    );
    // 不抢 composer 选区 / CM 焦点（与卡级 mousedown 同一条事件处置；design §2.3）；原生 button
    // 的 Enter / Space 仍走同一条 click 路径。
    let thumbPress: ElementPress | null = null;
    thumb.addEventListener("mousedown", (event) => {
      thumbPress = elementPressOf(event);
      event.preventDefault();
    });
    const openThumb = (): void => openImageFromThumb(card.name, thumb.getAttribute("aria-label") ?? "Image", thumb);
    thumb.addEventListener("click", (event) => {
      event.stopPropagation();
      const start = thumbPress;
      thumbPress = null;
      // 共用判据（src/pointer-gesture.ts）：元素内拖拽、⌃ / ⇧ / ⌥-点击不放大，⌘-点击与普通点击同结果。
      if (elementClickOutcome(start, elementReleaseOf(event)) === "ignore") return;
      openThumb();
    });
    // Enter 显式接管（不依赖原生 button 的 Enter 是否合成 click、合成的 click 带不带修饰位——两个引擎不同）：
    // Enter 与 ⌘⏎ 放大，⌥⏎ / ⌃⏎ / ⇧⏎ 不放大；Space 保持原生（keyup 合成 click，修饰键由 click 判据挡）。
    thumb.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const outcome = elementKeyOutcome(event);
      if (outcome === "plain" || outcome === "cmd") openThumb();
    });
    if (ordinal !== null) thumb.append(createImageOrdinalBadge(ordinal));
    const source = document.createElement("div");
    source.className = "lumir-hp-qc-src";
    refreshImageCardMeta(el, source, ordinal, imageCardDimsFromEl(el), mode);
    main.append(thumb, source);
    el.append(main);
    if (mode === "composer") {
      el.setAttribute("role", "group");
    }
    // 恢复路径补记宽高（M449）：建模时无尺寸的卡片（快照从 wire 引用恢复，ImageCard
    // width/height 可选）在缩略图 <img> load 后读自然尺寸补进元信息行，并记在元素 dataset 上。
    // 只改这一行 DOM、不写回卡片模型：重渲时该 <img> 会重新 load 再补一次（缩略图 URL 缓存不含
    // 尺寸），故不丢。加载失败 / 未就绪（natural 非正）→ 保持只显 `Image N`，不出 0/NaN。
    // composer 态编号可能已重编：读回回调改用当前编号（composerImageOrdinalOf），不用创建时的
    // 闭包编号——延迟读回期间删一张，闭包编号已过期（change propose-image-card-label-dec11）。
    loadImageThumb(card.name, thumb, (img) => {
      if (imageCardDimsFromEl(el) !== null) return;
      const dims = imageDimensionsFromNatural(img.naturalWidth, img.naturalHeight);
      if (dims === null) return;
      el.dataset.imageWidth = String(dims.width);
      el.dataset.imageHeight = String(dims.height);
      const currentOrdinal = mode === "composer" ? composerImageOrdinalOf(el) : ordinal;
      if (currentOrdinal === null) return;
      refreshImageCardMeta(el, source, currentOrdinal, dims, mode);
    });
    if (mode === "composer") {
      // 动作区（右上角）：`@`（插入引用）在左、既有 `×`（移除）在右；两钮恒显（裁决点 5 的 A，
      // 与既有 `×` 同口径；design §8）。
      const actions = document.createElement("div");
      actions.className = "lumir-hp-qc-actions";
      if (ordinal !== null) actions.append(createImageMentionButton(el));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "lumir-hp-qc-x";
      remove.tabIndex = -1;
      // × 钮读屏名（change propose-image-card-label-dec11）：图片专用文案 D1169（「移除图片」/
      // "Remove image"），不再复用引用卡的 D371「移除摘录」。
      remove.setAttribute("aria-label", t("D1169"));
      appendHiddenGlyph(remove, "×");
      actions.append(remove);
      el.append(actions);
      // 图片卡无跳回：点击（两钮除外）无操作。mousedown 拦下是不让区外卡片抢走 CM 选区/焦点（面板内元素，无标题栏拖拽问题——REVIEW.md 「标题栏 preventDefault」条只约束标题栏）。
      el.addEventListener("mousedown", (event) => event.preventDefault());
      remove.addEventListener("mousedown", (event) => event.stopPropagation());
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        const id = Number(el.dataset.attachmentId);
        if (!Number.isInteger(id) || id < 0) return;
        removeAttachmentAt(id);
        composerView.focus();
      });
    } else {
      // transcript：同构呈现，无跳回；缩略图按钮是唯一入口。整卡从 `role=img` 改为 `group`
      //（图是叶子角色，内部不能有可聚焦按钮）——可访问名（含编号的 D447）改由缩略图按钮承担，
      // 卡级不再另挂 aria-label，避免「卡名 + 按钮名」双读（design §7）。
      el.setAttribute("role", "group");
    }
    return el;
  }

  /**
   * 卡片 DOM（composer / transcript 两态，三类卡片同构；design §7：几何零改动、复用
   * .lumir-hp-qcard 整族样式）。差异在出处行文案、hover title 与整卡的角色（msgquote 卡
   * 整块可点跳回来源消息；图片卡无跳回、只呈现缩略图）。
   *
   * quote 卡片的出处行另带两条**派生读数**（M662，人侧专用，不进卡片数据 / 序列化 / 投递）：
   *   - 「含 N 张图片」：摘录原文里的图片引用数（`countExcerptImageRefs`，与选区枚举同判据）；
   *   - 「N 张图片未能引用」：本次引用事务里失败的那几张（`quoteImageFailures`，按卡片对象记）。
   */
  function createCardEl(
    card: QuoteCard | MessageQuoteCard | ImageCard,
    mode: "composer" | "transcript",
    ordinal: number | null,
  ): HTMLElement {
    if (isImageCard(card)) return createImageCardEl(card, mode, ordinal);
    const msgCard = isMessageQuoteCard(card);
    const quoteCard: QuoteCard | null = msgCard ? null : card;
    const sourceText = msgCard ? messageQuoteSourceText(card) : cardSourceText(card);
    const jump = (): void => (msgCard ? jumpToMessageQuote(card) : quoteJumpHandler?.(card));
    // 点击激活走共用判据（src/pointer-gesture.ts）：卡内拖拽（含在摘录文字上拖选）、⌃ / ⇧ / ⌥-点击不跳回，
    // ⌘-点击与普通点击同结果。按下记录只存坐标，composer 与 transcript 两态各自在 mousedown 上写。
    let cardPress: ElementPress | null = null;
    const guardedJump = (event: MouseEvent): void => {
      const start = cardPress;
      cardPress = null;
      if (elementClickOutcome(start, elementReleaseOf(event)) === "ignore") return;
      jump();
    };
    const el = document.createElement("div");
    el.className = msgCard ? "lumir-hp-qcard lumir-hp-msgquote" : "lumir-hp-qcard";
    cardData.set(el, card);
    const bar = document.createElement("span");
    bar.className = "lumir-hp-qc-bar";
    const main = document.createElement("div");
    main.className = "lumir-hp-qc-main";
    const excerpt = document.createElement("div");
    excerpt.className = "lumir-hp-qc-ex";
    if (mode === "composer") excerpt.dataset.excerpt = card.text;
    else excerpt.textContent = card.text;
    const source = document.createElement("div");
    source.className = "lumir-hp-qc-src";
    // 派生读数接在出处行之后（同一行、同一档小字——不新增行，卡片几何零改动）。
    const readouts: string[] = [];
    if (quoteCard !== null) {
      const images = countExcerptImageRefs(quoteCard.text, quoteCard.file);
      if (images > 0) readouts.push(tPlural("D587", images, { n: String(images) }));
      // 「未能引用」是**输入期**的呈现态（只活在 composer）：发送后消息里本来就只有进来
      // 的那几张图，再把失败数写进 transcript 会与恢复路径（侧表不带过来）不一致。
      const failed = mode === "composer" ? (quoteImageFailures.get(quoteCard) ?? 0) : 0;
      if (failed > 0) readouts.push(tPlural("D586", failed, { n: String(failed) }));
    }
    source.textContent = readouts.length === 0 ? sourceText : `${sourceText} · ${readouts.join(" · ")}`;
    main.append(excerpt, source);
    el.append(bar, main);
    if (mode === "composer") {
      const accessibleSource = source.textContent ?? sourceText;
      excerpt.setAttribute("role", "presentation");
      appendHiddenGlyph(source, accessibleSource);
      el.setAttribute("role", "presentation");
    }
    const hoverTitle = msgCard ? messageQuoteHoverTitle(card) : cardHoverTitle(card);
    if (mode === "transcript") el.title = hoverTitle;
    if (mode === "composer") {
      el.addEventListener("mouseenter", () => { el.title = hoverTitle; });
      el.addEventListener("mouseleave", () => { el.removeAttribute("title"); });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "lumir-hp-qc-x";
      remove.tabIndex = -1;
      remove.setAttribute("aria-label", t("D371"));
      appendHiddenGlyph(remove, "×");
      el.append(remove);
      // 卡片点击（× 除外）= 跳回来源（quote 走 QC3 注册的编辑器处理器、msgquote 走 transcript
      // 定位）；mousedown 拦下是为不让区外卡片抢走 CM 选区/焦点（面板内元素，
      // 无标题栏拖拽问题——REVIEW.md 「标题栏 preventDefault」条只约束标题栏容器）。
      el.addEventListener("mousedown", (event) => {
        cardPress = elementPressOf(event);
        event.preventDefault();
      });
      remove.addEventListener("mousedown", (event) => event.stopPropagation());
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        const id = Number(el.dataset.attachmentId);
        if (!Number.isInteger(id) || id < 0) return;
        removeAttachmentAt(id);
        composerView.focus();
      });
      el.addEventListener("click", guardedJump);
    } else {
      // transcript：同构呈现，无 ×；整块是跳回入口（键盘可达）。可访问名取可见的整行
      // （出处 + 派生读数）：读数也是人侧要听到的信息，不因 aria-label 覆盖而丢。
      el.setAttribute("role", "button");
      el.tabIndex = 0;
      el.setAttribute("aria-label", `${t(msgCard ? "D444" : "D374")}: ${source.textContent ?? sourceText}`);
      el.addEventListener("mousedown", (event) => {
        cardPress = elementPressOf(event);
      });
      el.addEventListener("click", guardedJump);
      el.addEventListener("keydown", (event: KeyboardEvent) => {
        // 无修饰 Enter / Space 与 ⌘⏎ 跳回；⌥⏎ / ⌃⏎ / ⇧⏎ 不跳回（共用键盘判据）。Enter 一律 preventDefault，
        // 让窗口级键位分发器让路（它的 link.actions 只认编辑器光标）。
        if (event.key === "Enter" || event.key === " ") event.preventDefault();
        const outcome = elementKeyOutcome(event, { space: true });
        if (outcome === "plain" || outcome === "cmd") jump();
      });
    }
    return el;
  }

  function syncComposerAriaValue(): void {
    composerView.contentDOM.setAttribute("aria-valuetext", composerView.state.doc.toString());
  }

  function updateEmptyClass(): void {
    composer.classList.toggle("is-empty", composerIsEmpty(composerView.state));
  }

  // ── composer 高度（change harness-composer-and-tips-dec17）──
  // 常规态：自适应增长，上限 = 面板高度的 40%；展开态：高度 = 面板高度的 80%；两档都在盒内纵滚。
  // 上限以 CSS 变量 --lumir-hp-composer-cap 施加（样式在 harness-panel.css），仅在面板高度变化时
  // 经 ResizeObserver 重算——不进编辑器 keypress-to-paint 路径，无轮询 / scroll 监听。
  let composerExpanded = false;
  let expandedBeforeSend = false;
  let appliedComposerCap = -1;
  function applyComposerCap(): void {
    const height = panel.clientHeight;
    if (height <= 0) return;
    const cap = Math.max(48, Math.floor(height * (composerExpanded ? 0.8 : 0.4)));
    if (cap === appliedComposerCap) return;
    appliedComposerCap = cap;
    panel.style.setProperty("--lumir-hp-composer-cap", `${cap}px`);
  }
  function syncExpandButton(): void {
    const label = t(composerExpanded ? "D1351" : "D1350");
    expandButton.setAttribute("aria-expanded", String(composerExpanded));
    expandButton.setAttribute("aria-label", label);
    expandButton.title = label;
    expandGlyphPath.setAttribute(
      "d",
      composerExpanded
        ? "M11 6.5H8v-3M8 6.5l3.5-3.5M3 7.5h3v3M6 7.5 2.5 11"
        : "M8.5 2.5h3v3M11.5 2.5 7.5 6.5M5.5 11.5h-3v-3M2.5 11.5l4-4",
    );
  }
  function setComposerExpanded(next: boolean): void {
    composerExpanded = next;
    composerBox.classList.toggle("is-expanded", next);
    appliedComposerCap = -1;
    applyComposerCap();
    syncExpandButton();
  }
  // 上下文标签的窄宽度降级（change harness-composer-and-tips-dec17，Alex 2026-12-17 裁决）：底栏放不下完整
  // 「文件 · 行范围」时降为只显示文件名（不含目录 / 行范围；title 与读屏名仍是完整路径与行范围的功能说明）；受保护（D1235）与
  // 「无文件」（D333）两态任何宽度都可见（单行省略，不隐藏、不降级）；连文件名的最小可读宽度都放不下时，
  // 标签保持 CSS 的最小宽度并省略，控制行溢出由其他件让位 / 既有窄板行为承担。
  // 只在底栏 / 其子项尺寸变化与标签文案刷新时重算（ResizeObserver 与 applyChip，均为布局 / 刷新事件），
  // 不进编辑器 keypress 路径。
  function syncChipFit(): void {
    if (lastChip === null || lastChip === "none" || chipDeniedPath === lastChip.path) {
      if (chipCompact) {
        chipCompact = false;
        renderChipText();
      }
      return;
    }
    // 先按完整文本量自然宽度（scrollWidth 不受 flex 收缩影响），再与「去掉标签后底栏剩余宽度」比。
    if (chipCompact) {
      chipCompact = false;
      renderChipText();
    }
    const style = getComputedStyle(ctl);
    const gap = parseFloat(style.columnGap) || 0;
    const inner = ctl.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    let used = 0;
    let count = 0;
    for (const child of Array.from(ctl.children) as HTMLElement[]) {
      if (child === chip || child.hidden || child === ctlSpacer) continue;
      used += child.offsetWidth;
      count += 1;
    }
    // 子项 = 其余 count 个 + 弹性间隔 + 标签，共 count + 1 个 gap（间隔收缩到 0 时 gap 仍在）。
    const free = inner - used - gap * (count + 1);
    const chipStyle = getComputedStyle(chip);
    const natural =
      chip.scrollWidth + (parseFloat(chipStyle.borderLeftWidth) || 0) + (parseFloat(chipStyle.borderRightWidth) || 0);
    if (natural > free) {
      chipCompact = true;
      renderChipText();
    }
  }
  const chipFitObserver = new ResizeObserver(() => syncChipFit());
  chipFitObserver.observe(ctl);
  for (const child of Array.from(ctl.children)) if (child !== chip) chipFitObserver.observe(child);

  expandButton.addEventListener("mousedown", (event) => event.preventDefault());
  expandButton.addEventListener("click", () => setComposerExpanded(!composerExpanded));
  new ResizeObserver(() => applyComposerCap()).observe(panel);
  syncExpandButton();

  function resetComposer(content: Parameters<typeof createComposerState>[0] = { text: "", caret: 0, cards: [], skills: [] }): void {
    programmaticComposerReset += 1;
    try {
      closeSkillMenu();
      closePathMenu();
      skillTokenFrom = null;
      composerView.setState(createComposerState(content, composerViewExtensions));
      syncComposerAriaValue();
      updateEmptyClass();
      imageThumbCache.prune();
    } finally {
      programmaticComposerReset -= 1;
    }
  }

  function syncAttachmentProjection(previous: readonly PlacedAttachment[]): void {
    if (previous === composerView.state.field(composerAttachmentsField)) return;
    refreshChip();
    updateEmptyClass();
    markDraft();
  }

  function insertAttachmentsNow(cards: readonly ComposerAttachment[]): boolean {
    if (cards.length === 0) return true;
    const previous = composerView.state.field(composerAttachmentsField);
    composerView.dispatch(appendComposerAttachments(composerView.state, cards));
    syncAttachmentProjection(previous);
    return true;
  }

  const composerIme = createComposerImeCoordinator<readonly ComposerAttachment[]>({
    insert: insertAttachmentsNow,
    send: () => performSend(),
  });

  function composerIsComposing(): boolean {
    return composerView.composing || composerView.compositionStarted || imeGateState.composing;
  }

  function appendAttachments(cards: readonly ComposerAttachment[]): void {
    if (cards.length === 0) return;
    composerIme.insert(cards, viewGeneration, composerIsComposing());
  }

  function removeAttachmentAt(id: number): void {
    const previous = composerView.state.field(composerAttachmentsField);
    composerView.dispatch(removeComposerAttachment(id));
    syncAttachmentProjection(previous);
  }

  function dispatchComposerCommand(command: CommandId): void {
    const previous = composerView.state.field(composerAttachmentsField);
    runCmComposerCommand(composerView, command);
    syncAttachmentProjection(previous);
  }

  function focusComposerAfterInsert(): void {
    if (mountEl === null) return;
    composerView.focus();
    if (composerView.hasFocus) return;
    requestAnimationFrame(() => {
      if (!composerView.hasFocus && mountEl !== null) composerView.focus();
    });
  }

  function insertMessageQuoteCard(card: MessageQuoteCard): void {
    const valid = createMessageQuoteCard(card);
    if (mountEl === null) deps.togglePane();
    applyQuoteFailureNotice(null);
    appendAttachments([{ kind: "msgquote", card: valid }]);
    focusComposerAfterInsert();
  }

  async function pasteClipboardImage(blob: Blob): Promise<void> {
    // 视图世代在**发出时**定格：读完字节再落盘是两次等待（blob 读取 + 写命令），回包到达时
    // 视图可能已经换代（切 vault / 新会话 / cron 切屏 / 恢复会话）。旧代结果整条作废——
    // MUST NOT 插卡、MUST NOT 弹失败 toast；已落进原 vault 的附件保留（不删除、不补偿写）。
    const generation = viewGeneration;
    try {
      const dataBase64 = await blobToBase64(blob);
      const written = await harnessWriteImage(dataBase64, blob.type);
      if (!isViewCurrent(generation)) return;
      const card: ImageCard = {
        name: written.name,
        sourceMime: blob.type,
        width: written.width,
        height: written.height,
      };
      if (mountEl === null) deps.togglePane();
      appendAttachments([{ kind: "image", card }]);
      focusComposerAfterInsert();
    } catch (e) {
      if (!isViewCurrent(generation)) return;
      deps.toast(errorText(e), "error");
    }
  }

  /**
   * transcript 消息折成纯逻辑层的锚序列（role / at + DOM 元素与全部 body）。消息身份只由
   * role + at 判定（message-quote-gesture 的 resolveMessageAnchor）；body 收集**全部**
   * `.lumir-hp-body`——流式消息按工具边界分段，后续段落不在第一个 body 里。
   */
  interface TranscriptMessageAnchor extends MessageAnchor {
    element: HTMLElement;
    bodies: HTMLElement[];
  }

  function collectTranscriptMessages(): TranscriptMessageAnchor[] {
    const out: TranscriptMessageAnchor[] = [];
    for (const element of transcript.querySelectorAll<HTMLElement>(".lumir-hp-msg")) {
      const who = element.querySelector<HTMLElement>(".lumir-hp-who");
      const role = who?.dataset.role ?? "";
      // 时间读数已移到底部操作行且流式期间不渲染；at 取消息根上的时刻戳（stampMessageMoment 唯一写点）。
      const raw = element.dataset.msgTs;
      const at = raw === undefined ? null : Number(raw);
      out.push({
        role,
        at: at !== null && Number.isFinite(at) ? at : null,
        element,
        bodies: Array.from(element.querySelectorAll<HTMLElement>(".lumir-hp-body")),
      });
    }
    return out;
  }

  /** 跳回高亮：整条消息瞬态着色（新动画类，pending-tint 语义），~1.4s 无条件退场（零常驻装饰）。 */
  const flashTimers = new WeakMap<HTMLElement, number>();
  function flashMessage(el: HTMLElement): void {
    const prev = flashTimers.get(el);
    if (prev !== undefined) window.clearTimeout(prev);
    el.classList.remove("is-jump-flash");
    void el.offsetWidth; // 强制重排以重启动画（重复点同一消息时动画重新播放）
    el.classList.add("is-jump-flash");
    flashTimers.set(
      el,
      window.setTimeout(() => {
        el.classList.remove("is-jump-flash");
        flashTimers.delete(el);
      }, MESSAGE_QUOTE_FLASH_MS),
    );
  }

  /**
   * 只写 transcript 自身的 scrollTop（design §5）：MUST NOT 用 scrollIntoView——它会连带滚动
   * 祖先容器；跳回的可见范围只由 transcript 的滚动窗口定义。
   */
  function scrollTranscriptTo(top: number): void {
    transcript.scrollTop = top;
  }

  /** 片段 Range → transcript 可视带内的目标滚动位置；Range 无高度（不可测）返回 false。 */
  function scrollTranscriptToRange(range: Range): boolean {
    const rect = range.getBoundingClientRect();
    if (rect.height <= 0) return false;
    const band = transcript.getBoundingClientRect();
    scrollTranscriptTo(
      fragmentScrollTop({
        quoteTop: rect.top,
        quoteBottom: rect.bottom,
        viewportTop: band.top,
        viewportHeight: transcript.clientHeight,
        scrollTop: transcript.scrollTop,
        scrollHeight: transcript.scrollHeight,
      }),
    );
    return true;
  }

  /** 消息元素 → transcript 可视带内的目标滚动位置（片段降级路径共用）。 */
  function scrollTranscriptToMessage(element: HTMLElement): void {
    const rect = element.getBoundingClientRect();
    if (rect.height <= 0) return;
    const band = transcript.getBoundingClientRect();
    scrollTranscriptTo(
      messageScrollTop({
        messageTop: rect.top,
        messageBottom: rect.bottom,
        viewportTop: band.top,
        viewportHeight: transcript.clientHeight,
        scrollTop: transcript.scrollTop,
        scrollHeight: transcript.scrollHeight,
      }),
    );
  }

  /**
   * 消息摘录卡跳回（change fix-message-quote-fragment-dec02 design §5）：
   *   ① role + at 唯一定位来源消息；at null → D1106 只提示（不退回全文搜索）；0 条 / 多条 →
   *      D443 只提示，不滚动、不高亮。
   *   ② 来源消息全部 body 的渲染文本投影里片段唯一 → 按 Range 几何只滚 transcript + 整消息高亮。
   *   ③ 片段缺失 / 多命中 / Range 几何不可测 → 滚到消息 + D1107；不猜第一个命中。
   * Range 在本同步执行内创建、测量、丢弃，MUST NOT 跨帧持有。
   */
  function jumpToMessageQuote(card: MessageQuoteCard): void {
    const messages = collectTranscriptMessages();
    const resolved = resolveMessageAnchor(messages, card);
    if (resolved.kind === "lost") {
      deps.toast(t(resolved.reason === "at-missing" ? "D1106" : "D443"));
      return;
    }
    const message = messages[resolved.index];
    const projection = projectRenderedText(message.bodies);
    const located = locateRenderedFragment(projection, card.text);
    if (located.kind === "unique") {
      const range = rangeForFragment(projection, located.from, located.to);
      if (range !== null && scrollTranscriptToRange(range)) {
        flashMessage(message.element);
        return;
      }
    }
    scrollTranscriptToMessage(message.element);
    flashMessage(message.element);
    deps.toast(t("D1107"));
  }

  // ── 长驻文案施加（onRelabel 的重跑路径：全部从已存状态重取，不重放旧字符串）──
  function applyEmptyTips(): void {
    emptyHint.replaceChildren(createWorkspaceTips("lumir-hp-empty", "harness"));
  }

  function applyLabels(): void {
    // toggle 钮面是图标（D326 已退场）——可读身份只剩读屏名（D327）与面板容器读屏名，
    // 二者共用一句。悬停提示（`title`）**不在这里写**：它随三态追加状态词，唯一写点是
    // `applyActivityBadge`（本函数末尾会调它一次，所以换语言后提示一并重取）。
    toggleButton.setAttribute("aria-label", t("D327"));
    panel.setAttribute("aria-label", t("D327"));
    seg.setAttribute("aria-label", t("D375"));
    // 加号钮的可见文字已退场（M406）：可读身份只剩悬停提示 / 读屏名（与 toggle 钮同口径）。
    segNew.title = t("D330");
    segNew.setAttribute("aria-label", t("D330"));
    applySessionName();
    composer.dataset.placeholder = t("D328");
    composer.setAttribute("aria-label", t("D328"));
    syncExpandButton();
    composerView.contentDOM.setAttribute("aria-label", t("D328"));
    // 两个 composer 候选 listbox 的读屏名：构造一次、开合复用同一元素，因此必须在这里重取
    // （真机 2027-01-01：构造期取到 en 列，套件把界面钉成 zh 后 @ 候选仍读 "Select a path to mention"）。
    skillMenuEl.setAttribute("aria-label", t("D978"));
    pathMenuList.setAttribute("aria-label", t("D1580"));
    // composer 里的附件卡是草稿里交互中的 UI（不是记录）：CM 部件在语言切换时不重建，
    // 按钮读屏名 / 编号读屏名 / 组名在这里就地重取（REVIEW.md「构造期写一次」条）。
    relabelComposerCards();
    // 任务区的读屏名与两个段标题：在场与否都在这里写（隐藏态 `renderTaskArea` 提前返回）。
    taskArea.setAttribute("aria-label", t("D1325"));
    planLabel.textContent = t("D1322");
    runsLabel.textContent = t("D1323");
    // 对话流里在跑子任务的指针行是在跑状态（不是已发生事实）：说明句随语言重取。
    relabelTaskPointers();
    applyEmptyTips();
    applyChip();
    applySelChip();
    rebuildSelPopIfOpen();
    applyPermChip();
    rebuildPermPopIfOpen();
    applyUsage();
    // 留存健康状态行是长驻文案：语言切换后按当前两维读数重取（隐藏态不复活旧 vault 的读数）。
    renderPersistenceLine();
    // 发送钮 / 阶段指示按当前相位重取文案（running 时钮面是「停止」、进度条阶段行重渲）。
    // 相位取**当前 vault 的记录**（按 vault 键控之后唯一的一份投影）。
    renderedPhase = currentActivity().phase;
    applySendPhase(renderedPhase, true);
    // 活动状态文案（处理中 / 有新的回复 / 有失败结果）随语言重绘：可访问名与状态文本
    // 同源（change add-harness-activity-presence 任务 3.6）。
    applyActivityBadge();
    // 重试动作是交互中的 UI（不是历史记录）：可见文字 / 悬停提示 / 读屏名随语言同步重取
    // （change add-harness-turn-retry-nov23 F6）。
    relabelRetryActions();
    // 消息复制钮是交互中的 UI（与重试 / 撤回钮同口径）：读屏名随语言重取。钮面是图标，只写
    // aria-label；「已复制」短时反馈是在飞的反馈（与 toast 同口径），不追改。
    for (const btn of transcript.querySelectorAll<HTMLElement>(".lumir-hp-copy")) {
      btn.setAttribute("aria-label", t("D379"));
    }
    // 任务控制区：段标题 / 计数 / 行内状态词由上面的 `applyActivityBadge → renderTaskArea` 重渲。
    // 后台标记与子任务批准卡是 `renderTaskArea` 不重写的部分，在这里重取；批准卡不重建
    // （原因框里的输入不丢），只改文案。
    for (const els of runRowEls.values()) {
      els.flag.textContent = t("D489");
      for (const card of els.cards.values()) relabelTaskApprovalCard(card);
    }
    // 待决批准项是交互中的 UI（不是历史记录）：随语言重渲按钮与标题，输入框内容保留。
    for (const pending of pendingApprovals.values()) relabelApproval(pending);
    // 撤回钮 / 确认条同属交互中的 UI：读屏名、悬停提示与按钮文字随语言重取。按钮是图标
    // （无可见文字），只重取可访问名与提示——MUST NOT 写 textContent（会清掉 svg）。
    if (withdrawButtonEl !== null) {
      withdrawButtonEl.setAttribute("aria-label", t("D1052"));
      withdrawButtonEl.title = withdrawButtonEl.disabled ? t("D1053") : t("D1089");
    }
    if (withdrawConfirmEl !== null) relabelWithdrawConfirm(withdrawConfirmEl);
    // 待注入气泡同属交互中的 UI（change add-harness-steer-message-dec06）：meta 行文案与撤回钮
    // 读屏名随语言重取；已消费的普通用户气泡不再重取（与 transcript 历史同口径）。
    for (const el of new Set([...pendingSteerByRequest.values(), ...pendingSteerById.values()])) {
      relabelPendingSteer(el);
    }
    // 已决策的终态记录同口径：结果词 / 原因句 / 详情摘要重取文案（正文性质的时间戳由
    // refreshWhoLines 按当前语言与时刻重算）。
    for (const rec of decidedApprovals.values()) relabelDecided(rec);
    // who 角色行 / 操作行 when / 工具折叠摘要都是 meta chrome（非消息正文）：随语言重绘——消息正文
    // 不改写（用户与模型说的话不随语言翻）。
    refreshWhoLines();
    // 已上屏的状态标注同属界面词（Alex 2027-01-02 裁决「标注跟着语言换」）：随语言重取。
    relabelTranscriptMarks();
    relabelErrorLines();
    relabelToolSummaries();
    relabelThinkingViews();
    relabelWebAuditUnits();
    renderSandboxNote();
    // M644：浮钮的可访问名随语言重取（无新内容 / 有新内容两串）；态 / 未读取控制器现值——
    // 与 render 走同一个施加函数，不构成第二份状态。
    applyJumpBottomState({ phase: follow.phase(), unread: follow.unread() });
  }

  // ── harness pane 内容字号（M378 起可缩放；M627 起由「一套字号」驱动）──────────
  // 运行期只写面板根上的 --lumir-hp-scale（**单一写入路径**）——面板摘出 / 重挂不丢（元素
  // 长驻），不落盘、不回写 config.json（与内容 pane 的持久化口径逐条对齐，不新造口径）。
  // 比值由装配层给（编辑器当前字号 ÷ 配置基线），面板不读 DOM、不自持档位——焦点在哪个
  // pane 都不影响结果（M627 裁决：两个 pane 一起吃同一套字号）。
  function writeTextScale(ratio: number): void {
    hpScale = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    panel.style.setProperty("--lumir-hp-scale", String(hpScale));
  }

  // ── 会话名（标题栏 harness 段的会话身份；design §3 口径 + change add-session-auto-naming
  //    D11 的显示优先级）──────────────────────────────────────────────────────────────
  // 截断口径的单一真源在模块级（truncateSessionName / SESSION_NAME_MAX）——恢复选择器的
  // 会话行与这里共用同一份（design §6.1）；优先级口径在 sessionNameSource 一处；首条用户
  // 消息的取法在 firstUserTextOf（模块级，与后端 first_paragraph_text 同一口径）。

  /** 会话名上屏形态（标题栏与浮层行共用同一份算法，注入 D330 文案）：有效标题 → 首条用户
   *  消息截断 → 「新会话」。标题本身 ≤20 码点（后端校验），故标题显示不带省略号。 */
  function sessionNameShown(title: string | null, firstUserText: string | null): string {
    const name = sessionNameSource(title, firstUserText);
    if (name === null) return t("D330");
    return title !== null && title.trim() !== "" ? name : truncateSessionName(name);
  }

  function applySessionName(): void {
    const shown = sessionNameShown(sessionTitle, firstUserText);
    sname.textContent = shown;
    if (viewToken !== null) sessionNames.set(viewToken, shown);
    const name = sessionNameSource(sessionTitle, firstUserText);
    if (name === null) sessionButton.removeAttribute("title");
    else sessionButton.title = name;
  }

  /** 标题事件到达时，把已打开的历史浮层里显示「旧名」的行原地改名（design D11：不重开、
   *  不跳位置）。后端快照 / 清单不暴露「当前活跃 session id」，故按上屏名匹配——当前会话
   *  行的名与标题栏同名（同一口径）；匹配不到就不动（重开浮层会按新口径重取，永不改错行）。 */
  function retitleOpenSessRows(previousShown: string, nextShown: string): void {
    if (sessList.hidden) return;
    for (const name of Array.from(
      sessList.querySelectorAll<HTMLElement>(".lumir-hp-sesspop-name"),
    )) {
      if (name.textContent !== previousShown) continue;
      name.textContent = nextShown;
      name.dataset.name = nextShown;
      name.title = nextShown;
    }
  }

  /** 向后端核对当前 chip 路径是否受策略保护（异步；回包按序号去陈旧）。结果变化时重画 chip。
   *  命令不可用 / 失败按「未保护」降级——真正的拦截在发送闸，chip 只是呈现。 */
  function refreshChipProtection(path: string | null): void {
    const seq = (chipDeniedSeq += 1);
    if (path === null) {
      if (chipDeniedPath !== null) {
        chipDeniedPath = null;
        applyChip();
      }
      return;
    }
    const settle = (denied: boolean): void => {
      if (seq !== chipDeniedSeq) return;
      const next = denied ? path : null;
      if (next === chipDeniedPath) return;
      chipDeniedPath = next;
      applyChip();
    };
    harnessPathDenied(path).then(settle, () => settle(false));
  }

  /** 按当前读数 + 降级态写标签文本 / title / 读屏名（不量宽度）。
   *  change slim-chrome-tips-modeline-dec19：可见文本去「Context: 」/「上下文：」前缀；
   *  hover（title）与读屏名（aria-label）改取功能说明（D1363–D1365，含完整路径），
   *  不再复用可见文本；无文件态不再清空 title / aria-label；受保护态保持 D1235 现状。 */
  function renderChipText(): void {
    if (lastChip === null || lastChip === "none") {
      chip.textContent = t("D333");
      chip.classList.add("is-none");
      chip.classList.remove("is-protected");
      // 「无」态没有路径：title / 读屏名取无文件态的功能说明（不再清空）。
      const explanation = t("D1365");
      chip.title = explanation;
      chip.setAttribute("aria-label", explanation);
      return;
    }
    chip.classList.remove("is-none");
    // 当前文件受权限策略保护：整段上下文（路径与视口行范围）后端都不注入，chip 如实说明。
    if (chipDeniedPath === lastChip.path) {
      chip.classList.add("is-protected");
      chip.textContent = t("D1235");
      chip.title = t("D1235");
      chip.removeAttribute("aria-label");
      return;
    }
    chip.classList.remove("is-protected");
    // 可见面折叠中间目录（M606，Alex 2026-10-19 裁决）：文件名恒完整显示、目录只是消歧
    // 辅助；完整 vault 相对路径落 title 的说明里（含完整路径与行范围）。折叠口径的唯一实现是
    // collapseMiddleDirs（本文件只消费，不再算第二份）。
    const explanation =
      lastChip.viewport_range !== undefined
        ? t("D1363", {
            path: lastChip.path,
            from: lastChip.viewport_range.from_line,
            to: lastChip.viewport_range.to_line,
          })
        : t("D1364", { path: lastChip.path });
    chip.title = explanation;
    chip.setAttribute("aria-label", explanation);
    const shownPath = collapseMiddleDirs(lastChip.path);
    const fullText =
      lastChip.viewport_range !== undefined
        ? t("D332", {
            path: shownPath,
            from: lastChip.viewport_range.from_line,
            to: lastChip.viewport_range.to_line,
          })
        : // 消息携带引用卡片：跳过视口注入，自动上下文只剩路径（卡片本身在 composer 内核对）。
          t("D373", { path: shownPath });
    if (chipCompact) {
      // 降级态：可见面只留文件名；title 与读屏名保留完整路径与行范围的功能说明。
      chip.textContent = lastChip.path.split("/").pop() ?? lastChip.path;
    } else {
      chip.textContent = fullText;
    }
  }

  function applyChip(): void {
    renderChipText();
    syncChipFit();
  }

  function composerHasCards(): boolean {
    return composerView.state.field(composerAttachmentsField).length > 0;
  }

  /** 上下文 chip 刷新（发送前可核对）：打开面板 / 输入框获焦 / 卡片增减 / 发送后重取，
   *  以及会话身份看守发现的**文档打开 / 标签切换**（M370——消除「开着文件却显示
   *  Context: none」，旧触发集要等 composer 获焦才刷新）。不挂编辑器选区监听——
   *  「发送前」的核对窗口由这几处覆盖，常挂监听是给编辑器热路径加常驻消费者的反面教材
   *  （ADR 0002 §6）；看守只比会话**身份**（引用 + 路径），不比视口内容，滚动不触发。 */
  function refreshChip(): void {
    const session = editor.activeSession();
    watchedSession = session;
    watchedPath = session.path;
    const block = assembleHarnessContext(editor, { skipViewport: composerHasCards() });
    lastChip = block ?? "none";
    applyChip();
    refreshChipProtection(block?.path ?? null);
  }

  /** 会话身份看守的拍函数（400ms 定时器驱动）：**引用或路径**变了才重取 chip——重取内
   *  assembly 读活跃 pane 的 state + 视口切片，只在变化那一拍付出，稳态零成本。路径这一维
   *  不可省：当前标签就地换文档（普通点击 / 链接跟随）不换会话对象，只比引用会让 chip
   *  停在旧路径（REVIEW.md「断言等价于子串」同族的判据缺口）。 */
  function watchActiveSession(): void {
    const session = editor.activeSession();
    if (session === watchedSession && session.path === watchedPath) return;
    refreshChip();
  }

  // ── composer 控制行（M373）：合并选择器 chip（model · effort）+ 三维浮层 ──────

  /** 合并 chip 重渲（长驻元素：读数 / 悬停 / 读屏名都从已存状态取，relabel 可重跑）。
   *  可见文本 = model 读数 + U+00B7 + effort 读数。读屏名四档（D399 / D393 / D390 /
   *  D403）：effort 会话态未读到（thinkConfigured=false——harness_state 未到达 / 读取
   *  失败的降级窗口，真实 app 不可达）= D399 中性「未知」——MUST NOT 取 D390：「不支持」
   *  是能力断言，与「还没读到」语义相反（r1 P2-3）；支持态 = D393；不支持 = D390 + 读数
   *  置灰（.is-disabled，text-3）+ hover hint（D394）；model 读数为空（M381 config-only
   *  的空清单态——models 未声明任何模型）= D403：model 名与分隔符收起（不伪造读数），
   *  hover hint 改 D402 提示态。思考状态未配置时 effort 读数留空、分隔符收起、不置灰
   *  （置灰同是能力断言）。 */
  function applySelChip(): void {
    if (selSelection === null) {
      modelChip.hidden = true;
      return;
    }
    modelChip.hidden = false;
    // 空态（design §8）：没有任何 provider / 没有 configured 且无当前项 → chip 显示
    // 「未配置模型」，点开浮层给「去设置」。此时不显示 effort 读数——那会被读成「有模型」。
    const empty = selSelection.empty;
    const model = empty ? t("D859") : chipModelReading(selSelection);
    modelName.textContent = model;
    // 空清单态：model 名收起（不伪造读数）；空态改显式文案，名字不收起。
    modelName.hidden = !empty && model === "";
    modelSep.hidden = empty || model === "" || !thinkConfigured;
    effReading.hidden = empty;
    effReading.textContent = empty || !thinkConfigured ? "" : effortLabel(thinkLevel);
    effReading.classList.toggle("is-disabled", !empty && thinkConfigured && !thinkSupported);
    const label = empty
      ? t("D860")
      : model === ""
        ? t("D403", { level: effortLabel(thinkLevel) })
        : !thinkConfigured
          ? t("D399", { model })
          : thinkSupported
            ? t("D393", { model, level: effortLabel(thinkLevel) })
            : t("D390");
    modelChip.title = label;
    modelChip.setAttribute("aria-label", label);
    effHint.textContent = empty
      ? ""
      : model === ""
        ? t("D402", { provider: selSelection.provider })
        : t("D394", { model });
  }

  /** 勾选项的 check 格（think pop 配方：14px 固定宽，未勾选留空保证纵对齐）。className
   *  按浮层给（两个浮层各自的样式条款互不牵连）。 */
  function appendCheck(parent: HTMLElement, checked: boolean, className = "lumir-hp-selpop-check"): void {
    const check = document.createElement("span");
    check.className = className;
    check.setAttribute("aria-hidden", "true");
    if (checked) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("width", "11");
      svg.setAttribute("height", "11");
      svg.setAttribute("viewBox", "0 0 12 12");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.6");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", "M2 6.5 4.8 9.3 10 3.5");
      svg.append(path);
      check.append(svg);
    }
    parent.append(check);
  }

  /** 合并浮层：每次打开现建（三维读数随当前语言与状态，懒建不囤旧串）；选定后重开也现建
   *  （选定不自动关——多维一次调齐，读数刷新靠重建）。段 = 段标签（fs-micro）+ 裸项列表；
   *  项 = menuitemradio + check 格 + 读数名（provider / model id / 档位名均为配置值读数，
   *  不译文）+ 当前项 accent-tint 底。 */
  function buildSelPop(): void {
    selPop.replaceChildren();
    if (selSelection === null) return;
    selPop.setAttribute("aria-label", t("D398"));
    const cur = selSelection.provider;
    // 段一：Provider（mock 已在提取层过滤——这里列出的就是可选集合）。
    const provSec = document.createElement("div");
    provSec.className = "lumir-hp-selpop-sec";
    const provLabel = document.createElement("div");
    provLabel.className = "lumir-hp-selpop-label";
    provLabel.textContent = t("D396");
    provSec.append(provLabel);
    // 空态（design §8）：没有任何可用 provider → 一行说明 + 「去设置」动作。动作与 ⌘, 走
    // 同一条入口（deps.openSettings），面板关闭后由装配层重取一次 config_get。
    if (selSelection.providerOptions.length === 0) {
      const hint = document.createElement("div");
      hint.className = "lumir-hp-selpop-hint";
      hint.textContent = t("D862");
      provSec.append(hint);
      const goSettings = document.createElement("button");
      goSettings.type = "button";
      goSettings.className = "lumir-hp-selpop-item";
      goSettings.tabIndex = -1;
      goSettings.setAttribute("role", "menuitem");
      const name = document.createElement("span");
      name.className = "lumir-hp-selpop-name";
      name.textContent = t("D861");
      goSettings.append(name);
      goSettings.addEventListener("click", (event) => {
        event.stopPropagation();
        closeSelPop();
        deps.openSettings();
      });
      provSec.append(goSettings);
    }
    for (const id of selSelection.providerOptions) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "lumir-hp-selpop-item";
      item.tabIndex = -1; // 焦点即游标（roving）：项不进 Tab 序，↑↓ / ⌃N / ⌃P 在项间移动 DOM 焦点
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(id === cur));
      // 重建保焦的语义键（change fix-escape-overlay-close-oct24 design §3.3）：段 + 该项 id。
      // MUST NOT 靠文本内容或行号推断——重建后行号会变、文本随语言变。
      item.dataset.seg = "provider";
      item.dataset.id = id;
      appendCheck(item, id === cur);
      const name = document.createElement("span");
      name.className = "lumir-hp-selpop-name";
      name.textContent = id;
      item.append(name);
      if (id === cur) item.classList.add("is-current");
      // stopPropagation：选择后同步重建会把本项摘出 DOM，不拦住这拍冒泡会被
      // document 的「浮层外点击收起」误判成外部点击（contains 守卫对游离节点为 false）。
      item.addEventListener("click", (event) => {
        event.stopPropagation();
        selectProvider(id);
      });
      provSec.append(item);
    }
    selPop.append(provSec);
    // 段二：模型（当前 provider 的 model 维度；无维度（mock）→ 整段不渲染；M381 config-only：
    // 声明清单为空 → 段照渲染但只含 D402 提示态——不得伪造模型条目）。
    const dim = selSelection.models[cur];
    if (dim !== undefined) {
      const modelSec = document.createElement("div");
      modelSec.className = "lumir-hp-selpop-sec";
      const modelLabel = document.createElement("div");
      modelLabel.className = "lumir-hp-selpop-label";
      modelLabel.textContent = t("D397");
      modelSec.append(modelLabel);
      if (dim.options.length === 0) {
        const hint = document.createElement("div");
        hint.className = "lumir-hp-selpop-hint";
        hint.textContent = t("D402", { provider: cur });
        modelSec.append(hint);
      } else {
        for (const option of dim.options) {
          const checked = option.id === dim.current;
          const item = document.createElement("button");
          item.type = "button";
          item.className = "lumir-hp-selpop-item";
          item.tabIndex = -1;
          item.setAttribute("role", "menuitemradio");
          item.setAttribute("aria-checked", String(checked));
          item.dataset.seg = "model";
          item.dataset.id = option.id;
          appendCheck(item, checked);
          const name = document.createElement("span");
          name.className = "lumir-hp-selpop-name";
          name.textContent = option.id;
          item.append(name);
          if (checked) item.classList.add("is-current");
          item.addEventListener("click", (event) => {
            event.stopPropagation();
            selectModel(option.id);
          });
          modelSec.append(item);
        }
      }
      selPop.append(modelSec);
    }
    // 段三：思考程度（不支持时整段禁用 + D390 说明句——项不可点，读数仍列出）。
    const effSec = document.createElement("div");
    effSec.className = "lumir-hp-selpop-sec";
    if (!thinkSupported) effSec.classList.add("is-disabled");
    const effLabelEl = document.createElement("div");
    effLabelEl.className = "lumir-hp-selpop-label";
    effLabelEl.textContent = t("D392");
    effSec.append(effLabelEl);
    for (const id of THINKING_EFFORTS) {
      const checked = id === thinkLevel;
      const item = document.createElement("button");
      item.type = "button";
      item.className = "lumir-hp-selpop-item";
      item.tabIndex = -1;
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(checked));
      item.dataset.seg = "effort";
      item.dataset.id = id;
      appendCheck(item, checked);
      const name = document.createElement("span");
      name.className = "lumir-hp-selpop-name";
      name.textContent = effortLabel(id);
      item.append(name);
      if (checked) item.classList.add("is-current");
      if (thinkSupported) {
        item.addEventListener("click", (event) => {
          event.stopPropagation();
          selectEffort(id);
        });
      } else {
        item.setAttribute("aria-disabled", "true");
      }
      effSec.append(item);
    }
    if (!thinkSupported) {
      const hint = document.createElement("div");
      hint.className = "lumir-hp-selpop-hint";
      hint.textContent = t("D390");
      effSec.append(hint);
    }
    selPop.append(effSec);
  }

  /** 合并浮层开合（aria-expanded 随开合翻转；打开时现建三维分段；选定不自动关——
   *  关闭只走 chip 再点 / 浮层外点击 / Esc 三条路，Alex 裁决）。 */
  function setSelPop(open: boolean): void {
    if (open) buildSelPop();
    selPop.hidden = !open;
    modelChip.setAttribute("aria-expanded", String(open));
    // 层栈登记与开合同源（change fix-escape-overlay-close-oct24 design §3.2）：注销在同一函数
    // 的另一支——所有关闭路径都经过 setSelPop(false)，MUST NOT 在别处补一次。
    if (open) registerEscapeLayer("harness-sel-pop", closeSelPop, "popup", "harness");
    else unregisterEscapeLayer("harness-sel-pop");
    // M702：打开时补一次夹取（此前完全没有——越 pane 的现场见 placeSelPop 注释）。
    if (open) {
      placeSelPop();
      focusMenuCursor(selPop, SEL_ITEMS);
    }
  }

  /** 合并选择器关闭的唯一实现（就地键处理器与窗口级兜底共用，E5）：收起 + 焦点回模型 chip。 */
  function closeSelPop(): void {
    setSelPop(false);
    if (modelChip.isConnected) modelChip.focus();
  }

  /** 该段当前项的 id（重建保焦的语义键「id」那一半；键按**重建时的当前状态**取，见
   *  `pickRebuildFocus` 的说明）。 */
  function selSegmentKey(seg: RebuildSegment): string | null {
    if (selSelection === null) return null;
    if (seg === "provider") return selSelection.provider;
    if (seg === "model") return selSelection.models[selSelection.provider]?.current ?? null;
    if (seg === "effort") return thinkLevel;
    return null;
  }

  /** 重建保焦的**第一步**：只在「重建前焦点确实在这个浮层里」时动作——鼠标点 chip 打开浮层的
   *  路径里焦点不在项上，那时抢焦点是第二条缺陷（design §3.3 的口径）。`seg` 已知时键取状态里的
   *  当前值（成功落新项、回滚落旧项）；未知（能力标记翻转这类非用户动作的重建）时退回焦点项
   *  自己的键。
   *
   *  **把焦点先收到浮层容器上**是本函数承重的一步（`docs/specs/overlay-visibility.md` O6 的
   *  实测分叉）：重建会把持焦项从 DOM 摘除，而引擎对「持焦节点被移除」的修复**时机不同**——
   *  chromium 同步把焦点送回 `body`、WebKit 异步补一次。同步写完的 `focus()` 因此会在 WebKit 上
   *  被那次迟到的修复盖掉（真机场景 238 的 GREEN 首跑即此形态：重建后 AX 里 0 个 focused 节点）。
   *  容器不在重建面上，焦点在重建窗口内既不丢、也不触发 `focusout`；重建后的 `focus()` 才是
   *  落在新节点上的第一笔。 */
  function rebuildFocusKey(pop: HTMLElement, seg: RebuildSegment | undefined, keyOf: (s: RebuildSegment) => string | null): RebuildKey | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !pop.contains(active)) return null;
    const key = focusKeyFrom(pop, active, seg, keyOf);
    if (key === null) return null;
    pop.focus();
    return key;
  }

  /** 语义键的取值：段已知时取状态里的当前值，未知时退回焦点项自己的 `data-seg` / `data-id`。 */
  function focusKeyFrom(
    pop: HTMLElement,
    active: HTMLElement,
    seg: RebuildSegment | undefined,
    keyOf: (s: RebuildSegment) => string | null,
  ): RebuildKey | null {
    if (seg !== undefined) {
      const id = keyOf(seg);
      return id === null ? null : { seg, id };
    }
    const activeSeg = active.dataset.seg;
    const activeId = active.dataset.id;
    if (activeSeg !== undefined && activeId !== undefined) {
      return { seg: activeSeg as RebuildSegment, id: activeId };
    }
    // 焦点落在不带语义键的件上（权限规则删除钮这类动作件）：锚到浮层里的「当前项」，至少不把
    // 焦点送出浮层（O6 的终态约束：重建后焦点仍在浮层内）。
    const current = pop.querySelector<HTMLElement>('[data-seg][data-id][aria-checked="true"]');
    if (current?.dataset.seg !== undefined && current.dataset.id !== undefined) {
      return { seg: current.dataset.seg as RebuildSegment, id: current.dataset.id };
    }
    return null;
  }

  /** 重建后落焦：精确项 → 该段当前项 → 触发钮（`isConnected` 守卫；`focus()` 对已摘除节点
   *  是静默失败，会把焦点留在 body——design §6）。 */
  function focusRebuiltItem(pop: HTMLElement, key: RebuildKey, fallback: HTMLElement): void {
    const items = [...pop.querySelectorAll<HTMLElement>("[data-seg][data-id]")].map((el) => ({
      el,
      seg: el.dataset.seg as RebuildSegment,
      id: el.dataset.id as string,
      current: el.getAttribute("aria-checked") === "true",
    }));
    const hit = pickRebuildFocus(items, key);
    if (hit !== null) {
      hit.el.focus();
      return;
    }
    if (fallback.isConnected) fallback.focus();
  }

  /** 浮层开着时重建设（三维读数随选择刷新；选定不关浮层，重建就是它刷新的方式）。
   *
   *  `seg` 是刚被用户改动的那一段（provider / model / effort）：重建前记下「焦点是否在浮层内
   *  + 语义键」，重建后按语义键落回同一项——重建把持焦件摘除后焦点送回 `body`，这条修复是
   *  本缺陷的根因面（兜底只修果）。 */
  function rebuildSelPopIfOpen(seg?: RebuildSegment): void {
    if (selPop.hidden) return;
    const key = rebuildFocusKey(selPop, seg, selSegmentKey);
    buildSelPop();
    placeSelPop();
    if (key !== null) focusRebuiltItem(selPop, key, modelChip);
  }

  // ── 档位与沙箱 chip 与浮层（change replace-permission-modes-with-review-tiers-dec12；前身是 M414 的权限 chip）──

  /** chip 重渲（长驻元素：读数 / 读屏名 / 悬停提示都从已存状态取，relabel 可重跑）。可见文本 = 档位短名
   *  （D1255–D1257）+ 沙箱不是严格时的级别标记（「· 宽松」；「· 无沙箱」带 `is-off` 醒目色）；读屏名与
   *  `title` 是同一份文本（D1261：档位全名 + 该档释义，级别已知时再附级别全名 D1262）——与合并 chip 同一条
   *  「可见面短、可访问名说全」的分工。 */
  function applyPermChip(): void {
    permChip.hidden = permState === null;
    if (permState === null) return;
    permName.textContent = tierShortName(permState.tier);
    const marker = sandboxMarker(permState.sandbox);
    permMark.hidden = marker === null;
    permMark.textContent = marker === null ? "" : `· ${marker.text}`;
    permMark.classList.toggle("is-off", marker !== null && marker.attention);
    const label = permissionChipLabel(permState);
    permChip.title = label;
    permChip.setAttribute("aria-label", label);
  }

  /** 浮层的一项：menuitemradio + check 格 + 当前项 accent-tint 底（M373 浮层配方）；语义键 = 段 + 该项 id
   *  （`data-seg` / `data-id`，不再另立第二份属性，REVIEW.md「同一语义两处真源」条）。 */
  function createPermItem(
    seg: "tier" | "sandbox",
    id: string,
    checked: boolean,
    nameText: string,
    descText: string,
    onPick: () => void,
  ): HTMLButtonElement {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "lumir-hp-permpop-item";
    item.tabIndex = -1;
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", String(checked));
    item.dataset.seg = seg;
    item.dataset.id = id;
    appendCheck(item, checked, "lumir-hp-permpop-check");
    const body = document.createElement("span");
    body.className = "lumir-hp-permpop-body";
    const name = document.createElement("span");
    name.className = "lumir-hp-permpop-name";
    name.textContent = nameText;
    const desc = document.createElement("span");
    desc.className = "lumir-hp-permpop-desc";
    desc.textContent = descText;
    body.append(name, desc);
    item.append(body);
    if (checked) item.classList.add("is-current");
    // stopPropagation：选择后同步重建会把本项摘出 DOM（与合并浮层同一处防误判）。
    item.addEventListener("click", (event) => {
      event.stopPropagation();
      onPick();
    });
    return item;
  }

  /** 档位与沙箱浮层：每次打开现建（读数随当前语言与选中项，懒建不囤旧串）。两组单选——「审批」三档、
   *  「沙箱」三级——每项 = 全名（D1266–D1268 / D1258–D1260）+ 一行释义（D1269–D1271 / D1272–D1274）。
   *  组是 `role="group"`（名取组标题），项仍是 `menuitemradio`，键盘游标跨组连续（↑↓ 在两组之间不断开）。 */
  function buildPermPop(): void {
    permPop.replaceChildren();
    permPop.setAttribute("aria-label", t("D1263"));
    if (permState === null) return;
    const state = permState;
    const group = (seg: "tier" | "sandbox", headingText: string, items: HTMLElement[]): void => {
      const wrap = document.createElement("div");
      wrap.className = "lumir-hp-permpop-group";
      wrap.setAttribute("role", "group");
      const heading = document.createElement("div");
      heading.className = "lumir-hp-permpop-heading";
      heading.id = `lumir-hp-permpop-heading-${seg}`;
      heading.textContent = headingText;
      wrap.setAttribute("aria-labelledby", heading.id);
      wrap.append(heading, ...items);
      permPop.append(wrap);
    };
    group(
      "tier",
      t("D1264"),
      TIERS.map((tier) =>
        createPermItem("tier", tier, tier === state.tier, tierFullName(tier), tierDescription(tier), () =>
          requestPermSwitch({ seg: "tier", id: tier }),
        ),
      ),
    );
    group(
      "sandbox",
      t("D1265"),
      SANDBOX_LEVELS.map((level) =>
        createPermItem(
          "sandbox",
          level,
          level === state.sandbox,
          sandboxFullName(level),
          sandboxDescription(level),
          () => requestPermSwitch({ seg: "sandbox", id: level }),
        ),
      ),
    );
  }

  /** 浮层开合（与合并浮层同一条开合语义：选定不自动关——关闭只走 chip 再点 / 浮层外点击 / Esc 三条路）。 */
  function setPermPop(open: boolean): void {
    if (open) buildPermPop();
    permPop.hidden = !open;
    permChip.setAttribute("aria-expanded", String(open));
    // 层栈登记与开合同源（change fix-escape-overlay-close-oct24 design §3.2）。
    if (open) registerEscapeLayer("harness-perm-pop", closePermPop, "popup", "harness");
    else unregisterEscapeLayer("harness-perm-pop");
    if (open) {
      clampPermPop();
      focusMenuCursor(permPop, PERM_ITEMS);
    }
  }

  /** 浮层关闭的唯一实现（就地键处理器与窗口级兜底共用，E5）：收起 + 焦点回 chip。 */
  function closePermPop(): void {
    setPermPop(false);
    if (permChip.isConnected) permChip.focus();
  }

  /** 重建保焦的状态键（「段 + 该项 id」的 id 那一半；按**重建时的当前状态**取，见 `pickRebuildFocus`）。 */
  function permSegmentKey(seg: RebuildSegment): string | null {
    if (permState === null) return null;
    if (seg === "tier") return permState.tier;
    if (seg === "sandbox") return permState.sandbox;
    return null;
  }

  /** 浮层重建（选定一项 / 状态重取 / 写回失败回滚都走这里）：重建前记焦点语义键，重建后落回同一项——
   *  设计 §3.3 的根因面修复。`seg` 是刚被用户改动的那一段（档位 / 沙箱）。 */
  function rebuildPermPopIfOpen(seg?: RebuildSegment): void {
    if (permPop.hidden) return;
    const key = rebuildFocusKey(permPop, seg, permSegmentKey);
    buildPermPop();
    clampPermPop();
    if (key !== null) focusRebuiltItem(permPop, key, permChip);
  }

  /**
   * 浮层宽度与落点的统一入口（M702，change overlay-width-contract-oct24 的 W3 / W4）：
   * 「收窄 → 换边 → 平移」只在这里实现，ctxpop / permpop / effhint / selpop / sesspop 共用
   * （此前是三份近似复制、两处完全没有夹取——REVIEW.md「同一语义两处真源」条）。
   *
   * 宽度先量自然宽（CSS 的 `width: max-content` + 档位 `max-width: <N>em`），再由纯函数
   * `placeOverlay` 裁决；跑在面板可见态内，未越界时写回的宽与量到的自然宽相同——静态形态
   * 不因本函数改变。宿主取 pane（`.lumir-harness` 有 overflow:hidden，越界即被裁）或视口
   * （`position: fixed` 的会话浮层）。
   */
  function placePop(
    el: HTMLElement,
    opts: {
      tier: OverlayTier;
      host: "pane" | "viewport";
      preferred: "left" | "right";
      leftOffset?: number;
      rightOffset?: number;
      minWidth?: number;
    },
  ): void {
    // 单测的元素替身没有布局能力（无 style / 矩形）：定位在那一层不可观测，也不该由它断言。
    if (!isLayoutCapable(el) || typeof panel.getBoundingClientRect !== "function") return;
    const natural = measureOverlayNaturalWidth(el);
    const hostRect =
      opts.host === "pane" ? panel.getBoundingClientRect() : { left: 0, width: window.innerWidth };
    const parent = el.parentElement;
    const anchor =
      parent !== null && typeof parent.getBoundingClientRect === "function"
        ? parent.getBoundingClientRect()
        : el.getBoundingClientRect();
    const placement = placeOverlay({
      tier: opts.tier,
      natural,
      host: hostRect.width,
      hostLeft: hostRect.left,
      fontSize: overlayFontSize(el),
      anchor: { left: anchor.left, right: anchor.right },
      preferred: opts.preferred,
      leftOffset: opts.leftOffset,
      rightOffset: opts.rightOffset,
      minWidth: opts.minWidth,
    });
    applyOverlayPlacement(el, placement);
  }

  /** 权限浮层的边界收编（O1/O2 / W1–W4）：P 档、默认左锚（`left: 0`）向右展开。
   *  旧形态的问题只有「缺可读上限、收窄靠手写」——现在宽度与换边 / 平移都走 placePop。 */
  function clampPermPop(): void {
    placePop(permPop, { tier: "prose", host: "pane", preferred: "left" });
  }

  /** 合并选择器浮层（L 档）：此前完全没有夹取——2.13 档 + 320px pane 实测越出面板 85px
   *  并被祖先裁掉（M698 §3.4）。 */
  function placeSelPop(): void {
    placePop(selPop, { tier: "list", host: "pane", preferred: "left" });
  }

  /** effort 不支持 hint（P 档）：与 ctxpop 同款，此前定宽 224px、没有夹取。 */
  function placeEffHint(): void {
    placePop(effHint, { tier: "prose", host: "pane", preferred: "left" });
  }

  /** 档位 / 沙箱的一次选择（浮层项的点击与 Enter 都落到这里）。 */
  type PermTarget = { seg: "tier"; id: Tier } | { seg: "sandbox"; id: SandboxLevel };

  /** 确认框（切到 full 档 / 沙箱 off 之前，design §2）：复用文件树删除确认的同一个模态（层栈 id
   *  `tree-confirm`，焦点陷阱 / Esc 取消 / 遮罩点击取消都现成），初始焦点在「取消」——Enter 不会误确认。
   *  懒建（面板不弹框时零 DOM）。 */
  let permConfirm: ConfirmDialogHandle | null = null;
  let permConfirmTarget: PermTarget | null = null;
  let permConfirmEpoch = 0;

  /** 确认框关闭后的焦点：浮层还开着就回到触发它的那一项（浮层保持打开，Esc 仍只收浮层），否则回 chip。 */
  function restorePermFocus(): void {
    const target = permConfirmTarget;
    if (!permPop.hidden && target !== null) {
      const item = permPop.querySelector<HTMLElement>(
        `[data-seg="${target.seg}"][data-id="${target.id}"]`,
      );
      if (item !== null) {
        item.focus({ preventScroll: true });
        return;
      }
    }
    if (permChip.isConnected) permChip.focus({ preventScroll: true });
  }

  function permConfirmOpen(): boolean {
    return permConfirm !== null && permConfirm.isOpen();
  }

  function openPermConfirm(target: PermTarget): void {
    permConfirmTarget = target;
    permConfirmEpoch = permEpoch;
    permConfirm ??= createConfirmDialog({
      mount: document.body,
      onConfirm: () => {
        const confirmed = permConfirmTarget;
        const epoch = permConfirmEpoch;
        permConfirmTarget = null;
        // 代际守卫：确认框是在旧 vault 上弹出的 ⇒ 不写（切 vault 时本该已被关闭，这是第二道）。
        if (confirmed !== null && epoch === permEpoch) applyPermSwitch(confirmed);
      },
      restoreFocus: restorePermFocus,
    });
    const toFull = target.seg === "tier";
    permConfirm.open({
      title: t(toFull ? "D1275" : "D1277"),
      body: toFull ? t("D1276", { warning: t("D1291") }) : t("D1278"),
      confirmLabel: toFull ? tierFullName("full") : t("D1279"),
      cancelLabel: t("D136"),
    });
  }

  /** 选择入口：切到 `full` 档 / 沙箱 `off` 先弹确认（默认焦点「取消」），其余直接写回。 */
  function requestPermSwitch(target: PermTarget): void {
    if (permState === null) return;
    if (permissionSwitchNeedsConfirm(target, permState)) {
      openPermConfirm(target);
      return;
    }
    applyPermSwitch(target);
  }

  /** 写回一次选择：chip 先更新读数（chip = 人侧可见面），失败则**按字段**回滚并报错误行——与 selectProvider
   *  同口径（运行期态不与文件态分叉）。后端直接写当前 vault 的策略文件（用户本人的动作，不出批准卡），对
   *  **下一次判定生效，不打断进行中的轮次**；全部在途写回结束后重取一次状态，让读数回到策略文件的真值。 */
  function applyPermSwitch(target: PermTarget): void {
    if (permState === null) return;
    const previous = permState;
    if (target.seg === "tier") {
      if (target.id === previous.tier) return;
      permState = { ...previous, tier: target.id };
    } else {
      if (target.id === previous.sandbox) return;
      permState = { ...previous, sandbox: target.id };
    }
    applyPermChip();
    rebuildPermPopIfOpen(target.seg);
    permWritesInFlight += 1;
    const epoch = permEpoch;
    const write = target.seg === "tier" ? harnessSetTier(target.id) : harnessSetSandbox(target.id);
    write
      .catch((e: unknown) => {
        if (epoch !== permEpoch) return; // 写回发起后切了 vault：旧 vault 的失败不回滚新 vault 的读数
        if (permState !== null) {
          // 按字段回滚：另一个字段此间的乐观更新不受影响。
          permState =
            target.seg === "tier"
              ? { ...permState, tier: previous.tier }
              : { ...permState, sandbox: previous.sandbox };
          applyPermChip();
          // 回滚后的重建：键取回滚后的当前项（不是失败的新项）——焦点因此落回旧项。
          rebuildPermPopIfOpen(target.seg);
        }
        appendError(() => t("D348", { message: errorMessage(e) }));
      })
      .finally(() => {
        if (epoch !== permEpoch) return; // 切换时计数已按新代际重置
        permWritesInFlight -= 1;
        if (permWritesInFlight === 0) refreshSandboxState();
      });
  }

  /** 选择 provider：chip 先更新读数（chip = 人侧可见面，模型与用量对人同源同值），
   *  写回失败则回滚读数——运行期态不与文件态分叉（D123 同口径），并报错误行。
   *  **切 provider 不抹 effort**（档位会话内生效，与 provider 无关）与 model（每个
   *  provider 的 model 是各自配置键，切回即恢复）。写回成功后重取思考能力标记
   *  （`thinking.supported` 按当前 provider + model 现算——只读快照的 thinking 字段，
   *  不回放消息，不重渲 transcript）。 */
  function selectProvider(id: string): void {
    if (selSelection === null || id === selSelection.provider) return;
    const previous = selSelection.provider;
    selSelection.provider = id;
    applySelChip();
    // 段 = provider：键的 id 取**状态里的当前值**（成功 = 新 provider；回滚后 = 旧 provider）——
    // MUST NOT 用点击目标（design D3）。
    rebuildSelPopIfOpen("provider");
    configSetValue("harness", "provider", id).then(() => {
      refreshThinkingState();
    }).catch((e: unknown) => {
      selSelection!.provider = previous;
      applySelChip();
      rebuildSelPopIfOpen("provider");
      appendError(() => t("D348", { message: errorMessage(e) }));
    });
  }

  /** 选择 model：写回 `[harness].providers.<当前 provider>.model`（点分嵌套键，写通道
   *  M373 泛化）——「每个 provider 记住自己的 model」的数据面；选择先行、失败回滚同
   *  selectProvider。写回成功后重取思考能力标记（换模型可能换 effort 能力）。 */
  function selectModel(id: string): void {
    if (selSelection === null) return;
    const dim = selSelection.models[selSelection.provider];
    if (dim === undefined || id === dim.current) return;
    const provider = selSelection.provider;
    const previous = dim.current;
    dim.current = id;
    applySelChip();
    rebuildSelPopIfOpen("model");
    configSetValue("harness", `providers.${provider}.model`, id).then(() => {
      refreshThinkingState();
    }).catch((e: unknown) => {
      const dimBack = selSelection!.models[provider];
      if (dimBack !== undefined) dimBack.current = previous;
      applySelChip();
      // 回滚后的重建：键取回滚后的当前 model（不是失败的新 model）——焦点因此落回旧项。
      rebuildSelPopIfOpen("model");
      appendError(() => t("D348", { message: errorMessage(e) }));
    });
  }

  /** 选择档位：chip 先更新读数（chip = 人侧可见面），失败回滚 + 错误行——与
   *  selectProvider 同口径。档位会话内生效（harness_set_thinking_effort 写入当前会话；
   *  无会话时后端即时建会话，前端无需先发消息）；选定不关浮层（浮层内可连续调档）。 */
  function selectEffort(id: ThinkingEffort): void {
    if (id === thinkLevel) return;
    const previous = thinkLevel;
    thinkLevel = id;
    applySelChip();
    rebuildSelPopIfOpen("effort");
    harnessSetThinkingEffort(id).catch((e: unknown) => {
      thinkLevel = previous;
      applySelChip();
      rebuildSelPopIfOpen("effort");
      appendError(() => t("D348", { message: errorMessage(e) }));
    });
  }

  modelChip.addEventListener("click", (event) => {
    event.stopPropagation();
    // 两个浮层不同时开：开一个即收另一个（各自的开合语义不变）。
    setPermPop(false);
    setSelPop(selPop.hidden);
  });

  permChip.addEventListener("click", (event) => {
    event.stopPropagation();
    setSelPop(false);
    setPermPop(permPop.hidden);
  });

  // ── 菜单类浮层的键盘游标（统一导航合同；change propose-popup-nav-contract-dec11 design §6）──
  // 三个菜单类浮层（合并选择器 / 权限 / 会话）此前完全没有游标键盘导航，只能 Tab 逐项走。现在：
  // 打开即把焦点放进**当前项**（焦点即游标）；↑↓ ≡ ⌃N/⌃P 在可用项之间移动 DOM 焦点（到端钳制、
  // 被禁用的项跳过）；Enter 触发聚焦项的 click（选定不自动关——既有裁决不变）；Esc ≡ ⌃G 关闭并回 chip；
  // 项 tabIndex = -1（roving），Tab 离开浮层即被动关闭且不抢焦点。键位识别、移动与组合期准入都在
  // 共用 helper（src/popup-nav.ts），本处只声明「项是谁、怎么聚焦、怎么触发」。
  const SEL_ITEMS = ".lumir-hp-selpop-item";
  const PERM_ITEMS = ".lumir-hp-permpop-item";
  const SESS_ITEMS = ".lumir-hp-sesspop-history";

  /** 浮层里可用的游标项（按 DOM 序）；被禁用的项（effort 不支持时整段 aria-disabled）不在序列里。 */
  function menuCursorItems(pop: HTMLElement, selector: string): HTMLElement[] {
    return [...pop.querySelectorAll<HTMLElement>(selector)].filter((el) => el.getAttribute("aria-disabled") !== "true");
  }

  /** 打开即持焦：焦点进当前项（无当前项时取第一个可用项）。`preventScroll`：定位已由各浮层的 place 函数负责。 */
  function focusMenuCursor(pop: HTMLElement, selector: string): void {
    const items = menuCursorItems(pop, selector);
    const target = items.find((el) => el.classList.contains("is-current")) ?? items[0];
    target?.focus({ preventScroll: true });
  }

  function bindMenuCursor(pop: HTMLElement, trigger: HTMLElement, selector: string, passiveClose: () => void): void {
    bindPopupNav(pop, {
      count: () => menuCursorItems(pop, selector).length,
      cursor: () => {
        const active = document.activeElement;
        return active instanceof HTMLElement ? menuCursorItems(pop, selector).indexOf(active) : -1;
      },
      setCursor: (index) => menuCursorItems(pop, selector)[index]?.focus({ preventScroll: true }),
      accept: (index) => {
        const item = menuCursorItems(pop, selector)[index];
        if (item === undefined) return false;
        item.click();
        return true;
      },
      // 指针真实移动接管游标 = 把 DOM 焦点移到指针所在项（焦点即游标；change popup-nav-pointer-cursor-dec16）。
      // 被禁用的项不在 menuCursorItems 里，指针移上去不接管；焦点仍在浮层内，bindFocusLeave 不会关闭它。
      pointerTarget: (target) => pointerRowIndex(target, menuCursorItems(pop, selector), selector),
    });
    bindFocusLeave(pop, passiveClose, { trigger });
  }
  bindMenuCursor(selPop, modelChip, SEL_ITEMS, () => setSelPop(false));
  // 确认框打开期间焦点在浮层之外属正常（模态接管），被动关闭 MUST 让路——否则选「完全放开」一弹确认浮层就没了。
  bindMenuCursor(permPop, permChip, PERM_ITEMS, () => {
    if (permConfirmOpen()) return;
    setPermPop(false);
  });
  bindMenuCursor(sessPop, sessionButton, SESS_ITEMS, () => setSessPop(false));

  // effort 不支持的 hover hint：mouseenter 读数翻出（仅置灰态），mouseleave 收回——
  // 与 ctx 读数 hover 泡同一形态（M370）。键盘用户无 hover：不支持语义已由读屏名（D390）承担。
  effReading.addEventListener("mouseenter", () => {
    if (!effReading.classList.contains("is-disabled")) return;
    setEffHintVisible(true);
    // M702：翻出后按 pane 收编（此前定宽 224px、没有任何夹取）。
    placeEffHint();
  });
  effReading.addEventListener("mouseleave", () => {
    setEffHintVisible(false);
  });

  // 控制行数据装载：config_get 宽容提取合并选择器（harness 段缺失 / providers 不合形 → chip 隐藏，不伪造读数）。
  // 档位与沙箱控件不读配置：两者存在 vault 策略文件里，读数来自 `harness_sandbox_state`（refreshSandboxState），
  // 两条判据独立——providers 不合形不该连带隐藏档位 chip。
  function loadConfigSelection(): Promise<void> {
    return configGet()
      .then((snapshot) => {
        const harness = snapshot.config.harness;
        const selection = harnessSelection(harness);
        if (selection === null) {
          selSelection = null;
          applySelChip();
          return;
        }
        selSelection = selection;
        modelChip.hidden = false;
        applySelChip();
      })
      .catch(() => {});
  }
  void loadConfigSelection();

  /** 轻量重取思考状态（provider / model 切换后）：只读快照的 thinking 字段应用进 chip，
   *  不回放消息、不动 transcript（快照准入判据与全量恢复同一条——迟到的旧 vault
   *  响应在此同样被丢）。 */
  function refreshThinkingState(): void {
    void harnessState()
      .then((json) => {
        let snapshot: unknown;
        try {
          snapshot = JSON.parse(json);
        } catch {
          return;
        }
        if (typeof snapshot !== "object" || snapshot === null) return;
        if (!inCurrentVault((snapshot as { vault?: unknown }).vault, currentVault)) return;
        const thinking = thinkingStateOf(snapshot);
        if (thinking === null) return;
        thinkConfigured = true;
        thinkLevel = thinking.level;
        thinkSupported = thinking.supported;
        applySelChip();
        // 能力标记可能随 provider/model 切换翻转——浮层开着时 effort 段随之重建
        // （置灰 / 禁用是浮层内容，不重建会停在旧档）。
        rebuildSelPopIfOpen();
      })
      .catch(() => {});
  }

  /** 轻量重取用量读数（会话恢复后，M526）：恢复铸的新会话已灌回源会话的读数（留存重算：
   *  最近一次真实读数 + 会话累计种子）——这里经 harness_state 快照把 `usage` / `warn_ctx_pct`
   *  应用进读数区（与 restoreSnapshot 同一 usageReadings 映射），**不回放消息、不动 transcript**
   *  （那是 resumeSession 刚完成的活，restoreSnapshot 的全量路径会双份渲染历史）。从未发过请求
   *  的会话快照 `has_usage=false` ⇒ 读数区保持隐藏（applyUsage 的门，不假读数）。快照准入判据
   *  与全量恢复同一条（迟到的旧 vault 响应在此同样被丢）。 */
  function refreshUsageState(): void {
    void harnessState()
      .then((json) => {
        let snapshot: unknown;
        try {
          snapshot = JSON.parse(json);
        } catch {
          return;
        }
        if (typeof snapshot !== "object" || snapshot === null) return;
        const state = snapshot as Record<string, unknown>;
        if (!inCurrentVault(state.vault, currentVault)) return;
        const usage = state.usage;
        if (typeof usage === "object" && usage !== null) {
          applyUsageReadings(usageReadings(usage));
        }
        const warn = state.warn_ctx_pct;
        if (typeof warn === "number" && Number.isFinite(warn)) warnCtxPct = warn;
        applyUsage();
      })
      .catch(() => {});
  }

  /** usage 读数落状态（M443）：事件路径与快照路径**同一处入口**——两条通道喂进来的是同一种
   *  `UsageReadings`（键名映射见 [`usageReadings`]），一处赋值就不可能出现「事件面与快照面
   *  读数不一致」（REVIEW.md 「同一语义两处真源」条）。整体覆盖是刻意的：本轮没有的键落 null，气泡对应行
   *  随之不渲染，不残留上一轮的值。 */
  function applyUsageReadings(readings: UsageReadings): void {
    lastUsage = readings.ctx;
    lastCache = readings.cacheSession;
    lastCacheTurn = readings.cacheTurn;
    lastCacheNote = readings.cacheNote;
    lastCacheWrite = readings.cacheWrite;
    lastCacheWriteSession = readings.cacheWriteSession;
    lastInputTokens = readings.inputTokens;
    lastCachedTokens = readings.cachedTokens;
    lastCachedTokensSession = readings.cachedTokensSession;
    lastContextWindow = readings.contextWindow;
    lastHasUsage = readings.hasUsage;
  }

  /** 组装当前读数对象（applyUsageReadings 的逆操作）：ctxPopRows 的输入，气泡行文本唯一的
   *  消费组装点——渲染面与单测喂的是同一种 UsageReadings。 */
  function currentUsageReadings(): UsageReadings {
    return {
      ctx: lastUsage,
      cacheSession: lastCache,
      cacheTurn: lastCacheTurn,
      cacheNote: lastCacheNote,
      cacheWrite: lastCacheWrite,
      cacheWriteSession: lastCacheWriteSession,
      inputTokens: lastInputTokens,
      cachedTokens: lastCachedTokens,
      cachedTokensSession: lastCachedTokensSession,
      contextWindow: lastContextWindow,
      hasUsage: lastHasUsage,
    };
  }

  // ── 不持焦的两层：Context hover 泡与 effort 提示（change fix-escape-overlay-close-oct24）──
  //
  // 它们也登记进层栈（design §3.5）：Escape 要能只收它们、且**不动焦点**（E2）。可见态因此
  // 只能经这两个函数改写——`hidden` 的裸赋值会让层栈与真实可见态脱节（「层已关还在栈里」）。

  /** Context hover 泡可见态（唯一写入口；登记 / 注销与之同源）。 */
  function setCtxPopVisible(visible: boolean): void {
    ctxPop.hidden = !visible;
    if (visible) registerEscapeLayer("harness-ctx-pop", closeCtxPop, "popup", "harness");
    else unregisterEscapeLayer("harness-ctx-pop");
  }

  /** Context hover 泡关闭的唯一实现：只隐藏，不移动焦点（本就不持焦）。 */
  function closeCtxPop(): void {
    setCtxPopVisible(false);
  }

  /** effort 提示可见态（唯一写入口；登记 / 注销与之同源）。 */
  function setEffHintVisible(visible: boolean): void {
    effHint.hidden = !visible;
    if (visible) registerEscapeLayer("harness-eff-hint", closeEffHint, "popup", "harness");
    else unregisterEscapeLayer("harness-eff-hint");
  }

  /** effort 提示关闭的唯一实现：只隐藏，不移动焦点。 */
  function closeEffHint(): void {
    setEffHintVisible(false);
  }

  /** 面板本体关闭的唯一实现（层栈里 harness-panel 那一层的 close）：走装配层 `deps.togglePane`
   *  ——账本收 pane + 焦点归还都在那边，MUST NOT 在这里直接 `panel.remove()`（那会绕开账本，
   *  留下一个「已摘出 DOM 但账本仍记为在场」的 pane）。已收起时是空动作：层注销也由
   *  `attachTo(null)` 负责，兜底在它之后再调一次不得把面板重新打开。 */
  function closeHarnessPanel(): void {
    if (mountEl === null) return;
    deps.togglePane();
  }

  /** ctx% 读数重渲（usage 事件 / 快照 / relabel 的共用出口）。M370：读数 = D334 双读数
   *  「{ctx}% · {cache}%」（分隔符 U+00B7，cache 缺失回落单读数）；越线高亮不动。
   *  M373：hover 浮层常驻含义句；M378 改两行带值形态（D395 第一行 + D401 第二行，
   *  越线时 D335 警示句追加其下）并按面板边界收编（clampCtxPop）。浮层内容在 hover 时现建。
   *  **M443：D334 的 `{cache}` 口径改为会话累计命中率**（`lastCache` 语义随之改准）——
   *  形态与回落口径、越线高亮（usageOverWarn）一律不变。
   *  **M533：气泡行集精简为「usage 行 + 会话命中率行 + 越线警示行」**——本回合值不再有任何
   *  上屏面（控制行与气泡都不显示），只留在 wire 留存里。
   *  **M526：`has_usage === false`（从未发过请求的会话）读数区整体隐藏**——六键零值是缺省
   *  不是读数，渲染即成「0% · 0%」虚报；`has_usage` 缺键（旧载荷）维持旧行为。 */
  function applyUsage(): void {
    if (lastUsage === null || lastHasUsage === false) {
      ctxWrap.hidden = true;
      setCtxPopVisible(false);
      return;
    }
    ctxWrap.hidden = false;
    const ctx = Math.round(lastUsage);
    const over = usageOverWarn(lastUsage, warnCtxPct);
    ctxRead.textContent =
      lastCache === null
        ? `${ctx}%`
        : t("D334", { ctx, cache: Math.round(lastCache) });
    ctxRead.classList.toggle("is-warn", over);
    if (ctxPop.hidden === false) {
      buildCtxPop();
      clampCtxPop();
    }
  }

  /** ctx hover 浮层内容现建（行文本在纯模型层 [`ctxPopRows`] 产出，此处只落 DOM）：
   *  第一行上下文窗口占用（绝对值 tokens 形态 D463 / 无上限降级 D464 / 旧载荷百分比形态
   *  D395）、第二行会话缓存命中率（D465，只百分比）；越线时警示句（D335）追加在最后
   *  （追加行为保留）。M533 起本回合命中行 / 缓存写入行 / 成因句已退场——本回合值与缓存写入
   *  仍进 wire 留存，只是不再上屏。 */
  function buildCtxPop(): void {
    ctxPop.replaceChildren();
    for (const row of ctxPopRows(currentUsageReadings(), warnCtxPct)) {
      const el = document.createElement("div");
      el.className = row.cls;
      el.textContent = row.text;
      ctxPop.append(el);
    }
  }

  /** hover 泡边界收编（M378 起；M702 改走统一入口）：默认锚 `right: -18px`、P 档内容驱动
   *  + 34em 上限，祖先 `.lumir-harness` 有 overflow:hidden——窄 pane 下先收窄、再换边、
   *  最后才平移。旧形态「定宽 224 + 只缩不放」让真实读数与放大档必折行（M698 §3.2）。 */
  function clampCtxPop(): void {
    placePop(ctxPop, { tier: "prose", host: "pane", preferred: "right", rightOffset: 18 });
  }

  // hover 浮层（M370 形态，M373 扩内容，M378 两行带值 + 边界收编）：mouseenter 读数翻出
  // （第一行 ctx 占用、第二行 cache 命中，越线时追加警示句）、mouseleave 收回。键盘用户
  // 无 hover：警示语义已由读数高亮承担，含义句是补充说明，不挂 focusable 入口。
  ctxWrap.addEventListener("mouseenter", () => {
    buildCtxPop();
    setCtxPopVisible(true);
    clampCtxPop();
  });
  ctxWrap.addEventListener("mouseleave", () => {
    setCtxPopVisible(false);
  });

  /** W6：pane / 视口尺寸变化后，仍打开的浮层重新夹取（幂等；隐藏的浮层不动）。
   *  拖分隔条 / 窗口缩放都落在这里——旧实现只在翻出的那一刻算一次，pane 收窄后已开的浮层
   *  会停在越界位置（`.lumir-harness` 的 overflow:hidden 会把越界部分裁掉）。面板单例长驻，
   *  观察器在构造期注册、不随 attach / detach 增删（同 transcriptResize 的口径）。 */
  function reclampOpenOverlays(): void {
    if (!panel.isConnected || panel.hidden) return;
    if (!ctxPop.hidden) clampCtxPop();
    if (!permPop.hidden) clampPermPop();
    if (!selPop.hidden) placeSelPop();
    if (!effHint.hidden) placeEffHint();
    if (!sessPop.hidden) placeSessPop();
    // Skill 候选的 clip 宿主是面板本身：窗口 / 面板尺寸变化后必须重排（不重建 items），
    // 只在几何把原本可见的游标挤出带时揭示——已经滚开去读别的行时不得被拉回。
    relayoutSkillMenu("if-clipped");
    relayoutPathMenu(false);
  }
  const overlayResize = new ResizeObserver(() => reclampOpenOverlays());
  overlayResize.observe(panel);
  panel.addEventListener("scroll", reclampOpenOverlays, { passive: true });
  window.addEventListener("resize", () => reclampOpenOverlays());

  /** 发送 / 停止钮的相位施加：机器算出的每个新相位经这一处落 DOM（可读名 / 可点性 / 显隐 /
   *  进度条显隐），不第二处写按钮。
   *
   *  change add-harness-steer-message-dec06 起两枚钮职责分开：
   *  - **发送钮恒为发送动作**（空闲 = 普通发送；处理中 = steer）——glyph 恒 ↑、不加脉冲、
   *    处理中态 MUST NOT 变为不可点；
   *  - **停止钮**仅在处理中可见（idle 时 hidden，零像素占位），running 可点、stopping 禁用
   *    （连点幂等），运行中的脉冲环在它身上。
   *
   *  `next` 由 [`dispatchActivity`] 从活动模型取出：本函数只落 DOM，MUST NOT 反写相位。 */
  function applySendPhase(next: SendPhase, relabelOnly = false): void {
    const running = next !== "idle";
    sendButton.title = t("D329");
    sendButton.setAttribute("aria-label", t("D329"));
    stopButton.hidden = !running;
    stopButton.disabled = next === "stopping";
    stopButton.classList.toggle("is-running", next === "running");
    stopButton.title = t("D378");
    stopButton.setAttribute("aria-label", t("D378"));
    if (relabelOnly) {
      applyStage();
      return;
    }
    const view = progressTailView({
      phase: next,
      pending: hasPendingApprovals(),
      stageWaiting,
      midTakeover,
    });
    const heightBefore = transcript.scrollHeight;
    progress.hidden = !view.visible;
    if (view.visible) ensureTailLast();
    progress.dataset.phase = next;
    // 只测量尾行显隐 / 置尾 / 相位形态；applyStage 的文案重施不进入这段几何账。
    follow.layoutMutated(transcript.scrollHeight - heightBefore);
    applyStage();
  }

  /**
   * 活动记录的**唯一写入口**（change extend-harness-activity-across-vaults-nov23 design §5）：
   * 写 `activity` store（按 vault 键控）并回传写之前的记录——调用方随后把它交给
   * `projectActivity` 做当前视图的投影。**记账与投影拆开**是因为两类调用的现场不同：
   * `handleEvent` 的终态分支要在收口现场（`takeover` / 流式面 / cron 切屏态）之后才投影，
   * 而跨 vault 的事件只记账、不投影。
   */
  function accountActivity(vault: string, event: VaultActivityEvent): ActivityState {
    const prev = activity.of(vault);
    activity.dispatch(vault, event);
    return prev;
  }

  /**
   * 当前视图的投影：相位世代、轮次闸门、接管标志与 DOM。
   *
   * 为什么闸门与标志也挂在这里（tasks 2.5「接线层单一函数施加」）：它们与相位是同一份真值
   * 的三个投影，分散在事件处理器里各写一次，就会出现「相位收口了、闸门还开着」这种半收口
   *  ——终态之后迟到的分片会重新进消息流（M374 的「复活」现场）。
   *
   * **非当前 vault 的记录到此为止**：别的 vault 的终态 MUST NOT 关掉当前轮的闸门、清接管
   * 标志或碰 DOM（那会让当前轮的分片被「轮次已关」丢弃）。
   */
  function projectActivity(vault: string, event: VaultActivityEvent, prev: ActivityState): void {
    if (vault !== currentVault) return;
    const next = activity.of(vault);
    // 世代只由**事件**推进：进入快照是快照自身的回填，不是新事件，不能作废自己这一代。
    // **终态一律推进**（即使相位已经是 idle）：拒绝回滚会先把相位收回 idle，紧随的终态因此
    // 是 idle → idle——只按「相位变化」推进的话，在途的旧快照会穿过世代闸复活已失效的重试
    // 动作（重试 change 的 F5「延迟快照·终态后」现场，本 change 的回滚触发了它）。
    if (
      event.type !== "enter_snapshot" &&
      (next.phase !== prev.phase || event.type === "terminal")
    ) {
      phaseEpoch += 1;
    }
    switch (event.type) {
      case "turn_started":
        // 新一轮前清 stale（change fix-harness-approval-visibility-nov23 design §3.3）：上一相位
        // 为空闲时，上一视图遗留的待决项不得随新一轮复活（覆盖「旧快照缺在途读数、带待决卡、
        // 相位 idle」的反例）。清 stale 必须在闸门打开之前；已处于处理中的轮次（如重复的
        // auto_turn_started）MUST NOT 清合法待批。
        if (prev.phase === "idle") withdrawPendingApprovals("stale");
        turnOpen = true;
        midTakeover = false;
        break;
      case "terminal":
        // 进入快照可能失败或被取代。当前会话已有新结果时，重开应能读掉这次结果；
        // 停止不是新结果，不能借此把尚未显示的旧回复当作已读。
        if (event.kind !== "aborted") awaitingLiveTranscript = false;
        turnOpen = false;
        midTakeover = false;
        break;
      case "displayed":
        acknowledgeDisplayedSession();
        break;
      case "enter_snapshot":
        // 判据与模型同源（`enterSnapshotApplies`）：被丢弃的快照 MUST NOT 碰闸门与标志。
        if (enterSnapshotApplies(prev, event)) {
          turnOpen = event.inFlight;
          midTakeover = event.inFlight;
          if (event.inFlight) stageWaiting = false;
        }
        break;
      case "reset_view":
        // 换会话：这不算「一轮内容的结束」，但它之后不会再有本轮的增量——闸门必须收口，
        // 否则迟到的分片会重新进消息流（M374「复活」现场）。接管标志一并清（那一轮已不在
        // 本视图的作用域里）。动作清除：旧动作不能留在新相位里冒充入口；需要保留时由随后的
        // 快照 `retry` 重建（thread_failed / vision 拒绝）。
        removeRetryActions();
        turnOpen = false;
        midTakeover = false;
        break;
      default:
        break;
    }
    renderActivity();
  }

  /** 记账 + 投影（当前 vault 的活动事件走这条；跨 vault 的事件只经 `accountActivity`）。 */
  function dispatchActivity(vault: string | null, event: VaultActivityEvent): void {
    if (vault === null) return;
    projectActivity(vault, event, accountActivity(vault, event));
  }

  /** 本地发送的乐观起点：store 捕获 before + 记录版本（撤销只撤这一步），视图照常开闸。 */
  function beginSendActivity(vault: string): ActivityToken {
    const prev = activity.of(vault);
    const token = activity.beginSend(vault);
    projectActivity(vault, { type: "turn_started" }, prev);
    return token;
  }

  /**
   * 布局落定信号（change extend-harness-activity-across-vaults-nov23 design §4.4）：装配层的
   * `applyStoredLayout` 在**两条分支**末尾（`applySplitChrome` / `syncActiveDocument` 之后）
   * 都调用它——「有 harness pane」与「没有 harness pane」都是布局已落定的事实。
   *
   * 幂等：重复 `true` 只重复一次已读清算（未读已是 null 时无副作用），重复 `false` 只置门。
   * 为真时对当前 vault 派发 `displayed`（已读的入口之一；另一条是用户打开面板 / 挂载）。
   */
  function paneSettled(present: boolean): void {
    panePresent = present;
    if (present) dispatchActivity(currentVault, { type: "displayed" });
  }

  /**
   * 当前 vault 的活动记录（**渲染读**）：标题栏钮与发送钮都从这里取，MUST NOT 各判一份。
   * 未装载 vault 时返回初始态（面板在装载前也可能被挂载 / 重绘）。
   */
  function currentActivity(): ActivityState {
    return currentVault === null ? INITIAL_ACTIVITY : activity.of(currentVault);
  }

  /**
   * 把当前 vault 的记录投影成相位与三态。相位只在**与上次投影不同**时重落 DOM（换 vault 后
   * 目标 vault 的记录可能仍是在途——发送钮要呈停止态，见 spec「跨 vault 往返仍在途不呈空闲」）；
   * 三态每次重施加（幂等，跃迁可能只发生在未读一维上）。
   */
  function renderActivity(): void {
    const state = currentActivity();
    if (state.phase !== renderedPhase) {
      renderedPhase = state.phase;
      applySendPhase(state.phase);
    }
    applyActivityBadge();
    // 撤回钮的可用性跟相位走：在途 / 停止中置灰（要先停止本轮），回到 idle 立即恢复。
    syncWithdrawButton();
  }

  /**
   * 标题栏状态的**唯一写点**（change add-harness-activity-presence §3 / 任务 3.4；
   * change fix-harness-approval-visibility-nov23 起同时写段状态词）：
   * 状态点、toggle 状态文本与悬停提示、标题栏段状态词都由这一个函数施加，别处只读它。
   *
   * 三态 = 空闲 / 在途 / 有未读结果；未读再按终态种类分「回复」与「失败」两档形状
   * （形状承载语义、颜色只做增强，eink 因此自然成立）。相位优先：在途时即便有残留未读也
   * 只报在途——用户此刻要看的是「还在跑」。运行中且有待决批准项时改读 D416「等待批准」
   * （判据只来自 [`hasPendingApprovals`]，与阶段行同源）。
   *
   * **承载**（真机 252 首跑的教训 + fix-harness-approval-visibility-nov23 design §3.1）：
   * - `data-activity` → 状态点的形状（CSS 的唯一输入；待批是在途的一种，不新增第四态）；
   * - `activityStatus`（`aria-describedby` 指向的视觉隐藏文本）→ 读屏描述与
   *   `aria-live="polite"` 播报；
   * - `title`（悬停提示）→ **AX 通道上唯一读得到的那个**。WKWebView 把 `<button>` 当叶子
   *   节点，嵌在钮内的状态文本不进 AX 树；`aria-describedby` 只进 AXDescription，KimiCU 的
   *   dump 不打印（它打印的是 `help=`，来源就是 `title`）。因此状态同时写进悬停提示——对拿
   *   鼠标的人也是唯一能看到的一句说明（6px 的点只有形状没有文字）；
   * - `segStatus`（标题栏 harness 段内的可见状态词）→ 面板打开时 toggle 被退让条款隐藏，
   *   段是滚动区外的唯一承载；与 toggle **互斥可见**，同一时刻只有一个 live 区域在场。
   *   状态词只在待批键（D416）上显示，其余状态隐藏（`[hidden]` 零像素）。
   *
   * **幂等播报**：`activityStatus` / `segStatus` 写文本前先比较旧值，相同不写——同一待批集合
   * 期间的重复投递 / 工具行更新 / 流式分片不得触发重复播报（文本值不变即不重播）。
   */
  function applyActivityBadge(): void {
    const state = toggleReading();
    toggleButton.dataset.activity = activityKind(state);
    const key = activityStatusKey(state, hasPendingApprovals());
    const status = key === null ? "" : t(key);
    if (activityStatus.textContent !== status) activityStatus.textContent = status;
    // 空闲态悬停提示逐字等于 D327（既有口径逐字节不变）；有态时在同一句后追加状态词。
    toggleButton.title = status === "" ? t("D327") : `${t("D327")} · ${status}`;
    // 段状态词复用同一状态词（D416 同一串，不另立同文键）：只有待批键可见。
    const segWord = key === "D416" ? status : "";
    if (segStatus.textContent !== segWord) segStatus.textContent = segWord;
    const hideSeg = segWord === "";
    if (segStatus.hidden !== hideSeg) segStatus.hidden = hideSeg;
    // 进展条的「本轮在跑」判据与徽标同源（相位）：相位变化 / 待批变化时同步重绘进展条。
    renderTaskArea();
  }

  /** 待批判据的**唯一实现**：集合非空即待批。MUST NOT 在别处再写 `pendingApprovals.size > 0`，
   *  也 MUST NOT 引入与集合并行的本地布尔标志（design §3.3）。 */
  function hasPendingApprovals(): boolean {
    return pendingApprovals.size > 0;
  }

  /** 待决集合变化后的唯一重施入口（design §3.3）：阶段行 + 标题栏两承载。相位空闲时阶段行
   *  是隐藏的（`applySendPhase` 只在 running 时写过它），跳过；标题栏无条件重绘（idle 下按
   *  未读档呈现，恰好覆盖终态撤卡后的收口）。 */
  function refreshApprovalSignal(): void {
    if (currentActivity().phase !== "idle") applyStage();
    applyActivityBadge();
  }

  /** 阶段文案的唯一 DOM 写点：只换文本，不触发布局、置尾或贴底。优先级由纯模型
   *  [`progressTailView`] 单点给出：停止中 > 等待批准 > 中途接管 > 等待响应 / 生成中。 */
  function applyStage(): void {
    const view = progressTailView({
      phase: currentActivity().phase,
      pending: hasPendingApprovals(),
      stageWaiting,
      midTakeover,
    });
    const text = t(view.copyKey);
    if (stageLine.textContent !== text) stageLine.textContent = text;
  }

  /** 首个 reasoning / tool / text 任一有效产出都离开等待；流式路径只重施文案。 */
  function markAssistantOutputStarted(): void {
    if (!stageWaiting) return;
    stageWaiting = false;
    if (currentActivity().phase !== "idle") applyStage();
  }

  // 停止钮（change add-harness-steer-message-dec06）：发送钮不再承担停止——停止是这一颗钮的
  // 唯一职责。状态机先行（running → stopping，挡连点），再调停止钩子。
  // 记录记到**点击时的 vault**（停止钮在面板内，只可能是当前 vault；定格是为了把迟到的
  // 拒绝回包收口到发起停止的那一轮，见 §6.4）。
  stopButton.addEventListener("click", () => {
    if (currentActivity().phase !== "running") return;
    dispatchActivity(currentVault, { type: "stop_clicked" });
    stopHandler?.();
  });

  /** 消息复制源（单一真源纪律）：渲染时就地把源文本挂到消息元素——agent = 模型原始输出
   *  （Markdown 源），用户 = 发送前原始输入（序列化文本）；复制只从这里取，复制出的因此
   *  绝不是渲染后 HTML。 */
  const copySources = new WeakMap<HTMLElement, string>();

  function createCopyIcon(): SVGSVGElement {
    const icon = document.createElementNS(SVG_NS, "svg");
    icon.setAttribute("width", "14");
    icon.setAttribute("height", "14");
    icon.setAttribute("viewBox", "0 0 14 14");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.2");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    const front = document.createElementNS(SVG_NS, "rect");
    front.setAttribute("x", "4.5");
    front.setAttribute("y", "4.5");
    front.setAttribute("width", "7");
    front.setAttribute("height", "7");
    front.setAttribute("rx", "1");
    const back = document.createElementNS(SVG_NS, "path");
    back.setAttribute("d", "M3.5 9.5h-1a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v1");
    icon.append(back, front);
    return icon;
  }

  /** 消息底部操作行里的复制钮：点击写剪贴板，成功把钮面就地换成 ✓ 反馈（约 1.5s 消退，D380）。
   *  显隐由操作行整体承担（最新一轮常驻、更早消息 hover / 键盘聚焦显形），钮自身不再 hover 显现。 */
  function attachCopyButton(el: HTMLElement, source: string): void {
    copySources.set(el, source);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lumir-hp-copy";
    btn.setAttribute("aria-label", t("D379"));
    btn.append(createCopyIcon());
    let revertTimer: number | undefined;
    btn.addEventListener("click", () => {
      const text = copySources.get(el);
      if (text === undefined) return;
      navigator.clipboard.writeText(text).then(() => {
        window.clearTimeout(revertTimer);
        btn.textContent = t("D380");
        btn.classList.add("is-copied");
        revertTimer = window.setTimeout(() => {
          btn.replaceChildren(createCopyIcon());
          btn.classList.remove("is-copied");
        }, 1500);
      }).catch(() => {}); // 剪贴板不可用：钮面不动，不伪造成功反馈。
    });
    ensureMessageActions(el).append(btn);
  }

  // ── 撤回最近一条用户消息（change add-harness-message-withdraw-nov26；
  //    clarify-harness-withdraw-scope-nov27 补入口图标、完整后果提示与预览）──────────────
  /** 预览目标：最后一条用户消息 + transcript 中其后的全部内容节点（该轮的回答 / 工具块 /
   *  错误行）。进度行与空态提示不属于将被移除的内容，跳过。
   *
   *  **尾部后台通知 = 不预览**（K3 终审 P2-2）：目标之后存在 `.lumir-hp-notice` 时，后端会以
   *  `harness_withdraw_tail_notice` 拒绝整个撤回（`harness.rs` 对目标后的 user 项检查，含
   *  blocked / 触顶分支与自动唤醒通知）。这种通知不是「将消失的内容」——此时返回空表，MUST
   *  NOT 只把通知排除出虚线框后继续暗示其余内容会撤回。撤回动作与后端错误语义不变，由用户
   *  点击后看到既有错误行。 */
  function withdrawPreviewTargets(): HTMLElement[] {
    const host = lastUserMessageEl;
    if (host === null || !transcript.contains(host)) return [];
    const targets: HTMLElement[] = [host];
    for (let node = host.nextElementSibling; node !== null; node = node.nextElementSibling) {
      if (node === progress || node === emptyHint) continue;
      if (!(node instanceof HTMLElement)) continue;
      if (node.classList.contains("lumir-hp-notice")) return [];
      targets.push(node);
    }
    return targets;
  }

  /** 按两个激活源重算预览：任一仍成立就保持 / 建立，两个都退出才清。在途 / 不可撤回 /
   *  目标不可预览（尾部通知）时不标——此时点击也只会得到既有拒绝或「先停止」的提示。 */
  function updateWithdrawPreview(): void {
    if (!withdrawPreviewPointer && !withdrawPreviewFocus) {
      clearWithdrawPreview();
      return;
    }
    if (withdrawPreviewActive || !withdrawable) return;
    if (withdrawButtonEl === null || withdrawButtonEl.disabled) return;
    const targets = withdrawPreviewTargets();
    if (targets.length === 0) return;
    withdrawPreviewEls = targets;
    withdrawPreviewActive = true;
    for (const el of targets) el.classList.add("is-withdraw-preview");
    // 预览也是 Escape 的一层：清预览只关这一层，面板与其它浮层不动。
    registerEscapeLayer("harness-withdraw-preview", clearWithdrawPreview, "popup", "harness");
  }

  /** 强制清除预览（幂等）：Escape / 在途变化 / 视图换代 / 面板摘除 / 撤回动作开始 / 通知追加
   *  都走这一条出口。两个激活源一并复位——此后要重新悬停或聚焦才会再次出现。 */
  function clearWithdrawPreview(): void {
    withdrawPreviewPointer = false;
    withdrawPreviewFocus = false;
    if (!withdrawPreviewActive) return;
    withdrawPreviewActive = false;
    for (const el of withdrawPreviewEls) el.classList.remove("is-withdraw-preview");
    withdrawPreviewEls = [];
    unregisterEscapeLayer("harness-withdraw-preview");
  }

  /** 撤回钮与确认条的重施（相位 / 可撤回性 / 最后一条用户消息变化时调用）。
   *  `renderActivity` 会被每个流式分片走到——已有钮且宿主未变时只更新可用性，MUST NOT 重建。 */
  function syncWithdrawButton(): void {
    // 宿主改名（新用户消息 / steer 批次首条 / 回滚）时操作行常驻判定随之更新——所有
    // lastUserMessageEl 变更点都经这里（syncLatestRound 的唯一调用面之一）。
    syncLatestRound();
    const host = withdrawable ? lastUserMessageEl : null;
    if (host === null) {
      clearWithdrawPreview();
      withdrawButtonEl?.remove();
      withdrawButtonEl = null;
      dismissWithdrawConfirm();
      return;
    }
    const busy = currentActivity().phase !== "idle" || withdrawInFlight;
    // 撤回钮挂在消息底部操作行（时间 + 复制之后），不再直接挂消息根。
    const actions = ensureMessageActions(host);
    if (withdrawButtonEl !== null && withdrawButtonEl.parentElement === actions) {
      // 在途 / 撤回命令在飞：预览先撤（按钮此刻也点不动）。
      if (busy) clearWithdrawPreview();
      if (withdrawButtonEl.disabled !== busy) {
        withdrawButtonEl.disabled = busy;
        withdrawButtonEl.title = busy ? t("D1053") : t("D1089");
      }
      return;
    }
    clearWithdrawPreview();
    withdrawButtonEl?.remove();
    withdrawButtonEl = null;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lumir-hp-withdraw";
    btn.setAttribute("aria-label", t("D1052"));
    // 小型撤销图标（change clarify-harness-withdraw-scope-nov27）：可见文字退场，图标
    // aria-hidden；后果说明走 title（AX 通道上的 help=），读屏名只报动作。
    // glyph 与待注入撤回钮共用 [`createWithdrawIcon`] 一处。
    btn.append(createWithdrawIcon());
    btn.disabled = busy;
    btn.title = busy ? t("D1053") : t("D1089");
    btn.addEventListener("pointerenter", () => {
      withdrawPreviewPointer = true;
      updateWithdrawPreview();
    });
    btn.addEventListener("pointerleave", () => {
      withdrawPreviewPointer = false;
      updateWithdrawPreview();
    });
    btn.addEventListener("focus", () => {
      withdrawPreviewFocus = true;
      updateWithdrawPreview();
    });
    btn.addEventListener("blur", () => {
      withdrawPreviewFocus = false;
      updateWithdrawPreview();
    });
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (currentActivity().phase !== "idle") {
        deps.toast(t("D1053"));
        return;
      }
      void withdrawTurn(false);
    });
    actions.append(btn);
    withdrawButtonEl = btn;
  }

  function dismissWithdrawConfirm(): void {
    withdrawConfirmEl?.remove();
    withdrawConfirmEl = null;
  }

  /** 撤回（两段式）：`confirmed=false` 先问后端本轮有没有工具；有则出确认条，无则直接执行。 */
  async function withdrawTurn(confirmed: boolean): Promise<void> {
    if (withdrawInFlight) return;
    // 动作一开始就撤预览：async 往返期间不再声称「这些还在」，也避免高亮残留到回执落地。
    clearWithdrawPreview();
    const actionVault = currentVault;
    const actionToken = viewGeneration;
    // 旧会话身份在**发起时**定格：回执落地时水位可能已被 B 的事件推进，退役必须只针对旧值。
    const previousToken = sessionTokens.watermark(actionVault);
    withdrawInFlight = true;
    adoptWindow = true;
    syncWithdrawButton();
    let info: SessionWithdrawInfo | null = null;
    try {
      const outcome = await harnessWithdraw(confirmed);
      if (actionVault !== currentVault || actionToken !== viewGeneration) return;
      if (outcome.needs_confirmation) {
        showWithdrawConfirm(outcome.tool_names);
        return;
      }
      info = outcome.info ?? null;
    } catch (e) {
      if (actionVault !== currentVault || actionToken !== viewGeneration) return;
      dismissWithdrawConfirm();
      appendError(() => t("D348", { message: errorText(e) }));
      return;
    } finally {
      withdrawInFlight = false;
      adoptWindow = false;
      syncWithdrawButton();
    }
    if (info !== null) applyWithdraw(info, actionVault, previousToken);
  }

  /** 确认条上的工具名（`{tools}` 的重取素材；语言切换不重算工具清单本身）。 */
  let withdrawConfirmTools: readonly string[] = [];

  function relabelWithdrawConfirm(row: HTMLElement): void {
    const note = row.querySelector(".lumir-hp-withdraw-note");
    if (note !== null) {
      const separator = "、"; // i18n-exempt: glyph（顿号是标点分隔符，不是文案；英文档用逗号）
      note.textContent = t("D1054", {
        tools: withdrawConfirmTools.join(currentLanguage() === "zh" ? separator : ", "),
      });
    }
    const yes = row.querySelector(".lumir-hp-withdraw-yes");
    if (yes !== null) yes.textContent = t("D1055");
    const no = row.querySelector(".lumir-hp-withdraw-no");
    if (no !== null) no.textContent = t("D136");
  }

  /** 工具确认条：插在最后一条用户消息下方，列出本轮已执行的工具（副作用不回滚）。 */
  function showWithdrawConfirm(toolNames: readonly string[]): void {
    dismissWithdrawConfirm();
    clearWithdrawPreview();
    const host = lastUserMessageEl;
    if (host === null) return;
    withdrawConfirmTools = toolNames;
    const row = document.createElement("div");
    row.className = "lumir-hp-withdraw-confirm";
    const note = document.createElement("span");
    note.className = "lumir-hp-withdraw-note";
    const separator = "、"; // i18n-exempt: glyph（顿号是标点分隔符，不是文案；英文档用逗号）
    note.textContent = t("D1054", {
      tools: toolNames.join(currentLanguage() === "zh" ? separator : ", "),
    });
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "lumir-hp-withdraw-yes";
    yes.textContent = t("D1055");
    const no = document.createElement("button");
    no.type = "button";
    no.className = "lumir-hp-withdraw-no";
    no.textContent = t("D136");
    yes.addEventListener("click", (event) => {
      event.stopPropagation();
      dismissWithdrawConfirm();
      void withdrawTurn(true);
    });
    no.addEventListener("click", (event) => {
      event.stopPropagation();
      dismissWithdrawConfirm();
    });
    row.append(note, yes, no);
    host.insertAdjacentElement("afterend", row);
    withdrawConfirmEl = row;
  }

  /** 撤回成功：重放 B 的面板、换持久化身份、把被撤回的原文交回 composer。
   *  `previousToken` = 撤回发起时捕获的旧会话身份（同 `resetPersistenceView`：在途期间 B 的
   *  事件可能已把水位推进到新 token，MUST NOT 退役它）。 */
  function applyWithdraw(
    info: SessionWithdrawInfo,
    actionVault: string | null,
    previousToken: number | null,
  ): void {
    sessionTokens.retire(actionVault, previousToken);
    sessionTokens.adopt(actionVault, persistenceSessionTokenOf(info.session_token));
    // 撤回把视图会话换成 fork：旧令牌已退役，账本丢弃它，视图改认 fork。
    if (previousToken !== null) sessionBook.drop(previousToken);
    setViewToken(persistenceSessionTokenOf(info.session_token));
    persistenceSnapshotSeq += 1;
    resetView({ clearActivityFor: actionVault });
    preserveComposerAcrossSessionSwitch();
    historyStickyShown.delete(currentVault ?? "");
    hidePersistenceLine();
    fetchPersistenceSnapshot();
    // 撤回得到的是 fork 会话 B（从留存文件重建、尚未起任何轮次）：不会是仍在运行的会话，
    // 回执也没有 in_flight——不传 keepTailOpen，尾段照常收口。
    renderSnapshotMessages(Array.isArray(info.messages) ? info.messages : []);
    firstUserText = info.first_user_text ?? null;
    sessionTitle = info.title ?? null;
    applySessionName();
    follow.jumpToBottom();
    refreshThinkingState();
    refreshUsageState();
    refreshTaskState();
    fetchActivitySnapshot();
    withdrawable = false;
    syncWithdrawButton();
    const restored = composerContentFromMessage(info.withdrawn.text, info.withdrawn.skills);
    resetComposer(mergeWithdrawnComposerContent(restored, composerContentOf(composerView.state)));
    markDraft();
    composerView.focus();
    deps.toast(t("D1056"));
  }

  // ── transcript 追加 ──────────────────────────────────────────────────────
  // 滚动位只有两个出口（M644，design §3.1 的分流表，MUST NOT 出现第三类）：
  //   - 内容增长 → `follow.contentGrew()`（following 贴底、detached 只更新未读）；
  //   - 强制回底白名单（发送消息 / 快照重建 / 恢复会话 / 重新打开面板）→ `follow.jumpToBottom()`。

  function ensureTailLast(): void {
    if (progress.hidden) return;
    if (progress.parentElement !== transcript || transcript.lastElementChild !== progress) {
      transcript.append(progress);
    }
  }

  /** transcript 顶层追加的唯一入口；运行时兜底覆盖绕过本 helper 的追加。 */
  function appendTranscriptNode(node: Node): void {
    transcript.append(node);
    ensureTailLast();
  }

  const transcriptTailObserver = new MutationObserver((records) => {
    if (!records.some((record) => record.addedNodes.length > 0)) return;
    ensureTailLast();
  });
  transcriptTailObserver.observe(transcript, { childList: true });

  function transcriptHasContent(): boolean {
    return Array.from(transcript.children).some((el) => el !== progress && el !== emptyHint);
  }

  function syncEmptyHint(): void {
    const hasContent = transcriptHasContent();
    if (!hasContent && !transcript.contains(emptyHint)) appendTranscriptNode(emptyHint);
    else if (hasContent && transcript.contains(emptyHint)) emptyHint.remove();
  }

  // ── 消息 meta 行（M351，design §3.1/§4）：顶部 who（只留角色）+ 底部操作行（时间 / 动作 / 终态词）──
  //    change move-harness-message-actions-dec16：时间读数从 who 行移到底部操作行；who 行只留角色。
  /** 建 who 行：只含角色 span（时间读数见底部操作行，不再与角色同行）。 */
  function createWhoLine(role: "user" | "assistant"): HTMLElement {
    const who = document.createElement("div");
    who.className = "lumir-hp-who";
    who.dataset.role = role;
    const roleEl = document.createElement("span");
    roleEl.className = "lumir-hp-role";
    roleEl.textContent = t(role === "user" ? "D385" : "D386");
    who.append(roleEl);
    return who;
  }

  /** 消息时刻（at = ms；null = 无戳）的唯一落点：写在消息根 dataset 上。操作行要到终态才建、
   *  流式期间不渲染；消息摘录的 at 仍须在流式期可归属，因此时刻不等于 when 节点。when 节点
   *  从这份数据生成，data-ts 也供 30s 刷新与既有选择器读回。 */
  function stampMessageMoment(el: HTMLElement, at: number | null): void {
    if (at === null) {
      delete el.dataset.msgTs;
      return;
    }
    el.dataset.msgTs = String(at);
  }

  /** 操作行时间读数的文本：绝对时刻（见 [`messageClock`]），live / restored 同一形态；
   *  live / restored 两种来源不再区分（不记来源标记）。 */
  function whenLabelOf(at: number, now: number): string {
    return messageClock(at, now);
  }

  function messageActionsOf(el: HTMLElement): HTMLElement | null {
    return el.querySelector<HTMLElement>(":scope > .lumir-hp-msg-actions");
  }

  /** 取 / 建消息底部操作行并置尾（恢复路径的工具块可能在操作行建成之后才追加进消息——每次取
   *  都置尾，保证操作行始终是消息的最后一项）。when 从消息根的 msgTs 生成；无戳不建 when。 */
  function ensureMessageActions(el: HTMLElement): HTMLElement {
    let actions = messageActionsOf(el);
    if (actions === null) {
      actions = document.createElement("div");
      actions.className = "lumir-hp-msg-actions";
      const rawTs = el.dataset.msgTs;
      if (rawTs !== undefined) {
        const at = Number(rawTs);
        if (Number.isFinite(at)) {
          const when = document.createElement("span");
          when.className = "lumir-hp-when";
          when.dataset.ts = rawTs;
          when.textContent = whenLabelOf(at, Date.now());
          actions.append(when);
        }
      }
    }
    el.append(actions);
    return actions;
  }

  /** 终态标注（已停止 / 未完成 / 已按你的消息转向）并入操作行：紧跟时间节点之后、动作按钮之前
   *  （同一行）。既有标注文案与判定语义不变，只改落位。 */
  function appendMessageStatus(el: HTMLElement, mark: HTMLElement): void {
    const actions = ensureMessageActions(el);
    const when = actions.querySelector<HTMLElement>(":scope > .lumir-hp-when");
    if (when !== null) when.after(mark);
    else actions.prepend(mark);
  }

  /** 「最新一轮」= 最后一条用户消息（lastUserMessageEl；不在树中则回落到最后一条非待注入的
   *  用户消息）及其后的全部消息。只有这一轮的操作行常驻；其余靠 hover / 键盘焦点显形。
   *  判定唯一写点：CSS 只读 `is-latest-round`，MUST NOT 另存一份状态。 */
  function syncLatestRound(): void {
    const messages = Array.from(transcript.querySelectorAll<HTMLElement>(".lumir-hp-msg"));
    let anchor = -1;
    if (lastUserMessageEl !== null && transcript.contains(lastUserMessageEl)) {
      anchor = messages.indexOf(lastUserMessageEl);
    }
    if (anchor < 0) {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const el = messages[i];
        if (el.classList.contains("lumir-hp-msg-user") && !el.classList.contains("is-pending-steer")) {
          anchor = i;
          break;
        }
      }
    }
    for (let i = 0; i < messages.length; i += 1) {
      messages[i].classList.toggle("is-latest-round", anchor >= 0 && i >= anchor);
    }
  }

  /** who/when 重绘共用出口：30s 定时器与 applyLabels（语言切换）都走这里——角色名随语言、
   *  操作行的 when 随时间与语言重算（读数形态按 dataset 里那份读回，不重算——M460）；消息正文不改写。 */
  function refreshWhoLines(): void {
    const now = Date.now();
    for (const who of transcript.querySelectorAll<HTMLElement>(".lumir-hp-who")) {
      const roleEl = who.querySelector(".lumir-hp-role");
      if (roleEl !== null) roleEl.textContent = t(who.dataset.role === "user" ? "D385" : "D386");
    }
    for (const when of transcript.querySelectorAll<HTMLElement>(".lumir-hp-msg-actions > .lumir-hp-when")) {
      if (when.dataset.ts !== undefined) {
        when.textContent = whenLabelOf(Number(when.dataset.ts), now);
      }
    }
    // 批准决策记录的相对时间戳同口径（M384）：30s 定时器驱动，与操作行的 when 一致重算。
    for (const rec of decidedApprovals.values()) {
      rec.whenEl.textContent = `· ${relativeWhen(rec.ts, now)}`;
    }
  }

  /**
   * 用户消息同构沉淀（add-harness-quote-cards spec「发送后同构沉淀」）：卡片与问题段落
   * 按交错顺序上下排布，卡片无 ×、可点击跳回（QC3 注册处理器后生效）。空段落不渲染
   * （序列化也不产出，视觉与数据同形）。source = 发送前原始输入（序列化文本）——
   * 复制钮的源，非渲染后 HTML。at = 消息时间戳（缺 ts 传 null：不显示 when）。
   * M351：结构 = who 行 + body 体（气泡样式挂 body，design §3.1）。
   */
  function appendUserMessage(
    blocks: readonly ComposerBlock[],
    source: string,
    at: number | null,
  ): HTMLElement {
    collapseTools(); // 新用户消息 = 上一轮终态（幂等，无在途块时无操作）
    const el = document.createElement("div");
    el.className = "lumir-hp-msg lumir-hp-msg-user";
    stampMessageMoment(el, at);
    el.append(createWhoLine("user"));
    const body = document.createElement("div");
    body.className = "lumir-hp-body";
    // 编号一次算出（与 composer 侧同源）：transcript 上每条消息各按自己的图序显示编号——
    // 消息发出即冻结其图序（change composer-image-mention design §6）。
    const ordinals = imageOrdinals(blocks);
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (block.kind !== "paragraph") {
        body.append(createCardEl(block.card, "transcript", ordinals.get(index) ?? null));
      } else if (block.text !== "") {
        const p = document.createElement("div");
        p.className = "lumir-hp-qtext";
        p.textContent = block.text;
        body.append(p);
      }
    }
    if (body.childElementCount === 0) {
      // 全空消息（理论路径：快照里全是空段落）——沉淀一条空泡，与 Rust 侧留存记录一致。
      body.textContent = "";
    }
    el.append(body);
    ensureMessageActions(el);
    if (source !== "") attachCopyButton(el, source);
    appendTranscriptNode(el);
    syncEmptyHint();
    follow.jumpToBottom(); // 分流表 #1：用户发送 = 白名单动作，新消息必须在眼前
    // 撤回钮只挂最后一条用户消息（每来一条用户消息就搬家一次，重放路径同样收敛到最后一条）。
    lastUserMessageEl = el;
    syncWithdrawButton();
    syncLatestRound();
    // 元素即回滚把手：发送被同步拒绝时只撤这一条（`rollbackRejectedSend`），不碰历史。
    return el;
  }

  // ── 运行中消息注入（steer，change add-harness-steer-message-dec06）──────────────────
  /** 待注入气泡的两张索引：`request_id` → 元素（回执 / `steer_queued` 事件绑定 `steer_id` 用）、
   *  `steer_id` → 元素（`steer_consumed` 事件转普通用户气泡用）。清面 / 换会话时一并清空。 */
  const pendingSteerByRequest = new Map<string, HTMLElement>();
  const pendingSteerById = new Map<number, HTMLElement>();
  /** 本轮有 steer 被消费、但本视图没有对应气泡（webview 重载 / 中途接管）⇒ 终态按后端快照对账。 */
  let steerReconcileNeeded = false;
  /** 进程内单调的 `request_id`（幂等键；同一 id 重复到达后端只入队一次）。 */
  let steerRequestSeq = 0;

  function nextSteerRequestId(): string {
    steerRequestSeq += 1;
    return `steer-${Date.now().toString(36)}-${steerRequestSeq}`;
  }

  /** 撤回钮的 12px 撤销图标（`syncWithdrawButton` 与待注入撤回钮共用同一枚 glyph）。 */
  function createWithdrawIcon(): SVGSVGElement {
    const icon = document.createElementNS(SVG_NS, "svg");
    icon.setAttribute("width", "12");
    icon.setAttribute("height", "12");
    icon.setAttribute("viewBox", "0 0 12 12");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.4");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    const head = document.createElementNS(SVG_NS, "path");
    head.setAttribute("d", "M4.5 2.5 2 5l2.5 2.5");
    const tail = document.createElementNS(SVG_NS, "path");
    tail.setAttribute("d", "M2 5h5a3 3 0 0 1 0 6H4");
    icon.append(head, tail);
    return icon;
  }

  /**
   * 待注入气泡（design §4.3）：与普通用户气泡**同骨架**，文字色降到次级（text-3 档），
   * MUST NOT 加边框或底色（避免与错误态混淆）；气泡下方一条 meta 行（D1132）+ 撤回钮
   * （沿用既有撤回钮形态，悬停或键盘聚焦才显形；读屏名 D1133）。
   *
   * **不动 `lastUserMessageEl` / `withdrawable`**：这条消息还没进会话，撤回入口仍属上一条
   * 交互用户消息（design §3：撤回目标不变）。
   */
  function appendPendingSteerBubble(
    blocks: readonly ComposerBlock[],
    source: string,
    at: number | null,
  ): HTMLElement {
    const el = document.createElement("div");
    el.className = "lumir-hp-msg lumir-hp-msg-user is-pending-steer";
    stampMessageMoment(el, at);
    el.append(createWhoLine("user"));
    const body = document.createElement("div");
    body.className = "lumir-hp-body";
    const ordinals = imageOrdinals(blocks);
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (block.kind !== "paragraph") {
        body.append(createCardEl(block.card, "transcript", ordinals.get(index) ?? null));
      } else if (block.text !== "") {
        const p = document.createElement("div");
        p.className = "lumir-hp-qtext";
        p.textContent = block.text;
        body.append(p);
      }
    }
    if (body.childElementCount === 0) body.textContent = "";
    el.append(body);
    const meta = document.createElement("div");
    meta.className = "lumir-hp-pending-meta";
    const metaText = document.createElement("span");
    metaText.className = "lumir-hp-pending-text";
    metaText.textContent = t("D1132");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "lumir-hp-withdraw lumir-hp-steer-cancel";
    cancel.setAttribute("aria-label", t("D1133"));
    cancel.title = t("D1133");
    cancel.append(createWithdrawIcon());
    // `steer_id` 到位之前点不动（后端按 id 撤回；回执 / `steer_queued` 事件任一到即解除）。
    cancel.disabled = true;
    cancel.addEventListener("click", (event) => {
      event.stopPropagation();
      void cancelPendingSteer(el);
    });
    meta.append(metaText, cancel);
    el.append(meta);
    ensureMessageActions(el);
    if (source !== "") attachCopyButton(el, source);
    appendTranscriptNode(el);
    syncEmptyHint();
    syncLatestRound();
    return el;
  }

  /** 把后端给的 `steer_id` 绑到气泡上（撤回钮随之可点）。幂等。 */
  function bindPendingSteerId(el: HTMLElement, steerId: number): void {
    if (!Number.isFinite(steerId) || steerId <= 0) return;
    el.dataset.steerId = String(steerId);
    pendingSteerById.set(steerId, el);
    const cancel = el.querySelector<HTMLButtonElement>(".lumir-hp-steer-cancel");
    if (cancel !== null) cancel.disabled = false;
  }

  /** 待注入气泡的索引清理（撤回 / 消费 / 清面共用）。 */
  function forgetPendingSteerBubble(el: HTMLElement): void {
    const requestId = el.dataset.steerRequestId;
    if (requestId !== undefined && pendingSteerByRequest.get(requestId) === el) {
      pendingSteerByRequest.delete(requestId);
    }
    const steerId = el.dataset.steerId;
    if (steerId !== undefined) {
      const id = Number(steerId);
      if (pendingSteerById.get(id) === el) pendingSteerById.delete(id);
    }
  }

  /** 撤回一条尚未消费的待注入消息：只从收件箱移除；原文回填 composer（合并口径
   *  `mergeRejectedComposerContent`：原文在前、当前输入在后）。回执 `null` = 收件箱里已无该条
   *  （已被消费 / 已撤回过）——目标状态已成立，无事可做、不弹错误。 */
  async function cancelPendingSteer(el: HTMLElement): Promise<void> {
    const raw = el.dataset.steerId;
    if (raw === undefined) return;
    const steerId = Number(raw);
    if (!Number.isFinite(steerId)) return;
    const actionVault = currentVault;
    const actionGeneration = viewGeneration;
    let withdrawn: WithdrawnComposer | null = null;
    try {
      withdrawn = await harnessSteerCancel(steerId);
    } catch (e) {
      if (actionVault !== currentVault || actionGeneration !== viewGeneration) return;
      appendError(() => t("D348", { message: errorText(e) }));
      return;
    }
    if (actionVault !== currentVault || actionGeneration !== viewGeneration) return;
    forgetPendingSteerBubble(el);
    el.remove();
    syncEmptyHint();
    if (withdrawn === null) return;
    const restored = composerContentFromMessage(withdrawn.text, withdrawn.skills);
    resetComposer(mergeRejectedComposerContent(restored, composerContentOf(composerView.state)));
    markDraft();
    composerView.focus();
  }

  /** 待注入气泡转普通用户气泡（`steer_consumed` / `started_new_turn` 回执的落点）：去掉
   *  「待注入」meta 行与撤回钮、去掉待注入类。**不动撤回目标**——steer 项随本轮那条交互
   *  用户消息一并移除（design §3）。 */
  function settlePendingSteerBubble(el: HTMLElement): void {
    forgetPendingSteerBubble(el);
    el.classList.remove("is-pending-steer");
    el.querySelector(".lumir-hp-pending-meta")?.remove();
    syncLatestRound();
  }

  /** 待注入气泡的文案重施（语言切换）：meta 行 + 撤回钮读屏名 / 提示。 */
  function relabelPendingSteer(el: HTMLElement): void {
    const text = el.querySelector(".lumir-hp-pending-text");
    if (text !== null) text.textContent = t("D1132");
    const cancel = el.querySelector<HTMLButtonElement>(".lumir-hp-steer-cancel");
    if (cancel !== null) {
      cancel.setAttribute("aria-label", t("D1133"));
      cancel.title = t("D1133");
    }
  }

  /** 快照 `pending_steer` 的重放（webview 重载 / 中途接管）：与乐观上屏同一套骨架。 */
  function renderPendingSteerSnapshot(raw: unknown): void {
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (typeof item !== "object" || item === null) continue;
      const pending = item as Record<string, unknown>;
      if (typeof pending.steer_id !== "number" || typeof pending.request_id !== "string") continue;
      // 已在场（同一 request_id 的乐观气泡）就不重放第二份。
      if (pendingSteerByRequest.has(pending.request_id) || pendingSteerById.has(pending.steer_id)) continue;
      const text = typeof pending.text === "string" ? pending.text : "";
      const blocks = parseQuoteMessage(text);
      const at =
        typeof pending.arrived_ts === "number" && pending.arrived_ts > 0
          ? pending.arrived_ts * 1000
          : null;
      const el = appendPendingSteerBubble(blocks, text, at);
      el.dataset.steerRequestId = pending.request_id;
      pendingSteerByRequest.set(pending.request_id, el);
      bindPendingSteerId(el, pending.steer_id);
    }
  }

  /** 被 steer 转向的半截回答的标注（design §2.4 / §5）：复用「已停止」的同一处 meta 行位与
   *  样式，只换文案——steer 是用户中途改向、本轮在同一轮内继续，不是中断用户动作；`stopped`
   *  是用户主动停止的语义，MUST NOT 用在这里（change fix-steer-mark-dec08，Alex 2026-12-08 裁决 5A）。
   *  与 [`attachStoppedMark`] 同口径：标注是界面词，随语言重取（`relabelTranscriptMarks`；
   *  Alex 2027-01-02 裁决「标注跟着语言换」）。
   *  落位跟**正文**走：插在最后一个正文段之后、其后的工具块之前——恢复路径的面板序是
   *  「assistant 行（正文 + 标注）→ 工具行」，live 一律 append 时该响应带 tool block 的现场
   *  会把标注落到已完成工具行下方（与恢复不一致）。无正文段时退回消息尾。 */
  function attachSteerInterruptedMark(el: HTMLElement): void {
    const mark = document.createElement("span");
    mark.className = "lumir-hp-stopped lumir-hp-steer-interrupted";
    mark.textContent = t("D1131");
    appendMessageStatus(el, mark);
  }

  // ── 工具调用清单（M351 还原原型屏 4 形态，design §2.4/§3.3；Alex 2026-10-06 裁决）──
  // 步骤行图标（done = ✓ / fail = ✕ / running = 脉冲点）来自 `src/tool-icon.ts`——
  // 定时任务面板复用同一份图标资源与颜色 token，这里不再自持一份。

  /** 工具行的三段式文本（M406 摘要人话化 + Alex 区分度精化，原型 .ttext）：工具名徽章
   *（mono，身份）+ 关键参数全文（mono accent，等宽完整显示命令 / 文件名）+ 可选尾注
   *（次级读数：等待批准 / 失败摘要等）。截断只落参数段（CSS ellipsis），尾注不截。 */
  /** 工具行的参数格：`args` 是**展示文本**（人话化后的参数摘要；不重写）。
   *  `targets` 是结构化参数里取到的路径目标（change harness-path-link）——只把命中目标索引的
   *  目标切成可点元素（文件走打开、目录走左栏定位，change harness-dir-link），其余文本（含同一
   *  格里的命令 / 箭头 / 截断摘要）逐字落地。 */
  function createToolText(
    name: string,
    args: string,
    tail?: string,
    targets: readonly ToolPathTarget[] = [],
  ): HTMLElement {
    const text = document.createElement("span");
    text.className = "lumir-hp-tool-text";
    const nameEl = document.createElement("span");
    nameEl.className = "lumir-hp-tool-name";
    nameEl.textContent = name;
    text.append(nameEl);
    if (args !== "") {
      const argsEl = document.createElement("span");
      argsEl.className = "lumir-hp-tool-args";
      if (targets.length === 0) {
        argsEl.textContent = args;
      } else {
        for (const segment of splitToolText(args, targets)) {
          const kind = segment.target === undefined ? null : pathKindOf(segment.target.path);
          if (segment.target !== undefined && kind !== null) {
            argsEl.append(
              createPathLinkEl(
                segment.text,
                { path: segment.target.path, kind, line: segment.target.line },
                pathLinks,
              ),
            );
          } else {
            argsEl.append(document.createTextNode(segment.text));
          }
        }
      }
      text.append(document.createTextNode(" "), argsEl);
    }
    if (tail !== undefined && tail !== "") {
      const outEl = document.createElement("span");
      outEl.className = "lumir-hp-tool-out";
      outEl.textContent = `· ${tail}`;
      text.append(document.createTextNode(" "), outEl);
    }
    return text;
  }

  /**
   * 抢占时「已完整解析、尚未执行」的 tool call 的工具行（change add-harness-steer-message-dec06，
   * Alex 2026-12-06 裁决 (b)）。
   *
   * **live 与快照恢复共用这一处**（`appendToolCall` 的 `not_run` 分支 / `appendRestoredToolRow` 的
   * `status === "not_run"` 分支）——两条渲染必须一致（REVIEW.md「恢复渲染与默认渲染一致」）。
   * 行尾注取 D1134「未执行：被你的消息打断」；`is-not-run` 与 `is-fail` / `is-done` 区分。
   */
  /** 工具行尾标「无沙箱」（change add-cli-run-sandbox-dec12 design §2a）：级别为 off 时每张 cli_run 行都带；
   *  实况（done 事件的 `sandbox` 键）与恢复（结果信封的 `sandbox` 键）同源。幂等。 */
  function markNoSandbox(row: HTMLElement): void {
    if (row.querySelector(".lumir-hp-tool-nosandbox") !== null) return;
    const host = row.querySelector(".lumir-hp-tool-text") ?? row;
    const tag = document.createElement("span");
    tag.className = "lumir-hp-tool-out lumir-hp-tool-nosandbox";
    tag.textContent = `· ${t("D1248")}`;
    host.append(document.createTextNode(" "), tag);
  }

  /** 工具行下方的审查结论行（design §6）：放行「已由审查模型放行：<理由首句>」、拒绝「审查未通过：<理由全文>」。
   *  **live 与快照恢复共用这一处**（两条渲染必须一致）；是块的附属单元（随组折叠显隐，不计入组摘要行数），
   *  不产生新的决策动作，也不改变既有排版——紧跟在工具行之后的一行次要文字。理由全文存在 dataset 里供语言切换重取。 */
  function appendReviewLine(block: ToolsBlock, row: HTMLElement, verdict: ReviewVerdict): void {
    const line = document.createElement("div");
    line.className = `lumir-hp-tool-review ${verdict.allowed ? "is-allow" : "is-deny"}`;
    line.dataset.decision = verdict.allowed ? "allow" : "deny";
    line.dataset.rationale = verdict.rationale;
    line.textContent = reviewLineText(verdict);
    line.hidden = block.collapsed;
    if (row.parentElement !== null) row.after(line);
    else block.el.append(line);
    block.extras.push(line);
  }

  function createNotRunToolRow(name: string, summary: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "lumir-hp-tool-row is-not-run";
    row.append(
      createToolIcon("fail"),
      createToolText(
        name,
        toolArgsText(name, summary),
        t("D1134"),
        toolPathTargetsOf(name, summary),
      ),
    );
    return row;
  }

  function createToolLabel(text: string): HTMLElement {
    const label = document.createElement("span");
    label.className = "lumir-hp-tool-text";
    label.textContent = text;
    return label;
  }

  /** 当前轮次的清单块（无则建）：live 路径挂在当前流式 agent 消息的**当时末尾**——
   *  即它发生的位置（段之间或消息尾）；恢复路径与 live 共用同一条流式消息机制。新文本段开出时旧块封板（sealedToolBlocks）。 */
  function ensureToolsBlock(): ToolsBlock {
    // 先把缓冲里的正文与待落位结构落进当前帧（M383：正文 chunk 的 rAF 合帧可能还没跑，
    // 而工具事件是同步处理的——不先落的话，缓冲中的正文会开新段跑到工具块之后，时序再
    // 倒置）。flush 必须在「在途块判空」**之前**：同帧 tool→think→tool 时，思考的落位会把
    // 在途块封板（placeThinkingView），TOOL2 因此开新块；判空在前的话 TOOL2 先进旧块、
    // 封板失效（r1 评审 P2）。flush 对在途块无害：无缓冲正文 / 无待落位结构时立即返回。
    flushChunks();
    if (activeTools !== null) return activeTools;
    const el = document.createElement("div");
    el.className = "lumir-hp-tools";
    // 工具块永远挂在当前 Agent 消息里（change harness-composer-and-tips-dec17）：工具先于正文到达
    // （live）或工具记录开头的恢复段，都先立一条 Agent 消息，不再有 transcript 根孤儿块。
    // live 工具先于正文到达时在此立块，取当前时刻（操作行时间读数）；恢复路径在调用前已自己立块（ts 取记录值 / 无戳）。
    ensureStreamingMessage();
    const host = streamingEl!;
    host.append(el);
    // 操作行（若已建）始终是消息的最后一项。
    const actions = messageActionsOf(host);
    if (actions !== null) host.append(actions);
    activeTools = { el, rows: [], running: null, extras: [], collapsed: false };
    // 工具块落位后，其后的正文必须开新段（留在工具块之后）——currentSeg 封在这里：
    // 不清的话下一轮正文会继续追加进工具块之前的旧段，工具行被埋回消息末尾（M374 的
    // 时序倒置在「段后还有正文」的轮次里复现）。
    currentSeg = null;
    return activeTools;
  }

  /** Web 附属单元（change compact-web-search-result-summary-nov26）：第二行是结果健康摘要 +
   *  「查看详情」，审计正文默认关闭。单元**不进** `block.rows`——组摘要只数真实工具调用，
   *  单 Web 调用因此不出摘要，两个真实调用 + 两个审计仍显示 2。 */
  function createWebAuditUnit(metadata: WebAuditMetadata): HTMLElement {
    const unit = document.createElement("div");
    unit.className = "lumir-hp-web-unit";
    const entry: WebAuditUnitEntry = { unit, metadata };
    webAuditUnits.push(entry);
    renderWebAuditUnit(entry, false);
    return unit;
  }

  /** 按已存 metadata 重渲单元（创建与语言切换共用）。`preserveOpen` 保留用户当前的详情
   *  展开态；组开合不经过本函数（只改单元的 hidden），因此不会改写各详情自身的开合。 */
  function renderWebAuditUnit(entry: WebAuditUnitEntry, preserveOpen: boolean): void {
    const open = preserveOpen && entry.unit.dataset.open === "true";
    const unit = entry.unit;
    unit.replaceChildren();
    const meta = document.createElement("div");
    meta.className = "lumir-hp-web-meta";
    const health = webHealthText(entry.metadata);
    if (health !== null) {
      const healthEl = document.createElement("span");
      healthEl.className = "lumir-hp-web-health";
      healthEl.textContent = health;
      meta.append(healthEl);
    }
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "lumir-hp-web-detail-toggle";
    toggle.setAttribute("aria-expanded", String(open));
    const more = document.createElement("span");
    more.className = "lumir-hp-tool-more";
    const label = document.createElement("span");
    label.textContent = t("D407");
    more.append(createThinkChev(), label);
    toggle.append(more);
    const body = createWebAuditBlock(entry.metadata);
    body.hidden = !open;
    toggle.addEventListener("click", () => {
      const next = body.hidden;
      body.hidden = !next;
      toggle.setAttribute("aria-expanded", String(next));
      unit.dataset.open = String(next);
      unit.classList.toggle("is-open", next);
    });
    meta.append(toggle);
    unit.append(meta, body);
    unit.dataset.open = String(open);
    unit.classList.toggle("is-open", open);
  }

  /** 审计块统一追加点：**先有工具行、再追加附属单元**，单元进 `extras`（折叠时随行显隐），
   *  不进 `rows`（不参与调用计数）。 */
  function appendWebAuditToBlock(block: ToolsBlock, audit: WebAuditMetadata): void {
    const unit = createWebAuditUnit(audit);
    unit.hidden = block.collapsed;
    block.el.append(unit);
    block.extras.push(unit);
  }

  /** 轮次终态收尾（幂等；done / aborted / error 经 finalizeStreamingMessage 共用本出口，
   *  新用户消息与恢复路径在 appendUserMessage / restoreSnapshot 各调一次）：≥2 行的块
   *  折叠为一行摘要钮（data-count 存行数，applyLabels 经 relabelToolSummaries 重渲），
   *  点击展开回看；单行块保持展开（唯一一行本身就是信息，折叠反而藏信息）。 */
  function collapseTools(): void {
    const block = activeTools;
    activeTools = null;
    if (block !== null) collapseBlock(block);
  }

  /** 折叠块里的行是否必须保持可见：运行中的 `task` 行（其运行态由 refreshTaskRow 就地维护）。 */
  function isRunningTaskRow(row: HTMLElement): boolean {
    return (
      row.classList.contains("lumir-hp-taskwrap") &&
      row.querySelector(".lumir-hp-tool-row.is-running") !== null
    );
  }

  /** 单个工具块的折叠收尾（在途块与封板块共用）。 */
  function collapseBlock(block: ToolsBlock): void {
    if (block.rows.length < 2) return;
    block.collapsed = true;
    const summary = document.createElement("button");
    summary.type = "button";
    summary.className = "lumir-hp-tool-summary";
    summary.dataset.count = String(block.rows.length);
    summary.setAttribute("aria-expanded", "false");
    const chev = document.createElementNS(SVG_NS, "svg");
    chev.setAttribute("width", "9");
    chev.setAttribute("height", "9");
    chev.setAttribute("viewBox", "0 0 10 10");
    chev.setAttribute("fill", "none");
    chev.setAttribute("stroke", "currentColor");
    chev.setAttribute("stroke-width", "1.5");
    chev.setAttribute("stroke-linecap", "round");
    chev.setAttribute("stroke-linejoin", "round");
    chev.setAttribute("aria-hidden", "true");
    const chevPath = document.createElementNS(SVG_NS, "path");
    chevPath.setAttribute("d", "M3.5 2.5 6 5l-2.5 2.5");
    chev.append(chevPath);
    summary.append(chev, createToolLabel(t("D387", { count: block.rows.length })));
    summary.addEventListener("click", () => {
      const open = summary.getAttribute("aria-expanded") !== "true";
      summary.setAttribute("aria-expanded", String(open));
      summary.classList.toggle("is-open", open);
      block.collapsed = !open;
      for (const row of block.rows) row.hidden = !open && !isRunningTaskRow(row);
      // 附属单元随组显隐；各单元自己的详情展开态由单元内部的 hidden 承担，组开合不改写它。
      for (const extra of block.extras) extra.hidden = !open;
    });
    // 运行中的 `task` 行不被折叠隐藏（M822 C2）：用户视线在对话流里，进程控制不能藏进折叠区；
    // 终态行随块折叠（结果可点开回看）。附属单元一律随块折叠（其审计本就默认关闭）。
    for (const row of block.rows) row.hidden = !isRunningTaskRow(row);
    for (const extra of block.extras) extra.hidden = true;
    block.el.prepend(summary);
  }

  /** 折叠摘要钮随语言重渲（meta chrome，与 who/when 同口径）。 */
  function relabelToolSummaries(): void {
    for (const btn of transcript.querySelectorAll<HTMLElement>(".lumir-hp-tool-summary")) {
      const label = btn.querySelector(".lumir-hp-tool-text");
      if (label !== null) label.textContent = t("D387", { count: Number(btn.dataset.count ?? "0") });
    }
    for (const tag of transcript.querySelectorAll<HTMLElement>(".lumir-hp-tool-nosandbox")) {
      tag.textContent = `· ${t("D1248")}`;
    }
    for (const line of transcript.querySelectorAll<HTMLElement>(".lumir-hp-tool-review")) {
      line.textContent = reviewLineText({
        allowed: line.dataset.decision === "allow",
        rationale: line.dataset.rationale ?? "",
      });
    }
  }

  /** Web 附属单元随语言重渲：健康摘要 / 「查看详情」/ 审计键名都重取文案，保留各详情当前
   *  展开态（`renderWebAuditUnit` 从单元已存的 dataset 恢复）。 */
  function relabelWebAuditUnits(): void {
    for (const entry of webAuditUnits) {
      if (!transcript.contains(entry.unit)) continue;
      renderWebAuditUnit(entry, true);
    }
  }

  /** live「started」行的参数摘要（M368）：done 翻面取用——工具**成功**时 `done` 事件只发
   *  它自己的固定串（认不出成功侧文案，见 TOOL_FAILED_SUMMARY），参数摘要在 live 路径只有
   *  `started` 这一份。按行元素存（行与事件按 block.running 配对）：随行生灭，WeakMap 不
   *  阻挡行被回收；gated 调用在 appendApproval 升级时即弃（批准载荷全文取代截断摘要）；
   *  恢复路径没有 started 行，故没有条目。 */
  const startedArgs = new WeakMap<HTMLElement, string>();

  /** live `started` 行的模型调用身份（`tool_call.call_id`）。批准请求的 id 是后端
   *  `park_approval` 生成的 `ap-N`，与工具 done 携带的 call_id 不是同一身份；批准卡就地
   *  升级 started 行时从这里取出真实 call_id，交给决策后的 done 精确配对。 */
  const startedCallIds = new WeakMap<HTMLElement, string>();

  /** 已决策待收 done 的调用（M406 单行生命周期 → change fix-harness-approval-visibility-nov23
   *  P1 / r2：**按真实调用身份配对**）。决策把 running 行就地收敛为终态行，同一调用的 done
   *  事件随后到达时不再建行（同一调用两份留痕正是本批收敛要消的形态）。
   *
   *  身份链（r2 复审核实 Rust 真源）：批准请求 id 是 `park_approval` 生成的 `ap-N`，
   *  **不等于**工具 done 携带的模型 `call_id`；两者之间没有协议字段，唯一现成关联是事件序
   *  ——同一 `handle_call` 先发 `tool_call started`（带 call_id）再发 `approval_request`，
   *  批准卡升级的就是那条 started 行（`startedCallIds`）。live 路径因此拿得到精确 call_id；
   *  快照恢复的待批没有 started 行（`PendingApprovalSnapshot` 不带 call_id），决策后只能按
   *  工具名 + 调用顺序 FIFO 兜底（同名反序 done 无法区分身份，归属可能与执行顺序相反——
   *  该路径的明确限制，MUST NOT 假装精确）。
   *
   *  MUST NOT 退回「单槽 + 工具名」：同块多待批、逐项决策时后一项会覆盖前一项，先到的 done
   *  按名消费错槽（同名时把 A 的失败贴到 B 行），后到的 done 找不到槽就新建一条工具行。
   *  `consumed` 让有 call_id 的重复 done 幂等（读到已消费即 no-op，不建第二行、不消费下一项）；
   *  快照 FIFO 项第一次被 done 认领后升级 call_id，重复同 id done 同样幂等。无 call_id 的旧
   *  事件只有 FIFO，**不承诺重复 done 幂等**（无法区分下一项同名调用与上一项重复投递）。
   *  批准了但执行失败（失败形状摘要）时把失败文本追加为该行尾注并翻失败态——决策词
   *  （已采纳）保留，执行结果如实补记。 */
  interface SettledApprovalCall {
    name: string;
    row: HTMLElement;
    /** 该行所在的工具块：done 到达时审计块必须追加到同一块、同一行之后。 */
    block: ToolsBlock;
    approved: boolean;
    consumed: boolean;
    /** 认领该记录的 done call_id；快照兜底项在第一次 done 后升级，重复同 id done 因此幂等。 */
    callId: string | null;
    /** 批准项到达序：同名 FIFO 按它取最早未消费项（不是决策顺序）。 */
    arrivalSeq: number;
  }
  /** 有真实 call_id 的已决调用：键 = 模型 `call_id`（来自 live started 行），done 精确配对。 */
  const settledApprovalCalls = new Map<string, SettledApprovalCall>();
  /** 无 call_id 的已决调用（快照恢复的待批 / 旧后端）：按工具名 + 调用顺序 FIFO 兜底。
   *  后端顺序执行，done 正常也按调用序到达；同名 **反序** done 无法从现成事件区分调用身份，
   *  归属可能与执行顺序相反——这是快照恢复路径的已知限制（design §4），MUST NOT 假装精确。 */
  const settledApprovalQueue = new Map<string, SettledApprovalCall[]>();
  /** 本代已收口 done 的调用身份：重复 done 幂等（含免批准调用——它们不进 settled 表）。
   *  新 `started` 与终态 / 清面都会清掉对应项。 */
  const doneCallIds = new Set<string>();
  function clearSettledApprovalCalls(): void {
    settledApprovalCalls.clear();
    settledApprovalQueue.clear();
    doneCallIds.clear();
  }
  /** `tool_call started` 是**新调用的权威起点**：同一 call_id 再次出现（后端只在单个
   *  `TurnOutput` 内去重，工具循环可在同一 turn 内复用 id）时，该 id 的旧配对（consumed
   *  的 exact 项与已升级的 FIFO 项）必须退役，否则新调用的 done 会先命中旧 tombstone
   *  直接 return，新的 running 行永不收口。旧 transcript 行是历史，保留不删；只清配对表。 */
  function retireSettledApprovalCall(callId: string): void {
    settledApprovalCalls.delete(callId);
    doneCallIds.delete(callId);
    for (const [name, queue] of settledApprovalQueue) {
      const kept = queue.filter((entry) => entry.callId !== callId);
      if (kept.length === 0) settledApprovalQueue.delete(name);
      else if (kept.length !== queue.length) settledApprovalQueue.set(name, kept);
    }
  }

  /** 步骤行追加 / 翻转（M406 人话化版）：started 追加 running 行（名徽章 + 人话化参数）；
   *  done 翻 block.running 行——失败（TOOL_FAILED_SUMMARY 形状）→ is-fail + ✕ + 失败摘要
   *  尾注，成功 → is-done + ✓ + 参数（无尾注：成功侧 done 摘要恒为固定串，零信息量）。
   *  无 running 行的乱序 done（恢复路径不走这里，见 appendSnapshotMessage）直接建行。 */
  /** `task` 调用的参数摘要 → agent / description（宽容解析：摘要超 80 字被截断时不是合法
   *  JSON，退回正则兜底；都取不到就留空，不伪造）。 */
  function taskArgsOf(summary: string): { agent: string; description: string } {
    try {
      const parsed: unknown = JSON.parse(summary);
      if (typeof parsed === "object" && parsed !== null) {
        const value = parsed as Record<string, unknown>;
        const agent = typeof value.agent === "string" ? value.agent : "";
        const description = typeof value.description === "string" ? value.description : "";
        if (agent !== "") return { agent, description };
      }
    } catch {
      // 截断后的摘要不是合法 JSON：走正则兜底。
    }
    return {
      agent: /"agent"\s*:\s*"([^"]+)"/.exec(summary)?.[1] ?? "",
      description: /"description"\s*:\s*"([^"]*)"/.exec(summary)?.[1] ?? "",
    };
  }

  /** `task` 行的尾注：状态词（+ 触顶原因）+ 用时。终态词永不截断；rounds 只在原因里出现。 */
  function taskRowTail(run: SubrunView | null, failure?: string): string {
    if (run === null) return failure ?? "";
    const statusWord = subrunStatusWord(run.status);
    const statusPart =
      run.stoppedBy !== null && run.status !== "running"
        ? t("D518", { status: statusWord, reason: subrunStoppedByWord(run.stoppedBy) })
        : statusWord;
    return run.elapsedMs > 0
      ? `${statusPart} · ${formatDuration(run.elapsedMs)}`
      : statusPart;
  }

  /** transcript 的 `task` 行（design §12.2 第 2 条 / §19.1；M822 起是运行态主载体）：行内容 =
   *  task 徽章 + agent + description + 终态尾注；运行中的行带「停止」动作。状态只由 run 视图
   *  驱动。 */
  function renderTaskToolRow(entry: TaskRowEntry, run: SubrunView | null, failure?: string): void {
    // live 渲染接管后，点击展开必须走 run 视图的详情；恢复信封的 renderDetail 只属于恢复态。
    entry.renderDetail = null;
    const args = taskArgsOf(entry.argsSummary);
    entry.row.classList.remove("is-running", "is-done", "is-fail", "is-waiting");
    let icon: HTMLElement;
    let tail: string | undefined;
    if (run !== null) {
      icon = taskIcon(run.status);
      tail = taskRowTail(run);
      entry.row.classList.add(
        run.status === "running"
          ? "is-running"
          : run.status === "waiting" || run.status === "partial"
            ? "is-waiting"
            : run.status === "done"
              ? "is-done"
              : "is-fail",
      );
    } else {
      icon = createToolIcon(failure === undefined ? "running" : "fail");
      tail = failure;
      entry.row.classList.add(failure === undefined ? "is-running" : "is-fail");
    }
    const text = document.createElement("span");
    text.className = "lumir-hp-tool-text";
    if (run !== null && isLiveSubrun(run)) {
      // 在跑的 run：对话流只留只读指针（状态 / 用时 / 停止都在进展条里；Alex 2026-12-16 裁决）。
      const line = document.createElement("span");
      line.className = "lumir-hp-task-line";
      const pointerName = document.createElement("span");
      pointerName.className = "lumir-hp-tool-name";
      pointerName.textContent = "task";
      const pointerDesc = document.createElement("span");
      pointerDesc.className = "lumir-hp-tool-args";
      pointerDesc.textContent = run.description;
      line.append(pointerName, document.createTextNode(" "), pointerDesc);
      const sub = document.createElement("span");
      sub.className = "lumir-hp-task-sub";
      sub.dataset.agent = run.agent;
      sub.textContent = t("D1324", { agent: run.agent });
      text.append(line, sub);
      entry.row.classList.add("is-pointer");
      entry.row.replaceChildren(icon, text);
      entry.wrap.hidden = false;
      return;
    }
    entry.row.classList.remove("is-pointer");
    const nameEl = document.createElement("span");
    nameEl.className = "lumir-hp-tool-name";
    nameEl.textContent = "task";
    const agentEl = document.createElement("span");
    agentEl.className = "lumir-hp-task-agent";
    agentEl.textContent = run?.agent ?? args.agent;
    const descEl = document.createElement("span");
    descEl.className = "lumir-hp-tool-args";
    descEl.textContent = run?.description ?? args.description;
    text.append(nameEl, document.createTextNode(" "), agentEl, document.createTextNode(" "), descEl);
    if (tail !== undefined && tail !== "") {
      const tailEl = document.createElement("span");
      tailEl.className = "lumir-hp-tool-out";
      tailEl.textContent = `· ${tail}`;
      text.append(document.createTextNode(" "), tailEl);
    }
    entry.row.replaceChildren(icon, text);
    // 所在工具块已折叠：终态行随块隐藏，运行中的行保持可见（M822 C2）。
    const summary =
      entry.wrap.closest(".lumir-hp-tools")?.querySelector(".lumir-hp-tool-summary") ?? null;
    const collapsed = summary !== null && summary.getAttribute("aria-expanded") !== "true";
    entry.wrap.hidden = collapsed && !(run !== null && isLiveSubrun(run));
  }

  /** `task` 行的展开详情（M822：模型 · 步数 · 用时 · 触顶原因 / 最近一步 / 摘要 / 单次用量；
   *  live 与恢复两条路径同一行文案）。折叠时清空（下次展开重算），不做后台 DOM 维护。 */
  function renderTaskRowDetail(entry: TaskRowEntry, run: SubrunView | null): void {
    entry.detail.replaceChildren();
    if (!entry.open || run === null) return;
    const meta = subrunDetailMeta(run);
    if (run.segments > 1) meta.push(t("D881", { segments: run.segments }));
    const metaEl = document.createElement("div");
    metaEl.className = "lumir-hp-task-meta";
    metaEl.textContent = meta.join(" · ");
    entry.detail.append(metaEl);
    const latest = run.steps.length > 0 ? run.steps[run.steps.length - 1] : null;
    if (latest !== null) {
      const line = document.createElement("div");
      line.className = "lumir-hp-task-latest";
      const label = document.createElement("span");
      label.className = "lumir-tp-label";
      label.textContent = `${t("D500")} `;
      line.append(label, document.createTextNode(`${latest.tool} ${latest.summary}`));
      entry.detail.append(line);
    }
    if (run.summary !== null && run.summary.trim() !== "") {
      const summary = document.createElement("div");
      summary.className = "lumir-hp-task-sum";
      const label = document.createElement("span");
      label.className = "lumir-tp-label";
      label.textContent = `${t("D499")} `;
      summary.append(label, document.createTextNode(run.summary));
      entry.detail.append(summary);
    }
    const usage = subrunUsageLine(run);
    if (usage !== "") {
      const line = document.createElement("div");
      line.className = "lumir-hp-task-usage";
      line.textContent = usage;
      entry.detail.append(line);
    }
  }

  /** run → transcript 行绑定（**call_id 第一身份**；agent 名 / FIFO 仅兜底没有 call_id 的
   *  旧事件）：没有可绑的行时补一条独立行（快照恢复 / 事件缺口下也要让历史任务的详情可达）。 */
  function taskRowFor(run: SubrunView, callId: string | null): TaskRowEntry {
    // 调用身份优先（M822 / 评审 r3 P1-1）：成功 started 必须绑**本次调用**的行——同一 agent
    // 的前一次调用可能已被拒且仍是未绑定行，靠 agent / 到达顺序会绑错。
    if (callId !== null) {
      const exact = taskRowEntries.find((entry) => entry.callId === callId && entry.runId === null);
      if (exact !== undefined) {
        exact.runId = run.runId;
        bindTaskRowToggle(exact);
        return exact;
      }
    }
    const bound = taskRowEntries.find((entry) => entry.runId === run.runId);
    if (bound !== undefined) return bound;
    const match =
      taskRowEntries.find(
        (entry) =>
          entry.runId === null && !entry.settled && taskArgsOf(entry.argsSummary).agent === run.agent,
      ) ?? taskRowEntries.find((entry) => entry.runId === null && !entry.settled);
    if (match !== undefined) {
      match.runId = run.runId;
      bindTaskRowToggle(match);
      return match;
    }
    const block = ensureToolsBlock();
    const wrap = document.createElement("div");
    wrap.className = "lumir-hp-taskwrap";
    const row = document.createElement("div");
    row.className = "lumir-hp-tool-row is-task is-running";
    const detail = document.createElement("div");
    detail.className = "lumir-hp-task-detail";
    detail.hidden = true;
    wrap.append(row, detail);
    block.el.append(wrap);
    block.rows.push(wrap);
    const entry: TaskRowEntry = {
      wrap,
      row,
      detail,
      argsSummary: "",
      runId: run.runId,
      settled: false,
      open: false,
      renderDetail: null,
      restoredEnvelope: null,
      callId: null,
      restoredUsage: null,
    };
    taskRowEntries.push(entry);
    bindTaskRowToggle(entry);
    return entry;
  }

  /** 恢复路径的 `task` 结果信封（`tool` 记录的 `text` 是 JSON）：宽容解析，取不到 agent 即 null。 */
  function taskEnvelopeOf(text: unknown): Record<string, unknown> | null {
    if (typeof text !== "string" || text === "") return null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null) return null;
      const value = parsed as Record<string, unknown>;
      if (typeof value.agent !== "string") return null;
      return value;
    } catch {
      return null;
    }
  }

  /** 恢复出的 `task` 行（历史任务；M822 起与 live 同一形状）：行给 agent + description + 终态尾注
   *  （状态词 / 原因 / 用时），详情给模型 / 步数 / 用时 / 触顶原因 / 摘要 / 该 run 的累计用量。 */
  function renderRestoredTaskRow(entry: TaskRowEntry, envelope: Record<string, unknown>): void {
    const statusRaw = typeof envelope.status === "string" ? envelope.status : "";
    const status = subrunStatusOf(statusRaw);
    const agent = typeof envelope.agent === "string" ? envelope.agent : "";
    const description = taskArgsOf(entry.argsSummary).description;
    const failed = envelope.ok === false || status === "failed" || statusRaw === "";
    const stoppedBy = typeof envelope.stopped_by === "string" ? envelope.stopped_by : null;
    const duration = typeof envelope.duration_ms === "number" ? envelope.duration_ms : 0;
    const tailParts: string[] = [];
    if (failed) {
      // 终态词永不缺位（C3）：先给状态词，再给失败原因（message / code 可能缺席）。
      tailParts.push(status !== null ? subrunStatusWord(status) : statusRaw || "failed");
      const message =
        typeof envelope.message === "string"
          ? envelope.message
          : typeof envelope.code === "string"
            ? envelope.code
            : "";
      if (message !== "") tailParts.push(message);
    } else if (status !== null) {
      const word = subrunStatusWord(status);
      tailParts.push(
        stoppedBy !== null ? t("D518", { status: word, reason: subrunStoppedByWord(stoppedBy) }) : word,
      );
    } else if (statusRaw !== "") {
      tailParts.push(statusRaw);
    }
    if (duration > 0) tailParts.push(formatDuration(duration));
    entry.row.classList.remove("is-running", "is-done", "is-fail", "is-waiting");
    entry.row.classList.add(
      status === "running"
        ? "is-running"
        : status === "waiting" || status === "partial"
          ? "is-waiting"
          : status === "done"
            ? "is-done"
            : "is-fail",
    );
    const text = document.createElement("span");
    text.className = "lumir-hp-tool-text";
    const nameEl = document.createElement("span");
    nameEl.className = "lumir-hp-tool-name";
    nameEl.textContent = "task";
    const agentEl = document.createElement("span");
    agentEl.className = "lumir-hp-task-agent";
    agentEl.textContent = agent;
    text.append(nameEl, document.createTextNode(" "), agentEl);
    if (description !== "") {
      const descEl = document.createElement("span");
      descEl.className = "lumir-hp-tool-args";
      descEl.textContent = description;
      text.append(document.createTextNode(" "), descEl);
    }
    if (tailParts.length > 0) {
      const tailEl = document.createElement("span");
      tailEl.className = "lumir-hp-tool-out";
      tailEl.textContent = `· ${tailParts.join(" · ")}`;
      text.append(document.createTextNode(" "), tailEl);
    }
    // 恢复图标与 live 同一映射（评审 P1-4）：partial → 暂停、failed/stopped → 叉、running → 脉冲、
    // done → 对勾。未知状态退回叉（不冒充完成）。
    entry.row.replaceChildren(taskIcon(status ?? "failed"), text);
    entry.renderDetail = () => {
      entry.detail.replaceChildren();
      const meta = document.createElement("div");
      meta.className = "lumir-hp-task-meta";
      const parts: string[] = [];
      if (typeof envelope.model === "string" && envelope.model !== "") {
        parts.push(t("D495", { model: envelope.model }));
      }
      const toolCalls = envelope.tool_calls;
      const steps =
        typeof toolCalls === "object" && toolCalls !== null
          ? Object.values(toolCalls as Record<string, unknown>).reduce<number>(
              (sum, value) => sum + (typeof value === "number" ? value : 0),
              0,
            )
          : 0;
      parts.push(t("D875", { steps }));
      if (duration > 0) parts.push(t("D497", { duration: formatDuration(duration) }));
      if (stoppedBy === "rounds") {
        const rounds = typeof envelope.rounds === "number" ? envelope.rounds : 0;
        parts.push(t("D878", { rounds }));
      } else if (stoppedBy !== null) {
        parts.push(t("D498", { reason: subrunStoppedByWord(stoppedBy) }));
      }
      const segment = typeof envelope.segment === "number" ? envelope.segment : 0;
      if (segment > 1) parts.push(t("D881", { segments: segment }));
      meta.textContent = parts.join(" · ");
      entry.detail.append(meta);
      if (typeof envelope.summary === "string" && envelope.summary.trim() !== "") {
        const summary = document.createElement("div");
        summary.className = "lumir-hp-task-sum";
        const label = document.createElement("span");
        label.className = "lumir-tp-label";
        label.textContent = `${t("D499")} `;
        summary.append(label, document.createTextNode(envelope.summary));
        entry.detail.append(summary);
      }
      const total = entry.restoredUsage;
      const usageText =
        total === null
          ? ""
          : subrunUsageLine({
              inputTokens: total.input,
              cachedTokens: total.cached,
              outputTokens: total.output,
            });
      if (usageText !== "") {
        const line = document.createElement("div");
        line.className = "lumir-hp-task-usage";
        line.textContent = usageText;
        entry.detail.append(line);
      }
    };
  }

  /** 行点击展开 / 收起详情（键盘等价）。 */
  function bindTaskRowToggle(entry: TaskRowEntry): void {
    entry.row.classList.add("is-task");
    entry.row.setAttribute("role", "button");
    entry.row.tabIndex = 0;
    entry.row.setAttribute("aria-expanded", String(entry.open));
    const toggle = (): void => {
      // 在跑的 run：行是只读指针，点击定位进展条里的对应子任务（不展开行内详情）。
      const live = subruns.find((run) => run.runId === entry.runId);
      if (live !== undefined && isLiveSubrun(live)) {
        focusProgressRun(live.runId);
        return;
      }
      entry.open = !entry.open;
      entry.row.setAttribute("aria-expanded", String(entry.open));
      entry.detail.hidden = !entry.open;
      if (!entry.open) return;
      if (entry.renderDetail !== null) {
        entry.renderDetail();
        return;
      }
      const current = subruns.find((run) => run.runId === entry.runId) ?? null;
      renderTaskRowDetail(entry, current);
    };
    entry.row.addEventListener("click", toggle);
    entry.row.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggle();
      }
    });
  }

  /** run 事件 → transcript 行的就地更新（行不重排、不因完成顺序换位）。 */
  function refreshTaskRow(run: SubrunView, callId: string | null = null): void {
    const entry = taskRowFor(run, callId);
    renderTaskToolRow(entry, run);
    renderTaskRowDetail(entry, run);
  }

  /** 在跑子任务指针行的说明句（D1324）随语言重取：指针是在跑状态，不是已发生事实。 */
  function relabelTaskPointers(): void {
    for (const sub of transcript.querySelectorAll<HTMLElement>(".lumir-hp-task-sub[data-agent]")) {
      sub.textContent = t("D1324", { agent: sub.dataset.agent ?? "" });
    }
  }

  /** composer 附件卡的可读身份随语言重取（CM 部件在语言切换时不重建）：图片卡 `@` 钮 D457、
   *  图片卡 × 钮 D1169、引用卡 × 钮 D371、编号徽标与缩略图读屏名 D447、图片卡文字行与卡读屏名
   *  （`imageCardMetaText`）、卡组名（与部件 `label` 同一个函数）。编号取当前 state 的派生读数。 */
  function relabelComposerCards(): void {
    const root = composerView.contentDOM;
    for (const btn of root.querySelectorAll<HTMLElement>(".lumir-hp-qc-at")) btn.setAttribute("aria-label", t("D457"));
    for (const card of root.querySelectorAll<HTMLElement>(".lumir-hp-qcard")) {
      const isImage = card.classList.contains("lumir-hp-imgcard");
      card.querySelector<HTMLElement>(".lumir-hp-qc-x")?.setAttribute("aria-label", t(isImage ? "D1169" : "D371"));
      if (!isImage) continue;
      const ordinal = composerImageOrdinalOf(card);
      if (ordinal === null) continue;
      const label = t("D447", { n: String(ordinal) });
      card.querySelector<HTMLElement>(".lumir-hp-qc-ord")?.setAttribute("aria-label", label);
      card.querySelector<HTMLElement>(".lumir-hp-qc-thumb")?.setAttribute("aria-label", label);
      const src = card.querySelector<HTMLElement>(".lumir-hp-qc-src");
      if (src !== null) refreshImageCardMeta(card, src, ordinal, imageCardDimsFromEl(card), "composer");
    }
    const attachments = composerView.state.field(composerAttachmentsField);
    const ordinals = composerImageOrdinals(composerView.state);
    for (const group of root.querySelectorAll<HTMLElement>(".lumir-hp-cwidget")) {
      const ids = [...group.querySelectorAll<HTMLElement>("[data-attachment-id]")].map((el) => Number(el.dataset.attachmentId));
      const placed = ids.map((id) => attachments.find((a) => a.id === id)).filter((a): a is PlacedAttachment => a !== undefined);
      if (placed.length === ids.length) group.setAttribute("aria-label", composerCardsLabel(placed, ordinals));
    }
  }

  /** resume 去重（只由 `subagent_started` 的「段号更大、构成新段」分支调用，评审 r2 P1-1）：
   *  第二段的 `tool_call started` 会先建一条未绑定任务行；确认这次 started 是同一 run 的
   *  resume 后，收走**同一执行者**最近的一条未绑定行。MUST NOT 在 progress / step / finished /
   *  快照刷新里调用——那会误删并行新任务（r2）的调用行；同段重复 / 旧段重放不构成新段，也不得调用。 */
  function dropResumeDuplicateRow(run: SubrunView, callId: string | null): void {
    for (let i = taskRowEntries.length - 1; i >= 0; i -= 1) {
      const entry = taskRowEntries[i];
      if (entry === undefined || entry.runId !== null || entry.settled) continue;
      // 有调用身份就精确匹配；旧后端没有 call_id 时才退回 agent 匹配。
      if (callId !== null ? entry.callId !== callId : taskArgsOf(entry.argsSummary).agent !== run.agent) {
        continue;
      }
      entry.wrap.remove();
      for (const block of [activeTools, ...sealedToolBlocks]) {
        if (block !== null) block.rows = block.rows.filter((row) => row !== entry.wrap);
      }
      taskRowEntries.splice(i, 1);
      return;
    }
  }

  function appendToolCall(
    name: string,
    status: "started" | "done" | "not_run",
    summary: string,
    callId: string | null = null,
    web?: unknown,
    noSandbox = false,
    review: ReviewVerdict | null = null,
  ): void {
    // 抢占时未执行的调用（change add-harness-steer-message-dec06，Alex 2026-12-06 裁决 (b)）：
    // 走**独立**的建行路径——不进 started/done 的配对与幂等机器（它从未执行，没有 started 可配）。
    // 与快照恢复的 `status === "not_run"` 分支共用 [`createNotRunToolRow`]，两条渲染一致。
    if (status === "not_run") {
      const block = ensureToolsBlock();
      const row = createNotRunToolRow(name, summary);
      block.el.append(row);
      block.rows.push(row);
      syncEmptyHint();
      follow.contentGrew();
      return;
    }
    // `task` 工具行由 run 事件驱动终态（design §12.2 第 2 条：行在调用时创建、之后只就地更新）。
    // 通用 done 配对会把并行多调用的行配错（`block.running` 只有一个），因此单独一条路径。
    if (name === "task") {
      if (status === "started") {
        const block = ensureToolsBlock();
        const wrap = document.createElement("div");
        wrap.className = "lumir-hp-taskwrap";
        const row = document.createElement("div");
        row.className = "lumir-hp-tool-row is-task is-running";
        const detail = document.createElement("div");
        detail.className = "lumir-hp-task-detail";
        detail.hidden = true;
        wrap.append(row, detail);
        block.el.append(wrap);
        block.rows.push(wrap);
        const entry: TaskRowEntry = {
          wrap,
          row,
          detail,
          argsSummary: summary,
          runId: null,
          settled: false,
          open: false,
          renderDetail: null,
          restoredEnvelope: null,
          callId,
          restoredUsage: null,
        };
        taskRowEntries.push(entry);
        renderTaskToolRow(entry, null);
        syncEmptyHint();
        follow.contentGrew();
        return;
      }
      // done：只收「没绑到 run」的行（被闸拒 / 参数非法）；已绑定行的终态由 run 事件驱动。
      // 有调用身份时**只做精确配对**，MUST NOT 退回其它未绑定行：生产按调用序收尾
      //（r1 done → r2 done → r3 done），r1/r3 的 done 找不到自己的未绑定行时必须 no-op，
      // 否则会把 r2 的拒绝结果 settle 到 r1 名下（评审 r4 P1-1）。FIFO 兜底只留给确实
      // 没有 call_id 的旧事件。
      const entry =
        callId !== null
          ? taskRowEntries.find(
              (row) => row.callId === callId && row.runId === null && !row.settled,
            )
          : taskRowEntries.find((row) => row.runId === null && !row.settled);
      if (entry !== undefined) {
        entry.settled = true;
        renderTaskToolRow(entry, null, summary);
      }
      syncEmptyHint();
      follow.contentGrew();
      return;
    }
    // 已决策调用的 done 判定先于 ensureToolsBlock：命中时不建行，也不该为被抑制的 done 开新块。
    if (status === "done") {
      // 同一调用身份的重复 done 幂等（启动新一代 started 时已清掉该 id，故这里只拦本代重复）。
      if (callId !== null && doneCallIds.has(callId)) {
        follow.contentGrew();
        return;
      }
      const exact = callId !== null ? settledApprovalCalls.get(callId) : undefined;
      const slot =
        exact ??
        (settledApprovalQueue.get(name) ?? [])
          .filter((entry) => !entry.consumed)
          .sort((a, b) => a.arrivalSeq - b.arrivalSeq)[0];
      if (slot !== undefined) {
        if (slot.consumed) {
          // 重复 done（同一 call_id）幂等：不再建行、不改归属，也不会消费下一项同名记录
          //（exact 命中已消费项时直接返回，不再落到 FIFO）。
          follow.contentGrew();
          return;
        }
        slot.consumed = true;
        if (callId !== null && slot.callId === null) {
          // 快照兜底项第一次被 done 认领：记住 call_id，重复的同 id done 此后走 exact 幂等。
          slot.callId = callId;
          settledApprovalCalls.set(callId, slot);
        }
        if (slot.approved && TOOL_FAILED_SUMMARY.test(summary)) {
          // 批准了但执行失败：终态行翻失败态 + 失败文本尾注（决策词「已采纳」不动）。
          slot.row.classList.replace("is-done", "is-fail");
          const ic = slot.row.querySelector(".lumir-hp-tool-ic");
          if (ic !== null) ic.replaceWith(createToolIcon("fail"));
          const text = slot.row.querySelector(".lumir-hp-tool-text");
          if (text !== null) {
            const outEl = document.createElement("span");
            outEl.className = "lumir-hp-tool-out";
            outEl.textContent = `· ${webFailureTail(name, summary)}`;
            text.append(document.createTextNode(" "), outEl);
          }
        }
        if (slot.approved && noSandbox && name === "cli_run") markNoSandbox(slot.row);
        if (review !== null) appendReviewLine(slot.block, slot.row, review);
        if (slot.approved) {
          // 批准执行的 Web 调用与 allow_all 同形：attempts / truncated / provider 错误细节
          // 必须可见（D1024 / D1025）。拒绝没有执行，不建审计块。
          const audit = parseWebAudit(web);
          if (audit !== undefined) appendWebAuditToBlock(slot.block, audit);
        }
        if (callId !== null) doneCallIds.add(callId);
        follow.contentGrew();
        return;
      }
    }
    const audit = status === "done" ? parseWebAudit(web) : undefined;
    const block = ensureToolsBlock();
    if (status === "started") {
      const row = document.createElement("div");
      row.className = "lumir-hp-tool-row is-running";
      row.append(
        createToolIcon("running"),
        createToolText(name, humanizeToolArgs(name, summary), undefined, toolPathTargetsOf(name, summary)),
      );
      startedArgs.set(row, summary);
      if (callId !== null) {
        // 新 started = 该 id 的新一代调用：先让旧配对退役，再登记新行身份。
        retireSettledApprovalCall(callId);
        startedCallIds.set(row, callId);
      }
      block.el.append(row);
      block.rows.push(row);
      block.running = row;
    } else if (block.running !== null) {
      const row = block.running;
      block.running = null;
      const args = startedArgs.get(row) ?? "";
      startedArgs.delete(row);
      startedCallIds.delete(row);
      const failed = TOOL_FAILED_SUMMARY.test(summary);
      row.classList.replace("is-running", failed ? "is-fail" : "is-done");
      // 参数格恒取 `started` 那份**参数摘要**（M528 r1）：`args` 与行的成败无关——失败文本
      // 走第三参（尾注），故两侧同走参数格口径（`toolArgsText`）。旧写法在失败侧用严格版
      // （判据「是 JSON 才取参数」），而 M528 起 core 的成品摘要不是 JSON ⇒ 失败行的参数格
      // 整格空掉、命令本体消失（修前：arguments ≤80 字的调用严格版能解析出命令、看得见；
      // >80 字的调用原文截断后照样看不见——M528 与这处一并收口）。
      // Web 调用的 done 行优先用同一 done 事件的审计输入（完整 query / URL）——它与恢复行
      // 持久化的 `web_input` 是同一份 arguments，live / restored 因此同形；old 事件缺审计时
      // 才回落到 started 参数摘要。非 Web 工具行为不变。
      const auditArgs = WEB_TOOL_NAMES.has(name) ? webInputText(undefined, audit) : "";
      const argsText = auditArgs !== "" ? auditArgs : toolArgsText(name, args);
      row.replaceChildren(
        createToolIcon(failed ? "fail" : "done"),
        createToolText(name, argsText, failed ? webFailureTail(name, summary) : explicitSkillSuccessTail(name, failed), toolPathTargetsOf(name, args)),
      );
      if (noSandbox && name === "cli_run") markNoSandbox(row);
      if (review !== null) appendReviewLine(block, row, review);
    } else {
      // 无 running 行（乱序 done / 桩环境）：没有更早的那份摘要可用，done 原文按形状判定。
      const failed = TOOL_FAILED_SUMMARY.test(summary);
      const row = document.createElement("div");
      row.className = failed ? "lumir-hp-tool-row is-fail" : "lumir-hp-tool-row is-done";
      row.append(
        createToolIcon(failed ? "fail" : "done"),
        createToolText(
          name,
          doneWebArgsText(name, summary, audit),
          failed ? webFailureTail(name, summary) : explicitSkillSuccessTail(name, failed),
          toolPathTargetsOf(name, summary),
        ),
      );
      if (noSandbox && name === "cli_run") markNoSandbox(row);
      block.el.append(row);
      block.rows.push(row);
      if (review !== null) appendReviewLine(block, row, review);
    }
    // 审计块排在工具行之后（行已在上一分支落位）：无 running 行的乱序 done 也保持
    // 「工具行 → 审计」顺序，不能把审计先追加到块尾再建行。
    if (audit !== undefined) appendWebAuditToBlock(block, audit);
    if (status === "done" && callId !== null) doneCallIds.add(callId);
    syncEmptyHint();
    follow.contentGrew();
  }

  function appendCompactMarker(summary: string): void {
    const el = document.createElement("div");
    el.className = "lumir-hp-compact";
    const line = document.createElement("div");
    line.className = "lumir-hp-compact-line";
    line.textContent = t("D341");
    const details = document.createElement("details");
    const summaryEl = document.createElement("summary");
    summaryEl.textContent = t("D342");
    const body = document.createElement("div");
    body.className = "lumir-hp-compact-body";
    body.textContent = summary;
    details.append(summaryEl, body);
    el.append(line, details);
    appendTranscriptNode(el);
    syncEmptyHint();
    follow.contentGrew();
  }

  /** 错误行正文的取值函数（元素 → 按当前语言重算整行）：错误行是已上屏的状态标注，前缀
   *  「错误：」等是界面词，随语言重取（`relabelErrorLines`；Alex 2027-01-02 裁决「标注跟着语言换」）。
   *  参数里的后端错误按 code 取文案表（`errorText`），同样随语言；无 code 的原文不变。 */
  const errorLineText = new WeakMap<HTMLElement, () => string>();

  function appendError(produce: () => string, retryTurnValue: number | null = null): void {
    const text = produce();
    // 同文案去重（design §6）：同一原因的反复报错就地滚回视野，不追加堆叠（Alex 真机
    // 同一错误曾堆 6 条）。元素被 resetView 清掉后引用同步失效（transcript.contains 复核）。
    // 重试动作随之重绑到**最新** turn（change add-harness-turn-retry-nov23 design §9.1）；
    // 新 error 不可重试时移除动作。
    if (lastErrorEl !== null && lastErrorText === text && transcript.contains(lastErrorEl)) {
      // 分流表 #7：就地替换、内容高度可能不变——detached 下点亮未读（spec「脱离态下重复错误
      // 不拽走视口」要求未读提示在场），following 下滚到可见；两态都不写滚动位以外的东西。
      follow.contentReplaced();
      attachErrorRetryAction(lastErrorEl, retryTurnValue);
      return;
    }
    const el = document.createElement("div");
    el.className = "lumir-hp-error";
    // 动作容器与正文分开：正文沿用既有 textContent 路径（避免把文案当 HTML 解释）。
    const label = document.createElement("span");
    label.className = "lumir-hp-error-text";
    label.textContent = text;
    errorLineText.set(label, produce);
    el.append(label);
    appendTranscriptNode(el);
    lastErrorEl = el;
    lastErrorText = text;
    attachErrorRetryAction(el, retryTurnValue);
    syncEmptyHint();
    follow.contentGrew();
  }

  /** 已上屏错误行的文案重取：按元素记下的取值函数重算；同文案去重的比较串一并换成新语言。 */
  function relabelErrorLines(): void {
    for (const label of transcript.querySelectorAll<HTMLElement>(".lumir-hp-error-text")) {
      const produce = errorLineText.get(label);
      if (produce !== undefined) label.textContent = produce();
    }
    if (lastErrorEl !== null) {
      const label = lastErrorEl.querySelector<HTMLElement>(".lumir-hp-error-text");
      if (label !== null) lastErrorText = label.textContent ?? "";
    }
  }

  // ── 可重试失败的动作（change add-harness-turn-retry-nov23 design §9 / §6.3）──────────
  //
  // 动作只服务一个目的：把「失败的那一次 provider 往返」原地再发一次。它有两处挂点——
  // **live 错误行内**（错误原因之后）与**快照重建的尾部行**（通用文案）——由 `setRetryTurn`
  // 统一收口，保证同一时刻恰好一条可点动作。动作行不进 `panel`、不参与消息计数、不被当作
  // assistant / error 消息（纯 DOM 装饰，快照重放后重建）。

  /** 宽容解析 `retry` 载荷：`{turn:number}` 之外一律 null（缺键 = 不提供动作）。 */
  /** error 事件的可选文案参数（只收「字符串 → 字符串」的对象；其余形态当缺键，回落 message）。 */
  function errorParamsOf(payload: unknown): Record<string, string> | undefined {
    if (typeof payload !== "object" || payload === null) return undefined;
    const entries = Object.entries(payload as Record<string, unknown>);
    if (entries.length === 0 || entries.some(([, value]) => typeof value !== "string")) return undefined;
    return Object.fromEntries(entries) as Record<string, string>;
  }

  function retryTurnOf(payload: unknown): number | null {
    if (typeof payload !== "object" || payload === null) return null;
    const turn = (payload as Record<string, unknown>).turn;
    return typeof turn === "number" && Number.isInteger(turn) && turn >= 0 ? turn : null;
  }

  /** 移除两处挂点上的动作（幂等）。 */
  function removeRetryActions(): void {
    retryTurn = null;
    retryInFlight = false;
    retryTailEl?.remove();
    retryTailEl = null;
    errorRetryEl?.remove();
    errorRetryEl = null;
  }

  /** 动作状态施加：`turn` 在场 = 恰好一条动作（`placement` 决定挂点），缺席 = 移除。 */
  function setRetryTurn(turn: number | null, placement: "error" | "tail"): void {
    removeRetryActions();
    if (turn === null) return;
    retryTurn = turn;
    if (placement === "error" && lastErrorEl !== null) {
      attachErrorRetryAction(lastErrorEl, turn);
    } else {
      appendRetryTail(turn);
    }
  }

  /** 错误行内的动作钮：文案 / 可访问名走文案表，点击后立即禁用（F2）。 */
  function attachErrorRetryAction(el: HTMLElement, turn: number | null): void {
    removeRetryActions();
    if (turn === null) return;
    retryTurn = turn;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lumir-hp-retry-btn";
    btn.textContent = t("D962");
    btn.title = t("D962");
    btn.setAttribute("aria-label", t("D962"));
    btn.addEventListener("click", () => beginRetry(turn));
    el.append(btn);
    errorRetryEl = btn;
  }

  /** 快照重建的尾部动作行（通用文案，不复制原错误行）：enter / content 两档都经这里
   *  **幂等重建恰好一条**——content 档清面后 MUST 重建，MUST NOT 把「不重复」实现成「不新增」。 */
  function appendRetryTail(turn: number): void {
    retryTailEl?.remove();
    const row = document.createElement("div");
    row.className = "lumir-hp-retry-row";
    const label = document.createElement("span");
    label.className = "lumir-hp-retry-label";
    label.textContent = t("D963");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lumir-hp-retry-btn";
    btn.textContent = t("D962");
    btn.title = t("D962");
    btn.setAttribute("aria-label", t("D962"));
    btn.addEventListener("click", () => beginRetry(turn));
    row.append(label, btn);
    appendTranscriptNode(row);
    retryTailEl = row;
    syncEmptyHint();
    follow.contentGrew();
  }

  /** 点击重试（F2 / F5 / F9）：立即禁用 + `sent` 相位 + 恰好一次 `harnessRetry`；开始前补
   *  发送路径由 `appendUserMessage` 顺带完成的两件事（`collapseTools` / `lastAssistantEl`），
   *  否则新一轮的思考块 / 工具行会挂到上一轮气泡上。
   *
   *  同步拒绝**不本地收口**（busy / stale / no_failed / thread_failed / image_unsupported）：
   *  错误行照常上屏，相位由快照的在途读数权威决定，动作由同一份轻量快照的
   *  `retry` 就地幂等更新——不重放内容、不清刚追加的拒绝错误行。 */
  function beginRetry(turn: number): void {
    if (currentActivity().phase !== "idle") return;
    if (retryInFlight) return;
    retryInFlight = true;
    for (const btn of [errorRetryEl, retryTailEl?.querySelector<HTMLButtonElement>("button") ?? null]) {
      if (btn !== null) btn.disabled = true;
    }
    collapseTools();
    stageWaiting = true;
    const generation = viewGeneration;
    // 乐观起点与普通发送同一条通道：定格 vault + 捕获 before / 版本，拒绝时只撤销自己那一步
    // （独立评审 P1-3：切走后拒绝不再让 A 永久停在「处理中」）。
    const retryVault = currentVault;
    const retryToken = retryVault === null ? null : beginSendActivity(retryVault);
    harnessRetry(turn)
      .then(() => {
        retryInFlight = false;
      })
      .catch((e: unknown) => {
        retryInFlight = false;
        // **活动回滚与轮次闸门分离**（r2 评审 P1-2）。当前视图里拒绝**不改活动记录、不动闸门**：
        // busy 的真实含义往往是另一轮仍在流式运行，本地收口会把相位伪造成 idle、关掉闸门，
        // 快照返回前的真实分片被丢且不会复活——living spec 的 retry 条款明令「busy 拒绝不得
        // 本地 idle / 关闸，后续分片必须继续上屏」。相位由随后的轻量快照（`in_flight`）权威恢复。
        //
        // 非当前（换了 vault 或视图世代已变）**没有权威读数可读**（`harness_state` 只服务当前
        // vault）：乐观起点留着会让 A 永久停在「处理中」，因此只按发起 vault 撤销它——不碰 B 的
        // DOM / 闸门，也不写错误行 / 请快照（那些都属于当前视图）。
        const stale = retryVault !== currentVault || viewGeneration !== generation;
        if (stale) {
          if (retryVault !== null && retryToken !== null) {
            activity.rollbackSend(retryVault, retryToken);
          }
          return;
        }
        const code = errorCodeOf(e);
        appendError(
          () => t("D970", { reason: code === "harness_image_unsupported" ? t("D965") : errorText(e) }),
          null,
        );
        fetchRetrySnapshot();
      });
  }

  /** 重试拒绝后的轻量快照：同一份 `harness_state` 同时读 `in_flight` 与 `retry`——
   *  相位按 `in_flight`，动作按 `retry` 就地更新（不重放消息、不清拒绝错误行）。
   *  MUST NOT 改造 `fetchActivitySnapshot` 的「只读相位」职责。
   *
   *  **相位与动作共用同一世代守卫**（design §4.4）：请求发出后若已经开始了新一轮
   *  （`sent` / `auto_turn_started`）或已到终态（`terminal`），`phaseEpoch` 已推进。这份回包
   *  的 `retry` 描述的是旧轮次的失败——落地会把已经失效的动作重新挂回新轮次（`applyEnterSnapshot`
   *  的 epoch 守卫只管相位，挡不住动作）。因此整条丢弃，不只是丢相位。 */
  function fetchRetrySnapshot(): void {
    const seq = (snapshotSeq += 1);
    const epoch = phaseEpoch;
    void harnessState()
      .then((json) => {
        if (seq !== snapshotSeq) return;
        if (epoch !== phaseEpoch) return;
        const state = parseSnapshot(json);
        if (state === null) return;
        applyEnterSnapshot(state.in_flight, epoch);
        setRetryTurn(retryTurnOf(state.retry), "tail");
      })
      .catch(() => {});
  }

  // ── 批准闸 ───────────────────────────────────────────────────────────────
  /** 批准卡问句与副句（M406 收敛版，文案分工见 copy-data D339 上方注释）：问句按工具名
   *  分发（cli_run / vault_create / vault_patch 各有专句，其它工具回落 D415）；副句只剩
   *  写类（diff → D413）——命令类副句 D414 随 M540 删除，命令类卡片因此无副句。 */
  function approvalAskOf(tool: string, hasDiff: boolean): { ask: string; sub: string | null } {
    const ask =
      tool === "cli_run"
        ? t("D340")
        : tool === "permissions_update"
          ? t("D1230")
        : tool === "settings_update"
          ? t("D1315")
        : tool === "web_search"
          ? t("D1014")
          : tool === "web_fetch"
            ? t("D1015")
            : tool === "vault_create"
          ? t("D412")
          : tool === "vault_patch"
            ? t("D339")
            : t("D415", { tool });
    const sub = hasDiff ? t("D413") : null;
    return { ask, sub };
  }

  function relabelApproval(pending: PendingApproval): void {
    const { ask, sub } = approvalAskOf(pending.tool, pending.diff !== undefined);
    const titleEl = pending.element.querySelector(".lumir-hp-approval-title");
    if (titleEl !== null) {
      const nodes: Node[] = [document.createTextNode(ask)];
      if (sub !== null) {
        const subEl = document.createElement("span");
        subEl.className = "lumir-hp-approval-sub";
        subEl.textContent = sub;
        nodes.push(subEl);
      }
      titleEl.replaceChildren(...nodes);
    }
    // 判定依据行（M459）是 chrome 文案（档名 / 档释义 / 包装器句式都要译文），随语言重取；
    // 元素只在构建时按「有依据」决定建不建（不伪造），这里只重写文本。
    const basis = pending.element.querySelector(".lumir-hp-approval-basis");
    const basisText =
      pending.cronTask?.script !== undefined && pending.reason?.kind === "cron_change"
        ? t("D1490")
        : approvalReasonText(pending.reason);
    if (basis !== null && basisText !== null) basis.textContent = basisText;
    // 定时任务要素块的键名 / 档位词 / 注册日口径都是 chrome 文案，随语言重跑（元素不重建）。
    const cronEl = pending.element.querySelector<HTMLElement>(".lumir-hp-approval-cron");
    if (cronEl !== null && pending.cronTask !== undefined) {
      renderCronTaskBlock(cronEl, pending.cronTask);
    }
    const policyEl = pending.element.querySelector<HTMLElement>(".lumir-hp-approval-policy");
    if (policyEl !== null && pending.policyChange !== undefined) {
      renderPolicyChangeBlock(policyEl, pending.policyChange);
    }
    const webEl = pending.element.querySelector<HTMLElement>(".lumir-hp-approval-web");
    if (webEl !== null && pending.web !== undefined) {
      renderWebApprovalBlock(webEl, pending.web);
    }
    // 待决行的「等待批准」尾注同口径重取（行是交互中的 UI，不是历史记录）。argsText 大部分
    // 是数据（命令 / 文件名）不译文；但小时级调度摘要（D1467/D1479）是 chrome 文案、随语言
    // 变化——小时级创建条目在 relabel 时用 approvalArgsText 重算缓存（任务原始 id 仍不译文）。
    if (pending.cronTask?.every_hours !== undefined || pending.cronTask?.script !== undefined) {
      pending.argsText = approvalArgsText(pending);
    }
    pending.row.replaceChildren(
      createToolIcon("running"),
      createToolText(pending.tool, pending.argsText, t("D416"), pending.targets),
    );
    // vault_delete 的后果说明（D435）是 chrome 文案，随语言重取。
    const note = pending.element.querySelector(".lumir-hp-approval-note");
    if (note !== null && pending.tool === "vault_delete") note.textContent = t("D435");
    const reason = pending.element.querySelector<HTMLTextAreaElement>(".lumir-hp-reason");
    if (reason !== null) {
      reason.placeholder = t("D338");
      reason.setAttribute("aria-label", t("D338"));
    }
    for (const b of pending.element.querySelectorAll("button[data-act=approve]")) b.textContent = t("D336");
    for (const b of pending.element.querySelectorAll("button[data-act=reject]")) b.textContent = t("D337");
    const review = pending.element.querySelector("button[data-act=review]");
    if (review !== null) review.textContent = t("D1540");
    const back = pending.element.querySelector("button[data-act=back]");
    if (back !== null) back.textContent = t("D1543");
    const dialogBody = pending.element.querySelector<HTMLElement>(".lumir-hp-script-dialog-body");
    if (dialogBody !== null && pending.cronTask?.script !== undefined) {
      // 预览打开时切语言：保留全文展开态（renderScriptBlock 自读）、焦点与滚动位置。
      const scrollTop = dialogBody.scrollTop;
      const summaryFocused = document.activeElement?.classList.contains("lumir-hp-script-summary") === true &&
        dialogBody.contains(document.activeElement);
      renderScriptDetail(dialogBody, pending.cronTask, pending.cronTask.script);
      dialogBody.scrollTop = scrollTop;
      if (summaryFocused) dialogBody.querySelector<HTMLElement>(".lumir-hp-script-summary")?.focus({ preventScroll: true });
    }
    const dialogTitle = pending.element.querySelector(".lumir-hp-script-dialog-title");
    if (dialogTitle !== null && pending.cronTask !== undefined) {
      dialogTitle.textContent = t("D1544", { id: pending.cronTask.id });
    }
  }

  /** 终态记录随语言重渲（M384）：结果词 / 原因句 / 详情摘要重取文案；工具名与原因正文
   *  （配置值/用户输入）不译文；时间戳由 refreshWhoLines 的 30s 时钟按当前语言重算。 */
  function relabelDecided(rec: DecidedApproval): void {
    rec.outcomeEl.textContent = t(rec.approved ? "D405" : "D406");
    if (rec.reasonEl !== null && rec.reason !== undefined) {
      rec.reasonEl.textContent = t("D408", { reason: rec.reason });
    }
    if (rec.summaryEl !== null) rec.summaryEl.textContent = t("D407");
  }

  /** 决策后收敛（M406 收敛单行生命周期，原型 variant B 的 termRow；前身是 M384 的
   *  独立记录卡）：同一行就地翻终态——图标 ✓/✕ + 名徽章 + 参数全文 + 结果格
   * （已采纳/已拒绝 · 相对时间戳）；待决卡整体退场（置灰按钮会被误读为「还没处理完」，
   *  Alex 2026-10-08 实证），卡的 diff/argv 移进默认折叠的 .lumir-hp-term-body 可展开
   *  回看；拒绝附原因时原因行就地可见（D408）。决策后不再另存工具行：同一调用的 done
   *  事件到达时按调用身份经 settledApprovalCalls 吞掉（批准了但执行失败则补记失败尾注）。 */
  function settleApprovalRecord(
    pending: PendingApproval,
    approved: boolean,
    reasonText: string | undefined,
    decidedAt: number,
  ): void {
    const card = pending.element;
    // 脚本任务：整块（能力清单 + 说明 + 扫描 + 全文）移进默认折叠的终态详情，全文仍折叠。
    card.querySelector<HTMLDialogElement>(".lumir-hp-script-dialog")?.close();
    const scriptBlock =
      pending.cronTask?.script !== undefined ? card.querySelector<HTMLElement>(".lumir-hp-script-dialog-body") : null;
    scriptBlock?.querySelector<HTMLDetailsElement>(".lumir-hp-script-body")?.removeAttribute("open");
    const pre = scriptBlock ?? card.querySelector(".lumir-hp-diff, .lumir-hp-argv");
    const row = pending.row;
    card.remove();
    row.classList.remove("is-running", "is-waiting");
    row.classList.add(approved ? "is-done" : "is-rej");

    const tres = document.createElement("span");
    tres.className = "lumir-hp-tool-res";
    const outcomeEl = document.createElement("b");
    outcomeEl.className = "lumir-hp-tw";
    outcomeEl.textContent = t(approved ? "D405" : "D406");
    const whenEl = document.createElement("span");
    whenEl.className = "lumir-hp-when";
    whenEl.dataset.ts = String(decidedAt);
    whenEl.textContent = `· ${relativeWhen(decidedAt, Date.now())}`;
    tres.append(outcomeEl, document.createTextNode(" "), whenEl);
    row.replaceChildren(
      createToolIcon(approved ? "done" : "fail"),
      createToolText(pending.tool, pending.argsText, undefined, pending.targets),
      tres,
    );

    // 详情入口与翻转行为（有 diff/argv 才有——恢复路径的拒绝行无载荷可走，不在此列）。
    let summaryEl: HTMLElement | null = null;
    let termBody: HTMLElement | null = null;
    if (pre !== null) {
      const more = document.createElement("span");
      more.className = "lumir-hp-tool-more";
      summaryEl = document.createElement("span");
      summaryEl.textContent = t("D407");
      more.append(createThinkChev(), summaryEl);
      row.append(more);
      termBody = document.createElement("div");
      termBody.className = "lumir-hp-term-body";
      termBody.hidden = true;
      termBody.append(pre);
      const toggleDetails = (): void => {
        if (termBody === null) return;
        const open = termBody.hidden;
        termBody.hidden = !open;
        row.classList.toggle("is-open", open);
        row.setAttribute("aria-expanded", String(open));
      };
      row.setAttribute("role", "button");
      row.tabIndex = 0;
      row.setAttribute("aria-expanded", "false");
      row.addEventListener("click", toggleDetails);
      row.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleDetails();
        }
      });
    }

    const term = document.createElement("div");
    term.className = "lumir-hp-termwrap";
    term.append(row);
    let reasonEl: HTMLElement | null = null;
    if (!approved && reasonText !== undefined) {
      reasonEl = document.createElement("div");
      reasonEl.className = "lumir-hp-term-reason";
      reasonEl.textContent = t("D408", { reason: reasonText });
      term.append(reasonEl);
    }
    if (termBody !== null) term.append(termBody);
    pending.wrap.replaceWith(term);

    // 块内行替换成终态单元（折叠时整单元随块隐藏）+ running 指针清掉 + done 抑制槽。
    let owningBlock: ToolsBlock | null = null;
    for (const block of [activeTools, ...sealedToolBlocks]) {
      if (block === null) continue;
      const index = block.rows.indexOf(row);
      if (index >= 0) {
        block.rows[index] = term;
        owningBlock = block;
      }
      if (block.running === row) block.running = null;
    }
    {
      const entry: SettledApprovalCall = {
        name: pending.tool,
        row,
        block: owningBlock ?? ensureToolsBlock(),
        approved,
        consumed: false,
        callId: pending.callId ?? null,
        arrivalSeq: pending.arrivalSeq,
      };
      if (entry.callId !== null) {
        settledApprovalCalls.set(entry.callId, entry);
      } else {
        const queue = settledApprovalQueue.get(entry.name) ?? [];
        queue.push(entry);
        settledApprovalQueue.set(entry.name, queue);
      }
    }

    decidedApprovals.set(pending.id, {
      id: pending.id,
      tool: pending.tool,
      approved,
      reason: reasonText,
      ts: decidedAt,
      element: term,
      outcomeEl,
      whenEl,
      reasonEl,
      summaryEl,
    });
  }

  /**
   * 终态统一撤回（change fix-harness-approval-visibility-nov23 design §3.3 / §4）：
   * `done` / `error` / `aborted` 收尾时仍挂在集合里的批准项走这一个出口——撤卡、解壳回工具行、
   * 按原因标注（aborted → D383「已停止」；done / error / stale → D977「未执行」）、清空集合、
   * 使决策闭包失效（闭包只兑现 `pendingApprovals.delete`，集合清空后再点也返回假）、清
   * done 抑制槽，最后重施一次状态。
   *
   * 这是 **MUST NOT 只隐藏状态词** 的落点：卡片元素整体移除、按钮不可点；行若仍是
   * `is-running`（未翻面）就地翻 `is-fail` 并写标签；后端 Withdrawn 的失败摘要已先翻面的
   * （aborted 正常路径）保持它自己的标签，不覆盖。
   *
   * `stale` 与 done / error 同标签：这一轮已经结束（或从未被后端承认），调用没有执行。
   */
  function withdrawPendingApprovals(reason: "aborted" | "unfinished" | "stale"): void {
    const labelKey = reason === "aborted" ? "D383" : "D977";
    for (const pending of pendingApprovals.values()) {
      closeScriptDialog(pending.element);
      pending.element.remove();
      pending.wrap.replaceWith(pending.row);
      pending.row.classList.remove("is-waiting");
      if (pending.row.classList.contains("is-running")) {
        pending.row.classList.replace("is-running", "is-fail");
        pending.row.replaceChildren(
          createToolIcon("fail"),
          createToolText(pending.tool, pending.argsText, t(labelKey), pending.targets),
        );
      }
      for (const block of [activeTools, ...sealedToolBlocks]) {
        if (block !== null && block.running === pending.row) block.running = null;
      }
    }
    pendingApprovals.clear();
    // 正常终态时 pending 可能已为空（全部决策并 done 完），配对表仍要清——否则已消费的
    // tombstone 与 DOM 引用跨轮累积，并扩大未来 call_id 碰撞时的误配对面。
    clearSettledApprovalCalls();
    refreshApprovalSignal();
  }

  function appendApproval(request: {
    id: string;
    tool: string;
    diff?: string | undefined;
    argv?: string[] | undefined;
    purpose?: string | undefined;
    /** 判定依据（M459 契约：哪一层让这次调用进闸）——层级来自 Rust 判定管线，前端不推导。 */
    reason?: DecisionReason | undefined;
    /** 定时任务预览（change add-cron-conversational-registration §6.3；其它工具缺键）。 */
    cronTask?: CronTaskPreview | undefined;
    /** 策略变更预览（change add-vault-permission-policy-dec12；其它工具缺键）。 */
    policyChange?: PolicyChangePreview | undefined;
    web?: WebApprovalPayload | undefined;
  }): void {
    // 陈旧守卫（change fix-harness-approval-visibility-nov23 design §2.1）：相位空闲时没有在途
    // 轮次可依附——旧快照缺在途读数而带待决列表、或终态之后迟到的 live 请求，都按陈旧项丢弃：
    // 不建流式泡 / 工具块、不落卡、不入集合（快照与 live 同一判据）。MUST NOT 在前端复活卡片。
    if (currentActivity().phase === "idle") return;
    // 重复投递幂等：同一 id 已在待决（重复事件）或已决策（快照比后端决策回包更早），
    // MUST NOT 再挂第二张卡 / 再触发一次状态写入。
    if (pendingApprovals.has(request.id) || decidedApprovals.has(request.id)) return;
    // 收敛单行生命周期（M406，原型 variant B）：批准卡不再独立挂 transcript 末尾，而是
    // 就地挂进该调用工具行的 .lumir-hp-pend 壳——同一行承载「运行中 → 等待批准 → 终态」
    // 全生命周期；其后的思考块 / 正文段按到达序追加在工具块之后，自然落在卡之后
    // （reject 后思考落点问题随之结构性消解）。
    ensureStreamingMessage();
    const block = ensureToolsBlock();
    const argsText = approvalArgsText(request);
    const pathTargets = approvalPathTargets(request);
    let row = block.running;
    // 同块并发待批（delta spec「多个待批项逐个清算」）：`block.running` 仍是上一条待决行时，MUST NOT
    // 复用它——复用会把上一条已挂的 `.lumir-hp-pend` 壳连同它自己的卡一起 replaceWith 掉，第一项
    // 的卡在第二项到达时静默消失。已在待决壳里的行另起一行（追加在块尾），两条卡各自可决策。
    if (row !== null && row.closest(".lumir-hp-pend") !== null) row = null;
    // 批准请求的 id 是 ap-N，工具 done 带的是模型 call_id；两者只在 live 路径靠**这条
    // started 行**关联（同一 handle_call 先发 started 再发 approval_request）。快照恢复 /
    // 协议外到达没有 started 行 ⇒ callId 缺席，决策后走同名 + 调用顺序 FIFO。
    let callId: string | undefined;
    if (row !== null) {
      // started 行就地升级：截断摘要换成批准载荷全文 +「等待批准」尾注。
      callId = startedCallIds.get(row);
      startedCallIds.delete(row);
      startedArgs.delete(row);
      row.classList.add("is-waiting");
      row.replaceChildren(
        createToolIcon("running"),
        createToolText(request.tool, argsText, t("D416"), pathTargets),
      );
    } else {
      // 无 running 行（快照恢复的 pending_approval / 协议外到达）：补建待决行。
      row = document.createElement("div");
      row.className = "lumir-hp-tool-row is-running is-waiting";
      row.append(
        createToolIcon("running"),
        createToolText(request.tool, argsText, t("D416"), pathTargets),
      );
      block.el.append(row);
      block.rows.push(row);
      block.running = row;
    }

    const el = document.createElement("div");
    el.className = "lumir-hp-approval";
    // 小时级创建卡的窄卡容器查询标记（change add-hourly-approval-card-schedule-dec23）：
    // 每日与删除卡不带此标记，窄卡适配只作用域小时级创建。
    if (request.cronTask?.every_hours !== undefined) el.dataset.cronHourly = "";
    // 脚本任务卡（change add-cron-script-executor-dec22）：窄卡容器查询标记 + 网络档标记。
    if (request.cronTask?.script !== undefined) {
      el.dataset.cronScript = request.cronTask.script.network;
      if (request.cronTask.script.invalid) el.dataset.cronScriptInvalid = "";
    }
    const titleEl = document.createElement("div");
    titleEl.className = "lumir-hp-approval-title";
    el.append(titleEl);
    // 判定依据行（M459）：这次**为什么**进闸——先回答疑惑，再看要批准什么。层级由 Rust 判定
    // 管线产出（批准请求事件 / 快照两条通道），前端只按 kind 取文案（MUST NOT 自行推导）；
    // 文本在 relabelApproval 里落（chrome 文案随语言重取）。无依据（旧载荷 / 不可上卡的层）
    // 时不建元素——不出空行、不伪造。样式见 src/harness-panel.css 的 `.lumir-hp-approval-basis`
    //（次级灰信息副行；M459 起该文件在改动面内）。
    if (approvalReasonText(request.reason) !== null) {
      const basis = document.createElement("div");
      basis.className = "lumir-hp-approval-basis";
      el.append(basis);
    }
    if (request.web !== undefined) {
      const webEl = document.createElement("div");
      webEl.className = "lumir-hp-approval-web";
      renderWebApprovalBlock(webEl, request.web);
      el.append(webEl);
    }
    // 定时任务要素块（change add-cron-conversational-registration design §6.3）：紧跟判定依据
    // 行之后、diff / argv 与按钮之前——与它们同一层级。内容全来自批准载荷（含线程算好的
    // skip_today），随语言重绘走 relabelApproval。
    if (request.cronTask !== undefined) {
      const cronEl = document.createElement("div");
      cronEl.className = "lumir-hp-approval-cron";
      renderCronTaskBlock(cronEl, request.cronTask);
      el.append(cronEl);
    }
    // 策略变更块（change add-vault-permission-policy-dec12 design §5.2）：逐条「变更 + 效果」，
    // 紧跟判定依据行；下方的用途句即模型自述的 `reason`。没有「本会话不再问」「以后都允许」。
    if (request.policyChange !== undefined) {
      const policyEl = document.createElement("div");
      policyEl.className = "lumir-hp-approval-policy";
      renderPolicyChangeBlock(policyEl, request.policyChange);
      el.append(policyEl);
    }
    // 模型自述的用途句（M407 契约 purpose 字段）：有则在命令 / diff 上方显眼位置展示——
    // 信任边界：purpose 只是阅读辅助，命令原文永远完整可见、不被替代或截断。
    if (typeof request.purpose === "string" && request.purpose.trim() !== "") {
      const purposeEl = document.createElement("div");
      purposeEl.className = "lumir-hp-approval-purpose";
      purposeEl.textContent = request.purpose;
      el.append(purposeEl);
    }
    if (request.diff !== undefined) {
      const pre = document.createElement("pre");
      pre.className = "lumir-hp-diff";
      for (const line of request.diff.split("\n")) {
        const lineEl = document.createElement("div");
        lineEl.textContent = line;
        if (line.startsWith("+")) lineEl.className = "lumir-hp-diff-add";
        else if (line.startsWith("-")) lineEl.className = "lumir-hp-diff-del";
        else if (line.startsWith("@@")) lineEl.className = "lumir-hp-diff-hunk";
        pre.append(lineEl);
      }
      el.append(pre);
    } else if (request.argv !== undefined) {
      const pre = document.createElement("pre");
      pre.className = "lumir-hp-argv";
      // 组合命令的连接符拆段（M414，design §3.4）：`cmd1; cmd2 && cmd3` / 管道 / 解释器
      // eval 一行挤在一起最难人工核对——按 `;` `&&` `||` `|` `&` 与换行换行排版，
      // 每段一行、连接符起首。纯呈现层：`join("")` 逐字符等于原文（不改判定、不截断、
      // 不重排），命令原文因此仍完整可见。
      for (const segment of splitCommandSegments(formatArgv(request.argv))) {
        const lineEl = document.createElement("div");
        lineEl.className = "lumir-hp-argv-seg";
        lineEl.textContent = segment;
        pre.append(lineEl);
      }
      el.append(pre);
    }
    // vault_delete 的批准卡附一句后果说明（design §5.1：路径 + 「移入系统废纸篓、可恢复」；
    // 后端 approval_preview 只给路径，这句按契约归面板侧）。语义是**如实说可恢复**——
    // 工具底层只有 trash_entry，永久删除路径不存在。
    if (request.tool === "vault_delete") {
      const note = document.createElement("div");
      note.className = "lumir-hp-approval-note";
      note.textContent = t("D435");
      el.append(note);
    }
    // 多行原因框（M406）：裸 Enter = 换行（textarea 原生行为），⌘/Ctrl+Enter = 提交拒绝
    // （与按钮同一路径）；IME 组合期不接管。aria-label 与 placeholder 同源（D338）——
    // WKWebView 对只有 placeholder 的 textarea 不暴露 AX 名（占位文案落成子 StaticText），
    // 无名的框在 AX 树里无法按名定位（73 号验收实证）。
    const reason = document.createElement("textarea");
    reason.className = "lumir-hp-reason";
    reason.rows = 2;
    reason.setAttribute("aria-label", t("D338"));
    const actions = document.createElement("div");
    actions.className = "lumir-hp-approval-actions";
    const approve = document.createElement("button");
    approve.type = "button";
    approve.dataset.act = "approve";
    const reject = document.createElement("button");
    reject.type = "button";
    reject.dataset.act = "reject";
    // 脚本任务（change add-cron-script-executor-dec22）：卡上不放采纳钮——卡上主钮是「查看并确认」，
    // 打开原生模态 <dialog> 宽预览（顶层渲染，不受面板宽度限制；Esc / 返回关闭不做决定）；
    // 采纳只在预览里。预览不全 / 互相矛盾时预览里的采纳禁用，只能拒绝。
    const scriptPreview = request.cronTask?.script;
    let dialog: HTMLDialogElement | null = null;
    let dialogApprove: HTMLButtonElement | null = null;
    let dialogReject: HTMLButtonElement | null = null;
    if (scriptPreview !== undefined && request.cronTask !== undefined) {
      approve.dataset.act = "review";
      approve.className = "lumir-hp-script-review";
      dialog = document.createElement("dialog");
      dialog.className = "lumir-hp-script-dialog";
      const titleId = `lumir-hp-script-dialog-title-${request.id}`;
      dialog.setAttribute("aria-labelledby", titleId);
      const head = document.createElement("h1");
      head.className = "lumir-hp-script-dialog-title";
      head.id = titleId;
      const body = document.createElement("div");
      body.className = "lumir-hp-script-dialog-body";
      renderScriptDetail(body, request.cronTask, scriptPreview);
      const foot = document.createElement("div");
      foot.className = "lumir-hp-approval-actions lumir-hp-script-dialog-actions";
      const back = document.createElement("button");
      back.type = "button";
      back.dataset.act = "back";
      back.autofocus = true;
      back.addEventListener("click", () => dialog?.close());
      dialogApprove = document.createElement("button");
      dialogApprove.type = "button";
      dialogApprove.dataset.act = "approve";
      dialogApprove.disabled = scriptPreview.invalid;
      dialogReject = document.createElement("button");
      dialogReject.type = "button";
      dialogReject.dataset.act = "reject";
      foot.append(dialogApprove, dialogReject, back);
      dialog.append(head, body, foot);
      // Esc 由原生模态 dialog 处理（关闭、不决策）；只拦冒泡，免得面板 / 编辑器的全局 Esc 再处理一遍。
      // ⌃G 与 Esc 同口径（escape-router 的唯一准入）：模态预览打开时只关预览自己，MUST NOT 冒泡到
      // 窗口级路由去关压在模态之下的别的层。
      const modalEl = dialog;
      dialog.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          return;
        }
        if (quitDisposition(event) === "close") {
          event.preventDefault();
          event.stopPropagation();
          modalEl.close();
        }
      });
    }
    actions.append(approve, reject);
    el.append(reason, actions);
    if (dialog !== null) el.append(dialog);

    // 批准卡只有采纳 / 拒绝两个决策动作（change replace-permission-modes-with-review-tiers-dec12）：
    // 「采纳且本会话不再问」与「以后都允许」随旧三档退役；人对越界动作的批准只对这一次调用有效。

    const wrap = document.createElement("div");
    wrap.className = "lumir-hp-pend";
    row.replaceWith(wrap);
    wrap.append(row, el);

    const pending: PendingApproval = {
      id: request.id,
      callId,
      arrivalSeq: (approvalArrivalSeq += 1),
      tool: request.tool,
      diff: request.diff,
      argv: request.argv,
      purpose: request.purpose,
      reason: request.reason,
      cronTask: request.cronTask,
      policyChange: request.policyChange,
      web: request.web,
      argsText,
      targets: pathTargets,
      element: el,
      row,
      wrap,
    };
    pendingApprovals.set(request.id, pending);
    relabelApproval(pending);
    // 卡片与状态同帧出现（design §3.4）：集合与卡都就位之后、内容增长之前重施一次。
    refreshApprovalSignal();

    // 未决项不自动超时：唯一的出口是 Alex 点击 / ⌘Enter。决策幂等——重复触发不会向后端
    // 发第二次（pendingApprovals.delete 只兑现一次）；决策后同一行就地收敛为终态记录
    // （settleApprovalRecord），元素留在 transcript 里作决策记录。
    const decide = (approved: boolean): void => {
      if (approved && scriptPreview !== undefined && (scriptPreview.invalid || dialog?.open !== true)) return;
      if (!pendingApprovals.delete(request.id)) return;
      const reasonText = reason.value.trim();
      settleApprovalRecord(pending, approved, reasonText === "" ? undefined : reasonText, Date.now());
      // 决策后同一同步批次内退出待批（最后一项决策才退场；多项时集合仍非空，判据自然维持）。
      refreshApprovalSignal();
      approveInView(
        request.id,
        approved,
        reasonText === "" ? undefined : reasonText,
      ).catch((e: unknown) => appendError(() => t("D348", { message: errorMessage(e) })));
    };
    if (dialog !== null) {
      const modal = dialog;
      approve.addEventListener("click", () => modal.showModal());
      dialogApprove?.addEventListener("click", () => decide(true));
      dialogReject?.addEventListener("click", () => decide(false));
    } else {
      approve.addEventListener("click", () => decide(true));
    }
    reject.addEventListener("click", () => decide(false));
    reason.addEventListener("keydown", (event: KeyboardEvent) => {
      // IME 组合期让路（合同 docs/specs/text-input-faces.md 的 T4）：组合期的 ⌘Enter 不是
      // 「拒绝」意图，不消费。确认拍是无修饰 Enter，组合键不需要确认窗。
      if (isImeKeydown(event)) return;
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        decide(false);
      }
    });

    syncEmptyHint();
    follow.contentGrew(); // 分流表 #9：批准卡不拽视口（D5），未读圆点提示
  }

  // ── 思考块（M363，原型屏 9 形态合同）────────────────────────────────────────
  // 折叠 = 默认（含流式期间）：单行 chevron +「思考过程 · N 秒」（D388）；展开 = 左边线 +
  // 次级灰正文（模型思考原文，textContent 注入——本模块渲染纪律不变）。多块按块序号序、
  // 无思考不渲染块（零噪声——没有 reasoning_chunk 就不建元素）。思考块 / 工具块 / 正文段
  // 在消息内严格按事件到达序排列（M383 合同，交错矩阵由 m383 视觉场景的结构断言守；
  // 旧「块在前正文在后」的锚定插入在 think↔text 交错时把思考块倒置到在途工具块之前，
  // Alex 2026-10-08 截图实证，已退役）。
  // 活会话快照的面板记录不带 reasoning（思考只在 live 事件流里）——只有恢复重建的消息
  // （M398，`PanelMessage.reasoning`）才带 reasoning 明文；两条路径的思考块都走本段渲染件，
  // 取不到明文就不建块（不伪造）。
  // **折叠态是两条路径共用的默认**（M542，Alex 2026-10-16：恢复会话里 thinking 默认展开，
  // 与默认渲染不一致；不变量 = 恢复渲染的各类块展开态与默认渲染一致）。恢复路径唯一缺的
  // 读数只有**时长**（wire 只带 reasoning 明文、不带「思考了多久」），故它的折叠行走无时长
  // 变体 D468，不写数字（M398「不伪造读数」的立意保留，时长缺席是有意的，不是缺漏）。

  /** 思考块的 DOM 面：元素长驻已沉淀的消息内（终态后数据引用释放，重渲只走 relabel）。 */
  interface ThinkingView {
    el: HTMLElement;
    head: HTMLButtonElement;
    text: HTMLElement;
    body: HTMLElement;
  }

  /** 折叠行的 chevron（i18n-exempt 图形，右转 90° 表展开态——CSS 随 .is-open 旋转）。 */
  function createThinkChev(): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "9");
    svg.setAttribute("height", "9");
    svg.setAttribute("viewBox", "0 0 10 10");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M3.5 2.5 6 5l-2.5 2.5");
    svg.append(path);
    return svg;
  }

  /** 建思考块视图（默认折叠）。head 钮的可见文本由调用方填：活会话 = `flushThinkingViews`
   *  写 D388 整串（chevron + 时长），恢复路径 = `createRestoredThinking` 写 D468（无时长）。 */
  function createThinkingView(): ThinkingView {
    const el = document.createElement("div");
    el.className = "lumir-hp-think";
    const head = document.createElement("button");
    head.type = "button";
    head.className = "lumir-hp-think-head";
    head.setAttribute("aria-expanded", "false");
    const text = document.createElement("span");
    text.className = "lumir-hp-think-text";
    head.append(createThinkChev(), text);
    const body = document.createElement("div");
    body.className = "lumir-hp-think-body";
    body.hidden = true;
    head.addEventListener("click", () => {
      const open = head.getAttribute("aria-expanded") !== "true";
      head.setAttribute("aria-expanded", String(open));
      el.classList.toggle("is-open", open);
      body.hidden = !open;
    });
    el.append(head, body);
    return { el, head, text, body };
  }

  /** 思考块的 DOM 落位（M383 到达序合同）：思考块 / 工具块 / 正文段在消息内严格按事件
   *  到达序排列——结构性创建一律追加到流式消息尾（= 当时的到达序尾），由
   *  flushPendingStructures 按到达序排好计划后调用；不再锚定首个正文段（旧锚点在
   *  「首个正文段已建、思考后到」时把思考块跳到在途工具块与首轮正文之前，时序倒置）。
   *  思考落在工具行之间时把在途工具块封板（与开新正文段同口径：块序 = 时序，工具行
   *  不被跨块合并抹平）。views 按块序号查找（块序 = DOM 序，后端按序发出，乱序到达由
   *  accumulate 的排序兜底）。 */
  const thinkingViews = new Map<number, ThinkingView>();

  /** 思考块视图的结构落位（调用方保证按到达序调用）：追加到流式消息尾 + 封板在途工具块。
   *  正文段不在此封板——段的去留由 flushPendingStructures 的段位次按「开段是否在到达序尾」
   *  判定（正文缓冲属于更早到达时，开段本来就排在正确的位置）。 */
  function placeThinkingView(index: number): void {
    const host = streamingEl;
    if (host === null) return; // 轮次闸门已挡内容事件；防御性兜底，不静默造孤儿块。
    if (activeTools !== null) {
      sealedToolBlocks.push(activeTools);
      activeTools = null;
    }
    const view = createThinkingView();
    host.append(view.el);
    thinkingViews.set(index, view);
  }

  /** 按到达序合并执行待建的思考块视图与正文段（M383）：同帧内交错到达的
   *  text_chunk / reasoning_chunk 在此按各自的首达序号排序落位——think→text 与
   *  text→think 同帧混达时 DOM 序仍 = 事件序。正文段的位次规则：缓冲正文落「当前开段」
   *  仅当开段装着更早到达的正文且仍在到达序尾；否则（开段已被本计划早前位次的思考占走
   *  位次，或开段尚空）封段开新——段在思考 / 工具处切分，后到的正文不进早前的段。 */
  function flushPendingStructures(): void {
    if (pendingThinkCreates.length === 0 && pendingSegSeq === null) return;
    const thinks = pendingThinkCreates;
    pendingThinkCreates = [];
    const segSeq = pendingSegSeq;
    pendingSegSeq = null;
    type Step = { kind: "think"; index: number; seq: number } | { kind: "seg"; seq: number };
    const plan: Step[] = [
      ...thinks.map((p): Step => ({ kind: "think", index: p.index, seq: p.seq })),
      ...(segSeq !== null ? [{ kind: "seg", seq: segSeq } as Step] : []),
    ];
    plan.sort((a, b) => a.seq - b.seq);
    for (const step of plan) {
      if (step.kind === "think") {
        placeThinkingView(step.index);
      } else if (chunkBuffer !== "") {
        const seg = currentSeg;
        if (seg === null) {
          ensureCurrentSegment();
        } else if (seg.source !== "" && streamingEl?.lastElementChild !== seg.el) {
          // 开段已被本计划早前位次的思考占了它后面的位置：缓冲正文属于更晚到达，封段开新。
          currentSeg = null;
          ensureCurrentSegment();
        }
        // else：开段仍在到达序尾且装着更早正文（或尚空待装）——缓冲正文继续落它，位置本就正确。
      }
    }
  }

  /** rAF 合帧更新思考块的时长读数与正文（结构落位见 flushPendingStructures——视图
   *  创建与内容写入分离：前者按到达序，后者只认数据）。折叠态不影响流入（想看的人点开
   *  即直播）。 */
  function flushThinkingViews(): void {
    if (!thinkingDirty) return;
    thinkingDirty = false;
    for (const block of thinkingBlocks) {
      const view = thinkingViews.get(block.index);
      if (view === undefined) continue; // 结构创建被轮次闸门丢弃的防御路径（正常不触发）。
      const sec = thinkingDurationSec(block);
      view.el.dataset.sec = String(sec);
      view.text.textContent = t("D388", { sec });
      view.body.textContent = block.text;
    }
  }

  /** 思考块头随语言重渲（meta chrome，与 who/when、工具摘要同口径——已定格的 data-sec
   *  是事实读数，重取 D388 模板即可；正文是模型原文，不随语言改写）。恢复路径的折叠行
   *  无时长读数（`dataset.restored`，见 `createRestoredThinking`）：重取无时长的 D468，
   *  MUST NOT 走 D388——那条模板的 `{sec}` 只能拿 0 填空，重渲会把「时长未知」变成
   *  「思考了 0 秒」的伪造读数（M542）。 */
  function relabelThinkingViews(): void {
    for (const el of transcript.querySelectorAll<HTMLElement>(".lumir-hp-think")) {
      const text = el.querySelector(".lumir-hp-think-text");
      if (text === null) continue;
      text.textContent =
        el.dataset.restored === "1"
          ? t("D468")
          : t("D388", { sec: Number(el.dataset.sec ?? "0") });
    }
  }

  // ── 流式 assistant 消息 ──────────────────────────────────────────────────
  function ensureStreamingMessage(at: number | null = Date.now()): void {
    if (streamingEl !== null) return;
    streamingEl = document.createElement("div");
    streamingEl.className = "lumir-hp-msg lumir-hp-msg-assistant";
    // 流式期间不渲染操作行：只记时刻（终态 finalize 时建带 when 的操作行）；who 只剩角色。
    stampMessageMoment(streamingEl, at);
    streamingEl.append(createWhoLine("assistant"));
    // 正文段与工具块按到达序懒建追加（who 行之后），见 textSegments 的注释。
    appendTranscriptNode(streamingEl);
    streamingText = "";
    syncEmptyHint();
    syncLatestRound();
  }

  /** 当前文本段（无则建）——正文 chunk 的落点；开出新段时把在途工具块封板（其后的
   *  工具行属于新的一块，工具行与时序一一对应的粒度因此不被跨段合并抹平）。 */
  function ensureCurrentSegment(): TextSegment {
    if (currentSeg !== null) return currentSeg;
    if (streamingEl === null) {
      // 调用方（flushChunks）已先 ensureStreamingMessage——防御性兜底，不静默造孤儿段。
      ensureStreamingMessage();
    }
    if (activeTools !== null) {
      sealedToolBlocks.push(activeTools);
      activeTools = null;
    }
    const el = document.createElement("div");
    el.className = "lumir-hp-body";
    const tailEl = document.createElement("div");
    tailEl.className = "lumir-hp-md-tail";
    el.append(tailEl);
    streamingEl!.append(el);
    currentSeg = { el, tailEl, source: "", renderedFinalized: 0 };
    textSegments.push(currentSeg);
    return currentSeg;
  }

  /** rAF 合帧：chunk 只进缓冲，真正的 DOM 写入每帧至多一次。 */
  function scheduleFlush(): void {
    if (flushScheduled) return;
    flushScheduled = true;
    requestAnimationFrame(() => {
      flushScheduled = false;
      flushChunks();
      // M644（design §3.3）：本拍已在 scroll 事件之后——following 下把本帧排队的写底就地落地
      //（再等一帧只会让视口永远落后一帧的增量）；detached 下补一次未读扫描。
      // 纯思考帧 flushChunks 早退、不经过 contentGrew，但思考块结构（块头）与正文确实让
      // transcript 变高：两态都必须先报一次增长，否则 following 下 flushNow 没有排队的写底、
      // 视口停在思考开始前的位置，直到首个正文分片才追上（dec15 实测：发送后思考期落后 59px
      // 且随思考块增多累积）。contentGrew 在 following 下只排队，flushNow 随即就地落地。
      follow.contentGrew();
      follow.flushNow();
    });
  }

  function flushChunks(): void {
    // 结构先行：按到达序合并落位待建的思考块视图与正文段（M383），再上思考内容、正文。
    flushPendingStructures();
    flushThinkingViews();
    if (chunkBuffer === "") return;
    ensureStreamingMessage();
    // 段位次已保证开段在场（缓冲非空 ⇒ pendingSegSeq 非空 ⇒ flushPendingStructures 落位）；
    // ensureCurrentSegment 此处是防御性兜底（幂等：开段在场即原样返回）。
    const seg = ensureCurrentSegment();
    seg.source += chunkBuffer;
    streamingText += chunkBuffer;
    chunkBuffer = "";
    // 已完成块：渲染过一次就冻结（游标只前进）；进行中的末块整段重渲。逐段进行——
    // 块边界判定只看本段自己的源（段边界 = 工具发生处，跨段的松散结构本来就是两段）。
    const boundary = finalizedUpTo(seg.source);
    // 尾块先清空再取游标：当前段恒在消息末尾，清空后消息里已上屏的正文都在本次渲染之前。
    seg.tailEl.replaceChildren();
    const segLinks: PathLinkRenderContext = { ...pathLinks, cursor: bodyCursorOf(streamingEl) };
    if (boundary > seg.renderedFinalized) {
      const grown = seg.source.slice(seg.renderedFinalized, boundary);
      const finalizedEl = document.createElement("div");
      finalizedEl.className = "lumir-hp-md-final";
      renderMarkdownInto(finalizedEl, grown, segLinks, blockOpeners);
      seg.el.insertBefore(finalizedEl, seg.tailEl);
      seg.renderedFinalized = boundary;
    }
    renderMarkdownInto(seg.tailEl, seg.source.slice(seg.renderedFinalized), segLinks, blockOpeners);
    if (streamingEl !== null) applyShortPathLabels(streamingEl);
    follow.contentGrew(); // 分流表 #10：主战场——修前这里每帧无条件写底
  }

  /** 一轮结束：对每个文本段的完整源做一次全量重渲（增量渲染的近似在松散列表等形态上
   *  收敛于此——按段收敛：段边界是工具发生处，渲染语义本就独立）。工具块（在途 + 已封板）
   *  随轮次终态折叠收尾，交错位置不动。完成后挂复制钮：源 = 模型原始输出（全部文本段
   *  的拼接）。思考块随轮次定格：flush 已把末态时长/正文上屏，这里只释放数据引用——
   *  元素留在消息内（到达序位置，M383），复制源不含思考内容（复制源 = 正文源文本，单一真源）。
   *  返回沉淀的消息元素（中断标注等终态修饰用；无流式内容时返回 null）。 */
  function finalizeStreamingMessage(): HTMLElement | null {
    flushChunks();
    // 工具清单随轮次终态收尾（幂等；done / aborted / error 三个事件出口共用本出口）：
    // 在途块经 collapseTools、封板块逐一折叠——交错在段之间的每块各自收尾。
    collapseTools();
    for (const block of sealedToolBlocks) collapseBlock(block);
    sealedToolBlocks = [];
    if (streamingEl === null) return null;
    const el = streamingEl;
    // 全量重渲按段序共用一份游标（简写跨正文段连续、不跨消息），收尾再按整条消息算短名。
    const messageLinks: PathLinkRenderContext = { ...pathLinks, cursor: { lastFile: null } };
    for (const seg of textSegments) {
      seg.el.replaceChildren();
      renderMarkdownInto(seg.el, seg.source, messageLinks, blockOpeners);
    }
    applyShortPathLabels(el);
    // 终态才建操作行（流式期间不渲染 ⇒ 操作行出现即该轮结束信号）；纯工具轮（模型零正文产出）
    // 不挂复制钮——空源复制无意义，但操作行仍保留时间读数（与 appendUserMessage 同口径）。
    ensureMessageActions(el);
    if (streamingText !== "") attachCopyButton(el, streamingText);
    streamingEl = null;
    currentSeg = null;
    textSegments = [];
    streamingText = "";
    chunkBuffer = "";
    thinkingBlocks = [];
    thinkingViews.clear();
    thinkingDirty = false;
    pendingThinkCreates = [];
    pendingSegSeq = null;
    follow.contentGrew(); // 分流表 #11：轮次终态不强制回底（D6）
    syncLatestRound();
    return el;
  }

  /** 中断标注（M348，D383）：挂在被打断的 assistant 消息上的「已停止」徽标——
   *  事件路径（aborted 终态事件）与快照恢复路径（status="stopped" 的留存消息）共用。
   *  徽标是界面词，随语言重取（`relabelTranscriptMarks`；Alex 2027-01-02 裁决「标注跟着语言换」）。 */
  function attachStoppedMark(el: HTMLElement): void {
    const mark = document.createElement("span");
    mark.className = "lumir-hp-stopped";
    mark.textContent = t("D383");
    appendMessageStatus(el, mark);
  }

  /** 失败轮半截正文的「未完成」标记（change add-harness-turn-retry-nov23 design §9.2）：
   *  与「已停止」同型的 live 面标记，只换文案；不进 panel / 快照 / 恢复。重试成功后的新回答
   *  另起一条 assistant 消息，MUST NOT 替换或删除这条旧内容。 */
  /** 重试动作的文案重绘（语言切换路径）：错误行动作与尾部动作行同口径。 */
  function relabelRetryActions(): void {
    if (errorRetryEl !== null) {
      errorRetryEl.textContent = t("D962");
      errorRetryEl.title = t("D962");
      errorRetryEl.setAttribute("aria-label", t("D962"));
    }
    if (retryTailEl !== null) {
      const label = retryTailEl.querySelector(".lumir-hp-retry-label");
      if (label !== null) label.textContent = t("D963");
      const btn = retryTailEl.querySelector<HTMLButtonElement>(".lumir-hp-retry-btn");
      if (btn !== null) {
        btn.textContent = t("D962");
        btn.title = t("D962");
        btn.setAttribute("aria-label", t("D962"));
      }
    }
  }

  /** 已上屏状态标注的文案重取（Alex 2027-01-02 裁决「标注跟着语言换」）：只改界面词，不碰消息正文、
   *  压缩摘要正文与冲突块的 hash 读数。按类各一段（反向必红逐类删一段即红）。 */
  function relabelTranscriptMarks(): void {
    // 转向 / 已停止：两者共用 `.lumir-hp-stopped`，转向另带 `.lumir-hp-steer-interrupted`。
    for (const mark of transcript.querySelectorAll<HTMLElement>(".lumir-hp-steer-interrupted")) {
      mark.textContent = t("D1131");
    }
    for (const mark of transcript.querySelectorAll<HTMLElement>(".lumir-hp-stopped:not(.lumir-hp-steer-interrupted)")) {
      mark.textContent = t("D383");
    }
    for (const mark of transcript.querySelectorAll<HTMLElement>(".lumir-hp-incomplete")) {
      mark.textContent = t("D964");
    }
    // 压缩标记：标记行与折叠件的摘要钮是界面词；折叠件正文是压缩摘要（模型产出），不改写。
    for (const marker of transcript.querySelectorAll<HTMLElement>(".lumir-hp-compact")) {
      const line = marker.querySelector<HTMLElement>(".lumir-hp-compact-line");
      if (line !== null) line.textContent = t("D341");
      const summary = marker.querySelector<HTMLElement>(":scope > details > summary");
      if (summary !== null) summary.textContent = t("D342");
    }
    // 写冲突块：标题（文本节点 + 错误码 span）、副句与两个键名；错误码与 hash 读数是数据，不改写。
    for (const block of transcript.querySelectorAll<HTMLElement>(".lumir-hp-conflict")) {
      const head = block.querySelector<HTMLElement>(".lumir-hp-conflict-head");
      const headText = head === null ? undefined : [...head.childNodes].find((node) => node.nodeType === 3);
      if (headText !== undefined) headText.textContent = t("D1339");
      const sub = block.querySelector<HTMLElement>(".lumir-hp-conflict-sub");
      if (sub !== null) sub.textContent = t("D1340");
      const labels = block.querySelectorAll<HTMLElement>(".lumir-hp-conflict-kv > dt");
      if (labels[0] !== undefined) labels[0].textContent = t("D1341");
      if (labels[1] !== undefined) labels[1].textContent = t("D1342");
    }
  }

  function attachIncompleteMark(el: HTMLElement): void {
    const mark = document.createElement("span");
    mark.className = "lumir-hp-incomplete";
    mark.textContent = t("D964");
    appendMessageStatus(el, mark);
  }

  // ── 事件流 ───────────────────────────────────────────────────────────────
  /** 内容类事件（轮次闸门 M374 的管控面）：终态之后到达的一律丢弃。
   *
   *  元素类型钉死为 `HarnessEvent["type"]`：集合里拼错词元、或写进联合不存在的名字，
   *  编译期直接报错（`Set<string>` 时这些只会变成永不命中的死词元）。
   *  `title` / `notice` / `approval_request` **刻意不在闸门内**——它们不是「一轮的内容
   *  产出」：标题可在压缩收口之后才到（继承标题）、后台完成通知在没有回合进行时上屏、
   *  子运行的批准卡挂在任务区随 run 生命周期进出，都不受父轮次边界约束。
   *  联合新增 type 是否该进闸门，由 `handleEvent` 的 case 集合照常决定；闸门集合本身不
   *  必与联合一一对应。 */
  const GATED_EVENT_TYPES: ReadonlySet<HarnessEvent["type"]> = new Set<HarnessEvent["type"]>([
    "text_chunk",
    "reasoning_chunk",
    "tool_call",
    "usage",
    "compact",
  ]);

  // ── 子代理任务区：渲染与接线（change add-harness-subagents tasks §10，M590）──────────
  //
  // 渲染是**差量**的：行骨架建一次，读数就地更新（重建会丢批准卡原因框里正在输入的文字）；
  // 批准卡按 id 建一次、决策后移除。数据面全部来自事件与快照（`subruns` / `autoWake` /
  // `subrunUsage`），渲染点不推导状态（状态词与终态判据走纯映射）。

  /** 行图标：脉冲点（运行中）/ 暂停（等待批准、触顶）/ 对勾（完成）/ 叉（失败、停止）。 */
  function taskIcon(status: SubrunStatus): HTMLElement {
    const ic = document.createElement("span");
    ic.className = "lumir-tp-ic";
    ic.setAttribute("aria-hidden", "true");
    if (status === "running") {
      const pulse = document.createElement("span");
      pulse.className = "lumir-tp-pulse";
      ic.append(pulse);
      return ic;
    }
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "11");
    svg.setAttribute("height", "11");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    if (status === "waiting" || status === "partial") {
      const first = document.createElementNS(SVG_NS, "rect");
      first.setAttribute("x", "3");
      first.setAttribute("y", "2.5");
      first.setAttribute("width", "2");
      first.setAttribute("height", "7");
      first.setAttribute("rx", "0.6");
      const second = document.createElementNS(SVG_NS, "rect");
      second.setAttribute("x", "7");
      second.setAttribute("y", "2.5");
      second.setAttribute("width", "2");
      second.setAttribute("height", "7");
      second.setAttribute("rx", "0.6");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("stroke", "none");
      svg.append(first, second);
    } else {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute(
        "d",
        status === "done" ? "M2.5 6.5 5 9l4.5-5.5" : "M3.5 3.5l5 5M8.5 3.5l-5 5",
      );
      svg.append(path);
    }
    ic.append(svg);
    return ic;
  }

  function setRunStatusClass(el: HTMLElement, status: SubrunStatus): void {
    el.classList.remove("is-running", "is-waiting", "is-done", "is-partial", "is-failed", "is-stopped");
    el.classList.add(`is-${status}`);
  }

  function ensureRunRow(run: SubrunView): RunRowEls {
    const existing = runRowEls.get(run.runId);
    if (existing !== undefined) return existing;
    const el = document.createElement("div");
    el.className = "lumir-tp-run";
    el.dataset.run = run.runId;
    const head = document.createElement("button");
    head.type = "button";
    head.className = "lumir-tp-row";
    const icon = document.createElement("span");
    icon.className = "lumir-tp-ic-slot";
    const desc = document.createElement("span");
    desc.className = "lumir-tp-desc";
    const flag = document.createElement("span");
    flag.className = "lumir-tp-flag";
    flag.textContent = t("D489");
    // 一行 = 图标 + 一句话 + 一个读数（状态词 · 用时）；agent / 模型 / 用量收进详情页脚。
    const stateWord = document.createElement("span");
    stateWord.className = "lumir-tp-read lumir-tp-state";
    const read = document.createElement("span");
    read.className = "lumir-tp-read lumir-tp-elapsed";
    head.append(icon, desc, flag, stateWord, read);
    const body = document.createElement("div");
    body.className = "lumir-tp-body";
    body.hidden = true;
    const meta = document.createElement("div");
    meta.className = "lumir-tp-meta";
    const latest = document.createElement("div");
    latest.className = "lumir-tp-latest";
    const summary = document.createElement("div");
    summary.className = "lumir-tp-sum";
    summary.hidden = true;
    const usage = document.createElement("div");
    usage.className = "lumir-tp-usage-line";
    usage.hidden = true;
    const actions = document.createElement("div");
    actions.className = "lumir-tp-actions";
    const decisions = document.createElement("div");
    decisions.className = "lumir-tp-decisions";
    const approvals = document.createElement("div");
    approvals.className = "lumir-tp-asks";
    const denied = document.createElement("div");
    denied.className = "lumir-tp-denied";
    denied.hidden = true;
    // 详情顺序：最近步骤 → 摘要 → 被拒调用 → 决策 / 批准卡 → 动作（停止 / 知道了）→ 页脚（agent · 模型 · 用量）。
    body.append(latest, summary, denied, decisions, approvals, actions, meta, usage);
    el.append(head, body);
    taskList.append(el);
    head.addEventListener("click", () => {
      if (openRuns.has(run.runId)) openRuns.delete(run.runId);
      else openRuns.add(run.runId);
      renderTaskArea();
    });
    const els: RunRowEls = {
      el,
      head,
      icon,
      desc,
      flag,
      read,
      stateWord,
      body,
      meta,
      latest,
      summary,
      denied,
      usage,
      actions,
      decisions,
      approvals,
      cards: new Map(),
    };
    runRowEls.set(run.runId, els);
    return els;
  }

  /** 一行批准卡（卡体与父会话同款：diff / argv、判定依据、原因、批准 / 拒绝、「本会话不再问」）。
   *  复用 transcript 卡的样式类（`.lumir-hp-diff` / `.lumir-hp-reason` / `.lumir-hp-approval-actions`），
   *  卡片外壳用任务区自己的类——两条呈现路径互不干扰。 */
  function createTaskApprovalCard(run: SubrunView, request: TaskApprovalRequest): HTMLElement {
    const card = document.createElement("div");
    card.className = "lumir-tp-ask";
    card.dataset.approval = request.id;
    // 重取文案所需的输入留在卡上（`relabelTaskApprovalCard` 读；卡本身不重建）。
    card.dataset.tool = request.tool;
    card.dataset.hasDiff = String(request.diff !== undefined);
    card.dataset.agent = run.agent;
    card.dataset.description = run.description;
    const { ask, sub } = approvalAskOf(request.tool, request.diff !== undefined);
    const title = document.createElement("div");
    title.className = "lumir-tp-ask-title";
    title.append(document.createTextNode(ask));
    if (sub !== null) {
      const subEl = document.createElement("span");
      subEl.className = "lumir-tp-ask-sub";
      subEl.textContent = sub;
      title.append(subEl);
    }
    card.append(title);
    // 点名发起者（design §19.2）：卡片跟着发起者走，行内第一眼要看出「这是谁在等」。
    const from = document.createElement("div");
    from.className = "lumir-tp-ask-from";
    from.textContent = t("D517", { agent: run.agent, description: run.description });
    card.append(from);
    const basisText = approvalReasonText(request.reason);
    if (basisText !== null) {
      const basis = document.createElement("div");
      basis.className = "lumir-hp-approval-basis";
      basis.textContent = basisText;
      card.append(basis);
    }
    if (typeof request.purpose === "string" && request.purpose.trim() !== "") {
      const purpose = document.createElement("div");
      purpose.className = "lumir-hp-approval-purpose";
      purpose.textContent = request.purpose;
      card.append(purpose);
    }
    if (request.diff !== undefined) {
      const pre = document.createElement("pre");
      pre.className = "lumir-hp-diff";
      for (const line of request.diff.split("\n")) {
        const lineEl = document.createElement("div");
        lineEl.textContent = line;
        if (line.startsWith("+")) lineEl.className = "lumir-hp-diff-add";
        else if (line.startsWith("-")) lineEl.className = "lumir-hp-diff-del";
        else if (line.startsWith("@@")) lineEl.className = "lumir-hp-diff-hunk";
        pre.append(lineEl);
      }
      card.append(pre);
    } else if (request.argv !== undefined) {
      const pre = document.createElement("pre");
      pre.className = "lumir-hp-argv";
      for (const segment of splitCommandSegments(formatArgv(request.argv))) {
        const lineEl = document.createElement("div");
        lineEl.className = "lumir-hp-argv-seg";
        lineEl.textContent = segment;
        pre.append(lineEl);
      }
      card.append(pre);
    }
    // vault_delete 的后果说明与父会话的卡同一句（design §5.1：路径 + 移入废纸篓、可恢复）。
    if (request.tool === "vault_delete") {
      const note = document.createElement("div");
      note.className = "lumir-hp-approval-note";
      note.textContent = t("D435");
      card.append(note);
    }
    const reason = document.createElement("textarea");
    reason.className = "lumir-hp-reason";
    reason.rows = 2;
    reason.setAttribute("aria-label", t("D338"));
    const actions = document.createElement("div");
    actions.className = "lumir-hp-approval-actions";
    const approve = document.createElement("button");
    approve.type = "button";
    approve.dataset.act = "approve";
    approve.textContent = t("D336");
    const reject = document.createElement("button");
    reject.type = "button";
    reject.dataset.act = "reject";
    reject.textContent = t("D337");
    actions.append(approve, reject);
    card.append(reason, actions);
    const decide = (approved: boolean): void => {
      const reasonText = reason.value.trim();
      decideTaskApproval(request.id, approved, reasonText === "" ? undefined : reasonText);
    };
    approve.addEventListener("click", () => decide(true));
    reject.addEventListener("click", () => decide(false));
    reason.addEventListener("keydown", (event: KeyboardEvent) => {
      // IME 组合期让路（合同 docs/specs/text-input-faces.md 的 T4）：组合期的 ⌘Enter 不是
      // 「拒绝」意图，不消费。确认拍是无修饰 Enter，组合键不需要确认窗。
      if (isImeKeydown(event)) return;
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        decide(false);
      }
    });
    return card;
  }

  /** 子任务批准卡的文案重取（与主对话待决卡的 `relabelApproval` 同口径）：标题 / 副句 / 发起者 /
   *  判定依据 / 删除后果说明 / 原因框读屏名 / 两个按钮。用途与 diff 是数据，不动；原因框里的输入保留。 */
  function relabelTaskApprovalCard(card: HTMLElement): void {
    const { ask, sub } = approvalAskOf(card.dataset.tool ?? "", card.dataset.hasDiff === "true");
    const title = card.querySelector<HTMLElement>(".lumir-tp-ask-title");
    if (title !== null) {
      const textNode = [...title.childNodes].find((node) => node.nodeType === 3);
      if (textNode !== undefined) textNode.textContent = ask;
      const subEl = title.querySelector<HTMLElement>(".lumir-tp-ask-sub");
      if (subEl !== null && sub !== null) subEl.textContent = sub;
    }
    const from = card.querySelector<HTMLElement>(".lumir-tp-ask-from");
    if (from !== null) {
      from.textContent = t("D517", { agent: card.dataset.agent ?? "", description: card.dataset.description ?? "" });
    }
    // 判定依据行与删除类的后果说明同属 chrome 文案（主对话卡的 `relabelApproval` 同样重取）。
    // 依据要从请求里取：按卡 id 从 `taskApprovals` 取回，不在卡上另存一份。
    const request = taskApprovals.get(card.dataset.approval ?? "")?.request;
    const basisText = request === undefined ? null : approvalReasonText(request.reason);
    const basis = card.querySelector<HTMLElement>(".lumir-hp-approval-basis");
    if (basis !== null && basisText !== null) basis.textContent = basisText;
    const note = card.querySelector<HTMLElement>(".lumir-hp-approval-note");
    if (note !== null && card.dataset.tool === "vault_delete") note.textContent = t("D435");
    card.querySelector<HTMLElement>(".lumir-hp-reason")?.setAttribute("aria-label", t("D338"));
    const approve = card.querySelector<HTMLElement>("button[data-act=approve]");
    if (approve !== null) approve.textContent = t("D336");
    const reject = card.querySelector<HTMLElement>("button[data-act=reject]");
    if (reject !== null) reject.textContent = t("D337");
  }

  /** 批准 / 拒绝一张卡：命令钉在视图会话上（`ipc` 的令牌来源），并让账本把待批数减一。 */
  function approveInView(id: string, approved: boolean, reason?: string): Promise<void> {
    if (currentVault !== null && viewToken !== null) {
      sessionBook.dispatch(currentVault, viewToken, { type: "approval_decided" });
    }
    return harnessApprove(id, approved, reason);
  }

  /** 子运行批准项的决策入口：卡片退场 → 行内终态记录 → 行状态从「等待批准」回「运行中」。
   *  后端通道仍是 `harness_approve`（决策只回给发起者，Rust 侧按请求 id 找到通道）。 */
  function decideTaskApproval(
    id: string,
    approved: boolean,
    reasonText: string | undefined,
  ): void {
    const entry = taskApprovals.get(id);
    if (entry === undefined) return; // 幂等：重复点击不向后端发第二次
    taskApprovals.delete(id);
    taskDecidedApprovals.add(id);
    runRowEls.get(entry.runId)?.cards.get(id)?.remove();
    runRowEls.get(entry.runId)?.cards.delete(id);
    const list = taskDecisions.get(entry.runId) ?? [];
    list.push({ tool: entry.request.tool, approved, reason: reasonText });
    taskDecisions.set(entry.runId, list);
    subruns = detachRunApproval(subruns, id);
    approveInView(id, approved, reasonText).catch((e: unknown) =>
      appendError(() => t("D348", { message: errorMessage(e) })),
    );
    renderTaskArea();
  }

  /** 批准项挂进任务行（事件 / 快照两条通道共用）：行不存在时按来源补一条占位行——
   *  重载后面板没有在跑的 run 事件，但阻塞决策必须可见（design §19.2）。 */
  function attachTaskApproval(
    runId: string,
    request: TaskApprovalRequest,
    source: { agent: string; description: string },
  ): void {
    if (taskApprovals.has(request.id) || taskDecidedApprovals.has(request.id)) return;
    taskApprovals.set(request.id, { runId, request });
    if (!subruns.some((run) => run.runId === runId)) {
      subruns = [
        ...subruns,
        {
          runId,
          agent: source.agent,
          description: source.description,
          model: "",
          background: false,
          status: "running",
          rounds: 0,
          toolCalls: 0,
          lastTool: null,
          steps: [],
          elapsedMs: 0,
          inputTokens: 0,
          cachedTokens: 0,
          outputTokens: 0,
          segments: 1,
          segmentBase: null,
          stoppedBy: null,
          deniedCalls: 0,
          summaryChars: 0,
          summary: null,
          approvalIds: [],
        },
      ];
    }
    subruns = attachRunApproval(subruns, runId, request.id);
    openRuns.add(runId); // 待批行自动展开（阻塞决策不藏在折叠区里）
    renderTaskArea();
  }

  function updateRunRow(run: SubrunView, els: RunRowEls): void {
    setRunStatusClass(els.el, run.status);
    if (els.icon.firstChild === null || els.icon.dataset.status !== run.status) {
      els.icon.replaceChildren(taskIcon(run.status));
      els.icon.dataset.status = run.status;
    }
    els.desc.textContent = run.description;
    els.desc.title = run.description;
    els.flag.hidden = !run.background;
    // 状态词对每个相位都可见（状态不靠图例猜）；用时是 L0 的过程读数。
    els.stateWord.textContent = subrunStatusWord(run.status);
    els.stateWord.hidden = false;
    els.read.textContent = run.elapsedMs > 0 ? formatDuration(run.elapsedMs) : "";
    els.read.hidden = els.read.textContent === "";
    const attention = isUnconfirmedFailure(run, acknowledgedRuns);
    // 待批与待确认异常行自动展开：阻塞决策 / 结果确认都不得藏进折叠区。
    const expanded = openRuns.has(run.runId) || run.status === "waiting" || attention;
    els.head.setAttribute("aria-expanded", String(expanded));
    els.body.hidden = !expanded;
    if (!expanded) return;
    const meta = subrunDetailMeta(run);
    if (run.agent !== "") meta.unshift(run.agent);
    if (run.segments > 1) meta.push(t("D881", { segments: run.segments }));
    // 分隔符写成文本节点（不是只靠 flex gap）：读屏 / AX 树按空格拼接子节点，没有分隔符时
    // 「模型 mock 0 步 用时 0s」读不出字段边界（真机 201 现场）。
    const metaNodes: Node[] = [];
    meta.forEach((text, index) => {
      if (index > 0) metaNodes.push(document.createTextNode(" · "));
      const span = document.createElement("span");
      span.textContent = text;
      metaNodes.push(span);
    });
    els.meta.replaceChildren(...metaNodes);
    // 最近 4 步（后端留 20 条、前端同口径；原先只显示 1 条）。
    const recent = run.steps.slice(-4).map((step) => `${step.tool} ${step.summary}`);
    if (recent.length === 0 && run.lastTool !== null) recent.push(run.lastTool);
    els.latest.hidden = recent.length === 0;
    if (recent.length > 0) {
      const label = document.createElement("div");
      label.className = "lumir-tp-label";
      label.textContent = t("D1326");
      els.latest.replaceChildren(
        label,
        ...recent.map((text) => {
          const line = document.createElement("div");
          line.className = "lumir-tp-step";
          line.textContent = text;
          return line;
        }),
      );
    }
    els.denied.hidden = run.deniedCalls <= 0;
    els.denied.textContent = run.deniedCalls > 0 ? t("D1327", { count: run.deniedCalls }) : "";
    els.summary.hidden = run.summary === null || run.summary.trim() === "";
    if (run.summary !== null && run.summary.trim() !== "") {
      const label = document.createElement("span");
      label.className = "lumir-tp-label";
      label.textContent = `${t("D499")} `;
      const body = document.createElement("span");
      body.textContent = run.summary;
      els.summary.replaceChildren(label, body);
    }
    const usageText = subrunUsageLine(run);
    els.usage.hidden = usageText === "";
    els.usage.textContent = usageText;
    // 动作区：在跑可行停；后台异常终态行只有「知道了」（确认后行消失，同一 run 不再出现）。
    els.actions.replaceChildren();
    const canStop = run.status === "running" || run.status === "waiting";
    if (canStop) {
      const stop = document.createElement("button");
      stop.type = "button";
      stop.className = "lumir-tp-mini";
      stop.textContent = t("D490");
      // 读屏名与发送钮（D378，同名「停止」）区分开：真机 AX 选择器靠它定位本钮（M590 r1）。
      stop.setAttribute("aria-label", t("D522"));
      stop.addEventListener("click", (event: MouseEvent) => {
        event.stopPropagation();
        harnessSubagentStop(run.runId).catch((e: unknown) =>
          appendError(() => t("D348", { message: errorMessage(e) })),
        );
      });
      els.actions.append(stop);
      els.actions.hidden = false;
    } else if (attention) {
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "lumir-tp-mini";
      dismiss.textContent = t("D879");
      dismiss.addEventListener("click", (event: MouseEvent) => {
        event.stopPropagation();
        acknowledgedRuns.add(run.runId);
        if (acknowledgedRuns.size > 200) {
          const oldest = acknowledgedRuns.values().next().value;
          if (typeof oldest === "string") acknowledgedRuns.delete(oldest);
        }
        persistAcknowledgedRuns();
        renderTaskArea();
      });
      els.actions.append(dismiss);
      els.actions.hidden = false;
    } else {
      els.actions.hidden = true;
    }
    // 已决策的批准（行内终态记录；拒绝附原因）。
    const decisions = taskDecisions.get(run.runId) ?? [];
    els.decisions.replaceChildren(
      ...decisions.map((decision) => {
        const line = document.createElement("div");
        line.className = "lumir-tp-decision";
        const wordEl = document.createElement("b");
        wordEl.textContent = t(decision.approved ? "D405" : "D406");
        line.append(document.createTextNode(`${decision.tool} `), wordEl);
        if (decision.reason !== undefined) {
          line.append(document.createTextNode(` · ${t("D408", { reason: decision.reason })}`));
        }
        return line;
      }),
    );
    // 批准卡按 id 差量增删（已存在的卡不重建——原因框输入不丢）。
    const wanted = new Set(run.approvalIds);
    for (const [id, card] of els.cards) {
      if (!wanted.has(id)) {
        card.remove();
        els.cards.delete(id);
      }
    }
    for (const id of run.approvalIds) {
      if (els.cards.has(id)) continue;
      const entry = taskApprovals.get(id);
      if (entry === undefined) continue;
      const card = createTaskApprovalCard(run, entry.request);
      els.approvals.append(card);
      els.cards.set(id, card);
    }
  }

  function planIcon(status: PlanItemView["status"]): HTMLElement {
    const ic = document.createElement("span");
    ic.className = `lumir-tp-plan-ic is-${status}`;
    ic.setAttribute("aria-hidden", "true");
    if (status === "completed") {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("width", "11");
      svg.setAttribute("height", "11");
      svg.setAttribute("viewBox", "0 0 12 12");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.8");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", "M2.5 6.5l2.5 2.5 4.5-5.5");
      svg.append(path);
      ic.append(svg);
    } else {
      const shape = document.createElement("span");
      shape.className = status === "in_progress" ? "lumir-tp-plan-dot" : "lumir-tp-plan-ring";
      ic.append(shape);
    }
    return ic;
  }

  function renderPlanSection(): void {
    planSection.hidden = plan.length === 0;
    planListEl.replaceChildren(
      ...plan.map((item) => {
        const li = document.createElement("li");
        li.className = `lumir-tp-plan-item is-${item.status}`;
        const text = document.createElement("span");
        text.className = "lumir-tp-plan-text";
        text.textContent = item.content;
        li.append(planIcon(item.status), text);
        return li;
      }),
    );
  }

  /** 进展条（change harness-plan-progress-dec16）：composer 正上方唯一常驻的调度状态面。
   *  可见集：本轮在跑 / 有 live run / 待批 / 未确认失败；全部收敛后收起（变体 A）。 */
  function renderTaskArea(): void {
    // 子代理关停由后端保证：`[harness.subagents].enabled = false` 时 `task` 工具不注册，
    // 也就没有 run 事件——子任务段自然为空，前端不再另读开关。
    const visible = taskAreaRuns(subruns, acknowledgedRuns);
    const inFlight = currentActivity().phase !== "idle";
    if (!progressVisible(inFlight, plan, visible)) {
      // 空态零占位：连同 DOM 一起收走，不留任何可被下一次渲染遗忘的孤儿行。
      for (const els of runRowEls.values()) els.el.remove();
      runRowEls.clear();
      taskArea.hidden = true;
      seenAttention = new Set();
      return;
    }
    taskArea.hidden = false;
    // 待批 / 未确认失败新出现：自动展开一次；之后用户折叠不被顶开。
    const attention = attentionRunIds(visible, acknowledgedRuns);
    if (shouldAutoExpand(attention, seenAttention)) taskCollapsed = false;
    seenAttention = new Set(attention);
    const fallback = stageLine.textContent !== "" && inFlight ? (stageLine.textContent ?? "") : t("D1325");
    const summary = progressSummary(plan, visible, fallback);
    const hasBody = plan.length > 0 || visible.length > 0;
    const collapsed = taskCollapsed || !hasBody;
    taskTitle.textContent = summary.title;
    taskTitle.title = summary.title;
    const parts: Array<{ text: string; attn: boolean }> = [];
    if (summary.total > 0) parts.push({ text: `${summary.done}/${summary.total}`, attn: false });
    if (summary.subtasks > 0) {
      parts.push({ text: t("D1319", { count: summary.subtasks }), attn: false });
    }
    if (summary.pending > 0) parts.push({ text: t("D1320", { count: summary.pending }), attn: true });
    if (summary.unconfirmed > 0) {
      parts.push({ text: t("D1321", { count: summary.unconfirmed }), attn: true });
    }
    taskCounts.replaceChildren(
      ...parts.map((part) => {
        const span = document.createElement("span");
        span.className = part.attn ? "lumir-tp-count lumir-tp-attn" : "lumir-tp-count";
        span.textContent = part.text;
        return span;
      }),
    );
    taskChev.textContent = collapsed ? "▸" : "▾"; // i18n-exempt: glyph（展开指示符，非文案）
    taskChev.hidden = !hasBody;
    taskHead.disabled = !hasBody;
    taskHead.setAttribute("aria-expanded", String(!collapsed));
    taskArea.classList.toggle("is-collapsed", collapsed);
    taskArea.classList.toggle("is-pending", summary.pending > 0);
    taskArea.classList.toggle("is-danger", summary.pending === 0 && summary.unconfirmed > 0);
    // 展开体上限 = pane 高度的 40%（CSS 缺省 40% 兜底；测试替身 DOM 无 style 时跳过）。
    taskArea.style?.setProperty?.("--lumir-tp-max", `${Math.floor(panel.clientHeight * 0.4)}px`);
    // 读屏名与两个段标题的唯一写点在 `applyLabels`：隐藏态本函数提前返回，写在这里会让
    // 没出现过的任务区留着旧语言（REVIEW.md「构造期写一次」条）。
    renderPlanSection();
    runsLabel.hidden = visible.length === 0;
    const visibleIds = new Set(visible.map((run) => run.runId));
    for (const [runId, els] of runRowEls) {
      if (visibleIds.has(runId)) continue;
      els.el.remove();
      runRowEls.delete(runId);
    }
    // 纵深对账（REVIEW.md「同一语义两处真源」条）：DOM 是可见集的派生面。任何不在可见集里的
    // 行节点一律移除——map 与 DOM 曾经分家（跨 vault 切换只清 map 不删节点），这里兜住未来
    // 任何新的「只清表不清 DOM」源头。段标题节点（无 data-run）不在对账范围。
    for (const child of [...taskList.children]) {
      // 测试替身 DOM 没有 HTMLElement 全局：按鸭子类型读 classList / dataset。
      const node = child as HTMLElement;
      if (node.classList?.contains("lumir-tp-sec")) continue;
      const runId = node.dataset?.run;
      if (runId === undefined || !visibleIds.has(runId)) child.remove();
    }
    for (const run of visible) {
      const els = ensureRunRow(run);
      updateRunRow(run, els);
    }
  }

  /** 对话流 `task` 行 → 进展条定位：展开进展条与该子任务详情、滚动到可见并闪一下。 */
  function focusProgressRun(runId: string): void {
    taskCollapsed = false;
    openRuns.add(runId);
    renderTaskArea();
    const els = runRowEls.get(runId);
    if (els === undefined) return;
    els.el.scrollIntoView({ block: "nearest" });
    els.el.classList.remove("is-flash");
    void els.el.offsetWidth; // 重启动画
    els.el.classList.add("is-flash");
  }

  /** 恢复行对账（M822）：快照 `subrun_runs` 是逐 run 终态的真源。恢复出的 `task` 行拿到的是
   *  **启动信封**（后台调用返回时 `status: running`，不是结果）；若该 run 已有终态记录且当前
   *  不在跑，就地改写为终态、用量取逐 run 汇总——「切走期间收尾」因此不会留下假的运行中行。 */
  function syncRestoredRunRows(raw: unknown): void {
    if (!Array.isArray(raw)) return;
    const records = new Map<string, Record<string, unknown>>();
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null) continue;
      const value = entry as Record<string, unknown>;
      const runId = value.run_id;
      if (typeof runId === "string" && runId !== "") records.set(runId, value);
    }
    if (records.size === 0) return;
    const liveIds = new Set(subruns.filter(isLiveSubrun).map((run) => run.runId));
    for (const entry of taskRowEntries) {
      const envelope = entry.restoredEnvelope;
      if (envelope === null || entry.runId === null) continue;
      if (envelope.status !== "running") continue;
      if (liveIds.has(entry.runId)) continue; // 仍在跑：交给 live 事件更新
      const record = records.get(entry.runId);
      if (record === undefined) continue; // 旧留存没有逐 run 记录：保持既有行为
      const number = (key: string): number => {
        const value = record[key];
        return typeof value === "number" && Number.isFinite(value) ? value : 0;
      };
      // 用量以逐 run 汇总为准（多段求和），不再从信封累加（后者是启动信封，没有 usage）。
      entry.restoredUsage = {
        input: number("input_tokens"),
        cached: number("cached_tokens"),
        output: number("output_tokens"),
      };
      const patched: Record<string, unknown> = {
        ...envelope,
        status: typeof record.status === "string" ? record.status : envelope.status,
        stopped_by: typeof record.stopped_by === "string" ? record.stopped_by : undefined,
        rounds: number("rounds"),
        segment: number("segments"),
        duration_ms: number("duration_ms"),
        tool_calls: { total: number("tool_calls") },
        usage: undefined,
      };
      entry.restoredEnvelope = patched;
      renderRestoredTaskRow(entry, patched);
    }
  }

  /** 快照里的读数类字段（任务区专用刷新）：只吃 `auto_wake` / `subrun_usage` /
   *  `live_subruns` / `pending_approvals`，不重放消息——transcript 的内容由事件与
   *  `restoreSnapshot` 各管一段。 */
  function applyTaskReadings(state: Record<string, unknown>): void {
    if (!inCurrentVault(state.vault, currentVault)) return;
    const wake = state.auto_wake;
    if (typeof wake === "object" && wake !== null) {
      const value = wake as Record<string, unknown>;
      autoWake = {
        chain: typeof value.chain === "number" && Number.isFinite(value.chain) ? value.chain : autoWake.chain,
        max: typeof value.max === "number" && Number.isFinite(value.max) ? value.max : autoWake.max,
        blocked: typeof value.blocked === "string" ? value.blocked : null,
      };
      if (autoWake.blocked !== null) wakeContinued = false;
    }
    subrunUsage = state.subrun_usage ?? null;
    // 计划清单：快照恒带 `plan`（缺键 = 旧后端 / 桩，不应用）。
    if (Array.isArray(state.plan)) plan = parsePlan(state.plan);
    // 逐 run 终态汇总：先落终态行（后台异常在切回 / 重载后仍以待确认行出现），再合并 live——
    // live 段的段基线因此能取到上一段的累计读数（评审 P1-5）。
    if (Array.isArray(state.subrun_runs)) {
      subruns = mergeTerminalSubruns(subruns, parseSubrunRuns(state.subrun_runs));
    }
    // live run 列表：缺键 = 旧后端 / 桩，不应用（不伪造在途，也不静默清空）。
    if (Array.isArray(state.live_subruns)) {
      subruns = mergeLiveSubruns(subruns, parseLiveSubruns(state.live_subruns));
    }
    const approvals = Array.isArray(state.pending_approvals) ? state.pending_approvals : [];
    for (const raw of approvals) {
      const parsed = parseTaskApproval(raw);
      if (parsed === null) continue;
      attachTaskApproval(parsed.source.run_id, parsed.request, parsed.source);
    }
    syncRestoredRunRows(state.subrun_runs);
    // 切回 / 重载后仍在跑的 run：恢复行必须换成 live 形态（行内「停止」、用时、展开详情）。
    // 只修 `subruns` 不刷新 DOM 的话，恢复行永远是启动信封的只读样式（评审 P1-1）。
    for (const run of subruns.filter(isLiveSubrun)) refreshTaskRow(run);
    renderTaskArea();
    renderWakeNotice();
  }

  /** 批准请求的宽容解析（事件与快照共用）：返回任务区可用的形状（含子运行来源）。 */
  function parseTaskApproval(
    raw: unknown,
  ): { request: TaskApprovalRequest; source: { agent: string; description: string; run_id: string } } | null {
    if (typeof raw !== "object" || raw === null) return null;
    const value = raw as Record<string, unknown>;
    if (typeof value.id !== "string" || typeof value.tool !== "string") return null;
    const source = parseApprovalSource(value.source);
    if (source === null || source.kind !== "subrun") return null;
    const argv = Array.isArray(value.argv)
      ? value.argv.filter((entry): entry is string => typeof entry === "string")
      : undefined;
    return {
      request: {
        id: value.id,
        tool: value.tool,
        diff: typeof value.diff === "string" ? value.diff : undefined,
        argv: argv !== undefined && argv.length > 0 ? argv : undefined,
        purpose: typeof value.purpose === "string" ? value.purpose : undefined,
        reason: parseDecisionReason(value.reason),
        // 旧版载荷里的 remember / persist_rule 一律不读：批准卡只有采纳 / 拒绝。
      },
      source: { agent: source.agent, description: source.description, run_id: source.run_id },
    };
  }

  /** 任务区读数刷新（收尾 / 通知 / 决策后调用）：不重放消息，只同步读数与待批项。 */
  function refreshTaskState(): void {
    const seq = ++taskStateSeq;
    void harnessState()
      .then((json) => {
        if (seq !== taskStateSeq) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(json);
        } catch {
          return;
        }
        if (typeof parsed !== "object" || parsed === null) return;
        applyTaskReadings(parsed as Record<string, unknown>);
      })
      .catch(() => {});
  }

  taskHead.addEventListener("click", () => {
    if (taskHead.disabled) return;
    taskCollapsed = !taskCollapsed;
    renderTaskArea();
  });
  /** 触顶提示（对话流）：`auto_wake.blocked` 非空时追加一条自动化提示 + 「继续」；点继续后
   *  就地换成结果句。提示不属于任何一件交办，MUST NOT 出现在控制区（M822）。 */
  function renderWakeNotice(): void {
    const text = autoWakeAlertText(autoWake.blocked, autoWake.max, wakeContinued);
    if (text === null) {
      if (wakeNotice !== null) {
        wakeNotice.el.remove();
        wakeNotice = null;
      }
      return;
    }
    if (wakeNotice === null || !transcript.contains(wakeNotice.el)) {
      const el = document.createElement("div");
      el.className = "lumir-hp-msg lumir-hp-notice lumir-hp-wake";
      const body = document.createElement("div");
      body.className = "lumir-hp-notice-body";
      const textEl = document.createElement("span");
      textEl.className = "lumir-hp-notice-line";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lumir-tp-mini";
      button.textContent = t("D491");
      button.addEventListener("click", () => {
        harnessSubagentContinue()
          .then(() => {
            wakeContinued = true;
            renderWakeNotice();
            renderTaskArea();
            refreshTaskState();
          })
          .catch((e: unknown) => appendError(() => t("D348", { message: errorMessage(e) })));
      });
      body.append(textEl, button);
      el.append(body);
      appendTranscriptNode(el);
      wakeNotice = { el, text: textEl, button };
      syncEmptyHint();
      follow.contentGrew(); // 分流表口径：自动提示不拽视口
    }
    wakeNotice.text.textContent = text;
    wakeNotice.button.textContent = t("D491");
    wakeNotice.button.hidden = wakeContinued || autoWake.blocked === null;
    // 触顶提示也是目标之后的自动唤醒通知（后端按 user 项拒绝撤回，见 withdrawPreviewTargets）：
    // 提示在场时撤回预览不得再显示。
    clearWithdrawPreview();
  }

  /** 后台完成通知上屏（tasks §10.4）：与用户消息视觉区分（左侧色条 + 标签），多条合并成
   *  一条时逐 run 列一行。正文只来自后端（agent / description / 终态 / 摘要首行），
   *  前端不生成摘要。 */
  function appendNotice(runs: readonly NoticeRunView[], when: number | null = null): void {
    if (runs.length === 0) return;
    const el = document.createElement("div");
    el.className = "lumir-hp-msg lumir-hp-notice";
    const head = document.createElement("div");
    head.className = "lumir-hp-notice-head";
    head.textContent = noticeHeadline(runs);
    if (when !== null) {
      const stamp = document.createElement("span");
      stamp.className = "lumir-hp-when";
      stamp.dataset.ts = String(when);
      stamp.textContent = `· ${relativeWhen(when, Date.now())}`;
      head.append(stamp);
    }
    const body = document.createElement("div");
    body.className = "lumir-hp-notice-body";
    for (const run of runs) {
      const line = document.createElement("div");
      line.className = "lumir-hp-notice-line";
      line.textContent = noticeLineText(run);
      body.append(line);
    }
    el.append(head, body);
    appendTranscriptNode(el);
    syncEmptyHint();
    follow.contentGrew(); // 分流表 #12：后台完成通知不拽视口
    // 目标之后到达的通知会让撤回被后端拒绝（`harness_withdraw_tail_notice`）：已显示的
    // 撤回预览立即撤下，不继续声称这些内容会消失。
    clearWithdrawPreview();
  }

  /** 通知正文无法还原成 run 行时的兜底上屏（原文照登，不丢内容）。 */
  function appendNoticePlain(text: string): void {
    const el = document.createElement("div");
    el.className = "lumir-hp-msg lumir-hp-notice";
    const body = document.createElement("div");
    body.className = "lumir-hp-notice-body";
    body.textContent = text;
    el.append(body);
    appendTranscriptNode(el);
    syncEmptyHint();
    follow.contentGrew(); // 分流表 #13：同上（兜底上屏）
    // 同 `appendNotice`：尾部通知 = 后端拒绝撤回，预览随之撤下。
    clearWithdrawPreview();
  }

  /** 事件 → store 记账输入（只有生命周期事件进记录；分片 / 工具行 / `notice` / 审批不动它）。 */
  function accountEventOf(event: HarnessEvent, vault: string): VaultActivityEvent | null {
    switch (event.type) {
      case "done":
      case "error":
      case "aborted":
        // 终态种类直接来自事件类型；`displayed` 是派生量（该 vault 当前且 pane 在场）——
        // 跨 vault 恒为假 ⇒ 保守记未读（design §15 第 5 条：宁多一枚标记，不静默丢失）。
        return {
          type: "terminal",
          kind: event.type,
          displayed: activityDisplayed(vault, currentVault, panePresent),
        };
      case "auto_turn_started":
        return { type: "turn_started" };
      default:
        return null;
    }
  }

  /**
   * 事件是否属于**已被替换的旧逻辑会话**（change add-harness-message-withdraw-nov26）。
   *
   * 只对当前 vault 的事件做令牌判定：令牌是进程级的，不同 vault 的会话各有号——跨 vault 事件
   * 只更新它自己那份活动记录（M312 的记账路径），不能被当前 vault 的令牌水位误杀，也不推进
   * 当前水位。缺令牌（旧后端 / 单测）放行。与 `persistence` 事件共用同一条准入函数。
   */
  function sessionEventStale(event: HarnessEvent): boolean {
    // 按**事件所属 vault** 的水位判定：每个 vault 只跟自己的会话比，跨 vault 的令牌大小互不
    // 相干（K3 复审 P1-1）。没有该 vault 的水位（刚切过去 / 新会话首事件）⇒ 先接纳。
    // 多会话（design D3）：同 vault 的后台会话令牌可以比视图会话小，水位比较不再适用——只拦
    // 已退役的令牌（新会话 / 撤回 / 删除之后被替换掉的会话）。
    const token = persistenceSessionTokenOf(event.session_token);
    return token !== null && sessionTokens.retired().has(token);
  }

  function handleEvent(event: HarnessEvent): void {
    // 归属解析（与既有 `inCurrentVault` 的宽容口径一致）：缺 `vault` 时归当前 vault；当前为
    // null 且事件无 vault ⇒ 丢弃（没有可归属的会话）。
    const vault = typeof event.vault === "string" ? event.vault : currentVault;
    if (vault === null) return;
    // 会话令牌准入（change add-harness-message-withdraw-nov26）：撤回把 A 换成 B 后，旧 A 的
    // 后台线程仍可能发出 `subagent_started` / `notice` / `title` / 回合事件。只看 vault 会
    // 让它们落进 B 的视图（甚至重建任务行）——在**记账之前**按逻辑会话令牌拒收退役 / 更旧的
    // 令牌；缺令牌 = 旧后端，放行。准入实现见 `sessionEventStale`（只拦当前 vault 的事件：
    // 跨 vault 事件只更新各自那份记录，不能被当前 vault 的令牌水位误杀）。
    if (sessionEventStale(event)) return;
    // 多会话路由（design D3）：视图会话的事件走既有渲染路径；同 vault 的后台会话只记账 + 通知，
    // 不渲染、不碰视图与按 vault 的 store；别的 vault 的事件照旧只经 store 记账。
    const eventToken = persistenceSessionTokenOf(event.session_token);
    const onView = routesToView(vault, eventToken, event.type);
    bookEvent(event, vault, eventToken, onView);
    if (!onView && inCurrentVault(event.vault, currentVault)) return;
    // **先记账**（change extend-harness-activity-across-vaults-nov23 design §5.1）：终态与
    // 自动回合必须在 vault 过滤与轮次闸门**之前**写进按 vault 的 store——否则非当前 vault 的
    // 终态在这里就被丢掉了（本 change 的核心接线）。记录写完后，跨 vault 的事件到此为止：
    // 它们 MUST NOT 碰当前视图的 `turnOpen` / `midTakeover` / DOM（那会让当前轮的分片被
    // 「轮次已关」丢弃）。
    const accounted = accountEventOf(event, vault);
    const prevActivity = accounted === null ? null : accountActivity(vault, accounted);
    // 会话作用域过滤（M312）：只渲染当前 vault 的会话。切换 vault 之后仍在途的旧 vault 事件
    // （工具循环跑在 `lumir-harness-llm` 专线程上，切 vault 不打断它）在这里被丢弃，不串台。
    if (!inCurrentVault(event.vault, currentVault)) return;
    // 轮次封闭（M374）：done / aborted / error 之后、下一次 sent 之前到达的内容事件一律
    // 丢弃——已取消（或已结束）的轮次迟到产出不得再进消息流（「复活」）。终态事件本身
    // 不受闸门管控（收口幂等，且 sent 之前的 stray 终态无害）。
    if (turnOpen === false && GATED_EVENT_TYPES.has(event.type)) return;
    switch (event.type) {
      case "text_chunk": {
        const seq = ++arrivalSeq;
        const text = typeof event.text === "string" ? event.text : "";
        // 缓冲首个正文的到达序 = 段创建的排序位次（M383：与思考块创建按 seq 合并落位）。
        if (text !== "" && chunkBuffer === "") pendingSegSeq = seq;
        chunkBuffer += text;
        markAssistantOutputStarted();
        scheduleFlush();
        return;
      }
      case "reasoning_chunk": {
        markAssistantOutputStarted();
        // M383：同帧 text→think 交错时，先把已缓冲的正文落位（开段建出、序在思考之前）
        // 再登记本思考——否则思考后到达的正文会并进思考前的段，帧内事件序倒置（r1 评审 P2）。
        // 缓冲为空时不 flush（纯思考流的热路径不受影响）。
        if (chunkBuffer !== "") flushChunks();
        // 思考分片（M363）：先立流式消息（纯思考轮 / 思考先于首个正文分片到达是常态——
        // 后端保证思考分片在该轮 text_chunk 之前发出），再按块序号累加进数据层；
        // 上屏走 rAF 合帧（flushThinkingViews），折叠态不影响流入（想看的人点开即直播）。
        // M383：首分片登记到达序——视图结构创建与正文段创建按到达序合并落位。
        const seq = ++arrivalSeq;
        ensureStreamingMessage();
        const index = typeof event.index === "number" && Number.isFinite(event.index) ? event.index : 0;
        if (!thinkingViews.has(index) && !pendingThinkCreates.some((p) => p.index === index)) {
          pendingThinkCreates.push({ index, seq });
        }
        const acc = accumulateThinkingBlock(
          thinkingBlocks,
          index,
          typeof event.text === "string" ? event.text : "",
          Date.now(),
        );
        thinkingBlocks = acc.blocks;
        thinkingDirty = true;
        scheduleFlush();
        return;
      }
      case "tool_call":
        markAssistantOutputStarted();
        // 清单块挂当前 agent 消息（design §3.3）：工具先于首个 text_chunk 到达是常态
        // （模型先调工具后说话）——先立一条空 agent 消息，正文 chunk 随后开新段落在
        // 工具块之后（M374：工具行保持在它发生的文本段之前的原位）。
        ensureStreamingMessage();
        // 状态**原样透传**（真机 2026-12-07 现场：908 的 `not_run` 被钉成 `done ? "done" : "started"`
        // 吞掉，transcript 上只剩进行态蓝点、没有 D1134「未执行」尾注；后端数据与恢复路径分支都在，
        // 只有 live 分派这一跳丢了）。三值闭集合 `started` / `done` / `not_run`——未知值落 `started`
        // 兜底（旧载荷宽容）。
        appendToolCall(
          typeof event.name === "string" ? event.name : "?",
          event.status === "done" || event.status === "not_run" ? event.status : "started",
          typeof event.summary === "string" ? event.summary : "",
          typeof event.call_id === "string" ? event.call_id : null,
          event.web,
          event.sandbox === "off",
          parseReviewVerdict(event.review),
        );
        // 策略变更（含人手改文件后的下一次工具调用）之后重取沙箱状态。
        if (event.status === "done" && event.name === "permissions_update") refreshSandboxState();
        // 写冲突（change harness-multisession-dec16 design D6）：读后文件被改、写入被拒——工具行下
        // 画冲突块（两个 hash 缩写 + 「未写入任何内容」）；重读与新审批卡随后在同一会话出现。
        if (event.status === "done" && event.conflict !== undefined) {
          appendConflictBlock(event.conflict.read_hash, event.conflict.current_hash);
        }
        return;
      case "approval_request":
        if (typeof event.id === "string") {
          const request: TaskApprovalRequest = {
            id: event.id,
            tool: event.tool,
            diff: event.diff,
            argv: event.argv,
            purpose: typeof event.purpose === "string" ? event.purpose : undefined,
            // 判定依据（M459 契约）：宽容解析，形状不合 / 缺键 = undefined ⇒ 不出该行。
            reason: parseDecisionReason(event.reason),
            // 定时任务预览（§6.3 契约）：形状不合 / 缺键 = undefined ⇒ 不建要素块。
            cronTask: parseCronTaskPreview(event.cron_task),
            policyChange: parsePolicyChangePreview(event.policy_change),
            web: parseWebApprovalPreview(event.web),
          };
          const source = parseApprovalSource(event.source);
          if (source !== null && source.kind === "subrun") {
            // 子运行透传的卡：渲染在任务面板该 run 的行内（卡片跟着发起者走，design §19.2）。
            attachTaskApproval(source.run_id, request, source);
          } else {
            appendApproval(request);
          }
        }
        return;
      case "usage": {
        // M347：读数迁入 composer 控制行（模型 chip 之后、发送钮之前）——事件源自 HP1 起
        // 一直在发（头部栏已移除、事件未断），这里直接消费，不新造通道。
        // M370：cache 读数一并消费（同一事件里已带，纯前端读取）——「{ctx}% · {cache}%」。
        // M443：cache 侧换键——`cache_pct_session`（控制行主读数，会话累计）取代退役的
        // `cache_pct`；`cache_pct_turn` / 缓存写入两值 / 成因标注由**读数映射**照旧落进状态
        // （M533 起气泡不再渲染这三组，投影不随行集裁）。键名映射与缺省口径
        // 走 usageReadings 一处（快照路径同一份），缺键一律落 null：读数回落单读数、气泡
        // 对应行不渲染——不伪造、不用 0 冒充实测值。
        applyUsageReadings(usageReadings(event));
        applyUsage();
        return;
      }
      case "plan":
        // 计划是全量替换语义：整体换入，进展条重绘。
        plan = parsePlan(event.items);
        renderTaskArea();
        return;
      case "compact":
        // 自动压缩 = 开新逻辑会话：会话名按同口径重算（下一条用户消息成为新名，
        // 未发前显示「新会话」——design §3）。标题由紧随其后的 `title` 事件按继承口径恢复
        //（change add-session-auto-naming D7/D11），这里先清空、不自行保留。
        firstUserText = null;
        sessionTitle = null;
        applySessionName();
        appendCompactMarker(typeof event.summary === "string" ? event.summary : "");
        return;
      case "title": {
        // 会话标题即时更新（change add-session-auto-naming，design D11）：只换会话名文本与
        // tooltip——不重渲染 transcript、不动滚动 / 焦点 / 历史清单顺序；浮层若正打开，行名
        // 原地更新（不重开、不跳位置）。标题值只来自后端，前端不生成、不猜测。
        const previousShown = sessionNameShown(sessionTitle, firstUserText);
        sessionTitle =
          typeof event.title === "string" && event.title.trim() !== "" ? event.title : null;
        applySessionName();
        retitleOpenSessRows(previousShown, sessionNameShown(sessionTitle, firstUserText));
        return;
      }
      case "persistence": {
        // 留存健康跃迁（change add-persistence-health-status-nov23）：先按**逻辑会话身份**
        // 准入——旧会话（显式新会话 / 恢复 / 重置之前）的迟到事件不得复活告警；再按两维读数
        // 就地更新状态行与首次 history sticky。事件与快照同键同值，解析走同一份。
        if (!sessionTokens.eventAdmitted(vault, persistenceSessionTokenOf(event.session_token))) {
          return;
        }
        persistenceEventRevision += 1;
        applyPersistence(persistenceViewOf(event));
        return;
      }
      case "subagent_started": {
        // 段号判重只有一处实现（reduceSubruns 的 isNewSegment）：同段重复 / 旧段重放不换出新视图，
        //  这里据此决定要不要收 resume 的重复任务行 / 刷新行——MUST NOT 自己再判「run 已存在 = resume」。
        const previous = subruns.find((item) => item.runId === event.run_id);
        const fresh = isNewSegment(previous, event.segment);
        subruns = reduceSubruns(subruns, {
          type: "subagent_started",
          run_id: event.run_id,
          segment: event.segment,
          agent: event.agent,
          description: event.description,
          model: event.model,
          background: event.background === true,
        });
        const run = subruns.find((item) => item.runId === event.run_id);
        if (run !== undefined && fresh) {
          const callId = typeof event.call_id === "string" ? event.call_id : null;
          if (previous !== undefined) dropResumeDuplicateRow(run, callId);
          refreshTaskRow(run, callId);
        }
        renderTaskArea();
        return;
      }
      case "subagent_progress":
        subruns = reduceSubruns(subruns, {
          type: "subagent_progress",
          run_id: event.run_id,
          segment: event.segment,
          rounds: event.rounds,
          tool_calls: event.tool_calls,
          last_tool: event.last_tool,
          elapsed_ms: event.elapsed_ms,
        });
        {
          const run = subruns.find((item) => item.runId === event.run_id);
          if (run !== undefined) refreshTaskRow(run);
        }
        renderTaskArea();
        return;
      case "subagent_step":
        subruns = reduceSubruns(subruns, {
          type: "subagent_step",
          run_id: event.run_id,
          segment: event.segment,
          tool: event.tool,
          summary: event.summary,
        });
        {
          const run = subruns.find((item) => item.runId === event.run_id);
          if (run !== undefined) refreshTaskRow(run);
        }
        renderTaskArea();
        return;
      case "subagent_finished": {
        const previous = subruns.find((item) => item.runId === event.run_id);
        subruns = reduceSubruns(subruns, {
          type: "subagent_finished",
          run_id: event.run_id,
          segment: event.segment,
          agent: event.agent,
          status: event.status,
          stopped_by: event.stopped_by,
          rounds: event.rounds,
          model: event.model,
          input_tokens: event.input_tokens,
          cached_tokens: event.cached_tokens,
          output_tokens: event.output_tokens,
          denied_calls: event.denied_calls,
          duration_ms: event.duration_ms,
          summary_chars: event.summary_chars,
          summary: event.summary,
        });
        // 旧段重放由归约层丢弃，本段的待批项 / 决策记录 / 用量快照一律不得被它动——同一段号
        //  判定（isStaleSegmentEvent）在这里只决定收尾副作用是否执行，不另判一遍。
        if (isStaleSegmentEvent(previous, event.segment)) return;
        // 该 run 的待批项随收尾失效（后端已 Withdrawn / 决定），卡片一并收走。
        for (const [id, entry] of [...taskApprovals]) {
          if (entry.runId !== event.run_id) continue;
          taskApprovals.delete(id);
          taskDecidedApprovals.add(id);
        }
        taskDecisions.delete(event.run_id);
        {
          const run = subruns.find((item) => item.runId === event.run_id);
          if (run !== undefined) refreshTaskRow(run);
        }
        renderTaskArea();
        // 用量分桶与唤醒链计数只在收尾时变（快照是唯一真源，前端不自行累加）。
        refreshTaskState();
        return;
      }
      case "subagent_notified":
        // 通知最终处理（wake / 链序号）——读数以快照为准，前端不按事件自行推链。
        refreshTaskState();
        return;
      case "subagent_rejected":
        // 委派被闸拒：可见面是 `task` 工具行的失败结果（已由 tool_call 渲染），任务区不另立行。
        return;
      case "subagent_catalog_large":
        // 清单容量告警：诊断日志承担（后端已落 `subagent_catalog_large`），面板不重复报警。
        return;
      case "notice":
        appendNotice(noticeRunsOf(event.runs), Date.now());
        return;
      case "steer_queued":
        // 入队可见面（design §2.6）：正文不在事件里，本视图的乐观气泡按 `request_id` 绑上
        // `steer_id`（撤回钮随之可点）。回执先到时这里幂等。
        if (typeof event.request_id === "string" && typeof event.steer_id === "number") {
          const el = pendingSteerByRequest.get(event.request_id);
          if (el !== undefined) bindPendingSteerId(el, event.steer_id);
        }
        return;
      case "steer_consumed": {
        // 消费可见面（design §2.6）：这条消息已在轮首作为用户项进了会话。
        // ① 上一轮的流式泡就地收口——注入点就在轮首，下一轮的正文必须另起一条 assistant
        //    消息（`ensureStreamingMessage` 复用 `streamingEl`，不收口会让下一轮正文落回
        //    用户气泡**之前**，顺序错）；
        // ② `preempted === true` 且 `has_text === true`（后端唯一判据）：被抢占且产出了可见正文的
        //    半截回答即时挂「已按你的消息转向」。`has_text` = 该响应正文非空——只有思考 / 只有
        //    未执行调用时不挂（与快照恢复只标带正文面板行的口径一致，change fix-steer-mark-dec08）；
        // ③ 本视图的待注入气泡转普通用户气泡（去掉 meta 行与撤回钮）；
        // ④ 只有「本视图没有这条气泡」（webview 重载 / 中途接管，正文不在事件里）时才置
        //    `steerReconcileNeeded`，让终态按后端快照对账一次渲染面。
        const el =
          typeof event.steer_id === "number" ? pendingSteerById.get(event.steer_id) : undefined;
        const sealed = finalizeStreamingMessage();
        if (event.preempted === true && event.has_text === true && sealed !== null) {
          attachSteerInterruptedMark(sealed);
        }
        if (el === undefined || !transcript.contains(el)) {
          steerReconcileNeeded = true;
          return;
        }
        settlePendingSteerBubble(el);
        appendTranscriptNode(el); // 注入点在轮首：气泡排到已收口的上一轮产出之后
        // `withdraw_target === true`（后端唯一判据，仅「收口转新一轮的批次第一条」）：这一条就是
        // 本轮的用户消息 ⇒ 撤回钮的宿主搬过来。轮首 / 抢占消费与批次其余条目恒 false——撤回目标
        // 仍是本轮那条交互用户消息，MUST NOT 由时序推断（评审 F2）。
        if (event.withdraw_target === true) {
          lastUserMessageEl = el;
          withdrawable = true;
          syncWithdrawButton();
        }
        return;
      }
      case "turn_queued":
        // 全局并发闸排队（design D4）：只在视图会话上画一条说明；会话列表状态来自账本。
        showQueueNote(event.limit, event.resumed === true);
        return;
      case "turn_dequeued":
        clearQueueNote();
        return;
      case "auto_turn_started":
        // 自动回合（design §12.6）：没有用户发送动作，面板必须自己打开轮次闸门与处理中相位，
        // 否则随后的 text_chunk 会被当成「已结束轮次的迟到产出」丢弃；`done` 照常收口。
        // 闸门与相位都由状态机施加（`sent` 的同一条转移——自动回合与用户回合在「有没有新
        // 内容要看」上等价）。
        // 自动回合也是「新轮次开始」：旧的重试动作清掉（design §9.1），同一时刻最多一个动作。
        removeRetryActions();
        stageWaiting = true;
        if (accounted !== null && prevActivity !== null) {
          projectActivity(vault, accounted, prevActivity);
        }
        return;
      case "done": {
        // 两类「按后端快照重建内容」的理由，合并成**一次**请求：
        // ① 中途接管的轮次（design §5）：切走期间的正文分片在事件过滤时就丢了，本轮的流式泡
        //    可能缺开头——用留存把它换成完整回答；
        // ② cron 点击运行收尾（M612）：本次运行的 prompt / 回答以留存面板为单一真源（专用会话
        //    的历史也回屏），不把「这一轮的面板态」当作会话的全部内容。
        const takeover = midTakeover;
        const adopted = cronRunAdopted;
        cronRunAdopted = false;
        clearQueueNote();
        finalizeStreamingMessage();
        // 成功收尾：旧的失败动作失效（可重试失败只活在「最近一次失败仍是当前轮」时）。
        removeRetryActions();
        // 收尾时仍挂在集合里的批准项统一撤回（标未执行）：终态后 MUST NOT 留下可点的卡；
        // 撤回排在终态投影之前（先撤卡 / 清集合，再施加终态）。
        withdrawPendingApprovals("unfinished");
        if (accounted !== null && prevActivity !== null) {
          projectActivity(vault, accounted, prevActivity);
        }
        // 两条都走**只内容**档位（tasks 2.1 / 4.2）：MUST NOT 复用 `reloadSession`——它内部的
        // `resetView` 以 `vault_changed` 结算，会把刚刚这一步 terminal 产生的未读吃掉
        // （r1 P1-2 的现场：点击 cron → 收起面板 → 完成，指示退回空闲而不是「有新的回复」）。
        if (takeover || adopted || steerReconcileNeeded) fetchSnapshot("content");
        refreshSandboxState();
        return;
      }
      case "aborted": {
        // 中断不是 done（turn.rs 的 abort 收口直接返回，不再发 done）：点击运行的切屏态在此
        // 清掉，避免下一次无关回合的 done 误触发快照重载。
        cronRunAdopted = false;
        clearQueueNote();
        const takeover = midTakeover;
        // 停止不是失败：任何残留的重试动作都随这一轮一起失效（begin_turn 已清空后端 failed）。
        removeRetryActions();
        // 本轮被用户停止（M348）：中断语义是「不再继续」——已流式产出保留（上面的
        // text_chunk 已落进流式泡）。先收口回 idle 隐藏尾行，再标注「已停止」；
        // composer 立即可开新一轮。无产出（停止在首个 chunk 前）时补一条「Agent ·
        // 已停止」标记消息——被取消的轮次在消息流里显式封闭，不再读作「一个没有得到
        // 处理的问题」（M374；标记是 live 面：快照侧无对应留存记录，重载后不重建）。
        const el = finalizeStreamingMessage();
        // 待决批准项随中断收回（design §5）：未决策的批准卡撤下、解壳回工具行——它们的
        // 唯一出口（点击）已失效，后端那条通道已被 Withdrawn 关闭。统一撤回函数负责标
        // D383「已停止」、清集合、使决策闭包失效；正常路径下 Withdrawn 的 done（turn_aborted
        // 失败摘要）已先把行翻面为 is-fail，没翻面的（事件缺口）在撤回落点补翻，不留永恒
        // 「等待批准」幻影行。撤回排在终态投影之前（先撤卡 / 清集合，再施加终态）。
        withdrawPendingApprovals("aborted");
        // 先施加终态隐藏尾行，再落「已停止」标记；aborted 不产生未读。
        if (accounted !== null && prevActivity !== null) {
          projectActivity(vault, accounted, prevActivity);
        }
        if (el !== null) {
          attachStoppedMark(el);
        } else {
          const marker = document.createElement("div");
          marker.className = "lumir-hp-msg lumir-hp-msg-assistant";
          stampMessageMoment(marker, Date.now());
          marker.append(createWhoLine("assistant"));
          ensureMessageActions(marker);
          attachStoppedMark(marker);
          appendTranscriptNode(marker);
          syncEmptyHint();
          syncLatestRound();
          follow.contentGrew(); // 分流表 #14：中断收口不拽视口
        }
        if (takeover || steerReconcileNeeded) fetchSnapshot("content");
        return;
      }
      case "error": {
        // 同 aborted：错误轮次不发 done，切屏态在此清掉（不再等一次不会来的 done）。
        cronRunAdopted = false;
        clearQueueNote();
        const takeover = midTakeover;
        // 失败轮的半截正文（design §9.2）：流式已上屏的内容保留，在终态时标注「未完成」。
        // 只有在**本轮真的产出了正文**时才标注——首字节之前就失败（网络失败）不产生空标记。
        // 待 flush 的 `chunkBuffer` 同样算「已产出」：同一拍里 `text_chunk` 与 `error` 先后到达时，
        // 正文还在 rAF 缓冲里、尚未并入 `streamingText`；只读后者会让 `finalizeStreamingMessage`
        // 把正文冲上屏却跳过标记（真机 718 的现场）。
        const hadBodyText = streamingText !== "" || chunkBuffer !== "";
        const el = finalizeStreamingMessage();
        if (el !== null && hadBodyText) attachIncompleteMark(el);
        // 错误收尾同样撤回未决批准项（标未执行），再施加终态（同 done 的顺序）。
        withdrawPendingApprovals("unfinished");
        if (accounted !== null && prevActivity !== null) {
          projectActivity(vault, accounted, prevActivity);
        }
        if (takeover || steerReconcileNeeded) fetchSnapshot("content");
        // 上屏走 errorText（按 code 取文案表的唯一入口），不把后端 message 直接当文案：流式
        // 错误的 message 是 Rust 侧的中文原文（网络失败还带内部 URL 与 reqwest 原始串）。
        // 事件只有 `{code, message}`、没有 params，因此这里的判据是「code 有文案表条目且模板
        // 无占位」；带占位的 code（如 harness_http_failed）仍由 errorText 的缺参兜底回落 message。
        // **例外**：后端对个别 code 附可选 `params`（目前仅 harness_cache_control_rejected 的
        // provider / detail，评审 r2 P2-2），这里原样交给 errorText 插值。
        //
        // 可重试性只读事件里的 `retry` 键（后端唯一分类的产物，design §6.1）；缺键 = 不渲染
        // 动作，前端 MUST NOT 按 code / 文案自行推断。
        appendError(
          () => t("D348", {
            message: errorText({
              code: event.code,
              message: typeof event.message === "string" ? event.message : event.code,
              params: errorParamsOf(event.params),
            }),
          }),
          retryTurnOf(event.retry),
        );
        return;
      }
      default:
        // 类型层穷尽性闸门：全部 case 覆盖完时 `event` 收窄为 `never`；联合新增 type 而这里
        // 漏补 case，收窄不到 `never`，调用处 tsc 报 TS2345——不再是一次静默忽略的事件。
        // 运行期恒返回 false：未知 type 本来也过不来（ipc.ts 的准入门已先丢弃）。
        uncoveredEventType(event);
        return;
    }
  }

  void onHarnessEvent(handleEvent).catch(() => {});
  // 系统通知被点击（后端已唤起窗口）：只跳转——切到所属会话；待批通知另把第一张卡滚入视口。
  // 通知不带采纳 / 拒绝动作，审批只在所属会话里处理。
  void onHarnessNotificationClick(({ session_token, kind }) => {
    const vault = sessionBook.vaultOf(session_token);
    if (vault === null || vault !== currentVault) return;
    clearNotified(session_token);
    switchToLive(session_token, kind === "approval");
  }).catch(() => {});

  /** 快照消息的上屏时刻（M353 起后端 PanelMessage 带 ts，UNIX 秒 → ms；缺字段 / 0 的
   *  旧快照 = 无戳，when 不显示——不伪造读数，design §4）。 */
  function messageTs(record: Record<string, unknown>): number | null {
    const ts = record.ts;
    return typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts * 1000 : null;
  }

  // ── 快照恢复（webview 重载 / 首次挂载 / 切 vault）：宽容解析，缺键 = 空态 ──

  /** 恢复消息逐条上屏（M368 快照恢复 × M398 会话恢复**共用同一套项映射与渲染件**）：
   *  一串面板记录（`{role, text, reasoning, name, summary, status, ts}`）按序重放——user →
   *  气泡、assistant → who 行 + 可选思考块 + 正文、tool → 工具行、compact → 压缩标记；
   *  尾部可能吊着未收尾的清单块，统一 collapseTools 收尾。 */
  function renderSnapshotMessages(messages: readonly unknown[], keepTailOpen = false): void {
    // 面板下标 → 该记录上屏出的**用户气泡**（评审 G1）：快照的 `withdraw_target_panel` 按面板下标
    // 指人，而 `appendUserMessage` 默认把 `lastUserMessageEl` 落到**最后一条** user 消息——批次 ≥2 条
    // 且这批 `steer_consumed` 事件没被当前视图观察到时（重载 / 中途接管 / 切 vault），钮会挂错宿主。
    snapshotUserEls.clear();
    for (const [index, message] of messages.entries()) {
      if (typeof message !== "object" || message === null) continue;
      appendSnapshotMessage(message as Record<string, unknown>, index);
    }
    // 尾部的连续 assistant / tool 段在此收口（含吊着未收尾的清单块）。例外：会话运行中恢复
    // （进入快照 in_flight = true）时尾段就是在途块——不收口、不建操作行 / 复制钮，留作 live 事件的
    // 接续落点（`ensureStreamingMessage` 见 `streamingEl` 在场即复用），同一轮流式期间与终态都是一块；
    // 终态事件经 `finalizeStreamingMessage` 收口，操作行 / 复制源 / 时刻与非恢复路径一致
    //（change harness-composer-and-tips-dec17「一轮回复的单一 Agent 消息块」）。
    if (!keepTailOpen) finishRestoredRun();
    syncLatestRound();
  }

  /** 恢复路径里当前连续段最后一条 assistant 记录的终态标注来源（收口时挂一次）。 */
  let restoredRunStatus: string | null = null;

  /** 收口恢复路径的当前连续段：一段连续的 assistant / tool 记录 = 一轮 = 一个 Agent 消息块
   *  （change harness-composer-and-tips-dec17）。与 live 终态共用 `finalizeStreamingMessage`：
   *  段内正文按序拼成复制源、工具块逐块折叠、操作行只建一条。新的 user / compact / notice 记录
   *  结束当前连续段。 */
  function finishRestoredRun(): void {
    const el = finalizeStreamingMessage();
    const status = restoredRunStatus;
    restoredRunStatus = null;
    if (el === null) return;
    // 中断轮留存的产出：标注「已停止」（M348，D383）；被 steer 转向的半截回答标注 D1131。
    if (status === "stopped") attachStoppedMark(el);
    else if (status === "steer_interrupted") attachSteerInterruptedMark(el);
  }

  /** 面板下标 → 该记录上屏出的用户气泡（`renderSnapshotMessages` 期间有效，见其注释）。 */
  const snapshotUserEls = new Map<number, HTMLElement>();

  /** 单条恢复记录的上屏（项映射的唯一出口，快照恢复与会话恢复共用）。 */
  function appendSnapshotMessage(record: Record<string, unknown>, panelIndex = -1): void {
    const role = record.role;
    if (role === "user" && typeof record.text === "string") {
      finishRestoredRun();
      // 已发送消息的存留是序列化文本（含 <quote> 块与上下文节）：解析回块序列同构呈现。
      // headingPath 不在协议里（人侧专用字段），恢复的卡片 hover 退化为 heading 链。
      const blocks = parseQuoteMessage(record.text);
      // 会话名按同口径从恢复的消息重算（首条用户消息的原始问题文本）。
      if (firstUserText === null) firstUserText = firstUserTextOf(blocks);
      const el = appendUserMessage(blocks, record.text, messageTs(record)); // 复制源 = 留存原文；戳 = 后端 ts（无则不显示）
      if (panelIndex >= 0) snapshotUserEls.set(panelIndex, el);
    } else if (role === "notice" && typeof record.text === "string") {
      finishRestoredRun();
      // 后台完成通知（change add-harness-subagents design §12.6.4 / §19.3）：留存里的面板行
      // 是后端渲染好的展示串（固定前缀 + 每 run 一行 + 固定收尾）。能还原出 run 行就按
      // 通知样式上屏；还原不出（文案形态变了）整段原文上屏——不丢内容，也不伪造结构。
      const noticeRuns = parseNoticeDisplayText(record.text);
      if (noticeRuns.length > 0) {
        appendNotice(noticeRuns, messageTs(record));
      } else {
        appendNoticePlain(record.text);
      }
    } else if (role === "assistant") {
      // 一段连续的 assistant / tool 记录 = 一个 Agent 消息块（change harness-composer-and-tips-dec17）：
      // 复用 live 的流式消息 / 正文段 / 工具块机制，按记录发生序交错追加；上一块工具清单在此封板，
      // 其后的正文开新段留在工具块之后。消息时刻取块内**首个**记录的 ts。
      const text = restoredAssistantText(record);
      // 恢复的思考块（M398）：仅当 record 带 reasoning 明文时渲染（kimi 的不透明回放项
      // 取不到明文则缺席——core 侧不伪造块）。
      const reasoning = restoredReasoningText(record);
      // 旧快照的空正文轮（模型只发工具调用，无正文；core 侧 M367 起不再落这类记录）：不单独开块，
      // 其后的工具记录会立块。
      if (text === null && reasoning === null) return;
      ensureStreamingMessage(messageTs(record)); // 无 ts 的旧快照：不建 when（不伪造）
      // 块以工具记录开头时消息根还没有时刻：补上首个 assistant 记录的 ts。
      if (streamingEl!.dataset.msgTs === undefined) stampMessageMoment(streamingEl!, messageTs(record));
      if (activeTools !== null) {
        sealedToolBlocks.push(activeTools);
        activeTools = null;
      }
      currentSeg = null;
      if (reasoning !== null) streamingEl!.append(createRestoredThinking(reasoning));
      if (text !== null) {
        const seg = ensureCurrentSegment();
        seg.source = text;
        seg.el.replaceChildren();
        renderMarkdownInto(seg.el, text, { ...pathLinks, cursor: bodyCursorOf(streamingEl) }, blockOpeners);
        seg.renderedFinalized = text.length;
        streamingText += text; // 复制源 = 模型原始输出（段内正文按记录序拼接）
        currentSeg = null; // 下一条 assistant 记录的正文另开一段
      }
      if (typeof record.status === "string") restoredRunStatus = record.status;
    } else if (role === "tool" && typeof record.name === "string") {
      ensureStreamingMessage(null);
      appendRestoredToolRow(record as Record<string, unknown> & { name: string });
    } else if (role === "compact" && typeof record.summary === "string") {
      // 压缩记录 = 逻辑会话边界：其后的用户消息属于新逻辑会话——会话名归 null 重算；
      // 当前连续段在此收口（边界两侧的记录不属于同一块）。
      finishRestoredRun();
      firstUserText = null;
      appendCompactMarker(record.summary);
    }
  }

  /** 恢复消息的思考块（M398 结构 × M542 折叠态）：复用活会话的思考块结构
   *  （`createThinkingView`），**默认折叠**——展开态与默认渲染一致是 M542 的不变量
   *  （Alex 2026-10-16：「默认不展开的内容（比如 thinking 过程）在重建后也不展开」），
   *  点折叠行展开思考原文，与活会话同一个开关。
   *
   *  与活会话唯一不同处是折叠行的文案：wire 只带 reasoning 明文、不带「思考了多久」的
   *  读数，故取无时长变体 D468（M398「不伪造读数」的立意保留，时长缺席是有意的、不是缺漏；
   *  同口径见「无戳不显示 when」）。`dataset.restored` 是 relabel 依据（语言切换重渲时
   *  必须回到 D468——走 D388 只能拿 0 填空，等于把「时长未知」写成「思考了 0 秒」）。 */
  function createRestoredThinking(text: string): HTMLElement {
    const view = createThinkingView();
    view.el.dataset.restored = "1";
    view.text.textContent = t("D468");
    view.body.textContent = text;
    return view.el;
  }

  /** 恢复路径的工具行（M406 状态感知版 + M414 decision 收口）：record.status 是面板细分终态
   *  （done / denied / rejected / error——活会话持久化由 turn.rs 写，恢复重建路径由
   *  restored_panel_messages 经 wire 的 function_call_output 回填；旧快照缺字段）。
   *  - **decision = "approved"**（M413 契约：只有进过批准闸的调用带本字段）→ ✓「已采纳」
   *    终态行，与活会话的终态行同形（M406 遗留的分阶段收口：此前恢复后只丢了「已采纳」
   *    这一读——同样进过闸的两条路径上，拒绝看得见、采纳看不见）。
   *  - status = "rejected"（含带 decision 的）→ ✕「已拒绝」终态行（原型 restored/after-reject
   *    帧）：原因行就地可见（原因全文在输出 JSON 里，summary 里那份被 80 字截断不取）；
   *    **无详情**——留存里没有原 diff/argv，不伪造展开件。
   *  - denied / error（或缺 status 但摘要命中失败形状的旧快照）→ 失败行：尾注 = 失败
   *    全文（输出 JSON 的 code+message，summary 兜底）。
   *  - 其余 → 成功行：参数摘要人话化（`humanizeToolArgs`——持久化 / 重建两份 summary 是参数
   *    JSON 时按工具名提取，M528 起是 core 的成品文本时原样上屏；失败摘要不冒充参数）。 */
  function appendRestoredToolRow(record: Record<string, unknown> & { name: string }): void {
    const name = record.name;
    const summary = typeof record.summary === "string" ? record.summary : "";
    const status = typeof record.status === "string" ? record.status : "";
    // Web 输入的唯一恢复来源（评审 P1-1）：面板记录随记录持久化的完整 query / URL；
    // 旧记录缺键时用信封审计的 query / URL 补位，再退到 summary（纯参数摘要），最后为空。
    // MUST NOT 把失败摘要（`状态 · code: message`）当参数上屏。
    const webInput = parseWebPanelInput(record.web_input);
    const webAudit = withWebPanelInput(webAuditFromPanelText(record.text), webInput);
    const isWeb = WEB_TOOL_NAMES.has(name);
    const block = ensureToolsBlock();
    // 历史 `task` 行（design §19.1：历史任务的详情从 transcript 的 task 行点开）：正文是
    // 结果信封 JSON（`text`），解析出 agent / 终态 / 摘要；解析失败退回通用工具行——不丢记录。
    if (name === "task") {
      const envelope = taskEnvelopeOf(record.text);
      if (envelope !== null) {
        const runId = typeof envelope.run_id === "string" ? envelope.run_id : "";
        if (runId !== "") {
          // 同一 run 的 resume 段在恢复后仍是一个身份：找到既有恢复行，合并信封并就地重渲，
          // 不再为第二段另建一行（评审 r3 P1-2）。
          const existing = taskRowEntries.find(
            (entry) => entry.runId === runId && entry.restoredEnvelope !== null,
          );
          if (existing !== undefined && existing.restoredEnvelope !== null) {
            const merged = mergeRestoredEnvelopes(existing.restoredEnvelope, envelope);
            existing.restoredEnvelope = merged;
            existing.restoredUsage = envelopeUsageOf(merged);
            existing.callId =
              typeof merged.call_id === "string" ? merged.call_id : existing.callId;
            renderRestoredTaskRow(existing, merged);
            return;
          }
        }
        const wrap = document.createElement("div");
        wrap.className = "lumir-hp-taskwrap";
        const row = document.createElement("div");
        row.className = "lumir-hp-tool-row is-task";
        const detail = document.createElement("div");
        detail.className = "lumir-hp-task-detail";
        detail.hidden = true;
        wrap.append(row, detail);
        const entry: TaskRowEntry = {
          wrap,
          row,
          detail,
          argsSummary: summary,
          runId: typeof envelope.run_id === "string" ? envelope.run_id : null,
          settled: true,
          open: false,
          renderDetail: null,
          restoredEnvelope: envelope,
          callId: typeof envelope.call_id === "string" ? envelope.call_id : null,
          restoredUsage: envelopeUsageOf(envelope),
        };
        bindTaskRowToggle(entry);
        // 恢复行同样进绑定表：快照 `subrun_runs` 的终态对账按 runId 找到它（M822）。
        // `settled = true` 使它不参与「未绑定行」的 FIFO 兜底，只按 runId 精确绑定。
        taskRowEntries.push(entry);
        renderRestoredTaskRow(entry, envelope);
        block.el.append(wrap);
        block.rows.push(wrap);
        return;
      }
    }
    // 抢占时未执行的调用（change add-harness-steer-message-dec06）：与 live 的 `not_run` 分支共用
    // [`createNotRunToolRow`]——恢复渲染与默认渲染一致。
    if (status === "not_run") {
      const row = createNotRunToolRow(name, summary);
      block.el.append(row);
      block.rows.push(row);
      return;
    }
    const outcome = restoredApprovalOutcome(record);
    if (outcome !== null) {
      const approved = outcome === "approved";
      const row = document.createElement("div");
      row.className = approved ? "lumir-hp-tool-row is-done" : "lumir-hp-tool-row is-rej";
      row.append(
        createToolIcon(approved ? "done" : "fail"),
        // M528：core 的参数摘要已是成品人话文本（不再是 JSON），用参数格口径取值——
        // 严格版会把成品摘要判成「没有参数」，恢复后「已采纳」行的命令就此消失。
        // Web 行优先用持久化的完整输入（失败记录的 summary 是错误摘要，不能当参数）。
        createToolText(
          name,
          isWeb ? restoredWebArgsText(name, summary, webInput, webAudit) : toolArgsText(name, summary),
          undefined,
          toolPathTargetsOf(name, summary),
        ),
      );
      const tres = document.createElement("span");
      tres.className = "lumir-hp-tool-res";
      const outcomeEl = document.createElement("b");
      outcomeEl.className = "lumir-hp-tw";
      outcomeEl.textContent = t(approved ? "D405" : "D406");
      tres.append(outcomeEl);
      const at = messageTs(record);
      if (at !== null) {
        const when = document.createElement("span");
        when.className = "lumir-hp-when";
        when.dataset.ts = String(at);
        // 恢复路径的工具行：读数按 restored 形态（M460——留存 ts 可以很老，跨天给短日期）。
        when.textContent = whenTextOf(at, Date.now(), "restored");
        tres.append(document.createTextNode(" "), when);
      }
      row.append(tres);
      // 拒绝原因（采纳侧没有原因行——「采纳后不再问」这类信息不进留存）。
      const reason = approved ? null : rejectedReasonOf(record);
      if (reason !== null) {
        const term = document.createElement("div");
        term.className = "lumir-hp-termwrap";
        const reasonEl = document.createElement("div");
        reasonEl.className = "lumir-hp-term-reason";
        reasonEl.textContent = t("D408", { reason });
        term.append(row, reasonEl);
        block.el.append(term);
        block.rows.push(term);
      } else {
        block.el.append(row);
        block.rows.push(row);
      }
      if (approved) {
        // 与 live 的 ask 批准后路径同形：恢复出来的已批准 Web 调用也显示完整审计
        // （attempts / truncated / provider 错误细节）。拒绝没有执行，不建块。
        if (webAudit !== undefined) appendWebAuditToBlock(block, webAudit);
      }
      return;
    }
    const failed =
      status === "denied" || status === "error" || TOOL_FAILED_SUMMARY.test(summary);
    const row = document.createElement("div");
    row.className = failed ? "lumir-hp-tool-row is-fail" : "lumir-hp-tool-row is-done";
    const tail = failed
      ? (failureTextOf(record) ?? (TOOL_FAILED_SUMMARY.test(summary) ? webFailureTail(name, summary) : undefined))
      : explicitSkillSuccessTail(name, failed);
    row.append(
      createToolIcon(failed ? "fail" : "done"),
      createToolText(
        name,
        isWeb
          ? restoredWebArgsText(name, summary, webInput, webAudit)
          : failed
            ? humanizeToolArgsStrict(name, summary)
            : humanizeToolArgs(name, summary),
        tail,
        toolPathTargetsOf(name, summary),
      ),
    );
    if (name === "cli_run" && !failed && resultMarksNoSandbox(record.text)) markNoSandbox(row);
    block.el.append(row);
    block.rows.push(row);
    // 审查模型参与判定的调用（快照 `review` 键，与 live done 事件同源同形）：与 live 同一处建行。
    const restoredReview = parseReviewVerdict(record.review);
    if (restoredReview !== null) appendReviewLine(block, row, restoredReview);
    if (webAudit !== undefined) appendWebAuditToBlock(block, webAudit);
  }

  /**
   * 快照的宽容解析 + 准入（M312）：非对象 / 解析失败 / 标识与当前 vault 不符的一律返回
   * `null`。**快照的两条读路（全量恢复 / 只读相位）共用这一份**——解析与准入写两遍就会
   * 分叉，而「旧 vault 的快照不得上屏」正是 M312 的现场。
   */
  function parseSnapshot(json: string): Record<string, unknown> | null {
    let snapshot: unknown;
    try {
      snapshot = JSON.parse(json);
    } catch {
      return null;
    }
    if (typeof snapshot !== "object" || snapshot === null) return null;
    const state = snapshot as Record<string, unknown>;
    // 快照准入（M312）：标识与当前 vault 不符的一律丢弃（例如切走之后才回来的那份——
    // 它的消息属于旧 vault）。判据与事件过滤同一条（inCurrentVault）。
    if (!inCurrentVault(state.vault, currentVault)) return null;
    return state;
  }

  /**
   * 快照恢复（change add-harness-activity-presence tasks 2.1）——**两档显式分开**：
   *
   * - `enter`（进入快照）：面板挂载 / `vaultChanged` / `reloadSession`（发起失败回滚）用。
   *   除内容与读数外，还按快照的 `in_flight` 回填相位与轮次闸门（`applyEnterSnapshot`）。
   * - `content`（只内容快照）：中途接管轮次的终态对账 + cron 点击运行收尾（`done` 里合并成一次
   *   请求）用。**只重建内容**——MUST NOT 读 `in_flight`、MUST NOT 改相位、MUST NOT 重开
   *   `turnOpen`、MUST NOT 走会清未读的 `reloadSession`（实现评审 r1 P1-2）。
   *
   * 档位没有默认值：调用点必须显式选一档，杜绝「走了完整恢复却只想重建内容」的形态。
   * 世代守卫按档位分开：**进入档只丢相位**（`epochAtRequest !== phaseEpoch` ⇒ 不应用 `in_flight`
   * 与闸门，消息 / usage 等照旧应用）；**只内容档整条丢弃**（清面 + 重放会清掉请求之后乐观上屏
   * 的新消息）。
   */
  /** 进入快照只对账令牌和状态。已读要等正文渲染且面板在场。 */
  function adoptSnapshotSession(state: ReturnType<typeof parseSnapshot> & object): void {
    const token = persistenceSessionTokenOf((state as Record<string, unknown>).session_token);
    setViewToken(token);
    if (token === null || currentVault === null) return;
    const pending = (state as Record<string, unknown>).pending_approvals;
    sessionBook.dispatch(currentVault, token, {
      type: "snapshot",
      inFlight: (state as Record<string, unknown>).in_flight === true,
      waiting: Array.isArray(pending) ? pending.length : 0,
    });
    clearNotified(token);
  }

  function restoreSnapshot(
    json: string,
    mode: "enter" | "content",
    epochAtRequest: number,
    eventMarkAtRequest: number,
  ): void {
    const state = parseSnapshot(json);
    if (state === null) return;
    // 视图会话身份以进入快照为准（design D3）；对账档不改身份。
    if (mode === "enter") adoptSnapshotSession(state);
    // 相位回填只属于进入档位（tasks 2.1 / 2.3）：对账快照（`content`）连 `in_flight` 都不读。
    // 进入档的世代守卫**只作用于相位**（`applyEnterSnapshot` 内部按 epoch 丢弃）：迟到的内容最多
    // 让消息 / 读数旧一拍，而把相位按旧读数打回去才是真错——两条通道的取舍不同，因此两档的过期
    // 处置也不同（只内容档才是整条丢弃）。
    if (mode === "enter") {
      applyEnterSnapshot(state.in_flight, epochAtRequest);
    } else {
      // 终态对账：把残缺的流式泡换成留存里的**完整**消息（design §5）。只清渲染面——
      // 跟随态、相位、轮次闸门与未读一概不动（tasks 4.2 的 MUST NOT 三条）。
      //
      // **世代守卫同样管内容**（不只是相位）：内容重建是「清面 + 按快照重放」，如果请求发出
      // 之后用户已经开始了新一轮（`sent` 推进了 `phaseEpoch`，并把新消息乐观上屏了），这份
      // 回包已经过期——落地时会把那条新消息清掉，直到下一条事件才补回来。丢弃整条。
      if (epochAtRequest !== phaseEpoch) return;
      clearTranscriptSurface();
    }
    const messages = Array.isArray(state.messages) ? state.messages : [];
    renderSnapshotMessages(messages, mode === "enter" && state.in_flight === true);
    // 进入档「只丢相位」：回包迟到、期间终态事件已把相位收回 idle 时，回包的 in_flight=true 是过期读数，
    // 上面按它留开的尾段必须按**当前相位**补一次收口。选这一种而不是 `epochAtRequest === phaseEpoch`
    // 判据：epoch 被任何事件推进（含 turn_started 这类相位仍在途的事件）都会让后者误收口、让随后的
    // live 分片另起第二块；相位本身才是「该轮是否结束」的权威。幂等。
    closeOrphanedTail();
    // 待注入消息（change add-harness-steer-message-dec06）：快照新增的 `pending_steer`，
    // MUST NOT 并进 `messages`——它还没进会话，只是「下一轮开始前会送达」的可见态。
    renderPendingSteerSnapshot(state.pending_steer);
    // 可撤回性以后端快照为准（本进程发起的交互轮 / 重试轮，或恢复出来且本进程尚未跑过任何轮
    // 时的恢复目标才为 true）：cron / 自动唤醒 / 子运行轮之后不挂撤回钮；真正的判定仍由撤回
    // 命令复跑。
    withdrawable = state.withdrawable === true;
    // 撤回目标的**面板下标**（评审 G1）：批次 ≥2 条且这批 `steer_consumed` 没被当前视图观察到时，
    // `appendUserMessage` 已把 `lastUserMessageEl` 落到最后一条 user 消息——按后端目标改回那一条，
    // 否则悬停预览少画批次前面的条目、点击后实际删除范围比预览大（delta「预览只描述实际可执行的撤回」）。
    const targetPanel = state.withdraw_target_panel;
    if (typeof targetPanel === "number" && Number.isInteger(targetPanel)) {
      const targetEl = snapshotUserEls.get(targetPanel);
      if (targetEl !== undefined) lastUserMessageEl = targetEl;
    }
    syncWithdrawButton();
    // 可重试失败的动作行（change add-harness-turn-retry-nov23 design §6.3）：**两档都重建**。
    // enter 档在消息重放后追加；content 档上面已清面，这里同样按快照 `retry` 幂等重建
    // （先移除既有行再追加，保证恰好一条）——MUST NOT 把「不重复」实现成「不新增」。
    setRetryTurn(retryTurnOf(state.retry), "tail");
    // ctx% 读数与警示阈值随快照恢复（webview 重载后读数不断源；缺键 = 缺省 85 / 无读数）。
    // M370：cache 读数一并恢复；M443：走与事件路径同一份映射（`usageReadings`）——旧快照
    // （只有退役的 `cache_pct`、没有新键）读到 null ⇒ 回落单读数、气泡缺行，MUST NOT 伪造。
    const usage = state.usage;
    if (typeof usage === "object" && usage !== null) {
      applyUsageReadings(usageReadings(usage));
    }
    const warn = state.warn_ctx_pct;
    if (typeof warn === "number" && Number.isFinite(warn)) warnCtxPct = warn;
    applyUsage();
    // 思考程度（M363）：快照 thinking 字段宽容提取——缺键 / 非法档 = 旧后端 / 桩，
    // effort 读数留空（不伪造读数，与合并 chip 同纪律）；空态快照也带本字段（supported
    // 按当前 provider + model 现算），chip 空态照显。M373 起读数随合并 chip 呈现。
    const thinking = thinkingStateOf(state);
    if (thinking !== null) {
      thinkConfigured = true;
      thinkLevel = thinking.level;
      thinkSupported = thinking.supported;
    }
    // 留存健康（change add-persistence-health-status-nov23）：快照是重挂载 / 重载 / 切回
    // vault 时的地板。缺键按旧后端宽容（`persistenceViewOf` 的缺省）。
    applyPersistenceSnapshot(state.session_token, state.persistence, eventMarkAtRequest);
    // 会话标题（change add-session-auto-naming，design D11）：`title` 缺键 = 无标题 ⇒ 回落
    // 首条用户消息口径（不伪造）。快照是恢复 / 切 vault 回来时标题的唯一来源。
    sessionTitle =
      typeof state.title === "string" && state.title.trim() !== "" ? state.title : null;
    applySelChip();
    rebuildSelPopIfOpen();
    // 挂起的批准请求（change add-harness-subagents §8.3 起是**列表** `pending_approvals`，
    // 并行时多个子运行可以同时等批准；单槽 `pending_approval` 已随迁移删除，前端 MUST NOT
    // 再读旧键——那次迁移曾让审批卡在真实面板里整批不可见，M590 把读口改到列表）。
    // 子运行透传的卡走任务面板（`attachTaskApproval`，行内展开）；父会话自己的卡保持原位。
    const pendingList = Array.isArray(state.pending_approvals) ? state.pending_approvals : [];
    for (const raw of pendingList) {
      if (typeof raw !== "object" || raw === null) continue;
      const pending = raw as Record<string, unknown>;
      if (typeof pending.id !== "string") continue;      // argv 是字符串数组（events.rs / PendingApprovalSnapshot 同型；M406 前按 string 读，
      // 数组被整段丢弃）。宽容过滤非字符串元素；空数组按缺省处理。
      const argv = Array.isArray(pending.argv)
        ? pending.argv.filter((a): a is string => typeof a === "string")
        : undefined;
      const request: TaskApprovalRequest = {
        id: pending.id,
        tool: typeof pending.tool === "string" ? pending.tool : "?",
        diff: typeof pending.diff === "string" ? pending.diff : undefined,
        argv: argv !== undefined && argv.length > 0 ? argv : undefined,
        purpose: typeof pending.purpose === "string" ? pending.purpose : undefined,
        // 判定依据（M459）：与事件入口同一份宽容解析（快照缺键 = 旧后端，不出该行）。
        reason: parseDecisionReason(pending.reason),
        // 定时任务预览（§6.3）：与事件入口同一份解析（快照缺键 = 旧载荷，不建块）。
        cronTask: parseCronTaskPreview(pending.cron_task),
        policyChange: parsePolicyChangePreview(pending.policy_change),
        web: parseWebApprovalPreview(pending.web),
        // 旧版快照里的 remember / persist_rule 一律不读：批准卡只有采纳 / 拒绝。
      };
      const source = parseApprovalSource(pending.source);
      if (source !== null && source.kind === "subrun") {
        attachTaskApproval(source.run_id, request, source);
      } else {
        appendApproval(request);
      }
    }
    // 待决列表重放结束后**无条件**重施一次（change fix-harness-approval-visibility-nov23
    // design §3.3）：列表为空是幻影的主要出口（`appendApproval` 不会被调用）。它只重算现有
    // 集合，不能删除 enter 快照已不含的旧 id——进入档的清理由构造空面 / `resetView` 的前置
    // 不变量保证（`enter` 自身不清面）；对账档的清理由上面的 `clearTranscriptSurface` 保证。
    refreshApprovalSignal();
    // 任务区读数（auto_wake / subrun_usage / 子运行待批项）随快照一并恢复。
    applyTaskReadings(state);
    applySessionName();
    syncEmptyHint();
    if (mode === "enter") {
      // 分流表 #15：进入快照收尾必须看到末尾（白名单动作，既有语义）。
      follow.jumpToBottom();
      awaitingLiveTranscript = false;
      acknowledgeDisplayedSession();
      if (landOnApprovalNext) {
        landOnApprovalNext = false;
        landOnApproval();
      }
    } else {
      // 对账**不是**白名单动作（终态不在白名单里）：按既有跟随态决定滚动位——following
      // 才排一次写底，detached 只点亮未读、MUST NOT 把正在阅读的视口拽回底部（design §5）。
      follow.contentGrew();
    }
  }

  /**
   * 快照请求（挂载 / 切 vault / 中途接管终态对账共用）。
   *
   * 两道守卫的**过期处置按档位分开**（design §4）：
   *
   * - `snapshotSeq` 过期（含 `resetView` 视图换代推进它）：**enter / content 两档均整条作废**——
   *   响应根本不会进入 `restoreSnapshot`（连 `parseSnapshot` 都不执行），因此不存在「进入档在
   *   seq 过期时仍应用内容」的形态。
   * - `phaseEpoch` 不符：**enter 档只丢相位**（`applyEnterSnapshot` 不应用 `in_flight` 与闸门，
   *   messages / usage 等照旧应用——它是「补内容」的路径，迟到内容最多让读数旧一拍）；
   *   **content 档整条丢弃**（它是「清面 + 重放」，落地会清掉请求之后乐观上屏的新消息）。
   */
  function fetchSnapshot(mode: "enter" | "content" = "enter"): void {
    const seq = (snapshotSeq += 1);
    const epoch = phaseEpoch;
    const eventMark = persistenceEventRevision;
    void harnessState()
      .then((json) => {
        if (seq === snapshotSeq) restoreSnapshot(json, mode, epoch, eventMark);
      })
      .catch(() => {});
  }

  /**
   * 恢复会话时点的相位回填（spec 的第三个进入时点：装载 / 切回 vault / 恢复会话）。
   *
   * 内容由 `harness_resume_session` 的回执铺开（再走一遍内容重放会把刚铺好的 transcript 追加
   * 第二份），因此这里只取快照的**相位部分**——判据、世代守卫与状态机全部复用同一份
   * `applyEnterSnapshot` / `enterSnapshotApplies`，不另立第二套。
   */
  function fetchActivitySnapshot(): void {
    const seq = (snapshotSeq += 1);
    const epoch = phaseEpoch;
    void harnessState()
      .then((json) => {
        if (seq !== snapshotSeq) return;
        const state = parseSnapshot(json);
        if (state === null) return;
        applyEnterSnapshot(state.in_flight, epoch);
      })
      .catch(() => {});
  }

  /**
   * 进入快照的相位回填（tasks 2.3）：`in_flight` 是唯一的权威答案。
   *
   * - `true` ⇒ 相位 running + 轮次闸门置真 + 置「中途接管」标志（切回一个仍在跑的轮次，
   *   后续增量必须继续上屏，终态时还要对账内容）；
   * - `false` ⇒ 相位 idle + 闸门关闭 + 清标志。**这就是「未观察到的终态」的收口**：后端说
   *   已经不在跑了，界面就地收口，不再等一个永远不会到达的事件（切走期间终态被 vault 过滤
   *   的那条反例）。
   *
   * 缺键 = 旧后端（或桩）：整条不应用，退化成既有的事件驱动两态，不伪造在途（design §12）。
   * 闸门与标志的写点仍在 `dispatchActivity` 里（判据与模型同源 `enterSnapshotApplies`）。
   */
  function applyEnterSnapshot(rawInFlight: unknown, epochAtRequest: number): void {
    if (typeof rawInFlight !== "boolean") return;
    // 快照只服务**当前 vault**（`harness_state` 不提供非当前 vault 的读数）：记录键因此是
    // 当前根，未装载 vault 时不应用（没有可归属的会话）。
    dispatchActivity(currentVault, {
      type: "enter_snapshot",
      inFlight: rawInFlight,
      epochAtRequest,
      epoch: phaseEpoch,
    });
    closeOrphanedTail();
  }

  /**
   * 运行中恢复留下的在途块（见 `renderSnapshotMessages` 的 keepTailOpen）依赖终态事件收口。
   * 终态若在「快照读取」与「订阅生效」之间发出而没送达，相位只能由本地路径收回 idle——
   * 进入快照 `in_flight=false`、停止被后端回「没有在途轮次」、发送回滚——此时在途块必须就地收口
   * （建操作行 / 复制钮），否则永远悬着。选「就地收口」而不是补发 content 对账：对账会清面重放，
   * 把同时上屏的错误行（如停止失败的 D348）一并抹掉；收口只补终态修饰、不动其他 DOM。
   * 以相位为准：仍在途（快照被世代闸丢弃等）不收口；幂等（无在途块时什么都不做）。
   */
  function closeOrphanedTail(): void {
    if (streamingEl !== null && currentActivity().phase === "idle") finishRestoredRun();
  }

  /** 清空渲染面与本地流式态（「新会话」与「切 vault」共用：两者都是「换了一个会话」）。
   *  会话真源在 Rust，这里清的是**渲染面**与只属于上一段会话的本地态。 */
  /**
   * 渲染面清空（DOM + 本地流式态 + 会话视图态）。**`resetView` 与终态对账（`content` 档位）
   * 共用这一份**：两处都要求「DOM 与流式态归零」，但**跟随态 / 活动状态 / 会话身份 / 读数**
   * 的口径不同（换会话 = 复位；对账 = 一概不动），那几样因此留在调用方各自决定——
   * 复制一份清空逻辑就会出现「对账顺手把相位或未读也清了」的反向缺陷（tasks 4.2）。
   */
  function clearTranscriptSurface(): void {
    // 内容换代 = 全屏遮罩里的快照已不存在（spec「内容换代时遮罩自动关闭」）：显式经既有遮罩
    // 关闭入口（`document` 径，交还焦点），MUST NOT 让遮罩停在一份已不存在的消息上。
    deps.blocks?.close();
    queueNoteEl = null;
    // 清除父节点前关闭模态，让浏览器先解除其余界面的不可交互状态。
    for (const pending of pendingApprovals.values()) closeScriptDialog(pending.element);
    transcript.replaceChildren();
    // 同上一条代际口径（change add-harness-image-click-view-dec08）：放大遮罩里的图属于上一代
    // 渲染面。**清面之后**关（焦点归还据此重查：旧缩略图已离场 → 回落 composer，而不是把焦点
    // 打到一个已摘除的节点上），且 MUST 早于下面的 `imageThumbCache.prune()` / 切 vault 的
    // clear()——遮罩先隐藏，随后的 revoke 不会让一张仍可见的图变成破图。只关**本面板打开的**
    // 那一份（P2-1：编辑器里打开的共享遮罩不因 harness 换代而退出）。
    closeOwnedImageOnTurnover();
    // 撤回钮 / 确认条都挂在 transcript 里的消息上：清面即失效，引用一并置空（避免对已摘除的
    // 节点继续操作）。可撤回性随视图换代归零，等快照 / 发送重新给值。
    lastUserMessageEl = null;
    withdrawButtonEl = null;
    dismissWithdrawConfirm();
    withdrawable = false;
    // 待注入气泡的两张索引与对账标志同属渲染面：清面即失效（换会话 / 终态对账共用）。
    pendingSteerByRequest.clear();
    pendingSteerById.clear();
    steerReconcileNeeded = false;
    // 先清 DOM 再 prune（顺序是判据）：此刻 transcript 里的缩略图已离场，composer 仍在场的
    // 图片保持 active；会话级淘汰只释放不再显示的非活跃项。
    imageThumbCache.prune();
    pendingApprovals.clear();
    decidedApprovals.clear();
    clearSettledApprovalCalls();
    // 清面（换会话 / 切 vault / 新会话 / 终态对账清面共用）：集合清空后重施一次，否则标题栏 /
    // 阶段行可能停在上一视图的「等待批准」幻影上（相位随后的复位会再施加一次，幂等）。
    refreshApprovalSignal();
    // 任务区是**会话**的视图：换会话即清空（终态 run 的「本次会话摘要」不跨会话）。
    subruns = [];
    plan = [];
    seenAttention = new Set();
    taskCollapsed = true;
    // `acknowledgedRuns` 不随会话清空：run id 全局唯一，用户确认过的后台异常不应在切 vault /
    // 重载后被重新要求确认（「同一 run 不再出现」）。集合按确认顺序淘汰，避免无界增长。
    taskApprovals.clear();
    taskDecidedApprovals.clear();
    taskDecisions.clear();
    openRuns.clear();
    runRowEls.clear();
    // 行 DOM 是 run 视图的派生面：只清表不删节点会留下永久僵尸行（M819：切 vault 后旧行
    // 冻结、Stop 不隐藏、点击无效）。表与 DOM 必须同一次收走。
    // 只清行节点：计划段与段标题是进展条的常驻骨架（按 data-run 区分）。
    for (const child of [...taskList.children]) {
      if ((child as HTMLElement).dataset?.run !== undefined) child.remove();
    }
    taskRowEntries.length = 0;
    wakeNotice = null;
    wakeContinued = false;
    autoWake = { chain: 0, max: autoWake.max, blocked: null };
    subrunUsage = null;
    renderTaskArea();
    streamingEl = null;
    currentSeg = null;
    textSegments = [];
    sealedToolBlocks = [];
    streamingText = "";
    chunkBuffer = "";
    // 轮次闸门不在这里写：`resetView` 的 reset_view 投影是它的
    // 唯一写入口（tasks 2.5：闸门与相位同源收口，分散写会出现「相位收口了、闸门还开着」）。
    activeTools = null;
    lastErrorEl = null;
    lastErrorText = "";
    // 重试动作是渲染面的派生装饰：换会话 / 清面即失效；快照重建路径随后按 `retry` 幂等重建。
    removeRetryActions();
    thinkingBlocks = [];
    thinkingViews.clear();
    thinkingDirty = false;
    pendingThinkCreates = [];
    pendingSegSeq = null;
    webAuditUnits = [];
  }

  /**
   * 视图复位（换会话 / 切 vault）：清渲染面、换代、复位跟随态与输入区的**发送意图**。
   *
   * **输入区内容不在这里处理**：会话切换保留它（`preserveComposerAcrossSessionSwitch`），切 vault
   * 由 `vaultChanged` 换成本 vault 的草稿。这里只经 `composerIme.reset` 取消旧视图的延迟发送。
   *
   * `clearActivityFor` = **动作发起时捕获的 vault**（design §7）：非 null 时只清该 vault 的
   * 活动记录（换会话即换视图，旧的终态不再属于该视图）；null 时只做视图复位、**不动任何
   * 记录**（切 vault 不是换会话：未读保留，由显示门在布局落定后判定已读）。
   *
   * 调用点 MUST 传发起时捕获的 vault，MUST NOT 在异步回调里读 `currentVault` 再清——在 A 点
   * 「新会话」后切到 B，回包到达时清 B 会把 B 的未读 / 在途清掉。
   */
  function resetView(options: { clearActivityFor: string | null }): void {
    // 视图换代：预览标记随旧渲染面一起作废（元素即将被移除，留着标记只会在新会话里变成
    // 一组悬空引用；ESC 层也必须先注销）。
    clearWithdrawPreview();
    resetSkillCatalog();
    // **视图换代 ⇒ 所有在途快照作废**（推进 `snapshotSeq`）：`resetView` 之后到达的回包属于
    // 上一代视图，落地时会把旧会话的 messages 重放进刚清空的渲染面。新建会话是这条交错最容易
    // 命中的入口——它成功之后只有 `resetView`，相位是 idle → idle（`phaseEpoch` 不推进），
    // 于是旧回包能同时通过 seq 与 epoch 两道守卫（实现评审 r1 P1 的现场）。相位世代只覆盖
    // 「同一视图里开始了新一轮」，会话换代由这里作废（切 vault / cron 切屏 / 恢复会话同理）。
    snapshotSeq += 1;
    // persistence 轻量快照同属上一代视图：换代时一并作废（否则旧会话的 persistence 回包
    // 可能在新会话里落地）。
    persistenceSnapshotSeq += 1;
    // 视图世代（发送拒绝回包的归属判据，见 `viewGeneration` 的注释）：与快照作废同一个换代点。
    viewGeneration += 1;
    awaitingLiveTranscript = false;
    composerIme.reset(viewGeneration);
    clearTranscriptSurface();
    // 引用失败的输入区状态行属于上一段输入（M662）：换会话即清（卡片上的留痕随卡片一起消失）。
    applyQuoteFailureNotice(null);
    // 留存健康状态行不在这里隐藏：恢复会话时后端写失败事件可能先于 Promise 回执到达，
    // 在这里隐藏会把它抹掉。新会话（resetPersistenceView）与切 vault（hidePersistenceLine）
    // 各自在**知道换代**的调用点处理；恢复路径由随后的完整 persistence 快照做地板。
    // M644：视图复位 = 换了一个会话，跟随态回 following、清未读、写底（快照 / 恢复路径随后
    // 各自再「强制」一次，白名单动作不靠这一句兜底）。
    follow.reset();
    // 会话名随会话作废：未发消息前显示「新会话」，首条消息后再按口径重算。标题也随会话
    // 作废（新会话不继承；快照 / 恢复路径随后会灌入各自的标题）。
    firstUserText = null;
    sessionTitle = null;
    applySessionName();
    // 记录复位（design §7 的矩阵）：只清**动作发起时捕获的 vault**。切 vault 传 null——未读
    // 与在途都保留（真正的在途真相仍由随后那次**进入快照**的 `in_flight` 对账；对账快照
    // （`content` 档位）不回填相位；「终态已发、尚未释放」的窗口由后端报不在途（`Finishing`），
    // 前端不必也不许用本地终态记忆去猜）。
    // 阶段指示先归「等待响应」再落相位（保持与相位渲染同源的读数；否则目标 vault 的记录若仍是
    // 在途，`applyStage` 会用上一段会话的 stageWaiting 写出「正在生成回复」）。
    stageWaiting = true;
    if (options.clearActivityFor !== null) {
      dispatchActivity(options.clearActivityFor, { type: "reset_view" });
    }
    if (options.clearActivityFor === null || options.clearActivityFor !== currentVault) {
      // 记录不归本视图（或切 vault 的 null 档）：闸门与动作只收口当前视图的投影，不动记录。
      removeRetryActions();
      turnOpen = false;
      midTakeover = false;
      renderActivity();
    }
    // ctx% 读数归无（新 vault 会话的快照会随后带到它自己的读数）。M443：cache 侧五个读数
    // 一并不留——新逻辑会话的累计归零，旧值残留会让控制行/气泡显示上一会话的数。M526：
    // 绝对值与 has_usage 一并不留（恢复路径随后经 refreshUsageState 重取真值）。
    lastUsage = null;
    lastCache = null;
    lastCacheTurn = null;
    lastCacheNote = null;
    lastCacheWrite = null;
    lastCacheWriteSession = null;
    lastInputTokens = null;
    lastCachedTokens = null;
    lastCachedTokensSession = null;
    lastContextWindow = null;
    lastHasUsage = null;
    applyUsage();
    syncEmptyHint();
  }

  /**
   * 装载新 vault 之后由装配层调用（src/main.ts 的 applyVault，M312）：面板的会话状态在后端
   * 按 vault 分桶，这里把作用域基准切过去、丢掉旧 vault 的渲染面，并按当前 vault 重拉快照。
   *
   * 本地态的处置口径（写在这里，免得下次再推一遍）：
   * - **composer 草稿换成新 vault 的那一份**（change composer-draft-persistence）：先丢弃
   *   属于旧 vault 的待写内容，再按 `vaultId` 读回草稿铺进输入区（归属显式，change
   *   fix-draft-vault-ownership-nov19：落点只认这个 id，不再取决于后端执行时的当前 scope）。
   *   旧 vault 的待写由**切换前**的 flush 写走（见 `flushDraft` 的调用点）——本函数跑在
   *   后端切完 vault 之后，此刻的归属已经绑定到新 vault，再 flush 就会把旧草稿记到新 vault 名下；
   * - **上下文 chip 重取**：同上，改指新 vault 的当前文档（此刻多数是「无」）；
   * - 发送相位经 finished 收口回 idle：见 resetView；
   * - 语言 / 主题 / 面板开合状态都不动（它们不属于会话）。
   */
  function vaultChanged(root: string, vaultId: string | null): void {
    const sameVault = root === currentVault; // 同一个 vault 的重复装载（重定位 / 重开）不重置视图
    currentVault = root;
    currentVaultId = vaultId;
    if (sameVault) return;
    // 显示门（change extend-harness-activity-across-vaults-nov23 design §4.2）：布局尚未落定，
    // 而**旧 vault 的面板此刻可能仍挂 DOM**——按它判定「在屏幕上」会把目标 vault 的未读提前
    // 清算（目标布局没有 harness pane 时尤其如此，信号随后静默丢失）。因此先置假，真相由
    // `applyStoredLayout` 末尾的 `paneSettled(present)` 给出。未读一个都不动（切换不是已读）。
    panePresent = false;
    // 切 vault 只切换展示哪份快照：先藏旧 vault 的状态行，新 vault 的快照随后带回它自己的
    // 读数。MUST NOT 本地清除健康，也 MUST NOT 清「已提示」标记（切回同一会话缺口仍在）。
    hidePersistenceLine();
    // 旧 vault 的在途读回从这一刻起作废（成功 / 失败落地都整条 no-op）：必须在 resetView /
    // resetComposer / clear 之前推进——三者会清掉旧 vault 的渲染面与缓存，旧代结果不得
    // 再写回来。
    imageThumbEpoch += 1;
    // 切 vault 不是换会话：记录一概不清（未读保留、由显示门在布局落定后判定已读）。
    resetView({ clearActivityFor: null });
    resetComposer();
    // 旧 vault 的缩略图 URL 不再有任何复用处（内容寻址名只对本 vault 的读回命令有效）：
    // 先让 composer 换成新 vault 的空投影 / 草稿，再全量释放——顺序保证 clear 时旧图
    // 已不可能被认成 active（resetComposer 的 prune 之后 DOM 里已没有旧卡）。
    imageThumbCache.clear();
    refreshChip();
    fetchSnapshot();
    seedSessionBook();
    void restoreDraft();
    // 沙箱状态属于 vault：先藏旧 vault 的提示，再取新 vault 的。
    // 档位与沙箱控件同理：档位按 vault 记住，切走的瞬间不显示旧 vault 的读数。
    permEpoch += 1;
    permWritesInFlight = 0;
    permConfirm?.close();
    permConfirmTarget = null;
    setSandboxState(null);
    refreshSandboxState();
  }

  /** 可点路径索引的下发（见 `pathLinkPaths` 的注释）：整表替换，一次建 Set。 */
  function setPathLinkIndex(paths: readonly string[]): void {
    pathLinkPaths = new Set(paths);
  }

  /**
   * 读回当前 vault 的草稿并铺进输入区（装载 vault 后调用；app 启动装载与切 vault 共用这条路）。
   *
   * 两道守卫与光标口径：
   * - **世代**：读盘是一次 IPC 往返，途中又切了一次 vault 时本次结果作废（旧 vault 的草稿
   *   绝不许落到新 vault 的输入区——与快照的 snapshotSeq 同一条纪律）；
   * - **用户已动手**：窗口里用户可能已经开始输入，那就只用「仍是原始空态」时才恢复
   *   （`composerIsPristine`），不覆盖用户刚打的字；
   * - **光标**：caret 写进新的 EditorState；输入区未持焦时 CM 不把它写进 DOM Selection，
   *   因此不会抢走编辑器 / 树的选区。
   *
   * 无草稿 / 文件损坏 / 版本不符（store 的 `load` 返回 null / 抛出）→ 保持空输入区，不报错、
   * 不伪造内容（spec「草稿损坏时安静回落」）。
   */
  async function restoreDraft(): Promise<void> {
    const seq = (draftSeq += 1);
    const loaded = await draft.load(currentVaultId).catch(() => null);
    if (seq !== draftSeq || loaded === null || !composerIsPristine()) return;
    resetComposer(loaded);
    refreshSkillCatalog(false);
  }

  // 后端不可用（纯浏览器预览 / 命令未注册）时按空会话降级——面板本身照常可用，
  // 发送时才会报「发送失败」。挂载这一次拉取在「后端已经开着某个 vault」时会被快照准入
  // 判据挡下（此时 currentVault 还是 null），随后那次 vaultChanged 的拉取承担首帧渲染。
  fetchSnapshot();
  seedSessionBook();

  // ── 发送与新会话 ─────────────────────────────────────────────────────────
  /**
   * 发送未被受理（`harnessSend` 的 Promise reject）时的统一回滚：撤掉本次乐观上屏的
   * 那一条 user 气泡，把会话名与输入区还原到发送前（spec「发送与写失败保留语义」：拒绝恢复
   * 发送前的 text / caret / cards 且草稿不变；「模型选择」：provider_missing 保留输入区内容）。
   *
   * 只认 `optimistic` 这一个元素，不碰历史。视图已换代（切 vault / 新会话 / cron 切屏，
   * `resetView` 已把渲染面连同这条气泡收走）时整条跳过——那时该恢复的是新视图，不是
   * 上一段会话的草稿。调用方另有一道视图世代守卫（`viewGeneration`），这里保留元素判据
   * 兜住「同代内元素已被别的路径移除」。
   *
   * **拒绝回包可能晚于用户的下一条输入**：composer 此时未必是空态。还原不能整份覆盖——
   * 按 [`mergeRejectedComposerContent`] 的 typeahead 口径合并（原文在前、当前输入在后，
   * 卡片原在前、当前在后），两边都不丢。`resetComposer` 换 state 不触发 updateListener，
   * 草稿要靠显式 `markDraft()` 重算；空态且内容相同时 store 的「无变更不写」保证不重写。
   */
  function rollbackRejectedSend(
    optimistic: HTMLElement,
    previousFirstUserText: string | null,
    content: ComposerContent,
  ): void {
    if (!transcript.contains(optimistic)) return;
    optimistic.remove();
    firstUserText = previousFirstUserText;
    applySessionName();
    setComposerExpanded(expandedBeforeSend);
    resetComposer(mergeRejectedComposerContent(content, composerContentOf(composerView.state)));
    markDraft();
    syncEmptyHint();
    composerView.focus();
  }

  /**
   * 发送入口（change add-harness-steer-message-dec06）：**不再按相位早退**——空闲走普通发送、
   * 处理中走 steer，按相位选命令在 [`performSend`] 里（`running` / `stopping` 都发 steer）。
   */
  function send(): void {
    composerIme.send(viewGeneration, composerIsComposing());
  }

  /** 运行中注入的发送（steer，design §2.2 / §4.1）：会话在途时消息进收件箱，等下一个轮首注入
   *  同一轮。**不开轮次闸门、不动相位**——本轮还在跑；回执 `started_new_turn` 时后端其实按普通
   *  发送起了新一轮，那一刻才补上乐观起点。 */
  function performSteer(args: {
    partsJson: string;
    contextJson: string;
    skillsJson: string;
    blocks: readonly ComposerBlock[];
    text: string;
    content: ComposerContent;
    sendViewGeneration: number;
    sendVault: string | null;
    sendDraftVaultId: string | null;
    sendDraftEditVersion: number;
  }): void {
    const requestId = nextSteerRequestId();
    const bubble = appendPendingSteerBubble(args.blocks, args.text, Date.now());
    bubble.dataset.steerRequestId = requestId;
    pendingSteerByRequest.set(requestId, bubble);
    follow.jumpToBottom();
    harnessSteer(args.partsJson, args.contextJson, args.skillsJson, requestId)
      .then((outcome) => {
        if (viewGeneration !== args.sendViewGeneration) return;
        const el = pendingSteerByRequest.get(requestId);
        if (outcome.disposition === "queued") {
          if (el !== undefined) bindPendingSteerId(el, outcome.steer_id);
          void draft.clearSent(args.sendDraftVaultId, args.sendDraftEditVersion);
          return;
        }
        // started_new_turn：会话其实不在途，后端按普通发送起了新一轮（竞态口径）——气泡转普通
        // 用户消息（撤回钮的宿主随之搬过来），轮次闸门与相位照普通发送的乐观起点补上。
        if (el !== undefined) {
          settlePendingSteerBubble(el);
          lastUserMessageEl = el;
          withdrawable = true;
          syncWithdrawButton();
        }
        if (firstUserText === null) {
          firstUserText = firstUserTextOf(args.blocks);
          applySessionName();
        }
        removeRetryActions();
        stageWaiting = true;
        if (args.sendVault !== null) beginSendActivity(args.sendVault);
        follow.jumpToBottom();
        void draft.clearSent(args.sendDraftVaultId, args.sendDraftEditVersion);
      })
      .catch((e: unknown) => {
        if (viewGeneration !== args.sendViewGeneration) return;
        const el = pendingSteerByRequest.get(requestId);
        if (el === undefined) return;
        forgetPendingSteerBubble(el);
        el.remove();
        syncEmptyHint();
        if (errorCodeOf(e) === "harness_image_unsupported") {
          // 能力闸：卡片标错误态 + toast（D445），不追加错误行——与普通发送同一出口。
          for (const attachment of args.content.cards) {
            if (attachment.card.kind === "image") imageGateErrored.add(attachment.card.card.name);
          }
          deps.toast(errorText(e), "error");
        } else {
          appendError(() => t("D347", { reason: errorText(e) }));
        }
        setComposerExpanded(expandedBeforeSend);
        resetComposer(mergeRejectedComposerContent(args.content, composerContentOf(composerView.state)));
        markDraft();
        composerView.focus();
      });
  }

  function performSend(): void {
    const steerMode = currentActivity().phase !== "idle";
    const content = composerContentOf(composerView.state);
    const skillsJson = composerSkillsJson(composerView.state);
    const blocks = composerBlocks(composerView.state);
    const projection = projectComposerDelivery(composerView.state);
    const { panelText: text, parts } = projection;
    if (parts.length === 0) return;
    imageGateErrored.clear();
    applyQuoteFailureNotice(null);
    const hasCards = content.cards.length > 0;
    const block = assembleHarnessContext(editor, { skipViewport: hasCards });
    lastChip = block ?? "none";
    applyChip();
    refreshChipProtection(block?.path ?? null);
    if (steerMode) {
      // 视图世代 / vault / 草稿归属在**发出时**定格（与普通发送同一条纪律）。
      const steerViewGeneration = viewGeneration;
      const steerVault = currentVault;
      const steerDraftVaultId = currentVaultId;
      const steerDraftEditVersion = draft.editVersion();
      const partsJson = JSON.stringify(parts);
      const contextJson = block !== null ? serializeHarnessContext(block) : "";
      expandedBeforeSend = composerExpanded;
      setComposerExpanded(false);
      resetComposer();
      composerView.focus();
      performSteer({
        partsJson,
        contextJson,
        skillsJson,
        blocks,
        text,
        content,
        sendViewGeneration: steerViewGeneration,
        sendVault: steerVault,
        sendDraftVaultId: steerDraftVaultId,
        sendDraftEditVersion: steerDraftEditVersion,
      });
      return;
    }
    // 视图世代在**发出时**定格：拒绝回包只对这一代视图生效（见 `viewGeneration` 注释）。
    const sendViewGeneration = viewGeneration;
    // 发送的 vault 同样定格（design §6.2）：同步拒绝到达时可能已在 B——记录只收口 A，
    // 否则 A 会永久停在在途（那一轮根本没起来，不会有终态事件）。
    const sendVault = currentVault;
    // 撤回可用性的发送前态（同步拒绝时原样还回去）：本进程刚发出的这一轮是交互轮，钮可以出现；
    // 但被拒不等于「发出去过」，撤销乐观气泡时一并回滚这两项。
    const previousLastUserMessageEl = lastUserMessageEl;
    const previousWithdrawable = withdrawable;
    withdrawable = true;
    const optimistic = appendUserMessage(blocks, text, Date.now());
    const prevFirstUserText = firstUserText;
    if (firstUserText === null) {
      firstUserText = firstUserTextOf(blocks);
      applySessionName();
    }
    expandedBeforeSend = composerExpanded;
    setComposerExpanded(false);
    resetComposer();
    composerView.focus();
    // 新轮次开始：旧的重试动作失效（design §9.1）。
    removeRetryActions();
    stageWaiting = true;
    // 乐观起点：store 捕获 before + 记录版本（`rollbackSend` 只撤销这一步，版本已变则 no-op）。
    const sendToken = sendVault === null ? null : beginSendActivity(sendVault);
    // 发送 = 强制回底白名单动作。上面 `appendUserMessage` 的写底发生在 composer 清空与进度块
    // 显隐**之前**（写底值按「卡片仍在输入区、进度块尚未出现」的旧几何算）；这里等相位投影
    // 让进度块显隐落定后再回底一次（幂等）：写底值、回声基准与最终滚动上限一致，不留未贴底
    // 窗口。MUST NOT 扩散到非白名单事件（批准卡 / 流式增量 / 工具行 / 通知 / 错误行 / 终态）。
    follow.jumpToBottom();
    // 草稿归属在**发出时**定格：成功回执按这份 (vault, 编辑版本) 清，不按回执到达时的 store
    // 绑定（那时可能已经切了 vault、用户也可能已经在 composer 里继续输入）。
    const sendDraftVaultId = currentVaultId;
    const sendDraftEditVersion = draft.editVersion();
    // 发送即重取沙箱状态：本轮命令将按此刻的策略文件执行，提示与之同步（人手改过 sandbox / grants 后的第一次发送）。
    refreshSandboxState();
    // 多会话寻址（design D1 / D3）：已有视图会话 → 账本记新一轮开始；空槽 → 开收养窗口，
    // 第一条没见过的令牌事件就是本会话。
    if (viewToken === null) adoptWindow = true;
    else if (sendVault !== null) sessionBook.dispatch(sendVault, viewToken, { type: "turn_started" });
    harnessSend(JSON.stringify(parts), block !== null ? serializeHarnessContext(block) : "", skillsJson)
      .then(() => {
        // 成功回执按**发送时**的 vault + 编辑版本清草稿：切走之后 A 的草稿仍要清（否则切回 A
        // 会复活已发送内容）；同视图等待期间的新输入不能被这轮回执取消 / 删除（版本已变 ⇒
        // store 保留待写与文件）。
        void draft.clearSent(sendDraftVaultId, sendDraftEditVersion);
      })
      .catch((e: unknown) => {
        // **先无条件收口发送时 vault 的乐观起点**（在视图世代守卫之前，design §6.2）：
        // 这撤销的是一次乐观 `turn_started`，不是一轮终态——不产生未读、不清既有未读；
        // 记录已被真实事件推进（如 `auto_turn_started` / 终态）时 store 内 no-op，MUST NOT
        // 用陈旧的 before 覆盖真实状态。切走之后 A 因此不会呈假在途。
        if (sendVault !== null && sendToken !== null) {
          const restored = activity.rollbackSend(sendVault, sendToken);
          if (restored && sendVault === currentVault) {
            // 撤销生效 ⇒ 本视图这一轮没起来：闸门随记录收口（相位回 idle 时关闭）。
            turnOpen = activity.of(sendVault).phase !== "idle";
            midTakeover = false;
            renderActivity();
            closeOrphanedTail();
          }
        }
        adoptWindow = false;
        // 视图会话令牌失效（被替换 / 删除）：前端身份回空槽，下面按普通同步拒绝收口。
        if (errorCodeOf(e) === "harness_session_unknown") setViewToken(null);
        // 视图世代守卫（P1-1）：换代（切 vault / 新会话 / cron 切屏）之后到达的旧回包属于
        // 上一段会话——**整条 no-op**。否则 A 的拒绝会关掉 B 的轮次闸门（后续分片被当迟到
        // 产出丢弃）、把 A 的错误行 / toast 写进新视图、把 A 的输入区灌回新 composer。
        if (viewGeneration !== sendViewGeneration) return;
        // 本轮没被受理：撤回可用性回到发送前的读法（乐观气泡随后整条撤掉）。
        withdrawable = previousWithdrawable;
        lastUserMessageEl = previousLastUserMessageEl;
        syncWithdrawButton();
        // 走到这里 = 这一轮**没有被后端受理**（同步拒绝：忙 / 缺配置 / 线程起不来 /
        // 图片能力闸）。已受理之后的失败走 `harness:event` 的 error，不进本分支——
        // 那条路径的乐观消息是真实的一轮，不在回滚范围内。
        //
        // 所有同步拒绝都撤销本次乐观上屏并恢复发送前的输入区（spec「发送与写失败保留语义」：
        // 拒绝恢复 text / caret / cards 且草稿不变；「模型选择」：provider_missing 保留输入区
        // 内容）。差别只在相位收口与出口形态。
        if (errorCodeOf(e) === "harness_busy") {
          // 忙：后端另有一轮在跑，相位只能由快照的 in_flight 权威收口（「这一轮没起来」
          // ≠「整体空闲」）；错误行照旧保留，让用户知道这次没发出去。
          rollbackRejectedSend(optimistic, prevFirstUserText, content);
          appendError(() => t("D347", { reason: errorText(e) }));
          fetchActivitySnapshot();
          return;
        }
        if (errorCodeOf(e) === "harness_image_unsupported") {
          // 能力闸：卡片标错误态 + toast（D445），不追加错误行——既有裁决的出口。
          for (const attachment of content.cards) {
            if (attachment.card.kind === "image") imageGateErrored.add(attachment.card.card.name);
          }
          rollbackRejectedSend(optimistic, prevFirstUserText, content);
          deps.toast(errorText(e), "error");
          return;
        }
        rollbackRejectedSend(optimistic, prevFirstUserText, content);
        appendError(() => t("D347", { reason: errorText(e) }));
      });
  }

  // 发送钮的点击路由（change add-harness-steer-message-dec06）：**恒为发送动作**——空闲走普通
  // 发送、处理中走 steer，按相位选命令在 `performSend` 里（`send()` 不再按相位早退）。
  // 停止由独立的停止钮承担（控制行段落）。
  sendButton.addEventListener("click", () => {
    send();
  });
  composer.addEventListener("keydown", (event: KeyboardEvent) => {
    // 卡片上的可聚焦控件（缩略图 / `@` / `×`）自己处理按键：原生 button 的 Enter / Space 激活
    // MUST 先于 composer 的发送 / 编辑分支到达（P1-1：Enter 曾把草稿直接发出去）。composer 的
    // capture 监听只服务**文本面**——目标落在按钮内即让路，不 preventDefault（否则原生激活被吞）。
    const target = event.target as HTMLElement | null;
    if (target !== null && typeof target.closest === "function" && target.closest("button") !== null) return;
    if (event.isComposing) {
      if (event.key === "Enter") {
        imeGateState = imeGateKeydown(imeGateState, "Enter", Date.now()).gate;
      }
      return;
    }
    if (imeGateState.composing) return;
    const decision = imeGateKeydown(imeGateState, event.key, Date.now());
    imeGateState = decision.gate;
    if (decision.swallow) {
      event.preventDefault();
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      dispatchComposerCommand(event.shiftKey ? "editor.redo" : "editor.undo");
      return;
    }
    if (event.metaKey && event.key.toLowerCase() === "y") {
      event.preventDefault();
      dispatchComposerCommand("editor.redo");
      return;
    }
    if (pathMenuState !== null) {
      const delta = pathMentionNavigationDelta(event);
      if (delta !== null) {
        event.preventDefault();
        movePathMenu(delta);
        return;
      }
    }
    if (skillMenuState !== null) {
      const delta = skillMenuNavigationDelta(event);
      if (delta !== null) {
        event.preventDefault();
        moveSkillMenu(delta);
        return;
      }
    }
    if (isCtrlLineKey(event)) {
      closeSkillMenu();
      closePathMenu();
      return;
    }
    if (mod) return;
    // 接受只认**无修饰**的 Enter / Tab（C4「有效高亮即接受」）：
    // Shift+Enter 换行、Shift+Tab 焦点回退、Alt 组合保持原义（C7）。
    // `@` 路径候选同一接受口径：无修饰的 Enter / Tab 接受当前高亮（高亮即接受）。
    if (pathMenuState !== null && !event.shiftKey && !event.altKey &&
        (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      selectPathMenuItem();
      return;
    }
    if (skillMenuState !== null && skillMenuState.armed &&
        !event.shiftKey && !event.altKey &&
        (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      selectSkillMenuItem();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) insertComposerText(composerView, "\n", "input.shift-enter");
      else send();
    }
  }, true);
  composer.addEventListener("compositionstart", () => {
    cancelCompositionSettle(composerView, "skill-menu");
    closeSkillMenu();
    closePathMenu();
    (composerView as unknown as { measure(): void }).measure();
    imeGateState = imeGateCompositionStart(imeGateState);
  });
  composer.addEventListener("compositionend", () => {
    imeGateState = imeGateCompositionEnd(imeGateState, Date.now());
    composerIme.compositionEnd(viewGeneration);
    // 组合结束后按**最终文档**重算一次：组合期的同步一律关候选，提交事务到达时
    // composerIsComposing() 可能仍为真；不补这一拍，候选会停在关闭态或旧 query 上。
    scheduleCompositionSettle(composerView, "skill-menu", () => {
      if (composerIsComposing()) return;
      syncSkillMenu();
      syncPathMenu();
    });
  });
  composer.addEventListener("copy", (event: ClipboardEvent) => {
    if (event.clipboardData === null) return;
    const main = composerView.state.selection.main;
    event.preventDefault();
    event.clipboardData.setData("text/plain", composerView.state.sliceDoc(main.from, main.to));
  });
  composer.addEventListener("paste", (event: ClipboardEvent) => {
    event.preventDefault();
    const items = event.clipboardData?.items;
    if (items !== undefined) {
      const imageIndex = firstImageFileIndex(items);
      if (imageIndex >= 0) {
        const file = items[imageIndex].getAsFile();
        if (file !== null) void pasteClipboardImage(file);
        return;
      }
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (text !== "") insertComposerText(composerView, text);
  }, true);
  composer.addEventListener("drop", (event: DragEvent) => {
    event.preventDefault();
    const text = event.dataTransfer?.getData("text/plain") ?? "";
    if (text === "") return;
    const pos = composerView.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos !== null) composerView.dispatch({ selection: { anchor: pos } });
    insertComposerText(composerView, text, "input.drop");
  }, true);
  composer.addEventListener("focusin", () => {
    refreshChip();
    schedulePathMentionWarm();
    // 人手改了策略文件（`sandbox` / `grants`）后回到输入框：提示随之更新。
    refreshSandboxState();
  });
  // 人手在别处（外部编辑器）改了策略文件后切回应用窗口：同样重取。
  window.addEventListener("focus", () => refreshSandboxState());
  composer.addEventListener("focusout", () => {
    closeSkillMenu();
    closePathMenu();
    flushDraft();
  });

  // ── 新建会话（harness 段 ＋钮与 harness.new-session 命令（⌘⇧N）共用一条路径；两个入口一个语义）──
  function startNewSession(): void {
    // 发起时定格：记录只清这个 vault，DOM 复位只在视图仍是发起视图时执行（design §7 / §14.3b）。
    const actionVault = currentVault;
    const actionToken = viewGeneration;
    // 旧会话身份同样在发起时定格（见 resumeSession 的同名捕获）。
    const previousToken = sessionTokens.watermark(actionVault);
    const previousView = viewToken;
    const retained =
      actionVault !== null && previousView !== null && isLiveRec(sessionBook.of(actionVault, previousView));
    adoptWindow = true;
    harnessNewSession()
      .then(() => {
        adoptWindow = false;
        if (actionToken !== viewGeneration || (actionVault !== null && actionVault !== currentVault)) {
          // 回包到达前切到了 B：只清 A 的记录（A 从新会话起算），B 的视图 / 在途 / 未读
          // MUST NOT 被这次回包重建。无 vault 时也必须用视图世代挡住旧回包。
          if (actionVault !== null) activity.reset(actionVault);
          return;
        }
        // 清空的是**渲染面**：会话真源在 Rust，重置成功后本地视图随之清空；待决批准项随
        // 会话失效，一并撤下（它们的 id 已不属于任何会话）——口径见 resetView 的注释。
        resetView({ clearActivityFor: actionVault });
        // 在途 / 排队 / 待批的原会话转后台继续跑（design D2）：令牌不退役、账本保留；空闲的原会话
        // 退出内存，令牌随之退役、账本丢弃。视图改认空槽。
        if (!retained && previousView !== null) sessionBook.drop(previousView);
        setViewToken(null);
        adoptWindow = false;
        sessionTokens.forget(actionVault);
        // 输入区**保留**（change preserve-composer-across-sessions-nov26）：新建会话只换消息列表，
        // 文字 / 卡片 / Skill / 光标 / 撤销历史与盘上草稿都不动；在途的草稿恢复作废，免得迟到的
        // 读回把保留下来的内容换成切换前的盘上草稿。下一次发送进入新会话。
        preserveComposerAcrossSessionSwitch();
        // 显式新建成功（且回包仍属于发起视图 / vault）后把焦点交回 composer；失败、迟到回包、
        // 切 vault 与历史恢复路径都在此之前返回，MUST NOT 抢焦点。
        composerView.focus();
        // 新逻辑会话：旧会话的 token 与「已提示」标记作废；完整快照是空健康的地板。
        resetPersistenceView(retained ? null : previousToken);
        fetchPersistenceSnapshot();
        // resetView 只清渲染面、不碰 chip 读数：档位随会话对象一起被丢弃（M362 裁决点 1），
        // 不重取快照的话 chip 会停在上一段会话的档位，与后端「无会话 = 默认 High」分叉
        // （M366 finding）。重取走 refreshThinkingState 的既有通道——快照是档位的唯一真源，
        // 芯片读数据此回落默认，浮层每次现建拿到同步后的档位。
        refreshThinkingState();
      })
      .catch((e: unknown) => {
        adoptWindow = false;
        // 错误行只写回发起视图（切走后不写进 B）。
        if (actionVault !== null && actionVault !== currentVault) return;
        if (actionToken !== viewGeneration) return;
        appendError(() => t("D348", { message: errorMessage(e) }));
      });
  }
  segNew.addEventListener("click", startNewSession);

  // ── cron 点击发起运行的切屏（M612，change add-cron-runtime-daemon §7.2 / 场景 170）──────
  //
  // 点击通知发起的运行走**交互槽位**（后端与 `harness_send` 同一条运行实现），但后端不为它发
  // `sent` / `auto_turn_started` 事件：面板不主动切屏，这两件事就会同时坏掉——
  //   ① 面板停在上一段会话（或空占位），用户看不到这次运行的 prompt；
  //   ② `turnOpen` 仍是 false，先到的 `text_chunk` / `tool_call` 会被轮次闸门当「已结束轮次的
  //      迟到产出」丢掉（M374 闸门），回答永远上不了屏。
  // 因此由装配层在 `invoke("harness_cron_run")` **之前**调本函数：清渲染面、prompt 上屏、闸门
  // 与发送相位立刻置为运行中。运行终态（done）后按后端快照重载一次——专用会话（dedicated）
  // 的历史因此回到面板，面板内容最终仍以后端为单一真源。
  //
  // **忙判定先行**（M612 r1 P2-1）：交互轮次在途（活动相位非 idle）时后端 `acquire_turn`
  // 必然 busy 拒单，乐观切屏注定被回滚；而 `resetView` 会把握手轮次的流式泡清空、`turnOpen`
  // 关掉，随后 catch 里的快照回滚又只取到中段——在途轮次后续分片被 M374 闸门当迟到产出丢弃。
  // 这种点击什么都不该动渲染面：返回 null，装配层据此跳过失败回滚。
  //
  // 返回**发起视图的世代令牌**（`resetView` 之后取）：调用方把它与当时的 vault 一起交给
  // `reloadSession`，回包迟到时才收得准（`reloadSession` 内部 MUST NOT 读 `currentVault`）。
  function beginCronRun(prompt: string): number | null {
    if (currentActivity().phase !== "idle") return null;
    const cronVault = currentVault;
    // 在途快照随视图换代一并作废（`resetView` 推进 `snapshotSeq`，单一入口）：切 vault 那一次
    // 快照可能还没回来，迟到的响应会把它的消息追加进刚清空的渲染面（与乐观上屏的 prompt
    // 重复 / 串台）。
    resetView({ clearActivityFor: cronVault });
    adoptWindow = true;
    const blocks: ComposerBlock[] = [{ kind: "paragraph", text: prompt }];
    appendUserMessage(blocks, prompt, Date.now());
    firstUserText = firstUserTextOf(blocks);
    applySessionName();
    stageWaiting = true;
    // 点击发起的 cron 运行走交互槽位：按普通轮次呈现（spec「点击发起的 cron 运行按普通轮次」）。
    dispatchActivity(cronVault, { type: "turn_started" });
    cronRunAdopted = true;
    return viewGeneration;
  }

  /** 按后端当前会话重取快照并重建渲染面（M612）：cron 点击运行**发起失败**时的回滚通道——
   *  `beginCronRun` 的乐观切屏必须撤回，面板回到后端真实会话，不留下一条没发出去的 prompt。
   *  不切 vault（与 `vaultChanged` 的区别：无 vault 作用域变化，只换渲染面）。
   *
   *  **只用于回滚**：它经 `resetView` 结算（`vault_changed` 清相位与未读），而运行**正常结束**
   *  时要保留该轮产生的未读——那条路径走只内容档位（`handleEvent` 的 `done` 分支直接
   *  `fetchSnapshot("content")`，r1 P1-2）。 */
  function reloadSession(options: { targetVault: string; viewToken: number }): void {
    cronRunAdopted = false;
    reloadTargetSession(options);
  }

  /**
   * cron 结果通知点击的会话重取（change extend-harness-activity-across-vaults-nov23 §8）：
   * 取代 `vaultChanged("", null)` + `vaultChanged(root)` 空哨兵（那会破坏显示门、触发两次完整
   * 重建，并让 `currentVault` 短暂为 `""`）。语义 = 清**目标 vault** 的活动记录（用户主动看
   * 该会话 = 已读）+ 只在目标仍当前、世代未变时复位视图并重取快照。
   *
   * 参数 MUST 由调用方在**发起恢复之前**捕获；函数内部 MUST NOT 读 `currentVault` 决定清谁，
   * 也不复用「当前会话」语义（切走后 B 的视图 / 快照一概不碰）。
   */
  function reloadSessionView(options: { targetVault: string; viewToken: number }): void {
    reloadTargetSession(options);
  }

  /** 上述两条通道的共用实现（差别只在命名 / 用途：`reloadSession` 是失败回滚，
   *  `reloadSessionView` 是「用户要求看这个会话」的重取）。两者都只清目标记录。 */
  function reloadTargetSession(options: { targetVault: string; viewToken: number }): void {
    const stillCurrent =
      options.targetVault === currentVault && options.viewToken === viewGeneration;
    // 记录：总是只复位目标 vault（即使已经切走——那是动作发起时的会话，换会话即换视图）。
    activity.reset(options.targetVault);
    // 切走后整段跳过：MUST NOT 复位 / 渲染 / 重取 B 的视图与快照（B 的界面归 B 的会话）。
    // 连 `renderActivity` 都不调——它读的是当前 vault 的记录，在这里调用只会在 B 上写一次
    // 同值的 DOM（独立评审 P1-1b：目标非当前时不得有任何 B 的 DOM 写入）。
    if (!stillCurrent) return;
    resetView({ clearActivityFor: null });
    // 输入区**保留**（change preserve-composer-across-sessions-nov26）：重载只重建 transcript
    // （cron 发起失败回滚 / 打开会话通知），composer 的文字 / 卡片 / Skill / 光标 / 撤销历史与
    // 盘上草稿都不动；在途的草稿恢复作废，迟到的读回不得覆盖它。
    preserveComposerAcrossSessionSwitch();
    fetchSnapshot();
  }

  /** 会话浮层可见态的唯一写入口（O5 / aria-expanded 同步，M442）：`sessPop.hidden` 与
   *  `aria-expanded` 是同一次跃迁的两面，由 `sessPopDom` 从同一个布尔派生（合同
   *  docs/specs/overlay-visibility.md 的 O5）。分开写正是 M442 缺陷的形态——`aria-expanded`
   *  按展开意图翻 true，而浮层因空清单从未真正揭示，属性与真实可见态脱节。 */
  function applySessPop(visible: boolean): void {
    const dom = sessPopDom(visible);
    sessPop.hidden = dom.hidden;
    // 层栈登记与真实可见态同源（change fix-escape-overlay-close-oct24）：**按揭示后的状态**登记，
    // 不按「想展开」的意图——空清单不揭示，那时登记会让栈顶指向一个不可见的层。
    if (dom.hidden) unregisterEscapeLayer("harness-sess-pop");
    else registerEscapeLayer("harness-sess-pop", closeSessPop, "popup", "harness");
    sessionButton.setAttribute("aria-expanded", dom.ariaExpanded);
  }

  /** 会话浮层关闭的唯一实现（就地键处理器与窗口级兜底共用，E5）：收起 + 焦点回会话名钮。 */
  function closeSessPop(): void {
    setSessPop(false);
    if (sessionButton.isConnected) sessionButton.focus();
  }

  /** 每轮展开分配一个序号；取数回调只认自己那一次。迟到的旧取数（取数期间浮层被收起 /
   *  用户又点了一次）作废——不揭示、也不反馈，避免「点了又点弹出两条提示」这类错位。 */
  let sessPopSeq = 0;

  /** 会话浮层开合（M351 a11y + M442 合同，design §5）。展开**先取数、确认清单非空才揭示**
   *  （O5）——MUST NOT 先开出空浮层再因空清单收起：「可见但无内容」的中间态正是 M442 现场
   *  （200px 空盒先画出、IPC 往返后收起 = 用户看到的「闪现即消失」）。空清单 / 取数失败一律
   *  不揭示，并给用户可感知反馈（D362 / 错误 toast），不得静默。 */
  function setSessPop(open: boolean): void {
    sessPopSeq += 1; // 任何跃迁都作废在途揭示
    if (!open) {
      applySessPop(false);
      return;
    }
    buildSessList(sessPopSeq);
  }

  /** 会话浮层定位（M397；M702 起宽度与横向落点走统一入口）：浮层是 `position: fixed`
   *  （见 harness-panel.css 的同名规则），坐标按**会话名钮的视口矩形**现算，并夹在视口内
   *  ——不变量是「浮层包围盒完整落在视口内、且不被任何祖先容器的 overflow 裁切」
   *  （docs/specs/overlay-visibility.md）。**揭示之后、清单已填充时算一次**（调用点在
   *  buildSessList 的 .then 里、applySessPop(true) 之后）：M442 起浮层只在清单非空时揭示，
   *  揭示与定位因此同处「清单已就位」这一个时刻——显示与定位在同一次同步任务内完成、中间
   *  不落空内容帧，纵向夹取也按最终高度一次算准。宽度取 L 档（内容驱动 + 26em + 200px 下限），
   *  旧定值 200px 在 2.13 档把名字裁掉 81%（M698 §3.3）；pane / 视口尺寸变化后的重夹见
   *  reclampOpenOverlays。纵向 4px 沿用原 CSS `top: 30px` 减去钮高 26 的实测间距。 */
  function placeSessPop(): void {
    const gap = 4;
    const margin = 8;
    // 宽度 + 横向落点（M702，L 档）：内容驱动 + 26em 上限，由 placePop 收窄并夹进视口。
    // 宿主是**视口**——浮层是 position: fixed，包含块不落在任何裁切祖先里（O3），
    // 与 pane 无关。横向仍与钮左缘对齐、右端不越出视口：placePop 的位移最小规则给出同形结果。
    placePop(sessPop, { tier: "list", host: "viewport", preferred: "left" });
    const rect = sessionButton.getBoundingClientRect();
    const h = sessPop.offsetHeight;
    // 纵向：钮下沿之下，下端不越出视口（长历史清单由 .lumir-hp-sesspop-list 的 max-height 兜住）。
    const top = Math.min(rect.bottom + gap, Math.max(margin, window.innerHeight - h - margin));
    sessPop.style.top = `${top}px`;
  }

  /**
   * 用后端驻留清单填满会话账本（重载 / 切 vault / 挂载后调用）：账本里没有的驻留会话先登记成
   * 「已知后台会话」，其事件才不会被误当成新会话收养进视图；顺带把重载前就在途 / 待批的后台
   * 会话读数找回来（入口条 / 列表状态不依赖重载前的事件历史）。只读、不写盘。
   */
  function seedSessionBook(): void {
    const vault = currentVault;
    if (vault === null) return;
    void harnessListSessions()
      .then((list) => {
        if (vault !== currentVault) return;
        for (const entry of sessionEntriesOf(list)) {
          if (entry.sessionToken === null) continue;
          if (sessionBook.vaultOf(entry.sessionToken) !== null) continue;
          sessionBook.dispatch(vault, entry.sessionToken, {
            type: "snapshot",
            inFlight: entry.busy,
            waiting: entry.waiting,
          });
        }
      })
      .catch((e: unknown) => {
        // 对账失败不打断面板，但不静默吞：账本缺驻留会话时，后台会话的事件会被当作未知令牌（窗口外
        // 不收养），读数要等它们自己的事件 / 切到它们时才补齐——留一条诊断便于排查。
        console.warn(`lumir: 驻留会话清单对账失败：${errorMessage(e)}`); // i18n-exempt: log
      });
  }

  /** 行的状态读数（驻留会话才有）：形状 + 文字双通道、当前行标记。纯历史文件行（无令牌）不加节点。 */
  function applyRowStatus(
    row: HTMLElement,
    item: HTMLElement,
    icon: HTMLElement,
    word: HTMLElement,
    token: number | null,
  ): void {
    const rec =
      token !== null && currentVault !== null ? sessionBook.of(currentVault, token) : undefined;
    const status: RowStatus = rowStatusOf(rec);
    const current = token !== null && token === viewToken;
    for (const cls of ["is-running", "is-waiting", "is-unread", "is-failed", "is-queued", "is-done", "is-current"]) {
      row.classList.remove(cls);
    }
    if (status !== "idle") row.classList.add(`is-${status}`);
    if (current) row.classList.add("is-current");
    if (current) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
    icon.replaceChildren();
    const text = rowStatusWord(status, rec?.waiting ?? 0);
    if (status === "idle" || text === null) {
      icon.hidden = true;
      word.hidden = true;
      word.textContent = "";
      return;
    }
    icon.hidden = false;
    icon.append(createStatusIcon(status));
    word.hidden = false;
    word.textContent = text;
  }

  /** 会话行是否受保护（拒删）：当前会话 + 运行中 / 待批 / 排队。 */
  function rowIsProtected(token: number | null): boolean {
    if (token === null) return false;
    if (token === viewToken) return true;
    return currentVault !== null && isLiveRec(sessionBook.of(currentVault, token));
  }

  /** 账本变化时就地更新已打开浮层里的行（不重排、不重开）。 */
  function refreshOpenSessRows(): void {
    if (sessList.hidden) return;
    for (const row of Array.from(sessList.querySelectorAll<HTMLElement>(".lumir-hp-sesspop-row[data-token]"))) {
      const token = Number(row.dataset.token);
      const item = row.querySelector<HTMLElement>(".lumir-hp-sesspop-item");
      const icon = row.querySelector<HTMLElement>(".lumir-hp-sesspop-ic");
      const word = row.querySelector<HTMLElement>(".lumir-hp-sesspop-st");
      if (item === null || icon === null || word === null || !Number.isFinite(token)) continue;
      applyRowStatus(row, item, icon, word, token);
    }
    renderGateFooter();
  }

  /** 列表脚注：只在有排队会话时出现（D1337）；读数来自打开时现拉与排队事件。 */
  function renderGateFooter(): void {
    if (gateStats === null || gateStats.queued === 0) {
      sessFoot.hidden = true;
      sessFoot.textContent = "";
      return;
    }
    sessFoot.textContent = t("D1337", {
      running: String(gateStats.running),
      limit: String(gateStats.limit),
      queued: String(gateStats.queued),
    });
    sessFoot.hidden = false;
  }

  /** 历史会话清单现建（每次打开现拉——会话文件随对话增长，不囤旧清单）：每行 =
   *  恢复钮（会话名 + 时间读数，点击即恢复续聊）+ 删除钮（×，M406 会话删除——行内
   *  两步确认，确认后调 harness_delete_session）。行是临时 DOM（浮层关即弃），不注册
   *  onRelabel——与合并选择器浮层同口径。空清单 / 取数失败 = 浮层整层不开且给可感知反馈
   *  （M442 起走 sessPopDecision；「新建会话」动作项已随 M406 退场，浮层没有空壳形态）。
   *  恢复钮与删除钮是并列兄弟（div 壳），MUST NOT 钮套钮——WKWebView 把嵌套 button
   *  当叶子，AX 树不暴露内层（M351 finding，同 sessionWrap 的纪律）。
   *
   *  `seq` 是本轮展开的序号：回调开头核对 `seq === sessPopSeq`，不符即作废（取数期间浮层被
   *  收起 / 用户又点了一次——见 sessPopSeq 注释）。 */
  function buildSessList(seq: number): void {
    sessList.replaceChildren();
    sessList.hidden = true;
    const usage = subrunUsageSummary(subrunUsage);
    sessFoot.hidden = true;
    const gatePromise = harnessTurnGate().catch(() => null);
    harnessListSessions()
      .then((list) => {
        if (seq !== sessPopSeq) return; // 期间已收起 / 又点了一次：这次取数作废
        const entries = sessionEntriesOf(list);
        const decision = sessPopDecision(
          entries.length === 0
            ? { kind: "empty", hasUsage: usage.rows.length > 0 }
            : { kind: "entries", count: entries.length, hasUsage: usage.rows.length > 0 },
        );
        if (!decision.visible) {
          // 空清单且无用量：不揭示 + 可感知反馈（D362），不得静默（O5）。
          if (decision.notify) deps.toast(t("D362"));
          return;
        }
        // 会话聚合（按需入口，M822）：单桶只给总量（不出现模型名分组），≥2 桶才按模型分行。
        if (usage.rows.length > 0) {
          const section = document.createElement("div");
          section.className = "lumir-hp-sesspop-usage";
          const title = document.createElement("div");
          title.className = "lumir-hp-sesspop-usage-title";
          title.textContent = t("D880");
          section.append(title);
          for (const row of usage.rows) {
            const line = document.createElement("div");
            line.className = "lumir-hp-sesspop-usage-row";
            if (usage.grouped) {
              const model = document.createElement("span");
              model.className = "lumir-hp-sesspop-usage-model";
              model.textContent = row.model;
              line.append(model);
            }
            const value = document.createElement("span");
            value.className = "lumir-hp-sesspop-usage-value";
            value.textContent = row.text;
            line.append(value);
            section.append(line);
          }
          sessList.append(section);
        }
        for (const entry of entries) {
          const row = document.createElement("div");
          row.className = "lumir-hp-sesspop-row";
          const item = document.createElement("button");
          item.type = "button";
          item.className = "lumir-hp-sesspop-item lumir-hp-sesspop-history";
          item.tabIndex = -1;
          item.setAttribute("role", "menuitem");
          if (entry.sessionToken !== null) row.dataset.token = String(entry.sessionToken);
          const name = document.createElement("span");
          name.className = "lumir-hp-sesspop-name";
          // 会话名优先级（change add-session-auto-naming，design D11）：有效标题 → 首条用户
          // 消息截断 → D330。与标题栏共用 sessionNameShown（同一口径、同一截断规则）；tooltip
          // 保留未截断的原始名（标题本身 ≤20 码点，回落名给全文）。
          const rawName = sessionNameSource(entry.title, entry.firstUserText);
          const text = sessionNameShown(entry.title, entry.firstUserText);
          name.textContent = text;
          name.dataset.name = text;
          name.title = rawName ?? text;
          if (entry.sessionToken !== null) sessionNames.set(entry.sessionToken, text);
          // 状态图标 + 状态词（change harness-multisession-dec16）：驻留会话才有；纯历史文件行不加
          // 任何节点，既有行的 DOM 与像素不变。
          const statusIc = document.createElement("span");
          statusIc.className = "lumir-hp-sesspop-ic";
          statusIc.setAttribute("aria-hidden", "true");
          const statusWord = document.createElement("span");
          statusWord.className = "lumir-hp-sesspop-st";
          item.append(statusIc, name, statusWord);
          // 行时间格：最后活动时间（change rank-harness-sessions-by-last-activity-nov23）。
          // 旧载荷 / 桩缺 `last_activity_ts` 时退回文件创建时刻（不改变旧行为）；两者皆空
          // 则不渲染时间格（不伪造读数）。
          const whenTs = entry.lastActivityTs ?? entry.ts;
          if (whenTs !== null) {
            const when = document.createElement("span");
            when.className = "lumir-hp-sesspop-when";
            when.textContent = sessionWhen(whenTs, Date.now());
            item.append(when);
          }
          applyRowStatus(row, item, statusIc, statusWord, entry.sessionToken);
          item.addEventListener("click", (event) => {
            event.stopPropagation();
            setSessPop(false);
            resumeSession(entry);
          });
          const del = document.createElement("button");
          del.type = "button";
          del.className = "lumir-hp-sesspop-del";
          del.setAttribute("aria-label", t("D417"));
          del.title = t("D417");
          del.textContent = "×"; // i18n-exempt: glyph（乘号图形，非文案）
          del.addEventListener("click", (event) => {
            event.stopPropagation();
            // 运行中 / 待批 / 排队 / 当前会话拒删：直接提示，不进确认态（design「会话列表」条；
            // 后端对在途与当前文件同样拒绝，这里只是省一次必败的两步确认）。
            if (rowIsProtected(entry.sessionToken)) {
              deps.toast(t("D420"));
              return;
            }
            // 行内两步确认（M406）：第一次点 × 把行换成确认态，确认才删；取消还原行。
            const promptEl = document.createElement("span");
            promptEl.className = "lumir-hp-sesspop-confirm-text";
            promptEl.textContent = t("D418");
            const confirmBtn = document.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.className = "lumir-hp-sesspop-confirm-yes";
            confirmBtn.textContent = t("D419");
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "lumir-hp-sesspop-confirm-no";
            cancelBtn.textContent = t("D136");
            const restoreRow = (): void => row.replaceChildren(item, del);
            cancelBtn.addEventListener("click", (e2) => {
              e2.stopPropagation();
              restoreRow();
            });
            confirmBtn.addEventListener("click", (e2) => {
              e2.stopPropagation();
              harnessDeleteSession(entry.sessionId)
                .then(() => {
                  row.remove();
                  // 删空 = 浮层里没有别的可点了，整层收起。
                  if (sessList.childElementCount === 0) setSessPop(false);
                })
                .catch((e: unknown) => {
                  // 失败（活跃会话拒删 / IO 失败）上报错误行并收浮层——错误行在
                  // transcript，浮层留着会挡住它。
                  setSessPop(false);
                  appendError(() => t("D348", { message: errorText(e) }));
                });
            });
            row.replaceChildren(promptEl, confirmBtn, cancelBtn);
          });
          row.append(item, del);
          sessList.append(row);
        }
        sessList.hidden = false;
        // 此刻才揭示（O5）：清单已确认非空。揭示与定位同处「清单已就位」这一个同步任务内、
        // 中间不落空内容帧——placeSessPop 按最终高度一次夹准（M397 r1 P2-1 的「先按空盒夹、
        // 填清单后再重夹」两段随之消失）。
        applySessPop(true);
        placeSessPop();
        focusMenuCursor(sessPop, SESS_ITEMS);
        void gatePromise.then((stats) => {
          if (seq !== sessPopSeq || stats === null) return;
          gateStats = stats;
          renderGateFooter();
          placeSessPop();
        });
      })
      .catch((e: unknown) => {
        if (seq !== sessPopSeq) return; // 期间已收起 / 又点了一次：这次取数作废
        // 取数失败（后端不可用 / 命令未注册 / 读取报错）：不揭示 + 可感知反馈，不得静默（O5）。
        if (sessPopDecision({ kind: "failed" }).notify) deps.toast(errorText(e), "error");
      });
  }

  /** 写冲突块：挂在刚收尾的工具块之后。标题 + `document_conflict` 码 + 副句 + 读时 / 当前 hash。 */
  function appendConflictBlock(readHash: string, currentHash: string): void {
    const block = ensureToolsBlock();
    const el = document.createElement("div");
    el.className = "lumir-hp-conflict";
    el.setAttribute("role", "group");
    const head = document.createElement("div");
    head.className = "lumir-hp-conflict-head";
    head.textContent = t("D1339");
    const code = document.createElement("span");
    code.className = "lumir-hp-conflict-code";
    code.textContent = "document_conflict";
    head.append(code);
    const sub = document.createElement("div");
    sub.className = "lumir-hp-conflict-sub";
    sub.textContent = t("D1340");
    const kv = document.createElement("dl");
    kv.className = "lumir-hp-conflict-kv";
    for (const [label, value] of [
      [t("D1341"), readHash],
      [t("D1342"), currentHash],
    ] as const) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      kv.append(dt, dd);
    }
    el.append(head, sub, kv);
    block.el.insertAdjacentElement("afterend", el);
    syncEmptyHint();
    follow.contentGrew();
  }

  /** 请求落地到第一张待批卡（入口条 / 待批通知跳转）：进入快照落地后消费一次。 */
  let landOnApprovalNext = false;

  /** 第一张待批卡滚入视口并加 2px 强调描边（`.is-landed`，短暂停留后撤掉）。 */
  function landOnApproval(): void {
    const card = transcript.querySelector<HTMLElement>(".lumir-hp-approval");
    if (card === null) return;
    card.scrollIntoView({ block: "center" });
    card.classList.add("is-landed");
    window.setTimeout(() => card.classList.remove("is-landed"), 2400);
  }

  /**
   * 切到一个驻留会话（design D3 / D8）：列表行 / 入口条 / 系统通知三个入口共用这**一个**函数。
   * 后端把它换入当前会话（原当前在途则转后台，空闲则退出内存），前端换视图并取进入快照；
   * `land` = 快照落地后把第一张待批卡滚入视口。切走在途会话不退役令牌、不丢账本。
   */
  function switchToLive(token: number, land: boolean): void {
    const actionVault = currentVault;
    if (actionVault === null) return;
    if (token === viewToken) {
      setSessPop(false);
      if (land) landOnApproval();
      return;
    }
    const actionToken = viewGeneration;
    const previousView = viewToken;
    const previousWatermark = sessionTokens.watermark(actionVault);
    const retained =
      previousView !== null && isLiveRec(sessionBook.of(actionVault, previousView));
    harnessResumeSession(`live-${token}`)
      .then(() => {
        if (actionVault !== currentVault || actionToken !== viewGeneration) return;
        if (!retained) {
          if (previousWatermark !== null && previousWatermark !== token) {
            sessionTokens.retire(actionVault, previousWatermark);
          }
          if (previousView !== null) sessionBook.drop(previousView);
        }
        sessionTokens.forget(actionVault);
        setViewToken(token);
        adoptWindow = false;
        resetView({ clearActivityFor: actionVault });
        preserveComposerAcrossSessionSwitch();
        hidePersistenceLine();
        landOnApprovalNext = land;
        awaitingLiveTranscript = true;
        fetchSnapshot("enter");
        refreshThinkingState();
        refreshTaskState();
      })
      .catch((e: unknown) => {
        if (actionVault !== currentVault || actionToken !== viewGeneration) return;
        appendError(() => t("D348", { message: errorText(e) }));
      });
  }

  /** 恢复选中历史会话（选择器点击路径，M392/M398）：后端只读源文件并重建内存视图；
   *  首次真实 llm_request 才原子发布新留存文件
   *  （harness_resume_session；busy / 跨 vault / 留存损坏由后端拒绝，D409–D411 经
   *  errorText 按 code 渲染上错误行）。
   *
   *  **面板 transcript 从灌回的 wire 记录重建**（M398，design §6.2）：后端把 input 项映射成
   *  面板消息随返回带出（`info.messages`），这里经 [`renderSnapshotMessages`] 重放——与快照
   *  恢复**同一套项映射与渲染件**（user 气泡 / assistant 正文 / tool 行 / 思考块），resetView
   *  之后不再是空面板。会话名按同口径落在选中项的首条用户消息上；档位经 refreshThinkingState
   *  重取（恢复真实带回源会话档位）。
   *  **用量读数经 refreshUsageState 重取**（M526）：后端恢复时把源会话的读数种子灌进了新会话
   *  （留存重算：最近一次真实读数 + 会话累计），经 harness_state 快照应用——控制行/气泡恢复后
   *  即有真值；从未发过请求的会话快照 has_usage=false，读数区保持隐藏（不假读数）。 */
  function resumeSession(entry: SessionEntry): void {
    // 驻留会话（当前 / 后台 / 文件未发布的在途会话）：按令牌换入，不走文件恢复（不 fork、不新增文件）。
    if (entry.sessionToken !== null) {
      switchToLive(entry.sessionToken, false);
      return;
    }
    const actionVault = currentVault;
    const actionToken = viewGeneration;
    const previousView = viewToken;
    const retained =
      actionVault !== null && previousView !== null && isLiveRec(sessionBook.of(actionVault, previousView));
    // 旧会话身份在**发起时**定格：恢复期间新会话的写失败事件可能先于回执到达并把水位推进
    // 到新 token（V6 的现场）。回执 / 迟到旧回包只退役发起时那一个，MUST NOT 退役新 token。
    const previousToken = sessionTokens.watermark(actionVault);
    adoptWindow = true;
    harnessResumeSession(entry.sessionId)
      .then((info) => {
        if (info.switched === false) adoptWindow = false;
        if (actionVault !== null && (actionVault !== currentVault || actionToken !== viewGeneration)) {
          if (info.switched !== false) {
            if (!retained) sessionTokens.retire(actionVault, previousToken);
            activity.reset(actionVault);
          }
          return;
        }
        if (info.switched === false) {
          setSessPop(false);
          return;
        }
        if (!retained) {
          sessionTokens.retire(actionVault, previousToken);
          if (previousView !== null) sessionBook.drop(previousView);
        }
        sessionTokens.forget(actionVault);
        setViewToken(persistenceSessionTokenOf(info.session_token));
        adoptWindow = false;
        sessionTokens.adopt(actionVault, persistenceSessionTokenOf(info.session_token));
        persistenceSnapshotSeq += 1;
        resetView({ clearActivityFor: actionVault });
        // 输入区保留（change preserve-composer-across-sessions-nov26）：恢复只换消息列表与会话名，
        // 并作废切换前的在途草稿恢复，避免迟到的读回改写保留的输入区。
        preserveComposerAcrossSessionSwitch();
        historyStickyShown.delete(currentVault ?? "");
        hidePersistenceLine();
        fetchPersistenceSnapshot();
        // 恢复历史会话 = 从留存文件重建一个新会话（`SessionResumeInfo` 无 in_flight，忙时后端拒绝切换）：
        // 不会是运行中的会话，不传 keepTailOpen，尾段照常收口。
        renderSnapshotMessages(Array.isArray(info.messages) ? info.messages : []);
        // 可撤回性随恢复回执落地（change withdraw-restored-user-message-nov27）：恢复流程不重取
        // `harness_state`，不回填这一项的话钮要等下一次内容快照才出现。只做可见性，判定仍在
        // 后端（来源闸 / 目标项 / 派生会话都在动作时点复跑）。
        withdrawable = info.withdrawable === true;
        syncWithdrawButton();
        firstUserText = entry.firstUserText;
        sessionTitle = entry.title;
        applySessionName();
        follow.jumpToBottom();
        refreshThinkingState();
        refreshUsageState();
        refreshTaskState();
        fetchActivitySnapshot();
      })
      .catch((e: unknown) => {
        adoptWindow = false;
        if (actionVault !== null && actionVault !== currentVault) return;
        if (actionToken !== viewGeneration) return;
        appendError(() => t("D348", { message: errorText(e) }));
      });
  }
  // 会话名下拉：展开/收起浮层（浮层 = 历史会话选择器，M392；「新建会话」动作项随 M406
  // 退场，新建归首行加号钮）；浮层外交互（点击其他处）收起。按钮在标题栏（drag 区）
  // 里——clickable 元素由 tauri drag.js 自动阻断拖拽，不需要 mousedown preventDefault
  //（REVIEW.md 「标题栏 preventDefault」条）。
  sessionButton.addEventListener("click", (event) => {
    event.stopPropagation();
    setSessPop(sessPop.hidden);
  });
  // 段上的 Escape：段在标题栏里、不在 panel 子树内，所以它单独挂一条监听。自 change
  // fix-escape-overlay-close-oct24 起它不再自判「是不是关闭意图」，而是调**窗口级兜底同一个**
  // `escapeRouter.handle`——准入（无修饰才关、组合期让路）、「谁是最上层」（层栈）与关闭实现
  // （各层自己的 close）都只有一份（design §3.1/§3.2、E5）。tower r1 P1 的现场正是这里：
  // 只看 `event.key === "Escape"` 会把 ⇧/⌘/⌃/⌥+Escape 与组合期当成关闭意图。
  seg.addEventListener("keydown", (event: KeyboardEvent) => {
    escapeRouter.handle(event);
  });
  // 浮层外交互（点击其他处）收起：会话浮层、合并选择器浮层、权限浮层、ctx hover 泡共用一条出口。
  document.addEventListener("click", (event) => {
    if (event.target instanceof Node && sessPop.contains(event.target)) return;
    if (event.target instanceof Node && sessionButton.contains(event.target)) return;
    setSessPop(false);
    if (event.target instanceof Node && selPop.contains(event.target)) return;
    if (event.target instanceof Node && modelChip.contains(event.target)) return;
    setSelPop(false);
    if (event.target instanceof Node && permPop.contains(event.target)) return;
    if (event.target instanceof Node && permChip.contains(event.target)) return;
    // 确认框（挂在 body 上的模态）内的点击不算浮层外交互：确认 / 取消之后浮层仍保持打开。
    if (permConfirm !== null && event.target instanceof Node && permConfirm.element().parentElement?.contains(event.target) === true) return;
    setPermPop(false);
    if (event.target instanceof Node && ctxWrap.contains(event.target)) return;
    setCtxPopVisible(false);
  });

  // 面板内 Escape（就地消费，不进键位表：Escape token 已被 editor.widget-escape
  // 占用，面板在 contentDOM 之外，那条绑定不命中——与 M139 搜索 panel 同先例同判词）。
  //
  // change fix-escape-overlay-close-oct24：这段**不再自己排一遍「先浮层后面板」的检查顺序**
  // （那正是本 change 要收掉的第二份实现——面板与会话浮层同时打开时那个顺序会越过去），改为调
  // 与窗口级兜底**同一个** `escapeRouter.handle`：层栈是「谁最上层」的唯一判据，各层的关闭实现
  // 复用组件自己的 close（E1/E5、design §3.2）。无浮层时栈顶就是面板本体，`handle` 因此照旧
  // 经 deps.togglePane 收面板（装配层动作：账本收 pane + 焦点归还）。
  panel.addEventListener("keydown", (event: KeyboardEvent) => {
    escapeRouter.handle(event);
  });

  // ── 唤起 / 收起（装配层执行；面板只维护挂载态与派生表现）───────────────────
  function attachTo(mount: HTMLElement | null): void {
    if (mount === mountEl) return;
    // 面板换挂载点（收起 / 重开）：预览的锚点不再成立，先撤标记与 ESC 层。
    clearWithdrawPreview();
    mountEl = mount;
    // 显示门（design §4.1）：面板 DOM 挂进 harness pane = 当前 vault 的 transcript 在屏幕上。
    panePresent = mount !== null;
    if (mount !== null) {
      // 段挂接不变量（M435）：收起路径（装配层 disposePaneHandle）会把段从标题栏摘除
      // （assembly.stripEl.remove()），而构造期的 insertBefore 是一次性的——重开 pane
      // （切 vault 后 ⌘⇧A；单 vault 收起重开同一条路径）时段引用还在 titlebar 之外，
      // 只翻 hidden 不会上屏。挂载时按「长驻元素的容器在场」重断言挂回（M351 同族：
      // 长驻元素被新容器 / 摘出口丢掉后必须重新插入）。已挂接时早退，零成本。
      if (seg.parentElement !== shell.titlebar) {
        shell.titlebar.insertBefore(seg, toggleButton);
      }
      mount.append(panel);
      panel.hidden = false;
      // 面板本体也是层栈里的一层（design §3.5 第一行）：它的关闭实现就是装配层那条
      // `deps.togglePane`（账本收 pane + 焦点归还），就地处理器与兜底都调这一条。
      // pane 层（面板本体）：只响应 Esc，MUST NOT 响应 ⌃G（composer 里按 ⌃G 不应收起整个面板；统一导航合同）。
      registerEscapeLayer("harness-panel", closeHarnessPanel, "pane", "harness");
      refreshChip();
      // 打开面板 = 已读清算（spec「重新打开面板 SHALL 清除未读」——已读的入口之一）。
      // 相位不动：收起 ≠ 复位，正是「收起期间活动仍在」的另一半。
      dispatchActivity(currentVault, { type: "displayed" });
      // M644：重新打开面板 = 白名单动作（D5）——强制回底并恢复跟随。同时覆盖「隐藏期间
      // 布局读数不可信」的现场（元素摘下时 clientHeight 为 0）；挂载后的真实尺寸由
      // ResizeObserver 再补一次贴底。
      follow.jumpToBottom();
      // when 的 30s 低频刷新：只在挂载期间走表（摘下即清，重挂重建）。
      if (whenTimer !== null) window.clearInterval(whenTimer);
      whenTimer = window.setInterval(refreshWhoLines, 30_000);
      // 会话身份看守（M370）：同一份生命周期——挂载起表、摘下即清。
      watchedSession = editor.activeSession();
      if (chipWatchTimer !== null) window.clearInterval(chipWatchTimer);
      chipWatchTimer = window.setInterval(watchActiveSession, 400);
    } else {
      composerIme.reset(viewGeneration);
      // 摘出 DOM（元素长驻内存：订阅 / CM history / 流式态不丢），浮层与刷新表随之收起。
      // 摘之前先把待写的草稿落盘（面板关闭是一个离散 flush 时点，design §4：面板收起后输入区
      // 不在屏幕上，用户不会再「顺手」给它一次防抖机会）——草稿没写走就再也没有第二次机会。
      flushDraft();
      panel.remove();
      // pane 收起 = 内容换代（同上条）：遮罩不能停在已收起的 pane 之上。放在 panel.remove()
      // 之后——焦点归还对已脱离文档的节点一律不调 focus（不把焦点丢给 <body>），最终落点由
      // 装配层的 pane 收起流程决定。同样只关本面板打开的那一份。
      closeOwnedImageOnTurnover();
      // 注销先于各浮层的 setXxx(false)：栈序无关紧要（remove 幂等），但面板本体必须离开
      // 栈顶之后，下一次 Escape 才不会去调一个已收起的 pane。
      unregisterEscapeLayer("harness-panel");
      setSessPop(false);
      setSelPop(false);
      permConfirm?.close();
      setPermPop(false);
      setEffHintVisible(false);
      setCtxPopVisible(false);
      if (whenTimer !== null) {
        window.clearInterval(whenTimer);
        whenTimer = null;
      }
      if (chipWatchTimer !== null) {
        window.clearInterval(chipWatchTimer);
        chipWatchTimer = null;
      }
    }
    // 段随 pane 在场出现（装配层已把它插进标题栏，这里只管 hidden）。
    seg.hidden = mount === null;
    toggleButton.setAttribute("aria-pressed", String(mount !== null));
  }

  toggleButton.addEventListener("click", () => deps.togglePane());

  // 消息摘录手势（change harness-message-excerpt）：transcript 消息体选区 → 浮动钮 → 卡片入
  // composer。面板单例、进程内长驻，句柄的 dispose 不接生命周期（构造期注册即终态）。
  createMessageQuoteGesture({
    transcript,
    insert: insertMessageQuoteCard,
  });

  applyLabels();
  onRelabel(applyLabels);
  syncEmptyHint();
  resetComposer();

  return {
    toggle: () => deps.togglePane(),
    toggleSessions: () => {
      if (mountEl === null) return; // 未挂载：会话段不在 DOM 里，装配层负责先打开 pane
      if (sessPop.hidden) setSessPop(true);
      else closeSessPop();
    },
    // ⌘⇧N 与 ＋ 钮是同一个函数（change add-harness-new-session-key-jan01），MUST NOT 另写一份新建逻辑。
    startNewSession: () => startNewSession(),
    isOpen: () => mountEl !== null,
    attachTo,
    focusComposer() {
      composerView.focus();
    },
    titlebarSegment: () => seg,
    // 设置面板关闭后的一次重取（design §8）：chip / 权限 chip 重新读 config_get，不引入
    // 全局配置状态层。面板保存后 provider / configured 可能已变，这条是唯一刷新入口。
    refreshConfigSelection: () => void loadConfigSelection(),
    vaultChanged,
    beginCronRun,
    reloadSession,
    reloadSessionView,
    paneSettled,
    setPathLinkIndex,
    setChromeRetreat(on) {
      toggleButton.hidden = on;
    },
    insertQuoteCard(card: QuoteCard): void {
      const valid = createQuoteCard(card); // lines 非空校验（取不到行范围不得生成卡片）
      if (mountEl === null) deps.togglePane(); // 装配层开 pane 后焦点已落 composer
      // 一次新的引用收口上一次引用的失败状态行（spec：读数存活到「下一次引用」——文本摘录
      // 也是一次引用；r1 P2-1）。
      applyQuoteFailureNotice(null);
      appendAttachments([{ kind: "quote", card: valid }]);
      focusComposerAfterInsert();
    },
    insertQuoteWithImages(
      card: QuoteCard | null,
      outcomes: readonly QuoteImageOutcome[],
      viewToken: number,
    ): void {
      // 旧代回包整条作废（发起方在等待前取的令牌，见 `viewToken`）：事务里的读 / 写是多次
      // IPC 往返，落地时视图可能已换代——插卡、失败留痕、开面板都属于旧视图，不得污染新
      // composer。已落进原 vault 的附件保留（不删除、不补偿写）。
      if (!isViewCurrent(viewToken)) return;
      const valid = card === null ? null : createQuoteCard(card);
      const images: QuotedImage[] = [];
      let failed = 0;
      for (const outcome of outcomes) {
        if (outcome.ok) images.push(outcome.image);
        else failed += 1;
      }
      if (valid === null && images.length === 0) {
        // 什么都没有插进去（图片悬停引用钮 / 只选图片且全部失败）：不是「什么都没发生」——
        // 失败留痕落在输入区（D586），持久可见到下一次引用 / 发送 / 切会话。面板未开时先开
        //（与插入路径同一条先开再写：状态行挂在面板上，面板不在场就没人看得见）。
        if (failed > 0) {
          if (mountEl === null) deps.togglePane();
          applyQuoteFailureNotice(quoteFailureText(failed));
        }
        return;
      }
      if (mountEl === null) deps.togglePane(); // 装配层开 pane 后焦点已落 composer
      for (const image of images) imageSourceOf.set(image.card.name, image.source);
      // 失败留痕的落点（M662）：有文本卡片时挂卡片（出处行的 D586 读数，随卡片在 composer 里
      // 一起活）；没有卡片时挂输入区状态行。两者只出现一处，不重复播报同一次失败。
      if (valid !== null && failed > 0) quoteImageFailures.set(valid, failed);
      applyQuoteFailureNotice(valid === null && failed > 0 ? quoteFailureText(failed) : null);
      const additions: ComposerAttachment[] = valid === null ? [] : [{ kind: "quote", card: valid }];
      for (const image of images) additions.push({ kind: "image", card: image.card });
      appendAttachments(additions);
      focusComposerAfterInsert();
    },
    setQuoteJumpHandler(handler) {
      quoteJumpHandler = handler;
    },
    viewToken(): number {
      return viewGeneration;
    },
    isViewCurrent,
    setStopHandler(handler) {
      stopHandler = handler;
    },
    applyTextScale(ratio: number): void {
      writeTextScale(ratio);
    },
    composerCommand(command: CommandId): void {
      dispatchComposerCommand(command);
    },
  };
}
