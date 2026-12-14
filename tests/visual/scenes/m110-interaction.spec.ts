import { expect, test } from "@playwright/test";
import { Text } from "@codemirror/state";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { detectFrontmatter, firstBodyLineStart } from "../../../src/preview/frontmatter";
// Guards: openspec:editor-live-preview/live preview 装饰层
// Guards: openspec:editor-live-preview/光标可见位置与替换块指针入口
// Guards: openspec:keymap-commands/编辑器光标命令的硬化底座
// Guards: docs/specs/editor-caret.md#C3 — 装载与聚焦的初始光标
// Guards: docs/specs/editor-caret.md#C4 — 键盘垂直移动不落在替换块渲染面
// Guards: docs/specs/editor-caret.md#C6 — 水平移动在隐藏 inline 源码区间保持可见落点
// Guards: docs/specs/table-reading.md#3. 最终呈现与列规则

// M110 交互缺陷回归（真实桌面用户截图实证）：
// 2) 光标在 latex 公式附近 Ctrl-N 落到错误位置——moveVertically 跨块级 replace
//    widget（$$ 公式/frontmatter/mermaid 围栏）时一步扔到块另一侧；修复为钳制到块内
//    最近源码位（M110 先钳到边界；cursor-visibility-oct23 的 C4 改为推进块内一个字符并
//    显露源码——边界位置会让 CM 按整块 widget 画光标）。
// 3) Ctrl-F（forward char）无法进入 latex 公式区域——原生 contenteditable caret
//    进不了 CM replace 原子范围，在边界卡住后回弹跳过；修复为 CM 派发水平移动，
//    公式 span 作为唯一可进入原子范围逐字符放行（进入即显露源码，可编辑）。
// 4) 光标放入 callout 不显示源码、无法编辑——修复为光标/选区严格落入的行显露
//    > 与 [!type] 原文（与 math/mermaid 的选区显露同口径），其余行保持渲染态。

function cmSelection(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return { anchor: main.anchor, head: main.head, empty: main.empty, docLength: view.state.doc.length };
  });
}

function setCursor(page: import("@playwright/test").Page, pos: number) {
  return page.evaluate((p) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
}

const MATH_DOC = `公式前文字 $x+1$ 公式后文字。

$$
y = a + b
$$

末尾段落。
`;
// 位置锚点：行内公式 span = [6, 11)；块级公式 span = [20, 35)；末尾段落行首 = 37。

test("Ctrl-F 逐字符进入行内公式并显露源码，Ctrl-B 从右侧对称进入", async ({ page }) => {
  await stubTauri(page, { entries: [{ path: "m.md", kind: "file", size: MATH_DOC.length, mtime_ms: 0 }], files: { "m.md": MATH_DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="m.md"]').click();
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(1);

  // 从行首前进：到边界 6 时公式仍渲染；再走一步进入 span，源码显露
  await setCursor(page, 0);
  for (let i = 0; i < 6; i++) await page.keyboard.press("Control+f");
  expect((await cmSelection(page)).head).toBe(6);
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(1);
  await page.keyboard.press("Control+f");
  expect((await cmSelection(page)).head).toBe(7);
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(0);
  await expect(page.locator(".cm-line").first()).toHaveText("公式前文字 $x+1$ 公式后文字。");
  // 继续逐字符穿越源码（修复前：在边界卡住两次后整体跳过到 11，永不进入）
  await page.keyboard.press("Control+f");
  expect((await cmSelection(page)).head).toBe(8);
  // 走出右边界后恢复渲染
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+f");
  expect((await cmSelection(page)).head).toBe(11);
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(1);

  // 对称方向：从公式右边界 Ctrl-B 进入
  await setCursor(page, 11);
  await page.keyboard.press("Control+b");
  expect((await cmSelection(page)).head).toBe(10);
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(0);

  expect(await readDocument(page)).toBe(MATH_DOC);
});

test("Ctrl-F 进入块级公式后源码显露可编辑", async ({ page }) => {
  await stubTauri(page, { entries: [{ path: "m.md", kind: "file", size: MATH_DOC.length, mtime_ms: 0 }], files: { "m.md": MATH_DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="m.md"]').click();
  await expect(page.locator(".cm-lp-math-block")).toHaveCount(1);
  // 光标放到 $$ 行首（span.from = 20），Ctrl-F 进入块内 → 块级装饰显露源码
  await setCursor(page, 20);
  await page.keyboard.press("Control+f");
  expect((await cmSelection(page)).head).toBe(21);
  await expect(page.locator(".cm-lp-math-block")).toHaveCount(0);
  expect(await readDocument(page)).toBe(MATH_DOC);
});

test("Ctrl-N 跨块级公式推进块内最近源码行而非一次跳过", async ({ page }) => {
  await stubTauri(page, { entries: [{ path: "m.md", kind: "file", size: MATH_DOC.length, mtime_ms: 0 }], files: { "m.md": MATH_DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="m.md"]').click();
  await expect(page.locator(".cm-lp-math-block")).toHaveCount(1);
  await setCursor(page, 0);
  // 修复前：一次 Ctrl-N 从 0 直接落到 37（块另一侧），跨过整个公式。
  // M110 修到「钳到近端边界」（20）；cursor-visibility-oct23 的 C4 再进一步：边界位置
  // 会被 CM 按整块 widget 的包围盒画光标（一条贯穿整块的竖线），所以落点推进**块内**一个字符
  // （21 = 块起始 +1），并因严格重叠显露源码；仍然不一步跨过整块。
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(19); // 空行（M399 起正常行高，逐行经过）
  await expect(page.locator(".cm-lp-math-block"), "停在块前的空行：渲染态").toHaveCount(1);
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(21); // 块内最近源码位（20 的边界 → 21）
  await expect(page.locator(".cm-lp-math-block"), "落点进块：显露源码（C1/C4）").toHaveCount(0);
  // 进块之后块已显露为源码：后续 Ctrl-N 在源码行之间逐行经过（不再按整块跳过）。
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(24); // 块内第 2 行（goal column 保持）
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(34); // 块内末行
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(36); // 越过块，落在块下空行（M399 起空行逐行经过）
  await page.keyboard.press("Control+n");
  expect((await cmSelection(page)).head).toBe(37); // 再按到末尾段落
  // 对称方向：从块下方 Ctrl-P 先落空行，再按才推进块内（35 的边界 → 34）
  await page.keyboard.press("Control+p");
  expect((await cmSelection(page)).head).toBe(36); // 空行
  await page.keyboard.press("Control+p");
  expect((await cmSelection(page)).head).toBe(34);
  await expect(page.locator(".cm-lp-math-block"), "反向落点同样显露源码").toHaveCount(0);
  expect(await readDocument(page)).toBe(MATH_DOC);
});

const CALLOUT_DOC = `> [!note] 标题
> 第一行正文。
> 第二行正文。

普通段落。
`;

test("callout 光标所在行：`>` 恒不显露（容器前缀恒渲染，裁决 B），首行 [!type] 显露可编辑，其余行保持渲染态", async ({ page }) => {
  await stubTauri(page, { entries: [{ path: "c.md", kind: "file", size: CALLOUT_DOC.length, mtime_ms: 0 }], files: { "c.md": CALLOUT_DOC } });
  await page.goto("/");
  await page.locator('.ft-row[title="c.md"]').click();
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(1);
  const lines = page.locator(".cm-lp-callout-line");
  await expect(lines).toHaveCount(3);
  // 渲染态：所有行不显示 >
  for (let i = 0; i < 3; i++) expect(await lines.nth(i).textContent()).not.toContain(">");

  // 光标进入第二行：`>` 仍不显露（change unify-quote-prefix-reveal-dec14），其余行保持渲染
  await lines.nth(1).click({ position: { x: 60, y: 8 } });
  expect((await cmSelection(page)).empty).toBeTruthy();
  expect(await lines.nth(1).textContent()).toBe("第一行正文。");
  expect(await lines.nth(0).textContent()).not.toContain(">");
  expect(await lines.nth(2).textContent()).not.toContain(">");
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(1);

  // 光标进入首行：[!note] 标记源码显露（类型标签消失），类型可编辑。
  // 落点选在标题文字中段（x=80）：C7 双段标签后类型标签 widget 占行首 ~75px，点在标签上
  // 光标只会停在行首 pos 0，而显露口径是严格重叠（空光标在行首/行尾不触发，见
  // livePreview.ts touchesSelection）——必须落在行内文本上才进入编辑态。
  await lines.nth(0).click({ position: { x: 80, y: 8 } });
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(0);
  expect(await lines.nth(0).textContent()).toContain("[!note] 标题");
  expect(await lines.nth(0).textContent()).not.toContain(">");

  // 在正文行输入：编辑生效且只动光标行源码。落点 x 不按字面值像素猜（C7 后 callout 正文
  // 13px，字宽随字号档变）——用 CM 的 coordsAtPos 取「第一行」之后的真实坐标再点。
  const targetX = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const pos = view.state.doc.toString().indexOf("第一行") + "第一行".length;
    return view.coordsAtPos(pos)?.left ?? null;
  });
  expect(targetX, "coordsAtPos 应给出落点坐标").not.toBeNull();
  const box1 = (await lines.nth(1).boundingBox())!;
  await lines.nth(1).click({ position: { x: targetX! - box1.x, y: 8 } });
  await page.keyboard.type("X");
  expect(await readDocument(page)).toContain("第一行X正文。");

  // 光标移出 callout：恢复渲染态
  await page.locator(".cm-line", { hasText: "普通段落" }).click({ position: { x: 20, y: 8 } });
  await expect(page.locator(".cm-lp-callout-type")).toHaveCount(1);
  expect(await lines.nth(1).textContent()).not.toContain(">");
});

// 缺陷 1/5/6 回归：真实世界宽表（单元格带对齐填充空格、长内容折行）。
// 5/6 的根因是 cell max-inline-size 用 ch——表头粗体的 ch 更宽（WebKit 实测
// 394.7px vs 正文 362.5px），轨道按表头贡献撑宽后正文 cell 被自身上限钳住，
// 表头/数据行边界错位 32px、列边线错乱。修复口径按 M119 宽度合同
//（docs/specs/table-reading.md §3、style.css）：cell 不设固定像素上限，列宽回归
// 内容自然宽（minmax(min-content, max-content) 轨道），自然宽超栏宽时整表横滚。
// 缺陷 1（双击表头落到第二行）未能在任一引擎复现，以双击断言看守几何修复后的行为。
const PADDED_TABLE = `| API              | 说明                                                                                                | 备注     |
| ---------------- | --------------------------------------------------------------------------------------------------- | -------- |
| \`get\`            | 获取数据：枚举 \`extension_save\` / \`share_sheet\` / \`web_button\` / \`import\` / \`api\` / \`cli\`（扩展页内保存弹层） | 无       |
| \`post\`           | 提交数据                                                                                              | 需要鉴权 |
`;

test("宽表：表头与数据行各列边界一致，双击表头选中表头词", async ({ page }) => {
  await stubTauri(page, { entries: [{ path: "t.md", kind: "file", size: PADDED_TABLE.length, mtime_ms: 0 }], files: { "t.md": PADDED_TABLE } });
  await page.goto("/");
  await page.locator('.ft-row[title="t.md"]').click();
  await expect(page.locator(".cm-lp-table-scroll")).toHaveCount(1);
  // 几何不变量（缺陷 5/6）：每列的表头/数据 cell 左右边缘一致
  const grid = await page.locator(".cm-lp-table-row").evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll<HTMLElement>(".cm-lp-table-cell")].map((c) => {
      const b = c.getBoundingClientRect();
      return { left: b.left, right: b.right };
    })));
  expect(grid.length).toBe(3);
  for (let col = 0; col < 3; col++) {
    for (let row = 1; row < 3; row++) {
      expect(Math.abs(grid[row][col].left - grid[0][col].left), `列 ${col} 左边缘错位`).toBeLessThan(1);
      expect(Math.abs(grid[row][col].right - grid[0][col].right), `列 ${col} 右边缘错位`).toBeLessThan(1);
    }
  }
  // 缺陷 1：双击表头 "API" 选中表头词（第 1 行），不是第二行
  await page.locator(".cm-lp-table-row").first().locator(".cm-lp-table-cell", { hasText: "API" }).dblclick({ position: { x: 16, y: 16 } });
  const sel = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return { text: view.state.sliceDoc(main.from, main.to), line: view.state.doc.lineAt(main.head).number };
  });
  expect(sel.text).toBe("API");
  expect(sel.line).toBe(1);
  expect(await readDocument(page)).toBe(PADDED_TABLE);
});

const LONG_A = Array.from({ length: 200 }, (_, i) => `文件 A 第 ${i + 1} 行内容。`).join("\n\n");
const DOC_B = `---
title: 测试文档
---

# 标题 B

第一段正文内容。
`;

test("打开文件后选区复位（有 frontmatter 时 = 正文首行）、滚动归顶，点击落点即光标", async ({ page }) => {
  await stubTauri(page, {
    entries: [
      { path: "a.md", kind: "file", size: LONG_A.length, mtime_ms: 0 },
      { path: "b.md", kind: "file", size: DOC_B.length, mtime_ms: 0 },
    ],
    files: { "a.md": LONG_A, "b.md": DOC_B },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="a.md"]').click();
  await page.locator(".cm-line", { hasText: "文件 A 第 1 行" }).waitFor();
  // 在旧文档制造非顶部滚动与选区
  await page.locator(".cm-line", { hasText: "文件 A 第 1 行" }).click({ position: { x: 40, y: 8 } });
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.up("Shift");
  for (let i = 0; i < 10; i++) await page.keyboard.press("PageDown");
  // 打开新文件：选区必须干净复位、滚动回顶部（缺陷 7：不得有残留选区/错误落点）。
  // cursor-visibility-oct23 的 C3：有 frontmatter 时「干净复位」= 块之后第一条可见正文行
  // ——装载复位的 0 就是 fm.from，聚焦时那里会画出覆盖整块高度的光标。
  await page.locator('.ft-row[title="b.md"]').click();
  await page.locator(".cm-lp-frontmatter").waitFor();
  const state = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const main = view.state.selection.main;
    return {
      anchor: main.anchor, head: main.head, empty: main.empty,
      scrollTop: (document.querySelector(".cm-scroller") as HTMLElement).scrollTop,
      native: window.getSelection()?.toString() ?? "",
    };
  });
  expect(state.empty).toBeTruthy();
  const fmB = detectFrontmatter(Text.of(DOC_B.split("\n")));
  expect(fmB, "DOC_B 必须带 frontmatter（否则这条断言没有输入）").not.toBeNull();
  const bodyB = firstBodyLineStart(Text.of(DOC_B.split("\n")), fmB!);
  expect(state.head, "初始光标 = frontmatter 之后第一条可见正文行（C3）").toBe(bodyB);
  expect(state.scrollTop).toBe(0);
  expect(state.native).toBe("");
  // 点击标题行：光标落在点击处，为空选区
  await page.locator(".cm-line", { hasText: "标题 B" }).click({ position: { x: 30, y: 10 } });
  const after = await cmSelection(page);
  expect(after.empty).toBeTruthy();
  expect(after.head).toBeGreaterThan(0);
  expect(await readDocument(page)).toBe(DOC_B);
});

// 缺陷 1 实证 fixture（/tmp/lumir-m102-acceptance/列表与保存.md）：frontmatter +
// 两张表格的累计块级间距使 heightmap 漂移 54px（≈1.6 行）的场景。
const ACCEPTANCE_DOC = `---
title: M102/M103 复验
---

# 标题一

## 标题二

- 列表项一
- 列表项二
- 列表项三

## 短内容表格

| 名称 | 状态 |
|------|------|
| 表格 |s 正常 |

## 含代码的表格

| API | 说明 |
|-----|------|
| \`document_save\` | 保存文档 |
| \`fs_read_snapshot\` | 读取快照 |
`;

test("缺陷1：物理节奏双击表头选中表头词（frontmatter+多表 heightmap 场景）", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "列表与保存.md", kind: "file", size: ACCEPTANCE_DOC.length, mtime_ms: 0 }],
    files: { "列表与保存.md": ACCEPTANCE_DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="列表与保存.md"]').click();
  const api = page.locator(".cm-lp-table-cell", { hasText: "API" });
  await api.waitFor();
  // M399 空行正常行高化后文档变高，「含代码的表格」的自然位置落到视口底部、表头 cell
  // 中心被 modeline 遮挡（elementFromPoint 实测命中 modeline）——先把它滚进可视区再取点。
  await api.first().scrollIntoViewIfNeeded();

  // 几何不变量：每个表格行内任意点经 posAtCoords 必须映射回本行。
  // 缺陷 1 根因——块级 margin（frontmatter widget / 表格 wrapper）对 CM6 的
  // border-box 高度测量不可见，heightmap 按 margin 累计漂移，y→行映射下移 1-2 行。
  const badRows = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const bad: string[] = [];
    for (const row of Array.from(document.querySelectorAll(".cm-lp-table-row")) as HTMLElement[]) {
      const cell = row.querySelector(".cm-lp-table-cell") as HTMLElement;
      const r = cell.getBoundingClientRect();
      const pos = view.posAtCoords({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
      const node = view.domAtPos(pos).node as Node;
      const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null;
      if (el?.closest(".cm-line") !== row) bad.push(row.textContent ?? "?");
    }
    return bad;
  });
  expect(badRows).toEqual([]);

  // 点击点取在 "API" 文本字形上（cell 中心落在尾随空白，wordAt 会取不到词；
  // 表头 cell 文本被内层 span 包裹，用 TreeWalker 找深层文本节点）
  const point = await page.evaluate(() => {
    const cell = [...document.querySelectorAll(".cm-lp-table-cell")].find((c) => c.textContent?.trim() === "API")!;
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let textNode: Node | null = null;
    while ((textNode = walker.nextNode())) if (textNode.textContent?.includes("API")) break;
    const range = document.createRange();
    const start = textNode!.textContent!.indexOf("API");
    range.setStart(textNode!, start + 1);
    range.setEnd(textNode!, start + 2);
    const r = range.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });

  // 物理双击节奏：mousedown/mouseup 间隔 ~80ms，两次点击间隔 ~300ms，
  // 第二次 clickCount=2（真实触控板双击的事件序列）。
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  // 第一次单击：光标必须落在表头行，不是下一行
  const first = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.doc.lineAt(view.state.selection.main.head).text;
  });
  expect(first).toBe("| API | 说明 |");
  await page.waitForTimeout(300);
  await page.mouse.click(point.x, point.y, { clickCount: 2, delay: 80 });
  // 双击：选中表头词 API（缺陷 1：曾选中下一行 document_save）
  const word = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const m = view.state.selection.main;
    return view.state.doc.sliceString(m.from, m.to);
  });
  expect(word).toBe("API");
  expect(await readDocument(page)).toBe(ACCEPTANCE_DOC);
});
