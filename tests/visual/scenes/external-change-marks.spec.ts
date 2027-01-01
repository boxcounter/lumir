// 外部改动标记（change add-external-change-marks-jan01）的视觉与结构场景。
// 原型：design/prototypes/external-change-diff-jan01.html 方案 A（?opt=a&stage=s1）；fixture 全部合成。
// Guards: openspec:external-change-marks/正文内改动标记
// Guards: openspec:external-change-marks/改动条与跳转
// Guards: openspec:external-change-marks/有标记时只读
// Guards: openspec:external-change-marks/标签上的未看改动标记

import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { configApplied, externalWrite, fireFsEvent, stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";

/** 证据落主仓的 .local（git 外）。worktree 检出位于 `<主仓>/.agents/worktrees/<名>/`：worktree 内的 .local
 *  随 worktree 清理而失效（REVIEW.md「证据只在终端跑过」条），因此按路径形态回到主仓根。 */
const HERE = fileURLToPath(new URL("../../../", import.meta.url));
const MAIN_ROOT = HERE.replace(/\/\.agents\/worktrees\/[^/]+\/?$/, "/");
const SHOTS = `${MAIN_ROOT.replace(/\/$/, "")}/.local/missions/external-change-marks-jan01/visual/`;

/** 合成提案（与原型同一份示例：为笔记列表加标签筛选）。 */
export const V1 = [
  "# 为笔记列表加标签筛选",
  "",
  "## 为什么",
  "",
  "笔记多了以后，很难找到同一主题的笔记。",
  "现在只能靠搜索文件名。",
  "",
  "## 改什么",
  "",
  "- 侧栏顶部加一个标签下拉框。",
  "- 选中标签后，列表只显示带这个标签的笔记。",
  "- 标签来自 frontmatter 的 tags 字段。",
  "",
  "## 不做",
  "",
  "- 不支持多个标签同时筛选。",
  "- 不改搜索的行为。",
  "- 不做标签的重命名与合并。",
  "",
  "## 影响",
  "",
  "- 侧栏多一行控件，高度增加 28px。",
  "- 已有笔记不需要改动。",
  "",
  "## 验收",
  "",
  "- 选中一个标签，列表只剩带该标签的笔记。",
  "",
].join("\n");

export const V3 = [
  "# 为笔记列表加标签筛选",
  "",
  "## 为什么",
  "",
  "笔记多了以后，很难找到同一主题的笔记。",
  "现在只能靠搜索文件名，而文件名常常不带主题。",
  "",
  "## 改什么",
  "",
  "- 侧栏顶部加一个标签筛选框，可以输入，也可以选择。",
  "- 选中标签后，列表只显示带这个标签的笔记。",
  "- 标签来自 frontmatter 的 tags 字段，也认正文里的 #标签。",
  "- 筛选状态随 vault 保存，重开后还在。",
  "",
  "## 不做",
  "",
  "- 不改搜索的行为。",
  "- 不做标签的重命名与合并。",
  "",
  "## 影响",
  "",
  "- 侧栏多一行控件，高度增加 28px。",
  "- 已有笔记不需要改动。",
  "- 打开 vault 时要多扫一遍正文，预计多 40ms。",
  "",
  "## 验收",
  "",
  "- 选中一个标签，列表只剩带该标签的笔记。",
  "",
].join("\n");

type View = {
  state: { doc: { toString(): string; length: number }; selection: { main: { head: number } } };
  dispatch(spec: unknown): void;
  focus(): void;
  contentDOM: HTMLElement;
};
declare global {
  interface Window {
    __ecm?: View;
  }
}

async function openScene(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  const files: Record<string, string> = { "proposal.md": V1, "design.md": "# 设计\n\n正文。\n" };
  await stubTauri(page, {
    entries: Object.keys(files).map((path) => ({ path, kind: "file", size: files[path].length, mtime_ms: 0 })),
    files,
    config: { theme },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="design.md"]').click({ modifiers: ["Meta"] });
  await page.locator('.ft-row[title="proposal.md"]').click({ modifiers: ["Meta"] });
  await expectCurrentDoc(page, "proposal.md");
  await configApplied(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
  await page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: View } } };
    window.__ecm = el.cmTile.root.view;
  });
  await page.waitForTimeout(150);
}

/** 外部进程写入 proposal.md 并触发 watch 事件，等重载落地。 */
async function externalEdit(page: Page, path: string, text: string): Promise<void> {
  await externalWrite(page, path, text);
  await fireFsEvent(page, [{ kind: "modified", path, entry_kind: "file" }]);
  if (path === "proposal.md") await expect.poll(() => page.evaluate(() => window.__ecm!.state.doc.toString())).toBe(text);
  await page.waitForTimeout(200);
}

const docText = (page: Page) => page.evaluate(() => window.__ecm!.state.doc.toString());

for (const theme of ["light", "dark", "eink"] as const) {
  test(`外部改动标记：改动条 / 正文标记 / 标签圈 / modeline（${theme}）`, async ({ page }) => {
    await openScene(page, theme);
    await externalEdit(page, "proposal.md", V3);
    await externalEdit(page, "design.md", "# 设计\n\n正文改了。\n");

    const m = await page.evaluate(() => {
      const px = (v: string) => Number.parseFloat(v);
      const bar = document.querySelector<HTMLElement>(".lumir-chg-bar")!;
      const barStyle = getComputedStyle(bar);
      const btns = Array.from(bar.querySelectorAll<HTMLElement>(".lumir-chg-bar-btn")).map((b) => {
        const cs = getComputedStyle(b);
        return { h: b.getBoundingClientRect().height, pl: px(cs.paddingLeft), bg: cs.backgroundColor, color: cs.color, text: b.textContent };
      });
      const scroller = document.querySelector<HTMLElement>(".cm-scroller")!;
      const content = document.querySelector<HTMLElement>(".cm-content")!;
      const contentRect = content.getBoundingClientRect();
      const padL = px(getComputedStyle(content).paddingLeft);
      const bands = Array.from(document.querySelectorAll<HTMLElement>(".lumir-chg-layer .lumir-chg-band-ins")).map((b) => {
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        return { left: r.left, width: r.width, bg: cs.backgroundColor, shadow: cs.boxShadow };
      });
      const dels = Array.from(document.querySelectorAll<HTMLElement>(".lumir-chg-del")).map((d) => {
        const cs = getComputedStyle(d);
        const before = getComputedStyle(d, "::before");
        return { text: d.textContent, deco: cs.textDecorationLine, color: cs.color, sign: before.content };
      });
      const delBlock = document.querySelector<HTMLElement>(".lumir-chg-del-block")!;
      const insLine = document.querySelector<HTMLElement>(".cm-line.lumir-chg-ins")!;
      const strong = document.querySelector<HTMLElement>(".lumir-chg-ins-strong")!;
      const ring = document.querySelector<HTMLElement>(".tab[data-path='design.md'] .tab-unseen");
      const ringStyle = ring === null ? null : getComputedStyle(ring);
      const changes = document.querySelector<HTMLElement>(".modeline-changes")!;
      return {
        barH: bar.getBoundingClientRect().height,
        barPadL: px(barStyle.paddingLeft),
        barPadR: px(barStyle.paddingRight),
        barBg: barStyle.backgroundColor,
        barRole: bar.getAttribute("role"),
        barText: bar.querySelector(".lumir-chg-bar-text")!.textContent,
        barTopInScroller: bar.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top + 1,
        btns,
        textLeft: contentRect.left + padL,
        textRight: contentRect.right - px(getComputedStyle(content).paddingRight),
        bands,
        dels,
        delBlockBg: getComputedStyle(delBlock).backgroundColor,
        delBlockImage: getComputedStyle(delBlock).backgroundImage,
        insSign: getComputedStyle(insLine, "::before").content,
        insLineBg: getComputedStyle(insLine).backgroundColor,
        strongBg: getComputedStyle(strong).backgroundColor,
        strongDeco: getComputedStyle(strong).textDecorationLine,
        strongWeight: getComputedStyle(strong).fontWeight,
        ring: ringStyle === null ? null : { w: ring!.getBoundingClientRect().width, h: ring!.getBoundingClientRect().height, shadow: ringStyle.boxShadow, bg: ringStyle.backgroundColor, radius: ringStyle.borderTopLeftRadius },
        ringLabel: document.querySelector(".tab[data-path='design.md'] .tab-open")!.getAttribute("aria-label"),
        activeRing: document.querySelectorAll(".tab.is-active .tab-unseen").length,
        modeline: { text: changes.textContent, hidden: changes.hidden, color: getComputedStyle(changes).color },
        toast: Array.from(document.querySelectorAll(".toast, .lumir-toast")).map((e) => e.textContent ?? "").filter((t) => t.includes("已自动重载")),
        ariaReadonly: document.querySelector(".cm-content")!.getAttribute("aria-readonly"),
        editable: document.querySelector(".cm-content")!.getAttribute("contenteditable"),
      };
    });

    // 改动条（design §7.1）
    expect(m.barH).toBe(38);
    expect([m.barPadL, m.barPadR]).toEqual([16, 12]);
    expect(m.barRole).toBe("status");
    expect(m.barText).toBe("5 处改动 · 对比的是你上次看到的那一版");
    expect(m.barTopInScroller, "改动条在正文滚动区之上（sticky：不随正文滚走）").toBe(true);
    expect(m.btns.map((b) => [b.h, b.pl])).toEqual([[24, 9], [24, 9], [24, 9]]);
    expect(m.btns.map((b) => b.text)).toEqual(["↑上一处", "↓下一处", "看过了"]);
    expect(m.toast, "改动条替代「已自动重载」提示").toEqual([]);
    // 正文标记（design §7.2 / §7.3）：新加行底色左右外扩 8px、不改行盒
    expect(m.bands.length).toBeGreaterThanOrEqual(4);
    for (const band of m.bands) {
      expect(Math.round(band.left - (m.textLeft - 8))).toBe(0);
      expect(Math.round(band.width - (m.textRight - m.textLeft + 16))).toBe(0);
    }
    expect(m.insLineBg, "行盒本身不上背景（底色在 layer 上，选区照样可见）").toBe("rgba(0, 0, 0, 0)");
    expect(m.dels.map((d) => d.text)).toEqual(["现在只能靠搜索文件名。", "- 侧栏顶部加一个标签下拉框。", "- 标签来自 frontmatter 的 tags 字段。", "- 不支持多个标签同时筛选。"]);
    for (const d of m.dels) expect(d.deco).toBe("line-through");
    expect(m.ariaReadonly).toBe("true");
    expect(m.editable).toBe("false");
    if (theme === "eink") {
      for (const band of m.bands) {
        expect(band.bg).toBe("rgba(0, 0, 0, 0)");
        expect(band.shadow).toBe("rgb(0, 0, 0) 4px 0px 0px 0px inset");
      }
      expect(m.insSign).toBe('"+"');
      for (const d of m.dels) {
        expect(d.sign).toBe('"−"');
        expect(d.color).toBe("rgb(110, 110, 110)");
      }
      expect(m.delBlockBg).toBe("rgba(0, 0, 0, 0)");
      expect(m.delBlockImage).toContain("repeating-linear-gradient");
      expect(m.strongBg).toBe("rgba(0, 0, 0, 0)");
      expect(m.strongDeco).toBe("underline");
      expect(Number(m.strongWeight)).toBeGreaterThanOrEqual(650);
      expect(m.barBg).toBe("rgb(255, 255, 255)");
    } else {
      const tokens = theme === "light"
        ? { ok: "rgb(233, 244, 236)", danger: "rgb(249, 236, 234)", ins: "rgb(201, 228, 210)", accentTint: "rgb(238, 241, 251)" }
        : { ok: "rgba(124, 192, 147, 0.13)", danger: "rgba(224, 138, 128, 0.13)", ins: "rgba(124, 192, 147, 0.26)", accentTint: "rgba(128, 152, 232, 0.15)" };
      for (const band of m.bands) expect(band.bg).toBe(tokens.ok);
      expect(m.delBlockBg).toBe(tokens.danger);
      expect(m.strongBg).toBe(tokens.ins);
      expect(m.insSign, "非 eink 主题不出行首符号").toBe("none");
      for (const d of m.dels) expect(d.sign).toBe("none");
      expect(m.barBg).toBe(tokens.accentTint);
    }
    // 标签圈（design §7.4）
    expect(m.ring).not.toBeNull();
    expect([Math.round(m.ring!.w), Math.round(m.ring!.h)]).toEqual([8, 8]);
    const ringColor = theme === "light" ? "rgb(58, 95, 205)" : theme === "dark" ? "rgb(139, 163, 239)" : "rgb(0, 0, 0)";
    expect(m.ring!.shadow, "1.5px 描边（inset 阴影画出；非 eink 不声明 1.4 / 1.6px 亚像素线宽，eink 规则⑧）").toBe(`${ringColor} 0px 0px 0px 1.5px inset`);
    expect(m.ring!.bg).toBe("rgba(0, 0, 0, 0)");
    expect(m.ring!.radius).toBe("50%");
    expect(m.ringLabel).toBe("design.md（有未看的改动）");
    expect(m.activeRing).toBe(0);
    expect(m.modeline).toEqual({ text: "5 处改动", hidden: false, color: ringColor });

    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}impl-${theme}.png` });
    await expect(page).toHaveScreenshot(`external-change-marks-${theme}.png`);
  });
}

test("外部改动标记：连续改动只比首尾 / 只读 / 跳转循环 / 看过了 / 切标签圈消失", async ({ page }) => {
  await openScene(page, "light");
  const V2 = V1.replace("现在只能靠搜索文件名。", "现在只能靠搜索文件名（中间态）。");
  await externalEdit(page, "proposal.md", V2);
  await externalEdit(page, "proposal.md", V3);
  await expect(page.locator(".lumir-chg-bar-count")).toHaveText("5 处改动");
  expect(await page.locator(".lumir-chg-del").allTextContents()).not.toContain("现在只能靠搜索文件名（中间态）。");

  // 只读：键入与粘贴都被拒，文档逐字节不变，第一次出提示、第二次不出
  await page.evaluate(() => window.__ecm!.focus());
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "粘贴");
    window.__ecm!.contentDOM.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  expect(await docText(page)).toBe(V3);
  await expect(page.locator(".toast, .lumir-toast", { hasText: "有改动标记时只读" })).toHaveCount(1);
  await expect(page.locator(".tab.is-active.is-dirty")).toHaveCount(0);

  // 下一处：从文首依次跳，第 5 处之后循环回第 1 处；焦点框出现
  await page.evaluate(() => window.__ecm!.dispatch({ selection: { anchor: 0 } }));
  const heads: number[] = [];
  for (let i = 0; i < 6; i++) {
    await page.locator(".lumir-chg-next").click();
    heads.push(await page.evaluate(() => window.__ecm!.state.selection.main.head));
  }
  expect(heads[5]).toBe(heads[0]);
  expect(new Set(heads.slice(0, 5)).size).toBe(5);
  await expect(page.locator(".lumir-chg-focus-layer .lumir-chg-focus-ring")).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement?.classList.contains("cm-content"))).toBe(true);
  await page.locator(".lumir-chg-prev").click();
  expect(await page.evaluate(() => window.__ecm!.state.selection.main.head)).toBe(heads[4]);

  // 看过了：标记 / 改动条 / modeline 读数消失，恢复可编辑
  await page.locator(".lumir-chg-seen").click();
  await expect(page.locator(".lumir-chg-bar")).toHaveCount(0);
  await expect(page.locator(".lumir-chg-del")).toHaveCount(0);
  await expect(page.locator(".modeline-changes")).toBeHidden();
  await page.evaluate(() => window.__ecm!.focus());
  await page.keyboard.type("y");
  expect(await docText(page)).not.toBe(V3);
  await page.keyboard.press("Backspace");
  expect(await docText(page)).toBe(V3);

  // 再改一次只标新处
  const V4 = V3.replace("不改搜索的行为。", "不改搜索与排序的行为。");
  await externalEdit(page, "proposal.md", V4);
  await expect(page.locator(".lumir-chg-bar-count")).toHaveText("1 处改动");

  // 改回去自动清除
  await externalEdit(page, "proposal.md", V3);
  await expect(page.locator(".lumir-chg-bar")).toHaveCount(0);

  // 后台标签出圈，切过去圈消失，正文有标记与改动条
  await externalEdit(page, "design.md", "# 设计\n\n正文改了。\n");
  await expect(page.locator(".tab[data-path='design.md'] .tab-unseen")).toHaveCount(1);
  await page.locator(".tab[data-path='design.md']").click();
  await expectCurrentDoc(page, "design.md");
  await expect(page.locator(".tab-unseen")).toHaveCount(0);
  await expect(page.locator(".lumir-chg-bar-count")).toHaveText("1 处改动");
});

test("外部改动标记：标记不进复制与文件内搜索；收缩下限 +13px", async ({ page }) => {
  await openScene(page, "light");
  await externalEdit(page, "proposal.md", V3);
  // 复制：全选后剪贴板文本即文档文本，不含删除行
  const copied = await page.evaluate(() => {
    const view = window.__ecm!;
    view.focus();
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    const data = new DataTransfer();
    view.contentDOM.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/plain");
  });
  expect(copied).toBe(V3);
  expect(copied).not.toContain("下拉框");
  // 搜索删除行里的词：不命中
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("下拉框");
  await page.waitForTimeout(200);
  await expect(page.locator(".cm-searchMatch")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // 收缩下限：圈标签 min-width = calc(56px + 2.5em)
  await externalEdit(page, "design.md", "# 设计\n\n正文改了。\n");
  const min = await page.evaluate(() => {
    const tab = document.querySelector<HTMLElement>(".tab[data-path='design.md']")!;
    const cs = getComputedStyle(tab);
    return { min: Number.parseFloat(cs.minWidth), em: Number.parseFloat(cs.fontSize) };
  });
  expect(min.min).toBeCloseTo(56 + 2.5 * min.em, 1);
});

/** 记录 fs_write_attachment 调用（合成回执，不写任何文件）：有标记时图片粘贴 MUST NOT 落盘（评审 F3）。 */
async function recordAttachmentWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    w.__ecmWrites = [];
    const tryWrap = () => {
      const internals = w.__TAURI_INTERNALS__;
      if (internals === undefined || internals.__ecmWrapped) return;
      const invoke = internals.invoke as (cmd: string, args: any) => any;
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === "fs_write_attachment") {
          w.__ecmWrites.push(args);
          return { path: "pasted-0123456789abcdef.webp", name: "pasted-0123456789abcdef.webp", fresh: true };
        }
        if (cmd === "attachment_semantic_name") return { status: "skipped", path: "", new_name: null, undo_token: null, renamed_refs: [] };
        return invoke(cmd, args);
      };
      internals.__ecmWrapped = true;
    };
    tryWrap();
    document.addEventListener("DOMContentLoaded", tryWrap);
  });
}

async function pasteImage(page: Page): Promise<boolean> {
  return page.locator(".cm-content").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "clip.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test("外部改动标记：有标记时图片粘贴不落盘、给只读提示；看过了之后照常落盘；拖入与替换钮同被拒", async ({ page }) => {
  await recordAttachmentWrites(page);
  await openScene(page, "light");
  await externalEdit(page, "proposal.md", V3);
  await page.evaluate(() => window.__ecm!.focus());
  expect(await pasteImage(page), "图片粘贴被消费（不落到默认文本粘贴）").toBe(true);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__ecmWrites.length), "有标记时 MUST NOT 调 fs_write_attachment").toBe(0);
  expect(await docText(page)).toBe(V3);
  await expect(page.locator(".lumir-toast", { hasText: "有改动标记时只读" })).toHaveCount(1);
  // 拖入文本：文档不变
  await page.locator(".cm-content").evaluate((el) => {
    const view = (el as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const c = view.coordsAtPos(5);
    const dt = new DataTransfer();
    dt.setData("text/plain", "拖入的字");
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX: c.left + 1, clientY: (c.top + c.bottom) / 2 }));
  });
  expect(await docText(page), "有标记时拖入 MUST NOT 改文档").toBe(V3);
  // 文件内替换：替换钮禁用
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("标签");
  await page.waitForTimeout(150);
  const replaceButtons = page.locator(".lumir-search-button").filter({ hasText: /替换/ });
  expect(await replaceButtons.count()).toBeGreaterThan(0);
  for (const button of await replaceButtons.all()) await expect(button).toBeDisabled();
  await page.keyboard.press("Escape");
  // 看过了：图片粘贴恢复落盘（反证：上面的 0 次不是因为桩没接上）
  await page.locator(".lumir-chg-seen").click();
  await page.evaluate(() => window.__ecm!.focus());
  await pasteImage(page);
  await expect.poll(() => page.evaluate(() => (window as any).__ecmWrites.length)).toBe(1);
});
