import { expect, test, type Page } from "@playwright/test";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import { stubTauri, guardPageChannel, openedUrls, configApplied, attachmentReads } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/方括号文本不构成链接
// Guards: openspec:editor-live-preview/标准 Markdown 链接的形态分类与 live preview 渲染
// Guards: openspec:editor-live-preview/强调系祖先内的行内构造渲染不变量

// 方括号文本不是链接（change fix-bracket-bare-url-link-dec12 新增的 requirement「方括号文本不构成链接」，
// editor-live-preview 的 ADDED delta；归档后并入 openspec/specs/editor-live-preview/spec.md 的同名 requirement）。
//
// 不变量：方括号文本——`[S]` 之后没有紧跟 `(target)`、不是 wikilink——里的字符按正文渲染，两个方括号可见；
// S 里的裸 URL / 角括号自动链接按字面 URL 口径装饰（链接样式 + `title` + 尾标，角括号隐藏）。缺陷现场：lezer 把
// 方括号里的裸 URL 挂成该 `Link` 的 `URL` 子节点，旧判据只看「有没有 URL 子节点」，于是整段按标准链接渲染——
// 方括号被隐藏、整段带链接样式与尾标（`[甲 https://example.invalid/bare 乙]` 上屏为 `甲 https://example.invalid/bare 乙↗︎`）。
//
// 判据（逐字符渲染模型，不比像素；读法与 emphasis-nested-inline-dec12.spec.ts 同款，那里有完整说明）：每个用例成对
// 放一行「裸」`前 S 后` 与一行「方括号」`前 [S]X 后`（X 为非链接后缀），外层强调两行同套。方括号行的模型 MUST
// 逐项等于：裸行在 S 前后各插入一个 `[` / `]` 正文字符，再在 `]` 之后插入后缀 X 的逐字正文——正文字符的类集合取
// 裸行里 `前` 的类集合（同块、同外层强调下的普通正文）。即：S 的渲染与它不在方括号里时逐字符相同，方括号与后缀
// 是正文，不多不少。图片维度同一判据：`![S]X`（无 `(target)`）不是图片，`!` 与方括号都是正文。生成器扫「S 的内容 × 后缀 × 外层强调 × 块上下文」，Node 侧先用同一份 lezer 语法自检每个
// 方括号确实是 `Link` 节点、且 `]` 后没有紧跟 `(`（落在输入分布里），并数出挂着 `URL` 子节点的用例（缺陷输入域）。

type Glyph = { ch: string; cls: string[] };

/** 方括号内容 S：每种都含字面 URL（裸 / 角括号）或与之同行的强调 / 行内代码。 */
const CONTENTS: Array<{ id: string; src: string }> = [
  { id: "URL独占", src: "https://example.invalid/only" },
  { id: "两侧文字", src: "甲 https://example.invalid/mid 乙" },
  { id: "两条URL", src: "甲 https://example.invalid/one 与 http://example.invalid/two 乙" },
  { id: "角括号", src: "甲 <https://example.invalid/angle> 乙" },
  { id: "带斜体", src: "*甲* https://example.invalid/em 乙" },
  { id: "带行内代码", src: "`码` https://example.invalid/code 乙" },
  { id: "mailto", src: "甲 mailto:someone@example.invalid 乙" },
];
/** 非链接后缀：无、完整引用（文末有定义行）、折叠引用、空格隔开的括号、未闭合括号、转义括号（`\(` 的反斜杠在渲染态可见，
 *  装饰层没有 Escape 分支——评审 r1 P3-3 补齐合同声明的输入分布）。 */
const SUFFIXES = ["", "[r]", "[]", " (note.md)", "(note.md", "\\(note.md)"];
const OUTERS = ["", "**", "~~"];
const OUTER_CLASS: Record<string, string[]> = { "": [], "**": ["cm-lp-strong"], "~~": ["cm-lp-strike"] };
type Block = "段落" | "列表项" | "引用" | "标题" | "表格cell" | "callout内容行";
const BLOCKS: Block[] = ["段落", "列表项", "引用", "标题", "表格cell", "callout内容行"];

function blockSource(block: Block, bare: string, wrapped: string): { text: string; bareLine: number; wrappedLine: number } {
  switch (block) {
    case "段落": return { text: `${bare}\n\n${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "列表项": return { text: `- ${bare}\n- ${wrapped}\n`, bareLine: 0, wrappedLine: 1 };
    case "引用": return { text: `> ${bare}\n\n> ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "标题": return { text: `## ${bare}\n\n## ${wrapped}\n`, bareLine: 0, wrappedLine: 2 };
    case "表格cell": return { text: `| 列 |\n| --- |\n| ${bare} |\n| ${wrapped} |\n`, bareLine: 2, wrappedLine: 3 };
    case "callout内容行": return { text: `> [!note] 标题\n> ${bare}\n\n> [!note] 标题\n> ${wrapped}\n`, bareLine: 1, wrappedLine: 4 };
  }
}

interface Case {
  label: string;
  /** 图片维度：方括号前带 `!`（`![S]`，无 `(target)` 时不是图片，`!` 与方括号都是正文）。 */
  bang: boolean;
  block: Block;
  content: string;
  suffix: string;
  outer: string;
  bareLine: number;
  wrappedLine: number;
}

const wrapOuter = (body: string, outer: string): string => (outer === "" ? body : `${outer}${body}${outer}`);

function generate(): { doc: string; cases: Case[] } {
  const parts: string[] = ["方括号属性测试起点（光标停在这一行）。\n\n"];
  let line = 3;
  const cases: Case[] = [];
  // 图片维度：`![S]X`，外层强调只取「无」以控量（强调叠加已由方括号维度覆盖）。
  for (const bang of [false, true]) for (const block of BLOCKS) for (const outer of bang ? [""] : OUTERS) for (const suffix of SUFFIXES) for (const c of CONTENTS) {
    const bare = wrapOuter(`前 ${c.src} 后`, outer);
    const wrapped = wrapOuter(`前 ${bang ? "!" : ""}[${c.src}]${suffix} 后`, outer);
    const b = blockSource(block, bare, wrapped);
    cases.push({
      label: `${block} / 外${outer || "无"} / ${bang ? "!" : ""}[${c.id}]${suffix || "（无后缀）"}`,
      bang, block, content: c.src, suffix, outer,
      bareLine: line + b.bareLine, wrappedLine: line + b.wrappedLine,
    });
    parts.push(b.text, "\n");
    line += b.text.split("\n").length;
  }
  parts.push("[r]: https://example.invalid/def\n\n方括号属性测试终点。\n");
  return { doc: parts.join(""), cases };
}
const { doc: DOC, cases: CASES } = generate();
const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 生成器自检：方括号行的 `[` 起一个 `Link` 节点、它没有 `(` 这个 LinkMark；裸行的 S 不在任何 `Link` 里。返回违例与缺陷输入域的用例数。 */
function selfCheck(): { problems: string[]; withUrlChild: number } {
  const state = EditorState.create({ doc: DOC, extensions: MD });
  const tree = ensureSyntaxTree(state, DOC.length, 10_000);
  if (tree === null) return { problems: ["语法树未能覆盖整篇"], withUrlChild: 0 };
  const problems: string[] = [];
  let withUrlChild = 0;
  for (const c of CASES) {
    const wl = state.doc.line(c.wrappedLine);
    const open = wl.from + wl.text.indexOf(`${c.bang ? "!" : ""}[${c.content}]`);
    const want = c.bang ? "Image" : "Link";
    let link: ReturnType<typeof tree.resolveInner> | null = null;
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(open, 1); n; n = n.parent) {
      if (n.name === want && n.from === open) { link = n; break; }
    }
    if (link === null) { problems.push(`${c.label}: 方括号不是 ${want} 节点`); continue; }
    // 「紧跟 (」看语法树的 LinkMark，不看文本：未闭合后缀 `(note.md` 的 `(` 在文本上紧跟 `]`，但不是 LinkMark。
    if (link.getChildren("LinkMark").some((m) => state.doc.sliceString(m.from, m.to) === "(")) problems.push(`${c.label}: 方括号后紧跟 ( LinkMark`);
    if (link.getChild("URL") !== null) withUrlChild++;
    const bl = state.doc.line(c.bareLine);
    const at = bl.from + bl.text.indexOf(c.content) + 1;
    for (let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(at, 1); n; n = n.parent) {
      if (n.name === "Link") { problems.push(`${c.label}: 裸行的 S 落在 Link 里`); break; }
    }
  }
  return { problems, withUrlChild };
}

/** 页面侧：读一批行的逐字符渲染模型（与 emphasis-nested-inline-dec12.spec.ts 的 readLines 同一读法）。 */
async function readLines(page: Page, lineNos: number[]): Promise<Record<number, Glyph[]>> {
  return page.locator(".cm-content").evaluate((el, nos) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const out: Record<number, { ch: string; cls: string[] }[]> = {};
    const decorated = (from: number, to: number) => view.visibleRanges.some((r: { from: number; to: number }) => r.from <= from && r.to >= to);
    const classesOf = (node: Node | null, stop: Element): string[] => {
      const set: string[] = [];
      for (let e = node instanceof Element ? node : node?.parentElement ?? null; e && e !== stop; e = e.parentElement) {
        for (const c of Array.from(e.classList)) if (c.startsWith("cm-lp-")) set.push(c);
        if (e.classList.contains("cm-lp-link") && e.getAttribute("title")) set.push(`title=${e.getAttribute("title")}`);
      }
      return Array.from(new Set(set)).sort();
    };
    for (const no of nos) {
      const line = view.state.doc.line(no);
      if (!decorated(line.from, line.to)) continue;
      let lineEl: Element | null = null;
      try {
        const at = view.domAtPos(line.from);
        const n = at.node as Node;
        lineEl = (n instanceof Element ? n : n.parentElement)?.closest(".cm-line") ?? null;
      } catch { lineEl = null; }
      if (!lineEl) continue;
      const glyphs: { ch: string; cls: string[] }[] = [];
      const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          const cls = classesOf(node, lineEl!);
          for (const ch of Array.from(node.textContent ?? "")) glyphs.push({ ch, cls });
          return;
        }
        if (!(node instanceof Element)) return;
        if (node.classList.contains("cm-widgetBuffer") || node.tagName === "BR") return;
        if (node.getAttribute("contenteditable") === "false") {
          const own = Array.from(node.classList).filter((c) => c.startsWith("cm-lp-")).sort();
          const text = node.classList.contains("cm-lp-link-mark") ? node.textContent ?? "" : "";
          if (own.length === 0 && (node.textContent ?? "") === "") return;
          glyphs.push({ ch: `<widget ${own.join(".")}${text}>`, cls: classesOf(node.parentElement, lineEl!) });
          return;
        }
        for (const child of Array.from(node.childNodes)) walk(child);
      };
      for (const child of Array.from(lineEl.childNodes)) walk(child);
      out[no] = glyphs;
    }
    return out;
  }, lineNos);
}

/** 把每一行都滚进视口读一遍（装饰只为 visibleRanges 构建；同 emphasis-nested-inline-dec12.spec.ts 的 readAll）。 */
async function readAll(page: Page, lineNos: number[]): Promise<Map<number, Glyph[]>> {
  const got = new Map<number, Glyph[]>();
  let last = -1;
  for (let guard = 0; guard < 800 && got.size < lineNos.length; guard++) {
    const pending = lineNos.filter((n) => !got.has(n));
    const batch = await readLines(page, pending);
    for (const [k, v] of Object.entries(batch)) got.set(Number(k), v);
    const next = lineNos.find((n) => !got.has(n));
    if (next === undefined) break;
    await page.locator(".cm-content").evaluate((el, no) => {
      const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
      view.dispatch({ effects: view.constructor.scrollIntoView(view.state.doc.line(no).from, { y: "start", yMargin: 80 }) });
    }, next);
    if (next === last) {
      await page.locator(".cm-content").evaluate((el) => {
        const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
        let s: HTMLElement | null = view.scrollDOM as HTMLElement;
        while (s && s.scrollHeight - s.clientHeight < 2) s = s.parentElement;
        if (s) s.scrollTop += Math.max(200, s.clientHeight / 2);
      });
    }
    last = next;
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  return got;
}

const key = (g: Glyph): string => `${g.ch}|${g.cls.join(",")}`;

/** 不变量判定：方括号行 = 裸行在 S 两侧插入正文 `[` / `]`、`]` 后插入后缀的逐字正文。 */
function violations(c: Case, bare: Glyph[], wrapped: Glyph[]): string[] {
  const head = bare.findIndex((g) => g.ch === "前");
  let tail = -1;
  for (let i = bare.length - 1; i >= 0; i--) if (bare[i].ch === "后") { tail = i; break; }
  if (head < 0 || tail <= head + 1) return [`${c.label}: 裸行找不到「前 … 后」 ${bare.map((g) => g.ch).join("")}`];
  const plain = bare[head].cls;
  // 正文字符的类集合：外层强调恰为外层那一层（用 `前` 的类集合，它是同块、同外层强调下的普通正文）
  const wantOuter = [...OUTER_CLASS[c.outer]].sort().join(",");
  const gotOuter = plain.filter((x) => x === "cm-lp-strong" || x === "cm-lp-strike").sort().join(",");
  if (wantOuter !== gotOuter) return [`${c.label}: 裸行「前」的强调类 ${gotOuter} ≠ ${wantOuter}（对照行本身不成立）`];
  const asText = (ch: string): Glyph => ({ ch, cls: plain });
  const expected = [
    ...bare.slice(0, head + 2),
    ...(c.bang ? [asText("!")] : []),
    asText("["),
    ...bare.slice(head + 2, tail - 1),
    asText("]"),
    ...Array.from(c.suffix).map(asText),
    ...bare.slice(tail - 1),
  ];
  if (expected.map(key).join("\u0001") === wrapped.map(key).join("\u0001")) return [];
  const at = expected.findIndex((g, i) => wrapped[i] === undefined || key(g) !== key(wrapped[i]));
  return [
    `${c.label}: 第 ${at} 个字形期望 ${expected[at] ? key(expected[at]) : "（行尾）"}，实得 ${wrapped[at] ? key(wrapped[at]) : "（行尾）"}\n` +
      `    期望 ${expected.map((g) => g.ch).join("")}\n    实得 ${wrapped.map((g) => g.ch).join("")}`,
  ];
}

async function openDoc(page: Page, name: string, doc: string, marker: string): Promise<void> {
  await stubTauri(page, { entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }], files: { [name]: doc } });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

async function setCursor(page: Page, pos: number): Promise<void> {
  await page.locator(".cm-content").evaluate((el, p) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
}

test("生成器自检：每个方括号都是 lezer 的 Link / Image 节点且后面没有紧跟 (target)，覆盖面达到声明的维度", () => {
  const { problems, withUrlChild } = selfCheck();
  expect(problems).toEqual([]);
  // 缺陷输入域：除「角括号」（URL 挂在 Autolink 下）外，全部用例的方括号都挂着 URL 子节点——旧判据会把它们判成标准链接。
  expect(withUrlChild).toBe(CASES.filter((c) => !c.content.includes("<")).length);
  expect(new Set(CASES.map((c) => c.block)).size).toBe(BLOCKS.length);
  expect(new Set(CASES.map((c) => c.suffix)).size).toBe(SUFFIXES.length);
  expect(new Set(CASES.map((c) => c.outer)).size).toBe(OUTERS.length);
  expect(new Set(CASES.map((c) => c.bang))).toEqual(new Set([false, true]));
});

test("方括号文本：方括号与后缀按正文可见，里面的字面 URL 与它不在方括号里时逐字符渲染相同", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await guardPageChannel(
    page,
    async (p) => {
      await openDoc(p, "bracket-bare-url.md", DOC, "方括号属性测试起点");
      const lineNos = CASES.flatMap((c) => [c.bareLine, c.wrappedLine]);
      // 列表 marker 等块级装饰有异步态：读数不一致时整轮重读，最多三轮（同 emphasis-nested-inline-dec12）
      let problems: string[] = [];
      for (let round = 0; round < 3; round++) {
        const got = await readAll(p, lineNos);
        problems = [];
        for (const c of CASES) {
          const bare = got.get(c.bareLine);
          const wrapped = got.get(c.wrappedLine);
          if (!bare || !wrapped) {
            problems.push(`${c.label}: 行未读到（不可读 ≠ 相同）`);
            continue;
          }
          problems.push(...violations(c, bare, wrapped));
        }
        if (problems.length === 0) break;
        await p.waitForTimeout(300);
      }
      expect(problems.slice(0, 12), `共 ${problems.length} / ${CASES.length} 个用例违反不变量`).toEqual([]);
      expect(await readDocument(p)).toBe(DOC);
    },
    { testInfo },
  );
});

test("标准链接对照组不变：各写法照常渲染为链接，目标取 `(` 之后的 URL（标签里有 URL 时 title 也是目标）", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const rows: Array<[src: string, label: string, title: string]> = [
        ["[示例](https://example.invalid/t1)", "示例", "https://example.invalid/t1"],
        ["[示例](<https://example.invalid/t2>)", "示例", "https://example.invalid/t2"],
        ["[示例]( https://example.invalid/t3 )", "示例", "https://example.invalid/t3"],
        ["[https://example.invalid/label4](https://example.invalid/t4)", "https://example.invalid/label4", "https://example.invalid/t4"],
        ["[甲 https://example.invalid/label5 乙](https://example.invalid/t5)", "甲 https://example.invalid/label5 乙", "https://example.invalid/t5"],
      ];
      const doc = "对照起点。\n\n" + rows.map(([src], i) => `行${i} ${src} 尾`).join("\n\n") + "\n\n空标签 [](https://example.invalid/t6) 尾\n\n未闭合 [示例](https://example.invalid/u7 尾\n";
      await openDoc(p, "bracket-control.md", doc, "对照起点");
      for (const [i, [src, label, title]] of rows.entries()) {
        const line = p.locator(".cm-line", { hasText: `行${i} ` });
        await expect(line.locator(".cm-lp-link"), src).toHaveCount(1);
        await expect(line.locator(".cm-lp-link"), src).toHaveText(label);
        await expect(line.locator(".cm-lp-link"), src).toHaveAttribute("title", title);
        await expect(line.locator(".cm-lp-link-mark"), src).toHaveCount(1);
        await expect(line, src).toHaveText(`行${i} ${label}↗︎ 尾`);
      }
      // 空标签：只出尾标，源码隐藏
      const empty = p.locator(".cm-line", { hasText: "空标签" });
      await expect(empty).toHaveText("空标签 ↗︎ 尾");
      // 未闭合：不是标准链接，方括号原文，括号后的裸 URL 是字面 URL
      const unclosed = p.locator(".cm-line", { hasText: "未闭合" });
      await expect(unclosed).toHaveText("未闭合 [示例](https://example.invalid/u7↗︎ 尾");
      await expect(unclosed.locator(".cm-lp-link")).toHaveText("https://example.invalid/u7");
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});

test("激活：方括号里的裸 URL 可 ⌘-点击 / ⌘⏎ / ⌥⏎ 菜单打开且打开它自己；方括号正文上无入口；标签是 URL 的标准链接打开 `(` 之后的目标", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc =
        "激活起点。\n\n前 [甲 https://example.invalid/act-bare 乙] 后\n\n[https://example.invalid/act-only][r]\n\n" +
        "标签 [https://example.invalid/act-label](https://example.invalid/act-target) 尾\n\n[r]: https://example.invalid/def\n";
      await openDoc(p, "bracket-activate.md", doc, "激活起点");
      // 渲染前提：方括号可见，裸 URL 是字面链接
      const bareLine = p.locator(".cm-line", { hasText: "act-bare" });
      await expect(bareLine).toHaveText("前 [甲 https://example.invalid/act-bare↗︎ 乙] 后");
      // 鼠标路径：⌘-点击方括号里的裸 URL
      await bareLine.locator(".cm-lp-link").click({ modifiers: ["Meta"] });
      await expect.poll(() => openedUrls(p)).toEqual(["https://example.invalid/act-bare"]);
      // 键盘路径：光标放进引用点里的 URL，⌘⏎ 打开它（引用点本身不是链接，里面的字面 URL 是）
      await setCursor(p, doc.indexOf("act-only"));
      await p.keyboard.press("Meta+Enter");
      await expect.poll(() => openedUrls(p)).toEqual(["https://example.invalid/act-bare", "https://example.invalid/act-only"]);
      // 负向（配上面两条正观测）：光标在方括号正文「甲」上，⌘⏎ 不产生打开请求
      await setCursor(p, doc.indexOf("甲") + 1);
      await p.keyboard.press("Meta+Enter");
      await p.waitForTimeout(150);
      expect(await openedUrls(p)).toHaveLength(2);
      // ⌥⏎ 菜单：首行是该裸 URL 自己（不是整段方括号）
      await setCursor(p, doc.indexOf("act-bare"));
      await p.keyboard.press("Alt+Enter");
      await expect(p.locator(".lumir-link-menu")).toBeVisible();
      await expect(p.locator(".lumir-link-menu .lumir-link-menu-target")).toHaveText("https://example.invalid/act-bare");
      await p.keyboard.press("Escape");
      await expect(p.locator(".lumir-link-menu")).toHaveCount(0);
      // 标签是 URL 的标准链接：⌘-点击打开 `(` 之后的目标
      await p.locator(".cm-lp-link", { hasText: "act-label" }).click({ modifiers: ["Meta"] });
      await expect.poll(() => openedUrls(p)).toEqual([
        "https://example.invalid/act-bare",
        "https://example.invalid/act-only",
        "https://example.invalid/act-target",
      ]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});

test("快照激活：表格全屏快照里方括号文本的裸 URL 可点（菜单首行是它自己），方括号原文可见", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc = "快照起点。\n\n| 种类 | 内容 |\n| --- | --- |\n| 方括号 | [甲 https://example.invalid/snap 乙] |\n| 对照 | [外链](https://example.invalid/snap-std) |\n";
      const name = "bracket-snapshot.md";
      await stubTauri(p, {
        entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }],
        files: { [name]: doc },
        config: { keys: { "Cmd-j": "table.toggle-fullscreen" } },
      });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      await expect(p.locator(".cm-lp-table")).toHaveCount(1);
      await configApplied(p);
      await setCursor(p, doc.indexOf("| 种类"));
      await p.keyboard.press("Meta+j");
      const snap = p.locator(".lumir-table-fs-snapshot");
      await expect(p.locator(".lumir-table-fs-overlay")).toBeVisible();
      await expect(snap).toContainText("[甲 https://example.invalid/snap↗︎ 乙]");
      const link = snap.locator(".cm-lp-link", { hasText: "https://example.invalid/snap" }).first();
      await expect(link).toHaveText("https://example.invalid/snap");
      await link.click();
      await expect(p.locator(".lumir-link-menu .lumir-link-menu-target")).toHaveText("https://example.invalid/snap");
      await p.keyboard.press("Escape");
      await link.click({ modifiers: ["Meta"] });
      await expect.poll(() => openedUrls(p)).toEqual(["https://example.invalid/snap"]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});

test("图片对照组：标准图片照常渲染为 widget，标签是 URL 时读的是 `(` 之后的附件；无 `(target)` 的 `![…]` 是正文、不读附件", async ({ page }, testInfo) => {
  await guardPageChannel(
    page,
    async (p) => {
      const doc =
        "图片对照起点。\n\n甲 ![图](assets/std.png) 乙\n\n丙 ![https://example.invalid/label](assets/target.png) 丁\n\n戊 ![www.example.invalid/bracket.png] 己\n";
      const name = "bracket-image.md";
      await stubTauri(p, {
        entries: [
          { path: name, kind: "file", size: doc.length, mtime_ms: 0 },
          { path: "assets/std.png", kind: "file", size: 10, mtime_ms: 0 },
          { path: "assets/target.png", kind: "file", size: 10, mtime_ms: 0 },
        ],
        files: { [name]: doc },
      });
      await p.goto("/");
      await p.locator(`.ft-row[title="${name}"]`).click();
      await expect(p.locator(".cm-content")).toContainText("图片对照起点");
      await expect(p.locator(".cm-line", { hasText: "甲" }).locator(".cm-lp-image")).toHaveCount(1);
      await expect(p.locator(".cm-line", { hasText: "丙" }).locator(".cm-lp-image")).toHaveCount(1);
      const bracket = p.locator(".cm-line", { hasText: "戊" });
      // 字面域名被 GFM 挂成该 Image 的 URL 子节点（缺陷输入域）：旧判据把它当图片、按 vault 内路径读附件
      await expect(bracket).toHaveText("戊 ![www.example.invalid/bracket.png] 己");
      await expect(bracket.locator(".cm-lp-image")).toHaveCount(0);
      await expect.poll(async () => (await attachmentReads(p)).filter((x) => x.endsWith(".png")).sort()).toEqual(["assets/std.png", "assets/target.png"]);
      expect(await readDocument(p)).toBe(doc);
    },
    { testInfo },
  );
});
