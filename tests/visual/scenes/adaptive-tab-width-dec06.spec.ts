import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";

// change adaptive-tab-width-dec06（Stage 1）：标签在空间不足时用 flex 收缩到状态下限，
// 空间足够时保持自然内容宽。判据只读几何 / 计算属性，不新增像素基线；像素面由 m149 的
// 元素级基线（单 / 双 / 脏 + 溢出）承担。

const NAMES = Array.from({ length: 16 }, (_, i) => `chapter-${String(i).padStart(2, "0")}-probe.md`);
const FILES = Object.fromEntries(NAMES.map((name, i) => [name, `# ${i}\n\n第 ${i} 篇正文。\n`]));
const EXTERNAL_PATH = "/Users/alex/lumir-external-vault/notes/a-very-long-external-draft-name.md";
const EXTERNAL_DOC = "# 外部\n\n外部正文。\n";

function vault(): VaultFixture {
  return {
    entries: NAMES.map((path) => ({ path, kind: "file", size: FILES[path].length, mtime_ms: 0 })),
    files: FILES,
    links: {},
    externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC },
    config: { keys: { F2: "pane.split", F3: "pane.close" } },
  };
}

type TabMetrics = {
  cls: string;
  width: number;
  minWidth: number;
  fontSize: number;
  tabLeft: number;
  tabRight: number;
  nameLeft: number;
  nameRight: number;
  nameWidth: number;
  nameScroll: number;
  overflowX: string;
  textOverflow: string;
  closeLeft: number;
  closeRight: number;
  closeWidth: number;
  dirtyVisible: boolean;
  dirtyLeft: number | null;
  dirtyRight: number | null;
  lockVisible: boolean;
  lockLeft: number | null;
  lockRight: number | null;
  cmdLeft: number | null;
  cmdRight: number | null;
  cmdDisplay: string;
  cmdPointer: string;
};

type Metrics = {
  scrollWidth: number;
  clientWidth: number;
  tabs: TabMetrics[];
};

async function boot(page: Page): Promise<void> {
  await stubTauri(page, vault());
  await page.goto("/");
  await configApplied(page);
}

async function openTabs(page: Page, count: number): Promise<void> {
  await page.locator(`.ft-row[title="${NAMES[0]}"]`).click();
  for (let i = 1; i < count; i += 1) {
    await page.locator(`.ft-row[title="${NAMES[i]}"]`).click({ modifiers: ["Meta"] });
  }
  await expect(page.locator(".tab")).toHaveCount(count);
}

async function openExternal(page: Page): Promise<void> {
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.keyboard.type(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
}

async function measure(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>(".tabstrip")!;
    const round = (n: number) => +n.toFixed(2);
    return {
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      tabs: [...strip.querySelectorAll<HTMLElement>(".tab")].map((tab) => {
        const name = tab.querySelector<HTMLElement>(".tab-name")!;
        const close = tab.querySelector<HTMLElement>(".tab-close")!;
        const dirty = tab.querySelector<HTMLElement>(".tab-dirty")!;
        const lock = tab.querySelector<HTMLElement>(".tab-readonly");
        const cmd = tab.querySelector<HTMLElement>(".tab-cmd-index");
        const tabRect = tab.getBoundingClientRect();
        const nameRect = name.getBoundingClientRect();
        const closeRect = close.getBoundingClientRect();
        const dirtyRect = dirty.getBoundingClientRect();
        const lockRect = lock?.getBoundingClientRect() ?? null;
        const cmdRect = cmd?.getBoundingClientRect() ?? null;
        const style = getComputedStyle(tab);
        return {
          cls: tab.className,
          width: round(tabRect.width),
          minWidth: parseFloat(style.minWidth),
          fontSize: parseFloat(style.fontSize),
          tabLeft: round(tabRect.left),
          tabRight: round(tabRect.right),
          nameLeft: round(nameRect.left),
          nameRight: round(nameRect.right),
          nameWidth: round(nameRect.width),
          nameScroll: name.scrollWidth,
          overflowX: getComputedStyle(name).overflowX,
          textOverflow: getComputedStyle(name).textOverflow,
          closeLeft: round(closeRect.left),
          closeRight: round(closeRect.right),
          closeWidth: round(closeRect.width),
          dirtyVisible: !dirty.hidden,
          dirtyLeft: dirty.hidden ? null : round(dirtyRect.left),
          dirtyRight: dirty.hidden ? null : round(dirtyRect.right),
          lockVisible: lock !== null,
          lockLeft: lockRect === null ? null : round(lockRect.left),
          lockRight: lockRect === null ? null : round(lockRect.right),
          cmdLeft: cmdRect === null ? null : round(cmdRect.left),
          cmdRight: cmdRect === null ? null : round(cmdRect.right),
          cmdDisplay: cmd === null ? "none" : getComputedStyle(cmd).display,
          cmdPointer: cmd === null ? "none" : getComputedStyle(cmd).pointerEvents,
        };
      }),
    };
  });
}

/** 同一页临时覆盖为「不收缩 + 无 min-width」，读出自然内容宽（Stage 1 前的宽度语义）。 */
async function naturalMetrics(page: Page): Promise<Metrics> {
  const style = await page.addStyleTag({
    content: ".tab { flex: 0 0 auto !important; min-width: 0 !important; }",
  });
  await page.waitForTimeout(30);
  const metrics = await measure(page);
  await style.evaluate((el) => (el as Element).remove());
  await page.waitForTimeout(30);
  return metrics;
}

function expectInsideTab(tab: TabMetrics, label: string): void {
  expect(tab.closeWidth, `${label}：关闭钮宽度读不到`).toBeGreaterThan(0);
  expect(tab.closeLeft, `${label}：close 越出标签左缘`).toBeGreaterThanOrEqual(tab.tabLeft - 0.5);
  expect(tab.closeRight, `${label}：close 越出标签右缘`).toBeLessThanOrEqual(tab.tabRight + 0.5);
  expect(tab.nameRight, `${label}：name 压住 close`).toBeLessThanOrEqual(tab.closeLeft + 0.5);
}

function expectEllipsis(tab: TabMetrics, label: string): void {
  expect(tab.textOverflow, `${label}：长名应 ellipsis`).toBe("ellipsis");
  expect(tab.overflowX, `${label}：长名应 hidden`).toBe("hidden");
  expect(tab.nameScroll, `${label}：长名应真的被截断（scrollWidth > clientWidth）`).toBeGreaterThan(tab.nameWidth + 1);
}

async function activeFullyVisible(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const strips = [...document.querySelectorAll<HTMLElement>(".tabstrip")];
    const strip = strips.find((el) => el.querySelector(".tab.is-active") !== null);
    const active = strip?.querySelector<HTMLElement>(".tab.is-active") ?? null;
    if (!strip || !active) return false;
    const box = strip.getBoundingClientRect();
    const left = box.left + strip.clientLeft;
    const right = left + strip.clientWidth;
    const rect = active.getBoundingClientRect();
    return rect.left >= left - 0.5 && rect.right <= right + 0.5;
  });
}

test("静止态：单 / 双 / dirty / lock 宽度与自然内容宽一致", async ({ page }) => {
  await boot(page);
  await openTabs(page, 1);
  const one = await measure(page);
  const oneNatural = await naturalMetrics(page);
  expect(one.tabs[0].width, "单清洁标签不应被 min-width 撑宽").toBeCloseTo(oneNatural.tabs[0].width, 1);

  await page.locator(`.ft-row[title="${NAMES[1]}"]`).click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  const two = await measure(page);
  const twoNatural = await naturalMetrics(page);
  two.tabs.forEach((tab, i) => expect(tab.width).toBeCloseTo(twoNatural.tabs[i].width, 1));

  await page.locator(".cm-content").click();
  await page.keyboard.type("X");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  const dirty = await measure(page);
  const dirtyNatural = await naturalMetrics(page);
  const dirtyTab = dirty.tabs.find((t) => t.cls.includes("is-dirty"))!;
  const dirtyNaturalTab = dirtyNatural.tabs.find((t) => t.cls.includes("is-dirty"))!;
  expect(dirtyTab.cls).toContain("is-dirty");
  expect(dirtyTab.width, "dirty 标签不应被 min-width 撑宽").toBeCloseTo(dirtyNaturalTab.width, 1);
  expect(dirtyTab.minWidth).toBeCloseTo(62 + 2.5 * dirtyTab.fontSize, 1);

  await page.locator(".tab-open", { hasText: NAMES[0] }).click();
  await openExternal(page);
  await expect(page.locator(".tab.is-active .tab-open")).toHaveAttribute("aria-label", /vault 外只读/);
  const lock = await measure(page);
  const lockNatural = await naturalMetrics(page);
  const lockTab = lock.tabs.find((t) => t.cls.includes("is-readonly"))!;
  const lockNaturalTab = lockNatural.tabs.find((t) => t.cls.includes("is-readonly"))!;
  expect(lockTab.cls).toContain("is-readonly");
  expect(lockTab.lockVisible).toBe(true);
  expect(lockTab.width, "lock 标签不应被 min-width 撑宽").toBeCloseTo(lockNaturalTab.width, 1);
  expect(lockTab.minWidth).toBeCloseTo(66 + 2.5 * lockTab.fontSize, 1);
});

test("空间不足：收缩不低于状态下限，长名 ellipsis / close / dirty / lock 完整可见", async ({ page }) => {
  await boot(page);
  await openTabs(page, 10);
  await page.locator(".cm-content").click();
  await page.keyboard.type("X");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  await page.locator(".tab-open", { hasText: NAMES[0] }).click();
  await openExternal(page);

  const metrics = await measure(page);
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  const natural = await naturalMetrics(page);
  expect(metrics.tabs[0].width + 20, "空间不足时必须真的收缩（不是只靠 min-width 兜住）").toBeLessThan(
    natural.tabs[0].width,
  );
  for (const [index, tab] of metrics.tabs.entries()) {
    const expected = (tab.cls.includes("is-dirty") ? 62 : tab.cls.includes("is-readonly") ? 66 : 49) + 2.5 * tab.fontSize;
    expect(tab.minWidth, `tab ${index} min-width`).toBeCloseTo(expected, 1);
    expect(tab.width, `tab ${index} 不得低于状态下限`).toBeGreaterThanOrEqual(expected - 0.5);
    expectInsideTab(tab, `tab ${index}`);
  }
  const dirty = metrics.tabs.find((t) => t.cls.includes("is-dirty"))!;
  expect(dirty.dirtyVisible).toBe(true);
  expect(dirty.dirtyRight!, `dirty 点应压在 name 左侧`).toBeLessThanOrEqual(dirty.nameLeft + 0.5);
  expect(metrics.tabs.find((t) => t.cls.includes("is-readonly"))!.lockVisible).toBe(true);
  const lock = metrics.tabs.find((t) => t.cls.includes("is-readonly"))!;
  expect(lock.lockRight!, `lock 图标应压在 name 左侧`).toBeLessThanOrEqual(lock.nameLeft + 0.5);
  expectEllipsis(lock, "lock 长名");
  expectEllipsis(dirty, "dirty 长名");
});

test("容量边界：10 容纳，11 / 12 / 14 溢出量单调增加；横向滚动与活跃项 reveal 不回归", async ({ page }) => {
  await boot(page);
  await openTabs(page, 10);
  const overflowAt: number[] = [];
  let opened = 10;
  for (const count of [10, 11, 12, 14]) {
    while (opened < count) {
      await page.locator(`.ft-row[title="${NAMES[opened]}"]`).click({ modifiers: ["Meta"] });
      opened += 1;
    }
    await expect(page.locator(".tab")).toHaveCount(count);
    const metrics = await measure(page);
    overflowAt.push(metrics.scrollWidth - metrics.clientWidth);
    expect(metrics.tabs.every((t) => t.width >= t.minWidth - 0.5), `${count} 个标签不得低于下限`).toBe(true);
  }
  expect(overflowAt[0], "10 个长名标签应在槽内收缩容纳").toBeLessThanOrEqual(0);
  expect(overflowAt[1], "11 个应开始溢出").toBeGreaterThan(0);
  expect(overflowAt[2], "12 个溢出量应大于 11 个").toBeGreaterThan(overflowAt[1]);
  expect(overflowAt[3], "14 个应留出稳定溢出带").toBeGreaterThan(24);

  // 活跃项 reveal：14 个时 ⌘1 / ⌘9 / ⌘W 后的活跃标签必须完整可见（切换本身另行判明）。
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+1");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText(NAMES[0]);
  expect(await activeFullyVisible(page), "⌘1 后活跃标签应完整可见").toBe(true);
  await page.keyboard.press("Meta+9");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText(NAMES[8]);
  expect(await activeFullyVisible(page), "⌘9 后活跃标签应完整可见").toBe(true);
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(13);
  expect(await activeFullyVisible(page), "关闭后活跃标签应完整可见").toBe(true);
});

test("⌘ 动态序号在收缩态仍落在左内边距槽内", async ({ page }) => {
  await boot(page);
  await openTabs(page, 14);
  await page.locator(".cm-content").click();
  await page.keyboard.down("Meta");
  await expect(page.locator(".tabstrip")).toHaveClass(/is-cmd-held/);
  const indexes = await measure(page);
  for (const tab of indexes.tabs.slice(0, 9)) {
    expect(tab.cmdDisplay).toBe("block");
    expect(tab.cmdPointer).toBe("none");
    expect(tab.cmdLeft!, "序号不得越出标签左缘").toBeGreaterThanOrEqual(tab.tabLeft - 0.5);
    expect(tab.cmdRight!, "序号不得压住 tab-open").toBeLessThanOrEqual(tab.nameLeft + 0.5);
    expect(tab.cmdRight!, "序号不得压住 close").toBeLessThan(tab.closeLeft);
  }
  await page.keyboard.up("Meta");
  await expect(page.locator(".tabstrip")).not.toHaveClass(/is-cmd-held/);
});

test("窄窗与双 pane：收缩规则仍生效，close / 活跃项可见", async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 900, height: 800 });
  await openTabs(page, 12);
  const narrow = await measure(page);
  expect(narrow.scrollWidth).toBeGreaterThan(narrow.clientWidth);
  for (const tab of narrow.tabs) {
    expect(tab.width).toBeGreaterThanOrEqual(tab.minWidth - 0.5);
    expectInsideTab(tab, "窄窗");
  }
  expectEllipsis(narrow.tabs[0], "窄窗长名");

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto("/");
  await configApplied(page);
  await page.locator(`.ft-row[title="${NAMES[0]}"]`).click();
  await page.keyboard.press("F2");
  await expect(page.locator(".pane-divider")).toBeVisible();
  for (let i = 1; i < 7; i += 1) {
    await page.locator(`.ft-row[title="${NAMES[i]}"]`).click({ modifiers: ["Meta"] });
  }
  const double = await page.evaluate(() => {
    const strips = [...document.querySelectorAll<HTMLElement>(".tabstrip")];
    return strips.map((strip) => ({
      count: strip.querySelectorAll(".tab").length,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      minWidths: [...strip.querySelectorAll<HTMLElement>(".tab")].map((tab) =>
        parseFloat(getComputedStyle(tab).minWidth),
      ),
      widths: [...strip.querySelectorAll<HTMLElement>(".tab")].map((tab) =>
        tab.getBoundingClientRect().width,
      ),
    }));
  });
  expect(double).toHaveLength(2);
  expect(double[1].count, "右 pane 应开 6 个标签").toBe(6);
  expect(double[1].scrollWidth).toBeGreaterThan(double[1].clientWidth);
  double[1].widths.forEach((width, i) => expect(width).toBeGreaterThanOrEqual(double[1].minWidths[i] - 0.5));
  expect(await activeFullyVisible(page), "双 pane 下活跃标签应完整可见").toBe(true);
});
