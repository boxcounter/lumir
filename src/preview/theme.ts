// live preview 装饰层样式 —— 走 CM6 theme API（提案 Impact：不碰 src/style.css，vault 波持有）。
// 类名统一 cm-lp-* 前缀。
//
// 字体族引用一律走**编辑器作用域**的 token（change typography-and-zoom）：
// `--editor-font-family` / `--editor-mono-family`（声明在 src/style.css 的 :root，缺省分别引用
// 新 token 层的 --font-sans / --font-mono）。标题族随 `--font-display` 删除改 sans——标题不再是
// 另一个族，而是同族的**字重阶梯**（650）；shell（侧栏 / 标题栏 / modeline / 浮层）的规则仍引用
// shell 基线 token，「配置只影响编辑器」因此仍由 token 分层结构性保证。
//
// 取色一律走 token 层（值的唯一权威文本：docs/specs/design-tokens-v1.md）：旧 editorial token
//（--bg / --bg-2 / --bg-3 / --bg-nav / --bd-* / --dim / --callout-* / --selection-ink / --radius）
// 全部退役、不留别名。eink 的组件级覆盖（frontmatter 区白底黑框、wikilink 下划线降级、
// keyword 700）用 `:root[data-theme="eink"] & …` 形式的键表达——CM6 的 buildTheme 把键里的 `&`
// 替换成编辑器主题 class（`@codemirror/view` 的 buildTheme），因此这类选择器能穿透主题作用域。
//
// 字号一律用「阶梯值 ÷ 正文锚」的 em 比值：tokens 文档的字号阶梯（24/21/18/16/15/14/13.5/13/
// 12.5/12/11.5/11/10.5/10，heading-hierarchy-ramp 起 14 档）是**默认 15px 正文锚**下的绝对值。
// 两种写法：无对应 `--fs-*` token 的档位写 `calc(Nem / 15)`（em 相对父级内容字号，天然随
// `--editor-font-size` 缩放）；标题六级（h1–h6 有独立 token）写
// `calc(1em * var(--fs-hN) / var(--fs-body))`（typed arithmetic，token 单一来源）。
// 两者都既随 `--editor-font-size` 缩放（排版能力放大正文时编辑器内一切字号跟随），又在默认锚下
// **逐像素等于**阶梯值（写成 `0.8667em` 会落到 13.0005px，门禁断言只能退化成区间，那是把精度误差
// 留在制品里）。
// 标题那条的**分母 MUST NOT 写成 `var(--editor-font-size)`**（M299 的缺陷形态）：`1em` 量的正是
// 这个活值，约分后标题恒为绝对 px、正文放大它不动；分母要取固定的阶梯锚 `--fs-body`（详见下条
// 规则上方的说明）。
// 子元素上的字号（frontmatter 的 chip 在 13px 的值列里）按它自己的父级写 `calc(Nem / 父级px)`。
// 唯一例外是末尾标记——它挂在 `.cm-scroller` 上、不继承正文锚，故显式写
// `calc(var(--editor-font-size) * 0.8)`（backlog #31 的修复，见下）。

import { EditorView } from "@codemirror/view";
import { BINDING_MATCH_CLASS } from "../code-identifiers";
import type { EditorMode } from "../bindings/EditorMode";
import { DOC_TITLE_TOP_CLASS } from "./doc-title";
import { FRONTMATTER_HAS_TITLE_CLASS } from "./frontmatter";

export const markdownNowrapScrollportTheme = EditorView.theme({
  ".cm-content.cm-lp-reading-scrollport": {
    overflowX: "auto",
    clipPath: "inset(0 var(--sp-13))",
    "& .cm-line:not(.cm-lp-codeblock-line):not(:has(> br))::after": {
      content: '""',
      display: "inline-block",
      inlineSize: "44px",
    },
  },
  "&.lumir-md-nowrap-scrollport > .cm-scroller > .cm-layer": {
    inlineSize: "100%",
    overflow: "hidden",
    clipPath: "inset(0 calc(max(24px, calc((100% - var(--layout-doc-measure)) / 2)) + var(--sp-13)))",
    "& > *": { translate: "calc(1px * var(--lumir-md-layer-delta, 0))" },
  },
});

/** 代码块折行口径的内容级 class（M180，单一来源）：由 `src/editor.ts` 的 `wrapExtensions` 经
 *  `contentAttributes` 加到 `.cm-content` 上，本文件的样式按它们选择。两个 class 互斥，
 *  按 `editor.code_block_wrap` 取其中一个；它们与 CM 自己的 `cm-lineWrapping` 并列共存
 *  （contentAttributes 的 class 是拼接的），因此选择器带 `.cm-content` 前缀把
 *  `.cm-line.cm-lp-codeblock-line` 的口径从「继承 content」改为「按块类型覆盖」。 */
export const CODEBLOCK_NOWRAP_CLASS = "cm-lp-codeblock-nowrap";

/** 代码块折行为「开」时的内容级 class：`line_wrap = false` 时 `.cm-content` 是 `white-space: pre`，
 *  代码块要折行就得自己把它覆盖回来（否则「文件不折 / 代码块折」这条组合没有落点）。 */
export const CODEBLOCK_WRAP_CLASS = "cm-lp-codeblock-wrap";

/** 折行口径的出厂默认（M180；M247 起三项）：与 Rust `EditorConfig::default()` 的 `line_wrap` /
 *  `code_block_wrap` / `code_mode_line_wrap` 是同一语义的两份写值（`src-tauri/src/config.rs` 的
 *  `impl Default for EditorConfig` 是那边的真源）。配置到达前（启动早期）按这里的值跑；
 *  两侧各有单测钉住各自的默认值，改一处必须同步另一处（REVIEW.md 「同一语义两处真源」条）。
 *
 *  第三项是**出厂分叉**的落点（M247）：md 折（`true`）/ code 不折（`false`）。它**不跟随**
 *  `DEFAULT_LINE_WRAP`——跟随会让分叉随全局默认漂移。 */
export const DEFAULT_LINE_WRAP = true;
export const DEFAULT_CODE_BLOCK_WRAP = false;
export const DEFAULT_CODE_MODE_LINE_WRAP = false;

/** 折行口径（M180，D1 裁决 = 应用运行级）：一份值管全部会话，按会话模式取对应的轴。 */
export interface WrapSettings {
  /** md 模式正文行（`editor.line_wrap`）；对 code 模式无可观测效果。 */
  readonly lineWrap: boolean;
  /** md 模式的围栏 / 缩进代码块行（`editor.code_block_wrap`）；对 code 模式无可观测效果。 */
  readonly codeBlockWrap: boolean;
  /** code 模式正文行（`editor.code_mode_line_wrap`，M247）；对 md 模式无可观测效果。 */
  readonly codeModeLineWrap: boolean;
}

/** 折行口径的判定结果：两个正交轴各自的结论。 */
export interface WrapSpec {
  /** 正文行：是否装 CM 的 `EditorView.lineWrapping`（把 `.cm-content` 改成 break-spaces）。 */
  readonly lineWrapping: boolean;
  /** 代码块行：要装的内容级 class；`null` = 不装。 */
  readonly codeBlockClass: string | null;
}

/**
 * 「一元素一条规则」的唯一判定点（M180；M247 起正文行按模式分叉）：代码块行由 `codeBlockWrap`
 * 裁决、正文行由**该模式自己的**折行键裁决（md → `lineWrap`，code → `codeModeLineWrap`），
 * 各轴互不改写。判定与装配分开，是为了让各组合能被单测直接断言（装配扩展要 DOM，判定不要）；
 * `src/editor.ts` 的 `wrapExtensions` 据此装扩展。
 *
 * code 模式恒为 `null` 代码块层：围栏 / 缩进代码块只在 md live preview 里渲染，code 模式没有
 * 可作用的元素——装一个没有消费者的 class 就是假声明（REVIEW.md 「声明了却没有消费者」条）。
 */
export function wrapSpec(mode: EditorMode, settings: WrapSettings): WrapSpec {
  return {
    lineWrapping: mode === "md" ? settings.lineWrap : settings.codeModeLineWrap,
    codeBlockClass: mode !== "md" ? null : settings.codeBlockWrap ? CODEBLOCK_WRAP_CLASS : CODEBLOCK_NOWRAP_CLASS,
  };
}

/**
 * code 模式的「同一变量绑定匹配」底纹（M198，change code-variable-highlight）。
 *
 * 为什么是独立一份 theme 而不是塞进 `livePreviewTheme`：后者**只装在 md 分支**
 *（`src/editor.ts` 的 `modeExtensions`），而本能力按裁决点 4 只做 code 模式——塞进那边的规则
 * 在 code 模式下根本不落地（实现期实测：底纹计算样式读到 `rgba(0, 0, 0, 0)`）。
 *
 * 只加底纹、**不改字色**：code 模式的字色已被 token 着色占满，再改字色会让「这个字既是关键字
 * 又被点亮」糊在一起。取色只用 token 层的既有档位（零新增色值）。
 *
 * 为什么是 `--code-bg`（restyle R2b 的迁移决定）：底纹必须与同屏可能同时出现的三者计算样式都
 * 不同——原生选区（`--sel`）、搜索命中（`.cm-searchMatch` 的 `--accent-tint`）与**当前行底色**
 *（code 模式装了 `highlightActiveLine()`，本 change 起取 `--hover`；旧 token 层是 `--bg-2`）。
 * 旧 `--bg-3`（「比当前行底色再深一档的表面色」）在新 token 层没有第三个灰阶可对应：`--sel`
 * 与原生选区逐字同值（会直接违反「高亮呈现与生命周期」的三层可区分断言）、`--hover` 与当前行
 * 底色同值（M198 的原始缺陷形态）。`--code-bg` 是 code 模式里没有别的消费者的浅灰表面色，
 * 可见且与三者都不撞色。观感归 Alex 手感项。
 */
export const codeBindingTheme = EditorView.theme({
  [`.${BINDING_MATCH_CLASS}`]: { backgroundColor: "var(--code-bg)", borderRadius: "var(--r4)" },
});

// 代码 token 着色规则——code 模式与围栏侧的**唯一真源**（M376，backlog M220 建条的 (a) 修法）：
// 同一份规则对象由 codeTokenTheme（装进 code 模式编辑器，src/editor.ts 的 modeExtensions）与
// livePreviewTheme（围栏侧，下方原位 spread）各自消费——两份 theme 各自生成自己的作用域类，
// 规则文本逐字节同源（REVIEW.md 「同一语义两处真源」条：两侧 MUST NOT 各抄一份）。
// 色值**只**取自 tokens 文档的四个语法高亮 token（--tk-k/s/n/c）。六个 role 落四个 token：
// property（json/yaml 的键）与 type 归 keyword 同一色——键的语义是属性名，与「命名 / 关键字」
// 同族，新体系没有第 5 个色相可用。键与字符串值必须分色（JSON/YAML 的既有 requirement）：
// property 取 --tk-k、string 取 --tk-s，二者恒不同色；property 不带 keyword 的 600 字重，
// 键与关键字因此仍可辨。条目序即级联序（TOKEN_GROUPS 同序）：json 键同时带 string 与
// property 两类名，property 规则写在 string 之后，等特异性下靠后命中。
// eink（规则②）：keyword 字重升到 700，string / number / keyword 同为纯黑——对比由字重与
// 明度承担；comment 是 --tk-c 的灰（eink 值 #6e6e6e），与代码的明度差照旧成立。
const CODE_TOKEN_RULES = {
  ".cm-lp-tok-comment": { color: "var(--tk-c)" },
  ".cm-lp-tok-keyword": { color: "var(--tk-k)", fontWeight: "600" },
  ".cm-lp-tok-string": { color: "var(--tk-s)" },
  ".cm-lp-tok-literal": { color: "var(--tk-n)" },
  ".cm-lp-tok-property": { color: "var(--tk-k)" },
  ".cm-lp-tok-type": { color: "var(--tk-k)" },
  [`:root[data-theme="eink"] & .cm-lp-tok-keyword`]: { fontWeight: "700" },
};

/** code 模式编辑器的 token 着色 theme（M376）：code 模式不装 livePreviewTheme，这份 CSS
 *  须随 code 分支扩展进入编辑器，`.cm-lp-tok-*` 类名（codeHighlight 经 TagStyle.class 给出）
 *  才有颜色与字重。规则本体见上方 CODE_TOKEN_RULES（与围栏侧共用）。 */
export const codeTokenTheme = EditorView.theme(CODE_TOKEN_RULES);

export const livePreviewTheme = EditorView.theme({
  ".cm-editor": { color: "var(--text)", backgroundColor: "var(--content-bg)", fontFamily: "var(--editor-font-family)" },
  // M399（Alex 裁决）：空行不再有 `cm-lp-block-separator` 零高压制（原规则与此处的
  // callout/codeblock 邻接补高规则一并退场，livePreview.ts 已不再产出该类名）——
  // 空段落行恒以正常行高渲染、光标可见；段距 / 块距随空行恢复行高而变大，是裁决接受的代价。
  // 选中底色 / 选中前景 / 光标色**不在这里**：这三条的真源在 `src/editor.ts` 的 baseTheme
  // （两模式共用，M285 起以 `.cm-selectionBackground` 为唯一落点）。此前本文件里重复了一份同值
  // 声明，与 baseTheme 构成两处写入点（REVIEW.md 「同一语义两处真源」条），M285 一并收口。
  // 标题层级阶梯（change heading-hierarchy-ramp，稿 A 裁决 2026-09-25）：H1–H6 六级纯字号阶梯
  // 21/18/16/15/14/13，字重全档 650（字重不承担层级），零装饰（H6 的 italic 与 --text-2 退场——
  // italic 对 CJK 是伪斜体，颜色承担层级在 eink 下不成立）。字号经 token 取值：
  // `calc(1em * var(--fs-hN) / var(--fs-body))` = 阶梯值 ÷ **阶梯锚** × 1em，
  // 字号步进 / 配置字号变化时六级按同一比值随动（typed arithmetic，双引擎探针实证：
  // webkit + chromium 的 CSS.supports 与计算值都成立）。680 只许出现在 ≥21px 的字号上——
  // H1 21px 取 650 不触这条许可规则。负字距随字号递减（tokens 文档 §字距）：
  // -0.009/-0.007/-0.005/-0.004/-0.002/0em。
  // 标题行高：h1–h3 随正文 1.7（--lh-reading，定稿未给标题单设行高）；h4–h6 保持 --lh-ui
  //（阶梯修订只动字号/字重/字距与装饰退场，行高不在裁决面内）。
  //
  // **分母为什么是 --fs-body 而不是 --editor-font-size（M299，缺陷形态的 canonical 说明）**：
  // 选择器 `.cm-lp-hN` 挂在行上，`1em` 量的是父级 `.cm-content` 的字号，而那个字号就是
  // `--editor-font-size` 本身（src/editor.ts 的 baseTheme）。分母若也取这个**活值**，两条
  // 同一个数值自我约掉，`calc` 化简成常量 `var(--fs-hN)` ⇒ 标题恒为绝对 px，⌘= / ⌘− 只放大
  // 正文、标题纹丝不动，最终普通文本的字号大过标题（Alex 2026-10-01 报告，M299 实测读数：
  // 内容 15→17px 时六级仍为 21/18/16/15/14/13）。分母 MUST 是**固定的阶梯锚**——
  // 阶梯值 21/18/16/15/14/13 正是 15px 正文锚下的绝对值（tokens 文档 §2「字号阶梯 = 双锚点」），
  // `--fs-body` = 15px 就是这个锚。于是出厂锚下逐像素等于阶梯值，其余档位按「阶梯值 ÷ 锚」
  // 这同一比值随动（spec editor-live-preview「六级标题 SHALL 按上表同一比值随动」）。
  // 注：这里引用 `--fs-body` 是**作归一化分母**，不是把 `--fs-h4` 定义成它的别名——后者
  //（token 层的跨语义引用）才是 spec 禁止的形态，六级 token 本身仍是各自独立的字面值。
  ".cm-lp-h1": { fontSize: "calc(1em * var(--fs-h1) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-reading)", letterSpacing: "-0.009em" },
  ".cm-lp-h2": { fontSize: "calc(1em * var(--fs-h2) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-reading)", letterSpacing: "-0.007em" },
  ".cm-lp-h3": { fontSize: "calc(1em * var(--fs-h3) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-reading)", letterSpacing: "-0.005em" },
  ".cm-lp-h4": { fontSize: "calc(1em * var(--fs-h4) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-ui)", letterSpacing: "-0.004em" },
  ".cm-lp-h5": { fontSize: "calc(1em * var(--fs-h5) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-ui)", letterSpacing: "-0.002em" },
  ".cm-lp-h6": { fontSize: "calc(1em * var(--fs-h6) / var(--fs-body))", fontWeight: "650", lineHeight: "var(--lh-ui)" },

  // 段落左对齐（M216 gap 表 §2.3 #9：定稿是 ragged right，justify + hyphens 是反向偏差）。
  // 段落与列表的纵向 padding 唯一写入者是 block-geometry.ts；这里只保留排版与横向几何。
  // frontmatter 的「被选区覆盖」选中态（`cm-lp-frontmatter-selected` 三条样式）随
  // cursor-visibility-oct23 删除：显露判据改为严格重叠后，widget 在选区触及块时就撤下，
  // 选中态不可达（REVIEW.md「值或开关声明了却没有消费者」条）。
  // 正文强调取 UA 的 700：定稿原型对 .doc-body 内的 <strong> 没有覆盖规则（仍是 UA 的粗体），
  // 故保持 700——650 是标题档、550/600 是「强调不粗」与「半粗」档，都不对应正文强调。
  ".cm-lp-strong": { fontWeight: "700" },
  ".cm-lp-em": { fontStyle: "italic" },
  ".cm-lp-strike": { textDecoration: "line-through" },

  // 引用块（tokens 文档：引用 = 2px 竖线 + text-2；竖线取结构档 --border）。
  // 选择器必须双类 `.cm-line.cm-lp-quote-line`（0,2,0）：CM baseTheme 的
  // `.cm-line { padding: 0 }` 与单类选择器同特异性且注入更晚，会把 paddingLeft
  // 压回 0（backlog:385 登记的实踩；定稿出处 index.html:293-296 的
  // `padding: 2px 0 2px 14px`）。
  // 内距经 `--lp-quote-inset` 写出（change fix-quote-list-indent-dec08）：它是「容器内容内距」
  // 的单一写值，本行的 paddingLeft 与容器内列表行的 `padding-inline-start`（下方
  // `.cm-lp-list-line`）都读它——容器内的列表几何 = 顶层列表几何平移这一内距。callout
  // 行写自己的值（同名变量、同特异性、规则在后 ⇒ 引用内 callout 取 callout 的内距，与
  // paddingLeft 的胜出方一致）。顶层行不带这个变量（fallback 0）。
  ".cm-line.cm-lp-quote-line": {
    borderLeft: "var(--lp-quote-bar) solid var(--lp-inner-bar-quote)",
    "--lp-quote-inset": "var(--lp-inset-quote)",
    paddingLeft: "var(--lp-quote-inset)",
    color: "var(--text-2)",
  },

  // 引用 / callout 的几何与色值单一写值（change fix-quote-nesting-layout-dec08）：竖线宽、每类容器的
  // 内距、callout 五族的色条 / 底色都只在这里写一次——最内层行盒（上方 quote-line / 下方 callout-line
  // 与 fam 类）与嵌套时的外层竖线（下方 `.cm-lp-quote-nest`，livePreview.ts 的 quoteLineDecoration
  // 只引用这些变量名）读同一份。挂在 `.cm-content`：变量在这里代换，`:root` 上覆写 token
  // （m293 的归属探针）照样跟随。
  // callout 正文字号的单一写值（co-body 13px，见下方 callout 行）：挂在编辑器根上，列表层的行首空白量具（在
  // scrollDOM 里、不在 .cm-content 里）也按它量 callout 字号下的空白自然宽（change show-quote-leading-whitespace-dec13）。
  // em 在使用处代换：callout 行取父级正文字号的 13/15，与修订前逐值相同。
  "&": { "--lp-callout-font-size": "calc(13em / 15)" },
  ".cm-content": {
    "--lp-quote-bar": "2px",
    "--lp-inset-quote": "var(--sp-7)",
    "--lp-inset-callout": "var(--sp-6)",
    // 普通引用的竖线色，按「是否最内层」分两档（取用点只有 livePreview.ts 的 quoteLineDecoration
    // 里的 barColor 与上方 quote-line 的边框，后者恒是最内层）。候选 A（推荐，HTML 嵌套 blockquote /
    // harness pane 同口径）：两档同为 `--border`；候选 B：外层退到 `--border-soft`。两个候选只差
    // `--lp-outer-bar-quote` 一个值（前后对照见 change 的 design.md）。
    "--lp-inner-bar-quote": "var(--border)",
    "--lp-outer-bar-quote": "var(--border)",
    "--lp-callout-bar-info": "var(--accent)",
    "--lp-callout-bar-ok": "var(--ok)",
    "--lp-callout-bar-pending": "var(--pending)",
    "--lp-callout-bar-danger": "var(--danger)",
    "--lp-callout-bar-neutral": "var(--text-3)",
    "--lp-callout-tint-info": "var(--accent-tint)",
    "--lp-callout-tint-ok": "var(--ok-tint)",
    "--lp-callout-tint-pending": "var(--pending-tint)",
    "--lp-callout-tint-danger": "var(--danger-tint)",
    "--lp-callout-tint-neutral": "var(--agent-bg)",
  },
  // eink：色条全黑、底色落回正文面（规则①⑤；归位口径见下方 callout 段的 M293 / M294 注释）。
  [`:root[data-theme="eink"] & .cm-content`]: {
    "--lp-callout-bar-info": "var(--border)",
    "--lp-callout-bar-ok": "var(--border)",
    "--lp-callout-bar-pending": "var(--border)",
    "--lp-callout-bar-danger": "var(--border)",
    "--lp-callout-bar-neutral": "var(--border)",
    "--lp-callout-tint-info": "var(--content-bg)",
    "--lp-callout-tint-ok": "var(--content-bg)",
    "--lp-callout-tint-pending": "var(--content-bg)",
    "--lp-callout-tint-danger": "var(--content-bg)",
    "--lp-callout-tint-neutral": "var(--content-bg)",
  },
  // 嵌套 / 列表项内的引用行（container chain 有外层）：行盒整体右移到最内层竖线的 x
  // （`--lp-quote-margin`，由 livePreview 按链合成），外层竖线与外层 callout 底色画在行盒左侧
  // 让出的 margin 区里（`::before` 的背景层；定位祖先是行自身，left 再退一条竖线宽——绝对
  // 定位的包含块是 padding 盒，不含行盒自己的 border-left）。单层顶层引用不带这个类，几何与
  // 像素逐值不变。最内层是普通引用、外层有 callout 时行盒取该 callout 的底色（`--lp-quote-bg`）。
  ".cm-line.cm-lp-quote-nest": { marginLeft: "var(--lp-quote-margin)", position: "relative" },
  ".cm-line.cm-lp-quote-nest::before": {
    content: '""',
    position: "absolute",
    top: "0",
    bottom: "0",
    left: "calc(-1 * (var(--lp-quote-margin) + var(--lp-quote-bar)))",
    width: "var(--lp-quote-margin)",
    backgroundImage: "var(--lp-quote-layers, none)",
    backgroundPosition: "var(--lp-quote-layer-pos, 0 0)",
    backgroundSize: "var(--lp-quote-layer-size, auto)",
    backgroundRepeat: "no-repeat",
  },
  ".cm-line.cm-lp-quote-line.cm-lp-quote-nest": { backgroundColor: "var(--lp-quote-bg, transparent)" },
  // 容器里的块级结构（change fix-container-block-geometry-dec09）：代码块 / 表格 / 块级公式外面包一层
  // BlockWrapper（livePreview.ts 的 containerBlockWrappers，rank 30 = 最外）。块盒左缘 = 最内层
  // 内容左缘（padding-left = `--lp-block-left`，与行装饰同一份 chainColumns），横滚容器与表格
  // grid 的可用宽度随之收窄；每层竖线 / callout 底色画在包装的 ::before 里，与上下文的引用行同 x、
  // 同色。::before（callout 底色）取 z-index -5：低于代码块底板（-4 / -3）与选区层（-2）；::after
  // （竖线）取 -1，在选区层之上。包装本身只定位、不建层叠上下文（MUST NOT isolation：代码块底板要
  // 留在选区层之下，见 style.css 的 M288 说明）。
  ".cm-lp-container-block": { position: "relative", paddingInlineStart: "var(--lp-block-left)" },
  ".cm-lp-container-block::before": {
    content: '""',
    position: "absolute",
    inset: "0",
    zIndex: "-5",
    pointerEvents: "none",
    backgroundImage: "var(--lp-quote-layers, none)",
    backgroundPosition: "var(--lp-quote-layer-pos, 0 0)",
    backgroundSize: "var(--lp-quote-layer-size, auto)",
    backgroundRepeat: "no-repeat",
  },
  // 竖线另起一层（评审 r1 P3-1）：z-index -1 在选区层（-2）之上、正文之下——选区跨过块时块旁竖线与
  // 段落行的边框竖线一样可见。只画竖线（窄条），不画底色，因此不会盖住选区带的块内部分。
  ".cm-lp-container-block::after": {
    content: '""',
    position: "absolute",
    inset: "0",
    zIndex: "-1",
    pointerEvents: "none",
    backgroundImage: "var(--lp-block-bars, none)",
    backgroundPosition: "var(--lp-block-bar-pos, 0 0)",
    backgroundSize: "var(--lp-block-bar-size, auto)",
    backgroundRepeat: "no-repeat",
  },
  // 块内的行：竖线与内距交给块级包装，行只保留引用 / callout 的文字色与字号档（与顶层同一块的
  // 行几何逐值相同）。(0,3,0) 压过 quote-line / callout-line / fam 类的竖线、内距与底色。
  ".cm-content .cm-line.cm-lp-quote-inblock": {
    borderLeftWidth: "0",
    paddingLeft: "0",
    paddingRight: "0",
    backgroundColor: "transparent",
  },
  // 引用起于列表项首行（`- > 引文` / `1. > 引文`，评审 r1 P2-1）：marker 必须留在兄弟项的 marker 列，
  // 行盒不整体平移过 marker。自层（该项所在容器）的竖线 / 底色由 `--lp-own-*` 给出（项在顶层时为空），
  // 项内各层的竖线与底色画在 `::before` 里、覆盖整个行盒（`isolation` + `z-index: -1`：画在行盒
  // 自己的底色之上、正文之下）；正文起点 = 列表行内距 + `--lp-quote-after-marker`（项内各层
  // 「竖线 + 内距」），marker 盒右侧让出同样的宽度，软折行的续行因此与下一行的引用正文同列。
  // 这一行保持列表行的字号（callout 正文的 13px 档不施加在 marker 行上）。
  ".cm-line.cm-lp-list-line.cm-lp-quote-markerline": {
    paddingInlineStart: "calc(var(--lp-quote-inset, 0px) + var(--lp-list-body) + var(--lp-quote-after-marker, 0px))",
    borderLeft: "var(--lp-own-bar-w, 0px) solid var(--lp-own-bar-c, transparent)",
    backgroundColor: "var(--lp-own-bg, transparent)",
    fontSize: "1em",
    isolation: "isolate",
  },
  ".cm-line.cm-lp-list-first.cm-lp-quote-markerline": { textIndent: "calc(-1 * (var(--lp-list-marker) + var(--lp-quote-after-marker, 0px)))" },
  ".cm-lp-quote-markerline .cm-lp-list-marker": { marginInlineEnd: "var(--lp-quote-after-marker, 0px)" },
  ".cm-line.cm-lp-quote-markerline::before": {
    left: "calc(-1 * (var(--lp-quote-margin) + var(--lp-own-bar-w, 0px)))",
    width: "auto",
    right: "0",
    zIndex: "-1",
  },

  // callout（Obsidian [!type]，M109；13 类 → 五族语义色，restyle R2b 的 D2 收敛）：
  // 族归属的单一来源是 callout.ts 的 CALLOUT_TYPES，行装饰按族带 `cm-lp-callout-fam-<族>`
  // 类（livePreview），族 → 色条 / 底色 / 类型标签色的映射只在本块——底色直接取族 tint token，
  // 没有运行期混色（旧口径的混色表达式随 callout 收敛一并退场）。
  // 形态取自定稿（design/prototypes/direction-c 屏 6）：2px 左色条 + 族 tint 底色 +
  // 标题行（类型标签 12.5px/650 族色 + 自定义标题 13px/550 正文色），右侧圆角 r6，
  // 首/末行各补一侧内边距。**不引入图标**（v1.2）：同族类型只靠标题行文字区分。
  // eink：语义色全 #000、tint 全 transparent（规则①）——底色自然落回 `--content-bg` = 白；
  // 灰族的色条取的是 `--text-3`（eink 下是灰），按「色条全黑」的口径在 `.cm-content` 的 eink 变量块里改黑。
  ".cm-line.cm-lp-callout-line": {
    borderLeft: "var(--lp-quote-bar) solid var(--lp-callout-bar-neutral)",
    // 定稿 co padding `6px 12px 7px`（index.html:652）：左右各 12，上下由首/末行补。
    // 左内距经 `--lp-quote-inset` 写出（见上方引用块注释）：callout 内的列表行同读这一值。
    "--lp-quote-inset": "var(--lp-inset-callout)",
    paddingLeft: "var(--lp-quote-inset)",
    paddingRight: "var(--sp-6)",
    // co-body 13px（index.html:656）：callout 正文比正文面小一档，行内子元素的字号
    // 按父级 13px 折算（见下方 .cm-lp-inline-code 的补偿与本文件的折算约定）。
    fontSize: "var(--lp-callout-font-size)",
    // callout 正文必须是正文色（M110，M109 review 边角 2）：引用内嵌 callout 的行只带最内层
    // 的 callout 类（fix-quote-nesting-layout-dec08 起外层不再叠 quote-line），这里仍显式写正文色。
    color: "var(--text)",
  },
  // 族 → 色条 / 底色的取值在上方 `.cm-content` 的 `--lp-callout-{bar,tint}-<族>`（含 eink 档），
  // 这里只按族类名选用（嵌套时外层 callout 的竖线与底色读同一组变量）。
  ".cm-line.cm-lp-callout-fam-info": { borderLeftColor: "var(--lp-callout-bar-info)", backgroundColor: "var(--lp-callout-tint-info)" },
  ".cm-line.cm-lp-callout-fam-ok": { borderLeftColor: "var(--lp-callout-bar-ok)", backgroundColor: "var(--lp-callout-tint-ok)" },
  ".cm-line.cm-lp-callout-fam-pending": { borderLeftColor: "var(--lp-callout-bar-pending)", backgroundColor: "var(--lp-callout-tint-pending)" },
  ".cm-line.cm-lp-callout-fam-danger": { borderLeftColor: "var(--lp-callout-bar-danger)", backgroundColor: "var(--lp-callout-tint-danger)" },
  ".cm-line.cm-lp-callout-fam-neutral": { borderLeftColor: "var(--lp-callout-bar-neutral)", backgroundColor: "var(--lp-callout-tint-neutral)" },
  ".cm-lp-callout-fam-info .cm-lp-callout-type": { color: "var(--accent)" },
  ".cm-lp-callout-fam-ok .cm-lp-callout-type": { color: "var(--ok)" },
  ".cm-lp-callout-fam-pending .cm-lp-callout-type": { color: "var(--pending)" },
  ".cm-lp-callout-fam-danger .cm-lp-callout-type": { color: "var(--danger)" },
  ".cm-lp-callout-fam-neutral .cm-lp-callout-type": { color: "var(--text-3)" },
  // eink：色条全黑（规则①——五族语义色在该档同值 `#000`，灰族否则会留在 `--text-3` 的灰上）；
  // 落点是上方 `.cm-content` 的 eink 变量块（fix-quote-nesting-layout-dec08 起由行级覆盖改为变量）。
  // 色条色按 M293 归位到 `--border`（角色归位：它是这一行的**边框**；与字面值 `#000` 逐值相同，
  // M291 r3 对触发钮的「框 → --border」是同一口径）。底色（规则⑤ 的**白底**半边）按 M294 归位到
  // `--content-bg`：tint 在本档全退场 ⇒ 底色 = 正文面（tokens 文档 §callout 语义收敛 规则 3 的
  // 既有口径，不是新取的值）；归位前的字面值 `#fff` 与它在本档同值，**逐值不变**。
  // 类型标签在 eink 取**正文色**（M294 归位）：角色是「五族合一后的统一前景」，不是族色——
  // 五族的族色分散在 `--accent` / `--ok` / `--pending` / `--danger` / `--text-3` 上，没有一个
  // token 能代表五族；且规则② 之后 eink 的颜色不承担信息，标签靠文案区分。归位前的字面值
  // `#000` 与它在本档同值，**逐值不变**（M291 r3 把触发钮静止态的 `color` 归到 `--text`，
  // 本处同一口径）。
  [`:root[data-theme="eink"] & .cm-lp-callout-type`]: { color: "var(--text)" },
  ".cm-line.cm-lp-callout-first": { borderRadius: "0 var(--r6) 0 0", paddingTop: "var(--sp-3)" },
  // 定稿 co padding 下侧 7px（index.html:652，sp 阶梯无 7px 档，写字面值）。
  ".cm-line.cm-lp-callout-last": { borderRadius: "0 0 var(--r6) 0", paddingBottom: "7px" },
  // 类型标签（callout.ts 的 CalloutLabelWidget）：**双段恒在场**（M216 gap 表 §2.3 #7，
  // 定稿 index.html:927-943 实例 + tokens:335-337）——中文类型标签（12.5px/650 族色，
  // .co-type）+ 英文类型名（13px/550 正文色，.co-title），eink 下五族合一后这是唯一的
  // 类型区分手段。父行是 13px 档，两段按父级折算。
  ".cm-lp-callout-type": {
    display: "inline-flex",
    // inline-flex 自成格式化上下文、继承 text-indent：callout 起于列表项首行时行上的负悬挂缩进
    // 会把标签内容拉回 marker 上（评审 r1 P2-1 的 callout 形态）。与 .cm-lp-list-marker 同法归零。
    textIndent: "0",
    alignItems: "baseline",
    gap: "var(--sp-4)",
    marginRight: "var(--sp-4)",
    userSelect: "none",
  },
  ".cm-lp-callout-type-zh": { fontSize: "calc(12.5em / 13)", fontWeight: "650" },
  ".cm-lp-callout-type-en": { fontSize: "1em", fontWeight: "550", color: "var(--text)" },
  // 自定义标题：13px/550 正文色（父行 13px → 1em），与英文类型名同档同行。
  ".cm-lp-callout-title": { fontSize: "1em", fontWeight: "550", color: "var(--text)" },
  // 行内 code 在 callout 正文里按父级 13px 折算回阶梯的 13px（折算约定见文件头注释）。
  ".cm-line.cm-lp-callout-line .cm-lp-inline-code": { fontSize: "calc(13em / 13)" },
  // （M399：此处原有的「相邻 callout / 代码块的空行补高」规则已随 0 高分隔模型一并退场，
  //  见本文件顶部 `.cm-editor` 规则下的注。）

  // 代码块（tokens 文档 §字号阶梯「12（doc-meta·代码块·文件路径）」+ §行高「1.55」）：
  // 代码文字 mono 12px/1.55（em 比值 12 ÷ 正文锚 15 = .8），行区带 --code-bg。
  // 行区带的**主要落点是 src/style.css 的 `.cm-lp-codeblock-scroll::after`**（M288）：行背景是
  // in-flow 块的背景，会整块盖住 drawSelection 画在负 z-index 层上的选区。这里的 `backgroundColor`
  // 因此只服务三类场合，且都由 `:has()` 的让位判据保证不与容器那份叠色：
  //   · 代码块折行档（`editor.code_block_wrap: true`，没有横滚容器）；
  //   · 容器比行装饰晚一两帧出现的那一拍（兜底，避免「没有底色的代码块」）；
  //   · 全屏浮层的行（`.lumir-codeblock-fs-content` 的用户，浮层没有选区层，形态逐像素不变）。
  // eink 的白底黑框在横滚容器那一半（src/style.css），此处只管行。
  ".cm-line.cm-lp-codeblock-line": {
    backgroundColor: "var(--code-bg)",
    fontFamily: "var(--editor-mono-family)",
    fontSize: ".8em",
    lineHeight: "var(--lh-code)",
  },
  // 头部条（定稿原型屏 4 的 `.cb-head`）：块的**首行围栏**当头部条排——10.5px（零号档）、
  // 提示档文字色、正字距（tokens 文档 §字距：正字距给大写小标签档，头部条的语言标记同档）。
  // 围栏行是源码：spec 要求「围栏代码块的分隔行与源码保持可选中的原文」，因此这里只改排版
  // 档位、不隐藏任何字符——把语言标记（```js）提到头部条位置读，而不是另造一个 DOM 元素
  // （另造会把同一信息说两遍，且要动块级 widget 的测量路径）。缩进代码块没有围栏行，
  // 也就没有头部条；类名由 livePreview 按「块的首行」加。
  ".cm-line.cm-lp-codeblock-head": {
    fontSize: ".7em",
    letterSpacing: ".03em",
    color: "var(--text-3)",
    paddingBottom: "var(--sp-1)",
  },
  // 代码块折行口径（M180，一元素一条规则）：围栏 / 缩进代码块行由 editor.code_block_wrap
  // 裁决、与 editor.line_wrap 无关，故两个内容级 class 由 editor.ts 的 wrapExtensions 经
  // contentAttributes 加到 .cm-content 上（与 CM 自己的 cm-lineWrapping 并列共存）。
  // 选择器带 .cm-content 前缀（0,3,0）压过基础主题的 .cm-lineWrapping（0,2,0）——
  // 「不折行」要把继承下来的 break-spaces / overflow-wrap:anywhere 一起压回 pre / normal，
  // 只改 white-space 不够（overflow-wrap 是继承属性，会把 pre 的长行再切碎）。
  [`:is(.cm-content, .lumir-codeblock-fs-content).${CODEBLOCK_NOWRAP_CLASS} .cm-line.cm-lp-codeblock-line`]: {
    whiteSpace: "pre",
    wordBreak: "normal",
    overflowWrap: "normal",
  },
  // 「文件不折行 + 代码块折行」这条组合的落点：.cm-content 落回 white-space: pre 时，
  // 代码块要自己把折行口径覆盖回来。
  // M277 起选择器用 `:is(.cm-content, .lumir-codeblock-fs-content)`：代码块全屏浮层的内容容器
  // 也带同一个折行 class，让**同一份规则值**在两处命中（浮层 MUST NOT 另写一套折行规则——
  // REVIEW.md 「同一语义两处真源」条）。浮层脱离编辑器根，靠 overlay-scope 的主题 scope 镜像让本规则的前缀
  // （生成类）重新成立，因此这里的 `.cm-lp-codeblock-fs-content` 分支也必须是**后代选择器**。
  [`:is(.cm-content, .lumir-codeblock-fs-content).${CODEBLOCK_WRAP_CLASS} .cm-line.cm-lp-codeblock-line`]: {
    whiteSpace: "break-spaces",
    wordBreak: "break-word",
    overflowWrap: "anywhere",
  },
  // 代码块 token 着色（M138 起类名由 preview/code.ts 出；M376 起规则本体上移到
  //  CODE_TOKEN_RULES 与 code 模式共用一份真源，此处原位 spread，逐字节不变）。
  ...CODE_TOKEN_RULES,
  // 分隔线（M138）：源码被 replace widget 顶掉，横线本体是 0 高 inline-block，
  // 垂直位置靠 vertical-align 定，纵向留白走行 padding（CM 测量的行高不含 margin）。
  // 发丝线取**层次档** --border-soft（tokens 文档 §border 两档：hr / td 底线 / 区块内部分隔
  // 归层次档，结构档留给窗口分区与引用块竖线）；定稿的 hr 外距 20px（--sp-9，
  // index.html:247 `margin: 20px 0`），由上下各 --sp-9 的行 padding 承载。
  ".cm-line.cm-lp-hr-line": { paddingBlock: "var(--sp-9)" },
  ".cm-lp-hr": {
    display: "inline-block",
    inlineSize: "100%",
    blockSize: "0",
    margin: "0",
    border: "0",
    borderTop: "1px solid var(--border-soft)",
    verticalAlign: "middle",
  },
  ".cm-lp-inline-code": {
    backgroundColor: "var(--code-bg)",
    fontFamily: "var(--editor-mono-family)",
    borderRadius: "var(--r5)",
    // 行内补偿（tokens 文档 §收敛规则 3 点名的「wl padding 1px 5px」同组数值）：与 wikilink
    // 药丸同一组内边距，对齐 CJK 行腹，不进间距阶梯。
    padding: "1.5px 5px",
    fontSize: "calc(13em / 15)",
  },
  // 选中态药丸（M295，Alex 2026-09-29 裁决「选中的药丸 = 选区带的一部分」，真源
  // docs/specs/design-tokens-v1.md §编辑器选区带）：被选区盖住的那一段底色换挡到 `--sel-band`，
  // 让带在药丸处**连成一片**。选换挡而不是「让位（transparent）」是几何决定的：带矩形按文档位置
  // 算、边界落在**文本盒**上（实测带 464..777 vs 药丸盒 459..782），让位会在药丸两端各露 5px
  // 纸色缺口。零新增色、不动明度梯队（既有档位 `--sel-band` 的第二处消费者）。
  // 分段与「零几何位移」的依据在 src/preview/livePreview.ts 的 pushInlineCodeMarks。
  ".cm-lp-inline-code-sel": { backgroundColor: "var(--sel-band)" },
  // 拆段的内边距 / 圆角按**位置**归零：不落在药丸左端的段去掉左侧，不落在右端的去掉右侧。
  // 这两条是本 mission 唯一的几何相关声明——它们的职责正是「让拆段后的几何与拆前逐值相同」。
  ".cm-lp-inline-code-flat-left": {
    paddingLeft: "0",
    borderTopLeftRadius: "0",
    borderBottomLeftRadius: "0",
  },
  ".cm-lp-inline-code-flat-right": {
    paddingRight: "0",
    borderTopRightRadius: "0",
    borderBottomRightRadius: "0",
  },

  // 列表（标记测量机制不动，换族与逐级递减的字号档）：标记在正文字族（sans）下右对齐到
  // 正文起点，悬挂缩进由 lists.ts 测量的 `--lp-list-*` 像素值驱动。定稿列表标记体系
  //（index.html:249-277）：ul L1 `–` / L2+ `◦`、ol 显示编号按 CommonMark（各组取自身首项
  // 源码数字起算、组内递增，生成逻辑在 lists.ts；change change-commonmark-ordered-list-display-dec02）、
  // 标记族 sans（原型 ::before 继承 .doc-body 的正文族）、
  // 字号逐级递减 13.5 / 13 / 12.5（深度 >3 同第三档）。族与三档字号比值与 lists.ts 的
  // canvas 测量是同一组写值的两个落点：改一处必须改另一处（那边注释里互相指向）。
  // 内容列 = 容器内距 + 本组 `--lp-list-body`（change fix-quote-list-indent-dec08）：本规则与
  // 引用 / callout 行的 paddingLeft 同特异性、注入在后，整条覆盖它们的内距——此前容器内的
  // 列表行因此丢掉内距，marker 贴着竖线、与顶层 marker 同 x（Alex 2026-12-08 报告）。顶层行
  // 没有 `--lp-quote-inset`，fallback 0，几何逐值不变。
  ".cm-line.cm-lp-list-line": { paddingInlineStart: "calc(var(--lp-quote-inset, 0px) + var(--lp-list-body))", textIndent: "0" },
  ".cm-line.cm-lp-list-first": { textIndent: "calc(-1 * var(--lp-list-marker))" },
  // 项内段落行（docs/specs/lists.md L1，change show-list-leading-whitespace-dec12）：行首空白可见，
  // 每个空白字符按自然宽排版、两侧由 `.cm-lp-ws-gap` 定宽间隙补足列宽；行级「内距 + 负首行缩进」悬挂，软折行屏行落在 X(c)。
  ".cm-line.cm-lp-list-ws": { paddingInlineStart: "calc(var(--lp-quote-inset, 0px) + var(--lp-ws-indent))", textIndent: "calc(-1 * var(--lp-ws-indent))" },
  // 行首空白字符旁的定宽间隙（零高、不可编辑，不改变行高）；tab 自身宽度归零后由间隙补足。
  ".cm-lp-ws-gap": { display: "inline-block", height: "0", verticalAlign: "baseline", textIndent: "0" },
  ".cm-lp-ws-tab": { tabSize: "0" },
  // 容器链行的列带（change show-quote-leading-whitespace-dec13）：列表项里的引用行与 lazy 续行，项缩进是可见文本、
  // 由间隙补到项正文列，引用带由 `>` 前的定宽间隙承担；负首行缩进 = 本行 margin + 竖线 + 内距，把首屏行拉回容器
  // 左缘（行盒几何与竖线不动，软折行屏行仍落在内容左缘）。叠在列表 ws 行上时再加 X(c)。
  ".cm-line.cm-lp-quote-pull": { textIndent: "calc(-1 * (var(--lp-quote-margin, 0px) + var(--lp-quote-bar) + var(--lp-quote-inset, 0px)))" },
  ".cm-line.cm-lp-list-ws.cm-lp-quote-pull": { textIndent: "calc(-1 * (var(--lp-ws-indent) + var(--lp-quote-margin, 0px) + var(--lp-quote-bar) + var(--lp-quote-inset, 0px)))" },
  ".cm-lp-list-marker": { display: "inline-flex", inlineSize: "var(--lp-list-marker)", boxSizing: "border-box", paddingInlineEnd: "1ch", justifyContent: "flex-end", gap: ".5ch", textIndent: "0", whiteSpace: "pre", color: "var(--text-3)", fontFamily: "var(--editor-font-family)", fontVariantNumeric: "tabular-nums" },
  ".cm-lp-list-marker-d1": { fontSize: "calc(13.5em / 15)" },
  ".cm-lp-list-marker-d2": { fontSize: "calc(13em / 15)" },
  ".cm-lp-list-marker-d3": { fontSize: "calc(12.5em / 15)" },
  ".cm-lp-task-marker": { fontFamily: "var(--editor-mono-family)" },

  // doc-title / doc-meta 块（M218 A1，定稿全 12 张内容屏都含此块，M216 gap 表 §2.2 缺失项）：
  // 24px/680/1.28/-0.012em 标题 + 12px text-3 meta 行（路径 · 行数 · 修改时间，
  // tabular-nums），位置 = fm 区之后正文之前（原型 index.html:238-239 CSS +
  // :871-877 实例 + NOTES.md:45；tokens 锚点 docs/specs/design-tokens-v1.md:124-141）。
  // 两种挂载机制（M222，见 doc-title.ts 文件头）：有 fm 折叠进 fm widget 的 outer、
  // 无 fm 是 scroller 级节点。纵向间距全走 padding（CM 测 widget 高度不含 margin，
  // 同 frontmatter 的 M110 教训）：meta 行与正文之间的 20px 是定稿
  // `.doc-body { margin-top: 20px }`（index.html:241）。
  ".cm-lp-doc-title-outer": { paddingBottom: "var(--sp-9)" },
  ".cm-lp-doc-title": {
    fontSize: "calc(24em / 15)",
    fontWeight: "680",
    lineHeight: "var(--lh-title)",
    letterSpacing: "-0.012em",
  },
  ".cm-lp-doc-meta": {
    display: "flex",
    alignItems: "center",
    gap: "var(--sp-3)",
    marginTop: "7px",
    fontSize: "calc(12em / 15)",
    color: "var(--text-3)",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-lp-doc-meta-sep": { color: "var(--border)" },

  // document-top 落点（无 fm，M222 劈叉修复）：doc-title 是 `.cm-scroller` 的首个子元素
  //（grid 第 2 列第 1 行），正文行下移到第 2 行。机制与不变量见 doc-title.ts 文件头——这里只承载几何：
  // - 行尺寸：title 行 max-content、正文行 `minmax(max-content, 1fr)`——正文盒保持**铺满可用高度**
  //   （CM 指针命中面：正文下方空白仍落在 `.cm-content` 内）。END 不再占独立行，绝对定位在
  //   正文自然末尾（见下方 end-marker 段）。
  // - 正文的 32px 上内边距（--sp-11）与横向 44px（--sp-13）转由 title 节点承担，正文
  //   paddingTop 归零——视觉几何与 widget 形态逐项一致：32 / title / 20（--sp-9，上方既有
  //   规则的 paddingBottom）/ 首个内容块。
  // - 字号基准同 endMarker 的 backlog #31 教训：节点不继承 .cm-content 的字号声明，显式落
  //   --editor-font-size，内层的 calc(Nem/15) 才按正文锚解析。
  [`.cm-scroller.${DOC_TITLE_TOP_CLASS}`]: { gridTemplateRows: "max-content minmax(max-content, 1fr)" },
  [`.cm-scroller.${DOC_TITLE_TOP_CLASS} .cm-content`]: { gridRow: "2", paddingTop: "0" },
  [`.cm-scroller.${DOC_TITLE_TOP_CLASS} > .cm-lp-doc-title-outer`]: {
    gridColumn: "2",
    gridRow: "1",
    boxSizing: "border-box",
    minWidth: "0",
    fontSize: "var(--editor-font-size)",
    paddingTop: "var(--sp-11)",
    paddingInline: "var(--sp-13)",
  },

  // md 的行号 gutter（M281，change goto-line-command 的 D4 改判；在场判据自 change
  // global-line-numbers-toggle-nov23 起与 code 共用 `[ui] line_numbers` 一个开关）——**md 这一侧的
  // 几何与配色真源在这里**，与 doc-title / end-marker 的 grid 真源同居（上面那段与下方 end-marker 段）：
  // - 落点与正文**同行**：base 规则的 `gridRow: "1"`（src/editor.ts 的 baseTheme）在有 doc-title
  //   落点时会把行号整体上移一个标题高度（那时 `.cm-content` 在 row 2，见上面那三条），所以这里
  //   把 row 与 col 一起写；列模板**不为 gutter 改写**（正文列因此仍居中，见 src/editor.ts 的
  //   阅读栏宽注释），gutter 落在左侧空余轨道内。
  // - `justifySelf: end`：贴正文列左缘——左轨道宽裕时行号不会漂到窗口最左边（距离正文 44px
  //   内边距之外仍紧邻栏宽框）。
  // - 配色只留提示档文字色：去掉 `--frame` 底与右缘分隔线。阅读视图是「正文居中、无框体面」的
  //   观感，多一块底色与一条竖线会把行号读成 UI 边框（口径见 change design §5.2 第 3 条）。
  // - 选择器带 `.cm-scroller >` 锚点（不是裸 `.cm-gutters`）：两条规则都是 CM theme，生成的
  //   CSS 先后顺序不是可依赖的契约，这里用更高的特异性**确定性地**压过 src/editor.ts 的 base
  //   规则；`border: "none"`（而不是只写 borderRight）连带把 CM 基础主题给 `.cm-gutters-before`
  //   的 1px 右缘也一并关掉——`border-style: none` 不受宽度规则先后影响。
  // 行号 = 源文档逻辑行号（CM 行块 → `doc.lineAt().number`，与跳转落点同一口径）；被块级替换
  // 覆盖的源行没有行号（frontmatter 区块恒缺）是 CM 对 widget 行块的既有行为，本 change 不新增
  // `lineNumberWidgetMarker` 提供者。
  ".cm-scroller > .cm-gutters": {
    gridColumn: "1",
    gridRow: "1",
    justifySelf: "end",
    alignSelf: "stretch",
    color: "var(--text-3)",
    backgroundColor: "transparent",
    border: "none",
  },
  [`.cm-scroller.${DOC_TITLE_TOP_CLASS} > .cm-gutters`]: { gridRow: "2" },

  // frontmatter properties 区块（块级 replace widget）→ 定稿的 `.fm` 属性区形态
  //（design/prototypes/direction-c 屏 4）：agent-bg 浅底 + r8 圆角 + `8px 14px 9px` 内边距
  //（tokens 文档 §间距阶梯点名的「fm 区 padding」高频出处），置于文档最顶部（widget 只对
  // 文档首部的 --- 区块渲染，位置天然成立）。
  // 纵向间距在 -outer 上用 padding 而非 widget 本体 margin：CM6 测量的 widget
  // 高度是 border-box（不含 margin），margin 对 heightmap 不可见会导致其下
  // 内容 posAtCoords 行映射累计错位（M110 缺陷 1）；外层透明 padding 视觉
  // 等价且计入测量。
  // 块后间距 20px（定稿 `.fm { margin-bottom: 20px }`，index.html:392；M216 gap 表
  // §2.3 #13：旧值 12+4 偏紧）。
  ".cm-lp-frontmatter-outer": { padding: "var(--sp-2) 0 var(--sp-9)" },
  // fm widget 携带 doc-title 时（M222 回归 2 修复，折叠形态）：fm 盒下的 20px 从
  // -outer 的 paddingBottom 挪给 title 的 paddingTop——间距阶梯逐项不变
  //（sp-2 / fm 盒 / 20 / title / 20 / 正文），只是把第二段 20 的承载者换成 title，
  // 这样 title 与 fm 盒之间、title 与正文之间各有 20px，与折叠前完全一致。
  [`.cm-lp-frontmatter-outer.${FRONTMATTER_HAS_TITLE_CLASS}`]: { paddingBottom: "0" },
  ".cm-lp-frontmatter-outer > .cm-lp-doc-title-outer": { paddingTop: "var(--sp-9)" },
  ".cm-lp-frontmatter": {
    borderRadius: "var(--r8)",
    padding: "var(--sp-4) var(--sp-7) 9px",
    margin: "0",
    backgroundColor: "var(--agent-bg)",
  },
  // eink 规则⑤：浅底区块翻转为白底黑框（代码块那一半在 src/style.css 的
  // .cm-lp-codeblock-scroll，同一条规则的两个落点）。黑框按 M293 归位 `--border`（eink =
  // `#000000`，与字面值同值、**逐值不变**）。**白底那一处按 M294 裁决「2，删。」整条删除**：
  // 基规则（`& .cm-lp-frontmatter`，上一处声明）读 `--agent-bg`——tokens 文档 §bg 层级把
  // frontmatter 区点名为「次级表面」；eink 的 `--agent-bg` 同为 `#ffffff` ⇒ 这处覆盖在本档
  // **冗余**，删掉后基规则接管、渲染值逐值不变（判据见 tests/visual/scenes/m294-*.spec.ts）。
  [`:root[data-theme="eink"] & .cm-lp-frontmatter`]: { border: "1px solid var(--border)" },
  ".cm-lp-fm-table": { borderCollapse: "collapse", width: "100%" },
  // 字段名列：mono 11px（--fs-label 档）+ 提示档灰 + 定宽 `--layout-fm-key-w`（104px，
  // tokens 文档 §布局尺寸）；值列 13px（--fs-ui 档）正文色。两列字号都是绝对值 ÷ 15 的 em，
  // 随 `--editor-font-size` 缩放（原口径是整块 0.85em 相对缩放，故此处逐列显式声明）。
  // 两列字号不同 ⇒ 纵向对齐用首行基线（`baseline`；行高仍由值列决定，不改行距）：原 `top` 对齐让
  // 小字号的字段名贴着行盒顶、比值高出约 5.5px（dec15 dogfood；判据见
  // tests/visual/scenes/frontmatter-baseline-align.spec.ts）。值折行时字段名仍对齐首行。
  ".cm-lp-fm-key": {
    width: "var(--layout-fm-key-w)",
    fontFamily: "var(--editor-mono-family)",
    fontSize: "calc(11em / 15)",
    color: "var(--text-3)",
    paddingRight: "var(--sp-7)",
    verticalAlign: "baseline",
    whiteSpace: "nowrap",
    userSelect: "none",
  },
  // 行内纵向 2.5px（定稿 `.fm-row { padding: 2.5px 0 }`，index.html:394；gap 表 §2.3 #13）。
  ".cm-lp-fm-value": { fontSize: "calc(13em / 15)", color: "var(--text)", padding: "2.5px 0", verticalAlign: "baseline", wordBreak: "break-word" },
  // status 的值不渲染裸字符串，渲染成语义 chip（定稿屏 4：resolved = 绿，与队列「已批准」
  // 同一语义色）。取值 → 语义档的映射表在 CSS 侧（frontmatter.ts 只把原值写进
  // `data-fm-status`，不判语义）：三态 + 中性兜底，取值按真实 vault 抽样
  //（resolved 66 / open 17 / superseded 8 / active 3 / draft 2 / done 2 / brainstorm 2 /
  // spec 1 / proposed 1 / closed 1 …）与队列 chip 的四态对齐；未登记的取值（含中文值）
  // 落中性档，不猜语义。
  ".cm-lp-fm-status": {
    display: "inline-flex",
    alignItems: "center",
    gap: "var(--sp-1)",
    fontSize: "calc(10em / 13)",
    fontWeight: "600",
    borderRadius: "var(--r-pill)",
    padding: "2.5px 8px",
    color: "var(--text-3)",
    backgroundColor: "var(--hover)",
  },
  ".cm-lp-fm-status::before": { content: '""', inlineSize: "5px", blockSize: "5px", borderRadius: "50%", backgroundColor: "currentColor" },
  '.cm-lp-fm-status[data-fm-status="resolved"], .cm-lp-fm-status[data-fm-status="done"], .cm-lp-fm-status[data-fm-status="closed"]': { color: "var(--ok)", backgroundColor: "var(--ok-tint)" },
  '.cm-lp-fm-status[data-fm-status="open"], .cm-lp-fm-status[data-fm-status="active"], .cm-lp-fm-status[data-fm-status="proposed"], .cm-lp-fm-status[data-fm-status="draft"]': { color: "var(--pending)", backgroundColor: "var(--pending-tint)" },
  '.cm-lp-fm-status[data-fm-status="superseded"], .cm-lp-fm-status[data-fm-status="blocked"], .cm-lp-fm-status[data-fm-status="failed"], .cm-lp-fm-status[data-fm-status="rejected"]': { color: "var(--danger)", backgroundColor: "var(--danger-tint)" },
  // eink 规则⑥：chip 描边化（底色退场——tint 在 eink 本就是 transparent；状态语义改由文案 +
  // 圆点承担，颜色档由 token 层的语义色全黑自然给出）。描边色按 M293 归位 `--border`
  // （eink = `#000000`，与字面值同值、**逐值不变**）；线宽 1px 不动。
  [`:root[data-theme="eink"] & .cm-lp-fm-status`]: { backgroundColor: "transparent", border: "1px solid var(--border)" },
  // tags 的 tag 形态：同一套中性 chip 配方（提示档灰 + hover 底 + pill + 10px/600，
  // tokens 文档 §chip 与 §字号阶梯「10（fm 内 chip）」）。
  ".cm-lp-tag": {
    display: "inline-block",
    backgroundColor: "var(--hover)",
    color: "var(--text-3)",
    borderRadius: "var(--r-pill)",
    padding: "2.5px 8px",
    margin: "1px var(--sp-2) 1px 0",
    fontSize: "calc(10em / 13)",
    fontWeight: "600",
  },
  // eink 规则⑥的外推（M216 gap 表 §2.3 #12）：规则口径是「**全部** chip 1px 黑框、
  // 底色退场」，与 fm status chip 同一配方的 tags chip 同规处理。描边色按 M293 归位
  // `--border`（与字面值同值、**逐值不变**）；线宽 1px 不动。
  [`:root[data-theme="eink"] & .cm-lp-tag`]: { backgroundColor: "transparent", border: "1px solid var(--border)" },
  // 解析失败提示：否定语义取 --danger 文字（tokens 文档 §语义色：danger 是「驳回文字，
  // 不填充」），底用 hover 档；原文照旧完整保留在 .cm-lp-fm-raw（mono / 次级色）。
  ".cm-lp-fm-error": {
    color: "var(--danger)",
    backgroundColor: "var(--hover)",
    borderRadius: "var(--r6)",
    padding: "var(--sp-2) var(--sp-4)",
    marginBottom: "var(--sp-3)",
    fontSize: "calc(12.5em / 15)",
  },
  ".cm-lp-fm-raw": {
    margin: "0",
    whiteSpace: "pre-wrap",
    fontFamily: "var(--editor-mono-family)",
    fontSize: "calc(13em / 15)",
    color: "var(--text-2)",
  },
  ".cm-lp-fm-empty": { fontSize: "calc(13em / 15)", color: "var(--text-3)" },

  // 附件图片与占位（内联 replace widget，根元素 span）。
  // `width: 100%` 是图片显示宽度不变量（M182）的机制落点，不是观感调参：包装盒是 img 的
  // 包含块，img 的 `max-width: 100%` 与「固有比例图按包含块填充」两条都相对它解析。包装盒
  // 若是 shrink-to-fit（`width: auto`），它的宽度就由**在场内容**决定——加载中状态块的文本
  // 宽度会先把包装盒钉死（≈ 半栏宽），图片字节到达后填充这个宽度并被 `settle` 判为可见，
  // 终态就停在状态块宽度上；缓存命中的重开走同步 settle（首帧布局里没有状态块），包装盒
  // 按图片自己算，于是收敛到栏宽。两个终态由「布局时状态块在不在场」决定 —— 正是本不变量
  // 禁止的时序依赖。给包装盒一个与在场内容无关的确定宽度（栏宽）后，两条路径的包含块相同，
  // 终态必然一致；图片本身仍按固有宽度 + `max-width: 100%` 渲染，小图不拉伸。
  // 正文末尾的「END」标记（document-end-marker；change show-document-end-marker-all-docs-nov27 起
  // **所有已完成布局的 md 文档**都显示）：与正文同列、紧随内容之下的 chrome。
  // 元素挂在 .cm-scroller 上（与 .cm-content 同级，装配见 src/preview/endMarker.ts），
  // 因此不进 CM 的 DOM 观察子树 / heightmap / 按视口增量构建的装饰层；显隐是**在场与否**，
  // 由 endMarker.ts 的判据决定（可用视口高度为 0 时元素不在 DOM 里）。
  //
  // **正文盒保持铺满可用高度**：正文行恒为 `minmax(max-content, 1fr)`——下界是正文自然高、上界 1fr
  // 让短文正文盒仍铺满视口；CM 的指针手势（单击 / 双击 / 拖选）因此覆盖正文下方空白，命中面与
  // M238 之前逐项一致。MUST NOT 在 md 内解除 `.cm-content` 的 `min-height: 100%`：解除会把
  // 「点正文下方空白落到文档末尾」这条既有 CodeMirror 行为一并删掉（change design §3）。
  //
  // **END 的定位**：元素 `position: absolute`、脱离 grid 流，top / left / width 由 endMarker.ts
  // 在测量周期之外写入——top = 正文盒矩形相对 scroller 的偏移 + `scrollTop` + CM 的
  // `view.contentHeight`（正文自然末尾，含正文下内边距），left 用同样方式换算，width = 正文盒宽
  // （水平居中因此与正文同列）。`scrollTop/Left` 只做内容坐标换算，不参与显隐判据。绝对定位的
  // chrome 盒子不参与正文布局、heightmap 与滚动锚点，但作为绝对定位后代仍会计入 scroller 的
  // scrollable overflow（END 自身高度；长文四态恒定，短文可装下时 scrollHeight == clientHeight）。
  // `pointer-events: none` 是合同的一部分：点在 END 自身上也穿透到 `.cm-content`，仍然走 CM
  // 自己的指针路径（不是只处理单击的补丁）。短文档 END 因此钉在自然末尾而不是窗口底。
  //
  // 为什么不能把 END 放回 grid 行 / 用 `.cm-content::after` 撑命中面：前者在短文里会被 1fr 行
  // 推到窗口底；后者（绝对伪元素）的盒子会进入 scroller 的 scrollable overflow，短文平白多出
  // 一屏滚动（change design §3 的实测）。
  //
  // 只在 md 模式生效：本 theme 只装进 md 分支（src/editor.ts 的 modeExtensions），code 模式的
  // 行尺寸与 `.cm-content` 保持 CM 基础主题原样。`.cm-scroller` 上的行模板与 doc-title 段同源。
  ".cm-scroller": { gridTemplateRows: "minmax(max-content, 1fr)" },
  // 纵向间距一律走 padding（CM 测量的高度不含 margin，见下方 frontmatter 段的 M110 教训）：
  // 上方 --sp-9（在 .cm-content 自己的 --sp-9 下内边距之后再补一档），下方 --sp-13。
  //
  // **字号基准（backlog #31 的修复）**：标记是 `.cm-scroller` 的子元素，而 `.cm-scroller` 没有
  // 自己的字号声明、只继承 `.cm-editor` 写死的 14px——所以 `0.82em` 量的是 14px 而不是正文锚，
  // 排版能力（change typography-and-zoom）放大正文时标记不跟随（基准分叉）。这里改为显式取
  // `--editor-font-size`（编辑器内容字号的单一来源）乘比值：0.8 = 字号阶梯的 12px「doc-meta」
  // 档，标记与 4em 线段因此都随正文缩放。族不再写（宋体族随 `--font-display` 删除，继承
  // `.cm-editor` 的 --font-sans）；字距收到 tokens 文档 §字距的口径（正字距只给大写小标签档，
  // 取 +0.06em）——旧口径的 0.34em 大字距属已被删除的 editorial 装饰。
  ".cm-lp-end-marker": {
    position: "absolute",
    top: "0",
    left: "0",
    width: "0",
    pointerEvents: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "1em",
    paddingBlock: "var(--sp-9) var(--sp-13)",
    fontSize: "calc(var(--editor-font-size) * 0.8)",
    letterSpacing: ".06em",
    color: "var(--text-3)",
    userSelect: "none",
  },
  // 线段：短横线本体 0 高（高度来自 1px border），取色与分隔线同一发丝线 token
  //（层次档 --border-soft；长度 4em 随上面那个字号基准缩放，仍远短于阅读栏宽的一半）。
  // 与 .cm-lp-hr 的结构差别是**双重**的——定宽短线段（不是 inlineSize:100% 的通栏线）+ 夹着文字；
  // 只靠「更短」不够：用户分不清「这条是作者写的分隔」与「这条是应用说完了」。
  //
  // **定位与模式的关系（M251 的现场教训）**：这几条（position / top / left / width /
  // pointer-events）是本模块随 live preview 一起装进 md 分支的，**code 模式没有它们**。一旦
  // 标记元素在 code 模式下在场（历史形态见 src/preview/endMarker.ts 文件头的「元素生命周期 ⊆
  // 插件实例生命周期」段），它就没有任何定位声明、自动落位到 `.cm-scroller` 三列 grid 的行 1
  // 第 3 列——正是 Alex 2026-09-27 看到的「标记漂在正文右侧的空白列」。根因修在生命周期
  //（元素不越界到场），这里的位置声明不为那种失控兜底：兜底会让「元素为什么在场」失去信号。
  ".cm-lp-end-marker-line": { inlineSize: "4em", blockSize: "0", borderTop: "1px solid var(--border-soft)" },
  // 文字：弱化色（提示档）+ 上面的字距——一眼是装饰，不是正文。
  ".cm-lp-end-marker-text": { lineHeight: "1.4" },

  ".cm-lp-image": { display: "inline-block", width: "100%", margin: "var(--sp-3) 0" },
  // 图片引用钮的挂载盒（change add-image-quote-to-chat）：块级、贴住图片自身宽度。宽图 /
  // 固有宽不定的图盒宽 = 栏宽 = 图宽；窄图由 attachments.ts 的 settle 按实测宽度钉住
  // （inline width，max-width 在这里兜住窗口变窄）。零内外边距，不影响 M182 的宽度判据面。
  ".cm-lp-image-box": { display: "block", position: "relative", maxWidth: "100%" },
  ".cm-lp-image img": { maxWidth: "100%", borderRadius: "var(--r4)", display: "block" },
  // 套在链接里的图片的尾标（change fix-linked-image-arrow-wrap-dec13，Alex 2026-12-13 选 A）：图片恰好是链接全部显示内容时，外层链接的
  // 尾标由图片 widget 画在挂载盒里，贴图片右下角外侧、底边与图片底边对齐（与图片同一行框，不再掉到占满栏宽的包装盒下一行）。
  // 挂载盒（与加载中的预留块）给尾标让出 1em——尾标本体是 0.8em 的一个字形加 2px 左内边距，1em 恒放得下——所以带尾标的图片宽度
  // = min(固有宽, 栏宽 − 1em)，满栏宽 / 固有尺寸不确定的图片右缘到栏宽右缘之间正好放尾标；包装盒本身仍是 width: 100%（M182 的判据面）。
  // 窄图的挂载盒由 attachments.ts 的 settle 钉在实测宽度上（与图片引用钮同一份钉宽逻辑），尾标因此贴图片右缘而不是栏宽右缘。
  ".cm-lp-image-linked .cm-lp-image-box, .cm-lp-image-linked .cm-lp-image-reserve": { maxWidth: "calc(100% - 1em)" },
  ".cm-lp-image-linked .cm-lp-image-reserve": { position: "relative" },
  ".cm-lp-image-box > .cm-lp-image-link-mark, .cm-lp-image-reserve > .cm-lp-image-link-mark": {
    position: "absolute",
    left: "100%",
    bottom: "0",
    margin: "0",
    paddingLeft: "2px",
    lineHeight: "1",
  },
  // 单击放大的承诺（change fix-editor-image-click-dec12，ADR 0010 第 1 条）：只有接了放大句柄的终态 <img> 带 `cm-lp-image-zoom`
  // （src/preview/image-activation.ts），⌘-点击与普通点击同结果故按住 ⌘ 保持 zoom-in；按住 ⌃ 时 ⌃-点击让回系统，指针退为
  // 显式 default（MUST NOT 写 auto / inherit：编辑器内容区的继承值是文本光标）。`data-mod-ctrl` 由 src/modifier-state.ts 维护在根节点上。
  ".cm-lp-image-zoom": { cursor: "zoom-in" },
  [`:root[data-mod-ctrl] & .cm-lp-image-zoom`]: { cursor: "default" },
  // 套在可激活链接里的图片（change fix-linked-image-arrow-wrap-dec13，ADR 0010 第 1 条「外观如实」）：单击 / ⌘-点击按外层链接（弹链接菜单 /
  // 直接打开），从不放大——指针取链接的手形，不是 zoom-in。按住 ⌃ 时仍是上一条的 default（那条的特异性更高）。不可激活的链接（没有解析基准）
  // 不拦截点击、单击照旧放大，包装盒不带 `-active`，保留 zoom-in。
  ".cm-lp-image-linked-active .cm-lp-image-zoom": { cursor: "pointer" },
  ".cm-lp-image-status": { color: "var(--text-3)", fontSize: "calc(12.5em / 15)" },
  // 失败 / 不支持态：否定语义取 --danger 文字（旧 token 层的 --accent 在旧色板里同时兼任
  // 「链接」与「错误态」，新色板把两者拆开——accent 只留给链接），底取 code 表面档。
  ".cm-lp-image-error, .cm-lp-embed-unsupported": {
    display: "inline-block",
    border: "1px dashed var(--border-soft)",
    borderRadius: "var(--r4)",
    padding: "var(--sp-2) var(--sp-5)",
    margin: "var(--sp-1) 0",
    color: "var(--danger)",
    backgroundColor: "var(--code-bg)",
    fontSize: "calc(12.5em / 15)",
  },

  // wikilink 三态（spec §4.1）：resolved 正常链接 / ambiguous 加歧义标识 /
  // unresolved 未创建样式（虚线下划线 + 正文色，与正常链接视觉可区分，不是错误色）。
  // 形态取自定稿：resolved = accent **药丸**（浅底 tint + r5 + `1px 5px` 行内补偿——tokens
  // 文档 §收敛规则 3 点名的「wl padding」，与行内代码同一组数值），hover 转下划线；
  // **eink 降级为下划线**（规则⑨：浅底药丸在黑白下不成立 → underline + 3px offset，
  // 药丸底与左右补偿一并退场）。
  ".cm-lp-wikilink": {
    color: "var(--accent)",
    backgroundColor: "var(--accent-tint)",
    borderRadius: "var(--r5)",
    padding: "1px 5px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  ".cm-lp-wikilink:hover": { textDecoration: "underline", textUnderlineOffset: "3px" },
  // 外观如实（change align-link-activation-dec11，ADR 0010 第 1 条）：手形与 hover 只属于点击会动作
  // 的元素。没有解析基准（vault 外只读文档 / 空工作区）的 wikilink 与应用内笔记 / 资产链接点了没有
  // 任何动作（装饰层加 `-inert` 类，见 livePreview 的 wikilinkInert / linkClassFor）：药丸与链接色
  // 是类别标识照留，手形与 hover 下划线撤下。按住 ⌃ 时 ⌃-点击让回系统、不激活——全部可激活元素同样
  // 撤手形（`data-mod-ctrl` 由 src/modifier-state.ts 维护在根节点上）。
  ".cm-lp-wikilink-inert": { cursor: "inherit" },
  ".cm-lp-wikilink-inert:hover": { textDecoration: "none" },
  [`:root[data-mod-ctrl] & .cm-lp-wikilink`]: { cursor: "inherit" },
  [`:root[data-mod-ctrl] & .cm-lp-link`]: { cursor: "inherit" },
  [`:root[data-theme="eink"] & .cm-lp-wikilink`]: {
    backgroundColor: "transparent",
    padding: "0 var(--sp-1)",
    textDecoration: "underline",
    textUnderlineOffset: "3px",
  },
  ".cm-lp-wikilink-pending": { fontStyle: "italic", borderBottom: "1px dotted var(--border-soft)" },
  ".cm-lp-wikilink-unresolved": {
    color: "var(--text)",
    backgroundColor: "transparent",
    textDecoration: "underline dashed",
    textUnderlineOffset: "3px",
  },
  // eink 下未创建态保住虚线（eink 的 wikilink 统一下划线的覆盖不能吃掉歧义 / 未创建这两个
  // 状态标记——它们在黑白下正是靠线型区分的）。
  [`:root[data-theme="eink"] & .cm-lp-wikilink-unresolved`]: { textDecoration: "underline dashed" },
  ".cm-lp-wikilink-badge": {
    fontSize: "calc(10em / 15)",
    color: "var(--accent)",
    border: "1px solid var(--border-soft)",
    borderRadius: "var(--r4)",
    padding: "0 3px",
    marginLeft: "3px",
    verticalAlign: "super",
  },

  // 标准链接（M144 外链、M145 全形态）：`[title](target)` 渲染为 title + 尾部标记
  //（↗︎ 会离开本应用 / → 应用内跳转），括号与目标源码被 replace 隐藏（装饰不改文档，
  // ADR 0003 §3）。链接色沿用 wikilink 的 accent——设计基线是「朱红留给链接与错误态」。
  ".cm-lp-link": { color: "var(--accent)", cursor: "pointer" },
  // 须排在 `.cm-lp-link` 之后（同优先级后者胜）：见上方 wikilink 一组的说明。
  ".cm-lp-link-inert": { cursor: "inherit" },
  // GFM 脚注（change add-gfm-footnotes-dec19，Alex 2026-12-20 裁决 A）：可激活脚注只在 eink 下加下划线，写法同 eink 的
  // wikilink 降级（规则⑨：黑白下颜色不承担信息）；light / dark 不变。无定义 / 无引用的脚注没有这个类，原文不带线。
  [`:root[data-theme="eink"] & .cm-lp-footnote`]: { textDecoration: "underline", textUnderlineOffset: "3px" },
  ".cm-lp-link-mark": {
    color: "var(--accent)",
    fontSize: "0.8em",
    marginLeft: "2px",
    verticalAlign: "super",
    userSelect: "none",
  },

  // math（KaTeX）：公式本体样式走本地打包的 katex.min.css（继承 currentColor，
  // 随 shell 基线配色适配——design §4-3：公式 / mermaid / 图片附件在本版按「继承 currentColor
  // 与底色 token 迁移」处理，不为三主题单独调校）；此处只补块级容器与失败降级
  //（可读源码 + 明确失败态：失败态取否定语义 --danger，底取 code 表面档）。
  ".cm-lp-math-block": { padding: "var(--sp-2) 0", overflowX: "auto" },
  ".cm-lp-math-fallback": {
    fontFamily: "var(--editor-mono-family)",
    backgroundColor: "var(--code-bg)",
    color: "var(--danger)",
    borderRadius: "var(--r5)",
    padding: "0 var(--sp-2)",
    fontSize: "calc(13em / 15)",
  },
  ".cm-lp-math-block.cm-lp-math-fallback": { padding: "var(--sp-3) var(--sp-5)", margin: "0" },
  // 降级块纵向间距走外层透明 padding（heightmap 不可测 margin，同 frontmatter）。
  ".cm-lp-math-fallback-outer": { padding: "var(--sp-2) 0" },
  ".cm-lp-math-error": {
    fontFamily: "var(--editor-font-family)",
    color: "var(--danger)",
    fontSize: "calc(12.5em / 15)",
    marginBottom: "var(--sp-2)",
  },
  ".cm-lp-math-raw": { margin: "0", whiteSpace: "pre-wrap", color: "var(--text-2)" },

  // mermaid：SVG 居中容器 + 占位与失败降级（口径同 math 降级块）。图表配色由
  // mermaid.ts 在 initialize 时读当前主题的 token 计算值（theme: "base" +
  // themeVariables，三主题随色，M219），此处只管容器。
  ".cm-lp-mermaid": { padding: "var(--sp-2) 0", overflowX: "auto", textAlign: "center" },
  ".cm-lp-mermaid svg": { maxWidth: "100%" },
  ".cm-lp-mermaid-pending": { textAlign: "start", color: "var(--text-3)", fontSize: "calc(12.5em / 15)", padding: "var(--sp-3) 0" },
  ".cm-lp-mermaid-fallback": {
    textAlign: "start",
    backgroundColor: "var(--code-bg)",
    borderRadius: "var(--r5)",
    padding: "var(--sp-3) var(--sp-5)",
    margin: "0",
  },
  // 降级块纵向间距走外层透明 padding（heightmap 不可测 margin，同 frontmatter）。
  ".cm-lp-mermaid-fallback-outer": { padding: "var(--sp-2) 0" },
  ".cm-lp-mermaid-error": {
    fontFamily: "var(--editor-font-family)",
    color: "var(--danger)",
    fontSize: "calc(12.5em / 15)",
    marginBottom: "var(--sp-2)",
  },
  ".cm-lp-mermaid-raw": {
    margin: "0",
    whiteSpace: "pre-wrap",
    fontFamily: "var(--editor-mono-family)",
    color: "var(--text-2)",
    fontSize: "calc(13em / 15)",
  },
});
