// Harness 缩略图 blob URL 生命周期（内部资源治理，2026-11-23）：
// 面板每次整面重渲都按 `data-thumb-name` 取缩略图；缓存有界后，**非活跃项**在超出预算时
// 被淘汰并 revokeObjectURL。本文件用浏览器桩（假 DOM + 假 `URL.createObjectURL` /
// `revokeObjectURL` 计数）驱动真 `createHarnessPanel`，覆盖四条用户路径：
//   1. 同图重贴 / tray 整面重渲 → 命中缓存，不重复读回、不重复建 URL；
//   2. 卡片移除 → 清 DOM 后 prune，超预算时释放非活跃项（正在显示的另一张图不动）；
//   3. 切 vault → `resetComposer` 后 clear 全量 revoke，重新贴图必须重读；
//   4. 失败条目（null）不占字节但占条目数——纯缓存层覆盖，见 image-thumb-cache.test.ts。
//
// 断言口径（REVIEW.md「断言等价于子串」条）：计数与 URL 集合逐项精确断言，不用「包含」；
// 反向验证（修前红）见 `.local/missions/harness-thumb-cache/` 的修前日志：旧实现
// `Map<string,string|null>` 从不 revoke，卡片移除 / 切 vault 后 revoke 计数恒为 0。

import { test } from "node:test";
import assert from "node:assert/strict";
import { installBackend } from "./harness.ts";
import type { FakeBackend } from "./harness.ts";
import { createHarnessPanel } from "../../src/harness-panel.ts";
import { createVaultActivityStore } from "../../src/harness-activity.ts";
import type { HarnessPanelDeps, HarnessPanelEditor } from "../../src/harness-panel.ts";
import type { AppShell } from "../../src/shell.ts";
import type { QuoteImageOutcome } from "../../src/quote-image.ts";

// ---------------------------------------------------------------------------
// 平台边界的 DOM 替身（与 tests/unit/harness-thinking-reset.test.ts 同款；各持一份是
// 刻意取舍，见 tabs.test.ts 文件头）。`dataset` 走 Proxy 同步到 data-* 属性：生产代码的
// active 名单按 `[data-thumb-name]` 查询，替身必须让这个选择器真的命中。
// ---------------------------------------------------------------------------

interface FakeEvent {
  type?: string;
  target?: unknown;
  key?: string;
  clientX?: number;
  clientY?: number;
  detail?: number;
  button?: number;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  dataTransfer?: unknown;
  preventDefault?(): void;
  stopPropagation?(): void;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/** 本文件的 focus 记录（FakeEl.focus 写入）。每条用例自己清空。 */
const focusLog: FakeEl[] = [];

function kebabCase(value: string): string {
  return value.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

class FakeEl {
  readonly tagName: string;
  readonly nodeType: number;
  parent: FakeEl | null = null;
  private nodes: FakeEl[] = [];
  private text = "";

  readonly attrs = new Map<string, string>();
  readonly classes = new Set<string>();
  readonly listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  readonly style: Record<string, string> = {};

  hidden = false;
  title = "";
  type = "";
  value = "";
  placeholder = "";
  spellcheck = false;
  contentEditable = "";
  tabIndex = -1;
  disabled = false;
  id = "";
  name = "";
  scrollTop = 0;
  scrollHeight = 0;
  offsetParent: FakeEl | null = null;

  constructor(tagName: string, nodeType = ELEMENT_NODE) {
    this.tagName = tagName;
    this.nodeType = nodeType;
  }

  /** DOMStringMap：生产侧只按 camelCase 读写，替身把它映射到 `data-*` 属性，选择器因此可见。 */
  get dataset(): Record<string, string> {
    const attrs = this.attrs;
    return new Proxy({} as Record<string, string>, {
      get: (_target, key: string): string | undefined => attrs.get(`data-${kebabCase(key)}`),
      set: (_target, key: string, value: string): boolean => {
        attrs.set(`data-${kebabCase(key)}`, String(value));
        return true;
      },
      // DOMStringMap 的 `delete` 对不存在的键也是允许的（返回 true），而 Proxy 的 deleteProperty
      // 陷阱必须返回 true 否则抛 TypeError——生产代码用 `delete dataset.x` 清「无可用 URL」，
      // 替身必须与 DOM 同语义。
      deleteProperty: (_target, key: string): boolean => {
        attrs.delete(`data-${kebabCase(key)}`);
        return true;
      },
      has: (_target, key: string): boolean => attrs.has(`data-${kebabCase(key)}`),
    });
  }

  get attributes(): Array<{ name: string; value: string }> {
    return [...this.attrs].map(([name, value]) => ({ name, value }));
  }

  get classList() {
    const classes = this.classes;
    return {
      add: (name: string): void => void classes.add(name),
      remove: (name: string): void => void classes.delete(name),
      contains: (name: string): boolean => classes.has(name),
      toggle: (name: string, force?: boolean): boolean => {
        const on = force ?? !classes.has(name);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
      get length(): number {
        return classes.size;
      },
      [Symbol.iterator]: (): IterableIterator<string> => classes[Symbol.iterator](),
    };
  }

  get className(): string {
    return [...this.classes].join(" ");
  }

  set className(value: string) {
    this.classes.clear();
    for (const name of value.split(/\s+/).filter(Boolean)) this.classes.add(name);
  }

  get textContent(): string {
    return this.text + this.nodes.map((node) => node.textContent).join("");
  }

  set textContent(value: string) {
    this.text = value;
    for (const node of this.nodes) node.parent = null;
    this.nodes = [];
  }

  get childNodes(): FakeEl[] {
    return this.nodes;
  }

  get children(): FakeEl[] {
    return this.nodes.filter((node) => node.nodeType === ELEMENT_NODE);
  }

  get firstChild(): FakeEl | null {
    return this.nodes[0] ?? null;
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get nextSibling(): FakeEl | null {
    if (this.parent === null) return null;
    const at = this.parent.nodes.indexOf(this);
    return this.parent.nodes[at + 1] ?? null;
  }

  get parentElement(): FakeEl | null {
    return this.parent;
  }

  get parentNode(): FakeEl | null {
    return this.parent;
  }

  get ownerDocument(): unknown {
    return (globalThis as unknown as { document: unknown }).document;
  }

  append(...incoming: Array<FakeEl | string>): void {
    for (const raw of incoming) {
      const node = typeof raw === "string" ? textNode(raw) : raw;
      node.parent = this;
      this.nodes.push(node);
    }
  }

  appendChild(node: FakeEl): FakeEl {
    this.append(node);
    return node;
  }

  removeChild(node: FakeEl): FakeEl {
    node.remove();
    return node;
  }

  prepend(...incoming: Array<FakeEl | string>): void {
    const added = incoming.map((raw) => (typeof raw === "string" ? textNode(raw) : raw));
    for (const node of added) node.parent = this;
    this.nodes.unshift(...added);
  }

  insertBefore(node: FakeEl, ref: FakeEl | null): void {
    const at = ref === null ? this.nodes.length : this.nodes.indexOf(ref);
    node.parent = this;
    this.nodes.splice(at < 0 ? this.nodes.length : at, 0, node);
  }

  replaceChildren(...incoming: Array<FakeEl | string>): void {
    for (const node of this.nodes) node.parent = null;
    this.nodes = [];
    this.append(...incoming);
  }

  remove(): void {
    if (this.parent === null) return;
    const at = this.parent.nodes.indexOf(this);
    if (at >= 0) this.parent.nodes.splice(at, 1);
    this.parent = null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    // 与 DOM 同步：`setAttribute("class", …)` 也反映到 classList（CodeMirror 的 dom 构造器
    // 就是用 setAttribute 写 class 的，不同步会让 `.cm-content` 这类选择器查不到）。
    if (name === "class") {
      this.classes.clear();
      for (const cls of value.split(/\s+/).filter(Boolean)) this.classes.add(cls);
    }
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === "class") this.classes.clear();
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.attrs.has(name);
    if (on) this.attrs.set(name, "");
    else this.attrs.delete(name);
    return on;
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type);
    if (list === undefined) return;
    this.listeners.set(
      type,
      list.filter((entry) => entry !== listener),
    );
  }

  fire(type: string, event: FakeEvent = {}): void {
    // 真 MouseEvent 的主键点击字段：点击判据（src/pointer-gesture.ts 的 elementClickOutcome）读 button / detail / 修饰键，
    // 缺字段的替身会被当成非主键点击而忽略。键盘事件由调用方显式给 key，不受影响。
    const full: FakeEvent = {
      type,
      target: this,
      button: 0,
      detail: 1,
      clientX: 0,
      clientY: 0,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
    };
    for (const listener of this.listeners.get(type) ?? []) listener(full);
  }

  /** 焦点记录（change add-harness-image-click-view-dec08 的归还判据）：真 DOM 的
   *  `document.activeElement` 由这里同步，测试断言「焦点落在哪个元素上」。 */
  focus(): void {
    focusLog.push(this);
  }
  blur(): void {}

  /** 与 DOM 同口径的连通性：根一路走到 `document.body` / `documentElement` 才算在文档里。
   *  面板挂在 mount 上、mount 挂到 body（见 mountPanel），摘除后这条从 true 翻 false。 */
  get isConnected(): boolean {
    let node: FakeEl = this;
    while (node.parent !== null) node = node.parent;
    const doc = (globalThis as unknown as {
      document?: { body?: unknown; documentElement?: unknown };
    }).document;
    return doc?.body === node || doc?.documentElement === node;
  }

  closest(selector: string): FakeEl | null {
    let node: FakeEl | null = this;
    while (node !== null) {
      if (node.matches(selector)) return node;
      node = node.parent;
    }
    return null;
  }

  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.nodes.some((child) => child.contains(node));
  }

  matches(selector: string): boolean {
    if (this.nodeType !== ELEMENT_NODE) return false;
    const attr = selector.match(/\[([^=\]]+)(?:=["']?([^\]"']*)["']?)?\]/);
    const base = selector.replace(/\[[^\]]*\]/g, "");
    if (base.startsWith(".")) {
      if (!this.classes.has(base.slice(1))) return false;
    } else if (base !== "" && this.tagName.toLowerCase() !== base.toLowerCase()) {
      return false;
    }
    if (attr !== null) {
      const name = attr[1];
      const value = attr[2];
      const actual = this.attrs.get(name);
      if (value === undefined || value === "") {
        if (actual === undefined) return false;
      } else if (actual !== value) {
        return false;
      }
    }
    return true;
  }

  querySelector(selector: string): FakeEl | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (node: FakeEl): void => {
      for (const child of node.nodes) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  getBoundingClientRect(): { x: number; y: number; width: number; height: number } {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  scrollIntoView(): void {}
}

function textNode(text: string): FakeEl {
  const node = new FakeEl("#text", TEXT_NODE);
  node.textContent = text;
  return node;
}

function installFakeDom(): void {
  const host = globalThis as unknown as Record<string, unknown>;
  host.document = {
    createElement: (tag: string): FakeEl => new FakeEl(tag),
    createElementNS: (_ns: string, tag: string): FakeEl => new FakeEl(tag),
    createTextNode: (text: string): FakeEl => textNode(text),
    createDocumentFragment: (): FakeEl => new FakeEl("#fragment", 11),
    createRange: () => ({
      setStart: (): void => {},
      setEnd: (): void => {},
      setStartBefore: (): void => {},
      insertNode: (): void => {},
      getClientRects: () => [],
    }),
    addEventListener: (): void => {},
    removeEventListener: (): void => {},
    body: new FakeEl("body"),
    head: new FakeEl("head"),
    documentElement: new FakeEl("html"),
  };
  (host.document as { defaultView?: unknown }).defaultView = host;
  host.getComputedStyle = () => ({ getPropertyValue: () => "" });
  host.Node = FakeEl;
  host.getSelection = () => ({
    rangeCount: 0,
    isCollapsed: true,
    removeAllRanges: (): void => {},
    addRange: (): void => {},
    toString: (): string => "",
  });
  (host.document as { getSelection?: () => unknown }).getSelection = () => (host.getSelection as () => unknown)();
  (host.document as { hasFocus?: () => boolean }).hasFocus = () => false;
  (host.document as { activeElement?: unknown }).activeElement = null;
  host.requestAnimationFrame = (callback: () => void): number => {
    if (callback.name === "composerInlineCardPrune") setImmediate(callback);
    return 0;
  };
  host.cancelAnimationFrame = (): void => {};
  host.MutationObserver = class {
    observe(): void {}
    disconnect(): void {}
    takeRecords(): unknown[] {
      return [];
    }
  };
  host.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

/** 冲掉若干拍微/宏任务，落定 invoke 的 promise 链。 */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
  }
}

function editorDouble(): HarnessPanelEditor {
  return {
    activeSession: () => ({ path: undefined }),
    view: { dom: new FakeEl("div"), state: {}, viewport: {} },
  } as unknown as HarnessPanelEditor;
}

// ---------------------------------------------------------------------------
// 浏览器桩：blob URL 工厂的 create / revoke 计数
// ---------------------------------------------------------------------------

interface UrlProbe {
  created: string[];
  revoked: string[];
  /** 与 LightboxProbe.events 共用的时序记录（断言「先关遮罩、后 revoke」）。 */
  events?: string[];
  restore(): void;
}

function installUrlProbe(events?: string[]): UrlProbe {
  const created: string[] = [];
  const revoked: string[] = [];
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = (): string => {
    const url = `blob:lumir-thumb-${(seq += 1)}`;
    created.push(url);
    return url;
  };
  URL.revokeObjectURL = (url: string): void => {
    revoked.push(url);
    events?.push(`revoke:${url}`);
  };
  return {
    created,
    revoked,
    events,
    restore: () => {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    },
  };
}

// ---------------------------------------------------------------------------
// 面板装置
// ---------------------------------------------------------------------------

const VAULT = "/tmp/lumir-thumb-cache-a";
const VAULT_ID = "vault-thumb-cache-a";

const EMPTY_SNAPSHOT = {
  vault: VAULT,
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  warn_ctx_pct: 85,
  thinking: { level: "high", supported: true },
};

/** 600 字节的合成图片字节（base64）：两张合计 1200 B，测试预算 1000 B 才能驱动淘汰。 */
const IMAGE_B64 = btoa("x".repeat(600));

function imageOutcome(name: string): QuoteImageOutcome {
  return {
    ok: true,
    image: { card: { name, sourceMime: "image/webp" }, source: `${name}.png` },
  };
}

interface LightboxCall {
  src: string;
  alt: string;
}

/** 面板注入的图片遮罩端口替身（change add-harness-image-click-view-dec08）：记录每次打开，
 *  并允许用例显式「关闭」（模拟用户 Esc 或焦点兜底 blur），或让面板的 closeImage 触发关闭。
 *  `close` 的调用顺序与 src/lightbox.ts 一致：onClose → restoreFocus（blur 只有 onClose）。 */
interface LightboxProbe {
  calls: LightboxCall[];
  /** 面板调 `closeImage` 的次数（内容换代）。 */
  closeImageCalls: number;
  /** 当前打开的会话（null = 没有打开的遮罩）。 */
  current: { restoreFocus: () => void; onClose: () => void } | null;
  /** 与 UrlProbe 的 revoke 共用的时序记录（closeImage 与 revoke 的先后）。 */
  events: string[];
  close(reason: "user" | "blur"): void;
}

interface PanelFixture {
  mount: FakeEl;
  backend: FakeBackend;
  handle: ReturnType<typeof createHarnessPanel>;
  reads: string[];
  toasts: string[];
  lightbox: LightboxProbe;
}

function lightboxProbe(events: string[] = []): LightboxProbe {
  const probe: LightboxProbe = {
    calls: [],
    closeImageCalls: 0,
    current: null,
    events,
    close(reason) {
      const session = probe.current;
      if (session === null) return;
      probe.current = null;
      session.onClose();
      if (reason === "user") session.restoreFocus();
    },
  };
  return probe;
}

async function mountPanel(
  limits: { maxBytes: number; maxEntries: number },
  options: { withLightbox?: boolean; events?: string[] } = {},
): Promise<PanelFixture> {
  installFakeDom();
  focusLog.length = 0;
  const backend = installBackend();
  const reads: string[] = [];
  const toasts: string[] = [];
  backend.handle("config_get", () => ({
    config: { harness: { provider: "mock", providers: { mock: { fixture: "f.json" } } } },
  }));
  backend.handle("harness_state", () => JSON.stringify(EMPTY_SNAPSHOT));
  backend.handle("harness_draft_get", () => null);
  backend.handle("harness_draft_put", () => undefined);
  backend.handle("harness_read_image", (args: { name: string }) => {
    reads.push(args.name);
    return IMAGE_B64;
  });

  const titlebar = new FakeEl("header");
  const mount = new FakeEl("div");
  // 挂到 document.body：FakeEl.isConnected 按真实口径判「在文档里」，焦点归还 / 面板摘除
  // 两类断言都依赖它（摘除路径必须是「对脱离文档的节点不调 focus」）。
  ((globalThis as unknown as { document: { body: FakeEl } }).document).body.append(mount);
  const probe = lightboxProbe(options.events);
  const deps = {
    shell: { titlebar } as unknown as AppShell,
    editor: editorDouble(),
    activity: createVaultActivityStore(),
    togglePane: () => {},
    toast: (text: string) => void toasts.push(text),
    openVaultPath: () => {},
    isVaultDir: () => false,
    revealVaultDir: () => {},
    openSettings: () => {},
    imageThumbCacheLimits: limits,
    ...(options.withLightbox === true
      ? {
          openImage: (src: string, alt: string, restoreFocus: () => void, onClose: () => void) => {
            probe.calls.push({ src, alt });
            probe.current = { restoreFocus, onClose };
          },
          closeImage: () => {
            probe.closeImageCalls += 1;
            probe.events.push("closeImage");
            probe.close("user");
          },
        }
      : {}),
  } as unknown as HarnessPanelDeps;
  const handle = createHarnessPanel(deps);
  handle.attachTo(mount as unknown as HTMLElement);
  handle.vaultChanged(VAULT, VAULT_ID);
  await flush();
  return { mount, backend, handle, reads, toasts, lightbox: probe };
}

/** composer tray 里当前在场的图片卡（按 DOM 序）。 */
function trayImageCards(mount: FakeEl): FakeEl[] {
  const widget = mount.querySelector(".lumir-hp-cwidget");
  return widget === null ? [] : widget.querySelectorAll(".lumir-hp-imgcard");
}

/** transcript 里当前在场的图片卡（排除 composer tray 那一份）。 */
function transcriptImageCards(mount: FakeEl): FakeEl[] {
  return mount
    .querySelectorAll(".lumir-hp-imgcard")
    .filter((card) => card.closest(".lumir-hp-cwidget") === null);
}

/** 把会话快照换成「一条带图用户消息」（transcript 出现一张图片卡）。 */
function useTranscriptImage(backend: FakeBackend, name: string): void {
  backend.handle("harness_state", () =>
    JSON.stringify({
      ...EMPTY_SNAPSHOT,
      messages: [
        {
          role: "user",
          text: `会话里的图\n<image ref="${name}" type="image/webp"/>`,
          ts: 1_759_000_000,
        },
      ],
    }),
  );
}

/** 图片卡里的缩略图入口（原生 button；change add-harness-image-click-view-dec08）。 */
function thumbOf(card: FakeEl): FakeEl {
  const thumb = card.querySelector(".lumir-hp-qc-thumb");
  assert.ok(thumb !== null, "图片卡应带缩略图入口");
  return thumb;
}

/** 图片卡上的缩略图 URL（成功路径经 `img.src` 写属性；失败卡没有 `<img>`，返回空串）。 */
function cardUrls(cards: FakeEl[]): string[] {
  return cards.map((card) => {
    const img = card.querySelector(".lumir-hp-qc-thumb")?.querySelector("img");
    return (img as unknown as { src?: string } | null)?.src ?? "";
  });
}

function thumbUrls(mount: FakeEl): string[] {
  return cardUrls(trayImageCards(mount));
}

/** 移除第 index 张图片卡（点它的 `×` 钮；索引取卡片 data-attachment-index 的同一读数）。 */
function removeCard(mount: FakeEl, index: number): void {
  const cards = trayImageCards(mount);
  assert.ok(index < cards.length, `图片卡 ${index} 应在场（当前 ${cards.length} 张）`);
  const card = cards[index];
  assert.ok(Number(card.dataset.attachmentId) > 0, "卡片带稳定附件 id");
  const remove = card.querySelector(".lumir-hp-qc-x");
  assert.ok(remove !== null, "图片卡应带移除钮");
  remove.fire("click");
}

// ---------------------------------------------------------------------------
// 用例 1：同图重贴 / tray 整面重渲命中缓存（不重复读回、不重复建 URL）
// ---------------------------------------------------------------------------

test("同图重贴与 tray 重渲：缓存命中，读回与 createObjectURL 都不重复", async () => {
  const probe = installUrlProbe();
  const { mount, handle, reads } = await mountPanel({ maxBytes: 10_000, maxEntries: 16 });
  try {
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-aaaa.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(reads, ["pasted-aaaa.webp"], "首贴读回一次");
    assert.equal(probe.created.length, 1, "首贴建一个 blob URL");
    assert.equal(probe.revoked.length, 0, "在场图不得被 revoke");
    const firstUrl = thumbUrls(mount)[0];
    assert.equal(firstUrl, probe.created[0], "缩略图 <img> 用缓存里的 URL");

    // 同图再贴一次：tray 整面重渲（两张卡都重建），全部命中缓存。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-aaaa.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(reads, ["pasted-aaaa.webp"], "同图重贴不得再读回");
    assert.equal(probe.created.length, 1, "同图重贴不得再建 URL");
    assert.equal(probe.revoked.length, 0, "重渲替换 <img> 不算非活跃");
    assert.deepEqual(thumbUrls(mount), [firstUrl, firstUrl], "两张卡共用同一个 URL");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 2：并发同图读回——读两次（不做 pending 去重），但只建一个 URL、不 revoke 在场 URL
// ---------------------------------------------------------------------------

test("并发同图读回：两张卡各读一次，先落地的 URL 被复用、不被后到的结果 revoke", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads } = await mountPanel({ maxBytes: 10_000, maxEntries: 16 });
  try {
    const pending: Array<(value: string) => void> = [];
    backend.handle("harness_read_image", (args: { name: string }) => {
      reads.push(args.name);
      return new Promise<string>((resolve) => pending.push(resolve));
    });
    // 一次插入两张同名卡：两张卡在同一帧里各自发现缓存未命中 → 两次读回都在途。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-race.webp"), imageOutcome("pasted-race.webp")], handle.viewToken());
    await flush();
    assert.equal(reads.length, 2, "两张卡各发一次读回（不做 pending 请求去重）");
    assert.equal(pending.length, 2, "两次读回都在途");
    assert.equal(probe.created.length, 0, "未落地前不建 URL");

    pending[0](IMAGE_B64);
    await flush();
    assert.equal(probe.created.length, 1, "先落地建一个 URL");
    const firstUrl = probe.created[0];
    assert.deepEqual(thumbUrls(mount), [firstUrl, ""], "先落地的卡挂上 URL，另一张仍在加载");

    pending[1](IMAGE_B64);
    await flush();
    assert.equal(probe.created.length, 1, "后落地复用已有 URL，不重建");
    assert.deepEqual(probe.revoked, [], "不 revoke 另一张卡正在显示的 URL");
    assert.deepEqual(thumbUrls(mount), [firstUrl, firstUrl], "两张卡共用同一个 URL");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 3：卡片移除 → 清 DOM 后 prune；超预算时释放非活跃项，正在显示的另一张不动
// ---------------------------------------------------------------------------

test("卡片移除：非活跃项超预算被淘汰并 revoke，在场图保留；再贴必须重读", async () => {
  const probe = installUrlProbe();
  const { mount, handle, reads } = await mountPanel({ maxBytes: 1_000, maxEntries: 16 });
  try {
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-aaaa.webp")], handle.viewToken());
    await flush();
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-bbbb.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(probe.created, ["blob:lumir-thumb-1", "blob:lumir-thumb-2"], "两张图各建一个 URL");
    assert.equal(probe.revoked.length, 0, "两张都在场：活跃总字节可超预算（1200 > 1000），不淘汰");
    const [urlA, urlB] = thumbUrls(mount);

    // 移除 A（DOM 序第 0 张）：A 不再活跃，预算只容得下 B → A 被淘汰并恰好 revoke 一次。
    removeCard(mount, 0);
    await flush();
    assert.deepEqual(probe.revoked, [urlA], "只 revoke 被移除的那张（非活跃、超预算）");
    assert.deepEqual(thumbUrls(mount), [urlB], "仍在场的 B 保留原 URL（未被误删）");
    assert.deepEqual(reads, ["pasted-aaaa.webp", "pasted-bbbb.webp"], "移除卡片不触发读回");

    // 再贴 A：缓存条目已不在 → 必要重读，并建新 URL。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-aaaa.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(reads, ["pasted-aaaa.webp", "pasted-bbbb.webp", "pasted-aaaa.webp"], "重贴走重读");
    assert.equal(probe.created.length, 3, "重贴建了新 URL");
    assert.equal(probe.revoked.length, 1, "建新 URL 前没有旧 URL 可替（A 已被淘汰）");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 3：切 vault → resetComposer 后 clear，全量 revoke；新 vault 重贴必须重读
// ---------------------------------------------------------------------------

test("切 vault：全量 revoke；旧 vault 的图在新 vault 重贴走重读", async () => {
  const probe = installUrlProbe();
  const { mount, handle, reads } = await mountPanel({ maxBytes: 10_000, maxEntries: 16 });
  try {
    handle.insertQuoteWithImages(null, [
      imageOutcome("pasted-aaaa.webp"),
      imageOutcome("pasted-bbbb.webp"),
    ], handle.viewToken());
    await flush();
    assert.equal(probe.created.length, 2, "两张图各建一个 URL");
    const [urlA, urlB] = probe.created;

    handle.vaultChanged("/tmp/lumir-thumb-cache-b", "vault-thumb-cache-b");
    await flush();
    assert.deepEqual(probe.revoked, [urlA, urlB], "切 vault 后旧 vault 的 URL 全部 revoke（各一次）");
    assert.deepEqual(trayImageCards(mount), [], "composer 已换成新 vault 的草稿（空）");

    // 新 vault 贴同一张图：条目已随 clear 消失 → 必须重读、重建设 URL。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-aaaa.webp")], handle.viewToken());
    await flush();
    assert.equal(reads.length, 3, "新 vault 重贴走重读");
    assert.equal(probe.created.length, 3, "重贴建了新 URL");
    assert.notEqual(thumbUrls(mount)[0], urlA, "新 URL 不是旧 vault 那个");
    assert.equal(probe.revoked.length, 2, "旧 URL 各 revoke 一次，无重复");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 3.5：切 vault 时在途旧读回（成功 / 失败）——按世代整条作废
//   旧代不得 createObjectURL / put / apply / toast；新 vault 里同一张图必须重新读回。
// ---------------------------------------------------------------------------

interface DeferredRead {
  resolve(value: string): void;
  reject(reason: unknown): void;
}

/** 把 `harness_read_image` 换成手动落定的 promise（每次调用一条，读回计数照记）。 */
function deferImageReads(backend: FakeBackend, reads: string[]): DeferredRead[] {
  const pending: DeferredRead[] = [];
  backend.handle("harness_read_image", (args: { name: string }) => {
    reads.push(args.name);
    return new Promise<string>((resolve, reject) => {
      pending.push({ resolve, reject });
    });
  });
  return pending;
}

test("切 vault 后旧读回成功落地：旧代整条作废（不建 URL / 不写缓存 / 不 apply），重贴走重读", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads, toasts } = await mountPanel({ maxBytes: 10_000, maxEntries: 16 });
  try {
    const pending = deferImageReads(backend, reads);
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-old-vault.webp")], handle.viewToken());
    await flush();
    assert.equal(pending.length, 1, "旧 vault 的读回在途");
    assert.equal(probe.created.length, 0, "在途期间没有 blob URL");

    handle.vaultChanged("/tmp/lumir-thumb-cache-b", "vault-thumb-cache-b");
    await flush();
    assert.deepEqual(trayImageCards(mount), [], "新 vault 的 composer 为空");

    pending[0].resolve(IMAGE_B64);
    await flush();
    assert.equal(probe.created.length, 0, "旧代落地 MUST NOT createObjectURL");
    assert.equal(probe.revoked.length, 0, "旧代没有 URL 可 revoke");
    assert.deepEqual(toasts, [], "成功路径不 toast");
    assert.deepEqual(transcriptImageCards(mount), [], "旧代不得 apply 到新 vault 的渲染面");

    // 新 vault 重贴同一张图：旧代结果没进缓存 → 必须重新读回、重新建 URL。
    backend.handle("harness_read_image", (args: { name: string }) => {
      reads.push(args.name);
      return IMAGE_B64;
    });
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-old-vault.webp")], handle.viewToken());
    await flush();
    assert.equal(reads.length, 2, "重贴走重读（旧代未污染 B 的缓存）");
    assert.equal(probe.created.length, 1, "重读后建新 URL");
    assert.deepEqual(thumbUrls(mount), [probe.created[0]], "新卡挂新 URL");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("切 vault 后旧读回失败落地：旧代不得写失败条目 / toast，重贴仍会重新读回", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads, toasts } = await mountPanel({ maxBytes: 10_000, maxEntries: 16 });
  try {
    const pending = deferImageReads(backend, reads);
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-old-vault.webp")], handle.viewToken());
    await flush();
    assert.equal(pending.length, 1, "旧 vault 的读回在途");

    handle.vaultChanged("/tmp/lumir-thumb-cache-b", "vault-thumb-cache-b");
    await flush();
    pending[0].reject({ code: "fs_read_failed", message: "旧 vault 读失败" });
    await flush();
    assert.deepEqual(toasts, [], "旧代失败 MUST NOT toast");
    assert.equal(probe.created.length, 0, "失败路径不建 URL");
    assert.equal(probe.revoked.length, 0, "没有 URL 可 revoke");

    // 旧代若把 null 写进缓存，重贴会命中失败占位而不再读回——用读回次数证明缓存是干净的。
    backend.handle("harness_read_image", (args: { name: string }) => {
      reads.push(args.name);
      return IMAGE_B64;
    });
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-old-vault.webp")], handle.viewToken());
    await flush();
    assert.equal(reads.length, 2, "重贴走重读（旧代未写失败条目）");
    assert.equal(probe.created.length, 1, "重读成功后建 URL");
    assert.deepEqual(toasts, [], "成功路径不 toast");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 4：会话切换（resetView）先清 transcript 再 prune——composer 仍活跃的图保留
// ---------------------------------------------------------------------------

test("会话切换：transcript 图淘汰，composer 仍活跃的图保留（先清 DOM 再 prune）", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads } = await mountPanel({ maxBytes: 1_000, maxEntries: 16 });
  try {
    // 快照带一条含图用户消息 → 会话渲染面里有一张 transcript 缩略图。
    backend.handle("harness_state", () =>
      JSON.stringify({
        ...EMPTY_SNAPSHOT,
        messages: [
          {
            role: "user",
            text: `会话里的图\n<image ref="pasted-session.webp" type="image/webp"/>`,
            ts: 1_759_000_000,
          },
        ],
      }),
    );
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    assert.deepEqual(reads, ["pasted-session.webp"], "transcript 图读回一次");
    const transcriptUrl = cardUrls(transcriptImageCards(mount))[0];
    assert.equal(transcriptUrl, probe.created[0], "transcript 缩略图用缓存 URL");

    // composer 再放一张 600B 的图：两张都在场，1200 > 1000 也不淘汰。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-composer.webp")], handle.viewToken());
    await flush();
    const composerUrl = thumbUrls(mount)[0];
    assert.equal(probe.created.length, 2, "两张图各建一个 URL");
    assert.equal(probe.revoked.length, 0, "两张都在场：活跃总字节可超预算");

    // 会话切换（resetView）：transcript 先清空再 prune → 会话图淘汰；composer 图仍活跃、保留。
    // change extend-harness-activity-across-vaults-nov23：返回值是发起视图的世代令牌
    // （null = 忙时未切屏）；「是否切了屏」的判据变成非 null。编号本身无含义。
    assert.notEqual(handle.beginCronRun("切换后的提问"), null, "空闲态可切屏");
    await flush();
    assert.deepEqual(probe.revoked, [transcriptUrl], "只淘汰已离场的会话图");
    assert.deepEqual(transcriptImageCards(mount), [], "transcript 已清空");
    assert.deepEqual(thumbUrls(mount), [composerUrl], "composer 仍活跃的图保留原 URL");
    assert.deepEqual(reads, ["pasted-session.webp", "pasted-composer.webp"], "切换不触发读回");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

// ---------------------------------------------------------------------------
// 用例 5：失败条目共享条目上限（null 无字节，但占条目数）
// ---------------------------------------------------------------------------

test("失败条目：null 不占字节，但条目数有界——非活跃的旧失败条目会被淘汰", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads } = await mountPanel({ maxBytes: 100_000, maxEntries: 2 });
  try {
    backend.handle("harness_read_image", (args: { name: string }) => {
      reads.push(args.name);
      throw { code: "fs_read_failed", message: "读不到" };
    });
    handle.insertQuoteWithImages(null, [
      imageOutcome("pasted-fail-1.webp"),
      imageOutcome("pasted-fail-2.webp"),
    ], handle.viewToken());
    await flush();
    assert.deepEqual(reads, ["pasted-fail-1.webp", "pasted-fail-2.webp"], "两条失败各读一次");
    assert.equal(probe.created.length, 0, "失败路径不建 blob URL");
    assert.equal(probe.revoked.length, 0, "无 URL 可 revoke");

    // 两张失败卡都撤掉（条目仍有 2 条，但已非活跃），再进第三条失败：
    // maxEntries=2 → 最旧的 fail-1 被淘汰（null 条目淘汰不产生 revoke）。
    removeCard(mount, 0);
    removeCard(mount, 0);
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-fail-3.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(
      reads,
      ["pasted-fail-1.webp", "pasted-fail-2.webp", "pasted-fail-3.webp"],
      "第三条失败读一次",
    );

    // 重贴 fail-1：它已被条目上限淘汰 → 必须重读（缓存若仍命中就不会有第 4 次读）。
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-fail-1.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(
      reads,
      [
        "pasted-fail-1.webp",
        "pasted-fail-2.webp",
        "pasted-fail-3.webp",
        "pasted-fail-1.webp",
      ],
      "被条目上限淘汰的失败条目重贴走重读",
    );
    assert.equal(probe.created.length, 0, "失败路径始终不建 URL");
    assert.equal(probe.revoked.length, 0, "null 条目淘汰不调用 revoke");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});
// ---------------------------------------------------------------------------
// 图片卡的放大查看（change add-harness-image-click-view-dec08）：入口 / 焦点归还 /
// 内容换代关闭 / 打开期间钉住缓存。遮罩本体（真 DOM、真实开合）归 lightbox.test.ts 的
// 状态机用例、视觉场景与真机场景 911；这里挂一个端口替身，验面板侧的接线与生命周期。
// ---------------------------------------------------------------------------

test("已加载缩略图：单击打开既有遮罩（同一 blob URL、读屏名含编号），关闭后焦点回该缩略图", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, reads, lightbox } = await mountPanel(
    { maxBytes: 10_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    useTranscriptImage(backend, "pasted-view.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    const card = transcriptImageCards(mount)[0];
    assert.ok(card !== undefined, "transcript 出现图片卡");
    const thumb = thumbOf(card);
    assert.equal(thumb.tagName.toLowerCase(), "button", "缩略图容器是原生 button");
    assert.equal(thumb.disabled, false, "已加载：可聚焦、可点");
    assert.equal(thumb.tabIndex, 0, "已加载显式进正向 Tab 序（P3-1）");
    assert.equal(thumb.getAttribute("aria-label"), "Image 1", "读屏名是 Image 1（D447，不含文件名）");
    const img = thumb.querySelector("img");
    assert.ok(img !== null, "已加载缩略图挂出 <img>");
    assert.equal(thumb.dataset.thumbUrl, (img as unknown as { src: string }).src, "入口 URL 与 <img> 同一串");

    focusLog.length = 0;
    thumb.fire("click");
    assert.deepEqual(lightbox.calls, [{ src: (img as unknown as { src: string }).src, alt: "Image 1" }]);
    assert.equal(reads.length, 1, "打开不重读附件字节（同一 blob URL）");

    lightbox.close("user");
    assert.equal(focusLog.at(-1), thumb, "关闭后焦点回到触发它的缩略图");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});



test("面板从未打开遮罩：内容换代 / 摘 pane 不调 closeImage（不误关编辑器打开的共享遮罩）", async () => {
  const probe = installUrlProbe();
  const { backend, handle, lightbox } = await mountPanel(
    { maxBytes: 10_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    useTranscriptImage(backend, "pasted-unopened.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    // 不点任何缩略图：面板没有打开过共享遮罩（编辑器里那一份不归它管）。
    lightbox.closeImageCalls = 0;
    assert.notEqual(handle.beginCronRun("换代提问"), null, "空闲态可切屏");
    await flush();
    assert.equal(lightbox.closeImageCalls, 0, "内容换代：面板没打开遮罩 → 零调用");
    handle.attachTo(null);
    assert.equal(lightbox.closeImageCalls, 0, "摘 pane：仍为零调用（不误关编辑器打开的 lightbox）");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("同一张图同时出现在 transcript 与 composer：焦点归还**触发它的那一张**，不按名字误命中", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, lightbox } = await mountPanel(
    { maxBytes: 10_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    useTranscriptImage(backend, "pasted-both.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-both.webp")], handle.viewToken());
    await flush();
    const transcriptThumb = thumbOf(transcriptImageCards(mount)[0]);
    const composerThumb = thumbOf(trayImageCards(mount)[0]);
    assert.notEqual(transcriptThumb, composerThumb, "两张卡是两个入口元素");
    assert.equal(transcriptThumb.getAttribute("aria-label"), composerThumb.getAttribute("aria-label"));

    composerThumb.fire("click");
    assert.equal(lightbox.calls.length, 1);
    focusLog.length = 0;
    lightbox.close("user");
    assert.equal(focusLog.at(-1), composerThumb, "焦点回触发它的 composer 缩略图，不按名字命中 transcript 那张");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("加载中 / 读回失败不可聚焦、没有打开路径；@ 与 × 不触发放大", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, lightbox } = await mountPanel(
    { maxBytes: 10_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    // 加载中：读回在途 → disabled、点不开。
    const pending = deferImageReads(backend, []);
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-loading.webp")], handle.viewToken());
    await flush();
    const loadingThumb = thumbOf(trayImageCards(mount)[0]);
    assert.equal(loadingThumb.classes.has("is-loading"), true, "加载中占位形态");
    assert.equal(loadingThumb.disabled, true, "加载中不可聚焦");
    assert.equal(loadingThumb.tabIndex, -1, "加载中不在 Tab 序里");
    loadingThumb.fire("click");
    assert.deepEqual(lightbox.calls, [], "加载中没有打开路径");

    // 读回失败 → is-broken、仍然点不开。
    pending[0].reject({ code: "fs_read_failed", message: "读不到" });
    await flush();
    const failedThumb = thumbOf(trayImageCards(mount)[0]);
    assert.equal(failedThumb.classes.has("is-broken"), true, "失败占位形态");
    assert.equal(failedThumb.disabled, true, "失败不可聚焦");
    assert.equal(failedThumb.tabIndex, -1, "失败不在 Tab 序里");
    failedThumb.fire("click");
    assert.deepEqual(lightbox.calls, [], "失败没有打开路径");

    // 已加载：可开；`@` / `×` 各自消费点击、不触发放大。
    backend.handle("harness_read_image", () => IMAGE_B64);
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-loaded.webp")], handle.viewToken());
    await flush();
    const cards = trayImageCards(mount);
    const loaded = cards[cards.length - 1];
    const loadedThumb = thumbOf(loaded);
    assert.equal(loadedThumb.disabled, false, "已加载可点");
    loadedThumb.fire("click");
    assert.equal(lightbox.calls.length, 1, "已加载单击打开遮罩");
    lightbox.close("user");

    const at = loaded.querySelector(".lumir-hp-qc-at");
    assert.ok(at !== null, "composer 卡带 @ 引用钮");
    at.fire("click");
    assert.equal(lightbox.calls.length, 1, "@ 只插入引用、不触发放大");

    const x = loaded.querySelector(".lumir-hp-qc-x");
    assert.ok(x !== null, "composer 卡带 × 移除钮");
    x.fire("click");
    assert.equal(lightbox.calls.length, 1, "× 只移除卡片、不触发放大");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("会话切换（遮罩打开）：先关遮罩再清缓存；焦点回 composer，不回已摘除的缩略图", async () => {
  const events: string[] = [];
  const probe = installUrlProbe(events);
  const { mount, backend, handle, lightbox } = await mountPanel(
    { maxBytes: 100, maxEntries: 16 },
    { withLightbox: true, events },
  );
  try {
    useTranscriptImage(backend, "pasted-switch.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    const url = cardUrls(transcriptImageCards(mount))[0];
    const thumb = thumbOf(transcriptImageCards(mount)[0]);
    thumb.fire("click");
    assert.equal(lightbox.calls.length, 1, "遮罩已打开");

    focusLog.length = 0;
    lightbox.closeImageCalls = 0;
    lightbox.events.length = 0;
    assert.notEqual(handle.beginCronRun("切换后的提问"), null, "空闲态可切屏");
    await flush();
    assert.equal(lightbox.closeImageCalls, 1, "内容换代经端口关闭遮罩");
    assert.equal(lightbox.current, null, "遮罩已关（onClose 已释放钉住的名）");
    const composerContent = mount.querySelector(".cm-content");
    const lastFocused = focusLog.at(-1);
    assert.ok(lastFocused !== undefined, "有关注落点");
    assert.equal(
      lastFocused.classes.has("cm-content"),
      true,
      `焦点落点应为 composer 内容面（类：${[...lastFocused.classes].join(",")}；query 同元素：${lastFocused === composerContent}）`,
    );
    assert.ok(
      focusLog.every((el) => el.isConnected),
      "MUST NOT 对脱离文档的节点调 focus（那等于把焦点丢给 <body>）",
    );
    // 关闭（释放 pin）先于缓存 revoke：遮罩里的图不会变成一张可见的破图。
    assert.ok(events.includes("closeImage"), "内容换代调了 closeImage");
    assert.ok(
      events.indexOf("closeImage") < events.findIndex((event) => event.startsWith("revoke:")),
      "先关遮罩、后 revoke",
    );
    assert.ok(probe.revoked.includes(url), "离场的 transcript 图随后被缓存释放（钉住已解除）");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("pane 收起（遮罩打开）：先摘面板再关，且不对脱离文档的节点调 focus", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, lightbox } = await mountPanel(
    { maxBytes: 10_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    useTranscriptImage(backend, "pasted-collapse.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    const thumb = thumbOf(transcriptImageCards(mount)[0]);
    thumb.fire("click");
    assert.equal(lightbox.calls.length, 1, "遮罩已打开");

    focusLog.length = 0;
    lightbox.closeImageCalls = 0;
    handle.attachTo(null);
    assert.equal(lightbox.closeImageCalls, 1, "面板摘除经端口关闭遮罩");
    assert.equal(lightbox.current, null);
    assert.deepEqual(focusLog, [], "缩略图 / composer 都已脱离文档：不得对它们调 focus");
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});

test("打开期间按名钉住缩略图：LRU 不 revoke 正在显示的图；关闭后释放并恢复淘汰", async () => {
  const probe = installUrlProbe();
  const { mount, backend, handle, lightbox } = await mountPanel(
    { maxBytes: 1_000, maxEntries: 16 },
    { withLightbox: true },
  );
  try {
    useTranscriptImage(backend, "pasted-pin.webp");
    handle.reloadSession({ targetVault: VAULT, viewToken: handle.viewToken() });
    await flush();
    const transcriptCard = transcriptImageCards(mount)[0];
    const urlA = cardUrls([transcriptCard])[0];
    const thumb = thumbOf(transcriptCard);
    thumb.fire("click");
    assert.equal(lightbox.calls[0].src, urlA, "遮罩打开的是同一 URL");

    // 流式重渲把打开中的卡片暂时移出 DOM：A 已非活跃，但打开期间被钉住。
    transcriptCard.remove();
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-second.webp")], handle.viewToken());
    await flush();
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-third.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(probe.revoked, [], "打开期间不淘汰正在显示的图（活跃总字节可超预算）");

    // 关闭 = 解除钉住：下一张的 put / prune 才把已离场的 A 淘汰并 revoke（恰好一次）。
    lightbox.close("user");
    handle.insertQuoteWithImages(null, [imageOutcome("pasted-fourth.webp")], handle.viewToken());
    await flush();
    assert.deepEqual(probe.revoked, [urlA], "关闭后恢复既有淘汰口径：只释放已离场的那张");
    assert.ok(
      trayImageCards(mount).every((card) => cardUrls([card])[0] !== ""),
      "在场面板上的图都保留可用 URL",
    );
  } finally {
    handle.attachTo(null);
    probe.restore();
  }
});
