// 脚本任务批准卡的纯模型层单测（change add-cron-script-executor-dec22 tasks 5.1–5.3）：
//   - parseCronTaskPreview 对脚本预览的解析：权限字段 / 正文缺失或互相矛盾 ⇒ invalid（禁止采纳）；
//   - 网络档以宿主下发的 network 为准，invalid 时按「不受限」呈现（宁严）；扫描失败不致 invalid；
//   - approvalArgsText：行内摘要带脚本名，不受限网络加醒目后缀（与卡内同源）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalArgsText, parseCronTaskPreview } from "../../src/harness-panel.ts";
import { setLanguageRoot } from "../../src/copy.ts";

function script(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "fetch.sh", interpreter: "bash", args: [], timeout: 60,
    write_dirs: ["inbox"], net_hosts: ["api.example.com"], network: "outbound_unrestricted",
    explanation: "拉取合成数据", scan: { status: "ok", hits: [] }, body: "echo hi\n", ...over,
  };
}
function preview(s: unknown, extra: Record<string, unknown> = {}) {
  return parseCronTaskPreview({ op: "create", id: "t1", at: "09:00", executor: "script", script: s, ...extra });
}

test("完整载荷：不 invalid，网络档取宿主值", () => {
  const p = preview(script());
  assert.equal(p?.script?.invalid, false);
  assert.equal(p?.script?.network, "outbound_unrestricted");
  const off = preview(script({ net_hosts: [], network: "offline" }));
  assert.equal(off?.script?.invalid, false);
  assert.equal(off?.script?.network, "offline");
});

for (const [label, over] of [
  ["缺 write_dirs", { write_dirs: undefined }],
  ["缺 net_hosts", { net_hosts: undefined }],
  ["缺 network", { network: undefined }],
  ["缺正文", { body: undefined }],
  ["缺脚本名", { name: "" }],
  ["offline 却有主机", { network: "offline" }],
  ["不受限却无主机", { net_hosts: [] }],
  ["超时越界", { timeout: 0 }],
] as const) {
  test(`${label} ⇒ invalid 且网络按不受限呈现`, () => {
    const p = preview(script(over as Record<string, unknown>));
    assert.equal(p?.script?.invalid, true);
    assert.equal(p?.script?.network, "outbound_unrestricted");
  });
}

test("script 缺失但 executor=script ⇒ invalid", () => {
  assert.equal(preview(undefined)?.script?.invalid, true);
});

test("扫描失败或缺失只是提示，不 invalid", () => {
  assert.equal(preview(script({ scan: { status: "failed" } }))?.script?.invalid, false);
  assert.equal(preview(script({ scan: undefined }))?.script?.scan.status, "failed");
});

test("confirm_script 必须带 change；change 与能力不一致 ⇒ invalid", () => {
  const c = (ch: unknown, s = script()) => parseCronTaskPreview({ op: "confirm_script", id: "t1", executor: "script", script: { ...s, change: ch } });
  assert.equal(parseCronTaskPreview({ op: "confirm_script", id: "t1", script: script() })?.script?.invalid, true);
  assert.equal(c({ kind: "expand", added_write_dirs: [], network_from: "offline", network_to: "outbound_unrestricted" })?.script?.invalid, false);
  assert.equal(c({ kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "outbound_unrestricted" })?.script?.invalid, false);
  // 收窄重确认：content 允许 不受限 → 离线（只收窄）；反向 离线 → 不受限 以 content 下发仍矛盾。
  const off = script({ net_hosts: [], network: "offline" });
  assert.equal(c({ kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "offline" }, off)?.script?.invalid, false);
  assert.equal(c({ kind: "content", added_write_dirs: [], network_from: "offline", network_to: "outbound_unrestricted" })?.script?.invalid, true);
  assert.equal(c({ kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "offline" })?.script?.invalid, true);
  assert.equal(c({ kind: "content", added_write_dirs: ["x"], network_from: "outbound_unrestricted", network_to: "offline" }, off)?.script?.invalid, true);
  assert.equal(c({ kind: "content", added_write_dirs: ["x"], network_from: "outbound_unrestricted", network_to: "outbound_unrestricted" })?.script?.invalid, true);
  assert.equal(c({ kind: "expand", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "outbound_unrestricted" })?.script?.invalid, true);
  assert.equal(c({ kind: "expand", added_write_dirs: [], network_from: "offline", network_to: "offline" }, script({ net_hosts: [], network: "offline" }))?.script?.invalid, true);
  assert.equal(c({ kind: "expand", added_write_dirs: ["a"], network_from: "offline", network_to: "offline" })?.script?.invalid, true);
});

test("行内摘要：脚本名 + 不受限后缀（zh/en），离线无后缀", () => {
  for (const [lang, word] of [["zh", "联网不受限"], ["en", "network unrestricted"]] as const) {
    setLanguageRoot(() => ({ lang }));
    try {
      assert.equal(approvalArgsText({ cronTask: preview(script()) }), `t1 09:00 fetch.sh · ${word}`);
      assert.equal(approvalArgsText({ cronTask: preview(script({ net_hosts: [], network: "offline" })) }), "t1 09:00 fetch.sh");
    } finally { setLanguageRoot(undefined); }
  }
});

test("非脚本任务不带 script 字段（既有预览不受影响）", () => {
  assert.equal(parseCronTaskPreview({ op: "create", id: "a", at: "09:00", prompt: "x" })?.script, undefined);
});
