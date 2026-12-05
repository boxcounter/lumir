// 列表语义稳定化（change stabilize-list-editing-semantics-dec05）的 Chromium 真编辑器场景。
//
// 分工：
//   - `tests/unit/list-structure-continuity.test.ts` 判生产 Enter 命令体的文档 / 选区 /
//     语义结构 / 一次 undo；`tests/unit/bare-marker-block.test.ts` 判裸 marker 的判定与命令同源；
//   - 本场景补真 `EditorView` + 真键盘 + 真 DOM 的那一半：两条 dogfood 路径的逐键终态、
//     可见 marker 数量与无混排、行高 / padding 几何、一次 undo / redo、直接装载多行裸 marker
//     fixture 与 `para\n2. abc` 续行的整块原文降级，以及无空格候选的水平原子步 / Backspace / IME。
//
// 判据全部落在 `EditorState.doc`（源码真源）与 DOM 计算属性 / marker 数量（呈现真源）上；
// 不写像素基线（结构断言，不触发基线更新）。所有 fixture 为合成文本。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";

const PATH = "list-semantics-dec05.md";

async function openDoc(page: Page, text: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: PATH, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [PATH]: text },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${PATH}"]`).click();
  await expect(page.locator(".modeline-path")).toHaveText(PATH);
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
}

async function lineFacts(page: Page): Promise<LineFacts[]> {
  return page.locator(".cm-content").evaluate((el) => [...el.querySelectorAll<HTMLElement>(".cm-line")].map((line) => {
    const markers = [...line.querySelectorAll<HTMLElement>(".cm-lp-list-marker")];
    const clone = line.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".cm-lp-list-marker, .cm-lp-task-marker").forEach((node) => node.remove());
    const rect = line.getBoundingClientRect();
    const style = getComputedStyle(line);
    return {
      text: line.textContent ?? "",
      markerCount: markers.length,
      markerText: markers.map((marker) => marker.textContent ?? ""),
      markerFreeText: clone.textContent ?? "",
      height: rect.height,
      paddingTop: style.paddingTop,
      paddingBottom: style.paddingBottom,
      classes: line.className,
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
  expect(rows.some((row) => row.classes.includes("cm-lp-bare")), "真列表不得残留裸候选 class").toBe(false);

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
    expect(rows.some((row) => row.classes.includes("cm-lp-bare")), `${item.name}: 真列表无裸候选`).toBe(false);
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
      expected: "1.\n2.\tbbbbbbb\n3.\tccccccc",
      lines: 3,
      markerTotal: 3,
      listLines: [[0, "1."], [1, "2."], [2, "3."]] as const,
    },
    {
      name: "非首项 × 四空格",
      doc: "1.    first\n2.    bbbbbbbb\n3.    cccccccc",
      token: "bbbbbbbb",
      expected: "1.    first\n2.\n3.    bbbbbbbb\n4.    cccccccc",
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
    expect(rows.some((row) => row.classes.includes("cm-lp-bare")), `${item.name}: 真列表无裸候选`).toBe(false);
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
      expected: "1. a\n\n2.\n\n3. b\n\n4. c",
      lines: 7,
      markerTotal: 4,
      listLines: [[0, "1."], [2, "2."], [4, "3."], [6, "4."]] as const,
      blankLines: [1, 3, 5] as const,
    },
    {
      name: "引用 loose",
      doc: "> 1. a\n>\n> 2. b\n>\n> 3. c",
      token: "b",
      expected: "> 1. a\n>\n> 2.\n>\n> 3. b\n>\n> 4. c",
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

test("多行裸 marker fixture：整块按字面原文呈现，无 marker widget / 无原子步", async ({ page }) => {
  const doc = "aaaa\n1.\n2. bbbbbbb\n3. ccccccc";
  await openDoc(page, doc);
  await setCaret(page, doc.indexOf("bbbbbbb"));
  const rows = await settledLineFacts(page);
  expect(rows).toHaveLength(4);
  expect(rows.map((row) => row.markerCount)).toEqual([0, 0, 0, 0]);
  expect(rows.some((row) => row.classes.includes("cm-lp-list-line")), "降级块不得带列表行 class").toBe(false);
  expect(rows.map((row) => row.text)).toEqual(doc.split("\n"));

  // 没有隐藏区间：水平移动一次只走一个字素，不跳到内容起点。
  const secondMarkerLineStart = doc.split("\n")[0].length + 1 + "1.".length + 1;
  await setCaret(page, secondMarkerLineStart);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => caret(page)).toBe(secondMarkerLineStart + 1);
  await expect.poll(async () => (await settledLineFacts(page)).map((row) => row.markerCount)).toEqual([0, 0, 0, 0]);
  expect(await readDocument(page)).toBe(doc);
});

test("`para\\n2. abc` 经既有裸行 Enter 形成多行非真列表：整块原文降级", async ({ page }) => {
  const doc = "para\n2. abc";
  await openDoc(page, doc);
  await setCaret(page, doc.length);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
  await page.keyboard.press("Enter");
  const expected = "para\n2. abc\n3. ";
  await expect.poll(() => readDocument(page)).toBe(expected);
  const rows = await settledLineFacts(page);
  expect(rows.map((row) => row.markerCount)).toEqual([0, 0, 0]);
  expect(rows.map((row) => row.text)).toEqual(["para", "2. abc", "3. "]);
});

test("无空格候选 `1.`：可见 marker、水平原子步、Backspace 删 marker、一次 undo", async ({ page }) => {
  const doc = "para\n1.";
  await openDoc(page, doc);
  await setCaret(page, doc.length);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
  const rows = await settledLineFacts(page);
  expect(rows[1].markerText).toEqual(["1."]);
  expect(rows[1].markerFreeText).toBe("");
  expect(rows[1].classes).toContain("cm-lp-bare");
  expect(await readDocument(page)).toBe(doc);

  // 隐藏区间是一个原子步：行首 → 内容起点；反向对称。
  await setCaret(page, doc.indexOf("1."));
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => caret(page)).toBe(doc.length);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => caret(page)).toBe(doc.indexOf("1."));

  await setCaret(page, doc.length);
  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe("para\n");
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);

  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).toBe(doc);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);
});

test("无空格候选的 IME：组合删除不吃 marker；提交后回到字面文本（Chromium CDP）", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP 只存在于 Chromium；WKWebView 原生 IME 归真机验收");
  const doc = "para\n1.";
  await openDoc(page, doc);
  await setCaret(page, doc.length);
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(1);

  const cdp = await page.context().newCDPSession(page);
  const compose = async (text: string) => cdp.send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });
  await compose("s");
  await expect.poll(() => readDocument(page)).toBe("para\n1.s");
  await page.waitForTimeout(80);
  await expect(page.locator(".cm-lp-list-marker"), "组合期装饰冻结在候选形态").toHaveCount(1);

  await page.keyboard.press("Backspace");
  await expect.poll(() => readDocument(page)).toBe(doc);
  await expect(page.locator(".cm-lp-list-marker"), "组合删除不得吃掉 marker").toHaveCount(1);

  await compose("候");
  await cdp.send("Input.insertText", { text: "是" });
  await expect.poll(() => readDocument(page)).toBe("para\n1.是");
  // 提交后源码不再是合法候选：稳定终态回到字面文本，marker 不残留。
  await expect.poll(() => page.locator(".cm-lp-list-marker").count()).toBe(0);
  await expect.poll(async () => (await lineFacts(page))[1].markerFreeText).toBe("1.是");
});
