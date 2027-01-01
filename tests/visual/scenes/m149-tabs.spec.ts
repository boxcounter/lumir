import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { readDocument } from "./parity-checks";
import {
  externalWrite,
  fileText,
  fireFsEvent,
  fireMenuCommand,
  stubTauri,
  type VaultFixture,
} from "./tauri-stub";
import { expectCurrentDoc, expectNoCurrentDoc } from "./current-doc";
// Guards: openspec:multi-tabs/单 EditorView + 每标签留存 EditorState
// Guards: openspec:multi-tabs/标签栏的显示与形态
// Guards: openspec:multi-tabs/打开语义
// Guards: openspec:multi-tabs/标签的关闭操作
// Guards: openspec:multi-tabs/保存粒度按标签隔离
// Guards: openspec:multi-tabs/无 Tab 空工作区与 dirty 判定
// Guards: openspec:multi-tabs/标签的紧凑静止态与空间不足时的自适应收缩
// Guards: openspec:keymap-commands/⌘W 归标签——原生菜单关闭项让出该加速键
// Guards: openspec:keymap-commands/标签命令族——关闭 / 循环切换 / 序号直达

// M149 多标签。为什么要有这个场景（判据都是实测结论，不是设想）：
//
//   1. **整页基线抓不到标签栏**：标签栏只有约 30px 高、被横向撑满，而整页容差
//      `maxDiffPixelRatio: 0.001`（1200×800 ≈ 960 px）能把它整个吞掉——M147/M148 两次
//      实测（REVIEW.md 「容差吞掉真实变化」条）。所以标签栏的视觉回归**只有元素级基线能守**。
//   2. **验收套件（scripts/acceptance）表达不了这些通道**：它的 `click` 动作没有修饰键、
//      `target.count` 被 cu.mjs 丢掉（双击不可表达）、也点不到 macOS 原生菜单栏。因此
//      「⌘-点击 / 双击的打开意图」「菜单关闭项 → tab.close」「撤销史与滚动的逐标签保留」
//      三条在本场景覆盖，14-tabs 覆盖真机上的键盘与浮条链路。
//
// 本场景不验证的：真机 WKWebView 的行为（归 14-tabs）、⌘W 被原生菜单让出的那一步
//（归 src-tauri/src/lib.rs 的单测 + 真机菜单目视）。

const ALPHA = "# Alpha 标题\n\nAlpha 的第一段。\n";
const BETA = "# Beta 标题\n\nBeta 的第一段。\n";
const GAMMA = "# Gamma 标题\n\nGamma 的第一段。\n";

/** 长文：用来验证「滚动位置逐标签保留」——必须长到能滚出多屏。 */
const LONG = ["# 顶部 TOP-MARK", "", ...Array.from({ length: 80 }, (_, i) => `填充 ${i + 1} 行。`)].join("\n") + "\n";

const VAULT: VaultFixture = {
  entries: [
    { path: "alpha.md", kind: "file", size: ALPHA.length, mtime_ms: 0 },
    { path: "beta.md", kind: "file", size: BETA.length, mtime_ms: 0 },
    { path: "gamma.md", kind: "file", size: GAMMA.length, mtime_ms: 0 },
  ],
  files: { "alpha.md": ALPHA, "beta.md": BETA, "gamma.md": GAMMA },
  links: {},
};

/** 恢复目录的轻量桩：只记 `recovery_backup` 的落点与内容（崩溃备份的路径键控判据）。
 *  与 `save-hardening-autosave.spec.ts` 的同族桩同形，但不预置任何备份——本文件的
 *  用例只关心「定时器到期时写到谁的路径上」。 */
async function stubRecovery(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: any) => unknown;
    w.__recoveryStore = {} as Record<string, string>;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "recovery_backup") {
        (w.__recoveryStore as Record<string, string>)[args.path] = args.content;
        return null;
      }
      if (cmd === "recovery_discard") {
        delete (w.__recoveryStore as Record<string, string>)[args.path];
        return null;
      }
      // 只写当前工作副本，本场景没有跨重启的待恢复记录。
      if (cmd === "recovery_list") return [];
      return invoke(cmd, args);
    };
  });
}

async function recoveryStore(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () => (window as unknown as { __recoveryStore: Record<string, string> }).__recoveryStore,
  );
}

const LONG_VAULT: VaultFixture = {
  entries: [
    { path: "long.md", kind: "file", size: LONG.length, mtime_ms: 0 },
    { path: "beta.md", kind: "file", size: BETA.length, mtime_ms: 0 },
  ],
  files: { "long.md": LONG, "beta.md": BETA },
  links: {},
};

/** .cm-scroller 就是 CM 的 scrollDOM；滚动位置**不在** EditorState 里，所以它是否被
 *  逐标签存取只能从 DOM 读——这是本场景能给出 acceptance 给不出的判据的原因。 */
function scrollTop(page: Page): Promise<number> {
  return page.locator(".cm-scroller").evaluate((el) => el.scrollTop);
}

/** 标签标题的计算字形（按标签栏顺序）。M254「预览斜体退场」的判据：全是 normal。
 *  取计算属性而不是类名——类名已经不存在，而计算属性正是用户看到的那一层：
 *  即便将来有人用别的规则（第三处选择器、行内样式）把斜体加回来，这条也会红。 */
function tabNameFontStyles(page: Page): Promise<string[]> {
  return page.locator(".tab-name").evaluateAll((els) =>
    els.map((el) => getComputedStyle(el as HTMLElement).fontStyle),
  );
}

/** 视口顶部那一行的文本——滚动位置的**语义**判据。
 *
 *  为什么不比 scrollTop 数值：恢复走的是 CM 的 `scrollTarget`，它由 CM 自己的测量周期
 *  落地，会对齐到行边界；两侧行高/内边距的任何一点差异都会让像素值差出几十像素，
 *  而那并不表示「没恢复到原来的位置」。真正要证的是「视口回到了文档里的同一处」。
 *  返回空串表示取不到位置（那是读失败，不是「位置为空」，调用方必须自己判 FAIL）。 */
function topVisibleLine(page: Page): Promise<string> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } })
      .cmTile.root.view;
    const scroller = document.querySelector(".cm-scroller") as HTMLElement;
    const rect = scroller.getBoundingClientRect();
    const pos = view.posAtCoords({ x: rect.left + 60, y: rect.top + 2 });
    return pos === null ? "" : view.state.doc.lineAt(pos).text;
  });
}

test("标签栏：空态隐藏、单标签常驻、无预览字形、dirty 点（元素级基线）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");

  const strip = page.locator(".tabstrip");
  // 空态：整条隐藏（且不占行高）——空态整页基线因此不需要更新。
  await expect(strip).toBeHidden();

  await page.locator('.ft-row[title="alpha.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Alpha 的第一段");
  // 单标签也常驻显示：它承载 dirty 点与位置上下文（tower 裁决）。
  await expect(strip).toBeVisible();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText("alpha.md");
  // M254：单击树文件开的就是正式标签——标签标题只有一种字形（预览斜体已退场）。
  // 判据取**计算属性**而不是类名：类名没了，断言读的是用户真正看到的那一层
  //（REVIEW.md 「断言等价于子串」条——判据要能红，也不能被「class 还在但样式被别的规则盖住」骗过）。
  const singleStyle = await tabNameFontStyles(page);
  expect(singleStyle).toEqual(["normal"]);
  await expect(page.locator(".tab").first()).toHaveClass(/is-active/);
  await expect(page.locator(".tab-dirty")).toBeHidden();

  await expectScreenshot(strip, "tab-bar-single.png");

  // 「首次输入」不再有任何提升动作（M254 之前它会清掉预览标记）：dirty 点亮起，字形不变。
  await page.locator(".cm-content").click();
  await page.keyboard.type("X");
  await expect(page.locator(".cm-content")).toContainText("X");
  await expect(page.locator(".tab-dirty")).toBeVisible();
  expect(await tabNameFontStyles(page)).toEqual(["normal"]);
  // 读屏名带上该标签自己的未保存状态（文案 D90）。
  await expect(page.locator(".tab-open")).toHaveAttribute("aria-label", /alpha\.md（未保存）/);

  await expectScreenshot(strip, "tab-bar-dirty.png");
});

test("打开意图：单击在当前标签打开、⌘-点击新开标签并保留当前标签（浏览器式）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");

  // 空态单击：复用「还没有文件的空文档」，出一个指向 alpha 的正式标签。
  await page.locator('.ft-row[title="alpha.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Alpha 的第一段");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");
  // 焦点：打开动作不抢走触发它的树行焦点（既有打开语义，本 change 不改焦点链路）。
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "")).toContain("ft-row");

  // 普通点击第二个文件：**当前标签就地替换**（change improve-file-open-harness-affordance-nov26
  // 之前是「新开一个」；旧形态会让左栏每点一次就攒一排标签）。
  await page.locator('.ft-row[title="beta.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Beta 的第一段");
  await expect(page.locator(".cm-content")).not.toContainText("Alpha 的第一段");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText(["beta.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("beta.md");
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "")).toContain("ft-row");

  // 让当前标签 dirty，随后 ⌘-点击 alpha：新开标签并激活，当前标签的内容与未保存状态原样保留。
  await page.locator(".cm-content").click();
  await page.keyboard.type("DIRTYPROBE");
  await expect(page.locator(".cm-content")).toContainText("DIRTYPROBE");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  await page.locator('.ft-row[title="alpha.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".cm-content")).toContainText("Alpha 的第一段");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab-name")).toHaveText(["beta.md", "alpha.md"]);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");

  // 切回 beta：⌘-点击没有改动当前标签的文档内容与 dirty 状态。
  await page.locator(".tab-name", { hasText: /^beta\.md$/ }).click();
  await expect(page.locator(".cm-content")).toContainText("Beta 的第一段");
  await expect(page.locator(".cm-content")).toContainText("DIRTYPROBE");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  // 读屏名带上该标签自己的未保存状态（文案 D90）——⌘-点击没有把 dirty 转给新标签。
  await expect(page.locator(".tab.is-active .tab-open")).toHaveAttribute("aria-label", /beta\.md（未保存）/);

  // 例外：当前标签 dirty 时普通点击**不就地替换**，退回新开一个——原标签与未保存内容原样
  // 保留（M149 起的「打开另一个文件不丢修改、也不弹拦截」口径；save-guard 场景同判）。
  await page.locator('.ft-row[title="gamma.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Gamma 的第一段");
  await expect(page.locator(".tab")).toHaveCount(3);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");
  // 关掉 gamma（干净）回到 beta：beta 的未保存内容仍在；保存掉它，让下一步有干净的当前标签。
  await page.locator(".tab", { hasText: "gamma.md" }).locator(".tab-close").click();
  await expect(page.locator(".tab")).toHaveCount(2);
  // 关掉活跃标签后前台交给左邻（alpha）；切回 beta 再保存。
  await page.locator(".tab-name", { hasText: /^beta\.md$/ }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("beta.md");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeVisible();
  await page.keyboard.press("Meta+s");
  await expect(page.locator(".tab.is-active .tab-dirty")).toBeHidden();

  // 双击不新开（浏览器在 dblclick 前先派发两次 click，两次都按「当前标签」落点；
  // 第二次命中「同一个文件已打开」的短路，可观察结果仍是就地打开）。
  await page.locator('.ft-row[title="gamma.md"]').dblclick();
  await expect(page.locator(".cm-content")).toContainText("Gamma 的第一段");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("gamma.md");
  // 两个标签的字形仍然一致（没有「刚打开的那一个」是斜体这种事）
  expect(await tabNameFontStyles(page)).toEqual(["normal", "normal"]);

  // 元素级基线：两个标签并存 + 激活态。
  await expectScreenshot(page.locator(".tabstrip"), "tab-bar-two-tabs.png");
});

test("切标签保留滚动位置与撤销史（逐标签，不重新解析、不清栈）", async ({ page }) => {
  await stubTauri(page, LONG_VAULT);
  await page.goto("/");
  const content = page.locator(".cm-content");
  await page.locator('.ft-row[title="long.md"]').click();
  await expect(content).toContainText("TOP-MARK");

  // 键入一个只可能来自本次输入的记号（undo 判据用它，避免子串撞车）。
  await content.click();
  await page.keyboard.type("QMQ");
  // 文档级断言一律读 CM 的 state.doc（`readDocument`），不读渲染出的可见行——后者只含
  // 视口内的行，用它判「文档里有没有某个串」会随滚动位置漂。
  await expect.poll(() => readDocument(page)).toContain("QMQ");

  // 用 ⌃V 翻两屏把视口推到中段。**不直接写 `el.scrollTop`**：文档刚改过、CM 的测量与
  // 滚动锚点维护还没结束，直接赋值会被它拉回光标附近（实测 `before` 被拉回 ~50，于是
  // 「after - before」凭空多出 1430 的假差异）。⌃V 是 editor.scroll-page-down，走的
  // 是用户真会用的那条路径（acceptance 场景 14-tabs 同款）。
  await page.keyboard.press("Control+v");
  await page.keyboard.press("Control+v");
  const before = await scrollTop(page);
  const beforeTop = await topVisibleLine(page);
  expect(before).toBeGreaterThan(0);
  expect(beforeTop).not.toBe(""); // 取不到位置是读失败，不许当成「位置为空」混过去
  expect(beforeTop).not.toBe("# 顶部 TOP-MARK"); // 确实滚离了篇首

  // 切到另一个标签再切回来（⌘-点击新开标签：普通点击会就地替换掉刚改过的 long.md）。
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(content).toContainText("Beta 的第一段");
  await page.locator(".tab-open", { hasText: "long.md" }).click();
  await expect.poll(() => readDocument(page)).toContain("QMQ");

  // 滚动位置**逐标签**恢复。判据是**视口顶行与离开时同一行**（见 topVisibleLine 的注释：
  // 比 scrollTop 数值可靠，也不依赖「渲染出的行是不是只有视口内那些」——本应用的
  // scroller 是 grid 布局，CM 的视口范围比可见区大得多，`textContent` 里能查到很远的行，
  // 因此「正文里有没有某个串」根本不是滚动位置的判据）。
  //
  // 只断言语义，**不断言像素值**：恢复走 CM 的 scrollTarget、由它自己的测量周期落地，
  // 而 `.cm-scroller` 的 scrollTop 在本应用里不足以当判据——实测同一行仍置顶时该值可以
  // 读到 0（CM 的视口状态与 DOM 的滚动位置在测量周期里会短暂不一致，这个 scroller 还是
  // `display:grid` 的布局）。复位到篇首这个真实回归由两条一起挡住：顶行不再是原来那行、
  // 且切回来之后顶行仍是中段。
  // 反向验证：把 editor.ts 的 activate() 里那一句 scroll 恢复注释掉重跑，本用例即在
  // 「顶行是同一行」这条上变红（Expected "填充 44 行。" / Received "# 顶部 TOP-MARK"，
  // 实测过，不是设想）。
  const afterTop = await topVisibleLine(page);
  expect(afterTop).not.toBe("");
  expect(afterTop).toBe(beforeTop);

  // 撤销史**逐标签**保留：⌘Z 撤回的是切走之前那次输入（不是无事发生、也不是撤到别篇）。
  await content.click();
  await page.keyboard.press("Meta+z");
  await expect.poll(() => readDocument(page)).not.toContain("QMQ");
});

test("菜单关闭项 → tab.close（原生菜单与键盘走同一条命令）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");

  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);

  // lib.rs 把 File / Window 两个预置 Close 换成不带加速键的自定义项，点击经
  // app:menu_command 发载荷 "close"（平台术语，不是前端命令 id）。
  await fireMenuCommand(page, "close");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");
});

test("⌘W 关当前标签：干净标签直接关，dirty 标签先给三个出口", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  const content = page.locator(".cm-content");

  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);

  // 干净的当前标签：⌘W 直接关掉，激活权交给右邻（没有右邻则左邻）。
  await content.click();
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("alpha.md");

  // dirty 的当前标签：⌘W 先给确认，不直接关（文案 D92 / D93）。
  await page.keyboard.type("Y");
  await expect(page.locator(".tab-dirty")).toBeVisible();
  await page.keyboard.press("Meta+w");
  const confirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "保存并关闭" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "放弃修改并关闭" })).toBeVisible();
  // 元素级基线（M246）：toast 是零基线覆盖的三个周边表面之一（M214 登记），
  // dirty 关闭确认是三出口（另含「取消」）的 sticky 形态代表
  await expectScreenshot(confirm, "tab-close-confirm-toast.png");
  // 还没选：标签仍在。
  await expect(page.locator(".tab")).toHaveCount(1);

  await confirm.getByRole("button", { name: "放弃修改并关闭" }).click();
  await expect(page.locator(".tab")).toHaveCount(0);
  await expect(page.locator(".tabstrip")).toBeHidden();
  await expectNoCurrentDoc(page);
  // 空态的标题栏：标签区隐藏后是 traffic 灯区（含产品标识块——HP1 移位进 traffic，见
  // titlebar-identity.spec.ts）+ harness 段槽位（hidden 长驻）+ 动作钮槽位（M303 起填入
  // 第一颗钮：harness 面板 toggle）。可见子元素因此是 traffic 与 toggle 两个（seg hidden）。
  const emptyTitlebar = await page.locator(".titlebar").evaluate((bar) => {
    const traffic = bar.querySelector<HTMLElement>(".titlebar-traffic")!;
    const visible = [...bar.children].filter((child) => (child as HTMLElement).offsetParent !== null);
    return { children: visible.map((child) => child.className), trafficWidth: traffic.getBoundingClientRect().width };
  });
  expect(emptyTitlebar.children).toEqual(["titlebar-traffic", "titlebar-action lumir-hp-toggle"]);
  // traffic 区宽度与侧栏对齐（骨架条款：左缘 traffic 灯区宽 236）
  expect(emptyTitlebar.trafficWidth).toBe(236);
  // 标识块在 traffic 灯区内（系统按钮旁），与 tabstrip 的 hidden 与否无关。
  await expect(page.locator(".titlebar-traffic .titlebar-identity")).toBeVisible();
});

test("放弃修改并关闭：该路径的崩溃备份同步清除（备份的生命周期与 dirty 对齐）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubRecovery(page);
  await page.goto("/");
  const content = page.locator(".cm-content");

  await page.locator('.ft-row[title="alpha.md"]').click();
  await content.click();
  await page.keyboard.type("AAA");
  // 前提：备份确实落盘（等它自己的 debounce 到期）。
  await expect
    .poll(async () => Object.keys(await recoveryStore(page)), { timeout: 6000 })
    .toEqual(["alpha.md"]);

  // 关标签走既有的三出口确认；选「放弃修改并关闭」= 用户明确不要这份修改了。
  await page.keyboard.press("Meta+w");
  const confirm = page.locator(".lumir-toast", { hasText: "关闭后修改将丢失" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "放弃修改并关闭" }).click();
  await expect(page.locator(".tab")).toHaveCount(0);

  // 这条放弃路径不经 dirty 转 clean 的跃迁（会话被直接摘掉），备份由关闭出口显式清除——
  // 不清的话下次启动会追问「要不要恢复一份用户刚明确丢弃的内容」（M278）。
  await expect.poll(async () => (await recoveryStore(page))).toEqual({});
});

// ---------------------------------------------------------------------------
// 逐标签的保存粒度（reviewer r1 P2-3：这三条是 per-tab 粒度升级的核心行为合同，
// 此前只有真机场景的间接覆盖、或根本没有回归防线——重引入共享状态不会有任何测试变红）
// ---------------------------------------------------------------------------
test("⌘S 只存前台标签：另一个标签的未保存内容不落盘", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  const content = page.locator(".cm-content");

  // 标签一：改脏 alpha。自动保存已整条移除（M278），dirty 天然持久——不再需要「外部写入
  // 造冲突把它钉在暂停态」这类前置。
  await page.locator('.ft-row[title="alpha.md"]').click();
  await content.click();
  await page.keyboard.type("AAA");
  await expect(page.locator(".tab", { hasText: "alpha.md" }).locator(".tab-dirty")).toBeVisible();

  // 标签二：新开 beta、改脏，让它当前台。
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await content.click();
  await page.keyboard.type("BBB");
  await expect(page.locator(".tab")).toHaveCount(2);

  await page.keyboard.press("Meta+s");
  await expect(page.locator(".lumir-toast", { hasText: "已保存" })).toBeVisible();

  // 前台标签落盘；另一个标签的未保存内容仍在内存里、没有被写进任何文件。
  await expect.poll(() => fileText(page, "beta.md")).toContain("BBB");
  expect(await fileText(page, "alpha.md")).not.toContain("AAA");
  await expect(page.locator(".tab", { hasText: "alpha.md" }).locator(".tab-dirty")).toBeVisible();
});

test("崩溃备份的 debounce 逐标签独立：切标签不把待写内容带到新文档", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubRecovery(page);
  await page.goto("/");

  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.locator(".cm-content").click();
  await page.keyboard.type("AAA");
  // 立刻另开 beta 并切过去：alpha 的备份 debounce 还在跑，而前台已经不是它了。
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".cm-content")).toContainText("Beta 的第一段");

  // 到期后写进恢复目录的是 alpha 自己的路径与内容。若定时器是共享的、到点再去读
  // 「当前前台是谁」，恢复时给出的就会是「beta 路径 + alpha 内容」这种静默错位
  //（自动保存移除后，崩溃备份是 dirty 内容唯一的定时写入者）。
  await expect
    .poll(async () => Object.keys(await recoveryStore(page)), { timeout: 6000 })
    .toEqual(["alpha.md"]);
  expect((await recoveryStore(page))["alpha.md"]).toContain("AAA");
  // 双方在 vault 内的文件都没有被改写（备份 ≠ 保存），beta 仍是干净的。
  expect(await fileText(page, "alpha.md")).toBe(ALPHA);
  expect(await fileText(page, "beta.md")).toBe(BETA);
  await expect(page.locator(".tab", { hasText: "beta.md" }).locator(".tab-dirty")).toBeHidden();
});

test("后台标签的外部修改也自动重载，且不抢前台", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  const content = page.locator(".cm-content");

  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(content).toContainText("Beta 的第一段");
  await expect(page.locator(".tab")).toHaveCount(2);

  // 外部改写**后台**标签的文件。
  await externalWrite(page, "alpha.md", "# Alpha 标题\n\n外部改写过的正文。\n");
  await fireFsEvent(page, [{ kind: "modified", path: "alpha.md", entry_kind: "file" }]);

  // 后台标签出现未看改动圈（change add-external-change-marks-jan01：改动标记替代这一路的「已自动重载」浮条）；
  // 前台的 beta 不被抢（后台分支只换代它的 state，不碰 view）。
  await expect(page.locator(".tab[data-path='alpha.md'] .tab-unseen")).toHaveCount(1);
  await expect(content).toContainText("Beta 的第一段");

  // 切回 alpha：看到的是磁盘上的新内容——后台分支确实重载了它。
  await page.locator(".tab-open", { hasText: "alpha.md" }).click();
  await expect(content).toContainText("外部改写过的正文");
});

test("零标签时 ⌘W 无操作：空工作区不是标签（reviewer r1 P2-1 / change make-no-tab-empty-workspace-nov28）", async ({
  page,
}) => {
  // 装载 vault 但没有任何标签：M851 起不再预置 SAMPLE；本 change 起空态是**空工作区**
  //（无路径、结构性只读），不再是一份可输入的未命名文档。
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expect(page.locator(".tabstrip")).toBeHidden();
  const surface = page.locator(".pane-empty-workspace");
  await expect(surface).toBeVisible();
  await expect(surface.locator(".workspace-tips-title")).toHaveText("使用小贴士");

  // 被覆盖编辑器整体 inert：即使显式尝试程序聚焦也到不了正文，键入仍不落字。
  await expect(page.locator(".cm-editor")).toHaveJSProperty("inert", true);
  await page.locator(".cm-content").evaluate((el) => el.focus());
  await expect(page.locator(".cm-content")).not.toBeFocused();
  await surface.focus();
  await page.keyboard.type("Z");
  const before = await readDocument(page);
  expect(before).toBe("");

  // ⌘W（global 命令，焦点在静态 region）：没有标签可关 ⇒ 空工作区与内容原样，焦点不动。
  await page.keyboard.press("Meta+w");
  expect(await readDocument(page)).toBe(before);
  await expect(page.locator(".tabstrip")).toBeHidden();
  await expect(surface).toBeVisible();
  await expectNoCurrentDoc(page);
  await expect(page.locator(".lumir-toast")).toHaveCount(0);

  // 再按一次同样无操作（防「第一次把空态换掉、第二次才稳定」的假绿）。
  await expect(surface).toBeFocused();
  await page.keyboard.press("Meta+w");
  await expect(surface).toBeFocused();
  expect(await readDocument(page)).toBe("");
  await expect(surface).toBeVisible();
  await expect(page.locator(".lumir-toast")).toHaveCount(0);

  // ⌘W 没有破坏空工作区的动作链路：从树里打开文件仍按既有语义进入有路径文档。
  await page.locator('.ft-row[title="alpha.md"]').click();
  await expect(surface).toBeHidden();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expectCurrentDoc(page, "alpha.md");
});

// ---------------------------------------------------------------------------
// M238：标签的整区可点 与「活跃标签恒完整可见」；M257：溢出形态本身
//
// 三条都是 Alex 真机截图报告的缺陷（M238 的红箭头指的是被裁掉的活跃标签；M257 的
// 红箭头是遮挡标签下缘的横向滚动条、蓝箭头是最右标签与产品名挤在一起）：
//   1. 只有点文件名文字才切换——动作原来绑在 `.tab-open` 上，而那个按钮的盒被
//      `align-items: center` 压成行高、又不覆盖标签的左右内边距，实测热区只有 54×15
//      （标签 103×29）；四条边全是死区。
//   2. 键盘切换（⌘1–9 / ⌃⇥）与新建标签都不会横向滚动标签栏，活跃标签停在视口之外。
//   3. 溢出时横向滚动条不美观且遮挡标签（WKWebView 悬浮条压在标签下缘上）、最右标签
//      与标题栏右端的产品标识块之间没有间距（M257，2026-09-27 dogfood）。
// 断言一律落**矩形读数**（可视区与标签盒的包含关系），不用 class 或 scrollLeft 数值
//（REVIEW.md 「断言等价于子串」条）；「活跃标签读不到」判 FAIL，不当成「无需滚动」（「读不到当成空」条）。
// ---------------------------------------------------------------------------

/** 文件名足够长的 fixture：14 个在 Stage 1+2 收缩下仍保证溢出（Stage 2 实测 12 个约 25px、
 *  14 个约 180px；低于本条要判的稳定溢出带，见下方 precondition）。 */
function overflowVault(count: number): VaultFixture {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) {
    files[`chapter-${String(i).padStart(2, "0")}-probe.md`] = `# 章节 ${i}\n\n第 ${i} 篇正文。\n`;
  }
  return {
    entries: Object.entries(files).map(([path, text]) => ({ path, kind: "file", size: text.length, mtime_ms: 0 })),
    files,
    links: {},
  };
}

/** 活跃标签是否完整落在标签栏的可视区（padding 盒）里；读不到活跃标签 = FAIL。 */
async function activeTabFullyVisible(page: Page): Promise<{ ok: boolean; detail: string }> {
  return page.evaluate(() => {
    const strip = document.querySelector(".tabstrip") as HTMLElement | null;
    const active = strip?.querySelector<HTMLElement>(".tab.is-active") ?? null;
    if (!strip || !active) return { ok: false, detail: "读不到标签栏或活跃标签（判 FAIL，不当作无需滚动）" };
    const box = strip.getBoundingClientRect();
    const left = box.left + strip.clientLeft;
    const right = left + strip.clientWidth;
    const rect = active.getBoundingClientRect();
    return {
      ok: rect.left >= left - 0.5 && rect.right <= right + 0.5,
      detail: `活跃=${active.querySelector(".tab-name")?.textContent} 可视区=[${Math.round(left)},${Math.round(right)}] 标签=[${Math.round(rect.left)},${Math.round(rect.right)}]`,
    };
  });
}

test("标签整区可点：点边缘与空白区也切换，× 仍独立（M238）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="alpha.md"]').click();
  await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);

  // 每轮都重新量：活跃态的 `font-weight: medium` 会让标签宽度差几个像素，用上一轮
  // 的坐标点下一轮的点会落到漂移后的别处（判据变成噪声）。
  const midYOf = async (): Promise<{ tab: DOMRect; close: DOMRect }> =>
    page.evaluate(() => {
      const tab = [...document.querySelectorAll<HTMLElement>(".tab")].find(
        (t) => t.querySelector(".tab-name")?.textContent === "alpha.md",
      )!;
      return {
        tab: tab.getBoundingClientRect().toJSON() as DOMRect,
        close: tab.querySelector<HTMLElement>(".tab-close")!.getBoundingClientRect().toJSON() as DOMRect,
      };
    });

  const cases: Array<[string, (g: { tab: DOMRect; close: DOMRect }) => [number, number]]> = [
    ["标签上缘", (g) => [(g.tab.left + g.tab.right) / 2, g.tab.top + 1]],
    ["标签下缘", (g) => [(g.tab.left + g.tab.right) / 2, g.tab.bottom - 1]],
    ["左侧内边距", (g) => [g.tab.left + 4, (g.tab.top + g.tab.bottom) / 2]],
    ["× 左侧空隙", (g) => [g.close.left - 3, (g.tab.top + g.tab.bottom) / 2]],
    // × 右侧那一格是「负 margin 撑满按钮」方案也补不上的死区（打开的盒右缘只到 × 中段），
    // 留在这里当反例：容器级命中区必须把它一起覆盖。
    ["右侧内边距", (g) => [g.tab.right - 3, (g.tab.top + g.tab.bottom) / 2]],
  ];

  for (const [label, point] of cases) {
    // 先把 beta 切到前台：只有真的发生了切换，下面那条断言才不是空转。
    await page.locator(".tab-open", { hasText: "beta.md" }).click();
    await expect(page.locator(".tab.is-active .tab-name")).toHaveText("beta.md");
    const [x, y] = point(await midYOf());
    await page.mouse.click(x, y);
    await expect(page.locator(".tab.is-active .tab-name"), `${label}（${Math.round(x)},${Math.round(y)}）应切换到 alpha.md`).toHaveText("alpha.md");
  }

  // × 仍独立：点它关掉标签，而不是走「切换」那条路（标签数与前台都跟着变）。
  await page.locator(".tab", { hasText: "alpha.md" }).locator(".tab-close").click();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab-name")).toHaveText("beta.md");
});

test("标签溢出：活跃标签恒完整可见（键盘直达 / 循环 / 关闭后的落点，M238）＋ 溢出形态（M257：无滚动条、右缘间距）", async ({ page }) => {
  const count = 14;
  await stubTauri(page, overflowVault(count));
  await page.goto("/");
  await page.locator('.ft-row[title="chapter-00-probe.md"]').click();
  for (let i = 1; i < count; i += 1) {
    await page.locator(`.ft-row[title="chapter-${String(i).padStart(2, "0")}-probe.md"]`).click({ modifiers: ["Meta"] });
  }
  await expect(page.locator(".tab")).toHaveCount(count);

  // 溢出确实发生了：否则下面的断言在「根本不用滚」的文档上恒真（REVIEW.md 「读不到当成空」条）。
  const strip = await page.evaluate(() => {
    const el = document.querySelector(".tabstrip") as HTMLElement;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
  });
  // 显式要求溢出带足够宽（不是 10px 级临界余量）：Stage 1+2 的收紧后 12 个长名标签溢出约
  // 25px、14 个约 180px；14 个仍留出稳定判据，后面的滚动 / 活跃项 reveal 才不是临界假绿。
  expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth + 24);

  await page.locator(".cm-content").click();
  /**
   * 每一次「切换动作」之后都要成立的不变量：**活跃标签身份 + 正文 + 活跃标签完整可见**。
   * 只判可见（M238 的原口径）时，按键完全无效、始终停在同一个标签上的回归照样全绿——
   * 真机场景 51 的 `⌘9` / `⌃⇥` / `⌘1` checkpoint 判的正是前两项，这里补上等价判据。
   */
  const checkpoints: Array<[string, () => Promise<unknown>, string, number]> = [
    ["⌘9 直达第 9 个", async () => page.keyboard.press("Meta+9"), "chapter-08-probe.md", 8],
    ["⌃⇥ 循环到第 10 个", async () => page.keyboard.press("Control+Tab"), "chapter-09-probe.md", 9],
    ["⌃⇥ 循环到第 11 个", async () => page.keyboard.press("Control+Tab"), "chapter-10-probe.md", 10],
    ["⌃⇥ 循环到第 12 个（最右）", async () => page.keyboard.press("Control+Tab"), "chapter-11-probe.md", 11],
    ["⌘1 回到第 1 个（最左）", async () => page.keyboard.press("Meta+1"), "chapter-00-probe.md", 0],
    ["⌘5 到中段第 5 个", async () => page.keyboard.press("Meta+5"), "chapter-04-probe.md", 4],
  ];
  for (const [label, act, expectedTab, expectedIndex] of checkpoints) {
    await act();
    // 按键真的切换了（两条都是区分度判据：按键无操作 ⇒ 标签名停在上一项、正文也不换）
    await expect(page.locator(".tab.is-active .tab-name"), `${label}：活跃标签应为 ${expectedTab}`).toHaveText(
      expectedTab,
    );
    await expect(page.locator(".cm-content"), `${label}：正文应换成第 ${expectedIndex} 篇`).toContainText(
      `第 ${expectedIndex} 篇正文。`,
    );
    const visible = await activeTabFullyVisible(page);
    expect(visible.ok, `${label}：${visible.detail}`).toBe(true);
  }

  // 反向配对的旁证：回到最左（⌘1，活跃 = 第 1 个），再把标签栏滚到最右——活跃标签必然
  // 出视口，同一判据当场判红。没有这一步，上面那串 PASS 读不出「它真的会红」
  //（REVIEW.md 「断言等价于子串」条：先造一个必须让它 FAIL 的输入）。
  await page.keyboard.press("Meta+1");
  await page.evaluate(() => {
    const el = document.querySelector(".tabstrip") as HTMLElement;
    el.scrollLeft = el.scrollWidth;
  });
  const scrolledAway = await activeTabFullyVisible(page);
  expect(scrolledAway.ok).toBe(false);

  // 关闭活跃标签（⌘W）后的落点同样要可见：这时标签栏停在最右、活跃标签在视口外，
  // 重绘（closeTabNow → syncActiveDocument）是标签栏自己触发的对齐点。
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(count - 1);
  const afterClose = await activeTabFullyVisible(page);
  expect(afterClose.ok, `关闭后的落点：${afterClose.detail}`).toBe(true);

  // M257（Alex dogfood 的红/蓝箭头）：溢出形态的两条几何不变量。
  //   ① 横向滚动条不占布局高度：chromium 的经典滚动条会把 clientHeight 吃掉一条
  //     （scrollbar-width: thin 时代差 ~7px），none 之后与 offsetHeight 相等；WKWebView
  //      的悬浮条遮挡由同一声明消除（那条只有真机看得见，chromium 这条守布局面）。
  //   ② 标签区右缘与其后的动作钮之间恒有 --sp-3 的间距（.tabstrip 的 margin-right）。
  // 此刻仍在溢出态（关了一个还剩 13 个），两条判据才不是空转（上面的 scrollWidth >
  // clientWidth 已坐实溢出）。
  const geometry = await page.evaluate(() => {
    const strip = document.querySelector(".tabstrip") as HTMLElement;
    const toggle = document.querySelector(".lumir-hp-toggle") as HTMLElement;
    return {
      offsetHeight: strip.offsetHeight,
      clientHeight: strip.clientHeight,
      gap: toggle.getBoundingClientRect().left - strip.getBoundingClientRect().right,
      toggleWidth: toggle.getBoundingClientRect().width,
      toggleLeft: toggle.getBoundingClientRect().left,
      stripRight: strip.getBoundingClientRect().right,
    };
  });
  expect(geometry.clientHeight, "横向滚动条占用了布局高度").toBe(geometry.offsetHeight);
  // 右缘间距（HP1 后）= --sp-3（tabstrip margin-right）——动作钮槽位钉标题栏右端，
  // 标签区右缘与其之间只剩这一条 margin（标识块已移位 traffic 灯区，不再参与右簇）。
  const sp3 = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.width = "var(--sp-3)";
    document.body.append(probe);
    const value = parseFloat(getComputedStyle(probe).width);
    probe.remove();
    return value;
  });
  expect(
    Math.abs(geometry.gap - sp3),
    `右缘间距应为 --sp-3（${sp3}px），实测 ${geometry.gap}px`,
  ).toBeLessThanOrEqual(1);
  // 动作钮落在标签区右侧（槽位顺序的正观测）
  expect(geometry.toggleLeft).toBeGreaterThanOrEqual(geometry.stripRight - 1);

  // 元素级基线：溢出态的整条标题栏（无滚动条 + 右缘间距 + 最右标签裁在滚动口内）。
  // 溢出形态只有元素 crop 钉得住——整页 0.001 容差（1200×800 ≈ 960px）吞得掉一条
  // 42px 高标题栏里的滚动条（REVIEW.md 「容差吞掉真实变化」条）。
  await expectScreenshot(page.locator(".titlebar"), "titlebar-overflow.png");
});
