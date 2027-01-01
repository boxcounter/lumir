import { expect, test, type Page } from "@playwright/test";
import { DEMO_VAULT, fileText, stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
import { expectActiveDirty } from "./current-doc";
// Guards: openspec:multi-tabs/每标签的文档访问历史
// Guards: openspec:keymap-commands/链接跟随——⌘⏎ 与 ⌘-Click 同一命令
// Guards: openspec:multi-tabs/打开语义
// Guards: openspec:keymap-commands/文档访问历史键位

// change unify-document-navigation-dec06：文件树 / 正文链接的统一手势 + 每标签文档历史。
//
// 判据走**真实生产链路**：真 EditorView、真 openFile / targetSessionFor / reloadSession、
// 真键位分发与真树 / 标签 DOM；stub 只替代 Tauri 后端（文件内容 / 链接解析 / 重命名）。
// 纯状态机在 tests/unit/nav-history.test.ts；真机指针与磁盘字节在场景 899。

const DOC_A = "[去 B](nav-b.md)\n\n[去 C](nav-c.md)\n\n[[nav-b]]\n\nA 正文。\n";
const DOC_B = "# B\n\n[去 C](nav-c.md)\n\nB 正文。\n";
const DOC_C = "# C\n\nC 正文。\n";
const DOC_D = "# D\n\nD 正文。\n";
const EXTERNAL_PATH = "/Users/alex/lumir-external-vault/notes/external-nav-probe.md";
const EXTERNAL_DOC = "# External\n\nexternal nav body.\n";

function vault(extra: Partial<VaultFixture> = {}): VaultFixture {
  const files = {
    "nav-a.md": DOC_A,
    "nav-b.md": DOC_B,
    "nav-c.md": DOC_C,
    "nav-d.md": DOC_D,
  };
  return {
    ...DEMO_VAULT,
    entries: Object.entries(files).map(([path, text]) => ({
      path,
      kind: "file",
      size: text.length,
      mtime_ms: 0,
    })),
    files,
    links: {
      "[[nav-b]]": { status: "resolved", path: "nav-b.md", candidates: [], embed_target: null, anchor: { status: "none", heading: null, line: null } },
    },
    noteLinks: {
      "nav-a.md\nnav-b.md": "nav-b.md",
      "nav-a.md\nnav-c.md": "nav-c.md",
      "nav-b.md\nnav-c.md": "nav-c.md",
    },
    externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC },
    config: { keys: { F2: "pane.split", F3: "pane.close" } },
    ...extra,
  };
}

async function openDoc(page: Page, path: string, marker: string): Promise<void> {
  await page.locator(`.ft-row[title="${path}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

async function activeTab(page: Page): Promise<string> {
  return (await page.locator(".tab.is-active .tab-name").innerText()).trim();
}

/** 把光标移出链接 span：渲染态 widget 在光标触及 span 时显露源码，点 widget 的用例
 *  需要先让光标落到普通正文上（与用户移开鼠标后点链接同形）。 */
async function leaveLink(page: Page): Promise<void> {
  await page.locator(".cm-line").last().click({ position: { x: 4, y: 4 } });
}

async function goLine(page: Page, line: number): Promise<void> {
  // 先把焦点交还正文（最后一次点击可能在标签 / 树上）；点最后一行普通文字，不碰链接。
  await page.locator(".cm-line").last().click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Alt+g");
  const input = page.locator(".lumir-goto-input");
  await expect(input).toBeVisible();
  await input.fill(String(line));
  await page.keyboard.press("Enter");
  await expect(input).toBeHidden();
}

test("手势统一：普通点击当前标签、⌘-点击 / ⌘⏎ 新标签；Back / Forward 与 Forward 截断", async ({ page }) => {
  await stubTauri(page, vault());
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  expect(await activeTab(page)).toBe("nav-a.md");

  // 普通点击标准链接：当前标签换文档，不新开。
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".tab")).toHaveCount(1);

  // Back / Forward 只改当前标签的文档。
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".cm-content")).toContainText("A 正文");
  await page.keyboard.press("Meta+]");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");

  // dirty 时 Back / Forward 被同一守卫拒绝：此刻 A 是 index 0，可去的历史在 Forward 侧，
  // 所以用 ⌘] 触发。内容与历史都留在原地，给既有保存提示（不换文档、不新开标签）。
  await page.locator(".cm-content").click();
  await page.keyboard.type("QNAV-BACK-DIRTY");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);
  await page.keyboard.press("Meta+]");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".cm-content")).toContainText("QNAV-BACK-DIRTY");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".lumir-toast")).toContainText("无法前进");
  await page.keyboard.press("Meta+z");
  await expect(page.locator(".cm-content")).not.toContainText("QNAV-BACK-DIRTY");

  // Back 到 A 后普通导航到 C：Forward 被截断。
  await page.locator(".cm-lp-link", { hasText: "去 C" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await page.keyboard.press("Meta+]");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await expect(page.locator(".cm-content")).toContainText("C 正文");

  // ⌘⇧] / ⌘⇧[ 仍是 tab.next / tab.prev，不被 SHIFTED_SYMBOLS 抢成历史前进 / 后退。
  await page.locator('.ft-row[title="nav-b.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("Meta+Shift+]");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await page.keyboard.press("Meta+Shift+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(1);

  // 文件树普通点击 = 当前标签；⌘-点击 = 新标签。
  await page.locator('.ft-row[title="nav-d.md"]').click();
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-d.md");
  await page.locator('.ft-row[title="nav-c.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  // 新标签历史为空：Back 不得把 C 换回 D。
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-d.md");

  // ⌘⏎ 与 ⌘-点击同义：新标签并激活（先回 A，第一行就是去 B 的链接）。
  await page.locator('.ft-row[title="nav-a.md"]').click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await goLine(page, 1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Meta+Enter");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  expect(await fileText(page, "nav-a.md")).toBe(DOC_A);
  expect(await fileText(page, "nav-b.md")).toBe(DOC_B);
  expect(await fileText(page, "nav-c.md")).toBe(DOC_C);
});

test("dirty：普通点击退回新标签并原样保留原会话；wikilink 普通点击同样走当前标签", async ({ page }) => {
  await stubTauri(page, vault());
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");

  await page.locator(".cm-content").click();
  await page.keyboard.type("QNAV-DIRTY");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);

  // dirty 时普通点击链接：新开标签，A 的未保存内容不丢。
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".cm-content")).toContainText("QNAV-DIRTY");
  await expectActiveDirty(page, true);
  expect(await fileText(page, "nav-a.md")).toBe(DOC_A);

  // 撤销回 clean。B 已开在另一标签：wikilink 普通点击只激活它，不新开、不重复。
  await page.keyboard.press("Meta+z");
  await expect(page.locator(".cm-content")).not.toContainText("QNAV-DIRTY");
  await page.locator(".cm-lp-wikilink", { hasText: "nav-b" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".tab")).toHaveCount(2);

  // 关掉 B，回到 A：wikilink 普通点击 = 当前标签换文档，Back 回 A。
  await page.locator(".tab", { hasText: "nav-b.md" }).click();
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(1);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await leaveLink(page);
  await page.locator(".cm-lp-wikilink", { hasText: "nav-b" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".tab")).toHaveCount(1);
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");

  // 回到 A，⌘-点击 wikilink = 新标签（不替换 A）。
  await leaveLink(page);
  await page.locator(".cm-lp-wikilink", { hasText: "nav-b" }).click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".tab")).toHaveCount(2);
  // 新标签历史为空。
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  // ⌘⏎ 在 wikilink 上同样开新标签（先关掉刚开的 B，避免命中「目标已开」）。
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await goLine(page, 5);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Meta+Enter");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  expect(await fileText(page, "nav-a.md")).toBe(DOC_A);
});

test("迟到装载：源标签在途变 dirty 时改落新标签，不覆盖", async ({ page }) => {
  await stubTauri(page, vault({ snapshotDelayMs: { "nav-b.md": 2500 } }));
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  // 先开 C 标签，给「切走再切回」一个真实目标。
  await page.locator('.ft-row[title="nav-c.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");

  // A → B 的快照停在读盘；在途期间切 C、回 A 并键入。
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await page.locator(".tab", { hasText: "nav-c.md" }).click();
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await leaveLink(page);
  await page.keyboard.type("QNAV-LATE");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);

  // B 回包：源标签已 dirty，按合同改落新标签，A 原样保留。
  await expect(page.locator(".tab")).toHaveCount(3, { timeout: 8000 });
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".cm-content")).toContainText("B 正文");
  await expect(page.locator(".tab.is-dirty")).toContainText("nav-a.md");
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await expect(page.locator(".cm-content")).toContainText("QNAV-LATE");
  expect(await fileText(page, "nav-a.md")).toBe(DOC_A);
});

test("迟到装载：Back/Forward 目标在途变 dirty 时安全放弃", async ({ page }) => {
  await stubTauri(page, vault({ snapshotDelayMs: { "nav-b.md": 1200 } }));
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md", { timeout: 8000 });
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");

  // Forward 的 B 快照在途；焦点仍在编辑器，直接键入（不去点正文：打开提示层会挡住指针，
  // 等它消失就等于等装载完成）。
  await page.keyboard.press("Meta+]");
  await page.keyboard.type("QNAV-FWD");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);
  // 等「正在打开」覆盖层撤下 = 等回包收尾，不能只看回包前的状态。
  await expect(page.locator(".editor-notice")).toBeHidden({ timeout: 8000 });
  // 回包后安全放弃：仍是 A、仍 dirty、不新开标签。
  await expect(page.locator(".tab")).toHaveCount(1, { timeout: 8000 });
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".cm-content")).toContainText("QNAV-FWD");
  await expect(page.locator(".tab.is-dirty")).toHaveCount(1);
});

test("迟到装载：源标签在途被关闭后回包不复活", async ({ page }) => {
  await stubTauri(page, vault({ snapshotDelayMs: { "nav-b.md": 1500 } }));
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(0);
  await page.waitForTimeout(2200);
  await expect(page.locator(".tab")).toHaveCount(0);
  await expect(page.locator(".cm-content")).not.toContainText("B 正文");
});

test("指针手势：中途修饰 / 源会话变化 / 过期按压都不导航", async ({ page }) => {
  await stubTauri(page, vault());
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  const linkPoint = async (): Promise<{ x: number; y: number }> => {
    const box = await page.locator(".cm-lp-link", { hasText: "去 B" }).boundingBox();
    if (box === null) throw new Error("链接没有 bbox");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  // 按下后才按修饰键：两种时序都不导航——① 按下后按住到 mouseup（抬起复查）；
  // ② 按下后把修饰键按下又松开、再 mouseup（keydown 作废，不能只看抬起 flags）。
  for (const modifier of ["Shift", "Alt", "Control", "Meta"]) {
    await leaveLink(page);
    const point = await linkPoint();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.keyboard.down(modifier);
    await page.mouse.up();
    await page.keyboard.up(modifier);
    await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
    await expect(page.locator(".tab")).toHaveCount(1);
  }
  for (const modifier of ["Shift", "Alt", "Control", "Meta"]) {
    await leaveLink(page);
    const point = await linkPoint();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.keyboard.down(modifier);
    await page.keyboard.up(modifier);
    await page.mouse.up();
    await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
    await expect(page.locator(".tab")).toHaveCount(1);
  }

  // 按住期间源会话变化：用程序化 click 切标签（不经过键盘修饰键，避免 keydown 作废层
  // 抢先清掉 pressed，这条就只验「源会话身份」这一层）。
  await page.locator('.ft-row[title="nav-c.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab")).toHaveCount(2);
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await leaveLink(page);
  const changePoint = await linkPoint();
  await page.mouse.move(changePoint.x, changePoint.y);
  await page.mouse.down();
  await page.locator(".tab", { hasText: "nav-c.md" }).evaluate((el) => (el as HTMLElement).click());
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await page.mouse.up();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-c.md");
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect(page.locator(".cm-content")).toContainText("C 正文");

  // 编辑器外抬起清掉过期按压：下一次从外部按下、移回原链接抬起不得导航。
  await page.locator(".tab", { hasText: "nav-a.md" }).click();
  await leaveLink(page);
  const stalePoint = await linkPoint();
  await page.mouse.move(stalePoint.x, stalePoint.y);
  await page.mouse.down();
  const modeline = await page.locator(".modeline").boundingBox();
  if (modeline === null) throw new Error("modeline 没有 bbox");
  await page.mouse.move(modeline.x + 10, modeline.y + 10);
  await page.mouse.up();
  await page.mouse.down();
  await page.mouse.move(stalePoint.x, stalePoint.y);
  await page.mouse.up();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".tab")).toHaveCount(2);
});

test("per-tab 身份：关闭丢弃、split 移动随迁、重命名重映射", async ({ page }) => {
  await stubTauri(page, vault());
  await page.goto("/");

  // 关闭丢弃：A→B 后关掉 B，再开 B 是全新会话，Back 不可用。
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("Meta+w");
  await expect(page.locator(".tab")).toHaveCount(0);
  await openDoc(page, "nav-b.md", "B 正文");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  // split 移动随迁：A→B 后把唯一的 B 标签移到右 pane，Back 仍在右 pane 回 A。
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.keyboard.press("F2");
  await expect(page.locator(".pane-divider")).toBeVisible();
  await page.locator('.ft-row[title="nav-b.md"]').click();
  const strips = page.locator(".tabstrip");
  await expect(strips.nth(1).locator(".tab-name")).toHaveText("nav-b.md");
  await expect(strips.nth(0).locator(".tab")).toHaveCount(0);
  await page.keyboard.press("Meta+[");
  await expect(strips.nth(1).locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await expect(page.locator(".editor-pane").nth(1).locator(".cm-content")).toContainText("A 正文");

  // 重命名重映射：A→B 后把 B 改名，Back / Forward 仍能回到改名后的文件。
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await page.locator('.ft-row[title="nav-b.md"]').click({ button: "right" });
  await page.locator(".ft-menu .ft-menu-item", { hasText: "重命名…" }).click();
  const input = page.locator('.ft-item[data-path="nav-b.md"] .ft-edit');
  await expect(input).toBeVisible();
  await input.fill("nav-b2.md");
  await page.keyboard.press("Enter");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b2.md");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-a.md");
  await page.keyboard.press("Meta+]");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b2.md");
  await expect(page.locator(".cm-content")).toContainText("B 正文");
});

test("vault 切换清空、外部只读与恢复会话都不带历史", async ({ page }) => {
  const vaultB: VaultFixture & { root: string } = {
    root: "/Users/alex/notes-vault-b",
    vault_id: "fixture-vault-b",
    entries: [{ path: "other.md", kind: "file", size: DOC_D.length, mtime_ms: 0 }],
    files: { "other.md": DOC_D },
    links: {},
  };
  const rows: VaultListRow[] = [
    { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 2, tab_count: 1 },
    { id: "fixture-vault-b", path: vaultB.root, name: "notes-vault-b", available: true, last_opened_at: 1, tab_count: 0 },
  ];
  await stubTauri(page, vault({ vaults: rows, switchTo: vaultB }));
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  await page.locator(".cm-lp-link", { hasText: "去 B" }).click();
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  await page.locator(".ft-vault").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".ft-vault-name")).toHaveText("notes-vault-b");
  await openDoc(page, "other.md", "D 正文");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("other.md");
  await expect(page.locator(".cm-content")).toContainText("D 正文");
});

test("外部只读与恢复会话：新会话空历史", async ({ page }) => {
  await stubTauri(
    page,
    vault({ sessions: { "fixture-vault": { tabs: ["nav-b.md"], active: "nav-b.md" } } }),
  );
  await page.addInitScript((externalPath) => {
    const w = window as unknown as { __externalReady: string[] };
    w.__externalReady = [];
    window.addEventListener("lumir:source-ready", (event) => {
      const path = (event as CustomEvent).detail?.path;
      if (path === externalPath) w.__externalReady.push(path);
    });
  }, EXTERNAL_PATH);
  await page.goto("/");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  await expect(page.locator(".cm-content")).toContainText("B 正文");
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");

  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await page.keyboard.type(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".cm-content")).toContainText("external nav body");
  expect(await page.evaluate(() => (window as unknown as { __externalReady: string[] }).__externalReady)).toEqual([]);
  await page.keyboard.press("Meta+[");
  await expect(page.locator(".cm-content")).toContainText("external nav body");
});

test("新标签首次激活：完整 ready 只在装载后补一次，新文档视口与选区回篇首", async ({ page }) => {
  const lines = Array.from({ length: 200 }, (_, index) => `滚动行 ${index + 1}`).join("\n");
  await stubTauri(page, vault({
    files: {
      "nav-a.md": `${DOC_A}\n${lines}`,
      "nav-b.md": `${DOC_B}\n${lines}`,
      "nav-c.md": DOC_C,
      "nav-d.md": DOC_D,
    },
  }));
  await page.goto("/");
  await openDoc(page, "nav-a.md", "A 正文");
  expect(await page.locator(".cm-content").evaluate((content) => {
    const view = (content as unknown as { cmTile: { root: { view: { state: { doc: { lines: number } } } } } }).cmTile.root.view;
    return view.state.doc.lines;
  })).toBeGreaterThan(200);
  await page.locator(".cm-scroller").evaluate((scroller: HTMLElement) => {
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect.poll(() => page.locator(".cm-scroller").evaluate((scroller: HTMLElement) => scroller.scrollTop)).toBeGreaterThan(0);

  await page.locator('.ft-row[title="nav-b.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".tab.is-active .tab-name")).toHaveText("nav-b.md");
  expect(await page.locator(".cm-scroller").evaluate((scroller: HTMLElement) => scroller.scrollTop)).toBe(0);
  expect(await page.locator(".cm-content").evaluate((content) => {
    const view = (content as unknown as { cmTile: { root: { view: { state: { selection: { main: { head: number } } } } } } }).cmTile.root.view;
    return view.state.selection.main.head;
  })).toBe(0);
});
