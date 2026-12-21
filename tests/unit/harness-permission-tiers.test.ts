// 档位与沙箱控件、批准卡判定依据、工具卡审查结论行的纯模型层单测
// （change replace-permission-modes-with-review-tiers-dec12，tasks 1.3 / 5.1 / 7.3 的前端半边）：
//   - 控件读数（permissionControlOf：档位缺 / 非法 ⇒ chip 隐藏，不伪造；级别未知 ⇒ 不追加标记）；
//   - 三档 × 三级的文案读数（短名 / 全名 / 释义 / 标记：zh、en 双档逐项非空且互不相同）；
//   - chip 标记：strict 不追加、permissive 追加「宽松」、off 追加「无沙箱」且带醒目态；
//   - 切换确认判据（只有切到 full 档 / 沙箱 off 才确认，已在该值上不确认）；
//   - 批准卡判定依据（DecisionReason 新集合逐形状解析与文案；旧三个 kind 一律不认）；
//   - 审查结论行（放行取理由首句、拒绝取全文；形状不合不出该行）；
//   - IPC 契约：harness_set_tier / harness_set_sandbox 的参数形状，harness_approve 不再带 remember / persist_rule；
//   - 策略变更批准卡的新条目（set_tier / set_sandbox / add_command / remove_command / write 授权）。
// 零 DOM 环境（tests/unit/README.md）：面板 DOM 的最终形态归视觉门禁与真机验收场景。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SANDBOX_LEVELS,
  TIERS,
  approvalReasonText,
  firstSentence,
  parseDecisionReason,
  parsePolicyChangePreview,
  parseReviewVerdict,
  parseSandboxState,
  permissionChipLabel,
  permissionControlOf,
  permissionSwitchNeedsConfirm,
  reviewLineText,
  sandboxDescription,
  sandboxFullName,
  sandboxMarker,
  tierDescription,
  tierFullName,
  tierShortName,
} from "../../src/harness-panel.ts";
import { harnessApprove, harnessSetSandbox, harnessSetTier } from "../../src/ipc.ts";
import { setLanguageRoot, t } from "../../src/copy.ts";
import { installBackend } from "./harness.ts";

function inLanguage(lang: "zh" | "en", run: () => void): void {
  setLanguageRoot(() => ({ lang }));
  try {
    run();
  } finally {
    setLanguageRoot(undefined);
  }
}

// ── 控件读数 ──

test("permissionControlOf：档位与级别同源；档位缺 / 非法 / 策略文件非法 ⇒ null（chip 隐藏）", () => {
  const state = parseSandboxState({ level: "permissive", tier: "ask", warnings: [] });
  assert.deepEqual(permissionControlOf(state), { tier: "ask", sandbox: "permissive" });
  assert.deepEqual(permissionControlOf(parseSandboxState({ level: "strict", tier: "review" })), {
    tier: "review",
    sandbox: "strict",
  });
  // 旧后端（缺 tier）/ 策略文件非法（tier null）/ 闭集合外：不伪造档位。
  assert.equal(permissionControlOf(parseSandboxState({ level: "strict" })), null);
  assert.equal(permissionControlOf(parseSandboxState({ level: "invalid", tier: null })), null);
  assert.equal(permissionControlOf(parseSandboxState({ level: "strict", tier: "yolo" })), null);
  assert.equal(permissionControlOf(null), null);
  // 沙箱建不起来：档位仍可显示，级别未知（sandbox null）——不伪造级别。
  assert.deepEqual(permissionControlOf(parseSandboxState({ level: "unavailable", tier: "full" })), {
    tier: "full",
    sandbox: null,
  });
});

// ── 文案读数 ──

test("档位与沙箱文案：zh / en 下短名、全名、释义逐项非空且互不相同", () => {
  for (const lang of ["zh", "en"] as const) {
    inLanguage(lang, () => {
      const groups = [
        TIERS.map(tierShortName),
        TIERS.map(tierFullName),
        TIERS.map(tierDescription),
        SANDBOX_LEVELS.map(sandboxFullName),
        SANDBOX_LEVELS.map(sandboxDescription),
      ];
      for (const group of groups) {
        assert.equal(new Set(group).size, group.length, `${lang} 读数不得重复：${group.join(" / ")}`);
        for (const text of group) assert.notEqual(text.trim(), "");
      }
    });
  }
  inLanguage("zh", () => {
    assert.equal(TIERS.map(tierShortName).join("/"), "审查/问我/放开");
    assert.equal(TIERS.map(tierFullName).join("/"), "审查代批/逐个问我/完全放开");
    assert.equal(SANDBOX_LEVELS.map(sandboxFullName).join("/"), "严格/宽松/关闭");
    assert.equal(tierDescription("review"), "越界动作由审查模型判断，必要时问你");
    assert.equal(tierDescription("ask"), "越界动作都先问你");
  });
  inLanguage("en", () => {
    assert.equal(TIERS.map(tierShortName).join("/"), "Review/Ask/Full");
  });
});

test("chip 标记：strict 与未知不追加；permissive 追加「宽松」；off 追加「无沙箱」且醒目", () => {
  inLanguage("zh", () => {
    assert.equal(sandboxMarker("strict"), null);
    assert.equal(sandboxMarker(null), null);
    assert.deepEqual(sandboxMarker("permissive"), { text: "宽松", attention: false });
    assert.deepEqual(sandboxMarker("off"), { text: "无沙箱", attention: true });
  });
  inLanguage("en", () => {
    assert.deepEqual(sandboxMarker("off"), { text: "No sandbox", attention: true });
  });
});

test("chip 读屏名 / 悬停提示：含档位全名与该档释义，级别已知时附级别全名", () => {
  inLanguage("zh", () => {
    assert.equal(
      permissionChipLabel({ tier: "review", sandbox: "permissive" }),
      "审批档位：审查代批（点击切换）· 越界动作由审查模型判断，必要时问你 · 沙箱：宽松",
    );
    assert.equal(
      permissionChipLabel({ tier: "ask", sandbox: null }),
      "审批档位：逐个问我（点击切换）· 越界动作都先问你",
    );
  });
});

// ── 切换确认判据 ──

test("切换确认：只有切到完全放开 / 沙箱关闭才确认；已在该值上不确认", () => {
  const cur = { tier: "review", sandbox: "strict" } as const;
  assert.equal(permissionSwitchNeedsConfirm({ seg: "tier", id: "full" }, cur), true);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "tier", id: "ask" }, cur), false);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "tier", id: "review" }, cur), false);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "sandbox", id: "off" }, cur), true);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "sandbox", id: "permissive" }, cur), false);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "sandbox", id: "strict" }, cur), false);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "tier", id: "full" }, { tier: "full", sandbox: "strict" }), false);
  assert.equal(permissionSwitchNeedsConfirm({ seg: "sandbox", id: "off" }, { tier: "ask", sandbox: "off" }), false);
});

test("确认框文案：正文是设计原句，full 档警示句与批准卡共用 D1291", () => {
  inLanguage("zh", () => {
    assert.equal(
      t("D1276", { warning: t("D1291") }),
      "完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。确定吗？",
    );
    assert.equal(t("D1278"), "关闭沙箱后，命令能读到 deny 路径和其他 vault，隐私不保证。确定吗？");
  });
});

// ── 批准卡判定依据 ──

test("parseDecisionReason：新集合逐形状接受，旧三个 kind 与不上卡的 kind 一律不认", () => {
  assert.deepEqual(parseDecisionReason({ kind: "tier_ask", cause: "rule", rule: "git push" }), {
    kind: "tier_ask",
    cause: "rule",
    rule: "git push",
  });
  assert.deepEqual(parseDecisionReason({ kind: "review_unavailable", cause: "escalate" }), {
    kind: "review_unavailable",
    cause: "escalate",
  });
  assert.deepEqual(parseDecisionReason({ kind: "review_unavailable", cause: "delete", failure: "invalid_output" }), {
    kind: "review_unavailable",
    cause: "delete",
    failure: "invalid_output",
  });
  // 未知失败类别按缺席处理（退回通用文案），不整条丢弃。
  assert.deepEqual(parseDecisionReason({ kind: "review_unavailable", cause: "delete", failure: "mystery" }), {
    kind: "review_unavailable",
    cause: "delete",
  });
  assert.deepEqual(parseDecisionReason({ kind: "user_requested" }), { kind: "user_requested" });
  assert.deepEqual(parseDecisionReason({ kind: "cron_change" }), { kind: "cron_change" });
  assert.deepEqual(parseDecisionReason({ kind: "policy_change" }), { kind: "policy_change" });
  for (const bad of [
    undefined,
    null,
    "tier_ask",
    {},
    { kind: "tier_ask" },
    { kind: "tier_ask", cause: "mystery" },
    { kind: "dangerous_wrapper", command: "zsh" },
    { kind: "dangerous_command" },
    { kind: "mode_default", mode: "vault_write" },
    { kind: "deny_rule", rule: "x" },
    { kind: "command_forbidden", rule: "x" },
  ]) {
    assert.equal(parseDecisionReason(bad), undefined, JSON.stringify(bad));
  }
});

test("approvalReasonText：tier_ask 点名成因并带出「逐个问我」与该档释义；不引用旧档名与黑名单", () => {
  inLanguage("zh", () => {
    const rule = approvalReasonText({ kind: "tier_ask", cause: "rule", rule: "git push" });
    assert.equal(rule, "命中必审规则 git push。当前为「逐个问我」档：越界动作都先问你");
    assert.equal(
      approvalReasonText({ kind: "tier_ask", cause: "unsegmentable" }),
      "命令里有无法逐段判断的结构，整条按必审处理。当前为「逐个问我」档：越界动作都先问你",
    );
    assert.match(approvalReasonText({ kind: "tier_ask", cause: "escalate" }) ?? "", /沙箱外的写入/);
    assert.match(approvalReasonText({ kind: "tier_ask", cause: "delete" }) ?? "", /删除/);
    assert.equal(approvalReasonText({ kind: "tier_ask", cause: "rule" })?.startsWith("命中必审规则。"), true);
    assert.equal(
      approvalReasonText({ kind: "review_unavailable", cause: "rule", rule: "git push" }),
      "命中必审规则 git push。审查模型超时或出错，转交你确认",
    );
    assert.match(approvalReasonText({ kind: "user_requested" }) ?? "", /ask_user/);
    assert.equal(approvalReasonText({ kind: "cron_change" }), "创建或删除定时任务在任何审批档位下都需要你确认");
    assert.equal(approvalReasonText({ kind: "policy_change" }), "修改权限策略在任何权限档位下都需要你确认");
    for (const kind of ["tier_ask", "review_unavailable"] as const) {
      const text = approvalReasonText({ kind, cause: "rule", rule: "git push" }) ?? "";
      assert.doesNotMatch(text, /只读|保险库写入|完全访问|黑名单|read_only|vault_write|full_access/);
    }
    // 不可上卡的 kind 返回 null（不伪造）。
    assert.equal(approvalReasonText({ kind: "deny_rule", rule: "x" }), null);
    assert.equal(approvalReasonText({ kind: "command_forbidden", rule: "x" }), null);
    assert.equal(approvalReasonText(undefined), null);
  });
  inLanguage("zh", () => {
    // change harden-review-output-dec21：按失败大类分别说明。
    assert.equal(approvalReasonText({ kind: "review_unavailable", cause: "delete", failure: "timeout" })?.endsWith("审查模型超时，转交你确认"), true);
    assert.equal(approvalReasonText({ kind: "review_unavailable", cause: "delete", failure: "call_failed" })?.endsWith("审查模型调用出错，转交你确认"), true);
    assert.equal(approvalReasonText({ kind: "review_unavailable", cause: "delete", failure: "invalid_output" })?.endsWith("审查模型输出不合格，转交你确认"), true);
  });
  inLanguage("en", () => {
    assert.match(approvalReasonText({ kind: "review_unavailable", cause: "delete", failure: "invalid_output" }) ?? "", /returned an invalid answer/);
    assert.match(approvalReasonText(parseDecisionReason({ kind: "review_unavailable", cause: "delete", failure: "call_failed" })) ?? "", /review model call failed/);
    assert.match(approvalReasonText({ kind: "review_unavailable", cause: "delete", failure: "timeout" }) ?? "", /timed out, so/);
    assert.match(approvalReasonText({ kind: "tier_ask", cause: "rule", rule: "git push" }) ?? "", /Ask me each time/);
  });
});

// ── 审查结论行 ──

test("parseReviewVerdict：只认 allow / deny；形状不合 ⇒ null（不出该行）", () => {
  assert.deepEqual(parseReviewVerdict({ decision: "allow", rationale: " 用户要求推送。 " }), {
    allowed: true,
    rationale: "用户要求推送。",
  });
  assert.deepEqual(parseReviewVerdict({ decision: "deny", rationale: "x" }), { allowed: false, rationale: "x" });
  for (const bad of [undefined, null, "allow", {}, { decision: "maybe", rationale: "x" }, { rationale: "x" }]) {
    assert.equal(parseReviewVerdict(bad), null, JSON.stringify(bad));
  }
});

test("reviewLineText：放行取理由首句，拒绝取理由全文", () => {
  inLanguage("zh", () => {
    const rationale = "用户明确要求推送到 origin。目标分支与请求一致。";
    assert.equal(reviewLineText({ allowed: true, rationale }), "已由审查模型放行：用户明确要求推送到 origin。");
    assert.equal(reviewLineText({ allowed: false, rationale }), `审查未通过：${rationale}`);
  });
  inLanguage("en", () => {
    assert.equal(
      reviewLineText({ allowed: true, rationale: "The user asked for this push. It targets origin." }),
      "Allowed by the review model: The user asked for this push.",
    );
  });
  assert.equal(firstSentence("没有句末标点"), "没有句末标点");
  assert.equal(firstSentence("a.b is fine. second"), "a.b is fine.");
});

// ── IPC 契约 ──

test("harnessSetTier / harnessSetSandbox 走各自的命令、参数是闭集合取值", async () => {
  const backend = installBackend();
  backend.handle("harness_set_tier", () => undefined);
  backend.handle("harness_set_sandbox", () => undefined);
  await harnessSetTier("ask");
  await harnessSetSandbox("permissive");
  assert.deepEqual(backend.argsOf("harness_set_tier"), [{ tier: "ask" }]);
  assert.deepEqual(backend.argsOf("harness_set_sandbox"), [{ sandbox: "permissive" }]);
});

test("harnessApprove 只带 request_id / approved / reason（不再带 remember / persist_rule）", async () => {
  const backend = installBackend();
  backend.handle("harness_approve", () => undefined);
  await harnessApprove("ap-1", true);
  await harnessApprove("ap-2", false, "不要");
  assert.deepEqual(backend.argsOf("harness_approve"), [
    { request_id: "ap-1", approved: true, reason: null, session_token: null },
    { request_id: "ap-2", approved: false, reason: "不要", session_token: null },
  ]);
});

// ── 策略变更批准卡的新条目 ──

test("parsePolicyChangePreview：档位 / 沙箱切换写明前后值，full 带警示；命令规则与可写授权可解析", () => {
  const preview = parsePolicyChangePreview({
    changes: [
      { op: "set_tier", from: "review", to: "full", warning: "完全放开后……" },
      { op: "set_sandbox", from: "strict", to: "permissive" },
      { op: "add_command", pattern: "git push *", decision: "review" },
      { op: "remove_command", pattern: "rm *", decision: "forbid" },
      { op: "add_grant", path: "/tmp/out", access: "write", vault: null, contains_vaults: [], broad: false },
      { op: "set_tier", from: 1, to: "ask" },
      { op: "add_command", pattern: "", decision: "review" },
    ],
  });
  assert.deepEqual(preview?.changes, [
    { op: "set_tier", from: "review", to: "full", warning: true },
    { op: "set_sandbox", from: "strict", to: "permissive", warning: false },
    { op: "add_command", pattern: "git push *", decision: "review" },
    { op: "remove_command", pattern: "rm *", decision: "forbid" },
    { op: "add_grant", path: "/tmp/out", access: "write", vault: null, containsVaults: [], broad: false },
  ]);
});
