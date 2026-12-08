import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { configApplied, stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { decodePng } from "./selection-pixel";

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
  // 容器内的列表与裸行照样是顶层几何的平移（本场景只判相对容器内容左缘的偏移；内容左缘本身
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
    // 裸 marker 候选行（非 1 起号的有序行不能打断段落 ⇒ 语法树不接管，光标驻留时按列表项
    // 首行渲染）：第二个用例的输入。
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
test("容器内的裸 marker 候选行同样平移容器内距（与顶层裸行同一偏移）", async ({ page }) => {
  await open(page);
  const reads: Record<string, { edge: number; markerLeft: number; bodyX: number }> = {};
  for (const c of CONTAINERS) {
    const line = page.locator(".cm-content .cm-line", { hasText: `${bareId(c)} ` });
    await line.click();
    await page.keyboard.press("End");
    await expect(page.locator(".cm-lp-bare"), `${c.name}：光标驻留后裸行进入列表编辑态`).toHaveCount(1);
    await expect(page.locator(".cm-lp-bare")).toContainText(bareId(c));
    reads[c.tag] = await page.evaluate(([para, bare]) => {
      const all = [...document.querySelectorAll<HTMLElement>(".cm-content .cm-line")];
      const firstGlyph = (el: HTMLElement) => {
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
            if (rect.width > 0) return rect.left;
          }
        }
        throw new Error(`量不到正文字符：${el.textContent}`);
      };
      const paraEl = all.find((el) => (el.textContent ?? "").includes(`${para} `));
      const bareEl = document.querySelector<HTMLElement>(".cm-lp-bare");
      const marker = bareEl?.querySelector<HTMLElement>(".cm-lp-list-marker");
      if (!paraEl || !bareEl || !marker || !(bareEl.textContent ?? "").includes(bare)) throw new Error(`读不到 ${bare}`);
      return { edge: firstGlyph(paraEl), markerLeft: marker.getBoundingClientRect().left, bodyX: firstGlyph(bareEl) };
    }, [paraId(c), bareId(c)] as const);
  }
  const ref = reads.T;
  for (const c of CONTAINERS) {
    const r = reads[c.tag];
    expect.soft(Math.abs((r.markerLeft - r.edge) - (ref.markerLeft - ref.edge)), `${c.name}：裸行 (marker − 容器内容左缘) == 顶层裸行（实测 ${(r.markerLeft - r.edge).toFixed(2)}，顶层 ${(ref.markerLeft - ref.edge).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
    expect.soft(Math.abs((r.bodyX - r.markerLeft) - (ref.bodyX - ref.markerLeft)), `${c.name}：裸行 (正文 − marker) == 顶层裸行`).toBeLessThanOrEqual(TOL);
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
//      == 链内段落首字符 x（docs/specs/lists.md 的 L1 平移进容器；顶层同形行 == 顶层段落 x）。
// 输入分布：链长 1–3，层种 Q / C / L，最内层必须是 Q / C（L 套 L 是嵌套列表，走「嵌套列表悬挂
// 缩进的内容列递推」requirement，不是平移）、不出现相邻的 L L。已知缺陷形态（修复前）：
//   - 嵌在列表项内的引用竖线贴在行盒左缘、行首空白可见（N1 / N2 判红）；
//   - `> >` 共用一条竖线一份内距（N2 条数 1 ≠ 2，N1 少一档）；
//   - 引用内 lazy 行落在列表正文列（N4 判红）。

type Kind = "Q" | "C" | "L";

/** 链（外 → 内）。最内层是 Q / C，且没有相邻的 L L。 */
function chains(maxDepth: number): Kind[][] {
  const out: Kind[][] = [];
  const grow = (prefix: Kind[]) => {
    if (prefix.length > 0 && prefix[prefix.length - 1] !== "L") out.push(prefix);
    if (prefix.length === maxDepth) return;
    for (const k of ["Q", "C", "L"] as const) {
      if (k === "L" && prefix[prefix.length - 1] === "L") continue;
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

function innerContent(tag: string): string[] {
  const out = [`${tag}-para paragraph inside the container.`, "", `- ${tag}-lzi lazy owner item`, `${tag}-lazy lazy continuation line`];
  for (const shape of NEST_SHAPES) {
    out.push("");
    for (const [marker, item, long] of shape.items) out.push(`${marker}${tag}-${item} ${long ? LONG : "short item"}`);
  }
  return out;
}

/** 按链从内向外包装：Q 加 `> `，C 加 `[!type]` 标题行再加 `> `，L 加 `- ` 项首行、内容缩 2 列。 */
function wrapChain(chain: readonly Kind[], tag: string, lines: string[]): string[] {
  let out = lines;
  for (let i = chain.length - 1; i >= 0; i--) {
    const kind = chain[i];
    if (kind === "L") {
      out = [`- ${tag}-li${i} outer list item`, ...out.map((l) => (l === "" ? "" : `  ${l}`))];
      continue;
    }
    const body = kind === "C" ? [`[!${CALLOUT_TYPES[i % CALLOUT_TYPES.length]}] Head ${tag}-h${i}`, ...out] : out;
    out = body.map((l) => (l === "" ? ">" : `> ${l}`));
  }
  return out;
}

const chainTag = (chain: readonly Kind[]) => `z${chain.join("")}`;

/** 一批链一份文档：顶层对照（rT 全套内容 + 单层 Q / C / L 的段落）在前，链在后。 */
function chainFixture(batch: readonly Kind[][]): string {
  const out: string[] = ["# Container chains", "", ...innerContent("rT"), ""];
  out.push("> rQ-para paragraph inside a reference quote.", "");
  out.push("> [!note] Head rC-h", "> rC-para paragraph inside a reference callout.", "");
  out.push("- rL-li reference list item", "  rL-para continuation paragraph of the reference item.", "");
  for (const chain of batch) out.push(...wrapChain(chain, chainTag(chain), innerContent(chainTag(chain))), "");
  return out.join("\n");
}

const BATCH = 6;
const BATCHES: Kind[][][] = [];
for (let i = 0; i < CHAINS.length; i += BATCH) BATCHES.push(CHAINS.slice(i, i + BATCH));

interface ChainRead {
  readonly paraX: number;
  readonly lazyX: number;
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

async function readChains(page: Page, tags: readonly string[]): Promise<Record<string, ChainRead>> {
  const items = NEST_ITEMS.map(({ item }) => item);
  return page.evaluate(([tags, items]) => {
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
      out[tag] = { paraX: paraRects[0].left, lazyX: glyphRects(lineOf(`${tag}-lazy`))[0].left, midY: box.top + box.height / 2, items: read };
    }
    return out;
  }, [tags, items] as const) as Promise<Record<string, ChainRead>>;
}

/** 顶层单层容器的段落首字符 x（对照：d(Q) / d(C) / d(L) 的来源）。 */
async function readRefs(page: Page): Promise<{ T: number; Q: number; C: number; L: number }> {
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
    return { T: first("rT-para"), Q: first("rQ-para"), C: first("rC-para"), L: first("rL-para") };
  });
}

/** 段落行垂直中线上、正文左侧的竖线左缘（像素采样；窄条 = 宽 ≤ 4px 且两侧颜色都与它不同）。 */
async function barsAt(page: Page, fromX: number, toX: number, midY: number): Promise<number[]> {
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
  const bars: number[] = [];
  for (let i = 1; i < runs.length - 1; i++) {
    let j = i;
    while (j + 1 < runs.length - 1 && runs[j + 1].to - runs[i].from < 4 && runs[j + 1].to - runs[j + 1].from < 2) j++;
    const w = runs[j].to - runs[i].from + 1;
    if (w <= 4 && runs[i - 1].to - runs[i - 1].from >= 2 && runs[j + 1].to - runs[j + 1].from >= 2) {
      bars.push(x0 + runs[i].from);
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
    await page.setViewportSize({ width: 1200, height: 5600 });
    await openChains(page, `chains-${index + 1}.md`, doc, ["rT", ...tags]);
    if (process.env.LUMIR_QUOTE_LIST_CAPTURE) {
      mkdirSync(process.env.LUMIR_QUOTE_LIST_CAPTURE, { recursive: true });
      await page.locator(".editor-pane").first().screenshot({ path: path.join(process.env.LUMIR_QUOTE_LIST_CAPTURE, `container-chains-${index + 1}.png`) });
    }
    const ref = await readRefs(page);
    const d: Record<Kind, number> = { Q: ref.Q - ref.T, C: ref.C - ref.T, L: ref.L - ref.T };
    // 对照自检：三种单层偏移都是正数（量错位置时 0 / 负数会让 N1 空转）。
    for (const k of ["Q", "C", "L"] as const) expect(d[k], `单层偏移 d(${k}) 应 > 0`).toBeGreaterThan(4);
    const reads = await readChains(page, ["rT", ...tags]);
    const top = reads.rT;
    expect(Math.abs(top.lazyX - top.paraX), "顶层 lazy 行首字符 == 顶层段落 x（L1 对照，修复前后逐值不变）").toBeLessThanOrEqual(TOL);
    for (const chain of batch) {
      const tag = chainTag(chain);
      const r = reads[tag];
      const where = `链 ${chain.join(" > ")}`;
      const expectedX = ref.T + chain.reduce((sum, k) => sum + d[k], 0);
      // N1 容差 1px（不是 G2 的 0.5px）：d(L) 取自顶层真续行的首字符 x，WebKit 把隐藏缩进之后的
      // 首字形按整像素绘制（实测项正文列 16.78px 读成 16.00），链内的段落不吸附——两种读数口径差
      // 不到 1px；缺陷形态的偏差 ≥ 7px（变异体 M3）/ 16px（竖线不随项缩进），1px 仍有区分度。
      expect.soft(Math.abs(r.paraX - expectedX), `${where}：N1 段落首字符 x == 顶层 + Σd（实测 ${(r.paraX - ref.T).toFixed(2)}，期望 ${(expectedX - ref.T).toFixed(2)}）`).toBeLessThanOrEqual(1);
      const expectedBars: number[] = [];
      let acc = ref.T;
      for (const k of chain) {
        if (k !== "L") expectedBars.push(acc);
        acc += d[k];
      }
      const bars = await barsAt(page, ref.T - 6, r.paraX - 2, r.midY);
      expect.soft(bars.length, `${where}：N2 竖线条数 == Q/C 层数（实测左缘 ${bars.map((b) => (b - ref.T).toFixed(1)).join(", ")}，期望 ${expectedBars.map((b) => (b - ref.T).toFixed(1)).join(", ")}）`).toBe(expectedBars.length);
      for (const [i, want] of expectedBars.entries()) {
        const got = bars[i];
        expect.soft(got !== undefined && Math.abs(got - want) <= 1.5, `${where}：N2 第 ${i + 1} 条竖线左缘 == 顶层 + 外层 Σd（实测 ${got === undefined ? "无" : (got - ref.T).toFixed(1)}，期望 ${(want - ref.T).toFixed(1)}）`).toBe(true);
      }
      expect.soft(Math.abs(r.lazyX - r.paraX), `${where}：N4 lazy 行首字符 == 链内段落 x（实测差 ${(r.lazyX - r.paraX).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
      for (const { item, long } of NEST_ITEMS) {
        const got = r.items[item];
        const base = top.items[item];
        const label = `${where} · ${item}`;
        expect.soft(Math.abs((got.markerLeft - r.paraX) - (base.markerLeft - top.paraX)), `${label}：N3/G2 (marker − 链内段落 x) == 顶层同项（实测 ${(got.markerLeft - r.paraX).toFixed(2)}，顶层 ${(base.markerLeft - top.paraX).toFixed(2)}）`).toBeLessThanOrEqual(TOL);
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