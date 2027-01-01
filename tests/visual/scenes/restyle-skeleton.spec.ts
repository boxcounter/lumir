import { expect, test } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:ui-design-system/应用骨架布局
// Guards: openspec:ui-design-system/产品名与版本号常显
// Guards: openspec:toc-outline/当前位置指示与标题提取
// Guards: openspec:multi-tabs/标签栏的显示与形态

// 应用骨架与信息落位（change restyle-ui-tokens-v1，tasks §4.1–§4.3；HP1 起 dock 预留列
// 移除——harness 面板归位 pane，骨架回到两列，change move-harness-to-pane-chat-frame）：
// 四区网格（标题栏 42 / 侧栏 236 + 正文 / modeline 25）、
// masthead 移除后的落位（vault 名 → 侧栏头、行数 → modeline 右；路径曾落 modeline 左，change
// slim-modeline-path-jan01 起删除，当前文件看选中态标签）、
// 标签迁入标题栏、产品标识块在 traffic 灯区内（系统按钮旁）。
//
// 判据全部是**几何读数与文本**（渲染盒宽高、网格轨道像素值、元素文本），不用「class 存在」。
// 本场景不新增像素基线（实现期禁止零碎基线动作，见 restyle-theme.spec.ts 的文件头说明）。

const DOC = `# 第一部分
正文段落。

## 甲小节
小节正文。
`;
const PLAIN = "没有标题的纯文本文档。\n";

const VAULT = {
  entries: [
    { path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "plain.md", kind: "file", size: PLAIN.length, mtime_ms: 0 },
  ],
  files: { "doc.md": DOC, "plain.md": PLAIN },
};

async function open(page: import("@playwright/test").Page, file: string, marker: string): Promise<void> {
  await page.goto("/");
  await page.locator(`.ft-row[title="${file}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

test("骨架几何：侧栏 236 / 标题栏 42 / modeline 25 / 两列网格 / 正文列 760 居中", async ({ page }) => {
  await stubTauri(page, VAULT);
  await open(page, "doc.md", "正文段落");

  const geo = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const root = getComputedStyle(document.documentElement);
    const shell = getComputedStyle(document.querySelector(".app-shell")!);
    const scroller = getComputedStyle(document.querySelector(".cm-scroller")!);
    return {
      token: {
        sidebar: root.getPropertyValue("--layout-sidebar-w").trim(),
        titlebar: root.getPropertyValue("--layout-titlebar-h").trim(),
        modeline: root.getPropertyValue("--layout-modeline-h").trim(),
        measure: root.getPropertyValue("--layout-doc-measure").trim(),
      },
      shellRows: shell.gridTemplateRows.split(" ").map((v) => Number.parseFloat(v)),
      shellCols: shell.gridTemplateColumns.split(" ").map((v) => Number.parseFloat(v)),
      scrollerCols: scroller.gridTemplateColumns.split(" ").map((v) => Number.parseFloat(v)),
      sidebarWidth: rect(".pane-filetree").width,
      titlebarHeight: rect(".titlebar").height,
      modelineHeight: rect(".modeline").height,
      contentWidth: rect(".cm-content").width,
      contentLeft: rect(".cm-content").left,
      paneLeft: rect(".pane-editor").left,
      paneRight: rect(".pane-editor").right,
    };
  });

  // 三档布局尺寸的单一来源是 token 层，读数与 token 逐项一致
  expect(geo.token).toEqual({ sidebar: "236px", titlebar: "42px", modeline: "25px", measure: "760px" });
  expect(geo.sidebarWidth).toBe(236);
  expect(geo.titlebarHeight).toBe(42);
  expect(geo.modelineHeight).toBe(25);
  // 网格轨道：行 = 标题栏 / 主行 / modeline；列 = 侧栏 / 正文——**两列**（HP1 起 dock
  // 预留列（原第三列零像素）随 dock 移除消失，token --layout-dock-w 已删）
  expect(geo.shellRows).toEqual([42, 800 - 42 - 25, 25]);
  expect(geo.shellCols.length).toBe(2);
  expect(geo.shellCols[0]).toBe(236);
  // 正文列 = 定值 760（框宽），两侧等分剩余空间 ⇒ 居中
  expect(geo.scrollerCols[1]).toBe(760);
  expect(geo.contentWidth).toBe(760);
  expect(Math.abs(geo.scrollerCols[0] - geo.scrollerCols[2])).toBeLessThanOrEqual(1);
  const leftGap = geo.contentLeft - geo.paneLeft;
  const rightGap = geo.paneRight - (geo.contentLeft + geo.contentWidth);
  expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(1);
});

test("信息落位：vault 名入侧栏头、路径入 modeline 左、行数语法编码入 modeline 右，masthead 不在场", async ({
  page,
}) => {
  await stubTauri(page, VAULT);
  await open(page, "doc.md", "正文段落");

  // masthead 的三个旧选择器一个都不剩（tasks §4.2 的「rg 零命中」在视图侧的对照）
  await expect(page.locator(".masthead, .masthead-vault, .masthead-file, .masthead-section")).toHaveCount(0);

  // vault 名在侧栏头（切换器入口形态不变：button + aria-haspopup）
  const vaultEntry = page.locator(".ft-vault");
  await expect(vaultEntry).toBeVisible();
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  expect(await vaultEntry.getAttribute("aria-haspopup")).toBe("listbox");

  // modeline 左段只留大纲指示段（change slim-modeline-path-jan01，Alex 2027-01-01）：路径段与
  // 「（未保存）」后缀都已删除。结构判据：左段恰好一个子元素且是 .modeline-section；全 modeline
  // 不出现文件名文本（反向必红：把路径段加回来，这两条都会红）。
  expect(
    await page.locator(".modeline-left").evaluate((el) => [...el.children].map((c) => c.className)),
  ).toEqual(["modeline-section"]);
  await expect(page.locator(".modeline")).not.toContainText("doc.md");
  // 前导「›」随路径段一并删除：它原是「路径 › 标题链」的分隔符。
  expect(
    await page.locator(".modeline-section").evaluate((el) => getComputedStyle(el, "::before").content),
  ).toBe("none");
  // 右段 meta 只显示总行数（派生自 doc.lines，断言与文档行数一致；语法 / 编码已删）
  await expect(page.locator(".modeline-right .modeline-meta")).toHaveText(/^\d+ 行$/);
  await expect(page.locator(".modeline-meta")).toHaveText(new RegExp(`^${DOC.split("\n").length} 行$`));
});

test("位置指示段迁到 modeline：有标题显示链接、无标题隐藏、点击开浮层", async ({ page }) => {
  await stubTauri(page, VAULT);
  await open(page, "doc.md", "正文段落");

  const indicator = page.locator(".modeline-section");
  await expect(indicator).toBeVisible();
  // 光标在文档首 → 第一行就是 H1，链路只有它自己（toc 语义不变，只换承载面）
  await expect(indicator).toHaveText("第一部分");
  // 指示段在 modeline **内**（不是浮在编辑器上方）
  expect(await page.locator(".modeline .modeline-section").count()).toBe(1);

  // 点击打开大纲浮层（原 masthead 指示段的同一交互）
  await indicator.click();
  await expect(page.locator(".lumir-toc")).toBeVisible();
  await expect(page.locator(".lumir-toc-item").first()).toHaveText("第一部分");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-toc")).toBeHidden();

  // 无标题文档：指示段收起（与旧承载面同一判据）
  await page.locator('.ft-row[title="plain.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("没有标题的纯文本文档");
  await expect(page.locator(".modeline-section")).toBeHidden();
});

test("标签迁入标题栏：打开文件后标签是标题栏的子节点，空态是 traffic 区（含标识块）+ 动作钮", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");

  // 空态：标签区隐藏，标题栏的可见子节点 = traffic 灯区（含产品标识块——HP1 移位进
  // traffic，系统按钮旁）+ 动作钮槽位（M303 起填入 harness 面板 toggle；harness 段槽位
  // hidden 长驻、不可见）。
  const emptyChildren = await page.locator(".titlebar").evaluate((bar) =>
    [...bar.children].filter((child) => (child as HTMLElement).offsetParent !== null).map((c) => c.className),
  );
  expect(emptyChildren).toEqual(["titlebar-traffic", "titlebar-action lumir-hp-toggle"]);
  // 标识块在 traffic 灯区内（与标签区 hidden 与否无关）
  await expect(page.locator(".titlebar-traffic .titlebar-identity")).toBeVisible();

  await open(page, "doc.md", "正文段落");
  // 打开文件后标签在场，且**在标题栏内**（不是自成一个网格行）
  await expect(page.locator(".titlebar .tabstrip .tab")).toHaveCount(1);
  const rows = await page.evaluate(() => {
    const shell = getComputedStyle(document.querySelector(".app-shell")!);
    const tabstrip = document.querySelector(".tabstrip")!;
    return {
      shellRows: shell.gridTemplateRows.split(" ").length,
      titlebarContainsTabstrip: document.querySelector(".titlebar")!.contains(tabstrip),
    };
  });
  // 四区骨架只有三行（旧实现的独立标签栏行已并入标题栏行）
  expect(rows.shellRows).toBe(3);
  expect(rows.titlebarContainsTabstrip).toBe(true);
});
