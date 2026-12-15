// scripts/gen-lumir-skill.fixture.mjs — 内置 lumir skill 生成器的合成真源（测试用，全是虚构内容）。
import fs from "node:fs";
import path from "node:path";
import { EXEMPT_REL, CAPABILITIES_REL, PROTECTED_REL } from "./gen-lumir-skill.mjs";

function put(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** 写入生成器需要的全部输入。opts.caps = { 名: purpose }；opts.exempt = { 名: 理由 }。 */
export function writeSkillSources(root, opts = {}) {
  const caps = opts.caps ?? { alpha: "做 A 这件事。由 change `x` 归档并入（2026-01-01）。" };
  const exempt = opts.exempt ?? {};
  put(root, "docs/specs/config-reference.md", [
    "# ref", "", "## 1. 键值表", "",
    "| 键 | 类型 | 默认 | 取值范围 | 生效时机 | 真源 |", "|---|---|---|---|---|---|",
    "| `demo.size` | number | `15` | 闭区间 [1, 9] | 启动装载读一次（`demo.rs:12`） | x |",
    '| `demo.mode` | string 枚举 | `"a"` | `"a"` \\| `"b"` | 下一次生效 | x |',
    '| `demo.secret` | string | `""` | 任意 | 启动装载 | x |',
    '| `demo.sym` | string | `"x"` | y | `ProviderPreset`、`validate_x` | x |',
    '| `demo.ptr` | string | `"y"` | z | `x.rs` 的 `fn_a` / `CONST_B` | x |',
    "不是表行的文字 | 也不会被收", "", "## 2. 解析", "", "| `ignored.key` | a | b | c | d | e |",
  ].join("\n"));
  for (const [name, purpose] of Object.entries(caps)) {
    put(root, "openspec/specs/" + name + "/spec.md", "# " + name + "\n\n## Purpose\n\n" + purpose + "\n\n## Requirements\n\n### Requirement: 第一条\n\n正文\n");
  }
  for (const name of Object.keys(exempt)) {
    put(root, "openspec/specs/" + name + "/spec.md", "# " + name + "\n\n## Purpose\n\n内部指标。\n\n## Requirements\n\n### Requirement: B1\n");
  }
  put(root, PROTECTED_REL, JSON.stringify([{ pattern: "demo.secret", reason: "只由用户输入", manual_entry: "设置面板" }], null, 2) + "\n");
  put(root, EXEMPT_REL, JSON.stringify(exempt, null, 2) + "\n");
  put(root, CAPABILITIES_REL, JSON.stringify(Object.fromEntries(Object.keys(caps).map((n) => [n, "能力 " + n + "。触发：自动"])), null, 2) + "\n");
  put(root, "src/keys.ts", [
    'export const TAB_GOTO_IDS = ["tab.goto-1", "tab.goto-2"] as const;',
    "const TAB_GOTO_BINDINGS: readonly KeyBinding[] = TAB_GOTO_IDS.map((command, index) => ({",
    "  key: `Cmd-${index + 1}`,",
    "  command,",
    "}));",
    "export const KEY_BINDINGS: readonly KeyBinding[] = [",
    '  { key: "Cmd-s", command: "document.save", scope: "global", docKey: "D1" },',
    '  { key: "Ctrl-n", command: "editor.cursor-down", scope: "text", docKey: "D2" },',
    '  { key: "ArrowDown", command: "editor.cursor-down", scope: "text", docKey: "D2" },',
    "  ...TAB_GOTO_BINDINGS,",
    "];",
  ].join("\n"));
  put(root, "src/command-meta.ts", [
    "export const COMMAND_META = {",
    '  "document.save": { labelKey: "D10", aliases: ["save"] },',
    '  "editor.cursor-down": {',
    '    labelKey: "D11",',
    "  },",
    '  "tab.goto-1": { labelKey: "D12", labelParams: { n: 1 } },',
    '  "tab.goto-2": { labelKey: "D12", labelParams: { n: 2 } },',
    '  "view.toggle-demo": { labelKey: "D13" },',
    "};",
  ].join("\n"));
  put(root, "src/copy-data.ts", [
    'D10: { zh: "保存文件", en: "Save" },',
    'D11: { zh: "下移一行", en: "Down" },',
    'D12: { zh: "跳到第 {n} 个标签", en: "Go to tab {n}" },',
    'D13: { zh: "切换演示", en: "Toggle demo" },',
  ].join("\n"));
  put(root, "src-tauri/src/settings_guard.rs", [
    "pub const WRITABLE: &[WritableKey] = &[",
    '    WritableKey { pattern: "demo.size", applies: Applies::Restart },',
    "    WritableKey {",
    '        pattern: "demo.mode",',
    "        applies: Applies::Immediate,",
    "    },",
    "];",
  ].join("\n"));
}
