import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:typography/编辑器排版的 token 层与其配置来源
// Guards: docs/specs/design-tokens-v1.md#字体（29 个）
// Guards: docs/specs/design-tokens-v1.md#三主题 token 对照表（色彩 · 33 个）

// 内容类型形态（change restyle-ui-tokens-v1，tasks §6.3 / §6.4）：表格 / 代码块 / 引用 / 列表。
// 逐项落**计算属性与几何读数**，对应 tokens 文档 §字号阶梯 / §行高 / §层次档 的取值。
//
// 其中「表格首列 550」是 M213 收编的缺陷修复（tower 裁决）：旧实现用
// `.cm-lp-table-cell:first-child` 匹配首列，而 CM6 会在行内自动放置 `img.cm-widgetBuffer`
// 等非 cell 元素、它可能落在第一个 cell 之前——于是 `:first-child` 不匹配任何 cell，
// 「首列 550」整条静默失效（M212 reviewer 独立复现）。修法是改判**列索引**
// （装饰层写死的 `aria-colindex`），本场景是该修复的闭环断言。

const TABLE_DOC = [
  "| 名称 | 触发时机 | 说明 |",
  "| --- | --- | --- |",
  "| alpha | 启动 | 第一列应为 550 |",
  "| beta | 保存 | 同上 |",
  "",
].join("\n");

const TYPES_DOC = [
  "# 内容类型",
  "",
  "> 引用块的一段文字。",
  "",
  "```js",
  "const x = 1;",
  "```",
  "",
  "- 一级项",
  "  - 二级项",
  "",
].join("\n");

async function open(page: Page, file: string, doc: string, marker: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: file, kind: "file", size: doc.length, mtime_ms: 0 }],
    files: { [file]: doc },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${file}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

test("表格：只留横线（th 结构档 / td 层次档 / 末行无）、无竖线，字号两档，首列 550 + nowrap", async ({ page }) => {
  await open(page, "table.md", TABLE_DOC, "第一列应为 550");
  await expect(page.locator(".cm-lp-table")).toHaveCount(1);

  const tokens = await page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    const value = (name: string, prop: "color" | "fontWeight") => {
      probe.style.color = "";
      probe.style.fontWeight = "";
      probe.style[prop] = `var(${name})`;
      return getComputedStyle(probe)[prop];
    };
    const border = (name: string) => {
      probe.style.borderBottomColor = "";
      probe.style.borderBottomColor = `var(${name})`;
      return getComputedStyle(probe).borderBottomColor;
    };
    const out = {
      border: border("--border"),
      borderSoft: border("--border-soft"),
      emphasis: value("--fw-emphasis", "fontWeight"),
      bold: value("--fw-bold", "fontWeight"),
      regular: value("--fw-regular", "fontWeight"),
      text2: value("--text-2", "color"),
    };
    probe.remove();
    return out;
  });

  const rows = await page.evaluate(() =>
    [...document.querySelectorAll(".cm-lp-table-row")].map((row) =>
      [...row.querySelectorAll<HTMLElement>(".cm-lp-table-cell")].map((cell) => {
        const style = getComputedStyle(cell);
        return {
          col: cell.getAttribute("aria-colindex"),
          header: cell.getAttribute("role") === "columnheader",
          weight: style.fontWeight,
          fontSize: style.fontSize,
          borderBottomColor: style.borderBottomColor,
          borderBottomWidth: style.borderBottomWidth,
          borderLeftWidth: style.borderLeftWidth,
          borderRightWidth: style.borderRightWidth,
          padding: style.padding,
          verticalAlign: style.verticalAlign,
          textWrapMode: style.textWrapMode,
          text: cell.textContent ?? "",
        };
      }),
    ),
  );

  // 结构：1 行表头 + 2 行数据，每行 3 列（列号由装饰层写死，是判据的定位依据）
  expect(rows).toHaveLength(3);
  for (const row of rows) expect(row.map((cell) => cell.col)).toEqual(["1", "2", "3"]);

  // 表头行：粗体档（650）+ 标签档字号（11.5px）+ 底线取**结构档**；padding = 定稿 th 5/14/6/0
  for (const cell of rows[0]) {
    expect(cell.weight).toBe(tokens.bold);
    expect(cell.fontSize).toBe("11.5px");
    expect(cell.borderBottomColor).toBe(tokens.border);
    expect(cell.borderBottomWidth).toBe("1px");
    expect(cell.padding).toBe("5px 14px 6px 0px");
  }
  // 数据行：标签档字号之上一档（13.5px）、底线取**层次档**；padding = 定稿 td 6/14/6/0
  for (const row of rows.slice(1)) {
    for (const cell of row) {
      expect(cell.fontSize).toBe("13.5px");
      expect(cell.padding).toBe("6px 14px 6px 0px");
      expect(cell.verticalAlign).toBe("top");
    }
  }
  // M217 C5 框线结构（定稿 index.html:347-358）：无外框、无竖线，只有横线——
  // 中间数据行底线层次档，**末行无底线**（tr:last-child td）；eink 实心黑外框随外框删除一并消除。
  for (const cell of rows[1]) {
    expect(cell.borderBottomColor).toBe(tokens.borderSoft);
    expect(cell.borderBottomWidth).toBe("1px");
  }
  for (const cell of rows[2]) expect(cell.borderBottomWidth).toBe("0px");
  for (const row of rows) {
    for (const cell of row) {
      expect(cell.borderLeftWidth, "无竖线（左）").toBe("0px");
      expect(cell.borderRightWidth, "无竖线（右）").toBe("0px");
    }
  }

  // 首列 550（缺陷修复的闭环断言）：**按列号**取首列，两行数据各自成立；
  // 其余列是常字重 400。旧实现用 `:first-child` 时这里恒为 400。
  // M217 C5：首列同时不折行（定稿 td:first-child nowrap）。判据载体是 text-wrap-mode——
  // contenteditable 子树被 Chromium 强制 white-space-collapse: preserve，computed
  // white-space 序列化成 "pre" 而非 "nowrap"（style.css 规则注释与 M217 evidence 同口径）。
  for (const row of rows.slice(1)) {
    expect(row[0].weight, `数据行首列「${row[0].text}」应为强调档`).toBe(tokens.emphasis);
    expect(row[0].textWrapMode, `数据行首列「${row[0].text}」应不折行`).toBe("nowrap");
    expect(row[1].weight).toBe(tokens.regular);
    expect(row[2].weight).toBe(tokens.regular);
  }
  expect(parseFloat(tokens.emphasis)).toBeGreaterThan(parseFloat(tokens.regular));

  // 表外间距走横滚容器的 padding-block（定稿 table margin 2px 0 10px 的 padding 映射；
  // 块级 margin 对 CM heightmap 不可见——M110 缺陷 1，style.css 规则注释）。
  const scrollPad = await page.locator(".cm-lp-table-scroll").evaluate((el) => {
    const style = getComputedStyle(el);
    return { top: style.paddingTop, bottom: style.paddingBottom };
  });
  expect(scrollPad).toEqual({ top: "2px", bottom: "10px" });
});

test("代码块：mono 12px / 行高 1.55，首行头部条走标签档字号", async ({ page }) => {
  await open(page, "types.md", TYPES_DOC, "引用块的一段文字");
  await expect(page.locator(".cm-lp-codeblock-line")).toHaveCount(3);

  const mono = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const probe = document.createElement("span");
    probe.style.fontFamily = "var(--editor-mono-family)";
    document.body.append(probe);
    const family = getComputedStyle(probe).fontFamily;
    probe.remove();
    return { family, lhCode: root.getPropertyValue("--lh-code").trim(), fsBody: root.getPropertyValue("--fs-body").trim() };
  });
  const line = await page.locator(".cm-line.cm-lp-codeblock-line").nth(1).evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontFamily: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight };
  });
  expect(line.fontFamily).toBe(mono.family);
  // 12px = 正文锚 15 × .8em；行高 = 12 × 1.55
  expect(line.fontSize).toBe("12px");
  expect(mono.fsBody).toBe("15px");
  expect(line.lineHeight).toBe(`${12 * Number.parseFloat(mono.lhCode)}px`);

  // 头部条（块的首行围栏）：10.5px（零号档）+ 提示档文字色 + 正字距
  const head = await page.locator(".cm-line.cm-lp-codeblock-head").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontSize: style.fontSize, letterSpacing: style.letterSpacing, color: style.color };
  });
  expect(head.fontSize).toBe("10.5px");
  expect(Number.parseFloat(head.letterSpacing)).toBeGreaterThan(0);
  const text3 = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--text-3)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(head.color).toBe(text3);
});

test("引用块：2px 结构档竖线 + 次级正文色", async ({ page }) => {
  await open(page, "types.md", TYPES_DOC, "引用块的一段文字");
  const quote = await page.locator(".cm-line.cm-lp-quote-line").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      borderLeftWidth: style.borderLeftWidth,
      borderLeftColor: style.borderLeftColor,
      color: style.color,
    };
  });
  const tokens = await page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    const value = (name: string, prop: "borderLeftColor" | "color") => {
      probe.style.borderLeftColor = "";
      probe.style.color = "";
      probe.style[prop] = `var(${name})`;
      return getComputedStyle(probe)[prop];
    };
    const out = { border: value("--border", "borderLeftColor"), text2: value("--text-2", "color") };
    probe.remove();
    return out;
  });
  expect(quote.borderLeftWidth).toBe("2px");
  expect(quote.borderLeftColor).toBe(tokens.border);
  expect(quote.color).toBe(tokens.text2);
  // 引用内距（`--lp-quote-inset`）早已因双类选择器生效；「容器内距 = 段落首字符 x − 竖线」与
  // 「容器内列表 = 顶层列表平移该内距」的判据在 quote-list-geometry.spec.ts（change
  // fix-quote-list-indent-dec08 的 G1–G4），本用例只钉竖线与文字色。
});

test("列表：标记走 sans 正文族、一级 13.5px 档，悬挂缩进把首行标记推到行外", async ({ page }) => {
  await open(page, "types.md", TYPES_DOC, "一级项");
  await expect(page.locator(".cm-lp-list-marker").first()).toBeVisible();
  const read = await page.evaluate(() => {
    const first = document.querySelector<HTMLElement>(".cm-line.cm-lp-list-first")!;
    const line = document.querySelector<HTMLElement>(".cm-line.cm-lp-list-line")!;
    const marker = first.querySelector<HTMLElement>(".cm-lp-list-marker")!;
    const markerStyle = getComputedStyle(marker);
    const probe = document.createElement("span");
    probe.style.fontFamily = "var(--editor-font-family)";
    document.body.append(probe);
    const sans = getComputedStyle(probe).fontFamily;
    probe.remove();
    return {
      markerFontSize: markerStyle.fontSize,
      markerFamily: markerStyle.fontFamily,
      markerWidth: marker.getBoundingClientRect().width,
      sans,
      firstTextIndent: Number.parseFloat(getComputedStyle(first).textIndent),
      hangingPadding: Number.parseFloat(getComputedStyle(line).paddingInlineStart),
      contentFontSize: getComputedStyle(document.querySelector(".cm-content")!).fontSize,
    };
  });
  // C3（M218）：标记族 = --editor-font-family（sans），不再是 mono
  expect(read.markerFamily).toBe(read.sans);
  // 一级标记字号 = 正文锚 × .9（13.5px，tokens 文档的 13.5 档；嵌套档 13/12.5 由
  // typography.spec.ts 的 canvas 三档断言钉）
  expect(read.markerFontSize).toBe(`${Number.parseFloat(read.contentFontSize) * 0.9}px`);
  // 悬挂缩进：首行负缩进 = 标记盒宽（标记因此被推到正文左缘之外），
  // 内容行正内边距 > 0（续行回到正文左缘）——两条都是派生读数，不是「class 存在」
  expect(read.markerWidth).toBeGreaterThan(0);
  expect(read.firstTextIndent).toBeCloseTo(-read.markerWidth, 1);
  expect(read.hangingPadding).toBeGreaterThan(0);
});
