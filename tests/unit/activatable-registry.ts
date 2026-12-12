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

/** 前缀命中范围内、但本身是**控件**（按钮）的手形选择器：ADR 0010 范围不含按钮。必须写理由；
 *  对账同样双向——条目在样式源里查不到即僵尸、扫到却没在这里也没在 REGISTRY 登记即漏登。 */
export const CONTROLS: readonly { selector: string; reason: string }[] = [
  { selector: ".lumir-hp-qc-x", reason: "composer 卡片的移除按钮（<button>），控件不是内容里的可激活元素" },
  { selector: ".lumir-hp-qc-at", reason: "composer 卡片的「@ 引用」按钮（<button>），控件不是内容里的可激活元素" },
];

// ---------------------------------------------------------------------------
// 面
// ---------------------------------------------------------------------------

export interface FaceInfo {
  label: string;
  /** 普查遍历的内容根（该面的内容 DOM）。 */
  contentRoot: string;
  /** 内容根里夹带的 chrome（复制钮 / 触发钮这类普通 UI 控件）：普查遍历时整棵跳过，不属于 ADR 0010 范围。 */
  chrome?: readonly string[];
}

export const FACES: Record<FaceId, FaceInfo> = {
  "editor-body": { label: "编辑器正文（含表格 cell）", contentRoot: ".editor-pane:not(:has(.lumir-harness)) .cm-content", chrome: [".lumir-block-trigger"] },
  "readonly-doc": { label: "vault 外只读文档", contentRoot: ".editor-pane:not(:has(.lumir-harness)) .cm-content", chrome: [".lumir-block-trigger"] },
  "frontmatter-box": { label: "frontmatter 属性盒", contentRoot: ".cm-lp-frontmatter-outer" },
  "table-snapshot": { label: "表格全屏快照（编辑器）", contentRoot: ".lumir-table-fs-snapshot" },
  "codeblock-fullscreen": { label: "代码块全屏", contentRoot: ".lumir-codeblock-fs-content" },
  "harness-body": { label: "harness 正文", contentRoot: ".lumir-hp-transcript .lumir-hp-msg-assistant .lumir-hp-body" },
  "harness-toolcard": { label: "harness 工具卡片", contentRoot: ".lumir-hp-transcript .lumir-hp-tool-row" },
  "harness-imagecard": { label: "harness 图片卡", contentRoot: ".lumir-hp-composer" },
  "harness-block-fullscreen": { label: "harness 块全屏（表格快照）", contentRoot: ".lumir-table-fs-snapshot" },
  "excerpt-card": { label: "摘录引用卡片", contentRoot: ".lumir-hp-transcript .lumir-hp-msg-user", chrome: [".lumir-hp-copy"] },
};

// ---------------------------------------------------------------------------
// 登记项
// ---------------------------------------------------------------------------

/** 一类可激活（或看似可激活）元素在某个面上的声明。 */
export interface ElementEntry {
  kind: "element";
  face: FaceId;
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
  /** 编辑优先：可编辑面上普通点击让给编辑，主动作移到替代手势（ADR 0010 第 3 条第一处差异）。 */
  editFirst: boolean;
  /** 替代手势（双击）的结果，仅 editFirst 的类别声明。 */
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

/** 快照里的 ↗︎ 类：Enter = 普通点击（菜单），⌘⏎ = ⌘-点击（直达）；⌥⏎ 不消费（快照没有 link.actions 入口）。 */
const SNAPSHOT_OUT: Record<Gesture, Outcome> = { ...READONLY_OUT, altEnter: "不激活" };

const SNAPSHOT_ANCHOR: Record<Gesture, Outcome> = {
  ...INERT,
  click: "提示",
  cmdClick: "提示",
  cmdEnter: "提示",
  enter: "提示",
};

export const REGISTRY: readonly RegistryEntry[] = [
  // ── 编辑器正文 ────────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "editor-body",
    element: "wikilink",
    selector: ".cm-lp-wikilink",
    probeText: "示例笔记二",
    cursorRules: [".cm-lp-wikilink"],
    gestures: EDITOR_INTERNAL,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, "tests/visual/scenes/unify-document-navigation-dec06.spec.ts", T.census],
    note: "应用内笔记：普通点击就地跟随（dirty 退回新标签由装配层裁）",
  },
  {
    kind: "element",
    face: "editor-body",
    element: "相对路径 md 链接",
    selector: ".cm-lp-link",
    probeText: "说明",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_INTERNAL,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, "tests/visual/scenes/unify-document-navigation-dec06.spec.ts", T.census],
    note: "应用内笔记，同 wikilink",
  },
  {
    kind: "element",
    face: "editor-body",
    element: "外链（含裸 URL / 角括号自动链接 / 链接定义行）",
    selector: ".cm-lp-link",
    probeText: "外链",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "↗︎ 类：普通点击弹菜单（裁决点 1 采纳方案 3）",
  },
  {
    kind: "element",
    face: "editor-body",
    element: "vault 内资产链接",
    selector: ".cm-lp-link",
    probeText: "手册",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "↗︎ 类：菜单项是「用默认应用打开」",
  },
  {
    kind: "element",
    face: "editor-body",
    element: "纯锚点链接",
    selector: ".cm-lp-link",
    probeText: "去小节",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_ANCHOR,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "锚点跳转落地前，跟随的结果是现有提示",
  },
  {
    kind: "element",
    face: "editor-body",
    element: "图片 / 附件（终态 <img>）",
    selector: ".cm-lp-image img",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    editFirst: true,
    dblClick: "查看",
    tests: ["tests/visual/scenes/m110-interaction.spec.ts", T.census],
    note: "编辑优先：放大查看移到双击；终态 <img> 的 mousedown 被拦（不把光标送进被替换的源码区间），单击实际不放光标也不激活；因此没有手形",
  },
  // ── vault 外只读文档 ──────────────────────────────────────────────────────
  {
    kind: "element",
    face: "readonly-doc",
    element: "wikilink（无解析基准）",
    selector: ".cm-lp-wikilink-inert",
    probeText: "某笔记",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "药丸是类别标识，点了不会动作，所以不带手形",
  },
  {
    kind: "element",
    face: "readonly-doc",
    element: "相对路径 md 链接（无解析基准）",
    selector: ".cm-lp-link-inert",
    probeText: "本地",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "链接色是类别标识，点了不会动作",
  },
  {
    kind: "element",
    face: "readonly-doc",
    element: "vault 内资产链接（无解析基准）",
    selector: ".cm-lp-link-inert",
    probeText: "资产",
    cursorRules: [],
    gestures: INERT,
    hover: NO_HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "同上",
  },
  {
    kind: "element",
    face: "readonly-doc",
    element: "外链",
    selector: ".cm-lp-link:not(.cm-lp-link-inert)",
    probeText: "站点",
    cursorRules: [".cm-lp-link"],
    gestures: EDITOR_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, T.census],
    note: "外链不需要 vault 上下文，仍可激活；菜单没有「编辑链接」项",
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
    element: "快照里的 wikilink",
    selector: ".cm-lp-wikilink",
    probeText: "示例笔记二",
    cursorRules: [".cm-lp-wikilink"],
    gestures: SNAPSHOT_INTERNAL,
    hover: HAND,
    editFirst: false,
    tests: [T.snapshot, T.census],
    note: "克隆带位置数据，遮罩根委托监听复用 link-follow 的同一份判定",
  },
  {
    kind: "element",
    face: "table-snapshot",
    element: "快照里的相对路径 md 链接",
    selector: ".cm-lp-link",
    probeText: "说明",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_INTERNAL,
    hover: HAND,
    editFirst: false,
    tests: [T.snapshot, T.census],
    note: "同 wikilink",
  },
  {
    kind: "element",
    face: "table-snapshot",
    element: "快照里的外链",
    selector: ".cm-lp-link",
    probeText: "外链",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.snapshot, T.census],
    note: "只读面：菜单没有「编辑链接」项",
  },
  {
    kind: "element",
    face: "table-snapshot",
    element: "快照里的 vault 内资产链接",
    selector: ".cm-lp-link",
    probeText: "手册",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.snapshot, T.census],
    note: "菜单项是「用默认应用打开」",
  },
  {
    kind: "element",
    face: "table-snapshot",
    element: "快照里的纯锚点链接",
    selector: ".cm-lp-link",
    probeText: "去小节",
    cursorRules: [".cm-lp-link"],
    gestures: SNAPSHOT_ANCHOR,
    hover: HAND,
    editFirst: false,
    tests: [T.snapshot, T.census],
    note: "结果为现有提示",
  },
  {
    kind: "element",
    face: "table-snapshot",
    element: "快照里的图片",
    selector: "img[data-lumir-act]",
    cursorRules: [".lumir-table-fs-snapshot img[data-lumir-act]"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", cmdEnter: "查看", enter: "查看" },
    hover: HAND,
    editFirst: false,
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
    element: "外链（标准链接 / 裸 URL / 角括号）",
    selector: "a.lumir-hp-link",
    cursorRules: [".lumir-hp-link"],
    gestures: READONLY_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.menu, T.harnessLink, T.census],
    note: "只读面：Enter / ⌥⏎ 弹菜单，⌘⏎ 与 ⌘-点击直达",
  },
  {
    kind: "element",
    face: "harness-body",
    element: "路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/other.md",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签", drag: "已开切到否则新标签" },
    hover: HAND,
    editFirst: false,
    tests: [T.pathLink, "tests/visual/scenes/m632-path-line-range-link.spec.ts", T.census],
    note: "harness 面板不属于任何文档标签：就地打开退为已开切到、未开新标签，⌘ 与普通同结果",
  },
  {
    kind: "element",
    face: "harness-body",
    element: "路径链接（目录）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "文件树定位", cmdClick: "文件树定位", cmdEnter: "文件树定位", enter: "文件树定位", drag: "文件树定位" },
    hover: HAND,
    editFirst: false,
    tests: [T.pathLink, T.census],
    note: "目录按文件树定位处理",
  },
  // ── harness 工具卡片 ──────────────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-toolcard",
    element: "工具卡片里的路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/other.md",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签", drag: "已开切到否则新标签" },
    hover: HAND,
    editFirst: false,
    tests: [T.pathLink, T.census],
    note: "与正文路径链接同一个出口",
  },
  // ── harness 图片卡 ────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-imagecard",
    element: "已加载的缩略图",
    selector: ".lumir-hp-qc-thumb[data-thumb-url]",
    cursorRules: [".lumir-hp-qc-thumb[data-thumb-url]"],
    gestures: { ...INERT, click: "查看", cmdClick: "查看", enter: "查看", ctrlClick: "查看", drag: "查看" },
    hover: { plain: "zoom-in", cmd: "zoom-in", ctrl: "zoom-in" },
    editFirst: false,
    tests: [T.imageCard, "tests/visual/scenes/m440-harness-image-card.spec.ts", T.census],
    note: "没有可编辑落点的面，单击即放大；⌘ 与普通同结果（规格未定义修饰键差异）",
  },
  // ── harness 块全屏（表格快照） ────────────────────────────────────────────
  {
    kind: "element",
    face: "harness-block-fullscreen",
    element: "快照里的外链",
    selector: "a.lumir-hp-link",
    cursorRules: [".lumir-hp-link"],
    gestures: SNAPSHOT_OUT,
    hover: HAND,
    editFirst: false,
    tests: [T.harnessSnapshot, T.census],
    note: "走面板正文同一对出口；克隆里的 href 已摘除",
  },
  {
    kind: "element",
    face: "harness-block-fullscreen",
    element: "快照里的路径链接（文件）",
    selector: ".lumir-hp-pathlink",
    probeText: "notes/other.md",
    probeExact: true,
    cursorRules: [".lumir-hp-pathlink"],
    gestures: { ...INERT, click: "已开切到否则新标签", cmdClick: "已开切到否则新标签", cmdEnter: "已开切到否则新标签", enter: "已开切到否则新标签", drag: "不激活" },
    hover: HAND,
    editFirst: false,
    tests: [T.harnessSnapshot, T.census],
    note: "先收遮罩再打开",
  },
  // ── 摘录引用卡片 ──────────────────────────────────────────────────────────
  {
    kind: "element",
    face: "excerpt-card",
    element: "摘录回指卡片（文件引用）",
    selector: ".lumir-hp-qcard:not(.lumir-hp-imgcard)",
    cursorRules: [".lumir-hp-qcard"],
    gestures: { ...INERT, click: "跳回", cmdClick: "跳回", cmdEnter: "跳回", enter: "跳回", altEnter: "跳回", ctrlClick: "跳回", drag: "跳回" },
    hover: { plain: "pointer", cmd: "pointer", ctrl: "pointer" },
    editFirst: false,
    tests: [T.excerpt, T.census],
    note: "主动作是跳回原文；⌘ 与普通同结果（规格未定义修饰键差异）",
  },
];
