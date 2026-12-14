import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { configApplied, stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { decodePng } from "./selection-pixel";
// Guards: openspec:editor-live-preview/Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）
// Guards: openspec:editor-live-preview/引用与 callout 容器链里的行首空白可见与列带几何
// Guards: openspec:editor-live-preview/嵌套列表悬挂缩进的内容列递推
// Guards: openspec:editor-live-preview/列表项段落行的行首空白可见与列映射几何
// Guards: docs/specs/lists.md#S2 — 非结构行按字面显示，与光标无关

// 合同（change fix-quote-list-indent-dec08，`editor-live-preview`「Markdown 渲染保真」第 3 项的
// 引用内列表几何条款）：引用 / callout / 嵌套引用是**容器**——容器内的列表几何 = 顶层列表几何
// 平移容器的内容内距。逐项判据（顶层同形列表作对照，同一帧读数）：
//   G1 容器内容左缘 = 容器内段落首字符 x = 行盒左缘 + 竖线宽 + 行内距（三者互证，防两边一起错）；
//   G2 (marker 盒左缘 − 容器内容左缘) == (顶层 marker 盒左缘 − 顶层内容左缘)；
//   G3 (正文首字符 x − marker 盒左缘) == 顶层同项的同一差值（悬挂宽度不随容器变）；
//   G4 折行续行（软折行第二视觉行）左缘 == 本项正文首字符 x。
// 输入分布由生成器扫两维：容器（顶层对照 / 引用 / 嵌套引用 `> >` / callout / 引用内 callout）
// × 列表形态（无序 / 有序 / 两位编号有序 / 嵌套 ul→ol / 任务项），每组首项都是会折行的长项。
// 判据只读几何，不读具体像素常量：容器内距是固定像素 token（`--sp-7` / `--sp-6`），⌘= 只缩放
// marker 单位与正文字号，平移关系在每个字号档都成立。
// 输入面含从文档第 1 列起头的容器与嵌在列表项内的容器（change fix-quote-nesting-layout-dec08 起；
// 此前后者是登记的已知边界）；任意深度的容器链与容器内 lazy 行见文件下半的 N1–N4 用例。
// 已知缺陷形态（修复前）：列表行的 `padding-inline-start` 整条覆盖引用行的内距，容器内
// marker 贴着竖线、与顶层 marker 同 x ⇒ G2 判红（差值 = 容器内距）。

interface Container {
  /** 单字符标签：让各容器的同形列表项文字等长（组宽只看 marker，但折行位置看文字长度）。 */
  readonly tag: string;
  readonly name: string;
  /** 内容行前缀（引用前缀）。 */
  readonly prefix: string;
  /** 容器首行（callout 的 `[!type]` 标题行）；没有则 null。 */
  readonly head: string | null;
}

const CONTAINERS: readonly Container[] = [
  { tag: "T", name: "顶层（对照）", prefix: "", head: null },
  { tag: "Q", name: "引用", prefix: "> ", head: null },
  { tag: "N", name: "嵌套引用", prefix: "> > ", head: null },
  { tag: "C", name: "callout", prefix: "> ", head: "> [!note] Callout head" },
  { tag: "K", name: "引用内 callout", prefix: "> > ", head: "> > [!tip] Nested callout head" },
  // 嵌在列表项内的容器（change fix-quote-nesting-layout-dec08）：容器内容左缘落在项正文列上，
  // 容器内的列表照样是顶层几何的平移（本场景只判相对容器内容左缘的偏移；内容左缘本身
  // 落在哪由下方容器链用例的 N1 / N2 判）。
  { tag: "L", name: "列表项内的引用", prefix: "  > ", head: "- L-head outer list item" },
  { tag: "M", name: "列表项内的 callout", prefix: "  > ", head: "- M-head outer list item\n  > [!tip] Callout in a list item" },
];
/** 容器首行里本身是列表项的行数（等待「全部列表行就绪」时计入）。 */
const HEAD_LIST_LINES = CONTAINERS.filter((c) => c.head?.startsWith("- ")).length;

/** 长项：任何容器宽度下都必须折到第二视觉行（G4 的输入；量不到第二行判 FAIL）。 */
const LONG = "wraps across the reading column so the continuation line must align with the list body text, " +
  "and it keeps going with more synthetic words until a second visual line is guaranteed";

interface Shape {
  readonly key: string;
  /** 行：[源码缩进 + marker, 项标识后缀, 是否长项]。 */
  readonly items: ReadonlyArray<readonly [string, string, boolean]>;
}

// 相邻形态换 marker 字符 / 分隔符（`-` `+` `*`、`.` `)`），CommonMark 因此各起一组：每种形态
// 是独立的列表组（组宽按本组最大显示 marker 预分配），而不是并进上一组。
const SHAPES: readonly Shape[] = [
  { key: "ul", items: [["- ", "ul1", true], ["- ", "ul2", false]] },
  { key: "ol", items: [["1. ", "ol1", true], ["2. ", "ol2", false]] },
  { key: "ow", items: [["9) ", "ow1", true], ["10) ", "ow2", false]] },
  { key: "ne", items: [["+ ", "ne1", false], ["  1. ", "ne2", true], ["  2. ", "ne3", false]] },
  { key: "tk", items: [["* [ ] ", "tk1", true], ["* [x] ", "tk2", false]] },
];

const itemId = (c: Container, item: string) => `${c.tag}-${item}`;
const paraId = (c: Container) => `${c.tag}-para`;
const bareId = (c: Container) => `${c.tag}-bare`;

function buildFixture(): string {
  const out: string[] = ["# Quote list geometry", ""];
  for (const c of CONTAINERS) {
    const blank = c.prefix.trimEnd();
    if (c.head) out.push(c.head);
    out.push(`${c.prefix}${paraId(c)} paragraph inside the container.`);
    // 段落后的非 1 起号有序行（不能打断段落 ⇒ 语法树判为段落，非结构行，lists.md S2）：第二个用例的
    // 输入——它按段落文字显示，光标驻留时也不变（change retire-bare-marker-editing-state）。fixture 文本
    // 保留旧措辞，避免牵动整页基线。
    out.push(blank);
    out.push(`${c.prefix}${c.tag}-lead paragraph before a bare marker line.`);
    out.push(`${c.prefix}2. ${bareId(c)} bare candidate`);
    for (const shape of SHAPES) {
      out.push(blank);
      for (const [marker, item, long] of shape.items) {
        out.push(`${c.prefix}${marker}${itemId(c, item)} ${long ? LONG : "short item"}`);
      }
    }
    out.push("");
  }
  return out.join("\n");
}

const FIXTURE = buildFixture();
const ITEMS = SHAPES.flatMap((shape) => shape.items.map(([, item, long]) => ({ item, long })));

interface ItemRead {
  readonly markerLeft: number;
  readonly markerRight: number;
  readonly bodyX: number;
  /** 第二视觉行的左缘；没折行时 null。 */
  readonly wrapX: number | null;
}

interface ContainerRead {
  readonly edge: number;
  readonly boxEdge: number;
  readonly items: Record<string, ItemRead>;
}

async function open(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "quote-geometry.md", kind: "file", size: FIXTURE.length, mtime_ms: 0 }],
    files: { "quote-geometry.md": FIXTURE },
    config: { theme: "light" },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="quote-geometry.md"]').click();
  await configApplied(page);
  await page.evaluate(() => document.fonts.ready);
  // 组元数据就绪前列表行不装饰：等全部项都成为列表行（容器数 × 项数）。
  await expect(page.locator(".cm-lp-list-line")).toHaveCount(CONTAINERS.length * ITEMS.length + HEAD_LIST_LINES, { timeout: 10_000 });
}

/** 一次 evaluate 读完整个矩阵（同一帧读数）。读不到的量一律 throw（判 FAIL，不当成零）。 */
async function readAll(page: Page): Promise<Record<string, ContainerRead>> {
  const ids = CONTAINERS.map((c) => ({ tag: c.tag, para: paraId(c), items: ITEMS.map(({ item }) => [item, itemId(c, item)]) }));
  return page.evaluate((ids) => {
    const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const lineOf = (needle: string) => {
      const found = all.filter((el) => (el.textContent ?? "").includes(`${needle} `));
      if (found.length !== 1) throw new Error(`行 ${needle} 命中 ${found.length} 处`);
      return found[0];
    };
    /** 行内正文（跳过 marker widget）的逐字符矩形。 */
    const glyphRects = (el: HTMLElement) => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement?.closest(".cm-lp-list-marker, .cm-lp-callout-type")) continue;
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          if (/\s/.test(text[i])) continue;
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) rects.push(rect);
        }
      }
      if (rects.length === 0) throw new Error(`行内量不到正文字符：${el.textContent}`);
      return rects;
    };
    const out: Record<string, { edge: number; boxEdge: number; items: Record<string, unknown> }> = {};
    for (const c of ids) {
      const para = lineOf(c.para);
      const style = getComputedStyle(para);
      const box = para.getBoundingClientRect();
      const items: Record<string, unknown> = {};
      for (const [item, id] of c.items) {
        const el = lineOf(id);
        if (!el.classList.contains("cm-lp-list-line")) throw new Error(`${id} 不是列表行`);
        const marker = el.querySelector<HTMLElement>(".cm-lp-list-marker");
        if (!marker) throw new Error(`${id} 没有 marker widget`);
        const m = marker.getBoundingClientRect();
        const rects = glyphRects(el);
        const firstTop = rects[0].top;
        const second = rects.filter((r) => r.top > firstTop + rects[0].height / 2);
        items[item] = {
          markerLeft: m.left,
          markerRight: m.right,
          bodyX: rects[0].left,
          wrapX: second.length ? Math.min(...second.map((r) => r.left)) : null,
        };
      }
      out[c.tag] = {
        edge: glyphRects(para)[0].left,
        boxEdge: box.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft),
        items,
      };
    }
    return out;
  }, ids) as Promise<Record<string, ContainerRead>>;
}

const TOL = 0.5;

// 整份矩阵一屏读完：CM 只为视口内的行建装饰，默认 800 高放不下 7 个容器；宽度保持 1200
// （与全局口径一致，折行位置不变）。
test.use({ viewport: { width: 1200, height: 4800 } });

function assertInvariant(read: Record<string, ContainerRead>, phase: string): void {
  const ref = read.T;
  for (const c of CONTAINERS) {
    const r = read[c.tag];
    const where = `${phase} · ${c.name}`;
    // G1：段落首字符 = 行盒内容左缘（竖线 + 内距）。
    expect.soft(Math.abs(r.edge - r.boxEdge), `${where}：G1 段落首字符 x == 行盒左缘 + 竖线 + 内距`).toBeLessThanOrEqual(TOL);
    for (const { item, long } of ITEMS) {
      const got = r.items[item] as ItemRead;
      const base = ref.items[item] as ItemRead;
      const label = `${where} · ${item}`;
      // G2：marker 相对容器内容左缘的偏移 == 顶层 marker 相对顶层内容左缘的偏移。
      expect.soft(Math.abs((got.markerLeft - r.edge) - (base.markerLeft - ref.edge)), `${label}：G2 (marker − 容器内容左缘) == 顶层同项（实测 ${(got.markerLeft - r.edge).toFixed(2)}，顶层 ${(base.markerLeft - ref.edge).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
      // G3：悬挂宽度（正文 − marker 左缘）不随容器变。
      expect.soft(Math.abs((got.bodyX - got.markerLeft) - (base.bodyX - base.markerLeft)), `${label}：G3 (正文 − marker) == 顶层同项`).toBeLessThanOrEqual(TOL);
      // marker 盒右缘贴正文起点（悬挂对齐在容器内同样成立）。
      expect.soft(Math.abs(got.markerRight - got.bodyX), `${label}：marker 盒右缘 == 正文起点`).toBeLessThanOrEqual(1);
      if (long) {
        // G4：长项必须真的折行（否则本判据没有输入），续行左缘落在正文起点。
        expect.soft(got.wrapX, `${label}：G4 长项应折到第二视觉行（fixture 失效即 FAIL）`).not.toBeNull();
        expect.soft(Math.abs((got.wrapX as number) - got.bodyX), `${label}：G4 续行左缘 == 正文起点`).toBeLessThanOrEqual(1);
      }
    }
  }
}

/** 候选截图（仅当 env 置位）：给 Alex 的前后对照材料，不进视觉基线。 */
async function capture(page: Page, name: string): Promise<void> {
  const dir = process.env.LUMIR_QUOTE_LIST_CAPTURE;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.addStyleTag({ content: ".cm-cursor, .cm-dropCursor { visibility: hidden !important; }" });
  await page.waitForTimeout(150);
  await page.locator(".editor-pane").first().screenshot({ path: path.join(dir, `${name}.png`) });
}

test("引用 / callout / 嵌套引用内的列表几何 = 顶层列表几何平移容器内距（G1–G4）", async ({ page }) => {
  await open(page);
  await capture(page, "quote-list-geometry");
  assertInvariant(await readAll(page), "默认字号");
  expect(await readDocument(page), "渲染不改写文档字节").toBe(FIXTURE);

  // 字号 +1 档：marker 单位随档缩放、容器内距仍是固定像素，平移不变量照旧成立。
  const before = (await readAll(page)).Q.items.ul1 as ItemRead;
  await page.locator(".cm-content").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Meta+=");
  await expect.poll(async () => ((await readAll(page)).Q.items.ul1 as ItemRead).bodyX, { timeout: 5000 }).not.toBe(before.bodyX);
  assertInvariant(await readAll(page), "字号 +1 档");
  expect(await readDocument(page), "字号变化不改写文档字节").toBe(FIXTURE);
});
test("容器内段落后的非 1 起号有序行按段落文字显示：首字符 x 等于容器段落首字符 x，光标驻留时不变（S2）", async ({ page }) => {
  await open(page);
  for (const c of CONTAINERS) {
    const line = page.locator(".cm-content .cm-line", { hasText: `${bareId(c)} ` });
    for (const dwell of [false, true]) {
      if (dwell) {
        await line.click();
        await page.keyboard.press("End");
        await page.waitForTimeout(80);
      }
      const r = await page.evaluate(([para, bare]) => {
        const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
        const firstGlyph = (el: HTMLElement) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node.parentElement?.closest(".cm-lp-list-marker, .cm-lp-callout-type")) continue;
            const text = node.textContent ?? "";
            for (let i = 0; i < text.length; i++) {
              if (/\s/.test(text[i]) || text[i] === ">") continue;
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const rect = range.getBoundingClientRect();
              if (rect.width > 0) return { left: rect.left, char: text[i] };
            }
          }
          throw new Error(`量不到正文字符：${el.textContent}`);
        };
        const paraEl = all.find((el) => (el.textContent ?? "").includes(`${para} `));
        const bareEl = all.find((el) => (el.textContent ?? "").includes(`${bare} `));
        if (!paraEl || !bareEl) throw new Error(`读不到 ${bare}`);
        return {
          edge: firstGlyph(paraEl).left,
          first: firstGlyph(bareEl),
          markers: bareEl.querySelectorAll(".cm-lp-list-marker").length,
          listLine: bareEl.classList.contains("cm-lp-list-line"),
        };
      }, [paraId(c), bareId(c)] as const);
      const label = `${c.name}${dwell ? "（光标驻留）" : ""}`;
      expect(r.markers, `${label}：没有 marker widget`).toBe(0);
      expect(r.listLine, `${label}：不是列表行`).toBe(false);
      expect(r.first.char, `${label}：首字符是源码里的 2`).toBe("2");
      expect.soft(Math.abs(r.first.left - r.edge), `${label}：首字符 x == 容器段落首字符 x（实测差 ${(r.first.left - r.edge).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
    }
  }
  expect(await readDocument(page), "渲染不改写文档字节").toBe(FIXTURE);
});
// ---------------------------------------------------------------------------
// 容器链（change fix-quote-nesting-layout-dec08）：容器 = 引用 Q / callout C / 列表项 L，任意嵌套。
// 平移不变量递归成立——每一层容器的内容区，按顶层文档的同一套几何排版，再整体平移到该层的
// 内容左缘。逐层判据（顶层单层容器作对照，同一帧读数）：
//   N1 链内段落首字符 x == 顶层段落 x + Σ 各层的单层内容偏移 d(k)（d(Q) / d(C) 取顶层单层
//      引用 / callout 的段落偏移，d(L) 取顶层列表项真续行的偏移 = 项正文列）；
//   N2 每个 Q / C 层画且只画一条竖线：段落行左侧的竖线条数 == 链里 Q / C 的层数，第 i 层竖线
//      左缘 == 顶层段落 x + Σ_{j<i} d(j)（像素采样：竖线是 2px 窄条，判「前后两侧颜色都不同」）；
//   N3 链最内层容器里的列表照 G2–G4（相对 N1 的段落首字符）；
//   N4 最内层容器里的 lazy continuation 行（`> - a` 下一行 `> b`，引用前缀之后无缩进）首字符 x
//      == 链内段落首字符 x（docs/specs/lists.md 的 L1 平移进容器；顶层同形行 == 顶层段落 x）；
//   N5 最内层段落的 lazy 续行（省掉最内层 `>`、保留外层前缀与项缩进，如 `- a` / `  > b` / `  c`；
//      或整行不带任何前缀）首字符 x == 链内段落首字符 x（行首空白不可见）；
//   N6 引用从列表项**首行**起（M = `- > …`，O = `1. > …`）：该项 marker 与兄弟项 marker 同 x，
//      首行正文按 N1 落在链内容左缘（与后续行对齐），竖线按 N2 落在项正文列（评审 r1 P2-1）。
// 输入分布：链长 1–3，层种 Q / C / L / M / O，最内层必须是 Q / C；列表层（L / M / O）不相邻
//（列表套列表是嵌套列表，走「嵌套列表悬挂缩进的内容列递推」requirement，不是平移），M / O 后面
// 必须紧跟 Q / C（引用起于项首行）。已知缺陷形态（修复前）：
//   - 嵌在列表项内的引用竖线贴在行盒左缘、行首空白可见（N1 / N2 判红）；
//   - `> >` 共用一条竖线一份内距（N2 条数 1 ≠ 2，N1 少一档）；
//   - 引用内 lazy 行落在列表正文列（N4 判红）。

type Kind = "Q" | "C" | "L" | "M" | "O";
const isListKind = (k: Kind | undefined) => k === "L" || k === "M" || k === "O";

/** 链（外 → 内）。最内层是 Q / C，列表层不相邻（M / O 因此必然紧跟 Q / C）。 */
function chains(maxDepth: number): Kind[][] {
  const out: Kind[][] = [];
  const grow = (prefix: Kind[]) => {
    if (prefix.length > 0 && !isListKind(prefix[prefix.length - 1])) out.push(prefix);
    if (prefix.length === maxDepth) return;
    for (const k of ["Q", "C", "L", "M", "O"] as const) {
      if (isListKind(k) && isListKind(prefix[prefix.length - 1])) continue;
      grow([...prefix, k]);
    }
  };
  grow([]);
  return out;
}

const CHAINS = chains(3);
/** callout 层轮换三种族（色条颜色互不相同，像素采样分得开相邻两条）。 */
const CALLOUT_TYPES = ["note", "tip", "warning"] as const;

/** 链内容器的最内层内容（每行一个可唯一定位的标识 `z<链>-<项>`）。 */
const NEST_SHAPES = SHAPES.filter((shape) => shape.key !== "ol");
const NEST_ITEMS = NEST_SHAPES.flatMap((shape) => shape.items.map(([, item, long]) => ({ item, long })));

/** 段落 lazy 续行的包装记号：LAZY_INNER = 省掉最内层引用的 `>`（外层前缀与项缩进照写），
 *  LAZY_ALL = 整行不带任何前缀。CommonMark 都把它归进最内层引用的段落（§5.1 Laziness）。 */
const LAZY_INNER = "\u0001";
const LAZY_ALL = "\u0002";

function innerContent(tag: string): string[] {
  const out = [
    `${tag}-para paragraph inside the container.`,
    `${LAZY_INNER}${tag}-plzi lazy paragraph line without the inner marker`,
    `${LAZY_ALL}${tag}-plza lazy paragraph line without any prefix`,
    "", `${tag}-par2 second paragraph inside the container.`,
    "", `- ${tag}-lzi lazy owner item`, `${tag}-lazy lazy continuation line`,
  ];
  for (const shape of NEST_SHAPES) {
    out.push("");
    for (const [marker, item, long] of shape.items) out.push(`${marker}${tag}-${item} ${long ? LONG : "short item"}`);
  }
  return out;
}

/** 按链从内向外包装：Q 加 `> `，C 加 `[!type]` 标题行再加 `> `，L 加 `- ` 项首行、内容缩 2 列；
 *  M / O 把内容的第一行写在项首行上（`- ` / `1. `），其余行缩进到项内容列，项后跟一个兄弟项。 */
function wrapChain(chain: readonly Kind[], tag: string, lines: string[]): string[] {
  const innermostQuote = chain.length - 1;
  const prefixed = (l: string, add: (l: string) => string, level: number) => {
    if (l === "") return l;
    if (l.startsWith(LAZY_ALL)) return l;
    if (l.startsWith(LAZY_INNER) && level === innermostQuote) return l;
    if (l.startsWith(LAZY_INNER)) return LAZY_INNER + add(l.slice(1));
    return add(l);
  };
  let out = lines;
  for (let i = chain.length - 1; i >= 0; i--) {
    const kind = chain[i];
    if (kind === "L") {
      out = [`- ${tag}-li${i} outer list item`, ...out.map((l) => prefixed(l, (x) => `  ${x}`, i))];
      continue;
    }
    if (kind === "M" || kind === "O") {
      const [marker, sibling, indent] = kind === "M" ? ["- ", "- ", "  "] : ["1. ", "2. ", "   "];
      const [first, ...rest] = out;
      out = [`${marker}${first}`, ...rest.map((l) => prefixed(l, (x) => `${indent}${x}`, i)), "", `${sibling}${tag}-sib${i} sibling item`];
      continue;
    }
    const body = kind === "C" ? [`[!${CALLOUT_TYPES[i % CALLOUT_TYPES.length]}] Head ${tag}-h${i} title`, ...out] : out;
    out = body.map((l) => (l === "" ? ">" : prefixed(l, (x) => `> ${x}`, i)));
  }
  return out.map((l) => (l.startsWith(LAZY_INNER) || l.startsWith(LAZY_ALL) ? l.slice(1) : l));
}

/** 链里第 i 层内容区的首行标识（M / O 层的项首行上写的就是它）。 */
function firstNeedle(chain: readonly Kind[], tag: string, i: number): string {
  const kind = chain[i];
  if (kind === "C") return `${tag}-h${i}`;
  if (kind === "L") return `${tag}-li${i}`;
  return i === chain.length - 1 ? `${tag}-para` : firstNeedle(chain, tag, i + 1);
}

const chainTag = (chain: readonly Kind[]) => `z${chain.join("")}`;

/** 一批链一份文档：顶层对照（rT 全套内容 + 单层 Q / C / L 的段落）在前，链在后。 */
function chainFixture(batch: readonly Kind[][]): string {
  const out: string[] = ["# Container chains", "", ...wrapChain([], "rT", innerContent("rT")), ""];
  out.push("> rQ-para paragraph inside a reference quote.", "");
  out.push("> [!note] Head rC-h", "> rC-para paragraph inside a reference callout.", "");
  out.push("- rL-li reference list item", "  rL-para continuation paragraph of the reference item.", "");
  out.push("1. rO-li reference ordered item", "   rO-para continuation paragraph of the reference ordered item.", "");
  for (const chain of batch) out.push(...wrapChain(chain, chainTag(chain), innerContent(chainTag(chain))), "");
  return out.join("\n");
}

const BATCH = 7;
const OUTER_PROBE = "rgb(230, 0, 0)";
const isProbe = (c: readonly number[]) => c[0] > 180 && c[1] < 90 && c[2] < 90;
const sameColor = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 12);
const BATCHES: Kind[][][] = [];
for (let i = 0; i < CHAINS.length; i += BATCH) BATCHES.push(CHAINS.slice(i, i + BATCH));

interface ChainRead {
  readonly paraX: number;
  /** 第二段的首字符 x：N3–N5 的「链内容左缘」对照。第一段可能就在 M / O 的项首行上，WebKit 把
   *  widget 之后的首字形按整像素绘制（0.78px），拿它当对照会把这份吸附差摊到所有相对判据上。 */
  readonly par2X: number;
  readonly par2MidY: number;
  readonly lazyX: number;
  /** 段落 lazy 续行（N5）：省掉最内层 `>` / 整行无前缀。 */
  readonly plziX: number;
  readonly plzaX: number;
  /** 段落行若是 M / O 的项首行，竖线采样从 marker 盒右缘前 3px 起（marker 字形不进采样窗）。 */
  readonly scanFrom: number | null;
  /** 同一项首行上 marker 盒左缘：N7 另采 marker 左侧那一段（自层 / 外层竖线在那里）。 */
  readonly markerBoxLeft: number | null;
  /** M / O 层：项首行 marker 左缘与兄弟项 marker 左缘（N6）。 */
  readonly markers: Record<string, { line: number; sibling: number; label: number | null }>;
  /** 段落行的垂直中线（页面坐标），像素采样用。 */
  readonly midY: number;
  readonly items: Record<string, ItemRead>;
}

async function openChains(page: Page, name: string, doc: string, tags: readonly string[]): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: name, kind: "file", size: doc.length, mtime_ms: 0 }],
    files: { [name]: doc },
    config: { theme: "light" },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await configApplied(page);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: ".cm-cursor, .cm-dropCursor { visibility: hidden !important; }" });
  // 组元数据就绪前列表行不装饰：等每条链的每一项都成为列表行（不按总数等——lazy 行在修复前
  // 也是列表行，总数在两种构建下不同）。
  const ids = tags.flatMap((tag) => NEST_ITEMS.map(({ item }) => `${tag}-${item} `));
  await expect.poll(() => page.evaluate((ids) => {
    const lines = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    return ids.filter((id) => !lines.some((el) => el.classList.contains("cm-lp-list-line") && (el.textContent ?? "").includes(id))).length;
  }, ids), { timeout: 10_000 }).toBe(0);
  await page.waitForTimeout(150);
}

async function readChains(page: Page, tags: readonly string[], markerLines: Record<string, Array<[string, string]>> = {}): Promise<Record<string, ChainRead>> {
  const items = NEST_ITEMS.map(({ item }) => item);
  return page.evaluate(([tags, items, markerLines]) => {
    const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const lineOf = (needle: string) => {
      const found = all.filter((el) => (el.textContent ?? "").includes(`${needle} `));
      if (found.length !== 1) throw new Error(`行 ${needle} 命中 ${found.length} 处`);
      return found[0];
    };
    const glyphRects = (el: HTMLElement) => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement?.closest(".cm-lp-list-marker, .cm-lp-callout-type")) continue;
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          if (/\s/.test(text[i])) continue;
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) rects.push(rect);
        }
      }
      if (rects.length === 0) throw new Error(`行内量不到正文字符：${el.textContent}`);
      return rects;
    };
    const out: Record<string, unknown> = {};
    for (const tag of tags) {
      const para = lineOf(`${tag}-para`);
      const paraRects = glyphRects(para);
      const box = para.getBoundingClientRect();
      const read: Record<string, unknown> = {};
      for (const item of items) {
        const el = lineOf(`${tag}-${item}`);
        if (!el.classList.contains("cm-lp-list-line")) throw new Error(`${tag}-${item} 不是列表行`);
        const marker = el.querySelector<HTMLElement>(".cm-lp-list-marker");
        if (!marker) throw new Error(`${tag}-${item} 没有 marker widget`);
        const m = marker.getBoundingClientRect();
        const rects = glyphRects(el);
        const second = rects.filter((r) => r.top > rects[0].top + rects[0].height / 2);
        read[item] = { markerLeft: m.left, markerRight: m.right, bodyX: rects[0].left, wrapX: second.length ? Math.min(...second.map((r) => r.left)) : null };
      }
      const paraMarker = para.querySelector<HTMLElement>(".cm-lp-list-marker");
      const markerLeft = (needle: string) => {
        const m = lineOf(needle).querySelector<HTMLElement>(".cm-lp-list-marker");
        if (!m) throw new Error(`${needle} 所在行没有 marker widget`);
        return m.getBoundingClientRect().left;
      };
      const markers: Record<string, { line: number; sibling: number; label: number | null }> = {};
      for (const [needle, sibling] of markerLines[tag] ?? []) {
        // 量标签的**首字形**而不是标签盒：继承来的负 text-indent 只挪盒内的字，盒本身不动。
        const labelText = lineOf(needle).querySelector<HTMLElement>(".cm-lp-callout-type-zh")?.firstChild ?? null;
        let label: number | null = null;
        if (labelText) {
          const range = document.createRange();
          range.setStart(labelText, 0);
          range.setEnd(labelText, 1);
          label = range.getBoundingClientRect().left;
        }
        markers[sibling] = { line: markerLeft(needle), sibling: markerLeft(sibling), label };
      }
      out[tag] = {
        paraX: paraRects[0].left,
        par2X: glyphRects(lineOf(`${tag}-par2`))[0].left,
        par2MidY: (() => { const b = lineOf(`${tag}-par2`).getBoundingClientRect(); return b.top + b.height / 2; })(),
        lazyX: glyphRects(lineOf(`${tag}-lazy`))[0].left,
        plziX: glyphRects(lineOf(`${tag}-plzi`))[0].left,
        plzaX: glyphRects(lineOf(`${tag}-plza`))[0].left,
        scanFrom: paraMarker ? paraMarker.getBoundingClientRect().right - 3 : null,
        markerBoxLeft: paraMarker ? paraMarker.getBoundingClientRect().left : null,
        markers,
        midY: box.top + box.height / 2,
        items: read,
      };
    }
    return out;
  }, [tags, items, markerLines] as const) as Promise<Record<string, ChainRead>>;
}

/** 顶层单层容器的段落首字符 x（对照：d(Q) / d(C) / d(L) 的来源）。 */
async function readRefs(page: Page): Promise<{ T: number; Q: number; C: number; L: number; O: number }> {
  return page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const first = (needle: string) => {
      const el = all.find((line) => (line.textContent ?? "").includes(`${needle} `));
      if (!el) throw new Error(`读不到 ${needle}`);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          if (/\s/.test(text[i])) continue;
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) return rect.left;
        }
      }
      throw new Error(`量不到 ${needle}`);
    };
    return { T: first("rT-para"), Q: first("rQ-para"), C: first("rC-para"), L: first("rL-para"), O: first("rO-para") };
  });
}

interface Bar {
  readonly x: number;
  /** 竖线实心列的颜色（亚像素位置时取窄条的第二列：两列宽时是实心列，三列宽时是中间那列）。 */
  readonly color: readonly number[];
}

/** 段落行垂直中线上、正文左侧的竖线（像素采样；窄条 = 宽 ≤ 4px 且两侧颜色都与它不同）。 */
async function barsAt(page: Page, fromX: number, toX: number, midY: number): Promise<Bar[]> {
  const x0 = Math.max(0, Math.floor(fromX));
  const width = Math.max(1, Math.floor(toX) - x0);
  const image = decodePng(await page.screenshot({ clip: { x: x0, y: Math.floor(midY), width, height: 1 } }));
  const px = (x: number) => [image.data[x * 4], image.data[x * 4 + 1], image.data[x * 4 + 2]];
  const differs = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) > 3;
  // 按颜色分段：相邻列颜色相同（差 ≤ 3）即同段。
  const runs: { from: number; to: number; color: number[] }[] = [];
  for (let x = 0; x < image.width; x++) {
    const color = px(x);
    const last = runs[runs.length - 1];
    if (last && !differs(last.color, color)) last.to = x;
    else runs.push({ from: x, to: x, color });
  }
  // 抗锯齿：亚像素位置的竖线两侧各有一列过渡色，并进窄条。
  const bars: Bar[] = [];
  for (let i = 1; i < runs.length - 1; i++) {
    let j = i;
    while (j + 1 < runs.length - 1 && runs[j + 1].to - runs[i].from < 4 && runs[j + 1].to - runs[j + 1].from < 2) j++;
    const w = runs[j].to - runs[i].from + 1;
    if (w <= 4 && runs[i - 1].to - runs[i - 1].from >= 2 && runs[j + 1].to - runs[j + 1].from >= 2) {
      bars.push({ x: x0 + runs[i].from, color: px(Math.min(runs[i].from + 1, runs[j].to)) });
      i = j;
    }
  }
  return bars;
}

for (const [index, batch] of BATCHES.entries()) {
  const tags = batch.map(chainTag);
  test(`容器链（Q / C / L 任意嵌套 ≤3 层）逐层平移：N1–N4 · 第 ${index + 1} 批（${batch.map((c) => c.join("")).join(" ")}）`, async ({ page }) => {
    test.slow();
    const doc = chainFixture(batch);
    await page.setViewportSize({ width: 1200, height: 7200 });
    await openChains(page, `chains-${index + 1}.md`, doc, ["rT", ...tags]);
    // N7 的区分度：把「外层普通引用竖线色」覆盖成与 --border / 各族色都不同的红色——候选 A 下
    // 外层与最内层同为 --border，颜色判据在那里没有输入（评审 r2 P3-1）。
    await page.addStyleTag({ content: `.cm-editor .cm-content { --lp-outer-bar-quote: ${OUTER_PROBE} !important; }` });
    await page.waitForTimeout(100);
    if (process.env.LUMIR_QUOTE_LIST_CAPTURE) {
      mkdirSync(process.env.LUMIR_QUOTE_LIST_CAPTURE, { recursive: true });
      await page.locator(".editor-pane").first().screenshot({ path: path.join(process.env.LUMIR_QUOTE_LIST_CAPTURE, `container-chains-${index + 1}.png`) });
    }
    const ref = await readRefs(page);
    // M 与 L 同为 `- ` 项（项正文列相同）；O 取顶层 `1. ` 项真续行的偏移。
    const d: Record<Kind, number> = { Q: ref.Q - ref.T, C: ref.C - ref.T, L: ref.L - ref.T, M: ref.L - ref.T, O: ref.O - ref.T };
    // 对照自检：单层偏移都是正数（量错位置时 0 / 负数会让 N1 空转）。
    for (const k of ["Q", "C", "L", "O"] as const) expect(d[k], `单层偏移 d(${k}) 应 > 0`).toBeGreaterThan(4);
    const markerLines: Record<string, Array<[string, string]>> = {};
    for (const chain of batch) {
      const tag = chainTag(chain);
      markerLines[tag] = chain.flatMap((k, i) => (k === "M" || k === "O" ? [[firstNeedle(chain, tag, i + 1), `${tag}-sib${i}`] as [string, string]] : []));
    }
    const reads = await readChains(page, ["rT", ...tags], markerLines);
    const top = reads.rT;
    expect(Math.abs(top.lazyX - top.par2X), "顶层 lazy 行首字符 == 顶层段落 x（L1 对照，修复前后逐值不变）").toBeLessThanOrEqual(TOL);
    for (const chain of batch) {
      const tag = chainTag(chain);
      const r = reads[tag];
      const where = `链 ${chain.join(" > ")}`;
      const expectedX = ref.T + chain.reduce((sum, k) => sum + d[k], 0);
      // N1 容差 1px（不是 G2 的 0.5px）：d(L) 取自顶层真续行（缩进 = k，行首空白可见、按列映射，
      // change show-list-leading-whitespace-dec12）的首字符 x，WebKit 把该首字形按整像素绘制（实测项正文列 16.78px 读成 16.00），链内的段落不吸附——两种读数口径差
      // 不到 1px；缺陷形态的偏差 ≥ 7px（变异体 M3）/ 16px（竖线不随项缩进），1px 仍有区分度。
      expect.soft(Math.abs(r.paraX - expectedX), `${where}：N1 段落首字符 x == 顶层 + Σd（实测 ${(r.paraX - ref.T).toFixed(2)}，期望 ${(expectedX - ref.T).toFixed(2)}）`).toBeLessThanOrEqual(1);
      const expectedBars: number[] = [];
      let acc = ref.T;
      for (const k of chain) {
        if (!isListKind(k)) expectedBars.push(acc);
        acc += d[k];
      }
      const barsFull = await barsAt(page, r.scanFrom ?? ref.T - 6, r.paraX - 2, r.midY);
      const bars = barsFull.map((b) => b.x);
      // 采样窗从 marker 盒右缘起时，窗口左侧的竖线不在窗里：只比窗内应有的那几条。
      const inWindow = expectedBars.filter((x) => x >= (r.scanFrom ?? -Infinity) + 1);
      expectedBars.splice(0, expectedBars.length, ...inWindow);
      expect.soft(bars.length, `${where}：N2 竖线条数 == Q/C 层数（实测左缘 ${bars.map((b) => (b - ref.T).toFixed(1)).join(", ")}，期望 ${expectedBars.map((b) => (b - ref.T).toFixed(1)).join(", ")}）`).toBe(expectedBars.length);
      for (const [i, want] of expectedBars.entries()) {
        const got = bars[i];
        expect.soft(got !== undefined && Math.abs(got - want) <= 1.5, `${where}：N2 第 ${i + 1} 条竖线左缘 == 顶层 + 外层 Σd（实测 ${got === undefined ? "无" : (got - ref.T).toFixed(1)}，期望 ${(want - ref.T).toFixed(1)}）`).toBe(true);
      }
      // N7 竖线颜色按「是否最内层」取（评审 r2 P3-1）：段落行（可能是项首行）上的每条竖线，在
      // 第二段那一行的同一 x 上颜色相同；且第二段行上「外层普通引用」竖线（探针红）的条数 ==
      // 链里非最内层的普通引用层数。
      const par2Bars = await barsAt(page, ref.T - 6, r.par2X - 2, r.par2MidY);
      // 项首行：marker 左侧那一段也要比（自层 / 外层竖线在 marker 之前）；marker 字形不进任何采样窗。
      const leftBars = r.markerBoxLeft !== null && r.markerBoxLeft - (ref.T - 6) > 6 ? await barsAt(page, ref.T - 6, r.markerBoxLeft - 1, r.midY) : [];
      for (const b of [...leftBars, ...barsFull]) {
        const twin = par2Bars.find((c) => Math.abs(c.x - b.x) <= 1.5);
        expect.soft(twin !== undefined && sameColor(twin.color, b.color), `${where}：N7 x=${(b.x - ref.T).toFixed(1)} 的竖线在段落行与第二段行同色（段落行 rgb(${b.color.join(",")})，第二段行 ${twin ? `rgb(${twin.color.join(",")})` : "无"}）`).toBe(true);
      }
      const outerQuotes = chain.filter((k, i) => k === "Q" && i < chain.length - 1).length;
      expect.soft(par2Bars.filter((b) => isProbe(b.color)).length, `${where}：N7 外层普通引用竖线取 --lp-outer-bar-quote（探针色条数 == 非最内层普通引用层数）`).toBe(outerQuotes);
      expect.soft(Math.abs(r.par2X - expectedX), `${where}：N1 第二段首字符 x == 顶层 + Σd（实测 ${(r.par2X - ref.T).toFixed(2)}，期望 ${(expectedX - ref.T).toFixed(2)}）`).toBeLessThanOrEqual(1);
      expect.soft(Math.abs(r.lazyX - r.par2X), `${where}：N4 lazy 行首字符 == 链内容左缘（实测差 ${(r.lazyX - r.par2X).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
      expect.soft(Math.abs(r.plziX - r.par2X), `${where}：N5 段落 lazy 续行（省最内层 >）首字符 == 链内容左缘（实测差 ${(r.plziX - r.par2X).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
      expect.soft(Math.abs(r.plzaX - r.par2X), `${where}：N5 段落 lazy 续行（无前缀）首字符 == 链内容左缘（实测差 ${(r.plzaX - r.par2X).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
      for (const [i, k] of chain.entries()) {
        if (k !== "M" && k !== "O") continue;
        const m = r.markers[`${tag}-sib${i}`];
        expect.soft(Math.abs(m.line - m.sibling), `${where}：N6 引用起于项首行时该项 marker == 兄弟项 marker x（实测差 ${(m.line - m.sibling).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
        // callout 起于项首行：类型标签落在该 callout 的内容左缘（不回到 marker 上）。
        if (chain[i + 1] === "C") {
          const want = ref.T + chain.slice(0, i + 2).reduce((sum, kk) => sum + d[kk], 0);
          expect.soft(m.label !== null && Math.abs(m.label - want) <= 1, `${where}：N6 项首行上的 callout 标签左缘 == callout 内容左缘（实测 ${m.label === null ? "无" : (m.label - ref.T).toFixed(2)}，期望 ${(want - ref.T).toFixed(2)}）`).toBe(true);
        }
      }
      for (const { item, long } of NEST_ITEMS) {
        const got = r.items[item];
        const base = top.items[item];
        const label = `${where} · ${item}`;
        expect.soft(Math.abs((got.markerLeft - r.par2X) - (base.markerLeft - top.par2X)), `${label}：N3/G2 (marker − 链内容左缘) == 顶层同项（实测 ${(got.markerLeft - r.par2X).toFixed(2)}，顶层 ${(base.markerLeft - top.par2X).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
        expect.soft(Math.abs((got.bodyX - got.markerLeft) - (base.bodyX - base.markerLeft)), `${label}：N3/G3 (正文 − marker) == 顶层同项`).toBeLessThanOrEqual(TOL);
        if (long) {
          expect.soft(got.wrapX, `${label}：N3/G4 长项应折到第二视觉行`).not.toBeNull();
          expect.soft(Math.abs((got.wrapX as number) - got.bodyX), `${label}：N3/G4 续行左缘 == 正文起点`).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(await readDocument(page), "渲染不改写文档字节").toBe(doc);
  });
}
// ---------------------------------------------------------------------------
// quote-indent 的显露（评审 r1 P3-3；replace 站点登记 `quote-indent` 的判据）：列表项内引用行的
// `>` 前缩进在渲染态隐藏，光标 / 选区驻留该行时与 `>` 一起显露（QuoteMark 同一条 touchesSelection
// 判据）；在显露的缩进里键入，文档字节与没有这层隐藏时（master）逐字节相同。
const REVEAL_DOC = [
  "- outer list item",
  "  > rq quote paragraph inside the item.",
  "  > > nq nested quote inside the item.",
  "  > - rqi inner list item",
  "",
  "Tail paragraph far from the quote.",
  "",
].join("\n");

type ViewHandle = { state: { doc: { toString(): string; line(n: number): { from: number; to: number } } }; dispatch(spec: unknown): void; focus(): void };

async function select(page: Page, anchor: number, head = anchor): Promise<void> {
  await page.locator(".cm-content").evaluate((el, [a, h]) => {
    const view = (el as unknown as { cmTile: { root: { view: ViewHandle } } }).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h } });
  }, [anchor, head] as const);
  await page.waitForTimeout(120);
}

const lineText = (page: Page, needle: string) =>
  page.evaluate((needle) => {
    const el = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")].find((line) => (line.textContent ?? "").includes(needle));
    if (!el) throw new Error(`读不到 ${needle}`);
    return el.textContent ?? "";
  }, needle);

/** 本行行首两个项缩进空白之后那个间隙（= 列表项带右缘）与本行正文首字符的 x：缩进常驻可见后，光标进出只允许
 *  `>` 与分隔符显露，这两个 x 中前者 MUST NOT 变（change show-quote-leading-whitespace-dec13）。 */
const bandEdge = (page: Page, needle: string) =>
  page.evaluate((needle) => {
    const el = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")].find((line) => (line.textContent ?? "").includes(needle));
    if (!el) throw new Error(`读不到 ${needle}`);
    const gaps = [...el.querySelectorAll<HTMLElement>(".cm-lp-ws-gap")].filter((g) => g.dataset.col === "2" && g.classList.contains("cm-lp-ws-gap-trail"));
    if (gaps.length === 0) throw new Error(`${needle}：缺列表项带的间隙（项缩进不可见）`);
    return gaps[0].getBoundingClientRect().right;
  }, needle);

test("列表项内引用的 > 前缩进：始终可见，`>` 在任何光标 / 选区下都不显露（容器前缀恒渲染），缩进里键入的字节与源码位置一致", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "reveal.md", kind: "file", size: REVEAL_DOC.length, mtime_ms: 0 }],
    files: { "reveal.md": REVEAL_DOC },
    config: { theme: "light" },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="reveal.md"]').click();
  await configApplied(page);
  await expect(page.locator(".cm-lp-list-line")).toHaveCount(2, { timeout: 10_000 });
  const lineFrom = (n: number) => REVEAL_DOC.split("\n").slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  const tail = REVEAL_DOC.indexOf("Tail paragraph");

  // 光标在别处：缩进可见（行内文本以两个空格开头），`>` 与分隔空格隐藏。
  await select(page, tail);
  expect(await lineText(page, "rq quote"), "离开时缩进可见、> 隐藏").toMatch(/^ {2}rq quote/);
  expect(await lineText(page, "nq nested"), "嵌套引用行离开时同样只藏 >").toMatch(/^ {2}nq nested/);
  const away = await bandEdge(page, "rq quote");

  // 光标落在行中部：`>` 仍不显露（change unify-quote-prefix-reveal-dec14，裁决 B）；缩进的列边界不动。
  await select(page, lineFrom(2) + 10);
  expect(await lineText(page, "rq quote"), "驻留时 > 仍隐藏").toMatch(/^ {2}rq quote/);
  expect(Math.abs((await bandEdge(page, "rq quote")) - away), "驻留时缩进的列边界与离开时相同").toBeLessThanOrEqual(0.5);
  await select(page, lineFrom(3) + 12);
  expect(await lineText(page, "nq nested"), "嵌套引用行驻留时同样隐藏").toMatch(/^ {2}nq nested/);

  // 选区跨过该行（不只是空光标）：同样不显露。
  await select(page, lineFrom(2) + 3, lineFrom(3) + 3);
  expect(await lineText(page, "rq quote")).toMatch(/^ {2}rq quote/);
  await select(page, tail);
  expect(await lineText(page, "rq quote")).toMatch(/^ {2}rq quote/);

  // 在缩进内部键入：字节落在源码第 1 列。
  await select(page, lineFrom(2) + 1);
  await page.keyboard.type("Z");
  const at = lineFrom(2) + 1;
  expect(await readDocument(page), "缩进里键入只插入这一个字符").toBe(REVEAL_DOC.slice(0, at) + "Z" + REVEAL_DOC.slice(at));
});

// ---------------------------------------------------------------------------
// 容器内的块级结构几何（change fix-container-block-geometry-dec09）：围栏代码块 / 表格 /
// 块级公式在容器里按顶层几何排版再平移到容器内容左缘。逐块判据（同一帧读数）：
//   B1 块盒左缘 == 容器内段落首字符 x（与 N1 同一参照；围栏代码块取 .cm-lp-codeblock-scroll、
//      表格取 .cm-lp-table、块级公式取 .cm-lp-math-block）；
//   B2 每层竖线沿块的行连续：块垂直中线上、块左侧的竖线与同一容器第二段那一行的竖线条数相同、
//      x 相同（±1.5px）、颜色相同（外层普通引用竖线覆盖成探针红，颜色判据有区分度）；
//   B3 块盒右缘不越过阅读栏（== 段落行盒右缘），超长代码行在块内横滚、编辑区不出现整窗横滚；
//   B4 块内源码不带容器前缀：代码行首字符是代码本身（`>` 与项缩进隐藏），交给 KaTeX 的公式
//      源码（MathML 的 TeX annotation）不含 `>`（此前 `> x = y` 渲染成比较运算符）。
// 输入分布：7 种容器 × 3 种块级结构，三个主题 × 默认与 +1 字号档；容器链见下方 B 链测试。
// 已知缺陷形态（修复前）：块盒挂在 .cm-content 层、左缘落在文档内容列（B1 差一份「竖线 +
// 内距」）、竖线断在块旁（B2）、代码行与公式源码带 `>`（B4）。

type BlockKind = "fence" | "table" | "math";

const BLOCK_KINDS: readonly BlockKind[] = ["fence", "table", "math"];

/** 一块级结构的源码行（前缀由调用方给：顶层空串，容器是 CONTAINERS 的 prefix）。围栏代码行是
 *  超长行：不折行档下必须在块内横滚（B3 的输入）。 */
function blockBody(prefix: string, tag: string, kind: BlockKind): string[] {
  const p = (line: string): string => prefix + line;
  switch (kind) {
    case "fence":
      return [p("```js"), p(tag + "-code const value = 1; // " + LONG), p("```")];
    case "table":
      return [p("| " + tag + "-h1 | " + tag + "-h2 |"), p("| --- | --- |"), p("| " + tag + "-c1 | " + tag + "-c2 |")];
    case "math":
      return [p("$$"), p(tag + "-math e = mc^2"), p("$$")];
  }
}

/** 块级用例的容器：上方 7 种 + 只有列表项的容器（评审 r1 P2-1：列表项也是容器，块左缘落在项正文列）。
 *  列表容器不进上方的列表几何矩阵——列表套列表走嵌套列表的递推，不是平移。 */
const BLOCK_CONTAINERS: readonly Container[] = [
  ...CONTAINERS,
  { tag: "U", name: "无序列表项", prefix: "  ", head: "- U-head outer list item" },
  { tag: "O", name: "有序列表项", prefix: "   ", head: "1. O-head outer ordered item" },
  { tag: "V", name: "嵌套列表项", prefix: "    ", head: "- V-outer outer list item\n  - V-head nested list item" },
];

function buildBlockFixture(): string {
  const out: string[] = ["# Container block geometry", ""];
  for (const c of BLOCK_CONTAINERS) {
    const blank = c.prefix.trimEnd();
    if (c.head) out.push(c.head);
    out.push(c.prefix + c.tag + "-para paragraph inside the container.");
    for (const kind of BLOCK_KINDS) {
      out.push(blank);
      out.push(...blockBody(c.prefix, c.tag, kind));
    }
    out.push(blank, c.prefix + c.tag + "-par2 second paragraph inside the container.");
    out.push("");
  }
  return out.join("\n");
}

const BLOCK_FIXTURE = buildBlockFixture();

interface BoxRead {
  readonly left: number;
  readonly right: number;
  readonly midY: number;
}

interface BlockRead {
  readonly paraX: number;
  readonly par2X: number;
  readonly par2MidY: number;
  readonly par2Right: number;
  readonly fence: BoxRead;
  readonly table: BoxRead;
  readonly math: BoxRead;
  readonly codeScroll: { readonly scrollWidth: number; readonly clientWidth: number };
  readonly codeText: string;
  readonly mathTex: string | null;
  readonly mathTitle: string;
}

const PROBE_STYLE = `.cm-editor .cm-content { --lp-outer-bar-quote: ${OUTER_PROBE} !important; }`;

async function openBlocks(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "block-geometry.md", kind: "file", size: BLOCK_FIXTURE.length, mtime_ms: 0 }],
    files: { "block-geometry.md": BLOCK_FIXTURE },
    config: { theme },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="block-geometry.md"]').click();
  await configApplied(page);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: ".cm-cursor, .cm-dropCursor { visibility: hidden !important; }" });
  await page.addStyleTag({ content: PROBE_STYLE });
  await expect(page.locator(".cm-lp-codeblock-scroll")).toHaveCount(BLOCK_CONTAINERS.length, { timeout: 10_000 });
  await expect(page.locator(".cm-lp-table")).toHaveCount(BLOCK_CONTAINERS.length, { timeout: 10_000 });
  await expect(page.locator(".cm-lp-math-block")).toHaveCount(BLOCK_CONTAINERS.length, { timeout: 10_000 });
  await page.waitForTimeout(150);
}

/** 一次 evaluate 读完块级矩阵（同一帧读数）；读不到的量 throw（判 FAIL，不当成零）。 */
async function readBlocks(page: Page, tags: readonly string[]): Promise<Record<string, BlockRead>> {
  return page.evaluate((tags) => {
    const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const firstGlyph = (el: HTMLElement): number => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement?.closest(".cm-lp-list-marker, .cm-lp-callout-type")) continue;
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          if (text[i].trim() === "") continue;
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) return rect.left;
        }
      }
      throw new Error("行内量不到正文字符");
    };
    const lineOf = (needle: string): HTMLElement => {
      const found = all.filter((el) => (el.textContent ?? "").includes(needle + " "));
      if (found.length !== 1) throw new Error("行 " + needle + " 命中 " + found.length + " 处");
      return found[0];
    };
    const blockEl = (selector: string, needle: string): HTMLElement => {
      for (const el of [...document.querySelectorAll<HTMLElement>(selector)]) {
        if ((el.textContent ?? "").includes(needle) || (el.getAttribute("title") ?? "").includes(needle)) return el;
      }
      throw new Error(selector + " 里找不到 " + needle);
    };
    const box = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, midY: r.top + r.height / 2 };
    };
    const out: Record<string, unknown> = {};
    for (const tag of tags) {
      const par2 = lineOf(tag + "-par2");
      const par2Box = par2.getBoundingClientRect();
      const scroll = blockEl(".cm-lp-codeblock-scroll", tag + "-code");
      const grid = blockEl(".cm-lp-table", tag + "-h1");
      const tableScroll = grid.closest<HTMLElement>(".cm-lp-table-scroll") ?? grid;
      const math = blockEl(".cm-lp-math-block", tag + "-math");
      const codeLine = [...scroll.querySelectorAll<HTMLElement>(".cm-line")].find((el) => (el.textContent ?? "").includes(tag + "-code"));
      out[tag] = {
        paraX: firstGlyph(lineOf(tag + "-para")),
        par2X: firstGlyph(par2),
        par2MidY: par2Box.top + par2Box.height / 2,
        par2Right: par2Box.right,
        fence: box(scroll),
        table: { ...box(grid), right: tableScroll.getBoundingClientRect().right },
        math: box(math),
        codeScroll: { scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth },
        codeText: codeLine?.textContent ?? "",
        mathTex: math.querySelector("annotation")?.textContent ?? null,
        mathTitle: math.getAttribute("title") ?? "",
      };
    }
    return out;
  }, tags) as Promise<Record<string, BlockRead>>;
}

async function assertBlockInvariant(
  page: Page,
  reads: Record<string, BlockRead>,
  tags: readonly string[],
  names: Record<string, string>,
  phase: string,
  refX: number,
): Promise<void> {
  for (const tag of tags) {
    const r = reads[tag];
    const where = phase + " · " + (names[tag] ?? tag);
    // 第二段所在行左侧的竖线：容器的全部竖线（B2 的对照）。
    const par2Bars = await barsAt(page, refX - 6, r.par2X - 2, r.par2MidY);
    for (const kind of BLOCK_KINDS) {
      const b = r[kind];
      expect.soft(
        Math.abs(b.left - r.paraX),
        where + " · " + kind + "：B1 块左缘 == 容器内容左缘（块 " + b.left.toFixed(2) + "，段落 " + r.paraX.toFixed(2) + "，差 " + (b.left - r.paraX).toFixed(2) + "）",
      ).toBeLessThanOrEqual(1);
      expect.soft(b.right - r.par2Right, where + " · " + kind + "：B3 块盒右缘不越过阅读栏（块 " + b.right.toFixed(2) + "，行盒 " + r.par2Right.toFixed(2) + "）").toBeLessThanOrEqual(0.5);
      const bars = b.left - (refX - 6) > 6 ? await barsAt(page, refX - 6, b.left - 1, b.midY) : [];
      const want = par2Bars.filter((c) => c.x < b.left - 1);
      expect.soft(bars.length, where + " · " + kind + "：B2 块旁竖线条数 == 段落行（块旁 " + bars.map((c) => (c.x - refX).toFixed(1)).join(",") + "，段落行 " + want.map((c) => (c.x - refX).toFixed(1)).join(",") + "）").toBe(want.length);
      for (const c of want) {
        const twin = bars.find((x) => Math.abs(x.x - c.x) <= 1.5);
        expect.soft(twin !== undefined && sameColor(twin.color, c.color), where + " · " + kind + "：B2 x=" + (c.x - refX).toFixed(1) + " 的竖线在块旁同 x 同色").toBe(true);
      }
    }
    expect.soft(r.codeScroll.scrollWidth, where + "：B3 超长代码行在块内横滚").toBeGreaterThan(r.codeScroll.clientWidth);
    expect.soft(r.codeText.startsWith(tag + "-code"), where + "：B4 代码行首字符是代码本身（实测 " + JSON.stringify(r.codeText.slice(0, 16)) + "）").toBe(true);
    expect.soft(r.mathTex?.trim(), where + "：B4 交给 KaTeX 的公式源码不含容器前缀").toBe(tag + "-math e = mc^2");
    expect.soft(/(^|\n)\s*>/.test(r.mathTitle), where + "：B4 公式 title 不含容器前缀（" + JSON.stringify(r.mathTitle) + "）").toBe(false);
  }
  const scroller = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".cm-scroller")!;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
  });
  expect.soft(scroller.scrollWidth, phase + "：B3 块内溢出 MUST NOT 变成整窗横滚").toBe(scroller.clientWidth);
}

const BLOCK_CONTAINER_NAMES: Record<string, string> = Object.fromEntries(BLOCK_CONTAINERS.map((c) => [c.tag, c.name]));

for (const theme of ["light", "dark", "eink"] as const) {
  test("容器内的围栏代码块 / 表格 / 块级公式随容器平移（B1–B4 · " + theme + "）", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 7200 });
    await openBlocks(page, theme);
    const tags = BLOCK_CONTAINERS.map((c) => c.tag);
    const first = await readBlocks(page, tags);
    await assertBlockInvariant(page, first, tags, BLOCK_CONTAINER_NAMES, theme + " · 默认字号", first.T.paraX);
    expect(await readDocument(page), "渲染不改写文档字节").toBe(BLOCK_FIXTURE);

    // 等字号档真的生效：引用内距是固定像素，Q 的段落 x 不随字号变；列表项内的引用随项正文列
    //（marker 单位）缩放，取 L 的段落 x。
    const before = first.L.paraX;
    await page.locator(".cm-content").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Meta+=");
    await expect.poll(async () => (await readBlocks(page, tags)).L.paraX, { timeout: 5000 }).not.toBe(before);
    await page.waitForTimeout(150);
    const bigger = await readBlocks(page, tags);
    await assertBlockInvariant(page, bigger, tags, BLOCK_CONTAINER_NAMES, theme + " · 字号 +1 档", bigger.T.paraX);
    expect(await readDocument(page), "字号变化不改写文档字节").toBe(BLOCK_FIXTURE);
  });
}

// ---------------------------------------------------------------------------
// 容器链内的块级结构（B 链）：链最内层放段落 + 三种块 + 第二段，判据同 B1–B4。
// 复用上方 chains() / wrapChain()（同一条容器链判定），块内容没有 lazy 记号，wrapChain 只按层加前缀。

const chainBlockTag = (chain: readonly Kind[]): string => "b" + chain.join("");

/** 块级链：最内层可以是 Q / C，也可以是列表项 L（块只在列表项里，评审 r1 P2-1）；列表层仍不相邻。 */
function blockChains(maxDepth: number): Kind[][] {
  const out: Kind[][] = [];
  const grow = (prefix: Kind[]) => {
    const last = prefix[prefix.length - 1];
    if (prefix.length > 0 && (last === "Q" || last === "C" || last === "L")) out.push(prefix);
    if (prefix.length === maxDepth) return;
    for (const k of ["Q", "C", "L", "M", "O"] as const) {
      if (isListKind(k) && isListKind(last)) continue;
      grow([...prefix, k]);
    }
  };
  grow([]);
  return out;
}

const BLOCK_CHAINS = blockChains(3);
const BLOCK_BATCHES: Kind[][][] = [];
for (let i = 0; i < BLOCK_CHAINS.length; i += BATCH) BLOCK_BATCHES.push(BLOCK_CHAINS.slice(i, i + BATCH));

function chainBlockContent(tag: string): string[] {
  const out: string[] = [tag + "-para paragraph inside the container."];
  for (const kind of BLOCK_KINDS) {
    out.push("");
    out.push(...blockBody("", tag, kind));
  }
  out.push("", tag + "-par2 second paragraph inside the container.");
  return out;
}

function chainBlockFixture(batch: readonly Kind[][]): string {
  const out: string[] = ["# Container chain blocks", "", ...wrapChain([], "bT", chainBlockContent("bT")), ""];
  for (const chain of batch) out.push(...wrapChain(chain, chainBlockTag(chain), chainBlockContent(chainBlockTag(chain))), "");
  return out.join("\n");
}

for (const [index, batch] of BLOCK_BATCHES.entries()) {
  const tags = batch.map(chainBlockTag);
  test("容器链内块级结构随链平移（B1–B4 · B 链第 " + (index + 1) + " 批）", async ({ page }) => {
    test.slow();
    const doc = chainBlockFixture(batch);
    await page.setViewportSize({ width: 1200, height: 9000 });
    await stubTauri(page, {
      entries: [{ path: "chain-blocks-" + (index + 1) + ".md", kind: "file", size: doc.length, mtime_ms: 0 }],
      files: { ["chain-blocks-" + (index + 1) + ".md"]: doc },
      config: { theme: "light" },
    });
    await page.goto("/");
    await page.locator('.ft-row[title="chain-blocks-' + (index + 1) + '.md"]').click();
    await configApplied(page);
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({ content: ".cm-cursor, .cm-dropCursor { visibility: hidden !important; }" });
    await page.addStyleTag({ content: PROBE_STYLE });
    const allTags = ["bT", ...tags];
    await expect.poll(() => page.evaluate((allTags) => {
      return allTags.every((tag) => {
        const hasFence = [...document.querySelectorAll(".cm-lp-codeblock-scroll")].some((el) => (el.textContent ?? "").includes(tag + "-code"));
        const hasTable = [...document.querySelectorAll(".cm-lp-table")].some((el) => (el.textContent ?? "").includes(tag + "-h1"));
        const hasMath = [...document.querySelectorAll(".cm-lp-math-block")].some((el) => (el.getAttribute("title") ?? "").includes(tag + "-math"));
        return hasFence && hasTable && hasMath;
      });
    }, allTags), { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(150);
    const reads = await readBlocks(page, allTags);
    const names: Record<string, string> = { bT: "顶层（对照）" };
    for (const [i, chain] of batch.entries()) names[tags[i]] = "链 " + chain.join(" > ");
    await assertBlockInvariant(page, reads, allTags, names, "第 " + (index + 1) + " 批", reads.bT.paraX);
    expect(await readDocument(page), "渲染不改写文档字节").toBe(doc);
  });
}

// ---------------------------------------------------------------------------
// 块源码的显露（B5）：光标进入列表项内引用里的代码行时，该行显露容器前缀（缩进与 `>`），离开后
// 隐藏；选区进入块级公式时公式退回源码行，源码行照旧画容器竖线（与引用段落行同 x）。
const BLOCK_REVEAL_DOC = [
  "- outer list item",
  "  > rq quote paragraph.",
  "  >",
  "  > ```js",
  "  > rcode const reveal = 1;",
  "  > ```",
  "  >",
  "  > $$",
  "  > rmath x = y",
  "  > $$",
  "",
  "- list item holding a code block",
  "",
  "  ```js",
  "  lcode const listed = 1;",
  "  ```",
  "",
  "Tail paragraph far from the blocks.",
  "",
].join("\n");

test("容器里的块源码（B5）：代码行驻留时只显露 `>` 前的项缩进（`>` 恒隐藏），列表项内代码行的项缩进与块级公式源码随光标显露", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "block-reveal.md", kind: "file", size: BLOCK_REVEAL_DOC.length, mtime_ms: 0 }],
    files: { "block-reveal.md": BLOCK_REVEAL_DOC },
    config: { theme: "light" },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="block-reveal.md"]').click();
  await configApplied(page);
  await expect(page.locator(".cm-lp-math-block")).toHaveCount(1, { timeout: 10_000 });
  const lineFrom = (n: number) => BLOCK_REVEAL_DOC.split("\n").slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  const tail = BLOCK_REVEAL_DOC.indexOf("Tail paragraph");

  await select(page, tail);
  expect(await lineText(page, "rcode const"), "离开时代码行的容器前缀隐藏").toMatch(/^rcode const/);
  await select(page, lineFrom(5) + 10);
  // 驻留时显露 `>` 前的项缩进（空白，合同 (j)），`>` 与分隔空格恒隐藏（change unify-quote-prefix-reveal-dec14 评审 r1 P2-2）。
  expect(await lineText(page, "rcode const"), "驻留时显露项缩进、> 仍隐藏").toMatch(/^ {2}rcode const/);

  // 只在列表项里的代码行：项缩进同样离开隐藏、驻留显露，缩进里键入只插入该字符。
  expect(await lineText(page, "lcode const"), "离开时列表项内代码行的项缩进隐藏").toMatch(/^lcode const/);
  await select(page, lineFrom(15) + 8);
  expect(await lineText(page, "lcode const"), "驻留时列表项内代码行显露项缩进").toMatch(/^ {2}lcode const/);

  await select(page, lineFrom(9) + 4);
  await expect(page.locator(".cm-lp-math-block"), "选区进入公式时退回源码").toHaveCount(0);
  const reveal = await page.evaluate(() => {
    const lines = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const math = lines.find((el) => (el.textContent ?? "").includes("rmath"))!;
    const para = lines.find((el) => (el.textContent ?? "").includes("rq quote"))!;
    const bl = (el: HTMLElement) => el.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(el).marginLeft === "auto" ? "0" : "0");
    return { math: bl(math), para: bl(para), mathBorder: getComputedStyle(math).borderLeftWidth };
  });
  expect(Math.abs(reveal.math - reveal.para), "公式源码行与引用段落行同一行盒左缘（竖线同 x）").toBeLessThanOrEqual(0.5);
  expect(reveal.mathBorder, "公式源码行照旧自带最内层竖线").toBe("2px");
  await select(page, tail);
  await expect(page.locator(".cm-lp-math-block"), "离开后公式恢复渲染").toHaveCount(1);
  expect(await readDocument(page), "显露 / 隐藏不改写文档字节").toBe(BLOCK_REVEAL_DOC);

  // 缩进里键入：只插入这一个字符（与没有隐藏时的插入结果逐字节相同）。
  await select(page, lineFrom(15) + 1);
  await page.keyboard.type("Z");
  const at = lineFrom(15) + 1;
  expect(await readDocument(page), "列表项内代码行的缩进里键入只插入这一个字符").toBe(BLOCK_REVEAL_DOC.slice(0, at) + "Z" + BLOCK_REVEAL_DOC.slice(at));
});

// ---------------------------------------------------------------------------
// B6 选中态（评审 r1 P3-1）：选区跨过整个文档时，代码块 / 表格旁的竖线照样可见——与同一容器
// 第二段那一行（竖线是行盒边框，画在选区层之上）同 x、同色。缺陷形态：块旁竖线画在选区层之下，
// 被选区带盖住。块级公式在选区内退回源码，不在本条。
test("选区跨过容器里的块时块旁竖线仍可见（B6）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 7200 });
  await openBlocks(page, "light");
  const tags = BLOCK_CONTAINERS.map((c) => c.tag);
  await select(page, 0, BLOCK_FIXTURE.length);
  await page.waitForTimeout(200);
  const reads = await page.evaluate((tags) => {
    const lines = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
    const out: Record<string, { par2X: number; par2MidY: number; fence: { left: number; midY: number }; table: { left: number; midY: number } }> = {};
    const firstGlyph = (el: HTMLElement) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.textContent ?? "";
        for (let i = 0; i < text.length; i++) {
          if (text[i].trim() === "" || text[i] === ">") continue;
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0) return rect.left;
        }
      }
      throw new Error("量不到字符");
    };
    for (const tag of tags) {
      const par2 = lines.find((el) => (el.textContent ?? "").includes(tag + "-par2 "));
      const fence = [...document.querySelectorAll<HTMLElement>(".cm-lp-codeblock-scroll")].find((el) => (el.textContent ?? "").includes(tag + "-code"));
      const table = [...document.querySelectorAll<HTMLElement>(".cm-lp-table")].find((el) => (el.textContent ?? "").includes(tag + "-h1"));
      if (!par2 || !fence || !table) throw new Error("读不到 " + tag);
      const pb = par2.getBoundingClientRect();
      const box = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { left: r.left, midY: r.top + r.height / 2 }; };
      out[tag] = { par2X: firstGlyph(par2), par2MidY: pb.top + pb.height / 2, fence: box(fence), table: box(table) };
    }
    return out;
  }, tags);
  const refX = reads.T.par2X;
  for (const tag of tags) {
    const r = reads[tag];
    const par2Bars = await barsAt(page, refX - 6, r.par2X - 2, r.par2MidY);
    for (const kind of ["fence", "table"] as const) {
      const b = r[kind];
      const want = par2Bars.filter((c) => c.x < b.left - 1);
      const bars = b.left - (refX - 6) > 6 ? await barsAt(page, refX - 6, b.left - 1, b.midY) : [];
      const where = "选中态 · " + (BLOCK_CONTAINER_NAMES[tag] ?? tag) + " · " + kind;
      expect.soft(bars.length, where + "：B6 块旁竖线条数 == 段落行（块旁 " + bars.length + "，段落行 " + want.length + "）").toBe(want.length);
      for (const c of want) {
        const twin = bars.find((x) => Math.abs(x.x - c.x) <= 1.5);
        expect.soft(twin !== undefined && sameColor(twin.color, c.color), where + "：B6 x=" + (c.x - refX).toFixed(1) + " 的竖线选中时仍同色（段落行 rgb(" + c.color.join(",") + ")，块旁 " + (twin ? "rgb(" + twin.color.join(",") + ")" : "无") + "）").toBe(true);
      }
    }
  }
});
