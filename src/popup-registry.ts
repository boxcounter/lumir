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
//   list      持焦列表类：打开即持焦、内含游标列表（↑↓ ≡ ⌃N/⌃P、Enter、Esc ≡ ⌃G、焦点离开即关）；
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
  /** list / candidate：`Enter` 的主动作（文字，矩阵场景据此断言）。 */
  enter?: string;
  /** 游标初态。 */
  cursorInit?: "first" | "marker";
  /** 主动关闭（Esc / ⌃G / Enter 执行完毕）后焦点的归还目标（文字，矩阵场景逐个断言）。 */
  focusReturn: string;
  /** list / candidate 必填。 */
  hint?: PopupHint;
  /** 该浮层消费的导航键字形（提示行必须覆盖它们）。 */
  keys?: readonly string[];
  exceptions: readonly PopupException[];
}

const MATRIX = "tests/visual/scenes/popup-nav-matrix.spec.ts";

/** 带筛选输入框的列表类共同的键位提示字形：↑↓、⌃N / ⌃P、Enter、Esc、⌃G。 */
const FILTER_KEYS = ["↑↓", "⌃N", "⌃P", "Enter", "Esc", "⌃G"] as const;

const MENU_EXEMPT = "右键菜单项数少且没有输入框，合同不要求键位提示行（决策见 change 节点 1）";
const HARNESS_MENU_EXEMPT = "harness 菜单类浮层是 chip 上的小浮层，不要求键位提示行（决策见 change 节点 1）";
const CANDIDATE_EXEMPT = "候选类贴靠光标、没有自己的版面，不要求键位提示行";

const TAB_MODAL_EXCEPTION: PopupException = {
  id: "modal-tab-cycle",
  reason: "模态面板里 Tab 在面板内循环，不触发「焦点离开即关闭」",
  test: MATRIX,
};

export const POPUP_REGISTRY: readonly PopupEntry[] = [
  // ── 持焦列表类 ─────────────────────────────────────────────
  {
    id: "quick-open",
    module: "src/quick-open.ts",
    kind: "list",
    enter: "打开所选文件",
    cursorInit: "first",
    focusReturn: "编辑器",
    hint: { mode: "row", selector: ".lumir-qo-keys" },
    keys: FILTER_KEYS,
    exceptions: [],
  },
  {
    id: "bindings-panel",
    module: "src/bindings-panel.ts",
    kind: "list",
    enter: "展开详情（面板不关）",
    cursorInit: "first",
    focusReturn: "编辑器",
    hint: { mode: "row", selector: ".lumir-bindings-hint" },
    keys: ["↑↓", "⌃N", "⌃P", "Enter", "Tab", "PageUp", "Esc", "⌃G"],
    exceptions: [
      {
        id: "bindings-panel-modal",
        reason: "Enter 展开详情而不是关闭面板；捕获等待态里 ⌃G 作为待查询的键被捕获而不关闭；面板是模态，Tab 在面板内循环",
        test: MATRIX,
      },
    ],
  },
  {
    id: "toc",
    module: "src/toc.ts",
    kind: "list",
    enter: "跳转到所选标题",
    cursorInit: "marker",
    focusReturn: "编辑器",
    hint: { mode: "row", selector: ".lumir-toc-hint" },
    keys: FILTER_KEYS,
    exceptions: [],
  },
  {
    id: "vault-switcher",
    module: "src/vault-switcher.ts",
    kind: "list",
    enter: "切换到所选 vault",
    cursorInit: "marker",
    focusReturn: "编辑器",
    hint: { mode: "row", selector: ".lumir-vault-keys" },
    keys: [...FILTER_KEYS, "Delete"],
    exceptions: [
      {
        id: "vault-switch-focus",
        reason: "切换成功后焦点由新 vault 的装载流程决定，不归还发起处",
        test: MATRIX,
      },
    ],
  },
  {
    id: "tab-menu",
    module: "src/tabs.ts",
    kind: "list",
    enter: "执行所选菜单项",
    cursorInit: "first",
    focusReturn: "被点的标签",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "tree-menu",
    module: "src/tree-menu.ts",
    kind: "list",
    enter: "执行所选菜单项",
    cursorInit: "first",
    focusReturn: "被点的树行",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "link-menu",
    module: "src/link-menu.ts",
    kind: "list",
    enter: "执行所选菜单项",
    cursorInit: "first",
    focusReturn: "发起处（被点击的链接）",
    hint: { mode: "exempt", reason: MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-sel-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    enter: "选定所聚焦的项（浮层不自动关）",
    cursorInit: "marker",
    focusReturn: "模型 chip",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-perm-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    enter: "选定所聚焦的档位（浮层不自动关）",
    cursorInit: "marker",
    focusReturn: "权限 chip",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },
  {
    id: "harness-sess-pop",
    module: "src/harness-panel.ts",
    kind: "list",
    enter: "恢复所聚焦的会话",
    cursorInit: "first",
    focusReturn: "会话钮",
    hint: { mode: "exempt", reason: HARNESS_MENU_EXEMPT },
    exceptions: [],
  },

  // ── 候选类 ────────────────────────────────────────────────
  {
    id: "link-suggest",
    module: "src/link-suggest.ts",
    kind: "candidate",
    enter: "接受所选候选",
    cursorInit: "first",
    focusReturn: "焦点本就在编辑器（不动）",
    hint: { mode: "exempt", reason: CANDIDATE_EXEMPT },
    exceptions: [
      {
        id: "candidate-no-items",
        reason: "⌃N / ⌃P 在没有可用候选时归还 editor.cursor-down / cursor-up；Enter / Tab 在没有可用候选时保持各自的原语义；焦点不进浮层",
        test: MATRIX,
      },
    ],
  },
  {
    id: "harness-skill-menu",
    module: "src/skill-menu.ts",
    kind: "candidate",
    enter: "接受所选 Skill",
    cursorInit: "first",
    focusReturn: "焦点本就在 composer（不动）",
    hint: { mode: "exempt", reason: CANDIDATE_EXEMPT },
    exceptions: [
      {
        id: "candidate-no-items",
        reason: "⌃N / ⌃P 在没有可用候选时归还 composer 的渲染行移动；Enter / Tab 在没有可用候选时保持各自的原语义；焦点不进浮层",
        test: MATRIX,
      },
    ],
  },

  // ── 非列表类 ───────────────────────────────────────────────
  { id: "search", module: "src/search.ts", kind: "non-list", focusReturn: "编辑器", exceptions: [TAB_MODAL_EXCEPTION] },
  { id: "goto-line", module: "src/goto-line.ts", kind: "non-list", focusReturn: "编辑器", exceptions: [] },
  { id: "settings-panel", module: "src/settings-panel.ts", kind: "non-list", focusReturn: "编辑器", exceptions: [TAB_MODAL_EXCEPTION] },
  { id: "content-width-popover", module: "src/content-width-popover.ts", kind: "non-list", focusReturn: "触发钮", exceptions: [] },
  { id: "table-fullscreen", module: "src/table-fullscreen.ts", kind: "non-list", focusReturn: "编辑器", exceptions: [] },
  { id: "code-block-fullscreen", module: "src/code-block-fullscreen.ts", kind: "non-list", focusReturn: "编辑器", exceptions: [] },
  { id: "tree-confirm", module: "src/tree-menu.ts", kind: "non-list", focusReturn: "被点的树行", exceptions: [] },
  { id: "lightbox", module: "src/lightbox.ts", kind: "non-list", focusReturn: "发起处", exceptions: [] },
  { id: "quit-save-all-dialog", module: "src/quit-dialog.ts", kind: "non-list", focusReturn: "发起处", exceptions: [] },
  { id: "harness-ctx-pop", module: "src/harness-panel.ts", kind: "non-list", focusReturn: "焦点不动（hover 提示不持焦）", exceptions: [] },
  { id: "harness-eff-hint", module: "src/harness-panel.ts", kind: "non-list", focusReturn: "焦点不动（hover 提示不持焦）", exceptions: [] },
  { id: "harness-withdraw-preview", module: "src/harness-panel.ts", kind: "non-list", focusReturn: "焦点不动（hover 提示不持焦）", exceptions: [] },

  // ── pane 层 ───────────────────────────────────────────────
  { id: "harness-panel", module: "src/harness-panel.ts", kind: "pane", focusReturn: "装配层的 pane 收起流程决定", exceptions: [] },
];

/** 按层栈 id 取登记；未登记返回 undefined。 */
export function popupEntry(id: string): PopupEntry | undefined {
  return POPUP_REGISTRY.find((entry) => entry.id === id);
}
