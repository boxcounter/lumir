// 附件图片显示（attachment-display capability）。
// 字节来源契约（add-vault-workspace 裁决点 A，invoke+base64 形态）：
//   invoke<string>("fs_read_attachment", { path }) → base64，错误走 CommandError 信封。
// vault 波未合并前：默认 provider 已按该契约编码，调用会失败并自然走占位路径；
// vault 合并后由装配处经 EditorHandle.setAttachmentProvider 注入真实索引
//（全 vault 相对路径列表）。
//
// 打开/展示分类注册表（M130 收敛、dotfile-jsonc-highlight 起含文件名表）：本文件是
// 「文件 → 打开/展示分类 + code 语言名 + 附件 MIME」的唯一事实源，tree.ts（展示与点击
// 分类）、editor.ts（模式裁决与语言包解析）、main.ts（附件 data: URL 的 MIME、状态栏语言名
// 与磁盘 revision 登记门）都从这里消费，模块内不再各自维护集合。**可编辑性**
//（editable-non-md-files）同样只有这里一处判据（isEditableFileClass / isEditablePath），
// 文件树、编辑器与保存链路都消费它。落点理由：本模块已持有 extensionOf 与 MIME 表，且在
// 依赖图上位于 editor 之下（editor → attachments），注册表放这里不引环；image/binary
// 分类与附件展示本就同源。
//
// **两个查询口的分工**（REVIEW.md 「同一语义两处真源」条：同一语义一处真源，共存时写清分工）：
//   - `fileClassOfPath` / `codeLanguageOfPath`（path 版）= **文件打开裁决的唯一入口**。
//     它们先按 basename 精确查文件名表（`.gitignore` / `.gitattributes` 这类名字约定），
//     再回落到扩展名表。任何手里有路径的消费点都必须走这两个。
//   - `fileClass(ext)` / `codeLanguage(ext)`（ext 版）= **无路径上下文的底层查询**，
//     只按扩展名判（MIME 派生、文件名解析等本就没有「打开哪个文件」语义的地方）。
// 两个匹配表的键集不重叠（文件名表的键都带前导点、扩展名表的键都不带），判定顺序因此
// 只影响将来扩展：文件名是比扩展名**更具体**的信号，必须优先（spec 的判定顺序条款）。

import { invoke } from "@tauri-apps/api/core";
import { WidgetType, type EditorView } from "@codemirror/view";
import { GFM, parser as markdownParser } from "@lezer/markdown";
import { footnoteSyntax } from "./footnote-syntax";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { errorMessage } from "../ipc";
import { t } from "../copy";
import { retargetImageActivation, wireImageActivation } from "./image-activation";
import type { ImageViewer } from "./image-activation";
import { BLOCK_TRIGGER_CLASS, IMAGE_QUOTE_TRIGGER_CLASS, QUOTE_ICON } from "./block-trigger";
import { codeContextAt } from "./code-context";
import { detectFrontmatter } from "./frontmatter";
import { createLinkMarkElement, IMAGE_LINK_MARK_CLASS } from "./link-mark";
import { standardImageTarget } from "./links";
import { previewRefresh } from "./preview-refresh";
import { findTables, tableAt } from "./table";
import { findWikilinkSpans } from "./wikilinks";
import type { WikilinkResolver } from "./livePreview";
// 浮动钮钳制的**同一份**实现（change add-image-quote-to-chat 的 spec：引用钮与文本选区摘录钮
// 同一钳制口径）。MUST NOT 在预览层复制一份算式（REVIEW.md「同一语义两处真源」条）。
import { clampGestureButton } from "../quote-gesture";

/** 扩展名的打开/展示分类。md = Markdown（md 模式，可编辑 + live preview）；
 *  code = code 模式（有语言包则高亮，无则纯文本）；image = 图片附件；
 *  binary = 明确二进制（不读原文，提示「暂不支持预览」）；text = 未收录扩展或
 *  无扩展名线索（按原文打开）。**可编辑性**见 `isEditableFileClass`：md/code/text
 *  三类可编辑，image/binary 不进编辑器（editable-non-md-files 起，M130 的只读口径已解除）。 */
export type FileClass = "md" | "image" | "binary" | "code" | "text";

/** Markdown 扩展名（md 模式 + 保存链接路的准入集合）。 */
const MD_EXTENSIONS = ["md", "markdown"];

/** code 模式扩展名 → legacy-modes 语言名；null = 该扩展无对应语言包（纯文本只读）。
 *  值域即 preview/code.ts 的 LANGUAGES 键（那张表的 `Record<CodeLanguage, …>` 编译期
 *  强制两边一致）。收录口径 = 原 tree.ts CODE_EXTS 与 editor.ts CODE_EXTENSIONS 的并集，
 *  差集逐项裁决：hpp → cpp、bash/zsh → shell、svelte → html（与 vue 同口径：SFC
 *  按 html 兜底）、php → null（legacy-modes 无 php mode，不用近似 parser 冒充高亮）、
 *  cc → cpp、scss → css(sCSS)。裁决记录见 openspec change non-md-readonly-open。 */
const CODE_EXTENSIONS = {
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  go: "go",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  java: "java",
  rb: "ruby",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  json: "json",
  jsonc: "jsonc",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
  css: "css",
  scss: "scss",
  html: "html",
  vue: "html",
  svelte: "html",
  xml: "xml",
  swift: "swift",
  kt: "kotlin",
  lua: "lua",
  sql: "sql",
  php: null,
} as const;

/** **文件名注册表**（basename 精确、大小写敏感）：名字约定 → code 语言名。值域并入
 *  `CodeLanguage`（与 `CODE_EXTENSIONS` 一起构成语言名的两个来源）。
 *
 *  只收 Alex 点名的两个精确 basename（change dotfile-jsonc-highlight 的 D3 裁决）：不匹配
 *  `foo.gitignore` 这类扩展名形态，也不顺带收录 `.gitmodules` / `.gitkeep` 等——每个名字都要
 *  核一门语法（`.gitmodules` 是 INI），语法正确性责任面不无需求地扩张。
 *
 *  MUST NOT 走 `extensionOf` 的 dotfile 口径取巧（把 `gitignore` 当扩展名塞进
 *  `CODE_EXTENSIONS`）：那会误命中 `foo.gitignore`、漏掉无点 basename，并把「名字约定」
 *  伪装成「扩展名」（design §6 V3）。 */
const FILENAME_LANGUAGES = {
  ".gitignore": "gitignore",
  ".gitattributes": "gitattributes",
} as const;

/** code 模式的语言名（注册表推导，两个来源的并集）；preview/code.ts 的 LANGUAGES 用它约束
 *  实现覆盖（`Record<CodeLanguage, StreamLanguage>`：键缺失或多出都在那边编译失败）。 */
export type CodeLanguage =
  | NonNullable<(typeof CODE_EXTENSIONS)[keyof typeof CODE_EXTENSIONS]>
  | (typeof FILENAME_LANGUAGES)[keyof typeof FILENAME_LANGUAGES];

/** image 扩展名 → data: URL 的 MIME。键集即 image 分类（文件树展示与附件渲染同源；
 *  heic 原先只在文件树的展示集合里，收敛后一并进入附件 MIME 与 isImageName）。 */
const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  heic: "image/heic",
};

/** 明确二进制的扩展名：直接「暂不支持预览」，不浪费一次读取。 */
const BINARY_EXTENSIONS = [
  "pdf", "zip", "gz", "tar", "rar", "7z", "dmg", "exe", "dll", "so", "dylib",
  "app", "jar", "class", "wasm", "ttf", "otf", "woff", "woff2", "mp3", "mp4",
  "mov", "avi", "mkv", "wav", "flac", "sqlite", "db", "icns", "doc", "docx",
  "xls", "xlsx", "ppt", "pptx", "sketch", "fig",
];

interface ExtensionInfo {
  class: FileClass;
  language?: CodeLanguage;
  mime?: string;
}

/** ext（小写、不含点）→ 分类/语言/MIME；未收录的扩展不在此表（消费侧按 text 处理）。 */
const REGISTRY: ReadonlyMap<string, ExtensionInfo> = (() => {
  const map = new Map<string, ExtensionInfo>();
  for (const ext of MD_EXTENSIONS) map.set(ext, { class: "md" });
  for (const [ext, mime] of Object.entries(IMAGE_MIME)) map.set(ext, { class: "image", mime });
  for (const ext of BINARY_EXTENSIONS) map.set(ext, { class: "binary" });
  for (const [ext, language] of Object.entries(CODE_EXTENSIONS)) {
    map.set(ext, language === null ? { class: "code" } : { class: "code", language });
  }
  return map;
})();

/** basename（路径末段）→ 分类/语言；由 `FILENAME_LANGUAGES` 派生，条目一律 code 类。
 *  键集与 `REGISTRY` 的键集不重叠：本表的键都带前导点，那张表的键都不带。 */
const FILENAME_REGISTRY: ReadonlyMap<string, ExtensionInfo> = new Map(
  Object.entries(FILENAME_LANGUAGES).map(([basename, language]) => [
    basename,
    { class: "code", language } satisfies ExtensionInfo,
  ]),
);

/** 路径的 basename（末段；与 tree.ts 的 baseName 同口径）。 */
function basenameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** 路径取扩展名（小写、不含点）；basename 无点（`LICENSE`/`Makefile`）返回空串 ""。
 *  口径（M130 收敛时统一，原先各模块不同）：只按 basename 里最后一个点切分——
 *  无点 basename → ""；dotfile `.gitignore` → "gitignore"（tree.ts 旧口径把点开头视为
 *  无扩展名，收敛后不再如此）。
 *  "" 与未收录扩展在分类上都是「未收录」（`fileClassOfPath` 返回 text）；模式裁决对两者的
 *  处置也一致：**code 模式**（见 editor.ts modeForPath——非 md 一律 code，含无扩展名；
 *  配置 `editor.mode` 只对没有文件上下文的文档有意义），自 editable-non-md-files 起
 *  这些文件一律**可编辑**（isEditablePath 对 text 类返回真）。 */
export function extensionOf(path: string): string {
  const base = basenameOf(path);
  const dot = base.lastIndexOf(".");
  return dot < 0 ? "" : base.slice(dot + 1).toLowerCase();
}

/** 扩展名分类；未收录（含无扩展名的 ""）按 text——按原文打开，不读成二进制。
 *  **只按扩展名判**：打开文件请用 `fileClassOfPath`（文件名约定在那里生效）。 */
export function fileClass(ext: string): FileClass {
  return REGISTRY.get(ext)?.class ?? "text";
}

/** 路径分类（**文件打开裁决的唯一入口**）：basename 精确命中文件名表（大小写敏感）优先，
 *  否则按扩展名走 `REGISTRY`，均未命中落 text（既有口径不变）。 */
export function fileClassOfPath(path: string): FileClass {
  return FILENAME_REGISTRY.get(basenameOf(path))?.class ?? fileClass(extensionOf(path));
}

/** 可编辑文本类（editable-non-md-files，裁决 D1「注册表全量文本类」）：md / code / text
 *  三类以可编辑形态进编辑器（md 走 live preview，code 走纯文本 + 高亮）；image / binary
 *  类 MUST NOT 进编辑器（文件树分流 +「暂不支持预览」提示，见 tree.ts 的 openKind）。
 *
 *  本函数是「按文件类裁决可编辑性」的**唯一判据**：editor.ts（会话 editable 标志）、
 *  main.ts（磁盘 revision 登记门）、save-controller.ts（保存基准闸）全部同源消费它，
 *  任何一处都 MUST NOT 另写一份「哪些扩展可编辑」的集合（REVIEW.md 「同一语义两处真源」条——M130 的
 *  保存死态根因正是两套扩展名集合的差集）。 */
export function isEditableFileClass(cls: FileClass): boolean {
  return cls === "md" || cls === "code" || cls === "text";
}

/** 路径级可编辑判据：无文件上下文（path 缺失：空态 / 新建文档）按现状可编辑——它们的
 *  模式由配置 `editor.mode` 决定；有路径时按注册表裁决。 */
export function isEditablePath(path: string | undefined): boolean {
  return path === undefined || isEditableFileClass(fileClassOfPath(path));
}

/** 注册表里 image/binary 两类的**全部扩展名**（升序）。保存守卫的拒绝清单事实源：
 *  Rust 侧 `src-tauri/src/fs_io.rs` 的 `SAVE_REJECTED_EXTENSIONS` 与本函数逐项对账
 *  （`tests/unit/registry-drift.test.ts`，任一侧漂移即红）。 */
export function nonTextExtensions(): string[] {
  return [...REGISTRY]
    .filter(([, info]) => !isEditableFileClass(info.class))
    .map(([ext]) => ext)
    .sort();
}

/** code 模式的语言名；不是 code 类或该扩展无语言包时返回 null（纯文本不着色）。
 *  **只按扩展名判**：打开文件请用 `codeLanguageOfPath`（文件名约定在那里生效）。 */
export function codeLanguage(ext: string): CodeLanguage | null {
  return REGISTRY.get(ext)?.language ?? null;
}

/** 路径的语言名（与 `fileClassOfPath` 同一判定顺序）：文件名表优先，其次扩展名表，
 *  未命中或该文件无语言包时返回 null（纯文本不着色）。 */
export function codeLanguageOfPath(path: string): CodeLanguage | null {
  return FILENAME_REGISTRY.get(basenameOf(path))?.language ?? codeLanguage(extensionOf(path));
}

/** 附件 data: URL 的 MIME；仅 image 类收录，其余返回 undefined（调用侧兜底）。 */
export function mimeTypeOf(ext: string): string | undefined {
  return REGISTRY.get(ext)?.mime;
}

export function isImageName(name: string): boolean {
  return fileClass(extensionOf(name)) === "image";
}

// ---------------------------------------------------------------------------
// 可引用格式（M662，change quote-pipeline-consistency-oct24；M666 加入 svg 的栅格化路径）：
// 能落进 harness 内容寻址存储的源图片格式。**这是前端唯一的「可引用」判定面**——预览层认
// 10 种图片（`IMAGE_MIME`，渲染能力），可引用只是其中一个子集（写原语收 png / jpeg / webp /
// svg）。枚举认 10 种、落盘认 3 种时，中间那 7 种必然走「枚举成功 → 落盘拒绝」的半成功路径
// （survey §4.3 的结构问题）；M666 把 svg 从那个差集里摘出来——它在写入口栅格化成位图后落盘。
//
// 单一真源在 Rust 的 `fs_io::ATTACHMENT_TARGETS`（写入口的判定面，后端必须自证）；这里逐项
// 镜像，并由 `tests/unit/attachment-format-drift.test.ts` 双向对账（任一侧漂移即红）。跨语言
// 共享不了内存，能共享的是同一份清单 + 一条机器判据——与 `SAVE_REJECTED_EXTENSIONS` 的处置
// 同款（REVIEW.md「同一语义两处真源」条）。
//
// 表里**不镜像转换口径**（栅格化 / 转码 / 原样）：那是后端实现细节，前端只需要「能不能引用」
// 与「落盘是什么扩展名」。转换口径本身由 Rust 侧单测钉住（`svg_target_is_rasterized_not_passed_through`
// 断言 svg 档必须是 `RasterizeSvg`，防有人把它「简化」成原样落盘）。
// ---------------------------------------------------------------------------

/** 可引用格式表（源扩展名 → 落盘扩展名）：镜像 Rust `fs_io::ATTACHMENT_TARGETS` 的两列
 *  （源 MIME / 落盘扩展名）。MIME 由 `IMAGE_MIME` 派生，不第三份表。 */
const QUOTABLE_TARGETS: ReadonlyArray<{ readonly source: string; readonly stored: string }> = [
  { source: "png", stored: "webp" }, // png 转码成 WebP（无损）
  { source: "jpg", stored: "jpg" },
  { source: "jpeg", stored: "jpg" },
  { source: "webp", stored: "webp" },
  // svg：写入口先栅格化成位图再转码（M666，方向裁决 Alex 2026-10-24「好，采纳 A」）。
  // 落盘仍是 webp ⇒ 缩略图 / 投递 / 恢复与位图同一条路；MUST NOT 原样落盘 SVG。
  { source: "svg", stored: "webp" },
];

/** 可引用的源图片扩展名（小写、不含点）。 */
export const QUOTABLE_IMAGE_EXTENSIONS: readonly string[] = QUOTABLE_TARGETS.map((item) => item.source);

/** 落盘扩展名集合（升序）：harness 内容寻址名合法扩展名的前端读数（与后端
 *  `is_attachment_name` / `mime_of_name` 同源于同一张表的落盘列）。 */
export const ATTACHMENT_STORED_EXTENSIONS: readonly string[] = [
  ...new Set(QUOTABLE_TARGETS.map((item) => item.stored)),
].sort();

/** 该名字是否是可引用的图片（按扩展名判，与 `isImageName` 同一底层查询）。 */
export function isQuotableImageName(name: string): boolean {
  return QUOTABLE_IMAGE_EXTENSIONS.includes(extensionOf(name));
}

/** 可引用格式的 MIME 集合（去重、升序）：引用路径的预检与漂移对账共用的同一份派生值
 *  （jpg / jpeg 同属 image/jpeg，集合是去重后的）。 */
export function quotableImageMimes(): string[] {
  return [
    ...new Set(
      QUOTABLE_IMAGE_EXTENSIONS.map((ext) => mimeTypeOf(ext)).filter(
        (mime): mime is string => mime !== undefined,
      ),
    ),
  ].sort();
}

/** harness 内容寻址名的回读 MIME（缩略图 blob 的 `type`）：扩展名只认落盘扩展名表（与后端
 *  `mime_of_name` 同一份集合），MIME 取注册表同一份表；表外（旧留存 / 坏数据——后端
 *  `is_attachment_name` 不放行，理论上不可达）回落 `image/webp`，与后端 `mime_of_name` 的
 *  防御分支同口径（M662 收敛：此前是 `endsWith(".jpg") ? jpeg : webp` 的本地二分）。 */
export function attachmentMimeOfName(name: string): string {
  const ext = extensionOf(name);
  if (!ATTACHMENT_STORED_EXTENSIONS.includes(ext)) return "image/webp";
  return mimeTypeOf(ext) ?? "image/webp";
}

/** 摘录原文里的图片引用数（M662，change quote-pipeline-consistency-oct24；派生读数，仅呈现层）。
 *
 *  判据与选区枚举（`collectImageRefs`）**同源**，只是输入从编辑器状态换成一段文本：
 *   - 标准 md 图片：GFM 语法树的 `Image` 节点（与装饰层同一解析器配置）；
 *   - `![[…]]` embed：`findWikilinkSpans` 的 embed 分支（与装饰层同一词法）；
 *   - 渲染不出 `<img>` 的引用不算：代码上下文、表格内、远程 http(s)、非图片扩展
 *     （与 `collectImageRefs` 的每个 `continue` 逐条对应）；
 *   - 同一目标只算一次（枚举侧同样按路径去重）。
 *
 *  `currentFilePath` 给定时标准图片按它解析相对路径（`resolveImagePath` 同一口径），缺省按
 *  vault 根相对。结果只进人侧读数（引用卡片的 D587 角标），不进卡片数据模型 / 序列化 / 投递。
 */
export function countExcerptImageRefs(text: string, currentFilePath?: string): number {
  if (text === "") return 0;
  // 逐键击的整面重渲会反复算同一张卡片（卡片的摘录原文不会因为用户在段落里打字而变）：
  // 按「来源路径 + 原文」缓存。解析成本实测 ~6ms / 40KB（M662），不缓存就落进 keypress-to-paint
  // 的预算里。容量上限只为不随面板长驻无限增长（插入顺序淘汰）。
  const cacheKey = `${currentFilePath ?? ""}\u0000${text}`;
  const cached = excerptImageCountCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const tree = excerptParser.parse(text);
  const seen = new Set<string>();
  tree.iterate({
    enter(ref) {
      if (ref.name !== "Image") return;
      // 表格内的标准图片不渲染：渲染层只放行行内 code / 强调系 / Link / URL（枚举侧同判据）。
      if (insideNodeNamed(tree, ref.from, "Table")) return;
      // 目标判据与渲染层同一份（links.ts 的 standardImageTarget：`]` 紧跟 `(target)`，取 `(` 之后的 URL）——`![www.x/a.png]`
      // 没有目标、不是图片；`![https://a](b.png)` 的目标是 `b.png`（change fix-bracket-bare-url-link-dec12）。
      const image = standardImageTarget(ref.node, (from, to) => text.slice(from, to));
      if (image === null) return;
      const target = image.target;
      // 远程 http(s) 引用没有字节来源（渲染层给空 payload 的幻影源），不可引用。
      if (/^https?:\/\//.test(target)) return;
      const path = resolveImagePath(target, currentFilePath);
      if (!isImageName(path)) return;
      seen.add(path);
    },
  });
  // `![[…]]` embed：findWikilinkSpans 的输入是单行文本，逐行扫、偏移回加到全文。
  let lineStart = 0;
  for (const line of text.split("\n")) {
    for (const span of findWikilinkSpans(line)) {
      if (!span.embed) continue;
      const from = lineStart + span.from;
      if (codeContextAt(tree, from, text.length) !== "outside") continue;
      if (insideNodeNamed(tree, from, "Table")) continue;
      const raw = line.slice(span.from, span.to);
      // `![[target|alias]]`：竖线后是显示参数，只取目标（与 resolveEmbeddedImagePath 同口径）。
      const target = raw.slice(3, -2).split("|")[0].trim();
      if (!isImageName(target)) continue;
      seen.add(target.replace(/^\.?\//, ""));
    }
    lineStart += line.length + 1;
  }
  const count = seen.size;
  excerptImageCountCache.set(cacheKey, count);
  if (excerptImageCountCache.size > EXCERPT_COUNT_CACHE_MAX) {
    const oldest = excerptImageCountCache.keys().next();
    if (!oldest.done) excerptImageCountCache.delete(oldest.value);
  }
  return count;
}

/** 摘录计数的小缓存与容量上限（见 `countExcerptImageRefs`）。 */
const excerptImageCountCache = new Map<string, number>();
const EXCERPT_COUNT_CACHE_MAX = 64;

/** 摘录计数用的解析器：与编辑器同一份 @lezer/markdown 配置（GFM，`src/editor.ts` 的
 *  `markdown({ extensions: [GFM, footnoteSyntax] })` 同款）——不是第二套 Markdown 判据。 */
const excerptParser = markdownParser.configure([GFM, footnoteSyntax]);

/** pos 是否落在名为 name 的语法节点内（只读语法树，零 DOM）。 */
function insideNodeNamed(tree: ReturnType<typeof markdownParser.parse>, pos: number, name: string): boolean {
  let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 0);
  while (node !== null) {
    if (node.name === name) return true;
    node = node.parent;
  }
  return false;
}

/** 附件能力提供者：文件名解析 + 字节读取，均由 vault 侧能力支撑。 */
export interface AttachmentProvider {
  /**
   * vault 内按文件名唯一匹配（裁决点 F 口径）：返回 vault 相对路径；
   * 无匹配返回 null；同名歧义按路径字典序取第一个（确定性，不随机）。
   */
  resolveByName(name: string): string | null;
  /** 按 vault 相对路径读取附件，返回 data: URL；失败 reject（CommandError 或 Error）。 */
  readDataUrl(path: string): Promise<string>;
}

/** 在路径列表内按文件名唯一匹配；matches 先按字典序排序保证歧义时确定性。 */
export function resolveByNameUnique(paths: readonly string[], name: string): string | null {
  const matches = paths
    .filter((p) => p.slice(p.lastIndexOf("/") + 1) === name)
    .sort();
  return matches.length > 0 ? matches[0] : null;
}

/**
 * 生产 provider：读取走 fs_read_attachment 契约；文件名匹配消费 vault 文件索引
 * （vault 波注入；未注入时 index 为空，wiki 引用一律走「附件未找到」占位）。
 */
export function createInvokeAttachmentProvider(
  index: () => readonly string[] = () => [],
): AttachmentProvider {
  return {
    resolveByName: (name) => resolveByNameUnique(index(), name),
    async readDataUrl(path) {
      const base64 = await invoke<string>("fs_read_attachment", { path });
      const mime = mimeTypeOf(extensionOf(path)) ?? "application/octet-stream";
      return `data:${mime};base64,${base64}`;
    },
  };
}

/** 目录部分（vault 相对路径）；无目录返回空串。 */
export function dirnameOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/**
 * 标准 md 图片路径解析（spec「附件路径解析口径」）：相对当前文件路径解析；
 * currentFilePath 缺失或解析结果逃逸 vault 根时，回退为 vault 根相对。
 *
 * 逃逸的处置是**钳到根**（多余的前导 `..` 直接丢掉），不再拿原 ref 递归一次——ref 自身以
 * `..` 开头时那样会以同一输入重进本函数，M662 实测 RangeError（栈溢出；摘录里带
 * `![](../../assets/a.png)` 这种路径就会踩到，且它在渲染热路径上）。
 */
export function resolveImagePath(ref: string, currentFilePath: string | undefined): string {
  const base = currentFilePath === undefined ? "" : dirnameOf(currentFilePath);
  const combined = base === "" ? ref : `${base}/${ref}`;
  const parts: string[] = [];
  for (const seg of combined.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      // 逃逸 vault 根：回退为 vault 根相对解析（钳到根）。
      if (parts.length > 0) parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.join("/");
}

// ---------------------------------------------------------------------------
// 选区内的图片枚举（change add-image-quote-to-chat design §2）
//
// 一次文本摘录手势要把选区里**已渲染的图片**一起带进 composer。判据与渲染层逐条相同，MUST NOT
// 在这里新写图片语法 / 代码上下文 / 表格判据：
//   - 标准 md 图片：语法树 `Image` 节点（collectSyntaxDecorations 的同一判据）；表格内的引用在
//     渲染层被整类跳过（表格只放行 InlineCode / 强调系 / Link / URL），这里同样跳过；
//   - `![[...]]`：`findWikilinkSpans` 的 embed 分支，语义解析走 resolver（与 buildWikilink
//     同判据），未接线时走降级路径（与 buildWikiEmbedWidget 同判据）；
//   - 代码上下文判据取 code-context.ts 的唯一实现（与 collectWikilinks 同款）。
// 渲染不出 `<img>` 的引用（远程 http(s) 的幻影源、解析不到、非图片扩展、笔记嵌入）一律跳过。
// ---------------------------------------------------------------------------

/** 选区内的一个图片引用：`from` / `to` 是引用原文在文档里的范围（去重与「只有图片」判定用），
 *  `path` 是解析后的 vault 相对路径（引用事务读 Vault 字节用），`rawRef` 是引用原文。 */
export interface ImageRef {
  from: number;
  to: number;
  path: string;
  rawRef: string;
}

/** collectImageRefs 的上下文面（PreviewContext 的三条查询的结构化最小面）。 */
export interface ImageRefContext {
  currentFilePath(): string | undefined;
  attachmentProvider(): AttachmentProvider | null;
  wikilinkResolver(): WikilinkResolver | null;
}

/**
 * 枚举文档区间 [from, to) 内的图片引用：按文档序、按路径去重（同一张图一次引用只带一次——
 * 避免同一份字节写两遍、也避免模型侧两张同图各占一个编号）。空区间 / 无图片返回空数组。
 */
export function collectImageRefs(
  state: EditorState,
  from: number,
  to: number,
  ctx: ImageRefContext,
): ImageRef[] {
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(state.doc.length, Math.max(from, to));
  if (hi <= lo) return [];
  const provider = ctx.attachmentProvider();
  if (provider === null) return []; // 附件能力未接线：所有引用都只渲染成占位，没有可引用的图片
  const { doc } = state;
  const tree = ensureSyntaxTree(state, hi, 25) ?? syntaxTree(state);
  const fm = detectFrontmatter(doc);
  const tables = findTables((start, end) => doc.sliceString(start, end), doc.length, tree, lo, hi);
  const refs: ImageRef[] = [];
  const overlaps = (start: number, end: number): boolean => start < hi && end > lo;

  tree.iterate({
    from: lo,
    to: hi,
    enter(ref) {
      if (ref.name !== "Image") return;
      if (!overlaps(ref.from, ref.to)) return;
      if (fm !== null && ref.from >= fm.from && ref.to <= fm.to) return;
      // 表格内（含降级表）的标准图片不渲染：渲染层只放行行内 code / 强调系 / Link / URL。
      if (tableAt(tables, ref.from, ref.to) !== undefined) return;
      // 目标判据与渲染层同一份（standardImageTarget，见 countExcerptImageRefs 的同名注释）。
      const image = standardImageTarget(ref.node, (start, end) => doc.sliceString(start, end));
      if (image === null) return;
      const target = image.target;
      // 远程 http(s) 引用没有字节来源（渲染层给空 payload 的幻影源，永远落占位），不可引用。
      if (/^https?:\/\//.test(target)) return;
      const path = resolveImagePath(target, ctx.currentFilePath());
      if (!isImageName(path)) return;
      refs.push({ from: ref.from, to: ref.to, path, rawRef: doc.sliceString(ref.from, ref.to) });
    },
  });

  const resolver = ctx.wikilinkResolver();
  let line = doc.lineAt(lo);
  while (line.from <= hi) {
    for (const span of findWikilinkSpans(line.text)) {
      if (!span.embed) continue;
      const spanFrom = line.from + span.from;
      const spanTo = line.from + span.to;
      if (!overlaps(spanFrom, spanTo)) continue;
      if (fm !== null && spanFrom >= fm.from && spanTo <= fm.to) continue;
      if (codeContextAt(tree, spanFrom, doc.length) !== "outside") continue;
      const raw = doc.sliceString(spanFrom, spanTo);
      const path = resolveEmbeddedImagePath(raw, resolver, provider);
      if (path === null) continue;
      refs.push({ from: spanFrom, to: spanTo, path, rawRef: raw });
    }
    if (line.number >= doc.lines) break;
    line = doc.line(line.number + 1);
  }

  refs.sort((a, b) => a.from - b.from);
  const seen = new Set<string>();
  return refs.filter((ref) => {
    if (seen.has(ref.path)) return false;
    seen.add(ref.path);
    return true;
  });
}

/** `![[...]]` → 图片的 vault 相对路径；解析不到 / 非图片 / 渲染层会给占位（笔记嵌入、未解析、
 *  provider 缺失已在上游排除）时返回 null。两条分支分别与 buildWikilink（有 resolver）与
 *  buildWikiEmbedWidget（无 resolver 的降级路径）逐条同判据。 */
function resolveEmbeddedImagePath(
  raw: string,
  resolver: WikilinkResolver | null,
  provider: AttachmentProvider,
): string | null {
  if (resolver !== null) {
    const result = resolver.resolve(raw);
    // pending（undefined）也跳过：解析尚未到达时装饰层只给 pending 样式、没有图片。
    // ambiguous 与 resolved 同档：渲染层对 embed 只看 `path`（binding 注释：ambiguous 的
    // `path` 是 chosen 目标），因此歧义但已选定目标的引用照常渲染成图片。
    if (result === undefined) return null;
    if (result.status !== "resolved" && result.status !== "ambiguous") return null;
    if (result.embed_target !== "attachment") return null;
    return result.path !== null && isImageName(result.path) ? result.path : null;
  }
  const target = raw.slice(3, -2).split("|")[0].trim();
  if (!isImageName(target)) return null;
  return target.includes("/") ? target.replace(/^\.?\//, "") : provider.resolveByName(target);
}

/** 替换区或其内容的可见尺寸（布局盒，单位 px）。 */
export interface ImageBox {
  width: number;
  height: number;
}

/** 图片态文案（deck D111–D113），与 `文案-Copy.md` 逐字一致：本组函数是那三条的唯一真源。 */
export function imageLoadingText(rawRef: string): string {
  return t("D111", { ref: rawRef });
}

export function imageReadErrorText(rawRef: string, reason: string): string {
  return t("D112", { ref: rawRef, reason });
}

/** 终态不可见的占位文案：成因中立（`<img>` 的 error 不携带原因，编不出准确成因），
 *  原始引用文本一律保留（alt 与路径都在其中）。 */
export function imageFallbackText(rawRef: string): string {
  return t("D113", { ref: rawRef });
}

/** 终态可见判据（纯函数）：替换区的**可见尺寸**非零才算画出来了。
 *  只读 naturalWidth/naturalHeight 不行——`width="100%"` + 仅 viewBox 的 svg 实测
 *  自然尺寸 300×100 而布局盒 0×0（design §8.1 实验矩阵）：内在尺寸对这一态看不见。 */
export function imageVisible(box: ImageBox): boolean {
  return box.width > 0 && box.height > 0;
}

/** 尺寸兜底取点（M178 的第二道保险，适用范围在 M182 后收窄）：替换区布局尺寸为零而引擎给出正
 *  自然尺寸时，按自然宽度设显式像素宽度（高度留 auto，宽高比由引擎的默认对象尺寸决定）；其余情况
 *  返回 null（走占位）。M182 起包装盒宽度与在场内容无关（theme.ts 的 `.cm-lp-image` `width: 100%`），
 *  「固有宽度不确定」的图片按栏宽填充、不再落到这里；本函数只兜引擎确实画不出可见像素的形态
 *  （如 `width="0"` 的 svg、解码失败后的零尺寸盒）。 */
export function imageFallbackWidth(box: ImageBox, natural: ImageBox): number | null {
  if (imageVisible(box)) return null;
  return imageVisible(natural) ? natural.width : null;
}

// ---------------------------------------------------------------------------
// 替换区尺寸的记忆与预留（M187）
//
// 缺陷现场：live preview 的装饰层只为渲染视口内的行建 widget（livePreview.ts 的视口增量），
// 行滚出渲染视口后 widget 被销毁。再次滚回来时 widget 从零重建——重建瞬间 DOM 里只有一行
// 「加载中…」文本，而 CM 的高度图里这个行块仍是上一次测得的整张图片高度。两个高度差一条
// 图片的差值，CM 的滚动锚定（`measure()` 的 scrollAnchorHeight 校正）如实把它翻译成一次
// scrollTop 位移：正文被推开一条图片的高度，字节到达后又被推回来。倒序慢滚经过图片时因此
// 出现「正文向下跳一下再弹回」；当图片底边正好压在正文区顶部（锚点落在该行块内）时，校正
// 无从抵消，用户看到的就是正文整体跳走、随后弹回原位——详见 docs/specs/image-reading.md §5。
//
// 落点：把「上次渲染出的替换区几何」按引用键记在会话内，重建时在字节到达前就按它把行高撑起来。
// 预留用 CSS 的比例式表达（`aspect-ratio` + 必要时 `max-width`），不写死像素高度：高度由浏览器
// 按当前栏宽算出，窗口变化后依然等于终态高度。预留样式挂在一个空的块级占位元素上（它挂进包装盒
// 里，包装盒自己的布局盒不动——M182 的宽度不变量拿包装盒当判据面）。
// ---------------------------------------------------------------------------

/** 重建时的预留样式：`aspectRatio` = 图片宽高比；`maxWidth` = 窄于栏宽的图片要钉住的宽度（px），
 *  `null` 表示不钉、让预留盒包住栏宽（两族的宽度规则见 §1）。 */
export interface ImageReserve {
  readonly aspectRatio: number;
  readonly maxWidth: number | null;
}

/** 替换区的渲染几何：`box` = 上次渲染出的图片布局盒，`column` = 那次渲染时的正文栏宽。 */
export interface ImageGeometry {
  readonly box: ImageBox;
  readonly column: number;
}

/**
 * 由上次渲染几何推出重建时的预留样式；几何不可用（零/负尺寸）时返回 null（不预留，走
 * 加载中状态的自然高度）。
 *
 * 窄图（上次渲染比栏宽窄）要把预留盒钉在那一档宽度上：这类引用的显示宽度是**图片自身的
 * 宽度**（§1 第一族），只给比例不给上限时预留盒会按栏宽算高度、比终态高一截。贴满栏宽的
 * 引用（含只声明 `viewBox` / 百分比宽的矢量图）反过来不能钉：它们的显示宽度就是栏宽，
 * 钉死会把窗口变宽后的显示宽度锁在旧值上（M182 的宽度不变量）。
 *
 * 判据只用「上次渲染坐标」与「那次渲染时的栏宽」，MUST NOT 用自然尺寸信号推断显示宽度
 * （该形态下 `naturalWidth` 是引擎的默认对象尺寸，§1 第二族）。
 */
export function imageReserve(geometry: ImageGeometry): ImageReserve | null {
  const { box, column } = geometry;
  if (!imageVisible(box)) return null;
  const narrow = column > 0 && box.width < column - 1;
  return { aspectRatio: box.width / box.height, maxWidth: narrow ? box.width : null };
}

/** 引用键 → 上次渲染几何。作用域是本会话（模块生存期）：切窗口 / 切文档都保留，
 *  下次重建同一个引用时直接可用。 */
const geometryCache = new Map<string, ImageGeometry>();

/** 缓存上限：只存两个数字，代价可忽略；限长只为「不无限增长」这一条。 */
const GEOMETRY_CACHE_LIMIT = 256;

/** 记下某引用的渲染几何（同键覆盖，超限淘汰最早的一条）。 */
export function rememberGeometry(key: string, geometry: ImageGeometry): void {
  geometryCache.delete(key);
  geometryCache.set(key, geometry);
  while (geometryCache.size > GEOMETRY_CACHE_LIMIT) {
    const oldest = geometryCache.keys().next().value;
    if (oldest === undefined) break;
    geometryCache.delete(oldest);
  }
}

/** 某引用的已知渲染几何；没有（本会话还没渲染过 / 已被失效）返回 undefined。 */
export function knownGeometry(key: string): ImageGeometry | undefined {
  return geometryCache.get(key);
}

/** 失效某引用的几何：字节读不到、终态不可见（图片可能已被换掉）时用——留着它会让重建时
 *  按旧尺寸预留一块空间，而终态是占位块。 */
export function forgetGeometry(key: string): void {
  geometryCache.delete(key);
}

/** 单击终态渲染出的图片放大查看的接线口（句柄形状与点击手势见 ./image-activation）。未接线（无 lightbox
 *  句柄的纯桩 / 单测）时不传——图片因此没有点击路径，与 attachmentProvider 未接线即走占位同一口径。 */
export type ImageOpenHandler = ImageViewer;

/** 图片引用钮的接线口（change add-image-quote-to-chat）：点击图片右下角的「摘录到对话」钮时
 *  回调——`key` 是解析后的 vault 相对路径（widget 已有），`rawRef` 只用于人侧 / 错误提示。
 *  未接线时不渲染钮（与 onDoubleClick 同一口径：能力没装配是结构性表现，不是一条开关）。 */
export type ImageQuoteHandler = (key: string, rawRef: string) => void;

/** 图片所在的渲染态标准链接（change fix-linked-image-arrow-wrap-dec13）。
 *  - `mark`：外层链接交给图片画的尾标字符（`↗︎` / `→`）——只在图片恰好是链接全部显示内容时给；其余（链接里还有文字、多张图、
 *    强调包着图片）为 null，尾标照旧挂在链接末尾。
 *  - `active`：外层链接是否可激活（不是 blocked、不缺解析基准；与 livePreview 的 linkClassFor 同一判据）。可激活时单击 / ⌘-点击
 *    按外层链接、从不放大，图片显示链接手形；不可激活时链接不拦截点击、单击照旧放大，保留放大光标（ADR 0010 第 1 条外观如实）。 */
export interface ImageLink {
  readonly mark: string | null;
  readonly active: boolean;
}

/** 引用钮贴图片右下角内侧的留白（px；与 style.css 的 `.lumir-image-quote-trigger` 同值）。 */
const IMAGE_QUOTE_INSET = 6;

/**
 * 引用钮的落位（纯函数，change add-image-quote-to-chat 的「同一钳制口径」条款）：
 * 期望落点 = 图片右下角内侧 6px；再按既有浮动钮钳制（`clampGestureButton`，与文本选区摘录钮
 * 同一份实现）把钮**整体**收进可视带——图片比可视区高 / 宽时（长图、横向滚动），钮不会落在
 * 可视区之外。`image` / `box` / `band` 必须在同一坐标空间（本函数用「相对挂载盒」的坐标）。
 */
export function imageQuoteButtonPlacement(
  image: { left: number; right: number; top: number; bottom: number },
  box: { left: number; top: number },
  band: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
): { left: number; top: number } {
  return clampGestureButton(
    {
      left: image.right - box.left - size.width - IMAGE_QUOTE_INSET,
      top: image.bottom - box.top - size.height - IMAGE_QUOTE_INSET,
    },
    size,
    band,
  );
}

/** 显露态图片引用原文的标记类（change add-image-reveal-and-cmd-enter-dec12，显露 C「原文与图片并显」）：livePreview 的
 *  pushImageRef 把它挂在原文上；表格全屏快照的克隆清理（src/table-fullscreen.ts 的 cleanSnapshot）据此摘掉原文，快照里只留图片。 */
export const IMAGE_SOURCE_CLASS = "cm-lp-image-source";

const widgetViews = new WeakMap<Element, EditorView>();
let widgetResize: ResizeObserver | null = null;
function observeWidgetSize(dom: HTMLElement, view: EditorView): void {
  if (typeof ResizeObserver === "undefined") return;
  widgetResize ??= new ResizeObserver((entries) => {
    const views = new Set<EditorView>();
    for (const entry of entries) {
      const owner = widgetViews.get(entry.target);
      if (owner !== undefined) views.add(owner);
    }
    for (const owner of views) owner.requestMeasure();
  });
  widgetViews.set(dom, view);
  widgetResize.observe(dom);
}
/**
 * 测量之后的变矮（fix-image-click-offset-dec20）：CM 只在 contentDOM 高度变化或装饰变化时重量行高，而 contentDOM 的 min-height
 * 钉在高度表总高上——widget 变矮时 contentDOM 高度不变，requestMeasure 也量不到（@codemirror/view 6.43.15 ViewState.measure）。
 * 仍可能变矮的路径（重建时按缓存预留、终态却是失败占位或更矮的图）在终态后比较前后高度：变矮时给该引用记一代，派发
 * previewRefresh 让装饰重建；新一代 widget 与旧的不 eq，CM 把该行当变化范围原地更新（updateDOM），随后必然重量该行。
 */
const shrinkGeneration = new Map<string, number>();
function reportShrink(view: EditorView | undefined, key: string, before: number, wrap: HTMLElement): void {
  if (view === undefined || !wrap.isConnected) return;
  if (wrap.getBoundingClientRect().height >= before - 0.5) return;
  shrinkGeneration.set(key, (shrinkGeneration.get(key) ?? 0) + 1);
  setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: previewRefresh.of(null) });
  }, 0);
}
function unobserveWidgetSize(dom: HTMLElement): void {
  widgetViews.delete(dom);
  widgetResize?.unobserve(dom);
}

/** 内联图片 widget：异步读字节，成功渲染 <img>，读取失败 / 解码失败 / 渲染不出可见像素时
 *  原地换可见占位（不抛错、不破图、不留零高度空白）。
 *
 *  MUST 只经 `<img>`（含 `data:` URL）渲染，不得把 SVG 内容内联进 DOM：图片上下文关闭脚本执行
 *  与外部资源解析，内联插入会同时打开两者（规范依据与被禁的四条实现路径见
 *  openspec/changes/archive/2026-09-18-image-svg-and-fallback/design.md §4）。 */
export class ImageWidget extends WidgetType {
  readonly key: string;
  readonly load: () => Promise<string>;
  readonly rawRef: string;
  /** 放大查看的句柄（未接线时为 undefined）。 */
  readonly onOpen: ImageOpenHandler | undefined;
  /** 图片引用钮的回调（未接线时为 undefined——钮不渲染）。 */
  readonly onQuote: ImageQuoteHandler | undefined;
  /**
   * 外层链接的尾标（change fix-linked-image-arrow-wrap-dec13）：图片恰好是一条渲染态标准链接的全部显示内容时，装饰层把该链接的
   * 尾标字符交给这里，画在挂载盒右下角外侧、与图片同一行框（链接自己不再单独出尾标 widget）；其余图片为 undefined。
   * 带尾标的图片给尾标让出宽度（theme.ts 的 `.cm-lp-image-linked`），宽度公式因此是 min(固有宽, 栏宽 − 尾标宽)。
   */
  readonly link: ImageLink | undefined;
  /** 测量后变矮的代数（见 reportShrink）：只用于让 CM 把变矮的那一行当变化范围重量。 */
  readonly generation: number;

  constructor(
    key: string,
    load: () => Promise<string>,
    rawRef: string,
    onOpen?: ImageOpenHandler,
    onQuote?: ImageQuoteHandler,
    link?: ImageLink,
  ) {
    super();
    this.key = key;
    this.load = load;
    this.rawRef = rawRef;
    this.onOpen = onOpen;
    this.onQuote = onQuote;
    this.link = link;
    this.generation = shrinkGeneration.get(this.geometryKey) ?? 0;
  }

  /** 几何缓存的键：带尾标的图片可用宽度少一个尾标宽，与不带尾标的同一张图分开记，互不拿对方的几何预留。 */
  private get geometryKey(): string {
    return (this.link?.mark ?? null) === null ? this.key : this.key + "\u0000linked";
  }

  eq(other: ImageWidget): boolean {
    // rawRef 参与相等性：alt / 加载文案 / 占位文案都取自它——两条引用同一个目标但原文不同的
    // 引用（`![alt](a.svg)` 与 `![[a.svg]]`）必须各自渲染自己那条引用文本。
    // 放大句柄**不参与**：它不改变渲染结果，参与进来只会让装饰无谓重建（change design §3）。
    // 引用钮**按在场判据参与**（change add-image-quote-to-chat）：钮是真实 DOM，装配口子
    // 从无到有（注入）或从有到无时必须重建，否则 eq 会把旧 DOM 原样留下、钮不出现 / 不消失。
    return (
      other.key === this.key &&
      other.rawRef === this.rawRef &&
      (other.onQuote === undefined) === (this.onQuote === undefined) &&
      (other.link?.mark ?? null) === (this.link?.mark ?? null) &&
      (other.link?.active ?? false) === (this.link?.active ?? false) &&
      other.generation === this.generation
    );
  }

  /**
   * 只改了引用原文、目标与引用钮在场性都没变时原地更新，不重建（change add-image-reveal-and-cmd-enter-dec12，评审 r1 P3-3）：
   * 显露态下改替代文字（含 IME 组合输入）时 `eq` 因 rawRef 不同判不等，重建会换掉 `<img>`、重读一次字节。终态图片里随
   * rawRef 变的只有 alt 与激活登记（单击 / 双击 / ⌘⏎ 的定位原文），这里原地改这两样；加载中 / 占位态的文案也取自 rawRef，
   * 那两种形态照旧重建（返回 false）。
   */
  updateDOM(dom: HTMLElement): boolean {
    // 只差变矮代数（其余渲染输入全同）：原地保留，任何形态都不重建——重建会重读字节、再走一遍变矮。
    if (
      dom.dataset.imageKey === this.key &&
      dom.dataset.rawRef === this.rawRef &&
      dom.dataset.linkSig === linkSig(this.link) &&
      dom.dataset.quote === String(this.onQuote !== undefined)
    ) return true;
    if (dom.dataset.imageKey !== this.key) return false;
    if ((dom.querySelector(`.${IMAGE_QUOTE_TRIGGER_CLASS}`) !== null) !== (this.onQuote !== undefined)) return false;
    const img = dom.querySelector<HTMLImageElement>(`.${IMAGE_BOX_CLASS} > img`);
    if (img === null || dom.querySelector(".cm-lp-image-status, .cm-lp-image-error") !== null) return false;
    img.alt = this.rawRef;
    dom.dataset.rawRef = this.rawRef;
    retargetImageActivation(img, this.rawRef);
    // 外层链接进出显露态（change fix-linked-image-arrow-wrap-dec13）：渲染态带尾标、显露态不带，两态是同一个 <img>——原地增删尾标，
    // 不重建、不重读（与「进出显露态不重建」同一口径）。挂载盒的钉宽不动：窄图两态宽度相同，宽图本就没钉。
    syncLinkMark(dom, img.parentElement as HTMLElement, this.link);
    return true;
  }

  destroy(dom: HTMLElement): void {
    unobserveWidgetSize(dom);
  }

  toDOM(view?: EditorView): HTMLElement {
    // 内联 replace widget（块级 widget 不允许由插件装饰提供），根元素用 span。
    const wrap = document.createElement("span");
    if (view !== undefined) observeWidgetSize(wrap, view);
    wrap.className = "cm-lp-image";
    // updateDOM 的判据：同一目标才原地更新；rawRef 跟着原地更新走（引用钮回调读它，不读构造时的 this.rawRef）。
    wrap.dataset.imageKey = this.key;
    wrap.dataset.rawRef = this.rawRef;
    wrap.dataset.linkSig = linkSig(this.link);
    wrap.dataset.quote = String(this.onQuote !== undefined);
    // M187：本引用若已渲染过（几何在会话缓存里），先用一个空的占位元素把空间撑到终态尺寸，
    // 再落加载中状态。重建瞬间的行高因此与终态一致，CM 的高度图不会突变、滚动锚定也就不会
    // 推移正文（机制与现场见本文件「替换区尺寸的记忆与预留」节与 docs/specs/image-reading.md §5）。
    //
    // 预留样式挂在**子元素**上而不是包装盒上：包装盒的布局盒是 M182 宽度不变量的判据面
    //（首开 / 重开两态必须逐项一致），把 `max-width` 加到包装盒上会让窄图的两态宽度不同
    //（首开按栏宽、重开按自身宽度）。占位元素与图片同尺寸，包装盒的盒子两态一致。
    const known = knownGeometry(this.geometryKey);
    const reserve = known ? imageReserve(known) : null;
    const status = document.createElement("span");
    status.className = "cm-lp-image-status";
    status.textContent = imageLoadingText(this.rawRef);
    const placeholder = document.createElement("span");
    placeholder.className = IMAGE_RESERVE_CLASS;
    // 外层链接的尾标（change fix-linked-image-arrow-wrap-dec13）：一个元素贯穿全部形态——加载中跟在状态文字或预留块之后、
    // 终态挂进挂载盒（贴图片右下角外侧）、占位终态跟在占位块之后，始终与图片（或其占位）同一行框。
    const markText = this.link?.mark ?? null;
    const linkMark = markText === null ? null : createLinkMarkElement(markText, IMAGE_LINK_MARK_CLASS);
    applyLinkedClasses(wrap, this.link);
    if (reserve) {
      applyReserve(placeholder, reserve);
      // 加载中状态移出正常流：留在流里会给包装盒塞进行盒、把 inline-block 的基线挪到文本
      // 基线上，与终态（块级图片 → 基线在盒子底边）差几像素（M187 探针实测 8px）。
      wrap.style.position = "relative";
      status.style.position = "absolute";
      status.style.insetInlineStart = "0";
      status.style.insetBlockStart = "0";
      wrap.append(placeholder);
    }
    // 加载中状态先落地、直到终态确认才撤：整条源码已被 replace 装饰藏起来，任何
    // 「先清空、再插入」的中间态都会让替换区出现可见空窗（spec 的可见回退不变量）。
    wrap.append(status);
    if (linkMark !== null) (reserve ? placeholder : wrap).append(linkMark);

    const boxOf = (el: Element): ImageBox => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    };
    // 终态不是图片（读取失败 / 解码不可见 / 零尺寸）时，预留随之作废：预留元素与状态块一并
    // 撤掉（占位块要紧凑），并失效缓存（那张图可能已被换掉，留着会按旧尺寸预留）。
    const fallback = () => {
      const before = wrap.getBoundingClientRect().height;
      forgetGeometry(this.geometryKey);
      wrap.replaceChildren(errorChip(imageFallbackText(this.rawRef)), ...(linkMark === null ? [] : [linkMark]));
      reportShrink(view, this.geometryKey, before, wrap);
    };

    this.load().then(
      (src) => {
        const img = document.createElement("img");
        img.alt = this.rawRef;
        img.onerror = fallback;
        // 图片引用钮的挂载盒（change add-image-quote-to-chat）：一个贴住**图片自身宽度**的
        // 定位层，钮贴它的右下角。宽图 / 固有宽不定的图盒宽 = 栏宽 = 图宽；窄图按上一次
        // 渲染几何（或 settle 时的实测宽度）钉住——否则钮会落到栏宽右缘、离开图片一大截。
        // 盒本身是块级、零内外边距，M182 的宽度判据面（包装盒）与图片布局都不受影响。
        const boxEl = document.createElement("span");
        boxEl.className = IMAGE_BOX_CLASS;
        if (reserve !== null && reserve.maxWidth !== null) boxEl.style.width = `${reserve.maxWidth}px`;
        boxEl.append(img);
        if (linkMark !== null) boxEl.append(linkMark);
        // 引用钮（D370 文案，与文本选区钮同一份）：只挂在**终态 `<img>`** 旁边——加载中 /
        // 读取失败 / 终态不可见三类占位没有 `<img>`，因此「占位不可引用」是结构性事实。
        // mousedown / click 都阻止默认与冒泡：不让钮抢走编辑器选区，也不触发图片放大。
        if (this.onQuote !== undefined) {
          const quote = this.onQuote;
          const button = document.createElement("button");
          button.type = "button";
          button.className = `${BLOCK_TRIGGER_CLASS} ${IMAGE_QUOTE_TRIGGER_CLASS}`;
          button.setAttribute("aria-label", t("D370"));
          button.innerHTML = QUOTE_ICON;
          button.addEventListener("mousedown", (event) => event.preventDefault());
          button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            quote(this.key, wrap.dataset.rawRef ?? this.rawRef);
          });
          // 落位 = 图片右下角内侧 6px，再按既有浮动钮钳制口径收进**编辑器可视区**（长图 / 横向
          // 滚动时钮不会落在可视区外；spec 的「同一钳制口径」条款）。只在鼠标进入挂载盒时量一次：
          // 钮随 hover 出现，位置取出现那一刻的真实几何；CSS 的右下角位置是量之前的兜底。
          const place = (): void => {
            const boxRect = boxEl.getBoundingClientRect();
            const imageRect = img.getBoundingClientRect();
            const scroller = wrap.closest(".cm-scroller");
            const viewRect = (scroller ?? wrap.parentElement)?.getBoundingClientRect();
            if (viewRect === undefined) return;
            const placed = imageQuoteButtonPlacement(
              { left: imageRect.left, right: imageRect.right, top: imageRect.top, bottom: imageRect.bottom },
              { left: boxRect.left, top: boxRect.top },
              {
                left: viewRect.left - boxRect.left,
                top: viewRect.top - boxRect.top,
                width: viewRect.width,
                height: viewRect.height,
              },
              { width: button.offsetWidth, height: button.offsetHeight },
            );
            button.style.left = `${placed.left}px`;
            button.style.top = `${placed.top}px`;
            button.style.right = "auto";
            button.style.bottom = "auto";
          };
          boxEl.addEventListener("mouseenter", place);
          boxEl.append(button);
        }
        // 放大查看（M184；change fix-editor-image-click-dec12 起单击放大、双击进源码）：监听**只挂在这一张终态
        // `<img>` 上**——加载中状态块、读取失败与终态不可见三类形态都没有 `<img>`，因此「占位不可点开」是结构性
        // 事实，不是一条要维护的开关。手势判据、阻止默认的理由与双击升级见 ./image-activation。
        if (this.onOpen !== undefined) wireImageActivation(img, wrap, this.rawRef, this.onOpen);
        // 终态处置（三种引用形态共用这一条，不为任何扩展名立分支）：状态块先撤、再量。
        // M182 起包装盒宽度与在场内容无关（theme.ts 的 `.cm-lp-image` `width: 100%`），状态块文本
        // 不再能决定图片宽度；这里先撤它是「终态确认后才撤加载中状态」这条可见性契约的落点
        //（spec 的可见回退不变量：从源码被替换到终态之间始终有可见内容）。撤与随后的插入在同一个
        // 任务内完成，中间不绘制，所以不产生空窗。
        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          // 行已被渲染视口淘汰（widget 的 DOM 已脱离文档）时不量、不判、不写缓存：脱离文档的
          // getBoundingClientRect 恒为 0×0，量出来的「不可见」是假象——当真走占位路径还会
          // **把已缓存的几何误删**，下一次重建退回冷启动那条位移（M187 属性测试实测 532px：
          // 正向滚过的图片在字节到达前就被淘汰，settle 对脱离文档的 DOM 判成「不可见」）。
          if (!wrap.isConnected) return;
          const before = wrap.getBoundingClientRect().height;
          try {
            settleInner();
          } finally {
            reportShrink(view, this.geometryKey, before, wrap);
          }
        };
        const settleInner = () => {
          status.remove();
          placeholder.remove();
          boxEl.style.removeProperty("display");
          const box = boxOf(img);
          if (imageVisible(box)) {
            // 记下这次渲染的几何（含当时的栏宽），供本次会话内后续重建预留空间（M187）。带尾标的图片的「栏宽」是让出尾标后的
            // 可用宽度（挂载盒不钉宽时的宽度），窄图判据因此与不带尾标时同一条。
            const column = linkMark === null ? columnOf(wrap, box.width) : unpinnedWidth(boxEl);
            rememberGeometry(this.geometryKey, { box, column });
            // 窄图把挂载盒钉在本次渲染出的宽度上（判据与 imageReserve 同一条：窄于栏宽的图不拉伸）——引用钮要贴图片右缘、外层链接的
            // 尾标要贴图片右缘外侧，而不是栏宽右缘。宽图不钉：它的宽度随栏宽变（M182），尾标随挂载盒右缘走。
            if ((this.onQuote !== undefined || linkMark !== null) && box.width < column - 1) {
              boxEl.style.width = `${box.width}px`;
            }
            return;
          }
          const width = imageFallbackWidth(box, {
            width: img.naturalWidth,
            height: img.naturalHeight,
          });
          if (width !== null) img.style.width = `${width}px`;
          if (!imageVisible(boxOf(img))) fallback();
        };
        img.onload = settle;
        // 挂载盒在 settle 前不进布局（fix-image-click-offset-dec20）：此时加载中状态行（冷启动）或预留块（重建）仍在流内，挂载盒
        // 一旦先入流，图片解码那一拍行高就是「图 + 状态行 / 预留块」，CM 若在这一拍量了高度表，随后 settle 撤状态让行变矮——
        // 而 CM 看不到测量之后的变矮（contentDOM 的 min-height 钉在高度表总高上，内容变矮不改变它的高度，不触发重量行高）。
        // 改为 settle 在同一任务里撤状态、放出挂载盒：行高只经历「状态 / 预留 → 终态」一次变化，冷启动方向只增不减。
        boxEl.style.display = "none";
        wrap.append(boxEl);
        img.src = src;
        // data: URL 常在赋 src 后**同步** complete：不补一次探测就等不到 load 事件的终态处置。
        // 同步完成时把 settle 推到微任务：CM 在同一次同步执行里把 widget 的 DOM 插进行里
        //（toDOM 返回后立即挂载），微任务因此能看到「已挂载 / 已被淘汰」的真实状态——上面那条
        // isConnected 判据靠它区分这两者。
        if (img.complete) {
          if (img.naturalWidth === 0) img.onerror(new Event("error"));
          else queueMicrotask(settle);
        }
      },
      (e: unknown) => {
        const before = wrap.getBoundingClientRect().height;
        forgetGeometry(this.geometryKey);
        wrap.replaceChildren(errorChip(imageReadErrorText(this.rawRef, errorMessage(e))), ...(linkMark === null ? [] : [linkMark]));
        reportShrink(view, this.geometryKey, before, wrap);
      },
    );
    return wrap;
  }
}

/** 应用预留样式到一个空的块级占位元素：比例给高度（随栏宽自动等于终态高度），上限给窄图的
 *  宽度档位。它是包装盒里唯一的常规流内容，所以它的盒子就是重建瞬间的行高。 */
function applyReserve(placeholder: HTMLElement, reserve: ImageReserve): void {
  placeholder.style.display = "block";
  placeholder.style.aspectRatio = String(reserve.aspectRatio);
  if (reserve.maxWidth !== null) placeholder.style.maxWidth = `${reserve.maxWidth}px`;
}

function linkSig(link: ImageLink | undefined): string {
  return (link?.mark ?? "") + "|" + String(link?.active === true);
}

/** 正文栏宽 = 替换区所在行的宽度（包装盒自己是 `width: 100%`，量不出比它更外层的栏宽）；
 *  行量不到（脱离文档的桩）时退回替换区自身的宽度。 */
function columnOf(wrap: HTMLElement, fallback: number): number {
  const line = wrap.parentElement?.getBoundingClientRect().width ?? 0;
  return line > 0 ? line : fallback;
}

/** 挂载盒不钉宽时的宽度（带尾标的图片 = 栏宽减尾标宽，见 theme.ts 的 `.cm-lp-image-linked`）：临时撤掉内联宽度量一次再恢复。
 *  只在终态 settle 时调用一次；JS 不另记尾标宽，宽度的唯一出处是样式。 */
function unpinnedWidth(boxEl: HTMLElement): number {
  const pinned = boxEl.style.width;
  boxEl.style.width = "";
  const width = boxEl.getBoundingClientRect().width;
  boxEl.style.width = pinned;
  return width;
}

/** 带外层链接尾标的图片包装盒类名（change fix-linked-image-arrow-wrap-dec13；样式在 theme.ts）。 */
const IMAGE_LINKED_CLASS = "cm-lp-image-linked";

/** 包装盒类：画尾标时 `cm-lp-image-linked`（让宽与尾标定位）；外层链接可激活时 `cm-lp-image-linked-active`（手形，theme.ts）。 */
function applyLinkedClasses(wrap: HTMLElement, link: ImageLink | undefined): void {
  wrap.classList.toggle(IMAGE_LINKED_CLASS, (link?.mark ?? null) !== null);
  wrap.classList.toggle(IMAGE_LINKED_ACTIVE_CLASS, link?.active === true);
}

/** 外层链接可激活（图片显示链接手形，单击按外层链接）的包装盒类名（样式在 theme.ts）。 */
const IMAGE_LINKED_ACTIVE_CLASS = "cm-lp-image-linked-active";

/** 终态图片原地同步外层链接（updateDOM 用）：包装盒的两个类按 `link` 改；不画尾标（`link` 为 undefined 或 `mark` 为 null）时撤掉尾标，
 *  否则确保挂载盒里恰有一个、字符一致。 */
function syncLinkMark(wrap: HTMLElement, boxEl: HTMLElement, link: ImageLink | undefined): void {
  const existing = wrap.querySelector<HTMLElement>(`.${IMAGE_LINK_MARK_CLASS}`);
  applyLinkedClasses(wrap, link);
  const mark = link?.mark ?? null;
  if (mark === null) {
    existing?.remove();
    return;
  }
  if (existing !== null) {
    existing.textContent = mark;
    return;
  }
  boxEl.append(createLinkMarkElement(mark, IMAGE_LINK_MARK_CLASS));
}

/** 预留占位元素的类名（样式全部内联：尺寸逐引用不同，theme.ts 里不设规则；类名留给
 *  排查时在 DOM 上认元素）。 */
const IMAGE_RESERVE_CLASS = "cm-lp-image-reserve";

/** 引用钮挂载盒的类名（change add-image-quote-to-chat）：`display: block; position: relative`
 *  + 窄图按实测宽度钉住（样式在 style.css 的 `.cm-lp-image-box`），钮是它的绝对定位后代。 */
const IMAGE_BOX_CLASS = "cm-lp-image-box";

function errorChip(text: string): HTMLElement {
  const chip = document.createElement("span");
  chip.className = "cm-lp-image-error";
  chip.textContent = text;
  return chip;
}

/** 附件引用占位（未找到 / 未接线）或笔记嵌入不支持的提示块；保留原始引用文本。 */
export class AttachmentNoticeWidget extends WidgetType {
  readonly message: string;
  readonly rawRef: string;

  constructor(message: string, rawRef: string) {
    super();
    this.message = message;
    this.rawRef = rawRef;
  }

  eq(other: AttachmentNoticeWidget): boolean {
    return other.message === this.message && other.rawRef === this.rawRef;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("span");
    el.className = "cm-lp-embed-unsupported";
    el.textContent = t("D224", { message: this.message, ref: this.rawRef });
    return el;
  }
}
