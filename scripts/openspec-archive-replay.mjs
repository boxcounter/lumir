// 手动回放，需完整 git 历史和与包装器一致的 CLI。工作目录为仓库根。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { expandPatch, parseSpec } from './openspec-archive-check.mjs';
import { archiveArgs } from './openspec-archive.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16e6 });
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
// 固定当次体检的最近 22 份带增量归档，含两次另改 Purpose 的提交。
const history = git('log', '--no-merges', '-22', '--format=@%H', '--name-only', '--diff-filter=A', '680a87f8a49a2b5eb1673c89346dc7517f19cb32', '--', 'openspec/changes/archive/*/specs/*/spec.md');
const commits = history.split('@').slice(1);
assert.equal(commits.length, 22);
let manual = 0;
const tmp = fs.mkdtempSync(path.resolve('.replay-'));
let count = 0, specs = 0;
try {
  for (const item of commits) {
    const [commit, ...files] = item.trim().split(/\n+/);
    const archive = files[0].split('/')[3];
    const id = archive.slice(11);
    const root = path.join(tmp, id);
    const active = `openspec/changes/${id}`;
    const expected = new Map();
    for (const file of files) {
      assert.equal(file.split('/')[3], archive);
      const rel = file.split('/').slice(4).join('/');
      const living = `openspec/${rel}`;
      const target = path.join(root, living);
      const after = git('show', `${commit}:${living}`);
      const before = git('ls-tree', `${commit}^`, '--', living) ? git('show', `${commit}^:${living}`) : '';
      if (before) put(target, before);
      expected.set(target, after);
      let delta = git('show', `${commit}:${file}`);
      for (const block of parseSpec(delta).filter(b => b.section === 'MODIFIED')) {
        const old = parseSpec(before).find(b => b.name === block.name);
        const a = old.lines.slice(1).join('\n').trimEnd();
        const b = block.lines.slice(1).join('\n').trimEnd();
        if (a === b) continue;
        let i = 0, j = 0;
        while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
        while (j < Math.min(a.length, b.length) - i && a.at(-1-j) === b.at(-1-j)) j++;
        // 仅保留变化区间及使原文唯一的上下文。
        while (i || j) {
          const s = a.slice(i, a.length-j);
          if (s.trim() && a.indexOf(s) === a.lastIndexOf(s)) break;
          i = Math.max(0, i-1); j = Math.max(0, j-1);
        }
        const patch = [{ requirement: block.name, before: a.slice(i, a.length-j), after: b.slice(i, b.length-j) }];
        const full = expandPatch(before, patch).split('\n').slice(2).join('\n').trimEnd();
        const original = block.lines.join('\n').trimEnd();
        assert.ok(delta.includes(original) && full === original, `展开不一致：${id}/${block.name}`);
        delta = delta.replace(original, () => full);
        count++;
      }
      put(path.join(root, active, rel), delta);
    }
    put(path.join(root, active, 'proposal.md'), git('show', `${commit}:openspec/changes/archive/${archive}/proposal.md`));
    const [cmd, ...args] = archiveArgs(id);
    execFileSync(cmd, args, { cwd: root, stdio: 'pipe' });
    for (const [file, after] of expected) {
      const actual = fs.readFileSync(file, 'utf8');
      // 这两个提交在 CLI 之外另写了 Purpose，绝不放宽 Requirements、标题或其他章节。
      const purpose = /^## Purpose\n[\s\S]*?(?=^## Requirements$)/m;
      if ((commit.startsWith('0931d0e82') && file.endsWith('/external-change-marks/spec.md')) ||
          (commit.startsWith('0f683ae75') && file.endsWith('/perf-measurement/spec.md'))) {
        assert.ok(actual.match(purpose) && after.match(purpose));
        assert.ok(actual.replace(purpose, '') === after.replace(purpose, ''), `非 Purpose 差异：${id}`);
        console.log(`独立手改 Purpose：${id}`);
        manual++;
      } else {
        assert.ok(actual === after, `全文差异：${file}`);
        specs++;
      }
    }
    console.log(id, expected.size, count);
  }
  assert.ok(commits.length - manual >= 20 && count > 0);
  console.log({ archives: commits.length, modified: count, exact: specs, manualPurpose: manual });
} finally {
  assert.equal(path.dirname(tmp), process.cwd());
  fs.rmSync(tmp, { recursive: true, force: true });
}
