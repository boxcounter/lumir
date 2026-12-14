import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:editor-live-preview/live preview 装饰层

// change fix-reveal-press-snapshot-dec14：公式（行内 / 块级）、mermaid、分隔线的显露走 M259 按压快照。
//
// 不变量（openspec/specs/editor-live-preview/spec.md「live preview 装饰层」M259 段，适用面 = 全部选区驱动的显露，
// 构造清单以 tests/unit/replace-widget-registry.test.ts 的 pressSnapshot 栏为准）：
//   从指针按下到抬起，同一屏幕坐标 SHALL 始终映射到同一文档位置；选区驱动的显露推迟到抬起后落地。
//
// 判据（逐步断言，缺一不可）：
//   P1 按下前在渲染布局里读出的探针坐标映射（pos + assoc），在拖动的**每一步**都逐值不变；
//   P2 按压全程被拖过的构造保持渲染态（widget 在场）——布局不动的直接读数；
//   P3 抬起后该构造显露源码（快照窗口确实关闭，不是永久冻住）；按压全程文档逐字节不变。
// fixture 矩阵：构造 × 起拖点 × 终点（终点即探针，落在构造之后、显露会推动的那段文字上）。
//
// 反向必红实测：把 src/preview 回退到修前（math.ts / mermaid.ts 直读 state.selection、行内公式走
// shapeRevealSelection），本 spec 的行内公式 / 块级公式 / mermaid 用例在 P1 或 P2 判红；分隔线修前已接快照，
// 两侧皆绿，作区分度对照。读数见 .local/missions/fix-reveal-press-snapshot-dec14/。

const DOC = `首段文字用来起拖。

行内 $a+b=c$ 公式之后的一段文字。

$$
x^2 + y^2 = z^2
$$

块级公式下方的一段文字。

\`\`\`mermaid
graph TD
  A-->B
\`\`\`

图表下方的一段文字。

---

分隔线下方的一段文字。
`;

interface Construct {
  id: string;
  /** 渲染态 widget 选择器（文档里各只有一个）。 */
  widget: string;
  /** 起拖文字（构造之前）与起拖点在其中的字符偏移。 */
  start: string;
  startOffsets: number[];
  /** 终点文字（构造之后）与探针字符偏移。 */
  end: string;
  endOffsets: number[];
}

const CONSTRUCTS: Construct[] = [
  { id: "行内公式", widget: ".cm-lp-math-inline", start: "行内 ", startOffsets: [0, 1], end: "公式之后的一段文字", endOffsets: [1, 4, 7] },
  { id: "块级公式", widget: ".cm-lp-math-block", start: "首段文字用来起拖", startOffsets: [1, 5], end: "块级公式下方的一段文字", endOffsets: [1, 5, 9] },
  { id: "mermaid", widget: ".cm-lp-mermaid", start: "块级公式下方的一段文字", startOffsets: [1, 5], end: "图表下方的一段文字", endOffsets: [1, 4, 7] },
  { id: "分隔线", widget: ".cm-lp-hr", start: "图表下方的一段文字", startOffsets: [1, 5], end: "分隔线下方的一段文字", endOffsets: [1, 5, 8] },
];

interface Probe {
  pos: number;
  assoc: number;
}

async function openDoc(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "p.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "p.md": DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="p.md"]').click();
  for (const c of CONSTRUCTS) await expect(page.locator(c.widget).first()).toBeVisible();
}

/** 光标放到文档末尾：四个构造都回到渲染态，每次试验从同一份布局起步。 */
async function reset(page: Page): Promise<void> {
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  await page.waitForTimeout(60);
}

/** 文字偏移 → 渲染布局里该字符的中心屏幕坐标（整数，与注入事件的取整口径一致）。 */
function pointOf(page: Page, fragment: string, offset: number): Promise<[number, number]> {
  return page.evaluate(([frag, off]) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const pos = view.state.doc.toString().indexOf(frag) + off;
    const a = view.coordsAtPos(pos, 1);
    const b = view.coordsAtPos(pos + 1, -1);
    return [Math.round((a.left + b.right) / 2), Math.round((a.top + a.bottom) / 2)] as [number, number];
  }, [fragment, offset] as const);
}

/** 屏幕坐标 → 文档落点（CM 鼠标选区同一 API；先 flush，见 m259-bold-click-selection.spec.ts 的同名函数）。 */
function mapAt(page: Page, x: number, y: number): Promise<Probe> {
  return page.evaluate(([px, py]) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    (view.observer as { flush?: () => void } | undefined)?.flush?.();
    const p = view.posAndSideAtCoords({ x: px, y: py }, false);
    return { pos: p.pos, assoc: p.assoc };
  }, [x, y] as const);
}

const docText = (page: Page): Promise<string> =>
  page.evaluate(() => (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view.state.doc.toString());

const STEPS = 6;
for (const c of CONSTRUCTS) {
  test(`按压期间${c.id}不显露：同坐标映射逐步不变，抬起后才显露`, async ({ page }) => {
    await openDoc(page);
    for (const so of c.startOffsets) {
      for (const eo of c.endOffsets) {
        const label = `${c.id} start=${so} end=${eo}`;
        await reset(page);
        await expect(page.locator(c.widget), `${label}：起点应是渲染态`).toHaveCount(1);
        const [sx, sy] = await pointOf(page, c.start, so);
        const [ex, ey] = await pointOf(page, c.end, eo);
        const before = await mapAt(page, ex, ey);
        const doc = await docText(page);

        await page.mouse.move(sx, sy);
        await page.waitForTimeout(16);
        await page.mouse.down();
        for (let i = 1; i <= STEPS; i += 1) {
          await page.mouse.move(Math.round(sx + ((ex - sx) * i) / STEPS), Math.round(sy + ((ey - sy) * i) / STEPS));
          await page.waitForTimeout(16);
          // P1：探针坐标的映射在按压的每一步都与按下前相同
          expect(await mapAt(page, ex, ey), `${label} step=${i}：同坐标映射应逐值不变`).toEqual(before);
          // P2：构造保持渲染态
          await expect(page.locator(c.widget), `${label} step=${i}：按压期间不应显露`).toHaveCount(1, { timeout: 200 });
        }
        // 前置：选区确实盖过了构造（否则 P2 / P3 在空输入上空转）
        const sel = await page.evaluate(() => {
          const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
          return { from: view.state.selection.main.from, to: view.state.selection.main.to };
        });
        expect(sel.to - sel.from, `${label}：拖拽应产生非空选区`).toBeGreaterThan(0);
        await page.mouse.up();
        // P3：抬起后显露落地；文档不变
        await expect(page.locator(c.widget), `${label}：抬起后应显露源码`).toHaveCount(0);
        expect(await docText(page), `${label}：按压全程文档不变`).toBe(doc);
      }
    }
  });
}
