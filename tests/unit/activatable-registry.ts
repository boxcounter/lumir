// tests/unit/activatable-registry.ts —— 可激活元素的声明注册表（change add-activatable-registry-gate-dec11，
// ADR 0010 第 5、6 条；ADR 对齐链第 3 环）。
//
// 这是 ADR 0010「每个面显式声明」的**可执行居所**。两个门禁读它：
//   - tests/unit/activatable-registry.test.ts（`scripts/gate.sh quick` 的 unit-tests）：静态扫描三份样式源里
//     「内容类名前缀」下声明了 `cursor: pointer | zoom-in` 的选择器，与本表双向对账（漏登 / 僵尸判红），
//     另核对测试指针存在、取值落在受控词表内、空声明齐全；
//   - tests/visual/scenes/activatable-census.spec.ts（`scripts/gate.sh visual`，CI 的 visual.yml 结构层也跑）：
//     遍历本表，进入每个面，对每个手形元素按声明实测点击结果与外观，「有手形却点不动」判红。
//
// 为什么数据与对账测试分成两个文件：普查场景跑在 Playwright 里，不能 import 一个 node:test 文件
//（import 即注册并执行其中的用例）；同一份数据被两层共读，才不会有两份真源（REVIEW.md「同一语义两处真源」条）。
// 先例：tests/unit/editor-transition-matrix.ts 与对应的 .test.ts / 视觉场景。
//
// 本表只分配责任，MUST NOT 成为第二套运行时分派：运行时行为仍只由各面既有实现与 src/link-follow.ts 承担。
// 新增或修改一个会呈现可激活元素的面，SHALL 在同一变更内先登记、再实现。
// WKWebView 独有的光标现象（如按住 ⌘ 时光标变回箭头）不在判定面内：chromium 与 AX 树都看不到光标形状，
// 归 align-link-activation-dec11 的真机探针与 Alex 手感验收。

// ---------------------------------------------------------------------------
// 受控词表
// ---------------------------------------------------------------------------

/** 面 id（初始十个，ADR 0010 范围一节列的九个面 + 摘录引用卡片）。 */
export const FACE_IDS = [
  "editor-body",
  "readonly-doc",
  "frontmatter-box",
  "table-snapshot",
  "codeblock-fullscreen",
  "harness-body",
  "harness-toolcard",
  "harness-imagecard",
  "harness-block-fullscreen",
  "excerpt-card",
] as const;
export type FaceId = (typeof FACE_IDS)[number];

/** 手势结果的受控词表（与 activatable-elements 规格一致）。 */
export const OUTCOMES = [
  "跟随当前标签",
  "新标签",
  "已开切到否则新标签",
  "弹出链接菜单",
  "直接打开",
  "查看",
  "跳回",
  "文档内跳转",
  "弹出引用列表",
  "文件树定位",
  "提示",
  "进入编辑",
  "不激活",
] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** 七种手势：普通点击 / ⌘-点击 / ⌘⏎ / Enter / ⌥⏎ / ⌃-点击 / 拖拽。 */
export const GESTURES = ["click", "cmdClick", "cmdEnter", "enter", "altEnter", "ctrlClick", "drag"] as const;
export type Gesture = (typeof GESTURES)[number];

/** hover 外观：不按修饰键 / 按住 ⌘ / 按住 ⌃ 三态下的光标。`非手形` = 计算 cursor 既不是 pointer 也不是 zoom-in。 */
export const HOVERS = ["pointer", "zoom-in", "非手形"] as const;
export type Hover = (typeof HOVERS)[number];

export interface HoverDecl {
  plain: Hover;
  cmd: Hover;
  ctrl: Hover;
}

/** 手形光标的计算值：普查与静态扫描共用这一份定义（带手形 = 承诺「点了会动作」）。 */
export const HAND_CURSORS: readonly string[] = ["pointer", "zoom-in"];

// ---------------------------------------------------------------------------
// 内容类名前缀表（静态扫描的作用域）
// ---------------------------------------------------------------------------
//
// 只有「内容」类名在 ADR 0010 范围内：由文档正文或 harness 消息内容产生的元素。标签栏 / 文件树 / 浮层菜单项这类
// 普通 UI 控件的手形不归本表管（ADR 0010 Context「范围」）。前缀按「类名以它开头」匹配。
export const CONTENT_PREFIXES: readonly string[] = [
  "cm-lp-", // 编辑器渲染态内容（wikilink / 标准链接 / 图片 / 表格 / 公式 …）
  "lumir-hp-link", // harness 正文外链
  "lumir-hp-pathlink", // harness 路径链接（正文与工具卡片）
  "lumir-hp-qc", // harness 引用卡片 / 图片卡片整族（qcard / qc-thumb / qc-x / qc-at）
  "lumir-table-fs-snapshot", // 表格全屏快照（编辑器与 harness 两处装配共用）
];

/** 手形规则的控件豁免：ADR 0010 范围不含按钮 / 标签 / 文件树行 / 浮层条目这类普通 UI 控件（Context「范围」）。静态扫描默认全收——
 *  所有 CSS 与 CodeMirror 主题对象里声明了 cursor: pointer | zoom-in 的选择器，要么被 REGISTRY 某条登记的 cursorRules 认领，
 *  要么在这里写明是控件并给理由；两个方向都对账（扫到没认领 = 漏登，认领了扫不到 = 僵尸）。
 *  `contentScope`：选择器落在内容类名前缀（CONTENT_PREFIXES）里的控件（composer 卡片的按钮）必须显式标，反向也必须标对。 */
export interface Control {
  selector: string;
  reason: string;
  contentScope?: true;
}

function controls(reason: string, selectors: readonly string[]): Control[] {
  return selectors.map((selector) => ({ selector, reason }));
}

export const CONTROLS: readonly Control[] = [
  ...controls("标签栏与标题栏的按钮", [".tab", ".tab-open", ".tab-close", ".titlebar-action"]),
  ...controls("状态栏（modeline）的设置入口", [".modeline-section", ".modeline-content-width", ".modeline-theme", ".modeline-line-numbers", ".modeline-cron"]),
  ...controls("文件树 / vault 切换 / 标签与树的右键菜单 / 确认钮", [
    ".ft-vault", ".ft-row", ".ft-open-btn", ".ft-menu-item", ".tab-menu-item", ".ft-confirm-cancel", ".ft-confirm-ok",
    ".vault-row", ".vault-row-del", ".vault-row-confirm-yes", ".vault-row-confirm-no", ".vault-add",
  ]),
  ...controls("toast / 恢复横幅 / 编辑器提示条的动作钮", [".toast-action", ".toast-close", ".recovery-banner-action", ".editor-notice-action"]),
  ...controls("编辑器块的悬停触发钮与摘录浮动钮（按钮）", [".lumir-block-trigger", ".quote-gesture-btn"]),
  ...controls("键位面板的捕获 / 清除 / 分组 / 空态按钮", [
    ".lumir-bindings-capture", ".lumir-bindings-clear", ".lumir-bindings-scope-button", ".lumir-bindings-group-title", ".lumir-bindings-empty-action",
  ]),
  ...controls("浮层列表条目与菜单项（快速打开 / 大纲 / 链接候选 / 链接菜单 / 行号 gutter 复制菜单 / 退出确认）", [
    ".lumir-link-suggest-item", ".lumir-toc-item", ".lumir-qo-item", ".lumir-link-menu-item", ".lumir-gutter-copy-menu-item", ".lumir-quit-btn",
  ]),
  ...controls("查找面板的按钮", [".lumir-search-button"]),
  ...controls("改动条的上一处 / 下一处 / 看过了按钮（change add-external-change-marks-jan01）", [".lumir-chg-bar-btn"]),
  ...controls("设置面板的按钮 / 开关 / 滑块 / 行", [
    ".content-width-range-row input[type=\"range\"]", ".lumir-set-close", ".lumir-set-provider-row", ".lumir-set-add", ".lumir-set-range", ".lumir-set-btn",
    ".lumir-set-btn-link", ".lumir-set-icon-btn", ".lumir-set-preset", ".lumir-set-adv-toggle", ".lumir-set-switch", ".lumir-set-summary-link", ".lumir-set-web-backend",
  ]),
  // Harness 栏宽入口（change widen-harness-reading-column-dec17）：栏宽浮层与设置「阅读」节的
  // 复选框标签（原生 label，点击切换 checkbox；非内容元素，ADR 0010 范围外的普通 UI 控件）。
  ...controls("栏宽浮层与设置「阅读」节的复选框标签", [
    ".content-width-harness-toggle", ".lumir-set-harness-toggle",
  ]),
  ...controls("harness 面板的会话 / 模型 / 权限 / 发送 / 停止等 chrome 按钮与浮层条目", [
    ".lumir-hp-session", ".lumir-hp-seg-new", ".lumir-hp-sesspop-item", ".lumir-hp-sesspop-del", ".lumir-hp-sesspop-confirm-yes", ".lumir-hp-sesspop-confirm-no", ".lumir-hp-attn",
    ".lumir-hp-jumpbottom", ".lumir-hp-model", ".lumir-hp-selpop-item", ".lumir-hp-perm", ".lumir-hp-permpop-item",
    ".lumir-hp-send", ".lumir-hp-stop", ".lumir-hp-expand", ".lumir-hp-retry-btn", ".lumir-hp-approval-actions button",
    ".lumir-tp-head", ".lumir-tp-row", ".lumir-tp-mini",
  ]),
  ...controls("harness transcript 里的折叠头 / 复制钮 / 撤回钮（消息 chrome，不是消息内容）", [
    ".lumir-hp-tool-summary", ".lumir-hp-compact summary", ".lumir-hp-think-head", ".lumir-hp-termwrap > .lumir-hp-tool-row[role=\"button\"]",
    ".lumir-hp-web-detail-toggle", ".lumir-hp-script-summary", ".lumir-hp-copy", ".lumir-hp-withdraw", ".lumir-hp-withdraw-yes", ".lumir-hp-withdraw-no",
  ]),
  ...controls("cron 任务面板的行主动作、行尾菜单、折叠头与失败详情动作（<button>）", [
    ".cron-row-main",
    ".cron-more",
    ".cron-menu-item",
    ".cron-toggle",
    ".cron-detail-btn",
  ]),
  { selector: ".lumir-hp-qc-x", reason: "composer 卡片的移除按钮（<button>），控件不是内容里的可激活元素", contentScope: true },
  { selector: ".lumir-hp-qc-at", reason: "composer 卡片的「@ 引用」按钮（<button>），控件不是内容里的可激活元素", contentScope: true },
];

/** 克隆点：把内容 DOM 深拷贝到别处的源码位置（cloneNode / importNode）。克隆保留类名，所以克隆出的链接会继承原面的手形样式，
 *  而克隆不带监听——表格全屏快照的原缺陷正是这种形态。每个克隆点 MUST 登记它呈现的面；新增克隆点却没登记判红。 */
export interface CloneSite {
  file: string;
  faces: readonly FaceId[];
}

export const CLONE_SITES: readonly CloneSite[] = [
  { file: "src/table-fullscreen.ts", faces: ["table-snapshot", "harness-block-fullscreen"] },
];

/** 允许的偏离：登记值与 ADR 手势表推导值（expectedOutcomes）不同的格子。**只收「等 Alex 裁决」的项**（不设待修豁免名单：
 *  能修的违规改产品，不进这里）；每条带指向 pending-for-alex.md 的跟踪指针；登记值回到期望值时该条成为僵尸，判红。 */
export interface Deviation {
  face: FaceId;
  element: string;
  gesture: Gesture;
  expected: Outcome;
  actual: Outcome;
  tracking: string;
}

// 当前为空：唯一的一条（编辑器图片单击）已由 Alex 2026-12-12 裁决（采纳 B：单击放大）并随 change fix-editor-image-click-dec12
// 落地。清单为空时「登记值回到期望值的条目是僵尸」「缺跟踪指针」两条判据仍有效（单测用合成偏离造反例）。
export const DEVIATIONS: readonly Deviation[] = [];

// ---------------------------------------------------------------------------
// 面
// ---------------------------------------------------------------------------

/** 面的结构类别（ADR 0010 第 3 条的两处面差异由它决定）：editor = 有可编辑落点 / 光标，键盘手势取光标所在，Enter 是换行；
 *  snapshot = 盖在某个文档标签之上的只读遮罩，就地打开的落点是它下面那个标签；harness = 不属于任何文档标签的只读面。 */
export type Surface = "editor" | "snapshot" | "harness";

export interface FaceInfo {
  label: string;
  surface: Surface;
  /** 普查遍历的内容根（该面的内容 DOM；CSS 选择器列表，命中的每个根都遍历）。 */
  contentRoot: string;
  /** 内容根里夹带的 chrome（复制钮 / 触发钮这类普通 UI 控件）：普查遍历时整棵跳过，不属于 ADR 0010 范围。 */
  chrome?: readonly string[];
}

export const FACES: Record<FaceId, FaceInfo> = {
  "editor-body": { surface: "editor", label: "编辑器正文（含表格 cell）", contentRoot: ".editor-pane:not(:has(.lumir-harness)) .cm-content" },
  "readonly-doc": { surface: "editor", label: "vault 外只读文档", contentRoot: ".editor-pane:not(:has(.lumir-harness)) .cm-content" },
  "frontmatter-box": { surface: "editor", label: "frontmatter 属性盒", contentRoot: ".cm-lp-frontmatter-outer" },
  "table-snapshot": { surface: "snapshot", label: "表格全屏快照（编辑器）", contentRoot: ".lumir-table-fs-snapshot" },
  "codeblock-fullscreen": { surface: "snapshot", label: "代码块全屏", contentRoot: ".lumir-codeblock-fs-content" },
  "harness-body": { surface: "harness", label: "harness 正文", contentRoot: ".lumir-hp-transcript .lumir-hp-msg-assistant .lumir-hp-body" },
  "harness-toolcard": { surface: "harness", label: "harness 工具卡片", contentRoot: ".lumir-hp-transcript .lumir-hp-tool-row" },
  "harness-imagecard": { surface: "harness", label: "harness 图片卡", contentRoot: ".lumir-hp-composer, .lumir-hp-msg-user" },
  "harness-block-fullscreen": { surface: "harness", label: "harness 块全屏（表格快照）", contentRoot: ".lumir-table-fs-snapshot" },
  "excerpt-card": { surface: "harness", label: "摘录引用卡片", contentRoot: ".lumir-hp-composer, .lumir-hp-msg-user" },
};

// ---------------------------------------------------------------------------
// 登记项
// ---------------------------------------------------------------------------

/** 一类可激活（或看似可激活）元素在某个面上的声明。 */
/** 元素类别（决定 ADR 0010 手势表对它的期望值，见 expectedOutcomes）：note = 应用内笔记（wikilink / 相对路径 md）、
 *  anchor = 纯锚点、out = ↗︎ 类（外链 / vault 内资产）、image = 图片与附件引用、path-file / path-dir = harness 路径链接、
 *  excerpt = 摘录回指卡片、inert = 没有解析基准的链接（点了不会动作，只留类别标识）。 */
export type Category = "note" | "anchor" | "out" | "image" | "path-file" | "path-dir" | "excerpt" | "footnote" | "inert";

export interface ElementEntry {
  kind: "element";
  face: FaceId;
  category: Category;
  /** 元素类别（人读）。 */
  element: string;
  /** 该类元素在内容根下的 CSS 选择器（`el.matches`）；普查据它判「手形元素是否登记」。 */
  selector: string;
  /** 同一选择器下区分类别的探针文本（元素可见文本包含它）；fixture 里每类各一份。 */
  probeText?: string;
  /** 探针文本整体相等（默认是包含）：`notes/` 与 `notes/other.md` 这类前缀相同的类别靠它分开。 */
  probeExact?: boolean;
  /** 给这类元素手形的样式规则选择器（静态扫描读到的原文）；不显示手形的类别为空数组。 */
  cursorRules: readonly string[];
  gestures: Record<Gesture, Outcome>;
  hover: HoverDecl;
  /** 替代手势：双击的结果。可编辑面上，声明了「进入源码」入口的类别才登记（目前只有编辑器正文的图片：进入编辑）；
   *  普通点击在每个面上都执行主动作，MUST NOT 让给编辑（change fix-editor-image-click-dec12，Alex 2026-12-12 采纳 B）。 */
  dblClick?: Outcome;
  tests: readonly string[];
  note: string;
}

/** 「本面没有可激活元素」的显式声明：内容根下 MUST 没有任何手形元素。 */
export interface EmptyEntry {
  kind: "empty";
  face: FaceId;
  reason: string;
  tests: readonly string[];
}

export type RegistryEntry = ElementEntry | EmptyEntry;

const T = {
  menu: "tests/visual/scenes/activatable-link-menu-dec11.spec.ts",
  snapshot: "tests/visual/scenes/m240-table-fullscreen-links.spec.ts",
  harnessSnapshot: "tests/visual/scenes/m634-harness-block-fullscreen.spec.ts",
  harnessLink: "tests/visual/scenes/m460-harness-transcript-link-and-time.spec.ts",
  pathLink: "tests/visual/scenes/harness-path-link-keep-position-nov23.spec.ts",
  imageCard: "tests/visual/scenes/harness-image-click-view-keyboard-dec08.spec.ts",
  excerpt: "tests/visual/scenes/m423-message-excerpt.spec.ts",
  codeFs: "tests/visual/scenes/m277-code-block-fullscreen.spec.ts",
  census: "tests/visual/scenes/activatable-census.spec.ts",
  editorImage: "tests/visual/scenes/editor-image-click-dec12.spec.ts",
  footnote: "tests/visual/scenes/gfm-footnotes-dec19.spec.ts",
} as const;

const HAND: HoverDecl = { plain: "pointer", cmd: "pointer", ctrl: "非手形" };
const NO_HAND: HoverDecl = { plain: "非手形", cmd: "非手形", ctrl: "非手形" };

/** 全部不激活的手势表（拼装用）。 */
const INERT: Record<Gesture, Outcome> = {
  click: "不激活",
  cmdClick: "不激活",
  cmdEnter: "不激活",
  enter: "不激活",
  altEnter: "不激活",
  ctrlClick: "不激活",
  drag: "不激活",
};

/** 编辑面上的应用内笔记（wikilink / 相对路径 md）：普通点击就地跟随，⌘-点击与 ⌘⏎ 新标签。
 *  编辑面的 Enter 是换行、⌥⏎ 只认 ↗︎ 类，所以这两格不激活。 */
const EDITOR_INTERNAL: Record<Gesture, Outcome> = {
  ...INERT,
  click: "跟随当前标签",
  cmdClick: "新标签",
  cmdEnter: "新标签",
};

/** 编辑面上的 ↗︎ 类（外链 / vault 内资产）：普通点击弹菜单，⌘-点击 / ⌘⏎ 直达，⌥⏎ 弹同一个菜单。 */
const EDITOR_OUT: Record<Gesture, Outcome> = {
  ...INERT,
  click: "弹出链接菜单",
  cmdClick: "直接打开",
  cmdEnter: "直接打开",
  altEnter: "弹出链接菜单",
};

/** 编辑面上的纯锚点：主动作是跟随，结果为「暂不支持锚点跳转」提示；⌥⏎ 不消费（不是 ↗︎ 类）。 */
const EDITOR_ANCHOR: Record<Gesture, Outcome> = {
  ...INERT,
  click: "提示",
  cmdClick: "提示",
  cmdEnter: "提示",
};

/** 只读快照面上的应用内笔记：Enter = 普通点击，⌘⏎ = ⌘-点击；先收遮罩再跟随。 */
const SNAPSHOT_INTERNAL: Record<Gesture, Outcome> = {
  ...INERT,
  click: "跟随当前标签",
  cmdClick: "新标签",
  cmdEnter: "新标签",
  enter: "跟随当前标签",
};

/** 只读面上的 ↗︎ 类：Enter / ⌥⏎ = 普通点击（菜单），⌘⏎ = ⌘-点击（直达）。 */
const READONLY_OUT: Record<Gesture, Outcome> = {
  ...INERT,
  click: "弹出链接菜单",
  cmdClick: "直接打开",
  cmdEnter: "直接打开",
  enter: "弹出链接菜单",
  altEnter: "弹出链接菜单",
};

const SNAPSHOT_ANCHOR: Record<Gesture, Outcome> = {
  ...INERT,
  click: "提示",
  cmdClick: "提示",
  cmdEnter: "提示",
  enter: "提示",
};

/** 脚注（change add-gfm-footnotes-dec19，activatable-elements「脚注的激活与外观」）：→ 类文档内跟随。引用点与单引用定义标签三种手势都跳转；
 *  多引用定义标签普通点击弹引用列表、⌘ 系直达第一处。编辑面的 Enter 是换行、⌥⏎ 不消费。 */
const FOOTNOTE_JUMP: Record<Gesture, Outcome> = { ...INERT, click: "文档内跳转", cmdClick: "文档内跳转", cmdEnter: "文档内跳转" };
const FOOTNOTE_LIST: Record<Gesture, Outcome> = { ...FOOTNOTE_JUMP, click: "弹出引用列表" };

/** 两个编辑面各登记三类脚注元素。定义标签的两条在前、按整段原文精确匹配；引用点按前缀匹配（任何 `[^src-…]` 引用点）。 */
function footnoteEntries(face: "editor-body" | "readonly-doc"): ElementEntry[] {
  const common = { kind: "element" as const, face, category: "footnote" as const, selector: ".cm-lp-footnote", cursorRules: [".cm-lp-link"], hover: HAND, tests: [T.footnote, T.census] };
  return [
    { ...common, element: "脚注定义标签（多处引用）", probeText: "[^src-a]:", probeExact: true, gestures: FOOTNOTE_LIST, note: "普通点击弹引用列表（复用链接菜单浮层），⌘-点击 / ⌘⏎ 直达第一处；从某处引用跳来时列表初始焦点在出发项" },
    { ...common, element: "脚注定义标签（一处引用）", probeText: "[^src-b]:", probeExact: true, gestures: FOOTNOTE_JUMP, note: "三种手势都直接跳回唯一的引用" },
    { ...common, element: "脚注引用点", probeText: "[^src-", gestures: FOOTNOTE_JUMP, note: "三种手势都跳到定义正文起点；无定义的引用点没有链接样式、不登记（外观如实）" },
  ];
}

export const REGISTRY: readonly RegistryEntry[] = [
  // ── 编辑器正文 ────────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "editor-body",
    category: "note",
    element: "wikilink",
    selector: ".cm-lp-wikilink",
    probeText: "示例笔记二",
    cursorRules: [".cm-lp-wikilink"],
    gestures: EDITOR_INTERNAL,
    hover: HAND,
    tests: [T.menu, "tests/visual/scenes/unify-document-navigation-dec06.spec.ts", T.census],
    note: "应用内笔记：普通点击就地跟随（dirty 退回新标签由装配层裁）",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "note",
    element: "相对路径 md 链接",
    selector: ".cm-lp-link",
    probeText: "说明",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_INTERNAL,
    hover: HAND,
    tests: [T.menu, "tests/visual/scenes/unify-document-navigation-dec06.spec.ts", T.census],
    note: "应用内笔记，同 wikilink",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "out",
    element: "外链（含裸 URL / 角括号自动链接 / 链接定义行）",
    selector: ".cm-lp-link",
    probeText: "外链",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    tests: [T.menu, T.census],
    note: "↗︎ 类：普通点击弹菜单（裁决点 1 采纳方案 3）",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "out",
    element: "vault 内资产链接",
    selector: ".cm-lp-link",
    probeText: "手册",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    tests: [T.menu, T.census],
    note: "↗︎ 类：菜单项是「用默认应用打开」",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "anchor",
    element: "纯锚点链接",
    selector: ".cm-lp-link",
    probeText: "去小节",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_ANCHOR,
    hover: HAND,
    tests: [T.menu, T.census],
    note: "锚点跳转落地前，跟随的结果是现有提示",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "image",
    element: "图片 / 附件（终态 <img>）",
    // 套在可激活链接里的图片按外层链接激活、显示链接手形，另登一条（下一条）；这里排除它，两条选择器不重叠。
    selector: ".cm-lp-image:not(.cm-lp-image-linked-active) img",
    cursorRules: [".cm-lp-image-zoom"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", cmdEnter: "查看" },
    hover: { plain: "zoom-in", cmd: "zoom-in", ctrl: "非手形" },
    dblClick: "进入编辑",
    tests: [T.editorImage, T.census],
    note: "单击 / ⌘-点击放大（Alex 2026-12-12 采纳 B）；双击收起大图并把光标放进该引用的源码区间；⌃ / ⇧ / ⌥-点击、右键、拖拽、组合期不放大，按住 ⌃ 时指针退为 default；光标在引用起点或内部按 ⌘⏎ 打开大图（change add-image-reveal-and-cmd-enter-dec12，复用同一张 <img> 的同一查看句柄；套在链接里的图片按外层链接激活）。套在链接里的图片：外层链接的尾标画在图片右下角外侧（change fix-linked-image-arrow-wrap-dec13），尾标与图片的单击 / ⌘-点击都按外层链接，尾标不另设手形（与正文链接的尾标同口径）",
  },
  {
    kind: "element",
    face: "editor-body",
    category: "out",
    element: "套在外链里的图片（终态 <img>：README 徽章形态、链接里文字 + 图片等）",
    selector: ".cm-lp-image-linked-active img",
    cursorRules: [".cm-lp-image-linked-active .cm-lp-image-zoom"],
    gestures: EDITOR_OUT,
    hover: HAND,
    tests: ["tests/visual/scenes/linked-image-arrow-dec13.spec.ts", T.census],
    note: "外层链接优先（change add-image-reveal-and-cmd-enter-dec12）：单击弹链接菜单、⌘-点击 / ⌘⏎ 直接打开、⌥⏎ 弹菜单，从不放大；指针取链接手形（change fix-linked-image-arrow-wrap-dec13，ADR 0010 第 1 条外观如实）——外层链接可激活的任何图片都如此（链接全部内容是一张图时尾标另画在图片右下角外侧）",
  },
  ...footnoteEntries("editor-body"),
  // ── vault 外只读文档 ──────────────────────────────────────────────────────
  ...footnoteEntries("readonly-doc"),
  {
    kind: "element",
    face: "readonly-doc",
    category: "inert",
    element: "wikilink（无解析基准）",
    selector: ".cm-lp-wikilink-inert",
    probeText: "某笔记",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    tests: [T.menu, T.census],
    note: "药丸是类别标识，点了不会动作，所以不带手形",
  },
  {
    kind: "element",
    face: "readonly-doc",
    category: "inert",
    element: "相对路径 md 链接（无解析基准）",
    selector: ".cm-lp-link-inert",
    probeText: "本地",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    tests: [T.menu, T.census],
    note: "链接色是类别标识，点了不会动作",
  },
  {
    kind: "element",
    face: "readonly-doc",
    category: "inert",
    element: "vault 内资产链接（无解析基准）",
    selector: ".cm-lp-link-inert",
    probeText: "资产",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    tests: [T.menu, T.census],
    note: "同上",
  },
  {
    kind: "element",
    face: "readonly-doc",
    category: "out",
    element: "外链",
    selector: ".cm-lp-link:not(.cm-lp-link-inert)",
    probeText: "站点",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    tests: [T.menu, T.census],
    note: "外链不需要 vault 上下文，仍可激活；菜单没有「编辑链接」项",
  },
  {
    kind: "element",
    face: "readonly-doc",
    category: "image",
    element: "套在无解析基准链接里的图片（终态 <img>）",
    selector: ".cm-lp-image:not(.cm-lp-image-linked-active) img",
    cursorRules: [".cm-lp-image-zoom"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", cmdEnter: "查看" },
    hover: { plain: "zoom-in", cmd: "zoom-in", ctrl: "非手形" },
    dblClick: "进入编辑",
    tests: ["tests/visual/scenes/linked-image-arrow-dec13.spec.ts", T.census],
    note: "外层链接（应用内笔记 / 资产）没有解析基准、不可激活，链接不拦截点击：单击 / ⌘-点击放大，保留放大光标（change fix-linked-image-arrow-wrap-dec13，ADR 0010 第 1 条外观如实）；尾标是类别标识，照旧画在图片右下角外侧",
  },
  // ── frontmatter 属性盒 ────────────────────────────────────────────────────
  {
    kind: "empty",
    face: "frontmatter-box",
    reason: "属性值里的 [[…]] 属 wikilink 排除区，不是链接；点击进入 YAML 源码。盒内没有可激活元素",
    tests: ["tests/visual/scenes/doc-title.spec.ts", T.census],
  },
  // ── 表格全屏快照（编辑器） ────────────────────────────────────────────────
  {
    kind: "element",
    face: "table-snapshot",
    category: "note",
    element: "快照里的 wikilink",
    selector: ".cm-lp-wikilink",
    probeText: "示例笔记二",
    cursorRules: [".cm-lp-wikilink"],
    gestures: SNAPSHOT_INTERNAL,
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "克隆带位置数据，遮罩根委托监听复用 link-follow 的同一份判定",
  },
  {
    kind: "element",
    face: "table-snapshot",
    category: "note",
    element: "快照里的相对路径 md 链接",
    selector: ".cm-lp-link",
    probeText: "说明",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_INTERNAL,
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "同 wikilink",
  },
  {
    kind: "element",
    face: "table-snapshot",
    category: "out",
    element: "快照里的外链",
    selector: ".cm-lp-link",
    probeText: "外链",
    cursorRules: [".cm-lp-link"],
    gestures: READONLY_OUT,
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "只读面：菜单没有「编辑链接」项",
  },
  {
    kind: "element",
    face: "table-snapshot",
    category: "out",
    element: "快照里的 vault 内资产链接",
    selector: ".cm-lp-link",
    probeText: "手册",
    cursorRules: [".cm-lp-link"],
    gestures: READONLY_OUT,
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "菜单项是「用默认应用打开」",
  },
  {
    kind: "element",
    face: "table-snapshot",
    category: "anchor",
    element: "快照里的纯锚点链接",
    selector: ".cm-lp-link",
    probeText: "去小节",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_ANCHOR,
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "结果为现有提示",
  },
  {
    kind: "element",
    face: "table-snapshot",
    category: "image",
    element: "快照里的图片",
    selector: "img[data-lumir-act]",
    cursorRules: [".lumir-table-fs-snapshot img[data-lumir-act]"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", cmdEnter: "查看", enter: "查看" },
    hover: HAND,
    tests: [T.snapshot, T.census],
    note: "只读面没有可编辑落点，单击即查看",
  },
  // ── 代码块全屏 ────────────────────────────────────────────────────────────
  {
    kind: "empty",
    face: "codeblock-fullscreen",
    reason: "代码上下文不产链接（editor-live-preview / harness 规格）：全屏内容根下没有可激活元素",
    tests: [T.codeFs, T.census],
  },
  // ── harness 正文 ──────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-body",
    category: "out",
    element: "外链（标准链接 / 裸 URL / 角括号）",
    selector: "a.lumir-hp-link",
    cursorRules: [".lumir-hp-link"],
    gestures: READONLY_OUT,
    hover: HAND,
    tests: [T.menu, T.harnessLink, T.census],
    note: "只读面：Enter / ⌥⏎ 弹菜单，⌘⏎ 与 ⌘-点击直达",
  },
  {
    kind: "element",
    face: "harness-body",
    category: "path-file",
    element: "路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "other.md", // 正文路径链接可见文本是短名（change harness-path-shorthand-jan01）
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签" },
    hover: HAND,
    tests: [T.pathLink, "tests/visual/scenes/m632-path-line-range-link.spec.ts", T.census],
    note: "harness 面板不属于任何文档标签：就地打开退为已开切到、未开新标签，⌘ 与普通同结果",
  },
  {
    kind: "element",
    face: "harness-body",
    category: "path-dir",
    element: "路径链接（目录）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "文件树定位", cmdClick: "文件树定位", cmdEnter: "文件树定位", enter: "文件树定位" },
    hover: HAND,
    tests: [T.pathLink, T.census],
    note: "目录按文件树定位处理",
  },
  // ── harness 工具卡片 ──────────────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-toolcard",
    category: "path-file",
    element: "工具卡片里的路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/other.md",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签" },
    hover: HAND,
    tests: [T.pathLink, T.census],
    note: "与正文路径链接同一个出口",
  },
  // ── harness 图片卡 ────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-imagecard",
    category: "image",
    element: "已加载的缩略图",
    selector: ".lumir-hp-qc-thumb[data-thumb-url]",
    cursorRules: [".lumir-hp-qc-thumb[data-thumb-url]"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", cmdEnter: "查看", enter: "查看" },
    hover: { plain: "zoom-in", cmd: "zoom-in", ctrl: "非手形" },
    tests: [T.imageCard, "tests/visual/scenes/m440-harness-image-card.spec.ts", T.census],
    note: "transcript 用户消息里与 composer 里两处同一元素；没有可编辑落点的面，单击即放大；⌘-点击 / ⌘⏎ 与普通同结果；⌃-点击、⇧ / ⌥-点击、元素内拖拽不放大，按住 ⌃ 时指针退为 default（fix-activatable-deviations-dec12）",
  },
  // ── harness 块全屏（表格快照） ────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-block-fullscreen",
    category: "out",
    element: "快照里的外链",
    selector: "a.lumir-hp-link",
    cursorRules: [".lumir-hp-link"],
    gestures: READONLY_OUT,
    hover: HAND,
    tests: [T.harnessSnapshot, T.census],
    note: "走面板正文同一对出口；克隆里的 href 已摘除",
  },
  {
    kind: "element",
    face: "harness-block-fullscreen",
    category: "path-file",
    element: "快照里的路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "other.md", // 正文路径链接可见文本是短名（change harness-path-shorthand-jan01）
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签", drag: "不激活" },
    hover: HAND,
    tests: [T.harnessSnapshot, T.census],
    note: "先收遮罩再打开",
  },
  // ── 摘录引用卡片 ──────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "excerpt-card",
    category: "excerpt",
    element: "摘录回指卡片（文件引用）",
    selector: ".lumir-hp-qcard:not(.lumir-hp-imgcard)",
    cursorRules: [".lumir-hp-qcard"],
    gestures: { ...INERT, click: "跳回", cmdClick: "跳回", cmdEnter: "跳回", enter: "跳回" },
    hover: HAND,
    tests: [T.excerpt, T.census],
    note: "composer 内（无键盘路径）与已发送消息里（可聚焦）两态，文件摘录卡与消息摘录卡同一元素族；主动作是跳回原文；⌘-点击 / ⌘⏎ 与普通同结果；⌃-点击、⇧ / ⌥-点击、卡内拖拽、⌥⏎ 不跳回，按住 ⌃ 时指针退为 default（fix-activatable-deviations-dec12）",
  },
];

// ---------------------------------------------------------------------------
// ADR 0010 手势表的编码：每一格的**期望值**由「元素类别 × 面的结构类别」推导，不由登记自己声明
// ---------------------------------------------------------------------------
//
// 登记表声明的是产品实况；期望值来自 ADR 0010 第 2、3 条（主动作与手势表）与 `activatable-elements` 规格。二者不同的格子
// 必须出现在 DEVIATIONS（只收等 Alex 裁决的项）里，否则单测判红——登记不能把违反手势表的实况声明为合规
// （产品与声明不符时改产品，不改声明）。
//
// 面的结构类别决定两处面差异（ADR 第 3 条）：editor（有光标）上 Enter 是换行、键盘手势取光标所在；harness 上就地打开退为
// 「已开切到、未开新标签」。snapshot 的落点是它下面那个标签。

export function expectedOutcomes(entry: ElementEntry): Record<Gesture, readonly Outcome[]> {
  const surface = FACES[entry.face].surface;
  const none: readonly Outcome[] = ["不激活"];
  let click: readonly Outcome[] = none;
  let direct: readonly Outcome[] = none; // ⌘-点击 / ⌘⏎
  let alt: readonly Outcome[] = none; // ⌥⏎（link.actions）：只有 ↗︎ 类弹菜单
  switch (entry.category) {
    case "note":
      click = surface === "harness" ? ["已开切到否则新标签"] : ["跟随当前标签"];
      direct = surface === "harness" ? ["已开切到否则新标签"] : ["新标签"];
      break;
    case "anchor":
      click = ["提示"];
      direct = ["提示"];
      break;
    case "out":
      click = ["弹出链接菜单"];
      direct = ["直接打开"];
      alt = ["弹出链接菜单"];
      break;
    case "image":
      // 图片的主动作是查看，各面一致（Alex 2026-12-12 采纳 B：编辑面也是单击放大，进源码改用方向键或双击）。
      click = ["查看"];
      direct = ["查看"];
      break;
    case "path-file":
      click = ["已开切到否则新标签"];
      direct = ["已开切到否则新标签"];
      break;
    case "path-dir":
      click = ["文件树定位"];
      direct = ["文件树定位"];
      break;
    case "excerpt":
      click = ["跳回"];
      direct = ["跳回"];
      break;
    case "footnote":
      // 文档内跟随（activatable-elements「脚注的激活与外观」）：多引用的定义标签普通点击弹引用列表，其余直接跳转。
      click = ["文档内跳转", "弹出引用列表"];
      direct = ["文档内跳转"];
      break;
    case "inert":
      break;
  }
  // Enter：编辑面是换行（不是激活手势）；只读面等于普通点击。
  const enter: readonly Outcome[] = surface === "editor" ? none : click;
  // ⌘⏎ 在每个面、每类元素上都等于 ⌘-点击（ADR 第 4 条）。编辑面的图片自 change add-image-reveal-and-cmd-enter-dec12 起
  // 也是如此（光标在引用起点或内部按 ⌘⏎ 打开大图），原先「编辑面图片 ⌘⏎ 不激活」的容差已删除。
  return { click, cmdClick: direct, cmdEnter: direct, enter, altEnter: alt, ctrlClick: none, drag: none };
}

export function expectedHover(entry: ElementEntry): Record<keyof HoverDecl, readonly Hover[]> {
  const noHand = entry.category === "inert";
  if (noHand) return { plain: ["非手形"], cmd: ["非手形"], ctrl: ["非手形"] };
  const hand: readonly Hover[] = entry.category === "image" ? ["pointer", "zoom-in"] : ["pointer"];
  return { plain: hand, cmd: hand, ctrl: ["非手形"] };
}
