// 列表语义稳定化（change stabilize-list-editing-semantics-dec05）的 Chromium 真编辑器场景。
//
// 分工：
//   - `tests/unit/list-structure-continuity.test.ts` 判生产 Enter 命令体的文档 / 选区 /
//     语义结构 / 一次 undo；`tests/unit/reveal-only-guard.test.ts` 判显示与按键只读语法树（ADR 0012）；
//   - 本场景补真 `EditorView` + 真键盘 + 真 DOM 的那一半：两条 dogfood 路径的逐键终态、
//     可见 marker 数量与无混排、行高 / padding 几何、一次 undo / redo、直接装载多行 marker 形
//     段落与 `para\n2. abc` 的逐行原文；change require-list-marker-separator-dec05 起补分隔空白
//     门控：无空格真空项的原文呈现（S1）、caret 离开恢复、命令分流与 IME 全生命周期。change
//     retire-bare-marker-editing-state 起：段落后的 marker 形文本行（有无分隔空白）一律原文
//     （S2），敲下首字才转换为列表——普通键入在同一拍、输入法在提交候选时（S4）。change preserve-list-split-separator-dec05
//     起补正文起点拆分的旧空项分隔：连续三次 Enter 的精确文档、旧空项活动行的 marker /
//     悬挂缩进 / 原子步，以及存量无空格空项直接装载仍 reveal、零改写。
//
// 判据全部落在 `EditorState.doc`（源码真源）与 DOM 计算属性 / marker 数量（呈现真源）上；
// 不写像素基线（结构断言，不触发基线更新）。所有 fixture 为合成文本。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/有序列表 Enter 的结构连续性与稳定终态
// Guards: openspec:editor-live-preview/真列表无空格空项的活动呈现
// Guards: docs/specs/lists.md#S1 — 真列表无空格空项的活动呈现（显露）
// Guards: docs/specs/lists.md#S2 — 非结构行按字面显示，与光标无关
// Guards: docs/specs/lists.md#S4 — 转换时刻
// Guards: docs/specs/lists.md#L10 — 有序列表 Enter 的结构连续性（change stabilize-list-editing-semantics-dec05）

const PATH = "list-semantics-dec05.md";

async function openDoc(page: Page, text: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: PATH, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [PATH]: text },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${PATH}"]`).click();
  await expectCurrentDoc(page, PATH);
}

async function setCaret(page: Page, pos: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: p } });
  }, pos);
}

async function caret(page: Page): Promise<number> {
  return page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.selection.main.head as number;
  });
}

interface LineFacts {
  text: string;
  markerCount: number;
  markerText: string[];
  markerFreeText: string;
  height: number;
  paddingTop: string;
  paddingBottom: string;
  classes: string;
  /** 行装饰写出的悬挂缩进（`--lp-list-body`）；空串 = 不施加。 */
  bodyVar: string;
  /** 行内第一段正文文本的左缘（排除 marker widget 自己的文本）；无正文为 null。 */
  textLeft: number | null;
}

async function lineFacts(page: Page): Promise<LineFacts[]> {
  return page.locator(".cm-content").evaluate((el) => [...el.querySelectorAll<HTMLElement>(".cm-line")].map((line) => {
    const markers = [...line.querySelectorAll<HTMLElement>(".cm-lp-list-marker")];
    const clone = line.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".cm-lp-list-marker, .cm-lp-task-marker").forEach((node) => node.remove());
    const rect = line.getBoundingClientRect();
    const style = getComputedStyle(line);
    let textLeft: number | null = null;
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node.textContent ?? "").trim()) continue;
      if (node.parentElement?.closest(".cm-lp-list-marker")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = Array.from(range.getClientRects()).find((candidate) => candidate.width > 0 || candidate.height > 0);
      if (box) {
        textLeft = box.left;
        break;
      }
    }
    return {
      text: line.textContent ?? "",
      markerCount: markers.length,
      markerText: markers.map((marker) => marker.textContent ?? ""),
      markerFreeText: clone.textContent ?? "",
      height: rect.height,
      paddingTop: style.paddingTop,
      paddingBottom: style.paddingBottom,
      classes: line.className,
      bodyVar: line.style.getPropertyValue("--lp-list-body"),
      textLeft,
    };
  }));
}

/** marker 恢复与组宽发布是 16ms 起跳的后台链；等两次连续读数一致再断言。 */
async function settledLineFacts(page: Page, timeoutMs = 3000): Promise<LineFacts[]> {
  const deadline = Date.now() + timeoutMs;
  let previous = await lineFacts(page);
  while (Date.now() < deadline) {
    await page.waitForTimeout(16);
    const next = await lineFacts(page);
    if (JSON.stringify(next) === JSON.stringify(previous)) return next;
    previous = next;
  }
  return previous;
}

/** 真列表行：marker widget 在场，且去掉 widget 后的可见文本不以源码 marker 开头（无混排）。 */
function expectRealListLine(row: LineFacts, label: string): void {
  expect(row.markerCount, `${label}: 每个可见真列表项恰有一个 marker`).toBe(1);
  expect(row.markerFreeText, `${label}: 源码 marker 不得以原文混入`).not.toMatch(/^\s*\d+[.)](\s|$)/);
  expect(row.paddingTop, `${label}: 纵向 padding 必须是 0`).toBe("0px");
  expect(row.paddingBottom, `${label}: 纵向 padding 必须是 0`).toBe("0px");
}

test("dogfood 路径 1：顶层首项正文起点 Enter → 必要空行、三个可见 marker、一次 undo/redo", async ({ page }) => {
  const doc = "aaaa\n1. bbbbbbb\n2. ccccccc";
  const caretAt = doc.indexOf("bbbbbbb");
  const expected = "aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc";
  await openDoc(page, doc);
  await setCaret(page, caretAt);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(2);

  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(expected);
  expect(await caret(page)).toBe(expected.indexOf("bbbbbbb"));
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(3);

  const rows = await settledLineFacts(page);
  expect(rows).toHaveLength(5);
  const reference = rows[0].height;
  for (const [index, label] of [[2, "1."], [3, "2."], [4, "3."]] as const) {
    const row = rows[index];
    expectRealListLine(row, label);
    expect(row.markerText, `${label}: 显示编号`).toEqual([label]);
    expect(Math.abs(row.height - reference), `${label}: 行高与普通段落一致`).toBeLessThanOrEqual(0.5);
  }
  expect(rows[2].markerFreeText.trim(), "空首项的可见正文为空").toBe("");
  expect(rows[3].markerFreeText, "第二项正文").toContain("bbbbbbb");
  expect(rows[4].markerFreeText, "第三项正文").toContain("ccccccc");

  // 一次 undo 逐字恢复；一次 redo 恢复编辑后（空行 / 拆分 / 重编号同属一个事务）。
  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).toBe(doc);
  expect(await caret(page)).toBe(caretAt);
  await page.keyboard.press("Meta+Shift+z");
  await expect.poll(() => readDocument(page)).toBe(expected);
  expect(await caret(page)).toBe(expected.indexOf("bbbbbbb"));
  // 同一路径重复到达（redo）：稳定终态逐项与首次 Enter 后一致。
  expect(await settledLineFacts(page)).toEqual(rows);
});

test("dogfood 路径 2：`)` 分隔符同构（空行 + 保留空首项分隔）", async ({ page }) => {
  const doc = "aaaa\n1) bbbbbbb\n2) ccccccc";
  const expected = "aaaa\n\n1) \n2) bbbbbbb\n3) ccccccc";
  await openDoc(page, doc);
  await setCaret(page, doc.indexOf("bbbbbbb"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(expected);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(3);
  const rows = await settledLineFacts(page);
  expect(rows).toHaveLength(5);
  // 显示编号沿用 CommonMark 的「恒带尾点」口径：`)` 只影响源码分隔符。
  for (const [index, label] of [[2, "1."], [3, "2."], [4, "3."]] as const) {
    expectRealListLine(rows[index], label);
    expect(rows[index].markerText).toEqual([label]);
  }
});

test("组合容器：引用 × 外层列表补 `   >` 空行，三个 marker 与几何稳定", async ({ page }) => {
  const doc = "- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc";
  const expected = "- parent\n   > aaaa\n   >\n   > 1. \n   > 2. bbbbbbb\n   > 3. ccccccc";
  await openDoc(page, doc);
  await setCaret(page, doc.indexOf("bbbbbbb"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(expected);
  expect(await caret(page)).toBe(expected.indexOf("bbbbbbb"));
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(4);

  const rows = await settledLineFacts(page);
  expect(rows).toHaveLength(6);
  const source = await readDocument(page);
  expect(source.split("\n")[2], "必要空行源码只含外层缩进与引用前缀").toBe("   >");
  expect(rows[2].text.trim(), "必要空行渲染为空白引用行").toBe("");
  for (const [index, label] of [[3, "1."], [4, "2."], [5, "3."]] as const) {
    expectRealListLine(rows[index], label);
    expect(rows[index].markerText).toEqual([label]);
    expect(Math.abs(rows[index].height - rows[0].height), `${label}: 行高`).toBeLessThanOrEqual(0.5);
  }
});

test("稳定终态不依赖到达路径：Enter 产生态与直接装载同一文档的逐行读数相同", async ({ page }) => {
  const input = "aaaa\n1. bbbbbbb\n2. ccccccc";
  const expected = "aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc";
  await openDoc(page, input);
  await setCaret(page, input.indexOf("bbbbbbb"));
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe(expected);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(3);
  const viaEnter = await settledLineFacts(page);

  await openDoc(page, expected);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(3);
  const direct = await settledLineFacts(page);
  expect(direct, "同一文档与选区的稳定呈现不得依赖输入路径 / 缓存历史").toEqual(viaEnter);
});

test("连续三次正文起点 Enter：旧空项保留分隔空白，caret 进入仍有 marker / 悬挂缩进与原子步", async ({ page }) => {
  const doc = "1. alpha";
  const expected = "1. \n2. \n3. \n4. alpha";
  await openDoc(page, doc);
  await setCaret(page, "1. ".length);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
  for (const step of ["1. \n2. alpha", "1. \n2. \n3. alpha", expected]) {
    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page)).toBe(step);
    expect(await caret(page), "caret 落在新 item 正文起点").toBe(step.indexOf("alpha"));
  }
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(4);

  let rows = await settledLineFacts(page);
  expect(rows).toHaveLength(4);
  for (const [index, label] of [[0, "1."], [1, "2."], [2, "3."], [3, "4."]] as const) {
    expectRealListLine(rows[index], label);
    expect(rows[index].markerText, `${label}: 显示编号`).toEqual([label]);
    expect(rows[index].bodyVar, `${label}: 真列表悬挂缩进`).not.toBe("");
  }
  expect(rows.slice(0, 3).map((row) => row.markerFreeText.trim())).toEqual(["", "", ""]);
  expect(rows[3].markerFreeText).toContain("alpha");

  // caret 进入第一个旧空项：带分隔空白，不命中无空格原文例外——marker 与悬挂缩进保持。
  await setCaret(page, "1. ".length);
  rows = await settledLineFacts(page);
  expectRealListLine(rows[0], "1. 活动行");
  expect(rows[0].markerFreeText.trim(), "旧空项可见正文为空").toBe("");
  expect(rows[0].bodyVar, "旧空项活动行仍有悬挂缩进").not.toBe("");

  // 隐藏区间仍是原子步：行首一次 → 直接到正文起点（= 行尾）。
  await setCaret(page, 0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => caret(page)).toBe("1. ".length);
  expect(await readDocument(page), "呈现与导航不得改写文档").toBe(expected);

  // 一次 undo 只撤回最后一次 Enter。
  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).toBe("1. \n2. \n3. alpha");
  expect(await caret(page), "undo 恢复第三次按键前选区").toBe("1. \n2. \n3. ".length);
});

test("存量无空格空项不被迁移：活动行仍 reveal 原文，caret 离开恢复 marker，零改写", async ({ page }) => {
  // 合同场景「存量无空格空项不被迁移」：直接装载、未执行显式编辑时文档逐字不变；
  // 活动行按既有无空格真空项规则显示原文，离开后恢复列表渲染。
  const doc = "1. alpha\n2.\n3. omega";
  await openDoc(page, doc);
  await setCaret(page, doc.indexOf("2.") + 2);
  let rows = await settledLineFacts(page);
  expect(rows).toHaveLength(3);
  expectRawLine(rows[1], "2.", "存量无空格空项活动行");
  expect(rows[0].markerCount, "相邻非空项仍按真列表渲染").toBe(1);
  expect(rows[2].markerCount, "相邻非空项仍按真列表渲染").toBe(1);
  expect(await readDocument(page)).toBe(doc);

  await setCaret(page, doc.length);
  rows = await settledLineFacts(page);
  expect(rows[1].markerCount, "离开后恢复 marker").toBe(1);
  expect(rows[1].markerText).toEqual(["2."]);
  expect(rows[1].bodyVar, "离开后恢复悬挂缩进").not.toBe("");
  expect(await readDocument(page)).toBe(doc);
});

test("反例回归：tab / 四空格 / 引用 tab 的首项正文起点 Enter 仍保持 OrderedList", async ({ page }) => {
  const cases = [
    {
      name: "tab",
      doc: "aaaa\n1.\tbbbbbbb\n2.\tccccccc",
      token: "bbbbbbb",
      expected: "aaaa\n\n1.\t\n2.\tbbbbbbb\n3.\tccccccc",
    },
    {
      name: "四空格",
      doc: "aaaa\n1.    bbbbbbbb\n2.    cccccccc",
      token: "bbbbbbbb",
      expected: "aaaa\n\n1.    \n2.    bbbbbbbb\n3.    cccccccc",
    },
    {
      name: "引用 tab",
      doc: ">\taaaa\n>\t1. bbbbbbb\n>\t2. ccccccc",
      token: "bbbbbbb",
      expected: ">\taaaa\n>\n>\t1. \n>\t2. bbbbbbb\n>\t3. ccccccc",
    },
  ];
  for (const item of cases) {
    await openDoc(page, item.doc);
    await setCaret(page, item.doc.indexOf(item.token));
    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page), { message: item.name }).toBe(item.expected);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count(), { message: item.name }).toBe(3);
    const rows = await settledLineFacts(page);
    expect(rows, item.name).toHaveLength(5);
    for (const [index, label] of [[2, "1."], [3, "2."], [4, "3."]] as const) {
      expectRealListLine(rows[index], `${item.name}/${label}`);
      expect(rows[index].markerText, `${item.name}/${label}`).toEqual([label]);
    }
    expect(await caret(page), `${item.name}: caret 在新 item 正文起点`).toBe(item.expected.indexOf(item.token));

    await page.waitForTimeout(600);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: undo` }).toBe(item.doc);
    await page.keyboard.press("Meta+Shift+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: redo` }).toBe(item.expected);
  }
});

test("A/B 反例回归：文档首部 / 非首项 tab 与引用 × 外层列表的通用新项前缀", async ({ page }) => {
  const cases = [
    {
      name: "文档首部 × tab",
      doc: "1.\tbbbbbbb\n2.\tccccccc",
      token: "bbbbbbb",
      expected: "1.\t\n2.\tbbbbbbb\n3.\tccccccc",
      lines: 3,
      markerTotal: 3,
      listLines: [[0, "1."], [1, "2."], [2, "3."]] as const,
    },
    {
      name: "非首项 × 四空格",
      doc: "1.    first\n2.    bbbbbbbb\n3.    cccccccc",
      token: "bbbbbbbb",
      expected: "1.    first\n2.    \n3.    bbbbbbbb\n4.    cccccccc",
      lines: 4,
      markerTotal: 4,
      listLines: [[0, "1."], [1, "2."], [2, "3."], [3, "4."]] as const,
    },
    {
      name: "引用 × 外层列表 × tab",
      doc: "-\tparent\n    >\taaaa\n    >\t1. bbbbbbb\n    >\t2. ccccccc",
      token: "bbbbbbb",
      expected: "-\tparent\n    >\taaaa\n    >\n    >\t1. \n    >\t2. bbbbbbb\n    >\t3. ccccccc",
      lines: 6,
      markerTotal: 4,
      listLines: [[3, "1."], [4, "2."], [5, "3."]] as const,
    },
  ];
  for (const item of cases) {
    await openDoc(page, item.doc);
    await setCaret(page, item.doc.indexOf(item.token));
    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page), { message: item.name }).toBe(item.expected);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count(), { message: item.name }).toBe(item.markerTotal);
    const rows = await settledLineFacts(page);
    expect(rows, item.name).toHaveLength(item.lines);
    for (const [index, label] of item.listLines) {
      expectRealListLine(rows[index], `${item.name}/${label}`);
      expect(rows[index].markerText, `${item.name}/${label}`).toEqual([label]);
    }
    expect(await caret(page), `${item.name}: caret 在新 item 正文起点`).toBe(item.expected.indexOf(item.token));

    await page.waitForTimeout(600);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: undo` }).toBe(item.doc);
    await page.keyboard.press("Meta+Shift+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: redo` }).toBe(item.expected);
  }
});

test("loose list 回归：顶层 / 引用第二项拆分保留上游空行", async ({ page }) => {
  const cases = [
    {
      name: "顶层 loose",
      doc: "1. a\n\n2. b\n\n3. c",
      token: "b",
      expected: "1. a\n\n2. \n\n3. b\n\n4. c",
      lines: 7,
      markerTotal: 4,
      listLines: [[0, "1."], [2, "2."], [4, "3."], [6, "4."]] as const,
      blankLines: [1, 3, 5] as const,
    },
    {
      name: "引用 loose",
      doc: "> 1. a\n>\n> 2. b\n>\n> 3. c",
      token: "b",
      expected: "> 1. a\n>\n> 2. \n>\n> 3. b\n>\n> 4. c",
      lines: 7,
      markerTotal: 4,
      listLines: [[0, "1."], [2, "2."], [4, "3."], [6, "4."]] as const,
      blankLines: [1, 3, 5] as const,
    },
  ];
  for (const item of cases) {
    await openDoc(page, item.doc);
    await setCaret(page, item.doc.indexOf(item.token));
    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page), { message: item.name }).toBe(item.expected);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count(), { message: item.name }).toBe(item.markerTotal);
    const rows = await settledLineFacts(page);
    expect(rows, item.name).toHaveLength(item.lines);
    for (const [index, label] of item.listLines) {
      expectRealListLine(rows[index], `${item.name}/${label}`);
      expect(rows[index].markerText, `${item.name}/${label}`).toEqual([label]);
    }
    for (const index of item.blankLines) {
      expect(rows[index].text.trim(), `${item.name}: loose 空行保留`).toBe("");
      expect(rows[index].markerCount, `${item.name}: loose 空行无 marker`).toBe(0);
    }
    expect(await caret(page), `${item.name}: caret 在新 item 正文起点`).toBe(item.expected.indexOf(item.token));

    await page.waitForTimeout(600);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: undo` }).toBe(item.doc);
    await page.keyboard.press("Meta+Shift+z");
    await expect.poll(() => readDocument(page), { message: `${item.name}: redo` }).toBe(item.expected);
  }
});

test("多行 marker 形段落：每行按字面原文呈现，无 marker widget / 无原子步（S2）", async ({ page }) => {
  const doc = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  await openDoc(page, doc);
  await setCaret(page, doc.indexOf("bbbbbbb"));
  const rows = await settledLineFacts(page);
  expect(rows).toHaveLength(4);
  expect(rows.map((row) => row.markerCount)).toEqual([0, 0, 0, 0]);
  expect(rows.some((row) => row.classes.includes("cm-lp-list-line")), "非结构行不得带列表行 class").toBe(false);
  expect(rows.map((row) => row.text)).toEqual(doc.split("\n"));
  expect(rows[1].markerFreeText, "无空格 `1.` 仍显示原文").toBe("1.");

  // 没有隐藏区间：水平移动一次只走一个字素，不跳到内容起点。
  const secondMarkerLineStart = doc.split("\n")[0].length + 1 + "1.".length + 1;
  await setCaret(page, secondMarkerLineStart);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => caret(page)).toBe(secondMarkerLineStart + 1);
  await expect.poll(async () => (await settledLineFacts(page)).map((row) => row.markerCount)).toEqual([0, 0, 0, 0]);
  expect(await readDocument(page)).toBe(doc);
});

test("`para\\n2. abc`：光标驻留时原文，Enter 普通换行、不续出 `3. `（S2 / S3）", async ({ page }) => {
  const doc = "para\n2. abc";
  await openDoc(page, doc);
  await setCaret(page, doc.length);
  await expect.poll(async () => (await settledLineFacts(page)).map((row) => row.markerCount)).toEqual([0, 0]);
  await page.keyboard.press("Enter");
  const expected = "para\n2. abc\n";
  await expect.poll(() => readDocument(page)).toBe(expected);
  const rows = await settledLineFacts(page);
  expect(rows.map((row) => row.markerCount)).toEqual([0, 0, 0]);
  expect(rows.map((row) => row.text)).toEqual(["para", "2. abc", ""]);
});

/** 原文行：无 marker widget、无列表行 class / 悬挂缩进，可见文本就是源码。 */
function expectRawLine(row: LineFacts, source: string, label: string): void {
  expect(row.markerCount, `${label}: 无 marker widget`).toBe(0);
  expect(row.markerFreeText, `${label}: 完整原文`).toBe(source);
  expect(row.classes, `${label}: 不得带列表行 class`).not.toContain("cm-lp-list-line");
  expect(row.bodyVar, `${label}: 不得施加悬挂缩进`).toBe("");
  expect(row.paddingTop, `${label}: 纵向 padding 为 0`).toBe("0px");
  expect(row.paddingBottom, `${label}: 纵向 padding 为 0`).toBe("0px");
}

test("段落后无空格 `1.` + 普通字符：逐键原文、无 marker / 无悬挂缩进、左缘与行高不变", async ({ page }) => {
  const base = "para";
  await openDoc(page, base);
  await setCaret(page, base.length);
  await page.keyboard.press("Enter");
  await page.keyboard.type("1");
  await expect.poll(() => readDocument(page)).toBe("para\n1");
  await page.keyboard.type(".");
  await expect.poll(() => readDocument(page)).toBe("para\n1.");

  const atMarker = await settledLineFacts(page);
  expectRawLine(atMarker[1], "1.", "1.");

  // 无隐藏区间：水平移动逐字素，不跳到内容起点。
  await setCaret(page, "para\n".length);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => caret(page)).toBe("para\n".length + 1);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => caret(page)).toBe("para\n".length);

  await setCaret(page, "para\n1.".length);
  await page.keyboard.type("s");
  await expect.poll(() => readDocument(page)).toBe("para\n1.s");
  const atText = await settledLineFacts(page);
  expectRawLine(atText[1], "1.s", "1.s");
  expect(atText[1].height, "`1.` → `1.s` 行高不变").toBeCloseTo(atMarker[1].height, 1);
  expect(atText[1].textLeft, "`1.` → `1.s` 文本左缘不变").toBeCloseTo(atMarker[1].textLeft!, 1);
  expect(atText[1].paddingTop).toBe(atMarker[1].paddingTop);
  expect(atText[1].paddingBottom).toBe(atMarker[1].paddingBottom);

  // Backspace 是普通字素删除，不是整 marker 删除。
  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("para\n1.");
  await page.waitForTimeout(600);
  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("para\n1");
});

test("转换时刻（S4）：段落后 `1. ` 仍是原文，敲首字的同一拍变成列表，删回空项变回原文", async ({ page }) => {
  const base = "para";
  await openDoc(page, base);
  await setCaret(page, base.length);
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. ");
  await expect.poll(() => readDocument(page)).toBe("para\n1. ");
  let rows = await settledLineFacts(page);
  expectRawLine(rows[1], "1. ", "1. 光标驻留");

  await page.keyboard.type("x");
  await expect.poll(() => readDocument(page)).toBe("para\n1. x");
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
  rows = await settledLineFacts(page);
  expectRealListLine(rows[1], "1. x");
  expect(rows[1].markerFreeText).toContain("x");

  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("para\n1. ");
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
  rows = await settledLineFacts(page);
  expectRawLine(rows[1], "1. ", "删回空项");
  // Backspace 继续按普通文字删一个字符（S3）。
  await page.waitForTimeout(600);
  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("para\n1.");
});

test("真列表无空格真空项：活动行原文；caret 离开恢复 marker；`1.`/`1)`/`2.`/`9)` 同形", async ({ page }) => {
  for (const marker of ["1.", "1)", "2.", "9)"]) {
    const doc = `${marker}\n\nx`;
    await openDoc(page, doc);
    await setCaret(page, marker.length);
    let rows = await settledLineFacts(page);
    expectRawLine(rows[0], marker, `${marker} 活动行`);
    expect(await readDocument(page)).toBe(doc);

    // 光标离开：恢复真列表渲染（marker widget + 悬挂缩进）。
    await setCaret(page, doc.length);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
    rows = await settledLineFacts(page);
    expect(rows[0].markerCount).toBe(1);
    expect(rows[0].markerText).toEqual([marker.replace(")", ".")]);
    expect(rows[0].classes).toContain("cm-lp-list-line");
    expect(rows[0].bodyVar, `${marker}: 离开后悬挂缩进恢复`).not.toBe("");

    // 光标回到该行：再次显示完整原文。
    await setCaret(page, marker.length);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
    rows = await settledLineFacts(page);
    expectRawLine(rows[0], marker, `${marker} 回到活动行`);
    expect(await readDocument(page)).toBe(doc);
  }
});

test("真列表无空格真空项的指针门控：点入原文行无 marker，点到别行恢复渲染", async ({ page }) => {
  const doc = "1.\n\nx";
  await openDoc(page, doc);
  // 真实鼠标点入 marker 行：pointerPressFrame 快照与该行相接 → 原文，无 widget。
  await page.locator(".cm-line").nth(0).click();
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
  expectRawLine((await settledLineFacts(page))[0], "1.", "点入后");

  // 点到段落行：离开该行 → 真列表恢复 marker。
  await page.locator(".cm-line").nth(2).click();
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
  expect((await settledLineFacts(page))[0].markerCount, "点到别行后 marker 恢复").toBe(1);
  expect(await readDocument(page)).toBe(doc);
});

test("引用 / 嵌套真列表无空格真空项同形：活动行原文，首个空格恢复 marker", async ({ page }) => {
  const cases = [
    { name: "引用", doc: "> 1.\n\nx", markerEnd: 4, line: 0, rawText: "1." },
    { name: "嵌套", doc: "- a\n\n  1.\n\nx", markerEnd: 9, line: 2, rawText: "  1." },
  ];
  for (const item of cases) {
    await openDoc(page, item.doc);
    await setCaret(page, item.markerEnd);
    let rows = await settledLineFacts(page);
    expectRawLine(rows[item.line], item.rawText, `${item.name} 活动行`);

    await page.keyboard.type(" ");
    const expected = item.name === "引用" ? "> 1. \n\nx" : "- a\n\n  1. \n\nx";
    await expect.poll(() => readDocument(page), { message: item.name }).toBe(expected);
    // 嵌套场景里外层列表也有 marker，因此按**目标行**的 marker 数判，不数全文档。
    await expect.poll(async () => (await lineFacts(page))[item.line].markerCount, { message: item.name }).toBe(1);
    rows = await settledLineFacts(page);
    expect(rows[item.line].markerCount, `${item.name}: 首个空格后 marker 恢复`).toBe(1);
    expect(rows[item.line].markerFreeText).toBe("");
  }
});

test("段落后无空格 `1.` 的命令走普通文本：Enter 普通换行、Backspace 删单字符；真列表结构命令不变", async ({ page }) => {
  const base = "para";
  await openDoc(page, base);
  await setCaret(page, base.length);
  await page.keyboard.press("Enter");
  await page.keyboard.type("1.");
  await page.waitForTimeout(600);
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe("para\n1.\n");
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).toBe("para\n1.");

  // 真列表 `1.` 的 Enter 仍是 M399 空项退出（结构命令不因活动 reveal 改变）。
  await openDoc(page, "1.");
  await setCaret(page, 2);
  await page.keyboard.press("Enter");
  await expect.poll(() => readDocument(page)).toBe("");
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);

  // 真列表 `1.` 的 Backspace 仍按既有 `deleteMarkupBackward` 删整个 marker（结构命令不变）：
  // 活动 reveal 只改呈现，不把真列表降格成普通字素删除。
  await openDoc(page, "1.");
  await setCaret(page, 2);
  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("");
  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).toBe("1.");
  await page.keyboard.press("Meta+Shift+z");
  await expect.poll(() => readDocument(page)).toBe("");
});

test("无空格真空项的 IME：从 compositionstart 起无 marker；段落后 marker 形文本在提交时转换（Chromium CDP）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP 只存在于 Chromium；WKWebView 原生 IME 归真机验收");
  const cdp = await page.context().newCDPSession(page);
  const compose = async (text: string) => cdp.send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });

  for (const doc of ["1.", "para\n1."]) {
    await openDoc(page, doc);
    await setCaret(page, doc.length);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count(), { message: doc }).toBe(0);

    await compose("s");
    await expect.poll(() => readDocument(page)).toBe(`${doc}s`);
    await page.waitForTimeout(80);
    await expect(page.locator(".cm-lp-list-marker"), "组合期也不得出现 marker").toHaveCount(0);

    await page.keyboard.press("Backspace");
    await expect.poll(() => readDocument(page)).toBe(doc);
    await expect(page.locator(".cm-lp-list-marker")).toHaveCount(0);

    // 取消一次组合：文档回到组合前，marker 仍不出现。
    await compose("候");
    await expect.poll(() => readDocument(page)).toBe(`${doc}候`);
    await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await expect.poll(() => readDocument(page)).toBe(doc);
    await expect(page.locator(".cm-lp-list-marker")).toHaveCount(0);

    await compose("候");
    await cdp.send("Input.insertText", { text: "是" });
    await expect.poll(() => readDocument(page)).toBe(`${doc}是`);
    await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
    await expect.poll(async () => (await lineFacts(page)).at(-1)!.markerFreeText).toBe(`${doc.split("\n").at(-1)}是`);
  }

  // 转换时刻（S4）：段落后 / bullet 项里的 `1. ` 组合期间保持原文，提交候选后才变成列表。
  for (const item of [
    { doc: "para\n1. ", line: 1 },
    { doc: "para\n+ ", line: 1 },
    { doc: "- a\n  1. ", line: 1 },
  ]) {
    await openDoc(page, item.doc);
    await setCaret(page, item.doc.length);
    await expect.poll(async () => (await settledLineFacts(page))[item.line].markerCount, { message: item.doc }).toBe(0);
    await compose("s");
    await expect.poll(() => readDocument(page)).toBe(item.doc + "s");
    await page.waitForTimeout(80);
    expect((await lineFacts(page))[item.line].markerCount, item.doc + "：组合期装饰冻结，仍是原文").toBe(0);
    await cdp.send("Input.insertText", { text: "是" });
    await expect.poll(() => readDocument(page)).toBe(item.doc + "是");
    await expect.poll(async () => (await lineFacts(page))[item.line].markerCount, { message: item.doc + "：提交后转换" }).toBe(1);
    await page.waitForTimeout(600);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page), { message: item.doc + "：一次撤销" }).toBe(item.doc);
    await expect.poll(async () => (await lineFacts(page))[item.line].markerCount, { message: item.doc + "：撤销后回到原文" }).toBe(0);
  }
});
