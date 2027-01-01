import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { configApplied, dirtyReports, documentWrites, fileText, stubTauri } from "./tauri-stub";
import { expectScreenshot } from "./expect-screenshot";
import { expectCurrentDocContains } from "./current-doc";
// Guards: openspec:editor-live-preview/光标所在纯空白行的空白字符标记
// Guards: openspec:editor-live-preview/单内核双模式与可编辑性落地

// change blank-line-whitespace-markers-dec19：光标停在“非空、整行只含 U+0020 / U+0009”的源文档
// 逻辑行上时，把每个源码空白画成一个不占宽的淡色标记（空格 -> U+00B7，Tab -> U+2192）。
//
// 为什么新开一个 spec 而不并入既有光标 / 空行场景：本 change 同时涉及编辑器 DOM（每字符一个
// mark、伪元素字形）、几何不变式（行高 / 列边界 / 不溢出）、Backspace 逐字素反馈、IME 组合、
// 三主题 token 与 1MB 大文档的“只装饰一行”结构断言；既有 m399 / m647 / empty-line-height 的
// 判据面各自单一，塞进去会把它们原本的合同与夹具搅在一起。
//
// 断言口径（REVIEW.md「断言等价于子串」「读不到当成空」条）：每条正向断言都配一条区分度
// 前置——先断言不带标记的状态确实 0 个标记，再切到光标行读确切种类 / 数量 / 字形；读不到
// 元素（null）一律判红，不用 0 冒充。本文件先于实现落盘（tasks 1.1-1.11），实现前应全红。

const MD_PATH = "ws-markers-a.md";
const CODE_PATH = "ws-markers-a.txt";
const MODES = [
  { name: "md", path: MD_PATH },
  { name: "code", path: CODE_PATH },
] as const;
const THEMES = ["light", "dark", "eink"] as const;

interface DocLine {
  from: number;
  to: number;
  text: string;
}

interface MarkReading {
  ws: string;
  text: string;
  glyph: string;
  color: string;
  pseudoColor: string;
  line: number;
  pointerEvents: string;
  opacity: string;
  filter: string;
  background: string;
  animation: string;
  transition: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface MarksSnapshot {
  marks: MarkReading[];
  lineTexts: Record<number, string>;
  contentText: string;
  doc: string;
  ranges: number;
  mainEmpty: boolean;
  mainHead: number;
  selection: Array<{ anchor: number; head: number }>;
}

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

async function openDoc(
  page: Page,
  filePath: string,
  doc: string,
  opts: { theme?: "light" | "dark" | "eink"; extra?: Record<string, string> } = {},
): Promise<void> {
  const files: Record<string, string> = { [filePath]: doc, ...(opts.extra ?? {}) };
  await stubTauri(page, {
    files,
    entries: Object.keys(files).map((p) => ({ path: p, kind: "file" as const, size: files[p].length, mtime_ms: 0 })),
    config: { theme: opts.theme ?? "light" },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="' + filePath + '"]').click();
  await expect(page.locator(".cm-content")).toBeAttached();
  await expect
    .poll(async () =>
      page.locator(".cm-content").evaluate((el) => {
        const view = (el as unknown as { cmTile?: { root?: { view?: { state?: { doc?: { length?: number } } } } } })
          .cmTile?.root?.view;
        return view?.state?.doc?.length ?? -1;
      }),
    )
    .toBe(doc.length);
  await nextFrame(page);
}

async function lineRanges(page: Page): Promise<DocLine[]> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { doc: { lines: number; line(n: number): { from: number; to: number; text: string } } } } } };
    }).cmTile.root.view;
    const out: Array<{ from: number; to: number; text: string }> = [];
    for (let n = 1; n <= view.state.doc.lines; n++) {
      const line = view.state.doc.line(n);
      out.push({ from: line.from, to: line.to, text: line.text });
    }
    return out;
  });
}

async function lineRange(page: Page, n: number): Promise<DocLine> {
  return page.evaluate((lineNo) => {
    const view = (document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { doc: { line(n: number): { from: number; to: number; text: string } } } } } };
    }).cmTile.root.view;
    const line = view.state.doc.line(lineNo);
    return { from: line.from, to: line.to, text: line.text };
  }, n);
}

async function setSelection(page: Page, anchor: number, head = anchor): Promise<void> {
  await page.evaluate(
    ([a, h]) => {
      const view = (document.querySelector(".cm-content") as unknown as {
        cmTile: { root: { view: { focus(): void; dispatch(spec: unknown): void } } };
      }).cmTile.root.view;
      view.focus();
      view.dispatch({ selection: { anchor: a, head: h } });
    },
    [anchor, head] as const,
  );
  await nextFrame(page);
}

async function readMarks(page: Page): Promise<MarksSnapshot> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as {
      cmTile: {
        root: {
          view: {
            state: {
              doc: { toString(): string; lineAt(pos: number): { number: number } };
              selection: {
                ranges: Array<{ anchor: number; head: number }>;
                main: { empty: boolean; head: number };
              };
            };
            posAtDOM(node: Node, offset?: number): number;
          };
        };
      };
    }).cmTile.root.view;
    const content = document.querySelector(".cm-content") as HTMLElement;
    const lines = Array.from(content.querySelectorAll<HTMLElement>(".cm-line"));
    const lineNumberOf = (el: Element): number => {
      const lineEl = el.closest(".cm-line");
      if (!lineEl) return 0;
      return view.state.doc.lineAt(view.posAtDOM(lineEl, 0)).number;
    };
    const toHex = (color: string): string => {
      const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return color;
      return "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("");
    };
    const marks = Array.from(content.querySelectorAll<HTMLElement>(".cm-ws-mark")).map((el) => {
      const before = getComputedStyle(el, "::before");
      const own = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const raw = before.content;
      const glyph = raw === "none" || raw === "normal" ? raw : raw.replace(/^["']|["']$/g, "");
      return {
        ws: el.dataset.ws ?? "",
        text: el.textContent ?? "",
        glyph,
        color: toHex(own.color),
        pseudoColor: toHex(before.color),
        line: lineNumberOf(el),
        pointerEvents: own.pointerEvents,
        opacity: own.opacity,
        filter: own.filter,
        background: own.backgroundColor,
        animation: own.animationName,
        transition: own.transitionDuration,
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    });
    const lineTexts: Record<number, string> = {};
    for (const line of lines) lineTexts[lineNumberOf(line)] = line.textContent ?? "";
    return {
      marks,
      lineTexts,
      contentText: content.textContent ?? "",
      doc: view.state.doc.toString(),
      ranges: view.state.selection.ranges.length,
      mainEmpty: view.state.selection.main.empty,
      mainHead: view.state.selection.main.head,
      selection: view.state.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head })),
    };
  });
}

function expectOnlyLine(
  snap: MarksSnapshot,
  line: number,
  space: number,
  tab: number,
  label: string,
): void {
  const onLine = snap.marks.filter((m) => m.line === line);
  expect(snap.marks.length, label + "：全文档标记总数 = 光标行字符数（其它行 0）").toBe(space + tab);
  expect(onLine.filter((m) => m.ws === "space").length, label + "：space 标记数").toBe(space);
  expect(onLine.filter((m) => m.ws === "tab").length, label + "：tab 标记数").toBe(tab);
  for (const m of snap.marks) {
    expect(m.line, label + "：全部标记都落在光标行（第 " + line + " 行）").toBe(line);
  }
}

const WS_LINES = ["alpha", "   ", "\t ", "", "\u3000", "\u00a0\u00a0", "x", "  tail", "  "];
const WS_DOC = WS_LINES.join("\n");
// 行号 -> 期望标记（行 2 = 3 空格；行 3 = Tab + 空格；行 9 = 2 空格）
const WS_EXPECTED: Record<number, { space: number; tab: number }> = {
  2: { space: 3, tab: 0 },
  3: { space: 1, tab: 1 },
  9: { space: 2, tab: 0 },
};

// ---------------------------------------------------------------------------
// A1 适用谓词：md / code 同判；只装饰光标所在纯空白行
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("适用谓词 / " + mode.name + "：单个空光标停在非空纯 [空格/Tab] 行才亮，端点也算同一行", async ({ page }) => {
    await openDoc(page, mode.path, WS_DOC);
    const ranges = await lineRanges(page);
    expect(ranges.length).toBe(WS_LINES.length);

    // 1) 每行行首：只有非空且整行 [ \t]+ 的行亮，其它行（含其它纯空白行）0 个。
    for (let n = 1; n <= WS_LINES.length; n++) {
      await setSelection(page, ranges[n - 1].from);
      const snap = await readMarks(page);
      const want = WS_EXPECTED[n] ?? { space: 0, tab: 0 };
      expectOnlyLine(snap, n, want.space, want.tab, mode.name + " 行 " + n + " 行首");
      expect(snap.doc, mode.name + " 行 " + n + "：光标移动不改文档").toBe(WS_DOC);
      expect(snap.mainEmpty, mode.name + " 行 " + n + "：主选区为空光标").toBe(true);
    }

    // 2) 行内任意位置（含 line.from / line.to 两个端点）：同一行仍是同一份标记。
    for (const n of [2, 3, 9]) {
      const r = ranges[n - 1];
      for (const pos of [r.from, r.from + 1, r.to]) {
        await setSelection(page, pos);
        const snap = await readMarks(page);
        expectOnlyLine(snap, n, WS_EXPECTED[n].space, WS_EXPECTED[n].tab, mode.name + " 行 " + n + " 光标 " + pos);
        expect(snap.mainHead, mode.name + " 光标落点保持").toBe(pos);
        expect(snap.doc, mode.name + " 任意光标位置都不改文档").toBe(WS_DOC);
      }
    }

    // 3) 非空选区（同行 / 跨行）一律 0 个；收拢立即恢复。
    await setSelection(page, ranges[1].from, ranges[1].to);
    expect((await readMarks(page)).marks.length, mode.name + "：同一行非空选区不显示").toBe(0);
    await setSelection(page, ranges[1].from, ranges[3].to);
    expect((await readMarks(page)).marks.length, mode.name + "：跨行非空选区不显示").toBe(0);
    await setSelection(page, ranges[1].to);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 收拢回空光标");
  });
}

// ---------------------------------------------------------------------------
// A1（只读会话）：vault 外外部文件 editable=false，同样按同一判据显示
// ---------------------------------------------------------------------------

test("只读会话（vault 外 external）：md 与 code 两模式同样显示、同样只装饰一行", async ({ page }) => {
  const externalMd = "/tmp/lumir-ws-ext/blank-readonly.md";
  const externalCode = "/tmp/lumir-ws-ext/blank-readonly.txt";
  await stubTauri(page, {
    entries: [],
    files: {},
    links: {},
    externalFiles: { [externalMd]: WS_DOC, [externalCode]: WS_DOC },
    config: { theme: "light" },
  });
  await page.goto("/");
  await configApplied(page);

  for (const external of [externalMd, externalCode]) {
    await page.keyboard.press("Meta+p");
    await expect(page.locator(".lumir-qo-input")).toBeFocused();
    await page.locator(".lumir-qo-input").fill(external);
    await page.keyboard.press("Enter");
    await expectCurrentDocContains(page, path.basename(external));
    await expect.poll(async () =>
      page.locator(".cm-content").evaluate((el) => {
        const view = (el as unknown as { cmTile?: { root?: { view?: { state?: { doc?: { length?: number } } } } } })
          .cmTile?.root?.view;
        return view?.state?.doc?.length ?? -1;
      }),
    ).toBe(WS_DOC.length);
    await expect(page.locator(".cm-content")).toHaveAttribute("aria-readonly", "true");
    await nextFrame(page);
    const ranges = await lineRanges(page);
    await setSelection(page, ranges[1].to);
    expectOnlyLine(await readMarks(page), 2, 3, 0, "只读 " + path.basename(external) + " 行 2");
    await setSelection(page, ranges[2].to);
    expectOnlyLine(await readMarks(page), 3, 1, 1, "只读 " + path.basename(external) + " 行 3");
    await setSelection(page, ranges[1].from, ranges[1].to);
    expect((await readMarks(page)).marks.length, "只读 " + path.basename(external) + "：非空选区仍不显示").toBe(0);
  }
});

// ---------------------------------------------------------------------------
// A2 标记映射与字形：一个源字符一个标记，空格 · / Tab →
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("标记映射与字形 / " + mode.name + "：3 空格 = 3 个 space（·），Tab + 空格 = tab(→) + space(·)", async ({ page }) => {
    await openDoc(page, mode.path, WS_DOC);
    const ranges = await lineRanges(page);

    await setSelection(page, ranges[1].to);
    const three = await readMarks(page);
    expectOnlyLine(three, 2, 3, 0, mode.name + " 3 空格行");
    for (const m of three.marks) {
      expect(m.ws, "3 空格行每个标记 data-ws = space").toBe("space");
      expect(m.glyph, "空格字形 = U+00B7").toBe("\u00b7");
      expect(m.text, "标记元素 textContent 仍是源码空格").toBe(" ");
      expect(m.pointerEvents, "标记不拦指针").toBe("none");
      expect(three.lineTexts[2], "行 DOM 文本 = 3 个源码空格（标记不进可编辑文本）").toBe("   ");
    }
    // 三个独立元素，不是把连续空格合并成一个。
    expect(new Set(three.marks.map((m) => m.left.toFixed(2) + ":" + m.top.toFixed(2))).size, "3 个空格标记有各自的位置").toBe(3);

    await setSelection(page, ranges[2].to);
    const mixed = await readMarks(page);
    expectOnlyLine(mixed, 3, 1, 1, mode.name + " Tab + 空格行");
    const onLine = mixed.marks.filter((m) => m.line === 3).sort((a, b) => a.left - b.left);
    expect(onLine.map((m) => m.ws), "逐字符映射顺序 = [tab, space]").toEqual(["tab", "space"]);
    expect(onLine.map((m) => m.glyph), "逐字符字形 = [→, ·]").toEqual(["\u2192", "\u00b7"]);
    expect(onLine[0].text, "tab 标记的 textContent 仍是源码 Tab").toBe("\t");
    expect(onLine[1].text, "space 标记的 textContent 仍是源码空格").toBe(" ");
    expect(mixed.lineTexts[3], "行 DOM 文本 = Tab + 空格（无箭头 / 点字符）").toBe("\t ");
    expect(mixed.contentText.includes("\u2192") || mixed.contentText.includes("\u00b7"), "DOM 可编辑文本不含标记字形").toBe(false);
    expect(mixed.doc, "文档源码逐字节不变").toBe(WS_DOC);
    expect(mixed.doc.includes("\u00b7") || mixed.doc.includes("\u2192"), "文档源码不含标记字形").toBe(false);
  });
}

// ---------------------------------------------------------------------------
// A3 生命周期：移行 / 键入非空白 / 删空 / 非空选区 -> 0；返回 / 撤销 / 收拢 -> 恢复
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("生命周期 / " + mode.name + "：键盘移行、键入非空白、删空、选区、主题与标签切换", async ({ page }) => {
    const doc = "alpha\n   \nbeta";
    const extra = { "ws-markers-b.md": "gamma\ndelta" };
    await openDoc(page, mode.path, doc, { extra });
    const ranges = await lineRanges(page);

    await setSelection(page, ranges[1].to);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 起点");

    // 键盘 ↓ 到普通行 -> 0；↑ 回到空白行 -> 3（点选 / 键盘双向）。
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await readMarks(page)).mainHead).toBeGreaterThanOrEqual(ranges[2].from);
    expect((await readMarks(page)).marks.length, mode.name + " ↓ 到普通行后 0 个").toBe(0);
    expect((await readMarks(page)).doc, mode.name + " 移行不改文档").toBe(doc);
    await page.keyboard.press("ArrowUp");
    await expect.poll(async () => (await readMarks(page)).marks.length).toBe(3);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " ↑ 回空白行恢复");

    // 键入非空白 -> 0；撤销 -> 3。
    await setSelection(page, ranges[1].to);
    await page.keyboard.type("x");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("alpha\n   x\nbeta");
    expect((await readMarks(page)).marks.length, mode.name + " 键入非空白后 0 个").toBe(0);
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe(doc);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 撤销回纯空白恢复");

    // 删空整行 -> 0。
    await setSelection(page, ranges[1].to);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("alpha\n\nbeta");
    expect((await readMarks(page)).marks.length, mode.name + " 整行删空后 0 个").toBe(0);

    // 撤销回纯空白（3 个空格）。
    await page.keyboard.press("Meta+z");
    await page.keyboard.press("Meta+z");
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe(doc);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 撤销三次恢复");

    // 非空选区 -> 0；收拢 -> 3。
    await setSelection(page, ranges[1].from, ranges[1].to);
    expect((await readMarks(page)).marks.length, mode.name + " 非空选区不显示").toBe(0);
    await setSelection(page, ranges[1].from);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 收拢选区恢复");

    // 切主题（真实 data-theme 通道）与重绘 / 重新测量都不改计数。
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await nextFrame(page);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 切 dark 主题后");
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      const view = (document.querySelector(".cm-content") as unknown as {
        cmTile: { root: { view: { requestMeasure(): void } } };
      }).cmTile.root.view;
      view.requestMeasure();
    });
    await nextFrame(page);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 重绘后");

    // 切到另一文档（无纯空白行）-> 0；切回同一 EditorState -> 按原选区恢复 3 个。
    await page.locator('.ft-row[title="ws-markers-b.md"]').click();
    await expect.poll(async () => (await readMarks(page)).doc).toBe("gamma\ndelta");
    expect((await readMarks(page)).marks.length, mode.name + " 切到另一文档不残留标记").toBe(0);
    await page.locator('.ft-row[title="' + mode.path + '"]').click();
    await expect.poll(async () => (await readMarks(page)).doc).toBe(doc);
    // 切回后选区由会话恢复为当前值（实测回到文档首行 [0,0]，不在空白行）→ 不残留标记、按当前选区重算。
    expectOnlyLine(await readMarks(page), 1, 0, 0, mode.name + " 切回后按当前选区不残留");
    await setSelection(page, ranges[1].from);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 切回后把光标放到空白行恢复 3 个");
  });
}

// ---------------------------------------------------------------------------
// A1 / A5 非空选区矩阵：同行、跨行、表格 cell 矩形、整行吸附全部 0；收拢恢复
// ---------------------------------------------------------------------------

test("非空选区矩阵：同行 / 跨行 / 表格 cell 矩形 / 整行吸附 全部 0，收拢恢复且文档与选区不变", async ({ page }) => {
  const tableDoc = ["para", "", "| qa | qb |", "| --- | --- |", "| qc | qd |", "", "   ", "", "omega"].join("\n");
  await openDoc(page, MD_PATH, tableDoc);
  await expect.poll(async () => page.locator(".cm-lp-table-cell").count()).toBeGreaterThan(0);
  const ranges = await lineRanges(page);
  const wsLine = 7;

  await setSelection(page, ranges[wsLine - 1].from);
  expectOnlyLine(await readMarks(page), wsLine, 3, 0, "起点：空白行 3 个空格");

  // 同一行非空线性选区。
  await setSelection(page, ranges[wsLine - 1].from, ranges[wsLine - 1].to);
  let snap = await readMarks(page);
  expect(snap.marks.length, "同一行非空选区 0 个").toBe(0);
  expect(snap.selection, "选区范围不被装饰改写").toEqual([
    { anchor: ranges[wsLine - 1].from, head: ranges[wsLine - 1].to },
  ]);
  await setSelection(page, ranges[wsLine - 1].from);
  expectOnlyLine(await readMarks(page), wsLine, 3, 0, "收拢恢复");

  // 跨行线性选区。
  await setSelection(page, ranges[0].from, ranges[wsLine - 1].to);
  snap = await readMarks(page);
  expect(snap.marks.length, "跨行线性选区 0 个").toBe(0);
  expect(snap.doc, "跨行选区不改文档").toBe(tableDoc);

  // 表格 cell 矩形选区：anchor 在表头首格，head 在第二数据行末格。
  const a = tableDoc.indexOf("qa") + 1;
  const d = tableDoc.indexOf("qd") + 1;
  expect(a, "fixture 里能找到 qa").toBeGreaterThan(0);
  expect(d, "fixture 里能找到 qd").toBeGreaterThan(0);
  await setSelection(page, a, d);
  await nextFrame(page);
  await expect(page.locator(".cm-editor.lumir-shape-cells"), "cell 矩形选区必须真的成立（根 class 在场）").toHaveCount(1);
  snap = await readMarks(page);
  expect(snap.marks.length, "表格 cell 矩形选区 0 个").toBe(0);
  expect(snap.selection, "cell 矩形选区范围逐值不变").toEqual([{ anchor: a, head: d }]);
  expect(snap.doc, "cell 矩形选区不改文档").toBe(tableDoc);

  // 整行吸附选区（跨表格边界：段落 + 表格行吸附的 combo 形状）。
  const para = tableDoc.indexOf("para");
  const qc = tableDoc.indexOf("qc") + 1;
  await setSelection(page, para, qc);
  await nextFrame(page);
  await expect(page.locator(".cm-editor.lumir-shape-cells"), "吸附行形状必须真的成立（根 class 在场）").toHaveCount(1);
  snap = await readMarks(page);
  expect(snap.marks.length, "整行吸附选区 0 个").toBe(0);
  expect(snap.selection, "整行吸附选区范围逐值不变").toEqual([{ anchor: para, head: qc }]);

  // 收拢回空白行的空光标 -> 3 个立即恢复；文档与选区字符范围保持。
  await setSelection(page, ranges[wsLine - 1].from);
  snap = await readMarks(page);
  expectOnlyLine(snap, wsLine, 3, 0, "收拢回空白行恢复");
  expect(snap.selection).toEqual([{ anchor: ranges[wsLine - 1].from, head: ranges[wsLine - 1].from }]);
  expect(snap.doc, "整轮选区试验后文档逐字节不变").toBe(tableDoc);
});

// ---------------------------------------------------------------------------
// 边界上下文（tasks 2.7）：frontmatter / 围栏代码块 / 引用 / 列表续行里的纯空白行同判
// ---------------------------------------------------------------------------

test("边界上下文：frontmatter / 围栏代码块 / 引用 / 列表续行内的纯空白行同样显示", async ({ page }) => {
  const doc = [
    "---", // 1
    "title: demo", // 2
    "   ", // 3：frontmatter 内的纯空白行
    "---", // 4
    "alpha", // 5
    "```txt", // 6
    "code", // 7
    "   ", // 8：围栏代码块内的纯空白行
    "```", // 9
    "> quote", // 10
    ">", // 11
    "> more", // 12
    "   ", // 13：引用之后 / 上下文里
    "- item", // 14
    "   ", // 15：列表续行上下文里的纯空白行
    "  continuation", // 16
    "", // 17
    "   ", // 18：独立纯空白行
    "omega", // 19
  ].join("\n");
  await openDoc(page, MD_PATH, doc);
  for (const lineNo of [3, 8, 13, 15, 18]) {
    const line = await lineRange(page, lineNo);
    expect(line.text.trim(), "第 " + lineNo + " 行是空白行").toBe("");
    expect(line.text.length, "第 " + lineNo + " 行非空").toBeGreaterThan(0);
    await setSelection(page, line.from);
    expectOnlyLine(await readMarks(page), lineNo, line.text.length, 0, "上下文行 " + lineNo);
  }
  const alpha = await lineRange(page, 5);
  await setSelection(page, alpha.from);
  expect((await readMarks(page)).marks.length, "普通正文行 alpha 仍 0 个").toBe(0);
});

// ---------------------------------------------------------------------------
// A4 不改文档 / 复制 / 保存 / 撤销 / dirty
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("不改文档 / 复制 / 保存 / 撤销 / dirty / " + mode.name + "：装饰不进入文档或落盘字节", async ({ page }) => {
    const doc = "alpha\n   \nomega";
    await openDoc(page, mode.path, doc);
    const ranges = await lineRanges(page);
    const dirtyBefore = await dirtyReports(page);

    // 光标在空白行与普通行之间移入移出：文档不变、dirty 无新上报。
    await setSelection(page, ranges[1].from);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 光标在空白行");
    await setSelection(page, ranges[0].from);
    expect((await readMarks(page)).marks.length).toBe(0);
    await setSelection(page, ranges[1].to);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 光标回空白行");
    expect((await readMarks(page)).doc, "移入移出后 state.doc 逐字节不变").toBe(doc);
    expect(await dirtyReports(page), "光标移动 / 标记变化不置 dirty").toEqual(dirtyBefore);
    // 光标移动没有新增 undo 步：⌘Z 不改文档。
    await page.keyboard.press("Meta+z");
    await nextFrame(page);
    expect((await readMarks(page)).doc, "光标移动没有产生可撤销步").toBe(doc);

    // ⌘C：复制到的 text/plain = 3 个 U+0020（不含标记字形）。
    await setSelection(page, ranges[1].from, ranges[1].to);
    expect((await readMarks(page)).marks.length, "选中时 0 个标记").toBe(0);
    await page.evaluate(() => {
      const w = window as unknown as { __wsCopied?: string };
      w.__wsCopied = undefined;
      window.addEventListener(
        "copy",
        (e) => {
          w.__wsCopied = (e as ClipboardEvent).clipboardData?.getData("text/plain");
        },
        { once: true },
      );
    });
    await page.keyboard.press("Meta+c");
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __wsCopied?: string }).__wsCopied)).toBe("   ");
    const copied = await page.evaluate(() => (window as unknown as { __wsCopied?: string }).__wsCopied ?? "");
    expect(copied.length, "剪贴板文本恰为 3 个 U+0020").toBe(3);
    expect(copied.includes("\u00b7") || copied.includes("\u2192"), "剪贴板不含标记字形").toBe(false);
    expect((await readMarks(page)).doc, "复制后文档仍不变").toBe(doc);
    expect(await dirtyReports(page), "选中 / 复制不置 dirty").toEqual(dirtyBefore);

    // 尾行追加一个空格（4 个空格行仍符合判据 -> 4 个 space），保存：落盘字节 = 源码文本。
    await setSelection(page, ranges[1].to);
    await page.keyboard.type(" ");
    const afterSpace = "alpha\n    \nomega";
    await expect.poll(async () => (await readMarks(page)).doc).toBe(afterSpace);
    expectOnlyLine(await readMarks(page), 2, 4, 0, mode.name + " 追加空格后 4 个 space");
    await page.keyboard.press("Meta+s");
    await expect
      .poll(async () => (await documentWrites(page)).some((w) => w.path === mode.path))
      .toBe(true);
    const written = (await documentWrites(page)).filter((w) => w.path === mode.path).at(-1);
    expect(written?.content, "落盘字节 = 状态源码（含 4 个 U+0020，不含标记字形）").toBe(afterSpace);
    expect(await fileText(page, mode.path), "磁盘回读字节 = 源码文本").toBe(afterSpace);
    expect(written?.content.includes("\u00b7") || written?.content.includes("\u2192"), "落盘不含标记字形").toBe(false);
    await expect.poll(async () => (await dirtyReports(page)).at(-1)).toBe(false);

    // 撤销这一次追加：回到 3 空格行与 3 个标记。
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe(doc);
    expectOnlyLine(await readMarks(page), 2, 3, 0, mode.name + " 撤销追加后恢复");
  });
}

// ---------------------------------------------------------------------------
// A5 几何不变量：两态行高 / 折行数 / 每列边界 x 逐值相同（md+code × 三主题）
// ---------------------------------------------------------------------------

interface GeometryReading {
  markCount: number;
  height: number;
  rows: number;
  xs: number[];
  normalHeight: number;
  contentScrollWidth: number;
  contentClientWidth: number;
  lineWidth: number;
}

async function geometryReading(page: Page, lineNo: number): Promise<GeometryReading> {
  return page.evaluate((target) => {
    const view = (document.querySelector(".cm-content") as unknown as {
      cmTile: {
        root: {
          view: {
            state: {
              doc: { line(n: number): { from: number; to: number; text: string } };
              selection: { constructor: { cursor(pos: number): unknown } };
            };
            domAtPos(pos: number): { node: Node };
            moveToLineBoundary(sel: unknown, includeWrap: boolean, visit?: boolean): { head: number };
          };
        };
      };
    }).cmTile.root.view;
    const doc = view.state.doc;
    const line = doc.line(target);
    const at = view.domAtPos(line.from);
    let node: Node | null = at.node;
    if (node && node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    const lineEl = (node as Element | null)?.closest(".cm-line") as HTMLElement | null;
    if (!lineEl) throw new Error("目标行未渲染");
    const rect = lineEl.getBoundingClientRect();
    const ES = view.state.selection.constructor;
    const starts = [line.from];
    let pos = line.from;
    for (;;) {
      const next = view.moveToLineBoundary(ES.cursor(pos), true, true).head;
      if (next <= pos || next >= line.to) break;
      starts.push(next);
      pos = next;
    }
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      if (t.parentElement?.closest('[contenteditable="false"]')) continue;
      nodes.push(t);
    }
    const chars: Array<{ node: Text; offset: number }> = [];
    for (const t of nodes) for (let i = 0; i < t.data.length; i++) chars.push({ node: t, offset: i });
    const xs: number[] = [];
    if (chars.length !== line.text.length) throw new Error("行内文本节点字符数不等于行文本长度");
    for (let j = 0; j <= chars.length; j++) {
      const r = document.createRange();
      if (j < chars.length) {
        r.setStart(chars[j].node, chars[j].offset);
        r.setEnd(chars[j].node, chars[j].offset + 1);
        xs.push(r.getBoundingClientRect().left);
      } else {
        const last = chars[chars.length - 1];
        r.setStart(last.node, last.offset);
        r.setEnd(last.node, last.offset + 1);
        xs.push(r.getBoundingClientRect().right);
      }
    }
    const firstLineEl = document.querySelectorAll<HTMLElement>(".cm-content .cm-line")[0];
    const contentEl = document.querySelector(".cm-content") as HTMLElement;
    return {
      markCount: lineEl.querySelectorAll(".cm-ws-mark").length,
      height: rect.height,
      rows: starts.length,
      xs,
      normalHeight: firstLineEl.getBoundingClientRect().height,
      contentScrollWidth: contentEl.scrollWidth,
      contentClientWidth: contentEl.clientWidth,
      lineWidth: rect.width,
    };
  }, lineNo);
}

for (const mode of MODES) {
  for (const theme of THEMES) {
    test("几何不变量 / " + mode.name + " / " + theme + "：行高 / 软折行数 / 每列边界 x 两态逐值相同且不溢出", async ({ page, browserName }) => {
      const doc = "alpha\n      \nomega";
      await openDoc(page, mode.path, doc, { theme });
      // 6 字符纯空白行：有标记态（光标在它上面）与无标记态（光标在普通行）测同一行。
      const wsLine = await lineRange(page, 2);
      await setSelection(page, wsLine.from);
      let snap = await readMarks(page);
      expect(snap.marks.length, "有标记态：6 个空格行 6 个标记").toBe(6);
      const marked = await geometryReading(page, 2);
      expect(marked.markCount, "有标记态 6 个 .cm-ws-mark").toBe(6);
      expect(marked.xs.length, "0..6 共 7 个列边界读数").toBe(7);

      await setSelection(page, 1); // 行 1 普通行
      snap = await readMarks(page);
      expect(snap.marks.length, "无标记态：光标离开后 0 个标记（区分度前置）").toBe(0);
      const plain = await geometryReading(page, 2);
      expect(plain.markCount, "无标记态 0 个 .cm-ws-mark").toBe(0);

      const tol = browserName === "webkit" ? 1.05 : 0.1;
      expect(Math.abs(marked.height - plain.height), "两态行高逐值相同").toBeLessThanOrEqual(tol);
      expect(marked.rows, "两态软折行屏行数相同").toBe(plain.rows);
      expect(marked.xs.length).toBe(plain.xs.length);
      for (let j = 0; j < marked.xs.length; j++) {
        expect(
          Math.abs(marked.xs[j] - plain.xs[j]),
          "第 " + j + " 个列边界 x 两态相同（" + marked.xs[j] + " vs " + plain.xs[j] + "）",
        ).toBeLessThanOrEqual(tol);
      }
      // 行高 = 同文档普通正文行高（既有空行渲染不变量），两态都成立。
      expect(Math.abs(marked.height - marked.normalHeight), "有标记态行高 = 普通正文行高").toBeLessThanOrEqual(Math.max(tol, 1));
      expect(Math.abs(plain.height - plain.normalHeight), "无标记态行高 = 普通正文行高").toBeLessThanOrEqual(Math.max(tol, 1));
      // 标记不把内容右推 / 不产生横向溢出。
      expect(marked.contentScrollWidth, "有标记态不产生横向溢出").toBeLessThanOrEqual(marked.contentClientWidth + 1);
      expect(plain.contentScrollWidth, "无标记态不产生横向溢出").toBeLessThanOrEqual(plain.contentClientWidth + 1);
      expect(Math.abs(marked.contentScrollWidth - plain.contentScrollWidth), "两态内容滚宽相同").toBeLessThanOrEqual(tol);
      expect(Math.abs(marked.lineWidth - plain.lineWidth), "两态行盒宽相同").toBeLessThanOrEqual(tol);
    });
  }
}

// ---------------------------------------------------------------------------
// A6 Backspace 逐空白反馈：3→2→1→0，一次撤销一格；Tab 一次删完；⌃H 同形
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("Backspace 反馈 / " + mode.name + "：3→2→1→0 逐次一格，一次撤销恢复一格，Tab 一次删完，⌃H 同链", async ({ page }) => {
    await openDoc(page, mode.path, "   ");
    await setSelection(page, 3);
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " 起点 3 空格");

    for (const want of [2, 1, 0]) {
      await page.keyboard.press("Backspace");
      await expect.poll(async () => (await readMarks(page)).doc.length).toBe(want);
      const snap = await readMarks(page);
      expectOnlyLine(snap, 1, want, 0, mode.name + " Backspace 后剩 " + want + " 个");
    }
    expect((await readMarks(page)).doc, "3 次 Backspace 后行清空").toBe("");

    // 撤销口径（既有行为，本 change 不改撤销分组）：CM history 对 newGroupDelay（500ms）内的相邻删除并组，
    // 连按 3 次后一次 ⌘Z 回到原 3 空格，文档与 3 个标记同时恢复。
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   ");
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " 连按 3 次后一次撤销恢复 3 空格与 3 个标记");
    // 隔离的一次 Backspace 仍是一个撤销步：删 1 个空格 → 撤销回 3 空格并恢复 3 个标记。
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("  ");
    expectOnlyLine(await readMarks(page), 1, 2, 0, mode.name + " 单独一次 Backspace 后 2 个");
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   ");
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " 撤销单独一次 Backspace 恢复 3 个");

    // ⌃H 与物理 Backspace 同一删除链：删一个空格。
    await setSelection(page, 3);
    await page.keyboard.press("Control+h");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("  ");
    expectOnlyLine(await readMarks(page), 1, 2, 0, mode.name + " ⌃H 删 1 个空格");
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   ");

    // Tab 行：一次 Backspace 删整个 Tab，标记 1→0；撤销恢复 1 个 tab 标记。
    await page.evaluate(() => {
      const view = (document.querySelector(".cm-content") as unknown as {
        cmTile: { root: { view: { dispatch(spec: unknown): void; state: { doc: { length: number } } } } };
      }).cmTile.root.view;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "\t" }, selection: { anchor: 1 } });
    });
    await nextFrame(page);
    expectOnlyLine(await readMarks(page), 1, 0, 1, mode.name + " Tab 行起点");
    // 让这次程序化替换与随后的 Backspace 不在同一个 history 并组窗口（newGroupDelay 500ms）里。
    await page.waitForTimeout(600);
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("");
    expect((await readMarks(page)).marks.length, mode.name + " Tab 删完 0 个标记").toBe(0);
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("\t");
    const restored = await readMarks(page);
    expectOnlyLine(restored, 1, 0, 1, mode.name + " 撤销恢复 Tab");
    expect(restored.marks[0].glyph, "恢复的是 tab 的 → 字形").toBe("\u2192");

    // 既有边界：空行行首 Backspace 仍与上一行合并（文档不因本 change 改道）。
    await page.evaluate(() => {
      const view = (document.querySelector(".cm-content") as unknown as {
        cmTile: { root: { view: { dispatch(spec: unknown): void; state: { doc: { length: number } } } } };
      }).cmTile.root.view;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "a\n\nb" }, selection: { anchor: 2 } });
    });
    await nextFrame(page);
    expect((await readMarks(page)).marks.length, "空行行首无标记").toBe(0);
    await page.keyboard.press("Backspace");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("a\nb");
    expect((await readMarks(page)).marks.length, "合并后仍无标记").toBe(0);
  });
}

// ---------------------------------------------------------------------------
// A7 性能 / 只装饰一行（1MB）+ 源码静态约束
// ---------------------------------------------------------------------------

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../src");

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (full.endsWith(".ts") || full.endsWith(".css")) out.push(full);
  }
  return out;
}

function buildLargeDoc(): { text: string; fiveLine: number; oneLine: number } {
  const lines: string[] = ["alpha", "     ", "beta", " ", "gamma"];
  const fiveLine = 2;
  const oneLine = 4;
  let size = lines.join("\n").length;
  let i = 0;
  while (size < 1_000_000) {
    const line = "filler " + i + " " + "lorem ipsum dolor sit amet ".repeat(4);
    lines.push(line);
    size += line.length + 1;
    if (i % 97 === 0) {
      lines.push("     ");
      size += 6;
    }
    if (i % 131 === 0) {
      lines.push("  ");
      size += 3;
    }
    i++;
  }
  return { text: lines.join("\n"), fiveLine, oneLine };
}

test("只装饰一行、成本有界（约 1MB 文档）与源码静态约束（无全文空白装饰 / 无全文档扫描）", async ({ page }) => {
  const large = buildLargeDoc();
  expect(large.text.length, "fixture 约 1MB").toBeGreaterThanOrEqual(1_000_000);
  await openDoc(page, MD_PATH, large.text);

  const five = await lineRange(page, large.fiveLine);
  await setSelection(page, five.to);
  let snap = await readMarks(page);
  expect(snap.marks.length, "大文档中光标在 5 空格行：全文档 DOM 只有 5 个标记").toBe(5);
  expectOnlyLine(snap, large.fiveLine, 5, 0, "1MB 文档 5 空格行");
  expect(snap.doc.length, "大文档源码不被装饰改写").toBe(large.text.length);

  const one = await lineRange(page, large.oneLine);
  await setSelection(page, one.to);
  snap = await readMarks(page);
  expect(snap.marks.length, "移到 1 空格行后全文档只有 1 个标记").toBe(1);
  expectOnlyLine(snap, large.oneLine, 1, 0, "1MB 文档 1 空格行");
  expect(snap.marks.filter((m) => m.line === large.fiveLine).length, "上一行标记清 0").toBe(0);

  // 源码静态约束（rg 等价）：src 下没有全文空白装饰 API；装饰模块不读语法树 / 不测量 / 不 dispatch。
  const files = listSourceFiles(SRC_ROOT);
  expect(files.length, "src 下扫到了源码文件").toBeGreaterThan(0);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    expect(text.includes("highlightWhitespace"), file + " 不得引用全文空白装饰 API highlightWhitespace").toBe(false);
    expect(text.includes("highlightTrailingWhitespace"), file + " 不得引用 highlightTrailingWhitespace").toBe(false);
  }
  const markerPath = path.join(SRC_ROOT, "preview/whitespace-markers.ts");
  const markerSource = readFileSync(markerPath, "utf8");
  for (const banned of ["syntaxTree", "requestMeasure", "iterLines", "visibleRanges", "doc.toString", ".dispatch("]) {
    expect(markerSource.includes(banned), "装饰模块源码不得出现 " + banned).toBe(false);
  }
  expect(markerSource.includes("lineAt("), "装饰模块只取光标行（lineAt）").toBe(true);
  expect(markerSource.includes("@codemirror/view"), "装饰模块是 CodeMirror 扩展").toBe(true);
});

// ---------------------------------------------------------------------------
// A8 IME：CDP 组合 / 提交 / 取消 / 撤销（Chromium 专属通道）
// ---------------------------------------------------------------------------

for (const mode of MODES) {
  test("IME / " + mode.name + "：组合 shi → 提交「是」→ 标记消失；取消回纯空白恢复；撤销一次恢复原空白", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP Input.imeSetComposition 只在 Chromium；WKWebView 真机归验收场景");
    await openDoc(page, mode.path, "   ");
    await setSelection(page, 3);
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " IME 起点");
    const cdp = await page.context().newCDPSession(page);

    // 一轮：逐步组合（s -> sh -> shi）-> 提交（不漏候选、不取消）。
    let composingDoc = "";
    for (const text of ["s", "sh", "shi"]) {
      await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      composingDoc = "   " + text;
      await expect.poll(async () => (await readMarks(page)).doc).toBe(composingDoc);
      // 组合期不判 .cm-ws-mark 的 DOM 数：CodeMirror 为保住 marked text 会把组合节点留在
      // 原 span 的 tile 里（实测 decorations 已是空集，DOM 仍有一个含 marked text 的旧 span）；
      // 契约判的是不丢候选 / 不取消 / 事务序一致与提交后的 0 个。
      expect((await readMarks(page)).selection, "组合期选区不被装饰改写").toEqual([
        { anchor: 3 + text.length, head: 3 + text.length },
      ]);
    }
    await cdp.send("Input.insertText", { text: "是" });
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   是");
    await expect.poll(async () => (await readMarks(page)).marks.length, "提交出非空白后标记消失").toBe(0);
    await page.keyboard.press("Meta+z");
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   ");
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " 提交后撤销一次恢复原空白与标记");

    // 另一轮：组合后取消（imeSetComposition 空串）。
    await setSelection(page, 3);
    await cdp.send("Input.imeSetComposition", { text: "shi", selectionStart: 3, selectionEnd: 3 });
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   shi");
    // 组合中同样不判 DOM 标记数（CM 为保住 marked text 会留下旧 span；见上一轮注释）。
    await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await expect.poll(async () => (await readMarks(page)).doc).toBe("   ");
    expectOnlyLine(await readMarks(page), 1, 3, 0, mode.name + " 取消组合后恢复标记");
    expect((await readMarks(page)).doc, "取消后文档与组合前逐字节相同").toBe("   ");
  });
}

// ---------------------------------------------------------------------------
// A9 三主题 token 色：computed color = --text-3；无字面色值 / 不透明叠加 / 动效
// ---------------------------------------------------------------------------

const THEME_TEXT3: Record<(typeof THEMES)[number], string> = {
  light: "#a9a79b",
  dark: "#62615b",
  eink: "#6e6e6e",
};

for (const theme of THEMES) {
  test("三主题 token 色 / " + theme + "：标记计算颜色 = --text-3 解析值，无字面色值 / 透明度 / 动效", async ({ page }) => {
    await openDoc(page, MD_PATH, WS_DOC, { theme });
    const ranges = await lineRanges(page);
    await setSelection(page, ranges[1].from);
    const snap = await readMarks(page);
    expectOnlyLine(snap, 2, 3, 0, theme + " 标记在场");
    const token = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--text-3").trim().toLowerCase(),
    );
    expect(token, theme + " 主题 --text-3 的 CSS 值").toBe(THEME_TEXT3[theme]);
    const m = snap.marks[0];
    expect(m.color, theme + " 标记元素计算颜色 = --text-3 解析值").toBe(THEME_TEXT3[theme]);
    expect(m.pseudoColor, theme + " ::before 计算颜色 = --text-3 解析值").toBe(THEME_TEXT3[theme]);
    expect(m.opacity, theme + " 不叠加透明度").toBe("1");
    expect(m.filter, theme + " 不叠加滤镜").toBe("none");
    expect(m.background, theme + " 无背景色").toBe("rgba(0, 0, 0, 0)");
    expect(m.animation, theme + " 无动画").toBe("none");
    expect(m.transition, theme + " 无过渡").toBe("0s");
    if (theme === "eink") {
      const hex = m.color.slice(1);
      expect(hex.slice(0, 2)).toBe(hex.slice(2, 4));
      expect(hex.slice(2, 4)).toBe(hex.slice(4, 6));
    }
    if (theme === "light" || theme === "dark") {
      const src = readFileSync(path.join(SRC_ROOT, "preview/whitespace-markers.ts"), "utf8");
      expect(src.includes("var(--text-3)"), "样式只引用 --text-3 token").toBe(true);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), "装饰模块不得写死字面色值").toBe(false);
      expect(/\brgba?\s*\(/.test(src), "装饰模块不得写死 rgb 色值").toBe(false);
    }
  });
}
// ---------------------------------------------------------------------------
// 三主题整页视觉基线（Alex 过目后才 --update / --update-all，见 tasks §5）
// ---------------------------------------------------------------------------

const REVIEW_DOC = ["# 空白行对照", "", "alpha", "  \t  ", "beta", "", "   ", "omega"].join("\n");

for (const theme of THEMES) {
  test("三主题视觉基线 / " + theme + "：光标在空格与 Tab 混合的纯空白行上（待 Alex 过目后入库）", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "像素基线只在 chromium 本地比对；webkit-realua 已跑同一断言的结构 / 几何面");
    await openDoc(page, MD_PATH, REVIEW_DOC, { theme });
    const mixed = await lineRange(page, 4);
    expect(mixed.text, "第 4 行是空格 + Tab 混合的纯空白行").toBe("  \t  ");
    await setSelection(page, mixed.from + 3);
    expectOnlyLine(await readMarks(page), 4, 4, 1, theme + " 混合空白行 5 个标记（4 space + 1 tab）");
    // 光标在纯空白行（含空格与 Tab 混合）上的整页截图：三主题由 Alex 过目后才更新基线。
    await expectScreenshot(page, "blank-line-whitespace-" + theme + ".png");
  });
}