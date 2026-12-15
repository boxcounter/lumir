// node --test scripts/gen-lumir-skill.test.mjs
// 生成器的确定性、--check 判红与豁免清单口径（fixture 全是合成内容，不读真实 vault / 配置）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  generate,
  check,
  exemptProblems,
  parseConfigKeys,
  parseSpec,
  SKILL_REL,
  PROTECTED_REL,
  EXEMPT_REL,
} from "./gen-lumir-skill.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "gen-lumir-skill.mjs");

function write(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-skill-gen-"));
  write(
    root,
    "docs/specs/config-reference.md",
    [
      "# ref",
      "## 1. 键值表",
      "| 键 | 类型 | 默认 | 取值范围 | 生效时机 | 真源 |",
      "|---|---|---|---|---|---|",
      "| `demo.size` | number | `15` | 闭区间 [1, 9] | 启动装载读一次 | x |",
      "| `demo.mode` | string 枚举 | `\"a\"` | `\"a\"` \\| `\"b\"` | 下一次生效 | x |",
      "不是表行的文字 | 也不会被收",
      "## 2. 解析",
      "| `ignored.key` | a | b | c | d | e |",
    ].join("\n"),
  );
  write(root, "openspec/specs/alpha/spec.md", "# alpha Specification\n\n## Purpose\n\n做 A 这件事。由 change `x` 归档并入（2026-01-01）。\n\n## Requirements\n\n### Requirement: 第一条\n\n正文\n\n### Requirement: 第二条\n");
  write(root, "openspec/specs/beta/spec.md", "# beta\n\n## Purpose\n\n内部指标。\n\n## Requirements\n\n### Requirement: B1\n");
  write(
    root,
    PROTECTED_REL,
    JSON.stringify([{ pattern: "demo.secret", reason: "只由用户输入", manual_entry: "设置面板" }], null, 2) + "\n",
  );
  write(root, EXEMPT_REL, JSON.stringify({ beta: "内部指标，与用户无关" }, null, 2) + "\n");
  return root;
}

test("parseConfigKeys：只收 §1 的键行，转义竖线还原，§2 之后不收", () => {
  const rows = parseConfigKeys(fs.readFileSync(path.join(fixture(), "docs/specs/config-reference.md"), "utf8"));
  assert.deepEqual(
    rows.map((r) => r.key),
    ["demo.size", "demo.mode"],
  );
  assert.equal(rows[1].range, '`"a"` | `"b"`');
});

test("parseSpec：Purpose 去掉归档沿革句，Requirement 标题按序", () => {
  const spec = parseSpec(fs.readFileSync(path.join(fixture(), "openspec/specs/alpha/spec.md"), "utf8"));
  assert.equal(spec.purpose, "做 A 这件事。");
  assert.deepEqual(spec.requirements, ["第一条", "第二条"]);
});

test("generate：确定性（两次逐字一致），含功能段 / 键表 / 受保护节，豁免的 capability 不出现", () => {
  const root = fixture();
  const first = generate(root);
  assert.equal(generate(root), first);
  assert.match(first, /^---\nname: lumir\ndescription: .+\n---\n/);
  assert.ok(first.includes("\n### alpha\n"));
  assert.ok(!first.includes("### beta"));
  assert.ok(first.includes("| `demo.size` |"));
  assert.ok(first.includes("`demo.secret`：只由用户输入 入口：设置面板。"));
  assert.ok(!first.includes("ignored.key"));
});

test("--check：入库正文与生成输出一致才绿；漂移、缺文件、新增未豁免 capability 都判红", () => {
  const root = fixture();
  assert.ok(check(root).some((p) => p.includes("缺少")));
  fs.writeFileSync(path.join(root, SKILL_REL), generate(root));
  assert.deepEqual(check(root), []);

  // 漂移：真源变了没重新生成。
  write(root, "docs/specs/config-reference.md", fs.readFileSync(path.join(root, "docs/specs/config-reference.md"), "utf8").replace("[1, 9]", "[1, 10]"));
  assert.ok(check(root).some((p) => p.includes("不一致")));
  fs.writeFileSync(path.join(root, SKILL_REL), generate(root));
  assert.deepEqual(check(root), []);

  // 覆盖：新 capability 既没条目也没豁免。
  write(root, "openspec/specs/gamma/spec.md", "# g\n\n## Purpose\n\n新能力。\n");
  const problems = check(root);
  assert.ok(problems.some((p) => p.includes("capability 无条目且未豁免：gamma")), problems.join("\n"));
  // 重新生成后有段、绿；改成豁免（并重新生成）同样绿。
  fs.writeFileSync(path.join(root, SKILL_REL), generate(root));
  assert.deepEqual(check(root), []);
  write(root, EXEMPT_REL, JSON.stringify({ beta: "内部指标", gamma: "与用户无关" }));
  fs.writeFileSync(path.join(root, SKILL_REL), generate(root));
  assert.deepEqual(check(root), []);
});

test("豁免清单：指向不存在的 capability 或缺理由判红", () => {
  const root = fixture();
  write(root, EXEMPT_REL, JSON.stringify({ beta: "  ", ghost: "理由" }));
  const problems = exemptProblems(root);
  assert.ok(problems.some((p) => p.includes("缺理由：beta")));
  assert.ok(problems.some((p) => p.includes("不存在的 capability：ghost")));
});

test("CLI：--check 在漂移时退出码 1，生成后退出码 0", () => {
  const root = fixture();
  const red = spawnSync("node", [script, "--check", "--root", root], { encoding: "utf8" });
  assert.equal(red.status, 1);
  const gen = spawnSync("node", [script, "--root", root], { encoding: "utf8" });
  assert.equal(gen.status, 0, gen.stderr);
  const green = spawnSync("node", [script, "--check", "--root", root], { encoding: "utf8" });
  assert.equal(green.status, 0, green.stderr);
});

test("入库的真实正文与生成输出一致（仓内自检，等价于门禁第 10 条）", () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  assert.deepEqual(check(repo), []);
});
