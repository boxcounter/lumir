// Mermaid 图表渲染（foundation-markdown「Math 与 Mermaid」用户裁决，M105 选型
// mermaid 官方包）。与 math.ts 的 KaTeX（懒加载、加载后同步渲染）不同，mermaid 体积大且渲染异步：
// - 懒加载：mermaid 只经 dynamic import 引用，Vite 隔离为独立 chunk，首个
//   ```mermaid 围栏块出现时才开始加载，不进入主 bundle；
// - 异步范式与 wikilink pending → previewRefresh 一致：装饰构建时缓存未命中
//   先出占位 widget 并触发后台渲染，settle（成功 / 失败 / 降级）后经
//   onMermaidSettled 通知装饰层派发 previewRefresh 重建；任何路径都有限
//   settle，不无限 pending、不阻塞 F0；
// - 失败降级：parse() 预校验 + render catch，回落「提示 + 完整原文围栏块」，
//   不伪装已支持；装饰只改视图，文档文本不动，选择/复制输出原始 Markdown
// （与其他 replace 装饰同口径）；
// - 主题接线（M219 首版，finding 20260925-worker-restyle-r4-baseline-bug-mermaid-*；
//   M237 起主题可在运行期切换）：mermaid 把颜色烧进 SVG 内联样式，CSS 变量无法事后
//   跟随，故 initialize 时把当前主题（<html data-theme>）的 token 计算值读入
//   themeVariables（theme: "base"）。mermaid 懒初始化必然发生在主题写入之后，时机天然
//   对齐。运行期切换由装配层承担两件事：写 data-theme 之后调 invalidateMermaidTheme()
//   （initialize 态 + 缓存整体失效、世代号自增），再派发 previewRefresh 让装饰重建；
//   切换前已入队的渲染在 settle 时按世代号丢弃，旧主题色 SVG 不落地。缓存键因此仍只是
//   源码——世代号只用于在**写入点**丢弃迟到结果，不进缓存键（失败结果也照旧入缓存）。
// 本模块顶层不触 DOM、不静态 import mermaid，Node 端测试可直接 import。

import { Decoration, WidgetType } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import type { EditorState, Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { logEvent } from "../diagnostics";
import { t } from "../copy";
import { detectFrontmatter } from "./frontmatter";
import { enterReplacedSource } from "./replaced-source";
import { isMermaidFence } from "./block-nodes";
import { touchesSource } from "./reveal-gate";

/** 渲染结果三态：pending 占位 / ok SVG / error 降级（消息取首行）。
 * error 带阶段：load = 渲染器（懒加载 chunk / initialize）失败，
 * render = parse/render 失败，降级文案据此区分（load 失败提示可刷新重试）。 */
export type MermaidRenderState =
  | { status: "pending" }
  | { status: "ok"; svg: string }
  | { status: "error"; message: string; stage: "load" | "render" };

/** mermaid 默认导出的最小结构面（测试可注入假实现，Node 端无需 DOM）。 */
export interface MermaidRenderer {
  initialize(config: unknown): void;
  parse(source: string): Promise<unknown>;
  render(id: string, source: string): Promise<{ svg: string }>;
}

// 静态部分：加载与隔离策略与主题无关。background 透明，避免自带底色与编辑器
// --preview-bg 打架。
const MERMAID_CONFIG_STATIC: Record<string, unknown> = {
  startOnLoad: false,
  securityLevel: "strict",
};

// 色值真源是 style.css 的三组 :root[data-theme] 块，这里只读计算值、不登记
// 任何色值（REVIEW.md 「同一语义两处真源」条：不留第二处真源）。theme: "base" 是 themeVariables
// 完整生效的前提；primary/secondary/tertiary 三档派生出流程图的 mainBkg/
// nodeBorder 等槽位，其余键覆盖连线/箭头、cluster、edge label 与 sequence 图。
// eink 档的 token 取值本身保证「黑描边 + 白填充 + tint 退场」（--accent = #000、
// 全部 -tint = transparent），映射无需按主题分支。
function mermaidConfig(): Record<string, unknown> {
  if (typeof document === "undefined") {
    return { ...MERMAID_CONFIG_STATIC, theme: "default", themeVariables: { background: "transparent" } };
  }
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string): string => styles.getPropertyValue(name).trim();
  const text = token("--text");
  if (text === "") {
    // token 层未装载（如无样式表的测试桩环境）：退回 mermaid 自带 default 主题。
    return { ...MERMAID_CONFIG_STATIC, theme: "default", themeVariables: { background: "transparent" } };
  }
  const accent = token("--accent");
  const accentTint = token("--accent-tint");
  const previewBg = token("--preview-bg");
  const pendingTint = token("--pending-tint");
  const pending = token("--pending");
  return {
    ...MERMAID_CONFIG_STATIC,
    theme: "base",
    themeVariables: {
      background: "transparent",
      fontFamily: token("--font-sans"),
      textColor: text,
      lineColor: text,
      primaryColor: accentTint,
      primaryBorderColor: accent,
      primaryTextColor: text,
      secondaryColor: token("--ok-tint"),
      secondaryBorderColor: token("--ok"),
      secondaryTextColor: text,
      tertiaryColor: pendingTint,
      tertiaryBorderColor: pending,
      tertiaryTextColor: text,
      clusterBkg: token("--code-bg"),
      clusterBorder: token("--border"),
      edgeLabelBackground: previewBg,
      titleColor: text,
      noteBkgColor: pendingTint,
      noteTextColor: text,
      noteBorderColor: pending,
      actorBkg: accentTint,
      actorBorder: accent,
      actorTextColor: text,
      signalColor: text,
      signalTextColor: text,
      labelBoxBkgColor: accentTint,
      labelBoxBorderColor: accent,
      labelTextColor: text,
      loopTextColor: text,
      activationBkgColor: accentTint,
      activationBorderColor: accent,
      sequenceNumberColor: previewBg,
    },
  };
}

// ---------------------------------------------------------------------------
// 懒加载与渲染队列：dynamic import 隔离 chunk；initialize 与 render 必须成对
// 串行（initialize 是全局态），所有渲染经 queue 排队。
// ---------------------------------------------------------------------------

const defaultLoader = (): Promise<MermaidRenderer> =>
  import("mermaid").then((m) => m.default as unknown as MermaidRenderer);

let loadRenderer = defaultLoader;
let rendererPromise: Promise<MermaidRenderer> | null = null;
let initialized = false;
let queue: Promise<unknown> = Promise.resolve();
let renderSeq = 0;
/** 主题世代号（M237，change live-theme-switch）：每次主题失效自增一次。渲染任务**入队时**
 *  记下当时的世代号，settle 写缓存前比对——不一致说明这份结果是在旧主题下渲的，丢弃
 *  （见 invalidateMermaidTheme 与 ensureMermaidRender）。 */
let themeGeneration = 0;

/** 测试钩子：替换 mermaid 加载器（null 复位为 dynamic import）。 */
export function setMermaidLoaderForTests(loader: (() => Promise<MermaidRenderer>) | null): void {
  loadRenderer = loader ?? defaultLoader;
  rendererPromise = null;
  initialized = false;
}

// 有界超时（M110）：懒加载 chunk 在异常网络/CSP/协议问题下可能永不 settle，
// 渲染串行队列里一个永不 settle 的任务会堵死其后所有图表。两级超时保证任何
// 路径都有限 settle：加载 20s、parse/render 各 30s（大型图允许慢，但不许挂死）。
const LOAD_TIMEOUT_MS = 20_000;
const RENDER_TIMEOUT_MS = 30_000;
let loadTimeoutMs = LOAD_TIMEOUT_MS;
let renderTimeoutMs = RENDER_TIMEOUT_MS;

/** 测试钩子：覆盖两级超时（null 复位默认值）。 */
export function setMermaidTimeoutsForTests(loadMs: number | null, renderMs: number | null): void {
  loadTimeoutMs = loadMs ?? LOAD_TIMEOUT_MS;
  renderTimeoutMs = renderMs ?? RENDER_TIMEOUT_MS;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function renderer(): Promise<MermaidRenderer> {
  // 加载失败不缓存拒绝态：瞬时失败（如 dev server 重优化期间的过期 chunk）
  // 复位 rendererPromise，下一次渲染重新尝试 import（M110：此前一次失败会
  // 永久毒化后续所有渲染）。
  rendererPromise ??= loadRenderer().then(
    (mermaid) => mermaid,
    (error) => {
      rendererPromise = null;
      throw error;
    },
  );
  return rendererPromise;
}

async function doRender(source: string): Promise<MermaidRenderState> {
  const id = `cm-lp-mermaid-${++renderSeq}`;
  let stage: "load" | "render" = "load";
  try {
    const mermaid = await withTimeout(renderer(), loadTimeoutMs, t("D219", { seconds: Math.round(loadTimeoutMs / 1000) }));
    if (!initialized) {
      mermaid.initialize(mermaidConfig());
      initialized = true;
    }
    stage = "render";
    await withTimeout(mermaid.parse(source), renderTimeoutMs, t("D220", { seconds: Math.round(renderTimeoutMs / 1000) })); // 预校验：语法错误在此抛出，不进 render
    const { svg } = await withTimeout(mermaid.render(id, source), renderTimeoutMs, t("D220", { seconds: Math.round(renderTimeoutMs / 1000) }));
    return { status: "ok", svg };
  } catch (e) {
    // mermaid.render 失败时可能留下 id 为 d<id> 的临时节点，尽力清理。
    if (typeof document !== "undefined") document.getElementById(`d${id}`)?.remove();
    const message = e instanceof Error ? e.message.split("\n")[0] : String(e);
    logEvent("render_error", {
      kind: "mermaid",
      stage,
      code: mermaidErrorCode(stage, message),
    });
    return { status: "error", message, stage };
  }
}

/** 渲染失败的错误码。**刻意不记原始错误文本**：mermaid 的解析错误消息会带上图表源码
 *  （即文档内容），隐私边界只允许分类后的错误码进日志（见 src-tauri/src/logging.rs 的
 *  白名单）。原因是超时 / 加载失败 / parse-render 三类，够定位「哪一步炸了」。 */
function mermaidErrorCode(stage: "load" | "render", message: string): string {
  if (message.includes(t("D221", undefined, "zh"))) return "timeout";
  return stage === "load" ? "renderer_load_failed" : "render_failed";
}

function renderQueued(source: string): Promise<MermaidRenderState> {
  const job = queue.then(() => doRender(source));
  queue = job.catch(() => {});
  return job;
}

// ---------------------------------------------------------------------------
// 渲染缓存：按源码键控（含失败结果，避免装饰重建时重复渲染）。
// 设上限，超限整批清空（重建成本是一次重新渲染），与 math.ts 同口径。
// ---------------------------------------------------------------------------

const RENDER_CACHE_LIMIT = 1000;

const renderCache = new Map<string, MermaidRenderState>();

const settleListeners = new Set<() => void>();

/** settle（成功 / 失败 / 降级）通知：装饰层据此派发 previewRefresh。 */
export function onMermaidSettled(listener: () => void): () => void {
  settleListeners.add(listener);
  return () => settleListeners.delete(listener);
}

/**
 * 主题切换时的失效出口（M237，change live-theme-switch）。三个动作缺一不可：
 *   - `initialized = false`：下次渲染重新 `initialize(mermaidConfig())`，才会把新主题的
 *     token 计算值读进 themeVariables（否则新主题的色读不进来，重渲还是旧色）；
 *   - `renderCache.clear()`：装饰重建时缓存未命中，各块回落 pending 占位并重渲；
 *   - `themeGeneration += 1`：让**切换前已入队**的渲染在 settle 时被丢弃——不清这一层的话，
 *     一次 in-flight 的旧主题结果会在 settle 时把旧色 SVG 写回刚清空的缓存，清缓存等于白清。
 *
 * **幂等**：mermaid 尚未懒加载（文档里没出现过 ```mermaid 块）时三个动作都是 no-op——
 * `initialized` 本就是 false、缓存本就空、世代号自增无消费者；首次渲染照旧读新主题的计算值
 *（懒初始化发生在 `data-theme` 写入之后的既有性质不变）。
 *
 * 谁调用：装配层 `src/main.ts` 的 `cycleTheme`，且必须在写完 `data-theme` 之后、
 * dispatch `previewRefresh` 之前。本模块不自己派发刷新——它顶层不触 DOM、不 import 编辑器，
 * 渲染队列与装饰层之间的桥在 `src/preview/livePreview.ts`，模块边界不破。
 */
export function invalidateMermaidTheme(): void {
  initialized = false;
  renderCache.clear();
  themeGeneration += 1;
}

/**
 * 取源码的渲染状态：命中缓存直接返回；未命中登记 pending 并
 * 触发后台渲染，settle 后写入缓存并通知 onMermaidSettled。
 */
export function ensureMermaidRender(source: string): MermaidRenderState {
  const hit = renderCache.get(source);
  if (hit) return hit;
  if (renderCache.size >= RENDER_CACHE_LIMIT) renderCache.clear();
  const pending: MermaidRenderState = { status: "pending" };
  renderCache.set(source, pending);
  // 世代号在**入队时**取（不是 settle 回调里现读）：回调执行的那一刻世代号可能已被主题切换
  // 推进过，那时再读就永远相等、守卫形同不存在（REVIEW.md 「断言等价于子串」条「看着有覆盖、实际不判」）。
  const generation = themeGeneration;
  void renderQueued(source).then((result) => {
    // 迟到的旧主题结果：丢弃——不写缓存、不通知 settle、**不重排队**。重渲由切换时派发的
    // previewRefresh 承担（装饰重建 → 缓存未命中 → 按新主题重渲同一个 source）；这里再排一次
    // 只会让同一 source 在队列里排两遍，白白多渲一次。
    if (generation !== themeGeneration) return;
    renderCache.set(source, result);
    for (const listener of settleListeners) listener();
  });
  return pending;
}

/** 测试钩子：当前缓存条目数。 */
export function mermaidRenderCacheSize(): number {
  return renderCache.size;
}

/** 测试钩子：清空渲染缓存（不含 in-flight 任务，其 settle 仍写缓存——它不动世代号，
 *  与主题失效的 `invalidateMermaidTheme` 是两个不同的动作，别混用）。 */
export function clearMermaidRenderCache(): void {
  renderCache.clear();
}

// ---------------------------------------------------------------------------
// 装饰：```mermaid 围栏块整块 replace（跨行 block，走 StateField，与
// frontmatter / 块级公式同约束）。选区进入块范围时跳过装饰显示原文
//（编辑/选择可见源码，与 mathBlockSet 的严格重叠口径同源）。
// ---------------------------------------------------------------------------

/** 占位 / 成功 SVG / 失败降级三态 widget；state 对象身份参与 eq，settle 后重建。
 * 三态都挂 mousedown 进入源码编辑（M112，复用 M111 公式口径）：replace widget
 * 整体隐藏源码，CM 对 widget 内事件 ignoreEvent 不落光标；且 mermaid 渲染异步，
 * 布局位移期原生落点若滞留被替换的 widget 节点会被 CM 映射为 0（落点跳文档
 * 起点），preventDefault 一并掐断该路径。pending 态点击同样显露源码：后台渲染
 * settle 后选区仍重叠块范围，装饰保持显露、不回弹渲染态。 */
class MermaidBlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly raw: string,
    readonly state: MermaidRenderState,
  ) {
    super();
  }

  eq(other: MermaidBlockWidget): boolean {
    return other.source === this.source && other.state === this.state;
  }

  // 光标钳制区间（相对块起点）：开围栏行之后到闭围栏行之前，与公式 delimiter
  // 口径一致（落在边界会重新触发渲染态）。退化块（无换行 / 无正文）收缩为块内
  // 单点，仅保证严格落在块范围内以触发显露。
  private innerRange(): { from: number; to: number } {
    const openEnd = this.raw.indexOf("\n");
    const from = openEnd < 0 ? 1 : openEnd + 1;
    const closeStart = this.raw.lastIndexOf("\n");
    return { from, to: closeStart > openEnd ? closeStart : from };
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("div");
    box.className = "cm-lp-mermaid";
    let root = box;
    if (this.state.status === "ok") {
      // securityLevel strict 下 mermaid 产出的 SVG 不含脚本/外链（与 KaTeX
      // innerHTML 同口径：信任渲染器产出，样式走 SVG 内联，CSP 无需改动）。
      box.innerHTML = this.state.svg;
      box.title = this.raw;
    } else if (this.state.status === "pending") {
      box.classList.add("cm-lp-mermaid-pending");
      box.textContent = t("D218");
    } else {
      box.classList.add("cm-lp-mermaid-fallback");
      const err = document.createElement("div");
      err.className = "cm-lp-mermaid-error";
      err.textContent =
        this.state.stage === "load"
          ? t("D222", { reason: this.state.message })
          : t("D223", { reason: this.state.message });
      const raw = document.createElement("pre");
      raw.className = "cm-lp-mermaid-raw";
      raw.textContent = this.raw;
      box.append(err, raw);
      // 降级块的纵向间距由 -outer padding 承载（widget margin 不计入 CM 测量）。
      const outer = document.createElement("div");
      outer.className = "cm-lp-mermaid-fallback-outer";
      outer.append(box);
      root = outer;
    }
    root.addEventListener("mousedown", (event) => {
      const { from, to } = this.innerRange();
      enterReplacedSource(event, view, root, from, to);
    });
    return root;
  }
}

/**
 * 全文档 ```mermaid 围栏块装饰（StateField 侧）。廉价存在性检查先行
 *（tr.selection 每次光标移动都触发本函数，语法树遍历只在确有 mermaid
 * 字样时发生）。渲染在后台异步发生且有缓存，不阻塞 F0。
 */
export function mermaidBlockSet(state: EditorState): DecorationSet {
  const { doc } = state;
  let maybe = false;
  for (let n = 1; n <= doc.lines; n++) {
    // single-predicate-allow: 全文预筛：文档里有没有 mermaid 字样，不判定某个围栏是不是 mermaid
    if (doc.line(n).text.includes("mermaid")) {
      maybe = true;
      break;
    }
  }
  if (!maybe) return Decoration.none;
  const tree = syntaxTree(state);
  const decos: Range<Decoration>[] = [];
  tree.iterate({
    enter(ref) {
      if (ref.name !== "FencedCode") return;
      if (!isMermaidDiagram(state, ref.node)) return;
      const codeText = ref.node.getChild("CodeText");
      const source = codeText ? doc.sliceString(codeText.from, codeText.to).trim() : "";
      const raw = doc.sliceString(ref.from, ref.to);
      decos.push(
        Decoration.replace({
          widget: new MermaidBlockWidget(source, raw, ensureMermaidRender(source)),
          block: true,
        }).range(ref.from, ref.to),
      );
      return false;
    },
  });
  return Decoration.set(decos, true);
}

/**
 * 该围栏块是否是一个**当前渲染为图表**的 mermaid 块（判据的单一来源：M277 的块级触发钮也按
 * 它决定「图表态没有钮」——被 widget 整块替换的块里没有源码行可挂；点图表显露源码后条件转假，
 * 钮随之出现）。
 *
 * 三条与 `mermaidBlockSet` 逐字一致，故抽在这里而不是第二处重写：info string 是 mermaid、
 * 不在 frontmatter 内、选区未触及该块（选区触及时显露源码，是既有的编辑进入路径）。
 */
export function isMermaidDiagram(state: EditorState, node: { from: number; to: number; getChild(name: string): { from: number; to: number } | null }): boolean {
  if (!isMermaidFence(state.doc, node)) return false;
  const fm = detectFrontmatter(state.doc);
  if (fm !== null && node.from >= fm.from && node.to <= fm.to) return false;
  // 选区判据走 reveal-gate（严格重叠 + M259 按压快照），change fix-reveal-press-snapshot-dec14。
  return !touchesSource(state, node.from, node.to);
}
