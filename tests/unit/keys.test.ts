// src/keys.ts 的纯逻辑单测：token 归一化、keyToken 的事件口径、表的不变量、分发器行为。
// 这些判定此前只由 228 个浏览器场景间接兜底（打错一个 token 的表现是「某个键静默不动」），
// 本层把它们拉成可复现的断言（M153）。

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { t } from "../../src/copy.ts";
import type { CopyKey } from "../../src/copy-data.ts";
import {
  BLOCK_SCROLL_CLASS,
  COMMAND_IDS,
  COMPOSER_TEXT_COMMAND_IDS,
  EDITOR_COMMAND_IDS,
  KEYLESS_COMMAND_IDS,
  KEY_BINDINGS,
  Keymap,
  NATIVE_INPUT_HOST_COMMAND_IDS,
  NON_TAB_GLOBAL_COMMAND_IDS,
  TABLE_SCROLL_CLASS,
  TAB_GOTO_IDS,
  WIDGET_COMMAND_IDS,
  applyKeyOverrides,
  coversNativeInputHosts,
  isEditableHost,
  isTextEntryHost,
  keyToken,
  normalizeKey,
  scopeOfCommand,
} from "../../src/keys.ts";
import type { CommandId, CommandRuntime, KeyBinding } from "../../src/keys.ts";
import { COMMAND_META } from "../../src/command-meta.ts";

// ---------------------------------------------------------------------------
// token 归一化
// ---------------------------------------------------------------------------


/** 绑定的来由文本（M282 起绑定只存文案表的键，文本住在 src/copy-data.ts）。
 *  这里显式按 `zh` 取值——既有断言的措辞判据（「表内」/「WebKit」/「muda」）是中文列的写法，
 *  `en` 面的断言在 tests/unit/copy.test.ts 的漂移门禁里（两列与 deck 逐字相等）。 */
function docTextOf(
  binding: { docKey: CopyKey; docParams?: Record<string, string | number> } | undefined,
): string {
  return binding === undefined ? "" : t(binding.docKey, binding.docParams, "zh");
}

test("normalizeKey：修饰别名归一、定序固定、键名单字符大写", () => {
  assert.equal(normalizeKey("cmd-s"), "Cmd-S");
  assert.equal(normalizeKey("Meta-S"), "Cmd-S");
  assert.equal(normalizeKey("Command-Shift-z"), "Cmd-Shift-Z");
  // 修饰前缀顺序无关，输出恒按 Cmd/Ctrl/Alt/Shift 定序
  assert.equal(normalizeKey("shift-meta-a"), "Cmd-Shift-A");
  assert.equal(normalizeKey("shift-ctrl-alt-p"), "Ctrl-Alt-Shift-P");
  // 多字符键名（物理键 / 命名键）保持原样
  assert.equal(normalizeKey("Ctrl-Alt-Minus"), "Ctrl-Alt-Minus");
  assert.equal(normalizeKey("ArrowDown"), "ArrowDown");
  // 物理键名带连字符的情形（KeyboardEvent.code 可能出现）不被拆坏
  assert.equal(normalizeKey("Alt-_-d"), "Alt-_-d");
});

test("normalizeKey：Shift 隐含在需要它的符号里（表与事件同一口径）", () => {
  assert.equal(normalizeKey("Ctrl-Shift-_"), "Ctrl-_");
  assert.equal(normalizeKey("Ctrl-_"), "Ctrl-_");
  // US 布局上 ⇧/ 打出的就是 `?`：Shift 与未 Shift 的字符是同一个物理键，归一成 Shift 后的符号。
  assert.equal(normalizeKey("Ctrl-Shift-/"), "Ctrl-?");
  assert.equal(normalizeKey("Ctrl-?"), "Ctrl-?");
});

// change fix-tab-cycle-shift-symbols-nov27：WKWebView 对 ⌘⇧] 给出的 `KeyboardEvent.key` 是
// **未按 Shift 的字符** `]` + shiftKey（实测：独立 WKWebView 探针，经自建 CGEvent 与 System
// Events 两条通道各一次；WebKit 源码 `keyForKeyEvent` 在无 Control 时取 `[event characters]`）。
// 旧口径把「Shift + 未 Shift 字符」当成另一个 token（`Cmd-Shift-]`），于是表内的 `Cmd-}` 在
// 该形态下永不命中。本组断言把「同一物理键 → 同一 token」钉死：两种事件形态与表内写法三者相等。
test("normalizeKey：Shift + 未 Shift 符号归一成 Shift 后的符号（WKWebView 事件与 [keys] 同一口径）", () => {
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ["[", "{"], ["]", "}"], [",", "<"], [".", ">"], ["=", "+"], ["-", "_"], [";", ":"],
    ["'", '"'], ["\\", "|"], ["/", "?"], ["`", "~"], ["1", "!"], ["0", ")"],
  ];
  for (const [plain, shifted] of pairs) {
    assert.equal(
      normalizeKey(`Ctrl-Shift-${plain}`),
      normalizeKey(`Ctrl-${shifted}`),
      `⇧${plain} 与 ${shifted} 是同一个物理键（US 布局），token MUST 相等`,
    );
    assert.equal(
      normalizeKey(`Cmd-Shift-${plain}`),
      normalizeKey(`Cmd-${shifted}`),
      `⌘⇧${plain} 与 ⌘${shifted} 是同一个物理键（US 布局），token MUST 相等`,
    );
  }
  // 表内写法（Shift 已隐含的字符）不因归一化改变
  assert.equal(normalizeKey("Cmd-}"), "Cmd-}");
  assert.equal(normalizeKey("Cmd-Shift-}"), "Cmd-}");
  // 字母不受影响：⌘⇧S 与 ⌘S 是两个不同键位
  assert.notEqual(normalizeKey("Cmd-Shift-S"), normalizeKey("Cmd-S"));
});

test("normalizeKey：缺键名直接抛错（不静默产出错 token）", () => {
  assert.throws(() => normalizeKey(""));
  assert.throws(() => normalizeKey("Cmd-"));
  assert.throws(() => normalizeKey("Shift-"));
});

// ---------------------------------------------------------------------------
// keyToken：事件 → token
// ---------------------------------------------------------------------------

const base = { key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

test("keyToken：修饰键映射与纯修饰键忽略", () => {
  assert.equal(keyToken({ ...base, key: "s", metaKey: true }), "Cmd-S");
  assert.equal(keyToken({ ...base, key: "S", metaKey: true, shiftKey: true }), "Cmd-Shift-S");
  assert.equal(keyToken({ ...base, key: "n", ctrlKey: true }), "Ctrl-N");
  assert.equal(keyToken({ ...base, key: "Meta", metaKey: true }), null);
  assert.equal(keyToken({ ...base, key: "Shift", shiftKey: true }), null);
  assert.equal(keyToken({ ...base, key: "Alt", altKey: true }), null);
  assert.equal(keyToken({ ...base, key: "Control", ctrlKey: true }), null);
});

test("keyToken：含 Alt 的组合按物理键 code 判定，无 code 时回落 e.key", () => {
  // 真机 ⌃⌥⇧-：macOS 的 Alt 层把 - 换成 —，e.key 认不出用户按的是哪个键，只有 code 能判
  const realAlt = keyToken({
    ...base,
    key: "—",
    code: "Minus",
    ctrlKey: true,
    altKey: true,
    shiftKey: true,
  });
  assert.equal(realAlt, "Ctrl-Alt-Minus");
  // 合成事件（Playwright 的 Control+Alt+_ 不带 shiftKey / 无 code）：回落 e.key
  assert.equal(keyToken({ ...base, key: "v", altKey: true }), "Alt-V");
  assert.equal(keyToken({ ...base, key: "_", ctrlKey: true, altKey: true, shiftKey: true }), "Ctrl-Alt-_");
});

// ---------------------------------------------------------------------------
// 表的不变量（表即真源，这里守它的自洽）
// ---------------------------------------------------------------------------

const commandIds = COMMAND_IDS as readonly string[];
const editorCommandIds = EDITOR_COMMAND_IDS as readonly string[];

test("KEY_BINDINGS：token 唯一、命令都在 COMMAND_IDS 里、作用域与命令面一致（单一来源 scopeOfCommand）", () => {
  const tokens = KEY_BINDINGS.map((binding) => binding.key.split(/\s+/).map(normalizeKey).join(" "));
  assert.equal(new Set(tokens).size, tokens.length, "表内存在归一到同一序列的绑定");
  assert.equal(KEY_BINDINGS.length, tokens.length);
  for (const binding of KEY_BINDINGS) {
    assert.ok(commandIds.includes(binding.command), `${binding.key} → ${binding.command} 不在 COMMAND_IDS`);
    // 作用域由命令面机械派生（M447 的**单一来源** scopeOfCommand：text 面命令组 → text，
    // 其余 editor 组 → editor，其余 → global）。配置重绑同口径——MUST NOT 两处各写一份判据。
    assert.equal(
      binding.scope,
      scopeOfCommand(binding.command),
      `${binding.key} 的作用域与 ${binding.command} 的命令面不一致`,
    );
    assert.ok(docTextOf(binding).length > 0, `${binding.key} 缺少来由说明（表即文档）`);
  }
  // 构造期再兜一次：表本身能建成（不抛重复键）
  assert.doesNotThrow(() => new Keymap());
});

test("KEY_BINDINGS：⌘1–9 与 TAB_GOTO_IDS 按序号逐一对应，标签族绑定齐全", () => {
  TAB_GOTO_IDS.forEach((command, index) => {
    const binding = KEY_BINDINGS.find((item) => item.command === command);
    assert.ok(binding !== undefined, `缺少 ${command} 的绑定`);
    assert.equal(binding.key, `Cmd-${index + 1}`);
    assert.equal(binding.scope, "global");
  });
  assert.equal(KEY_BINDINGS.find((item) => item.key === "Cmd-w")?.command, "tab.close");
  assert.equal(KEY_BINDINGS.find((item) => item.key === "Ctrl-Tab")?.command, "tab.next");
  assert.equal(KEY_BINDINGS.find((item) => item.key === "Ctrl-Shift-Tab")?.command, "tab.prev");
  // M242：⌘} / ⌘{ 两条默认绑定。定点断言按 token 相等写（不用 item.key 字面量）——防的正是
  // 「token 形态写错成 Cmd-Shift-[ / Cmd-Shift-]」这类永不命中的静默失配（见下方专测）。
  assert.equal(
    KEY_BINDINGS.find((item) => normalizeKey(item.key) === "Cmd-}")?.command,
    "tab.next",
    "⌘} 应绑定 tab.next（与 ⌃⇥ 同命令）",
  );
  assert.equal(
    KEY_BINDINGS.find((item) => normalizeKey(item.key) === "Cmd-{")?.command,
    "tab.prev",
    "⌘{ 应绑定 tab.prev（与 ⌃⇧⇥ 同命令）",
  );
  // widget 焦点键：仍直接绑在表里的（Home / End / Escape）都带 when 条件——否则会吞掉文本
  // 编辑里的同名键。←/→ 自 M795 起改由水平移动命令承接（见下一条断言），容器滚动作为该命令
  // 的焦点分支存在，因此这两条实现登记在 KEYLESS_COMMAND_IDS（由命令实现按 isWidgetKeyTarget
  // 分派调用，不是孤儿）。
  for (const command of WIDGET_COMMAND_IDS) {
    const binding = KEY_BINDINGS.find((item) => item.command === command);
    if (command === "editor.widget-scroll-left" || command === "editor.widget-scroll-right") {
      assert.equal(binding, undefined, `${command} 不应再有直接绑定（←/→ 归水平移动命令）`);
      assert.ok(KEYLESS_COMMAND_IDS.includes(command), `${command} 应登记在默认不绑键清单里`);
      continue;
    }
    assert.ok(binding !== undefined, `缺少 ${command} 的绑定`);
    assert.equal(binding.scope, "editor");
    assert.ok(binding.when !== undefined, `${command} 缺少 when 命中条件`);
  }
  // M795：←/→ 与 ⌃F/⌃B 同一条命令（同一份硬化原语），作用域随命令派生为 text；不带 when
  // （容器焦点分支在命令实现里分派，绑定层一条 token 只有一条命令）。
  assert.equal(KEY_BINDINGS.find((item) => item.key === "ArrowRight")?.command, "editor.cursor-forward");
  assert.equal(KEY_BINDINGS.find((item) => item.key === "ArrowLeft")?.command, "editor.cursor-backward");
  for (const key of ["ArrowLeft", "ArrowRight"]) {
    const binding = KEY_BINDINGS.find((item) => item.key === key);
    assert.equal(binding?.scope, "text", `${key} 的作用域随命令派生为 text（与 ↑↓ 同族）`);
    assert.equal(binding?.when, undefined, `${key} 不带 when：容器焦点分支在命令实现里分派`);
  }
});

// M242（change tab-cycle-keys）：⌘} / ⌘{ 的 token 形态。
// change fix-tab-cycle-shift-symbols-nov27 推翻旧口径（旧测试断言「`Cmd-Shift-]` 永不命中」，
// 理由是「真机给 key="}"」——该前提没有硬件证据，而 WKWebView 的实际事件（合成注入通道）给的是
// key="]"）。
// 现行合同：两种形态是**同一个物理键**，MUST 归一到 `Cmd-}` / `Cmd-{`；表内仍然只写 Shift 后的
// 字符（`Cmd-}`），不双写第二条绑定。
// change unify-document-navigation-dec06：⌘[ / ⌘] 是当前标签的 Back / Forward；
// 物理 ⌘⇧[ / ⌘⇧] 经 SHIFTED_SYMBOLS 归一后仍是 tab.prev / tab.next，两条不互相抢占。
test("⌘[ / ⌘] 归 nav.back / nav.forward；物理 ⌘⇧[ / ⌘⇧] 仍归 tab.prev / tab.next", () => {
  const base = { code: "BracketLeft", metaKey: true, ctrlKey: false, altKey: false };
  const plainBack = { ...base, key: "[", shiftKey: false };
  const plainForward = { ...base, key: "]", code: "BracketRight", shiftKey: false };
  const shiftBack = { ...base, key: "[", shiftKey: true };
  const shiftForward = { ...base, key: "]", code: "BracketRight", shiftKey: true };
  assert.equal(keyToken(plainBack), "Cmd-[");
  assert.equal(keyToken(plainForward), "Cmd-]");
  assert.equal(keyToken(shiftBack), "Cmd-{");
  assert.equal(keyToken(shiftForward), "Cmd-}");

  const navBack = KEY_BINDINGS.filter((item) => normalizeKey(item.key) === "Cmd-[");
  const navForward = KEY_BINDINGS.filter((item) => normalizeKey(item.key) === "Cmd-]");
  assert.equal(navBack.length, 1, "⌘[ 只应有一条绑定");
  assert.equal(navForward.length, 1, "⌘] 只应有一条绑定");
  assert.equal(navBack[0]?.command, "nav.back");
  assert.equal(navForward[0]?.command, "nav.forward");
  assert.equal(navBack[0]?.scope, "global");
  assert.equal(navForward[0]?.scope, "global");
  // Shift 形态仍归既有标签族，且各只有一条（同一物理键不双写）。
  assert.equal(KEY_BINDINGS.filter((item) => normalizeKey(item.key) === "Cmd-{")[0]?.command, "tab.prev");
  assert.equal(KEY_BINDINGS.filter((item) => normalizeKey(item.key) === "Cmd-}")[0]?.command, "tab.next");
});

test("⌘} / ⌘{ 的 token 形态：Shift 后的字符与「未 Shift 字符 + shiftKey」同 token", () => {
  // 形态 ①：部分浏览器/合成器按 US 布局先算出 Shift 后的字符。
  const shifted = { key: "}", code: "BracketRight", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  // 形态 ②：WKWebView 的实测形态（`keyForKeyEvent` 取 `[event characters]`，Command+Shift 下是
  // 未 Shift 的字符 + shiftKey）——签名里的 `]` / `[` 就是 WKWebView 实测事件值（合成注入通道；
  // 物理键盘形态未验）。
  const webkit = { key: "]", code: "BracketRight", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  const webkitPrev = { key: "[", code: "BracketLeft", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  assert.equal(keyToken(shifted), "Cmd-}", "Shift 后的形态是 `Cmd-}`（Shift 隐含在字符里）");
  assert.equal(keyToken(webkit), "Cmd-}", "WKWebView 的未 Shift 字符形态也 MUST 归一到 `Cmd-}`");
  assert.equal(keyToken(webkitPrev), "Cmd-{", "WKWebView 的未 Shift 字符形态也 MUST 归一到 `Cmd-{`");
  // 配置文本两侧同一口径：用户写哪种形态都绑到同一个物理键。
  assert.equal(normalizeKey("Cmd-Shift-]"), "Cmd-}");
  assert.equal(normalizeKey("Cmd-Shift-["), "Cmd-{");
  // 表内只有一条绑定（不双写）：按归一后的 token 找得到且只有它。
  const matching = KEY_BINDINGS.filter((item) => normalizeKey(item.key) === "Cmd-}");
  assert.equal(matching.length, 1, "「同一物理键两条绑定」会被 Keymap 构造期拒绝，表内 MUST 只留一条");
  assert.equal(matching[0]?.command, "tab.next");
  assert.equal(KEY_BINDINGS.find((item) => normalizeKey(item.key) === "Cmd-{")?.command, "tab.prev");
  for (const key of ["Cmd-}", "Cmd-{"]) {
    const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === key);
    assert.equal(binding?.scope, "global", `${key} 的作用域应为 global（切标签是窗口级动作）`);
    assert.ok(docTextOf(binding).length > 0, `${key} 的绑定必须带来由说明（表即文档）`);
    // 方向映射的惯例依据与三条来源的冲突核对结论写进 doc（表即文档的口径）
    assert.ok(docTextOf(binding).includes("WebKit"), `${key} 的 doc 应写明方向映射的 macOS / WebKit 惯例依据`);
    assert.ok(docTextOf(binding).includes("muda") || docTextOf(binding).includes("原生菜单"));
  }
});

// M627：⌘⇧, / ⌘⇧. 切标签（Alex 2026-10-23「三键组合无法切换 TAB」）。这两个键与 M242 同族：
// 表内只写 Shift 后的字符（`Cmd-<` / `Cmd->`），未 Shift 字符 + shiftKey 的形态（WKWebView 实测值
// `,` / `.`）由 normalizeKey 归一成同一 token——change fix-tab-cycle-shift-symbols-nov27。
// 方向映射是 tower 拟定的假设（, 在 . 左侧）。
test("⌘⇧, / ⌘⇧. 的 token 形态：两种事件形态同 token（Cmd-< / Cmd->）", () => {
  const prevShifted = { key: "<", code: "Comma", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  const nextShifted = { key: ">", code: "Period", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  // WKWebView 实测形态：`characters` 是未 Shift 的字符 `,` / `.`
  const prevWebkit = { ...prevShifted, key: "," };
  const nextWebkit = { ...nextShifted, key: "." };
  assert.equal(keyToken(prevShifted), "Cmd-<", "⌘⇧, 的 Shift 后形态是 `Cmd-<`");
  assert.equal(keyToken(nextShifted), "Cmd->", "⌘⇧. 的 Shift 后形态是 `Cmd->`");
  assert.equal(keyToken(prevWebkit), "Cmd-<", "WKWebView 的未 Shift 字符形态也 MUST 归一到 `Cmd-<`");
  assert.equal(keyToken(nextWebkit), "Cmd->", "WKWebView 的未 Shift 字符形态也 MUST 归一到 `Cmd->`");
  assert.equal(normalizeKey("Cmd-Shift-,"), "Cmd-<");
  assert.equal(normalizeKey("Cmd-Shift-."), "Cmd->");
  // 两条绑定与 ⌃⇥ / ⌃⇧⇥ / ⌘} / ⌘{ 指向同一命令（零新命令 id）：命令层实现是同一个。
  const prev = KEY_BINDINGS.find((item) => normalizeKey(item.key) === "Cmd-<");
  const next = KEY_BINDINGS.find((item) => normalizeKey(item.key) === "Cmd->");
  assert.equal(prev?.command, "tab.prev", "⌘⇧, 应绑定 tab.prev（方向假设：, 在 . 左侧）");
  assert.equal(next?.command, "tab.next", "⌘⇧. 应绑定 tab.next");
  for (const binding of [prev, next]) {
    assert.ok(binding !== undefined);
    assert.equal(binding.scope, "global", `${binding.key} 的作用域应为 global（切标签是窗口级动作）`);
    assert.ok(docTextOf(binding).length > 0, `${binding.key} 的绑定必须带来由说明（表即文档）`);
    // 三条来源的冲突核对结论与方向假设写进 doc（表即文档的口径）
    assert.ok(docTextOf(binding).includes("muda") || docTextOf(binding).includes("原生菜单"));
  }
  // 单段、无空白 ⇒ 可经 [keys] 重绑 / 解绑（与 M242 两条同形）。
  const rebound = applyKeyOverrides({ "Cmd-<": "tab.next" });
  assert.deepEqual(rebound.warnings, []);
  assert.equal(rebound.bindings.find((item) => normalizeKey(item.key) === "Cmd-<")?.command, "tab.next");
  const unbound = applyKeyOverrides({ "Cmd->": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(unbound.bindings.find((item) => normalizeKey(item.key) === "Cmd->"), undefined);
});

test("⌘} / ⌘{ 可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  for (const key of ["Cmd-}", "Cmd-{"]) {
    assert.ok(!/\s/.test(key), `${key} 含空白会让用户无法重绑（chord 本版不支持）`);
  }
  const rebound = applyKeyOverrides({ "Cmd-}": "tab.prev" });
  assert.deepEqual(rebound.warnings, []);
  assert.equal(rebound.bindings.find((item) => normalizeKey(item.key) === "Cmd-}")?.command, "tab.prev");
  const unbound = applyKeyOverrides({ "Cmd-{": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(unbound.bindings.find((item) => normalizeKey(item.key) === "Cmd-{"), undefined);
});

test("Keymap：同一序列绑两次是表写错了，构造即抛错", () => {
  const duplicate: KeyBinding[] = [
    { key: "Cmd-s", command: "document.save", scope: "global", docKey: "D259" },
    { key: "cmd-S", command: "document.save", scope: "global", docKey: "D259" },
  ];
  assert.throws(() => new Keymap(duplicate), /重复绑定/);
});

// ---------------------------------------------------------------------------
// 分发器
// ---------------------------------------------------------------------------

interface FakeKeyEvent {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
  defaultPrevented: boolean;
  target: unknown;
  preventDefault(): void;
}

function keyEvent(init: Partial<FakeKeyEvent> = {}): FakeKeyEvent {
  const event: FakeKeyEvent = {
    key: "",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    defaultPrevented: false,
    target: undefined,
    preventDefault() {
      event.defaultPrevented = true;
    },
    ...init,
  };
  return event;
}

/** window 的最小替身：只要 add/removeEventListener 与一个手动派发口。 */
function fakeWindow() {
  const listeners = new Set<(event: unknown) => void>();
  const target = {
    addEventListener: (_type: string, fn: (event: unknown) => void) => void listeners.add(fn),
    removeEventListener: (_type: string, fn: (event: unknown) => void) => void listeners.delete(fn),
  } as unknown as Window;
  return {
    target,
    fire(event: FakeKeyEvent) {
      for (const listener of listeners) listener(event);
    },
    listenerCount: () => listeners.size,
  };
}

/** 命令实现表替身：任何 command id 都记录一条调用（attach 的缺实现检查因此通过）。 */
function recordingRuntime() {
  const runs: string[] = [];
  const runtime = new Proxy(
    {},
    {
      get: (_target, prop) => () => void runs.push(String(prop)),
    },
  ) as unknown as CommandRuntime;
  return { runtime, runs };
}

/** 块级横滚容器替身：`closest` 命中（事件目标在容器内）与「容器自身持有焦点」共同决定 when
 *  条件真假——M180 起判据是两者的**与**（只按前者会把光标落在块内文本时的方向键吞掉）。
 *  写成显式字段而非 TS 参数属性：类型剥离不认参数属性（可擦除语法限制）。 */
class FakeElement {
  readonly inContainer: boolean;
  readonly containerFocused: boolean;
  constructor(inContainer: boolean, containerFocused = inContainer) {
    this.inContainer = inContainer;
    this.containerFocused = containerFocused;
  }
  closest(): FakeElement | null {
    return this.inContainer ? this : null;
  }
  get ownerDocument(): { activeElement: FakeElement | null } {
    return { activeElement: this.containerFocused ? this : null };
  }
}

test("Keymap：事件目标是编辑器之外的可编辑宿主时，只拦打字键（chord 照常分发）", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  const bindings: KeyBinding[] = [
    { key: "s", command: "document.save", scope: "global", docKey: "D259" },
    { key: "Cmd-Shift-o", command: "toc.toggle", scope: "global", docKey: "D259" },
  ];
  let inEditor = false;
  new Keymap(bindings).attach(host.target, runtime, { isEditorEvent: () => inEditor });

  // 打字键（无修饰键的可打印单字符）：原生 input / textarea / contenteditable 里都不分发、不消费
  for (const target of [{ tagName: "INPUT" }, { tagName: "textarea" }, { isContentEditable: true }]) {
    const event = keyEvent({ key: "s", target });
    host.fire(event);
    assert.equal(event.defaultPrevented, false, "可编辑宿主里不消费，按键要留给原生路径");
    assert.deepEqual(runs, [], "可编辑宿主里不触发任何绑定");
  }

  // ⇧ 属打字的一部分：`⇧s` 的 event.key 是 "S"，同样拦下（否则大写的单字符绑定会吞掉字符）
  const shifted = keyEvent({ key: "S", shiftKey: true, target: { tagName: "INPUT" } });
  host.fire(shifted);
  assert.equal(shifted.defaultPrevented, false);
  assert.deepEqual(runs, []);

  // chord 照常分发（r2 评审 P1-1 的教训）：两处浮层打开后焦点恒在筛选输入框，
  // 若 chord 也被拦，`⌘⇧O` / `⌘O` 再按收起浮层这条 living spec 的关闭路径就永远不可达。
  const toggleInInput = keyEvent({ key: "O", metaKey: true, shiftKey: true, target: { tagName: "INPUT" } });
  host.fire(toggleInInput);
  assert.equal(toggleInInput.defaultPrevented, true);
  assert.deepEqual(runs, ["toc.toggle"]);

  // ⌥ chord 同样放行（macOS 的组字层：⌥a → "å"，语义上不是「键入一个字符」）
  const altChord = keyEvent({ key: "å", altKey: true, target: { tagName: "INPUT" } });
  host.fire(altChord);
  assert.equal(altChord.defaultPrevented, false, "⌥ 组合不拦：它不是表里的单字符绑定形态");

  // 编辑器（contentDOM 内的 contenteditable）是绑定的主目标：打字键也照常分发
  inEditor = true;
  const inEditorEvent = keyEvent({ key: "s", target: { isContentEditable: true } });
  host.fire(inEditorEvent);
  assert.equal(inEditorEvent.defaultPrevented, true);
  assert.deepEqual(runs, ["toc.toggle", "document.save"]);

  // 非可编辑目标（浮层条目 / 按钮）：照常分发（守卫只管可编辑宿主）
  inEditor = false;
  const onButton = keyEvent({ key: "s", target: { tagName: "BUTTON" } });
  host.fire(onButton);
  assert.equal(onButton.defaultPrevented, true);
  assert.deepEqual(runs, ["toc.toggle", "document.save", "document.save"]);
});

test("Keymap：editor 作用域只在编辑器事件内消费，作用域外不 preventDefault", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  let inEditor = true;
  const keymap = new Keymap();
  keymap.attach(host.target, runtime, { isEditorEvent: () => inEditor });

  host.fire(keyEvent({ key: "ArrowDown" }));
  assert.deepEqual(runs, ["editor.cursor-down"]);

  inEditor = false;
  const outside = keyEvent({ key: "ArrowDown" });
  host.fire(outside);
  assert.equal(outside.defaultPrevented, false, "作用域外不消费，事件要留给原生路径");
  assert.deepEqual(runs, ["editor.cursor-down"]);

  // 全局绑定任意焦点都生效
  host.fire(keyEvent({ key: "s", metaKey: true }));
  assert.deepEqual(runs, ["editor.cursor-down", "document.save"]);
});

test("Keymap：when 条件不满足时不消费（widget 键不吞文本编辑里的同名键）", () => {
  globalThis.Element = FakeElement as unknown as typeof Element;
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  new Keymap().attach(host.target, runtime, { isEditorEvent: () => true });

  // 焦点在编辑器文本里：事件目标根本不在容器内（Home 是仍由 when 限定的 widget 键）
  const inText = keyEvent({ key: "Home", target: new FakeElement(false) });
  host.fire(inText);
  assert.equal(inText.defaultPrevented, false);
  assert.deepEqual(runs, []);

  // M180 收紧的那一格：光标落在块内文本（事件目标在容器内，但活动元素是编辑器内容区）
  const insideContainerText = keyEvent({ key: "Home", target: new FakeElement(true, false) });
  host.fire(insideContainerText);
  assert.equal(insideContainerText.defaultPrevented, false, "容器没持有焦点时不消费，Home 归 caret");
  assert.deepEqual(runs, []);

  // 容器自身持有焦点：命中
  const inWidget = keyEvent({ key: "Home", target: new FakeElement(true) });
  host.fire(inWidget);
  assert.equal(inWidget.defaultPrevented, true);
  assert.deepEqual(runs, ["editor.widget-scroll-home"]);

  assert.equal(BLOCK_SCROLL_CLASS, "cm-lp-block-scroll");
  assert.equal(TABLE_SCROLL_CLASS, "cm-lp-table-scroll", "表格容器保留原 class（既有选择器与断言按它定位）");
});

test("Keymap：←/→ 一律分发到水平移动命令（M795）——容器焦点分支不在绑定层", () => {
  globalThis.Element = FakeElement as unknown as typeof Element;
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  new Keymap().attach(host.target, runtime, { isEditorEvent: () => true });

  // 文本里：命中、消费、走硬化导航命令。
  const inText = keyEvent({ key: "ArrowRight", target: new FakeElement(false) });
  host.fire(inText);
  assert.equal(inText.defaultPrevented, true, "文本里的 → 必须由本层消费（不再留给原生路径）");
  assert.deepEqual(runs, ["editor.cursor-forward"]);

  // 容器持焦：绑定的**命令仍是** cursor-forward——「滚容器还是移光标」由命令实现按
  // isWidgetKeyTarget 分派（绑定层一条 token 只能有一条命令，这里断言的正是这条分派边界）。
  const inWidget = keyEvent({ key: "ArrowLeft", target: new FakeElement(true) });
  host.fire(inWidget);
  assert.equal(inWidget.defaultPrevented, true);
  assert.deepEqual(runs, ["editor.cursor-forward", "editor.cursor-backward"]);
});

test("Keymap：已消费事件让路、IME 组合期与 229 不接管、无关键不动 pending", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  new Keymap().attach(host.target, runtime, { isEditorEvent: () => true });

  host.fire(keyEvent({ key: "ArrowDown", defaultPrevented: true }));
  host.fire(keyEvent({ key: "ArrowDown", isComposing: true }));
  host.fire(keyEvent({ key: "ArrowDown", keyCode: 229 }));
  assert.deepEqual(runs, [], "三种情形都不该命中命令");

  const unknown = keyEvent({ key: "F5" });
  host.fire(unknown);
  assert.equal(unknown.defaultPrevented, false);
  assert.deepEqual(runs, []);
});

test("Keymap：多段 chord 要先吞下第一段，超时后 pending 清空", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const host = fakeWindow();
    const { runtime, runs } = recordingRuntime();
    const chorded: KeyBinding[] = [
      { key: "Ctrl-x Ctrl-s", command: "document.save", scope: "global", docKey: "D259" },
    ];
    new Keymap(chorded).attach(host.target, runtime, { isEditorEvent: () => true });

    const first = keyEvent({ key: "x", ctrlKey: true });
    host.fire(first);
    assert.equal(first.defaultPrevented, true, "chord 前缀要吞掉默认行为");
    assert.deepEqual(runs, []);

    host.fire(keyEvent({ key: "s", ctrlKey: true }));
    assert.deepEqual(runs, ["document.save"]);

    // 超时后 pending 清空：再按第二段不再命中
    host.fire(keyEvent({ key: "x", ctrlKey: true }));
    mock.timers.tick(1500);
    host.fire(keyEvent({ key: "s", ctrlKey: true }));
    assert.deepEqual(runs, ["document.save"], "超时后再按第二段不该命中");
  } finally {
    mock.timers.reset();
  }
});

test("Keymap.attach：表里有绑定而命令实现缺失时立即抛错；解绑后处理器可拆下", () => {
  const host = fakeWindow();
  assert.throws(() => new Keymap().attach(host.target, {} as CommandRuntime, { isEditorEvent: () => true }));

  const { runtime } = recordingRuntime();
  const detach = new Keymap().attach(host.target, runtime, { isEditorEvent: () => true });
  assert.equal(host.listenerCount(), 1);
  detach();
  assert.equal(host.listenerCount(), 0);
});

// ---------------------------------------------------------------------------
// [keys] 配置覆盖
// ---------------------------------------------------------------------------

test("applyKeyOverrides：只换「键 → 命令」的对应，作用域由命令归属决定", () => {
  const { bindings, warnings } = applyKeyOverrides({
    "Ctrl-S": "document.save",
    "Ctrl-Alt-Minus": "editor.undo",
  });
  assert.deepEqual(warnings, []);
  const saved = bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-S");
  assert.equal(saved?.command, "document.save");
  assert.equal(saved?.scope, "global", "全局命令重绑后仍是 global");
  const undo = bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-Alt-Minus");
  assert.equal(undo?.command, "editor.undo", "覆盖表里的键接管既有 token");
  assert.equal(undo?.scope, "editor", "editor 命令重绑后仍是 editor");
});

test("applyKeyOverrides：解绑删除绑定，未知命令 / 空键位 / 无默认绑定的解绑各出一条 warning", () => {
  const before = KEY_BINDINGS.length;
  const { bindings, warnings } = applyKeyOverrides({
    "Cmd-s": null,
    "Ctrl-Shift-F9": "no.such.command",
    " ": "document.save",
    "Cmd-F19": null,
  });
  assert.equal(warnings.length, 3, `warning 条数不对：${warnings.join(" | ")}`);
  assert.ok(warnings.some((line) => line.includes("没有默认绑定")));
  assert.ok(warnings.some((line) => line.includes("未知")));
  assert.ok(warnings.some((line) => line.includes("非法")));
  assert.equal(bindings.length, before - 1, "只有 ⌘S 的解绑生效");
  assert.equal(bindings.filter((binding) => normalizeKey(binding.key) === "Cmd-S").length, 0);
});

// ---------------------------------------------------------------------------
// M180：默认不绑键清单（KEYLESS_COMMAND_IDS）与折行命令
// ---------------------------------------------------------------------------

test("三项对账：每条命令有绑定或在默认不绑键清单里；清单无幻影 id、与绑定表无交集", () => {
  const bound = new Set<string>(KEY_BINDINGS.map((binding) => binding.command));
  const keyless = new Set(KEYLESS_COMMAND_IDS);
  for (const command of COMMAND_IDS) {
    assert.ok(
      bound.has(command) || keyless.has(command),
      `命令 ${command} 既没有任何绑定、也不在 KEYLESS_COMMAND_IDS 里（孤儿命令）`,
    );
  }
  for (const command of KEYLESS_COMMAND_IDS) {
    assert.ok(commandIds.includes(command), `默认不绑键清单里的 ${command} 不在 COMMAND_IDS（幻影 id）`);
    assert.ok(!bound.has(command), `${command} 既登记为默认不绑键、又带着默认绑定——清单在说谎`);
  }
});

test("折行命令：不在 editor 组（作用域派生成 global）、默认不绑键、[keys] 绑上即生效", () => {
  for (const command of ["view.toggle-line-wrap", "view.toggle-code-block-wrap"]) {
    assert.ok(commandIds.includes(command), `${command} 不在 COMMAND_IDS`);
    assert.ok(
      !editorCommandIds.includes(command),
      `${command} 若落在 editor 组，作用域会被派生成 editor（应为 global）`,
    );
    assert.equal(
      KEY_BINDINGS.find((binding) => binding.command === command),
      undefined,
      `${command} MUST NOT 出现在默认绑定表里（本版不为折行占任何物理键位）`,
    );
    assert.ok(KEYLESS_COMMAND_IDS.includes(command), `${command} 应登记在默认不绑键清单里`);
  }
  // ⌃J 是默认表里的空位：绑上即得一条 global 绑定——作用域由命令清单派生，不随配置漂移
  const { bindings, warnings } = applyKeyOverrides({ "Ctrl-j": "view.toggle-line-wrap" });
  assert.deepEqual(warnings, []);
  const bound = bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-J");
  assert.equal(bound?.command, "view.toggle-line-wrap");
  assert.equal(bound?.scope, "global", "绑定后作用域仍由命令清单派生");
});

// ---------------------------------------------------------------------------
// M195：字号步进命令（change typography-and-zoom）与它最大的静默失配风险——token 形态
// ---------------------------------------------------------------------------

test("字号步进命令：四条默认绑定齐全、作用域派生成 global、不在默认不绑键清单里", () => {
  const expected: Array<[string, string]> = [
    ["Cmd-=", "view.text-scale-up"],
    ["Cmd-+", "view.text-scale-up"],
    ["Cmd--", "view.text-scale-down"],
    ["Cmd-0", "view.text-scale-reset"],
  ];
  for (const [key, command] of expected) {
    assert.ok(commandIds.includes(command), `${command} 不在 COMMAND_IDS`);
    assert.ok(
      !editorCommandIds.includes(command),
      `${command} 落在 editor 组会让作用域派生成 editor；字号步进必须是 global（焦点在左栏也要命中）`,
    );
    const token = normalizeKey(key);
    const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
    assert.equal(binding?.command, command, `${key} 应绑定 ${command}（实际：${binding?.command}）`);
    assert.equal(binding?.scope, "global", `${key} 的作用域应为 global`);
    assert.ok(docTextOf(binding).length > 0, `${key} 的绑定必须带来由说明（表即文档）`);
  }
  for (const command of ["view.text-scale-up", "view.text-scale-down", "view.text-scale-reset"]) {
    assert.ok(
      !KEYLESS_COMMAND_IDS.includes(command),
      `${command} 默认有绑定，MUST NOT 登记为默认不绑键`,
    );
  }
});

test("减号键的 token 形态：表内必须写 Cmd--，写 Cmd-Minus 永远不命中", () => {
  // 反向断言（REVIEW.md 「断言等价于子串」条）：这条判据的区分度在于——真事件的 token 与 `Cmd-Minus`
  // **必须不相等**。若有人把 `keyToken` 改成按物理键判定（或把表内写成 Cmd-Minus），
  // 下面这条 equality 会立刻红，而不是让 ⌘− 静默失效到真机上才被发现。
  const event = { key: "-", code: "Minus", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  assert.equal(keyToken(event), "Cmd--", "⌘− 的事件 token 是 `Cmd--`");
  assert.equal(normalizeKey("Cmd--"), "Cmd--", "表内写法经归一仍是 `Cmd--`（连字符不被拆坏）");
  assert.notEqual(keyToken(event), "Cmd-Minus", "写 `Cmd-Minus` 的绑定永远不命中（静默失配）");
  assert.notEqual(normalizeKey("Cmd--"), normalizeKey("Cmd-Minus"));
  // 含 Alt 的组合才按物理键判定（既有口径）：⌥⌘- 走 `Cmd-Alt-Minus`
  assert.equal(keyToken({ ...event, altKey: true }), "Cmd-Alt-Minus");
});

test("放大键的两种字符形态：⌘= 与 ⌘⇧= 的两种事件形态都进同一命令", () => {
  const equals = { key: "=", code: "Equal", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  const plus = { ...equals, key: "+", shiftKey: true };
  assert.equal(keyToken(equals), "Cmd-=");
  assert.equal(
    keyToken(plus),
    "Cmd-+",
    "Shift 后字符形态给的是 key=\"+\"（Shift 隐含在字符里），归一到 `Cmd-+`",
  );
  for (const token of [keyToken(equals), keyToken(plus)]) {
    const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
    assert.equal(binding?.command, "view.text-scale-up", `${token} 应指向放大命令`);
  }
  assert.equal(keyToken({ key: "0", code: "Digit0", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }), "Cmd-0");
  // 来自 Chromium / Playwright 与显式 unicode 串的未 Shift 字符形态（key="=" + shiftKey）与上一种
  // 同键：US 布局上 ⇧= 打出的就是 `+`，归一后 MUST 也命中同一条 `Cmd-+`（change
  // fix-tab-cycle-shift-symbols-nov27 之前这里断言「不命中」——那条边界是通道形态差异，不是
  // 产品应有行为）。物理键盘给哪一种形态未验。
  assert.equal(keyToken({ ...equals, shiftKey: true }), "Cmd-+");
  assert.equal(
    KEY_BINDINGS.find((item) => normalizeKey(item.key) === keyToken({ ...equals, shiftKey: true }))?.command,
    "view.text-scale-up",
    "未 Shift 字符 + shiftKey 的形态与 Shift 后字符形态同键，必须进入同一命令",
  );
});

test("字号步进命令可由 [keys] 重绑 / 解绑（默认键位都是单段无空白）", () => {
  for (const key of ["Cmd-=", "Cmd-+", "Cmd--", "Cmd-0"]) {
    assert.ok(!/\s/.test(key), `${key} 含空白会让用户无法重绑（chord 本版不支持）`);
  }
  const rebound = applyKeyOverrides({ "Cmd-=": "view.text-scale-down" });
  assert.deepEqual(rebound.warnings, []);
  assert.equal(
    rebound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-=")?.command,
    "view.text-scale-down",
  );
  const unbound = applyKeyOverrides({ "Cmd-0": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(
    unbound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-0"),
    undefined,
  );
});

// ---------------------------------------------------------------------------
// M237：主题循环切换命令（change live-theme-switch）——默认键位 ⌘⇧T 的 token 形态与
// [keys] 覆盖通路
// ---------------------------------------------------------------------------

test("主题切换命令：⌘⇧T 的 token 形态、作用域 global、不在默认不绑键清单里", () => {
  assert.ok(commandIds.includes("view.theme-cycle"), "view.theme-cycle 不在 COMMAND_IDS");
  assert.ok(
    !editorCommandIds.includes("view.theme-cycle"),
    "落在 editor 组会让作用域派生成 editor；主题切换必须是 global（焦点在左栏 / 浮层里也要命中）",
  );
  // 事件侧与表内必须同 token：真实 ⌘⇧T 事件的 key 是 "T"（Shift 已体现在字符里），
  // 表内写 `Cmd-Shift-T` 经 normalizeKey 后仍是 `Cmd-Shift-T`——这条 equality 是防止
  // 「表内写 Cmd-Shift-t / Cmd-T 之类永不命中的形态」那类静默失配的判据。
  const event = { key: "T", code: "KeyT", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  const token = normalizeKey("Cmd-Shift-T");
  assert.equal(keyToken(event), token, "⌘⇧T 的事件 token 与表内写法必须相等");
  assert.equal(token, "Cmd-Shift-T");
  const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
  assert.equal(binding?.command, "view.theme-cycle");
  assert.equal(binding?.scope, "global");
  assert.ok(docTextOf(binding).length > 0, "绑定必须带来由说明（表即文档）");
  // 键位面板的「全局」组 = NON_TAB_GLOBAL_COMMAND_IDS（src/bindings-panel.ts 的分组表），
  // 因此本命令在清单里 ⇒ 面板的全局组里就有这一行（task 2.2 的「如实列出」）。
  assert.ok(
    (NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("view.theme-cycle"),
    "不在 NON_TAB_GLOBAL_COMMAND_IDS（面板全局组的成员来源）里",
  );
  // 文档里要能看到三条冲突来源的核实结论（表即文档的口径，写进 doc 而不是别处）
  assert.ok(docTextOf(binding).includes("表内"));
  assert.ok(docTextOf(binding).includes("muda") || docTextOf(binding).includes("原生菜单"));
  assert.ok(docTextOf(binding).includes("macOS"));
  assert.ok(
    !KEYLESS_COMMAND_IDS.includes("view.theme-cycle"),
    "该命令默认有绑定，MUST NOT 登记为默认不绑键（它在默认键位上是可用入口）",
  );
});

test("主题切换命令可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  assert.ok(!/\s/.test("Cmd-Shift-T"), "默认键位含空白会让用户无法重绑（chord 本版不支持）");
  // 重绑：⌃; → view.theme-cycle（作用域仍由命令清单派生为 global，不随配置漂移）
  const rebound = applyKeyOverrides({ "Ctrl-;": "view.theme-cycle" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-;");
  assert.equal(moved?.command, "view.theme-cycle");
  assert.equal(moved?.scope, "global");
  // 解绑：⌘⇧T 不再指向任何命令，原键与命令的其他绑定一并消失
  const unbound = applyKeyOverrides({ "Cmd-Shift-T": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(
    unbound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-Shift-T"),
    undefined,
  );
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "view.theme-cycle"),
    undefined,
    "解绑后该命令在生效表里没有绑定（键位面板据此显示未绑定）",
  );
});

// ---------------------------------------------------------------------------
// change add-harness-new-session-key-jan01（Alex 2027-01-01）：⌘⇧N 改归 harness.new-session；
// 行号开关（change global-line-numbers-toggle-nov23 的命令）保留、改为默认不绑键、仍可经 [keys] 绑定。
// ---------------------------------------------------------------------------

test("新建会话命令：⌘⇧N 的 token 形态、作用域 global、不在默认不绑键清单里", () => {
  assert.ok(commandIds.includes("harness.new-session"), "harness.new-session 不在 COMMAND_IDS");
  assert.ok(!editorCommandIds.includes("harness.new-session"), "新建会话必须是 global（composer 持焦时也要能按）");
  // 事件侧与表内必须同 token：真实 ⌘⇧N 事件的 key 是 "N"（Shift 已按下），表内写 `Cmd-Shift-N`
  // ——这条 equality 是防「表内写 Cmd-Shift-n / Cmd-KeyN 之类永不命中」的那类静默失配。
  const event = { key: "N", code: "KeyN", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
  const token = normalizeKey("Cmd-Shift-N");
  assert.equal(keyToken(event), token, "⌘⇧N 的事件 token 与表内写法必须相等");
  assert.equal(token, "Cmd-Shift-N");
  const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
  assert.equal(binding?.command, "harness.new-session");
  assert.equal(binding?.scope, "global");
  assert.ok(
    (NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("harness.new-session"),
    "不在 NON_TAB_GLOBAL_COMMAND_IDS（面板全局组的成员来源）里",
  );
  assert.ok(!KEYLESS_COMMAND_IDS.includes("harness.new-session"), "该命令默认有绑定，MUST NOT 登记为默认不绑键");
  assert.equal(scopeOfCommand("harness.new-session"), "global");
  // ⌘⇧N 只指向一条命令（同一 token 两条绑定会被 Keymap 拒绝；这里再钉一次防「两条并存」）。
  assert.equal(KEY_BINDINGS.filter((item) => normalizeKey(item.key) === token).length, 1);
});

test("新建会话命令：来由说明同时含表内 / muda（原生菜单）/ macOS 三段，短标签分键", () => {
  const binding = KEY_BINDINGS.find((item) => item.command === "harness.new-session");
  const doc = docTextOf(binding);
  assert.ok(doc.length > 0, "绑定必须带来由说明（表即文档）");
  assert.ok(doc.includes("表内"), "缺少「表内」一段");
  assert.ok(doc.includes("muda") || doc.includes("原生菜单"), "缺少「muda / 原生菜单」一段");
  assert.ok(doc.includes("macOS"), "缺少「macOS」一段");
  const meta = COMMAND_META["harness.new-session"];
  assert.equal(meta.labelKey, "D1601");
  assert.equal(binding?.docKey, "D1600");
  assert.notEqual(binding?.docKey, meta.labelKey, "短标签与绑定来由共用一键会互相拉扯");
});

test("行号开关命令：仍是 global 命令，默认不绑键（登记在 KEYLESS_COMMAND_IDS），没有任何默认绑定", () => {
  assert.ok(commandIds.includes("view.toggle-line-numbers"), "命令本身保留（modeline 钮与 [keys] 都要它）");
  assert.ok(!editorCommandIds.includes("view.toggle-line-numbers"));
  assert.equal(scopeOfCommand("view.toggle-line-numbers"), "global");
  assert.ok(
    (NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("view.toggle-line-numbers"),
    "不在 NON_TAB_GLOBAL_COMMAND_IDS（面板全局组的成员来源）里",
  );
  assert.ok(KEYLESS_COMMAND_IDS.includes("view.toggle-line-numbers"), "默认不绑键必须显式登记");
  assert.equal(
    KEY_BINDINGS.find((item) => item.command === "view.toggle-line-numbers"),
    undefined,
    "登记为默认不绑键的命令 MUST NOT 带着默认绑定",
  );
  const meta = COMMAND_META["view.toggle-line-numbers"];
  assert.equal(meta.labelKey, "D972");
  assert.deepEqual(meta.aliases, ["line numbers", "line numbers toggle", "gutter"]);
});

test("行号开关命令可由 [keys] 绑定（含绑回 ⌘⇧N），新建会话可由 [keys] 解绑", () => {
  // 绑定：⌃; → view.toggle-line-numbers（作用域仍由命令清单派生为 global，不随配置漂移）
  const rebound = applyKeyOverrides({ "Ctrl-;": "view.toggle-line-numbers" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-;");
  assert.equal(moved?.command, "view.toggle-line-numbers");
  assert.equal(moved?.scope, "global");
  // 用户要回旧键：[keys] 把 ⌘⇧N 改指行号开关 ⇒ 该键只指向行号开关，新建会话随之无默认键。
  const back = applyKeyOverrides({ "Cmd-Shift-N": "view.toggle-line-numbers" });
  assert.deepEqual(back.warnings, []);
  const onN = back.bindings.filter((binding) => normalizeKey(binding.key) === "Cmd-Shift-N");
  assert.deepEqual(onN.map((binding) => binding.command), ["view.toggle-line-numbers"]);
  assert.equal(back.bindings.find((binding) => binding.command === "harness.new-session"), undefined);
  // 解绑：⌘⇧N 不再指向任何命令
  const unbound = applyKeyOverrides({ "Cmd-Shift-N": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(unbound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-Shift-N"), undefined);
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "harness.new-session"),
    undefined,
    "解绑后该命令在生效表里没有绑定（键位面板据此显示未绑定）",
  );
});

// ---------------------------------------------------------------------------
// M655：按路径快速打开命令（change quick-open-file-oct23）——默认键位 ⌘P 的 token 形态、
// 作用域 global、可经 [keys] 重绑 / 解绑（tasks 3.3 的专项对账）
// ---------------------------------------------------------------------------

test("快速打开命令：⌘P 的 token 形态、作用域 global、不在默认不绑键清单里", () => {
  assert.ok(commandIds.includes("app.quick-open"), "app.quick-open 不在 COMMAND_IDS");
  assert.ok(
    !editorCommandIds.includes("app.quick-open"),
    "落在 editor 组会让作用域派生成 editor；快速打开必须是 global（输入面打开时焦点在浮层里）",
  );
  // 事件侧与表内必须同 token：真实 ⌘P 事件的 key 是 "p"，`normalizeKey` 把单字符键名大写，
  // 表内写 `Cmd-p` 因此与事件 token 相等——这条 equality 是防「表内写 Cmd-P / Cmd-KeyP 之类
  // 永不命中的形态」那类静默失配的判据（与 ⌘⇧T / ⌘B 的同款）。
  const event = { key: "p", code: "KeyP", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  const token = normalizeKey("Cmd-p");
  assert.equal(keyToken(event), token, "⌘P 的事件 token 与表内写法必须相等");
  assert.equal(token, "Cmd-P");
  const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
  assert.equal(binding?.command, "app.quick-open");
  assert.equal(binding?.scope, "global");
  assert.ok(docTextOf(binding).length > 0, "绑定必须带来由说明（表即文档）");
  // 键位面板的「全局」组 = NON_TAB_GLOBAL_COMMAND_IDS；有默认绑定 ⇒ 不在默认不绑键清单里。
  assert.ok(
    (NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("app.quick-open"),
    "不在 NON_TAB_GLOBAL_COMMAND_IDS（面板全局组的成员来源）里",
  );
  assert.ok(
    !KEYLESS_COMMAND_IDS.includes("app.quick-open"),
    "该命令默认有绑定，MUST NOT 登记为默认不绑键",
  );
});

test("快速打开命令可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  assert.ok(!/\s/.test("Cmd-p"), "默认键位含空白会让用户无法重绑（chord 本版不支持）");
  // 重绑 = 解掉旧键 + 绑新键：重绑后新组合生效、⌘P 不再唤起（spec「可重绑与解绑」scenario）。
  const rebound = applyKeyOverrides({ "Cmd-p": null, "Ctrl-Alt-q": "app.quick-open" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-Alt-Q");
  assert.equal(moved?.command, "app.quick-open");
  assert.equal(moved?.scope, "global", "作用域由命令清单派生，不随配置漂移");
  assert.equal(
    rebound.bindings.filter((binding) => normalizeKey(binding.key) === "Cmd-P").length,
    0,
    "重绑后 ⌘P 不再指向任何命令",
  );
  // 解绑：⌘P 不再指向任何命令，该命令在生效表里没有绑定（键位面板据此显示未绑定 + 成因说明）。
  const unbound = applyKeyOverrides({ "Cmd-p": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(
    unbound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-P"),
    undefined,
  );
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "app.quick-open"),
    undefined,
    "解绑后该命令在生效表里没有绑定",
  );
});

// ---------------------------------------------------------------------------
// 左栏开关（M631，change add-sidebar-resize-hide-and-root-create）——默认键位 ⌘B 的 token
// 形态、作用域 global、可重绑 / 解绑
// ---------------------------------------------------------------------------

test("侧栏开关命令：⌘B 的 token 形态、作用域 global、不在默认不绑键清单里", () => {
  assert.ok(commandIds.includes("view.toggle-sidebar"), "view.toggle-sidebar 不在 COMMAND_IDS");
  assert.ok(
    !editorCommandIds.includes("view.toggle-sidebar"),
    "落在 editor 组会让作用域派生成 editor；侧栏开关必须是 global（焦点在编辑器 / 文件树 / composer 都要命中）",
  );
  assert.equal(scopeOfCommand("view.toggle-sidebar"), "global");
  // 事件侧与表内必须同 token：真实 ⌘B 的 key 是 "b"（无 Shift），不含 Alt ⇒ 按字符判定。
  const event = { key: "b", code: "KeyB", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  const token = normalizeKey("Cmd-b");
  assert.equal(keyToken(event), token, "⌘B 的事件 token 与表内写法必须相等");
  assert.equal(token, "Cmd-B", "归一后单字符键名大写（表内写 Cmd-b、事件 key 是 b，两边归一到 Cmd-B）");
  const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
  assert.equal(binding?.command, "view.toggle-sidebar");
  assert.equal(binding?.scope, "global");
  assert.ok(docTextOf(binding).length > 0, "绑定必须带来由说明（表即文档）");
  // 面板的「全局」组成员来自 NON_TAB_GLOBAL_COMMAND_IDS；本命令必须在里面（键位面板可查）。
  assert.ok(
    (NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("view.toggle-sidebar"),
    "不在 NON_TAB_GLOBAL_COMMAND_IDS（面板全局组的成员来源）里",
  );
  // 三条冲突来源的核实结论要能在来由里读到（表即文档的口径）。
  assert.ok(docTextOf(binding).includes("表内"));
  assert.ok(docTextOf(binding).includes("muda") || docTextOf(binding).includes("原生菜单"));
  assert.ok(docTextOf(binding).includes("macOS"));
  assert.ok(
    !KEYLESS_COMMAND_IDS.includes("view.toggle-sidebar"),
    "该命令默认有绑定，MUST NOT 登记为默认不绑键",
  );
  // 反向输入（REVIEW.md「断言等价于子串」条）：Ctrl-b 是编辑器作用域的 cursor-backward，
  // 与 ⌘B 不是同一物理组合——两条绑定归一后 MUST NOT 相等。
  assert.notEqual(normalizeKey("Ctrl-b"), token, "⌘B 与 ⌃B 必须是两条互不干扰的绑定");
});

test("侧栏开关命令可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  assert.ok(!/\s/.test("Cmd-b"), "默认键位含空白会让用户无法重绑（chord 本版不支持）");
  const rebound = applyKeyOverrides({ "Ctrl-;": "view.toggle-sidebar" });
  assert.deepEqual(rebound.warnings, []);
  // 重绑只换「键 → 命令」的对应，命令仍有绑定；⌘B 不再指向它。
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-;");
  assert.equal(moved?.command, "view.toggle-sidebar");
  assert.equal(moved?.scope, "global");
  assert.equal(
    rebound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-b"),
    undefined,
    "重绑后 ⌘B 不再触发切换",
  );
  // 解绑：⌘B 无操作，且该命令在生效表里没有绑定（键位面板据此显示未绑定）。
  const unbound = applyKeyOverrides({ "Cmd-b": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "view.toggle-sidebar"),
    undefined,
  );
});

// ---------------------------------------------------------------------------
// 跳转到行（M281，change goto-line-command）
// ---------------------------------------------------------------------------

test("跳转到行命令：⌥G 的 token 形态（含 Alt 按物理键）、作用域 editor、有绑定不在默认不绑键清单", () => {
  assert.ok(commandIds.includes("editor.goto-line"), "editor.goto-line 不在 COMMAND_IDS");
  assert.ok(
    editorCommandIds.includes("editor.goto-line"),
    "落在内核组 = 作用域派生成 editor：命令改的是编辑器光标与滚动，焦点在浮层 / 左栏里时不该命中（与 ⌃N 一族同边界）",
  );
  // 事件侧与表内必须同 token：真机 ⌥G 的 `key` 是 Alt 层替换出来的 "©"（macOS US 布局），
  // 只有 `code`（KeyG）能判别用户按的键——表内因此 MUST 写 `Alt-KeyG`。
  const event = { key: "©", code: "KeyG", metaKey: false, ctrlKey: false, altKey: true, shiftKey: false };
  const token = normalizeKey("Alt-KeyG");
  assert.equal(keyToken(event), token, "⌥G 的事件 token 与表内写法必须相等（写 Alt-g 会永久不命中）");
  assert.equal(token, "Alt-KeyG");
  const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
  assert.equal(binding?.command, "editor.goto-line");
  assert.equal(binding?.scope, "editor");
  assert.ok(docTextOf(binding).length > 0, "绑定必须带来由说明（表即文档）");
  // 三条独立来源的核实结论要写进 doc（表即文档的口径，不写在别处）
  assert.ok(docTextOf(binding).includes("表内"));
  assert.ok(docTextOf(binding).includes("原生菜单"));
  assert.ok(docTextOf(binding).includes("macOS"));
  assert.ok(
    !KEYLESS_COMMAND_IDS.includes("editor.goto-line"),
    "该命令默认有绑定，MUST NOT 登记为默认不绑键",
  );
  // 与同族的 ⌥ 系键位是不同的 token（防止「表内已存在该键」的误判）
  for (const neighbor of ["Alt-KeyV", "Alt-KeyD", "Alt-KeyB", "Alt-KeyF"]) {
    assert.notEqual(normalizeKey(neighbor), token);
  }
});

test("跳转到行命令可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  assert.ok(!/\s/.test("Alt-KeyG"), "默认键位含空白会让用户无法重绑（chord 本版不支持）");
  // 重绑：⌃J → editor.goto-line（作用域仍由命令清单派生成 editor，不随配置漂移）
  const rebound = applyKeyOverrides({ "Ctrl-j": "editor.goto-line" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-J");
  assert.equal(moved?.command, "editor.goto-line");
  assert.equal(moved?.scope, "editor");
  // 未覆盖的默认绑定逐条保留（重绑只多一条新 token，不改动其余任何一条）
  assert.equal(rebound.bindings.length, KEY_BINDINGS.length + 1);
  for (const binding of KEY_BINDINGS) {
    const kept = rebound.bindings.find((item) => normalizeKey(item.key) === normalizeKey(binding.key));
    assert.equal(kept?.command, binding.command, `${binding.key} 的默认绑定被改动`);
  }
  // 解绑：⌥G 不再指向任何命令，该命令在生效表里随之没有绑定（键位面板据此显示未绑定）
  const unbound = applyKeyOverrides({ "Alt-KeyG": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(
    unbound.bindings.find((binding) => normalizeKey(binding.key) === "Alt-KeyG"),
    undefined,
  );
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "editor.goto-line"),
    undefined,
  );
});

// ---------------------------------------------------------------------------
// 命令级命中条件（M240，KeymapContext.commandGate）
// ---------------------------------------------------------------------------

test("Keymap：命令级门为假时不消费事件、不执行命令；为真时照常", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  const bindings: KeyBinding[] = [
    // 形态与 [keys] 覆盖产出的绑定一致：没有 when 字段（条件只能来自命令级门）。
    { key: "Cmd-j", command: "table.toggle-fullscreen", scope: "global", docKey: "D259" },
    { key: "Cmd-s", command: "document.save", scope: "global", docKey: "D259" },
  ];
  let hit = false;
  new Keymap(bindings).attach(host.target, runtime, {
    isEditorEvent: () => true,
    commandGate: (command) => command !== "table.toggle-fullscreen" || hit,
  });

  // 命中条件不满足：不 preventDefault、不执行命令——事件原样留给原生路径
  //（spec 的「命中条件不满足时不消费事件」scenario；条件本体在装配层，需要编辑器状态）。
  const miss = keyEvent({ key: "j", metaKey: true });
  host.fire(miss);
  assert.equal(miss.defaultPrevented, false);
  assert.deepEqual(runs, []);

  // 门只管自己那条命令：别的命令不受影响
  host.fire(keyEvent({ key: "s", metaKey: true }));
  assert.deepEqual(runs, ["document.save"]);

  // 命中：照常消费 + 执行
  hit = true;
  const ok = keyEvent({ key: "j", metaKey: true });
  host.fire(ok);
  assert.equal(ok.defaultPrevented, true);
  assert.deepEqual(runs, ["document.save", "table.toggle-fullscreen"]);
});

test("Keymap：不传 commandGate 时行为与既有逐条一致（缺省恒真）", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  const bindings: KeyBinding[] = [{ key: "Cmd-j", command: "table.toggle-fullscreen", scope: "global", docKey: "D259" }];
  new Keymap(bindings).attach(host.target, runtime, { isEditorEvent: () => true });

  const event = keyEvent({ key: "j", metaKey: true });
  host.fire(event);
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(runs, ["table.toggle-fullscreen"]);
});

test("表格全屏命令：在全局命令清单里、默认不绑键、可经 [keys] 绑上并生效", () => {
  assert.ok((COMMAND_IDS as readonly string[]).includes("table.toggle-fullscreen"));
  assert.ok((NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("table.toggle-fullscreen"));
  assert.ok(!(EDITOR_COMMAND_IDS as readonly string[]).includes("table.toggle-fullscreen"), "作用域必须派生为 global");
  assert.ok(KEYLESS_COMMAND_IDS.includes("table.toggle-fullscreen"), "D3 裁决：默认不占物理组合");
  assert.equal(
    KEY_BINDINGS.find((binding) => binding.command === "table.toggle-fullscreen"),
    undefined,
    "默认表里 MUST NOT 有它的绑定（登记进默认不绑键清单即不得再带默认绑定）",
  );
  // 键位面板的「全局」组 = NON_TAB_GLOBAL_COMMAND_IDS ⇒ 未绑定时该行显示「未绑定」。
  const rebound = applyKeyOverrides({ "Cmd-j": "table.toggle-fullscreen" });
  assert.deepEqual(rebound.warnings, []);
  const bound = rebound.bindings.find((binding) => binding.command === "table.toggle-fullscreen");
  assert.equal(normalizeKey(bound?.key ?? ""), "Cmd-J");
  assert.equal(bound?.scope, "global");
});

test("表格全屏折行命令：全局作用域、默认不绑键、可经 [keys] 绑上；命令级门不满足时不消费事件", () => {
  const id = "table.toggle-fullscreen-wrap";
  assert.ok((COMMAND_IDS as readonly string[]).includes(id));
  assert.ok((NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes(id));
  assert.ok(!(EDITOR_COMMAND_IDS as readonly string[]).includes(id), "作用域必须派生为 global：遮罩持焦时焦点不在 contentDOM 内");
  assert.ok(KEYLESS_COMMAND_IDS.includes(id), "默认不占物理组合");
  assert.equal(KEY_BINDINGS.find((binding) => binding.command === id), undefined);
  const rebound = applyKeyOverrides({ "Cmd-j": id });
  assert.deepEqual(rebound.warnings, []);
  const bound = rebound.bindings.find((binding) => binding.command === id);
  assert.equal(normalizeKey(bound?.key ?? ""), "Cmd-J");
  assert.equal(bound?.scope, "global");

  // 命令级门：折行钮存在（hit）才命中并消费事件；不存在时事件原样放行（不 preventDefault、命令不跑）。
  for (const hit of [true, false]) {
    const host = fakeWindow();
    const { runtime, runs } = recordingRuntime();
    new Keymap(rebound.bindings).attach(host.target, runtime, {
      isEditorEvent: () => false,
      commandGate: (command) => command !== id || hit,
    });
    const event = keyEvent({ key: "j", metaKey: true });
    host.fire(event);
    assert.equal(event.defaultPrevented, hit, hit ? "钮存在时消费" : "钮不存在时不得消费");
    assert.deepEqual(runs, hit ? [id] : []);
  }
});

// ---------------------------------------------------------------------------
// M277：代码块全屏与块级复制两条命令的登记（change code-block-fullscreen /
// block-copy-affordance）
// ---------------------------------------------------------------------------

test("代码块全屏命令：全局作用域、默认不绑键、可经 [keys] 绑上并生效", () => {
  assert.ok((COMMAND_IDS as readonly string[]).includes("code-block.toggle-fullscreen"));
  assert.ok((NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("code-block.toggle-fullscreen"));
  assert.ok(
    !(EDITOR_COMMAND_IDS as readonly string[]).includes("code-block.toggle-fullscreen"),
    "作用域必须派生为 global——遮罩持焦时「再执行一次关闭」必须可达（同 table.toggle-fullscreen）",
  );
  assert.ok(KEYLESS_COMMAND_IDS.includes("code-block.toggle-fullscreen"), "鼠标入口已有一条，键盘入口默认不占物理组合");
  assert.equal(
    KEY_BINDINGS.find((binding) => binding.command === "code-block.toggle-fullscreen"),
    undefined,
    "登记进默认不绑键清单即不得再带默认绑定",
  );
  const rebound = applyKeyOverrides({ "Cmd-j": "code-block.toggle-fullscreen" });
  assert.deepEqual(rebound.warnings, []);
  const bound = rebound.bindings.find((binding) => binding.command === "code-block.toggle-fullscreen");
  assert.equal(normalizeKey(bound?.key ?? ""), "Cmd-J");
  assert.equal(bound?.scope, "global");
});

test("块级复制命令：editor 作用域、默认不绑键，且命中条件不满足时不消费事件", () => {
  assert.ok((COMMAND_IDS as readonly string[]).includes("block.copy"));
  assert.ok((EDITOR_COMMAND_IDS as readonly string[]).includes("block.copy"), "作用域必须派生为 editor");
  assert.ok(
    !(NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes("block.copy"),
    "复制没有「焦点在遮罩里」的第二种状态，MUST NOT 放权到 global",
  );
  assert.ok(KEYLESS_COMMAND_IDS.includes("block.copy"), "双击入口由 hover 复制钮承担，键盘入口默认不占物理组合");
  assert.equal(
    KEY_BINDINGS.find((binding) => binding.command === "block.copy"),
    undefined,
    "登记进默认不绑键清单即不得再带默认绑定",
  );

  // 命中条件（caret 在渲染为 grid 的表内 / 代码块内）落在装配层的命令级门：为假时事件不被消费。
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  const bindings: KeyBinding[] = [{ key: "Cmd-j", command: "block.copy", scope: "editor", docKey: "D259" }];
  let hit = false;
  new Keymap(bindings).attach(host.target, runtime, {
    isEditorEvent: () => true,
    commandGate: (command) => command !== "block.copy" || hit,
  });

  const miss = keyEvent({ key: "j", metaKey: true });
  host.fire(miss);
  assert.equal(miss.defaultPrevented, false, "命中条件不满足时不消费事件（原样留给原生路径）");
  assert.deepEqual(runs, []);

  hit = true;
  const ok = keyEvent({ key: "j", metaKey: true });
  host.fire(ok);
  assert.equal(ok.defaultPrevented, true);
  assert.deepEqual(runs, ["block.copy"]);
});

// ---------------------------------------------------------------------------
// M319：pane.split / pane.other / pane.close 三条命令的默认键位
//（change pane-system-split-view 分组 6.1；**Alex 节点 1 落槌 split=⌥S / other=⌥O / close=⌥W**，
//  tasks.md 起草倾向的 ⌥S/⌥W/⌥O 顺序与落槌不同，以落槌为准；命令本体 M316 已进表）
// ---------------------------------------------------------------------------

const PANE_COMMAND_IDS = ["pane.split", "pane.other", "pane.close"] as const;
/** 落槌键位：表内 token（物理键名形态——含 Alt 的组合按 `KeyboardEvent.code` 判定）。 */
const PANE_BINDINGS: ReadonlyArray<[string, string]> = [
  ["Alt-KeyS", "pane.split"],
  ["Alt-KeyO", "pane.other"],
  ["Alt-KeyW", "pane.close"],
];

test("pane.* 命令：默认绑 ⌥S/⌥O/⌥W、作用域 global、不再登记为默认不绑键", () => {
  for (const command of PANE_COMMAND_IDS) {
    assert.ok((COMMAND_IDS as readonly string[]).includes(command), `${command} 不在 COMMAND_IDS`);
    assert.ok((NON_TAB_GLOBAL_COMMAND_IDS as readonly string[]).includes(command));
    assert.ok(!(EDITOR_COMMAND_IDS as readonly string[]).includes(command), `${command} 作用域必须派生为 global`);
    assert.ok(
      !KEYLESS_COMMAND_IDS.includes(command),
      `${command} M319 起有默认绑定，MUST NOT 登记为默认不绑键（清单与绑定表无交集）`,
    );
  }
  for (const [key, command] of PANE_BINDINGS) {
    const token = normalizeKey(key);
    const binding = KEY_BINDINGS.find((item) => normalizeKey(item.key) === token);
    assert.equal(binding?.command, command, `${key} 应绑定 ${command}（实际：${binding?.command}）`);
    assert.equal(binding?.scope, "global", `${key} 的作用域应为 global（pane 是窗口级对象）`);
    assert.ok(docTextOf(binding).length > 0, `${key} 的绑定必须带来由说明（表即文档）`);
    // 三条独立来源的零冲突核对结论写进 doc（表即文档的口径，不写在别处）
    assert.ok(docTextOf(binding).includes("表内"), `${key} 的 doc 应写明表内核对`);
    assert.ok(docTextOf(binding).includes("原生菜单"), `${key} 的 doc 应写明原生菜单 accelerator 核对`);
    assert.ok(docTextOf(binding).includes("macOS"), `${key} 的 doc 应写明 macOS 系统级核对`);
    // 默认键位单段无空白 ⇒ 可经 [keys] 重绑 / 解绑（chord 本版不支持）
    assert.ok(!/\s/.test(key), `${key} 含空白会让用户无法重绑`);
  }
});

test("⌥S / ⌥O / ⌥W 的 token 形态：含 Alt 按物理键 code 判定，写 Alt-s 字符形态永不命中", () => {
  // 真机 ⌥S / ⌥O / ⌥W：macOS 的 Alt 层把字符换成 ß / ø / ∑（e.key 认不出用户按的键），
  // 只有 code（KeyS / KeyO / KeyW）能判别——表内因此 MUST 写 `Alt-KeyS` 一族。
  const realEvents = [
    { key: "ß", code: "KeyS", token: "Alt-KeyS", wrong: "Alt-S" },
    { key: "ø", code: "KeyO", token: "Alt-KeyO", wrong: "Alt-O" },
    { key: "∑", code: "KeyW", token: "Alt-KeyW", wrong: "Alt-W" },
  ];
  for (const { key, code, token, wrong } of realEvents) {
    assert.equal(keyToken({ ...base, key, code, altKey: true }), token, `真机事件的 token 应为 ${token}`);
    assert.equal(normalizeKey(token), token, `表内写法经归一仍是 ${token}`);
    // 反向断言（REVIEW.md 「断言等价于子串」条）：字符形态与真机 token **必须不等**，否则这条判据没有区分度。
    assert.notEqual(normalizeKey(wrong), token, `写 ${wrong} 的绑定永远不命中（静默失配）`);
    // 该字符形态也不在表内——不是「漏实现」，是防回潮。
    assert.equal(KEY_BINDINGS.find((item) => normalizeKey(item.key) === normalizeKey(wrong)), undefined);
  }
  // 无 code 的合成事件回落 e.key（字符形态）：与表内物理键形态是不同 token，不命中。
  assert.equal(keyToken({ ...base, key: "s", altKey: true }), "Alt-S");
  assert.notEqual(keyToken({ ...base, key: "s", altKey: true }), "Alt-KeyS");
  // 与同族 ⌥ 键是不同的 token（防「表内已存在该键」的误判）
  for (const neighbor of ["Alt-KeyV", "Alt-KeyD", "Alt-KeyB", "Alt-KeyF", "Alt-KeyG", "Alt-Backspace"]) {
    for (const [key] of PANE_BINDINGS) {
      assert.notEqual(normalizeKey(neighbor), normalizeKey(key), `${neighbor} 与 ${key} 应归一成不同 token`);
    }
  }
});

test("pane.* 命令可由 [keys] 重绑 / 解绑（默认键位单段无空白）", () => {
  // 重绑：⌥S → pane.other（作用域仍由命令清单派生为 global，不随配置漂移）
  const rebound = applyKeyOverrides({ "Alt-KeyS": "pane.other" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Alt-KeyS");
  assert.equal(moved?.command, "pane.other");
  assert.equal(moved?.scope, "global");
  // 未覆盖的默认绑定逐条保留
  for (const [key, command] of PANE_BINDINGS) {
    if (normalizeKey(key) === "Alt-KeyS") continue;
    assert.equal(rebound.bindings.find((binding) => normalizeKey(binding.key) === normalizeKey(key))?.command, command);
  }
  // 解绑：⌥W 不再指向任何命令，pane.close 在生效表里随之没有绑定（键位面板据此显示未绑定）
  const unbound = applyKeyOverrides({ "Alt-KeyW": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(unbound.bindings.find((binding) => normalizeKey(binding.key) === "Alt-KeyW"), undefined);
  assert.equal(unbound.bindings.find((binding) => binding.command === "pane.close"), undefined);
});

// ---------------------------------------------------------------------------
// M447（change composer-emacs-nav）：text 面（文本面 = 编辑器内容区 或 harness composer）
// ---------------------------------------------------------------------------

test("text 面命令组：与 design §4 的键表逐条对应、作用域派生为 text、族外 editor 命令不放宽", () => {
  const expected: string[] = [
    // M627：全选进文本面（⌘A 在编辑器与 composer 两处都成立；它不是 Emacs 导航族成员，
    // 但满足「两个文本面上同样成立的文本编辑命令」这一判据）。
    "editor.select-all",
    "editor.cursor-forward",
    "editor.cursor-backward",
    "editor.line-start",
    "editor.line-end",
    "editor.cursor-down",
    "editor.cursor-up",
    "editor.delete-char-forward",
    "editor.delete-char-backward",
    "editor.delete-word-forward",
    "editor.delete-word-backward",
    "editor.kill-line",
    "editor.yank",
    "editor.transpose-chars",
    "editor.extend-char-forward",
    "editor.extend-char-backward",
    "editor.extend-line-down",
    "editor.extend-line-up",
    "editor.extend-line-start",
    "editor.extend-line-end",
    "editor.extend-word-forward",
    "editor.extend-word-backward",
  ];
  // 清单逐条对应（缺一条即红）：顺序无关、集合相等。
  assert.deepEqual([...COMPOSER_TEXT_COMMAND_IDS].sort(), [...expected].sort());
  for (const id of COMPOSER_TEXT_COMMAND_IDS) {
    assert.ok(commandIds.includes(id), `${id} 不在 COMMAND_IDS`);
    assert.ok(editorCommandIds.includes(id), `${id} 应仍在编辑器命令组里（实现在 editor.ts）`);
    assert.equal(scopeOfCommand(id), "text", `${id} 的作用域应派生为 text`);
  }
  // 族外的 editor 命令作用域不放宽（在 composer 内照旧不命中）。
  for (const id of [
    "editor.goto-line",
    "editor.scroll-page-down",
    "editor.scroll-page-up",
    "editor.recenter",
    "editor.keyboard-quit",
    // M627：`editor.select-all` **不在此列**——它已进文本面（见上方 expected）。
    "editor.undo",
    "editor.redo",
    "editor.list-indent",
    "editor.list-outdent",
    "block.copy",
  ]) {
    assert.equal(scopeOfCommand(id as CommandId), "editor", `${id} MUST NOT 被放宽到 text`);
  }
  // 表内：族内绑定全为 text；每条 text 面命令都有默认绑定（无孤儿）。
  const textBindings = KEY_BINDINGS.filter((binding) => binding.scope === "text");
  assert.ok(
    textBindings.length >= COMPOSER_TEXT_COMMAND_IDS.length,
    `text 面绑定数（${textBindings.length}）应 ≥ 命令数（${COMPOSER_TEXT_COMMAND_IDS.length}）——方向键与 ⌃N/⌃P 共用命令`,
  );
  for (const binding of textBindings) {
    assert.ok(
      (COMPOSER_TEXT_COMMAND_IDS as readonly string[]).includes(binding.command),
      `${binding.key} 的 scope 是 text 但命令 ${binding.command} 不在 text 面命令组里`,
    );
  }
  for (const id of COMPOSER_TEXT_COMMAND_IDS) {
    assert.ok(
      KEY_BINDINGS.some((binding) => binding.command === id),
      `${id} 缺少默认绑定`,
    );
  }
  // M447 补（r1 P2-1）：⌥Delete 是 ⌥D 的**另一个物理键形态**（前删词）——与 ⌥D 同命令、同
  // `text` 作用域。不补这条绑定它会落空放行给原生路径（composer 内「词级 kill 不跨块」因此失去
  // 模型层担保；design §4.5 / HC4.4 / 场景 144 三处都写明它进表）。
  const altDelete = KEY_BINDINGS.find((binding) => normalizeKey(binding.key) === "Alt-Delete");
  assert.equal(
    altDelete?.command,
    "editor.delete-word-forward",
    "⌥Delete 应绑定 editor.delete-word-forward（与 ⌥D 同命令）",
  );
  assert.equal(altDelete?.scope, "text", "⌥Delete 的作用域应派生为 text");
  assert.notEqual(
    normalizeKey("Alt-Delete"),
    normalizeKey("Alt-Backspace"),
    "⌥Delete 与 ⌥⌫ 必须归一到不同 token（两个物理键）",
  );
});

test("分发器：text 作用域在 composer 目标上命中，族外 editor 命令在 composer 内不命中、chrome 上都不命中", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  let inEditor = false;
  let inComposer = false;
  new Keymap().attach(host.target, runtime, {
    isEditorEvent: () => inEditor,
    isComposerEvent: () => inComposer,
  });

  // composer 内：族内键命中（⌃B）
  inComposer = true;
  const ctrlB = keyEvent({ key: "b", ctrlKey: true, target: { isContentEditable: true } });
  host.fire(ctrlB);
  assert.equal(ctrlB.defaultPrevented, true, "composer 内 text 面键应命中");
  assert.deepEqual(runs, ["editor.cursor-backward"]);

  // composer 内：族外 editor 命令不命中（⌥G = editor.goto-line）
  const altG = keyEvent({ key: "©", code: "KeyG", altKey: true, target: { isContentEditable: true } });
  host.fire(altG);
  assert.equal(altG.defaultPrevented, false, "族外 editor 命令在 composer 内不命中（作用域不越界）");
  assert.deepEqual(runs, ["editor.cursor-backward"]);

  // composer 内：Tab（editor.list-indent）同样不命中
  const tab = keyEvent({ key: "Tab", target: { isContentEditable: true } });
  host.fire(tab);
  assert.equal(tab.defaultPrevented, false, "Tab 归 editor 作用域，composer 内不命中");
  assert.deepEqual(runs, ["editor.cursor-backward"]);

  // chrome（既不在编辑器也不在 composer）上：text 面键不命中
  inComposer = false;
  const onChrome = keyEvent({ key: "b", ctrlKey: true, target: { tagName: "BUTTON" } });
  host.fire(onChrome);
  assert.equal(onChrome.defaultPrevented, false, "两个面都不在时不消费");
  assert.deepEqual(runs, ["editor.cursor-backward"]);

  // contentDOM 内：行为与今天逐条一致
  inEditor = true;
  const inEditorEvent = keyEvent({ key: "b", ctrlKey: true, target: { isContentEditable: true } });
  host.fire(inEditorEvent);
  assert.equal(inEditorEvent.defaultPrevented, true);
  assert.deepEqual(runs, ["editor.cursor-backward", "editor.cursor-backward"]);
});

test("text 面命令可经 [keys] 重绑 / 解绑，作用域仍派生为 text", () => {
  const rebound = applyKeyOverrides({ "Ctrl-j": "editor.cursor-forward" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-J");
  assert.equal(moved?.command, "editor.cursor-forward");
  assert.equal(moved?.scope, "text", "重绑后作用域仍由命令面派生（不随配置漂移）");
  const unbound = applyKeyOverrides({ "Ctrl-f": null });
  assert.deepEqual(unbound.warnings, []);
  assert.equal(unbound.bindings.find((binding) => normalizeKey(binding.key) === "Ctrl-F"), undefined);
  assert.equal(
    unbound.bindings.find((binding) => binding.command === "editor.cursor-forward" && normalizeKey(binding.key) === "Ctrl-F"),
    undefined,
  );
});

// ---------------------------------------------------------------------------
// ⌘A 的输入面附加落面（change fix-text-input-select-all-nov26）
//
// 缺陷根因：⌘A 的落面只声明了 text 面的两处 CM 面（编辑器 / composer），浮层里的原生输入框
// 不在其中。M627 起 Edit 菜单的预置 Select All 已让出加速键，原生路径也不再兜底——于是每个
// 浮层各自就地 input.select()，文件树的内联重命名漏写，⌘A 静默落空。
//
// 本层守三件事：① 清单 ↔ 绑定表的双向对账（附加面只有一处派生）；② 分发器只在
// `isTextInputEvent` 为真时把它落进原生输入宿主；③ 族内其余 text 命令**不**因这条附加面放宽。
// ---------------------------------------------------------------------------

test("输入面附加面：清单 ↔ 绑定表双向对账，只有 ⌘A 一条绑定带 inputHosts", () => {
  assert.deepEqual(
    [...NATIVE_INPUT_HOST_COMMAND_IDS],
    ["editor.select-all"],
    "附加面清单当前应只有全选（新增命令须先在本测试里写明理由）",
  );
  for (const id of NATIVE_INPUT_HOST_COMMAND_IDS) {
    assert.ok(commandIds.includes(id), `${id} 不在 COMMAND_IDS`);
    assert.ok(
      (COMPOSER_TEXT_COMMAND_IDS as readonly string[]).includes(id),
      `${id} 应仍在 text 面命令组里（附加面不改变作用域派生）`,
    );
    assert.equal(scopeOfCommand(id), "text", `${id} 的作用域仍是 text（第四种作用域不在本 change 的面上）`);
    assert.equal(coversNativeInputHosts(id), true);
  }
  const flagged = KEY_BINDINGS.filter((binding) => binding.inputHosts === true);
  assert.deepEqual(
    flagged.map((binding) => binding.command),
    [...NATIVE_INPUT_HOST_COMMAND_IDS],
    "inputHosts 的绑定集合与清单不一致（绑定表 MUST NOT 手写这个标记）",
  );
  for (const binding of KEY_BINDINGS) {
    if (binding.inputHosts === true) {
      assert.equal(normalizeKey(binding.key), "Cmd-A", "附加面当前只挂在 ⌘A 上");
      assert.equal(binding.command, "editor.select-all");
    }
  }
  // 族内其余命令不得被这条附加面捎上：它们实现作用于编辑器文档，落进输入框会抢原生编辑语义。
  for (const id of COMPOSER_TEXT_COMMAND_IDS) {
    if ((NATIVE_INPUT_HOST_COMMAND_IDS as readonly string[]).includes(id)) continue;
    assert.equal(coversNativeInputHosts(id), false, `${id} MUST NOT 覆盖原生输入宿主`);
  }
});

test("isTextEntryHost：整值可选的 input / textarea / contenteditable 为真，其余控件与日期时间族为假", () => {
  // 判据是「`.select()` 是否真的选中整值」，不是「是不是 input」。真实浏览器（Chromium 151）实测：
  // number / email 的 selectionStart 为 null、setSelectionRange 抛 InvalidStateError，但 .select()
  // 之后键入整段替换；date / time / month / week / datetime-local 的 .select() 静默无效（之后
  // 键入仍按段编辑）——它们必须落在 false，否则 ⌘A 会被吞掉却什么都不做。
  for (const target of [
    { tagName: "INPUT" },
    { tagName: "input", type: "text" },
    { tagName: "INPUT", type: "search" },
    { tagName: "INPUT", type: "tel" },
    { tagName: "INPUT", type: "url" },
    { tagName: "INPUT", type: "password" },
    { tagName: "INPUT", type: "number" },
    { tagName: "INPUT", type: "email" },
    { tagName: "TEXTAREA" },
    { tagName: "textarea" },
    { isContentEditable: true },
    { tagName: "SPAN", isContentEditable: true },
  ]) {
    assert.equal(isTextEntryHost(target), true, `${JSON.stringify(target)} 应判为文本输入宿主`);
  }
  for (const target of [
    { tagName: "INPUT", type: "checkbox" },
    { tagName: "INPUT", type: "radio" },
    { tagName: "INPUT", type: "range" },
    { tagName: "INPUT", type: "file" },
    { tagName: "INPUT", type: "button" },
    { tagName: "INPUT", type: "hidden" },
    { tagName: "INPUT", type: "date" },
    { tagName: "INPUT", type: "time" },
    { tagName: "INPUT", type: "month" },
    { tagName: "INPUT", type: "week" },
    { tagName: "INPUT", type: "datetime-local" },
    { tagName: "BUTTON" },
    { tagName: "DIV" },
    { isContentEditable: false },
    null,
    undefined,
    "input",
  ]) {
    assert.equal(isTextEntryHost(target), false, `${JSON.stringify(target)} MUST NOT 判为文本输入宿主`);
  }
  // 日期 / 时间族不是「文本输入宿主」，但仍是「可编辑宿主」（打字键守卫的口径不变）。
  assert.equal(isEditableHost({ tagName: "INPUT", type: "date" }), true);
  assert.equal(isTextEntryHost({ tagName: "INPUT", type: "date" }), false);
  // 与打字键守卫的判据分界：勾选框也是「可编辑宿主」（守卫照旧让位），但不是「文本输入宿主」。
  assert.equal(isEditableHost({ tagName: "INPUT", type: "checkbox" }), true);
  assert.equal(isTextEntryHost({ tagName: "INPUT", type: "checkbox" }), false);
});

test("分发器：⌘A 在原生输入宿主内命中并消费；族内其余 text 命令不因附加面放宽", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  let inEditor = false;
  let inComposer = false;
  let onTextInput = false;
  new Keymap().attach(host.target, runtime, {
    isEditorEvent: () => inEditor,
    isComposerEvent: () => inComposer,
    isTextInputEvent: () => onTextInput,
  });

  // 重命名输入框（原生 input）持焦：⌘A 命中、消费、走同一条命令。
  onTextInput = true;
  const onRename = keyEvent({ key: "a", metaKey: true, target: { tagName: "INPUT" } });
  host.fire(onRename);
  assert.equal(onRename.defaultPrevented, true, "输入框里的 ⌘A 必须由本层消费（原生路径已无兜底）");
  assert.deepEqual(runs, ["editor.select-all"]);

  // 同一条附加面上的**族内其余命令**不命中：⌃F 在输入框里归原生 caret，不能被编辑器命令抢走。
  const ctrlF = keyEvent({ key: "f", ctrlKey: true, target: { tagName: "INPUT" } });
  host.fire(ctrlF);
  assert.equal(ctrlF.defaultPrevented, false, "⌃F 在原生输入框里仍归原生路径");
  assert.deepEqual(runs, ["editor.select-all"]);

  // 焦点不在任何文本面（按钮 / 树行）：⌘A 不消费——全局 Select All MUST NOT 抢错焦点。
  onTextInput = false;
  const onButton = keyEvent({ key: "a", metaKey: true, target: { tagName: "BUTTON" } });
  host.fire(onButton);
  assert.equal(onButton.defaultPrevented, false, "非文本面上的 ⌘A 不消费");
  assert.deepEqual(runs, ["editor.select-all"]);

  // 编辑器 / composer 两面照旧命中（附加面不是它们的替代品）。
  inEditor = true;
  const inEditorEvent = keyEvent({ key: "a", metaKey: true, target: { isContentEditable: true } });
  host.fire(inEditorEvent);
  assert.equal(inEditorEvent.defaultPrevented, true);
  assert.deepEqual(runs, ["editor.select-all", "editor.select-all"]);

  inEditor = false;
  inComposer = true;
  const inComposerEvent = keyEvent({ key: "a", metaKey: true, target: { isContentEditable: true } });
  host.fire(inComposerEvent);
  assert.equal(inComposerEvent.defaultPrevented, true);
  assert.deepEqual(runs, ["editor.select-all", "editor.select-all", "editor.select-all"]);

  // 组合期：分发器在作用域判定之前就让路（不改选中、不消费），与两条浮层的旧就地分支同口径。
  inComposer = false;
  onTextInput = true;
  const composing = keyEvent({ key: "a", metaKey: true, isComposing: true, target: { tagName: "INPUT" } });
  host.fire(composing);
  assert.equal(composing.defaultPrevented, false, "组合期 ⌘A 归输入法 / 原生路径");
  assert.deepEqual(runs, ["editor.select-all", "editor.select-all", "editor.select-all"]);
});

test("分发器：没有 isTextInputEvent 实现时附加面不生效（既有替换件逐条不变）", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  new Keymap().attach(host.target, runtime, { isEditorEvent: () => false });
  const event = keyEvent({ key: "a", metaKey: true, target: { tagName: "INPUT" } });
  host.fire(event);
  assert.equal(event.defaultPrevented, false);
  assert.deepEqual(runs, []);
});

test("[keys] 覆盖：绑到 editor.select-all 的键同样带附加面，绑走的键丢掉附加面", () => {
  const rebound = applyKeyOverrides({ "Cmd-j": "editor.select-all" });
  assert.deepEqual(rebound.warnings, []);
  const moved = rebound.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-J");
  assert.equal(moved?.command, "editor.select-all");
  assert.equal(moved?.scope, "text", "作用域仍由命令派生");
  assert.equal(moved?.inputHosts, true, "附加面随命令派生：换一个键绑全选，原生输入宿主里照样命中");

  // 反向：把 ⌘A 改绑到族内普通命令，附加面必须消失（否则原生输入框里的 ⌘A 会被那条命令吃掉）。
  const stolen = applyKeyOverrides({ "Cmd-a": "editor.cursor-forward" });
  assert.deepEqual(stolen.warnings, []);
  const cmdA = stolen.bindings.find((binding) => normalizeKey(binding.key) === "Cmd-A");
  assert.equal(cmdA?.command, "editor.cursor-forward");
  assert.equal(cmdA?.inputHosts, undefined, "非附加面命令 MUST NOT 带 inputHosts");
  // 原绑定被覆盖后，表里不再有第二条指向 editor.select-all 的键（一个 token 一条绑定不受影响）。
  assert.equal(stolen.bindings.filter((binding) => binding.command === "editor.select-all").length, 0);
});

test("Keymap：workspaceCommandsBlocked 阻断已绑定命令（首启模式），非绑定键仍透传", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  const bindings: KeyBinding[] = [
    { key: "Cmd-,", command: "app.settings-open", scope: "global", docKey: "D865" },
    { key: "Cmd-Shift-A", command: "harness.toggle", scope: "global", docKey: "D345" },
    { key: "Cmd-/", command: "app.describe-bindings", scope: "global", docKey: "D303" },
  ];
  let blocked = true;
  const context = {
    isEditorEvent: () => false,
    workspaceCommandsBlocked: () => blocked,
  };
  const detach = new Keymap(bindings).attach(host.target, runtime, context);

  for (const event of [
    keyEvent({ key: ",", metaKey: true }),
    keyEvent({ key: "A", metaKey: true, shiftKey: true }),
    keyEvent({ key: "/", metaKey: true }),
  ]) {
    host.fire(event);
    assert.equal(event.defaultPrevented, true, "已绑定命令在首启闸门下应被消费");
  }
  assert.deepEqual(runs, [], "首启闸门下不得执行任何工作区命令");

  // 非绑定键（Tab 只命中 editor 作用域、非编辑器事件）不被闸门误拦。
  const tab = keyEvent({ key: "Tab" });
  host.fire(tab);
  assert.equal(tab.defaultPrevented, false);
  assert.deepEqual(runs, []);

  // [keys] 重绑后重装的表共用同一个 context：同样被闸门挡住。
  detach();
  const rebound = applyKeyOverrides({ "Cmd-,": "toc.toggle" }).bindings;
  const detachRebound = new Keymap(rebound).attach(host.target, runtime, context);
  const reboundEvent = keyEvent({ key: ",", metaKey: true });
  host.fire(reboundEvent);
  assert.equal(reboundEvent.defaultPrevented, true);
  assert.deepEqual(runs, [], "重绑后的分发器也必须受闸门约束");
  detachRebound();

  // 非首启：同一组键恢复原行为（闸门只在启动面首启模式在场时为真）。
  blocked = false;
  const normal = new Keymap(bindings).attach(host.target, runtime, context);
  host.fire(keyEvent({ key: ",", metaKey: true }));
  assert.deepEqual(runs, ["app.settings-open"]);
  normal();

});

// ---------------------------------------------------------------------------
// change propose-table-selection-shape-dec09 tasks 4.2：⇧ 方向键的四条表格扩选命令
// ---------------------------------------------------------------------------

const TABLE_EXTEND_IDS = ["editor.table-extend-forward", "editor.table-extend-backward", "editor.table-extend-down", "editor.table-extend-up"] as const;

test("4.2 四条 table-extend 命令：作用域派生为 editor、不进 composer 文本面；各恰有一条 ⇧ 方向键绑定", () => {
  const expected: Record<string, string> = {
    "editor.table-extend-forward": "Shift-ArrowRight",
    "editor.table-extend-backward": "Shift-ArrowLeft",
    "editor.table-extend-down": "Shift-ArrowDown",
    "editor.table-extend-up": "Shift-ArrowUp",
  };
  for (const id of TABLE_EXTEND_IDS) {
    assert.equal(scopeOfCommand(id), "editor", id);
    assert.equal((COMPOSER_TEXT_COMMAND_IDS as readonly string[]).includes(id), false, id);
    const bindings = KEY_BINDINGS.filter((b) => b.command === id);
    assert.deepEqual(bindings.map((b) => b.key), [expected[id]], id);
    assert.equal(bindings[0].scope, "editor");
    assert.ok(COMMAND_META[id as CommandId], id + " 有命令元数据");
  }
  // 既有扩选命令不被挂上 ⇧ 方向键（命中条件按命令生效，挂上会让 ⌃⇧F 在段落里一并失效）
  for (const b of KEY_BINDINGS.filter((x) => x.key.startsWith("Shift-Arrow"))) {
    assert.ok((TABLE_EXTEND_IDS as readonly string[]).includes(b.command), b.key + " → " + b.command);
  }
});

test("4.2 ⇧ 方向键经分发器：命中条件为假时不消费（defaultPrevented 为假、命令不跑），为真时执行 table-extend", () => {
  const host = fakeWindow();
  const { runtime, runs } = recordingRuntime();
  let inTable = false;
  new Keymap(KEY_BINDINGS).attach(host.target, runtime, {
    isEditorEvent: () => true,
    commandGate: (command) => !(TABLE_EXTEND_IDS as readonly string[]).includes(command) || inTable,
  });
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
    const miss = keyEvent({ key, shiftKey: true });
    host.fire(miss);
    assert.equal(miss.defaultPrevented, false, key);
  }
  assert.deepEqual(runs, []);
  inTable = true;
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
    const hit = keyEvent({ key, shiftKey: true });
    host.fire(hit);
    assert.equal(hit.defaultPrevented, true, key);
  }
  assert.deepEqual(runs, [...TABLE_EXTEND_IDS.slice(0, 2), "editor.table-extend-down", "editor.table-extend-up"]);
});

test("link.actions 默认绑定 ⌥⏎（Alt-Enter），global 作用域，与 link.follow 的 ⌘⏎ 各占一键", () => {
  const actions = KEY_BINDINGS.filter((b) => b.command === "link.actions");
  assert.deepEqual(actions.map((b) => [b.key, b.scope]), [["Alt-Enter", "global"]]);
  const follow = KEY_BINDINGS.filter((b) => b.command === "link.follow");
  assert.deepEqual(follow.map((b) => b.key), ["Cmd-Enter"]);
  // ⌥⏎ 没有被别的绑定占用（一个 token 一条绑定）。
  assert.equal(KEY_BINDINGS.filter((b) => b.key === "Alt-Enter").length, 1);
  assert.ok(NON_TAB_GLOBAL_COMMAND_IDS.includes("link.actions" as never));
});
