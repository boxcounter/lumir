// 浮层登记表（change propose-popup-nav-contract-dec11；合同正文在 `keymap-commands` 的
// 「浮层的统一导航合同」，设计在该 change 的 design.md §8）。
//
// 这是合同的**可执行居所**：每个在窗口级 Escape 层栈（src/escape-router.ts）里登记过的层，
// 在这里有且只有一条登记，登记名 = 层栈 id。两个门禁读它：
//   - tests/unit/popup-nav-registry.test.ts：静态扫描 `registerEscapeLayer` 的 id 与本表双向对账，
//     持焦列表类 / 候选类的模块必须引用 `src/popup-nav.ts`、不得手写 `Ctrl-N` / `Ctrl-P`，
//     hint 字段与例外的测试指针必须齐全；
//   - tests/visual/scenes/popup-nav-matrix.spec.ts：遍历本表，对每个浮层实测合同适用的各项，
//     每条登记必须有对应的开场函数（tests/visual/scenes/popup-nav-openers.ts）。
//
// 形态四类（决定哪些条款适用，见合同正文）：
//   list      持焦列表类：打开即持焦、内含游标列表（↑↓ ≡ ⌃N/⌃P、Enter、Esc ≡ ⌃G、焦点离开即关；指针真实移动接管游标，
//             经 popup-nav 的 `pointerTarget` / `bindPopupPointer` 接入，change popup-nav-pointer-cursor-dec16）；
//   candidate 候选类：贴靠光标、焦点始终留在编辑器 / composer；
//   non-list  输入条 / 面板 / 模态 / 全屏遮罩 / popover / hover 提示：只适用「关闭」「焦点」「组合期」；
//   pane      面板本体（harness 面板）：登记在同一层栈里，但 MUST NOT 响应 ⌃G。
//
// 登记名与 spec 文字的一处差异：退出确认框的层栈 id 是 `quit-save-all-dialog`（src/quit-dialog.ts 的
// LAYER_ID），spec 里简写为 `quit-dialog`；本表按实际 id 登记，因为「登记名就是层栈 id」才能被机器对账。

export type PopupKind = "list" | "candidate" | "non-list" | "pane";

/** 显式例外：除下面写明的以外，合同不允许有例外；每条必须有测试指针（文件必须存在）。 */
export interface PopupException {
  id: string;
  reason: string;
  /** 钉住这条例外的测试文件（相对仓库根）。 */
  test: string;
}

export type PopupHint =
  /** 浮层内常驻的键位提示行；selector 必须在源码里查得到（登记表单测核对）。 */
  | { mode: "row"; selector: string }
  /** 不要求提示行（右键菜单、harness 菜单类浮层、候选类），必须写理由。 */
  | { mode: "exempt"; reason: string };

export interface PopupEntry {
  /** = `registerEscapeLayer` 的 id。 */
  id: string;
  /** 主模块（相对仓库根）：list / candidate 的这个模块 MUST 引用 `popup-nav`。 */
  module: string;
  kind: PopupKind;
  /**
   * 层的归属（= `registerEscapeLayer` 的第四参）：`editor`（查找 / 跳转行 / wikilink 候选）、`harness`（harness pane 内与标题栏段上的层）、
   * `global`（其余）。`⌃G` 只关焦点所在 pane 的层与 global 层，永远不关别的 pane 的层（评审 r1-delta P3-A）；登记表单测核对它与源码一致。
   */
  owner: "editor" | "harness" | "global";
  /** list / candidate：`Enter` 的主动作（文字，矩阵场景据此断言）。 */
  enter?: string;
  /** 游标初态。 */
  cursorInit?: "first" | "marker";
  /** 主动关闭（Esc / ⌃G / Enter 执行完毕）后焦点的归还目标（文字，矩阵场景逐个断言）。 */
  focusReturn: string;
  /** list / candidate 必填。 */
  hint?: PopupHint;
  /** 该浮层消费的导航键字形（矩阵场景断言提示行含其中每一项；提示文案本身是文案表里手写的整句）。 */
  keys?: readonly string[];
  /**
   * 登记表单测的逐条目判据（评审 r1 P3-8）：同一个模块（`harness-panel.ts` 里有 6 个层）登记多条时，「模块引用了
   * popup-nav」只能证明模块级，三个菜单里任何一个回退成手写都不会红。这里写该条目接入共用 helper 的那一处调用的
   * 源码片段，单测核对它出现在该模块的代码里（去掉注释后）。
   */
  markers?: readonly string[];
  exceptions: readonly PopupException[];
}

const MATRIX = "tests/visual/scenes/popup-nav-matrix.spec.ts";

/** 带筛选输入框的列表类共同的键位提示字形：↑↓、⌃N / ⌃P、Enter、Esc、⌃G。 */
const FILTER_KEYS = ["↑↓", "⌃N", "⌃P", "Enter", "Esc", "⌃G"] as const;

const MENU_EXEMPT = "context menu: few items, no filter input; the contract does not require a key-hint row (change node 1)";
const HARNESS_MENU_EXEMPT = "harness chip menus are small popovers; no key-hint row required (change node 1)";
const CANDIDATE_EXEMPT = "candidates are anchored to the caret and have no layout of their own; no key-hint row";

const TAB_MODAL_EXCEPTION: PopupException = {
  id: "modal-tab-cycle",
  reason: "modal panel: Tab cycles inside the panel and does not trigger close-on-focus-leave",
  test: MATRIX,
};

export const POPUP_REGISTRY: readonly PopupEntry[] = [
  // ── 持焦列表类 ─────────────────────────────────────────────
  {
    id: "quick-open",
    module: "src/quick-open.ts",
    kind: "list",
    owner: "global",
    enter: "open the selected file",
    cursorInit: "first",
    focusReturn: "the editor",
    hint: { mode: "row", selector: ".lumir-qo-keys" },
    keys: FILTER_KEYS,
    exceptions: [],
  },
  {
    id: "bindings-panel",
    module: "src/bindings-panel.ts",
    kind: "list",
    owner: "global",
    markers: ["bindPopupPointer(body,"],
    enter: "expand the details (the panel stays open)",
    cursorInit: "first",
    focusReturn: "the editor",
    hint: { mode: "row", selector: ".lumir-bindings-hint" },
    keys: ["↑↓", "⌃N", "⌃P", "Enter", "Tab", "PageUp", "Esc", "⌃G"],
    exceptions: [
      {
        id: "bindings-panel-modal",
        reason: "Enter expands details instead of closing; in the capture-waiting state ⌃G is captured as the key to look up; the panel is modal, Tab cycles inside",
        test: MATRIX,
      },
    ],
  },
  {
    id: "toc",
    module: "src/toc.ts",
    kind: "list",
    owner: "global",
    enter: "jump to the selected heading",
    cursorInit: "marker",
    focusReturn: "the editor",
    hint: { mode: "row", selector: ".lumir-toc-hint" },
    keys: FILTER_KEYS,
    exceptions: [],
  },
  {
    id: "vault-switcher",
    module: "src/vault-switcher.ts",
    kind: "list",
    owner: "global",
    enter: "switch to the selected vault",
    cursorInit: "marker",
    focusReturn: "the editor",
    hint: { mode: "row", selector: ".lumir-vault-keys" },
    keys: [...FILTER_KEYS, "Delete"],
    exceptions: [
      {
        id: "vault-switch-focus",
        reason: "after a successful switch, focus is decided by the new vault load flow, not returned to the origin",
        test: MATRIX,
      },
    ],
  },
  {
    id: "tab-menu",
    module: "src/tabs.ts",
    kind: "list",
    owner: "global",
    enter: "run the selected menu item",
    cursorInit: "first",
    focusReturn: "the clicked tab",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "tree-menu",
    module: "src/tree-menu.ts",
    kind: "list",
    owner: "global",
    enter: "run the selected menu item",
    cursorInit: "first",
    focusReturn: "the clicked tree row",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "link-menu",
    module: "src/link-menu.ts",
    kind: "list",
    owner: "global",
    enter: "run the selected menu item",
    cursorInit: "first",
    focusReturn: "the origin (the clicked link)",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "gutter-copy-menu",
    module: "src/gutter-copy-menu.ts",
    kind: "list",
    owner: "global",
    enter: "copy the selected path:line",
    cursorInit: "first",
    focusReturn: "the origin of the right-click (the editor or the goto-line input)",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-sel-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    owner: "harness",
    markers: ["bindMenuCursor(selPop,", "pointerRowIndex(target, menuCursorItems("],
    enter: "select the focused item (the popover stays open)",
    cursorInit: "marker",
    focusReturn: "the model chip",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-perm-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    owner: "harness",
    markers: ["bindMenuCursor(permPop,", "pointerRowIndex(target, menuCursorItems("],
    enter: "select the focused tier or sandbox level (the popover stays open; switching to the full tier or turning the sandbox off asks for confirmation first)",
    cursorInit: "marker",
    focusReturn: "the tier chip",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-sess-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    owner: "harness",
    markers: ["bindMenuCursor(sessPop,", "pointerRowIndex(target, menuCursorItems("],
    enter: "resume the focused session",
    cursorInit: "first",
    focusReturn: "the session button",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },

  // ── 候选类 ────────────────────────────────────────────────
  {
    id: "link-suggest",
    module: "src/link-suggest.ts",
    kind: "candidate",
    owner: "editor",
    markers: ["moveCursor(", "popupNavIntent("],
    enter: "accept the selected candidate",
    cursorInit: "first",
    focusReturn: "focus never leaves the editor",
    hint: { mode: "exempt", reason: CANDIDATE_EXEMPT },
    exceptions: [
      {
        id: "candidate-no-items",
        reason: "without usable candidates ⌃N / ⌃P go back to editor.cursor-down / cursor-up and Enter / Tab keep their own meaning; focus never enters the popup",
        test: MATRIX,
      },
    ],
  },
  {
    id: "harness-skill-menu",
    module: "src/skill-menu.ts",
    kind: "candidate",
    owner: "harness",
    markers: ["popupNavIntent("],
    enter: "accept the selected skill",
    cursorInit: "first",
    focusReturn: "focus never leaves the composer",
    hint: { mode: "exempt", reason: CANDIDATE_EXEMPT },
    exceptions: [
      {
        id: "candidate-no-items",
        reason: "without usable candidates ⌃N / ⌃P go back to the composer rendered-line move and Enter / Tab keep their own meaning; focus never enters the popup",
        test: MATRIX,
      },
    ],
  },

  {
    // composer 的 `@` 路径候选（change add-harness-at-path-jan01）：层在 harness-panel.ts 登记，
    // 游标 / 导航键判定在 path-mention.ts（经 popup-nav 的共用 helper）。
    id: "harness-path-mention",
    module: "src/path-mention.ts",
    kind: "candidate",
    owner: "harness",
    markers: ["moveCursor(", "popupNavIntent("],
    enter: "insert the selected vault path as text",
    cursorInit: "first",
    focusReturn: "focus never leaves the composer",
    hint: { mode: "exempt", reason: CANDIDATE_EXEMPT },
    exceptions: [
      {
        id: "candidate-no-items",
        reason: "without matching paths the popup is not shown, so ⌃N / ⌃P go back to the composer rendered-line move and Enter / Tab keep their own meaning; focus never enters the popup",
        test: MATRIX,
      },
    ],
  },

  // ── 非列表类 ───────────────────────────────────────────────
  { id: "search", module: "src/search.ts", kind: "non-list", owner: "editor", focusReturn: "the editor", exceptions: [TAB_MODAL_EXCEPTION] },
  { id: "goto-line", module: "src/goto-line.ts", kind: "non-list", owner: "editor", focusReturn: "the editor", exceptions: [] },
  { id: "settings-panel", module: "src/settings-panel.ts", kind: "non-list", owner: "global", focusReturn: "the editor", exceptions: [TAB_MODAL_EXCEPTION] },
  { id: "content-width-popover", module: "src/content-width-popover.ts", kind: "non-list", owner: "global", focusReturn: "the trigger button", exceptions: [] },
  { id: "cron-popover", module: "src/cron-panel.ts", kind: "non-list", owner: "global", focusReturn: "the trigger button", exceptions: [] },
  { id: "table-fullscreen", module: "src/table-fullscreen.ts", kind: "non-list", owner: "global", focusReturn: "the editor", exceptions: [] },
  { id: "code-block-fullscreen", module: "src/code-block-fullscreen.ts", kind: "non-list", owner: "global", focusReturn: "the editor", exceptions: [] },
  { id: "tree-confirm", module: "src/tree-menu.ts", kind: "non-list", owner: "global", focusReturn: "the clicked tree row", exceptions: [] },
  { id: "lightbox", module: "src/lightbox.ts", kind: "non-list", owner: "global", focusReturn: "the origin", exceptions: [] },
  { id: "quit-save-all-dialog", module: "src/quit-dialog.ts", kind: "non-list", owner: "global", focusReturn: "the origin", exceptions: [] },
  { id: "harness-ctx-pop", module: "src/harness-panel.ts", kind: "non-list", owner: "harness", focusReturn: "focus unchanged (hover hints never take focus)", exceptions: [] },
  { id: "harness-eff-hint", module: "src/harness-panel.ts", kind: "non-list", owner: "harness", focusReturn: "focus unchanged (hover hints never take focus)", exceptions: [] },
  { id: "harness-withdraw-preview", module: "src/harness-panel.ts", kind: "non-list", owner: "harness", focusReturn: "focus unchanged (hover hints never take focus)", exceptions: [] },

  // ── pane 层 ───────────────────────────────────────────────
  { id: "harness-panel", module: "src/harness-panel.ts", kind: "pane", owner: "harness", focusReturn: "decided by the assembly pane-collapse flow", exceptions: [] },
];

/** 按层栈 id 取登记；未登记返回 undefined。 */
export function popupEntry(id: string): PopupEntry | undefined {
  return POPUP_REGISTRY.find((entry) => entry.id === id);
}
