// 表格全屏「智能折行」——对话面板来源（change propose-table-fullscreen-wrap-dec11，tasks 4.1a / 2.8）。
//
// 面板表格的全屏走同一个单实例遮罩，快照源是真 <table class="lumir-hp-table">。本文件把 harness 增量规格的
// 4 个场景落成断言：放不下才出钮且默认不折行、折行后填满 / 保序 / 文本不变且克隆带 <colgroup>、再点一次移除
// <colgroup> 且不记忆、折行不改变 transcript 内的表格。Chromium 与 WebKit（真机同款 UA）都跑：
// border-collapse: collapse 与 table-layout: fixed 同用时列宽含边框的口径在两引擎间可能差 1px（design §6）。
//
// 夹具复用 m703 / m634 的桩形态；不含真实 vault 内容。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { readWrap } from "./table-fullscreen-wrap-readings";
// Guards: openspec:harness/对话里的代码块与表格全屏查看
// Guards: openspec:editor-live-preview/表格放大全屏查看
// Guards: openspec:keymap-commands/表格全屏折行命令——table.toggle-fullscreen-wrap
// Guards: openspec:harness/对话表格的固有宽与局部横滚

const cjkPool = "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜";
function cjkStr(n: number, seed: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += cjkPool[(seed * 7 + i * 3) % cjkPool.length];
  return s;
}
const shortA = ["苹果", "香蕉汁", "橙", "西瓜皮", "梨子", "桃"];

const DOC = "# 面板折行笔记\n\n第一段，给上下文 chip 一个视口口径。\n";
const WRAP_KEY = "Ctrl-Shift-j";
const WRAP_PRESS = "Control+Shift+j";

/** 宽表：第 2 列多数 2–3 字、仅一格 80 字；第 3 列每格约 40 字（自然宽远超 1200 视口下的可用宽）。 */
const WIDE = (() => {
  const rows = ["| 名称 | 说明 | 备注 |", "| --- | --- | --- |"];
  for (let i = 0; i < 20; i++) {
    rows.push(`| 项目${i} | ${i === 10 ? cjkStr(80, 3) : shortA[i % 6]} | ${cjkStr(36 + (i % 9), i)} |`);
  }
  return rows.join("\n");
})();
const NARROW = ["| 名称 | 标记 |", "| --- | --- |", "| NARROW-甲 | 1 |"].join("\n");
const BODY = ["前文一段。", "", WIDE, "", "中间一段。", "", NARROW].join("\n");

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
  config: { keys: { [WRAP_KEY]: "table.toggle-fullscreen-wrap" } },
};

const STATE = {
  messages: [{ role: "assistant", text: BODY, ts: Math.floor(Date.now() / 1000) - 30 }],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript(
    ([snap]) => {
      const w = window as unknown as Record<string, any>;
      const internals = w.__TAURI_INTERNALS__;
      const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") return JSON.stringify(snap);
        if (cmd === "harness_list_sessions") return [];
        if (cmd === "plugin:event|listen" && args.event === "harness:event") return 0;
        return invoke(cmd, args);
      };
    },
    [STATE] as const,
  );
}

async function openPanel(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator('.lumir-hp-block-slot[data-hp-block="table"]')).toHaveCount(2, { timeout: 5000 });
}

const slotOf = (page: Page, which: "wide" | "narrow") =>
  page.locator('.lumir-hp-block-slot[data-hp-block="table"]').nth(which === "wide" ? 0 : 1);

async function openFs(page: Page, which: "wide" | "narrow"): Promise<void> {
  const slot = slotOf(page, which);
  await slot.hover();
  await slot.locator(".lumir-hp-block-fs-trigger").click();
  await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  await expect(page.locator(".lumir-table-fs-snapshot > table.lumir-hp-table")).toHaveCount(1);
}

const wrapButton = (page: Page) => page.locator(".lumir-table-fs-wrap-trigger");

/** transcript 内一张表的几何链（折行只发生在遮罩的克隆上，这些读数必须逐值不变）。 */
function transcriptReading(page: Page) {
  return page.evaluate(() => {
    const slots = [...document.querySelectorAll<HTMLElement>('.lumir-hp-block-slot[data-hp-block="table"]')];
    return slots.map((slot) => {
      const wrapper = slot.querySelector<HTMLElement>(":scope > .lumir-hp-table-scroll")!;
      const table = wrapper.querySelector<HTMLElement>("table.lumir-hp-table")!;
      const transcript = slot.closest<HTMLElement>(".lumir-hp-transcript")!;
      const r = table.getBoundingClientRect();
      return {
        tableWidth: r.width,
        tableHeight: r.height,
        wrapperScrollWidth: wrapper.scrollWidth,
        wrapperClientWidth: wrapper.clientWidth,
        transcriptScrollWidth: transcript.scrollWidth,
        transcriptClientWidth: transcript.clientWidth,
        hasColgroup: table.querySelector("colgroup") !== null,
        wrapped: table.classList.contains("is-wrapped"),
        style: table.getAttribute("style"),
      };
    });
  });
}

test("面板表格放不下才出折行钮，默认不折行（窄表无钮、宽表有钮且几何为自然宽）", async ({ page }) => {
  await openPanel(page);

  await openFs(page, "narrow");
  const narrow = await readWrap(page);
  expect(narrow.hasButton).toBe(false);
  await expect(wrapButton(page)).toBeHidden();
  expect(narrow.tableWidth).toBeLessThan(narrow.capacity - 200); // 正观测：窄表保持自然宽，没被拉伸
  expect(narrow.hasColgroup).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();

  await openFs(page, "wide");
  const wide = await readWrap(page);
  expect(wide.hasButton).toBe(true);
  expect(wide.pressed).toBe("false");
  expect(wide.buttonLabel).toBe("智能折行");
  expect(wide.tableWidth).toBeGreaterThan(wide.capacity + 100);
  expect(wide.panelScrollWidth).toBeGreaterThan(wide.panelClientWidth + 100);
  expect(wide.hasColgroup).toBe(false);
  expect(wide.isWrappedClass).toBe(false);
  // 面板来源与编辑器来源共用同一个钮（同一份形态 / 位置）：外沿右上方、26×24
  const b = wide.buttonRect!;
  expect(b.width).toBe(26);
  expect(b.height).toBe(24);
  expect(b.top + b.height).toBeLessThanOrEqual(wide.panelRect.top + 1);
  expect(wide.frameRect).toEqual(wide.panelRect);
});

test("面板表格折行后填满、保序、文本不变；克隆的 <table> 带 <colgroup>", async ({ page }) => {
  await openPanel(page);
  await openFs(page, "wide");
  const before = await readWrap(page);

  await wrapButton(page).click();
  const after = await readWrap(page);
  expect(after.pressed).toBe("true");
  expect(after.hasColgroup).toBe(true);
  expect(after.isWrappedClass).toBe(true);
  // 填满：表宽 = 可用宽（差 ≤1px，collapse 边框口径在两引擎间可能差 1px），遮罩内无横向滚动
  expect(Math.abs(after.tableWidth - after.capacity)).toBeLessThanOrEqual(1);
  expect(after.panelScrollWidth).toBeLessThanOrEqual(after.panelClientWidth);
  // 保序 + 可读下限：第 2 列（多数 2–3 字 + 一个 80 字离群格）不宽于第 3 列（每格约 40 字）
  const [, col2, col3] = after.columnWidths;
  expect(col2).toBeLessThanOrEqual(col3 + 1);
  expect(col2).toBeGreaterThanOrEqual(4 * 14 + 20 - 4); // 4 个 CJK 字 + 左右内边距（容忍字体差）
  // 文本不变
  expect(after.text).toBe(before.text);
  expect(after.cellCount).toBe(before.cellCount);
  expect(after.panelScrollHeight).toBeGreaterThan(before.panelScrollHeight); // 折行真的发生了
});

test("再点一次移除 <colgroup> 回到固有宽；重新打开不记忆；命令入口等价于点钮", async ({ page }) => {
  await openPanel(page);
  await openFs(page, "wide");
  const natural = await readWrap(page);

  await wrapButton(page).click();
  expect((await readWrap(page)).hasColgroup).toBe(true);
  await wrapButton(page).click();
  const off = await readWrap(page);
  expect(off.hasColgroup).toBe(false);
  expect(off.isWrappedClass).toBe(false);
  expect(off.pressed).toBe("false");
  expect(off.tableWidth).toBeCloseTo(natural.tableWidth, 0);
  expect(off.panelScrollWidth).toBeGreaterThan(off.panelClientWidth + 100);

  // 命令入口（面板来源同样命中）：遮罩开且钮存在 → 切换
  await page.keyboard.press(WRAP_PRESS);
  const viaCommand = await readWrap(page);
  expect(viaCommand.pressed).toBe("true");
  expect(viaCommand.hasColgroup).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  await openFs(page, "wide");
  const reopened = await readWrap(page);
  expect(reopened.pressed).toBe("false");
  expect(reopened.hasColgroup).toBe(false);
  expect(reopened.tableWidth).toBeCloseTo(natural.tableWidth, 0);
});

test("折行不改变 transcript 内的表格：宽度 / 横滚容器 / transcript 无横溢逐值不变；文本与配置不动", async ({ page }) => {
  await openPanel(page);
  const before = await transcriptReading(page);
  expect(before[0].wrapperScrollWidth).toBeGreaterThan(before[0].wrapperClientWidth); // 正观测：宽表在 transcript 里确实局部横滚
  expect(before[0].transcriptScrollWidth).toBe(before[0].transcriptClientWidth);

  await openFs(page, "wide");
  await wrapButton(page).click();
  expect((await readWrap(page)).hasColgroup).toBe(true);
  // 遮罩开着、折行态下 transcript 也不变
  expect(await transcriptReading(page)).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeHidden();
  expect(await transcriptReading(page)).toEqual(before);
});
