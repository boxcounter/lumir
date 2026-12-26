// scripts/openspec-links.test.mjs —— 相对链接可达性判据（scripts/openspec-links.sh）的区分度测试
// （node:test，零新增依赖）。
//
// 与 openspec-archive.test.mjs 同址同跑法：判红/判绿跑真门禁——fixture 根里拷一份
// scripts/openspec-links.sh（它按自身位置定位仓根），不在测试里复制判据（REVIEW.md「同一语义两处真源」条）。
//
// 守的口径：OpenSpec change 的 spec delta（openspec/changes/**/specs/<cap>/spec.md）要求把 living spec 的
// requirement 整块复制（MODIFIED 是整块替换），正文里的相对链接照抄后落在比 living spec 深两层的目录。
// 本判据对 delta spec 的 requirement 正文（首个 `## ` 之后）按「自身位置或归档后落点 openspec/specs/<cap>/
// 任一可达」判绿；`## ` 之前的起草注记只按 delta 自身位置解析。反例逐条造「必须 FAIL」的输入实测判红。
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_GATE = path.join(HERE, 'openspec-links.sh');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lumir-openspec-links-'));
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(REAL_GATE, path.join(root, 'scripts', 'openspec-links.sh'));
  // 仓根级目标（living spec / delta 按落点可达）
  fs.mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/specs/table-reading.md'), '# 表格阅读合同');
  return root;
}

const linkGate = (root, env = process.env) => {
  try {
    const out = execFileSync('bash', [path.join(root, 'scripts', 'openspec-links.sh')], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: 0, output: out };
  } catch (err) {
    return { status: typeof err.status === 'number' ? err.status : 1, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
};

const write = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

const withFixture = (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

// living spec 的 requirement 正文带一条按 living spec 深度（3 层）写的相对链接。
const LIVING_REQ = '系统 SHALL 按 [合同](../../../docs/specs/table-reading.md) 呈现。';
const LIVING = `## Requirements

### Requirement: 表格阅读

${LIVING_REQ}

#### Scenario: 呈现

- **WHEN** 打开
- **THEN** 按合同呈现
`;

// delta spec 整块复制 living spec 的 requirement（链接逐字照抄）；`## ` 之前是起草注记（change 内部链接）。
const deltaSpec = (reqLine, preamble = '> 起草注记：机制见 [design.md](../../design.md)。') =>
  `# 增量规格

${preamble}

## MODIFIED Requirements

### Requirement: 表格阅读

${reqLine}

#### Scenario: 呈现

- **WHEN** 打开
- **THEN** 按合同呈现
`;

test('delta spec 整块复制的相对链接按归档后落点判绿；起草注记按 delta 自身位置判绿', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/specs/table-cap/spec.md', LIVING);
  write(root, 'openspec/changes/demo/design.md', '# 设计');
  write(root, 'openspec/changes/demo/specs/table-cap/spec.md', deltaSpec(LIVING_REQ));
  assert.equal(linkGate(root).status, 0, linkGate(root).output);
});

test('delta spec 里写错的相对链接（自身位置与落点都不可达）仍判红', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/specs/table-cap/spec.md', LIVING);
  write(root, 'openspec/changes/demo/design.md', '# 设计');
  write(root, 'openspec/changes/demo/specs/table-cap/spec.md', deltaSpec('系统 SHALL 按 [合同](../../../docs/specs/nonexistent.md) 呈现。'));
  const r = linkGate(root);
  assert.equal(r.status, 1, '两处都不可达必须判红');
  assert.match(r.output, /nonexistent\.md/);
});

test('起草注记的 change 内部链接只按 delta 自身位置解析（design.md 缺失即判红）', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/specs/table-cap/spec.md', LIVING);
  // 故意不写 design.md：起草注记的 ../../design.md 只按 delta 位置解析 ⇒ 判红。
  write(root, 'openspec/changes/demo/specs/table-cap/spec.md', deltaSpec(LIVING_REQ));
  const r = linkGate(root);
  assert.equal(r.status, 1, '起草注记缺失必须判红');
  assert.match(r.output, /design\.md/);
});

test('归档后：living spec 并入的链接仍可达，归档 delta 的逐字链接仍按落点判绿', (t) => {
  const root = withFixture(t);
  // 归档后 living spec 已并入 delta（同一份 requirement + 同一链接）。
  write(root, 'openspec/specs/table-cap/spec.md', LIVING);
  // 归档 delta 仍保留逐字复制的链接；起草注记的 change 内部链接在归档目录里仍指向同目录文件。
  write(root, 'openspec/changes/archive/2026-12-11-demo/design.md', '# 设计');
  write(root, 'openspec/changes/archive/2026-12-11-demo/specs/table-cap/spec.md', deltaSpec(LIVING_REQ));
  assert.equal(linkGate(root).status, 0, linkGate(root).output);
});

// 真实编码反例：历史制品混有非 UTF-8 字节（GBK 全角分号 0xBC 0x9B），macOS 默认 UTF-8
// locale 下 awk 会 towc 崩溃；字节级处理后同一文件内非 UTF-8 字节之后的坏链仍被校验并判红。
test('非 UTF-8 字节按字节处理：同一文件内的坏链仍判红', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/specs/mix/spec.md', Buffer.concat([
    Buffer.from('# 标题\n\n系统按 [合同](./real.md) 呈现'),
    Buffer.from([0xbc, 0x9b]),
    Buffer.from('\n系统按 [缺失](./missing.md) 呈现。\n'),
  ]));
  write(root, 'openspec/specs/mix/real.md', '# 存在');
  const r = linkGate(root);
  assert.equal(r.status, 1, '坏链仍须判红（不能因编码问题放宽判据）');
  assert.match(r.output, /missing\.md/);
  assert.doesNotMatch(r.output, /real\.md/);
  assert.doesNotMatch(r.output, /multibyte conversion failure/, '提取器不得再崩溃');
});

// 反向必红（旧实现假绿的真实现场）：非 UTF-8 文件按排序靠前，旧实现在其上 towc 崩溃后
// 不再校验后续文件、误报 PASS；字节级处理后后续文件的坏链必须仍被判红。
test('非 UTF-8 文件之后的文件仍被校验（旧实现会假绿）', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/specs/aaa/spec.md', Buffer.concat([Buffer.from('# aaa\n\n注'), Buffer.from([0xbc, 0x9b]), Buffer.from('\n')]));
  write(root, 'openspec/specs/zzz/spec.md', '# zzz\n\n[缺失](./does-not-exist.md)\n');
  const r = linkGate(root);
  assert.equal(r.status, 1, '非 UTF-8 文件之后的坏链必须仍被判红');
  assert.match(r.output, /does-not-exist\.md/);
});

// 文件发现失败（openspec 目录缺失）必须让主检查退出非零，不能退化成「没有文件 → 判 PASS」。
test('文件发现失败（openspec 目录缺失）使主检查退出非零', (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const r = linkGate(root);
  assert.equal(r.status, 1, 'find 失败必须退出非零');
  assert.doesNotMatch(r.output, /PASS/);
});

// 不依赖执行用户是否能读取 mode 000；注入一个已输出部分结果后失败的提取器。
test('候选提取中断后不能拿部分结果通过', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/some dir/demo.md', '# x');
  const fake = path.join(root, 'scripts', 'awk');
  fs.writeFileSync(fake, '#!/bin/sh\nprintf "openspec/some dir/demo.md\\t1\\t#title\\t0\\n"\nexit 23\n', { mode: 0o700 });
  const r = linkGate(root, { ...process.env, PATH: `${path.dirname(fake)}:${process.env.PATH}` });
  assert.equal(r.status, 1);
  assert.match(r.output, /链接提取失败/);
  assert.doesNotMatch(r.output, /PASS/);
});

test('文件路径中的空格和方括号不改变输入集合', (t) => {
  const root = withFixture(t);
  write(root, 'openspec/a dir/[v1].md', '[目标](./target.md)');
  write(root, 'openspec/a dir/target.md', '# target');
  const r = linkGate(root);
  assert.equal(r.status, 0, r.output);
  assert.match(r.output, /校验 1 条/);
});
