import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { configApplied, stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";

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
// 输入面只有从文档第 1 列起头的容器；嵌在列表项内的引用、容器内的 lazy continuation 是 spec
// 条款里登记的已知边界（既有缺陷），不在本场景。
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
];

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
  await expect(page.locator(".cm-lp-list-line")).toHaveCount(CONTAINERS.length * ITEMS.length, { timeout: 10_000 });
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

// 整份矩阵一屏读完：CM 只为视口内的行建装饰，默认 800 高放不下 5 个容器；宽度保持 1200
// （与全局口径一致，折行位置不变）。
test.use({ viewport: { width: 1200, height: 3200 } });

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
