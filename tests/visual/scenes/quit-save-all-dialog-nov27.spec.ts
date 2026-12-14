// 退出前的保存全部确认弹框（change add-quit-save-all-dialog-nov27）。
//
// 这一层守**结构、计算属性与交互边界**：居中遮罩 / 卡片 token / 主次按钮层级 / 三主题
// eink 规则 / 初始焦点 / Tab 圈定 / Escape 等于取消 / 背景 inert / 关闭后焦点还原 /
// 连续 quit_blocked 单弹框 / 保存中禁用 / 保存失败留场 / 保存成功后经受控命令退出。
//
// 纯逻辑（保存 → 复查 → 退出、代次、单飞、退出被拒）归 `tests/unit/quit-flow.test.ts`；
// 后端复核归 `src-tauri/src/commands.rs` 单测；真机整链路归场景 884（本轮不执行）。
//
// **像素基线**：change add-quit-save-all-dialog-nov27 的三主题整页截图已由主会话代 Alex
// 自审批准（2026-11-27），正式基线经 `scripts/visual/run.sh --update` 生成。
// change quit-discard-all-dec06 增加「放弃全部并退出」两阶段后，初始态基线（三张）与新增的
// 第二确认基线（`quit-discard-confirm-{theme}.png`，三张）都待 Alex 过目候选后一起更新；
// 本轮候选在 `.local/reviews/quit-discard-all-dec06/`，不 `--update`、不提供测试内旁路。

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { DEMO_VAULT, fireQuitBlocked, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:multi-tabs/退出前的保存全部确认
// Guards: openspec:multi-tabs/保存全部（document.save-all）

const DOC = "# 退出确认\n\nQDLG-ALPHA 合成文档，只给弹框一个背景。\n";
const DOC2 = "# 第二份退出确认\n\nQDLG-BETA 合成文档，用来验 dirty 数。\n";

const VAULT: VaultFixture = {
  ...DEMO_VAULT,
  entries: [
    { path: "quit-note.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "quit-note-2.md", kind: "file", size: DOC2.length, mtime_ms: 0 },
  ],
  files: { "quit-note.md": DOC, "quit-note-2.md": DOC2 },
};

/** `app_quit` / `app_discard_all_quit` 桩 + 调用记录（真后端会退出进程，chromium 里只记录）。
 *  `delayMs` / `discardDelayMs` 造「退出 / 清理在途」现场；`reject` / `discardReject` 造后端
 *  拒绝（普通退出是 `quit_blocked_dirty`，显式 discard 是删除失败）。 */
async function stubAppQuit(
  page: Page,
  opts: {
    delayMs?: number;
    reject?: boolean;
    saveDelayMs?: number;
    discardDelayMs?: number;
    discardReject?: boolean;
  } = {},
): Promise<void> {
  await page.addInitScript((spec) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__quitCalls = 0;
    w.__discardCalls = 0;
    w.__discardArgs = [];
    w.__saveCalls = 0;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "app_quit") {
        // 本包装拦在桩的 invoke 之前，桩的 `__invokes` 记不到它；补记一条，
        // 「保存先于退出」的顺序判据才有两个可比的读数。
        (w.__invokes as string[]).push(cmd);
        w.__quitCalls += 1;
        if (spec.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, spec.delayMs));
        if (spec.reject === true) throw { code: "quit_blocked_dirty", message: "仍有未保存的修改，未退出" };
        return null;
      }
      if (cmd === "app_discard_all_quit") {
        (w.__invokes as string[]).push(cmd);
        w.__discardCalls += 1;
        w.__discardArgs.push(args);
        if (spec.discardDelayMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, spec.discardDelayMs));
        }
        if (spec.discardReject === true) {
          throw { code: "recovery_discard_failed", message: "无法删除崩溃备份" };
        }
        return null;
      }
      if (cmd === "document_save") {
        w.__saveCalls += 1;
        if (spec.saveDelayMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, spec.saveDelayMs));
        }
      }
      return invoke(cmd, args);
    };
  }, opts);
}

async function quitCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __quitCalls?: number }).__quitCalls ?? 0);
}

async function discardCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __discardCalls?: number }).__discardCalls ?? 0);
}

async function discardArgs(page: Page): Promise<Array<{ dirty_paths: string[] }>> {
  return page.evaluate(
    () => ((window as unknown as { __discardArgs?: Array<{ dirty_paths: string[] }> }).__discardArgs ?? []).slice(),
  );
}

async function saveCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __saveCalls?: number }).__saveCalls ?? 0);
}

async function invokeNames(page: Page): Promise<string[]> {
  return page.evaluate(() => ((window as unknown as { __invokes?: string[] }).__invokes ?? []).slice());
}

async function fileText(page: Page, path: string): Promise<string | undefined> {
  return page.evaluate(
    (p) => (window as unknown as { __fileText?: (path: string) => string | undefined }).__fileText?.(p),
    path,
  );
}

async function openDirtyDoc(page: Page): Promise<void> {
  await page.locator('.ft-row[title="quit-note.md"]').click();
  const content = page.locator(".cm-content");
  await expect(content).toContainText("QDLG-ALPHA");
  await content.click();
  await page.keyboard.type("QDLG-DIRTY");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
}

/** 第二份 dirty：点树行在活跃 pane 里开新标签（树入口 intent = new），再键入一个标记。 */
async function openSecondDirtyDoc(page: Page): Promise<void> {
  await page.locator('.ft-row[title="quit-note-2.md"]').click();
  const content = page.locator(".cm-content");
  await expect(content).toContainText("QDLG-BETA");
  await content.click();
  await page.keyboard.type("QDLG-SECOND");
  await expect(page.locator(".modeline-path")).toContainText("quit-note-2.md");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
}

/** 进入第二确认；arm 间隔（500ms）是产品对同位置双击的防线，测试也必须等过它。 */
async function enterConfirmDiscard(page: Page): Promise<void> {
  await page.locator(".lumir-quit-btn-danger").click();
  await expect(page.locator("#lumir-quit-title")).toHaveText("放弃全部未保存的修改？");
  await page.waitForTimeout(550);
}

/** token 的计算值（把 `var(--x)` 落到一个探针元素的颜色上再读回），用于跨主题逐值对账。 */
async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("div");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, token);
}

async function setTheme(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.dataset.theme = next;
  }, theme);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
}

test("dirty 时 quit_blocked 弹出居中模态：三条动作 / Discard danger 分离 / 初始焦点 Save", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);

  await fireQuitBlocked(page);

  const overlay = page.locator(".lumir-quit-overlay");
  const card = page.locator(".lumir-quit-card");
  await expect(overlay).toBeVisible();
  await expect(card).toHaveAttribute("role", "dialog");
  await expect(card).toHaveAttribute("aria-modal", "true");
  await expect(card).toHaveAttribute("aria-labelledby", "lumir-quit-title");
  await expect(card).toHaveAttribute("aria-describedby", "lumir-quit-body");
  await expect(page.locator("#lumir-quit-title")).toHaveText("有未保存的修改");
  await expect(page.locator("#lumir-quit-body")).toContainText("保存失败时不会退出");

  const buttons = card.getByRole("button");
  await expect(buttons).toHaveCount(3);
  const primary = card.getByRole("button", { name: "保存全部并退出" });
  const discard = card.getByRole("button", { name: "放弃全部并退出" });
  const cancel = card.getByRole("button", { name: "取消" });
  await expect(primary).toBeVisible();
  await expect(discard).toBeVisible();
  await expect(cancel).toBeVisible();

  // Discard 是 destructive：颜色 / 边框都取 --danger，且与取消 / 保存分开（不是默认焦点）。
  const danger = await tokenColor(page, "--danger");
  expect(await discard.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
  expect(await discard.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(danger);
  const discardBox = await discard.boundingBox();
  const cancelBox = await cancel.boundingBox();
  expect(discardBox).not.toBeNull();
  expect(cancelBox).not.toBeNull();
  expect(cancelBox!.x - (discardBox!.x + discardBox!.width)).toBeGreaterThan(24);

  // 居中：卡片中心与 1200×800 视口中心重合（flex 居中）。
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs((box!.x + box!.width / 2) - 600)).toBeLessThan(1.5);
  expect(Math.abs((box!.y + box!.height / 2) - 400)).toBeLessThan(1.5);

  // 遮罩：fixed 全窗、scrim 底色、z-index 高于设置面板（30）。
  const overlayStyle = await overlay.evaluate((el) => {
    const s = getComputedStyle(el);
    return { position: s.position, top: s.top, left: s.left, zIndex: s.zIndex, display: s.display };
  });
  expect(overlayStyle.position).toBe("fixed");
  expect(overlayStyle.top).toBe("0px");
  expect(overlayStyle.left).toBe("0px");
  expect(overlayStyle.zIndex).toBe("40");
  expect(overlayStyle.display).toBe("flex");
  expect(await overlay.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    await tokenColor(page, "--scrim"),
  );

  // 背景 inert；默认焦点仍主按钮（MUST NOT 落在 destructive 上）。
  expect(await page.evaluate(() => document.getElementById("app")?.inert)).toBe(true);
  await expect(primary).toBeFocused();
  await expect(discard).not.toBeFocused();
});

test("Tab / Shift+Tab 在弹框内循环（三条动作），Escape 等同取消并还原焦点", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  const primary = page.locator(".lumir-quit-btn-primary");
  const cancel = page.locator(".lumir-quit-btn-secondary");
  const discard = page.locator(".lumir-quit-btn-danger");
  await expect(primary).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(discard).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(primary).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cancel).toBeFocused();

  // Escape = 取消：弹框关闭、不退出、背景解除 inert、焦点回到打开前的编辑器元素。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-quit-overlay")).toBeHidden();
  expect(await quitCalls(page)).toBe(0);
  expect(await discardCalls(page)).toBe(0);
  expect(await page.evaluate(() => document.getElementById("app")?.inert)).toBe(false);
  expect(
    await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null),
  ).toBe(true);
  // 内容仍在：取消不保存也不丢弃。
  await expect(page.locator(".cm-content")).toContainText("QDLG-DIRTY");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
});

test("点「取消」只关闭弹框；连续 quit_blocked 不叠弹", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);

  await fireQuitBlocked(page);
  await fireQuitBlocked(page);
  await fireQuitBlocked(page);
  await expect(page.locator(".lumir-quit-card")).toHaveCount(1);
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();

  await page.locator(".lumir-quit-btn-secondary").click();
  await expect(page.locator(".lumir-quit-overlay")).toBeHidden();
  await expect(page.locator(".lumir-quit-card")).toHaveCount(1); // 卡片还在 DOM，只是遮罩 hidden
  expect(await quitCalls(page)).toBe(0);

  // 再次拦截仍能打开同一实例（不是新建第二份）。
  await fireQuitBlocked(page);
  await expect(page.locator(".lumir-quit-card")).toHaveCount(1);
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
});

// ---------------------------------------------------------------------------
// change quit-discard-all-dec06：「放弃全部并退出」两阶段（结构 / 计算属性 / 交互）
// ---------------------------------------------------------------------------

test("第一阶段 Discard 只切同一 card：实时 dirty 数、零保存 / 零清理 / 零退出、磁盘不变", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await openSecondDirtyDoc(page);
  await fireQuitBlocked(page);

  const card = page.locator(".lumir-quit-card");
  const namesBefore = await invokeNames(page);
  const savesBefore = namesBefore.filter((name) => name === "document_save").length;

  await page.locator(".lumir-quit-btn-danger").click();

  // 同一个 card 换成第二确认：不叠遮罩、不新建实例。
  await expect(card).toHaveCount(1);
  await expect(page.locator(".lumir-quit-overlay")).toHaveCount(1);
  await expect(page.locator("#lumir-quit-title")).toHaveText("放弃全部未保存的修改？");
  await expect(page.locator("#lumir-quit-body")).toContainText("2 个标签");
  await expect(page.locator(".lumir-quit-btn-danger")).toHaveText("放弃并退出");
  // 第二确认只有「放弃并退出 / 取消」：保存全部并退出不再展示（脱离 Tab 圈）。
  await expect(page.locator(".lumir-quit-btn-primary")).toBeHidden();
  // 默认焦点是安全动作 Cancel，MUST NOT 落在 destructive 上。
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeFocused();
  await expect(page.locator(".lumir-quit-btn-danger")).not.toBeFocused();

  // 零副作用：不保存、不清理、不退出。
  expect(await discardCalls(page)).toBe(0);
  expect(await quitCalls(page)).toBe(0);
  const namesAfter = await invokeNames(page);
  expect(namesAfter.filter((name) => name === "document_save").length).toBe(savesBefore);
  expect(namesAfter.filter((name) => name === "app_discard_all_quit").length).toBe(0);
  expect(await fileText(page, "quit-note.md")).toBe(DOC);
  expect(await fileText(page, "quit-note-2.md")).toBe(DOC2);
});

test("第二确认：Tab 圈定在可见动作内，Escape 完整取消并保留两份 dirty", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await openSecondDirtyDoc(page);
  await fireQuitBlocked(page);
  await enterConfirmDiscard(page);

  const cancel = page.locator(".lumir-quit-btn-secondary");
  const discard = page.locator(".lumir-quit-btn-danger");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(discard).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-quit-overlay")).toBeHidden();
  expect(await discardCalls(page)).toBe(0);
  expect(await quitCalls(page)).toBe(0);
  expect(await page.evaluate(() => document.getElementById("app")?.inert)).toBe(false);
  // 前台仍是第二份，未保存内容没有随取消消失。
  await expect(page.locator(".cm-content")).toContainText("QDLG-SECOND");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
  expect(await fileText(page, "quit-note.md")).toBe(DOC);
  expect(await fileText(page, "quit-note-2.md")).toBe(DOC2);
});

test("确认页收到重复 quit_blocked：不叠卡、不重置阶段", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);
  await enterConfirmDiscard(page);

  await fireQuitBlocked(page);
  await fireQuitBlocked(page);
  await expect(page.locator(".lumir-quit-card")).toHaveCount(1);
  await expect(page.locator("#lumir-quit-title")).toHaveText("放弃全部未保存的修改？");
  await expect(page.locator(".lumir-quit-btn-danger")).toHaveText("放弃并退出");
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeFocused();
  expect(await discardCalls(page)).toBe(0);
});

test("最终确认：只发一次显式 discard，退出在途全部动作禁用、Escape 被忽略", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page, { discardDelayMs: 600 });
  await page.goto("/");
  await openDirtyDoc(page);
  await openSecondDirtyDoc(page);
  await fireQuitBlocked(page);
  await enterConfirmDiscard(page);

  await page.locator(".lumir-quit-btn-danger").click();
  // 没有在途备份时，清理准备在一个微任务内完成；busy 的稳定可观察态是「正在退出」。
  await expect(page.locator(".lumir-quit-status")).toHaveText("正在退出", { timeout: 5000 });
  await expect(page.locator(".lumir-quit-btn-danger")).toBeDisabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeDisabled();
  await expect(page.locator(".lumir-quit-btn-primary")).toBeDisabled();
  await expect(page.locator(".lumir-quit-card")).toHaveAttribute("aria-busy", "true");

  // 清理 / 退出在途：Escape 与重复点击都不得启动第二个请求，也不得关层。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
  expect(await discardCalls(page)).toBe(1);
  expect(await quitCalls(page)).toBe(0);

  const args = await discardArgs(page);
  expect(args).toHaveLength(1);
  expect([...args[0].dirty_paths].sort()).toEqual(["quit-note-2.md", "quit-note.md"]);
  await page.waitForTimeout(200);
  expect(await discardCalls(page)).toBe(1);
});

test("显式 discard 被后端拒绝：弹框留场、错误可见、恢复备份保护、不自动重试", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page, { discardReject: true });
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);
  await enterConfirmDiscard(page);

  await page.locator(".lumir-quit-btn-danger").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("退出请求未被受理，应用未退出；请重试");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
  await expect(page.locator(".lumir-quit-btn-danger")).toBeEnabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeEnabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeFocused();
  expect(await discardCalls(page)).toBe(1);

  // 失败后恢复备份保护：dirty 路径的 recovery_backup 必须排在 discard 命令之后。
  await expect
    .poll(async () => (await invokeNames(page)).filter((name) => name === "recovery_backup").length)
    .toBeGreaterThan(0);
  const names = await invokeNames(page);
  expect(names.lastIndexOf("recovery_backup")).toBeGreaterThan(names.lastIndexOf("app_discard_all_quit"));

  // 不自动重试：留两拍后仍然只有一次 discard 尝试，修改仍在。
  await page.waitForTimeout(200);
  expect(await discardCalls(page)).toBe(1);
  await expect(page.locator(".cm-content")).toContainText("QDLG-DIRTY");
  await expect(page.locator(".modeline-path")).toContainText("未保存");
});

test("有文档保存在写盘时最终确认被拒绝：failed(busy)、焦点回 Cancel、零 discard", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page, { saveDelayMs: 3000 });
  await page.goto("/");
  await openDirtyDoc(page);

  // 先按 ⌘S 开始一次真实写盘，再在写盘在途时打开退出确认。
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+s");
  await fireQuitBlocked(page);
  await enterConfirmDiscard(page);
  expect(await saveCalls(page)).toBeGreaterThan(0);

  await page.locator(".lumir-quit-btn-danger").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("仍有保存正在进行，暂时无法放弃；请稍后重试");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeFocused();
  await expect(page.locator(".lumir-quit-btn-danger")).toBeEnabled();
  expect(await discardCalls(page)).toBe(0);
});

test("保存全部并退出：脏内容落盘后经受控命令退出（顺序可核）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  await page.locator(".lumir-quit-btn-primary").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("正在退出");
  await expect(page.locator(".lumir-quit-btn-primary")).toBeDisabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeDisabled();

  expect(await quitCalls(page)).toBe(1);
  expect(await fileText(page, "quit-note.md")).toContain("QDLG-DIRTY");
  const names = await invokeNames(page);
  const saveAt = names.lastIndexOf("document_save");
  const quitAt = names.lastIndexOf("app_quit");
  expect(saveAt).toBeGreaterThanOrEqual(0);
  expect(quitAt).toBeGreaterThan(saveAt);
  // 保存全部屏障自己的状态日志走到 ok（与 880 的机器判据同源）。
  await expect(page.locator("span", { hasText: /^save-all-log .*s\d+:g\d+:ok$/ })).toHaveCount(1);
});

test("保存失败：弹框留场、错误可见、不退出、不自动重试", async ({ page }) => {
  await stubTauri(page, {
    ...VAULT,
    failures: { document_save: { code: "document_conflict", message: "文件已被外部修改，请先协调冲突" } },
  });
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  await page.locator(".lumir-quit-btn-primary").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("未能保存全部更改，退出已取消；请处理提示后重试");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
  await expect(page.locator(".lumir-quit-btn-primary")).toBeEnabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeEnabled();
  await expect(page.locator(".modeline-path")).toContainText("未保存");
  await expect(page.locator(".cm-content")).toContainText("QDLG-DIRTY");
  expect(await quitCalls(page)).toBe(0);

  // 不自动重试：留两拍后仍然只有一次保存尝试、零次退出。
  const before = (await invokeNames(page)).filter((name) => name === "document_save").length;
  await page.waitForTimeout(200);
  const after = (await invokeNames(page)).filter((name) => name === "document_save").length;
  expect(before).toBe(1);
  expect(after).toBe(1);
  expect(await quitCalls(page)).toBe(0);
});

test("退出被后端拒绝：弹框留场、错误可见、不自动重试", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page, { reject: true });
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  await page.locator(".lumir-quit-btn-primary").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("退出请求未被受理，应用未退出；请重试");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();
  await expect(page.locator(".lumir-quit-btn-primary")).toBeEnabled();
  expect(await quitCalls(page)).toBe(1);
  await page.waitForTimeout(200);
  expect(await quitCalls(page)).toBe(1);
});

test("保存进行中：三条按钮禁用、取消意图被忽略", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page, { saveDelayMs: 600 });
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  await page.locator(".lumir-quit-btn-primary").click();
  await expect(page.locator(".lumir-quit-status")).toHaveText("正在保存全部更改，完成后将退出");
  await expect(page.locator(".lumir-quit-btn-primary")).toBeDisabled();
  await expect(page.locator(".lumir-quit-btn-secondary")).toBeDisabled();
  await expect(page.locator(".lumir-quit-btn-danger")).toBeDisabled();

  // 保存中按 Escape：被消费但不关层（关闭后保存完成仍退出就违背「取消只关弹框」）。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-quit-overlay")).toBeVisible();

  // 保存完成后进入退出（受控命令恰好一次）。
  await expect(page.locator(".lumir-quit-status")).toHaveText("正在退出", { timeout: 5000 });
  expect(await quitCalls(page)).toBe(1);

  // 退出在途时后端又拦下一次（ExitRequested 再次看到 dirty）：回到失败态、按钮重新可用，
  // 不叠弹、不自动重试；旧的退出请求不得把状态改回去。
  await fireQuitBlocked(page);
  await expect(page.locator(".lumir-quit-status")).toHaveText("退出请求未被受理，应用未退出；请重试");
  await expect(page.locator(".lumir-quit-btn-primary")).toBeEnabled();
  await expect(page.locator(".lumir-quit-card")).toHaveCount(1);
  expect(await quitCalls(page)).toBe(1);
});

test("三主题 token：遮罩 / 卡片 / 主次按钮逐值对账（eink 1.4px、无阴影）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  const card = page.locator(".lumir-quit-card");
  const primary = page.locator(".lumir-quit-btn-primary");
  const secondary = page.locator(".lumir-quit-btn-secondary");
  const dangerButton = page.locator(".lumir-quit-btn-danger");
  const overlay = page.locator(".lumir-quit-overlay");

  for (const theme of ["light", "dark", "eink"] as const) {
    await setTheme(page, theme);
    const accentFill = await tokenColor(page, "--accent-fill");
    const accentText = await tokenColor(page, "--accent-fill-text");
    const previewBg = await tokenColor(page, "--preview-bg");
    const border = await tokenColor(page, "--border");
    const text2 = await tokenColor(page, "--text-2");
    const danger = await tokenColor(page, "--danger");

    const cardStyle = await card.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        background: s.backgroundColor,
        color: s.color,
        borderColor: s.borderTopColor,
        borderWidth: s.borderTopWidth,
        boxShadow: s.boxShadow,
        radius: s.borderTopLeftRadius,
      };
    });
    expect(cardStyle.background).toBe(previewBg);
    expect(cardStyle.borderColor).toBe(border);
    expect(cardStyle.radius).toBe("10px");
    if (theme === "eink") {
      // eink 线宽档（规则⑦⑧）：1.4px 在 dsf=1 下被折成整数设备像素，computed 读回是 1px
      // （M293 实测；与 m133 / m734 的 eink 断言同一口径）——从样式表规则读声明值。
      const declared = await page.evaluate(() => {
        for (const sheet of Array.from(document.styleSheets)) {
          for (const rule of Array.from(sheet.cssRules)) {
            if (
              rule instanceof CSSStyleRule &&
              rule.selectorText.includes(':root[data-theme="eink"] .lumir-quit-card')
            ) {
              return { borderWidth: rule.style.borderWidth, boxShadow: rule.style.boxShadow };
            }
          }
        }
        return null;
      });
      expect(declared).toEqual({ borderWidth: "1.4px", boxShadow: "none" });
      expect(cardStyle.borderWidth).toBe("1px"); // used value 取整后的读数
      expect(cardStyle.boxShadow).toBe("none");
      expect(await overlay.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        await tokenColor(page, "--scrim"),
      );
    } else {
      expect(cardStyle.borderWidth).toBe("1px");
      expect(cardStyle.boxShadow).not.toBe("none");
    }

    expect(await primary.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(accentFill);
    expect(await primary.evaluate((el) => getComputedStyle(el).color)).toBe(accentText);
    expect(await secondary.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    expect(await secondary.evaluate((el) => getComputedStyle(el).color)).toBe(text2);
    expect(await secondary.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(border);

    // Discard：danger 押色 + 透明底 + 与取消 / 保存分离（margin-right auto）。
    expect(await dangerButton.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
    expect(await dangerButton.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(danger);
    expect(await dangerButton.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    expect(await dangerButton.evaluate((el) => getComputedStyle(el).marginRight)).not.toBe("0px");
    if (theme === "eink") {
      const declared = await page.evaluate(() => {
        for (const sheet of Array.from(document.styleSheets)) {
          for (const rule of Array.from(sheet.cssRules)) {
            if (
              rule instanceof CSSStyleRule &&
              rule.selectorText.includes(':root[data-theme="eink"] .lumir-quit-btn-danger')
            ) {
              return { borderWidth: rule.style.borderWidth };
            }
          }
        }
        return null;
      });
      expect(declared).toEqual({ borderWidth: "1.4px" });
    }
  }
});

test("三主题整页基线：退出确认（初始 + 放弃第二确认，light / dark / eink）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubAppQuit(page);
  await page.goto("/");
  await openDirtyDoc(page);
  await fireQuitBlocked(page);

  for (const theme of ["light", "dark", "eink"] as const) {
    await setTheme(page, theme);
    await expect(page.locator(".lumir-quit-card")).toBeVisible();
    await expectScreenshot(page, `quit-dialog-${theme}.png`);
  }

  // 第二确认（change quit-discard-all-dec06）：新基线待 Alex 过目候选后与初始态一起更新。
  await page.locator(".lumir-quit-btn-danger").click();
  await expect(page.locator("#lumir-quit-title")).toHaveText("放弃全部未保存的修改？");
  for (const theme of ["light", "dark", "eink"] as const) {
    await setTheme(page, theme);
    await expect(page.locator(".lumir-quit-card")).toBeVisible();
    await expectScreenshot(page, `quit-discard-confirm-${theme}.png`);
  }
});
