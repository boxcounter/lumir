// 「当前文档」的可见观测点（change slim-modeline-path-jan01，Alex 2027-01-01 裁决）。
//
// modeline 左段的路径段与它的「（未保存）」后缀已删除，场景不能再拿 `.modeline-path` 当「当前文件」
// 的读数。新观测点全部是用户看得见的信号：
//   - 当前文件 = 活跃 pane 的选中态标签（`.tab.is-active`）的 `data-path`（vault 内相对 / vault 外绝对，
//     与会话 path 同值）。单 pane 时全页恰好一个选中态标签；双 pane 时每个 pane 各一个，活跃 pane
//     由文件树高亮（`.ft-row.is-current`，只跟随活跃 pane 的前台文档）判定——两个选中态标签里
//     恰好一个与树高亮同路径才算读到，否则判红（不任取其一）。
//   - 未保存 = 上面解析出的那个标签上的 dirty 点（`.tab-dirty` 可见、标签带 `is-dirty`）。
//   - 无当前文件 = 文件树无高亮行 + modeline 右段读数清空（两者都只跟随活跃 pane 的前台会话）。
//
// 读不到（没有选中态标签 / 双 pane 而树高亮不唯一）一律判红，不当成「无需比较」
//（REVIEW.md「读不到当成空」条）。
import { expect, type Page } from "@playwright/test";

type Reading =
  | { ok: true; path: string; dirtyDot: boolean; dirtyClass: boolean }
  | { ok: false; why: string };

/** 解析活跃 pane 的选中态标签并读出它的路径与 dirty 表现。 */
export function readCurrentTab(page: Page): Promise<Reading> {
  return page.evaluate((): Reading => {
    const tabs = [...document.querySelectorAll<HTMLElement>(".tab.is-active")];
    const tree = [...document.querySelectorAll<HTMLElement>(".ft-row.is-current")].map((row) => row.title);
    let tab: HTMLElement | undefined;
    if (tabs.length === 1) tab = tabs[0];
    else if (tabs.length > 1) {
      if (tree.length !== 1) return { ok: false, why: `双 pane 有 ${tabs.length} 个选中态标签，树高亮 ${tree.length} 行（须恰好 1 行）` };
      const hits = tabs.filter((el) => el.dataset.path === tree[0]);
      if (hits.length !== 1) return { ok: false, why: `树高亮 ${tree[0]} 对应 ${hits.length} 个选中态标签` };
      tab = hits[0];
    }
    if (tab === undefined) return { ok: false, why: "没有选中态标签" };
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
export async function expectCurrentDoc(page: Page, path: string | RegExp): Promise<void> {
  const pattern = typeof path === "string" ? new RegExp(`^${escapeRegExp(path)}$`) : path;
  await expect
    .poll(async () => {
      const r = await readCurrentTab(page);
      return r.ok ? (pattern.test(r.path) ? "ok" : `当前文件是 ${r.path}`) : r.why;
    }, { message: `当前文件应为 ${String(path)}` })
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

/** 无当前文件：文件树无高亮行，modeline 右段读数清空（活跃 pane 没有前台会话）。 */
export async function expectNoCurrentDoc(page: Page): Promise<void> {
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
  await expect(page.locator(".modeline-meta")).toHaveText("");
}
