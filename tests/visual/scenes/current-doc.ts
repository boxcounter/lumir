// 「当前文档」的可见观测点（change slim-modeline-path-jan01，Alex 2027-01-01 裁决）。
//
// modeline 左段的路径段与它的「（未保存）」后缀已删除，场景不能再拿 `.modeline-path` 当「当前文件」
// 的读数。新观测点全部是用户看得见的信号：
//   - 当前文件 = 活跃 pane 的选中态标签（`.tab.is-active`）的 `data-path`（vault 内相对 / vault 外绝对，
//     与会话 path 同值）。`is-active` 按**每个 pane 自己的**前台标（`src/tabs.ts` 的 renderTabs），
//     空 pane 没有标签，所以选中态标签的个数说明不了哪个 pane 活跃。
//     · 页面上只有一个 `.editor-pane`（单 pane）：全页恰好一个选中态标签，读它。
//     · 多于一个 `.editor-pane`（文档分栏 / harness pane 在场）：一律要求文件树高亮
//       （`.ft-row.is-current`，由 `syncActiveDocument` 按活跃 pane 的前台写）恰好 1 行，且恰好一个选中态
//       标签与它同路径——树 0 行（活跃 pane 是空 pane）或对不上一律判红，MUST NOT 退回「单个标签」
//       分支（否则「左 pane 有文件、右 pane 空且活跃」时会把非活跃 pane 的文件读成当前文件）。
//   - 未保存 = 上面解析出的那个标签上的 dirty 点（`.tab-dirty` 可见、标签带 `is-dirty`）。
//   - 无当前文件 = 文件树无高亮行 + modeline 右段读数清空（两者都只跟随活跃 pane 的前台会话）。
//
// 读不到（没有选中态标签 / 多 pane 而树高亮不唯一或对不上）一律判红，不当成「无需比较」
//（REVIEW.md「读不到当成空」条）。
//
// 已知限制（多 pane 时借树高亮判活跃 pane 带来的）：
//   - **显式定位之后**：标签菜单「Reveal in File Tree」、「切到该 vault 并定位」会把树高亮改成被定位
//     的文件，而不改前台、不激活 pane（`src/tree.ts` 的 reveal）。从定位到下一次前台同步之间，树高亮
//     不代表活跃 pane——这段窗口里 MUST NOT 用本 helper 判活跃 pane（自动跟随不受影响：它写的就是
//     前台路径）。
//   - **vault 外文件**：树里没有它的行，多 pane 下前台是 vault 外只读文件时树高亮为 0 行，直接判红。
//   - **惰性目录**：文件在未取数的惰性目录下时行不在 DOM，多 pane 下同样判红。
//   这两类是响亮的失败（不是假绿），要测它们的多 pane 场景需另写判据。
import { expect, type Page } from "@playwright/test";

type Reading =
  | { ok: true; path: string; dirtyDot: boolean; dirtyClass: boolean }
  | { ok: false; why: string };

/** 解析活跃 pane 的选中态标签并读出它的路径与 dirty 表现。 */
export function readCurrentTab(page: Page): Promise<Reading> {
  return page.evaluate((): Reading => {
    const panes = document.querySelectorAll(".editor-pane").length;
    const tabs = [...document.querySelectorAll<HTMLElement>(".tab.is-active")];
    const tree = [...document.querySelectorAll<HTMLElement>(".ft-row.is-current")].map((row) => row.title);
    let tab: HTMLElement | undefined;
    if (panes <= 1) {
      if (tabs.length !== 1) return { ok: false, why: `单 pane 有 ${tabs.length} 个选中态标签（须恰好 1 个）` };
      tab = tabs[0];
    } else {
      if (tree.length !== 1) return { ok: false, why: `${panes} 个 pane，树高亮 ${tree.length} 行（须恰好 1 行；0 行 = 活跃 pane 没有前台文档）` };
      const hits = tabs.filter((el) => el.dataset.path === tree[0]);
      if (hits.length !== 1) return { ok: false, why: `树高亮 ${tree[0]} 对应 ${hits.length} 个选中态标签（须恰好 1 个）` };
      tab = hits[0];
    }
    const dot = tab.querySelector<HTMLElement>(".tab-dirty");
    if (dot === null) return { ok: false, why: "选中态标签内没有 dirty 点元素" };
    const dirtyDot = !dot.hidden && getComputedStyle(dot).display !== "none" && dot.getBoundingClientRect().width > 0;
    return { ok: true, path: tab.dataset.path ?? "", dirtyDot, dirtyClass: tab.classList.contains("is-dirty") };
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 当前文件：活跃 pane 选中态标签的 data-path 等于 `path`（字符串全等，或匹配正则）。 */
export async function expectCurrentDoc(
  page: Page,
  path: string | RegExp,
  options: { timeout?: number } = {},
): Promise<void> {
  const pattern = typeof path === "string" ? new RegExp(`^${escapeRegExp(path)}$`) : path;
  await expect
    .poll(async () => {
      const r = await readCurrentTab(page);
      return r.ok ? (pattern.test(r.path) ? "ok" : `当前文件是 ${r.path}`) : r.why;
    }, { message: `当前文件应为 ${String(path)}`, timeout: options.timeout })
    .toBe("ok");
}

/** 当前文件路径**以 `tail` 结尾**（vault 外文件的 data-path 是绝对路径，场景只钉文件名 / 尾段）。 */
export async function expectCurrentDocEndsWith(page: Page, tail: string): Promise<void> {
  await expectCurrentDoc(page, new RegExp(`${escapeRegExp(tail)}$`));
}

/** 当前文件路径**包含** `fragment`（同一份读数，用于只钉路径中段的场景）。 */
export async function expectCurrentDocContains(page: Page, fragment: string): Promise<void> {
  await expectCurrentDoc(page, new RegExp(escapeRegExp(fragment)));
}

/** 当前文件的未保存态：dirty 点可见 / 隐藏与 `is-dirty` 两面都与 `dirty` 一致。 */
export async function expectActiveDirty(page: Page, dirty: boolean): Promise<void> {
  await expect
    .poll(async () => {
      const r = await readCurrentTab(page);
      if (!r.ok) return r.why;
      if (r.dirtyDot !== dirty || r.dirtyClass !== dirty) return `dirty 点=${r.dirtyDot} is-dirty=${r.dirtyClass}`;
      return "ok";
    }, { message: `当前标签 dirty 应为 ${dirty}` })
    .toBe("ok");
}

/** 当前文件路径（读不到即抛错——调用方拿它做前后对照，读不到不能当成空串）。 */
export async function currentDocPath(page: Page): Promise<string> {
  const r = await readCurrentTab(page);
  if (!r.ok) throw new Error(`读不到当前文件：${r.why}`);
  return r.path;
}

/** 无当前文件：文件树无高亮行，modeline 右段读数清空（活跃 pane 没有前台会话）。
 *  多 pane 时它也是「活跃 pane 是空 pane」的判据（两项都只跟随活跃 pane）。 */
export async function expectNoCurrentDoc(page: Page): Promise<void> {
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
  await expect(page.locator(".modeline-meta")).toHaveText("");
}
