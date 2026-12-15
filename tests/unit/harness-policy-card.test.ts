// 权限策略批准卡的纯模型层单测（change add-vault-permission-policy-dec12 tasks 4.3 / 2.8）：
//   - 判定依据 policy_change 的宽容解析与文案（任何档位都问人）；
//   - 策略变更预览 parsePolicyChangePreview：形状不合整体丢弃、单条非法逐条丢弃、不伪造；
//   - approvalArgsText：工具行上的增删模式摘要与批准卡逐条列表同源；
//   - 文案条目：标题 / 新增 / 移除 / 零匹配提示 / chip 文案 zh·en 双档非空，复数档（enOne）生效；
//   - 三条后端错误码的 ERROR_COPY 映射存在（完整性门禁另在 error-text.test.ts）。
// 这一层是零 DOM 环境（tests/unit/README.md）：只驱动 src/harness-panel.ts 导出的纯函数与文案表。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvalArgsText,
  approvalReasonText,
  isPolicyGrantEntry,
  parseDecisionReason,
  parsePolicyChangePreview,
  parseSandboxState,
  resultMarksNoSandbox,
  sandboxNoteLines,
  settingOldValueText,
  settingValueText,
} from "../../src/harness-panel.ts";
import { ERROR_COPY } from "../../src/copy-data.ts";
import { setLanguageRoot, t, tPlural } from "../../src/copy.ts";

function inLanguage(lang: "zh" | "en", run: () => void): void {
  setLanguageRoot(() => ({ lang }));
  try {
    run();
  } finally {
    setLanguageRoot(undefined);
  }
}

test("判定依据：policy_change 可上卡，文案说明任何档位都要确认", () => {
  assert.deepEqual(parseDecisionReason({ kind: "policy_change" }), { kind: "policy_change" });
  inLanguage("zh", () => {
    assert.equal(
      approvalReasonText({ kind: "policy_change" }),
      "修改权限策略在任何权限档位下都需要你确认",
    );
  });
  inLanguage("en", () => {
    assert.match(approvalReasonText({ kind: "policy_change" }) ?? "", /every permission mode/);
  });
  // 未知 kind 照旧降级为不出该行（旧前端 / 未来新增 kind 的降级面没有被改坏）。
  assert.equal(parseDecisionReason({ kind: "no_such_kind" }), undefined);
});

test("parsePolicyChangePreview：合法载荷逐条解析", () => {
  const preview = parsePolicyChangePreview({
    file: ".lumir/permissions.json",
    changes: [
      { op: "add", pattern: "finance/", matches: 12 },
      { op: "remove", pattern: "people/", matches: 3 },
    ],
  });
  assert.deepEqual(preview, {
    changes: [
      { op: "add", pattern: "finance/", matches: 12 },
      { op: "remove", pattern: "people/", matches: 3 },
    ],
  });
});

test("parsePolicyChangePreview：形状不合整体丢弃，单条非法逐条丢弃，不伪造", () => {
  assert.equal(parsePolicyChangePreview(undefined), undefined);
  assert.equal(parsePolicyChangePreview(null), undefined);
  assert.equal(parsePolicyChangePreview("x"), undefined);
  assert.equal(parsePolicyChangePreview({ file: "f" }), undefined);
  assert.equal(parsePolicyChangePreview({ changes: [] }), undefined);
  // 全部条目非法 ⇒ 没有可呈现的变更 ⇒ 整体 undefined（调用方不建块）。
  assert.equal(
    parsePolicyChangePreview({ changes: [{ op: "wipe", pattern: "a/" }, { op: "add", pattern: "" }] }),
    undefined,
  );
  // 混合：只保留合法条目；matches 缺失 / 非有限数按 0（零匹配提示由渲染层按 add + 0 出）。
  const mixed = parsePolicyChangePreview({
    changes: [
      { op: "add", pattern: "a/" },
      { op: "add", pattern: "b/", matches: Number.NaN },
      { op: "bogus", pattern: "c/", matches: 1 },
      { op: "remove", pattern: "d/", matches: 2 },
    ],
  });
  assert.deepEqual(mixed?.changes, [
    { op: "add", pattern: "a/", matches: 0 },
    { op: "add", pattern: "b/", matches: 0 },
    { op: "remove", pattern: "d/", matches: 2 },
  ]);
});

test("approvalArgsText：工具行上给出增删的模式，顺序与批准卡逐条列表一致", () => {
  const policyChange = parsePolicyChangePreview({
    changes: [
      { op: "add", pattern: "finance/", matches: 1 },
      { op: "remove", pattern: "people/", matches: 1 },
    ],
  });
  assert.equal(approvalArgsText({ policyChange }), "+finance/ -people/");
  // 有 argv / diff 的卡不受影响（策略分支只在没有其它来源时才取）。
  assert.equal(approvalArgsText({ argv: ["ls", "-la"], policyChange }), "ls -la");
});

test("文案：标题 / 逐条变更 / 零匹配提示 / chip 的中英双档与复数档", () => {
  inLanguage("zh", () => {
    assert.equal(t("D1230"), "修改权限策略");
    assert.equal(
      tPlural("D1231", 12, { pattern: "finance/", count: 12 }),
      "新增 deny：finance/（当前匹配 12 个文件）",
    );
    assert.equal(
      tPlural("D1233", 3, { pattern: "people/", count: 3 }),
      "移除 deny：people/（移除后 3 个文件将对 agent 可见）",
    );
    assert.equal(t("D1232"), "当前没有匹配的文件，请确认拼写");
    assert.equal(t("D1235"), "当前文件受权限策略保护，未注入");
  });
  inLanguage("en", () => {
    assert.equal(t("D1230"), "Change the permission policy");
    assert.equal(
      tPlural("D1231", 1, { pattern: "finance/", count: 1 }),
      "Add deny: finance/ (currently matches 1 file)",
    );
    assert.equal(
      tPlural("D1231", 12, { pattern: "finance/", count: 12 }),
      "Add deny: finance/ (currently matches 12 files)",
    );
    assert.equal(
      tPlural("D1233", 1, { pattern: "people/", count: 1 }),
      "Remove deny: people/ (1 file will become visible to the agent)",
    );
    assert.match(t("D1232"), /Check the spelling/);
    assert.match(t("D1235"), /not injected/);
  });
});

test("错误码映射：policy_invalid / policy_denied_path / policy_file_protected 各有文案条目", () => {
  assert.equal(ERROR_COPY.policy_invalid, "D1236");
  assert.equal(ERROR_COPY.policy_denied_path, "D1237");
  assert.equal(ERROR_COPY.policy_file_protected, "D1238");
});

// ---- change add-cli-run-sandbox-dec12：授权批准卡 / 沙箱状态 / 无沙箱标记 ----

test("parsePolicyChangePreview：授权条目的事实（vault / 包含的 vault / 过宽）原样保留，非法条目丢弃", () => {
  const preview = parsePolicyChangePreview({
    changes: [
      { op: "add", pattern: "a/", matches: 1 },
      {
        op: "add_grant",
        path: "/code/app",
        access: "read",
        vault: { name: "app", denies: 2, inside: false },
        contains_vaults: [],
        broad: false,
      },
      {
        op: "remove_grant",
        path: "/home",
        access: "read",
        vault: null,
        contains_vaults: ["a", "b", 3],
        broad: true,
      },
      { op: "add_grant", path: "", access: "read" },
      { op: "add_grant", access: "read" },
    ],
  });
  assert.ok(preview !== undefined);
  assert.equal(preview.changes.length, 3);
  const [deny, add, remove] = preview.changes;
  assert.ok(deny !== undefined && !isPolicyGrantEntry(deny));
  assert.ok(add !== undefined && isPolicyGrantEntry(add));
  assert.deepEqual(add, {
    op: "add_grant",
    path: "/code/app",
    access: "read",
    vault: { name: "app", denies: 2, inside: false },
    containsVaults: [],
    broad: false,
  });
  assert.ok(remove !== undefined && isPolicyGrantEntry(remove));
  assert.deepEqual(remove.containsVaults, ["a", "b"]);
  assert.equal(remove.broad, true);
  assert.equal(remove.vault, null);
  // 只有授权条目也能成卡；vault.denies 缺失 = 策略非法（null）。
  const only = parsePolicyChangePreview({
    changes: [{ op: "add_grant", path: "/x", vault: { name: "v" } }],
  });
  const entry = only?.changes[0];
  assert.ok(entry !== undefined && isPolicyGrantEntry(entry));
  assert.deepEqual(entry.vault, { name: "v", denies: null, inside: false });
});

test("approvalArgsText：授权条目在工具行上以 +路径 / -路径 呈现", () => {
  const policyChange = parsePolicyChangePreview({
    changes: [
      { op: "add", pattern: "finance/", matches: 1 },
      { op: "add_grant", path: "/code/app", access: "read" },
      { op: "remove_grant", path: "/old", access: "read" },
    ],
  });
  assert.equal(approvalArgsText({ policyChange }), "+finance/ +/code/app -/old");
});

test("parseSandboxState：只收闭集合级别，告警逐条宽容解析", () => {
  assert.equal(parseSandboxState(undefined), null);
  assert.equal(parseSandboxState({ level: "loose" }), null);
  assert.equal(parseSandboxState("off"), null);
  // `tier` 同载：缺键（旧后端）/ null（策略文件非法）/ 闭集合外 ⇒ null（控件隐藏，不伪造档位）。
  assert.deepEqual(parseSandboxState({ level: "off" }), { level: "off", warnings: [], tier: null });
  assert.deepEqual(parseSandboxState({ level: "strict", tier: "ask" }), { level: "strict", warnings: [], tier: "ask" });
  assert.equal(parseSandboxState({ level: "strict", tier: "yolo" })?.tier, null);
  assert.equal(parseSandboxState({ level: "invalid", tier: null })?.tier, null);
  const state = parseSandboxState({
    level: "permissive",
    warnings: [
      { kind: "granted_vault_invalid", vault: "b", path: "/x/b", reason: "未知字段 deyn" },
      { kind: "granted_vault_invalid" },
      "junk",
    ],
  });
  assert.deepEqual(state?.warnings, [
    { kind: "granted_vault_invalid", vault: "b", path: "/x/b", reason: "未知字段 deyn" },
  ]);
});

test("sandboxNoteLines：off 才有常驻提示，被授权 vault 策略非法有告警，其余态不产行", () => {
  inLanguage("zh", () => {
    assert.deepEqual(sandboxNoteLines(null), []);
    for (const level of ["strict", "permissive", "invalid", "unavailable"] as const) {
      assert.deepEqual(sandboxNoteLines({ level, warnings: [], tier: null }), [], level);
    }
    assert.deepEqual(sandboxNoteLines({ level: "off", warnings: [], tier: null }), [
      "沙箱已关闭：命令能读到 deny 路径，隐私不保证",
    ]);
    assert.deepEqual(
      sandboxNoteLines({
        level: "permissive",
        tier: null,
        warnings: [{ kind: "granted_vault_invalid", vault: "b", path: "/x/b", reason: "r" }],
      }),
      ["被授权的 vault「b」的权限策略文件不可用，它整体不可读：r"],
    );
  });
  inLanguage("en", () => {
    assert.match(sandboxNoteLines({ level: "off", warnings: [], tier: null })[0] ?? "", /Sandbox is off/);
  });
});

test("resultMarksNoSandbox：只认结果信封里 sandbox === 'off'", () => {
  assert.equal(resultMarksNoSandbox('{"ok":true,"sandbox":"off"}'), true);
  assert.equal(resultMarksNoSandbox('{"ok":true}'), false);
  assert.equal(resultMarksNoSandbox('{"sandbox":"permissive"}'), false);
  assert.equal(resultMarksNoSandbox("not json"), false);
  assert.equal(resultMarksNoSandbox(undefined), false);
});

test("文案：授权批准卡 / 沙箱提示 / 标记的中英双档与复数档", () => {
  inLanguage("zh", () => {
    assert.equal(t("D1240", { path: "/a" }), "新增只读授权：/a");
    assert.equal(t("D1241", { path: "/a" }), "移除只读授权：/a");
    assert.equal(tPlural("D1242", 3, { name: "app", count: 3 }), "这是 vault「app」，它自己的 3 条 deny 仍然生效");
    assert.match(t("D1243", { name: "app" }), /整体仍不可读/);
    assert.match(tPlural("D1244", 1, { name: "app", count: 1 }), /位于 vault「app」内/);
    assert.match(t("D1245", { names: "a / b" }), /都将对 agent 可读：a \/ b/);
    assert.match(t("D1246"), /所有已登记 vault/);
    assert.equal(t("D1248"), "无沙箱");
  });
  inLanguage("en", () => {
    assert.equal(
      tPlural("D1242", 1, { name: "app", count: 1 }),
      "This is the vault “app”. Its own 1 deny entry still applies.",
    );
    assert.equal(
      tPlural("D1242", 2, { name: "app", count: 2 }),
      "This is the vault “app”. Its own 2 deny entries still apply.",
    );
    assert.equal(t("D1248"), "No sandbox");
  });
});

test("文案：新增 deny 脚注（D1250）提醒 git 历史等既有副本需另行处理", () => {
  inLanguage("zh", () => {
    assert.match(t("D1250"), /git 历史/);
    assert.match(t("D1250"), /需另行处理/);
  });
  inLanguage("en", () => {
    assert.match(t("D1250"), /git history/);
  });
});

// ----- 配置修改卡（change add-harness-self-knowledge tasks 2.1）-----

test("判定依据：settings_change 可上卡，文案双语", () => {
  assert.deepEqual(parseDecisionReason({ kind: "settings_change" }), { kind: "settings_change" });
  inLanguage("zh", () => {
    assert.equal(
      approvalReasonText({ kind: "settings_change" }),
      "修改 Lumir 配置在任何审批档位下都需要你确认",
    );
  });
  inLanguage("en", () => {
    assert.match(approvalReasonText({ kind: "settings_change" }) ?? "", /every approval tier/);
  });
});

test("parsePolicyChangePreview：set_setting 条目逐条解析，缺键 / 空键丢弃", () => {
  const preview = parsePolicyChangePreview({
    file: "config.json",
    changes: [
      { op: "set_setting", key: "editor.font_size", from: 15, to: 18, reset: false, applies: "restart" },
      { op: "set_setting", key: "ui.theme", from: "dark", to: null, reset: true, applies: "bogus" },
      { op: "set_setting", key: "", from: 1, to: 2 },
      { op: "set_setting", from: 1, to: 2 },
    ],
  });
  assert.deepEqual(preview, {
    changes: [
      { op: "set_setting", key: "editor.font_size", from: 15, fromEffective: null, to: 18, reset: false, applies: "restart" },
      { op: "set_setting", key: "ui.theme", from: "dark", fromEffective: null, to: null, reset: true, applies: "immediate" },
    ],
  });
});

test("配置修改卡：旧值 → 新值文案与行上摘要", () => {
  inLanguage("zh", () => {
    assert.equal(
      t("D1307", { key: "editor.font_size", from: settingValueText(15), to: settingValueText(18) }),
      "editor.font_size：15 → 18",
    );
    assert.equal(settingValueText(null), "未设置");
    assert.equal(settingValueText("dark"), '"dark"');
    assert.equal(t("D1310"), "需重启 Lumir 后生效");
  });
  inLanguage("en", () => {
    assert.equal(t("D1308", { key: "ui.theme", from: '"dark"' }), 'ui.theme: reset to default (was "dark")');
  });
  const preview = parsePolicyChangePreview({
    changes: [{ op: "set_setting", key: "editor.font_size", from: 15, to: 18, reset: false, applies: "restart" }],
  });
  assert.equal(approvalArgsText({ policyChange: preview }), "editor.font_size");
});

test("配置修改卡：文件缺席该键时旧值取生效默认值并标「默认」，有文件值则显示文件值", () => {
  const absent = parsePolicyChangePreview({
    changes: [{ op: "set_setting", key: "editor.font_size", from: null, from_effective: 15, to: 18, applies: "restart" }],
  });
  const present = parsePolicyChangePreview({
    changes: [{ op: "set_setting", key: "editor.font_size", from: 20, from_effective: 20, to: 18, applies: "restart" }],
  });
  const unknown = parsePolicyChangePreview({
    changes: [{ op: "set_setting", key: "editor.font_family", from: null, from_effective: null, to: "X", applies: "restart" }],
  });
  const only = (p: typeof absent) => p!.changes[0] as Parameters<typeof settingOldValueText>[0];
  inLanguage("zh", () => {
    assert.equal(settingOldValueText(only(absent)), "15（默认）");
    assert.equal(settingOldValueText(only(present)), "20");
    assert.equal(settingOldValueText(only(unknown)), "未设置");
  });
  inLanguage("en", () => {
    assert.equal(settingOldValueText(only(absent)), "15 (default)");
  });
});
