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
  generateFiles,
  check,
  write,
  exemptProblems,
  indexProblems,
  parseConfigKeys,
  parseSpec,
  stripNoise,
  editability,
  SKILL_DIR_REL,
  EXEMPT_REL,
  CAPABILITIES_REL,
  SKILL_MAX_LINES,
} from "./gen-lumir-skill.mjs";
import { writeSkillSources } from "./gen-lumir-skill.fixture.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "gen-lumir-skill.mjs");

function put(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function fixture(opts = { exempt: { beta: "内部指标，与用户无关" } }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-skill-gen-"));
  writeSkillSources(root, opts);
  return root;
}

test("parseConfigKeys：只收 §1 的键行，转义竖线还原，§2 之后不收", () => {
  const rows = parseConfigKeys(fs.readFileSync(path.join(fixture(), "docs/specs/config-reference.md"), "utf8"));
  assert.deepEqual(rows.map((r) => r.key), ["demo.size", "demo.mode", "demo.secret", "demo.sym", "demo.ptr"]);
  assert.equal(rows[1].range, '`"a"` | `"b"`');
});

test("parseSpec：Purpose 去掉归档沿革句，Requirement 标题按序", () => {
  const spec = parseSpec(fs.readFileSync(path.join(fixture(), "openspec/specs/alpha/spec.md"), "utf8"));
  assert.equal(spec.purpose, "做 A 这件事。");
  assert.deepEqual(spec.requirements, ["第一条"]);
});

test("stripNoise：去代码行号 / M 编号 / ADR / 归档沿革，保留用户可感知的行为", () => {
  assert.equal(stripNoise("启动时恢复（`lib.rs:880`）；回写（`commands.rs:731` 的 `remember`）"), "启动时恢复；回写");
  assert.equal(stripNoise("见 `config.rs` 的 `provider_id_valid` / `RESERVED_PROVIDER_ID`"), "见");
  assert.equal(stripNoise("方言取 `chat_completions` 或 `anthropic_messages`"), "方言取 `chat_completions` 或 `anthropic_messages`", "没有文件名锚时不按下划线形状删符号");
  assert.equal(stripNoise("默认 760（M247 新增），区间 [760, 1200]。"), "默认 760，区间 [760, 1200]。");
  assert.equal(stripNoise("按文件类型选模式（ADR 0002 §2）。由 change `x` 归档并入（2026-09-05）。"), "按文件类型选模式。");
  assert.equal(stripNoise("**无可插入文本时是空操作**"), "无可插入文本时是空操作");
});

test("clip：默认值 `15` 保留，整格只剩源码符号的「生效时机」格记 —", () => {
  const root = fixture();
  const config = generateFiles(root)["references/config.md"];
  assert.ok(config.includes("| number | `15` |"));
  assert.ok(config.includes("| `demo.sym` | string | `\"x\"` | y | — | 仅手工 |"), config);
});

test("clip：去噪后整格为空的格写 —，不留空", () => {
  const config = generateFiles(fixture())["references/config.md"];
  assert.ok(config.includes("| `demo.ptr` | string | `\"y\"` | z | — | 仅手工 |"), config);
  assert.ok(!/\|\s{2,}\|/.test(config) && !config.includes("|  |"), "不得出现空格子");
});

test("editability：受保护 / AI 可改 / 仅手工", () => {
  const writable = [{ pattern: "demo.size" }, { pattern: "keys.**" }];
  const prot = [{ pattern: "demo.secret" }];
  assert.equal(editability("demo.size", writable, prot), "AI 可改");
  assert.equal(editability("keys", writable, prot), "仅手工");
  assert.equal(editability("keys.Cmd-s", writable, prot), "AI 可改");
  assert.equal(editability("demo.secret", writable, prot), "受保护（只能手工改）");
});

test("generateFiles：确定性；SKILL.md 是短路由，references 三份各司其职，豁免的 capability 不出现", () => {
  const root = fixture();
  const first = generateFiles(root);
  assert.deepEqual(generateFiles(root), first);
  assert.deepEqual(Object.keys(first), ["SKILL.md", "references/features.md", "references/config.md", "references/keys.md"]);
  const skill = first["SKILL.md"];
  assert.match(skill, /^---\nname: lumir\ndescription: .+\n---\n/);
  assert.ok(skill.includes("- alpha：能力 alpha。触发：自动"));
  assert.ok(!skill.includes("beta"));
  assert.ok(skill.includes("references/keys.md") && skill.includes("references/config.md") && skill.includes("references/features.md"));
  assert.ok(skill.split("\n").length < SKILL_MAX_LINES);
  assert.ok(first["references/features.md"].includes("### alpha\n\n做 A 这件事。"));
  assert.ok(!first["references/features.md"].includes("Requirement") && !first["references/features.md"].includes("第一条"));
  const config = first["references/config.md"];
  assert.ok(config.includes("| `demo.size` | number | `15` | 闭区间 [1, 9] | 启动装载读一次 | AI 可改 |"), config);
  assert.ok(config.includes("| `demo.secret` |") && config.includes("受保护（只能手工改）"));
  assert.ok(skill.includes("- `demo.secret`：只由用户输入 入口：设置面板。"), skill);
  assert.ok(!config.includes("## 受保护配置"));
  assert.ok(!config.includes("ignored.key") && !config.includes("demo.rs:12"));
  const keys = first["references/keys.md"];
  assert.ok(keys.includes("| `document.save` | `Cmd-s` | 保存文件 |"));
  assert.ok(keys.includes("| `editor.cursor-down` | `Ctrl-n` `ArrowDown` | 下移一行 |"), keys);
  assert.ok(keys.includes("`tab.goto-1` … `tab.goto-2` | Cmd-1 Cmd-2 | 跳到第 N 个标签 |") || keys.includes("tab.goto-1"), keys);
  assert.ok(keys.includes("| `view.toggle-demo` | （无默认键位） | 切换演示 |"));
});

test("--check：全部文件与生成输出一致才绿；漂移、缺文件、多余文件、新增未豁免 capability 都判红", () => {
  const root = fixture();
  assert.ok(check(root).some((p) => p.includes("缺少")));
  write(root);
  assert.deepEqual(check(root), []);
  const base = path.join(root, SKILL_DIR_REL);

  // 任一 reference 漂移都红（不只 SKILL.md）。
  for (const rel of ["SKILL.md", "references/features.md", "references/config.md", "references/keys.md"]) {
    const file = path.join(base, rel);
    const orig = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, orig + "手改\n");
    assert.ok(check(root).some((p) => p.includes(rel) && p.includes("不一致")), rel);
    fs.writeFileSync(file, orig);
    assert.deepEqual(check(root), []);
  }
  // 缺一个 reference、多一个 reference。
  fs.rmSync(path.join(base, "references/keys.md"));
  assert.ok(check(root).some((p) => p.includes("缺少") && p.includes("keys.md")));
  write(root);
  put(root, SKILL_DIR_REL + "/references/stale.md", "x");
  assert.ok(check(root).some((p) => p.includes("多余文件") && p.includes("stale.md")));
  write(root);
  assert.ok(!fs.existsSync(path.join(base, "references/stale.md")), "重新生成清掉多余文件");
  assert.deepEqual(check(root), []);

  // 真源漂移：改键位源后未重新生成。
  const keysTs = path.join(root, "src/keys.ts");
  fs.writeFileSync(keysTs, fs.readFileSync(keysTs, "utf8").replace("Cmd-s", "Cmd-w"));
  assert.ok(check(root).some((p) => p.includes("keys.md") && p.includes("不一致")));
  write(root);
  assert.deepEqual(check(root), []);

  // 覆盖：新 capability 既没索引行也没豁免。
  put(root, "openspec/specs/gamma/spec.md", "# g\n\n## Purpose\n\n新能力。\n");
  assert.ok(check(root).some((p) => p.includes("capability 无条目且未豁免：gamma")), check(root).join("\n"));
  put(root, EXEMPT_REL, JSON.stringify({ beta: "内部指标", gamma: "与用户无关" }));
  write(root);
  assert.deepEqual(check(root), []);
});

test("SKILL.md 超行数 / 体积硬上限判红（路由必须保持短）", () => {
  const huge = "很长的能力描述".repeat(2000);
  const root = fixture({ caps: { alpha: "A。" }, exempt: {} });
  put(root, CAPABILITIES_REL, JSON.stringify({ alpha: huge }));
  write(root);
  assert.ok(check(root).some((p) => p.includes("SKILL.md 体积超过硬上限")), check(root).join("\n"));
});

test("豁免清单 / 能力索引：指向不存在的 capability 或缺理由判红", () => {
  const root = fixture();
  put(root, EXEMPT_REL, JSON.stringify({ beta: "  ", ghost: "理由" }));
  const problems = exemptProblems(root);
  assert.ok(problems.some((p) => p.includes("缺理由：beta")));
  assert.ok(problems.some((p) => p.includes("不存在的 capability：ghost")));
  put(root, CAPABILITIES_REL, JSON.stringify({ alpha: "x", ghost: "y", beta: "z" }));
  put(root, EXEMPT_REL, JSON.stringify({ beta: "理由" }));
  const idx = indexProblems(root);
  assert.ok(idx.some((p) => p.includes("能力索引指向不存在的 capability：ghost")));
  assert.ok(idx.some((p) => p.includes("已被豁免：beta")));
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

test("入库的真实目录与生成输出一致（仓内自检，等价于门禁第 10 条）；SKILL.md 目标 50–100 行", () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  assert.deepEqual(check(repo), []);
  const lines = generateFiles(repo)["SKILL.md"].split("\n").length;
  assert.ok(lines >= 50 && lines <= 100, "SKILL.md 行数 " + lines);
});
