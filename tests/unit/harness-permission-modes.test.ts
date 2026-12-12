// 批准卡呈现的纯模型层单测（M414 起；档位与沙箱控件的模型层已移到 harness-permission-tiers.test.ts）：
//   - 组合命令的呈现拆段（splitCommandSegments：连接符切行、长者优先、`join("")` 逐字符
//     等于原文的不变量——「呈现层不改内容」的判据）；
//   - 恢复路径的批准闸决定（restoredApprovalOutcome：M413 的 decision 字段优先，旧快照的
//     `status === "rejected"` 兜底——M406 遗留的「采纳看得见」那一半）；
//   - 两件 vault 工具的行内参数（humanizeToolArgs）。
// 这一层是零 DOM 环境（tests/unit/README.md）：只驱动 src/harness-panel.ts 导出的纯函数。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatArgv,
  humanizeToolArgs,
  restoredApprovalOutcome,
  splitCommandSegments,
} from "../../src/harness-panel.ts";

// ── 组合命令拆段（纯呈现层：连接符切行、内容零改动） ──

test("splitCommandSegments：无连接符的普通命令是单段（单行渲染，形态与拆段前一致）", () => {
  assert.deepEqual(splitCommandSegments("cat notes/a.md"), ["cat notes/a.md"]);
  assert.deepEqual(splitCommandSegments(""), [""]);
});

test("splitCommandSegments：`;` / `&&` / 管道各切一段，连接符起首其后每行", () => {
  assert.deepEqual(splitCommandSegments("a; b"), ["a", "; b"]);
  assert.deepEqual(splitCommandSegments("a && b"), ["a ", "&& b"]);
  assert.deepEqual(splitCommandSegments("a | b"), ["a ", "| b"]);
  assert.deepEqual(splitCommandSegments("a; b && c | d"), ["a", "; b ", "&& c ", "| d"]);
});

test("splitCommandSegments：`||` / `&&` 按最长连接符切（不劈成两个单字符连接符）", () => {
  assert.deepEqual(splitCommandSegments("a || b"), ["a ", "|| b"]);
  assert.deepEqual(splitCommandSegments("a &&& b"), ["a ", "&&", "& b"]);
});

test("splitCommandSegments：换行（含 CRLF）也是连接符（多行脚本逐行排开）", () => {
  assert.deepEqual(splitCommandSegments("a\nb"), ["a", "\nb"]);
  assert.deepEqual(splitCommandSegments("a\r\nb"), ["a", "\r\nb"]);
});

test("splitCommandSegments：不变量——join(\"\") 逐字符等于原文（拆段不改内容）", () => {
  const samples = [
    "cat a.md",
    "cd /tmp && rm -f x; ls | wc -l",
    "bash -c \"mkdir -p /tmp/a && mkdir -p /tmp/b\"",
    "python3 -c \"import os; print(os.getcwd())\"",
    "; leading",
    "a;;b",
    "",
  ];
  for (const sample of samples) {
    assert.equal(splitCommandSegments(sample).join(""), sample, `逐字符往返失真：${sample}`);
  }
});

test("splitCommandSegments：引号内的连接符同样拆（bash -c / python -c 的单参数复合命令）", () => {
  const argv = ["bash", "-c", "mkdir -p /tmp/a && mkdir -p /tmp/b"];
  const segments = splitCommandSegments(formatArgv(argv));
  assert.equal(segments.length, 2);
  assert.equal(segments.join(""), 'bash -c "mkdir -p /tmp/a && mkdir -p /tmp/b"');
  assert.match(segments[1], /^&& mkdir -p \/tmp\/b"$/);
});

// ── 恢复路径的批准闸决定（M413 decision 的消费判据） ──
test("restoredApprovalOutcome：decision 优先（approved / rejected 都认）", () => {
  assert.equal(restoredApprovalOutcome({ decision: "approved", status: "done" }), "approved");
  assert.equal(restoredApprovalOutcome({ decision: "rejected", status: "rejected" }), "rejected");
});

test("restoredApprovalOutcome：旧快照的 status 兜底（那条路径上拒绝是 status 而非 decision）", () => {
  assert.equal(restoredApprovalOutcome({ status: "rejected" }), "rejected");
});

test("restoredApprovalOutcome：未进过闸的记录返回 null（allow / deny / 失败行各走原判据）", () => {
  assert.equal(restoredApprovalOutcome({ status: "done" }), null);
  assert.equal(restoredApprovalOutcome({ status: "denied" }), null);
  assert.equal(restoredApprovalOutcome({ status: "error" }), null);
  assert.equal(restoredApprovalOutcome({}), null);
  assert.equal(restoredApprovalOutcome(null), null);
  assert.equal(restoredApprovalOutcome("tool"), null);
});

// ── 两件 vault 工具的行内参数（M414：面板呈现的读数源，tasks 3.2 / 3.3 的呈现半边） ──

test("humanizeToolArgs：vault_move 的行内参数 = 「源 → 目标」路径对", () => {
  assert.equal(
    humanizeToolArgs("vault_move", JSON.stringify({ path: "notes/a.md", new_path: "drafts/a.md" })),
    "notes/a.md → drafts/a.md",
  );
});

test("humanizeToolArgs：vault_move 缺任一段回落到原文（不伪造半条路径对）", () => {
  const half = JSON.stringify({ path: "notes/a.md" });
  assert.equal(humanizeToolArgs("vault_move", half), half);
  const empty = JSON.stringify({ path: "", new_path: "drafts/a.md" });
  assert.equal(humanizeToolArgs("vault_move", empty), empty);
});

test("humanizeToolArgs：vault_delete 的行内参数 = 路径；缺路径回落原文", () => {
  assert.equal(humanizeToolArgs("vault_delete", JSON.stringify({ path: "notes/a.md" })), "notes/a.md");
  assert.equal(humanizeToolArgs("vault_delete", JSON.stringify({})), "{}");
});
