// IME 验收 case 的唯一真源（纯数据，不 import CodeMirror）。
//
// 驱动与 runner 静态校验共用这一份：case 名、组合文本、候选文本。新增 case 必须同时
// 在 ime-driver.mjs 的 runCase 里实现分支，否则 `--check` 放行、运行期 fatal。

export const IME_CASES = Object.freeze({
  compose: Object.freeze({ text: "s" }),
  "delete-empty": Object.freeze({ text: "s" }),
  // 不可取消的 pending composition 删除（WKWebView TypingDeletePendingComposition）：
  // 事件 preventDefault 无效，只能靠 DOM 隔离 widget 阻止默认删除。
  "delete-uncancelable": Object.freeze({ text: "s" }),
  commit: Object.freeze({ text: "s", commit: "是" }),
  // WKWebView 候选以 insertText 提交且不发 compositionend：产品在 input 事件上补一次
  // end 信号，走既有 settle 恢复正式 marker。
  "commit-inserttext": Object.freeze({ text: "s", commit: "是" }),
  // 原生 input / textarea 的就地键 IME 准入（change fix-input-face-ime-keys-dec02）：
  // 按 CSS 选择器找目标，派发三种确认序 + 普通 Enter / Escape，读 DOM 事实。
  "native-input": Object.freeze({ native: true }),
  // 探针 1.1（change propose-table-selection-shape-dec09，dev-only，场景 266r）：cell 矩形选区上
  // 开始组合的三条路径 × 挂点 / 取消 / 先改 DOM 变体，及行尾管道之外的组合期归一门控。实现与证据
  // 边界见 ime-rect-probe.mjs 文件头；rect-arm-* 只装原型供人工真实输入法操作，rect-read 读数。
  ...Object.fromEntries(
    [
      "rect-main",
      "rect-main-keydown",
      "rect-main-cancel",
      "rect-main-early",
      "rect-select",
      "rect-select-early",
      "rect-refuse",
      "rect-refuse-early",
      "rect-compose-trailing",
      "rect-control-cell",
      "rect-arm-main",
      "rect-arm-select",
      "rect-arm-refuse",
      "rect-read",
    ].map((name) => [name, Object.freeze({ text: "s", commit: "是" })]),
  ),
});

export const IME_NATIVE_SEQUENCES = Object.freeze([
  "composing-229",
  "resolved-229",
  "end-first",
  "plain-enter",
  "composing-escape",
  "plain-escape",
]);

export const IME_CASE_NAMES = Object.freeze(Object.keys(IME_CASES));

/** 校验一条来自 runner 的命令；返回问题串，null = 合法。 */
export function validateImeCommand(cmd) {
  if (!cmd || typeof cmd !== "object" || Array.isArray(cmd)) return "命令需要对象";
  const allowed = new Set([
    "id",
    "runTag",
    "case",
    "line",
    "text",
    "commit",
    "timeoutMs",
    "selector",
    "sequence",
  ]);
  for (const key of Object.keys(cmd)) {
    if (!allowed.has(key)) return `未知键 ${key}（允许：${[...allowed].join(" / ")}）`;
  }
  if (typeof cmd.id !== "string" || cmd.id === "") return "id 需要非空字符串";
  if (typeof cmd.runTag !== "string" || cmd.runTag === "") return "runTag 需要非空字符串";
  if (!IME_CASE_NAMES.includes(cmd.case)) return `case 必须是 ${IME_CASE_NAMES.join(" / ")}`;
  if (!Number.isFinite(cmd.timeoutMs) || cmd.timeoutMs <= 0) return "timeoutMs 需要正数";
  if (cmd.case === "native-input") {
    if (typeof cmd.selector !== "string" || cmd.selector === "") return "native-input 需要非空 selector";
    if (!IME_NATIVE_SEQUENCES.includes(cmd.sequence)) {
      return `native-input 的 sequence 必须是 ${IME_NATIVE_SEQUENCES.join(" / ")}`;
    }
    if (cmd.line !== undefined && (!Number.isInteger(cmd.line) || cmd.line < 1)) {
      return "line 写了就需正整数";
    }
    return null;
  }
  if (typeof cmd.text !== "string" || cmd.text === "") return "text 需要非空字符串（case 数据）";
  if (cmd.commit !== null && cmd.commit !== undefined && (typeof cmd.commit !== "string" || cmd.commit === "")) {
    return "commit 需要非空字符串或 null";
  }
  if (!Number.isInteger(cmd.line) || cmd.line < 1) return "line 需要正整数";
  return null;
}
