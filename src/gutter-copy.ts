// 行号 gutter 右键复制菜单（change gutter-copy-menu-dec20；取代 gutter-copy-path-line-nov21 的
// 「右键直接写剪贴板」）的**纯取值层**。
//
// 分层与本仓既有同族模块一致（`src/goto-line.ts` / `src/paste-image.ts` / `src/list-indent.ts`）：
//   - 本模块：菜单项清单、`{path}:{line}` 的唯一拼法与装配层注入端口的类型。零 DOM、零剪贴板、
//     零编辑器内核，因此 `tests/unit` 能直接加载（`src/editor.ts` 的 import 图带参数属性，Node 的
//     strip-only 装载吃不下，理由同 `src/enter-indent.ts` 文件头）。
//   - 右键接线在 `src/editor.ts`（gutter 的 `domEventHandlers`），菜单浮层在 `src/gutter-copy-menu.ts`，
//     装配层在 `src/main.ts`（写剪贴板、toast、失败处置与绝对路径取值）。
//
// 路径口径的唯一来源是会话的 `path`（modeline / 快速打开 / harness 路径链接同一份）：vault 内是
// vault 相对路径，vault 外只读会话是绝对路径。本模块 MUST NOT 解析、补全或规范化路径——它只把
// 拿到的两个值拼成下游（快速打开、harness 路径链接）已经认识的 `{path}:{line}` 形态。
//
// 绝对路径的拼法只有一份（`src/tree.ts` 的 `vaultAbsolutePath`）：本模块 MUST NOT 自己拼
// `${root}/${rel}`，而是经调用方注入的函数取值。

import { t } from "./copy";

/** 菜单作用行的行号格标记（change mark-gutter-menu-line-jan01）：复制菜单开着时，被右键的那一格
 *  行号元素（`.cm-gutterElement`）带这个 class，菜单关闭即摘除。在场期**严格等于「菜单开着」**：
 *  装卸的唯一真源是 `src/editor.ts` 的 gutter 状态字段（开菜单成功才装、菜单 teardown 的
 *  `onClose` 才卸），样式在同文件的 baseTheme。与文件树的 `is-menu-target`（`src/tree-menu.ts`）
 *  同一语义；不复用 `cm-activeLineGutter`——那是「光标所在行」，右键不改光标。 */
export const GUTTER_MENU_TARGET_CLASS = "lumir-gutter-menu-target";

/** 行号 gutter 右键的一次菜单请求（装配层注入 `src/editor.ts` 的端口载荷）：行号在右键那一刻
 *  锁定，坐标是菜单的指针锚点。 */
export interface GutterCopyRequest {
  /** 会话的 `path`（vault 内相对、vault 外绝对）；`undefined` = 无路径文档。 */
  path: string | undefined;
  /** vault 外只读会话（`EditorSession.external === true`）：菜单只有「复制绝对路径」一项。 */
  external: boolean;
  /** 右键那一刻锁定的源文档逻辑行号（1 基）。 */
  line: number;
  /** 指针视口坐标（右键的 clientX / clientY）。 */
  x: number;
  y: number;
  /** 菜单关闭（任一路径：执行项、Esc / ⌃G、点菜单外、焦点移出、被新菜单替换）时调一次：
   *  编辑器据此摘掉行号格标记。只在 `open` 返回 true（菜单确实打开）后才有意义。 */
  onClose(): void;
}

/** 行号 gutter 右键的出口（装配层注入 `src/editor.ts`）：只负责「在指针处请求复制菜单」，
 *  菜单装配、剪贴板与反馈由装配层决定。返回菜单是否真的打开了（无路径 ⇒ 空项集 ⇒ 不弹、返回
 *  false）——编辑器只在 true 时标记行号格，否则标记没有对应的关闭信号、会一直挂着。 */
export interface GutterCopyPort {
  open(request: GutterCopyRequest): boolean;
  /** 关闭当前菜单（主动关闭：归还焦点）；没开着时空操作。编辑器在菜单所属会话的文档变化时调它
   *  （change mark-gutter-menu-line-jan01，评审 r1 P3-1：文档变了，锁定的行号与标记的行不再对得上）。 */
  close(): void;
}

/** 菜单项的身份：相对路径项 / 绝对路径项（顺序固定，相对在前）。 */
export type GutterCopyItemId = "relative" | "absolute";

export interface GutterCopyItem {
  id: GutterCopyItemId;
  /** 菜单项上屏文案（文案表 D1372 / D1373）。 */
  label: string;
  /** 选中后逐字写入剪贴板的串。 */
  text: string;
}

/** 菜单项清单的输入。 */
export interface GutterCopySource {
  path: string | undefined;
  external: boolean;
  line: number;
  /** 当前 vault 根；vault 外只读文档不用（也不需要它）。 */
  root: string | undefined;
}

/** `vaultAbsolutePath(root, rel)` 的注入类型；拼法唯一真源在 `src/tree.ts`。 */
export type GutterAbsolutePath = (root: string, rel: string) => string;

/**
 * 菜单项清单的**唯一来源**：
 *   - vault 内文档（`external === false`）两项，顺序固定：相对路径 → 绝对路径；
 *   - vault 外只读文档（`external === true`）只有绝对路径一项（不产出置灰的相对项）；
 *   - 无 `path` 时返回空清单，MUST NOT 编造路径（正常产品路径下无 gutter，这是防再犯的兜底）。
 *
 * 绝对路径经注入的 `absolutePath` 取值，本函数不拼；vault 根缺席时（正常不可达）只给相对项，
 * 不为绝对项编造根。
 */
export function gutterCopyItems(source: GutterCopySource, absolutePath: GutterAbsolutePath): GutterCopyItem[] {
  const { path, external, line, root } = source;
  if (path === undefined) return [];
  if (external) {
    return [{ id: "absolute", label: t("D1373"), text: pathLineText(path, line) }];
  }
  const items: GutterCopyItem[] = [{ id: "relative", label: t("D1372"), text: pathLineText(path, line) }];
  // vault 根缺席时的降级：正常产品路径不可达——`loadedRoot` 只在 applyVault 里写一次（在恢复标签 /
  // 打开文档之前），全仓没有把它清回 undefined 的写入点；外部只读会话走上面的 external 分支、
  // 不依赖 root。这里只是防编造的兜底：不拼假根，宁可不给绝对项（仍保留相对项）。
  if (root !== undefined) {
    items.push({ id: "absolute", label: t("D1373"), text: pathLineText(absolutePath(root, path), line) });
  }
  return items;
}

/**
 * `{path}:{line}` 的**唯一拼法**（花括号是占位说明，不输出字面花括号）。
 *
 * 与快速打开 / harness 路径链接的 `:行号` 后缀同形：行号 1 基、路径原样、中间只有一个 `:`。
 * 不在冒号两侧加空格——那会让下游按「`path` + `:line`」解析时把空格算进路径。
 */
export function pathLineText(path: string, line: number): string {
  return `${path}:${line}`;
}
