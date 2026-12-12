// change add-activatable-registry-gate-dec11（ADR 0010 对齐链第 3 环，第 6 条「强制执行」的运行时层）：
// 可激活元素普查。遍历 tests/unit/activatable-registry.ts 的登记表，进入每个登记的面，
//   ① 遍历该面内容根下全部元素：计算 cursor 为 pointer / zoom-in 的元素 MUST 命中该面某条登记的选择器
//      （漏登的手形元素判红）；
//   ② 空声明的面（frontmatter 属性盒、代码块全屏）内容根下 MUST 没有任何手形元素；
//   ③ 对每条登记的元素类别，实测三态 hover 外观（不按修饰键 / 按住 ⌘ / 按住 ⌃）与七种手势里能在 chromium 里
//      合成的结果（普通点击、⌘-点击、⌃-点击、拖拽，以及只读面的 Enter / ⌘⏎ / ⌥⏎、编辑面的 ⌘⏎ / ⌥⏎），
//      与声明逐格对账；「有手形却点不动」「声明不激活却点动了」「声明手形却没有手形」都判红。
//
// 判据本体是 censusFace（纯读数 + 对账，返回违规清单）；本文件末尾的「反向必红」用例把同一条判据跑在三类变异输入上
//（有手形但没有监听的元素 / 漏登的面内元素 / 空声明面里被塞进手形元素），要求清单非空——判据没有区分度时它们先红
//（REVIEW.md「断言等价于子串」条：反向必红必须是同一条判据在变异体上判假，不是另一条断言）。
//
// 桩把 open_external_url / link_open_path / link_resolve_note 记账，断言「开的是哪个目标」而不唤起浏览器。
// 两个引擎各跑一遍（chromium 与 webkit-realua，见 playwright.config.ts）：REVIEW.md「浮层 / 菜单关闭后交还焦点」条的
// 教训——焦点与选区相关的缺陷只在真机同款 UA 的 WebKit 里暴露。chromium / WebKit 都看不到 WKWebView 原生光标，
// 这一项不在判定面内（归真机探针与 Alex 手感）。

import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { configApplied, noteResolves, openedPaths, openedUrls, stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
import {
  CONTROLS,
  FACES,
  HAND_CURSORS,
  REGISTRY,
  type ElementEntry,
  type EmptyEntry,
  type FaceId,
  type Gesture,
  type Hover,
  type Outcome,
  type RegistryEntry,
} from "../../unit/activatable-registry";

const fixture = (name: string): string => readFileSync(new URL("../fixtures/activatable-census/" + name, import.meta.url), "utf8");
const SVG = readFileSync(new URL("../fixtures/markdown-combo/sample.svg", import.meta.url), "utf8");

function base64Of(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const NOTE_TWO = "notes/示例笔记二.md";
const BASE_ENTRIES: VaultFixture["entries"] = [
  { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
  { path: NOTE_TWO, kind: "file", size: 20, mtime_ms: 0 },
  { path: "notes/other.md", kind: "file", size: 20, mtime_ms: 0 },
  { path: "note-three.md", kind: "file", size: 20, mtime_ms: 0 },
  { path: "assets/sample.svg", kind: "file", size: SVG.length, mtime_ms: 0 },
];
const BASE_FILES: Record<string, string> = {
  [NOTE_TWO]: "# 示例笔记二\n\n笔记二正文。\n",
  "notes/other.md": "# 另一篇\n\n路径链接的落点。\n",
  "note-three.md": "# 笔记三\n\n笔记三正文。\n",
  "assets/sample.svg": SVG,
};
const RESOLVED_WIKILINK = {
  status: "resolved" as const,
  path: NOTE_TWO,
  candidates: [],
  embed_target: null,
  anchor: { status: "none" as const, heading: null, line: null },
};
const RESOLVED_EMBED = {
  status: "resolved" as const,
  path: "assets/sample.svg",
  candidates: [],
  embed_target: "attachment" as const,
  anchor: { status: "none" as const, heading: null, line: null },
};

function vaultOf(doc: string, name: string, extra: Partial<VaultFixture> = {}): VaultFixture {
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
interface FaceDriver {
  setup(page: Page): Promise<void>;
  enter(page: Page): Promise<void>;
  /** 键盘手势的落点方式：caret = 把编辑器光标放进元素源码（编辑面），focus = 聚焦元素本身（只读面）。 */
  keyboard: "caret" | "focus";
}

async function installClipboardStub(page: Page): Promise<void> {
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

const FS_KEY = { binding: "Cmd-j", press: "Meta+j" };

async function openDocument(page: Page, doc: string): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="' + doc + '"]').click();
  await configApplied(page);
  await expect(page.locator(".modeline-path")).toHaveText(doc);
}

async function caretAtText(page: Page, needle: string): Promise<void> {
  await page.evaluate((needle) => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } };
    const view = el.cmTile.root.view;
    const at = view.state.doc.toString().indexOf(needle);
    if (at < 0) throw new Error("fixture 里找不到 " + needle);
    view.dispatch({ selection: { anchor: at } });
    view.focus();
  }, needle);
}

const EDITOR_DRIVER: FaceDriver = {
  keyboard: "caret",
  async setup(page) {
    await installClipboardStub(page);
    await stubTauri(page, vaultOf("editor.md", "editor.md", { config: { keys: {} } }));
  },
  async enter(page) {
    await openDocument(page, "editor.md");
    await expect(page.locator(".cm-lp-wikilink-resolved")).toHaveCount(1);
    await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
    await page.waitForTimeout(80);
  },
};

const READONLY_PATH = "/tmp/lumir-census/外部文档.md";
const READONLY_DRIVER: FaceDriver = {
  keyboard: "caret",
  async setup(page) {
    await installClipboardStub(page);
    await stubTauri(page, {
      entries: [{ path: "anchor.md", kind: "file", size: 8, mtime_ms: 0 }],
      files: { "anchor.md": "# a\n" },
      links: {},
      externalFiles: { [READONLY_PATH]: fixture("readonly.md") },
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
    await expect(page.locator(".modeline-path")).toContainText("外部文档.md");
    await expect(page.locator(".cm-lp-link").first()).toBeVisible();
  },
};

const FRONTMATTER_DRIVER: FaceDriver = {
  keyboard: "focus",
  async setup(page) {
    await stubTauri(page, vaultOf("frontmatter.md", "frontmatter.md"));
  },
  async enter(page) {
    await openDocument(page, "frontmatter.md");
    await expect(page.locator(".cm-lp-frontmatter-outer")).toBeVisible();
  },
};

const TABLE_DRIVER: FaceDriver = {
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

const CODEBLOCK_DRIVER: FaceDriver = {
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

const NOW_S = Math.floor(Date.now() / 1000);
const HARNESS_DOC = "# 普查宿主文档\n\n第一段正文。\n";
const PROVIDERS = standardProviders();
const WRITTEN_IMAGE = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };

interface HarnessMessage {
  role: string;
  text?: string;
  name?: string;
  summary?: string;
  ts: number;
}

function harnessDriver(messages: HarnessMessage[], ready: (page: Page) => Promise<void>, after?: (page: Page) => Promise<void>): FaceDriver {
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
        ({ snapshot, providers, written }) => {
          const w = window as unknown as Record<string, any>;
          const internals = w.__TAURI_INTERNALS__;
          const origInvoke = internals.invoke;
          internals.invoke = async (cmd: string, args: any) => {
            if (cmd === "harness_state") return JSON.stringify(snapshot);
            if (cmd === "harness_list_sessions") return [];
            if (cmd === "harness_write_image") return written;
            if (cmd === "harness_read_image") {
              return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
            }
            if (cmd === "harness_send") return null;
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

const HARNESS_BODY_DRIVER = harnessDriver(
  [{ role: "assistant", text: fixture("harness-body.md"), ts: NOW_S - 30 }],
  async (page) => {
    await expect(page.locator(".lumir-hp-body a.lumir-hp-link")).toHaveCount(2);
    await expect(page.locator(".lumir-hp-body .lumir-hp-pathlink")).toHaveCount(2);
  },
);

const HARNESS_TOOL_DRIVER = harnessDriver(
  [
    { role: "assistant", text: "读一下。", ts: NOW_S - 30 },
    { role: "tool", name: "vault_read", summary: '{"path":"notes/other.md"}', ts: NOW_S - 20 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-tool-row .lumir-hp-pathlink")).toHaveCount(1);
  },
);

const HARNESS_BLOCK_DRIVER = harnessDriver(
  [{ role: "assistant", text: fixture("harness-table.md"), ts: NOW_S - 30 }],
  async (page) => {
    const slot = page.locator('.lumir-hp-block-slot[data-hp-block="table"]').first();
    await expect(slot.locator(".lumir-hp-link")).toHaveCount(1, { timeout: 5000 });
    await slot.hover();
    await slot.locator(".lumir-hp-block-fs-trigger").click();
    await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  },
);

const EXCERPT_DRIVER = harnessDriver(
  [
    {
      role: "user",
      text: '<quote file="harness-note.md" heading="普查宿主文档" lines="3-3">第一段正文。</quote>\n这条用户消息里含引用卡片',
      ts: NOW_S - 40,
    },
    { role: "assistant", text: "收到。", ts: NOW_S - 30 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qcard")).toHaveCount(1);
  },
);

const IMAGECARD_DRIVER = harnessDriver([], async (page) => {
  await page.locator(".lumir-hp-composer").click();
  await page.locator(".lumir-hp-composer").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
  await expect(page.locator(".lumir-hp-composer .lumir-hp-qc-thumb .lumir-hp-qc-img")).toBeVisible();
});

const DRIVERS: Record<FaceId, FaceDriver> = {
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

interface World {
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
}

async function worldOf(page: Page): Promise<World> {
  const dom = await page.evaluate(() => ({
    tabs: document.querySelectorAll(".tab").length,
    active: (document.querySelector(".tab.is-active .tab-name") as HTMLElement | null)?.innerText.trim() ?? "",
    menu: document.querySelector(".lumir-link-menu") !== null,
    lightbox: document.querySelector(".lumir-lightbox-overlay") !== null,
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

/** 读数差异 → 观测到的结果（词表同 Outcome；「已开切到否则新标签」由声明侧放宽匹配）。 */
function classify(before: World, after: World): Outcome {
  if (after.menu && !before.menu) return "弹出链接菜单";
  if (after.lightbox && !before.lightbox) return "查看";
  if (after.tabs > before.tabs) return "新标签";
  if (after.urls > before.urls || after.paths > before.paths) return "直接打开";
  if (after.active !== before.active) return "跟随当前标签";
  if (after.tree !== before.tree) return "文件树定位";
  if (after.toasts > before.toasts) return "提示";
  if (after.highlights !== before.highlights || after.flashes > before.flashes) return "跳回";
  if (after.sel !== before.sel) return "进入编辑";
  return "不激活";
}

function satisfies(declared: Outcome, observed: Outcome): boolean {
  if (declared === observed) return true;
  // 声明不激活的元素点击时照常把光标放进文本（编辑面的正常行为），不算激活。
  if (declared === "不激活" && observed === "进入编辑") return true;
  // 已开切到否则新标签：落点已开时切过去（观测为「跟随当前标签」式的活动标签变化），未开时新标签。
  if (declared === "已开切到否则新标签") return observed === "新标签" || observed === "跟随当前标签";
  return false;
}

const CURSOR_JS = (el: Element): string => getComputedStyle(el).cursor;

function hoverOf(cursor: string): Hover {
  return cursor === "pointer" ? "pointer" : cursor === "zoom-in" ? "zoom-in" : "非手形";
}

// ── 判据本体 ─────────────────────────────────────────────────────────────────

/** 整份判据：对一个面按给定登记表做普查，返回违规清单（空 = 通过）。变异输入也走这一个函数。 */
async function censusFace(page: Page, face: FaceId, registry: readonly RegistryEntry[], opts: { reenter(): Promise<void> }): Promise<string[]> {
  const violations: string[] = [];
  const info = FACES[face];
  const entries = registry.filter((e): e is ElementEntry => e.face === face && e.kind === "element");
  const empties = registry.filter((e): e is EmptyEntry => e.face === face && e.kind === "empty");
  const root = page.locator(info.contentRoot).first();

  // ① 内容根下全部手形元素：必须命中某条登记；空声明的面不得有任何手形元素。
  const hands = await handElements(page, face, entries);
  if (empties.length > 0 && hands.length > 0) {
    violations.push(face + "：空声明的面里有手形元素 " + hands.map((h) => h.desc).join("、"));
  }
  for (const h of hands) {
    if (h.entry === -2) violations.push(face + "：未登记的手形元素 " + h.desc);
  }

  // ② 每条登记的元素类别：外观三态 + 手势结果。
  for (const entry of entries) {
    const tag = face + " · " + entry.element;
    let probe = root.locator(entry.selector);
    if (entry.probeText !== undefined) {
      probe = probe.filter({ hasText: entry.probeExact ? new RegExp("^\\s*" + entry.probeText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$") : entry.probeText });
    }
    if ((await probe.count()) === 0) {
      violations.push(tag + "：fixture 里找不到这类元素（选择器 " + entry.selector + (entry.probeText ? " 含「" + entry.probeText + "」" : "") + "）");
      continue;
    }
    const target = probe.first();
    await target.scrollIntoViewIfNeeded();
    // hover 三态
    const readHover = async (): Promise<Hover> => hoverOf(await target.evaluate(CURSOR_JS));
    const got: Record<string, Hover> = {};
    got.plain = await readHover();
    await page.keyboard.down("Meta");
    got.cmd = await readHover();
    await page.keyboard.up("Meta");
    await page.keyboard.down("Control");
    await target.hover();
    got.ctrl = await readHover();
    await page.keyboard.up("Control");
    for (const state of ["plain", "cmd", "ctrl"] as const) {
      if (got[state] !== entry.hover[state]) violations.push(tag + "：hover(" + state + ") 声明 " + entry.hover[state] + "、实测 " + got[state]);
    }
    // 手势
    const gestures: Gesture[] = ["click", "cmdClick", "ctrlClick", "drag", "cmdEnter", "enter", "altEnter"];
    for (const gesture of gestures) {
      const declared = entry.gestures[gesture];
      const observed = await perform(page, target, gesture, DRIVERS[face].keyboard, opts, entry.editFirst ? { x: 4, y: 4 } : undefined);
      if (observed === "skipped") continue;
      if (!satisfies(declared, observed)) violations.push(tag + "：" + gesture + " 声明「" + declared + "」、实测「" + observed + "」" + (observed === "提示" ? "（提示文案：" + lastToast + "）" : "") + (entry.hover.plain !== "非手形" && declared === "不激活" && gesture === "click" ? "（有手形却点不动）" : ""));
    }
    // 编辑优先类别的替代手势（双击）
    if (entry.dblClick !== undefined) {
      const before = await worldOf(page);
      await target.dblclick();
      await page.waitForTimeout(150);
      const observed = classify(before, await worldOf(page));
      if (!satisfies(entry.dblClick, observed)) violations.push(tag + "：dblClick 声明「" + entry.dblClick + "」、实测「" + observed + "」");
      await opts.reenter();
    }
  }
  // ③ 逐个手形元素点一次（不止每类取一个探针）：「有手形却点不动」的判据落在每一个带手形的元素上。
  for (const hand of hands) {
    if (hand.entry < 0) continue;
    const entry = entries[hand.entry];
    const target = await tagHand(page, face, entries, hand.index);
    const observed = await perform(page, target, "click", DRIVERS[face].keyboard, opts, undefined);
    if (observed === "skipped") continue;
    const declared = entry.gestures.click;
    if (!satisfies(declared, observed)) {
      violations.push(face + " · " + entry.element + "：手形元素 #" + hand.index + " " + hand.desc + " 点击声明「" + declared + "」、实测「" + observed + "」" + (observed === "不激活" ? "（有手形却点不动）" : ""));
    }
  }
  return violations;
}

interface HandElement {
  /** 在内容根下所有手形元素里的序号（重新进入面后同一份 DOM 序号稳定）。 */
  index: number;
  desc: string;
  /** 命中的登记序号（entries 下标）；-2 = 没有任何登记的选择器命中（漏登）。 */
  entry: number;
}

/** 页内读数：内容根下「自己声明手形」的元素（排除继承来的后代、控件、面内 chrome），带它命中的登记序号。 */
function handScan(page: Page, face: FaceId, entries: readonly ElementEntry[], tagIndex: number | null): Promise<HandElement[]> {
  const info = FACES[face];
  return page.locator(info.contentRoot).first().evaluate(
    (rootEl, { hand, specs, controls, chrome, tagIndex }) => {
      const out: { index: number; desc: string; entry: number }[] = [];
      for (const el of [rootEl, ...rootEl.querySelectorAll("*")]) {
        if (!hand.includes(getComputedStyle(el).cursor)) continue;
        // cursor 是继承属性：手形元素的后代计算值也是手形，只有「自己声明手形」的那一层才算一个元素。
        const parent = el.parentElement;
        if (el !== rootEl && parent !== null && getComputedStyle(parent).cursor === getComputedStyle(el).cursor) continue;
        // 控件（按钮）不在 ADR 0010 范围：CONTROLS 与静态扫描共用；chrome 是该面内容根里夹带的普通 UI 控件。
        if (controls.some((s) => el.closest(s) !== null)) continue;
        if (chrome.some((s) => el.closest(s) !== null)) continue;
        const text = (el.textContent ?? "").trim();
        const cls = el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : "";
        const bySelector = specs.map((s, i) => (el.matches(s.selector) ? i : -1)).filter((i) => i >= 0);
        const byText = bySelector.filter((i) => {
          const s = specs[i];
          return s.probeText === undefined || (s.exact ? text === s.probeText : text.includes(s.probeText));
        });
        const entry = byText[0] ?? bySelector[0] ?? -2;
        const index = out.length;
        if (tagIndex === index) el.setAttribute("data-census-probe", "1");
        out.push({ index, desc: el.tagName.toLowerCase() + cls + "「" + text.slice(0, 24) + "」", entry });
      }
      return out;
    },
    {
      hand: [...HAND_CURSORS],
      specs: entries.map((e) => ({ selector: e.selector, probeText: e.probeText, exact: e.probeExact === true })),
      controls: CONTROLS.map((c) => c.selector),
      chrome: [...(info.chrome ?? [])],
      tagIndex,
    },
  );
}

const handElements = (page: Page, face: FaceId, entries: readonly ElementEntry[]): Promise<HandElement[]> => handScan(page, face, entries, null);

async function tagHand(page: Page, face: FaceId, entries: readonly ElementEntry[], index: number): Promise<Locator> {
  await page.evaluate(() => document.querySelectorAll("[data-census-probe]").forEach((e) => e.removeAttribute("data-census-probe")));
  await handScan(page, face, entries, index);
  return page.locator("[data-census-probe]");
}

let lastToast = "";

/** 在 target 上做一次手势并读结果；有副作用时重新进入面，让下一个手势从干净的现场开始。 */
async function perform(page: Page, target: Locator, gesture: Gesture, mode: "caret" | "focus", opts: { reenter(): Promise<void> }, position?: { x: number; y: number }): Promise<Outcome | "skipped"> {
  const before = await worldOf(page);
  switch (gesture) {
    case "click":
      await target.click({ position });
      break;
    case "cmdClick":
      await target.click({ modifiers: ["Meta"], position });
      break;
    case "ctrlClick":
      await target.click({ modifiers: ["Control"], position });
      // macOS 上的 chromium 把 ⌃-点击当次级点击（只发 contextmenu、不发 click），依赖 click 事件的处理器因此
      // 看不到这次手势；补发一次带 ctrlKey 的合成 click，让「处理器是否认 ⌃」也被判到。
      if (mode === "focus" && JSON.stringify(before) === JSON.stringify(await worldOf(page))) {
        await target.evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true, button: 0 })));
      }
      break;
    case "drag": {
      const box = (await target.boundingBox())!;
      // 起止都落在元素自己的盒内（浏览器对「按下与抬起在同一元素」会合成 click）：位移尽量大，窄元素取整个宽度。
      const startX = box.x + 2;
      const endX = box.x + Math.max(4, Math.min(box.width - 2, 42));
      await page.mouse.move(startX, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(endX, box.y + box.height / 2 + 1, { steps: 4 });
      await page.mouse.up();
      break;
    }
    case "cmdEnter":
    case "altEnter":
    case "enter": {
      if (mode === "caret") {
        // 编辑面的 Enter 是换行，不是激活手势；⌘⏎ / ⌥⏎ 取光标所在的链接。
        if (gesture === "enter") return "skipped";
        await target.evaluate((el) => {
          const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
          const pos = view.posAtDOM(el);
          view.dispatch({ selection: { anchor: pos + 1 } });
          view.focus();
        });
      } else {
        await target.focus();
      }
      await page.keyboard.press(gesture === "enter" ? "Enter" : gesture === "cmdEnter" ? "Meta+Enter" : "Alt+Enter");
      break;
    }
  }
  await page.waitForTimeout(250);
  const after = await worldOf(page);
  const observed = classify(before, after);
  lastToast = after.toastText;
  // 编辑面的光标 / 拖选会把链接显露成源码（装饰被替换），下一个手势找不到元素：编辑面每个手势后都重新进入。
  if (mode === "caret" || JSON.stringify(before) !== JSON.stringify(after)) await opts.reenter();
  return observed;
}

// ── 用例 ─────────────────────────────────────────────────────────────────────

const FACE_ORDER = Object.keys(FACES) as FaceId[];

test("登记表的每个面都有普查进入函数，每个进入函数都对应登记的面", () => {
  const registered = new Set(REGISTRY.map((e) => e.face));
  expect([...registered].sort()).toEqual(Object.keys(DRIVERS).sort());
  expect(FACE_ORDER.sort()).toEqual(Object.keys(DRIVERS).sort());
});

for (const face of Object.keys(FACES) as FaceId[]) {
  test("普查 · " + FACES[face].label + "（" + face + "）", async ({ page }) => {
    test.setTimeout(240_000);
    page.setDefaultTimeout(6_000);
    const driver = DRIVERS[face];
    await driver.setup(page);
    await driver.enter(page);
    const violations = await censusFace(page, face, REGISTRY, { reenter: () => driver.enter(page) });
    expect(violations, "普查违规：\n" + violations.join("\n")).toEqual([]);
  });
}

// ── 反向必红：同一条判据（censusFace）跑在变异输入上，必须判出违规 ───────────────────────────────────

/** 进入面，装一个变异；变异在每次重新进入后重装（手势会让面重新进入，变异不能丢）。 */
async function mutatedCensus(page: Page, face: FaceId, registry: readonly RegistryEntry[], mutate: (page: Page) => Promise<void>): Promise<string[]> {
  const driver = DRIVERS[face];
  await driver.setup(page);
  page.setDefaultTimeout(6_000);
  const reenter = async (): Promise<void> => {
    await driver.enter(page);
    await mutate(page);
  };
  await reenter();
  return censusFace(page, face, registry, { reenter });
}

test("反向必红 · 有手形但没有监听的元素（harness 正文里塞一个只带样式类的 a）判红", async ({ page }) => {
  test.setTimeout(240_000);
  const violations = await mutatedCensus(page, "harness-body", REGISTRY, async (p) => {
    await p.locator(".lumir-hp-msg-assistant .lumir-hp-body").first().evaluate((body) => {
      const ghost = document.createElement("a");
      ghost.className = "lumir-hp-link";
      ghost.textContent = "幽灵链接";
      body.append(ghost);
    });
  });
  const hit = violations.filter((v) => v.includes("幽灵链接") && v.includes("有手形却点不动"));
  expect(hit, "变异输入没有被判红；实际违规：\n" + violations.join("\n")).toHaveLength(1);
});

test("反向必红 · 漏登的元素（带手形的新类名，没有任何登记命中）判红", async ({ page }) => {
  test.setTimeout(240_000);
  const violations = await mutatedCensus(page, "harness-body", REGISTRY, async (p) => {
    await p.locator(".lumir-hp-msg-assistant .lumir-hp-body").first().evaluate((body) => {
      const ghost = document.createElement("span");
      ghost.className = "lumir-hp-ghost-widget";
      ghost.style.cursor = "pointer";
      ghost.textContent = "漏登元素";
      body.append(ghost);
    });
  });
  expect(violations.some((v) => v.includes("未登记的手形元素") && v.includes("漏登元素")), "漏登的手形元素没有判红；实际违规：\n" + violations.join("\n")).toBe(true);
});

test("反向必红 · 漏登的面（登记表里删掉整个面）判红", async ({ page }) => {
  test.setTimeout(240_000);
  const withoutFace = REGISTRY.filter((entry) => entry.face !== "harness-block-fullscreen");
  const violations = await mutatedCensus(page, "harness-block-fullscreen", withoutFace, async () => {});
  expect(violations.filter((v) => v.includes("未登记的手形元素")).length, "漏登的面没有判红；实际违规：\n" + violations.join("\n")).toBeGreaterThanOrEqual(2);
});

test("反向必红 · 空声明的面里出现手形元素（代码块全屏内容里塞一个）判红", async ({ page }) => {
  test.setTimeout(240_000);
  const violations = await mutatedCensus(page, "codeblock-fullscreen", REGISTRY, async (p) => {
    await p.locator(".lumir-codeblock-fs-content").first().evaluate((content) => {
      const ghost = document.createElement("span");
      ghost.style.cursor = "pointer";
      ghost.textContent = "代码里的幽灵";
      content.append(ghost);
    });
  });
  expect(violations.some((v) => v.includes("空声明的面里有手形元素") && v.includes("代码里的幽灵")), "空声明面里的手形元素没有判红；实际违规：\n" + violations.join("\n")).toBe(true);
});

test("反向必红 · 声明与实际不符（把「查看」改成「新标签」的登记）判红", async ({ page }) => {
  test.setTimeout(240_000);
  const wrong = REGISTRY.map((entry) =>
    entry.kind === "element" && entry.face === "harness-imagecard" ? { ...entry, gestures: { ...entry.gestures, click: "新标签" as const } } : entry,
  );
  const violations = await mutatedCensus(page, "harness-imagecard", wrong, async () => {});
  expect(violations.some((v) => v.includes("click") && v.includes("声明「新标签」") && v.includes("实测「查看」")), "声明不符没有判红；实际违规：\n" + violations.join("\n")).toBe(true);
});
