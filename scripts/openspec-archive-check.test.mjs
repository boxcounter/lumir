// scripts/openspec-archive-check.test.mjs —— 归档对账判据的区分度测试（node:test，零新增依赖）。
//
// 为什么与脚本同址（而不是 tests/unit/）：它守的是门禁脚本自己的判据（不进常驻门禁——判据本身已在 docs-check 里当门禁用）：
//   node --test scripts/openspec-archive-check.test.mjs
//
// 纪律（REVIEW.md「断言等价于子串，没有区分度」条）：每个放行断言都配一个必须 FAIL 的输入——
// 真丢段与整段改写只差是否有替代段落，两条都断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import { checkDelta, parseRenames, parseSpec, taskProgress, prepareChange, expandPatch, nodeRecord, listActiveChanges } from './openspec-archive-check.mjs';

const LIVING = `# demo Specification

## Requirements

### Requirement: 演示条

第一段：系统 SHALL 做甲。

第二段：系统 SHALL 做乙；MUST NOT 做丙。这一段的长度足够长，用来测试是否被静默删除。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;

const HEAD = `# demo 增量规格

## MODIFIED Requirements

### Requirement: 演示条

`;

const silentDrops = (result) => result.problems.filter((p) => p.kind === 'silent-drop');

test('整段丢失（无替代）⇒ 报出该段', () => {
  const delta = `${HEAD}第一段：系统 SHALL 做甲。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  const drops = silentDrops(checkDelta(delta, LIVING));
  assert.equal(drops.length, 1);
  assert.match(drops[0].paragraph, /第二段：系统 SHALL 做乙/);
});

test('整段改写（1:1 替换）⇒ 放行（改写是 delta 里可见的改动）', () => {
  const delta = `${HEAD}第一段：系统 SHALL 做甲。

第二段：系统 SHALL 做乙；MUST NOT 做丙。这一段的长度足够长，用来测试是否被静默删除。（改写版。）

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  assert.equal(silentDrops(checkDelta(delta, LIVING)).length, 0);
});

test('丢一段 + 相邻段被改写（删 2 增 1）⇒ 落单的那段报出', () => {
  const delta = `${HEAD}第一段：系统 SHALL 做甲（改写版）。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  const drops = silentDrops(checkDelta(delta, LIVING));
  assert.equal(drops.length, 1);
  assert.match(drops[0].paragraph, /第二段/);
});

test('声明行认领后放行，且认领被单独记账', () => {
  const delta = `# demo 增量规格

> 归档对账声明：删除「第二段：系统 SHALL 做乙」

## MODIFIED Requirements

### Requirement: 演示条

第一段：系统 SHALL 做甲。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  const result = checkDelta(delta, LIVING);
  assert.equal(silentDrops(result).length, 0);
  assert.equal(result.declaredDrops.length, 1);
});

test('声明片段写错 ⇒ 照旧报红（只可能假红、不可能假绿）', () => {
  const delta = `# demo 增量规格

> 归档对账声明：删除「第二段：系统 SHALL 做戊（错片段）」

## MODIFIED Requirements

### Requirement: 演示条

第一段：系统 SHALL 做甲。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  assert.equal(silentDrops(checkDelta(delta, LIVING)).length, 1);
});

test('场景整块丢失（标题 + 内容）⇒ 两段都报出', () => {
  const delta = `${HEAD}第一段：系统 SHALL 做甲。

第二段：系统 SHALL 做乙；MUST NOT 做丙。这一段的长度足够长，用来测试是否被静默删除。

第三段：系统 SHALL 做丁。
`;
  const drops = silentDrops(checkDelta(delta, LIVING));
  assert.equal(drops.length, 2);
  assert.ok(drops.some((p) => p.paragraph === '#### Scenario: 场景甲'));
  assert.ok(drops.some((p) => p.paragraph.startsWith('- **WHEN** 发生甲')));
});

test('ADDED 与 living 同名 ⇒ 报出覆盖风险', () => {
  const delta = `# demo 增量规格

## ADDED Requirements

### Requirement: 演示条

新正文 SHALL 覆盖旧正文。

#### Scenario: 场景乙

- **WHEN** 发生乙
- **THEN** 得到乙结果
`;
  const problems = checkDelta(delta, LIVING).problems.map((p) => p.kind);
  assert.deepEqual(problems, ['added-exists']);
});

test('MODIFIED / REMOVED 指向不存在的 requirement ⇒ 报出', () => {
  const delta = `# demo 增量规格

## MODIFIED Requirements

### Requirement: 不存在的条

正文 SHALL 存在。

#### Scenario: 场景丙

- **WHEN** 发生丙
- **THEN** 得到丙结果

## REMOVED Requirements

### Requirement: 也不存在的条

整条移除。
`;
  const kinds = checkDelta(delta, LIVING).problems.map((p) => p.kind);
  assert.deepEqual(kinds.sort(), ['modified-missing', 'removed-missing']);
});

test('delta 的 requirement 归属按 ## 段解析（ADDED 不参与对账）', () => {
  const delta = `# demo 增量规格

## ADDED Requirements

### Requirement: 新条

正文 SHALL 说话。

#### Scenario: 场景丁

- **WHEN** 发生丁
- **THEN** 得到丁结果

## MODIFIED Requirements

### Requirement: 演示条

第一段：系统 SHALL 做甲。

第二段：系统 SHALL 做乙；MUST NOT 做丙。这一段的长度足够长，用来测试是否被静默删除。

第三段：系统 SHALL 做丁。

#### Scenario: 场景甲

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;
  const sections = parseSpec(delta).map((b) => `${b.section}:${b.name}`);
  assert.deepEqual(sections, ['ADDED:新条', 'MODIFIED:演示条']);
  const result = checkDelta(delta, LIVING);
  assert.equal(result.checked, 1);
  assert.equal(result.problems.length, 0);
});

// --- RENAMED 桥接：RENAMED 腾名 → REMOVED 临时名 → ADDED 原名（给 requirement 的场景换名的唯一写法） ---

const bridge = ({ added, declare = '', removed = '临时名', renamedFrom = '演示条' }) => `# demo 增量规格
${declare}
## RENAMED Requirements

- FROM: \`### Requirement: ${renamedFrom}\`
- TO: \`### Requirement: 临时名\`

## REMOVED Requirements

### Requirement: ${removed}

## ADDED Requirements

${added}`;

const BRIDGE_FULL = `### Requirement: 演示条

第一段：系统 SHALL 做甲。

第二段：系统 SHALL 做乙；MUST NOT 做丙。这一段的长度足够长，用来测试是否被静默删除。

第三段：系统 SHALL 做丁。

#### Scenario: 换了名的场景

- **WHEN** 发生甲
- **THEN** 得到甲结果
`;

test('桥接：RENAMED 腾名 + REMOVED 临时名 + ADDED 原名，场景改名其余逐字 ⇒ 放行，且按整块替换计账', () => {
  const result = checkDelta(bridge({ added: BRIDGE_FULL }), LIVING);
  assert.deepEqual(result.problems, []);
  assert.equal(result.checked, 1);
  assert.ok(result.rewrites.some((r) => /场景甲/.test(r.dropped) && /换了名的场景/.test(r.added)));
});

test('桥接：ADDED 块少抄一段 ⇒ 静默丢段照报（与 MODIFIED 同一判据）；声明认领后放行', () => {
  const short = BRIDGE_FULL.replace('第三段：系统 SHALL 做丁。\n\n', '');
  const bad = silentDrops(checkDelta(bridge({ added: short }), LIVING));
  assert.equal(bad.length, 1);
  assert.match(bad[0].paragraph, /第三段：系统 SHALL 做丁/);
  const ok = checkDelta(bridge({ added: short, declare: '\n> 归档对账声明：删除「第三段：系统 SHALL 做丁」\n' }), LIVING);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.declaredDrops.length, 1);
});

test('桥接的区分度：没有 RENAMED 腾名时，同名 ADDED 与指向临时名的 REMOVED 仍然报红', () => {
  const noRename = `# demo 增量规格

## REMOVED Requirements

### Requirement: 临时名

## ADDED Requirements

${BRIDGE_FULL}`;
  const kinds = checkDelta(noRename, LIVING).problems.map((p) => p.kind).sort();
  assert.deepEqual(kinds, ['added-exists', 'removed-missing']);
});

test('桥接：REMOVED 指向的不是 RENAMED 的 TO 名 ⇒ 仍报 removed-missing；RENAMED 的 FROM 不存在 ⇒ renamed-missing', () => {
  const wrongRemoved = checkDelta(bridge({ added: BRIDGE_FULL, removed: '另一个不存在的条' }), LIVING).problems.map((p) => p.kind);
  assert.deepEqual(wrongRemoved, ['removed-missing']);
  const ghost = checkDelta(bridge({ added: BRIDGE_FULL, renamedFrom: '不存在的条' }), LIVING).problems.map((p) => p.kind).sort();
  // FROM 不存在 ⇒ 没有 ADDED 回来的那一对，REMOVED 临时名也不再放行
  assert.deepEqual(ghost, ['added-exists', 'removed-missing', 'renamed-missing']);
});

test('桥接收窄：RENAMED + REMOVED 但没有 ADDED 回来 ⇒ 真删除，报 removed-missing（去掉收窄则会被放行）', () => {
  const noAdd = `# demo 增量规格

## RENAMED Requirements

- FROM: \`### Requirement: 演示条\`
- TO: \`### Requirement: 临时名\`

## REMOVED Requirements

### Requirement: 临时名
`;
  const kinds = checkDelta(noAdd, LIVING).problems.map((p) => p.kind);
  assert.deepEqual(kinds, ['removed-missing']);
});

test('桥接收窄：RENAMED 的 TO 撞 living 已有名 ⇒ 报 renamed-target-exists（归档会撞名）', () => {
  const living2 = `${LIVING}
### Requirement: 另一条

另一条 SHALL 存在。

#### Scenario: 场景戊

- **WHEN** 发生戊
- **THEN** 得到戊结果
`;
  const delta = `# demo 增量规格

## RENAMED Requirements

- FROM: \`### Requirement: 演示条\`
- TO: \`### Requirement: 另一条\`

## ADDED Requirements

${BRIDGE_FULL}`;
  const kinds = checkDelta(delta, living2).problems.map((p) => p.kind);
  assert.deepEqual(kinds, ['renamed-target-exists']);
  // 对照：TO 是 living 里没有的临时名时同一结构放行
  assert.deepEqual(checkDelta(bridge({ added: BRIDGE_FULL }), living2).problems, []);
});

test('parseRenames 只认 RENAMED 段里的 FROM / TO 对', () => {
  const text = bridge({ added: BRIDGE_FULL }) + '\n- FROM: `### Requirement: 乙`\n- TO: `### Requirement: 丙`\n';
  assert.deepEqual(parseRenames(bridge({ added: BRIDGE_FULL })), [{ from: '演示条', to: '临时名' }]);
  // ADDED 段末尾的 FROM / TO 文字不是 RENAMED
  assert.deepEqual(parseRenames(text), [{ from: '演示条', to: '临时名' }]);
});

// --- 活跃目录与节点记录 ---

const DONE_TASKS = '# 任务\n\n## 1. 实现\n\n- [x] 1.1 甲\n- [x] 1.2 乙\n';
const OPEN_TASKS = '# 任务\n\n## 1. 实现\n\n- [x] 1.1 甲\n- [ ] 1.2 乙\n';
test('队列：零任务项 ⇒ 不判完成（空真不放行）', () => {
  assert.equal(taskProgress('# 任务\n\n## 1. 实现\n\n只有说明文字。\n').complete, false);
});

test('队列：`- [ ]（…）` 无空格写法算未勾（不让未完成漏数成完成）', () => {
  assert.deepEqual(taskProgress('- [x] 1.1 甲\n- [ ]（归档时执行）1.2 乙\n'), { total: 2, done: 1, open: 1, complete: false });
});

test('活跃面按位置判：archive/ 下的撤回件不进活跃面，活跃 id 含 withdrawn 字样照判', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lumir-archive-queue-'));
  try {
    for (const dir of ['alpha', 'withdrawn-looking-id', 'archive/2026-09-17-withdrawn-old']) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.writeFileSync(path.join(root, dir, 'tasks.md'), DONE_TASKS);
    }
    fs.writeFileSync(path.join(root, 'README.md'), '不是 change 目录\n');
    const active = listActiveChanges(root);
    assert.deepEqual(active, ['alpha', 'withdrawn-looking-id']);
    assert.deepEqual(active.filter(id => taskProgress(fs.readFileSync(path.join(root, id, 'tasks.md'), 'utf8')).complete), active);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('短补丁逐字保留其余段落和场景，多处修改不级联', () => {
  const delta = expandPatch(LIVING, [
    { requirement: '演示条', before: '做甲', after: '做丁' },
    { requirement: '演示条', before: '做丁', after: '做戊' },
    { requirement: '演示条', before: '得到甲结果', after: '得到乙结果' },
  ]);
  assert.equal(delta, '## MODIFIED Requirements\n\n' + LIVING.slice(LIVING.indexOf('### Requirement:')).replace('做丁', '做戊').replace('做甲', '做丁').replace('得到甲结果', '得到乙结果'));
  assert.deepEqual(checkDelta(delta, LIVING).problems, []);
});

test('原文过期、歧义、重叠、越界、需求重名都拒绝', () => {
  const edit = before => ({ requirement: '演示条', before, after: '替换' });
  assert.throws(() => expandPatch(LIVING, [edit('不存在')]), /原文/);
  assert.throws(() => expandPatch(LIVING, [edit('SHALL')]), /不唯一/);
  assert.throws(() => expandPatch(LIVING, [edit('做甲'), edit('做甲。')]), /重叠/);
  assert.throws(() => expandPatch(LIVING, [{ ...edit('做甲'), after: '\n## ADDED Requirements' }]), /跨需求/);
  assert.throws(() => expandPatch(LIVING + LIVING, [edit('做甲')]), /重名/);
});

test('轻流程：免增量不得夹带文件；写增量也不可 ADDED；全流程仍可新增', t => {
  const { root, put } = fixture(t);
  put('.openspec.yaml', 'skip_specs: true\n');
  assert.equal(prepareChange(root, 'demo').skip, true);
  put('proposal.md', 'Flow: light\n## ADDED Requirements\n### Requirement: 新增');
  assert.throws(() => prepareChange(root, 'demo'), /ADDED/);
  put('proposal.md', 'Flow: light');
  put('specs/a/b/spec.md', '## added Requirements\n### Requirement: 新增');
  assert.throws(() => prepareChange(root, 'demo'), /不得携带/);
  put('.openspec.yaml', 'schema: spec-driven');
  assert.throws(() => prepareChange(root, 'demo'), /ADDED/);
  put('proposal.md', '# 全流程');
  assert.equal(prepareChange(root, 'demo').deltas.length, 1);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-flow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, text) => {
    const file = path.join(root, 'openspec/changes/demo', rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  put('proposal.md', '# 小修\nFlow: light\n');
  return { root, put };
}

test('增量须展开，基线漂移须重审，拒绝覆盖手写和静默丢段', t => {
  const { root, put } = fixture(t);
  const patch = (before, after) => put('specs/demo/patch.json', JSON.stringify([{ requirement: '演示条', before, after }]));
  const living = text => put('../../specs/demo/spec.md', text);
  living(LIVING);
  patch('做甲', '做己');
  assert.throws(() => prepareChange(root, 'demo'), /--expand/);
  prepareChange(root, 'demo', true);
  assert.equal(prepareChange(root, 'demo').deltas[0].result.checked, 1);
  living(LIVING.replace('做丁', '做庚'));
  assert.throws(() => prepareChange(root, 'demo'), /--expand/);
  patch(LIVING.split('\n')[8], '');
  assert.throws(() => prepareChange(root, 'demo', true), /对账失败/);
  put('specs/demo/spec.md', HEAD);
  assert.throws(() => prepareChange(root, 'demo', true), /不覆盖手写/);
});

test('节点记录不将任务完成当成评审、发布、门禁或真机通过', () => {
  const record = nodeRecord(DONE_TASKS, 'deadbeef', true);
  assert.match(record, /archived deadbeef PASS/);
  assert.match(record, /tasks 2\/2 完成/);
  assert.match(record, /released 待核版本.*machine PASS 待核.*native PASS 待核/);
  assert.match(nodeRecord(OPEN_TASKS, null, true), /tasks 1\/2 待核/);
});

test('真实审计入口无 backlog：全勾列队、未全勾不列、缺任务失败，--change 支持免增量', t => {
  const { root, put } = fixture(t);
  put('.openspec.yaml', 'skip_specs: true\n');
  put('tasks.md', DONE_TASKS);
  put('../open/proposal.md', '# 开发中');
  put('../open/tasks.md', OPEN_TASKS);
  put('../open/.openspec.yaml', 'skip_specs: true\n');
  const file = path.join(root, 'scripts/openspec-archive-check.mjs');
  fs.mkdirSync(path.dirname(file));
  fs.copyFileSync(new URL('./openspec-archive-check.mjs', import.meta.url), file);
  const run = (...args) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /归档队列（tasks 全勾）：demo$/m);
  assert.equal(run('--change', 'demo').status, 0);
  put('../missing/proposal.md', '# 缺任务');
  assert.equal(run().status, 1);
  assert.match(run().stdout, /missing.*tasks\.md/);
});

const MODIFIED = LIVING.slice(LIVING.indexOf('## Requirements')).replace('## Requirements', '## MODIFIED Requirements').replace('做甲', '做己');

for (const [name, delta] of [
  ['REMOVED', '## REMOVED Requirements\n### Requirement: 演示条'],
  ['RENAMED', '## RENAMED Requirements\n- FROM: `### Requirement: 演示条`\n- TO: `### Requirement: 改名`'],
  ['空文件', ''],
  ['空节', '## MODIFIED Requirements\n'],
  ['混合', MODIFIED + '\n## REMOVED Requirements\n- `### Requirement: 另一条`'],
]) {
  test(`轻流程拒绝 ${name}，接受现有条款修改`, t => {
    const { root, put } = fixture(t);
    put('../../specs/demo/spec.md', LIVING);
    put('specs/demo/spec.md', delta);
    assert.throws(() => prepareChange(root, 'demo'), /只允许/);
    put('specs/demo/spec.md', MODIFIED);
    assert.equal(prepareChange(root, 'demo').deltas[0].result.checked, 1);
  });
}

test('不同编辑新增的段落不抵消删除，连同上下文删除也拒绝', () => {
  const [a, b, d] = LIVING.split('\n\n').slice(3, 6);
  const edit = (before, after) => ({ requirement: '演示条', before, after });
  for (const deletion of [edit(b, ''), edit(b, '   '), edit(`${b}\n\n${d}`, d)]) {
    assert.throws(() => expandPatch(LIVING, [edit(a, `${a}\n\n无关 C`), deletion]), /删段/);
  }
});

test('相邻补丁分别跨同一原段两端，单独合法但不能组合删除整段', () => {
  const base = '## Requirements\n\n### Requirement: Guard\n\nA\n\nSystem MUST NOT remove this guard.\n\n#### Scenario: Base\n\n- Keep it.\n';
  const edit = (before, after) => ({ requirement: 'Guard', before, after });
  const left = edit('A\n\nSystem MUST NOT', 'A\n\nAn unrelated sentence.\n\n');
  const right = edit(' remove this guard.\n\n#### Scenario: Base', '\n\n#### Scenario: Base');
  assert.match(expandPatch(base, [left]), /remove this guard/);
  assert.match(expandPatch(base, [right]), /System MUST NOT/);
  for (const pair of [[left, right], [right, left]]) {
    assert.throws(() => expandPatch(base, pair), /跨段重叠/);
  }
  const separate = [edit('System', 'Service'), edit('guard.', 'rule.')];
  assert.match(expandPatch(base, separate), /Service MUST NOT remove this rule/);
});

test('删除声明不许混入补丁或完整增量正文', t => {
  const marker = '> 归档对账声明：删除「第一段：系统 SHALL 做甲。」';
  assert.throws(() => expandPatch(LIVING, [{ requirement: '演示条', before: '做甲', after: marker }]), /声明/);
  const { root, put } = fixture(t);
  put('../../specs/demo/spec.md', LIVING);
  put('specs/demo/spec.md', MODIFIED + marker);
  assert.ok(checkDelta(MODIFIED + marker, LIVING).problems.some(p => p.kind === 'inline-declaration'));
  assert.throws(() => prepareChange(root, 'demo'), /声明/);
});

// 在独立 git 历史里运行真 CLI。提交后改工作树不能改变审计结果。
function archivedFixture(t, write) {
  const { root, put } = fixture(t);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: root });
  const file = path.join(root, 'scripts/openspec-archive-check.mjs');
  fs.mkdirSync(path.dirname(file));
  fs.copyFileSync(new URL('./openspec-archive-check.mjs', import.meta.url), file);
  const archive = (rel, text) => put('../archive/2027-01-01-case/' + rel, text);
  const living = (text, cap = 'demo') => put(`../../specs/${cap}/spec.md`, text);
  const baseline = LIVING + '\n### Requirement: 保留条\n\n不能动。\n';
  git('init', '-q');
  living(baseline);
  git('add', '.'); git('commit', '-qm', 'before');
  archive('proposal.md', 'Flow: light');
  archive('tasks.md', DONE_TASKS);
  write({ archive, living, baseline });
  git('add', '.'); git('commit', '-qm', 'archive');
  archive('.openspec.yaml', 'skip_specs: true\n');
  return spawnSync(process.execPath, [file, '--archived', 'case'], { encoding: 'utf8' });
}

for (const [name, write, reason] of [
  ['未声明免增量', () => {}, /skip_specs/],
  ['仅有补丁', ({ archive }) => archive('specs/demo/patch.json', '[]'), /缺少生成/],
  ['伪造补丁产物', ({ archive, living, baseline }) => {
    archive('specs/demo/patch.json', JSON.stringify([{ requirement: '演示条', before: '做甲', after: '做乙' }]));
    archive('specs/demo/spec.md', '<!-- generated from patch.json -->\n' + MODIFIED);
    living(baseline.replace('做甲', '做己'));
  }, /展开不一致/],
  ['声明免增量却有规格', ({ archive }) => {
    archive('.openspec.yaml', 'skip_specs: true');
    archive('specs/demo/spec.md', MODIFIED);
  }, /不得携带/],
  ['免增量夹带新条款', ({ archive, living }) => {
    archive('.openspec.yaml', 'skip_specs: true');
    living(LIVING, 'other');
  }, /未声明/],
  ['同一能力无关条款被改', ({ archive, living, baseline }) => {
    archive('specs/demo/spec.md', MODIFIED);
    living(baseline.replace('做甲', '做己').replace('不能动', '被改写'));
  }, /保留条/],
  ['已修改条款被追加无关段落', ({ archive, living, baseline }) => {
    archive('specs/demo/spec.md', MODIFIED);
    living(baseline.replace('做甲', '做己').replace('得到甲结果', '得到甲结果\n\n未声明追加。'));
  }, /演示条/],
]) {
  test(`归档拒绝${name}`, t => {
    const result = archivedFixture(t, write);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, reason);
  });
}

test('归档接受提交声明的免增量和手写 Purpose', t => {
  const skip = archivedFixture(t, ({ archive }) => archive('.openspec.yaml', 'skip_specs: true'));
  assert.equal(skip.status, 0, skip.stdout);
  const changed = archivedFixture(t, ({ archive, living, baseline }) => {
    archive('specs/demo/spec.md', MODIFIED.replace('第一段', '\n第一段'));
    living(baseline.replace('做甲', '做己').replace('## Requirements', '## Purpose\n手写目的。\n\n## Requirements'));
  });
  assert.equal(changed.status, 0, changed.stdout);
});
