// 标准 Markdown 链接与字面 URL 的定位与形态分类（M144 起，M145 扩到全形态，
// M272 把判定面从 `Link` 节点扩到 `URL` 节点）。
//
// 装饰层与激活路径都要回答同一个问题——「这个位置上是不是链接、它指向哪、属于
// 哪一类」。本模块是该问题在前端的唯一答案，且它**不自己写词法**：链接的语法判定
// 一律取自 lezer 语法树（`Link` 节点 + `URL` 子节点），与 wikilinks.ts 的纪律同源
//（那里必须手写词法是因为 Obsidian 方言没有语法树；标准 Markdown 有）。
//
// 判定面是四种节点形态（M272）：① 标准链接 `[title](target)` 的 `URL` 子节点；
// ② 裸 URL（GFM 的 `Autolink` 扩展把正文里的字面 URL 直接产出为 `URL` 节点）；
// ③ 链接定义行 `[tag]: url` 的 `URL` 子节点；④ 角括号自动链接 `<https://…>`。
// ① 走 standardLinkAt，②③④ 走 literalLinkAt——两条入口共用同一份分类实现。
//
// 分类的判据只有两条，且都取自目标原文（不看文件是否存在——装饰与激活解耦，
// 「解析得到吗」是激活时才问的问题）：
// 1. **有 scheme**：白名单（http / https / mailto）内 = 外链；白名单外（`javascript:` /
//    `file:` / 应用自定义协议）一律 blocked——保持原文不装饰，也不给激活入口。
// 2. **无 scheme**：`#…` = 纯锚点；其余按路径段（`#fragment` 忽略）的末段看——`.md`
//    结尾或没有扩展名 = vault 内笔记（`→`，应用内跳转），目录（以 `/` 结尾）或其它
//    扩展名 = vault 内资产（`↗︎`，交系统默认应用）。
//
// 引用式链接的**引用点**（`[text][ref]`、`[ref]`）不在范围内：lezer 不把链接定义里的
// URL 挂到引用处，拿不到目标就不该猜，一律当普通文本。「是不是标准链接」只认 `]` 后紧跟 `(target)`
//（inlineTargetOf），不认「有没有 URL 子节点」——方括号文本里的裸 URL 也会被挂成 `URL` 子节点。定义行那一侧的 URL 在范围内
//（形态 3，M272）——它是独立的 `URL` 子节点，取得到。

import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { codeContextAt } from "./code-context";
import { touchesSource } from "./reveal-gate";
import { findWikilinkSpans, withinWikilinkSpan } from "./wikilinks";

type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];
type DocText = EditorState["doc"];

/** 允许交给系统默认应用打开的 scheme（小写）。其余 scheme 一律不打开。 */
export const EXTERNAL_URL_SCHEMES = ["http", "https", "mailto"] as const;

/** 链接类别：装饰标记与激活路径都由它决定（M145 的形态矩阵）。 */
export type LinkKind = "external" | "internal" | "asset" | "anchor" | "blocked";

/**
 * 一条标准链接的形态。
 * - `external`：http / https / mailto，交系统默认应用（标记 ↗︎）
 * - `internal`：vault 内 md（相对路径，或 `/` 开头的根相对）→ 应用内跳转（标记 →）
 * - `asset`：vault 内非 md 文件或目录 → 交系统默认应用（标记 ↗︎）
 * - `anchor`：纯锚点 `#section` → 应用内语义，但激活只给提示（标记 →）
 * - `blocked`：白名单外 scheme / 空目标 / 控制字符 —— 保持原文，不装饰也不激活
 */
export type LinkForm =
  | { kind: "external"; url: string }
  | { kind: "internal"; target: string }
  | { kind: "asset"; target: string }
  | { kind: "anchor" }
  | { kind: "blocked" };

/** 组件的 `[title](url)` 三段位置：整条范围、显示文本范围、URL 原文。 */
export interface StandardLinkParts {
  /** 整条链接 `[title](url)` 的 `[from, to)`。 */
  from: number;
  to: number;
  /** 显示文本 title 的 `[from, to)`（`[` 之后到 `]` 之前）。 */
  labelFrom: number;
  labelTo: number;
  /** URL 原文（未解码转义、未去尖括号）。 */
  target: string;
  /** URL 子节点的 [from, to)（链接菜单「编辑链接」把光标放进这段目标源码，change align-link-activation-dec11）。 */
  urlFrom: number;
  urlTo: number;
}

/** 光标位置上的一条标准链接：三段位置 + 形态分类。 */
export interface StandardLink extends StandardLinkParts {
  form: LinkForm;
}

/**
 * 一条字面 URL（形态 2 / 3 / 4，M272）的位置、原文与分类结果。
 *
 * 与 `StandardLink` 的区别是它**没有可隐藏的链接源码**：URL 原文本身就是呈现文本，
 * 所以要藏的东西只有形态 4 的两个尖括号（`angleMarks`）。
 */
export interface LiteralLink {
  /** 目标区间（`URL` 节点自身）。 */
  from: number;
  to: number;
  /** URL 原文。 */
  target: string;
  /** 分类结果——本入口只产出 `external`，见 literalLinkOfNode 的三条前提。 */
  form: Extract<LinkForm, { kind: "external" }>;
  /** 尾标 widget 的落点：形态 4 在 `Autolink` 节点末尾（尖括号被隐藏），其余在 URL 末尾。 */
  markAt: number;
  /** 显露判据的范围：形态 4 含两个尖括号、形态 3 是整条定义行、形态 2 就是 URL 自己。 */
  revealFrom: number;
  revealTo: number;
  /** 形态 4 的两个尖括号（`LinkMark`），调用方负责隐藏。 */
  angleMarks: readonly { from: number; to: number }[];
}

const URL_SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
// 裸 URL 的文本边界（change fix-bare-url-cjk-boundary-nov21）：GFM 的 `urlRE` 把路径段写成
// `[^\s<]*`，CJK / 全角字符会被吞进 `URL` 节点。裸 URL 没有定界符，这类字符只能按正文处理；
// 目标在首个 **CJK / 全角**字符前结束（结束处再按 GFM 的尾随标点规则剔除，见下 trimTrailingPunctuation）。**不是**「首个非 ASCII」：café、西里尔、希腊等其它
// Unicode 路径仍是合法 URL，必须完整保留。显式语法（角括号 / 定义行）**不裁**——那里的 URL
// 有定界符，CJK 可以是 URL 的一部分。百分号编码的中文路径 / 查询是 ASCII，照旧完整保留。
const CJK_BOUNDARY =
  /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|[\u3000-\u303F\uFE30-\uFE6F\uFF00-\uFFEF]/u;

// 收窄之后的**尾随标点剔除**（change fix-panel-bare-url-cjk-dec13，Alex「确定 bug 直接修」口径由编排方代裁）：GFM 扩展自动链接
// 规定 URL 末尾的 `? ! . , : * _ ~`、不配对的 `)`、形如实体引用的 `&…;` 不属于链接。@lezer/markdown 只在**节点末尾**做这一步
//（autolinkURLEnd）；节点被 CJK / 全角字符延长后，紧贴 CJK 之前的标点（`abc.中文`、`abc)中文`）不在节点末尾，lezer 不修剪，
// 收窄后它们就成了链接目标的尾巴。这里对**收窄后的前缀**补做同一步，使「后面没有中文时 GFM 会剔除的标点，后面是中文时同样被剔除」。
// lezer 不导出该函数，规则按其 1.8.1 版 autolinkURLEnd 的循环逐条复刻（含实体正则 `[a-f\d]` 的小写口径）；与 lezer 的一致由
// tests/unit/harness-bare-url-cjk.test.ts 的「与 GFM 自身尾随标点规则对拍」守住（lezer 升级后规则漂移时那条先红）。
const TRAILING_PUNCT = /[?!.,:*_~]/;
const TRAILING_ENTITY = /&(?:#\d+|#x[a-f\d]+|\w+);$/;

function countChar(text: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === ch) n++;
  return n;
}

function trimTrailingPunctuation(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1];
    if (last === undefined) break;
    if (TRAILING_PUNCT.test(last) || (last === ")" && countChar(url.slice(0, end), ")") > countChar(url.slice(0, end), "("))) {
      end--;
    } else if (last === ";") {
      const entity = TRAILING_ENTITY.exec(url.slice(0, end));
      if (entity === null) break;
      end = entity.index;
    } else {
      break;
    }
  }
  return url.slice(0, end);
}

function bareUrlTarget(raw: string): string {
  const match = CJK_BOUNDARY.exec(raw);
  if (match === null) return raw;
  // 只有真的被收窄时才补剔：未收窄的节点末尾已由 lezer 自己修剪过（再剔是幂等的，但不扩大改动面）。
  return trimTrailingPunctuation(raw.slice(0, match.index));
}

/**
 * 一个 `URL` 节点的链接目标 = 节点原文按文本边界收窄后的前缀（可为空串）：显式定界语法（父节点是 `Autolink` 角括号
 * 自动链接或 `LinkReference` 定义行）完整保留，其余（裸 URL，含方括号文本里的）在首个 CJK / 全角字符前结束。
 *
 * 这是「裸 URL 到哪结束」的**唯一判据**：编辑器的 `literalLinkOfNode` 与 harness 面板的 `appendLiteralUrl`
 * 共用它（change fix-panel-bare-url-cjk-dec13；REVIEW.md「同一语义两处真源」条）——面板 MUST NOT 另写一份
 * CJK 判据或「显式 / 裸」判据。`raw` 是该节点的原文；调用方负责把目标之后的尾部（`raw.slice(target.length)`）当正文。
 * 只依赖 lezer 节点的父名，不碰 EditorState / 视图 / 装饰，故面板的独立 parser 也能用。
 */
export function urlNodeTarget(url: SyntaxNode, raw: string): string {
  const parent = url.parent;
  const explicit = parent !== null && (parent.name === "Autolink" || parent.name === "LinkReference");
  return explicit ? raw : bareUrlTarget(raw);
}
// CommonMark 链接目标里的反斜杠转义（§2.4）：`\)` 表示字面 `)`，`\\` 表示 `\`。
const PUNCT_ESCAPE = /\\([!-/:-@[-`{-~])/g;
// 控制字符：目标里混进它说明我们对这条目标的还原不可信（见 classifyLinkTarget）。
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/;

/** `inlineTargetOf` 的结果：首个 `LinkMark`（`[` / `![`）、紧贴 `(` 之前的 `]`、`(` 之后的目标 `URL` 节点。 */
export interface InlineTarget {
  open: SyntaxNode;
  close: SyntaxNode;
  url: SyntaxNode;
}

/**
 * 行内链接 / 图片的 `(target)` 判定（change fix-bracket-bare-url-link-dec12）：CommonMark 的行内形态是
 * `]` 之后**紧跟** `(`——两个直接子 `LinkMark` 首尾相接，目标是 `(` 之后的那个 `URL` 子节点。
 *
 * 只看「有没有 `URL` 子节点」是错的：lezer 把方括号文本里的裸 URL 也挂成该节点的 `URL` 子节点——
 * `[甲 https://x 乙]` = `Link > LinkMark"[", URL, LinkMark"]"`，引用点 `[https://x][r]` 与 `![https://x]`
 * 同形，CommonMark 下它们都不是链接 / 图片；`[https://x](https://y)` 则有两个 `URL` 子节点，第一个是标签里的
 * 字面 URL、不是目标。`Link` 与 `Image` 共用这一处判据（装饰、外扩、落点修正、激活、图片枚举都经它）。
 *
 * 不成立（无 `(target)` 的方括号文本、引用点、未闭合、`[x]()` 空目标）返回 null。`slice` 取源码原文：
 * EditorState 侧传 `doc.sliceString`，独立 parser 侧（摘录卡片）传字符串切片。
 */
export function inlineTargetOf(node: SyntaxNode, slice: (from: number, to: number) => string): InlineTarget | null {
  // 直接子节点里的 LinkMark：首个是 `[` / `![`；label 内部的强调 / 自动链接的定界符属于孙节点，不会混进来。
  const open = node.getChild("LinkMark");
  if (open === null) return null;
  for (let paren: SyntaxNode | null = open.nextSibling; paren; paren = paren.nextSibling) {
    if (paren.name !== "LinkMark" || slice(paren.from, paren.to) !== "(") continue;
    const close = paren.prevSibling;
    if (close === null || close.name !== "LinkMark" || close.to !== paren.from || slice(close.from, close.to) !== "]") {
      return null;
    }
    let url: SyntaxNode | null = paren.nextSibling;
    while (url !== null && url.name !== "URL") url = url.nextSibling;
    return url === null ? null : { open, close, url };
  }
  return null;
}

/**
 * 分解一个 `Link` 节点：显示文本区间与 URL 原文。判据是 `inlineTargetOf`（`]` 后紧跟 `(target)`）。
 * 非标准形态（无 `(target)` 的方括号文本、引用式链接的引用点、未闭合、空目标）返回 null——调用方据此按
 * 方括号文本处理：方括号保持原文，里面的字面 URL 归 literalLinkOfNode。
 */
export function standardLinkParts(node: SyntaxNode, doc: DocText): StandardLinkParts | null {
  const t = inlineTargetOf(node, (from, to) => doc.sliceString(from, to));
  if (t === null) return null;
  return {
    from: node.from,
    to: node.to,
    labelFrom: t.open.to,
    labelTo: t.close.from,
    target: doc.sliceString(t.url.from, t.url.to),
    urlFrom: t.url.from,
    urlTo: t.url.to,
  };
}

/**
 * 这个 `Link` / `Image` 节点是否带链接的语法样式（链接色 + 下划线，src/preview/link-syntax-style.ts；change fix-bracket-link-highlight-dec20）。
 * 判据与装饰层同一份：标准链接（standardLinkParts 非空且分类不是 blocked）、标准图片
 * （standardImageTarget 非空）、wikilink 词法区间里的节点（`[[x]]` 的内层，wikilink 的外观归 wikilink 层，这里只保住旧样式）。
 * 其余都是方括号文本（`[S]`、引用点、`[S] (x)`、`![S]`）：MUST NOT 带链接样式，S 与它不在方括号里时渲染相同。
 */
export function carriesLinkSyntaxStyle(node: SyntaxNode, doc: DocText): boolean {
  if (node.name === "Link") {
    // blocked 形态（白名单外 scheme / 空目标 / 不可信目标）保持原文、没有任何装饰（change fix-url-link-style-dec20）。
    const parts = standardLinkParts(node, doc);
    if (parts !== null) return classifyLinkTarget(parts.target).kind !== "blocked";
  }
  if (node.name === "Image" && standardImageTarget(node, (from, to) => doc.sliceString(from, to)) !== null) return true;
  return (node.name === "Link" || node.name === "Image") && withinWikilinkSpan(doc, node.from, node.to);
}

/**
 * 标准链接的显示内容是否**恰好**是一张标准图片（`[![徽章](b.svg)](https://…)`；change fix-linked-image-arrow-wrap-dec13）：
 * 返回那个 `Image` 子节点，否则 null。判据是语法事实——显示文本区间与某个直接子 `Image` 节点首尾逐位相同，且该节点是标准图片
 * （有 `(target)`，standardImageTarget 非空）；显示文本里另有文字、强调包着图片、多张图片时都不命中。装饰层据此把外层链接的尾标交给
 * 图片 widget 去画（贴在图片右下角外侧），避免尾标掉到占满栏宽的图片下一行。
 */
export function soleImageOfLink(node: SyntaxNode, parts: StandardLinkParts, doc: DocText): SyntaxNode | null {
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name !== "Image") continue;
    if (child.from !== parts.labelFrom || child.to !== parts.labelTo) return null;
    return standardImageTarget(child, (from, to) => doc.sliceString(from, to)) === null ? null : child;
  }
  return null;
}

/**
 * 标准图片 `![alt](target)` 的目标（change fix-bracket-bare-url-link-dec12）：与标准链接同一份 `inlineTargetOf` 判据。
 * `![https://x]` 这类没有 `(target)` 的 `Image` 节点（lezer 同样把方括号里的裸 URL 挂成它的 `URL` 子节点）按 CommonMark
 * 不是图片——`!` 与方括号是正文——返回 null；`![https://a](b)` 的目标是 `b`，不是标签里的 `a`。装饰层的图片 widget、
 * 字面 URL 的祖先排除、落点修正的剪枝判据与图片引用枚举（引用计数 / 引用钮）都经这一处。`slice` 口径同 inlineTargetOf。
 */
export function standardImageTarget(
  node: SyntaxNode,
  slice: (from: number, to: number) => string,
): { target: string; urlFrom: number; urlTo: number } | null {
  const t = inlineTargetOf(node, slice);
  if (t === null) return null;
  return { target: slice(t.url.from, t.url.to), urlFrom: t.url.from, urlTo: t.url.to };
}

/**
 * 链接目标原文 → 形态。这是前端唯一的分类实现，装饰与激活共用。
 *
 * 去尖括号（`[a](<https://x>)` 是 CommonMark 的包裹形式）并解码反斜杠转义；解码后
 * 含控制字符的一律 blocked——那说明我们对这条目标的还原不可信，宁可不开也不要把
 * 坏目标递给下游（外链的空白拒绝护栏同源，见 M144 的 scheme 校验注释）。
 *
 * 路径里允许空白：`[x](<my note.md>)` 是合法的本地路径写法，目标只交给 vault 内的
 * 路径解析（不经 shell、不经 URL 解析），空白不构成「还原不可信」。
 */
export function classifyLinkTarget(target: string): LinkForm {
  const text = target.trim().replace(/^<(.*)>$/, "$1").trim();
  const scheme = URL_SCHEME.exec(text);
  if (scheme) {
    const label = scheme[1].toLowerCase();
    if (!(EXTERNAL_URL_SCHEMES as readonly string[]).includes(label)) return { kind: "blocked" };
    const url = decodeEscapes(text);
    if (/[\s\u0000-\u001f]/.test(url)) return { kind: "blocked" };
    return { kind: "external", url };
  }
  if (text.startsWith("#")) return { kind: "anchor" };
  const path = decodeEscapes(text);
  if (path === "" || CONTROL_CHAR.test(path)) return { kind: "blocked" };
  // 形态只看路径段——`#fragment` 是锚点，M145 口径下忽略；交给下游的仍是**原样目标**，
  // 路径归一与锚点剥离的语义只有 Rust link_graph 一份（前端不复制一遍再漂移）。
  const pathPart = path.split("#")[0];
  if (pathPart.endsWith("/")) return { kind: "asset", target: path }; // 目录：明确指路，交系统
  const last = pathPart.split("/").pop() ?? "";
  // 有 `.md` 后缀或没有扩展名 → 指一篇笔记（`[配置](配置)` 与 `[[配置]]` 同一个意图）
  if (last.toLowerCase().endsWith(".md") || !last.includes(".")) {
    return { kind: "internal", target: path };
  }
  return { kind: "asset", target: path };
}

function decodeEscapes(text: string): string {
  return text.replace(PUNCT_ESCAPE, "$1");
}

/**
 * 光标位置上的标准链接（没有则 null）。
 *
 * 语法树同步推进的理由与 livePreview 的表格发现同款（M110/M111 实证）：
 * `syntaxTree(state)` 是事务落地时的快照，大文档刚打开时可能还没覆盖到光标处，
 * 此时直接查会「什么都没找到」——⌘⏎ 静默无反应正是最坏的一类失败。已在覆盖
 * 范围内时 `ensureSyntaxTree` 零开销短路，未覆盖时才同步推进至多 25ms。
 * 这条路径只在显式激活链接时走（不是键入路径），不在性能合同的 keypress 口径内。
 *
 * 两个 side 都要试：光标停在链接**起点**上时（`[` 所在位置）`resolveInner(pos, 0)`
 * 给的是父节点（Paragraph / Document），取不到链接；只有 side 1 才从该位置开始取。
 * 起点算「在链接上」——渲染态下光标就停在显示文本之前，用户认的就是这个位置；
 * 打开一个首字符就是链接的文件时选区复位到 0，正好落在这个位置上（实测用例见
 * tests/visual/scenes/render-link.spec.ts 的「起点」场景）。
 */
export function standardLinkAt(state: EditorState, pos: number): StandardLink | null {
  const tree = ensureSyntaxTree(state, pos, 25) ?? syntaxTree(state);
  for (const side of [0, 1] as const) {
    const link = linkOfNode(tree.resolveInner(pos, side), state.doc);
    if (link !== null) return link;
  }
  return null;
}

/** 自节点向上找最近的标准链接：命中则返回三段位置与形态，否则 null（不在链接上）。
 *
 *  图片节点**不挡路**（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳「外层链接优先」）：
 *  `[![徽章](b.svg)](https://…)` 里光标在图片部分时继续向外找，判到外层链接——键盘（⌘⏎ / ⌥⏎）与鼠标
 *  （单击弹菜单、⌘-点击打开，探针读数）因此落在同一层。不在链接里的图片向上找不到 `Link`，结果照旧是 null，
 *  光标处的图片交给 `imageRefAt` + 编辑器的图片查看（链接先于图片，见 src/link-follow.ts 的 followAt）。
 *  这也覆盖了 change fix-bracket-bare-url-link-dec12 的「标签里无目标的 `![S]` 不是激活死区」（评审 r1 P2-1）：
 *  标准图片与无目标的 `![S]` 都不截断。 */
function linkOfNode(node: SyntaxNode, doc: DocText): StandardLink | null {
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    if (n.name !== "Link") continue;
    const parts = standardLinkParts(n, doc);
    if (!parts) return null;
    return { ...parts, form: classifyLinkTarget(parts.target) };
  }
  return null;
}

// ---------------------------------------------------------------------------
// 字面 URL：形态 2 / 3 / 4（M272）
// ---------------------------------------------------------------------------

/**
 * 一个 `URL` 节点 → 字面 URL（形态 2 / 3 / 4）；不属于本形态时 null。
 *
 * 三条前提缺一不可：
 * 1. **命中 `URL` 节点**（自节点或它最近的 `URL` 祖先）；
 * 2. **祖先链里既没有标准链接（`standardLinkParts` 非空的 `Link`）也没有标准图片（`standardImageTarget` 非空的 `Image`）**
 *    ——`[title](target)` 的目标与 `[**https://x**](u)` 这类标签内的 URL 都归 standardLinkParts 管，这里再接一手
 *    会让同一处叠出两层链接样式；标准图片同款（整体换成 widget）。无 `(target)` 的 `![…]` 不是图片，同下一句处理。无 `(target)` 的方括号文本
 *    （同样是 `Link` 节点，lezer 还会把其中的裸 URL 挂成它的 `URL` 子节点：`[甲 https://x 乙]`）不排除，
 *    里面的裸 URL 与角括号自动链接按正文里的同一形态入选（change fix-bracket-bare-url-link-dec12）；
 *    唯一的例外是 wikilink 词法区间（`[[https://x]]` 的内层也是这种 `Link`）——它归 wikilink 层，
 *    装饰层不进入，这里同样不入选；
 * 3. **原文按 classifyLinkTarget 归入外链**——这一条同时挡掉两类不该点开的字面：
 *    白名单外 scheme（`xmpp:` / `javascript:` 字面，分类是 blocked）与 GFM 字面形态里
 *    **没有 scheme** 的 `www.example.com` / 裸邮箱（分类是 vault 内资产，按资产处理就要把
 *    网页当 vault 内相对路径交给 Rust 校验，语义是错的）。判据取自同一份分类实现，
 *    本函数不另写一份 scheme 清单。
 *
 * 尾标落点与显露范围按形态分：形态 4 的尖括号是语法定界符（按标准链接的 `[` / `(` 同款
 * 隐藏），尾标因此落在 `Autolink` 末尾、显露范围含尖括号；形态 3 的 `[tag]: ` 前缀是定义行
 * 的语法而非链接本体，保持原文可见，显露范围取整条定义行（「整条链接显露」与标准链接同款）。
 */
export function literalLinkOfNode(node: SyntaxNode, doc: DocText): LiteralLink | null {
  let url: SyntaxNode | null = null;
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    if (n.name === "URL") {
      url = n;
      break;
    }
  }
  if (url === null) return null;
  for (let n = url.parent; n; n = n.parent) {
    // 只排除**标准图片**（有 `(target)`，整体换成 widget）：`![https://x]` 没有目标、不是图片，里面的字面 URL 按方括号
    // 文本处理（change fix-bracket-bare-url-link-dec12）；`![[…]]` 嵌入落在 wikilink 区间里，照旧不入选。
    if (n.name === "Image") {
      if (standardImageTarget(n, (from, to) => doc.sliceString(from, to)) !== null) return null;
      // 防御性冗余（评审 r1 P3-2，有意保留）：现行 lezer 把 `![[x]]` 解析成 `Image > LinkMark, Link"[x]", LinkMark`，嵌入里的
      // URL 先被下面 Link 分支的 wikilink 区间排除截住，这一行走不到、也没有测试能区分它。保留它是为了不让「嵌入归 wikilink 层」
      // 依赖那个内层 `Link` 的存在：语法形状一旦变化（parser 升级），没有它嵌入里的 URL 会被叠一层字面链接。形状假设由单测
      //「`![[…]]` 嵌入的语法形状」钉住，形状变了那条先红。
      if (withinWikilinkSpan(doc, n.from, n.to)) return null;
    }
    // 只排除**标准链接**（有 `(target)` 的 `Link`）：方括号文本 `[甲 https://x 乙]` / `[甲 <https://x> 乙]` 在
    // 语法树里也是 `Link`，里面的字面 URL 按普通文本里的同一形态处理（change fix-emphasis-nested-inline-dec12
    // 评审 r1-delta P3-1 放开角括号，change fix-bracket-bare-url-link-dec12 放开裸 URL）。判据与装饰层的
    // Link 分支同一份：`standardLinkParts` 为空 = 不是标准链接；落在 wikilink 词法区间里的照旧不入选。
    if (n.name === "Link") {
      if (standardLinkParts(n, doc) !== null) return null;
      if (withinWikilinkSpan(doc, n.from, n.to)) return null;
    }
  }
  const parent = url.parent;
  // 显式定界语法（角括号 / 定义行）保留完整 URL；只有裸 URL 走文本边界（判据在 urlNodeTarget，面板共用）。
  const raw = doc.sliceString(url.from, url.to);
  const target = urlNodeTarget(url, raw);
  if (target === "") return null;
  const to = url.from + target.length;
  const form = classifyLinkTarget(target);
  if (form.kind !== "external") return null;
  if (parent !== null && parent.name === "Autolink") {
    const angleMarks: { from: number; to: number }[] = [];
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.name === "LinkMark") angleMarks.push({ from: child.from, to: child.to });
    }
    return {
      from: url.from,
      to,
      target,
      form,
      markAt: parent.to,
      revealFrom: parent.from,
      revealTo: parent.to,
      angleMarks,
    };
  }
  const definition = parent !== null && parent.name === "LinkReference" ? parent : null;
  return {
    from: url.from,
    to,
    target,
    form,
    markAt: to,
    revealFrom: definition === null ? url.from : definition.from,
    revealTo: definition === null ? to : definition.to,
    angleMarks: [],
  };
}

/**
 * 字面 URL 是否处在显露态（选区严格触及 revealFrom..revealTo）：显露即撤下链接样式与尾标。装饰层（livePreview 的 URL 分支）与
 * 语法样式层（link-syntax-style.ts）共用这一处判据（change fix-url-link-style-dec20）。
 */
export function literalLinkRevealed(state: EditorState, literal: LiteralLink): boolean {
  return touchesSource(state, literal.revealFrom, literal.revealTo);
}

/**
 * 光标位置上的字面 URL（没有则 null）。两侧 `resolveInner` 试起点的理由与
 * `standardLinkAt` 完全相同：打开一份**首字符就是裸 URL** 的文件时选区复位到 0，
 * 恰是 URL 节点的起点，`resolveInner(pos, 0)` 会给出父节点（Paragraph / Document）。
 * 语法树同步推进的理由也同款（大文档刚打开时快照可能还没覆盖到光标处）。
 *
 * 另补一条**末位端点**（M272 真实桌面验收实测到）：光标停在 `<https://x>|` 里 `>` 那个位置上
 *（= URL 节点的 `to`）时，两侧 `resolveInner` 都落到尖括号 / 父节点上，取不到 URL——而渲染态下
 * 那个位置**就是 URL 文本的末尾**，用户认的就是「光标在链接上」（与起点算在链接上同一条口径）。
 * 因此往左邻位再问一次，且只接受「该 URL 的末位正好是 pos」的结果，避免把相邻文本的链接误算进来。
 */
export function literalLinkAt(state: EditorState, pos: number): LiteralLink | null {
  const tree = ensureSyntaxTree(state, pos, 25) ?? syntaxTree(state);
  for (const side of [0, 1] as const) {
    const link = literalLinkOfNode(tree.resolveInner(pos, side), state.doc);
    // 裸 URL 的 `URL` 节点可能比实际目标长（中文 / 全角标点被 GFM 吞进来）：位置落在边界
    // 之后时不是链接。显式形态的 `to` 就是节点末端，这一条对它们无影响。
    if (link !== null && pos >= link.from && pos <= link.to) return link;
  }
  if (pos > 0) {
    const left = literalLinkOfNode(tree.resolveInner(pos - 1, 0), state.doc);
    if (left !== null && left.to === pos) return left;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 光标处的图片引用（change add-image-reveal-and-cmd-enter-dec12：⌘⏎ 查看图片）
// ---------------------------------------------------------------------------

/** 图片引用的源码区间。 */
export interface ImageRef {
  from: number;
  to: number;
}

/**
 * 光标位置上的图片引用（标准 `![alt](path)` 或方言 `![[file]]`），没有则 null。
 *
 * 边界：**起点算、终点不算**（`from <= pos < to`，与 wikilink 判定同口径）——两条引用首尾相接时共用的位置归后一条。
 * 只判「这里有没有一条图片引用」：它渲染没渲染成图、图片是否加载成功，由取图的一方按 DOM 里有没有终态 `<img>` 判
 *（src/preview/image-activation.ts 的 openImageAt）。套在链接里的图片同样给出区间；链接先于图片是调用方的次序。
 * 代码上下文里的图片语法不算（那里本就不渲染）。
 */
export function imageRefAt(state: EditorState, pos: number): ImageRef | null {
  const tree = ensureSyntaxTree(state, pos, 25) ?? syntaxTree(state);
  for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) {
    // 只认标准图片（有 `(target)`，change fix-bracket-bare-url-link-dec12）：无目标的 `![S]` 不是图片、不渲染成 widget。
    if (n.name === "Image" && n.from <= pos && pos < n.to && standardImageTarget(n, (a, b) => state.doc.sliceString(a, b)) !== null) {
      return { from: n.from, to: n.to };
    }
  }
  if (pos >= state.doc.length) return null;
  const line = state.doc.lineAt(pos);
  for (const span of findWikilinkSpans(line.text)) {
    const from = line.from + span.from;
    const to = line.from + span.to;
    if (!span.embed || pos < from || pos >= to) continue;
    if (codeContextAt(tree, from, state.doc.length) !== "outside") return null;
    return { from, to };
  }
  return null;
}


/**
 * 显露态（原文与图片并显）下图片 widget 的挂载位置——livePreview 的 pushImageRef 与 image-activation 的反查共用这一份
 *（change add-image-reveal-and-cmd-enter-dec12，评审 r1 P3-1：反查不能按文本匹配猜，两张相同图片首尾紧贴时会认错）。
 * 图片在某条标准链接里时挂在**最近那条标准链接**的末尾（链接原文整条在上、图片在下），否则挂在引用自己的末尾。
 * `node` 是标准图片的 `Image` 节点；方言嵌入 `![[…]]` 没有这样的节点，挂载位置就是引用终点（调用方直接给 to）。
 */
export function imageRevealAnchorOfNode(node: SyntaxNode, doc: DocText): number {
  for (let n: SyntaxNode | null = node.parent; n; n = n.parent) {
    if (n.name === "Link" && standardLinkParts(n, doc) !== null) return n.to;
  }
  return node.to;
}

/** 同上，按引用区间取：区间是标准图片节点时按节点算，否则（方言嵌入）是引用终点。 */
export function imageRevealAnchor(state: EditorState, ref: ImageRef): number {
  const tree = ensureSyntaxTree(state, ref.from, 25) ?? syntaxTree(state);
  for (let n: SyntaxNode | null = tree.resolveInner(ref.from, 1); n; n = n.parent) {
    if (n.name === "Image" && n.from === ref.from && n.to === ref.to) return imageRevealAnchorOfNode(n, state.doc);
  }
  return ref.to;
}
