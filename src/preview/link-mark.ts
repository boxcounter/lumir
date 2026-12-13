// 链接尾标元素的单一出处（change fix-linked-image-arrow-wrap-dec13）：正文链接的尾标 widget（livePreview.ts 的 LinkMarkWidget）与
// 「图片恰好是链接全部显示内容」时画在图片挂载盒里的尾标（attachments.ts 的 ImageWidget）共用这一份 DOM 形态——同一个类名、
// 同一个 aria-hidden、同一个可见字符，避免两处各写一份后漂移（REVIEW.md「同一语义两处真源」条）。

/** 尾标元素的类名（样式在 theme.ts 的 `.cm-lp-link-mark`）。 */
export const LINK_MARK_CLASS = "cm-lp-link-mark";

/** 画在图片挂载盒里的尾标的附加类名（定位样式在 theme.ts，贴图片右下角外侧）。 */
export const IMAGE_LINK_MARK_CLASS = "cm-lp-image-link-mark";

/**
 * 尾标元素：标记是纯装饰——链接的可读文本是显示文本（或图片的 alt）本身，目标经链接元素的 `title` 给出，
 * 因此标记自身 `aria-hidden`，不参与阅读顺序。
 */
export function createLinkMarkElement(mark: string, extraClass?: string): HTMLElement {
  const el = document.createElement("span");
  el.className = extraClass === undefined ? LINK_MARK_CLASS : LINK_MARK_CLASS + " " + extraClass;
  el.setAttribute("aria-hidden", "true");
  el.textContent = mark;
  return el;
}
