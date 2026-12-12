// 表格全屏快照（编辑器来源）里的可激活元素装配（change align-snapshot-link-activation-dec11，ADR 0010）。
//
// 快照是深克隆：克隆不带事件监听、不在 contenteditable 子树内（结构性只读，src/table-fullscreen.ts）。
// 要让里面的链接与图片「外观如实」——手形的元素点了真的有主动作——就得把克隆里的点击映射回源头的
// **同一份**判定，而不是在快照侧再分类一次（REVIEW.md「同一语义两处真源」条）：
//
//   - 克隆时（decorate）：源与克隆此刻同构，按同一选择器逐个配对；对每个源链接元素取
//     `view.posAtDOM`，把源文档位置写到克隆元素的数据属性上，并标成可激活（可聚焦）。
//   - 激活时（activate）：遮罩根的委托监听把手势交过来，位置交给 `link-follow` 的
//     `activateSnapshotLink`——它复用 `linkTargetAt` / `followLink`，快照侧没有任何分类逻辑。
//   - 图片：克隆里的终态 `<img>` 单击打开既有放大遮罩（同一实现，src 与 alt 取克隆自己的）。
//
// 文档代际变化时遮罩本就关闭（`closeDocumentOverlays`），记下的位置因此不会失效。
//
// 选择器与编辑器自己的「可激活」判据同源：`-inert`（没有解析基准的 wikilink / 应用内链接，
// src/preview/livePreview.ts 的 linkClassFor / wikilinkInert）不标记——它们本就没有手形、也点不动。

import type { EditorView } from "@codemirror/view";
import type { LinkFollowHandle } from "./link-follow";
import { markActivatable } from "./table-fullscreen";
import type { SnapshotActivation, SnapshotGesture, SnapshotHost } from "./table-fullscreen";

const LINK_SELECTOR = ".cm-lp-link:not(.cm-lp-link-inert), .cm-lp-wikilink:not(.cm-lp-wikilink-inert)";
const IMAGE_SELECTOR = ".cm-lp-image img";
const POS_ATTR = "data-lumir-pos";

export interface EditorSnapshotActivationDeps {
  /** 快照取自的编辑器视图（遮罩下方那个标签）。 */
  view: EditorView;
  link: Pick<LinkFollowHandle, "activateSnapshotLink">;
  /** 打开既有放大遮罩（装配层的唯一 lightbox 实例）；`restoreFocus` 是放大层主动关闭后焦点的去处，
   *  `onClose` 是它关闭（含被动关闭）的恰好一次通知。 */
  openImage(src: string, alt: string, restoreFocus: () => void, onClose: () => void): void;
  /** 遮罩关闭时收起它开出的链接菜单。 */
  dismiss(): void;
}

/** 源与克隆按同一选择器配对（二者同构，数量必然相等；不等说明克隆前后 DOM 被动过，整类放弃标记）。 */
function pairs(source: HTMLElement, clone: HTMLElement, selector: string): Array<[HTMLElement, HTMLElement]> {
  const a = [...source.querySelectorAll<HTMLElement>(selector)];
  const b = [...clone.querySelectorAll<HTMLElement>(selector)];
  if (a.length !== b.length) return [];
  return a.map((el, i) => [el, b[i]]);
}

export function createEditorSnapshotActivation(deps: EditorSnapshotActivationDeps): SnapshotActivation {
  return {
    decorate(source, clone) {
      for (const [src, copy] of pairs(source, clone, LINK_SELECTOR)) {
        copy.setAttribute(POS_ATTR, String(deps.view.posAtDOM(src)));
        markActivatable(copy, "link");
      }
      for (const [, copy] of pairs(source, clone, IMAGE_SELECTOR)) markActivatable(copy, "image");
    },
    activate(el: HTMLElement, gesture: SnapshotGesture, host: SnapshotHost) {
      if (el instanceof HTMLImageElement) {
        // 图片不是 ↗︎ 类：⌥⏎ 不消费。
        if (gesture === "alt") return;
        deps.openImage(el.src, el.alt, () => host.restoreFocus(el), () => host.afterLayerClosed(el));
        return;
      }
      const pos = Number(el.getAttribute(POS_ATTR));
      if (!Number.isFinite(pos)) return;
      deps.link.activateSnapshotLink({
        view: deps.view,
        pos,
        gesture,
        anchorEl: el,
        bounds: host.bounds,
        closeOverlay: host.close,
      });
    },
    dismiss: deps.dismiss,
  };
}
