import { expect, test, type Page } from "@playwright/test";
import { configApplied, fileText, stubTauri, type VaultFixture } from "./tauri-stub";
import { expectNoCurrentDoc } from "./current-doc";
// Guards: openspec:multi-tabs/标签的关闭操作
// Guards: openspec:file-tree/在树中定位路径
// Guards: openspec:vault-workspace/外部文件所属 vault 的解析与切换
// Guards: openspec:ui-design-system/eink 降级规则

// 标签右键菜单（M254，change tab-strip-context-menu；M300 增定位项）。
//
// 为什么要有这个场景：
//   1. 菜单外框与当前行高亮分别判计算样式。
//   2. 四条关闭路径 + 脏标签的逐个确认是纯 DOM 行为，真机套件（场景 50）走的右键坐标注入
//      在本机有「取不到窗口截图」的前科（M244 / M249 / M251 同族），判定因此钉在 chromium 层，
//      真机那一侧只补「真实 WKWebView + 真实文件系统」的差异。
//   3. 一条最容易写错的时序：脏标签选「保存并关闭」时，动作钮的点击 MUST NOT 冒到浮条本体的
//      「点掉即关」监听上——否则批量关闭会在保存落地之前就停手（后面的标签不被关掉，用户看到的
//      是「我选了保存并关闭，可是后面那些没关」）。这一条只能在真实事件冒泡路径上验，见最后一个用例。
//   4. M300 的定位项（需求原话「在左栏中定位到此文件」；上屏 `Reveal in File Tree`，D322 上屏列
//      锁定 en）：它唯一的几何判据是「目标行完整落在左栏可视区」
//      ——真机套件没有滚动通道（scripts/acceptance/README.md 的「没有滚动动作」条），这条只能在
//      chromium 层量；用例见本文件末尾。
//
// 桩的边界：与 tree-menu.spec.ts 相同——文件级操作由 tauri-stub 做最小模拟，不过滤非法输入。

const ALPHA = "# Alpha 标题\n\nAlpha 的第一段。\n";
const BETA = "# Beta 标题\n\nBeta 的第一段。\n";
const GAMMA = "# Gamma 标题\n\nGamma 的第一段。\n";
const DELTA = "# Delta 标题\n\nDelta 的第一段。\n";

const VAULT: VaultFixture = {
  entries: [
    { path: "alpha.md", kind: "file", size: ALPHA.length, mtime_ms: 0 },
    { path: "beta.md", kind: "file", size: BETA.length, mtime_ms: 0 },
    { path: "gamma.md", kind: "file", size: GAMMA.length, mtime_ms: 0 },
    { path: "delta.md", kind: "file", size: DELTA.length, mtime_ms: 0 },
  ],
  files: { "alpha.md": ALPHA, "beta.md": BETA, "gamma.md": GAMMA, "delta.md": DELTA },
  links: {},
};

/** 按顺序开若干标签（change improve-file-open-harness-affordance-nov26 起普通点击 =
 *  当前标签就地打开，多标签现场一律 ⌘-点击）。 */
async function openTabs(page: Page, paths: string[]): Promise<void> {
  for (const path of paths) await page.locator(`.ft-row[title="${path}"]`).click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(paths.length);
  // 顺序 = 打开顺序：断言出来，后面「右侧」的判据才有确定的锚点。
  await expect(page.locator(".tab-name")).toHaveText(paths);
}

/** 右键某个标签并等菜单出现。 */
async function openTabMenu(page: Page, name: string): Promise<void> {
  await page.locator(".tab", { hasText: name }).click({ button: "right" });
  await expect(page.locator(".tab-menu")).toBeVisible();
}

/** 菜单项（按读屏名精确匹配——「Close」是「Close Other Tabs」「Close Tabs to the Right」的前缀，
 *  模糊匹配会一次命中三项，strict 模式直接报错）。 */
function menuItem(page: Page, label: string) {
  return page.getByRole("menuitem", { name: label, exact: true });
}

/** 把某个标签改脏（在编辑器里敲字）。调用方自己保证前台是它。 */
async function dirty(page: Page, text: string): Promise<void> {
  await page.locator(".cm-content").click();
  await page.keyboard.type(text);
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
}

/** 把某个 CSS 变量在当前主题下解析成计算值（不硬编码色值：token 换值时断言跟着走）。 */
async function resolveToken(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("div");
    probe.style.color = `var(${name})`;
    probe.style.backgroundColor = `var(${name})`;
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const out = `${style.backgroundColor}|${style.color}`;
    probe.remove();
    return out;
  }, token);
}

/** eink 作用域里的规则原文（CSSOM）。见 restyle-eink.spec.ts 规则⑧的说明：亚像素
 *  border-width 在 deviceScaleFactor=1 下会被向下取整到整数设备像素，计算值判不出
 *  1.4px 与 1px 的差别——判「共用皮肤那条规则同时写了两个类名」只能读原文。 */
function einkRuleTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const hits: string[] = [];
    for (const sheet of [...document.styleSheets]) {
      for (const rule of [...(sheet.cssRules ?? [])]) {
        const text = rule.cssText ?? "";
        if (text.includes('data-theme="eink"')) hits.push(text);
      }
    }
    return hits;
  });
}

test("右键标签：六项菜单在场、不改上下文、Esc 收起并归还焦点", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);
  // 前台是最后一个（gamma）：右键第一个标签时它不该变——「右键不改上下文」的判据
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");

  await openTabMenu(page, "alpha.md");
  const menu = page.locator(".tab-menu");
  await expect(menu).toHaveAttribute("role", "menu");
  await expect(menu).toHaveAttribute("aria-label", "标签操作");
  expect(await page.locator(".tab-menu .ft-menu-item").allTextContents()).toEqual([
    "Reveal in File Tree",
    "Pin Tab",
    "Close",
    "Close Other Tabs",
    "Close Tabs to the Right",
    "Close All Tabs",
  ]);
  // 打开即持焦点，游标落在首项（键盘路径不用先按一次 ↓）——M300 起首项是定位项
  await expect(menu).toBeFocused();
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText("Reveal in File Tree");
  await expect(menu).toHaveAttribute("aria-activedescendant", "tab-menu-item-0");
  // 只有语义类 `.tab-menu`：皮肤是 style.css 里 `.ft-menu, .tab-menu` 那一对选择器给出的，
  // 带上 `ft-menu` 会让两份菜单同时命中 `.ft-menu`（树菜单的断言因此变成 strict violation）。
  await expect(menu).toHaveClass(/tab-menu/);
  await expect(menu).not.toHaveClass(/ft-menu/);
  // 右键不改上下文：前台仍是 gamma，标签数不变
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");
  await expect(page.locator(".tab")).toHaveCount(3);

  await expect(menu).toHaveCSS("border-radius", "10px");
  await expect(menu).toHaveCSS("padding", "4px");
  await expect(menu).toHaveCSS("font-size", "13px");

  // 键盘游标走到第五项（Close Tabs to the Right；add-pinned-tabs-dec19 起第二项是 Pin Tab）：
  // 选中底色与首项不同（元素基线各留一张）
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText("Close Tabs to the Right");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveCSS("background-color", "rgb(232, 231, 225)");
  // 第五项（change close-all-tabs-nov21）：⌃N 再前进到末项，越界钳制；⌃P 回退一项
  await page.keyboard.press("Control+n");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText("Close All Tabs");
  await page.keyboard.press("Control+n");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText("Close All Tabs");
  await page.keyboard.press("Control+p");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText("Close Tabs to the Right");

  // Esc：菜单收起、不执行任何动作，焦点回到触发它的那个标签
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.locator(".tab")).toHaveCount(3);
  await expect(page.locator(".tab", { hasText: "alpha.md" }).locator(".tab-open")).toBeFocused();

  // 外部点击关闭：不执行动作、不抢焦点
  await openTabMenu(page, "alpha.md");
  await page.mouse.click(600, 400);
  await expect(menu).toBeHidden();
  await expect(page.locator(".tab")).toHaveCount(3);
});

test("Close：只关右键落在的那一条，其它标签与前台的落点都不受影响", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  // 前台保持 gamma（右键 beta、点关闭；被关掉的不是前台标签）
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close").click();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md", "gamma.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");
  // 焦点落回留下的那一条标签上（不是 body）
  await expect(page.locator(".tab.is-active .tab-open")).toBeFocused();
});

test("Close Other Tabs：只剩右键那一条（它成为前台，右键时它并不在前台）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText("alpha.md");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");
  await expect(page.locator(".cm-content")).toContainText("Alpha 的第一段");
});

test("Close Tabs to the Right：只关右侧，左侧与锚点都留下", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md", "delta.md"]);
  // 把前台收回到最左：关闭目标是两个都不在前台的标签，落点因此可确定
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");

  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close Tabs to the Right").click();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md", "beta.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");

  // 边界：最右一条没有右侧——空动作，不报错、不弹提示
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close Tabs to the Right").click();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 脏标签的拦截（三条路径复用 M149 的既有确认流）
// ---------------------------------------------------------------------------

test("脏标签：确认流逐条弹、取消即停手（后面的标签一个都不关）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  // 把 beta 改脏（前台切回 beta 再敲字）
  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");

  // 「Close」命中脏标签本身：先确认，不直接关
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close").click();
  const confirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "保存并关闭" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "放弃修改并关闭" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "取消" })).toBeVisible();
  await expect(page.locator(".tab")).toHaveCount(3);
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".tab")).toHaveCount(3);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();

  // 批量路径：目标 = [beta(脏), gamma(干净)]——先弹 beta 的确认，此时 gamma 必须还在
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();
  const batchConfirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(batchConfirm).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator(".tab")).toHaveCount(3);
  // 取消 = 没答复 ⇒ 停手：beta 与尚未处理的 gamma 都留下
  await batchConfirm.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".tab")).toHaveCount(3);
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md", "beta.md", "gamma.md"]);

  // 再来一次，这次选「放弃修改并关闭」：beta 关掉之后批量继续，gamma（干净）也被关掉
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();
  await page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" }).getByRole("button", { name: "放弃修改并关闭" }).click();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText("alpha.md");
  // 放弃的是内存里的修改：磁盘上的 beta 仍是原文
  expect(await fileText(page, "beta.md")).not.toContain("BBB");
});

test("脏标签：已有确认在场时批量关闭干净停手（不静默挂起、不多弹一条确认）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  // 先让 beta 的关闭确认在场且**不答复**：走 ⌘W（与菜单无关的那条既有路径）。
  // sticky 浮条按设计常驻，这个前置状态完全合法（reviewer r1 P2-1 的触发条件）。
  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");
  await page.keyboard.press("Meta+w");
  const confirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toHaveCount(1);
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();

  // 批量路径的目标 = [beta(脏、确认已在场), gamma(干净)]。走到 beta 时 `toast()` 的 sticky
  // 去重命中旧浮条——修之前，本次调用的 onDismiss 不接上线，批量 promise 永远不 resolve
  //（后续标签不关、零反馈）。修的语义：去重命中就地报告「本次提问拿不到自己的答复」，
  // 批量在 beta 之前停手。
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();

  await expect(page.locator(".tab")).toHaveCount(3);
  // 确认浮条仍然只有一条：批量 MUST NOT 再弹第二条把答复挂到没人接的回调上。
  await expect(page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" })).toHaveCount(1);
  // 停手是稳定的：等一拍再读，标签数与浮条数都不变（合同面——不静默关掉 gamma、
  // 也不在屏幕上留第二条确认）。注：「promise 挂起」与「干净停手」在这一刻的可见状态
  // 相同（两者都什么都不做），可观测面判不开二者；能判的是上面两条合同。
  await page.waitForTimeout(1200);
  await expect(page.locator(".tab")).toHaveCount(3);
  await expect(page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" })).toHaveCount(1);

  // 既有的那条确认仍然可用（批量没有把它顶掉或改挂回调）：答「放弃修改并关闭」→ beta 关掉，
  // gamma 留下（批量早已停手，不会借这次答复继续）。
  await confirm.getByRole("button", { name: "放弃修改并关闭" }).click();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md", "gamma.md"]);
});

test("脏标签：点掉确认浮条同样停手（不算「默认放弃」）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();

  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();
  const confirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(confirm).toBeVisible();
  // 点浮条本体（不是任何动作钮）：浮条收起，标签一个都不关
  await confirm.click();
  await expect(page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" })).toHaveCount(0);
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();
});

test("脏标签：选「保存并关闭」后批量继续——动作钮的点击不被 onDismiss 抢先作废", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();

  // 目标 = [beta(脏), gamma(干净)]：beta 走保存并关闭，gamma 应当紧接着被关掉
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close Other Tabs").click();
  await page
    .locator(".lumir-toast", { hasText: "关闭后修改将丢失" })
    .getByRole("button", { name: "保存并关闭" })
    .click();

  // 保存落地 + beta 与 gamma 都被关掉（只剩 alpha）。
  // 若动作钮的点击冒到浮条本体的「点掉即关」监听上，批量动作会在保存落地之前就停手，
  // 这时 gamma 会留在标签栏上——这条断言就是那个形态的回归点。
  await expect(page.locator(".tab")).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator(".tab-name")).toHaveText("alpha.md");
  await expect.poll(() => fileText(page, "beta.md")).toContain("BBB");
});

test("M254：共用皮肤在 eink 档下同为选中底色 + 选中前景（标签菜单也吃这套规则）", async ({ page }) => {
  await stubTauri(page, { ...VAULT, config: { theme: "eink" } });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "eink");
  await openTabs(page, ["alpha.md", "beta.md"]);

  await openTabMenu(page, "alpha.md");
  const active = page.locator(".tab-menu .ft-menu-item.is-active");
  const selBg = (await resolveToken(page, "--sel")).split("|")[0];
  const selText = (await resolveToken(page, "--sel-text")).split("|")[1];
  await expect(active).toHaveCSS("background-color", selBg);
  await expect(active).toHaveCSS("color", selText);
  await expect(page.locator(".tab-menu")).toHaveCSS("border-top-width", "1px");
  // eink 规则⑧的**线宽**判据取 CSSOM 原文，不取计算值：chromium 在 deviceScaleFactor=1 下
  // 把亚像素 border-width 向下取整到整数设备像素（实测 1.4 / 1.6px 全算成 1px，见
  // restyle-eink.spec.ts 的规则⑧用例）——计算值判不出 1.4px 与 1px 的差别，只会给出假安全。
  // 这里要证的是「共用皮肤的那条 eink 规则把两个类名都写进了同一个选择器」（一份声明两个名字），
  // 因此判据落在那条规则的原文上。
  const shared = await einkRuleTexts(page);
  const borderRule = shared.find(
    (text) => text.includes("border-width: 1.4px") && text.includes(".tab-menu"),
  );
  expect(borderRule, `eink 线宽规则：${shared.join(" | ") || "未命中"}`).toBeDefined();
  expect(borderRule).toContain(".ft-menu");
  expect(borderRule).toContain(".tab-menu");
  const activeColorRule = shared.find(
    (text) => text.includes("--sel-text") && text.includes(".tab-menu-item.is-active"),
  );
  expect(activeColorRule, "eink 选中态前景规则").toBeDefined();
  expect(activeColorRule).toContain(".ft-menu-item.is-active");
  await page.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
// M300：定位项（标签菜单 → 左栏文件树）
//
// 判据为什么落在这里：真机套件**没有滚动通道**（scripts/acceptance/README.md 的「没有滚动动作，
// 也滚不动」条，M252 三轮探针实证），因此「目标行被滚进可视区」这条几何判据只有 chromium 层量得
// 出来；真机场景 69 只补「真实 WKWebView + 真实右键通道」的祖先展开那一段。
//
// 判据形态照 M238 的「活跃标签恒完整可见」（tests/visual/scenes/m149-tabs.spec.ts）：一律读**矩形
// 包含关系**，不读 class、也不读 scrollTop 数值（REVIEW.md 「断言等价于子串」条——class 断言看不出「展开对了
// 但没滚」，数值断言则把判据钉在实现的选择上）。读不到目标行一律 FAIL，不当成「无需滚动」（「读不到当成空」条）。
// ---------------------------------------------------------------------------

/** 目标行是否**完整**落在左栏可视区（`.tree-pane` 的 padding 盒）里；读不到行 = FAIL。 */
async function rowFullyVisible(page: Page, path: string): Promise<{ ok: boolean; detail: string }> {
  return page.evaluate((want) => {
    const pane = document.querySelector(".tree-pane") as HTMLElement | null;
    const li =
      [...document.querySelectorAll<HTMLElement>(".ft-item")].find((el) => el.dataset.path === want) ?? null;
    const row = li?.querySelector<HTMLElement>(".ft-row") ?? null;
    if (pane === null || row === null) {
      return { ok: false, detail: `读不到左栏或 ${want} 这一行（判 FAIL，不当作无需滚动）` };
    }
    const box = pane.getBoundingClientRect();
    const top = box.top + pane.clientTop;
    const bottom = top + pane.clientHeight;
    const rect = row.getBoundingClientRect();
    return {
      ok: rect.top >= top - 0.5 && rect.bottom <= bottom + 0.5,
      detail: `可视区=[${Math.round(top)},${Math.round(bottom)}] 目标行=[${Math.round(rect.top)},${Math.round(rect.bottom)}]`,
    };
  }, path);
}

/** 定位场景的 vault：40 个根级目录（排序上目录在文件之前、行高 25px ⇒ 光根列就 1000px）把后段的
 *  行挤出左栏；目标落在外层目录的两级子目录下，且**由会话恢复带出来**——本会话从没在树里展开过
 *  它所在的目录，树模型里那几行根本不在场（这正是定位最需要的形态，也是「先确认可达再动手」那一
 *  段的判据来源）。 */
function revealVault(): VaultFixture {
  const entries: unknown[] = [];
  const files: Record<string, string> = {};
  for (let i = 1; i <= 40; i += 1) {
    const dir = `d-${String(i).padStart(2, "0")}`;
    const text = `# ${dir}\n\n这一层用来把根列撑满。\n`;
    entries.push({ path: dir, kind: "dir", size: 0, mtime_ms: 0 });
    entries.push({ path: `${dir}/note.md`, kind: "file", size: text.length, mtime_ms: 0 });
    files[`${dir}/note.md`] = text;
  }
  const target = "d-40/deep/target.md";
  const targetText = "# 目标\n\n这一篇在两级子目录里。\n";
  entries.push({ path: "d-40/deep", kind: "dir", size: 0, mtime_ms: 0 });
  entries.push({ path: target, kind: "file", size: targetText.length, mtime_ms: 0 });
  files[target] = targetText;
  return {
    entries,
    files,
    links: {},
    // 两个标签：前台是根目录里的那一篇（它的行在树里是**折叠态**，因此树上没有当前行），
    // 右键落在深标签上——「定位不改上下文」因此有可判的锚点。
    sessions: {
      "fixture-vault": { tabs: ["d-01/note.md", target], active: "d-01/note.md" },
    },
  };
}

test("M300 定位项：展开祖先、目标行滚进左栏可视区并成为当前行，前台标签不变", async ({ page }) => {
  await stubTauri(page, revealVault());
  await page.goto("/");
  const target = "d-40/deep/target.md";
  const row = page.locator(`.ft-item[data-path="${target}"] > .ft-row`);

  // 起点：会话恢复出两个标签，前台是 d-01/note.md；树全折叠——深标签的那一行**根本不在场**
  await expect(page.locator(".tab-name")).toHaveText(["note.md", "target.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("note.md");
  await expect(row).toHaveCount(0);
  // 左栏确实溢出（否则「滚进可视区」这条在装得下的树上恒真，REVIEW.md 「读不到当成空」条）
  const overflow = await page.evaluate(() => {
    const pane = document.querySelector(".tree-pane") as HTMLElement;
    return { scrollHeight: pane.scrollHeight, clientHeight: pane.clientHeight };
  });
  expect(overflow.scrollHeight).toBeGreaterThan(overflow.clientHeight);
  // 反向对照：同一读数口径在「存在但在可视区之外」的行上必须给出 false——根列末行 d-40 只是被
  // 裁掉（不是没渲染），它证明这条包含判据有区分度，而不是恒真。
  const offscreen = await rowFullyVisible(page, "d-40");
  expect(offscreen.ok, `反向对照（应判 false）：${offscreen.detail}`).toBe(false);

  await openTabMenu(page, "target.md");
  // 上屏文案是英文（D322 上屏列锁定 en，Alex 2026-10-01 裁决：菜单内语言统一）
  await menuItem(page, "Reveal in File Tree").click();

  // 祖先逐级展开：两级目录行都在场，目标行在场
  await expect(page.locator('.ft-row[title="d-40/deep"]')).toHaveCount(1);
  await expect(row).toHaveCount(1);
  // 目标行完整落在左栏可视区里（这一条就是「滚进视口」的判据）
  const visible = await rowFullyVisible(page, target);
  expect(visible.ok, visible.detail).toBe(true);
  // 当前行标记落在目标行上，且**只有**它带这个标记（前台文档是另一篇：定位把当前行带到被定位的
  // 那一行，multi-tabs「文件树联动与空态」把这条例外写成了规格）
  await expect(page.locator(".ft-row.is-current")).toHaveCount(1);
  await expect(row).toHaveClass(/is-current/);
  await expect(row).toHaveAttribute("aria-current", "true");
  // 定位不改上下文：前台仍是 note.md，两个标签都还在
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("note.md");
  await expect(page.locator(".tab")).toHaveCount(2);
  // 菜单已收起（定位不是模态动作）
  await expect(page.locator(".tab-menu")).toBeHidden();
});

// ---------------------------------------------------------------------------
// change external-vault-tab-navigation-dec06：vault 外只读标签的右键切换与定位
//
// 判据分工：纯匹配逻辑（最长根 / 无归属 / 当前 vault）在 tests/unit/vault-switcher.test.ts；
// 标签菜单项与动作派发在 tests/unit/tab-menu.test.ts / tabs.test.ts。这里钉真实 DOM 链路：
// 右键不改上下文 → 外部标签首项不是普通定位 → 切换成功后目标 vault 的树里出现并高亮目标行；
// 无注册归属只给提示、不切走；dirty 时复用既有三出口守卫，取消不切换。
// ---------------------------------------------------------------------------

const EXTERNAL_VAULT_ROOT = "/Users/alex/lumir-external-vault";
const EXTERNAL_DRAFT = "# 外部草稿\n\nEXTERNAL-NAV-DRAFT\n";
const EXTERNAL_DRAFT_PATH = `${EXTERNAL_VAULT_ROOT}/notes/draft.md`;
const SWITCH_REVEAL_LABEL = "Switch to Its Vault and Reveal…";

/** 第二个已注册 vault 的 fixture：目标文件在 `notes/` 下，切换后由 reveal 展开。 */
function externalVaultFixture(): VaultFixture {
  const targetText = "# 外部所属 vault\n\nEXTERNAL-VAULT-TARGET\n";
  return {
    ...VAULT,
    externalFiles: { [EXTERNAL_DRAFT_PATH]: EXTERNAL_DRAFT },
    vaults: [
      {
        id: "fixture-vault",
        path: "/Users/alex/demo-vault",
        name: "demo-vault",
        available: true,
        last_opened_at: null,
        tab_count: 0,
      },
      {
        id: "other-vault",
        path: EXTERNAL_VAULT_ROOT,
        name: "lumir-external-vault",
        available: true,
        last_opened_at: 1,
        tab_count: 0,
      },
    ],
    switchTo: {
      root: EXTERNAL_VAULT_ROOT,
      vault_id: "other-vault",
      entries: [
        { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
        { path: "notes/draft.md", kind: "file", size: targetText.length, mtime_ms: 0 },
      ],
      files: { "notes/draft.md": targetText },
      links: {},
    },
  };
}

test("vault 外只读标签：右键不改上下文、首项是切换并定位（不是普通 Reveal）、悬停带原因", async ({ page }) => {
  await stubTauri(page, externalVaultFixture());
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, EXTERNAL_DRAFT_PATH);
  // 右键前把前台收回内部标签：外部标签的菜单项不能因为「它正好是前台」才正确
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");

  const externalTab = page.locator(".tab", { hasText: "draft.md" });
  await expect(externalTab).toHaveCount(1);
  await expect(externalTab.locator(".tab-open")).toHaveAttribute(
    "title",
    `${EXTERNAL_DRAFT_PATH} — 文件不在当前 vault，因此只读`,
  );
  // 读屏名不因悬停原因改变（D579 原语义）
  await expect(externalTab.locator(".tab-open")).toHaveAttribute(
    "aria-label",
    "draft.md（vault 外只读）",
  );

  await openTabMenu(page, "draft.md");
  const labels = await page.locator(".tab-menu .ft-menu-item").allTextContents();
  expect(labels[0]).toBe(SWITCH_REVEAL_LABEL);
  expect(labels).not.toContain("Reveal in File Tree");
  // pin 项：可见不隐藏，但禁用（节点 1 P1）；点它不关菜单、不产生 pin 图标
  await expect(menuItem(page, "Pin Tab")).toBeDisabled();
  expect(labels.slice(1)).toEqual([
    "Pin Tab",
    "Close",
    "Close Other Tabs",
    "Close Tabs to the Right",
    "Close All Tabs",
  ]);
  // 右键不改上下文：前台仍是 alpha，外部标签没有被激活
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");
  await expect(page.locator(".tab-menu .ft-menu-item.is-active")).toHaveText(SWITCH_REVEAL_LABEL);
  await page.keyboard.press("Escape");
});

test("vault 外只读标签：切换成功后目标 vault 的树里出现并高亮目标行，旧标签全部作废", async ({ page }) => {
  await stubTauri(page, externalVaultFixture());
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, EXTERNAL_DRAFT_PATH);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("draft.md");

  await openTabMenu(page, "draft.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  // 切换成功：树头部点名目标 vault
  await expect(page.locator(".ft-vault-name")).toHaveText("lumir-external-vault");
  // 目标行由 reveal 展开 ancestors（notes 目录）并成为当前行
  const targetRow = page.locator('.ft-item[data-path="notes/draft.md"] > .ft-row');
  await expect(targetRow).toBeVisible();
  await expect(targetRow).toHaveClass(/is-current/);
  await expect(targetRow).toHaveAttribute("aria-current", "true");
  // 外部标签与内部标签都随整窗上下文替换作废（外部标签 MUST NOT 跨 vault 保留）；切换后目标文件
  // 在目标 vault 里以普通标签打开并成为前台（change open-file-on-vault-reveal-dec14）
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("draft.md");
  await expect(page.locator(".tab.is-readonly")).toHaveCount(0);
  // 菜单已收起
  await expect(page.locator(".tab-menu")).toBeHidden();
});

test("vault 外只读标签：目标 vault 打开失败时不切换、不定位", async ({ page }) => {
  const fixture = externalVaultFixture();
  // 注册行仍指向目标 vault（所以归属解析成功），但后端打开路径与注册路径不一致 ⇒ 打开失败。
  // 判据：当前 vault / 外部标签保留，目标行没有因为「先定位再切换」的错误顺序而出现在当前树。
  fixture.switchTo = { ...fixture.switchTo!, root: "/Users/alex/missing-vault" };
  await stubTauri(page, fixture);
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, EXTERNAL_DRAFT_PATH);

  await openTabMenu(page, "draft.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  await expect(page.locator(".lumir-toast")).toBeVisible();
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  await expect(page.locator(".tab", { hasText: "draft.md" })).toHaveCount(1);
  // 目标文件属于另一个 vault，当前树里本来就没有它；关键是失败后也 MUST NOT 被定位进来
  await expect(page.locator('.ft-item[data-path="notes/draft.md"]')).toHaveCount(0);
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
});

test("vault 外只读标签：/tmp 与 /private/tmp 别名按后端 canonical 路径解析归属", async ({ page }) => {
  // 真机 r1 的失败现场：用户输入 `/tmp/...`，注册表存 canonicalize 后的 `/private/tmp/...`。
  // 前端 MUST 用 `fs_read_external` 返回的 `path` 解析归属；`session.path` 仍保留输入原样
  // （标签悬停仍显示用户看到的路径），两者不得合并。
  const typed = "/tmp/lumir-external-alias/notes/draft.md";
  const canonicalRoot = "/private/tmp/lumir-external-alias";
  const canonical = `${canonicalRoot}/notes/draft.md`;
  const targetText = "# 别名 vault\n\nEXTERNAL-ALIAS-TARGET\n";
  await stubTauri(page, {
    ...VAULT,
    externalFiles: { [typed]: EXTERNAL_DRAFT, [canonical]: EXTERNAL_DRAFT },
    externalCanonicalPaths: { [typed]: canonical },
    vaults: [
      {
        id: "fixture-vault",
        path: "/Users/alex/demo-vault",
        name: "demo-vault",
        available: true,
        last_opened_at: null,
        tab_count: 0,
      },
      {
        id: "alias-vault",
        path: canonicalRoot,
        name: "lumir-external-alias",
        available: true,
        last_opened_at: 1,
        tab_count: 0,
      },
    ],
    switchTo: {
      root: canonicalRoot,
      vault_id: "alias-vault",
      entries: [
        { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
        { path: "notes/draft.md", kind: "file", size: targetText.length, mtime_ms: 0 },
      ],
      files: { "notes/draft.md": targetText },
      links: {},
    },
  });
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, typed);

  // 会话身份仍是用户输入的路径：悬停提示不被 canonical 路径改写
  await expect(page.locator(".tab", { hasText: "draft.md" }).locator(".tab-open")).toHaveAttribute(
    "title",
    `${typed} — 文件不在当前 vault，因此只读`,
  );

  // 别名写法重复打开同一个文件：去重到既有标签（不产生第二个外部标签，标题仍是输入的原样路径）
  await openExternalTab(page, canonical);
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab", { hasText: "draft.md" }).locator(".tab-open")).toHaveAttribute(
    "title",
    `${typed} — 文件不在当前 vault，因此只读`,
  );

  await openTabMenu(page, "draft.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  // canonical 路径命中已注册的 `/private/tmp/...` 根：切换并定位，而不是 D1117
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  await expect(page.locator(".ft-vault-name")).toHaveText("lumir-external-alias");
  const targetRow = page.locator('.ft-item[data-path="notes/draft.md"] > .ft-row');
  await expect(targetRow).toBeVisible();
  await expect(targetRow).toHaveClass(/is-current/);
});

test("vault 外只读标签：文件不属于任何已注册 vault 时只给提示，不切走、不新增注册项", async ({ page }) => {
  const unregistered = "/tmp/lumir-verify/unregistered.md";
  await stubTauri(page, {
    ...VAULT,
    externalFiles: { [unregistered]: "# 未注册\n\nUNREGISTERED-NAV\n" },
  });
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, unregistered);

  await openTabMenu(page, "unregistered.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  await expect(page.locator(".lumir-toast")).toContainText("这个文件不在任何已注册的 vault 中");
  // 现场保留：仍停在原 vault，外部标签还在
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  await expect(page.locator(".tab", { hasText: "unregistered.md" })).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("unregistered.md");
});

test("vault 外只读标签：缺 canonical 时不激活无路径占位会话，菜单 fail closed 不按原始 /tmp 路径猜归属", async ({ page }) => {
  // 两条独立评审 P2 的回归，共用「后端应答缺 canonical path」这一个现场：
  //   1. 打开外部文件时，去重链 MUST NOT 拿 undefined 调 `sessionForPath`——那会命中编辑器
  //      恒有的 pathless 占位会话，把它错当成「同一文件」激活，目标外部标签根本不创建；
  //   2. 缺映射时归属解析 MUST 退回失败（D1117），MUST NOT 用 `session.path` 的原样输入
  //      猜归属（spec「MUST NOT 用用户输入的原样路径」）。原始 `/tmp` 路径在这里**真的
  //      命中**一条诱饵注册根：fallback 若还在，它会切过去（反向必红）。
  const typed = "/tmp/lumir-external-alias/notes/draft.md";
  const rawRoot = "/tmp/lumir-external-alias";
  const canonicalRoot = "/private/tmp/lumir-external-alias";
  const canonical = `${canonicalRoot}/notes/draft.md`;
  const decoyText = "# 原始路径的诱饵 vault\n\nRAW-FALLBACK-DECOY\n";
  await stubTauri(page, {
    ...VAULT,
    // `/tmp` 与 `/private/tmp` 是同一个文件（macOS 软链）：两种拼写都能读到。
    externalFiles: { [typed]: EXTERNAL_DRAFT, [canonical]: EXTERNAL_DRAFT },
    // 应答缺 `path`（后端异常）：装配层因此没有该会话的 canonical 映射。
    externalCanonicalPathMissing: [typed],
    vaults: [
      {
        id: "fixture-vault",
        path: "/Users/alex/demo-vault",
        name: "demo-vault",
        available: true,
        last_opened_at: null,
        tab_count: 0,
      },
      // 有映射时真正的归属（canonical 根）。
      {
        id: "alias-vault",
        path: canonicalRoot,
        name: "lumir-external-alias",
        available: true,
        last_opened_at: 1,
        tab_count: 0,
      },
      // **诱饵**：真实注册表只存 canonicalize 后的根，这一行刻意写原始 `/tmp` 拼写，用来让
      // 「缺映射时按原始路径猜归属」的老实现真的命中并切换——否则 fallback 只会得到
      // unregistered，修前修后同绿，回归没有区分度。
      {
        id: "raw-alias-decoy",
        path: rawRoot,
        name: "lumir-external-raw-decoy",
        available: true,
        last_opened_at: 0,
        tab_count: 0,
      },
    ],
    switchTo: {
      root: rawRoot,
      vault_id: "raw-alias-decoy",
      entries: [
        { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
        { path: "notes/draft.md", kind: "file", size: decoyText.length, mtime_ms: 0 },
      ],
      files: { "notes/draft.md": decoyText },
      links: {},
    },
  });
  await page.goto("/");
  // 现场必须是真实的无路径会话：空工作区就是编辑器的 pathless 占位会话（不先开任何文件）。
  await expect(page.locator(".tab")).toHaveCount(0);
  await expect(page.locator(".pane-empty-workspace")).toBeVisible();
  await openExternalTab(page, typed);
  // 目标外部标签正常创建并成为前台；占位会话没有被误激活成「同一文件」。
  await expect(page.locator(".tab", { hasText: "draft.md" })).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("draft.md");
  await expect(page.locator(".pane-empty-workspace")).toBeHidden();

  await openTabMenu(page, "draft.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  // fail closed：只给无归属提示（D1117）；不切到诱饵 vault、不给任何定位。
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await expect(page.locator(".lumir-toast")).toContainText("这个文件不在任何已注册的 vault 中");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  await expect(page.locator(".tab", { hasText: "draft.md" })).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("draft.md");
  await expect(page.locator('.ft-item[data-path="notes/draft.md"]')).toHaveCount(0);
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
  const invokes = await page.evaluate(
    () => (window as unknown as { __invokes: string[] }).__invokes,
  );
  expect(invokes).not.toContain("vault_open_path");
});

test("vault 外只读标签：dirty 时复用既有三出口守卫，取消不切换", async ({ page }) => {
  await stubTauri(page, externalVaultFixture());
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await dirty(page, "NAV-DIRTY");
  await openExternalTab(page, EXTERNAL_DRAFT_PATH);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("draft.md");

  await openTabMenu(page, "draft.md");
  await menuItem(page, SWITCH_REVEAL_LABEL).click();

  // 既有 dirty 拦截：点名当前 vault 与脏标签数，三条出口齐全
  const guard = page.locator(".lumir-toast", { hasText: "切换会丢弃这些修改" });
  await expect(guard).toBeVisible();
  await expect(guard.getByRole("button", { name: "保存并切换" })).toBeVisible();
  await expect(guard.getByRole("button", { name: "放弃修改并切换" })).toBeVisible();
  // 取消：不切换、不定位，现场原样（仍停在当前 vault，外部标签与脏内部标签都在）
  await guard.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  await expect(page.locator(".tab", { hasText: "draft.md" })).toHaveCount(1);
  await expect(page.locator(".tab", { hasText: "alpha.md" }).locator(".tab-dirty")).toBeVisible();
  await expect(page.locator(".lumir-toast", { hasText: "切换会丢弃这些修改" })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// change close-all-tabs-nov21：「关闭全部标签」
//
// 判据分工：
//   - 单测（tests/unit/tabs.test.ts / tab-menu.test.ts）钉目标集合、顺序与停手；
//   - 这里钉**真实事件链的端到端落点**：确认浮条逐条弹、取消 / 放弃 / 保存的三种收场、
//     关闭后的焦点与空态布局、以及「作用域 = 右键所在 pane」。
//
// 脏标签的确认复用 M149 的 sticky 浮条（D92 / D93.x），本文件不新增确认 UI 的形态断言。
// ---------------------------------------------------------------------------

const EXTERNAL_CLOSE_ALL_PATH = "/tmp/lumir-verify/close-all-draft.md";
const EXTERNAL_CLOSE_ALL_DOC = "# 外部草稿\n\nEXTERNAL-CLOSE-ALL\n";
const CLOSE_ALL_PIC = "pic.png";

/** 关闭全部标签的 fixture：在共用 VAULT 上补一张图与一条 vault 外可读文本。 */
function closeAllVault(config?: VaultFixture["config"]): VaultFixture {
  return {
    entries: [...VAULT.entries, { path: CLOSE_ALL_PIC, kind: "file", size: 69, mtime_ms: 0 }],
    files: { ...VAULT.files, [CLOSE_ALL_PIC]: "" },
    externalFiles: { [EXTERNAL_CLOSE_ALL_PATH]: EXTERNAL_CLOSE_ALL_DOC },
    links: {},
    ...(config === undefined ? {} : { config }),
  };
}

/** 经快速打开开一个 vault 外只读标签（真实按键路径，不调内部钩子）。 */
async function openExternalTab(page: Page, path: string): Promise<void> {
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.keyboard.type(path);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
}

/** 真实 `document.activeElement` 归属（review r1 P2-1 的判据）：焦点必须落在目标 pane 的编辑器
 *  正文上，MUST NOT 是 `BODY`。读 activeElement 而不是只读 locator 的 `toBeFocused`——后者
 *  的失败信息说不出「焦点掉回 body」这个事实，正是本 finding 要防的假绿。 */
async function expectEditorActive(page: Page, paneIndex = 0): Promise<void> {
  const info = await page.evaluate((index) => {
    const pane = document.querySelectorAll(".editor-pane")[index] ?? null;
    const active = document.activeElement as HTMLElement | null;
    return {
      tag: active?.tagName ?? "null",
      cls: typeof active?.className === "string" ? active.className : "",
      isContent: active !== null && active.classList.contains("cm-content"),
      inPane: pane !== null && active !== null && pane.contains(active),
    };
  }, paneIndex);
  expect(
    info.isContent && info.inPane,
    `activeElement 应为第 ${paneIndex} 个 pane 的 .cm-content，实测 ${info.tag}.${info.cls}（inPane=${info.inPane}）`,
  ).toBe(true);
}

/** 空工作区的焦点归属：目标 pane 的静态 tips region 是 activeElement（正文不是落点；
 *  焦点不掉回 body，也不为留焦点伪造按钮）。 */
async function expectEmptyWorkspaceActive(page: Page, paneIndex = 0): Promise<void> {
  const info = await page.evaluate((index) => {
    const pane = document.querySelectorAll(".editor-pane")[index] ?? null;
    const active = document.activeElement as HTMLElement | null;
    return {
      tag: active?.tagName ?? "null",
      cls: typeof active?.className === "string" ? active.className : "",
      isEmptySurface: active !== null && active.classList.contains("pane-empty-workspace"),
      inPane: pane !== null && active !== null && pane.contains(active),
    };
  }, paneIndex);
  expect(
    info.isEmptySurface && info.inPane,
    `activeElement 应为第 ${paneIndex} 个 pane 的空工作区 region，实测 ${info.tag}.${info.cls}（inPane=${info.inPane}）`,
  ).toBe(true);
}

test("Close All Tabs：全 clean——本 pane 全部标签关闭、回到空态、焦点交给空工作区静态 region", async ({ page }) => {
  await stubTauri(page, closeAllVault());
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);
  const titlebar = page.locator(".titlebar");
  const before = await titlebar.boundingBox();
  const editorTopBefore = (await page.locator(".editor-pane").first().boundingBox())?.y ?? null;

  // 右键落在中间那一条（菜单作用域不是「当前标签」的证明：三条全关）
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close All Tabs").click();

  await expect(page.locator(".tab")).toHaveCount(0);
  await expect(page.locator(".tabstrip")).toBeHidden();
  await expectNoCurrentDoc(page);
  await expect(page.locator(".ft-row.is-current")).toHaveCount(0);
  // 空工作区：焦点交给静态 region，不落正文、不落 body（菜单关闭后键盘仍可用）
  await expectEmptyWorkspaceActive(page);
  // 布局：标签区在标题栏内，空态不占行高——标题栏与正文区顶边都不动
  const after = await titlebar.boundingBox();
  expect(after?.height, "标题栏高度不因关完标签而变化").toBe(before?.height);
  const editorTopAfter = (await page.locator(".editor-pane").first().boundingBox())?.y ?? null;
  expect(editorTopAfter, "正文区顶边不因关完标签而移动").toBe(editorTopBefore);
});

test("Close All Tabs：多个 dirty——逐个弹既有确认；取消停手不回滚、放弃与保存后继续到关完", async ({ page }) => {
  await stubTauri(page, closeAllVault());
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");
  await page.locator(".tab-open", { hasText: "gamma.md" }).click();
  await dirty(page, "GGG");

  // 右键 alpha（clean）：它先关掉（已成功的不回滚），然后停在 beta 的确认上
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close All Tabs").click();
  const betaConfirm = page.locator(".lumir-toast", { hasText: "「beta.md」有未保存修改" });
  await expect(betaConfirm).toHaveCount(1);
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab", { hasText: "alpha.md" })).toHaveCount(0);
  await expect(page.locator(".tab", { hasText: "gamma.md" }).locator(".tab-dirty")).toBeVisible();

  // 取消 = 停手：beta 与尚未处理的 gamma 都留下，脏内容不动
  await betaConfirm.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md", "gamma.md"]);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();
  // review r1 P2-1：确认浮条的动作钮随答复从 DOM 移除，停手后焦点必须回到前台编辑器
  // （前台是 gamma），MUST NOT 留在 BODY。断言读真实 activeElement，不只数 focusEditor 调用。
  await expectEditorActive(page);
  await expect(page.locator(".cm-content")).toContainText("GGG");

  // 再来：放弃 beta → 紧接着轮到 gamma（同一时刻只有一条确认，不并排两条）
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close All Tabs").click();
  await page
    .locator(".lumir-toast", { hasText: "「beta.md」有未保存修改" })
    .getByRole("button", { name: "放弃修改并关闭" })
    .click();
  const gammaConfirm = page.locator(".lumir-toast", { hasText: "「gamma.md」有未保存修改" });
  await expect(gammaConfirm).toHaveCount(1);
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
  await gammaConfirm.getByRole("button", { name: "保存并关闭" }).click();

  await expect(page.locator(".tab")).toHaveCount(0, { timeout: 10000 });
  // 全关完 = 空工作区：焦点落静态 region，不落正文 / body。
  await expectEmptyWorkspaceActive(page);
  // 放弃 ≠ 写盘；保存才落盘
  expect(await fileText(page, "beta.md")).toBe(BETA);
  await expect.poll(() => fileText(page, "gamma.md")).toContain("GGG");
});

test("Close All Tabs：点掉确认浮条同样停手——焦点回前台编辑器，剩余标签与脏内容不动", async ({ page }) => {
  await stubTauri(page, closeAllVault());
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");
  await page.locator(".tab-open", { hasText: "gamma.md" }).click();
  await dirty(page, "GGG");

  // 右键 alpha（clean）→ 它先关掉，停在 beta 的确认上；点浮条本体（不是任何动作钮）= 没答复
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close All Tabs").click();
  const confirm = page.locator(".lumir-toast", { hasText: "「beta.md」有未保存修改" });
  await expect(confirm).toHaveCount(1);
  await confirm.click();
  await expect(page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" })).toHaveCount(0);

  await expect(page.locator(".tab-name")).toHaveText(["beta.md", "gamma.md"]);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();
  // P2-1 判据：dismiss 与「取消」同一条停手路径，焦点同样必须回到前台编辑器（gamma）
  await expectEditorActive(page);
  await expect(page.locator(".cm-content")).toContainText("GGG");
});

test("Close All Tabs：保存冲突停手——焦点回编辑器、冲突浮条可见、内存修改未丢", async ({ page }) => {
  const vault = closeAllVault();
  await stubTauri(page, {
    ...vault,
    failures: {
      document_save: { code: "document_conflict", message: "文件已被外部修改，请先协调冲突" },
    },
  });
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");

  // 右键 alpha（clean）→ 它先关掉，停在 beta 的确认上；选「保存并关闭」而保存报冲突
  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close All Tabs").click();
  await page
    .locator(".lumir-toast", { hasText: "「beta.md」有未保存修改" })
    .getByRole("button", { name: "保存并关闭" })
    .click();

  // 保存未闭环 ⇒ 该标签不关、批量停手；既有冲突浮条（D41 + 两个出口）在场
  const conflict = page.locator(".lumir-toast", { hasText: "保存冲突" });
  await expect(conflict).toHaveCount(1);
  await expect(conflict.getByRole("button", { name: "强制覆盖保存" })).toBeVisible();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md"]);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("BBB");
  // P2-1 判据：冲突浮条是非模态提示（既有合同：它不夺焦）——焦点回编辑器正文，不是 BODY
  await expectEditorActive(page);
});

test("Close All Tabs：写失败停手——焦点回编辑器、错误浮条点名文档、内存修改未丢", async ({ page }) => {
  const vault = closeAllVault();
  await stubTauri(page, {
    ...vault,
    failures: {
      document_save: { code: "fs_write_failed", message: "磁盘写入失败" },
    },
  });
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);

  await page.locator(".tab-open", { hasText: "beta.md" }).click();
  await dirty(page, "BBB");

  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close All Tabs").click();
  await page
    .locator(".lumir-toast", { hasText: "「beta.md」有未保存修改" })
    .getByRole("button", { name: "保存并关闭" })
    .click();

  const failure = page.locator(".lumir-toast", { hasText: "「beta.md」保存失败" });
  await expect(failure).toHaveCount(1);
  await expect(failure).toContainText("磁盘写入失败");
  await expect(page.locator(".tab-name")).toHaveText(["beta.md"]);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("BBB");
  // P2-1 判据：写失败同样停在「保存未闭环」这一格，焦点回编辑器正文
  await expectEditorActive(page);
});

test("Close All Tabs：vault 外只读与图片会话沿用既有 closeTab 语义（不弹确认、一次关完）", async ({ page }) => {
  await stubTauri(page, closeAllVault());
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openExternalTab(page, EXTERNAL_CLOSE_ALL_PATH);
  await expect(
    page.locator(".tab", { hasText: "close-all-draft.md" }).locator(".tab-readonly"),
  ).toHaveCount(1);
  await page.locator(`.ft-row[title="${CLOSE_ALL_PIC}"]`).click();
  await expect(page.locator(".image-viewer")).toBeVisible();
  await expect(page.locator(".tab")).toHaveCount(3);

  await openTabMenu(page, "alpha.md");
  await menuItem(page, "Close All Tabs").click();

  await expect(page.locator(".tab")).toHaveCount(0);
  // 只读 / 图片会话恒无未保存内容：MUST NOT 弹 D92 的确认
  await expect(page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" })).toHaveCount(0);
  await expectNoCurrentDoc(page);
});

test("Close All Tabs：作用域是右键所在 pane 的标签条——另一个 pane 的标签不动", async ({ page }) => {
  await stubTauri(page, closeAllVault({ keys: { F2: "pane.split" } }));
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);
  await configApplied(page);
  await page.keyboard.press("F2");

  const strips = page.locator(".tabstrip");
  await expect(strips).toHaveCount(2);
  // 右 pane 开 gamma / delta（树单击落活跃 pane；分栏后焦点在右 pane）
  // 分栏后树单击落活跃 pane；两条都要留在右 pane（⌘-点击新开，普通点击会就地替换）。
  await page.locator('.ft-row[title="gamma.md"]').click({ modifiers: ["Meta"] });
  await page.locator('.ft-row[title="delta.md"]').click({ modifiers: ["Meta"] });
  await expect(strips.nth(1).locator(".tab-name")).toHaveText(["gamma.md", "delta.md"]);
  await expect(strips.nth(0).locator(".tab-name")).toHaveText(["alpha.md", "beta.md"]);

  // 右键右 pane 的 gamma → Close All Tabs：只关右 pane 的两条
  await strips.nth(1).locator(".tab", { hasText: "gamma.md" }).click({ button: "right" });
  await expect(page.locator(".tab-menu:not([hidden])")).toBeVisible();
  await menuItem(page, "Close All Tabs").click();

  await expect(strips.nth(1).locator(".tab")).toHaveCount(0);
  await expect(strips.nth(0).locator(".tab-name")).toHaveText(["alpha.md", "beta.md"]);
  // 右 pane 回到空工作区：焦点落它自己的静态 region，左 pane 不抢焦点
  await expectEmptyWorkspaceActive(page, 1);
});

test("Close All Tabs：双 pane 停手——焦点落在右键 pane 的编辑器，另一 pane 不动", async ({ page }) => {
  await stubTauri(page, closeAllVault({ keys: { F2: "pane.split" } }));
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);
  await configApplied(page);
  await page.keyboard.press("F2");

  const strips = page.locator(".tabstrip");
  // 分栏后树单击落活跃 pane；两条都要留在右 pane（⌘-点击新开，普通点击会就地替换）。
  await page.locator('.ft-row[title="gamma.md"]').click({ modifiers: ["Meta"] });
  await page.locator('.ft-row[title="delta.md"]').click({ modifiers: ["Meta"] });
  await expect(strips.nth(1).locator(".tab-name")).toHaveText(["gamma.md", "delta.md"]);

  // 把右 pane 的前台 delta 弄脏（右键 gamma → 目标顺序 [gamma(clean), delta(dirty)]）
  await page.locator(".editor-pane").nth(1).locator(".cm-content").click();
  await page.keyboard.type("DDD");
  await expect(strips.nth(1).locator(".tab.is-active .tab-dirty")).toBeVisible();

  await strips.nth(1).locator(".tab", { hasText: "gamma.md" }).click({ button: "right" });
  await expect(page.locator(".tab-menu:not([hidden])")).toBeVisible();
  await menuItem(page, "Close All Tabs").click();
  // gamma（clean）先关掉；停在 delta 的确认上，取消 = 停手
  await expect(strips.nth(1).locator(".tab-name")).toHaveText(["delta.md"]);
  await page
    .locator(".lumir-toast", { hasText: "「delta.md」有未保存修改" })
    .getByRole("button", { name: "取消" })
    .click();
  await expect(strips.nth(1).locator(".tab-name")).toHaveText(["delta.md"]);
  await expect(strips.nth(0).locator(".tab-name")).toHaveText(["alpha.md", "beta.md"]);
  // 停手焦点：右键所在 pane 的编辑器正文（delta 的内容），左 pane 不接管
  await expectEditorActive(page, 1);
  await expect(page.locator(".editor-pane").nth(1).locator(".cm-content")).toContainText("DDD");

  // 完成路径：再关一次并放弃 → 右 pane 清空，焦点落在右 pane 的空工作区静态 region
  await strips.nth(1).locator(".tab", { hasText: "delta.md" }).click({ button: "right" });
  await menuItem(page, "Close All Tabs").click();
  await page
    .locator(".lumir-toast", { hasText: "「delta.md」有未保存修改" })
    .getByRole("button", { name: "放弃修改并关闭" })
    .click();
  await expect(strips.nth(1).locator(".tab")).toHaveCount(0, { timeout: 10000 });
  await expect(strips.nth(0).locator(".tab-name")).toHaveText(["alpha.md", "beta.md"]);
  await expectEmptyWorkspaceActive(page, 1);
});

// ---------------------------------------------------------------------------
// pin 标签（change add-pinned-tabs-dec19）
// ---------------------------------------------------------------------------

/** 经右键菜单 pin / unpin 某个标签。 */
async function togglePinViaMenu(page: Page, name: string, label: "Pin Tab" | "Unpin Tab"): Promise<void> {
  await openTabMenu(page, name);
  await menuItem(page, label).click();
  await expect(page.locator(".tab-menu")).toBeHidden();
}

test("pin：右键 Pin Tab 后该标签固定在最左、带 pin 图标、不改前台；Unpin 回到打开顺序位置", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md"]);
  await togglePinViaMenu(page, "gamma.md", "Pin Tab");
  await expect(page.locator(".tab-name")).toHaveText(["gamma.md", "alpha.md", "beta.md"]);
  await expect(page.locator(".tab.is-pinned")).toHaveCount(1);
  await expect(page.locator(".tab.is-pinned .tab-pin svg")).toHaveCount(1);
  await expect(page.locator(".tab-pin")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".tab.is-pinned .tab-open")).toHaveAttribute("aria-label", "gamma.md （已固定）");
  // 菜单文案随状态切换
  await openTabMenu(page, "gamma.md");
  await expect(menuItem(page, "Unpin Tab")).toBeVisible();
  await page.keyboard.press("Escape");
  await togglePinViaMenu(page, "gamma.md", "Unpin Tab");
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md", "beta.md", "gamma.md"]);
  await expect(page.locator(".tab-pin")).toHaveCount(0);
});

test("pin：标签宽度规则与普通标签一致（同高、同 max-width、只多图标，仍显示完整文件名）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md"]);
  await togglePinViaMenu(page, "beta.md", "Pin Tab");
  const geo = await page.evaluate(() => {
    const read = (el: Element) => {
      const cs = getComputedStyle(el);
      return { height: el.getBoundingClientRect().height, maxWidth: cs.maxWidth, fontSize: cs.fontSize, minWidth: cs.minWidth };
    };
    const tabs = [...document.querySelectorAll(".tab")];
    return tabs.map(read);
  });
  // 显示顺序：beta（pin）在前
  expect(geo[0].height).toBe(geo[1].height);
  expect(geo[0].maxWidth).toBe(geo[1].maxWidth);
  expect(geo[0].fontSize).toBe(geo[1].fontSize);
  await expect(page.locator(".tab.is-pinned .tab-name")).toHaveText("beta.md");
  // pin 图标排在文件名之前
  const order = await page.evaluate(() =>
    [...document.querySelectorAll(".tab.is-pinned .tab-open > *")].map((el) => el.className),
  );
  expect(order.indexOf("tab-pin")).toBeLessThan(order.indexOf("tab-name"));
});

test("pin：批量关闭跳过 pin，显式 Close 照常关闭；全 pin 时批量项为空动作", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md", "beta.md", "gamma.md", "delta.md"]);
  await togglePinViaMenu(page, "beta.md", "Pin Tab");
  // 显示：beta | alpha gamma delta。Close Other Tabs 以 gamma 为目标：只关 alpha、delta
  await openTabMenu(page, "gamma.md");
  await menuItem(page, "Close Other Tabs").click();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md", "gamma.md"]);
  // Close All Tabs：pin 保留，前台落在 beta
  await openTabMenu(page, "gamma.md");
  await menuItem(page, "Close All Tabs").click();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md"]);
  await expect(page.locator(".tab.is-pinned")).toHaveCount(1);
  // 全 pin：Close Tabs to the Right / Close Other Tabs 为空动作
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close Other Tabs").click();
  await expect(page.locator(".tab")).toHaveCount(1);
  // 显式 Close 照常关闭 pin
  await openTabMenu(page, "beta.md");
  await menuItem(page, "Close").click();
  await expect(page.locator(".tab")).toHaveCount(0);
});

test("pin：前台是 pin 标签时单击文件树新开标签，pin 标签原地保留；非 pin 标签仍就地替换", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="alpha.md"]').click();
  await expect(page.locator(".tab-name")).toHaveText(["alpha.md"]);
  // 未 pin：普通单击就地替换
  await page.locator('.ft-row[title="beta.md"]').click();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md"]);
  await togglePinViaMenu(page, "beta.md", "Pin Tab");
  await page.locator('.ft-row[title="gamma.md"]').click();
  await expect(page.locator(".tab-name")).toHaveText(["beta.md", "gamma.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");
  await expect(page.locator(".tab.is-pinned .tab-name")).toHaveText("beta.md");
});

test("pin：vault 内标签的 Pin Tab 可用（vault 外只读标签的禁用态见上方「首项是切换并定位」用例）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openTabs(page, ["alpha.md"]);
  await openTabMenu(page, "alpha.md");
  await expect(menuItem(page, "Pin Tab")).toBeEnabled();
  await page.keyboard.press("Escape");
});
