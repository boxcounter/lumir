// 阅读内容区域宽度：`ui.content_width` 的 TS 镜像常量、原生 range 手势与双入口同步。
// 当前值只在编辑器闭包与 `--layout-doc-measure` 中；这里不保存第二份当前宽度或待保存草稿。
// 三处出厂默认写值互指：Rust `DEFAULT_CONTENT_WIDTH`、本文件、`src/style.css` 的 token 默认值。
//
// Harness 阅读栏宽（`ui.harness_content_width`，change widen-harness-reading-column-dec17）：
// 运行期值在这里的 `createHarnessWidthControls` 闭包里（null = 跟随编辑器栏宽），有效值只写
// `--layout-harness-measure` 这一份 token——`applyHarnessWidth` 是它的唯一写入点。
import { t } from "./copy";

export const CONTENT_WIDTH_TOKEN = "--layout-doc-measure";
export const HARNESS_WIDTH_TOKEN = "--layout-harness-measure";
export const DEFAULT_CONTENT_WIDTH = 760;
export const CONTENT_WIDTH_MIN = 760;
export const CONTENT_WIDTH_MAX = 1200;
export const HARNESS_WIDTH_MIN = CONTENT_WIDTH_MIN;
export const HARNESS_WIDTH_MAX = CONTENT_WIDTH_MAX;

export const WIDTH_ENTRY_LABEL = (): string => t("D1100");
export const WIDTH_POPOVER_TITLE = (): string => t("D1103");
export const WIDTH_PREVIEW_HINT = (): string => t("D1099");
export const WIDTH_VALUE_TEXT = (width: number): string => t("D1105", { width });
export const WIDTH_SAVE_FAILED_TEXT = (reason: string): string => t("D121", { reason });
export const HARNESS_WIDTH_TOGGLE_LABEL = (): string => t("D1347");
export const HARNESS_WIDTH_LABEL = (): string => t("D1348");
export const HARNESS_WIDTH_VALUE_TEXT = (width: number): string => t("D1349", { width });

/** 配置意图钳制；pane 实际容量钳制只由 grid 承担，不经过这里，也不回写配置。 */
export function clampContentWidth(width: number): number {
  return Math.min(CONTENT_WIDTH_MAX, Math.max(CONTENT_WIDTH_MIN, Math.round(width)));
}

export interface ContentWidthControls {
  register(range: HTMLInputElement, output: HTMLOutputElement): void;
  /** 注册 Harness 栏宽的复选框 / 条件 range 入口（两入口共用同一运行期状态）。 */
  registerHarness(entry: HarnessWidthEntry): void;
  sync(): void;
}

export interface ContentWidthGestureDeps {
  getWidth(): number;
  setWidth(width: number): void;
  onCommit(width: number): void;
  onSync?(width: number): void;
}

export interface ContentWidthGesture {
  begin(): void;
  input(width: number): void;
  change(width: number): void;
}

/** 一个 range 的手势。只持有起点；当前值始终从 deps.getWidth() 读取。 */
export function createContentWidthGesture(deps: ContentWidthGestureDeps): ContentWidthGesture {
  let startWidth: number | null = null;

  function begin(): void {
    startWidth = deps.getWidth();
  }

  function input(width: number): void {
    if (startWidth === null) begin();
    deps.setWidth(clampContentWidth(width));
    deps.onSync?.(deps.getWidth());
  }

  return {
    begin,
    input,
    change(width: number): void {
      input(width);
      const start = startWidth;
      const current = deps.getWidth();
      startWidth = null;
      if (start !== null && current !== start) deps.onCommit(current);
    },
  };
}

/** 原生 input/change 是键盘、指针与辅助技术共用的事件边界。 */
export function bindContentWidthRange(range: HTMLInputElement, gesture: ContentWidthGesture): void {
  range.addEventListener("pointerdown", () => gesture.begin());
  range.addEventListener("keydown", () => gesture.begin());
  range.addEventListener("input", () => gesture.input(range.valueAsNumber));
  range.addEventListener("change", () => gesture.change(range.valueAsNumber));
}

/** 可写 CSS 自定义属性的根元素（单测注入结构替身；运行期是 documentElement）。 */
export interface CssTokenRoot {
  style: { setProperty(name: string, value: string): void };
}

/**
 * Harness 有效栏宽：跟随态（null）= 编辑器当前栏宽；单独设置态 = 配置值。
 * 合法区间与编辑器栏宽相同；越界配置由 Rust validate 回落 None（跟随）+ warning，前端不复制校验
 * （REVIEW.md「同一语义两处真源」条）。
 */
export function effectiveHarnessWidth(editorWidth: number, harnessWidth: number | null): number {
  return harnessWidth ?? editorWidth;
}

/**
 * `--layout-harness-measure` 的**唯一写入点**（documentElement；单测可传 root）。
 * 跟随态写编辑器当前值、单独态写配置值——不靠 CSS `var()` 互引（design §2）。
 */
export function applyHarnessWidth(
  editorWidth: number,
  harnessWidth: number | null,
  root?: CssTokenRoot,
): void {
  const target = root ?? (typeof document === "undefined" ? undefined : document.documentElement);
  target?.style.setProperty(
    HARNESS_WIDTH_TOKEN,
    `${effectiveHarnessWidth(editorWidth, harnessWidth)}px`,
  );
}

/** 一条 Harness 栏宽入口（modeline 栏宽浮层 / 设置「阅读」节）的 DOM 句柄。 */
export interface HarnessWidthEntry {
  checkbox: HTMLInputElement;
  range: HTMLInputElement;
  output: HTMLOutputElement;
  /** 单独设置态才显示的区域（可见 label + 第二条 range + 读数）；跟随态用 `hidden` 收起。 */
  details: HTMLElement;
}

export interface HarnessWidthDeps {
  getEditorWidth(): number;
  /** 配置写通道：勾选 / 取消勾选各一次；range 的 change 且值有变化时一次。 */
  onCommit(value: number | null): void;
  /** 写 token 的根；缺省 documentElement（单测注入替身）。 */
  tokenRoot?: CssTokenRoot;
  /** 状态 / 预览变化后刷新依赖方（两入口共享同一状态，不在入口里各存一份）。 */
  onSync?(): void;
}

export interface HarnessWidthControls {
  /** 当前运行期值：null = 跟随编辑器栏宽。 */
  value(): number | null;
  register(entry: HarnessWidthEntry): void;
  /** 只读当前值重画并施加 token（语言重取 / 写失败回滚后仍以运行期值为准）。 */
  sync(): void;
  /** 启动从配置装入（不写配置）。缺省 / 显式 null = 跟随。 */
  restore(value: number | null): void;
  /** 编辑器栏宽施加后调用：跟随态在同一调用里同步 token 与两入口读数。 */
  editorWidthChanged(): void;
}

/**
 * Harness 栏宽的唯一运行期状态与两入口同步：
 * - 复选框 `change`：勾选写入当前编辑器栏宽（一次）、取消勾选写入 null（一次）；非法 / 重复事件不写。
 * - 第二条 range 复用 `createContentWidthGesture`：input 只预览，change 且值有变化才写一次；
 *   初值 = 勾选时刻的编辑器栏宽（`restore` 读配置值，不写配置）。
 * - 两入口都从这里的 `current` 读值，`sync()` 统一刷新（勾选态 / 条件显隐 / range 值 / px 读数）。
 */
export function createHarnessWidthControls(deps: HarnessWidthDeps): HarnessWidthControls {
  let current: number | null = null;
  const entries: HarnessWidthEntry[] = [];

  function applyMeasure(): void {
    applyHarnessWidth(deps.getEditorWidth(), current, deps.tokenRoot);
  }

  function renderEntries(): void {
    const editorWidth = deps.getEditorWidth();
    for (const entry of entries) {
      const separate = current !== null;
      const width = current ?? editorWidth;
      entry.checkbox.checked = separate;
      entry.details.hidden = !separate;
      entry.range.value = String(width);
      entry.range.setAttribute("aria-valuetext", HARNESS_WIDTH_VALUE_TEXT(width));
      entry.output.value = HARNESS_WIDTH_VALUE_TEXT(width);
    }
  }

  function sync(): void {
    applyMeasure();
    renderEntries();
  }

  function notify(): void {
    deps.onSync?.();
  }

  return {
    value: () => current,
    sync,
    restore(value) {
      current = value;
      sync();
    },
    editorWidthChanged: sync,
    register(entry) {
      entry.checkbox.addEventListener("change", () => {
        const wantSeparate = entry.checkbox.checked;
        if (wantSeparate === (current !== null)) {
          sync();
          return;
        }
        current = wantSeparate ? clampContentWidth(deps.getEditorWidth()) : null;
        sync();
        deps.onCommit(current);
        notify();
      });
      const gesture = createContentWidthGesture({
        getWidth: () => current ?? deps.getEditorWidth(),
        setWidth: (width) => {
          current = clampContentWidth(width);
          applyMeasure();
        },
        onCommit: (width) => deps.onCommit(width),
        onSync: () => {
          sync();
          notify();
        },
      });
      bindContentWidthRange(entry.range, gesture);
      entries.push(entry);
      sync();
    },
  };
}
