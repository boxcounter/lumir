// app-shell 布局骨架 —— M1 接缝（架构复查 P2-7）。
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_DIVIDER_LABEL,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
} from "./sidebar-width";
import { onRelabel, t } from "./copy";
// 只建容器：标题栏（traffic 灯区 + 标签 + 产品标识块）/ 侧栏 / 编辑器 / modeline 四区，
// 与文件树 / 编辑器的挂载点。文件树由 src/tree.ts 挂载（add-vault-workspace）；大纲的
// 当前位置指示段与浮层由 src/toc.ts 维护（M148，M211 从已删除的标题区迁到 modeline）；
// 标签栏（M149）条目与交互在装配层（src/main.ts），这里只给容器——容器空态 hidden，
// 此时标签段不占宽度。
//
// M211（change restyle-ui-tokens-v1）：旧标题区（vault 名 + 文件路径 + 大纲指示段的一行）
// 整块删除，信息分三处落位——
//   · vault 名 → 侧栏头（已有载体：.ft-header 的 .ft-vault 入口，M163 形态 A）
//   · 当前文件路径 / 大纲指示段 → modeline 左段
//   · 总行数 / 图片读数 → modeline 右段（新增展示位，只读派生；语法与编码已随 slim-chrome-tips-modeline-dec19 删除）
// modeline 的右段内容由装配层写（它是唯一知道「前台文档是谁」的地方）。
//
// M236（change product-version-display）：产品标识块。
// HP1（change move-harness-to-pane-chat-frame，Alex 点子 2）：标识块从标题栏右端移到最左
// traffic 灯区内（系统按钮旁）——标题栏右端只留 harness toggle 钮。窄窗 <640px 版本号退
// modeline 的条款保留（modeline.ts）；M316 的双栏退让随移位移除（标识块不再占右簇）。
// 内容填充、读屏名与窄窗退让全在 src/modeline.ts，这里只建 DOM——容器初始 hidden，元信息
// 读不到就永远不显示（不渲染假版本号）。

export interface AppShell {
  root: HTMLElement;
  /** 标题栏容器：traffic 灯区（原生绘制，只占位——产品标识块在其中，系统按钮旁）+ 标签段
   *  + 动作钮；整条带拖拽区。harness 段（.lumir-hp-seg）由 harness 面板模块自建，装配层在
   *  harness pane 分栏时插入（同 pane B 标签槽的生命周期）。 */
  titlebar: HTMLElement;
  /** 标签栏容器（M149）：条目由 src/main.ts 渲染；无打开文件时 hidden。 */
  tabStrip: HTMLElement;
  /** 产品标识块（M236；HP1 起在 traffic 灯区内）：三段（名 / 分隔符 / 版本号）的容器与各段。
   *  初始 hidden——元信息读不到就永远不显示；填充与窄窗退让逻辑在 src/modeline.ts。 */
  titlebarIdentity: { block: HTMLElement; name: HTMLElement; sep: HTMLElement; version: HTMLElement };
  /** 文件树 pane（createFileTree 挂载点）。 */
  fileTree: HTMLElement;
  treeMount: HTMLElement;
  /** 编辑器 pane 容器（M316 起它是**分栏容器**；change add-persistence-health-status-nov23
   *  改为纵向两段：顶部可有一条崩溃备份横幅，其下是 `editorRow`）。
   *  单栏时 `editorRow` 内层就是 `editorPane` 一个挂载元素，几何与 M316 之前逐像素一致；
   *  双栏时 row 内是 [paneA, 分隔条, paneB]，后两者由装配层动态创建 / 移除，本模块不建。
   *  notice / toast 等覆盖层仍挂它（定位基准不变）。 */
  editor: HTMLElement;
  /** pane A 的挂载元素（`.editor-pane`）：pane A 的 CM 内核挂它；
   *  双栏时它与 pane B 的同类元素按比例（inline flexGrow）分容器宽。 */
  editorPane: HTMLElement;
  /** pane 行容器（`.editor-pane-row`）：承载横幅之下的横向分栏行（pane A / 分隔条 / pane B）。 */
  editorRow: HTMLElement;
  /** 标签条工厂（M316）：pane B 的标签槽在 split 时由装配层现建——读屏名的「唯一写入点 +
   *  运行期可重跑」口径（M285）必须同源，因此工厂在本模块（复制一份写法就是两处真源）。 */
  createTabStrip(): HTMLElement;
  /** modeline 的阅读栏宽入口（change add-settings-modeline-content-width-nov28）。 */
  modelineContentWidth: HTMLButtonElement;
  /** modeline 右段的 cron 指示钮（change add-cron-task-visibility-dec20）：排在栏宽入口之前；
   *  无有效任务时 hidden。三态与浮层接线在 src/cron-panel.ts。 */
  modelineCron: HTMLButtonElement;
  /** modeline 容器：它同时是大纲浮层的定位块（见 src/toc.ts 的 mount）。 */
  modeline: HTMLElement;
  /** modeline 左段的当前文件路径（含 dirty 后缀），由装配层写入。 */
  modelinePath: HTMLElement;
  /** modeline 的当前位置指示段（M148 大纲入口，内容由 src/toc.ts 维护；无内容时隐藏）。 */
  modelineSection: HTMLButtonElement;
  /** modeline 右段（文本文档的总行数 / 图片读数），由装配层写入。 */
  modelineMeta: HTMLElement;
  /** modeline 右段的版本号段（M236，D2 备选）：窄窗（<640px）时标题栏退下来的版本号落这里；
   *  常态 hidden。与 modelineMeta 是两个独立元素、各有写入者，MUST NOT 合写。 */
  modelineVersion: HTMLElement;
  /** modeline 右段的行号指示钮（change global-line-numbers-toggle-nov23，照主题钮形态）：
   *  可见文本 = 当前开关读数（`on` / `off` 逐字，不译文），点击 = 切换（与
   *  `view.toggle-line-numbers` 是**同一条**实现路径，接线在 src/main.ts）。文案由
   *  `applyLineNumbers` 的施加点写；初始 hidden——开关还没施加到 `<html data-line-numbers>`
   *  就永远不显示。排在栏宽入口之后、主题钮之前（主题继续占最右）。 */
  modelineLineNumbers: HTMLButtonElement;
  /** modeline 右段的主题指示钮（M237，change live-theme-switch）：可见文本 = 当前主题名，
   *  点击 = 循环切到下一档（与 `view.theme-cycle` 是**同一条**实现路径，接线在 src/main.ts）。
   *  它同时是「我这是哪个主题」的常驻归因出口（restyle 节点 1 裁决 D3 遗留的那条理由）。
   *  初始 hidden：主题还没施加到 `<html data-theme>` 就永远不显示——宁可不显示，也不显示
   *  一个尚未生效的主题名（与标题栏标识块同口径）。 */
  modelineTheme: HTMLButtonElement;
  /** 左栏宽度拖拽分隔条（change add-sidebar-resize-hide-and-root-create，design §1.2）：
   *  `role=separator` 的透明命中带，静止态零足迹。拖拽控制器在 src/sidebar-width.ts，
   *  宽度的施加与持久化在装配层（src/main.ts）；这里只建 DOM。收起态由 `.app-shell` 的
   *  `is-sidebar-hidden` class 一并隐藏（CSS）。 */
  sidebarDivider: HTMLElement;
}

function pane(className: string, label: string): HTMLElement {
  const el = document.createElement("section");
  el.className = `pane ${className}`;
  el.dataset.emptyLabel = label;
  return el;
}

/** 在挂载点内建立 shell 布局，返回各 pane 容器。 */
export function createShell(mount: HTMLElement): AppShell {
  const root = document.createElement("div");
  root.className = "app-shell";

  // 标题栏（Overlay 标题栏下的 42px 全宽行）。`data-tauri-drag-region="deep"` 让整条可拖拽
  // （Overlay 标题栏的必要条件，官方文档在 Overlay 条目下明写）；Tauri 的 drag.js 会自动让
  // clickable 元素（button / [role=tab] 等）阻断拖拽，标签因此不必逐个标注。
  // 左端 236px 是原生 traffic 灯区：只占位、不自绘——自绘三色点是假控件，且与原生灯重叠。
  const titlebar = document.createElement("header");
  titlebar.className = "titlebar";
  titlebar.setAttribute("data-tauri-drag-region", "deep");
  const traffic = document.createElement("div");
  traffic.className = "titlebar-traffic";
  // 标签段（M149）：与标题栏同一行；role=tablist + 逐标签 role=tab 由装配层写入，
  // 这里只给容器与读屏名。M316 起抽成工厂：pane B 的标签槽在 split 时现建，同一条
  // 创建路径（读屏名口径见下）。
  const makeTabStrip = (): HTMLElement => {
    const strip = document.createElement("nav");
    strip.className = "tabstrip";
    strip.setAttribute("role", "tablist");
    // 读屏名的写入路径（M285）：**唯一写入点**，且能在运行期重跑。此前它只在构造期取一次
    // `t("D88")`——而本模块在配置到达之前构造（`index.html` 无 `lang`，取值落默认档 en），
    // 配置为 zh 时读屏名就永久停在 `Open documents`（M284 finding：真机场景 35 在
    // `ui.language = zh` 下红在 `AXTabGroup (Open documents)`，而同一屏其余 chrome 都是 zh）。
    // 违反的不变量是 M282 design §5.2 的「任何承载语言相关文案的长驻元素 MUST 有一条能在运行期
    // 重跑它的写入路径」；修法就是这条路径（与 `src/toc.ts` 的指示段 / `src/tree.ts` 的树头
    // 入口同形）。`renderTabs` 只重建标签条目、不碰容器，因此容器这条不能寄望于它。
    const applyStripLabel = (): void => {
      strip.setAttribute("aria-label", t("D88"));
    };
    applyStripLabel();
    onRelabel(applyStripLabel);
    strip.hidden = true;
    return strip;
  };
  const tabStrip = makeTabStrip();
  // 产品标识块（M236；HP1 移位进 traffic 灯区、系统按钮旁，Alex 点子 2）：纯展示文本
  //（span 不是 clickable 元素，drag.js 不为它阻断拖拽——标识块上按下拖拽窗口仍成立，场景 39
  // 覆盖）。三段分离是为了窄窗退让能只藏「分隔符 + 版本号」（src/modeline.ts）。读屏口径：
  // 可见文本本身就是可访问内容（静态文本 SR 直接读），不给容器贴 aria-label——generic span
  // 的 aria-label 在 WebKit/Chromium 都不会被报读，贴了是假读屏名；分隔符「·」是纯排版
  // （与标题链「›」同先例，不进文案 deck 编号），标 aria-hidden 防它被读成 "dot"。
  // 初始 hidden：元信息没读到就永远不显示。
  const identityBlock = document.createElement("span");
  identityBlock.className = "titlebar-identity";
  identityBlock.hidden = true;
  const identityName = document.createElement("span");
  identityName.className = "ti-name";
  const identitySep = document.createElement("span");
  identitySep.className = "ti-sep";
  identitySep.setAttribute("aria-hidden", "true");
  const identityVersion = document.createElement("span");
  identityVersion.className = "ti-version";
  identityBlock.append(identityName, identitySep, identityVersion);
  // 标识块进 traffic 空位（系统按钮之后）：标题栏右端原位置留给 harness toggle 钮。
  traffic.append(identityBlock);
  titlebar.append(traffic, tabStrip);

  const fileTree = pane("pane-filetree", "");
  const editor = pane("pane-editor", "");

  // pane A 挂载元素（M316 分栏容器化）：CM 内核的挂点从 `.pane-editor` 容器
  // 下沉一层——双栏时容器内要并列第二个 pane 与分隔条，单栏时这一个元素 flex:1 填满容器，
  // 几何与此前逐像素一致（容器转 flex 行盒、唯一子项拉伸占满）。
  const editorRow = document.createElement("div");
  editorRow.className = "editor-pane-row";
  const editorPane = document.createElement("div");
  editorPane.className = "editor-pane";
  editorRow.append(editorPane);
  editor.append(editorRow);

  const treeMount = document.createElement("section");
  treeMount.className = "tree-pane";
  fileTree.append(treeMount);

  // 左栏宽度拖拽分隔条（change add-sidebar-resize-hide-and-root-create，design §1.2 / §5）：
  // 6px 透明命中带跨在既有的 1px 右侧 hairline 上，只有中央 1px 在 hover / 拖拽中 /
  // :focus-visible 时显现一档 `--hover`（零新色值、零新尺寸 token）。**绝对定位、不是网格项**
  // ——`.app-shell` 的 grid-template-columns 只有两列，多一个网格项会把正文挤到下一行；
  // left 由 `--layout-sidebar-w` 派生，纵跨主行（不进标题栏行）。读屏身份是 separator
  // 读屏名取文案 D549 的单一来源。
  const sidebarDivider = document.createElement("div");
  sidebarDivider.className = "sidebar-divider";
  sidebarDivider.setAttribute("role", "separator");
  sidebarDivider.setAttribute("aria-orientation", "vertical");
  sidebarDivider.setAttribute("aria-label", SIDEBAR_DIVIDER_LABEL());
  sidebarDivider.setAttribute("aria-valuemin", String(SIDEBAR_WIDTH_MIN));
  sidebarDivider.setAttribute("aria-valuemax", String(SIDEBAR_WIDTH_MAX));
  sidebarDivider.setAttribute("aria-valuenow", String(DEFAULT_SIDEBAR_WIDTH));
  sidebarDivider.tabIndex = 0;
  // 读屏名的运行期可重跑写入点（M282 / M285 的口径）：语言切换后重跑，取新语言的文案。
  onRelabel(() => sidebarDivider.setAttribute("aria-label", SIDEBAR_DIVIDER_LABEL()));

  // modeline（M211 新增）：左「文件路径 › 大纲指示段」/ 右「总行数或图片读数 (+ 版本号 + 栏宽 + 行号 + 主题)」。
  const modeline = document.createElement("footer");
  modeline.className = "modeline";
  const modelinePath = document.createElement("span");
  modelinePath.className = "modeline-path";
  // 当前位置指示段（M148）：大纲入口与当前标题路径的落点，隐藏态由 src/toc.ts 维护。
  const modelineSection = document.createElement("button");
  modelineSection.type = "button";
  modelineSection.className = "modeline-section";
  modelineSection.hidden = true;
  const left = document.createElement("div");
  left.className = "modeline-left";
  left.append(modelinePath, modelineSection);
  const modelineMeta = document.createElement("span");
  modelineMeta.className = "modeline-meta";
  // 版本号段（M236，D2 备选）：窄窗退让时标题栏版本号的落点，内容与显隐由
  // src/modeline.ts 写；常态 hidden。
  const modelineVersion = document.createElement("span");
  modelineVersion.className = "modeline-version";
  modelineVersion.hidden = true;
  // cron 指示钮（change add-cron-task-visibility-dec20，v2）：排在栏宽入口之前。只显示时钟
  // 图标——有失败时加红色数字、有等你处理的提醒时加空心环、全部正常只有图标；初始 hidden，
  // 没有有效任务时永远不显示（无空态入口）。三态 / 浮层接线在 src/cron-panel.ts。
  const modelineCron = document.createElement("button");
  modelineCron.type = "button";
  modelineCron.className = "modeline-cron";
  modelineCron.hidden = true;
  modelineCron.setAttribute("aria-haspopup", "true");
  modelineCron.setAttribute("aria-controls", "lumir-cron-popover");
  modelineCron.setAttribute("aria-expanded", "false");
  // 图标与徽标都是装饰性的（不进 DOM 文本 / 可访问名）：可访问名由 cron-panel.ts 写进
  // `title` 与 `aria-label`。
  const cronIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  cronIcon.setAttribute("viewBox", "0 0 16 16");
  cronIcon.setAttribute("fill", "none");
  cronIcon.setAttribute("stroke", "currentColor");
  cronIcon.setAttribute("stroke-width", "1.5");
  cronIcon.setAttribute("aria-hidden", "true");
  const cronFace = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  cronFace.setAttribute("cx", "8");
  cronFace.setAttribute("cy", "8");
  cronFace.setAttribute("r", "6.2");
  const cronHands = document.createElementNS("http://www.w3.org/2000/svg", "path");
  cronHands.setAttribute("d", "M8 4.6V8l2.3 1.5");
  cronHands.setAttribute("stroke-linecap", "round");
  cronIcon.append(cronFace, cronHands);
  const cronBadge = document.createElement("span");
  cronBadge.className = "modeline-cron-badge";
  cronBadge.setAttribute("aria-hidden", "true");
  modelineCron.append(cronIcon, cronBadge);
  const modelineContentWidth = document.createElement("button");
  modelineContentWidth.type = "button";
  modelineContentWidth.className = "modeline-content-width";
  modelineContentWidth.hidden = true;
  modelineContentWidth.setAttribute("aria-haspopup", "true");
  modelineContentWidth.setAttribute("aria-controls", "lumir-content-width-popover");
  modelineContentWidth.setAttribute("aria-expanded", "false");
  const contentWidthIcon = document.createElement("span");
  contentWidthIcon.setAttribute("aria-hidden", "true");
  contentWidthIcon.textContent = "↔";
  const contentWidthLabel = document.createElement("span");
  contentWidthLabel.className = "modeline-content-width-label";
  const applyContentWidthLabels = (): void => {
    contentWidthLabel.textContent = t("D1102");
    modelineContentWidth.setAttribute("aria-label", t("D1100"));
    modelineContentWidth.title = t("D1100");
  };
  applyContentWidthLabels();
  onRelabel(applyContentWidthLabels);
  modelineContentWidth.append(contentWidthIcon, contentWidthLabel);
  // 行号指示钮（change global-line-numbers-toggle-nov23）：与主题钮同族——可见文本 =
  // 当前开关读数（`on` / `off` 逐字，即 `[ui] line_numbers` 的配置值，属读数不属文案）、
  // 点击 = 切换（与 `view.toggle-line-numbers` 是**同一条**实现路径）。文案（悬停提示与读屏名）
  // 由 src/main.ts 的 applyLineNumbers 写；初始 hidden：开关还没施加就永远不显示。
  // `on` / `off` 等宽由 CSS 的 `min-width` 覆盖（切换是状态变化，不是布局事件）。
  const modelineLineNumbers = document.createElement("button");
  modelineLineNumbers.type = "button";
  modelineLineNumbers.className = "modeline-line-numbers";
  modelineLineNumbers.hidden = true;
  // 主题指示钮（M237，change live-theme-switch）：文案（当前主题名）、悬停提示与读屏名由
  // src/main.ts 的 applyTheme 写（它是唯一知道「当前主题是谁」的地方，且是唯一的 data-theme
  // 写入者）；这里只建 DOM 与初始 hidden 态。它排在右段**最末**——主题是模型行里最靠边的
  // 常驻状态位，且窄窗退让的版本号段也落在右段末尾（两者互不遮挡，各有写入者）。
  const modelineTheme = document.createElement("button");
  modelineTheme.type = "button";
  modelineTheme.className = "modeline-theme";
  modelineTheme.hidden = true;
  const right = document.createElement("div");
  right.className = "modeline-right";
  right.append(modelineMeta, modelineVersion, modelineCron, modelineContentWidth, modelineLineNumbers, modelineTheme);
  modeline.append(left, right);

  root.append(titlebar, fileTree, sidebarDivider, editor, modeline);
  mount.replaceChildren(root);
  return {
    root,
    titlebar,
    tabStrip,
    titlebarIdentity: { block: identityBlock, name: identityName, sep: identitySep, version: identityVersion },
    fileTree,
    treeMount,
    editor,
    editorPane,
    editorRow,
    createTabStrip: makeTabStrip,
    modelineContentWidth,
    modelineCron,
    modeline,
    modelinePath,
    modelineSection,
    modelineMeta,
    modelineVersion,
    modelineLineNumbers,
    modelineTheme,
    sidebarDivider,
  };
}
