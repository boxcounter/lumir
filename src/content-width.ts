// 阅读内容区域宽度：`ui.content_width` 的 TS 镜像常量、原生 range 手势与双入口同步。
// 当前值只在编辑器闭包与 `--layout-doc-measure` 中；这里不保存第二份当前宽度或待保存草稿。
// 三处出厂默认写值互指：Rust `DEFAULT_CONTENT_WIDTH`、本文件、`src/style.css` 的 token 默认值。
import { t } from "./copy";

export const CONTENT_WIDTH_TOKEN = "--layout-doc-measure";
export const DEFAULT_CONTENT_WIDTH = 760;
export const CONTENT_WIDTH_MIN = 760;
export const CONTENT_WIDTH_MAX = 1200;

export const WIDTH_ENTRY_LABEL = (): string => t("D1100");
export const WIDTH_POPOVER_TITLE = (): string => t("D1103");
export const WIDTH_PREVIEW_HINT = (): string => t("D1099");
export const WIDTH_VALUE_TEXT = (width: number): string => t("D1105", { width });
export const WIDTH_SAVE_FAILED_TEXT = (reason: string): string => t("D121", { reason });

/** 配置意图钳制；pane 实际容量钳制只由 grid 承担，不经过这里，也不回写配置。 */
export function clampContentWidth(width: number): number {
  return Math.min(CONTENT_WIDTH_MAX, Math.max(CONTENT_WIDTH_MIN, Math.round(width)));
}

export interface ContentWidthControls {
  register(range: HTMLInputElement, output: HTMLOutputElement): void;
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
