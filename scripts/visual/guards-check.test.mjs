// scripts/visual/guards-check.test.mjs —— guards-check.mjs 的自测（挂在 scripts/gate.sh quick）。
// 每条「可解析」配同型的「必须解析不到」输入（REVIEW.md「断言等价于子串，没有区分度」条）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildIndex, checkSuite, guardsOf, resolveGuard } from "./guards-check.mjs";

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-guards-"));
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), c);
  }
  return dir;
}

const BASE = {
  "openspec/specs/toc-outline/spec.md": "# toc\n\n### Requirement: 大纲浮层\n\n正文\n",
  "openspec/changes/add-x/specs/toc-outline/spec.md": "## ADDED Requirements\n\n### Requirement: 新需求\n",
  "openspec/changes/archive/2026-01-01-old/specs/toc-outline/spec.md": "### Requirement: 已归档的旧需求\n",
  "docs/specs/lists.md": "# 列表\n\n### L1 — 项内段落行可见\n\n## 术语\n\n## 列表编号\n",
  "REVIEW.md": "## 一、假绿\n\n**1. 断言等价于子串，没有区分度**\n- 症状\n",
  "docs/adr/0012-editing-reveal-only.md": "# ADR\n",
};

test("可解析：living requirement、进行中 change 的 delta、docs/specs 编号与全标题、REVIEW 条目、ADR、带原因的 unmapped", () => {
  const ix = buildIndex(repo(BASE));
  for (const ref of [
    "openspec:toc-outline/大纲浮层",
    "openspec:toc-outline/新需求",
    "docs/specs/lists.md#L1",
    "docs/specs/lists.md#术语",
    "review:断言等价于子串，没有区分度",
    "adr:0012",
    "adr:0012#7",
    "unmapped:行为有价值但合同未写进任何 spec",
  ]) assert.equal(resolveGuard(ix, ref), null, ref);
});

test("必须解析不到：标题不全等、归档里的旧需求、capability 不存在、编号前缀不完整、REVIEW 条目改名、ADR 不存在、unmapped 无原因、未知形态", () => {
  const ix = buildIndex(repo(BASE));
  for (const ref of [
    "openspec:toc-outline/大纲",
    "openspec:toc-outline/已归档的旧需求",
    "openspec:no-such/大纲浮层",
    "docs/specs/lists.md#L",
    "docs/specs/nope.md#L1",
    "review:断言等价于子串",
    "adr:0099",
    "unmapped:",
    "unmapped:x",
    "docs/specs/lists.md#列",
    "m280",
  ]) assert.notEqual(resolveGuard(ix, ref), null, ref);
});

test("声明只认前 60 行内的 // Guards: 行，可多行", () => {
  const head = ['import x from "y";', "// Guards: adr:0012", "// Guards: review:断言等价于子串，没有区分度"].join("\n");
  assert.deepEqual(guardsOf(head), ["adr:0012", "review:断言等价于子串，没有区分度"]);
  const late = Array.from({ length: 60 }, () => "// filler").join("\n") + "\n// Guards: adr:0012";
  assert.deepEqual(guardsOf(late), []);
});

test("整库检查：缺声明与解析失败都判红；unmapped 只列出不判红", () => {
  const dir = repo({
    ...BASE,
    "tests/visual/scenes/a.spec.ts": "// Guards: openspec:toc-outline/大纲浮层\n",
    "tests/visual/scenes/b.spec.ts": "// 没有声明\n",
    "tests/visual/scenes/c.spec.ts": "// Guards: openspec:toc-outline/改名后的需求\n",
    "tests/visual/scenes/d.spec.ts": "// Guards: unmapped:合同未写进任何 living spec\n",
    "tests/visual/scenes/helper.ts": "// 辅助模块不要求声明\n",
  });
  const r = checkSuite(dir);
  assert.equal(r.specs, 4);
  assert.deepEqual(r.missing, ["b.spec.ts"]);
  assert.equal(r.broken.length, 1);
  assert.match(r.broken[0], /^c\.spec\.ts/);
  assert.deepEqual(r.unmapped, ["d.spec.ts: unmapped:合同未写进任何 living spec"]);
});
