import { expect, type Page } from "@playwright/test";
import { DEMO_VAULT, configApplied, fireQuitBlocked, stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
import { standardProviders } from "./provider-config";
import { expectActiveDirty } from "./current-doc";

// 浮层统一导航合同的矩阵场景的「开场函数」（change propose-popup-nav-contract-dec11；探针
// .local/probes/menu-nav-dec11/probe.spec.ts 的产品化）。
//
// 一个浮层一条 Opener：怎么把页面带到「可打开」的初始态（prepare，含焦点位置）、怎么打开它（open）、
// 根选择器与项选择器、关闭后焦点是否落在登记的归还目标（returnsFocus）。矩阵场景遍历登记表
// （src/popup-registry.ts），**登记表与本表双向对账**：登记了没有开场函数、或有开场函数没登记，都判红。
//
// oracle 只读可访问性面与焦点（aria-selected / aria-activedescendant / document.activeElement），
// 不读实现类名（docs/specs/selector-contract.md 证伪方式的口径）。

const MAIN =
  "# Main\n\nintro text\n\n## One\n\naaa\n\n## Two\n\nbbb\n\n## Three\n\nccc\n\n## Four\n\nddd\n\n" +
  "| 列 | 值 |\n| --- | --- |\n| A | 1 |\n| B | 2 |\n\n" +
  "```ts\nconst a = 1;\nconst b = 2;\n```\n";
const NOTES: Record<string, string> = {
  "main.md": MAIN,
  "alpha.md": "# Alpha\n",
  "alphabet.md": "# Alphabet\n",
  "beta.md": "# Beta\n",
  "gamma.md": "# Gamma\n",
  "delta.md": "# Delta\n",
};
const VAULT: VaultFixture = {
  entries: Object.entries(NOTES).map(([path, text]) => ({ path, kind: "file" as const, size: text.length, mtime_ms: 0 })),
  files: NOTES,
  links: {},
};
const REGISTRY: VaultListRow[] = [
  { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 1757000002000, tab_count: 2 },
  { id: "v-b", path: "/Users/alex/notes-vault", name: "notes-vault", available: true, last_opened_at: 1757000001000, tab_count: 0 },
  { id: "v-c", path: "/Users/alex/work-vault", name: "work-vault", available: true, last_opened_at: 1757000000000, tab_count: 0 },
  { id: "vault-gone", path: "/Volumes/ext/gone", name: "gone", available: false, last_opened_at: null, tab_count: 0 },
];
const SKILLS = Array.from({ length: 6 }, (_, i) => ({
  name: "skill-" + i,
  description: "desc " + i,
  source: "vault",
  user_invocable: true,
  model_invocable: true,
  invocation_valid: true,
}));
const WRITTEN_IMAGE = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };

export interface BootOptions {
  harness?: boolean;
  registry?: boolean;
  /** 额外的 [keys] 覆盖（全屏遮罩的命令入口）。 */
  keys?: Record<string, string>;
  /** [ui] line_numbers 覆盖（行号 gutter 类浮层的开场：默认 off 没有 gutter）。 */
  lineNumbers?: "on" | "off";
}

/** harness 的桩（叠在 tauri-stub 的通用路由之上）：会话清单、Skill 清单、撤回与 Context 读数的快照。 */
async function harnessStubs(page: Page): Promise<void> {
  await page.addInitScript(
    ({ skills, providers, written }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke;
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_skills_list") return skills;
        if (cmd === "harness_draft_get" || cmd === "harness_draft_put") return null;
        if (cmd === "harness_write_image") return written;
        // 写回成功：选定一项后「选中态确实移动」才有判据（评审 r1-delta P3-B；桩缺省的写回会失败并回滚）。
        if (cmd === "config_set_value") return null;
        if (cmd === "harness_read_image") {
          return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        }
        if (cmd === "harness_state") {
          return JSON.stringify({
            messages: [
              { role: "user", text: "POPNAV-FIRST" },
              { role: "assistant", text: "第一轮答复。" },
              { role: "user", text: "POPNAV-LAST" },
              { role: "assistant", text: "第二轮答复。" },
            ],
            usage: { ctx_pct: 40, cache_pct_session: 10, has_usage: true, input_tokens: 1000, cached_tokens: 100, context_window: 131072 },
            pending_approval: null,
            warn_ctx_pct: 85,
            withdrawable: true,
            session_token: 11,
            in_flight: false,
            thinking: { level: "high", supported: false },
          });
        }
        if (cmd === "harness_list_sessions") {
          return JSON.stringify([
            { session_id: "s1759912345678-aaa111", first_user_text: "first session", ts: 1759912345 },
            { session_id: "s1759912345679-bbb222", first_user_text: "second session", ts: 1759912346 },
            { session_id: "s1759912345680-ccc333", first_user_text: "third session", ts: 1759912347 },
          ]);
        }
        const result = await invoke(cmd, args);
        if (cmd === "config_get" && result?.config) {
          // provider 取清单里真实存在的一项：合并浮层打开即把焦点放进「当前项」，当前 provider 必须在清单里。
          result.config.harness = { provider: Object.keys(providers)[0], providers, permissions: { allow: [], deny: [] }, loop_max: 8, warn_ctx_pct: 85, auto_compact: true };
        }
        return result;
      };
    },
    { skills: SKILLS, providers: standardProviders(), written: WRITTEN_IMAGE },
  );
}

export async function boot(page: Page, options: BootOptions = {}): Promise<void> {
  const base = options.registry ? ({ ...DEMO_VAULT, ...VAULT, vaults: REGISTRY } as VaultFixture) : VAULT;
  const config: Record<string, unknown> = {};
  if (options.keys !== undefined) config.keys = options.keys;
  if (options.lineNumbers !== undefined) config.line_numbers = options.lineNumbers;
  const withConfig = Object.keys(config).length === 0 ? base : ({ ...base, config } as VaultFixture);
  await stubTauri(page, withConfig);
  if (options.harness) await harnessStubs(page);
  await page.goto("/");
  await page.locator('.ft-row[title="main.md"]').click();
  await page.locator(".cm-content").first().waitFor();
  await page.waitForFunction(() => document.querySelector(".cm-content")?.textContent?.includes("intro text") === true);
  if (options.keys !== undefined) await configApplied(page);
}

export const EDITOR_CONTENT = ".editor-pane:not(:has(.lumir-harness)) .cm-content";

export async function focusEditor(page: Page): Promise<void> {
  await page.locator(EDITOR_CONTENT).click();
  await page.keyboard.press("Meta+ArrowDown").catch(() => {});
}

async function openHarness(page: Page): Promise<void> {
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(".lumir-hp-composer .cm-content").click();
}

/** 点进表格（caret 进块）后返回。 */
async function caretIntoTable(page: Page): Promise<void> {
  await page.locator(".cm-lp-table").first().click();
}

export interface Opener {
  /** 到达「可打开」的初始态（含焦点位置）。 */
  prepare(page: Page): Promise<void>;
  /** 打开浮层并等到它真正在场。 */
  open(page: Page): Promise<void>;
  /** 根选择器（可见性判据）。 */
  root: string;
  /** 列表项选择器（list / candidate）。 */
  items?: string;
  /** 主动关闭（Esc / ⌃G / Enter 执行）后焦点是否落在登记的归还目标。 */
  returnsFocus(page: Page): Promise<boolean>;
  /** 把焦点移出浮层（被动关闭判据）；缺省聚焦编辑器内容区。 */
  leave?(page: Page): Promise<void>;
  /** Enter 之后浮层是否仍开着（登记表 enter 字段的「面板不关 / 浮层不自动关」）。 */
  staysOpenAfterEnter?: boolean;
  /** Enter 选定聚焦项：先 ↓ 再 Enter，断言被聚焦的那一项成为选中项（aria-checked）——打开时焦点在当前项，Enter 当前项是空操作，没有区分度。 */
  selectsOnEnter?: boolean;
}

const inEditor = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a instanceof HTMLElement && a.closest(".editor-pane:not(:has(.lumir-harness)) .cm-content") !== null;
  });
const activeIs = (page: Page, selector: string): Promise<boolean> =>
  page.evaluate((sel) => {
    const a = document.activeElement;
    return a instanceof HTMLElement && (a.matches(sel) || a.closest(sel) !== null);
  }, selector);
const focusKept = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a === null ? "null" : a.tagName + "." + (typeof a.className === "string" ? a.className : "");
  });

/** 打开前记下焦点，关闭后断言「不动」（hover 提示 / 候选这类不持焦的层）。 */
function unchangedFocus(): { before(page: Page): Promise<void>; after(page: Page): Promise<boolean> } {
  let recorded = "";
  return {
    async before(page) {
      recorded = await focusKept(page);
    },
    async after(page) {
      return (await focusKept(page)) === recorded;
    },
  };
}

export const OPENERS: Record<string, Opener> = {
  // ── 持焦列表类 ────────────────────────────────────────────
  "quick-open": {
    root: ".lumir-qo",
    items: ".lumir-qo-item",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+p");
      await page.locator(".lumir-qo").waitFor({ state: "visible" });
      await page.keyboard.type("a");
      await expect(page.locator(".lumir-qo-item").first()).toBeVisible();
      // 等游标落定再返回：输入后先同步渲染一次（判决未定时游标 -1），120ms 去抖 + 异步存在探测之后补帧才把游标放到首行。
      // 只等到首行可见就返回，调用方读到的 `before` 是补帧之前的 -1，随后补帧把它改成 0——「组合期不得移动游标」会被这次自发的
      // 游标落定误判（评审实测 open() 5–16ms 返回、补帧在 125–138ms；把后续等待改 130ms 即 10/10 红）。
      await expect(page.locator(".lumir-qo-item[aria-selected=true]")).toHaveCount(1);
    },
    returnsFocus: inEditor,
  },
  "bindings-panel": {
    root: ".lumir-bindings-overlay",
    items: ".lumir-bindings-body [role=option]",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+/");
      await page.locator(".lumir-bindings-overlay").waitFor({ state: "visible" });
      await expect(page.locator(".lumir-bindings-body [role=option]").first()).toBeVisible();
    },
    returnsFocus: inEditor,
    staysOpenAfterEnter: true,
  },
  toc: {
    root: ".lumir-toc",
    items: ".lumir-toc-item",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+Shift+o");
      await page.locator(".lumir-toc").waitFor({ state: "visible" });
      await expect(page.locator(".lumir-toc-item").first()).toBeVisible();
    },
    returnsFocus: inEditor,
  },
  "vault-switcher": {
    root: ".vault-pop",
    items: ".vault-list [role=option]",
    prepare: async (page) => {
      await boot(page, { registry: true });
      await focusEditor(page);
    },
    open: async (page) => {
      await page.locator(".ft-vault").click();
      await page.locator(".vault-list").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "tab-menu": {
    root: ".tab-menu",
    items: ".tab-menu [role=menuitem]",
    prepare: async (page) => {
      await boot(page);
      await page.locator('.ft-row[title="beta.md"]').click({ modifiers: ["Meta"] });
      await page.locator(".tab").nth(1).waitFor();
      await focusEditor(page);
    },
    open: async (page) => {
      await page.locator(".tab").first().click({ button: "right" });
      await page.locator(".tab-menu").waitFor({ state: "visible" });
    },
    // 归还目标 = 被点的标签所在的编辑器会话：焦点在编辑器内容区或标签栏本身（不是 body）。
    returnsFocus: async (page) => (await inEditor(page)) || (await activeIs(page, ".tab")),
  },
  "tree-menu": {
    root: ".ft-menu",
    items: ".ft-menu .ft-menu-item",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.locator('.ft-row[title="alpha.md"]').click({ button: "right" });
      await page.locator(".ft-menu").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".ft-row"),
  },
  "link-menu": {
    root: ".lumir-link-menu",
    items: ".lumir-link-menu-item",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
      await page.keyboard.press("Meta+End");
      await page.keyboard.type("\n\n[ext](https://example.com/popnav)\n");
      await expect(page.locator(".cm-content a, .cm-content .cm-lp-link").first()).toBeVisible();
    },
    open: async (page) => {
      await page.locator(".cm-content .cm-lp-link, .cm-content a").last().click();
      await page.locator(".lumir-link-menu").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "gutter-copy-menu": {
    root: ".lumir-gutter-copy-menu",
    items: ".lumir-gutter-copy-menu-item",
    prepare: async (page) => {
      await boot(page, { lineNumbers: "on" });
      await focusEditor(page);
    },
    open: async (page) => {
      const number = page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^1$/ }).first();
      await expect(number).toBeVisible();
      await number.click({ button: "right" });
      await page.locator(".lumir-gutter-copy-menu").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "harness-sel-pop": {
    root: ".lumir-hp-selpop",
    items: ".lumir-hp-selpop-item",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-model").click();
      await page.locator(".lumir-hp-selpop").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-model"),
    staysOpenAfterEnter: true,
    selectsOnEnter: true,
  },
  "harness-perm-pop": {
    root: ".lumir-hp-permpop",
    items: ".lumir-hp-permpop-item",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-perm").click();
      await page.locator(".lumir-hp-permpop").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-perm"),
    staysOpenAfterEnter: true,
    selectsOnEnter: true,
  },
  "harness-sess-pop": {
    root: ".lumir-hp-sesspop",
    items: ".lumir-hp-sesspop-history",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-session").click();
      await page.locator(".lumir-hp-sesspop").waitFor({ state: "visible" });
      await expect(page.locator(".lumir-hp-sesspop-history").first()).toBeVisible();
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-session"),
  },

  // ── 候选类 ───────────────────────────────────────────────
  "link-suggest": {
    root: ".lumir-link-suggest",
    items: ".lumir-link-suggest-item",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+End");
      await page.keyboard.type("\n[[al");
      await page.locator(".lumir-link-suggest").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "harness-skill-menu": {
    root: ".lumir-hp-skill-menu",
    items: ".lumir-hp-skill-menu [role=option]",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.keyboard.type("/");
      await page.locator(".lumir-hp-skill-menu:not([hidden])").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-composer"),
  },

  "harness-path-mention": {
    root: ".lumir-hp-path-menu",
    items: ".lumir-hp-path-menu [role=option]",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.keyboard.type("@a");
      await page.locator(".lumir-hp-path-menu").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-composer"),
  },

  // ── 非列表类 ──────────────────────────────────────────────
  search: {
    root: ".cm-search, .lumir-search",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+f");
      await page.locator(".cm-search, .lumir-search").first().waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "goto-line": {
    root: ".lumir-goto",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Alt+g");
      await page.locator(".lumir-goto").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "settings-panel": {
    root: ".lumir-set-panel",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+Comma");
      await page.locator(".lumir-set-panel").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "content-width-popover": {
    root: "#lumir-content-width-popover",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.locator(".modeline-content-width").click();
      await page.locator("#lumir-content-width-popover").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".modeline-content-width"),
  },
  "cron-popover": {
    root: "#lumir-cron-popover",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
      // 无任务时后端不推 cron:state，手动把指示钮置为可见的 idle 态再点开（无后端时列表读空态）。
      await page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>(".modeline-cron");
        if (!btn) return;
        btn.hidden = false;
        btn.dataset.state = "idle";
        btn.title = "定时任务：空闲";
        btn.setAttribute("aria-label", btn.title);
      });
    },
    open: async (page) => {
      await page.locator(".modeline-cron").click();
      await page.locator("#lumir-cron-popover").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".modeline-cron"),
  },
  "table-fullscreen": {
    root: ".lumir-table-fs-overlay",
    prepare: async (page) => {
      await boot(page, { keys: { "Cmd-j": "table.toggle-fullscreen", "Cmd-k": "code-block.toggle-fullscreen" } });
      await caretIntoTable(page);
    },
    open: async (page) => {
      await page.keyboard.press("Meta+j");
      await page.locator(".lumir-table-fs-overlay").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "code-block-fullscreen": {
    root: ".lumir-codeblock-fs-overlay",
    prepare: async (page) => {
      await boot(page, { keys: { "Cmd-j": "table.toggle-fullscreen", "Cmd-k": "code-block.toggle-fullscreen" } });
      await page.locator(".cm-lp-codeblock, .cm-content .cm-line:has-text('const a')").first().click();
    },
    open: async (page) => {
      await page.keyboard.press("Meta+k");
      await page.locator(".lumir-codeblock-fs-overlay").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "tree-confirm": {
    root: ".ft-confirm",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
    },
    open: async (page) => {
      await page.locator('.ft-row[title="alpha.md"]').click({ button: "right" });
      await page.locator(".ft-menu").waitFor({ state: "visible" });
      await page.locator(".ft-menu .ft-menu-item", { hasText: /废纸篓|Trash/ }).click();
      await page.locator(".ft-confirm").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".ft-row"),
  },
  lightbox: {
    root: ".lumir-lightbox-overlay",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-composer").evaluate((el) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
        el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
      });
      const thumb = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard .lumir-hp-qc-thumb");
      await expect(thumb.locator(".lumir-hp-qc-img")).toBeVisible();
      await thumb.focus();
      await page.keyboard.press("Enter");
      await page.locator(".lumir-lightbox-overlay").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-qc-thumb"),
  },
  "quit-save-all-dialog": {
    root: ".lumir-quit-overlay",
    prepare: async (page) => {
      await boot(page);
      await focusEditor(page);
      await page.keyboard.type("POPNAV-DIRTY");
      await expectActiveDirty(page, true);
    },
    open: async (page) => {
      await fireQuitBlocked(page);
      await page.locator(".lumir-quit-overlay").waitFor({ state: "visible" });
    },
    returnsFocus: inEditor,
  },
  "harness-ctx-pop": {
    root: ".lumir-hp-ctxpop",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-ctx").hover();
      await page.locator(".lumir-hp-ctxpop").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-composer"),
  },
  "harness-eff-hint": {
    root: ".lumir-hp-effhint",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-eff-reading").hover();
      await page.locator(".lumir-hp-effhint").waitFor({ state: "visible" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-composer"),
  },
  "harness-withdraw-preview": {
    root: ".is-withdraw-preview",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async (page) => {
      await page.locator(".lumir-hp-msg-user").last().hover();
      const button = page.locator(".lumir-hp-withdraw");
      await button.waitFor({ state: "visible" });
      await button.hover();
      await page.locator(".is-withdraw-preview").first().waitFor({ state: "attached" });
    },
    returnsFocus: (page) => activeIs(page, ".lumir-hp-composer"),
  },

  // ── pane 层 ──────────────────────────────────────────────
  "harness-panel": {
    root: ".lumir-harness",
    prepare: async (page) => {
      await boot(page, { harness: true });
      await openHarness(page);
    },
    open: async () => {},
    returnsFocus: async () => true,
  },
};

export { unchangedFocus };
