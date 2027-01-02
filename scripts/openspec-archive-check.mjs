#!/usr/bin/env node
// scripts/openspec-archive-check.mjs — OpenSpec 归档对账：MODIFIED requirement 的静默丢段面
// + 从活跃目录生成归档队列与节点记录，核对轻流程及短补丁。
//
// 背景（finding 20261018-worker-m566）：`openspec archive`（1.12.0，无 dry-run / diff，`archive --help`
// 只有 --yes / --skip-specs / --no-validate / --json）对 MODIFIED requirement 的做法是**整块替换**——
// living spec 里该条 requirement 的正文与场景全被 delta 的同名块覆盖。于是 delta 少抄的段落会在归档时
// 静默消失，`validate --all --strict` 与 docs-check 都看不见（两者只看结构与链接，不看 requirement 段落
// 是否被截）。现场：add-harness-chat-completions-dialect 的「会话本地留存」漏抄一段 847 字符的既有正文，
// 归档后从 openspec/specs/harness/spec.md 消失，事后人工恢复。对账口径见
// docs/process/openspec-workflow.md「MODIFIED 是整块替换」节。
//
// 判据（段落级 diff，不是文本相似度打分）：把 living requirement 的段落与 delta 同名块按**逐字相等**
// 做最长公共子序列对齐，逐 gap 看「删」与「增」：
//   - gap 里删减段落被增补段落按相似度（字符 5-gram Dice ≥ 0.4）配对、或剩余的删增数目相等时按位置
//     1:1 配对 ⇒ 判「改写」：内容在 delta 里看得见，放行；
//   - 剩下的删减段落 = **静默删除**：delta 没有任何替代内容，归档会把它从 living spec 里抹掉 ⇒ 报红，
//     除非在 delta 文件首个 `## ` 之前用声明行显式认领：
//         > 归档对账声明：删除「<该段里 8 字以上的原样片段>」
//     一个声明行里的每个「…」片段只认领含该片段的段落（片段写错 ⇒ 照旧报红，只会假红不会假绿）。
//
// 两种模式：
//   1. 默认（门禁模式）：扫活跃 change（openspec/changes/*，不含 archive/）的每个 delta，对同名
//      living requirement 做上面的对账。挂在 scripts/docs-check.sh 里 ⇒ 本地 `gate.sh quick` 与 CI 的
//      docs-check.yml 同时继承同一份判据（REVIEW.md「同一语义两处真源」条）。
//   2. `--archived <change-id>`（事后审计）：在 git 里定位该 change 的归档提交 C，把 C^ 的 living spec
//      当快照、C 归档后的 living spec 当结果，逐条检查静默删除的段落是否真的丢了——归档当场还在的
//      报 INFO「已人工恢复」，当场丢了但当前 HEAD 已含的报 INFO「后续提交补回」，真丢了才报红
//      （findings 的 847 字符段现场就落在第一档：delta 漏抄、但归档提交里已恢复）。同时核对 delta
//      自身的段落是否完整落进了归档后的 living spec（CLI 少并 / 并错即报红）。
//
// RENAMED 桥接（2026-12-14，change rename-historical-scenarios-dec14）：给 requirement 的场景换名时，MODIFIED 与
// 「同名 REMOVED + ADDED」都过不了 1.12 的 validate，只能 RENAMED（腾名）→ REMOVED（临时名）→ ADDED（原名）。
// 本脚本把「ADDED 恰为本 delta 某条 RENAMED 的 FROM 名」当整块替换，与 MODIFIED 同一判据对账；REMOVED 临时名只在其 FROM 被 ADDED 回来时放行。
//
// 已知边界（诚实标注，不当判据用）：删增段落在**同一 gap 里数目相等**时按位置配对判「改写」，故
// 「删一段、同位置增一段无关内容」会被当作改写放行；这类改动在 PR diff 里是可见的，不属本脚本守的
// 静默丢失面。
//
//
// 依赖：node 内置模块 + git，不引入第三方包（CI 的 docs-check.yml 直接 `bash scripts/docs-check.sh`，
// ubuntu runner 自带 node；同目录 openspec-links.sh 是纯 bash 的同类判据）。
// 定向验证：
//   node --test scripts/openspec-archive-check.test.mjs
import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DELTA_SECTIONS = /^(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements\b/i;
const DECLARATION_MARK = '归档对账声明';
const SIMILAR = 0.4;

// --- 解析 ---

// 把 spec 文本拆成 requirement 块。delta 文件里每块记下所属的 `## XXX Requirements` 段；
// living spec 里 section 为 null（其 requirement 都在 `## Requirements` 之下）。
export function parseSpec(text) {
  const requirements = [];
  let section = null;
  let cur = null;
  const flush = () => {
    if (cur) {
      requirements.push(cur);
      cur = null;
    }
  };
  for (const line of text.split('\n')) {
    const sectionMatch = /^##\s+(.+?)\s*$/.exec(line);
    if (sectionMatch) {
      flush();
      const kind = DELTA_SECTIONS.exec(sectionMatch[1]);
      section = kind ? kind[1].toUpperCase() : null;
      continue;
    }
    if (/^### Requirement: /.test(line)) {
      flush();
      cur = { section, name: line.replace(/^### Requirement: /, '').trim(), lines: [line] };
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  flush();
  return requirements;
}

const normalize = (s) => s.replace(/\s+/g, ' ').trim();

// requirement 块 → 段落数组（空行分段；`### Requirement:` 标题行本身不算段落，
// 但它下面的 `#### Scenario:` 标题行另起一段——场景名与场景内容都参与对账）。
export function paragraphs(blockLines) {
  const out = [];
  let buf = [];
  for (const line of blockLines.slice(1)) {
    if (line.trim() === '') {
      if (buf.length) {
        out.push(buf.join('\n'));
        buf = [];
      }
      continue;
    }
    buf.push(line);
  }
  if (buf.length) out.push(buf.join('\n'));
  return out;
}

// 声明行只在 requirement 块之外生效（块内写声明会被归档原样搬进 living spec）。
export function declaredSnippets(text) {
  const inBlock = new Set();
  let inside = false;
  text.split('\n').forEach((line, idx) => {
    if (/^### Requirement: /.test(line)) inside = true;
    else if (/^## /.test(line)) inside = false;
    if (inside) inBlock.add(idx);
  });
  const snippets = [];
  text.split('\n').forEach((line, idx) => {
    if (inBlock.has(idx) || !line.includes(DECLARATION_MARK)) return;
    for (const m of line.matchAll(/「([^」]+)」/g)) {
      const snippet = normalize(m[1]);
      if (snippet.length >= 8) snippets.push(snippet);
    }
  });
  return snippets;
}

const isDeclared = (paragraph, snippets) => snippets.some((s) => normalize(paragraph).includes(s));

function shingles(s, n = 5) {
  const t = normalize(s);
  const set = new Set();
  if (t.length === 0) return set;
  for (let i = 0; i + n <= t.length; i++) set.add(t.slice(i, i + n));
  if (t.length < n) set.add(t);
  return set;
}

export function dice(a, b) {
  const A = shingles(a);
  const B = shingles(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return (2 * inter) / (A.size + B.size);
}

// 逐字相等的 LCS 对齐，输出 gap 序列：matched 之间的「删减 / 增补」簇。
export function alignGaps(living, delta) {
  const n = living.length;
  const m = delta.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = living[i] === delta[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const gaps = [];
  let cur = { dropped: [], added: [] };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && living[i] === delta[j]) {
      if (cur.dropped.length || cur.added.length) gaps.push(cur);
      cur = { dropped: [], added: [] };
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
      cur.added.push(delta[j++]);
    } else {
      cur.dropped.push(living[i++]);
    }
  }
  if (cur.dropped.length || cur.added.length) gaps.push(cur);
  return gaps;
}

// 一个 gap 里哪些删减段落是「静默删除」：先按相似度配对（改写），剩余的删增按位置 1:1 配对
// （整段替换也算改写），仍落单的删减段落没有任何替代内容 ⇒ 静默删除。
export function silentDrops(livingParagraphs, deltaParagraphs) {
  const living = livingParagraphs.map(normalize).filter(Boolean);
  const delta = deltaParagraphs.map(normalize).filter(Boolean);
  const silent = [];
  const rewrites = [];
  for (const gap of alignGaps(living, delta)) {
    if (gap.dropped.length === 0) continue;
    const usedDrop = new Set();
    const usedAdd = new Set();
    const candidates = [];
    gap.dropped.forEach((d, di) => {
      gap.added.forEach((a, ai) => candidates.push([dice(d, a), di, ai]));
    });
    candidates.sort((x, y) => y[0] - x[0]);
    for (const [score, di, ai] of candidates) {
      if (score < SIMILAR || usedDrop.has(di) || usedAdd.has(ai)) continue;
      usedDrop.add(di);
      usedAdd.add(ai);
      rewrites.push({ dropped: gap.dropped[di], added: gap.added[ai], score });
    }
    const restDrop = gap.dropped.map((_, i) => i).filter((i) => !usedDrop.has(i));
    const restAdd = gap.added.map((_, i) => i).filter((i) => !usedAdd.has(i));
    const swaps = Math.min(restDrop.length, restAdd.length);
    for (let k = 0; k < swaps; k++) {
      usedDrop.add(restDrop[k]);
      rewrites.push({ dropped: gap.dropped[restDrop[k]], added: gap.added[restAdd[k]], score: dice(gap.dropped[restDrop[k]], gap.added[restAdd[k]]) });
    }
    gap.dropped.forEach((d, i) => {
      if (!usedDrop.has(i)) silent.push(d);
    });
  }
  return { silent, rewrites };
}

// 解析 delta 里的 RENAMED 对：`- FROM: \`### Requirement: X\`` 紧接 `- TO: \`### Requirement: Y\``。
// 只在 RENAMED 段内认（其它段落里碰巧写了 FROM / TO 的文字不算）。
export function parseRenames(deltaText) {
  const pairs = [];
  let inRenamed = false;
  let from = null;
  for (const line of deltaText.split('\n')) {
    const sec = /^##\s+(.+?)\s*$/.exec(line);
    if (sec) {
      const kind = DELTA_SECTIONS.exec(sec[1]);
      inRenamed = !!kind && kind[1].toUpperCase() === 'RENAMED';
      from = null;
      continue;
    }
    if (!inRenamed) continue;
    const f = /^\s*-\s*FROM:\s*`###\s*Requirement:\s*(.+?)`\s*$/.exec(line);
    if (f) {
      from = f[1].trim();
      continue;
    }
    const t = /^\s*-\s*TO:\s*`###\s*Requirement:\s*(.+?)`\s*$/.exec(line);
    if (t && from !== null) {
      pairs.push({ from, to: t[1].trim() });
      from = null;
    }
  }
  return pairs;
}

// 同名 requirement 整块替换的对账：living 的每个段落在 delta 块里必须有同字或改写的替代，
// 否则算静默删除（除非声明认领）。MODIFIED 与「RENAMED 腾名 + ADDED 原名」两种写法共用。
function compareReplacement(block, living, snippets, acc) {
  acc.checked++;
  const livingParas = paragraphs(living.lines);
  const deltaParas = paragraphs(block.lines);
  acc.compared += livingParas.length;
  const { silent, rewrites: rw } = silentDrops(livingParas, deltaParas);
  acc.rewrites.push(...rw.map((r) => ({ name: block.name, ...r })));
  for (const para of silent) {
    if (isDeclared(para, snippets)) {
      acc.declaredDrops.push({ name: block.name, paragraph: normalize(para) });
      continue;
    }
    acc.problems.push({ kind: 'silent-drop', name: block.name, paragraph: normalize(para) });
  }
}

export function checkDelta(deltaText, livingText) {
  const livingByName = new Map(parseSpec(livingText).map((b) => [b.name, b]));
  const snippets = declaredSnippets(deltaText);
  const acc = { problems: [], rewrites: [], declaredDrops: [], checked: 0, compared: 0 };
  const { problems } = acc;
  // OpenSpec 1.12 的 validate 拒绝「MODIFIED 少场景」与「同名既 REMOVED 又 ADDED」，要给 requirement 的场景换名只能
  // 走 RENAMED（腾名到临时名）→ REMOVED（临时名）→ ADDED（原名）。归档按 RENAMED → REMOVED → MODIFIED → ADDED 应用，
  // 所以：被 RENAMED 腾出的 FROM 名可以被 ADDED 重新加入（此时按整块替换对账，与 MODIFIED 同一判据）；
  // REMOVED 可以指向本 delta 的 RENAMED TO 名，但仅限其 FROM 被本 delta ADDED 回来的那对（临时名只在 delta 里存在；RENAMED 后 REMOVED 而不 ADDED 回来是真删除，照旧报红）；RENAMED 的 TO 撞 living 已有名也报红。其余情形照旧报红。
  const renames = parseRenames(deltaText);
  const vacated = new Set(renames.map((r) => r.from));
  const addedNames = new Set(parseSpec(deltaText).filter((b) => b.section === 'ADDED').map((b) => b.name));
  // 只有「FROM 被本 delta ADDED 回来」的 TO 才是桥接用的临时名；否则 RENAMED + REMOVED 等于把 requirement 删掉，不能放行。
  const bridgeTo = new Set(renames.filter((r) => addedNames.has(r.from)).map((r) => r.to));
  for (const r of renames) {
    if (!livingByName.has(r.from)) {
      problems.push({ kind: 'renamed-missing', name: r.from, text: 'RENAMED 的 FROM 不在 living spec 里' });
    }
    if (livingByName.has(r.to)) {
      problems.push({ kind: 'renamed-target-exists', name: r.to, text: 'RENAMED 的 TO 已在 living spec 里（归档会撞名）' });
    }
  }
  for (const block of parseSpec(deltaText)) {
    if (block.lines.some(line => line.includes(DECLARATION_MARK))) {
      problems.push({ kind: 'inline-declaration', name: block.name, text: '归档对账声明不得写入需求正文' });
    }
    if (block.section === 'ADDED') {
      if (livingByName.has(block.name)) {
        if (vacated.has(block.name)) {
          compareReplacement(block, livingByName.get(block.name), snippets, acc);
        } else {
          problems.push({ kind: 'added-exists', name: block.name, text: 'ADDED requirement 与 living spec 同名（归档会静默覆盖整条既有 requirement）' });
        }
      }
      continue;
    }
    if (block.section === 'REMOVED') {
      if (!livingByName.has(block.name) && !bridgeTo.has(block.name)) {
        problems.push({ kind: 'removed-missing', name: block.name, text: 'REMOVED 指向的 requirement 不在 living spec 里（归档时是空操作）' });
      }
      continue;
    }
    if (block.section !== 'MODIFIED') continue;
    const living = livingByName.get(block.name);
    if (!living) {
      problems.push({ kind: 'modified-missing', name: block.name, text: 'MODIFIED 指向的 requirement 不在 living spec 里' });
      continue;
    }
    compareReplacement(block, living, snippets, acc);
  }
  return acc;
}

// delta 的每个 requirement 块（MODIFIED / ADDED）都应逐段落进归档后的 living spec。
function unlandedDeltaParagraphs(deltaText, afterText) {
  const afterByName = new Map(parseSpec(afterText).map((b) => [b.name, b]));
  const unlanded = [];
  for (const block of parseSpec(deltaText)) {
    if (block.section !== 'MODIFIED' && block.section !== 'ADDED') continue;
    const post = afterByName.get(block.name);
    if (!post) {
      unlanded.push({ name: block.name, missingRequirement: true });
      continue;
    }
    const landed = new Set(paragraphs(post.lines).map(normalize));
    for (const para of paragraphs(block.lines)) {
      const n = normalize(para);
      if (n && !landed.has(n)) unlanded.push({ name: block.name, paragraph: n });
    }
  }
  return unlanded;
}

// --- 归档队列 ---

// checkbox 行；`]` 后是否紧跟正文不限（既有 tasks 有 `- [ ]（归档时执行…）` 的写法，REVIEW.md
// 「断言等价于子串」条的近邻陷阱：要求 `]` 后有空格会把这类未勾项漏数成 0，进而把未完成判成完成）。
const TASK_ITEM = /^\s*[-*]\s+\[([^\]]*)\]/;

export function taskProgress(text) {
  let total = 0;
  let done = 0;
  for (const line of text.split('\n')) {
    const m = TASK_ITEM.exec(line);
    if (!m) continue;
    total++;
    if (/^[xX]$/.test(m[1].trim())) done++;
  }
  return { total, done, open: total - done, complete: total > 0 && total === done };
}

// --- 文件与 git ---

const readFile = (p) => fs.readFileSync(p, 'utf8');

// 活跃 change = openspec/changes/ 的直接子目录（`archive` 除外）。撤回件在
// changes/archive/<日期>-withdrawn-<id>/ 之下，天然不在这里；不按名字里的 withdrawn / archive 字样判。
export function listActiveChanges(changesRoot) {
  if (!fs.existsSync(changesRoot)) return [];
  return fs
    .readdirSync(changesRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'archive')
    .map((d) => d.name)
    .sort();
}

// 短补丁以原文作锚点。所有偏移都在同一份基线上计算，拒绝猜测或级联替换。
export function expandPatch(living, edits) {
  if (!Array.isArray(edits) || !edits.length) throw new Error('空补丁');
  const blocks = parseSpec(living);
  const grouped = new Map();
  for (const edit of edits) {
    const { requirement, before, after } = edit;
    if (typeof before !== 'string' || !before.trim() || typeof after !== 'string' || before === after ||
        /^#{2,3}\s/m.test(after)) throw new Error(`无效补丁或跨需求标题：${requirement}`);
    const matches = blocks.filter(b => b.name === requirement);
    if (matches.length !== 1) throw new Error(`需求缺失或重名：${requirement}`);
    const body = matches[0].lines.slice(1).join('\n');
    const start = body.indexOf(before);
    if (start < 0 || start !== body.lastIndexOf(before)) throw new Error(`原文缺失或不唯一：${requirement}`);
    // 分开检查每个编辑，不能用另一处新增的段落抵消此处的删除。
    const single = body.slice(0, start) + after + body.slice(start + before.length);
    const revised = paragraphs(['', ...single.split('\n')]);
    if (!after.trim() || silentDrops(paragraphs(matches[0].lines), revised).silent.length) {
      throw new Error(`补丁对账失败：禁止删段，请改用完整增量并声明：${requirement}`);
    }
    if (!grouped.has(requirement)) grouped.set(requirement, { body, spans: [] });
    grouped.get(requirement).spans.push({ start, end: start + before.length, after });
  }
  const result = ['## MODIFIED Requirements'];
  for (const [name, { body, spans }] of grouped) {
    let text = body;
    let limit = body.length;
    // 字节不重叠仍可从两端吃掉同一段。只要有跨段编辑，所触原段须独占；
    // 单段内多处独立改字仍允许。按原文偏移定位，重复段不按内容合并。
    let cursor = 0;
    for (const paragraph of paragraphs(['', ...body.split('\n')])) {
      const from = body.indexOf(paragraph, cursor);
      cursor = from + paragraph.length;
      const touching = spans.filter(s => s.start < cursor && s.end > from);
      if (touching.length > 1 && touching.some(s => s.start < from || s.end > cursor)) {
        throw new Error(`补丁跨段重叠：${name}`);
      }
    }
    for (const { start, end, after } of spans.sort((a, b) => b.start - a.start)) {
      if (end > limit) throw new Error(`补丁重叠：${name}`);
      text = text.slice(0, start) + after + text.slice(end);
      limit = start;
    }
    if (text.includes(DECLARATION_MARK)) throw new Error(`补丁不得写入归档对账声明：${name}`);
    if (/^#{2,3}\s/m.test(text)) throw new Error(`补丁越界：${name}`);
    result.push(`### Requirement: ${name}\n${text.trimEnd()}`);
  }
  return result.join('\n\n') + '\n';
}

const generated = '<!-- generated from patch.json -->\n';
const optional = file => fs.existsSync(file) ? readFile(file) : '';
const added = /^\s*##\s+ADDED\s+Requirements\b/im;
const lightFlow = /^Flow:\s*light\s*$/im;
const skipsSpecs = /^skip_specs:[ \t]*true[ \t]*(?:#.*)?$/m;

function validateDelta(text, light) {
  const blocks = parseSpec(text);
  if (blocks.some(b => b.lines.some(line => line.includes(DECLARATION_MARK)))) {
    throw new Error('归档对账声明只能写在首个增量节之前，不可写入需求正文');
  }
  if (!light) return;
  const sections = text.match(/^\s*##[ \t]+.*$/gm) ?? [];
  if (sections.length !== 1 || !/^##\s+MODIFIED\s+Requirements$/i.test(sections[0].trim()) ||
      !blocks.length || blocks.some(b => b.section !== 'MODIFIED' || !paragraphs(b.lines).length)) {
    throw new Error('轻流程只允许非空的已有条款 MODIFIED，不得 ADDED / REMOVED / RENAMED');
  }
}

// 根据归档前正文和 delta 推导允许的需求集，不要求 Purpose 来自 delta。
function auditRequirements(before, delta, after, problems) {
  // CLI 会折叠重复空行；保留每段内的字节、顺序和重复次数。
  const values = text => new Map(parseSpec(text).map(b => [b.name, paragraphs(b.lines)]));
  const expected = values(before);
  for (const { from, to } of parseRenames(delta)) {
    expected.set(to, expected.get(from));
    expected.delete(from);
  }
  for (const b of parseSpec(delta)) {
    if (b.section === 'REMOVED') expected.delete(b.name);
    if (b.section === 'ADDED' || b.section === 'MODIFIED') expected.set(b.name, paragraphs(b.lines));
  }
  const actual = values(after);
  if (actual.size !== parseSpec(after).length) throw new Error('归档后需求重名');
  for (const name of new Set([...expected.keys(), ...actual.keys()])) {
    const wanted = expected.get(name);
    const found = actual.get(name);
    if (!wanted || !found) throw new Error(`归档后需求集与增量不符：${name}`);
    // 允许原有丢段审计核准的人工补回，不能由无关追加替代。
    const restored = problems.filter(p => p.name === name && p.kind === 'silent-drop').map(p => p.paragraph);
    let index = 0;
    for (const paragraph of found) {
      if (paragraph === wanted[index]) { index++; continue; }
      const pos = restored.indexOf(normalize(paragraph));
      if (pos < 0) throw new Error(`归档后需求与增量不符：${name}`);
      restored.splice(pos, 1);
    }
    if (index !== wanted.length) throw new Error(`归档后需求与增量不符：${name}`);
  }
}

// 先生成全部候选再写；审计和归档只读核对，基线漂移须重新展开并评审。
export function prepareChange(root, id, expand = false) {
  if (!id || path.basename(id) !== id || ['.', '..', 'archive'].includes(id)) throw new Error('非法 change id');
  const dir = path.join(root, 'openspec/changes', id);
  const proposal = readFile(path.join(dir, 'proposal.md'));
  const light = lightFlow.test(proposal);
  const skip = skipsSpecs.test(optional(path.join(dir, '.openspec.yaml')));
  if ((light || skip) && added.test(proposal)) throw new Error('轻流程或免增量 proposal 不得有 ADDED Requirements');
  const specs = path.join(dir, 'specs');
  const files = fs.existsSync(specs) ? fs.readdirSync(specs, { recursive: true }).filter(f => !fs.statSync(path.join(specs, f)).isDirectory()) : [];
  if (skip && files.length) throw new Error('skip_specs: true 不得携带增量');
  if (light && fs.existsSync(path.join(dir, 'design.md'))) throw new Error('轻流程不写 design.md');
  const deltas = [];
  for (const cap of new Set(files.filter(f => ['spec.md', 'patch.json'].includes(path.basename(f))).map(f => path.dirname(f)))) {
    if (cap === '.') throw new Error('增量缺少 capability');
    const delta = path.join(specs, cap, 'spec.md');
    const patch = path.join(specs, cap, 'patch.json');
    const living = optional(path.join(root, 'openspec/specs', cap, 'spec.md'));
    const original = optional(delta);
    let text = original;
    if (fs.existsSync(patch)) {
      if (fs.existsSync(delta) && !original.startsWith(generated)) throw new Error(`${cap}: 不覆盖手写 spec.md`);
      text = generated + expandPatch(living, JSON.parse(readFile(patch)));
      if (!expand && text !== original) throw new Error(`${cap}: 请先执行 node scripts/openspec-archive.mjs --expand ${id} 并复核`);
    } else if (original.startsWith(generated)) throw new Error(`${cap}: 缺 patch.json`);
    validateDelta(text, light);
    const result = checkDelta(text, living);
    if (result.problems.length) {
      reportProblems(result.problems, path.relative(root, delta));
      throw new Error(`${cap}: 增量对账失败`);
    }
    deltas.push({ delta, text, original, result });
  }
  if (!skip && !deltas.length) throw new Error('没有增量须声明 skip_specs: true');
  if (expand) for (const d of deltas) if (d.text !== d.original) fs.writeFileSync(d.delta, d.text);
  return { skip, light, deltas };
}

function shortPreview(text, limit = 80) {
  const t = normalize(text);
  return t.length > limit ? `${t.slice(0, limit)}…` : t;
}

function reportProblems(problems, deltaPath) {
  for (const p of problems) {
    if (p.kind === 'silent-drop') {
      const snippet = normalize(p.paragraph).slice(0, 30);
      console.log(`::error file=${deltaPath}::MODIFIED「${p.name}」静默删除 living spec 的段落（归档整块替换后会消失，${normalize(p.paragraph).length} 字）：${shortPreview(p.paragraph)}`);
      console.log(`    若确为本次删除，在 delta 首个 '## ' 之前加一行（块内写声明会被归档搬进 living spec）：`);
      console.log(`    > 归档对账声明：删除「${snippet}」`);
    } else {
      console.log(`::error file=${deltaPath}::${p.text}：${p.name}`);
    }
  }
}

// 五态和五要件共用同一份读数。无外部证据的项不可由任务勾选或审计成功推断。
export function nodeRecord(tasks, commit, ok) {
  const { done, total, complete } = taskProgress(tasks);
  return [
    `五态：implemented 待核实现提交；released 待核版本；machine PASS 待核 GATE RESULT 与退出码；native PASS 待核场景证据或豁免；archived ${commit ? commit + (ok ? ' PASS' : ' FAIL') : '否'}`,
    `五要件：授权/合同 待核；独立 clean/merge 与 tip 待核；tasks ${done}/${total} ${complete ? '完成' : '待核未勾项理由'}；门禁/真机 待核；规格对账 ${ok ? 'PASS' : 'FAIL'}（strict 与实现一致性另核）`,
  ].join('\n');
}

function gateMode(targetChange) {
  const changesRoot = path.join(ROOT, 'openspec/changes');
  const ids = listActiveChanges(changesRoot);
  if (targetChange && !ids.includes(targetChange)) throw new Error(`找不到活跃 change：${targetChange}`);
  let failures = 0;
  const queue = [];
  for (const id of targetChange ? [targetChange] : ids) {
    try {
      const tasks = readFile(path.join(changesRoot, id, 'tasks.md'));
      if (taskProgress(tasks).complete) queue.push(id);
      const { deltas, light } = prepareChange(ROOT, id);
      console.log(`${id}：${light ? '轻流程' : '全流程'}，${deltas.length} 份增量`);
      if (targetChange) console.log(nodeRecord(tasks, null, true));
    } catch (err) {
      console.log(`::error::${id}: ${err.message}`);
      failures++;
    }
  }
  console.log(`归档队列（tasks 全勾）：${queue.join('、') || '空'}`);
  console.log(`openspec-archive-check: ${failures ? 'FAIL' : 'PASS'}（${failures} 个异常 change）`);
  return failures ? 1 : 0;
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function resolveArchivedDir(arg) {
  if (arg.includes('/')) {
    const dir = path.resolve(ROOT, arg);
    if (!fs.existsSync(dir)) throw new Error(`找不到目录：${arg}`);
    return dir;
  }
  const archiveRoot = path.join(ROOT, 'openspec/changes/archive');
  const hits = fs.readdirSync(archiveRoot).filter((name) => name.endsWith(`-${arg}`)).map((name) => path.join(archiveRoot, name));
  if (hits.length === 0) throw new Error(`openspec/changes/archive/ 下没有 '*-${arg}'`);
  if (hits.length > 1) throw new Error(`openspec/changes/archive/ 下有多个 '*-${arg}'：${hits.map((h) => path.basename(h)).join(', ')}`);
  return hits[0];
}

// 归档提交当场丢了的段落，可能是后续提交补回的——判 FAIL 前先看当前 HEAD 还在不在。
function inHead(livingRel, requirementName, paragraph) {
  let text;
  try {
    text = git(['show', `HEAD:${livingRel}`]);
  } catch {
    return false;
  }
  const requirement = parseSpec(text).find((b) => b.name === requirementName);
  if (!requirement) return false;
  return paragraphs(requirement.lines).map(normalize).includes(paragraph);
}

function archivedMode(arg, showRewrites) {
  const dir = resolveArchivedDir(arg);
  const dirRel = path.relative(ROOT, dir);
  const commit = git(['log', '--diff-filter=A', '--format=%H', '-1', '--', `${dirRel}/proposal.md`]).trim();
  if (!commit) {
    console.log(`::error::无法在 git 历史里定位 ${dirRel} 的归档提交（proposal.md 的首次加入提交）`);
    return 1;
  }
  // 以归档提交为准，不能因当前工作树删除 delta 就误报无需对账。
  const tree = new Set(git(['ls-tree', '-r', '--name-only', '-z', commit, '--', dirRel]).split('\0'));
  const snapshot = file => tree.has(file) ? git(['show', `${commit}:${file}`]) : '';
  const proposal = snapshot(`${dirRel}/proposal.md`);
  const tasks = snapshot(`${dirRel}/tasks.md`);
  const skip = skipsSpecs.test(snapshot(`${dirRel}/.openspec.yaml`));
  const light = lightFlow.test(proposal);
  if ((light || skip) && added.test(proposal)) throw new Error('轻流程或免增量 proposal 不得有 ADDED Requirements');
  const files = [...tree].filter(file => file.startsWith(`${dirRel}/specs/`));
  const deltas = files.filter(file => file.endsWith('/spec.md'));
  for (const file of files.filter(f => f.endsWith('/patch.json'))) {
    if (!tree.has(`${path.dirname(file)}/spec.md`)) throw new Error(`${file} 缺少生成的 spec.md`);
  }
  if (skip && files.length) throw new Error('skip_specs: true 不得携带增量');
  if (!skip && !deltas.length) throw new Error('归档无增量且未声明 skip_specs: true');
  const changed = git(['diff', '--no-renames', '--name-only', '-z', `${commit}^`, commit, '--', 'openspec/specs/']);
  for (const file of changed.split('\0').filter(f => f.endsWith('/spec.md'))) {
    if (!tree.has(`${dirRel}/${file.slice('openspec/'.length)}`)) throw new Error(`归档混入未声明的规格变更：${file}`);
  }
  if (skip) {
    console.log(`openspec-archive-check: PASS（${dirRel} 声明免增量）`);
    console.log(nodeRecord(tasks, commit, true));
    return 0;
  }
  let failures = 0;
  let restored = 0;
  let declared = 0;
  let compared = 0;
  let checked = 0;
  for (const file of deltas) {
    const cap = path.dirname(path.relative(`${dirRel}/specs`, file));
    const deltaPath = path.join(ROOT, file);
    const livingRel = `openspec/specs/${cap}/spec.md`;
    const existed = git(['ls-tree', `${commit}^`, '--', livingRel]);
    const before = existed ? git(['show', `${commit}^:${livingRel}`]) : '';
    let after;
    try {
      after = git(['show', `${commit}:${livingRel}`]);
    } catch {
      console.log(`::error file=${livingRel}::归档提交 ${commit.slice(0, 8)} 里没有该 living spec（归档未并入增量？）`);
      failures++;
      continue;
    }
    const deltaText = git(['show', `${commit}:${file}`]);
    validateDelta(deltaText, light);
    const patch = `${path.dirname(file)}/patch.json`;
    if (tree.has(patch)) {
      const expanded = generated + expandPatch(before, JSON.parse(snapshot(patch)));
      if (deltaText !== expanded) throw new Error(`${file} 与提交中的补丁展开不一致`);
    } else if (deltaText.startsWith(generated)) throw new Error(`${file} 缺少 patch.json`);
    const result = checkDelta(deltaText, before);
    auditRequirements(before, deltaText, after, result.problems);
    checked += result.checked;
    compared += result.compared;
    if (showRewrites) {
      for (const rw of result.rewrites) {
        console.log(`  INFO ${cap} / ${rw.name}：改写（相似度 ${rw.score.toFixed(2)}）${shortPreview(rw.dropped, 60)}`);
      }
    }

    const afterByName = new Map(parseSpec(after).map((b) => [b.name, b]));

    for (const accounted of result.declaredDrops) {
      declared++;
      console.log(`  INFO ${cap} / ${accounted.name}：delta 漏抄的段落已由声明认领（${accounted.paragraph.length} 字）：${shortPreview(accounted.paragraph, 60)}`);
    }

    for (const problem of result.problems) {
      if (problem.kind === 'silent-drop') {
        const postParagraphs = afterByName.has(problem.name) ? paragraphs(afterByName.get(problem.name).lines).map(normalize) : [];
        const surviving = postParagraphs.includes(problem.paragraph);
        if (surviving) {
          restored++;
          console.log(`  INFO ${cap} / ${problem.name}：delta 漏抄的段落（${problem.paragraph.length} 字）在归档后仍在 living spec 里——已人工恢复，非丢段：${shortPreview(problem.paragraph, 60)}`);
        } else if (inHead(livingRel, problem.name, problem.paragraph)) {
          restored++;
          console.log(`  INFO ${cap} / ${problem.name}：归档提交 ${commit.slice(0, 8)} 当场丢了该段（${problem.paragraph.length} 字），当前 living spec 已含——后续提交补回：${shortPreview(problem.paragraph, 60)}`);
        } else {
          failures++;
          console.log(`::error file=${livingRel}::归档丢段：delta 未含、归档后 living spec 也缺失（${problem.paragraph.length} 字）${shortPreview(problem.paragraph, 60)}`);
          console.log(`    归档提交前的原文可用：git show ${commit}^:${livingRel}`);
        }
        continue;
      }
      failures++;
      reportProblems([problem], path.relative(ROOT, deltaPath));
    }

    // delta 自己的内容必须完整落进归档后的 living spec（CLI 少并 / 并错即报红）。
    for (const item of unlandedDeltaParagraphs(deltaText, after)) {
      failures++;
      if (item.missingRequirement) {
        console.log(`::error file=${livingRel}::delta 的 requirement「${item.name}」没有出现在归档后的 living spec 里`);
      } else {
        console.log(`::error file=${livingRel}::delta 段落未落进 living spec：${shortPreview(item.paragraph, 60)}`);
      }
    }
  }
  console.log(nodeRecord(tasks, commit, failures === 0));
  if (failures) {
    console.log(`openspec-archive-check: FAIL（${failures} 处 / ${dirRel}，${checked} 条 MODIFIED，对比 ${compared} 段）`);
    return 1;
  }
  console.log(`openspec-archive-check: PASS（${dirRel}：${checked} 条 MODIFIED，对比 ${compared} 段；人工恢复 ${restored} 段，声明认领 ${declared} 段）`);
  return 0;
}

function main(argv) {
  const args = argv.slice(2);
  let change = null;
  let archived = null;
  let showRewrites = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--change') change = args[++i];
    else if (a === '--archived') archived = args[++i];
    else if (a === '--verbose') showRewrites = true;
    else if (a === '-h' || a === '--help') {
      console.log('用法：node scripts/openspec-archive-check.mjs [--change <active-change-id>] [--archived <change-id|归档目录>] [--verbose]');
      console.log('  默认：门禁模式，扫所有活跃 change 的 delta 对账 living spec，并从 tasks 生成归档队列（scripts/docs-check.sh 调的就是这条）。');
      console.log('  --change：只审计一个活跃 change 并生成节点 2 记录。');
      console.log('  --archived：事后审计，用 git 里归档提交的前后快照核对是否真的丢了段落。');
      return 0;
    } else {
      console.log(`未知参数：${a}（--help 看用法）`);
      return 2;
    }
  }
  if (archived) return archivedMode(archived, showRewrites);
  return gateMode(change);
}

if (process.argv[1] && entryExists(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv);
  } catch (err) {
    console.log(`::error::openspec-archive-check 运行失败：${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  }
}
