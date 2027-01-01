import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/会话浮层的键盘入口
// Guards: openspec:harness/Harness 空态 tips 与显式新建会话焦点

// change add-harness-session-picker-key-dec15：⌘⇧H 展开 / 收起会话浮层（全局）；空态 tips 第三条。
// 桩与 m303 同构（复制而非导入：spec 文件之间不共享可变桩）。

const DOC = "# 面板基线笔记\n\n第一段，给上下文 chip 一个视口口径。\n";
const DOC_TWO = "# 第二份笔记\n\n切换文档后 chip 必须跟着换读数。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** 两份文档的 vault：只给「chip 随文档切换刷新」用——整页基线那两条仍用单文件 VAULT，
 *  否则左栏多一行会让 `harness-panel-open.png` 这条整页基线无故变红（假回归）。 */
const VAULT_TWO: VaultFixture = {
  entries: [
    { path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "harness-two.md", kind: "file", size: DOC_TWO.length, mtime_ms: 0 },
  ],
  files: { "harness-note.md": DOC, "harness-two.md": DOC_TWO },
  links: {},
};

/** `harness_state` 的零态桩：与 Rust `StateSnapshot::empty` 同形（session.rs：messages 空、
 *  usage 零值、pending_approval null、warn_ctx_pct 85）。真后端对新会话返回的就是这份；
 * 通用 stub 不认识 harness_* 命令，不补这条桩 transcript 会停在未初始化态——那不是用户看到
 * 的空会话形态（HP1 起用量读数随头部栏退场，本条桩只为 messages 空态服务）。
 * M406 起补两条会话清单桩：harness_list_sessions 返回两份合成留存（浮层只列历史会话），
 * harness_delete_session 记录参数并成功返回（行内删除的确认路径）。 */
async function stubHarnessState(
  page: Page,
  sessions: Array<{ session_id: string; first_user_text: string; ts: number }> = [
    { session_id: "s1759912345678-k3x9ab", first_user_text: "帮我整理这份笔记", ts: 1759912345 },
    { session_id: "s1759912000000-a1b2c3", first_user_text: "旧会话草稿", ts: 1759912000 },
  ],
  messages: Array<Record<string, unknown>> = [],
): Promise<void> {
  await page.addInitScript(
    ({ rows, panelMessages }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
      w.__deletedSessions = [] as string[];
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") {
          return JSON.stringify({
            messages: panelMessages,
            usage: { ctx_pct: 0, cache_pct_session: 0 },
            pending_approval: null,
            warn_ctx_pct: 85,
          });
        }
        if (cmd === "harness_list_sessions") return JSON.stringify(rows);
        if (cmd === "harness_delete_session") {
          w.__deletedSessions.push(args.session_id as string);
          return null;
        }
        // 新建会话的成功桩（M350 的幂等语义由 Rust 单测钉住；本层只判界面后果）。
        if (cmd === "harness_new_session") return null;
        return invoke(cmd, args);
      };
    },
    { rows: sessions, panelMessages: messages },
  );
}

async function open(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarnessState(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content").first()).toContainText("第一段");
}

test("⌘⇧H：pane 未开先开并展开会话浮层、焦点进清单；再按收起回会话段", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").first().click();
  await expect(page.locator(".lumir-harness")).toBeHidden();
  await page.keyboard.press("Meta+Shift+KeyH");
  await expect(page.locator(".lumir-harness")).toBeVisible();
  const pop = page.locator(".lumir-hp-sesspop");
  await expect(pop).toBeVisible();
  await expect(pop.locator(".lumir-hp-sesspop-history")).toHaveCount(2);
  await expect(pop.locator(".lumir-hp-sesspop-history").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(pop.locator(".lumir-hp-sesspop-history").nth(1)).toBeFocused();
  await page.keyboard.press("Meta+Shift+KeyH");
  await expect(pop).toBeHidden();
  await expect(page.locator(".lumir-hp-session")).toBeFocused();
  // 文档未被键入
  await expect(page.locator(".cm-content").first()).not.toContainText("H");
});

test("⌘⇧H：composer 持焦时展开浮层，composer 不插入字符；空态 tips 三条", async ({ page }) => {
  await open(page);
  await page.locator(".lumir-hp-toggle").click();
  const empty = page.locator(".lumir-hp-empty");
  await expect(empty.locator(".workspace-tips-item")).toHaveCount(3);
  await expect(empty.locator(".workspace-tips-token")).toHaveText(["⇧ ⌘ A", "⇧ ⌘ H", "⇧ ⌘ N"]);
  await expect(empty.locator(".workspace-tips-label").nth(1)).toHaveText("Harness 会话");
  await expect(empty.locator(".workspace-tips-description").nth(1)).toHaveText("选择并切换。");
  const composer = page.locator(".lumir-hp-composer .cm-content");
  await composer.click();
  await page.keyboard.type("草稿");
  await page.keyboard.press("Meta+Shift+KeyH");
  await expect(page.locator(".lumir-hp-sesspop")).toBeVisible();
  await expect(composer).toHaveText("草稿");
});
