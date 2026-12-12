import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { stubTauri, dirtyReports, documentWrites, fileText } from './tauri-stub';
import { copyFresh, readDocument } from './parity-checks';
import { SCROLL_SETTLE_TIMEOUT } from './poll-budgets';
import { summarize } from '../../../scripts/perf/lib/stats.mjs';

const source = readFileSync(new URL('../fixtures/lists/mixed.md', import.meta.url), 'utf8');
async function open(page: Page, text = source) {
  await stubTauri(page, { entries: [{ path: 'lists.md', kind: 'file', size: text.length, mtime_ms: 0 }], files: { 'lists.md': text } });
  await page.goto('/');
  await page.locator('.ft-row[title="lists.md"]').click();
  await expect(page.locator('.cm-lp-list-marker').first()).toBeVisible();
}
// 项首行与项内段落行都走 `.cm-line`：项内段落行（docs/specs/lists.md L1）不挂 `cm-lp-list-line`，行首空白
// 保持可见——正文首字符按非空白字符取（跳过行首空白）。mixed.md 的两条续行按 k 缩进（任务项 k 从任务框之后算，
// change show-list-leading-whitespace-dec12 裁决 2 = T1），因此与本项正文同列。
async function geometry(page: Page, text: string) {
  return page.locator('.cm-line').filter({ hasText: text }).evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const rects: { x: number; y: number }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest('.cm-lp-list-marker')) continue;
      for (let i = 0; i < (node.textContent?.length ?? 0); i++) {
        if (!node.textContent?.[i]?.trim()) continue;
        const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 && !rects.some(r => Math.abs(r.y - rect.y) < 1)) rects.push({ x: rect.x, y: rect.y });
      }
    }
    return { rects, marker: el.querySelector('.cm-lp-list-marker')?.getBoundingClientRect().right, style: el.getAttribute('style') };
  });
}
/** 任意行的**文本左缘 x**（不要求该行带列表装饰——lazy continuation 行按设计没有装饰）。
 *  marker widget 内的文本节点跳过（它的 x 是标记列，不是正文列）。 */
async function textX(page: Page, text: string) {
  return page.locator('.cm-line').filter({ hasText: text }).first().evaluate((el, needle) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest('.cm-lp-list-marker')) continue;
      const at = node.textContent?.indexOf(needle) ?? -1;
      if (at < 0) continue;
      const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 1);
      return range.getBoundingClientRect().x;
    }
    return -1;
  }, text);
}
for (const width of [1280, 640]) {
  test(`列表对齐与源码 ${width}`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize({ width, height: 1600 });
      await open(page);
      for (const names of [['Alpha', 'Beta', 'Gamma completed', 'Physical continuation'], ['Round ordinary', 'Round pending', 'Round completed'], ['Bullet ordinary', 'Bullet pending', 'Bullet completed', 'physical bullet'], ['Nested ordinary', 'Nested completed'], ['Plus ordinary', 'Plus pending'], ['Star ordinary', 'Star completed']]) {
        const rows = await Promise.all(names.map(name => geometry(page, name)));
        const x = rows[0].rects[0].x;
        for (const row of rows) {
          for (const rect of row.rects) expect(Math.abs(rect.x - x)).toBeLessThanOrEqual(1);
          if (row.marker) expect(row.marker).toBeLessThanOrEqual(x + 1);
        }
      }
      expect((await geometry(page, 'Nested ordinary')).rects[0].x).toBeGreaterThan((await geometry(page, 'Gamma completed')).rects[0].x);
      expect((await geometry(page, 'Third level')).rects[0].x).toBeGreaterThan((await geometry(page, 'Nested ordinary')).rects[0].x);
      // CommonMark 编号（change change-commonmark-ordered-list-display-dec02）：组首项源码
      // 数字是起点、组内按位置递增——首个 ol 组（9./10./100.）显示 9./10./11.，任务标记
      // [x] 跟在编号后。
      await expect(page.locator('.cm-lp-list-line').filter({ hasText: 'Gamma completed' }).locator('.cm-lp-list-marker')).toHaveText('11.[x]');
      await expect(page.locator('.cm-lp-codeblock-line.cm-lp-list-line')).toHaveCount(0);
      await page.setViewportSize({ width: width === 640 ? 1280 : 640, height: 1600 });
      expect(await readDocument(page)).toBe(source);
      const resized = await geometry(page, 'Beta');
      for (const rect of resized.rects) expect(Math.abs(rect.x - resized.rects[0].x)).toBeLessThanOrEqual(1);
      await page.locator('.cm-lp-list-line').filter({ hasText: 'Alpha ordinary' }).evaluate(el => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent?.startsWith('Alpha ordinary')) continue;
          const range = document.createRange(); range.setStart(node, 0); range.setEnd(node, 5);
          const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
          break;
        }
      });
      await page.evaluate(() => navigator.clipboard.writeText('partial-list-sentinel'));
      await page.keyboard.press('Meta+c');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Alpha');
      expect(await readDocument(page)).toBe(source);
      await page.locator('.cm-content').click();
      expect(await copyFresh(page, `lists-${width}`)).toBe(source);
      expect(await readDocument(page)).toBe(source);
      // task marker 是渲染 widget：点击不得改写文档。
      await page.locator('.cm-lp-task-marker').first().click();
      expect(await readDocument(page)).toBe(source);
      // md 自本地保存契约（f80ef8b）起可编辑：键盘输入按设计进文档，列表装饰
      // 不得拦截编辑。旧断言来自 M1 只读时代，与已落地的可编辑+保存特性冲突，
      // 此处按现行特性修正。
      await page.keyboard.type('a');
      expect(await readDocument(page)).not.toBe(source);
    });
}

test('输入时既有列表装饰不重建：列表文字不左右抖动', async ({ page }) => {
  await open(page);
  // 观测：列表 marker 装饰一旦掉落就计数。旧实现每次击键清空组缓存，装饰整体
  // 消失 ≥16ms 再补回，列表文字随之左右抖动（桌面验收缺陷）；修复后编辑只触发
  // 后台重扫，装饰始终在位。
  await page.evaluate(() => {
    (window as unknown as { listDecorDrops: number }).listDecorDrops = 0;
    let present = document.querySelector('.cm-lp-list-marker') !== null;
    new MutationObserver(() => {
      const now = document.querySelector('.cm-lp-list-marker') !== null;
      if (present && !now) (window as unknown as { listDecorDrops: number }).listDecorDrops += 1;
      present = now;
    }).observe(document.querySelector('.cm-content')!, { childList: true, subtree: true });
  });
  // 桌面验收原始场景：在列表上方的标题行输入，下方列表不得抖动。
  await page.locator('.cm-line').filter({ hasText: '列表' }).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('typed', { delay: 40 });
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => (window as unknown as { listDecorDrops: number }).listDecorDrops)).toBe(0);
  await expect(page.locator('.cm-lp-list-marker').first()).toBeVisible();
  // 输入正常进文档，且列表对齐未被输入破坏。
  expect(await readDocument(page)).toContain('typed');
  const alpha = await geometry(page, 'Alpha ordinary');
  const beta = await geometry(page, 'Beta pending');
  expect(Math.abs(alpha.rects[0].x - beta.rects[0].x)).toBeLessThanOrEqual(1);
});

test('嵌套列表：祖先组宽度变化后子组跟随重对齐', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const text = '1. Alpha\n2. Parent\n   1. Child one\n   2. Child two\n';
  await open(page, text);
  const before = await geometry(page, 'Child one');
  // 粘贴是单次 docChanged（Enter 会触发列表自动续标、击键会逐键产生后续
  // 编辑而自愈，都不能用）：顶层列表一次追加 8 项（组首项 1 起、组内递增到
  // "10."——组 max width +1 unit），之后不再有编辑。旧实现
  // 子组重扫按祖先 stale cached body 登记 indent，祖先 publish 新 body 后子组
  // 错位 ~1 unit 滞留到下一击键（r1 review P2-1）；修复后祖先 stale 视为未
  // 就绪，子组下轮 build 拿到新 body 自行右移 1 unit。
  await page.locator('.cm-line').filter({ hasText: 'Child two' }).click();
  await page.keyboard.press('End');
  await page.evaluate(() => navigator.clipboard.writeText('\n3. N\n4. N\n5. N\n6. N\n7. N\n8. N\n9. N\n10. New'));
  await page.keyboard.press('Meta+v');
  expect(await readDocument(page)).toContain('10. New');
  // 等的是粘贴后列表装饰重建的几何收敛——与 m132 翻屏同族的负载敏感 poll（M311）：
  // 原显式 3000ms 比默认还短，提到全量负载档。
  await expect
    .poll(async () => (await geometry(page, 'Child one')).rects[0].x, { timeout: SCROLL_SETTLE_TIMEOUT })
    .toBeGreaterThan(before.rects[0].x + 4);
  // 重对齐稳定，不回落。
  await page.waitForTimeout(200);
  expect((await geometry(page, 'Child one')).rects[0].x).toBeGreaterThan(before.rects[0].x + 4);
});

// ---------------------------------------------------------------------------
// 有序编号遵循 CommonMark（change change-commonmark-ordered-list-display-dec02）
// ---------------------------------------------------------------------------
// 口径：每组的起始编号 = 该组**首项**的源码数字，组内按位置递增，不读后续项的源码数字、
// 不拼父项编号。取代 M218 C3 的「组内序号 + 复合编号」与 change
// rework-list-tab-line-model-nov27 design §3 ③ 的「不读源码字面数字」接受差异。
// 判据落在渲染出的 marker 文本上（源码编号在渲染态被 widget 顶掉，读 DOM 才看得见）。

/** 文档序的全部列表行显示 marker（`.cm-lp-list-line` 在 DOM 里按文档序排列）。 */
const markerLabels = (page: Page) =>
  page.locator('.cm-lp-list-line').evaluateAll(els => els.map(el => el.querySelector('.cm-lp-list-marker')?.textContent ?? null));

test('有序编号按 CommonMark：首项源码起号、组内递增、不拼父前缀、只认首项', async ({ page }) => {
  const text = [
    '98. ninety eight', '99. ninety nine', '100. hundred',
    '',
    // 段落 / 标题这类块才是组的边界：空行只把列表变 loose，仍是同一组（编号会继续递增）。
    '## second group',
    '7. seven', '1. eight', '3. nine',
    '',
    '## third group',
    '1. parent',
    '   1. child one',
    '   1. child two',
    '      - bullet child',
    '',
    '        5. deep five',
    '',
    '## fourth group',
    '- bullet parent',
    '',
    '  9. nine start',
    '  1. ten after',
  ].join('\n') + '\n';
  await open(page, text);
  // 逐行对应上列正文：98/99/100（宽度跨 2→3 字符）、7/8/9（后续源码 1、3 不参与）、
  // 1/1/2（嵌套不与父项拼接）、◦（ul 子项）、5（深度不影响起号）、–（顶层 ul）、9/10。
  await expect.poll(() => markerLabels(page)).toEqual([
    '98.', '99.', '100.',
    '7.', '8.', '9.',
    '1.', '1.', '2.', '◦', '5.',
    '–', '9.', '10.',
  ]);
  // 98/99/100 一组的正文左缘仍一致：marker 宽度按组内最大编号预分配，个位 / 百位混排不错位。
  const group = await Promise.all(['ninety eight', 'ninety nine', 'hundred'].map(body => geometry(page, body)));
  for (const row of group) expect(Math.abs(row.rects[0].x - group[0].rects[0].x)).toBeLessThanOrEqual(1);
  // 编号是渲染层结果：文档逐字节不变。
  expect(await readDocument(page)).toBe(text);
});

test('陈旧组重扫：首项源码数字变化后编号归位，后续项源码数字不参与', async ({ page }) => {
  const text = '1. uno\n2. dos\n3. tres\n';
  await open(page, text);
  // 首项行首插入 `7`：源码首项变 71，组内显示应整体变为 71/72/73（旧口径仍是 1/2/3）。
  // 落点走模型选区（Playwright 的 Home 在本应用的 Emacs 键位下不保证到行首）。
  await setListContentCursor(page, 0);
  await page.keyboard.type('7');
  const retitled = '71. uno\n2. dos\n3. tres\n';
  expect(await readDocument(page), '键入只改首项数字').toBe(retitled);
  await expect.poll(() => markerLabels(page), { timeout: SCROLL_SETTLE_TIMEOUT }).toEqual(['71.', '72.', '73.']);
  expect(await readDocument(page), '编号重扫不写文档').toBe(retitled);
  // 后续项源码数字改成 92：只有首项参与起号，组内显示保持 71/72/73。
  await setListContentCursor(page, retitled.indexOf('2. dos'));
  await page.keyboard.type('9');
  const edited = '71. uno\n92. dos\n3. tres\n';
  expect(await readDocument(page), '后续项源码编号按用户键入变化').toBe(edited);
  await expect.poll(() => markerLabels(page), { timeout: SCROLL_SETTLE_TIMEOUT }).toEqual(['71.', '72.', '73.']);
  expect(await readDocument(page), '渲染不改文档字节').toBe(edited);
});

test('列表模式隔离与嵌套代码保护', async ({ page }) => {
  const text = '- parent\n\n  ```\n  - fenced code\n  ```\n\n      - indented code\n\n- next\n';
  await stubTauri(page, { entries: ['list.md', 'list.ts'].map(path => ({ path, kind: 'file', size: text.length, mtime_ms: 0 })), files: { 'list.md': text, 'list.ts': text } });
  await page.goto('/');
  await page.locator('.ft-row[title="list.md"]').click();
  await expect(page.locator('.cm-lp-list-first')).toHaveCount(2);
  await expect(page.locator('.cm-lp-codeblock-line.cm-lp-list-line')).toHaveCount(0);
  expect(await readDocument(page)).toBe(text);
  await page.locator('.ft-row[title="list.ts"]').click();
  await expect(page.locator('.cm-lp-list-line')).toHaveCount(0);
  expect(await readDocument(page)).toBe(text);
  await page.locator('.ft-row[title="list.md"]').click();
  await expect(page.locator('.cm-lp-list-first')).toHaveCount(2);
  expect(await readDocument(page)).toBe(text);
});

test('partial组超出后台提前范围仍完成且末端标记不重叠', async ({ page }) => {
  test.setTimeout(120_000);
  const large = Array.from({ length: 18000 }, (_, i) => `${i === 17999 ? '999999999. [x]' : `${i + 1}.`} Item ${i + 1} ${'long list content '.repeat(3)}`).join('\n');
  await stubTauri(page, { entries: [{ path: 'lists.md', kind: 'file', size: large.length, mtime_ms: 0 }], files: { 'lists.md': large } });
  await page.goto('/');
  // M645 起主模块是两段式装载（启动层先出首帧、配置到手后才 `import("./main")`）：`goto` 回来时
  // 壳与编辑器可能还没建出，直接 evaluate `.cm-content` 会拿到 null（`observe` 抛 TypeError）。
  await expect(page.locator(".cm-content")).toHaveCount(1);
  await page.evaluate(() => {
    (window as any).listStages = [];
    new MutationObserver(() => {
      const content = document.querySelector('.cm-content');
      if (!content?.textContent?.includes('Item 1 long')) return;
      const stage = content.querySelector('.cm-lp-list-marker') ? 'complete' : 'source';
      const stages = (window as any).listStages;
      if (stages.at(-1) !== stage) stages.push(stage);
    }).observe(document.querySelector('.cm-content')!, { childList: true, subtree: true });
  });
  const clickedAt = Date.now();
  await page.locator('.ft-row[title="lists.md"]').click();
  await expect(page.locator('.cm-lp-list-marker').first()).toBeVisible({ timeout: 60000 });
  const listStages = await page.evaluate(() => (window as any).listStages);
  console.log(`[lists] first marker after click: ${Date.now() - clickedAt}ms; listStages=${JSON.stringify(listStages)}`);
  expect(listStages).toEqual(['source', 'complete']);
  expect(await page.locator('.cm-scroller').evaluate(el => el.scrollTop)).toBe(0);
  const before = await geometry(page, 'Item 1 long');
  const scroller = page.locator('.cm-scroller');
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
  // 末端项的显示编号 = 组首项 1 起、组内位置递增 ⇒ "18000."（源码字面 999999999 不参与）
  await expect(page.locator('.cm-lp-list-marker').filter({ hasText: '18000.' })).toBeVisible();
  const tail = await geometry(page, 'Item 18000');
  expect(Math.abs(tail.rects[0].x - before.rects[0].x)).toBeLessThanOrEqual(1);
  const box = await page.locator('.cm-lp-list-marker').filter({ hasText: '18000.' }).evaluate(el => {
    const outer = el.getBoundingClientRect();
    return { left: outer.left, right: outer.right, spans: [...el.children].map(child => ({ left: child.getBoundingClientRect().left, right: child.getBoundingClientRect().right })) };
  });
  expect(box.spans[0].left).toBeGreaterThanOrEqual(box.left - 1);
  expect(box.spans[0].right).toBeLessThan(box.spans[1].left);
  expect(box.spans[1].right).toBeLessThan(tail.rects[0].x);
  expect(await page.locator('.cm-lp-list-line').count()).toBeLessThan(300);
  expect(await readDocument(page)).toBe(large);
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight * .5; });
  await page.waitForTimeout(100);
  await page.locator('.cm-lp-list-line').first().click();
  expect(await readDocument(page)).toBe(large);
  await scroller.evaluate(el => { el.scrollTop = 0; });
  await expect(page.locator('.cm-lp-list-line').filter({ hasText: 'Item 1 long' })).toBeVisible();
  expect(Math.abs((await geometry(page, 'Item 1 long')).rects[0].x - before.rects[0].x)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as any).listStages)).toEqual(['source', 'complete']);
});

test('100k密集项完整回调预算与最终标记', async ({ page }, info) => {
  // CI 上跳过（M176，2026-09-18 tver 裁决，代替 mid-run 人工裁决）：CI 共享 runner 渲染不动
  // 100k 密集列表，是环境能力问题而非回归，与「整页像素归本地」（M173）同一口径——性能敏感的
  // 渲染断言不守 CI 门。证据：本测试首次出现在 CI 的 run 34689964849（2026-09-12）即 20.4s
  // 超时失败，此后在 CI 从未绿过；pre-M173 的红 run 35295440948 同测试同形态（不是 M173 引入）；
  // 本地两种模式 254 全绿（/tmp/lumir-m173-visual/）。**本地继续执行**：gate.sh visual 的默认
  // 全量模式照跑本测试（本地渲染能力够），预算口径（p95 < 60ms）不变——CI 跳过不等于放宽预算。
  // 条件只绑 CI、不绑 LUMIR_VISUAL_STRUCTURAL：那个开关在 playwright.config.ts 里定义为「只管
  // 像素断言，结构 / 计算属性断言两个模式下都照跑」，顺带改其语义会与该处注释（本 mission 不可改）
  // 脱节；本地结构模式跑这条只是重复本地已有的能力，不产生假绿。
  test.skip(!!process.env.CI, 'CI runner 渲染 100k 密集列表超时（run 34689964849 起在 CI 从未绿过）；本测试归本地 scripts/gate.sh visual');
  const text = Array.from({ length: 100000 }, (_, i) => `${i === 99999 ? '999999999. [x]' : `${i + 1}.`} z`).join('\n');
  await page.addInitScript(() => {
    const original = window.setTimeout;
    (window as any).listCallbacks = [];
    window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: any[]) => original(() => {
      const start = performance.now();
      try { if (typeof callback === 'function') callback(...args); }
      finally { if (delay === 16) (window as any).listCallbacks.push(performance.now() - start); }
    }, delay)) as typeof window.setTimeout;
  });
  await stubTauri(page, { entries: [{ path: 'dense.md', kind: 'file', size: text.length, mtime_ms: 0 }], files: { 'dense.md': text } });
  // 预算口径（M128）：单次 max 是负载敏感 flake——一次调度抖动就把与列表无关的
  // 改动打红（M119 r2 复核实证 master 亦间歇失败 1/4）。改为多轮加载采样后取 p95
  // （复用 scripts/perf 的 summarize，全仓唯一分位数实现），仍守"后台回调预算"语义。
  const rounds = 3;
  const durations: number[] = [];
  for (let round = 0; round < rounds; round += 1) {
    await page.goto('/');
    await page.locator('.ft-row[title="dense.md"]').click();
    await expect(page.locator('.cm-lp-list-marker').first()).toBeVisible({ timeout: 20000 });
    const sample: number[] = await page.evaluate(() => (window as any).listCallbacks);
    expect(sample.length, `第 ${round + 1} 轮 16ms 回调样本数`).toBeGreaterThan(190);
    durations.push(...sample);
  }
  const { p95, max } = summarize(durations);
  await info.attach('complete-callback-durations', { body: JSON.stringify({ p95, max, rounds, durations }), contentType: 'application/json' });
  // 预算 60ms（2026-09-16 Alex 裁决放宽自 40ms：master 间歇 p95 51.7ms，四方互证与代码
  // 改动无关，属环境噪声；随 dogfood 性能专项复核是否回调）。
  expect(p95).toBeLessThan(60);
  await page.locator('.cm-scroller').evaluate(el => { el.scrollTop = el.scrollHeight; });
  // 末端项显示编号 = "100000."（组首项 1 起 + 组内第 100000 项；源码字面 999999999 不参与）
  await expect(page.locator('.cm-lp-list-marker').filter({ hasText: '100000.' })).toHaveText('100000.[x]');
  expect(await readDocument(page)).toBe(text);
});

test('短编号标记区紧凑而非语法最大容量', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await open(page, '1. Short one\n2. Short two\n');
  const box = await page.locator('.cm-lp-list-line').first().evaluate(el => {
    const marker = el.querySelector('.cm-lp-list-marker')!;
    const text = marker.firstElementChild!.getBoundingClientRect();
    const outer = marker.getBoundingClientRect();
    return { marker: outer.width, text: text.width, gap: outer.right - text.right, line: el.getBoundingClientRect().width, available: el.getBoundingClientRect().width - parseFloat(getComputedStyle(el).paddingLeft) };
  });
  // 标记区宽度按「组最大显示编号字符数 × 数字单位宽」预分配（canvas 量 "0"，tabular-nums
  // 下数字等宽），右侧留 1ch 间隔；sans 族下 "." 比数字窄，渲染文本比预分配窄出的部分
  // 由 flex-end 右对齐留在左侧——C3 换族后不再有 mono 时代的零余量，余量上限 < 1 单位宽。
  const slack = box.marker - box.text - box.gap;
  expect(slack).toBeGreaterThanOrEqual(-0.5);
  expect(slack).toBeLessThan(8);
  expect(box.gap).toBeGreaterThan(3);
  expect(box.gap).toBeLessThan(12);
  expect(box.marker).toBeLessThan(35);
  // 行宽由 480px 定案改为窗格 80%（M100）后，可用文本宽不再对齐绝对像素阈值；
  // 约束不变：短编号标记区占行宽不足一成，九成以上留给正文
  expect(box.available).toBeGreaterThan(box.line * 0.9);
});

test('lazy continuation 行按顶层段落渲染在行首（M421；合同 docs/specs/lists.md 的 L1/L3）', async ({ page }) => {
  // 缺陷现场（M408 survey 定位、Alex 原话）：列表末尾 Enter 造空项 → 再 Enter 退出 → 键入字符，
  // 该行源码无缩进、被 lezer 解析进列表项内段落（CommonMark lazy continuation），旧判定按
  // 「项内段落」加 `--lp-list-body` ⇒ 字符落在列表项的缩进位置。Obsidian 1.14.4 live preview
  // 把同形态渲染在顶层左边距。
  //
  // 判据 = 文本第一个字符的 x：lazy 行（c = 0）== 顶层段落行（L1 的 X(0) = 0），缩进恰为 k 的真续行 ==
  // 顶层段落 + 该行的 `padding-inline-start`（= X(k) = 项正文列；反向对照——无条件关掉缩进会在这里红；
  // change show-list-leading-whitespace-dec12 起该内距是行首空白的悬挂量，行首空白可见），光标移到 lazy
  // 行上读数不变（L3）。非 k 缩进的列映射矩阵在 list-leading-whitespace-dec12.spec.ts。
  const text = '- alpha\nlazy line\n  indented line\n\nordinary paragraph\n';
  await open(page, text);
  const lazy = await textX(page, 'lazy line');
  const indented = await textX(page, 'indented line');
  const paragraph = await textX(page, 'ordinary paragraph');
  expect(Math.min(lazy, indented, paragraph), '三条读数都要真的落在文本上（取不到时 -1 会让断言红而不是空过）').toBeGreaterThan(0);
  // L1：lazy 行与顶层段落同 x
  expect(Math.abs(lazy - paragraph), 'lazy 行 MUST 按顶层段落渲染在行首').toBeLessThanOrEqual(1);
  // L1（c = k）：真续行仍在项正文起点（既不落到行首、也不留在缩进前）
  expect(indented, '带源码缩进的真续行 MUST 保持项内渲染').toBeGreaterThan(lazy + 4);
  const pad = await page.locator('.cm-line').filter({ hasText: 'indented line' }).first().evaluate(el => parseFloat(getComputedStyle(el).paddingInlineStart));
  expect(Math.abs((indented - paragraph) - pad), '真续行的正文起点 = 顶层段落 + 行首空白悬挂量（= 项正文列）').toBeLessThanOrEqual(1);
  // L3：光标落到 lazy 行上，渲染归属不变
  await page.locator('.cm-line').filter({ hasText: 'lazy line' }).first().click();
  await page.waitForTimeout(80);
  expect(Math.abs((await textX(page, 'lazy line')) - lazy), '判定 MUST NOT 依赖光标位置').toBeLessThanOrEqual(1);
  // 渲染归属只是渲染层事件：文档逐字节不变
  expect(await readDocument(page)).toBe(text);
});

/** M461 专用打开助手：裸行 fixture 里没有真列表 marker，`open()` 的
 *  marker 等待门不适用；只等编辑器就位。 */
async function openBare(page: Page, text: string) {
  await stubTauri(page, { entries: [{ path: 'lists.md', kind: 'file', size: text.length, mtime_ms: 0 }], files: { 'lists.md': text } });
  await page.goto('/');
  await page.locator('.ft-row[title="lists.md"]').click();
  await expect(page.locator('.cm-content')).toBeVisible();
}

test('裸 marker 行光标驻留进入列表编辑态、离开还原（M461；合同 docs/specs/lists.md 的 B1/B2）', async ({ page }) => {
  // 缺陷现场（Alex 2026-10-12 dogfood）：`para\n1. ` 的行是段落 lazy continuation，
  // 树驱动渲染不认。本 change 按文本模式特判：判据选区与行相接（含端点）时按列表
  // 项首行渲染，离开即还原；B2：全程不改文档。
  const text = 'ordinary paragraph\n1. \n';
  await openBare(page, text);
  // 光标在段落行尾（= 裸行行首前一字符，B1 的负侧）：不触发。
  await page.locator('.cm-line').filter({ hasText: 'ordinary paragraph' }).click();
  await page.keyboard.press('End');
  await expect(page.locator('.cm-lp-bare')).toHaveCount(0);
  // 光标移上裸行：进入编辑态（cm-lp-bare 行 + 字面标记 widget）。
  await page.locator('.cm-line').nth(1).click();
  await expect(page.locator('.cm-lp-bare')).toHaveCount(1);
  await expect(page.locator('.cm-lp-bare .cm-lp-list-marker')).toHaveText('1.');
  // B1 正侧：光标回到行首（marker 之前）仍算驻留。
  await page.keyboard.press('Home');
  await expect(page.locator('.cm-lp-bare')).toHaveCount(1);
  // 光标离开：还原字面文本。
  await page.locator('.cm-line').filter({ hasText: 'ordinary paragraph' }).click();
  await expect(page.locator('.cm-lp-bare')).toHaveCount(0);
  // B2：三种门控状态下文档逐字节不变。
  expect(await readDocument(page)).toBe(text);
});

test('裸 marker 行 Enter 两态：非 1 起号续行、空项退出、单步撤销（M461）', async ({ page }) => {
  const text = 'ordinary paragraph\n';
  await openBare(page, text);
  await page.locator('.cm-line').filter({ hasText: 'ordinary paragraph' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  // 非 1 起号（5.）不能打断段落 → 裸行编辑态。
  await page.keyboard.type('5. abc');
  await expect(page.locator('.cm-lp-bare')).toHaveCount(1);
  // 有内容 Enter = 续行：字面序号 +1、光标落在新 marker 后。
  // 每步之间留一拍：CM 历史按 500ms 静默分组，快键连发会把多条编辑并进一个撤销组，
  // 干扰下一条「一次撤销一步」的判据（单事务本身由单测层钉）。
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  expect(await readDocument(page)).toBe('ordinary paragraph\n5. abc\n6. \n');
  // 新行仍是裸空项 → 再 Enter = 退出：删标记留空行、不新增行。
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  expect(await readDocument(page)).toBe('ordinary paragraph\n5. abc\n\n');
  // 一次撤销一步：回到退出前。
  await page.waitForTimeout(600);
  await page.keyboard.press('Meta+z');
  expect(await readDocument(page)).toBe('ordinary paragraph\n5. abc\n6. \n');
  // 1. 起号有内容时语法树接管（真列表），回上游续行——cm-lp-bare 退场。
  await openBare(page, text);
  await page.locator('.cm-line').filter({ hasText: 'ordinary paragraph' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. first');
  await expect(page.locator('.cm-lp-bare')).toHaveCount(0);
  await page.keyboard.press('Enter');
  expect(await readDocument(page)).toBe('ordinary paragraph\n1. first\n2. \n');
});

test('裸 marker 行第一次 Backspace 即删标记，真列表对照与撤销不变', async ({ page }) => {
  const bareText = 'ordinary paragraph\n1. \n';
  await openBare(page, bareText);
  await page.locator('.cm-line').nth(1).click();
  await page.keyboard.press('End');
  await expect(page.locator('.cm-lp-bare')).toHaveCount(1);
  await page.keyboard.press('Backspace');
  expect(await readDocument(page), '第一次 Backspace MUST 删除裸 marker，不得空吞').toBe('ordinary paragraph\n\n');
  await page.waitForTimeout(600);
  await page.keyboard.press('Meta+z');
  expect(await readDocument(page), '一次撤销恢复删除前').toBe(bareText);

  const realListText = 'ordinary paragraph\n\n1. \n';
  await openBare(page, realListText);
  await page.locator('.cm-line').nth(2).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  expect(await readDocument(page), '真列表仍走上游删除，第一次 Backspace 即生效').toBe('ordinary paragraph\n\n\n');
});

test('setext 下线不进入裸行编辑态（M461）', async ({ page }) => {
  // `- ` 紧接段落是 setext 标题下线（Obsidian 同口径）——MUST NOT 进裸行编辑态。
  await openBare(page, 'para\n- \n');
  await page.locator('.cm-line').nth(1).click();
  await expect(page.locator('.cm-lp-bare')).toHaveCount(0);
  // `+ ` 同族 lazy 形态则进入（无序 glyph）。
  await openBare(page, 'para\n+ \n');
  await page.locator('.cm-line').nth(1).click();
  await expect(page.locator('.cm-lp-bare')).toHaveCount(1);
  await expect(page.locator('.cm-lp-bare .cm-lp-list-marker')).toHaveText('–');
  expect(await readDocument(page)).toBe('para\n+ \n');
});


interface ListInputCase {
  name: string;
  before: string;
  after: string;
  inserted: string;
  route: 'click' | 'model';
  markers: Array<{ line: number; source: string }>;
  target: number;
}

interface EditorSnapshot {
  doc: string;
  anchor: number;
  head: number;
}

const orderedEmpty = Array.from({ length: 7 }, (_, i) => `${i + 1}. `).join('\n') + '\n';
const listInputCases: ListInputCase[] = [
  {
    name: '连续空有序项：真实点击后普通 insertText',
    before: orderedEmpty,
    after: orderedEmpty.replace('7. \n', '7. a\n'),
    inserted: 'a',
    route: 'click',
    markers: Array.from({ length: 7 }, (_, i) => ({ line: i + 1, source: `${i + 1}. ` })),
    target: 6,
  },
  {
    name: '连续空有序项：模型选区后无 keydown 的组合提交',
    before: orderedEmpty,
    after: orderedEmpty.replace('7. \n', '7. 甲乙\n'),
    inserted: '甲乙',
    route: 'model',
    markers: Array.from({ length: 7 }, (_, i) => ({ line: i + 1, source: `${i + 1}. ` })),
    target: 6,
  },
  {
    name: '代表样本：bullet 空项',
    before: '- \n- \n- \n',
    after: '- \n- b\n- \n',
    inserted: 'b',
    route: 'model',
    markers: Array.from({ length: 3 }, (_, i) => ({ line: i + 1, source: '- ' })),
    target: 1,
  },
  {
    name: '代表样本：嵌套空项',
    before: '1. parent\n   1. \n   2. \n',
    after: '1. parent\n   1. nested\n   2. \n',
    inserted: 'nested',
    route: 'model',
    markers: [{ line: 1, source: '1. ' }, { line: 2, source: '   1. ' }, { line: 3, source: '   2. ' }],
    target: 1,
  },
  {
    name: '代表样本：裸 marker 行编辑态',
    before: 'ordinary paragraph\n1. \n',
    after: 'ordinary paragraph\n1. bare\n',
    inserted: 'bare',
    route: 'model',
    markers: [{ line: 2, source: '1. ' }],
    target: 0,
  },
];

function listContentPosition(doc: string, marker: { line: number; source: string }): number {
  const lines = doc.split('\n');
  let position = 0;
  for (let i = 0; i < marker.line - 1; i += 1) position += lines[i]!.length + 1;
  expect(lines[marker.line - 1]?.startsWith(marker.source), `fixture 第 ${marker.line} 行必须以 ${JSON.stringify(marker.source)} 起首`).toBe(true);
  return position + marker.source.length;
}

async function editorSnapshot(page: Page): Promise<EditorSnapshot> {
  return page.locator('.cm-content').evaluate(el => {
    const view = (el as unknown as { cmTile?: { root: { view: { state: { doc: { toString(): string }; selection: { main: { anchor: number; head: number } } } } } } }).cmTile?.root.view;
    if (!view) throw new Error('CodeMirror view inspection unavailable');
    return { doc: view.state.doc.toString(), anchor: view.state.selection.main.anchor, head: view.state.selection.main.head };
  });
}

async function setListContentCursor(page: Page, position: number): Promise<void> {
  await page.locator('.cm-content').evaluate((el, pos) => {
    const view = (el as unknown as { cmTile: { root: { view: { dispatch(spec: unknown): void; focus(): void } } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: pos } });
    view.focus();
  }, position);
}

async function listInputRendering(page: Page, positions: number[]) {
  return page.locator('.cm-content').evaluate((el, contentPositions) => {
    const rows = [...el.querySelectorAll<HTMLElement>('.cm-lp-list-line')];
    if (rows.length !== contentPositions.length) return null;
    return rows.map((line, index) => {
      const markers = line.querySelectorAll<HTMLElement>('.cm-lp-list-marker');
      const marker = markers[0];
      const style = marker ? getComputedStyle(marker) : null;
      const lineStyle = getComputedStyle(line);
      return {
        markerCount: markers.length,
        markerText: marker?.textContent ?? null,
        display: style?.display ?? null,
        fontSize: style?.fontSize ?? null,
        color: style?.color ?? null,
        lineHeight: style?.lineHeight ?? null,
        linePadding: lineStyle.paddingInlineStart,
        bodyX: line.getBoundingClientRect().left + parseFloat(lineStyle.paddingInlineStart),
      };
    });
  }, positions);
}

for (const fixture of listInputCases) {
  test(`L6 列表内容起点输入：${fixture.name}`, async ({ page }) => {
    await openBare(page, fixture.before);
    const positions = fixture.markers.map(marker => listContentPosition(fixture.before, marker));
    const target = fixture.markers[fixture.target]!;
    const targetPosition = positions[fixture.target]!;
    const afterPosition = targetPosition + fixture.inserted.length;

    if (fixture.route === 'click') {
      await page.locator('.cm-line').nth(target.line - 1).click();
    } else {
      await setListContentCursor(page, targetPosition);
    }
    await expect(page.locator('.cm-lp-list-line')).toHaveCount(fixture.markers.length);
    expect(await editorSnapshot(page)).toEqual({ doc: fixture.before, anchor: targetPosition, head: targetPosition });
    const beforeRendering = await listInputRendering(page, positions);
    if (beforeRendering === null) throw new Error('List rendering unavailable before input');
    for (const row of beforeRendering) {
      expect(row.markerCount).toBe(1);
      expect(row.bodyX).toBeGreaterThan(0);
      expect(row.display).not.toBeNull();
    }

    if (fixture.route === 'click') await page.keyboard.type(fixture.inserted);
    else await page.keyboard.insertText(fixture.inserted);
    await expect.poll(() => editorSnapshot(page)).toEqual({ doc: fixture.after, anchor: afterPosition, head: afterPosition });
    if (fixture.route === 'click') {
      expect(await page.locator('.cm-line').nth(target.line - 1).textContent()).toBe('7.a');
      expect((await editorSnapshot(page)).doc.split('\n')[6]).toBe('7. a');
    }
    await expect.poll(() => listInputRendering(page, positions)).toEqual(beforeRendering);
    await expect(page.locator('.modeline-path', { hasText: '（未保存）' })).toBeVisible();

    await page.keyboard.press('Meta+z');
    await expect.poll(() => editorSnapshot(page)).toEqual({ doc: fixture.before, anchor: targetPosition, head: targetPosition });
    await expect.poll(() => listInputRendering(page, positions)).toEqual(beforeRendering);
    await expect.poll(async () => (await dirtyReports(page)).at(-1)).toBe(false);

    await page.keyboard.press('Meta+Shift+z');
    await expect.poll(() => editorSnapshot(page)).toEqual({ doc: fixture.after, anchor: afterPosition, head: afterPosition });
    await expect.poll(() => listInputRendering(page, positions)).toEqual(beforeRendering);
    await expect.poll(async () => (await dirtyReports(page)).at(-1)).toBe(true);

    await page.keyboard.press('Meta+s');
    await expect(page.locator('.lumir-toast', { hasText: /^✓已保存$/ })).toBeVisible();
    await expect.poll(() => fileText(page, 'lists.md')).toBe(fixture.after);
    expect(await documentWrites(page)).toEqual([{ path: 'lists.md', content: fixture.after }]);
    await expect(page.locator('.modeline-path', { hasText: '（未保存）' })).toHaveCount(0);

    await page.keyboard.press('Meta+z');
    await expect.poll(() => editorSnapshot(page)).toEqual({ doc: fixture.before, anchor: targetPosition, head: targetPosition });
    await expect(page.locator('.modeline-path', { hasText: '（未保存）' })).toBeVisible();
    await expect.poll(async () => (await dirtyReports(page)).at(-1)).toBe(true);

    await page.keyboard.press('Meta+Shift+z');
    await expect.poll(() => editorSnapshot(page)).toEqual({ doc: fixture.after, anchor: afterPosition, head: afterPosition });
    await expect(page.locator('.modeline-path', { hasText: '（未保存）' })).toHaveCount(0);
    await expect.poll(async () => (await dirtyReports(page)).at(-1)).toBe(false);
    await expect.poll(() => listInputRendering(page, positions)).toEqual(beforeRendering);
  });
}

// ---------------------------------------------------------------------------
// 段首 marker 后 Enter：下一行文本左缘 = 顶层段落左缘（Alex 2026-11-21 现场）
// ---------------------------------------------------------------------------
// 修复前：`alpha\n  + ` 的空项退出留 `  `、`alpha\n  - `（setext 下线）的回落照抄 `  `
// ⇒ 在新行键入的字符落在普通段落左边 + 两个空格，而不是顶层段落左缘。
// 对照（MUST NOT 被本修复改动）：`- a\n  text` 的项内段落续行、`alpha\n  * a` 的真列表项、
// 代码块与引用——它们的缩进是结构，新行文本落点照旧在各自结构列上。

const INDENT_PARAGRAPH = 'ordinary paragraph';

/** 顶层段落的文本左缘基线（同一编辑器宽度，跨用例可比）。 */
async function paragraphLeft(page: Page): Promise<number> {
  await openBare(page, `${INDENT_PARAGRAPH}\n\nsecond paragraph`);
  const x = await textX(page, INDENT_PARAGRAPH);
  expect(x, '顶层段落的文本左缘必须取到真值').toBeGreaterThan(0);
  return x;
}

/** 在 `before` 的 `needle` 之后放光标、按 Enter、键入见证字符，返回见证字符的文本左缘 x。 */
async function enterThenType(page: Page, before: string, needle: string, witness: string): Promise<number> {
  await openBare(page, before);
  const at = before.indexOf(needle);
  expect(at, `fixture 里找不到 ${JSON.stringify(needle)}（判据会落空）`).toBeGreaterThanOrEqual(0);
  await setListContentCursor(page, at + needle.length);
  await page.keyboard.press('Enter');
  await page.keyboard.type(witness);
  return textX(page, witness);
}

test('段首 marker 后 Enter：下一行按顶层段落渲染（第 7/12 行）', async ({ page }) => {
  const baseline = await paragraphLeft(page);

  const bareEmpty = await enterThenType(page, `alpha\n  + \n\n${INDENT_PARAGRAPH}`, '+ ', 'zzindentbare');
  expect(bareEmpty, '裸空项退出后的新行文本必须落到顶层段落左缘').toBeGreaterThan(0);
  expect(Math.abs(bareEmpty - baseline), '第 7 行：新行 MUST 按顶层段落渲染').toBeLessThanOrEqual(1);

  const setext = await enterThenType(page, `alpha\n  - \n\n${INDENT_PARAGRAPH}`, '- ', 'zzindentsetext');
  expect(setext, 'setext 下线后的新行文本必须落到顶层段落左缘').toBeGreaterThan(0);
  expect(Math.abs(setext - baseline), '第 12 行：回落 MUST NOT 照抄行首空白').toBeLessThanOrEqual(1);

  const prose = await enterThenType(page, `  alpha\n\n${INDENT_PARAGRAPH}`, 'alpha', 'zzindentprose');
  expect(prose, '散文新行文本必须取到真值').toBeGreaterThan(0);
  expect(Math.abs(prose - baseline), '散文行前导空白 MUST NOT 复制给新行').toBeLessThanOrEqual(1);
});

test('对照：项内续行 / 真列表 / 代码块 / 引用的缩进不受本修复影响', async ({ page }) => {
  const baseline = await paragraphLeft(page);

  const continuation = await enterThenType(page, `- a\n  text\n\n${INDENT_PARAGRAPH}`, 'text', 'zzcontinuation');
  expect(continuation, '项内段落续行仍落在项正文列（上游结构缩进）').toBeGreaterThan(baseline + 4);

  const realList = await enterThenType(page, `alpha\n  * a\n\n${INDENT_PARAGRAPH}`, '* a', 'zzreallist');
  expect(realList, '真列表项的续行仍落在项正文列').toBeGreaterThan(baseline + 4);

  const fence = await enterThenType(page, '```js\n  beta();\n```\n\n' + INDENT_PARAGRAPH, 'beta();', 'zzfence');
  expect(fence, '围栏内沿用块内行首空白').toBeGreaterThan(baseline + 4);

  const quote = await enterThenType(page, `> quoted\n\n${INDENT_PARAGRAPH}`, 'quoted', 'zzquote');
  expect(quote, '引用续行保留 `> ` 前缀，正文在引用内容列').toBeGreaterThan(baseline + 4);
});
