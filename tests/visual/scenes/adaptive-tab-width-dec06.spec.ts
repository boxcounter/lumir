import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:multi-tabs/标签的紧凑静止态与空间不足时的自适应收缩

// change adaptive-tab-width-dec06（Stage 1 + Stage 2）：
//   - Stage 1：空间不足时用 flex 收缩到状态下限；空间足够时取自然内容宽。
//   - Stage 2：收紧静止态 chrome——右 padding 12→8、tab↔close gap 7→5、tab-open 内
//     icon↔name gap 7→5；字号 / 29px 高度 / 16×16 关闭钮 / dirty 点 / 锁图标 / max-width 230
//     全不变。状态下限同步扣减（clean 43 / dirty 54 / lock 58 / 组合 69，均含 2.5em 名字）。
//
// 判据只读几何 / 计算属性，不新增像素基线；像素面由 m149 / m303 / m320 的元素 / 整页基线承担。
// 静止态不再承诺「与 Stage 1 逐像素一致」：这里断言相对 Stage 1 chrome 的精确减少
// （clean -6px、dirty / lock -8px），并守住几何不重叠。

const NAMES = Array.from({ length: 16 }, (_, i) => `chapter-${String(i).padStart(2, "0")}-probe.md`);
const FILES = Object.fromEntries(NAMES.map((name, i) => [name, `# ${i}\n\n第 ${i} 篇正文。\n`]));
const EXTERNAL_PATH = "/Users/alex/lumir-external-vault/notes/a-very-long-external-draft-name.md";
const EXTERNAL_SHORT_PATH = "/Users/alex/lumir-external-vault/notes/short.md";
const EXTERNAL_DOC = "# 外部\n\n外部正文。\n";

function vault(): VaultFixture {
  return {
    entries: NAMES.map((path) => ({ path, kind: "file", size: FILES[path].length, mtime_ms: 0 })),
    files: FILES,
    links: {},
    externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC, [EXTERNAL_SHORT_PATH]: EXTERNAL_DOC },
    config: { keys: { F2: "pane.split", F3: "pane.close" } },
  };
}

type TabMetrics = {
  cls: string;
  width: number;
  minWidth: number;
  fontSize: number;
  paddingLeft: number;
  paddingRight: number;
  tabGap: number;
  openGap: number;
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

async function openExternal(page: Page, path = EXTERNAL_PATH): Promise<void> {
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.keyboard.type(path);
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
        const open = tab.querySelector<HTMLElement>(".tab-open")!;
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
          paddingLeft: parseFloat(style.paddingLeft),
          paddingRight: parseFloat(style.paddingRight),
          tabGap: parseFloat(style.columnGap),
          openGap: parseFloat(getComputedStyle(open).columnGap),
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

/** 同一页临时覆盖回 Stage 1 的 chrome（右 padding 12 / 两个 gap 7），读出对照宽度。
 *  只覆盖 padding / gap，不改 flex / min-width：未收缩时两者宽度差就是 chrome 扣减。 */
async function stage1ChromeMetrics(page: Page): Promise<Metrics> {
  const style = await page.addStyleTag({
    content: ".tab { padding-right: 12px !important; gap: 7px !important; } .tab-open { gap: 7px !important; }",
  });
  await page.waitForTimeout(30);
  const metrics = await measure(page);
  await style.evaluate((el) => (el as Element).remove());
  await page.waitForTimeout(30);
  return metrics;
}

/** 同一页临时覆盖为「不收缩 + 无 min-width」，读出当前 chrome 下的自然内容宽。 */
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

test("静止态：Stage 2 比 Stage 1 chrome 窄 clean -6px、dirty / lock -8px，几何不重叠", async ({ page }) => {
  await boot(page);
  await openTabs(page, 1);
  const one = await measure(page);
  const oneStage1 = await stage1ChromeMetrics(page);
  const clean = one.tabs[0];
  expect(clean.paddingLeft, "左 padding 保留 Command 序号槽位 12px").toBe(12);
  expect(clean.paddingRight, "右 padding 收到 8px").toBe(8);
  expect(clean.tabGap, "tab↔close gap 收到 5px").toBe(5);
  expect(clean.openGap, "tab-open 内 icon↔name gap 收到 5px").toBe(5);
  expect(clean.fontSize, "字号不缩").toBe(12.5);
  expect(clean.width, "clean 应比 Stage 1 窄 6px").toBeCloseTo(oneStage1.tabs[0].width - 6, 1);
  expectInsideTab(clean, "single clean");

  await page.locator(`.ft-row[title="${NAMES[1]}"]`).click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  const two = await measure(page);
  const twoStage1 = await stage1ChromeMetrics(page);
  two.tabs.forEach((tab, i) => {
    expect(tab.width, `two tabs ${i} 应比 Stage 1 窄 6px`).toBeCloseTo(twoStage1.tabs[i].width - 6, 1);
    expectInsideTab(tab, `two tabs ${i}`);
  });

  await page.locator(".cm-content").click();
  await page.keyboard.type("X");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  const dirty = await measure(page);
  const dirtyStage1 = await stage1ChromeMetrics(page);
  const dirtyTab = dirty.tabs.find((tab) => tab.cls.includes("is-dirty"))!;
  const dirtyStage1Tab = dirtyStage1.tabs.find((tab) => tab.cls.includes("is-dirty"))!;
  expect(dirtyTab.cls).toContain("is-dirty");
  expect(dirtyTab.width, "dirty 应比 Stage 1 窄 8px（多扣 tab-open gap 2px）").toBeCloseTo(
    dirtyStage1Tab.width - 8,
    1,
  );
  expect(dirtyTab.minWidth, "dirty 下限 = 54px + 2.5em").toBeCloseTo(54 + 2.5 * dirtyTab.fontSize, 1);
  expectInsideTab(dirtyTab, "dirty");
  expect(dirtyTab.dirtyVisible).toBe(true);
  expect(dirtyTab.dirtyRight!, "dirty 点应压在 name 左侧").toBeLessThanOrEqual(dirtyTab.nameLeft + 0.5);

  await page.locator(".tab-open", { hasText: NAMES[0] }).click();
  await openExternal(page, EXTERNAL_SHORT_PATH);
  await expect(page.locator(".tab.is-active .tab-open")).toHaveAttribute("aria-label", /vault 外只读/);
  const lock = await measure(page);
  const lockStage1 = await stage1ChromeMetrics(page);
  const lockTab = lock.tabs.find((tab) => tab.cls.includes("is-readonly"))!;
  const lockStage1Tab = lockStage1.tabs.find((tab) => tab.cls.includes("is-readonly"))!;
  expect(lockTab.cls).toContain("is-readonly");
  expect(lockTab.lockVisible).toBe(true);
  expect(lockTab.width, "lock 应比 Stage 1 窄 8px（多扣 tab-open gap 2px）").toBeCloseTo(
    lockStage1Tab.width - 8,
    1,
  );
  expect(lockTab.minWidth, "lock 下限 = 58px + 2.5em").toBeCloseTo(58 + 2.5 * lockTab.fontSize, 1);
  expectInsideTab(lockTab, "lock");
});

test("空间不足：收缩不低于 Stage 2 下限，长名 ellipsis / close / dirty / lock 完整可见", async ({ page }) => {
  await boot(page);
  await openTabs(page, 12);
  await page.locator(".cm-content").click();
  await page.keyboard.type("X");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  await page.locator(".tab-open", { hasText: NAMES[0] }).click();
  await openExternal(page);

  const metrics = await measure(page);
  expect(metrics.scrollWidth, "12 个长名标签在 Stage 2 下应溢出").toBeGreaterThan(metrics.clientWidth);
  const natural = await naturalMetrics(page);
  expect(metrics.tabs[0].width + 20, "空间不足时必须真的收缩（不是只靠 min-width 兜住）").toBeLessThan(
    natural.tabs[0].width,
  );
  for (const [index, tab] of metrics.tabs.entries()) {
    const expected =
      (tab.cls.includes("is-dirty") ? 54 : tab.cls.includes("is-readonly") ? 58 : 43) + 2.5 * tab.fontSize;
    expect(tab.minWidth, `tab ${index} min-width`).toBeCloseTo(expected, 1);
    expect(tab.width, `tab ${index} 不得低于状态下限`).toBeGreaterThanOrEqual(expected - 0.5);
    expectInsideTab(tab, `tab ${index}`);
  }
  const dirty = metrics.tabs.find((tab) => tab.cls.includes("is-dirty"))!;
  expect(dirty.dirtyVisible).toBe(true);
  expect(dirty.dirtyRight!, `dirty 点应压在 name 左侧`).toBeLessThanOrEqual(dirty.nameLeft + 0.5);
  const lock = metrics.tabs.find((tab) => tab.cls.includes("is-readonly"))!;
  expect(lock.lockVisible).toBe(true);
  expect(lock.lockRight!, `lock 图标应压在 name 左侧`).toBeLessThanOrEqual(lock.nameLeft + 0.5);
  expectEllipsis(lock, "lock 长名");
  expectEllipsis(dirty, "dirty 长名");
});

test("容量边界：Stage 2 下 11 容纳、12 起溢出；14 仍有稳定溢出带，活跃项 reveal 不回归", async ({ page }) => {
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
    expect(metrics.tabs.every((tab) => tab.width >= tab.minWidth - 0.5), `${count} 个标签不得低于下限`).toBe(true);
  }
  expect(overflowAt[0], "10 个长名标签应在槽内收缩容纳").toBeLessThanOrEqual(0);
  expect(overflowAt[1], "Stage 2 收紧后 11 个也应容纳（Stage 1 时 11 个已溢出）").toBeLessThanOrEqual(0);
  expect(overflowAt[2], "12 个应开始溢出").toBeGreaterThan(0);
  expect(overflowAt[3], "14 个应留出稳定溢出带").toBeGreaterThan(24);
  expect(overflowAt[3], "14 个的溢出量应大于 12 个").toBeGreaterThan(overflowAt[2]);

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
    expect(tab.paddingLeft, "Command 槽位仍是 12px 左内边距").toBe(12);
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
  // Stage 2 的标签更窄：右 pane 6 个已能在槽内放下（Stage 1 时 6 个就溢出），因此开到 8 个
  // 才真正进入收缩 / 溢出态，判据仍有区分度。
  for (let i = 1; i < 9; i += 1) {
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
  expect(double[1].count, "右 pane 应开 8 个标签").toBe(8);
  expect(double[1].scrollWidth).toBeGreaterThan(double[1].clientWidth);
  double[1].widths.forEach((width, i) => expect(width).toBeGreaterThanOrEqual(double[1].minWidths[i] - 0.5));
  expect(await activeFullyVisible(page), "双 pane 下活跃标签应完整可见").toBe(true);
});

test("真实关闭点击：收缩态点 × 关闭的是那一个标签，剩余标签几何不重叠", async ({ page }) => {
  await boot(page);
  await openTabs(page, 12);
  const before = await measure(page);
  expect(before.scrollWidth).toBeGreaterThan(before.clientWidth);
  const target = before.tabs[4];
  expect(target.closeWidth, "前提：收缩态关闭钮仍有可点宽度").toBeGreaterThan(0);

  await page.locator(".tab").nth(4).locator(".tab-close").click();
  await expect(page.locator(".tab")).toHaveCount(11);
  await expect(page.locator(".tab-name", { hasText: NAMES[4] })).toHaveCount(0);

  const after = await measure(page);
  for (const [index, tab] of after.tabs.entries()) {
    expect(tab.width).toBeGreaterThanOrEqual(tab.minWidth - 0.5);
    expectInsideTab(tab, `关闭后 tab ${index}`);
  }
  // 关闭的是第 5 个：它原来的左右邻标签都还在。
  const names = await page.locator(".tab-name").allInnerTexts();
  expect(names).toContain(NAMES[3]);
  expect(names).toContain(NAMES[5]);
  expect(await activeFullyVisible(page), "关闭后活跃标签应完整可见").toBe(true);
});
