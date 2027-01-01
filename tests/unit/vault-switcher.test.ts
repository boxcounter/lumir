// src/vault-switcher.ts 的单测（M163）：会话过滤（预览不入盘 / 越界丢弃 / 激活项退化 /
// 跳过计数）、装载后恢复的执行口径与世代让位、存在探测失败的重试与恢复对账读数（M515）、
// 切换门的三动作状态机与「一次只处理一个切换」、行摘要与路径派生。
//
// 这一层是 M153 的延续：本 mission 的判定（哪些条目不落盘、哪些条目不恢复、拦下后三条出口
// 各自做什么）大多与 DOM 和渲染无关，是纯状态迁移，因此不该只靠浏览器场景间接兜底。

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import type { FsEntry } from "../../src/bindings/FsEntry.ts";
import type { VaultListEntry } from "../../src/bindings/VaultListEntry.ts";
import type { PaneSession } from "../../src/bindings/PaneSession.ts";
import type { VaultSession } from "../../src/bindings/VaultSession.ts";
import type { EditorSession, ScrollSnapshot } from "../../src/editor.ts";
import type { ToastAction, VaultSwitchBlock } from "../../src/save-controller.ts";
import { commandError, installBackend } from "./harness.ts";
import { registerEscapeLayer, unregisterEscapeLayer } from "../../src/escape-router.ts";
import { resetRelabels, runRelabels, setLanguageRoot } from "../../src/copy.ts";
import type { FakeBackend } from "./harness.ts";
import { NO_MATCH_TEXT } from "../../src/list-filter.ts";
import {
  SESSION_WRITE_DEBOUNCE_MS,
  createGuardPromptPresenter,
  createVaultRemapPrompt,
  createVaultSessionStore,
  createVaultSwitcher,
  createVaultSwitchGate,
  relativeTime,
  restorePlan,
  samePath,
  sameSnapshot,
  sessionSnapshot,
  shortPath,
  skippedText,
  summaryText,
  vaultForPath,
  vaultGuardText,
  vaultRelativePath,
  vaultRevealPlan,
} from "../../src/vault-switcher.ts";
import type { StoredPane } from "../../src/vault-switcher.ts";

/** 让 await 链跑完（mock timers 只接管 setTimeout，setImmediate 仍是真家伙）。 */
const flush = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

/** 会话条目只需 path 一个字段（sessionSnapshot 的读点）。 */
function tab(path: string): EditorSession {
  return { path } as unknown as EditorSession;
}

function fileEntry(path: string, lazy = false): FsEntry {
  return { path, kind: "file", size: 0, mtime_ms: null, lazy };
}

function listRow(over: Partial<VaultListEntry> & { id: string }): VaultListEntry {
  return {
    path: `/vaults/${over.id}`,
    name: over.id,
    available: true,
    last_opened_at: null,
    tab_count: 0,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// 会话过滤：全部有路径的标签入盘 / 顺序保留 / 激活项落空
// ---------------------------------------------------------------------------

test("sessionSnapshot：全部标签入盘、顺序按打开顺序、激活项不在集合里时落 null（逐 pane）", () => {
  const sessions = [tab("a.md"), tab("b.md"), tab("c.md")];
  assert.deepEqual(sessionSnapshot([{ sessions, activePath: "c.md" }], 0.5, false), {
    panes: [{ tabs: ["a.md", "b.md", "c.md"], pinned: [], active: "c.md" }],
    ratio: 0.5,
    harnessPane: false,
  });
  // M254 之前这里还有一层「预览标签不入盘」的过滤：预览机制退场后标签只有一种形态，
  // 每个有路径的标签都是正式标签、都该被记住（下面这条断言就是那层过滤的回归点）。
  assert.deepEqual(sessionSnapshot([{ sessions, activePath: "b.md" }], 0.5, false), {
    panes: [{ tabs: ["a.md", "b.md", "c.md"], pinned: [], active: "b.md" }],
    ratio: 0.5,
    harnessPane: false,
  });
  // 没有前台（未命名文档）：激活项落 null（恢复侧退化到第一个可打开的）
  assert.deepEqual(sessionSnapshot([{ sessions, activePath: undefined }], 0.5, false), {
    panes: [{ tabs: ["a.md", "b.md", "c.md"], pinned: [], active: null }],
    ratio: 0.5,
    harnessPane: false,
  });
  assert.deepEqual(sessionSnapshot([{ sessions: [], activePath: undefined }], 0.5, false), {
    panes: [{ tabs: [], pinned: [], active: null }],
    ratio: 0.5,
    harnessPane: false,
  });
});

test("sessionSnapshot：双 pane 逐 pane 入盘，比例是快照的一项（分隔条松手改的就是它）", () => {
  assert.deepEqual(
    sessionSnapshot(
      [
        { sessions: [tab("a.md"), tab("b.md")], activePath: "b.md" },
        { sessions: [tab("c.md")], activePath: "c.md" },
      ],
      0.35,
      false,
    ),
    {
      panes: [
        { tabs: ["a.md", "b.md"], pinned: [], active: "b.md" },
        { tabs: ["c.md"], pinned: [], active: "c.md" },
      ],
      ratio: 0.35,
      harnessPane: false,
    },
  );
});

test("sessionSnapshot：**壳态标签一样入盘**（M283 的 3.1：纯惰性案会把会话写成 1 条）", () => {
  // 壳 = 有路径、内容未装载（`loaded === false`）。入盘判据只看 `path`，与装载状态无关——
  // 这正是「先建壳」能让会话快照保持完整的原因（design §3.1：纯惰性案在恢复后 1 秒内把
  // 40 条会话写成 1 条，用户的标签列表被这一次切换永久删掉）。
  const shell = { path: "a.md", loaded: false } as unknown as EditorSession;
  assert.deepEqual(sessionSnapshot([{ sessions: [shell], activePath: "a.md" }], 0.5, false), {
    panes: [{ tabs: ["a.md"], pinned: [], active: "a.md" }],
    ratio: 0.5,
    harnessPane: false,
  });
  // 未命名文档（无路径）仍不入盘
  const blank = { path: undefined, loaded: true } as unknown as EditorSession;
  assert.deepEqual(sessionSnapshot([{ sessions: [blank, shell], activePath: undefined }], 0.5, false), {
    panes: [{ tabs: ["a.md"], pinned: [], active: null }],
    ratio: 0.5,
    harnessPane: false,
  });
});

test("sessionSnapshot：**vault 外只读标签不入盘**、也不计入标签数（M655 的唯一例外）", () => {
  // change quick-open-file-oct23 的 vault-workspace MODIFIED：「每一个有路径的 vault 内标签
  // SHALL 被持久化」的唯一例外是外部只读标签（`external: true`）。判据只在这一处出现。
  const inside = { path: "a.md", external: false } as unknown as EditorSession;
  const external = { path: "/tmp/notes/draft.md", external: true } as unknown as EditorSession;
  assert.deepEqual(
    sessionSnapshot([{ sessions: [inside, external], activePath: "/tmp/notes/draft.md" }], 0.5, false),
    { panes: [{ tabs: ["a.md"], pinned: [], active: null }], ratio: 0.5, harnessPane: false },
  );
});

test("sameSnapshot：逐项比较（顺序 / pane 数 / 比例也算），用于决定要不要排期写盘", () => {
  const a = { panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: "b.md" }], ratio: 0.5, harnessPane: false };
  assert.equal(
    sameSnapshot(a, { panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: "b.md" }], ratio: 0.5, harnessPane: false }),
    true,
  );
  assert.equal(
    sameSnapshot(a, { panes: [{ tabs: ["b.md", "a.md"], pinned: [], active: "b.md" }], ratio: 0.5, harnessPane: false }),
    false,
  );
  assert.equal(sameSnapshot(a, { panes: [{ tabs: ["a.md"], pinned: [], active: "b.md" }], ratio: 0.5, harnessPane: false }), false);
  assert.equal(
    sameSnapshot(a, { panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: null }], ratio: 0.5, harnessPane: false }),
    false,
  );
  // 比例变了也是变了（分隔条松手写盘的那条路径）
  assert.equal(
    sameSnapshot(a, { panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: "b.md" }], ratio: 0.7, harnessPane: false }),
    false,
  );
  // pane 数变了
  assert.equal(
    sameSnapshot(a, {
      panes: [
        { tabs: ["a.md", "b.md"], pinned: [], active: "b.md" },
        { tabs: [], pinned: [], active: null },
      ],
      ratio: 0.5,
      harnessPane: false,
    }),
    false,
  );
  // harness 在场位也是快照的一项（HP1：开合 harness pane 触发写盘）
  assert.equal(
    sameSnapshot(a, { panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: "b.md" }], ratio: 0.5, harnessPane: true }),
    false,
  );
  // 第二个 pane 的标签也要逐项一致
  const two = {
    panes: [
      { tabs: ["a.md"], pinned: [], active: "a.md" },
      { tabs: ["b.md"], pinned: [], active: "b.md" },
    ],
    ratio: 0.5,
    harnessPane: false,
  };
  assert.equal(
    sameSnapshot(two, {
      panes: [
        { tabs: ["a.md"], pinned: [], active: "a.md" },
        { tabs: ["c.md"], pinned: [], active: "b.md" },
      ],
      ratio: 0.5,
      harnessPane: false,
    }),
    false,
  );
});

test("sessionSnapshot：harnessPane 是快照的一项（harness pane 不入 panes 数组）", () => {
  // HP1（change move-harness-to-pane-chat-frame）：harness pane 恒零标签，入盘的 panes 数组
  // 只装 doc pane；在场与否由 harnessPane 表达（ADR 0008 Decision 1/6）。
  const snap = sessionSnapshot([{ sessions: [tab("a.md")], activePath: "a.md" }], 2 / 3, true);
  assert.deepEqual(snap, {
    panes: [{ tabs: ["a.md"], pinned: [], active: "a.md" }],
    ratio: 2 / 3,
    harnessPane: true,
  });
});

// ---------------------------------------------------------------------------
// 恢复计划：越界/缺失丢弃、跳过计数、激活项退化
// ---------------------------------------------------------------------------

/** 存储里的一个 pane（`restorePlan` 的输入形状 = `PaneSession`）。 */
const paneOf = (tabs: string[], active: string | null): PaneSession => ({ tabs, pinned: [], active });

/** 一份单 pane 的存储会话（多数用例只关心单 pane）。 */
const sessionOf = (tabs: string[], active: string | null, ratio = 0.5): VaultSession => ({
  version: 2,
  panes: [paneOf(tabs, active)],
  harness_pane: false,
  pane_split_ratio: ratio,
  updated_at: 0,
});

test("restorePlan：不在 vault 集合里的条目（删除 / 越界 / 绝对路径）被丢弃并计入跳过", () => {
  const available = new Set(["a.md", "docs/c.md"]);
  const plan = restorePlan(
    paneOf(["a.md", "/etc/passwd", "../../outside.md", "docs/c.md"], "docs/c.md"),
    available,
  );
  assert.deepEqual(plan.open, ["a.md", "docs/c.md"]);
  assert.equal(plan.skipped, 2);
  assert.equal(plan.active, "docs/c.md");
});

test("restorePlan：激活项不可用退化为第一个可打开的；没有历史或全丢时为空", () => {
  const available = new Set(["a.md", "c.md"]);
  // 激活项不在恢复出来的集合里（文件缺失）
  assert.deepEqual(restorePlan(paneOf(["a.md", "c.md"], "gone.md"), available), {
    open: ["a.md", "c.md"],
    skipped: 0,
    active: "a.md",
  });
  // 激活项是 null（上次前台是没有路径的空文档——会话里存不下这种前台）
  assert.equal(restorePlan(paneOf(["a.md"], null), available).active, "a.md");
  // 没有历史（会话缺失 / 损坏都走这条路）
  assert.deepEqual(restorePlan(null, available), { open: [], skipped: 0, active: null });
  // 全部条目都不在 vault 里
  assert.deepEqual(restorePlan(paneOf(["x.md", "y.md"], "x.md"), available), {
    open: [],
    skipped: 2,
    active: null,
  });
});

// ---------------------------------------------------------------------------
// 摘要与路径派生（D99–D101）
// ---------------------------------------------------------------------------

test("summaryText：当前项说「现在打开」，无历史说没有打开过，老注册项只给数字", () => {
  const now = 1_700_000_000_000;
  assert.equal(summaryText(0, null, now, false), "还没有打开过文件");
  assert.equal(summaryText(3, now - 5_000, now, true), "3 个标签 · 现在打开");
  // 相对时间档走 `Intl.RelativeTimeFormat`（design §6.2）：zh 下不再有数字与量词之间的空格
  // （`5 分钟前` → `5分钟前`）——这是本 change 唯一一处 zh 可见文案的措辞变化，由 `Intl` 产出。
  assert.equal(summaryText(2, now - 5 * 60_000, now, false), "2 个标签 · 5分钟前");
  assert.equal(summaryText(1, null, now, false), "1 个标签");
});

test("relativeTime：分钟 / 小时 / 昨天 / 天 / 绝对日期六档，时钟回拨落进「刚刚」", () => {
  const now = 1_700_000_000_000;
  const at = (ms: number) => relativeTime(now - ms, now);
  assert.equal(at(-60_000), "刚刚"); // 时钟回拨（记录时间在将来）不产出负数
  assert.equal(at(30_000), "刚刚");
  assert.equal(at(5 * 60_000), "5分钟前");
  assert.equal(at(90 * 60_000), "1小时前");
  assert.equal(at(30 * 60 * 60_000), "昨天");
  assert.equal(at(3 * 24 * 60 * 60_000), "3天前");
  const absolute = relativeTime(now - 30 * 24 * 60 * 60_000, now);
  assert.match(absolute, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(relativeTime(null, now), "");
});

test("shortPath：路径尾部三段；不足三段原样；samePath 只归一去尾斜杠", () => {
  // 口径与 demo/multi-vault.html（已删，见 git 历史）的 shortPath 逐字一致：「…/」是省略号的占位，其后保留三段
  assert.equal(shortPath("/Users/alex/Documents/notes-2026"), "…/alex/Documents/notes-2026");
  assert.equal(shortPath("/Users/alex"), "/Users/alex");
  assert.equal(shortPath("a/b/c/d/e", 2), "…/d/e");
  assert.equal(samePath("/Users/alex/notes/", "/Users/alex/notes"), true);
  assert.equal(samePath("/Users/alex/notes", "/Users/alex/notes-2026"), false);
});

// ---------------------------------------------------------------------------
// 外部文件 → 所属 vault 的解析（change external-vault-tab-navigation-dec06）
// ---------------------------------------------------------------------------

test("vaultRelativePath：按整段根边界取值，尾斜杠与根目录本身都有明确答案", () => {
  assert.equal(vaultRelativePath("/vaults/a/notes/x.md", "/vaults/a"), "notes/x.md");
  assert.equal(vaultRelativePath("/vaults/a/notes/x.md", "/vaults/a/"), "notes/x.md");
  assert.equal(vaultRelativePath("/vaults/a/notes/x.md", "/vaults/a-2026"), undefined);
  assert.equal(vaultRelativePath("/vaults/a", "/vaults/a"), undefined, "根目录本身不是可定位的文件");
  assert.equal(vaultRelativePath("/tmp/x.md", "/"), "tmp/x.md");
  assert.equal(vaultRelativePath("tmp/x.md", "/"), undefined, "相对路径不属于根为 / 的 vault");
  assert.equal(vaultRelativePath("/", "/"), undefined);
});

test("vaultForPath：最长根匹配——嵌套注册时子 vault 胜过父 vault；无归属返回 undefined", () => {
  const parent = listRow({ id: "parent", path: "/vaults/a" });
  const child = listRow({ id: "child", path: "/vaults/a/sub" });
  const other = listRow({ id: "other", path: "/vaults/b" });
  const vaults = [parent, child, other];

  assert.equal(vaultForPath("/vaults/a/notes/x.md", vaults), parent);
  assert.equal(vaultForPath("/vaults/a/sub/notes/x.md", vaults), child, "嵌套根取更长的那一个");
  assert.equal(vaultForPath("/vaults/b/x.md", vaults), other);
  assert.equal(vaultForPath("/vaults/a-2026/x.md", vaults), undefined, "前缀不是整段边界");
  assert.equal(vaultForPath("/tmp/x.md", vaults), undefined);
  assert.equal(vaultForPath("/vaults/a", vaults), undefined, "目录本身不是文件");
});

test("vaultRevealPlan：当前 vault 只定位 / 另一已注册 vault 先切换 / 无归属不切走", () => {
  const a = listRow({ id: "a", path: "/vaults/a" });
  const b = listRow({ id: "b", path: "/vaults/b" });
  const vaults = [a, b];

  assert.deepEqual(vaultRevealPlan("/vaults/a/notes/x.md", vaults, "/vaults/a"), {
    kind: "reveal",
    vault: a,
    relativePath: "notes/x.md",
  });
  // 当前根带尾斜杠（装配层的 loadedRoot 与注册表拼写可能不同）：同一条判定
  assert.equal(vaultRevealPlan("/vaults/a/notes/x.md", vaults, "/vaults/a/")?.kind, "reveal");
  assert.deepEqual(vaultRevealPlan("/vaults/b/notes/x.md", vaults, "/vaults/a"), {
    kind: "switch",
    vault: b,
    relativePath: "notes/x.md",
  });
  assert.deepEqual(vaultRevealPlan("/vaults/b/notes/x.md", vaults, undefined), {
    kind: "switch",
    vault: b,
    relativePath: "notes/x.md",
  });
  assert.deepEqual(vaultRevealPlan("/tmp/x.md", vaults, "/vaults/a"), { kind: "unregistered" });
});

// ---------------------------------------------------------------------------
// 会话存储：防抖写 / flush / 装载后恢复
// ---------------------------------------------------------------------------

/** 一条建壳记录：路径 + 落进第几个 pane（0 = root / 左，1 = 动态 / 右）。 */
interface StoredShell {
  path: string;
  pane: number;
}

/** 一个 pane 的布局输入（store deps 的 `layout()` 元素）。 */
interface LayoutPane {
  sessions: EditorSession[];
  activePath: string | undefined;
}

interface StoreRig {
  store: ReturnType<typeof createVaultSessionStore>;
  /** 单 pane 便利口：设 root pane 的会话（多数用例只关心单 pane）。 */
  setSessions(...sessions: EditorSession[]): void;
  /** 设 root pane 的前台路径。 */
  setActivePath(path: string | undefined): void;
  /** 整份布局（多 pane 用例 + 分隔比例）。 */
  setLayout(panes: LayoutPane[], ratio?: number): void;
  writes: Array<{ vaultId: string; panes: StoredPane[]; ratio: number }>;
  warns: string[];
  toasts: string[];
  /** 内容被装载出来的条目（`openPinned` 成功的那几次）。 */
  opened: string[];
  /** 每个条目**最终落进**的 pane（M321）：`openPinned` 的落点参数 + 装配层 open 落点语义
   *  （显式落点用给定 pane，缺省用活跃 pane）共同决定的产物——恢复后「归位原 pane」的判据。 */
  placed: Map<string, number>;
  /** 建了壳的条目（M283：恢复的第一步，当帧、按存储顺序、按 pane 落位）。 */
  shells: StoredShell[];
  /** 建壳与装载内容落在**同一条**调用时间线上（`shell:a.md@0` / `open:a.md`）——判据是
   *  「壳先齐、内容只装激活项」，只看两个集合分不出先后。`panes:N` 是布局施加那一拍。 */
  calls: string[];
  activated: string[];
  emptyVaults: number;
  /** `applyPaneCount` 的调用记录（恢复时把布局摆成什么形状，含比例）。 */
  paneCounts: Array<{ count: number; ratio: number }>;
  /** 会话读取口：默认 null（没有历史）。 */
  setGetSession(fn: (vaultId: string) => Promise<VaultSession | null>): void;
  /** 打不开的条目（在 vault 里但读失败）。 */
  failOpen: Set<string>;
  /** 建不成壳的条目（不可打开的文件类：`createShell` 交回 false）。 */
  failShell: Set<string>;
  /** 批量存在探测的假实现（默认「都不在 vault 内」= 只看枚举集合的旧口径）。 */
  pathsExistImpl: (paths: string[]) => Promise<string[]>;
  /** 探测调用记录：断言「一次批量、MUST NOT 逐条发起」用。 */
  probes: string[][];
  setWritesFail(fail: boolean): void;
  /** 后端**真实落盘失败**（resolved false，warning 由后端记）的开关；与 reject 档分开——
   *  保存全部屏障必须两种都判失败。 */
  setWriteSucceeds(ok: boolean): void;
  /** 让内容装载慢一拍（一次 setImmediate）：用于构造「装载在途时又切了一次 vault」的现场。 */
  setOpenSlow(next: boolean): void;
}

function createStoreRig(): StoreRig {
  let panes: LayoutPane[] = [{ sessions: [], activePath: undefined }];
  let ratio = 0.5;
  let getSession: (vaultId: string) => Promise<VaultSession | null> = async () => null;
  let writesFail = false;
  let writeSucceeds = true;
  let openSlow = false;
  // 装配层的活跃 pane 模型（M321）：`applyPaneCount` 建 pane 时新 pane 成为活跃——分栏后
  // 活跃恒是**后建的右 pane**（真实装配层同口径，也正是本缺陷的触发条件）。
  let activePane = 0;
  const rig: StoreRig = {
    store: undefined as unknown as ReturnType<typeof createVaultSessionStore>,
    setSessions: (...next) => {
      panes = [{ sessions: next, activePath: panes[0]?.activePath }];
    },
    setActivePath: (path) => {
      panes[0] = { sessions: panes[0]?.sessions ?? [], activePath: path };
    },
    setLayout: (next, nextRatio) => {
      panes = next;
      if (nextRatio !== undefined) ratio = nextRatio;
    },
    writes: [],
    warns: [],
    toasts: [],
    opened: [],
    placed: new Map<string, number>(),
    shells: [],
    calls: [],
    activated: [],
    emptyVaults: 0,
    paneCounts: [],
    setGetSession: (fn) => void (getSession = fn),
    failOpen: new Set<string>(),
    failShell: new Set<string>(),
    pathsExistImpl: async () => [],
    probes: [],
    setWritesFail: (fail) => void (writesFail = fail),
    setWriteSucceeds: (ok) => void (writeSucceeds = ok),
    setOpenSlow: (next) => void (openSlow = next),
  };
  rig.store = createVaultSessionStore({
    layout: () => ({
      panes: panes.map((pane) => ({ sessions: pane.sessions, activePath: pane.activePath })),
      ratio,
      harnessPane: false,
    }),
    getSession: (vaultId) => getSession(vaultId),
    putSession: async (vaultId, nextPanes, nextRatio, nextHarness) => {
      if (writesFail) throw new Error("磁盘只读");
      if (!writeSucceeds) return false;
      rig.writes.push({ vaultId, panes: nextPanes, ratio: nextRatio });
      return true;
    },
    pathsExist: (paths) => {
      rig.probes.push([...paths]);
      return rig.pathsExistImpl(paths);
    },
    // 布局（建 pane 与标签条）与建壳都是同步的（恢复的前两步），内容装载是异步的——它们与
    // 「刷标签栏」那一拍落在同一条时间线上（`shellsBuilt` 是标签栏渲染的触发点）。
    applyPaneCount: (count, nextRatio) => {
      rig.paneCounts.push({ count, ratio: nextRatio });
      rig.calls.push(`panes:${count}`);
      // 与真实 applyPaneCount 同口径：分栏后活跃 pane 是后建的那个（右 pane），单 pane 恒 root。
      activePane = count > 1 ? count - 1 : 0;
    },
    applyPins: () => {},
    createShell: (path, pane) => {
      rig.calls.push(`shell:${path}@${pane}`);
      if (rig.failShell.has(path)) return false;
      rig.shells.push({ path, pane });
      return true;
    },
    shellsBuilt: () => void rig.calls.push("shellsBuilt"),
    openPinned: async (path, pane) => {
      rig.calls.push(`open:${path}`);
      if (openSlow) await new Promise((resolve) => setImmediate(resolve));
      if (rig.failOpen.has(path)) return false;
      rig.opened.push(path);
      // 装配层打开落点语义的模型（M321）：给了专用落点就装进它；旧口径（无落点）按**活跃
      // pane**——恢复期活跃是后建的右 pane，于是左 pane 的激活项被「打开即移动」抢走。
      rig.placed.set(path, pane ?? activePane);
      return true;
    },
    activate: (path) => void rig.activated.push(path),
    onEmptyVault: () => void (rig.emptyVaults += 1),
    toast: (text) => void rig.toasts.push(text),
    warn: (text) => void rig.warns.push(text),
  });
  return rig;
}

test("会话存储：变化后防抖写盘，同内容不重复排期", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createStoreRig();
    rig.setSessions(tab("a.md"), tab("b.md"));
    rig.setActivePath("a.md");
    await rig.store.onVaultLoaded("vault-a", []);

    rig.store.sessionChanged();
    assert.equal(rig.writes.length, 0, "防抖窗口内不写盘");
    rig.store.sessionChanged(); // 同内容再回调一次：不重置窗口、不重复排期
    mock.timers.tick(SESSION_WRITE_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.writes, [
      { vaultId: "vault-a", panes: [{ tabs: ["a.md", "b.md"], pinned: [], active: "a.md" }], ratio: 0.5 },
    ]);
  } finally {
    mock.timers.reset();
  }
});

test("会话存储：分隔条比例变化也触发写盘（比例是快照的一项，键仍是 per-vault）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createStoreRig();
    rig.setLayout([{ sessions: [tab("a.md")], activePath: "a.md" }], 0.5);
    await rig.store.onVaultLoaded("vault-a", []);
    // 标签完全没变，只有分隔条松手改了比例——这也要落盘（per-vault 布局即数据，tasks 5.4）。
    rig.setLayout([{ sessions: [tab("a.md")], activePath: "a.md" }], 0.75);
    rig.store.sessionChanged();
    assert.equal(rig.writes.length, 0, "防抖窗口内不写盘");
    mock.timers.tick(SESSION_WRITE_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.writes, [
      {
        vaultId: "vault-a",
        panes: [{ tabs: ["a.md"], pinned: [], active: "a.md" }],
        ratio: 0.75,
      },
    ]);
  } finally {
    mock.timers.reset();
  }
});

test("会话存储：双 pane 时逐 pane 入盘（含每个 pane 的前台与比例）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createStoreRig();
    rig.setLayout(
      [
        { sessions: [tab("a.md"), tab("b.md")], activePath: "b.md" },
        { sessions: [tab("c.md")], activePath: "c.md" },
      ],
      0.35,
    );
    await rig.store.onVaultLoaded("vault-a", []);
    rig.store.sessionChanged();
    mock.timers.tick(SESSION_WRITE_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.writes.at(-1), {
      vaultId: "vault-a",
      panes: [
        { tabs: ["a.md", "b.md"], pinned: [], active: "b.md" },
        { tabs: ["c.md"], pinned: [], active: "c.md" },
      ],
      ratio: 0.35,
    });
  } finally {
    mock.timers.reset();
  }
});

test("会话存储：flush 写最新快照并取消防抖（切换前 / 退出前 MUST NOT 只依赖定时器）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createStoreRig();
    rig.setSessions(tab("a.md"));
    rig.setActivePath("a.md");
    await rig.store.onVaultLoaded("vault-a", []);

    rig.store.sessionChanged();
    rig.setSessions(tab("a.md"), tab("c.md"));
    rig.setActivePath("c.md");
    rig.store.sessionChanged(); // 窗口内的第二次变化
    // 返回值是 document.save-all 屏障的判据：真写成功 = true（既有调用方仍 void 忽略）。
    assert.equal(await rig.store.flush(), true);
    assert.deepEqual(rig.writes.at(-1), {
      vaultId: "vault-a",
      panes: [{ tabs: ["a.md", "c.md"], pinned: [], active: "c.md" }],
      ratio: 0.5,
    });
    mock.timers.tick(SESSION_WRITE_DEBOUNCE_MS * 2);
    await flush();
    assert.equal(rig.writes.length, 1, "flush 已取消防抖定时器，不会再写第二次");
  } finally {
    mock.timers.reset();
  }
});

test("会话存储：写失败只降级（一条 warning，不抛出、不拦停）", async () => {
  const rig = createStoreRig();
  rig.setSessions(tab("a.md"));
  rig.setActivePath("a.md");
  await rig.store.onVaultLoaded("vault-a", []);
  rig.setWritesFail(true);
  // IPC reject：写失败只降级（warning 保留），但返回 false——保存全部的屏障据此判失败。
  assert.equal(await rig.store.flush(), false);
  assert.deepEqual(rig.warns, ["磁盘只读"]);
  assert.equal(rig.writes.length, 0);
});

test("会话存储：后端 resolved false（真实磁盘写失败）同样使 flush 为 false，且不重复 warning", async () => {
  // P1-1（K3 verdict）：真实后端在磁盘写失败时 resolve false（warning 已在 Rust 侧记），不会
  // reject。只判 reject 的实现会把这条写失败当成功——保存全部的屏障因此会在未落盘时发成功。
  const rig = createStoreRig();
  rig.setSessions(tab("a.md"));
  rig.setActivePath("a.md");
  await rig.store.onVaultLoaded("vault-a", []);
  rig.setWriteSucceeds(false);
  assert.equal(await rig.store.flush(), false);
  assert.deepEqual(rig.warns, [], "warning 由后端记，前端不得重复上屏");
  assert.equal(rig.writes.length, 0);
});

// ---------------------------------------------------------------------------
// 装载后恢复（M283 的新结构）：当帧建壳 → 只装载激活项 → 其余按需
// ---------------------------------------------------------------------------

test("装载后恢复：当帧按存储顺序建壳，内容只装载存储的激活项，跳过计数只报一次", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () =>
    sessionOf(["a.md", "/etc/passwd", "docs/c.md"], "docs/c.md"),
  );
  await rig.store.onVaultLoaded("vault-a", [
    fileEntry("a.md"),
    fileEntry("docs/c.md"),
    { path: "docs", kind: "dir", size: 0, mtime_ms: null, lazy: false },
  ]);
  // 壳：按存储顺序、越界条目（/etc/passwd）与不在 vault 的条目都不在其中，落进 root pane
  assert.deepEqual(
    rig.shells,
    [
      { path: "a.md", pane: 0 },
      { path: "docs/c.md", pane: 0 },
    ],
    "壳按存储顺序建齐（标签的存在与顺序在此刻就位）",
  );
  // 单 pane 存储恢复不出第二 pane：布局只施加一次、count 为 1
  assert.deepEqual(rig.paneCounts, [{ count: 1, ratio: 0.5 }]);
  // 内容：只装激活项，其余的文档内容留到它们首次成为前台
  assert.deepEqual(rig.opened, ["docs/c.md"], "非激活标签在装载期 MUST NOT 装载内容");
  assert.deepEqual(rig.activated, ["docs/c.md"], "单 pane 下不再补一次激活（无第二个 pane 可回）");
  assert.deepEqual(rig.toasts, [skippedText(1)]);
  assert.equal(rig.emptyVaults, 0);
  // 时序：布局先就位 → 两个壳都先于任何内容装载（「等待与标签数脱钩」这条契约的机械形态）
  assert.deepEqual(rig.calls, [
    "panes:1",
    "shell:a.md@0",
    "shell:docs/c.md@0",
    "shellsBuilt",
    "open:docs/c.md",
  ]);
});

test("装载后恢复：存储的激活项不在 vault 里 → 装载落点是恢复计划给出的第一个条目", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => sessionOf(["a.md", "gone.md", "c.md"], "gone.md"));
  await rig.store.onVaultLoaded("vault-a", [
    fileEntry("a.md"),
    fileEntry("c.md"),
  ]);
  assert.deepEqual(
    rig.shells,
    [
      { path: "a.md", pane: 0 },
      { path: "c.md", pane: 0 },
    ],
    "不在 vault 的条目不成壳",
  );
  assert.deepEqual(rig.opened, ["a.md"], "退化到第一个条目：只有它的内容在装载期装载");
  assert.deepEqual(rig.activated, ["a.md"]);
  assert.deepEqual(rig.toasts, [skippedText(1)]); // 缺失 1（不逐个报错）
});

test("装载后恢复：激活项的内容读失败 → 退化为下一个能读的标签，跳过计数含失败的尝试", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => sessionOf(["a.md", "c.md"], "c.md"));
  rig.failOpen.add("c.md"); // 在 vault 里但读失败
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md"), fileEntry("c.md")]);
  assert.deepEqual(rig.opened, ["a.md"], "读失败的激活项没有把内容装进来");
  assert.deepEqual(rig.activated, ["a.md"], "退化到下一个能读的标签（两个标签都建了壳）");
  assert.deepEqual(rig.calls, [
    "panes:1",
    "shell:a.md@0",
    "shell:c.md@0",
    "shellsBuilt",
    "open:c.md",
    "open:a.md",
  ]);
  assert.deepEqual(rig.toasts, [skippedText(1)], "一次计数：读失败的那个");
});

// ---------------------------------------------------------------------------
// 按 pane 恢复（M318 tasks 5.3）：双 pane / 单 pane / 全部不可用三分支
// ---------------------------------------------------------------------------

test("装载后恢复：双 pane 存储按 pane 建壳与装载，活跃 pane 定格 root", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => ({
    version: 2,
    panes: [paneOf(["a.md"], "a.md"), paneOf(["b.md"], "b.md")],
    harness_pane: false,
    pane_split_ratio: 0.7,
    updated_at: 0,
  }));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md"), fileEntry("b.md")]);
  assert.deepEqual(rig.paneCounts, [{ count: 2, ratio: 0.7 }], "布局摆成两 pane，比例带过去");
  assert.deepEqual(
    rig.shells,
    [
      { path: "a.md", pane: 0 },
      { path: "b.md", pane: 1 },
    ],
    "壳落进各自所属的 pane",
  );
  assert.deepEqual(rig.opened, ["a.md", "b.md"], "逐 pane 装载激活项的内容");
  // 逐 pane 装载会把活跃指针留到最后装载的那个 pane；schema 无「哪个 pane 活跃」位，
  // 收口时把 root 加载成功的那条激活一次（见 store 的 restore 注释）。
  assert.deepEqual(rig.activated, ["a.md"]);
  assert.deepEqual(rig.calls, [
    "panes:2",
    "shell:a.md@0",
    "shell:b.md@1",
    "shellsBuilt",
    "open:a.md",
    "open:b.md",
  ]);
  assert.deepEqual(rig.toasts, []);
});

test("装载后恢复：双 pane 各一标签恢复后两标签归位原 pane（M321 回归）", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => ({
    version: 2,
    panes: [paneOf(["alpha.md"], "alpha.md"), paneOf(["beta.md"], "beta.md")],
    harness_pane: false,
    pane_split_ratio: 0.5,
    updated_at: 0,
  }));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("alpha.md"), fileEntry("beta.md")]);
  assert.deepEqual(
    rig.shells,
    [
      { path: "alpha.md", pane: 0 },
      { path: "beta.md", pane: 1 },
    ],
    "壳先按存储落进各自 pane",
  );
  // 缺陷现场（M320 finding）：恢复期活跃 pane 是后建的右 pane（pane1），装载若仍按活跃 pane
  // 判定「打开即移动」（M317 4.2），pane0 的激活项 alpha 会被抢到 pane1——真机会话回写因此
  // 变成 panes:[[],[beta.md,alpha.md]]。恢复装载必须用条目**自己所属的 pane** 当落点。
  assert.equal(rig.placed.get("alpha.md"), 0, "pane0 的激活项装回 pane0（不被活跃 pane 抢走）");
  assert.equal(rig.placed.get("beta.md"), 1, "pane1 的激活项装回 pane1");
  assert.deepEqual(rig.opened, ["alpha.md", "beta.md"]);
  assert.deepEqual(rig.activated, ["alpha.md"], "收口把活跃 pane 带回 root");
});

test("装载后恢复：双 pane 存储、第二个 pane 的条目全没了 → 仍按存储建 2 pane（design §7）", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => ({
    version: 2,
    panes: [paneOf(["a.md"], "a.md"), paneOf(["gone.md"], "gone.md")],
    harness_pane: false,
    pane_split_ratio: 0.5,
    updated_at: 0,
  }));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.deepEqual(
    rig.paneCounts,
    [{ count: 2, ratio: 0.5 }],
    "「先建全部 pane 与其标签条」按 tasks/design 原文执行",
  );
  assert.deepEqual(
    rig.shells,
    [{ path: "a.md", pane: 0 }],
    "pane 2 无可用条目不建壳（空 pane 是合法在场状态）",
  );
  // 只有 pane 0 有内容可装：活跃 pane 落在 pane 0，收口不再补激活（rootLoaded 命中 i===0）
  assert.deepEqual(rig.activated, ["a.md"]);
  assert.deepEqual(rig.toasts, [skippedText(1)], "pane 2 缺失的那 1 条计入跳过");
});

test("装载后恢复：双 pane 存储但全部条目都不可用 → 回落单 pane 空态", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => ({
    version: 2,
    panes: [paneOf(["x.md"], "x.md"), paneOf(["y.md"], "y.md")],
    harness_pane: false,
    pane_split_ratio: 0.5,
    updated_at: 0,
  }));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.equal(rig.emptyVaults, 1);
  assert.deepEqual(rig.paneCounts, [{ count: 1, ratio: 0.5 }], "一个条目都恢复不出来时不 split");
  assert.deepEqual(rig.shells, []);
  assert.deepEqual(rig.toasts, [skippedText(2)]);
});

test("装载后恢复：条目都在 vault 里但一个壳都建不成 → 回落单 pane 空态（不可打开的文件类）", async () => {
  const rig = createStoreRig();
  rig.failShell.add("bin.pdf");
  rig.failShell.add("a.md");
  rig.setGetSession(async () => ({
    version: 2,
    panes: [paneOf(["bin.pdf"], "bin.pdf"), paneOf(["a.md"], "a.md")],
    harness_pane: false,
    pane_split_ratio: 0.5,
    updated_at: 0,
  }));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("bin.pdf"), fileEntry("a.md")]);
  // 布局先按存储摆成两 pane，壳全建不成后再收拢回单 pane
  assert.deepEqual(
    rig.paneCounts,
    [
      { count: 2, ratio: 0.5 },
      { count: 1, ratio: 0.5 },
    ],
    "先按存储建 pane，全部建不成壳时回落单 pane",
  );
  assert.equal(rig.emptyVaults, 1);
  assert.deepEqual(rig.opened, []);
  assert.deepEqual(rig.toasts, [skippedText(2)], "两条都建不成壳，计入跳过");
});

test("装载后恢复：不在枚举集里但探测存在的条目照常恢复（惰性文件不被判成已删除）", async () => {
  const rig = createStoreRig();
  // 探测的假后端：`.local/tutorial.md` 在磁盘上（被 vault 自己的 .gitignore 挡住、未进枚举），
  // `gone.md` 确实不在了。
  rig.pathsExistImpl = async (paths) => paths.filter((path) => path === ".local/tutorial.md");
  rig.setGetSession(async () => sessionOf([".local/tutorial.md", "gone.md"], ".local/tutorial.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);

  assert.deepEqual(
    rig.probes,
    [[".local/tutorial.md", "gone.md"]],
    "一次批量探测：入参是那批「不在枚举条目集里」的路径，MUST NOT 逐条发起",
  );
  assert.deepEqual(
    rig.shells,
    [{ path: ".local/tutorial.md", pane: 0 }],
    "探测存在的条目照常建壳（标签回来）",
  );
  assert.deepEqual(rig.opened, [".local/tutorial.md"], "存储的激活项就是它：内容照常装载");
  assert.deepEqual(rig.toasts, [skippedText(1)], "只有探测失败的条目计入跳过");
});

test("装载后恢复：条目全在枚举集里时一次探测都不发（零新增 IPC）", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async () => sessionOf(["a.md"], "a.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.deepEqual(rig.probes, []);
  assert.deepEqual(rig.shells, [{ path: "a.md", pane: 0 }]);
});

test("装载后恢复：探测失败等价于「不在 vault 内」（与只看枚举集合的旧行为一致）", async () => {
  const rig = createStoreRig();
  rig.pathsExistImpl = async () => {
    throw { code: "io", message: "后端不可用" };
  };
  rig.setGetSession(async () => sessionOf(["a.md", "gone.md"], "a.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.deepEqual(rig.shells, [{ path: "a.md", pane: 0 }]);
  assert.deepEqual(rig.toasts, [skippedText(1)]);
});

// ---------------------------------------------------------------------------
// M515：探测失败的加固面——失败重试一次、降级留痕、恢复对账读数
// ---------------------------------------------------------------------------

/** 假后端记下的诊断读数：`slow_callback` 且读数名以 `prefix `（带空格）开头的那些，返回
 *  name 原文供逐字断言。本模块的读数一律带负载（`<读数名> <key=value>…`），带空格的精确前缀
 *  才不会被相邻读数名互吞（`vault_restore_probe` 与 `vault_restore_probe_retry`）。 */
function readings(backend: FakeBackend, prefix: string): string[] {
  return backend.logEvents
    .filter(
      (record) => record.event === "slow_callback" && record.fields.name.startsWith(`${prefix} `),
    )
    .map((record) => record.fields.name);
}

test("装载后恢复：探测首次失败重试一次，重试成功则条目照常恢复（M515）", async () => {
  const backend = installBackend();
  const rig = createStoreRig();
  let attempts = 0;
  rig.pathsExistImpl = async (paths) => {
    attempts += 1;
    if (attempts === 1) throw commandError("ipc_io", "后端不可用");
    return paths.filter((path) => path === "x.jsonc");
  };
  rig.setGetSession(async () => sessionOf(["a.md", "x.jsonc"], "a.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);

  assert.deepEqual(rig.probes, [["x.jsonc"], ["x.jsonc"]], "同批同参重试一次（仍是一次批量 IPC）");
  assert.deepEqual(
    rig.shells,
    [
      { path: "a.md", pane: 0 },
      { path: "x.jsonc", pane: 0 },
    ],
    "探测回来的条目照常建壳——不丢条目",
  );
  assert.deepEqual(rig.toasts, [], "没有条目被丢，跳过提示不出现");
  assert.deepEqual(
    readings(backend, "vault_restore_probe_retry"),
    ["vault_restore_probe_retry count=1 err=ipc_io"],
    "首次失败留痕：重试成功时，它是「这个窗口里探测会抖」的唯一现场证据",
  );
  assert.deepEqual(readings(backend, "vault_restore_probe_failed"), [], "重试成功即不记降级");
  assert.deepEqual(readings(backend, "vault_restore_reconcile"), [
    "vault_restore_reconcile stored=2 shells=2 skipped=0",
  ]);
});

test("装载后恢复：两次探测都失败 → 按旧口径降级（跳过计数与 toast 不变）并留痕（M515）", async () => {
  const backend = installBackend();
  const rig = createStoreRig();
  rig.pathsExistImpl = async () => {
    throw commandError("ipc_io", "后端不可用");
  };
  rig.setGetSession(async () => sessionOf(["a.md", "gone.md"], "a.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);

  assert.equal(rig.probes.length, 2, "失败只重试一次，不无限重试");
  assert.deepEqual(rig.shells, [{ path: "a.md", pane: 0 }]);
  assert.deepEqual(rig.toasts, [skippedText(1)], "降级口径与旧行为逐字一致：跳过计数照旧");
  assert.deepEqual(readings(backend, "vault_restore_probe_retry"), [
    "vault_restore_probe_retry count=1 err=ipc_io",
  ]);
  assert.deepEqual(readings(backend, "vault_restore_probe_failed"), [
    "vault_restore_probe_failed dropped=1 err=ipc_io",
  ]);
  assert.deepEqual(readings(backend, "vault_restore_reconcile"), [
    "vault_restore_reconcile stored=2 shells=1 skipped=1",
  ]);
});

test("装载后恢复：探测一次就成功时不留任何探测读数（读数只在失败路径上开口）", async () => {
  const backend = installBackend();
  const rig = createStoreRig();
  rig.pathsExistImpl = async (paths) => paths;
  rig.setGetSession(async () => sessionOf(["x.jsonc"], "x.jsonc"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);

  assert.deepEqual(rig.probes, [["x.jsonc"]], "零失败即零重试");
  assert.deepEqual(readings(backend, "vault_restore_probe_retry"), []);
  assert.deepEqual(readings(backend, "vault_restore_probe_failed"), []);
  assert.deepEqual(
    readings(backend, "vault_restore_reconcile"),
    ["vault_restore_reconcile stored=1 shells=1 skipped=0"],
    "对账读数是每次恢复一条（稳态也留）",
  );
});

test("装载后恢复：探测首次失败且世代已翻 → 不再发第二次探测（让位优先，M515）", async () => {
  const backend = installBackend();
  const rig = createStoreRig();
  // 闸门：**只**把第一次探测挂在在途态（好让测试在它返回之前切走 vault）。第二次探测立刻
  // 失败——让位守卫若被删掉，本例是干净地断言失败（attempts=2），不是挂死在这里。
  const gate: { open: () => void } = { open: () => {} };
  let attempts = 0;
  rig.pathsExistImpl = async () => {
    attempts += 1;
    if (attempts === 1) {
      await new Promise<void>((resolve) => {
        gate.open = () => resolve();
      });
    }
    throw commandError("ipc_io");
  };
  rig.setGetSession(async (vaultId) =>
    vaultId === "vault-a" ? sessionOf(["a.md", "gone.md"], "a.md") : null,
  );
  const first = rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  await flush(); // 第一次探测在途
  await rig.store.onVaultLoaded("vault-b", [fileEntry("b.md")]); // 用户已抢到别的 vault
  gate.open();
  await first;

  assert.equal(attempts, 1, "让位的那次不再发第二次探测");
  assert.deepEqual(rig.shells, [], "被让位的那次连壳都不许建");
  assert.deepEqual(readings(backend, "vault_restore_probe_retry"), []);
});

test("装载后恢复：对账读数在正常收口与空态回落两条路径上各一条（M515）", async () => {
  const backend = installBackend();
  const rig = createStoreRig();

  rig.setGetSession(async () => sessionOf(["a.md", "b.md"], "a.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md"), fileEntry("b.md")]);

  rig.setGetSession(async () => sessionOf(["gone.md"], "gone.md"));
  await rig.store.onVaultLoaded("vault-b", [fileEntry("c.md")]);

  assert.deepEqual(readings(backend, "vault_restore_reconcile"), [
    "vault_restore_reconcile stored=2 shells=2 skipped=0",
    "vault_restore_reconcile stored=1 shells=0 skipped=1",
  ]);
  assert.deepEqual(rig.toasts, [skippedText(1)], "空态回落那条的跳过计数不变");
});

test("装载后恢复：没有历史或全部不可用 → 空 vault 首入态（不建任何壳）", async () => {
  const rig = createStoreRig();
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.equal(rig.emptyVaults, 1, "没有历史（会话缺失）也要给空态引导");
  assert.deepEqual(rig.opened, []);
  assert.deepEqual(rig.shells, []);
  assert.deepEqual(rig.toasts, [], "本来就没有历史，不报「跳过 N 个」");

  rig.setGetSession(async () => sessionOf(["x.md"], "x.md"));
  await rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  assert.equal(rig.emptyVaults, 2);
  assert.deepEqual(rig.shells, [], "全部条目都不在 vault 里 ⇒ 一个壳都不建（标签栏隐藏）");
  assert.deepEqual(rig.toasts, [skippedText(1)]);
});

test("装载后恢复：装载期间又装载一次 vault，前一次的恢复整体作废", async () => {
  const rig = createStoreRig();
  // vault-a 的会话读取慢一拍（模拟用户在第一份恢复途中就切走了）
  rig.setGetSession(async (vaultId) => {
    if (vaultId !== "vault-a") return null;
    await new Promise((resolve) => setImmediate(resolve));
    return sessionOf(["a.md"], "a.md");
  });

  const first = rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  await rig.store.onVaultLoaded("vault-b", [fileEntry("b.md")]); // 用户已抢到别的 vault
  await first;
  assert.deepEqual(rig.opened, [], "被让位的那次恢复不许往新 vault 里放旧标签");
  assert.deepEqual(rig.shells, [], "被让位的那次连壳都不许建（壳在装载后的同一拍里，没有可交错的 await）");
  assert.equal(rig.emptyVaults, 1, "让位后按 vault-b 的会话走：没有历史 → 空态");
});

test("装载后恢复：内容装载途中又装载一次 vault，前一批不许激活（世代在收口处比对）", async () => {
  const rig = createStoreRig();
  rig.setGetSession(async (vaultId) => (vaultId === "vault-a" ? sessionOf(["a.md"], "a.md") : null));
  rig.setOpenSlow(true); // 内容装载慢一拍：壳已经建好、装载还在途
  const first = rig.store.onVaultLoaded("vault-a", [fileEntry("a.md")]);
  // 让第一次走到内容装载（壳已经建好、`openPinned` 在途），此时用户又切了一次
  await new Promise((resolve) => setImmediate(resolve));
  rig.setOpenSlow(false);
  const second = rig.store.onVaultLoaded("vault-b", [fileEntry("b.md")]);
  await Promise.all([first, second]);
  assert.deepEqual(
    rig.shells,
    [{ path: "a.md", pane: 0 }],
    "壳只在第一次装载的当帧建过一次（第二次没有会话历史）",
  );
  assert.deepEqual(rig.activated, [], "被让位的那一批不许激活任何标签");
  assert.equal(rig.emptyVaults, 1, "最后落的是 vault-b 的空态");
});

// ---------------------------------------------------------------------------
// 切换门与闸：三动作状态机 + 一次只处理一个切换
// ---------------------------------------------------------------------------

interface GateRig {
  gate: ReturnType<typeof createVaultSwitchGate>;
  notices: Array<{ text: string; actions: ToastAction[] }>;
  failures: string[];
  proceeded: number;
  saveAllCalls: number;
  /** 门内动作的调用次序（`begin` / `saveAll` / `end` / `proceed`）——指示窗口的时序断言
   *  用它与写盘、继续这两步排在**同一条时间线**上（M283 的 2.2）。 */
  calls: string[];
  setBlock(block: VaultSwitchBlock | null): void;
  setSaveAll(result: boolean): void;
  setSaveAllThrow(next: boolean): void;
}

function createGateRig(): GateRig {
  let block: VaultSwitchBlock | null = null;
  let saveAllResult = true;
  let saveAllThrows = false;
  const rig: GateRig = {
    gate: undefined as unknown as ReturnType<typeof createVaultSwitchGate>,
    notices: [],
    failures: [],
    proceeded: 0,
    saveAllCalls: 0,
    calls: [],
    setBlock: (next) => void (block = next),
    setSaveAll: (result) => void (saveAllResult = result),
    setSaveAllThrow: (next) => void (saveAllThrows = next),
  };
  rig.gate = createVaultSwitchGate({
    block: () => block,
    saveAll: async () => {
      rig.saveAllCalls += 1;
      rig.calls.push("saveAll");
      if (saveAllThrows) throw new Error("写盘失败");
      return saveAllResult;
    },
    // 指示的假句柄：只记开合（真句柄是装配层的引用计数转圈，见 vault-switcher 的工厂）。
    saveAllWindow: {
      begin: () => void rig.calls.push("begin"),
      end: () => void rig.calls.push("end"),
    },
    currentName: () => "vault-a",
    notify: (text, actions) => void rig.notices.push({ text, actions }),
    fail: (message) => void rig.failures.push(message),
  });
  return rig;
}

const proceed = (rig: GateRig) => () => {
  rig.calls.push("proceed");
  rig.proceeded += 1;
};

test("切换门：干净放行；dirty 拦下给三动作，保存未闭环不继续，保存闭环才继续", async () => {
  const rig = createGateRig();
  assert.equal(rig.gate.request(proceed(rig)), true);
  await flush();
  assert.equal(rig.proceeded, 1);

  rig.setBlock({ dirtyCount: 2, hasUnsaveable: false });
  assert.equal(rig.gate.request(proceed(rig)), false);
  assert.equal(rig.proceeded, 1, "拦下时必须不发起切换");
  assert.equal(rig.notices.length, 1);
  assert.equal(rig.notices[0].text, vaultGuardText("vault-a", 2));
  assert.deepEqual(
    rig.notices[0].actions.map((action) => action.label),
    ["保存并切换", "放弃修改并切换", "取消"],
  );

  // 保存未闭环（冲突 / 写失败 / 无基准）：MUST NOT 继续切换
  rig.setSaveAll(false);
  rig.notices[0].actions[0].run();
  await flush();
  assert.equal(rig.proceeded, 1);
  assert.equal(rig.saveAllCalls, 1);

  rig.setSaveAll(true);
  rig.notices[0].actions[0].run();
  await flush();
  assert.equal(rig.proceeded, 2);
  assert.equal(rig.saveAllCalls, 2);

  // 取消：什么都不做（不保存、不切换）
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.gate.request(proceed(rig));
  rig.notices.at(-1)!.actions[2].run();
  await flush();
  assert.equal(rig.proceeded, 2);
  assert.equal(rig.saveAllCalls, 2);
});

test("切换门：放弃修改并切换直接继续，不走保存", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.gate.request(proceed(rig));
  rig.notices[0].actions[1].run();
  await flush();
  assert.equal(rig.proceeded, 1);
  assert.equal(rig.saveAllCalls, 0);
});

// ---------------------------------------------------------------------------
// 「保存并切换」的写盘段指示窗口（M283 的 2.1 / 2.2）：三种出口的开关时序逐条断言
//
// 判据是**次序**：写盘段的 begin 必须早于 saveAll、end 必须紧随其后，且中间没有别的动作
// ——「指示在写盘开始前就出现」这条 spec 文本因此落在断言上，而不是靠实现自觉。
// 反向验证（M283 的 2.4）：把 begin/end 挪回 proceed 内的装载壳（即删掉这里的成对收口），
// 第一条用例会当场红（calls 变成 ["saveAll","proceed"]）。
// ---------------------------------------------------------------------------

test("指示窗口：保存并切换的写盘段包住 saveAll，紧接装载（指示不在装载完才起）", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 2, hasUnsaveable: false });
  rig.gate.request(proceed(rig));
  rig.notices[0].actions[0].run();
  await flush();
  assert.deepEqual(rig.calls, ["begin", "saveAll", "end", "proceed"]);
});

test("指示窗口：干净路径不经过写盘段（指示由装载壳自己起）", async () => {
  const rig = createGateRig();
  assert.equal(rig.gate.request(proceed(rig)), true);
  await flush();
  assert.deepEqual(rig.calls, ["proceed"]);
});

test("指示窗口：写盘未闭环 ⇒ 指示撤下且不切换", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.setSaveAll(false);
  rig.gate.request(proceed(rig));
  rig.notices[0].actions[0].run();
  await flush();
  assert.deepEqual(rig.calls, ["begin", "saveAll", "end"]);
  assert.equal(rig.proceeded, 0);
});

test("指示窗口：写盘抛错 ⇒ 指示仍撤下，只留一条失败提示", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.setSaveAllThrow(true);
  rig.gate.request(proceed(rig));
  rig.notices[0].actions[0].run();
  await flush();
  assert.deepEqual(rig.calls, ["begin", "saveAll", "end"]);
  assert.deepEqual(rig.failures, ["写盘失败"]);
});

test("指示窗口：取消不开指示；放弃修改并切换也不开（它不写盘）", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.gate.request(proceed(rig));
  rig.notices[0].actions[2].run(); // 取消
  await flush();
  assert.deepEqual(rig.calls, [], "取消 ⇒ 没有任何工作在进行，MUST NOT 出现指示");

  rig.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  rig.gate.request(proceed(rig));
  rig.notices.at(-1)!.actions[1].run(); // 放弃修改并切换
  await flush();
  assert.deepEqual(rig.calls, ["proceed"], "不写盘 ⇒ 门不开指示（由装载壳起）");
});

test("切换门：不可保存的脏标签不给「保存并切换」（那是一条走不通的建议）", async () => {
  const rig = createGateRig();
  rig.setBlock({ dirtyCount: 1, hasUnsaveable: true });
  rig.gate.request(proceed(rig));
  assert.deepEqual(
    rig.notices[0].actions.map((action) => action.label),
    ["放弃修改并切换", "取消"],
  );
});

test("切换门：切换进行中忽略新的请求；继续一步抛错时只给一条失败提示", async () => {
  const rig = createGateRig();
  const slow = () => new Promise<void>((resolve) => void setImmediate(() => resolve()));
  assert.equal(rig.gate.request(slow), true);
  assert.equal(rig.gate.request(proceed(rig)), false, "在途期间第二次请求被忽略");
  await flush();
  assert.equal(rig.proceeded, 0, "被忽略的请求从未执行");
  assert.equal(rig.failures.length, 0);

  // 打开失败：保留当前上下文，只给一条提示
  assert.equal(rig.gate.request(() => Promise.reject(new Error("目录不可读"))), true);
  await flush();
  assert.deepEqual(rig.failures, ["目录不可读"]);
});

// ---------------------------------------------------------------------------
// remap 浮条的两个出口（M163 r1 P1-1）：动作时点的 dirty 门
// ---------------------------------------------------------------------------

interface RemapRig {
  prompt: ReturnType<typeof createVaultRemapPrompt>;
  calls: string[];
  notices: Array<{ text: string; actions: ToastAction[] }>;
  openPaths: string[];
  remapped: Array<{ id: string; path: string }>;
  failures: string[];
  setBlock(block: VaultSwitchBlock | null): void;
  setSaveAll(result: boolean): void;
}

function createRemapRig(): RemapRig {
  let block: VaultSwitchBlock | null = null;
  let saveAllResult = true;
  const rig: RemapRig = {
    prompt: undefined as unknown as ReturnType<typeof createVaultRemapPrompt>,
    calls: [],
    notices: [],
    openPaths: [],
    remapped: [],
    failures: [],
    setBlock: (next) => void (block = next),
    setSaveAll: (result) => void (saveAllResult = result),
  };
  // 门用真品（createVaultSwitchGate），这样「拦下 → 三条出口 → 继续」整条链都被测到。
  const gate = createVaultSwitchGate({
    block: () => block,
    saveAll: async () => saveAllResult,
    // 指示的假句柄（本组用例不验指示时序，只要求门拿得到那个口子）。
    saveAllWindow: { begin: () => {}, end: () => {} },
    currentName: () => "vault-a",
    notify: (text, actions) => {
      rig.calls.push("guard-notify");
      rig.notices.push({ text, actions });
    },
    fail: (message) => void rig.failures.push(message),
  });
  rig.prompt = createVaultRemapPrompt({
    guard: (proceed) => {
      rig.calls.push("guard");
      return gate.request(() => proceed(() => []));
    },
    notify: (text, actions) => void rig.notices.push({ text, actions }),
    displayName: (path) => path.slice(path.lastIndexOf("/") + 1),
    openPath: async (path) => {
      rig.calls.push("openPath");
      rig.openPaths.push(path);
    },
    remap: async (id, path) => {
      rig.calls.push("remap");
      rig.remapped.push({ id, path });
    },
    fail: (message) => void rig.failures.push(message),
  });
  return rig;
}

const REMAP_INFO = {
  root: "/Users/alex/notes-moved",
  remap_candidates: [{ id: "notes", path: "/Users/alex/notes" }],
};

test("remap 浮条：干净时两个出口都摆出来，动作直接打开（门在打开之前）", async () => {
  const rig = createRemapRig();
  rig.prompt.present(REMAP_INFO);
  assert.equal(rig.notices.length, 1);
  assert.equal(
    rig.notices[0].text,
    "「notes-moved」尚未注册为 vault；发现可能已移动的 vault：/Users/alex/notes",
  );
  assert.deepEqual(
    rig.notices[0].actions.map((action) => action.label),
    ["作为新 vault 打开", "确认映射到此路径"],
  );

  rig.notices[0].actions[0].run();
  await flush();
  assert.deepEqual(rig.openPaths, ["/Users/alex/notes-moved"]);
  assert.deepEqual(rig.calls, ["guard", "openPath"], "门必须在打开之前（判据顺序）");

  // 注册表和最近打开记录也要在用户确认之后才允许改变。
  const mapped = createRemapRig();
  mapped.prompt.present(REMAP_INFO);
  mapped.notices[0].actions[1].run();
  await flush();
  assert.deepEqual(mapped.remapped, [{ id: "notes", path: "/Users/alex/notes-moved" }]);
  assert.deepEqual(mapped.openPaths, ["/Users/alex/notes-moved"]);
  assert.deepEqual(mapped.calls, ["guard", "remap", "openPath"]);
});

test("remap 浮条：dirty 时按出口处置才继续（保存并切换 / 放弃修改并切换）", async () => {
  // 先在干净时摆浮条，拿到两个出口（这是用户手上那份浮条）
  const rig = createRemapRig();
  rig.prompt.present(REMAP_INFO);
  const exits = rig.notices[0].actions;

  // 浮条存活期间产生 dirty
  rig.setBlock({ dirtyCount: 2, hasUnsaveable: false });
  rig.calls.length = 0;
  exits[0].run(); // 「作为新 vault 打开」
  await flush();
  assert.deepEqual(rig.openPaths, [], "被拦下时 MUST NOT 打开（否则 editor.reset 静默丢弃修改）");
  assert.deepEqual(rig.calls, ["guard", "guard-notify"], "门先跑，拦下即给三出口");

  // 「保存并切换」：保存未闭环就不继续
  const guardNotice = rig.notices.at(-1)!;
  assert.deepEqual(
    guardNotice.actions.map((action) => action.label),
    ["保存并切换", "放弃修改并切换", "取消"],
  );
  rig.setSaveAll(false);
  guardNotice.actions[0].run();
  await flush();
  assert.deepEqual(rig.openPaths, [], "保存未闭环不继续切换");

  rig.setSaveAll(true);
  guardNotice.actions[0].run();
  await flush();
  assert.deepEqual(rig.openPaths, ["/Users/alex/notes-moved"]);

  // 「放弃修改并切换」：不经保存直接继续
  const second = createRemapRig();
  second.prompt.present(REMAP_INFO);
  second.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  second.notices[0].actions[0].run();
  await flush();
  assert.deepEqual(second.openPaths, []);
  second.notices.at(-1)!.actions[1].run();
  await flush();
  assert.deepEqual(second.openPaths, ["/Users/alex/notes-moved"]);

  // 确认映射后若仍有修改，先获得最终决定。取消不改变注册表或最近打开记录。
  const mapped = createRemapRig();
  mapped.prompt.present(REMAP_INFO);
  mapped.setBlock({ dirtyCount: 1, hasUnsaveable: false });
  mapped.notices[0].actions[1].run();
  await flush();
  mapped.notices.at(-1)!.actions[2].run();
  await flush();
  assert.deepEqual(mapped.remapped, []);
  assert.deepEqual(mapped.openPaths, []);
  assert.deepEqual(mapped.calls, ["guard", "guard-notify"]);
});

// ---------------------------------------------------------------------------
// 守卫提示的呈现（M163 r1 P2-1）：同文案的第二次请求必须换新浮条
// ---------------------------------------------------------------------------

test("守卫提示呈现：先撤下既有浮条，同文案的第二次请求不会复用旧动作（P2-1）", () => {
  const live = new Map<string, { text: string; actions: ToastAction[] }>();
  /** 复刻装配层 toast 的 sticky 去重：按文案命中即复用旧元素（新 actions 被丢弃）。 */
  const toast = (text: string, actions: ToastAction[], sticky: boolean) => {
    const existing = sticky ? live.get(text) : undefined;
    if (existing !== undefined) return existing;
    const el = { text, actions };
    if (sticky) live.set(text, el);
    return el;
  };
  const present = createGuardPromptPresenter({
    clearPrevious: () => live.clear(),
    toast: (text, actions, sticky) => void toast(text, actions, sticky),
  });
  const toB: ToastAction = { label: "放弃修改并切换", run: () => {} };
  const toC: ToastAction = { label: "放弃修改并切换", run: () => {} };

  present("同一句提示", [toB]);
  assert.equal(live.get("同一句提示")?.actions[0], toB);
  // 不处置就再点另一个 vault：文案逐字相同（只点名当前 vault + 计数），去重会命中
  present("同一句提示", [toC]);
  assert.equal(
    live.get("同一句提示")?.actions[0],
    toC,
    "第二次请求的动作必须换新——否则用户点「放弃修改并切换」会切到上一个目标",
  );
});

// ---------------------------------------------------------------------------
// 会话存储补充（M163 r1 P2-2）：「集合变化必须沿同一条防抖写盘」这一条覆盖在下面
// 「变化后防抖写盘」两个用例里。M254 之前这里还有一个专门的用例讲「预览标签被提升为
// 固定后要再报一次集合变化」——预览机制退场后没有「提升」这个动作，用例随之删除
//（那条链路的回归防线由上面两个用例承担：写盘集合就是全部有路径的标签）。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 浮层：渲染与交互（最小假 DOM——浮层那一层是唯一有 DOM 的代码，这里用替身把它的行为
// 拉进可复现的断言：渲染哪些行、点击落到哪个请求、键盘游标怎么走、关闭后状态怎么回。
// 真实渲染的观感仍归视觉门禁与真机手感，不在这一层。）
// ---------------------------------------------------------------------------

interface FakeEvent {
  key?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  code?: string;
  target?: unknown;
  /** focusout 的落点（浮层的「焦点离开浮层才收起」判据读它）。 */
  relatedTarget?: unknown;
  /** input 事件的组合期标记（筛选的组合期不刷新判据读它）。 */
  isComposing?: boolean;
  /** 旧 WebKit 的组合期信号（`keyCode === 229`）：IME 守卫的第二条判据。 */
  keyCode?: number;
  defaultPrevented?: boolean;
  preventDefault?(): void;
  /** 行内确认 / 删除钮的点击处理会挡住冒泡（与 M406 会话删除同款），替身给个空实现。 */
  stopPropagation?(): void;
}

/** 元素替身：只实现被浮层代码碰到的那一小撮 DOM 面。 */
class FakeEl {
  readonly tagName: string;
  children: FakeEl[] = [];
  readonly attrs = new Map<string, string>();
  readonly classes = new Set<string>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  readonly classList = {
    add: (name: string) => void this.classes.add(name),
    remove: (name: string) => void this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
  };
  /** 浮层代码两种写法都用（`className = "x"` 与 `classList.add("x")`），替身两种都认。 */
  get className(): string {
    return [...this.classes].join(" ");
  }

  set className(value: string) {
    this.classes.clear();
    for (const name of value.split(/\s+/).filter(Boolean)) this.classes.add(name);
  }
  /** 父链（焦点修复要沿它派发 focusout；`append` / `replaceChildren` 维护）。 */
  parent: FakeEl | null = null;
  textContent = "";
  /** `title` IDL 反射 content attribute（与浏览器同口径）：`removeAttribute("title")` 之后读回
   *  空串。行标记的「空闲不设 title」判据同时看 `.title` 与 attribute，替身必须两边一致。 */
  get title(): string {
    return this.attrs.get("title") ?? "";
  }

  set title(value: string) {
    if (value === "") this.attrs.delete("title");
    else this.attrs.set("title", value);
  }
  type = "";
  id = "";
  hidden = false;
  tabIndex = 0;
  offsetWidth = 0;
  focused = false;
  /** 输入框面（筛选行是 change list-filter 起的第一个可编辑宿主，代码读 value、写 placeholder）。 */
  value = "";
  placeholder = "";
  autocomplete = "";
  spellcheck = false;
  private disabledFlag = false;

  /**
   * `disabled` 的**焦点副作用**按 chromium 实测建模（M668 探针
   * `.local/probes/m668/focus-semantics.mjs`）：持焦控件被禁用时，浏览器把焦点送回 body
   * 并在它（仍在文档里）的祖先链上派发 `focusout`（relatedTarget 为 null）。
   * 浮层的「焦点离开即收起」正是被这条派发误判的——`yes.disabled = true` 因此必须走
   * `rebuild()`（先收焦点再禁用）。Playwright WebKit 不派发这条，这里取更严的那一支。
   */
  get disabled(): boolean {
    return this.disabledFlag;
  }

  set disabled(value: boolean) {
    this.disabledFlag = value;
    if (value && fakeActive === this) dropFocus(this);
  }

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  append(...nodes: FakeEl[]): void {
    for (const node of nodes) {
      if (node.parent !== null) node.parent.children = node.parent.children.filter((child) => child !== node);
      node.parent = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes: FakeEl[]): void {
    // 焦点修复（同 disabled 的说明）：持焦节点随这次替换离开文档时，浏览器把焦点送回
    // body，并在它的**原**祖先链上派发 focusout。祖先链必须先取、后断——断开之后就取不到了。
    const active = fakeActive;
    const lost = active !== null && this.children.some((child) => child === active || child.contains(active));
    const chain = lost && active !== null ? ancestorChain(active) : [];
    for (const child of this.children) child.parent = null;
    this.children = [];
    if (lost && active !== null) {
      fakeActive = fakeBody;
      for (const node of chain) node.fire("focusout", { target: active, relatedTarget: null });
    }
    this.append(...nodes);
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

  /** 手动派发（测试驱动用；不走事件冒泡——本层只断言浮层自己的处理）。 */
  fire(type: string, event: FakeEvent = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((child) => child.contains(node));
  }

  remove(): void {
    if (this.parent === null) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  /** 焦点转移（浏览器口径）：旧持焦节点的祖先链上派发 focusout（relatedTarget = 新焦点）。
   *  游离节点不可聚焦（浏览器同样忽略）——**重建期间把老节点捡回来聚焦**这种假绿要拦住。 */
  focus(): void {
    if (fakeActive === this) {
      this.focused = true;
      return;
    }
    if (!this.isConnected()) return;
    const previous = fakeActive;
    fakeActive = this;
    this.focused = true;
    if (previous !== null && previous !== fakeBody) {
      for (const node of ancestorChain(previous)) node.fire("focusout", { target: previous, relatedTarget: this });
    }
  }

  isConnected(): boolean {
    let cursor: FakeEl | null = this;
    while (cursor !== null) {
      if (cursor === fakeBody) return true;
      cursor = cursor.parent;
    }
    return false;
  }

  scrollIntoView(): void {}

  getBoundingClientRect() {
    return { left: 0, top: 0, right: 320, bottom: 20, width: 320, height: 20 };
  }

  /** 深度优先找类名命中的后代（含自身）。 */
  find(className: string): FakeEl[] {
    const out: FakeEl[] = [];
    if (this.classes.has(className)) out.push(this);
    for (const child of this.children) out.push(...child.find(className));
    return out;
  }
}

/** 假 DOM 的焦点真源（`document.activeElement` 的替身）：每次 installFakeDocument 重置。 */
let fakeBody: FakeEl | null = null;
let fakeActive: FakeEl | null = null;

/** 从节点到 `body` 的祖先链（含自身）。 */
function ancestorChain(node: FakeEl): FakeEl[] {
  const chain: FakeEl[] = [];
  let cursor: FakeEl | null = node;
  while (cursor !== null) {
    chain.push(cursor);
    if (cursor === fakeBody) break;
    cursor = cursor.parent;
  }
  return chain;
}

/** 焦点丢失（节点被移除 / 被禁用）：焦点退回 body，并在原祖先链上派发 focusout。 */
function dropFocus(from: FakeEl): void {
  const chain = ancestorChain(from);
  fakeActive = fakeBody;
  for (const node of chain) node.fire("focusout", { target: from, relatedTarget: null });
}

interface FakeDocument {
  /** 挂点根（测试里 `mounts` 挂上来之后，浮层里的节点才算「在文档里」、才可聚焦）。 */
  body: FakeEl;
  /** 当前持焦元素（`document.activeElement` 的替身）。 */
  activeElement(): FakeEl | null;
  /** 手动派发挂在 document 上的监听（浮层的「点浮层外收起」走这条）。 */
  fire(type: string, event: FakeEvent): void;
}

function installFakeDocument(): FakeDocument {
  const listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  const body = new FakeEl("body");
  fakeBody = body;
  fakeActive = body;
  (globalThis as unknown as Record<string, unknown>).document = {
    body,
    get activeElement() {
      return fakeActive ?? body;
    },
    createElement: (tag: string) => new FakeEl(tag),
    addEventListener: (type: string, listener: (event: FakeEvent) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };
  // 浮层的判定用 `target instanceof Node`（与 .lumir-toc 同款）：最小替身里让 Node 由 FakeEl
  // 顶替，判定的语义（「这个目标是不是元素」）保持不变。
  (globalThis as unknown as Record<string, unknown>).Node = FakeEl;
  return {
    body,
    activeElement: () => fakeActive,
    fire: (type, event) => {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

interface SwitcherRig {
  switcher: ReturnType<typeof createVaultSwitcher>;
  doc: FakeDocument;
  mounts: FakeEl;
  entries: FakeEl[];
  popover(): FakeEl;
  /** 筛选输入行（浮层容器的第一个子项；持焦点、承载查询）。 */
  input(): FakeEl;
  list(): FakeEl;
  switched: VaultListEntry[];
  relocated: Array<{ row: VaultListEntry; siblings: readonly VaultListEntry[] }>;
  added: number;
  expandedFlags: boolean[];
  focusedEditor: number;
  warns: string[];
  /** `list()` 被调用的次数（筛选 MUST NOT 触发第二次拉取，tasks 3.4）。 */
  listCalls: number;
  /** `requestRemove` 的调用记录（M646：一次确认只能排出一次请求）。 */
  removed: VaultListEntry[];
  /** 让 `requestRemove` 拒绝（浮层据此还原行）——用例在调用前设它。 */
  removeFails: boolean;
  /** 从列表来源里摘掉一行（模拟后端删掉注册项：下次 `list()` 不再返回它）。 */
  dropRow(id: string): void;
  /** 活动记录替身（change extend-harness-activity-across-vaults-nov23）：写入 + 通知订阅者，
   *  与真 store 的「只在跃迁时通知」口径无关——浮层只做渲染，判据在行 DOM 上。 */
  setActivity(path: string, state: { phase: "idle" | "running" | "stopping"; unread: null | "reply" | "failure" }): void;
  /** 当前选中行的 vault id（无选中行时 undefined）。 */
  activeRowId(): string | undefined;
  /** 编辑器替身：阅读位置（滚动值语义）+ 光标位置 + 三条 dep 的调用次序。 */
  editor: {
    /** 当前阅读位置。 */
    scrollTop: number;
    /** 光标在阅读面上的位置：环境替身在聚焦时把视口揭示到这里。 */
    caretTop: number;
    calls: string[];
  };
  setScrollTop(value: number): void;
  setCaretTop(value: number): void;
}

function createSwitcherRig(rows: VaultListEntry[]): SwitcherRig {
  // 每个 rig 重建前清空重绘表：切换器构造期注册 onRelabel，旧实例的回调不该在后续用例里跑
  // （同一进程里会累积；`resetRelabels` 是本层为此预留的入口）。
  resetRelabels();
  const doc = installFakeDocument();
  const mounts = new FakeEl("div");
  // 挂点挂到 body 下：只有「在文档里」的节点才可聚焦、才谈得上被移除时丢焦点（同浏览器）。
  doc.body.append(mounts);
  const entry = new FakeEl("button");
  let notify: ((rows: VaultListEntry[]) => void) | null = null;
  const editor = { scrollTop: 0, caretTop: 0, calls: [] as string[] };
  // 活动记录替身：键是后端根路径（与真 store 同口径）；未知键读回空闲且不分配。
  const activity = new Map<
    string,
    { phase: "idle" | "running" | "stopping"; unread: null | "reply" | "failure" }
  >();
  const activityListeners: Array<() => void> = [];
  const rig: SwitcherRig = {
    switcher: undefined as unknown as ReturnType<typeof createVaultSwitcher>,
    doc,
    mounts,
    entries: [entry],
    popover: () => mounts.children[0],
    // 子项顺序 = 构造顺序：输入行、列表、无命中提示、分隔线、新增入口（change list-filter）。
    input: () => mounts.children[0].children[0],
    list: () => mounts.children[0].children[1],
    switched: [],
    relocated: [],
    added: 0,
    expandedFlags: [],
    focusedEditor: 0,
    warns: [],
    listCalls: 0,
    removed: [],
    removeFails: false,
    dropRow: (id) => {
      const index = rows.findIndex((row) => row.id === id);
      if (index >= 0) rows.splice(index, 1);
    },
    setActivity: (path, state) => {
      activity.set(path, state);
      for (const listener of activityListeners) listener();
    },
    activeRowId: () =>
      mounts.children[0]
        .find("vault-row")
        .find((row) => row.classes.has("is-active"))?.dataset.vault,
    editor,
    setScrollTop: (value) => void (editor.scrollTop = value),
    setCaretTop: (value) => void (editor.caretTop = value),
  };
  rig.switcher = createVaultSwitcher({
    mount: mounts as unknown as HTMLElement,
    entry: () => entry as unknown as HTMLElement,
    toast: () => {},
    layout: () => ({ panes: [{ sessions: [], activePath: undefined }], ratio: 0.5, harnessPane: false }),
    list: () => {
      rig.listCalls += 1;
      notify?.(rows);
      return Promise.resolve(rows);
    },
    activityOf: (path) => activity.get(path) ?? { phase: "idle", unread: null },
    subscribeActivity: (listener) => {
      activityListeners.push(listener);
      return () => {
        const index = activityListeners.indexOf(listener);
        if (index >= 0) activityListeners.splice(index, 1);
      };
    },
    requestSwitch: (row) => void rig.switched.push(row),
    requestAdd: () => void (rig.added += 1),
    requestRelocate: (row, siblings) => void rig.relocated.push({ row, siblings }),
    // 移除替身（M646）：记下调用并按 `removeFails` 决定成败；成功时像后端那样从注册表
    //（= 列表来源）里摘掉该行，下一次 `list()` 因此不再返回它。
    requestRemove: async (row) => {
      rig.removed.push(row);
      if (rig.removeFails) throw new Error("vault_remove_failed");
      rig.dropRow(row.id);
    },
    expanded: (value) => void rig.expandedFlags.push(value),
    readingPosition: () => {
      editor.calls.push("readingPosition");
      return { at: editor.scrollTop } as unknown as ScrollSnapshot;
    },
    restoreReadingPosition: (snapshot) => {
      editor.calls.push("restoreReadingPosition");
      editor.scrollTop = (snapshot as unknown as { at: number }).at;
    },
    // 环境替身：聚焦会把视口揭示到光标处（浏览器在聚焦可编辑元素时保证光标可见）。M186 真机
    // 没复现出这条路径（见场景 25 的「覆盖边界」），替身按它的**可能**行为演出来——产品代码
    // 必须在聚焦前后守住位置，而不是假定它不会发生。
    focusEditor: () => {
      editor.calls.push("focusEditor");
      rig.focusedEditor += 1;
      editor.scrollTop = editor.caretTop;
    },
    getSession: async () => null,
    putSession: async () => true,
    // 本组用例不碰存在探测：默认「都不在 vault 内」（= 只看枚举集合的旧口径）。
    pathsExist: async () => [],
    openPinned: async () => true,
    // M283 的两个新口子 + M318 的 applyPaneCount：本组用例（浮层 DOM 与阅读位置）不碰会话恢复，
    // 给最小替身。
    applyPaneCount: () => {},
    createShell: () => true,
    applyPins: () => {},
    shellsBuilt: () => {},
    activate: () => {},
    onEmptyVault: () => {},
    warn: (text) => void rig.warns.push(text),
  });
  notify = () => {};
  return rig;
}

const keydownEvent = (key: string, over: FakeEvent = {}): FakeEvent => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  preventDefault: () => {},
  ...over,
});

/** 按键 + 「浮层有没有消费它」的读数（preventDefault 的替身；组合期与未接管的键必须为 false）。 */
function keyPress(key: string, over: FakeEvent = {}): { event: FakeEvent; consumed: () => boolean } {
  let prevented = false;
  return {
    event: keydownEvent(key, { preventDefault: () => void (prevented = true), ...over }),
    consumed: () => prevented,
  };
}

test("浮层：打开后渲染全部行（含当前项与失效行）与底部新增入口；未装载时无操作", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "notes", path: "/Users/alex/notes", tab_count: 2, last_opened_at: Date.now() }),
    listRow({ id: "archive", path: "/Volumes/gone", available: false, name: "archive" }),
  ]);
  await rig.switcher.onVaultLoaded("notes", []); // 当前项 = notes
  rig.switcher.toggle();
  await flush();

  const popover = rig.popover();
  assert.equal(popover.hidden, false);
  assert.deepEqual(rig.expandedFlags, [true], "展开态要同步到入口（aria-expanded）");
  assert.equal(rig.list().getAttribute("role"), "listbox");
  assert.equal(rig.list().getAttribute("aria-label"), "vault");

  const rows = rig.popover().find("vault-row");
  assert.equal(rows.length, 2);
  // 可用行：名字 + 摘要（当前项说「现在打开」）；路径行已裁（M217 S12）
  assert.deepEqual(rows[0].find("vault-row-name").map((el) => el.textContent), ["notes"]);
  assert.deepEqual(rows[0].find("vault-row-flag").map((el) => el.textContent), ["当前"]);
  assert.ok(rows[0].find("vault-row-sub").some((el) => el.textContent === "2 个标签 · 现在打开"));
  assert.equal(rows[0].getAttribute("role"), "option");
  // 失效行：成因 + 「重新定位…」，语义标记为不可选中
  assert.equal(rows[1].getAttribute("aria-disabled"), "true");
  assert.ok(rows[1].find("vault-row-sub").some((el) => el.textContent.startsWith("路径不可用")));
  assert.deepEqual(rows[1].find("vault-row-act").map((el) => el.textContent), ["重新定位…"]);
  // 底部新增入口（浮层内唯一入口）
  assert.equal(rig.popover().find("vault-add").length, 1);

  // 收起后：浮层隐藏、展开态回落
  rig.switcher.toggle();
  assert.equal(popover.hidden, true);
  assert.deepEqual(rig.expandedFlags, [true, false]);
});

test("浮层：onVaultLoaded 换当前项时 ✓ / is-current / aria-current 与移除钮立刻跟上（浮层保持打开）", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "work", path: "/Users/alex/work" }),
  ]);
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  const rowOf = (id: string): FakeEl => {
    const row = rig.list().find("vault-row").find((el) => el.dataset.vault === id);
    assert.ok(row !== undefined, `没有 ${id} 行`);
    return row;
  };
  /** 该行行壳里的移除钮（当前项没有）。 */
  const delOf = (id: string): FakeEl | undefined =>
    rig
      .list()
      .find("vault-row-wrap")
      .find((wrap) => wrap.find("vault-row")[0]?.dataset.vault === id)
      ?.find("vault-row-del")[0];

  assert.equal(rowOf("notes").getAttribute("aria-current"), "true");
  assert.ok(rowOf("notes").classes.has("is-current"));
  assert.equal(rowOf("notes").find("vault-row-flag").length, 1);
  assert.equal(delOf("notes"), undefined, "当前项没有移除钮");
  assert.ok(delOf("work") !== undefined, "非当前可用行有移除钮");

  // 程序化切 vault（ensureCronVault 那条路径）：浮层不关，身份标记必须同一拍跟上
  await rig.switcher.onVaultLoaded("work", []);

  assert.equal(rig.popover().hidden, false, "浮层保持打开");
  assert.equal(rowOf("notes").getAttribute("aria-current"), "false");
  assert.ok(!rowOf("notes").classes.has("is-current"));
  assert.equal(rowOf("notes").find("vault-row-flag").length, 0);
  assert.equal(rowOf("notes").find("vault-dot")[0]?.textContent, "");
  assert.ok(delOf("notes") !== undefined, "旧当前行拿回移除钮");
  assert.equal(rowOf("work").getAttribute("aria-current"), "true");
  assert.ok(rowOf("work").classes.has("is-current"));
  assert.equal(rowOf("work").find("vault-row-flag").length, 1);
  assert.equal(rowOf("work").find("vault-dot")[0]?.textContent, "✓");
  assert.equal(delOf("work"), undefined, "新当前行没有移除钮");
  // 游标按 id 保位（change fix-selector-ime-aria-nov25 的第三轮）：程序化装载不把用户挪开的
  // 游标抢回当前项——重建会丢弃确认态，若游标同时被重置，下一次 Delete 就会删另一行。
  assert.equal(rig.activeRowId(), "notes", "游标留在用户原来那一行（notes 仍在游标空间里）");
  assert.equal(rowOf("notes").getAttribute("aria-selected"), "true");
  assert.equal(rowOf("work").getAttribute("aria-selected"), "false");
});

test("浮层：未装载 vault（入口不存在）时打开是无操作", () => {
  const rig = createSwitcherRig([]);
  const mounts = new FakeEl("div");
  installFakeDocument();
  const switcher = createVaultSwitcher({
    mount: mounts as unknown as HTMLElement,
    entry: () => undefined, // 空态：树头部没有入口
    toast: () => {},
    layout: () => ({ panes: [{ sessions: [], activePath: undefined }], ratio: 0.5, harnessPane: false }),
    list: () => Promise.resolve([]),
    activityOf: () => ({ phase: "idle", unread: null }),
    subscribeActivity: () => () => {},
    requestSwitch: () => {},
    requestAdd: () => {},
    requestRelocate: () => {},
    requestRemove: async () => {},
    expanded: () => {},
    readingPosition: () => ({ at: 0 }) as unknown as ScrollSnapshot,
    restoreReadingPosition: () => {},
    focusEditor: () => {},
    getSession: async () => null,
    putSession: async () => true,
    pathsExist: async () => [],
    openPinned: async () => true,
    applyPaneCount: () => {},
    createShell: () => true,
    applyPins: () => {},
    shellsBuilt: () => {},
    activate: () => {},
    onEmptyVault: () => {},
    warn: () => {},
  });
  switcher.toggle();
  assert.equal(mounts.children[0].hidden, true);
  assert.equal(rig.added, 0);
});

test("浮层：点击可用行发起切换，点击失效行只发起重定位（不发起打开）", async () => {
  const rows = [
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "archive", path: "/Volumes/gone", available: false, name: "archive" }),
  ];
  const rig = createSwitcherRig(rows);
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  rig.popover().find("vault-row")[0].fire("click");
  assert.deepEqual(rig.switched.map((row) => row.id), ["notes"]);
  assert.equal(rig.relocated.length, 0);

  rig.switcher.toggle();
  await flush();
  rig.popover().find("vault-row")[1].fire("click");
  assert.equal(rig.switched.length, 1, "失效行不发起打开");
  assert.deepEqual(rig.relocated.map((item) => item.row.id), ["archive"]);
  assert.deepEqual(rig.relocated[0].siblings.map((row) => row.id), ["notes", "archive"]);

  rig.switcher.toggle();
  await flush();
  rig.popover().find("vault-add")[0].fire("click");
  assert.equal(rig.added, 1);
});

test("浮层：↑↓ / ⌃N⌃P 走全部列表行（含失效行），Enter 切换 / 重定位，当前项上 Enter 只关闭，Esc 关闭交还焦点", async () => {
  const rows = [
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "archive", path: "/Volumes/gone", available: false, name: "archive" }),
    listRow({ id: "work", path: "/Users/alex/work" }),
  ];
  const rig = createSwitcherRig(rows);
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  const active = (): FakeEl => {
    const el = rig.list().find("vault-row").find((row) => row.classes.has("is-active"));
    assert.ok(el !== undefined, "没有选中的行");
    return el;
  };
  assert.equal(active().dataset.vault, "notes", "默认游标落在当前项");

  // ↓ 落在失效行上：它同样可被指向（Enter = 重新定位，Delete = 清理；change
  // fix-selector-ime-aria-nov25 第三轮）。语义仍是「不能切换过去」：aria-disabled 保留。
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(active().dataset.vault, "archive");
  assert.equal(active().getAttribute("aria-disabled"), "true");
  assert.equal(active().getAttribute("aria-selected"), "true", "游标与可用性是两个维度");
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(active().dataset.vault, "work");
  // 末项再按不动（钳制，不回卷）
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(active().dataset.vault, "work");
  // ⌃P 与 ↑ 等价
  rig.popover().fire("keydown", keydownEvent("p", { ctrlKey: true }));
  assert.equal(active().dataset.vault, "archive");
  rig.popover().fire("keydown", keydownEvent("p", { ctrlKey: true }));
  assert.equal(active().dataset.vault, "notes");
  rig.popover().fire("keydown", keydownEvent("p", { ctrlKey: true }));
  assert.equal(active().dataset.vault, "notes", "首项钳制");

  // Enter 切到可用行
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("Enter"));
  assert.deepEqual(rig.switched.map((row) => row.id), ["work"]);
  assert.equal(rig.popover().hidden, true, "发起切换后浮层收起");

  // Enter 落在失效行上：走重定位（不是切换，也不是「当前项」那条关闭路径）
  rig.switcher.toggle();
  await flush();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("Enter"));
  assert.deepEqual(rig.relocated.map((entry) => entry.row.id), ["archive"]);
  assert.deepEqual(rig.switched.map((row) => row.id), ["work"], "失效行 MUST NOT 发起打开");
  assert.equal(rig.popover().hidden, true);

  // 当前项上按 Enter：只关闭，不做一次无谓的重载
  rig.switcher.toggle();
  await flush();
  rig.popover().fire("keydown", keydownEvent("Enter"));
  assert.deepEqual(rig.switched.map((row) => row.id), ["work"]);
  assert.equal(rig.popover().hidden, true);
  assert.equal(rig.focusedEditor, 1, "键盘关闭要把焦点交还编辑器");

  // Esc：关闭并交还焦点
  rig.switcher.toggle();
  await flush();
  rig.popover().fire("keydown", keydownEvent("Escape"));
  assert.equal(rig.popover().hidden, true);
  assert.equal(rig.focusedEditor, 2);
  // 列表读取失败：只给一条人话提示，不弹空浮层
  assert.deepEqual(rig.warns, []);
});

test("浮层：Delete / Backspace 是纯键盘删除入口（同一套两步确认），不接管查询编辑与当前项", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "work", path: "/Users/alex/work" }),
    listRow({ id: "sandbox", path: "/Users/alex/sandbox" }),
  ]);
  await rig.switcher.onVaultLoaded("notes", []);
  await openSwitcher(rig);

  // 查询非空：Backspace 归输入框（不消费、不进入确认态）
  typeQuery(rig, "work");
  const editing = keyPress("Backspace");
  rig.popover().fire("keydown", editing.event);
  assert.equal(editing.consumed(), false);
  assert.equal(rig.popover().find("vault-row-confirm").length, 0);

  // 清空查询：游标回当前项——当前项没有移除入口，不消费
  typeQuery(rig, "");
  assert.equal(rig.activeRowId(), "notes");
  const onCurrent = keyPress("Delete");
  rig.popover().fire("keydown", onCurrent.event);
  assert.equal(onCurrent.consumed(), false);
  assert.equal(rig.popover().find("vault-row-confirm").length, 0);
  assert.equal(rig.removed.length, 0);

  // 移到可移除行：第一次 Delete 进入与指针同一套两步确认，不发起移除
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "work");
  const first = keyPress("Delete");
  rig.popover().fire("keydown", first.event);
  assert.equal(first.consumed(), true);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  assert.equal(rig.removed.length, 0, "确认前 MUST NOT 发起移除");

  // 第二次 Backspace：提交同一个动作，只发一次；列表按后端结果重拉
  const second = keyPress("Backspace");
  rig.popover().fire("keydown", second.event);
  await flush();
  assert.equal(second.consumed(), true);
  assert.deepEqual(rig.removed.map((row) => row.id), ["work"]);
  assert.equal(rig.popover().hidden, false, "移除后浮层保持打开");
  assert.deepEqual(
    rig.popover().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "sandbox"],
  );
});

test("浮层：Delete / Backspace 只在筛选输入框持焦时接管（焦点矩阵）", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "work", path: "/Users/alex/work" }),
    listRow({ id: "sandbox", path: "/Users/alex/sandbox" }),
  ]);
  await rig.switcher.onVaultLoaded("notes", []);
  await openSwitcher(rig);
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "work");

  // 焦点在「新增 vault…」上：keydown 照样冒泡到浮层容器，但那两个键是那个控件的原生键——
  // 浮层 MUST NOT 把它们读成「删掉某一行」。
  const add = rig.popover().find("vault-add")[0];
  add.focus();
  for (const key of ["Delete", "Backspace"]) {
    const press = keyPress(key);
    rig.popover().fire("keydown", press.event);
    assert.equal(press.consumed(), false, `${key}：焦点不在筛选框时不得消费`);
    assert.equal(rig.popover().find("vault-row-confirm").length, 0);
    assert.deepEqual(rig.removed, []);
  }

  // 确认态在场、焦点移到新增入口：按键既不提交也不撤确认（没指着输入框就不是删除意图）
  rig.input().focus();
  const enter = keyPress("Delete");
  rig.popover().fire("keydown", enter.event);
  assert.equal(enter.consumed(), true);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  add.focus();
  const offInput = keyPress("Backspace");
  rig.popover().fire("keydown", offInput.event);
  await flush();
  assert.equal(offInput.consumed(), false);
  assert.deepEqual(rig.removed, [], "焦点不在筛选框时 MUST NOT 提交移除");
  assert.equal(rig.popover().find("vault-row-confirm").length, 1, "确认态仍在场");

  // 焦点回到筛选框：同一个键照旧提交
  rig.input().focus();
  const submit = keyPress("Backspace");
  rig.popover().fire("keydown", submit.event);
  await flush();
  assert.equal(submit.consumed(), true);
  assert.deepEqual(rig.removed.map((row) => row.id), ["work"]);
});

test("浮层：失效行能纯键盘清理（游标可落在它上面，Delete 走同一套两步确认）", async () => {
  const rig = await openRemoveRig(); // notes 当前、gone-vault 失效、sandbox 可用

  // 游标停在当前项：MUST NOT 猜一个「旁边的」行当目标
  assert.equal(rig.activeRowId(), "notes");
  const onCurrent = keyPress("Delete");
  rig.popover().fire("keydown", onCurrent.event);
  assert.equal(onCurrent.consumed(), false);
  assert.equal(rig.popover().find("vault-row-confirm").length, 0);
  assert.deepEqual(rig.removed, []);

  // ↓ 落到失效行：它同样在游标空间里（change fix-selector-ime-aria-nov25 第三轮）
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "gone-vault");
  assert.equal(
    rig.list().find("vault-row").find((row) => row.dataset.vault === "gone-vault")?.getAttribute("aria-disabled"),
    "true",
    "可达不等于可切换：aria-disabled 保留",
  );

  // 第一次 Delete：进入与指针同一套两步确认，确认句点名失效行
  const first = keyPress("Delete");
  rig.popover().fire("keydown", first.event);
  assert.equal(first.consumed(), true);
  assert.deepEqual(
    rig.popover().find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「gone-vault」？磁盘上的目录与文件不受影响。"],
  );
  assert.deepEqual(rig.removed, [], "确认前 MUST NOT 发起移除");

  // 第二次 Backspace：提交同一个动作，只发一次；列表按后端结果重拉
  const second = keyPress("Backspace");
  rig.popover().fire("keydown", second.event);
  await flush();
  assert.equal(second.consumed(), true);
  assert.deepEqual(rig.removed.map((row) => row.id), ["gone-vault"]);
  assert.equal(rig.popover().hidden, false, "移除后浮层保持打开");
});

test("浮层：当前项两个方向都不可删（键盘不消费、指针没有移除钮）", async () => {
  const rig = await openRemoveRig();
  for (const key of ["Delete", "Backspace"]) {
    const press = keyPress(key);
    rig.popover().fire("keydown", press.event);
    assert.equal(press.consumed(), false, `${key}：当前项没有移除入口`);
    assert.equal(rig.popover().find("vault-row-confirm").length, 0);
  }
  // 指针反例：当前行不渲染移除钮（后端 `vault_remove` 另有按稳定 id 的拒绝，见
  // src-tauri/src/vault_registry.rs 的 remove_entry_at）
  assert.equal(rowWrap(rig, "notes").find("vault-row-del").length, 0);
  assert.deepEqual(rig.removed, []);
});

test("浮层：游标移动与查询变化都取消确认态（第二次按键不会删原确认行）", async () => {
  const rig = await openRemoveRig();
  // 游标移到 sandbox（↓↓：notes → gone-vault → sandbox）→ 键盘进入确认
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "sandbox");
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);

  // ↑：先取消确认（sandbox 回到游标空间），再移动一格 → gone-vault；下一次 Delete 的确认句
  // 必须点名 gone-vault，而不是「刚才确认过的」sandbox
  rig.popover().fire("keydown", keydownEvent("ArrowUp"));
  assert.equal(rig.popover().find("vault-row-confirm").length, 0, "游标移动取消确认");
  assert.equal(rig.activeRowId(), "gone-vault");
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.deepEqual(
    rig.popover().find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「gone-vault」？磁盘上的目录与文件不受影响。"],
    "取消后重新武装的是眼下这一行",
  );
  assert.deepEqual(rig.removed, []);
  rig.popover().fire("keydown", keyPress("Escape").event); // 撤确认，浮层保持打开

  // 指针打开确认（游标在 gone-vault）→ ↓：只取消 + 移动，不删 sandbox
  rowWrap(rig, "sandbox").find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.popover().find("vault-row-confirm").length, 0);
  assert.equal(rig.activeRowId(), "sandbox", "取消后照常移动一格（gone-vault → sandbox）");
  assert.deepEqual(rig.removed, []);

  // 查询变化（输入即筛）同样丢弃确认态：render 重建行，确认只属于当前这份 DOM
  rowWrap(rig, "sandbox").find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  typeQuery(rig, "s");
  assert.equal(rig.popover().find("vault-row-confirm").length, 0, "查询变化取消确认");
  assert.deepEqual(rig.removed, []);
});

test("浮层：Esc 第一次只撤确认、第二次才关浮层；取消钮有 aria-keyshortcuts", async () => {
  const rig = await openRemoveRig();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);

  // 可发现性：取消钮在 Tab 序列之外，但它的键盘快捷键写在 ARIA 上（读屏读「取消，Escape」）
  const cancel = confirmWrap(rig).find("vault-row-confirm-no")[0];
  assert.equal(cancel.getAttribute("aria-keyshortcuts"), "Escape");
  assert.equal(cancel.tabIndex, -1);

  // 第一次 Esc：只撤确认，浮层保持打开、焦点不交还编辑器
  const first = keyPress("Escape");
  rig.popover().fire("keydown", first.event);
  assert.equal(first.consumed(), true);
  assert.equal(rig.popover().find("vault-row-confirm").length, 0, "第一次 Esc 只撤确认");
  assert.equal(rig.popover().hidden, false, "浮层保持打开");
  assert.equal(rig.focusedEditor, 0, "撤确认不交还编辑器焦点");
  assert.equal(rig.activeRowId(), "gone-vault", "确认行回到游标（它原来就是游标行）");

  // 第二次 Esc：既有规则——关层并交还焦点
  rig.popover().fire("keydown", keyPress("Escape").event);
  assert.equal(rig.popover().hidden, true);
  assert.equal(rig.focusedEditor, 1);
});

test("浮层：组合期与带修饰键的 Esc 不撤确认", async () => {
  const rig = await openRemoveRig();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keyPress("Delete").event);
  const confirmCount = () => rig.popover().find("vault-row-confirm").length;
  assert.equal(confirmCount(), 1);

  // 组合期（isComposing / keyCode 229）：归输入法，不撤确认、不消费
  for (const over of [{ isComposing: true }, { keyCode: 229 }]) {
    const press = keyPress("Escape", over);
    rig.popover().fire("keydown", press.event);
    assert.equal(press.consumed(), false);
    assert.equal(confirmCount(), 1);
  }
  // ⇧Esc：只消费默认行为（不关层），同样不撤确认
  const shifted = keyPress("Escape", { shiftKey: true });
  rig.popover().fire("keydown", shifted.event);
  assert.equal(shifted.consumed(), true);
  assert.equal(confirmCount(), 1);
  assert.equal(rig.popover().hidden, false);
});

test("浮层：确认态的 Esc 尊重层栈——更高层在场时先关顶层，不抢撤确认", async () => {
  const rig = await openRemoveRig();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keyPress("Delete").event);
  const confirmCount = () => rig.popover().find("vault-row-confirm").length;
  assert.equal(confirmCount(), 1);

  // 后开的层（hover 提示一类）登记到栈顶：第一拍 Escape 归路由，关的是它——确认态不动。
  let hoverClosed = 0;
  registerEscapeLayer("test-hover-above-switcher", () => void (hoverClosed += 1));
  try {
    const first = keyPress("Escape");
    rig.popover().fire("keydown", first.event);
    assert.equal(first.consumed(), true);
    assert.equal(hoverClosed, 1, "第一次 Esc 关的是更高层");
    assert.equal(confirmCount(), 1, "更高层在场时 MUST NOT 抢着撤确认");
    assert.equal(rig.popover().hidden, false, "浮层与确认态都保持");

    // 顶层已关：再按一次才轮到确认态（栈顶回到本浮层）。
    const second = keyPress("Escape");
    rig.popover().fire("keydown", second.event);
    assert.equal(second.consumed(), true);
    assert.equal(confirmCount(), 0, "栈顶是本层时第一次 Esc 撤确认");
    assert.equal(rig.popover().hidden, false);
    assert.equal(rig.focusedEditor, 0, "撤确认不交还编辑器焦点");
    assert.equal(rig.activeRowId(), "gone-vault", "确认行回到游标");

    // 确认已撤：第三拍走既有规则关层并交还焦点。
    rig.popover().fire("keydown", keyPress("Escape").event);
    assert.equal(rig.popover().hidden, true);
    assert.equal(rig.focusedEditor, 1);
  } finally {
    unregisterEscapeLayer("test-hover-above-switcher");
  }
});

test("浮层：组合期的 Delete / Backspace 不进入确认、也不提交（IME 守卫覆盖这两个键）", async () => {
  const rig = await openRemoveRig();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "gone-vault");

  for (const over of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ["Delete", "Backspace"]) {
      const press = keyPress(key, over);
      rig.popover().fire("keydown", press.event);
      assert.equal(press.consumed(), false, `${key} 组合期不得消费`);
      assert.equal(rig.popover().find("vault-row-confirm").length, 0);
    }
  }
  assert.deepEqual(rig.removed, []);

  // 确认态在场时同样让路：组合期的第二次按键不提交
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  const composing = keyPress("Backspace", { isComposing: true });
  rig.popover().fire("keydown", composing.event);
  await flush();
  assert.equal(composing.consumed(), false);
  assert.deepEqual(rig.removed, []);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
});

test("浮层：onVaultLoaded 重建行时按 id 保游标（不把游标抢回当前项、不换删除目标）", async () => {
  const rig = await openRemoveRig(); // notes 当前
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "gone-vault", "失效行也在游标空间里");

  // 同一 vault 的重新装载：游标留在 gone-vault（不回到当前项）
  await rig.switcher.onVaultLoaded("notes", []);
  assert.equal(rig.activeRowId(), "gone-vault", "重新装载不重置游标");

  // 确认态在场时重建：确认随旧 DOM 丢弃，但游标按 id 回到同一行——下一次 Delete 进入确认的
  // 仍是 gone-vault，不是重建后的策略起点那一行
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.equal(rig.popover().find("vault-row-confirm").length, 1);
  await rig.switcher.onVaultLoaded("notes", []);
  assert.equal(rig.popover().find("vault-row-confirm").length, 0, "重建丢弃确认态");
  assert.equal(rig.activeRowId(), "gone-vault");
  rig.popover().fire("keydown", keyPress("Delete").event);
  assert.deepEqual(
    rig.popover().find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「gone-vault」？磁盘上的目录与文件不受影响。"],
    "第二次按键仍指向用户刚才那一行",
  );
  rig.popover().fire("keydown", keyPress("Delete").event);
  await flush();
  assert.deepEqual(rig.removed.map((row) => row.id), ["gone-vault"]);
});

// ---------------------------------------------------------------------------
// 阅读位置不变量（M186）：收起浮层交还焦点 MUST NOT 改变正文阅读位置
// ---------------------------------------------------------------------------
//
// 缺陷现场（Alex 原话）：「打开 vault 列表然后 ESC 收起列表，右栏文档内容区域会自动回到顶部。
// 期望是不改阅读位置，应该保持在刚才阅读的位置」。位置是**读者**的位置，不是焦点的一部分：
// 用户用触控板/⌃V 滚着读时光标留在原处（常常还在篇首），而把焦点放进编辑器是浏览器接管的
// 视口动作（聚焦时保证光标可见），那一刻视口就可能被打回光标处。
//
// 这里断的是不变量本身（任意阅读位置 × 任意关闭路径），不是现场那一个案例：环境替身
//（rig 的 `focusEditor`）按该行为的**可能**形态把视口揭示到光标处——产品代码必须在聚焦前后
// 守住位置，不依赖它是否真的发生。光标位置也参与扫：光标停在阅读位置之内时揭示本来就是无
// 副作用的，那种输入下不变量同样必须成立（它不该只在「光标在别处」时才成立）。

/** 收起浮层的三条路径（都走 close(restoreFocus=true)）。 */
type ClosePath = "escape" | "enter-current" | "toggle";

async function closeVia(rig: SwitcherRig, path: ClosePath): Promise<void> {
  if (path === "toggle") {
    rig.switcher.toggle();
    return;
  }
  rig.popover().fire("keydown", keydownEvent(path === "escape" ? "Escape" : "Enter"));
}

/** 打开浮层并等列表渲染完成。 */
async function openSwitcher(rig: SwitcherRig): Promise<void> {
  rig.switcher.toggle();
  await flush();
}

test("浮层收起：交还焦点前后阅读位置不变（任意阅读位置 × 光标位置 × 关闭路径）", async () => {
  const readingPositions = [0, 1, 137, 2400, 5000];
  const caretPositions = [0, 137, 5000]; // 光标在篇首 / 文中 / 文末
  const paths: ClosePath[] = ["escape", "enter-current", "toggle"];

  for (const scrollTop of readingPositions) {
    for (const caretTop of caretPositions) {
      for (const path of paths) {
        const rig = createSwitcherRig([listRow({ id: "notes", path: "/Users/alex/notes" })]);
        await rig.switcher.onVaultLoaded("notes", []); // 当前项 = notes
        await openSwitcher(rig);
        rig.setScrollTop(scrollTop);
        rig.setCaretTop(caretTop);

        await closeVia(rig, path);

        const where = `${path}(阅读位置 ${scrollTop} / 光标 ${caretTop})`;
        assert.equal(rig.popover().hidden, true, `${where}：浮层应已收起`);
        assert.equal(rig.focusedEditor, 1, `${where}：焦点应交还编辑器`);
        assert.equal(rig.editor.scrollTop, scrollTop, `${where}：阅读位置不得被改变`);
        // 次序即口径：快照 MUST 在聚焦之前取——聚焦后取到的是被揭示改过的值，写回等于白写。
        assert.deepEqual(
          rig.editor.calls,
          ["readingPosition", "focusEditor", "restoreReadingPosition"],
          `${where}：取快照 → 聚焦 → 写回，顺序不得颠倒`,
        );
      }
    }
  }
});

test("浮层收起：不接管焦点的收起路径（blur / 点浮层外）不碰阅读位置", async () => {
  // 这两条路上焦点归用户点的那个东西，不由浮层接管——拿旧位置把视口拽回去反而是越权。
  for (const close of [
    // 焦点离开浮层（tab 出去 / 点到别处）：挂点在**容器**上（change list-filter 的外移），
    // relatedTarget 在浮层之外即收起。
    (rig: SwitcherRig) => rig.popover().fire("focusout", { relatedTarget: new FakeEl("div") }),
    (rig: SwitcherRig) => rig.doc.fire("mousedown", { target: new FakeEl("div") }),
  ]) {
    const rig = createSwitcherRig([listRow({ id: "notes", path: "/Users/alex/notes" })]);
    await rig.switcher.onVaultLoaded("notes", []);
    await openSwitcher(rig);
    rig.setScrollTop(1400);
    rig.setCaretTop(0);

    close(rig);

    assert.equal(rig.popover().hidden, true, "浮层应已收起");
    assert.equal(rig.focusedEditor, 0, "不接管焦点的路径 MUST NOT 抢焦点");
    assert.deepEqual(rig.editor.calls, [], "这些路径 MUST NOT 读写阅读位置");
    assert.equal(rig.editor.scrollTop, 1400);
  }
});

test("浮层：点入口不收起（closer 排除入口），点浮层外收起（P2-5）", async () => {
  const rig = createSwitcherRig([listRow({ id: "notes", path: "/Users/alex/notes" })]);
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();
  assert.equal(rig.popover().hidden, false);

  // 入口是「开 → 关」的切换点：点它不该先收起再重开（那会闪一下 + 假翻 aria-expanded）
  rig.doc.fire("mousedown", { target: rig.entries[0] });
  assert.equal(rig.popover().hidden, false, "点入口不收起");

  // 点浮层与入口之外：收起
  rig.doc.fire("mousedown", { target: new FakeEl("div") });
  assert.equal(rig.popover().hidden, true);
});

test("listRow helper：摘要与列表行字段同源（tab_count / last_opened_at 直接来自契约）", () => {
  const now = 1_700_000_000_000;
  const row = listRow({ id: "notes", tab_count: 2, last_opened_at: now - 3 * 60_000 });
  assert.equal(summaryText(row.tab_count, row.last_opened_at, now, false), "2 个标签 · 3分钟前");
  assert.equal(row.available, true);
});

// ---------------------------------------------------------------------------
// 输入筛选（change list-filter，M199）
// ---------------------------------------------------------------------------
//
// 本层判的是 vault 侧的作用面（匹配哪个字段、谁参与筛选、谁不受影响、结果集与下标的映射），
// 匹配语义与查询状态本身在 tests/unit/list-filter.test.ts（两处共用的那一份实现）。

/** 输入一个查询（真实路径：写 value 再派发 input 事件，与浏览器一致）。 */
function typeQuery(rig: SwitcherRig, query: string): void {
  rig.input().value = query;
  rig.input().fire("input", {});
}

const FILTER_ROWS = (): VaultListEntry[] => [
  listRow({ id: "notes", path: "/Users/alex/notes", name: "notes" }),
  listRow({ id: "gone-vault", path: "/Volumes/ext/gone", name: "gone-vault", available: false }),
  listRow({ id: "sandbox", path: "/Users/alex/sandbox", name: "sandbox" }),
];

test("浮层筛选：显示名子串命中（非前缀）、失效行参与、输入不触发第二次拉取", async () => {
  const rig = createSwitcherRig(FILTER_ROWS());
  await rig.switcher.onVaultLoaded("notes", []); // 当前项 = notes
  rig.switcher.toggle();
  await flush();
  assert.equal(rig.listCalls, 1, "打开只拉一次");
  assert.equal(rig.popover().find("vault-row").length, 3);

  // 输入 "s"：中段/末段含 s 的行都命中（notes 的 s 在末尾、sandbox 的首字母也是 s），
  // 不含 s 的失效行 gone-vault 被筛掉 —— 子串而非前缀的区分点正在这里。
  typeQuery(rig, "s");
  assert.deepEqual(
    rig.popover().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "sandbox"],
    "结果集顺序与后端给出的顺序一致（前端不重排）",
  );
  assert.equal(rig.activeRowId(), "notes", "游标落在首条命中");

  // 摘要与路径不参与匹配：输入「没有打开过文件」（D101 的摘要文案）不命中任何行
  typeQuery(rig, "还没有打开过文件");
  assert.equal(rig.popover().find("vault-row").length, 0);

  // 失效行参与筛选（它是「重新定位…」的唯一入口，MUST NOT 被筛掉）
  typeQuery(rig, "gone");
  assert.deepEqual(rig.popover().find("vault-row").map((row) => row.dataset.vault), ["gone-vault"]);
  assert.equal(
    rig.activeRowId(),
    "gone-vault",
    "只剩失效行时游标在它上面（可用性不阻断可达性：Enter = 重新定位，Delete = 清理）",
  );

  // 多次输入只过滤本地数组：list() 仍只调过一次
  typeQuery(rig, "note");
  assert.equal(rig.listCalls, 1, "筛选 MUST NOT 触发第二次拉取");
});

test("浮层筛选：无命中保持浮层 + 一行提示，新增入口照常可用", async () => {
  const rig = createSwitcherRig(FILTER_ROWS());
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  typeQuery(rig, "zzz");
  assert.equal(rig.popover().hidden, false, "无命中 MUST NOT 收起浮层");
  assert.equal(rig.list().hidden, true, "列表让位给提示行");
  const empty = rig.popover().find("vault-empty")[0];
  assert.equal(empty.hidden, false);
  assert.equal(empty.textContent, NO_MATCH_TEXT(), "文案与 list-filter 的常量同源（deck D117）");
  // 分隔线与「新增 vault…」不受筛选影响：摆脱空结果的唯一入口必须还在
  assert.equal(rig.popover().find("vault-sep")[0].hidden, false);
  assert.equal(rig.popover().find("vault-add")[0].hidden, false);
  // 点击路径仍是既有链路（close(false) + requestAdd）
  rig.popover().find("vault-add")[0].fire("click");
  assert.equal(rig.added, 1);

  // 重开（空查询）→ 输入再清空：回全量，游标回到全量态起点（当前项）
  rig.switcher.toggle();
  await flush();
  typeQuery(rig, "zzz");
  assert.equal(rig.popover().find("vault-row").length, 0);
  typeQuery(rig, "");
  assert.deepEqual(
    rig.popover().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "gone-vault", "sandbox"],
  );
  assert.equal(rig.list().hidden, false);
  assert.equal(rig.popover().find("vault-empty")[0].hidden, true);
  assert.equal(rig.activeRowId(), "notes", "查询变回空时游标回到全量态起点（当前项）");
});

test("浮层筛选：当前项被筛掉不改当前 vault，关闭丢弃查询", async () => {
  const rig = createSwitcherRig(FILTER_ROWS());
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  typeQuery(rig, "sandbox");
  assert.equal(rig.popover().find("is-current").length, 0, "当前项被筛掉时结果集里没有当前项标记");
  assert.deepEqual(rig.switched, [], "被筛掉 MUST NOT 触发任何切换");
  assert.equal(rig.activeRowId(), "sandbox", "无当前项在结果集里时游标落首条命中");

  // Esc 一步关闭：查询随之丢弃（重开是空查询 + 全量）
  rig.popover().fire("keydown", keydownEvent("Escape"));
  assert.equal(rig.popover().hidden, true);
  assert.equal(rig.input().value, "", "关闭丢弃查询（输入框与匹配状态一起清）");
  rig.switcher.toggle();
  await flush();
  assert.equal(rig.input().value, "");
  assert.equal(rig.popover().find("vault-row").length, 3, "重开从全量开始");
  assert.equal(rig.activeRowId(), "notes", "重开的游标回到全量态起点（当前项）");
  assert.equal(rig.popover().find("is-current").length, 1, "当前项标记回来");
});

test("浮层筛选：重定位的占用判定仍看完整列表（siblings MUST NOT 变成结果集）", async () => {
  const rig = createSwitcherRig(FILTER_ROWS());
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  // 只筛出失效行，点击它发起重定位：siblings 必须是本次拉取的**完整列表**
  typeQuery(rig, "gone");
  rig.popover().find("vault-row")[0].fire("click");
  assert.deepEqual(rig.relocated.map((item) => item.row.id), ["gone-vault"]);
  assert.deepEqual(
    rig.relocated[0].siblings.map((row) => row.id),
    ["notes", "gone-vault", "sandbox"],
    "被筛掉的 vault 仍参与占用判定（收窄成结果集会让两个身份静默落到同一路径）",
  );
});

test("浮层筛选：组合期不刷新结果集（拼音串零命中的闪烁不发生）", async () => {
  const rig = createSwitcherRig(FILTER_ROWS());
  await rig.switcher.onVaultLoaded("notes", []);
  rig.switcher.toggle();
  await flush();

  rig.input().fire("compositionstart", {});
  rig.input().value = "an";
  rig.input().fire("input", { isComposing: true }); // 组合期的中间串
  assert.equal(rig.popover().find("vault-row").length, 3, "组合期不重算结果集");
  rig.input().value = "安装";
  rig.input().fire("compositionend", {});
  assert.equal(rig.popover().find("vault-row").length, 0, "组合结束后刷一次（此处零命中）");
  assert.equal(rig.popover().hidden, false, "零命中同样保持浮层打开");
});

// ---------------------------------------------------------------------------
// 列表移除与撤销（M646，change vault-and-session-removal）：行尾移除钮 / 行内两步确认 /
// 刷新后游标落点 / refresh 的关态 no-op。判定是纯 DOM 行为，用同一套假 DOM 直接驱动。
// ---------------------------------------------------------------------------

/** 三行：notes（当前）、gone-vault（失效）、sandbox（可用）。 */
const REMOVE_ROWS = (): VaultListEntry[] => [
  listRow({ id: "notes", path: "/Users/alex/notes", tab_count: 2, last_opened_at: Date.now() }),
  listRow({ id: "gone-vault", path: "/Volumes/gone", available: false, name: "gone-vault" }),
  listRow({ id: "sandbox", path: "/Users/alex/sandbox" }),
];

/** 打开浮层并把三行渲染出来。 */
async function openRemoveRig(rows: VaultListEntry[] = REMOVE_ROWS()) {
  const rig = createSwitcherRig(rows);
  await rig.switcher.onVaultLoaded("notes", []); // 当前项 = notes
  rig.switcher.toggle();
  await flush();
  return rig;
}

/** 某一行（按 vault id）的行壳：`.vault-row-wrap` 里带该 dataset 的切换钮的父级。 */
function rowWrap(rig: { list(): FakeEl }, id: string): FakeEl {
  const index = rig
    .list()
    .find("vault-row-wrap")
    .findIndex((wrap) => wrap.find("vault-row").some((row) => row.dataset.vault === id));
  assert.ok(index >= 0, `列表里没有 ${id} 这一行`);
  return rig.list().find("vault-row-wrap")[index];
}

/** 当前处于确认态的那一行行壳：确认态把切换钮换成了确认句 + 两个钮，按切换钮找不到它。 */
function confirmWrap(rig: { list(): FakeEl }): FakeEl {
  const wrap = rig
    .list()
    .find("vault-row-wrap")
    .find((el) => el.find("vault-row-confirm").length > 0);
  assert.ok(wrap !== undefined, "没有处于确认态的行");
  return wrap;
}

test("移除钮：每行一枚、当前项没有（spec「当前项没有移除入口」），失效行同样有", async () => {
  const rig = await openRemoveRig();
  const wraps = rig.list().find("vault-row-wrap");
  assert.equal(wraps.length, 3, "一行一个行壳（切换钮与移除钮是兄弟）");
  assert.equal(rig.list().find("vault-row-del").length, 2, "三行里只有当前项没有移除钮");
  assert.equal(rowWrap(rig, "notes").find("vault-row-del").length, 0, "当前项 MUST NOT 有移除钮");
  assert.ok(rowWrap(rig, "sandbox").find("vault-row-del").length === 1, "可用行有移除钮");
  assert.ok(
    rowWrap(rig, "gone-vault").find("vault-row-del").length === 1,
    "失效行也要能清理（它是本能力的主用例）",
  );
  // 读屏名点名这一行的显示名（`×` 是图形、不成词）
  assert.equal(
    rowWrap(rig, "sandbox").find("vault-row-del")[0].getAttribute("aria-label"),
    "从列表移除 sandbox",
  );
  // 切换钮仍是 option，且 dataset 落在切换钮上（浮层的游标 / 重定位都靠它）
  const switchButton = rowWrap(rig, "sandbox").find("vault-row")[0];
  assert.equal(switchButton.getAttribute("role"), "option");
  assert.equal(switchButton.dataset.vault, "sandbox");
});

test("确认态：点 × 换成「确认句 + 移除 + 取消」，取消逐字还原且不请求移除", async () => {
  const rig = await openRemoveRig();
  const wrap = rowWrap(rig, "sandbox");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });

  // 确认句点名显示名，并写明盘上数据不受影响
  assert.deepEqual(
    wrap.find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「sandbox」？磁盘上的目录与文件不受影响。"],
  );
  assert.deepEqual(
    wrap.find("vault-row-confirm-yes").map((el) => el.textContent),
    ["移除"],
  );
  assert.deepEqual(
    wrap.find("vault-row-confirm-no").map((el) => el.textContent),
    ["取消"], // D136 复用
  );
  assert.equal(wrap.find("vault-row").length, 0, "确认态里切换钮不在 DOM 上");

  wrap.find("vault-row-confirm-no")[0].fire("click", { stopPropagation: () => {} });
  assert.deepEqual(rig.removed, [], "取消 MUST NOT 发移除请求");
  assert.equal(wrap.find("vault-row").length, 1, "取消逐字还原该行");
  assert.equal(wrap.find("vault-row-del").length, 1, "移除钮一起回来");
  assert.equal(wrap.find("vault-row-confirm").length, 0, "确认态撤下");
  assert.equal(rig.listCalls, 1, "取消不重拉列表（列表没变，重拉只会闪一下）");
});

test("确认态：确认只发一次请求，重拉列表且该行消失（不就地改本地列表）", async () => {
  const rig = await openRemoveRig();
  const wrap = rowWrap(rig, "sandbox");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  const yes = wrap.find("vault-row-confirm-yes")[0];
  yes.fire("click", { stopPropagation: () => {} });
  // 双击 / 连点：第二次点击落在已 disabled 的钮上，不该排出第二个删除
  yes.fire("click", { stopPropagation: () => {} });
  await flush();

  assert.deepEqual(rig.removed.map((row) => row.id), ["sandbox"], "一次确认只发一次移除请求");
  assert.equal(rig.listCalls, 2, "成功后 MUST 重新拉取列表（打开时 1 次 + 刷新 1 次）");
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "gone-vault"],
    "被移除的行从列表消失（数据来自重新拉取，不是本地删改）",
  );
  assert.equal(rig.popover().hidden, false, "移除后浮层保持打开");
});

test("确认态唯一：指针先后对两行点 × 只留一处确认，后进入的替换前一份、提交只有一次", async () => {
  const rig = await openRemoveRig();

  // 先对失效行点 ×（它也是可清理的行）
  rowWrap(rig, "gone-vault").find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  assert.deepEqual(
    rig.popover().find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「gone-vault」？磁盘上的目录与文件不受影响。"],
  );

  // 再对 sandbox 点 ×：先前那份确认先撤掉——屏幕上永远只有一处确认
  rowWrap(rig, "sandbox").find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  assert.equal(rig.popover().find("vault-row-confirm").length, 1, "确认态唯一");
  assert.deepEqual(
    rig.popover().find("vault-row-confirm").map((el) => el.textContent),
    ["从列表移除「sandbox」？磁盘上的目录与文件不受影响。"],
  );
  assert.equal(rowWrap(rig, "gone-vault").find("vault-row").length, 1, "先前那行逐字还原");
  assert.equal(rowWrap(rig, "gone-vault").find("vault-row-del").length, 1, "移除钮一起回来");
  assert.deepEqual(rig.removed, [], "替换不产生任何移除请求");

  // 只有一处「移除」可点：提交一次，只移除 sandbox，gone-vault 仍在列表里
  confirmWrap(rig).find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();
  assert.deepEqual(rig.removed.map((row) => row.id), ["sandbox"]);
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "gone-vault"],
    "先前替换掉的确认行 MUST NOT 被删",
  );
  assert.equal(rig.popover().find("vault-row-confirm").length, 0);
});

test("确认失败：行还原、不重拉列表（提示由装配层给）", async () => {
  const rig = await openRemoveRig();
  rig.removeFails = true;
  const wrap = rowWrap(rig, "sandbox");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();

  assert.deepEqual(rig.removed.map((row) => row.id), ["sandbox"]);
  assert.equal(rig.listCalls, 1, "失败不重拉列表");
  assert.equal(wrap.find("vault-row").length, 1, "失败把该行还原（MUST NOT 假装已移除）");
  assert.equal(wrap.find("vault-row-del").length, 1);
  assert.equal(rig.popover().find("vault-row").length, 3, "列表里三行都还在");
});

test("刷新后的游标：落在原下标那一行（被移除行下方的行上移到该位置）", async () => {
  const rig = await openRemoveRig();
  // 游标先移到 sandbox（↓↓：notes → gone-vault → sandbox）
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "sandbox");

  // 指针移除 gone-vault（游标在它下面）：游标仍应是 sandbox
  const wrap = rowWrap(rig, "gone-vault");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();
  assert.equal(rig.activeRowId(), "sandbox", "移除上面的行不挪动游标");
});

test("刷新后的游标：移除游标那一行时落在上移进来的那一行（不回到当前项）", async () => {
  const rows = [
    listRow({ id: "notes", path: "/Users/alex/notes" }),
    listRow({ id: "alpha", path: "/Users/alex/alpha" }),
    listRow({ id: "beta", path: "/Users/alex/beta" }),
  ];
  const rig = await openRemoveRig(rows);
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "alpha");

  const wrap = rowWrap(rig, "alpha");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "beta"],
  );
  assert.equal(
    rig.activeRowId(),
    "beta",
    "原下标位置那一行（beta 上移到 alpha 的位置），不跳回当前项",
  );
});

test("确认态：Enter 既不触发移除也不切走确认行（该行已移出键盘游标空间）", async () => {
  // reviewer r1 P2 的不变量：确认态的行若仍留在 `this.rows` 里，Enter 会按游标请求**切换**
  //（用户以为在确认，却整窗换了一个 vault）。`suspendRow` 就是这条不变量本身——把这里的
  // 断言当回归钉子：去掉 suspend 后本用例必须红。
  const rig = await openRemoveRig();
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  rig.popover().fire("keydown", keydownEvent("ArrowDown"));
  assert.equal(rig.activeRowId(), "sandbox", "游标先落在 sandbox 这一行");

  const wrap = rowWrap(rig, "sandbox");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  assert.equal(rig.activeRowId(), undefined, "确认态的行离开键盘游标空间（is-active 撤下）");

  rig.popover().fire("keydown", keydownEvent("Enter"));
  await flush();
  assert.deepEqual(rig.removed, [], "确认态下 Enter MUST NOT 触发移除");
  assert.deepEqual(rig.switched, [], "确认态下 Enter MUST NOT 请求切换");
  assert.equal(rig.popover().hidden, false, "浮层不因这次 Enter 收起");
});

test("刷新保持查询串与筛选状态（重拉不 reset 筛选）", async () => {
  const rig = await openRemoveRig();
  const input = rig.input();
  input.value = "s";
  input.fire("input", {});
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "sandbox"],
    "只留下含 s 的行（notes / sandbox）",
  );

  const wrap = rowWrap(rig, "sandbox");
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();
  assert.equal(input.value, "s", "查询串不变");
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes"],
    "刷新后仍按同一条查询筛选",
  );
});

test("refresh()：浮层关着是 no-op（不拉列表），开着按同一份口径重拉", async () => {
  const rig = await openRemoveRig();
  rig.switcher.toggle(); // 收起
  rig.switcher.refresh();
  await flush();
  assert.equal(rig.listCalls, 1, "关着时 refresh 不拉列表（下次打开本来就会重拉）");

  rig.switcher.toggle();
  await flush();
  assert.equal(rig.listCalls, 2, "打开时照常拉取");
  rig.dropRow("sandbox"); // 模拟撤销之外的注册表变化（撤销由装配层在 refresh 前写完）
  rig.switcher.refresh();
  await flush();
  assert.equal(rig.listCalls, 3, "开着时 refresh 重拉");
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes", "gone-vault"],
    "列表按重新拉取的结果重建",
  );
});

// ---------------------------------------------------------------------------
// 浮层在自身重建中的存续性（M668）：不变量级属性测试
//
// 条款（openspec/changes/vault-and-session-removal「vault 移除」）：浮层**自身发起**的行重建
//（确认态进入 / 取消还原 / 确认后的重拉 / 撤销后的 refresh）MUST NOT 改变浮层的开闭状态，
// 焦点 MUST 留在浮层内——撤销提示与随后的再次移除因此始终可触达。
//
// 反例形态（M667 真机场景 226 现场）：确认移除后浮层整个收起，撤销行不可达，随后两次点击
// 全落空。成因不是 `requestRemove`（它不收起浮层），而是重建把持焦节点从 DOM 上换掉了：
// 浏览器把焦点送回 body 并派发 focusout，浮层的「焦点离开即收起」把它读成用户意图。
//
// 输入分布（条款引用分布、不引用那一个案例）：
//   - 持焦节点：浮层内任一可聚焦件（真机点击会把焦点落在钮上；筛选输入框、× 钮、确认 / 取消钮）
//   - 重建触发：进入确认态、取消还原、确认成功后重拉、确认失败还原、浮层开着时的 refresh
//   - 被移除行的位置：中间行 / 末行 / 失效行（失效行是可清理的主用例）
// ---------------------------------------------------------------------------

/** 四行：notes（当前）、alpha、beta、gone-vault（失效）。移除任一非当前行都该满足条款。 */
const FOCUS_ROWS = (): VaultListEntry[] => [
  listRow({ id: "notes", path: "/Users/alex/notes" }),
  listRow({ id: "alpha", path: "/Users/alex/alpha" }),
  listRow({ id: "beta", path: "/Users/alex/beta" }),
  listRow({ id: "gone-vault", path: "/Volumes/gone", available: false, name: "gone-vault" }),
];

/** 条款的两条终态：浮层还开着，焦点还在浮层里（任一可聚焦件，不锚定某一个元素）。 */
function assertOpenWithFocus(rig: SwitcherRig, where: string): void {
  assert.equal(rig.popover().hidden, false, `${where}：浮层 MUST 保持打开（被自身重建收起了）`);
  const active = rig.doc.activeElement();
  assert.ok(active !== null, `${where}：文档里必须有一个持焦元素`);
  assert.ok(
    active !== null && rig.popover().contains(active),
    `${where}：焦点 MUST 留在浮层内——持焦节点被重建移除后浏览器把焦点送回了 body`,
  );
}

test("属性：确认移除不改变浮层的开闭与焦点归属（持焦节点 × 被移除行）", async () => {
  // 每个用例两段焦点：点 × 之前、点「移除」之前（真机点 × 不夺焦，第二段的持焦节点是
  // 第一段那个控件被换下 DOM 之后浏览器给出的落点，或用户自己按 Tab 走到的确认钮）。
  const holders = [
    {
      label: "行尾移除钮",
      beforeConfirm: (rig: SwitcherRig, wrap: FakeEl) => wrap.find("vault-row-del")[0].focus(),
      beforeYes: () => {}, // × 被换下后焦点由浮层自己接回输入框（第一段的重建已经验过）
    },
    {
      label: "确认「移除」钮",
      beforeConfirm: () => {},
      beforeYes: (rig: SwitcherRig, wrap: FakeEl) => wrap.find("vault-row-confirm-yes")[0].focus(),
    },
    {
      label: "确认「取消」钮",
      beforeConfirm: () => {},
      beforeYes: (rig: SwitcherRig, wrap: FakeEl) => wrap.find("vault-row-confirm-no")[0].focus(),
    },
  ];

  for (const rowId of ["alpha", "beta", "gone-vault"]) {
    for (const holder of holders) {
      const where = `移除 ${rowId} / 持焦：${holder.label}`;
      const rig = await openRemoveRig(FOCUS_ROWS());
      const wrap = rowWrap(rig, rowId);
      holder.beforeConfirm(rig, wrap);
      wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
      // 进入确认态后焦点仍按用例设定（持焦节点可能是刚被换下 DOM 的 ×，那正是本条要覆盖的形态）。
      holder.beforeYes(rig, wrap);
      wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
      await flush();

      assertOpenWithFocus(rig, where);
      assert.deepEqual(
        rig.list().find("vault-row").map((row) => row.dataset.vault),
        ["notes", "alpha", "beta", "gone-vault"].filter((id) => id !== rowId),
        `${where}：列表按重新拉取的结果重建（被移除行消失，其余行在）`,
      );
      // 浮层仍可交互——再次移除另一行仍然点得进确认态（M667 级联红的第三点）。
      // 撤销提示的可触达性由装配层的 toast 承担（提示在浮层外，点它按既有规则收起浮层）；
      // 本条只钉「浮层自己的重建没把浮层关掉」这个前提。
      const other = rowId === "beta" ? "alpha" : "beta";
      const otherWrap = rowWrap(rig, other);
      otherWrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
      assert.equal(
        otherWrap.find("vault-row-confirm").length,
        1,
        `${where}：浮层仍可操作——再次移除另一行照常进入确认态`,
      );
    }
  }
});

test("属性：取消还原 / 确认失败 / 浮层开着时的 refresh 都不改变浮层的开闭与焦点归属", async () => {
  // 取消：持焦节点是被换下 DOM 的「取消」钮，还原动作再换一次行壳。
  {
    const rig = await openRemoveRig(FOCUS_ROWS());
    const wrap = rowWrap(rig, "alpha");
    wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
    wrap.find("vault-row-confirm-no")[0].focus();
    wrap.find("vault-row-confirm-no")[0].fire("click", { stopPropagation: () => {} });
    assertOpenWithFocus(rig, "取消还原");
    assert.equal(rowWrap(rig, "alpha").find("vault-row").length, 1, "取消后该行逐字还原");
  }

  // 确认失败：行还原 + 装配层提示，浮层不收起。
  {
    const rig = await openRemoveRig(FOCUS_ROWS());
    rig.removeFails = true;
    const wrap = rowWrap(rig, "beta");
    wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
    wrap.find("vault-row-confirm-yes")[0].focus();
    wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
    await flush();
    assertOpenWithFocus(rig, "确认失败还原");
    assert.equal(rowWrap(rig, "beta").find("vault-row").length, 1, "失败后该行还原");
  }

  // refresh()：装配层在浮层开着时刷新列表（`VaultSwitcherHandle` 的公开口径），整份重建不得
  // 收起浮层、也不得把焦点送出浮层。（撤销那条链路上点提示本身属于「点浮层外」，会先按既有
  // 规则收起浮层——那是另一条规则，本条只钉 refresh 自己的重建。）
  {
    const rig = await openRemoveRig(FOCUS_ROWS());
    rowWrap(rig, "alpha").find("vault-row")[0].focus();
    rig.switcher.refresh();
    await flush();
    assertOpenWithFocus(rig, "浮层开着时的 refresh");
    assert.equal(rig.list().find("vault-row").length, 4, "刷新后四行都在（注册表写回后重拉）");
  }
});

test("属性：移除最后一个可移除行后列表仍有当前项，浮层与焦点照旧", async () => {
  const rig = await openRemoveRig(FOCUS_ROWS());
  for (const rowId of ["alpha", "beta", "gone-vault"]) {
    const wrap = rowWrap(rig, rowId);
    wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
    wrap.find("vault-row-confirm-yes")[0].focus();
    wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
    await flush();
    assertOpenWithFocus(rig, `逐个清空到 ${rowId}`);
  }
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    ["notes"],
    "只剩当前项：它不可移除，列表不会空",
  );
  // 只剩当前项时浮层仍可用：输入筛选照常走同一份重建路径。
  rig.input().value = "note";
  rig.input().fire("input", {});
  assertOpenWithFocus(rig, "清空后的输入筛选");
});

// ---------------------------------------------------------------------------
// 行级活动标记（change extend-harness-activity-across-vaults-nov23 tasks 1.3 / 5.x）
//
// 判据都在行 DOM 上：`span.vault-row-activity` 是否存在、`data-activity` 取什么、行切换钮的
// `title` 是什么。与标题栏钮共用同一份 store（替身按后端根路径键控）——本层不测 store 的
// 转移规则（那是 `harness-vault-activity.test.ts` 的职责），只测渲染与就地更新。
// ---------------------------------------------------------------------------

/** 三行：当前项 A、非当前 B / C（路径即活动记录的键）。 */
const ACTIVITY_ROWS = (): VaultListEntry[] => [
  listRow({ id: "act-a", path: "/tmp/lumir-act-a", name: "act-a" }),
  listRow({ id: "act-b", path: "/tmp/lumir-act-b", name: "act-b" }),
  listRow({ id: "act-c", path: "/tmp/lumir-act-c", name: "act-c" }),
];

async function openActivityRig(): Promise<SwitcherRig> {
  const rig = createSwitcherRig(ACTIVITY_ROWS());
  rig.switcher.onVaultLoaded("act-a", []);
  rig.switcher.toggle();
  await flush();
  return rig;
}

/** 行切换钮（按 vault id）。 */
function activityRow(rig: SwitcherRig, id: string): FakeEl {
  const row = rig.list().find("vault-row").find((el) => el.dataset.vault === id);
  assert.ok(row !== undefined, `找不到行 ${id}`);
  return row;
}

test("行标记：只有非当前且有状态的行建节点；空闲 / 当前行不建、不设 title", async () => {
  const rig = await openActivityRig();
  // 空闲：三行都没有标记节点、没有 title（零新增像素）。
  for (const id of ["act-a", "act-b", "act-c"]) {
    assert.equal(activityRow(rig, id).find("vault-row-activity").length, 0, `${id} 空闲无标记`);
    assert.equal(activityRow(rig, id).title, "", `${id} 空闲不设 title`);
  }

  // B 在途：只有 B 建标记，且是空心环档；title 是「名字 · 处理中」。
  rig.setActivity("/tmp/lumir-act-b", { phase: "running", unread: null });
  const marker = activityRow(rig, "act-b").find("vault-row-activity");
  assert.equal(marker.length, 1);
  assert.equal(marker[0].dataset.activity, "inflight");
  assert.equal(marker[0].textContent, "", "标记不得有文本（不新增行内文本）");
  assert.equal(marker[0].getAttribute("aria-hidden"), "true", "标记不进入可访问名");
  assert.equal(activityRow(rig, "act-b").title, "act-b · 处理中");
  assert.equal(activityRow(rig, "act-a").find("vault-row-activity").length, 0, "当前行不重复呈现");

  // 当前行即便有状态也不建（当前 vault 的信号由标题栏钮承载）。
  rig.setActivity("/tmp/lumir-act-a", { phase: "idle", unread: "reply" });
  assert.equal(activityRow(rig, "act-a").find("vault-row-activity").length, 0, "当前行永不建标记");
  assert.equal(activityRow(rig, "act-a").title, "", "当前行不设 title");
});

test("行标记：未读两档的形状取值与 title 文案（回复 / 失败），空闲再清掉", async () => {
  const rig = await openActivityRig();
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: "reply" });
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity")[0].dataset.activity, "reply");
  assert.equal(activityRow(rig, "act-b").title, "act-b · 有新的回复");

  rig.setActivity("/tmp/lumir-act-c", { phase: "idle", unread: "failure" });
  assert.equal(activityRow(rig, "act-c").find("vault-row-activity")[0].dataset.activity, "failure");
  assert.equal(activityRow(rig, "act-c").title, "act-c · 有失败结果");

  // 回到空闲：节点移除、title 清掉（不残留可见标记）。
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: null });
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity").length, 0);
  assert.equal(activityRow(rig, "act-b").title, "");
});

test("行标记：浮层打开期间就地更新，不触发第二次拉取、不重排、游标不变", async () => {
  const rig = await openActivityRig();
  const before = rig.list().find("vault-row").map((row) => row.dataset.vault);
  const activeBefore = rig.activeRowId();
  const callsBefore = rig.listCalls;

  rig.setActivity("/tmp/lumir-act-c", { phase: "running", unread: null });
  assert.equal(rig.listCalls, callsBefore, "活动跃迁 MUST NOT 重新拉取列表");
  assert.deepEqual(
    rig.list().find("vault-row").map((row) => row.dataset.vault),
    before,
    "行序不变",
  );
  assert.equal(rig.activeRowId(), activeBefore, "游标不变");
  assert.equal(activityRow(rig, "act-c").find("vault-row-activity").length, 1, "标记就地出现");

  // 同一行在浮层内由在途转未读：节点复用、取值更新（不重建行）。
  const node = activityRow(rig, "act-c").find("vault-row-activity")[0];
  rig.setActivity("/tmp/lumir-act-c", { phase: "idle", unread: "reply" });
  assert.equal(activityRow(rig, "act-c").find("vault-row-activity")[0], node, "标记节点就地更新");
  assert.equal(node.dataset.activity, "reply");
});

test("行标记：浮层关闭时不做 DOM 工作；重开按当前记录重建", async () => {
  const rig = await openActivityRig();
  rig.switcher.toggle(); // 浮层开着：再 toggle 一次即收起（handle 不暴露 close）
  // 记录在关闭期间变化：不建任何浮层外节点（行 DOM 已随浮层隐藏）。
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: "reply" });
  assert.equal(rig.popover().hidden, true, "浮层保持关闭");
  rig.switcher.toggle();
  await flush();
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity")[0].dataset.activity, "reply", "重开按记录重建");
});

test("行标记：失效行不显示标记（不可切换的行没有活动可言）", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "act-a", path: "/tmp/lumir-act-a", name: "act-a" }),
    listRow({ id: "act-x", path: "/tmp/lumir-act-x", name: "act-x", available: false }),
  ]);
  rig.switcher.onVaultLoaded("act-a", []);
  rig.setActivity("/tmp/lumir-act-x", { phase: "idle", unread: "failure" });
  rig.switcher.toggle();
  await flush();
  assert.equal(activityRow(rig, "act-x").find("vault-row-activity").length, 0);
});

test("行标记：旧拼写路径查不到记录 ⇒ 无标记（fail-closed），且不影响当前项的钮状态", async () => {
  const rig = createSwitcherRig([
    listRow({ id: "act-a", path: "/tmp/lumir-act-a", name: "act-a" }),
    // 注册表原值：尾部多一个斜杠（旧拼写）——与事件键逐字不同。
    listRow({ id: "act-old", path: "/tmp/lumir-act-old/", name: "act-old" }),
  ]);
  rig.switcher.onVaultLoaded("act-a", []);
  // 记录键是规范化根（不带尾斜杠）。
  rig.setActivity("/tmp/lumir-act-old", { phase: "idle", unread: "reply" });
  rig.switcher.toggle();
  await flush();
  assert.equal(activityRow(rig, "act-old").find("vault-row-activity").length, 0, "对不上就无标记");
  assert.equal(activityRow(rig, "act-old").title, "");
  // 当前项的标题栏状态（由同一份 store 承载）不因旧拼写被清——本层只判行 DOM：
  // 当前行不建节点这一条对旧拼写同样成立。
  assert.equal(activityRow(rig, "act-a").find("vault-row-activity").length, 0);
});

test("行标记：显式移除后行与标记随列表消失；无行记录不产生可见标记（无 retain）", async () => {
  const rig = await openActivityRig();
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: "reply" });
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity").length, 1);

  // 显式移除（后端删注册项）：行消失，标记随之消失；记录本身由装配层 drop（不在本层）。
  const wrap = rig.list().find("vault-row-wrap")[1];
  wrap.find("vault-row-del")[0].fire("click", { stopPropagation: () => {} });
  wrap.find("vault-row-confirm-yes")[0].fire("click", { stopPropagation: () => {} });
  await flush();
  assert.equal(rig.list().find("vault-row").some((row) => row.dataset.vault === "act-b"), false);

  // 注册表里还有一条无行可显示的记录（C 被后端删了但记录还在）：重开列表不产生标记。
  rig.switcher.toggle(); // 浮层开着：再 toggle 一次即收起
  rig.dropRow("act-c");
  rig.setActivity("/tmp/lumir-act-c", { phase: "idle", unread: "failure" });
  rig.switcher.toggle();
  await flush();
  assert.equal(rig.list().find("vault-row-activity").length, 0, "无行记录不得变成任何可见标记");
});

test("行标记：当前项变化立即刷新（程序化切 vault 不关浮层时不留残影，D4）", async () => {
  const rig = await openActivityRig();
  // 浮层开着时 B 有未读、A 是当前项。
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: "reply" });
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity").length, 1);
  assert.equal(activityRow(rig, "act-b").title, "act-b · 有新的回复");

  // 程序化切到 B（`ensureCronVault` 等路径不关浮层）：当前项一变，B 的行标记与 title
  // MUST 立即消失（当前行由标题栏钮承载，D4），A 行按自己的记录重新呈现。
  rig.setActivity("/tmp/lumir-act-a", { phase: "idle", unread: "failure" });
  rig.switcher.onVaultLoaded("act-b", []);
  await flush();
  assert.equal(activityRow(rig, "act-b").find("vault-row-activity").length, 0, "新当前行不留标记");
  assert.equal(activityRow(rig, "act-b").title, "", "新当前行不留 title");
  assert.equal(activityRow(rig, "act-a").find("vault-row-activity")[0].dataset.activity, "failure");
  assert.equal(activityRow(rig, "act-a").title, "act-a · 有失败结果");
});

test("行标记：语言切换重绘行 title（浮层保持打开时状态词跟随语言）", async () => {
  const rig = await openActivityRig();
  rig.setActivity("/tmp/lumir-act-b", { phase: "idle", unread: "reply" });
  rig.setActivity("/tmp/lumir-act-c", { phase: "running", unread: null });
  assert.equal(activityRow(rig, "act-b").title, "act-b · 有新的回复");

  try {
    setLanguageRoot(() => ({ lang: "en" }));
    runRelabels();
    await flush();
    assert.equal(activityRow(rig, "act-b").title, "act-b · New reply", "D871 的英文档"  );
    assert.equal(activityRow(rig, "act-c").title, "act-c · Working", "D870 的英文档");
    assert.equal(activityRow(rig, "act-b").find("vault-row-activity")[0].dataset.activity, "reply", "形状不随语言变");
  } finally {
    setLanguageRoot(() => ({ lang: "zh-Hans" }));
    runRelabels();
  }
  assert.equal(activityRow(rig, "act-b").title, "act-b · 有新的回复", "切回中文档");
});
