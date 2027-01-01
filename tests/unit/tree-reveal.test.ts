// tests/unit/tree-reveal.test.ts — 文件树的「定位路径」能力（M300，change tab-reveal-in-tree）。
//
// 现场与需求：标签栏能回答「我开着哪些文件」，但回答不了「这个文件在 vault 的哪个位置」——
// 用户看标签上的 `deep.md` 时拿不到它属于哪个目录、旁边还有什么。左栏此前也没有任何一条通道
// 能把某个路径显现出来（`setCurrentPath` 只切 is-current / aria-current，既不展开也不滚动）。
// 本文件钉住新能力（`FileTree.revealPath`）的不变量，不是某一个案例：
//
//   ① **可达才动手**：路径在模型里可达 ⇒ 祖先逐级展开 + 目标行成为当前行 + 只对目标行请求滚动；
//      不可达（文件已被外部删除 / 惰性取数失败）⇒ 空动作，**一点现场都不留**；
//   ② **惰性祖先**：本会话从没展开过的惰性目录下的深标签（会话恢复出来的那一种）也要能定位，
//      取数是「一层一层按需」的，且取数本身不等于展开（确认段对用户不可见）；
//   ③ **取数失败可重试**：`onExpandLazyDir` 同步抛错时不留下「已结束」的取数登记，下次定位/展开
//      重发（M300 把取数登记从 Set 换成 Map<string, Promise<void>>，这条是那一步的回归锚点）。
//
// 这一层用最小 DOM 替身跑真代码（与 tests/unit/tree-increment.test.ts / tree-rename.test.ts 同一
// 手法、同一形状的替身；三者各持一份是刻意的：替身只实现各自被碰到的那些 DOM 面）。
//
// 不覆盖什么：真实的滚动几何（「已完整在视口内就不动、否则居中」在真浏览器里的落点）归
// 视觉场景 tests/visual/scenes/tab-menu.spec.ts；真实 WKWebView + 真实右键通道归真机场景 69。

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import type { FsEntry } from "../../src/bindings/FsEntry.ts";
import type { FsEntryKind } from "../../src/bindings/FsEntryKind.ts";
import { createFileTree, REVEALED_CLASS, REVEALED_MS, treeRowFullyVisible } from "../../src/tree.ts";
import type { FileTree, FileTreeCallbacks } from "../../src/tree.ts";

// ---------------------------------------------------------------------------
// 假 DOM：只实现文件树碰到的那一撮面（append / replaceChildren / insertBefore / replaceChild /
// 类选择器查询 / closest / classList / dataset / hidden / 滚动记录）。
// ---------------------------------------------------------------------------

interface FakeEvent {
  key?: string;
  preventDefault?(): void;
}

class FakeEl {
  readonly tagName: string;
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  readonly attrs = new Map<string, string>();
  readonly classes = new Set<string>();
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  /** 每一次 `scrollIntoView` 的实参（定位的唯一滚动出口，断言按它读）。 */
  readonly scrollCalls: Array<ScrollIntoViewOptions | undefined> = [];
  readonly classList = {
    add: (name: string) => void this.classes.add(name),
    remove: (name: string) => void this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classes.has(name);
      if (on) this.classes.add(name);
      else this.classes.delete(name);
      return on;
    },
  };

  get className(): string {
    return [...this.classes].join(" ");
  }

  set className(value: string) {
    this.classes.clear();
    for (const name of value.split(/\s+/).filter(Boolean)) this.classes.add(name);
  }

  textContent = "";
  innerHTML = "";
  title = "";
  type = "";
  id = "";
  hidden = false;
  tabIndex = 0;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  append(...nodes: FakeEl[]): void {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes: FakeEl[]): void {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }

  insertBefore(node: FakeEl, ref: FakeEl | null): void {
    const at = ref === null ? this.children.length : this.children.indexOf(ref);
    node.parent = this;
    this.children.splice(at < 0 ? this.children.length : at, 0, node);
  }

  replaceChild(next: FakeEl, old: FakeEl): void {
    const at = this.children.indexOf(old);
    if (at < 0) throw new Error("replaceChild：目标不在该元素下");
    old.parent = null;
    next.parent = this;
    this.children[at] = next;
  }

  remove(): void {
    if (this.parent === null) return;
    const at = this.parent.children.indexOf(this);
    if (at >= 0) this.parent.children.splice(at, 1);
    this.parent = null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  /** 手动派发（不走冒泡：本层只断言树自己的处理）。 */
  fire(type: string, event: FakeEvent = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  focus(): void {}

  scrollIntoView(options?: ScrollIntoViewOptions): void {
    this.scrollCalls.push(options);
  }

  /** 类选择器（本层只用到 `.ft-row` / `.ft-item` / `.ft-children` / `.ft-root-list` 这类简单形态）。 */
  querySelector(selector: string): FakeEl | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeEl[] {
    const name = selector.replace(/^\./, "");
    const out: FakeEl[] = [];
    const walk = (node: FakeEl): void => {
      if (node.classes.has(name)) out.push(node);
      for (const child of node.children) walk(child);
    };
    for (const child of this.children) walk(child);
    return out;
  }

  closest(selector: string): FakeEl | null {
    const name = selector.replace(/^\./, "");
    let node: FakeEl | null = this;
    while (node !== null) {
      if (node.classes.has(name)) return node;
      node = node.parent;
    }
    return null;
  }
}

function installFakeDocument(): void {
  (globalThis as unknown as Record<string, unknown>).document = {
    createElement: (tag: string) => new FakeEl(tag),
  };
}

// ---------------------------------------------------------------------------
// 夹具与读数口
// ---------------------------------------------------------------------------

function entry(path: string, kind: FsEntryKind, lazy = false): FsEntry {
  return { path, kind, size: 0, mtime_ms: null, lazy };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Rig {
  tree: FileTree;
  /** 当前**可见**的行路径（按渲染顺序；折叠目录的子孙不在里面——折叠时不渲染子行）。 */
  visible: () => string[];
  /** 带当前行标记（`is-current`）的行路径。 */
  current: () => string[];
  /** 被请求过 `scrollIntoView` 的行路径 → 每次调用的实参。 */
  scrolled: () => Array<{ path: string; options: ScrollIntoViewOptions | undefined }>;
  /** 某个路径的行元素（不在场即抛错，避免「读不到当成没有」）。 */
  rowOf: (path: string) => FakeEl;
}

function rig(entries: FsEntry[], overrides: Partial<FileTreeCallbacks> = {}): Rig {
  installFakeDocument();
  const mount = new FakeEl("div");
  const callbacks: FileTreeCallbacks = {
    onOpenFile: () => {},
    onOpenVault: () => {},
    onOpenVaultSwitcher: () => {},
    onContextMenu: () => {},
    onInlineEditSubmit: () => {},
    // M530 新增的必填回调（拖拽移动上抛口）；本文件不验拖拽，no-op 即可。
    onMoveEntry: () => {},
    onExpandLazyDir: () => Promise.resolve([]),
    ...overrides,
  };
  const tree = createFileTree(mount as unknown as HTMLElement, callbacks);
  tree.setVault("/vault", entries);
  const rootList = mount.querySelector(".ft-root-list");
  assert.ok(rootList !== null, "根列（.ft-root-list）必须挂上了");

  const walkUl = (ul: FakeEl, out: string[]): void => {
    for (const li of ul.children) {
      if (!li.classes.has("ft-item")) continue;
      out.push(li.dataset.path ?? "");
      const children = li.children.find((child) => child.classes.has("ft-children"));
      // 折叠 = ul[hidden]；子行**根本没有**渲染的情况也走这条（renderRow 只为展开态挂子行）。
      if (children !== undefined && !children.hidden) walkUl(children, out);
    }
  };
  const liOf = (path: string): FakeEl => {
    const li = mount.querySelectorAll(".ft-item").find((node) => node.dataset.path === path);
    assert.ok(li !== undefined, `树里应有 ${path} 这一行（渲染出来的行）`);
    return li;
  };
  return {
    tree,
    visible: () => {
      const out: string[] = [];
      walkUl(rootList as FakeEl, out);
      return out;
    },
    current: () => {
      const out: string[] = [];
      for (const row of mount.querySelectorAll(".ft-row")) {
        if (!row.classes.has("is-current")) continue;
        out.push(row.closest(".ft-item")?.dataset.path ?? "");
      }
      return out;
    },
    scrolled: () => {
      const out: Array<{ path: string; options: ScrollIntoViewOptions | undefined }> = [];
      for (const row of mount.querySelectorAll(".ft-row")) {
        for (const options of row.scrollCalls) {
          out.push({ path: row.closest(".ft-item")?.dataset.path ?? "", options });
        }
      }
      return out;
    },
    rowOf: (path) => {
      const row = liOf(path).querySelector(".ft-row");
      assert.ok(row !== null, `${path} 的 li 里应有行元素`);
      return row;
    },
  };
}

// ---------------------------------------------------------------------------
// ① 可达：展开祖先 + 当前行 + 只滚目标行
// ---------------------------------------------------------------------------

test("定位两级嵌套文件：祖先逐级展开、目标行成为当前行、只对它请求滚动", async () => {
  const r = rig([
    entry("a", "dir"),
    entry("a/b", "dir"),
    entry("a/b/c.md", "file"),
    entry("a/other.md", "file"),
    entry("z.md", "file"),
  ]);
  // 起点：全折叠，树里只有根层两行（目录在前）
  assert.deepEqual(r.visible(), ["a", "z.md"]);
  assert.deepEqual(r.current(), []);
  assert.deepEqual(r.scrolled(), []);

  r.tree.revealPath("a/b/c.md");
  await flush(); // 定位是异步的（惰性祖先要等取数），无惰性祖先时也只让出一拍

  // 祖先逐级展开，同一层的兄弟文件也按排序在位（展开是「把这一层渲染出来」，不是只挑目标）
  assert.deepEqual(r.visible(), ["a", "a/b", "a/b/c.md", "a/other.md", "z.md"]);
  assert.deepEqual(r.current(), ["a/b/c.md"]);
  assert.equal(r.rowOf("a/b/c.md").getAttribute("aria-current"), "true");
  // 只对目标行请求滚动；替身没有几何，按「不在可视区」走居中（已在视口内不动的那一半归视觉场景）
  assert.deepEqual(r.scrolled(), [{ path: "a/b/c.md", options: { block: "center" } }]);
});

test("重复定位同一路径：幂等（行不重复、当前行不变、兄弟目录不被顺带展开）", async () => {
  const r = rig([
    entry("a", "dir"),
    entry("a/b", "dir"),
    entry("a/b/c.md", "file"),
    entry("a/sibling", "dir"),
    entry("a/sibling/x.md", "file"),
  ]);
  r.tree.revealPath("a/b/c.md");
  await flush();
  const first = r.visible();
  r.tree.revealPath("a/b/c.md");
  await flush();

  assert.deepEqual(r.visible(), first, "同一路径再定位一次不改变树的形状");
  assert.deepEqual(r.current(), ["a/b/c.md"]);
  // 兄弟目录 `a/sibling` 仍是折叠的（定位只展开**目标路径上**的祖先）
  assert.equal(r.visible().includes("a/sibling/x.md"), false);
  assert.equal(r.scrolled().filter((call) => call.path === "a/b/c.md").length, 2);
});

// ---------------------------------------------------------------------------
// ② 不可达：空动作（一点现场都不留），且负向断言配正向对照
// ---------------------------------------------------------------------------

test("路径不在模型里：不展开、不改当前行、不滚动；同一棵树里可达的路径照常能定位", async () => {
  const r = rig([
    entry("a", "dir"),
    entry("a/b", "dir"),
    entry("a/b/x.md", "file"),
    entry("top.md", "file"),
  ]);
  // 先让当前行落在别处：定位失败 MUST NOT 把它带走
  r.tree.setCurrentPath("top.md");
  assert.deepEqual(r.current(), ["top.md"]);

  r.tree.revealPath("a/b/gone.md");
  await flush();

  assert.deepEqual(r.visible(), ["a", "top.md"], "祖先一个都不展开（半截现场比空动作更糟）");
  assert.deepEqual(r.current(), ["top.md"], "当前行不动");
  assert.deepEqual(r.scrolled(), [], "没有任何滚动请求");

  // 正向对照（REVIEW.md 「断言等价于子串」条）：同一棵树上可达的路径必须给出**不同**的结果——
  // 否则上面三条负向断言可能只是因为「这个替身根本读不到行」而恒真。
  r.tree.revealPath("a/b/x.md");
  await flush();
  assert.deepEqual(r.visible(), ["a", "a/b", "a/b/x.md", "top.md"]);
  assert.deepEqual(r.current(), ["a/b/x.md"]);
  assert.deepEqual(r.scrolled(), [{ path: "a/b/x.md", options: { block: "center" } }]);
});

// ---------------------------------------------------------------------------
// ③ 惰性祖先：会话恢复出来的深标签（本会话从没展开过）也要能定位
// ---------------------------------------------------------------------------

test("惰性祖先：逐层按需取回，取数本身不展开（确认段对用户不可见）", async () => {
  const scanned: string[] = [];
  const r = rig([entry("a", "dir", true)], {
    onExpandLazyDir: async (path) => {
      scanned.push(path);
      if (path === "a") return [entry("a/b", "dir", true)];
      if (path === "a/b") return [entry("a/b/c.md", "file")];
      return [];
    },
  });
  assert.deepEqual(r.visible(), ["a"], "起点：惰性目录只有自己一行（子孙不在枚举结果里）");

  r.tree.revealPath("a/b/c.md");
  // 确认段是异步的（每一级都要等取数），断言前先放行微任务
  assert.deepEqual(scanned, ["a"]);
  assert.deepEqual(r.visible(), ["a"], "取数落地之前不渲染、也不假装展开");
  await flush();

  assert.deepEqual(scanned, ["a", "a/b"], "逐层取回，一层一次（同一层不重复发命令）");
  assert.deepEqual(r.visible(), ["a", "a/b", "a/b/c.md"], "取回后逐级展开，目标行在场");
  assert.deepEqual(r.current(), ["a/b/c.md"]);
  assert.deepEqual(r.scrolled(), [{ path: "a/b/c.md", options: { block: "center" } }]);
});

test("惰性取数失败：定位是空动作；同一目录下次重试（取数登记不滞留「已结束」）", async () => {
  let calls = 0;
  const r = rig([entry("a", "dir", true)], {
    onExpandLazyDir: (path) => {
      calls += 1;
      // 第一次同步抛错（最苛刻的实现形态），第二次如实返回一层
      if (calls === 1) throw new Error("scan failed");
      assert.equal(path, "a");
      return Promise.resolve([entry("a/x.md", "file")]);
    },
  });

  r.tree.revealPath("a/x.md");
  await flush();
  assert.deepEqual(r.visible(), ["a"], "取数失败：不展开、不假装定位成功");
  assert.deepEqual(r.current(), []);
  assert.deepEqual(r.scrolled(), []);

  r.tree.revealPath("a/x.md");
  await flush();
  assert.deepEqual(r.visible(), ["a", "a/x.md"], "下次定位重发命令并成功（失败不入「已取回」）");
  assert.deepEqual(r.current(), ["a/x.md"]);
});

test("惰性取数失败后按展开路径重试同样成立（同一条通道、同一份登记）", async () => {
  let calls = 0;
  const r = rig([entry("a", "dir", true)], {
    onExpandLazyDir: () => {
      calls += 1;
      if (calls === 1) throw new Error("scan failed");
      return Promise.resolve([entry("a/x.md", "file")]);
    },
  });
  const row = r.rowOf("a");

  row.fire("click"); // 第一次展开：取数失败，子列表留空（MUST NOT 渲染成「空目录」以外的假象）
  await flush();
  assert.deepEqual(r.visible(), ["a"]);
  row.fire("click"); // 收起
  row.fire("click"); // 再展开：重发命令并成功
  await flush();

  assert.deepEqual(r.visible(), ["a", "a/x.md"]);
});

// ---------------------------------------------------------------------------
// ④ 目录定位（M553，change harness-dir-link）：祖先展开 + 滚动 + 短暂高亮，但不写当前行
// ---------------------------------------------------------------------------

/** 只放行 await 链（mock timers 接管 setTimeout，不能用 setTimeout 做 flush）。 */
const flushImmediate = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

test("目录定位：展开祖先 + 滚进视口 + 高亮，但不写当前行（与 revealPath 成对对照）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const r = rig([
      entry("a", "dir"),
      entry("a/b", "dir"),
      entry("a/b/x.md", "file"),
      entry("top.md", "file"),
    ]);
    r.tree.setCurrentPath("top.md");

    r.tree.revealDir("a/b");
    await flushImmediate();

    assert.deepEqual(r.visible(), ["a", "a/b", "top.md"], "祖先展开，目标目录自身不展开");
    assert.deepEqual(r.current(), ["top.md"], "当前行不动（目录不是文档）");
    assert.equal(r.rowOf("a/b").getAttribute("aria-current"), "false");
    assert.deepEqual(r.scrolled(), [{ path: "a/b", options: { block: "center" } }]);
    assert.equal(r.rowOf("a/b").classList.contains(REVEALED_CLASS), true, "目标行带短暂高亮");

    // 正向对照：同一夹具上 revealPath 会改当前行——证明上一条不是「读不到当前行」。
    r.tree.revealPath("a/b/x.md");
    await flushImmediate();
    assert.deepEqual(r.current(), ["a/b/x.md"]);
  } finally {
    mock.timers.reset();
  }
});

test("高亮约 1.2s 后自行退场；窗口内再次定位同一行重启计时", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const r = rig([entry("a", "dir"), entry("a/b", "dir")]);
    const row = (): FakeEl => r.rowOf("a/b");

    r.tree.revealDir("a/b");
    await flushImmediate();
    assert.equal(row().classList.contains(REVEALED_CLASS), true);
    mock.timers.tick(REVEALED_MS - 1);
    assert.equal(row().classList.contains(REVEALED_CLASS), true, "窗口内仍在");
    mock.timers.tick(1);
    assert.equal(row().classList.contains(REVEALED_CLASS), false, "到点退场");

    r.tree.revealDir("a/b");
    await flushImmediate();
    assert.equal(row().classList.contains(REVEALED_CLASS), true);
    r.tree.revealDir("a/b");
    await flushImmediate();
    mock.timers.tick(REVEALED_MS - 1);
    assert.equal(row().classList.contains(REVEALED_CLASS), true, "重启后的计时未到点");
    mock.timers.tick(1);
    assert.equal(row().classList.contains(REVEALED_CLASS), false);
  } finally {
    mock.timers.reset();
  }
});

test("目录不可达：空动作（不展开、不滚动），并清掉上一处的高亮", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const r = rig([
      entry("a", "dir"),
      entry("a/b", "dir"),
      entry("a/b/x.md", "file"),
      entry("a/d", "dir"),
      entry("a/d/y.md", "file"),
    ]);
    r.tree.revealDir("a/b");
    await flushImmediate();
    assert.equal(r.rowOf("a/b").classList.contains(REVEALED_CLASS), true);

    // 目标不存在：祖先链确认失败 ⇒ 一点现场都不留；旧高亮同时退场（不冒充这次落点）。
    r.tree.revealDir("a/d/gone");
    await flushImmediate();
    assert.equal(r.rowOf("a/b").classList.contains(REVEALED_CLASS), false, "旧高亮被清掉");
    assert.equal(r.visible().includes("a/d/y.md"), false, "失败的祖先链不展开任何新目录");
    assert.equal(
      r.scrolled().filter((call) => call.path === "a/d/gone").length,
      0,
      "没有对目标请求滚动",
    );

    // 正向对照：同一棵树里可达的目录照常落地（高亮回到可达目标上）。
    r.tree.revealDir("a/d");
    await flushImmediate();
    assert.equal(r.rowOf("a/d").classList.contains(REVEALED_CLASS), true);
    assert.deepEqual(r.scrolled().at(-1), { path: "a/d", options: { block: "center" } });
  } finally {
    mock.timers.reset();
  }
});

test("连续两次定位只认最后一次：慢的惰性取数返回后不展开、不滚动、不高亮", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let release: (() => void) | undefined;
  try {
    const r = rig([entry("a", "dir", true), entry("b", "dir")], {
      onExpandLazyDir: (path) => {
        assert.equal(path, "a");
        return new Promise((resolve) => {
          release = () => resolve([entry("a/x", "dir")]);
        });
      },
    });

    r.tree.revealDir("a/x"); // 需要先取回 a 的一层 ⇒ 挂起
    r.tree.revealDir("b"); // 后一次：可达、立即落地
    await flushImmediate();
    assert.deepEqual(r.scrolled(), [{ path: "b", options: { block: "center" } }]);
    assert.equal(r.rowOf("b").classList.contains(REVEALED_CLASS), true);

    release?.();
    await flushImmediate();
    assert.deepEqual(
      r.scrolled(),
      [{ path: "b", options: { block: "center" } }],
      "旧请求在 await 之后发现代际过期，MUST NOT 再滚动",
    );
    assert.deepEqual(r.visible(), ["a", "b"], "旧请求也不展开（取数只进模型，不进 DOM）");
    assert.equal(r.rowOf("b").classList.contains(REVEALED_CLASS), true, "旧请求不抢高亮");
  } finally {
    mock.timers.reset();
  }
});

test("内联编辑中的行：仍然滚动定位，但不闪高亮", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const r = rig([entry("a", "dir"), entry("a/b", "dir")]);
    r.tree.revealDir("a/b"); // 先展开 a，否则 b 的行根本不在 DOM 里
    await flushImmediate();
    r.tree.beginRename("a/b");
    const editing = r.rowOf("a/b");
    assert.equal(editing.classList.contains("is-editing"), true);

    r.tree.revealDir("a/b");
    await flushImmediate();
    assert.equal(r.rowOf("a/b").classList.contains(REVEALED_CLASS), false, "输入框不闪底色");
    assert.deepEqual(r.scrolled().at(-1), { path: "a/b", options: { block: "center" } });
  } finally {
    mock.timers.reset();
  }
});

test("hasDir：只认模型里的目录（文件、根、缺席都不是），惰性目录自身在列", () => {
  const r = rig([
    entry("a", "dir"),
    entry("a/b", "dir"),
    entry("a/b/c.md", "file"),
    entry("lazy", "dir", true),
  ]);
  assert.equal(r.tree.hasDir("a"), true);
  assert.equal(r.tree.hasDir("a/b"), true);
  assert.equal(r.tree.hasDir("lazy"), true, "惰性目录自身在模型里 ⇒ 可点");
  assert.equal(r.tree.hasDir("lazy/inside"), false, "未取回的子目录不在模型里 ⇒ 不可点");
  assert.equal(r.tree.hasDir("a/b/c.md"), false, "文件不是目录");
  assert.equal(r.tree.hasDir("a/missing"), false);
  assert.equal(r.tree.hasDir(""), false, "根不是可定位的目录行");
});

test("换 vault 时旧高亮随树作废", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const r = rig([entry("a", "dir")]);
    r.tree.revealDir("a");
    await flushImmediate();
    const oldRow = r.rowOf("a");
    assert.equal(oldRow.classList.contains(REVEALED_CLASS), true);

    r.tree.setVault("/other", [entry("a", "dir")]);
    assert.equal(oldRow.classList.contains(REVEALED_CLASS), false, "旧行的高亮被摘掉");
    assert.equal(r.rowOf("a").classList.contains(REVEALED_CLASS), false, "新树的行不带高亮");
    assert.equal(r.tree.hasDir("a"), true, "新模型照常可判定");
  } finally {
    mock.timers.reset();
  }
});

// ---------------------------------------------------------------------------
// 自动跟随（change tree-follow-jan01，`FileTree.followActive`）：前台文档变化时展开祖先 + 当前行 +
// 滚进视口；同一前台重复同步不再滚；惰性祖先下的文件同样跟随（按需取数后展开；Alex 2027-01-01
// 裁决「去掉例外，全部跟随」）。
// ---------------------------------------------------------------------------

/** 生成器：深度 0..3 的目标路径 × 惰性祖先位置（无 / 第 k 层）。惰性祖先的子孙不进枚举，
 *  只在 onExpandLazyDir 里给出（与真后端同形）；被调用即记账——跟随时逐层按需取回。 */
function followCase(depth: number, lazyAt: number | null) {
  const dirs = Array.from({ length: depth }, (_, i) => Array.from({ length: i + 1 }, (_, j) => `d${j}`).join("/"));
  const target = [...(depth > 0 ? [dirs[depth - 1]] : []), "t.md"].join("/");
  const chain = [...dirs.map((p) => entry(p, "dir")), entry(target, "file")];
  const eager: FsEntry[] = [entry("top.md", "file")];
  const lazyChildren = new Map<string, FsEntry[]>();
  chain.forEach((e, i) => {
    if (lazyAt === null || i < lazyAt) eager.push(e);
    else if (i === lazyAt) eager.push({ ...e, lazy: true });
    else lazyChildren.set(chain[i - 1].path, [{ ...e, lazy: true }]);
  });
  const fetched: string[] = [];
  const onExpandLazyDir = (path: string) => {
    fetched.push(path);
    return Promise.resolve(lazyChildren.get(path) ?? []);
  };
  return { target, ancestors: dirs, eager, fetched, onExpandLazyDir };
}

for (const depth of [0, 1, 2, 3]) {
  for (const lazyAt of [null, ...Array.from({ length: depth }, (_, i) => i)]) {
    test(`自动跟随不变量：depth=${depth} 惰性祖先=${lazyAt ?? "无"}`, async () => {
      const c = followCase(depth, lazyAt);
      const r = rig(c.eager, { onExpandLazyDir: c.onExpandLazyDir });
      const before = r.visible();
      r.tree.followActive(c.target);
      for (let i = 0; i < 6; i++) await flush(); // 惰性祖先逐层取数，每层至少让出一拍
      // 惰性与否同一条不变量：全部祖先展开、目标唯一当前行、只对目标滚一次（居中落点）
      if (depth > 0) assert.notDeepEqual(r.visible(), before, "树形状变了（祖先被展开）");
      for (const dir of c.ancestors) assert.ok(r.visible().includes(dir), `${dir} 在场`);
      for (const dir of c.ancestors) {
        assert.equal(r.rowOf(dir).querySelector(".ft-caret")?.classes.has("is-open"), true, `${dir} 的箭头显示为展开`);
      }
      assert.ok(r.visible().includes(c.target), "目标行在场（祖先已展开）");
      assert.deepEqual(r.current(), [c.target]);
      assert.deepEqual(r.scrolled(), [{ path: c.target, options: { block: "center" } }]);
      // 惰性祖先下的文件也跟随（Alex 2027-01-01 裁决）：从惰性那层起逐层按需取回，一层一次
      const expectFetched = lazyAt === null ? [] : c.ancestors.slice(lazyAt);
      assert.deepEqual(c.fetched, expectFetched, "惰性祖先逐层取数、每层恰一次；无惰性祖先不取数");
    });
  }
}

test("自动跟随只在前台路径变化时发生：同一前台重复同步不滚、不把手动折叠展开回来", async () => {
  const c = followCase(2, null);
  const r = rig(c.eager);
  r.tree.followActive(c.target);
  await flush();
  assert.equal(r.scrolled().length, 1);
  // 用户手动折叠最外层祖先
  const caretRow = r.rowOf("d0");
  caretRow.fire("click");
  assert.equal(r.visible().includes(c.target), false, "折叠生效");
  // 同一前台的再次同步（pin / dirty / 关后台标签都会走 syncActiveDocument）
  r.tree.followActive(c.target);
  await flush();
  assert.equal(r.visible().includes(c.target), false, "MUST NOT 被拽回展开");
  assert.equal(r.scrolled().length, 1, "MUST NOT 再滚动");
  // 正向对照：前台换走再换回 ⇒ 是一次前台变化，照常跟随
  r.tree.followActive("top.md");
  await flush();
  r.tree.followActive(c.target);
  await flush();
  assert.ok(r.visible().includes(c.target));
  assert.deepEqual(r.current(), [c.target]);
});

test("自动跟随：路径不在模型里（vault 外只读 / 已删除）时不展开、不滚动，当前行清空", async () => {
  const c = followCase(2, null);
  const r = rig(c.eager);
  r.tree.followActive("top.md");
  await flush();
  assert.deepEqual(r.current(), ["top.md"]);
  const before = r.visible();
  const scrolls = r.scrolled().length;
  r.tree.followActive("/Users/alex/elsewhere/x.md");
  await flush();
  assert.deepEqual(r.visible(), before);
  assert.equal(r.scrolled().length, scrolls);
  assert.deepEqual(r.current(), []);
});

test("自动跟随：换 vault 后同一相对路径照常跟随（跟随记录随 setVault 复位）", async () => {
  const c = followCase(1, null);
  const r = rig(c.eager);
  r.tree.followActive(c.target);
  await flush();
  r.tree.setVault("/vault2", c.eager);
  r.tree.followActive(c.target);
  await flush();
  assert.ok(r.visible().includes(c.target), "新树里祖先被展开");
  assert.deepEqual(r.current(), [c.target]);
});

test("自动跟随：惰性取数在途时前台又换走，旧跟随落地时不展开、不抢当前行", async () => {
  let release: (() => void) | undefined;
  const c = followCase(1, 0);
  const slow = (path: string) => {
    c.fetched.push(path);
    return new Promise<FsEntry[]>((resolve) => {
      release = () => resolve([{ ...entry("d0/t.md", "file"), lazy: true }]);
    });
  };
  const r = rig(c.eager, { onExpandLazyDir: slow });
  r.tree.followActive(c.target);
  await flush();
  r.tree.followActive("top.md");
  await flush();
  release?.();
  for (let i = 0; i < 4; i++) await flush();
  assert.deepEqual(r.current(), ["top.md"], "当前行留在新前台");
  assert.equal(r.visible().includes("d0/t.md"), false, "过期的跟随不展开惰性祖先");
});


test("落点判定 treeRowFullyVisible：行与视口的相对位置扫一遍，只有完整在内才不动", () => {
  const view = { top: 100, bottom: 500 };
  const h = 24;
  for (let top = 0; top <= 600; top += 4) {
    const row = { top, bottom: top + h };
    const inside = top >= 100 && top + h <= 500;
    assert.equal(treeRowFullyVisible(row, view), inside, `top=${top}`);
  }
  // 半像素容差：亚像素取整不应把贴边的行判成「不在」
  assert.equal(treeRowFullyVisible({ top: 99.6, bottom: 123.6 }, view), true);
  assert.equal(treeRowFullyVisible({ top: 99, bottom: 123 }, view), false);
});

test("补跟随（评审 r1 P2-1）：打开时还不在模型里的前台文件，回响进树后补一次跟随", async () => {
  const r = rig([entry("a", "dir"), entry("a/b", "dir"), entry("top.md", "file")]);
  r.tree.followActive("a/b/new.md");
  await flush();
  assert.deepEqual(r.visible(), ["a", "top.md"], "不可达：不展开");
  assert.deepEqual(r.scrolled(), [], "不可达：不滚动");
  // watcher 回响把文件加进模型（前台没变）
  r.tree.applyChanges([{ kind: "created", path: "a/b/new.md", entry_kind: "file", lazy: false }]);
  await flush();
  assert.deepEqual(r.visible(), ["a", "a/b", "a/b/new.md", "top.md"], "回响后祖先展开");
  assert.deepEqual(r.current(), ["a/b/new.md"]);
  assert.deepEqual(r.scrolled(), [{ path: "a/b/new.md", options: { block: "center" } }]);
  // 落地后再来一批无关回响：不再重复滚动
  r.tree.applyChanges([{ kind: "created", path: "a/other.md", entry_kind: "file", lazy: false }]);
  await flush();
  assert.equal(r.scrolled().length, 1, "已落地的不重复跟随");
});

test("补跟随只认前台：回响进来的不是前台文件时不展开", async () => {
  const r = rig([entry("a", "dir"), entry("a/b", "dir"), entry("top.md", "file")]);
  r.tree.followActive("top.md");
  await flush();
  const scrolls = r.scrolled().length;
  r.tree.applyChanges([{ kind: "created", path: "a/b/x.md", entry_kind: "file", lazy: false }]);
  await flush();
  assert.deepEqual(r.visible(), ["a", "top.md"]);
  assert.equal(r.scrolled().length, scrolls);
});

test("前台 A → 不可达的外部文件 → A：回到 A 照常跟随（每次前台变化都重新跟随一次）", async () => {
  const c = followCase(2, null);
  const r = rig(c.eager);
  r.tree.followActive(c.target);
  await flush();
  r.rowOf("d0").fire("click"); // 用户折起
  r.tree.followActive("/Users/alex/elsewhere/x.md");
  await flush();
  r.tree.followActive(c.target);
  await flush();
  assert.ok(r.visible().includes(c.target), "回到 A 时重新展开");
});

test("菜单定位的代次守卫（评审 r1 P3-4）：惰性取数在途时前台换走，过期的菜单定位不落地", async () => {
  let release: (() => void) | undefined;
  const r = rig([entry("lz", "dir", true), entry("top.md", "file"), entry("other.md", "file")], {
    onExpandLazyDir: () =>
      new Promise<FsEntry[]>((resolve) => {
        release = () => resolve([{ ...entry("lz/x.md", "file"), lazy: true }]);
      }),
  });
  r.tree.followActive("top.md");
  await flush();
  r.tree.revealPath("lz/x.md"); // 菜单定位，卡在惰性取数
  await flush();
  r.tree.followActive("other.md"); // 用户切了标签
  await flush();
  release?.();
  for (let i = 0; i < 4; i++) await flush();
  assert.deepEqual(r.current(), ["other.md"], "当前行留在新前台");
  assert.equal(r.visible().includes("lz/x.md"), false, "过期的菜单定位不展开");
});

test("树点击发起的打开（评审 r2 N-1）：跟随只补齐（nearest），其余入口照旧居中；点击记录用一次即清", async () => {
  const r = rig([entry("a", "dir"), entry("a/x.md", "file"), entry("top.md", "file"), entry("z.md", "file")]);
  r.tree.followActive("top.md");
  await flush();
  // 点树里的 z.md：装配层打开后经同步点调 followActive("z.md")
  r.rowOf("z.md").fire("click", {});
  r.tree.followActive("z.md");
  await flush();
  assert.deepEqual(r.rowOf("z.md").scrollCalls.at(-1), { block: "nearest" });
  // 下一次前台变化不是点击发起的（快速打开 / 标签切换）：居中
  r.tree.followActive("a/x.md");
  for (let i = 0; i < 3; i++) await flush();
  assert.deepEqual(r.rowOf("a/x.md").scrollCalls.at(-1), { block: "center" });
  // 点了 z.md，但前台换到的是别的文件（打开失败后换了标签）：不借用这条点击记录
  r.rowOf("z.md").fire("click", {});
  r.tree.followActive("top.md");
  for (let i = 0; i < 3; i++) await flush();
  assert.deepEqual(r.rowOf("top.md").scrollCalls.at(-1), { block: "center" });
});

test("点已在前台的文件清掉点击记录（评审 r3 R-3、r4 S-1）：随后关完所有标签、2 秒内再打开同一文件，照旧居中", async () => {
  const r = rig([entry("top.md", "file"), entry("z.md", "file")]);
  r.tree.followActive("z.md");
  await flush();
  // 点的是已在前台的 z.md：同步点回来的是同一前台，不跟随——这条点击记录不会再被消费
  r.rowOf("z.md").fire("click", {});
  r.tree.followActive("z.md");
  await flush();
  // 关完所有标签：前台变空。followActive(undefined) 不消费点击记录，残留的记录只能靠上一步清掉
  r.tree.followActive(undefined);
  await flush();
  // 2 秒内（同一拍）经快速打开等非树入口再打开 z.md：不是树点击发起的，必须居中
  const before = r.rowOf("z.md").scrollCalls.length;
  r.tree.followActive("z.md");
  for (let i = 0; i < 3; i++) await flush();
  const calls = r.rowOf("z.md").scrollCalls;
  assert.equal(calls.length, before + 1, "再打开时跟随一次（否则下面读到的是旧的滚动记录）");
  assert.deepEqual(calls.at(-1), { block: "center" });
});

test("菜单定位截走在途跟随后（评审 r2 N-3），watch 补跟随不把当前行抢回前台", async () => {
  let release: (() => void) | undefined;
  const r = rig(
    [entry("lz", "dir", true), entry("m.md", "file"), entry("d", "dir"), entry("d/next.md", "file")],
    {
      onExpandLazyDir: () =>
        new Promise<FsEntry[]>((resolve) => {
          release = () => resolve([{ ...entry("lz/f.md", "file"), lazy: true }]);
        }),
    },
  );
  r.tree.followActive("lz/f.md"); // 跟随卡在惰性取数
  await flush();
  r.tree.revealPath("m.md"); // 用户做了菜单定位，先落地
  await flush();
  assert.deepEqual(r.current(), ["m.md"]);
  release?.();
  for (let i = 0; i < 4; i++) await flush();
  assert.deepEqual(r.current(), ["m.md"], "过期跟随不落地");
  // 同一前台的一次重复同步（pin / unpin 会经 syncActiveDocument），随后来一条前台文件的 watch 事件
  r.tree.followActive("lz/f.md");
  r.tree.applyChanges([{ kind: "modified", path: "lz/f.md", entry_kind: "file", lazy: true }]);
  for (let i = 0; i < 4; i++) await flush();
  assert.equal(r.visible().includes("lz/f.md"), false, "补跟随不把左栏拽去前台文件（不展开 lz）");
  assert.equal(r.scrolled().some((c) => c.path === "lz/f.md"), false, "补跟随不滚动");
  // 下一次前台变化照常跟随：折叠目录里的文件 ⇒ 祖先展开、有一次滚动（不只看当前行——它是同步写的）
  assert.equal(r.visible().includes("d/next.md"), false, "现场：d 折叠");
  r.tree.followActive("d/next.md");
  for (let i = 0; i < 3; i++) await flush();
  assert.ok(r.visible().includes("d/next.md"), "祖先 d 已展开");
  assert.deepEqual(r.scrolled().filter((c) => c.path === "d/next.md"), [{ path: "d/next.md", options: { block: "center" } }]);
  assert.deepEqual(r.current(), ["d/next.md"]);
});

test("惰性取数的发起方（评审 r2 N-4、r3 R-2）：只有自动跟随报 locate；手点展开、菜单定位、目录定位都报 manual", async () => {
  const seen: Array<[string, string | undefined]> = [];
  const kids: Record<string, FsEntry[]> = {
    lz2: [{ ...entry("lz2/t.md", "file"), lazy: true }],
    lz3: [{ ...entry("lz3/sub", "dir"), lazy: true }],
    lz4: [{ ...entry("lz4/u.md", "file"), lazy: true }],
  };
  const r = rig([entry("lz", "dir", true), entry("lz2", "dir", true), entry("lz3", "dir", true), entry("lz4", "dir", true)], {
    onExpandLazyDir: (path: string, origin?: string) => {
      seen.push([path, origin]);
      return Promise.resolve(kids[path] ?? []);
    },
  });
  r.rowOf("lz").fire("click"); // 手点展开
  await flush();
  r.tree.revealPath("lz2/t.md"); // 菜单「在文件树中显示」
  for (let i = 0; i < 3; i++) await flush();
  r.tree.revealDir("lz3/sub"); // harness 目录链接
  for (let i = 0; i < 3; i++) await flush();
  r.tree.followActive("lz4/u.md"); // 自动跟随
  for (let i = 0; i < 4; i++) await flush();
  assert.deepEqual(seen, [["lz", "manual"], ["lz2", "manual"], ["lz3", "manual"], ["lz4", "locate"]]);
});
