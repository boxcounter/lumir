// 可激活元素普查与偏离修复场景共用的合成 fixture、桩、各面进入函数与读数（不含用例）。
// 文件名不以 .spec.ts 结尾，Playwright 不把它当用例文件（先例：tauri-stub.ts / parity-checks.ts）。
// 用例与判据分别在 activatable-census.spec.ts 与 fix-activatable-deviations-dec12.spec.ts。

import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { configApplied, noteResolves, openedPaths, openedUrls, stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
import type { FaceId, Hover, Outcome } from "../../unit/activatable-registry";
import { expectCurrentDoc, expectCurrentDocContains } from "./current-doc";

export const fixture = (name: string): string => readFileSync(new URL("../fixtures/activatable-census/" + name, import.meta.url), "utf8");
export const SVG = readFileSync(new URL("../fixtures/markdown-combo/sample.svg", import.meta.url), "utf8");

export function base64Of(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export const NOTE_TWO = "notes/示例笔记二.md";
export const BASE_ENTRIES: VaultFixture["entries"] = [
  { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
  { path: NOTE_TWO, kind: "file", size: 20, mtime_ms: 0 },
  { path: "notes/other.md", kind: "file", size: 20, mtime_ms: 0 },
  { path: "note-three.md", kind: "file", size: 20, mtime_ms: 0 },
  { path: "assets/sample.svg", kind: "file", size: SVG.length, mtime_ms: 0 },
];
export const BASE_FILES: Record<string, string> = {
  [NOTE_TWO]: "# 示例笔记二\n\n笔记二正文。\n",
  "notes/other.md": "# 另一篇\n\n路径链接的落点。\n",
  "note-three.md": "# 笔记三\n\n笔记三正文。\n",
  "assets/sample.svg": SVG,
};
export const RESOLVED_WIKILINK = {
  status: "resolved" as const,
  path: NOTE_TWO,
  candidates: [],
  embed_target: null,
  anchor: { status: "none" as const, heading: null, line: null },
};
export const RESOLVED_EMBED = {
  status: "resolved" as const,
  path: "assets/sample.svg",
  candidates: [],
  embed_target: "attachment" as const,
  anchor: { status: "none" as const, heading: null, line: null },
};

export function vaultOf(doc: string, name: string, extra: Partial<VaultFixture> = {}): VaultFixture {
  const text = fixture(name);
  return {
    entries: [{ path: doc, kind: "file", size: text.length, mtime_ms: 0 }, ...BASE_ENTRIES],
    files: { [doc]: text, ...BASE_FILES },
    links: { "[[示例笔记二]]": RESOLVED_WIKILINK, "![[sample.svg]]": RESOLVED_EMBED },
    attachments: { "assets/sample.svg": base64Of(SVG) },
    noteLinks: { [doc + "\nnote-three.md"]: "note-three.md" },
    ...extra,
  };
}

// ── 面的进入函数 ─────────────────────────────────────────────────────────────

/** 一个面的装配：setup 每个 page 只调一次（addInitScript 类），enter 每次重新进入（goto + 界面步骤）。 */
export interface FaceDriver {
  setup(page: Page): Promise<void>;
  enter(page: Page): Promise<void>;
  /** 键盘手势的落点方式：caret = 把编辑器光标放进元素源码（编辑面），focus = 聚焦元素本身（只读面）。 */
  keyboard: "caret" | "focus";
}

export async function installClipboardStub(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __clip: string }).__clip = text;
        },
        readText: async () => (window as unknown as { __clip?: string }).__clip ?? "",
      },
    });
  });
}

export const FS_KEY = { binding: "Cmd-j", press: "Meta+j" };

export async function openDocument(page: Page, doc: string): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="' + doc + '"]').click();
  await configApplied(page);
  await expectCurrentDoc(page, doc);
}

export async function caretAtText(page: Page, needle: string): Promise<void> {
  await page.evaluate((needle) => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } };
    const view = el.cmTile.root.view;
    const at = view.state.doc.toString().indexOf(needle);
    if (at < 0) throw new Error("fixture 里找不到 " + needle);
    view.dispatch({ selection: { anchor: at } });
    view.focus();
  }, needle);
}

export const EDITOR_DRIVER: FaceDriver = {
  keyboard: "caret",
  async setup(page) {
    await installClipboardStub(page);
    await stubTauri(page, vaultOf("editor.md", "editor.md", { config: { keys: {} } }));
  },
  async enter(page) {
    await openDocument(page, "editor.md");
    await expect(page.locator(".cm-lp-wikilink-resolved")).toHaveCount(1);
    // 三张：`![[sample.svg]]`、套在外链里的徽章、外链里文字 + 图片的混合形态（change fix-linked-image-arrow-wrap-dec13 起普查覆盖套链接的图片）。
    await expect(page.locator(".cm-lp-image img")).toHaveCount(3);
    await page.waitForTimeout(80);
  },
};

// readonly.md 里脚注行与定义刻意放在徽章图片之前：徽章之后的正文 posAtCoords 偏两行（既有缺陷，不是本 change 引入），
// 见 .local/missions/add-gfm-footnotes-dec19/finding-readonly-posAtCoords.md（编排方已向 Alex 立项）。
export const READONLY_PATH = "/tmp/lumir-census/外部文档.md";
export const READONLY_DRIVER: FaceDriver = {
  keyboard: "caret",
  async setup(page) {
    await installClipboardStub(page);
    await stubTauri(page, {
      entries: [{ path: "anchor.md", kind: "file", size: 8, mtime_ms: 0 }],
      files: { "anchor.md": "# a\n" },
      links: {},
      externalFiles: { [READONLY_PATH]: fixture("readonly.md") },
      // 套在应用内笔记链接里的徽章（change fix-linked-image-arrow-wrap-dec13）：vault 外文档没有解析基准，外层链接不可激活，图片照旧放大。
      attachments: { "assets/sample.svg": base64Of(SVG) },
    });
  },
  async enter(page) {
    await page.goto("/");
    await expect(page.locator(".ft-row").first()).toBeVisible();
    await configApplied(page);
    await page.keyboard.press("Meta+p");
    await expect(page.locator(".lumir-qo-input")).toBeFocused();
    await page.locator(".lumir-qo-input").fill(READONLY_PATH);
    await page.keyboard.press("Enter");
    await expect(page.locator(".lumir-qo")).toBeHidden();
    await expectCurrentDocContains(page, "外部文档.md");
    await expect(page.locator(".cm-lp-link").first()).toBeVisible();
    // 徽章图片异步加载：等到终态 <img> 在场再普查（普查要读它的光标、点它）。
    await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  },
};

export const FRONTMATTER_DRIVER: FaceDriver = {
  keyboard: "focus",
  async setup(page) {
    await stubTauri(page, vaultOf("frontmatter.md", "frontmatter.md"));
  },
  async enter(page) {
    await openDocument(page, "frontmatter.md");
    await expect(page.locator(".cm-lp-frontmatter-outer")).toBeVisible();
  },
};

export const TABLE_DRIVER: FaceDriver = {
  keyboard: "focus",
  async setup(page) {
    await installClipboardStub(page);
    await stubTauri(page, vaultOf("table.md", "table.md", { config: { keys: { [FS_KEY.binding]: "table.toggle-fullscreen" } } }));
  },
  async enter(page) {
    await openDocument(page, "table.md");
    await expect(page.locator(".cm-lp-wikilink-resolved")).toHaveCount(1);
    await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
    await page.waitForTimeout(80);
    await caretAtText(page, "| 种类 |");
    await page.keyboard.press(FS_KEY.press);
    await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  },
};

export const CODEBLOCK_DRIVER: FaceDriver = {
  keyboard: "focus",
  async setup(page) {
    await stubTauri(page, vaultOf("codeblock.md", "codeblock.md", { config: { keys: { [FS_KEY.binding]: "code-block.toggle-fullscreen" } } }));
  },
  async enter(page) {
    await openDocument(page, "codeblock.md");
    await expect(page.locator(".cm-lp-codeblock-slot")).toHaveCount(1);
    await page.waitForTimeout(80);
    await caretAtText(page, "https://example.invalid/in-code");
    await page.keyboard.press(FS_KEY.press);
    await expect(page.locator(".lumir-codeblock-fs-overlay")).toBeVisible();
  },
};

export const NOW_S = Math.floor(Date.now() / 1000);
export const HARNESS_DOC = "# 普查宿主文档\n\n第一段正文。\n";
export const PROVIDERS = standardProviders();
export const WRITTEN_IMAGE = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };

export interface HarnessMessage {
  role: string;
  text?: string;
  name?: string;
  summary?: string;
  ts: number;
}

export function harnessDriver(
  messages: HarnessMessage[],
  ready: (page: Page) => Promise<void>,
  after?: (page: Page) => Promise<void>,
  options: { draft?: unknown } = {},
): FaceDriver {
  return {
    keyboard: "focus",
    async setup(page) {
      await installClipboardStub(page);
      await stubTauri(page, {
        entries: [{ path: "harness-note.md", kind: "file", size: HARNESS_DOC.length, mtime_ms: 0 }, ...BASE_ENTRIES],
        files: { "harness-note.md": HARNESS_DOC, ...BASE_FILES },
        links: {},
      });
      await page.addInitScript(
        ({ snapshot, providers, written, draft }) => {
          const w = window as unknown as Record<string, any>;
          const internals = w.__TAURI_INTERNALS__;
          const origInvoke = internals.invoke;
          internals.invoke = async (cmd: string, args: any) => {
            if (cmd === "harness_state") return JSON.stringify(snapshot);
            if (cmd === "harness_list_sessions") return [];
            if (cmd === "harness_draft_get") return draft === null ? null : JSON.stringify(draft);
            if (cmd === "harness_draft_put") return null;
            if (cmd === "harness_send") {
              ((window as unknown as Record<string, unknown[]>).__sent ??= []).push(args.parts_json);
              return null;
            }
            if (cmd === "harness_write_image") return written;
            if (cmd === "harness_read_image") {
              return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
            }
            if (cmd === "harness_abort") return null;
            const result = await origInvoke(cmd, args);
            if (cmd === "config_get" && result?.config) {
              result.config.harness = {
                provider: "mock",
                providers,
                permissions: { allow: [], deny: [] },
                loop_max: 8,
                warn_ctx_pct: 85,
                auto_compact: true,
              };
            }
            return result;
          };
        },
        {
          snapshot: { messages, usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approval: null, warn_ctx_pct: 85 },
          providers: PROVIDERS,
          written: WRITTEN_IMAGE,
          draft: options.draft ?? null,
        },
      );
    },
    async enter(page) {
      await page.goto("/");
      await page.locator('.ft-row[title="harness-note.md"]').click();
      await expect(page.locator(".cm-content")).toContainText("第一段");
      await configApplied(page);
      await page.locator(".lumir-hp-toggle").click();
      await expect(page.locator(".lumir-harness")).toBeVisible();
      await ready(page);
      if (after) await after(page);
    },
  };
}

export const HARNESS_BODY_DRIVER = harnessDriver(
  [{ role: "assistant", text: fixture("harness-body.md"), ts: NOW_S - 30 }],
  async (page) => {
    await expect(page.locator(".lumir-hp-body a.lumir-hp-link")).toHaveCount(2);
    await expect(page.locator(".lumir-hp-body .lumir-hp-pathlink")).toHaveCount(2);
  },
);

export const HARNESS_TOOL_DRIVER = harnessDriver(
  [
    { role: "assistant", text: "读一下。", ts: NOW_S - 30 },
    { role: "tool", name: "vault_read", summary: '{"path":"notes/other.md"}', ts: NOW_S - 20 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-tool-row .lumir-hp-pathlink")).toHaveCount(1);
  },
);

export const HARNESS_BLOCK_DRIVER = harnessDriver(
  [{ role: "assistant", text: fixture("harness-table.md"), ts: NOW_S - 30 }],
  async (page) => {
    const slot = page.locator('.lumir-hp-block-slot[data-hp-block="table"]').first();
    await expect(slot.locator(".lumir-hp-link")).toHaveCount(1, { timeout: 5000 });
    await slot.hover();
    await slot.locator(".lumir-hp-block-fs-trigger").click();
    await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  },
);

export const localStamp = (ts: number): string => {
  const d = new Date(ts * 1000);
  const p = (n: number): string => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
};

export const ASSISTANT_TS = NOW_S - 30;
export const ASSISTANT_TEXT = "收到，这是被摘录的回复。";
export const IMAGE_TEXT =
  "先看这张图\n" + '<image ref="' + WRITTEN_IMAGE.name + '" type="image/png" width="' + WRITTEN_IMAGE.width + '" height="' + WRITTEN_IMAGE.height + '"/>\n' + "这里哪里不对？";
export const FILE_QUOTE = '<quote file="harness-note.md" heading="普查宿主文档" lines="3-3">第一段正文。</quote>\n这条用户消息里含引用卡片';
export const MSG_QUOTE = '<msg-quote role="assistant" at="' + localStamp(ASSISTANT_TS) + '">' + ASSISTANT_TEXT + "</msg-quote>\n这条用户消息里含消息摘录卡";

export const QUOTE_DRAFT_CARD = { kind: "quote", card: { file: "harness-note.md", heading: "普查宿主文档", headingPath: "普查宿主文档", lines: "3-3", text: "第一段正文。" } };
export const MSG_DRAFT_CARD = { kind: "msgquote", card: { role: "assistant", at: ASSISTANT_TS * 1000, text: ASSISTANT_TEXT } };

/** 摘录卡面：transcript 里的文件摘录卡与消息摘录卡 + composer 里同两种卡（草稿恢复）。 */
export const EXCERPT_DRIVER = harnessDriver(
  [
    { role: "assistant", text: ASSISTANT_TEXT, ts: ASSISTANT_TS },
    { role: "user", text: FILE_QUOTE, ts: NOW_S - 40 },
    { role: "user", text: MSG_QUOTE, ts: NOW_S - 20 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qcard")).toHaveCount(2);
    await expect(page.locator(".lumir-hp-composer .lumir-hp-qcard")).toHaveCount(2);
  },
  undefined,
  { draft: { version: 3, text: "AB", caret: 0, cards: [{ card: QUOTE_DRAFT_CARD, at: 1 }, { card: MSG_DRAFT_CARD, at: 2 }], skills: [] } },
);

/** 图片卡面：transcript 里的用户消息图片卡 + composer 里粘贴出的图片卡。 */
export const IMAGECARD_DRIVER = harnessDriver(
  [
    { role: "user", text: IMAGE_TEXT, ts: NOW_S - 40 },
    { role: "assistant", text: "图里第二行的数字算错了。", ts: NOW_S - 30 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qc-thumb[data-thumb-url]")).toHaveCount(1);
    await page.locator(".lumir-hp-composer").click();
    await page.locator(".lumir-hp-composer").evaluate((el) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    });
    await expect(page.locator(".lumir-hp-composer .lumir-hp-qc-thumb .lumir-hp-qc-img")).toBeVisible();
  },
);

export const DRIVERS: Record<FaceId, FaceDriver> = {
  "editor-body": EDITOR_DRIVER,
  "readonly-doc": READONLY_DRIVER,
  "frontmatter-box": FRONTMATTER_DRIVER,
  "table-snapshot": TABLE_DRIVER,
  "codeblock-fullscreen": CODEBLOCK_DRIVER,
  "harness-body": HARNESS_BODY_DRIVER,
  "harness-toolcard": HARNESS_TOOL_DRIVER,
  "harness-imagecard": IMAGECARD_DRIVER,
  "harness-block-fullscreen": HARNESS_BLOCK_DRIVER,
  "excerpt-card": EXCERPT_DRIVER,
};

// ── 读数 ─────────────────────────────────────────────────────────────────────

export interface World {
  urls: number;
  paths: number;
  notes: number;
  tabs: number;
  active: string;
  menu: boolean;
  lightbox: boolean;
  overlays: number;
  toasts: number;
  tree: string;
  highlights: number;
  flashes: number;
  /** 编辑器主选区（anchor:head）；没有编辑器时为空。 */
  sel: string;
  /** 提示文案（toast 文字）。 */
  toastText: string;
  /** 链接菜单是不是引用列表形态（change add-gfm-footnotes-dec19）。 */
  refs: boolean;
  /** 主选区 head 所在行号（1 基；没有编辑器时 0）：判「文档内跳转」——选区离开了被点元素所在的行。 */
  selLine: number;
}

export async function worldOf(page: Page): Promise<World> {
  const dom = await page.evaluate(() => ({
    tabs: document.querySelectorAll(".tab").length,
    active: (document.querySelector(".tab.is-active .tab-name") as HTMLElement | null)?.innerText.trim() ?? "",
    menu: document.querySelector(".lumir-link-menu") !== null,
    refs: document.querySelector(".lumir-link-menu.lumir-link-menu-refs") !== null,
    selLine: (() => {
      const el = document.querySelector(".cm-content") as unknown as { cmTile?: { root: { view: any } } } | null;
      const view = el?.cmTile?.root.view;
      return view === undefined ? 0 : view.state.doc.lineAt(view.state.selection.main.head).number;
    })(),
    // 遮罩 DOM 惰性建立、关闭后只是 hidden：判「打开着」必须看 hidden（编辑器图片双击会先放大、再收起，留下一个 hidden 的遮罩节点）。
    lightbox: document.querySelector(".lumir-lightbox-overlay:not([hidden])") !== null,
    overlays: [".lumir-table-fs-overlay", ".lumir-codeblock-fs-overlay"].filter((s) => {
      const el = document.querySelector(s) as HTMLElement | null;
      return el !== null && !el.hidden && getComputedStyle(el).visibility !== "hidden";
    }).length,
    // 只读文档上的编辑尝试（含 ⌘⏎ / ⌥⏎ 落到非链接处）会弹「以只读方式打开」的通知，那是编辑拦截不是激活。
    toasts: [...document.querySelectorAll(".toast, .lumir-toast")].filter((e) => !/只读方式打开/.test((e as HTMLElement).innerText)).length,
    tree: [...document.querySelectorAll(".ft-row")].map((e) => e.className.replace(/\s+/g, ".") + ":" + (e.getAttribute("title") ?? "")).join("|"),
    highlights: document.querySelectorAll(".cm-line-highlight").length,
    toastText: [...document.querySelectorAll(".toast, .lumir-toast")].filter((e) => !/只读方式打开/.test((e as HTMLElement).innerText)).map((e) => (e as HTMLElement).innerText.trim()).join("|"),
    sel: (() => {
      const el = document.querySelector(".cm-content") as unknown as { cmTile?: { root: { view: any } } } | null;
      const main = el?.cmTile?.root.view.state.selection.main;
      return main === undefined ? "" : main.anchor + ":" + main.head;
    })(),
    flashes: document.querySelectorAll(".is-jump-flash, .is-flash, .cm-quote-jump-flash").length,
  }));
  return {
    ...dom,
    urls: (await openedUrls(page)).length,
    paths: (await openedPaths(page)).length,
    notes: (await noteResolves(page)).length,
  };
}

/** 元素所在的编辑器行号（1 基；不在编辑器里时 0）：classify 判「文档内跳转」的参照。 */
export async function lineOfElement(target: Locator): Promise<number> {
  return target.evaluate((el) => {
    const host = document.querySelector(".cm-content") as unknown as { cmTile?: { root: { view: any } } } | null;
    const view = host?.cmTile?.root.view;
    if (view === undefined || !view.contentDOM.contains(el)) return 0;
    return view.state.doc.lineAt(view.posAtDOM(el)).number;
  });
}

/** 读数差异 → 观测到的结果（词表同 Outcome；「已开切到否则新标签」由声明侧放宽匹配）。 */
export function classify(before: World, after: World, targetLine?: number): Outcome {
  if (after.menu && !before.menu) return after.refs ? "弹出引用列表" : "弹出链接菜单";
  if (after.lightbox && !before.lightbox) return "查看";
  if (after.tabs > before.tabs) return "新标签";
  if (after.urls > before.urls || after.paths > before.paths) return "直接打开";
  if (after.active !== before.active) return "跟随当前标签";
  if (after.tree !== before.tree) return "文件树定位";
  if (after.toasts > before.toasts) return "提示";
  if (after.highlights !== before.highlights || after.flashes > before.flashes) return "跳回";
  // 文档内跳转（脚注）：选区落到被激活元素所在行之外。放光标 / 拖选只改同一行的选区，仍归「进入编辑」。
  if (after.sel !== before.sel && targetLine !== undefined && targetLine > 0 && after.selLine !== targetLine) return "文档内跳转";
  if (after.sel !== before.sel) return "进入编辑";
  return "不激活";
}

export function satisfies(declared: Outcome, observed: Outcome): boolean {
  if (declared === observed) return true;
  // 声明不激活的元素点击时照常把光标放进文本（编辑面的正常行为），不算激活。
  if (declared === "不激活" && observed === "进入编辑") return true;
  // 已开切到否则新标签：落点已开时切过去（观测为「跟随当前标签」式的活动标签变化），未开时新标签。
  if (declared === "已开切到否则新标签") return observed === "新标签" || observed === "跟随当前标签";
  return false;
}

export const CURSOR_JS = (el: Element): string => getComputedStyle(el).cursor;

export function hoverOf(cursor: string): Hover {
  return cursor === "pointer" ? "pointer" : cursor === "zoom-in" ? "zoom-in" : "非手形";
}

