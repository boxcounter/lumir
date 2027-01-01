import { expect, test, type Page } from "@playwright/test";
import { externalReads, invokes, stubTauri, type VaultFixture } from "./tauri-stub";
import { expectCurrentDocContains } from "./current-doc";
// Guards: openspec:quick-open/快速打开的唤起与输入面
// Guards: openspec:quick-open/输入解析——路径优先与行号后缀
// Guards: openspec:quick-open/候选列表与匹配语义
// Guards: openspec:quick-open/结果区与 Enter 的判决同源（直接打开行）
// Guards: openspec:quick-open/打开落点与行跳转
// Guards: openspec:quick-open/vault 外文本文件的只读打开
// Guards: openspec:quick-open/输入面内的全选（⌘A）

// 按路径快速打开（M655，change quick-open-file-oct23）的**可见行为**回归。
//
// 为什么要有这个场景：
//   1. **真机套件判不到候选集合与浮层形态**：AX 不给元素计数、也不暴露浮层的 ARIA 归属，
//      而「输入即筛」「游标落在首条命中」恰恰只能逐条读 DOM。
//   2. **行号落点**要读真 CM view 的选区（`cmTile.root.view`，与 m281 / list-filter 同口径）
//      ——「浮层关了就算过」会把「落错行」判成绿。
//   3. **CL-1**（浮层关闭不得改变阅读位置）只有真 DOM 的滚动读数能钉住。
//   4. **vault 外只读**的两个可见标记（标签页的「只读」后缀、modeline 的「vault 外 · 只读」）
//      与「⌘S 无落点」（没有任何写类 invoke）是真机场景读不到/容易被误判的形态。
//
// 判据纪律（REVIEW.md「断言等价于子串」条）：候选集合用**逐条文本**断言（不是计数），落点用
// 光标行号断言，只读用「文档逐字节不变 + invoke 清单里没有写类命令」两条一起判。
//
// 本场景不覆盖（如实登记）：解析次序的矩阵（整串优先 / 畸形后缀 / 大小写折叠 / 探测兜底）在
// `tests/unit/quick-open.test.ts`；外部读取的 Rust 侧拒绝路径在 `cargo test`；真机 WKWebView
// 下 ⌘P 是否被 webview 截获、粘贴与手感的判定在真机套件 230 的三组场景
// （`scripts/acceptance/scenarios/230a-path-forms.md` / `230b-lazy-and-external-readonly.md` /
// `230c-restart-and-focus-scopes.md`）。

const PLAN_DOC = "# Plan\n\nPLAN-MARKER\n";
const SPEC_DOC = "# Spec\n\nSPEC-MARKER\n";
const APP_DOC = "# Vault plan\n\nAPP-MARKER\n";

/** 200 行文档：第 120 行有一个只在落点后才进视口的标记。 */
const LONG_LINE_TEXT = "LR-655-L120-TARGET";
const LONG_LINES: string[] = ["# Long", ""];
while (LONG_LINES.length < 200) LONG_LINES.push(`第 ${LONG_LINES.length + 1} 行：快速打开落点的填充内容。`);
LONG_LINES[119] = LONG_LINE_TEXT;
const LONG_DOC = `${LONG_LINES.join("\n")}\n`;
/** 文档总行数（末尾换行会多出一个空行——越界钳制的判据要用这个真实读数）。 */
const LONG_TOTAL_LINES = LONG_LINES.length + 1;

const EXTERNAL_PATH = "/tmp/lumir-verify/draft.md";
const EXTERNAL_DOC = "# Draft\n\nEXTERNAL-655-MARKER\n";

/** 20 行的 vault 外文档：第 12 行有标记（`path:12` 的 Enter 直接打开与落点判据用它）。 */
const EXTERNAL_LONG_PATH = "/tmp/lumir-verify/long-draft.md";
const EXTERNAL_LONG_LINES: string[] = ["# Long draft", ""];
while (EXTERNAL_LONG_LINES.length < 20) {
  EXTERNAL_LONG_LINES.push(`外部第 ${EXTERNAL_LONG_LINES.length + 1} 行：落点判据的填充内容。`);
}
EXTERNAL_LONG_LINES[11] = "EXTERNAL-LINE-12-MARKER";
const EXTERNAL_LONG_DOC = `${EXTERNAL_LONG_LINES.join("\n")}\n`;

/** 折叠等值多命中的现场（`A.MD` 同时命中 `A.md` / `a.md`）。 */
const A_DOC = "# Upper\n\nA-UPPER-MARKER\n";
const A_LOWER_DOC = "# Lower\n\nA-LOWER-MARKER\n";

/** 索引外的惰性文件：只在 `files` 里（可打开），**不在** `entries`（不进 `vaultFilePaths`）。 */
const LAZY_PATH = ".local/notes.md";
const LAZY_DOC = "# Lazy\n\nLAZY-700-MARKER\n";

const VAULT: VaultFixture = {
  root: "/v",
  entries: [
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "apps", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/plan.md", kind: "file", size: PLAN_DOC.length, mtime_ms: 0 },
    { path: "notes/spec.md", kind: "file", size: SPEC_DOC.length, mtime_ms: 0 },
    { path: "apps/plan.json", kind: "file", size: APP_DOC.length, mtime_ms: 0 },
    { path: "long.md", kind: "file", size: LONG_DOC.length, mtime_ms: 0 },
    { path: "A.md", kind: "file", size: A_DOC.length, mtime_ms: 0 },
    { path: "a.md", kind: "file", size: A_LOWER_DOC.length, mtime_ms: 0 },
  ],
  files: {
    "notes/plan.md": PLAN_DOC,
    "notes/spec.md": SPEC_DOC,
    "apps/plan.json": APP_DOC,
    "long.md": LONG_DOC,
    "A.md": A_DOC,
    "a.md": A_LOWER_DOC,
    // 惰性：文件在盘上、可读，但装载枚举不列出它（真后端由 ignore 规则产生同一形态）。
    [LAZY_PATH]: LAZY_DOC,
  },
  externalFiles: {
    [EXTERNAL_PATH]: EXTERNAL_DOC,
    [EXTERNAL_LONG_PATH]: EXTERNAL_LONG_DOC,
  },
  links: {},
};

/** 候选上限的现场：一个名为 `bulk` 的精确路径文件 + 300 条路径含 `bulk` 的真实候选。 */
const BULK_DOC = "# Bulk\n\nBULK-700-MARKER\n";
const BULK_ENTRIES: unknown[] = [
  { path: "bulk", kind: "file", size: BULK_DOC.length, mtime_ms: 0 },
  { path: "bulk-index", kind: "dir", size: 0, mtime_ms: 0 },
];
const BULK_FILES: Record<string, string> = { bulk: BULK_DOC };
for (let i = 0; i < 300; i += 1) {
  const path = `bulk-index/entry-${String(i).padStart(3, "0")}.md`;
  BULK_ENTRIES.push({ path, kind: "file", size: BULK_DOC.length, mtime_ms: 0 });
  BULK_FILES[path] = BULK_DOC;
}
const BULK: VaultFixture = { root: "/v", entries: BULK_ENTRIES, files: BULK_FILES, links: {} };

/**
 * 给桩补一条 `fs_paths_exist` 路由（M700）：惰性文件的「存在探测」在真后端由忽略规则产生，
 * 而 chromium 桩没有这条命令（未路由 = `unknown_command`，被 resolver 按不存在处置）。
 * 这里在页面里包一层 invoke，让 probe 按 `present` 回答；`delayMs` 用来造「迟到结果」。
 */
async function stubPathsExist(page: Page, present: string[], delayMs = 0): Promise<void> {
  await page.evaluate(
    ({ present, delayMs }) => {
      const internals = (
        window as unknown as {
          __TAURI_INTERNALS__: { invoke: (...args: any[]) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      internals.invoke = async (cmd: string, args?: { paths?: string[] }, ...rest: unknown[]) => {
        if (cmd !== "fs_paths_exist") return inner(cmd, args, ...rest);
        const paths = args?.paths ?? [];
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        return paths.filter((path) => present.includes(path));
      };
    },
    { present, delayMs },
  );
}

/** 真 CM view 的读数：光标行号 + 滚动位置 + 文档正文。 */
function editorFacts(page: Page): Promise<{ line: number; scrollTop: number; text: string; readOnly: boolean }> {
  return page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } })
      .cmTile.root.view;
    return {
      line: view.state.doc.lineAt(view.state.selection.main.head).number,
      scrollTop: Math.round(view.scrollDOM.scrollTop),
      text: view.state.doc.toString(),
      readOnly: view.state.readOnly === true && view.contentDOM.getAttribute("contenteditable") === "false",
    };
  });
}

async function focusIsEditor(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active instanceof Element && active.classList.contains("cm-content");
  });
}

async function openQuickOpen(page: Page): Promise<void> {
  // 就绪门：文件树渲染出第一条行 = vault 装载完成。⌘P 的绑定在启动装配末尾才接好，在此
  // 之前按键会静默无效（弹层停在 hidden）——新用例不再各自复制一条 expandDir 前置。
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
}

/** 展开一个目录行（嵌套文件的 `.ft-row[title]` 是完整相对路径，但父目录未展开时不在 DOM 里）。
 *  展开态由行末的 `.ft-caret.is-open` 表达；这里直接等**子行**出现——那才是后续断言的前提。 */
async function expandDir(page: Page, dir: string, child: string): Promise<void> {
  await page.locator(`.ft-row[title="${dir}"]`).click();
  await expect(page.locator(`.ft-row[title="${child}"]`)).toBeVisible();
}

// ---------------------------------------------------------------------------
// 1）唤起、空态、候选、Enter 打开
// ---------------------------------------------------------------------------

test("⌘P：空态不列全量、输入即筛（完整路径子串）、Enter 打开新标签并把焦点交还编辑器", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expandDir(page, "notes", "notes/plan.md");

  await page.keyboard.press("Meta+p");
  const popover = page.locator(".lumir-qo");
  const input = page.locator(".lumir-qo-input");
  const list = page.locator(".lumir-qo-list");
  const items = page.locator(".lumir-qo-item");
  const hint = page.locator(".lumir-qo-hint");
  await expect(popover).toBeVisible();
  // 焦点在输入框（不是列表）；ARIA 组合框语义与 `aria-activedescendant` 的落点
  expect(await page.evaluate(() => document.activeElement?.className)).toContain("lumir-qo-input");
  await expect(input).toHaveAttribute("role", "combobox");
  await expect(input).toHaveAttribute("aria-controls", "lumir-qo-list");
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(list).toHaveAttribute("role", "listbox");
  await expect(list).not.toHaveAttribute("aria-activedescendant", /.+/);
  // 空查询：不列全量（列表隐藏），提示行给用法
  await expect(items).toHaveCount(0);
  await expect(list).toBeHidden();
  await expect(hint).toHaveText("输入路径或文件名；可加 :12 这样的行号后缀");

  // 输入即筛：匹配对象是**完整相对路径**（`plan` 命中 notes/plan.md 与 apps/plan.json）
  await page.keyboard.type("plan");
  await expect(items).toHaveText(["notes/plan.md", "apps/plan.json"]);
  await expect(hint).toHaveText("命中 2 条");
  const active = page.locator(".lumir-qo-item.is-active");
  await expect(active).toHaveText("notes/plan.md");
  const activeId = await active.getAttribute("id");
  await expect(input).toHaveAttribute("aria-activedescendant", activeId as string);

  // 路径片段 + 目录语境：`notes/` 解析到已存在的目录，候选收窄为它的直接子级（本 fixture
  // 的两条都是直接子级）；Enter 的既有行为不回归——游标在候选上就一次打开
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("notes/");
  await expect(items).toHaveText(["notes/plan.md", "notes/spec.md"]);
  await page.keyboard.press("ArrowDown");
  await expect(active).toHaveText("notes/spec.md");
  await page.keyboard.press("Enter");
  await expect(popover).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["spec.md"]);
  await expect(page.locator(".cm-content")).toContainText("SPEC-MARKER");
  // 焦点交还编辑器（随后键入的字符落进文档，MUST NOT 出现「按键无人接收」）
  await expect.poll(() => focusIsEditor(page)).toBe(true);

  // 前台会话切换（⌘1）⇒ 浮层收起且不打开任何文件（输入串指向切换前那一刻的上下文）
  await openQuickOpen(page);
  await page.keyboard.type("plan");
  await page.keyboard.press("Meta+1");
  await expect(popover).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveCount(1);
  await expect(page.locator(".cm-content")).toContainText("SPEC-MARKER");
});

// ---------------------------------------------------------------------------
// 1b）点击候选与键盘同一落点
// ---------------------------------------------------------------------------

test("点击候选打开：与键盘同一行、不夺焦（mousedown preventDefault）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expandDir(page, "notes", "notes/plan.md");

  await openQuickOpen(page);
  await page.keyboard.type("plan");
  const items = page.locator(".lumir-qo-item");
  await expect(items).toHaveText(["notes/plan.md", "apps/plan.json"]);
  await items.nth(1).click();
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.json"]);
  await expect(page.locator(".cm-content")).toContainText("APP-MARKER");
});

test("非目录查询：↓ 后一次 Enter 打开游标候选（目录语境之外的 Enter 行为不回归）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("plan");
  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "apps/plan.json"]);
  // 普通查询的判决在探测落地前是未定的：那段时间没有游标位置（change
  // quick-open-active-target）。落地为「找不到」后游标回到首行，从这里按 ↓ 才是第二条。
  await expect(page.locator(".lumir-qo-item.is-active")).toHaveText("notes/plan.md");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".lumir-qo-item.is-active")).toHaveText("apps/plan.json");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.json"]);
  await expect(page.locator(".cm-content")).toContainText("APP-MARKER");
});

// ---------------------------------------------------------------------------
// 2）path:line 落点与 CL-1（关闭不改变阅读位置）
// ---------------------------------------------------------------------------

test("粘贴 path:行 一次落行；越界钳制到末行；Esc 收起后阅读位置逐值不变（CL-1）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="long.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("快速打开落点的填充内容");

  // 先在文档里滚到中部，记下阅读位置（CL-1 的基线）
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } })
      .cmTile.root.view;
    view.scrollDOM.scrollTop = 400;
  });
  await page.waitForTimeout(100);
  const before = await editorFacts(page);
  expect(before.scrollTop).toBeGreaterThan(0);

  // ⌘P → Esc：收起且阅读位置逐值不变（CL-1；交还焦点的写回落在 CM 的测量周期上，用 poll 等它）
  await openQuickOpen(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect
    .poll(() => editorFacts(page).then((facts) => facts.scrollTop))
    .toBe(before.scrollTop);
  const afterClose = await editorFacts(page);
  expect(afterClose.line).toBe(before.line);
  expect(afterClose.text).toBe(before.text);

  // 粘贴 `long.md:120` → Enter：文件**不重开**（已在标签里），光标落到第 120 行、该行进视口
  await openQuickOpen(page);
  await page.keyboard.type("long.md:120");
  // 候选按**剥掉合法后缀**后的路径筛（`:120` 不参与匹配）
  await expect(page.locator(".lumir-qo-item")).toHaveText(["long.md"]);
  // 等异步探测补帧后，精确路径也不生成 direct action 伪候选；唯一 option 是真实文件。
  await page.waitForTimeout(200);
  const longCandidate = page.locator(".lumir-qo-item");
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(longCandidate).toHaveClass(/is-active/);
  await expect(longCandidate).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".lumir-qo-input")).toHaveAttribute(
    "aria-activedescendant",
    await longCandidate.getAttribute("id") ?? "",
  );
  await expect(page.getByText("第 120 行", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect.poll(() => editorFacts(page).then((facts) => facts.line)).toBe(120);
  const landed = await editorFacts(page);
  expect(landed.text).toBe(LONG_DOC); // 落点只动选区与视口：文档逐字节不变
  await expect.poll(() => editorFacts(page).then((facts) => facts.scrollTop)).not.toBe(before.scrollTop);

  // 越界行号静默钳制到末行（不报错、不提示）
  await openQuickOpen(page);
  await page.keyboard.type("long.md:9999");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect.poll(() => editorFacts(page).then((facts) => facts.line)).toBe(LONG_TOTAL_LINES);
});

// ---------------------------------------------------------------------------
// 3）vault 外只读：标记、只读面、⌘S 无落点、去重
// ---------------------------------------------------------------------------

test("vault 外绝对路径只读打开：标签与 modeline 的只读标记、⌘S 无 invoke、同路径不产生第二个标签", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expandDir(page, "notes", "notes/plan.md");

  await openQuickOpen(page);
  await page.keyboard.type(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();

  // 标签页（M660 #7，Alex 2026-10-24：「现在 TAB 上显示 read-only，但区分度不够，是否有其他
  // 图像化表达，比如 TAB 上能改为一个小图标」）：可见文字只剩文件名，只读态改由**锁形图标**
  // 表达（`.tab-readonly`，细线 SVG、aria-hidden——它不参与可访问名）；悬停提示仍是**完整绝对
  // 路径**；读屏名仍是 D579 的「{名称}（vault 外只读）」，语义零损失。
  // 旧的可见文字后缀（D578「· 只读」）随本改动退场：可见侧不再有「只读」二字。
  const tab = page.locator(".tab-open").filter({ hasText: "draft.md" });
  await expect(tab.locator(".tab-name")).toHaveText("draft.md");
  await expect(tab).not.toContainText("只读");
  const lock = tab.locator(".tab-readonly");
  await expect(lock).toHaveCount(1);
  await expect(lock).toHaveAttribute("aria-hidden", "true");
  await expect(lock.locator("svg")).toHaveCount(1);
  await expect(tab).toHaveAttribute(
    "title",
    `${EXTERNAL_PATH} — 文件不在当前 vault，因此只读`,
  );
  await expect(tab).toHaveAttribute("aria-label", "draft.md（vault 外只读）");
  // 负向对照：vault 内标签不得带这枚图标（判据是 `session.external`，不是「所有标签」）。
  // 开一个 vault 内文件看一眼再关掉——用例末尾按「标签总数 1」判去重，这里不能留残局。
  // ⌘-点击新开标签（change improve-file-open-harness-affordance-nov26 起普通点击会就地替换
  // 当前标签——draft.md 的外只读标签必须留着，末尾按标签总数 1 判去重）。
  await page.locator('.ft-row[title="notes/plan.md"]').click({ modifiers: ["Meta"] });
  const vaultTab = page.locator(".tab").filter({ hasText: "plan.md" });
  await expect(vaultTab.locator(".tab-readonly")).toHaveCount(0);
  await vaultTab.locator(".tab-close").click();
  await page.locator(".tab-open").filter({ hasText: "draft.md" }).click();

  // modeline 右段不追加「vault 外 · 只读」；当前文件（选中态标签的 data-path）是完整绝对路径
  await expect(page.locator(".modeline-meta")).not.toContainText("vault 外 · 只读");
  await expectCurrentDocContains(page, "draft.md");
  await expectCurrentDocContains(page, "tmp");

  // 结构性只读：视图层拒收输入（contenteditable 摘掉 + state.readOnly），正文逐字节不变
  const facts = await editorFacts(page);
  expect(facts.text).toBe(EXTERNAL_DOC);
  expect(facts.readOnly).toBe(true);
  await page.locator(".cm-content").click();
  await page.keyboard.type("SHOULD-NOT-LAND");
  expect(await editorFacts(page).then((next) => next.text)).toBe(EXTERNAL_DOC);

  // 「不生效**并给一次性提示**」（D2 追加裁决 ③ / D584）：第一次键入就给一句说明，
  // 同一会话里继续键入不重复（每会话一次——去重按会话对象记，见 src/editor.ts 的探针）
  const hint = page.locator(".lumir-toast").filter({ hasText: "vault 外的文件以只读方式打开" });
  await expect(hint).toHaveCount(1);
  await page.keyboard.type("AGAIN");
  await expect(hint).toHaveCount(1);
  await expect(page.locator(".lumir-toast")).toHaveCount(1, { timeout: 2000 });

  // ⌘S 无落点：没有任何写类 invoke，也不出现保存失败提示
  const before = await invokes(page);
  await page.keyboard.press("Meta+s");
  await page.waitForTimeout(150);
  const after = await invokes(page);
  expect(after.slice(before.length)).not.toContain("document_save");
  // 提示条此刻若还在场，只能是上面那条只读说明——MUST NOT 混进「尚未可保存」一类保存失败文案
  await expect(page.locator(".lumir-toast").filter({ hasText: "尚未可保存" })).toHaveCount(0);

  // 同一绝对路径再次打开 = 切到既有标签（不重读、不产生第二个标签）
  await openQuickOpen(page);
  await page.keyboard.type(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveCount(1);
  expect(await externalReads(page)).toEqual([EXTERNAL_PATH]);
});

// ---------------------------------------------------------------------------
// 4）失败面与无 vault
// ---------------------------------------------------------------------------

test("vault 外路径不存在：不显示 direct action，Enter 后按找不到处置、浮层保持打开", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expandDir(page, "notes", "notes/plan.md");

  await openQuickOpen(page);
  await page.keyboard.type("/tmp/lumir-verify/nope.md");
  // 可打开判决只保留通用帮助；Enter 的直接打开能力不再需要一条伪候选来提示。
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByText("按 Enter 只读打开 /tmp/lumir-verify/nope.md", { exact: true })).toHaveCount(0);
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("输入路径或文件名；可加 :12 这样的行号后缀");
  await page.keyboard.press("Enter");
  const popover = page.locator(".lumir-qo");
  await expect(popover).toBeVisible();
  await expect(page.locator(".lumir-qo-input")).toHaveValue("/tmp/lumir-verify/nope.md");
  await expect(page.locator(".lumir-qo-hint")).toHaveText("找不到：/tmp/lumir-verify/nope.md");
  // 不产生任何标签、也不落盘任何东西
  await expect(page.locator(".tab-open")).toHaveCount(0);
});

test("未装载 vault：⌘P 只给一句人话提示，不打开空浮层", async ({ page }) => {
  await stubTauri(page, null, { lastVault: "/mock/missing-vault" });
  await page.goto("/");
  // 就绪门：空态主界面的「打开 vault」入口在场（不拿 .editor-notice 当就绪信号——它在
  // 本步之前是隐藏的，等它可见等于把被测行为写进前置条件）
  await expect(page.getByRole("button", { name: "打开 vault" })).toBeVisible();

  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".editor-notice")).toHaveText("还没有打开 vault，无法按路径打开文件");
});

// ---------------------------------------------------------------------------
// 5）结果区与 Enter 同源：direct action 不是列表候选
//
// 判据纪律：所有 option 必须逐条对应真实文件或目录；`.lumir-qo-direct`、动作文案与独立落点
// 标记均不得出现。相同输入仍必须经 Enter 打开精确路径，避免把「删行」误实现成「删能力」。
// ---------------------------------------------------------------------------

test("vault 外绝对路径：无 direct action、无伪游标，Enter 仍只读打开", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expandDir(page, "notes", "notes/plan.md");

  await openQuickOpen(page);
  await page.keyboard.type(EXTERNAL_PATH);
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByText(`按 Enter 只读打开 ${EXTERNAL_PATH}`, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-list")).toBeHidden();
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
  await expect(page.locator(".lumir-qo-input")).not.toHaveAttribute("aria-activedescendant", /.+/);

  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["draft.md"]);
  await expect(page.locator(".modeline-meta")).not.toContainText("vault 外 · 只读");
  expect(await editorFacts(page).then((facts) => facts.readOnly)).toBe(true);
});

test("vault 外路径带行号：不显示动作行或伪候选落点标记，Enter 仍落到第 12 行", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type(`${EXTERNAL_LONG_PATH}:12`);

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByText(`按 Enter 只读打开 ${EXTERNAL_LONG_PATH}`, { exact: true })).toHaveCount(0);
  await expect(page.getByText("第 12 行", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect.poll(() => editorFacts(page).then((facts) => facts.line)).toBe(12);
  const facts = await editorFacts(page);
  expect(facts.text).toBe(EXTERNAL_LONG_DOC);
  expect(facts.readOnly).toBe(true);
});

test("索引内相对路径：唯一 option 是真实文件且默认持游标，Enter 直接打开精确路径", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("notes/plan.md");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveText(["notes/plan.md"]);
  const candidate = page.locator(".lumir-qo-item");
  await expect(candidate).toHaveClass(/is-active/);
  await expect(candidate).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".lumir-qo-input")).toHaveAttribute(
    "aria-activedescendant",
    await candidate.getAttribute("id") ?? "",
  );
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("命中 1 条");

  // 已默认在真实候选上；向上钳制时不得再进入 direct action 伪候选。
  await page.keyboard.press("ArrowUp");
  await expect(candidate).toHaveClass(/is-active/);
  await expect(page.getByRole("option")).toHaveText(["notes/plan.md"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.md"]);
});

test("折叠等值唯一命中：不显示 direct action，Enter 仍打开索引里的规范路径", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("NOTES/PLAN.md");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByText("按 Enter 打开 notes/plan.md", { exact: true })).toHaveCount(0);
  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.md"]);
  await expect(page.locator(".cm-content")).toContainText("PLAN-MARKER");
});

test("精确路径有多条真实候选：第一次 ↓ 直接到第二条，Enter 打开游标候选", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("A.md");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveText(["A.md", "a.md"]);
  await expect(page.locator(".lumir-qo-item.is-active")).toHaveText("A.md");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".lumir-qo-item.is-active")).toHaveText("a.md");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["a.md"]);
  await expect(page.locator(".cm-content")).toContainText("A-LOWER-MARKER");
});

test("折叠多命中：第一次 Enter 只揭示候选（不猜），↑↓ 后第二次 Enter 打开游标行", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("A.MD");

  await expect(page.locator(".lumir-qo-item")).toHaveText(["A.md", "a.md"]);
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await page.keyboard.press("Enter");
  // 第一段：浮层不收起、没有打开任何文件，提示说明为什么
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("匹配到多个文件，用 ↑↓ 选择后按 Enter 打开");
  await expect(page.locator(".tab-open")).toHaveCount(0);
  // 第二段：游标移到第二条后 Enter 打开它
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".lumir-qo-item.is-active")).toHaveText("a.md");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["a.md"]);
  await expect(page.locator(".cm-content")).toContainText("A-LOWER-MARKER");
});

test("目录输入：无 direct action，第一次 Enter 只给「是目录」原因，第二次打开游标候选", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("notes");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "notes/spec.md"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("notes 是目录，不能打开");
  await expect(page.locator(".tab-open")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.md"]);
});

test("索引外的惰性文件：探测命中不生成 direct action，Enter 仍直接打开", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await stubPathsExist(page, [LAZY_PATH]);
  await openQuickOpen(page);
  await page.keyboard.type(LAZY_PATH);

  // 等探测补帧完成后仍不插入伪候选；可打开判决只保留通用帮助，不抢先否认直接打开能力。
  await page.waitForTimeout(200);
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByText(`按 Enter 打开 ${LAZY_PATH}`, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["notes.md"]);
  await expect(page.locator(".cm-content")).toContainText("LAZY-700-MARKER");

  // vault 内绝对路径收敛成同一个相对路径（与相对路径同一份解析），同样不产生动作行。
  await openQuickOpen(page);
  await page.keyboard.type(`/v/${LAZY_PATH}`);
  await page.waitForTimeout(200);
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.getByRole("option")).toHaveCount(0);
});

test("探测迟到：旧结果不得覆盖新输入（去抖 + 请求序号）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  // 400ms 后才回的探测：留出「输入已改、结果在路上」的窗口
  await stubPathsExist(page, [LAZY_PATH], 400);
  await openQuickOpen(page);
  await page.keyboard.type(LAZY_PATH);
  // 等去抖（120ms）过去，探测已在途；此时把输入换成另一条
  await page.waitForTimeout(180);
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("notes/");

  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "notes/spec.md"]);
  // 迟到结果（`.local/notes.md` 存在）不得画到新输入上
  await page.waitForTimeout(600);
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "notes/spec.md"]);
});

test("真负例：没有匹配的条目在场、没有 direct action；Enter 后仍「找不到」且不打开", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("notes/nope.md");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-empty")).toBeVisible();
  await expect(page.locator(".lumir-qo-empty")).toHaveText("没有匹配的条目");
  await expect(page.locator(".lumir-qo-item")).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("找不到：notes/nope.md");
  await expect(page.locator(".tab-open")).toHaveCount(0);
  // Enter 的判决是终态：补帧（同一输入的探测缓存）MUST NOT 把提示覆盖回用法行
  await page.waitForTimeout(300);
  await expect(page.locator(".lumir-qo-hint")).toHaveText("找不到：notes/nope.md");
});

test("候选上限：只渲染 100 条真实候选并显示总数，游标从首条起不越第 100 条", async ({ page }) => {
  await stubTauri(page, BULK);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("bulk");

  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-item")).toHaveCount(100);
  await expect(page.locator(".lumir-qo-item").first()).toHaveClass(/is-active/);
  await expect(page.locator(".lumir-qo-hint")).toHaveText("命中 301 条，只显示前 100 条");

  // 游标从首条真实候选一路往下压到底：夹在最后一条候选上，MUST NOT 越过第 100 条
  await page.evaluate(() => {
    const input = document.querySelector(".lumir-qo-input") as HTMLInputElement;
    for (let i = 0; i < 120; i += 1) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    }
  });
  const last = page.locator(".lumir-qo-item").last();
  await expect(last).toHaveClass(/is-active/);
  // 候选从 `bulk` 自己开始（它也是路径子串命中），第 100 条因此是 entry-098：
  // 游标夹在渲染出的最后一条上，MUST NOT 越过第 100 条。
  await expect(last).toHaveText("bulk-index/entry-098.md");
});

// ---------------------------------------------------------------------------
// 6）⌘A 全选输入框（change fix-quick-open-select-all-directory-children-nov21）
//
// 判据纪律：真实按键的选区读数是「用户可见行为」；合成 keydown 的 defaultPrevented 是
// 「有没有一层显式接管」的结构判据——合成事件没有原生默认行为，只有浮层自己的处理器会
// preventDefault（REVIEW.md「断言等价于子串」条：先确认修前这条判据确实红）。
// ---------------------------------------------------------------------------

test("⌘A：输入框内全选输入内容、替换键入不追加；编辑器内 ⌘A 的全选语义不回归", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="long.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("快速打开落点的填充内容");

  await openQuickOpen(page);
  const input = page.locator(".lumir-qo-input");
  await page.keyboard.type("plan");
  await expect(input).toHaveValue("plan");

  // 结构判据：浮层必须自己接管 ⌘A（修前没有任何一层 preventDefault ⇒ 这条红）
  const prevented = await page.evaluate(() => {
    const element = document.querySelector(".lumir-qo-input") as HTMLInputElement;
    const event = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);

  // 真实按键：选区覆盖整串（不是编辑器文档、不是候选列表）
  await page.keyboard.press("Meta+a");
  const selection = await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    return { start: field.selectionStart, end: field.selectionEnd, value: field.value };
  });
  expect(selection).toEqual({ start: 0, end: "plan".length, value: "plan" });

  // 全选后键入替换整串（追加形态会让 value 变成 `plannotes/`）
  await page.keyboard.type("notes/");
  await expect(input).toHaveValue("notes/");

  // 关闭浮层后，编辑器内的 ⌘A 仍是全选整篇（既有 editor.select-all 语义不被本改动改写）
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+a");
  const docSelection = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } })
      .cmTile.root.view;
    const selection = view.state.selection.main;
    return { from: selection.from, to: selection.to, length: view.state.doc.length };
  });
  expect(docSelection.from).toBe(0);
  expect(docSelection.to).toBe(docSelection.length);
});

test("组合期 ⌘A：输入面不消费、不改选区（组合期归输入法）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  const input = page.locator(".lumir-qo-input");
  await page.keyboard.type("abc");

  const result = await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    field.setSelectionRange(1, 2);
    const composing = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(composing);
    const legacy = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    // 旧口径的「输入法正在处理」信号：keyCode 229（isComposing 之外的第二条早退判据）
    Object.defineProperty(legacy, "keyCode", { value: 229 });
    field.dispatchEvent(legacy);
    return {
      composingPrevented: composing.defaultPrevented,
      legacyPrevented: legacy.defaultPrevented,
      start: field.selectionStart,
      end: field.selectionEnd,
      value: field.value,
    };
  });
  // 组合期不 preventDefault、不调用 select()：选区与输入串逐值不变
  expect(result).toEqual({
    composingPrevented: false,
    legacyPrevented: false,
    start: 1,
    end: 2,
    value: "abc",
  });
});

test("⌃A：输入面不消费（Emacs 行首 / 原生语义不被浮层截走）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  const input = page.locator(".lumir-qo-input");
  await page.keyboard.type("abc");

  const result = await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    field.setSelectionRange(1, 3);
    const event = new KeyboardEvent("keydown", {
      key: "a",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      value: field.value,
      start: field.selectionStart,
      end: field.selectionEnd,
    };
  });
  // 浮层只认 `Cmd-A`：Ctrl-A 不 preventDefault、不改输入串与选区（原生 / 键位层自己处置）
  expect(result).toEqual({ prevented: false, value: "abc", start: 1, end: 3 });
});

// ---------------------------------------------------------------------------
// 7）目录语境：候选收窄为直接子级（不混入深层后代 / 同前缀兄弟目录）
// ---------------------------------------------------------------------------

const DEEP_PLAN_DOC = "# Plan\n\nDEEP-DIRECT-PLAN\n";
const DEEP_SPEC_DOC = "# Spec\n\nDEEP-DIRECT-SPEC\n";
const DEEP_DESCENDANT_DOC = "# Deep\n\nDEEP-DESCENDANT\n";
const DEEP_NESTED_DOC = "# Nested\n\nNESTED-DESCENDANT\n";
const SIBLING_DOC = "# Sibling\n\nSIBLING-PREFIX\n";
const CN_MEETING_DOC = "# 会议\n\nCN-DIRECT-CHILD\n";
const CN_ARCHIVE_DOC = "# 归档\n\nCN-DEEP-DESCENDANT\n";
const CN_COPY_DOC = "# 副本\n\nCN-SIBLING-PREFIX\n";

/** 目录语境的现场：`notes` 有直接子级、深层后代与**同前缀的兄弟目录** `notes-extra`。 */
const DEEP_VAULT: VaultFixture = {
  root: "/v",
  entries: [
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/plan.md", kind: "file", size: DEEP_PLAN_DOC.length, mtime_ms: 0 },
    { path: "notes/spec.md", kind: "file", size: DEEP_SPEC_DOC.length, mtime_ms: 0 },
    { path: "notes/sub", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/sub/deep.md", kind: "file", size: DEEP_DESCENDANT_DOC.length, mtime_ms: 0 },
    { path: "notes/sub/nested", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/sub/nested/even-deeper.md", kind: "file", size: DEEP_NESTED_DOC.length, mtime_ms: 0 },
    { path: "notes-extra", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes-extra/note.md", kind: "file", size: SIBLING_DOC.length, mtime_ms: 0 },
    { path: "empty-dir", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "empty-dir/child", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "empty-dir/child/grand.md", kind: "file", size: DEEP_NESTED_DOC.length, mtime_ms: 0 },
    { path: "项目资料", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "项目资料/2026 年度", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "项目资料/2026 年度/会议记录", kind: "dir", size: 0, mtime_ms: 0 },
    {
      path: "项目资料/2026 年度/会议记录/第一次会议.md",
      kind: "file",
      size: CN_MEETING_DOC.length,
      mtime_ms: 0,
    },
    { path: "项目资料/2026 年度/会议记录/归档", kind: "dir", size: 0, mtime_ms: 0 },
    {
      path: "项目资料/2026 年度/会议记录/归档/旧会议.md",
      kind: "file",
      size: CN_ARCHIVE_DOC.length,
      mtime_ms: 0,
    },
    { path: "项目资料/2026 年度/会议记录-副本", kind: "dir", size: 0, mtime_ms: 0 },
    {
      path: "项目资料/2026 年度/会议记录-副本/草稿.md",
      kind: "file",
      size: CN_COPY_DOC.length,
      mtime_ms: 0,
    },
  ],
  files: {
    "notes/plan.md": DEEP_PLAN_DOC,
    "notes/spec.md": DEEP_SPEC_DOC,
    "notes/sub/deep.md": DEEP_DESCENDANT_DOC,
    "notes/sub/nested/even-deeper.md": DEEP_NESTED_DOC,
    "notes-extra/note.md": SIBLING_DOC,
    "empty-dir/child/grand.md": DEEP_NESTED_DOC,
    "项目资料/2026 年度/会议记录/第一次会议.md": CN_MEETING_DOC,
    "项目资料/2026 年度/会议记录/归档/旧会议.md": CN_ARCHIVE_DOC,
    "项目资料/2026 年度/会议记录-副本/草稿.md": CN_COPY_DOC,
  },
  links: {},
};

test("目录输入：候选只列一层文件与子目录，深层后代与同前缀兄弟目录不混入", async ({ page }) => {
  await stubTauri(page, DEEP_VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("notes");

  // 逐条文本断言（不是计数）：深层后代与 `notes-extra` 都是全路径子串匹配会混进来的形态
  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "notes/spec.md", "notes/sub/"]);
  await expect(page.locator(".lumir-qo-hint")).toHaveText("notes 是目录 · 直接子项 3 条");
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
});

test("尾斜杠目录：与裸目录同一份直接子级筛选；Enter 的既有候选打开行为不回归", async ({ page }) => {
  await stubTauri(page, DEEP_VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("notes/");

  await expect(page.locator(".lumir-qo-item")).toHaveText(["notes/plan.md", "notes/spec.md", "notes/sub/"]);
  await expect(page.locator(".lumir-qo-hint")).toHaveText("notes 是目录 · 直接子项 3 条");
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);

  // 尾斜杠只改筛选与提示，不改 Enter：游标候选一次打开（与改动前 `notes/` 的既有行为一致）
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".tab-open")).toHaveText(["plan.md"]);
  await expect(page.locator(".cm-content")).toContainText("DEEP-DIRECT-PLAN");
});

test("中文长路径目录：直接子级只列一层，深层与同前缀兄弟目录不混入", async ({ page }) => {
  await stubTauri(page, DEEP_VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  const dir = "项目资料/2026 年度/会议记录";
  await page.keyboard.type(dir);

  await expect(page.locator(".lumir-qo-item")).toHaveText([`${dir}/第一次会议.md`, `${dir}/归档/`]);
  await expect(page.locator(".lumir-qo-hint")).toHaveText(`${dir} 是目录 · 直接子项 2 条`);
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();

  // 尾斜杠同一语义（目录断言的另一种输入形态）
  await page.keyboard.press("Meta+a");
  await page.keyboard.type(`${dir}/`);
  await expect(page.locator(".lumir-qo-item")).toHaveText([`${dir}/第一次会议.md`, `${dir}/归档/`]);
  await expect(page.locator(".lumir-qo-hint")).toHaveText(`${dir} 是目录 · 直接子项 2 条`);
});

test("不存在的目录尾斜杠：目录缺失分态，不与普通搜索空态混淆", async ({ page }) => {
  await stubTauri(page, DEEP_VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("ghost/");

  await expect(page.locator(".lumir-qo-item")).toHaveCount(0);
  await expect(page.locator(".lumir-qo-empty")).toBeVisible();
  await expect(page.locator(".lumir-qo-empty")).toHaveText("目录不存在或不是目录：ghost");
  await expect(page.locator(".lumir-qo-hint")).toHaveText("输入路径或文件名；可加 :12 这样的行号后缀");
  await expect(page.getByText("目录不存在或不是目录：ghost", { exact: true })).toHaveCount(1);

  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("输入路径或文件名；可加 :12 这样的行号后缀");
  await expect(page.getByText("目录不存在或不是目录：ghost", { exact: true })).toHaveCount(1);
  await expect(page.locator(".tab-open")).toHaveCount(0);
});

test("目录只有直接子目录：深层文件不混入，接受子目录后才显示下一层", async ({ page }) => {
  await stubTauri(page, DEEP_VAULT);
  await page.goto("/");
  await openQuickOpen(page);
  await page.keyboard.type("empty-dir");

  await expect(page.locator(".lumir-qo-item")).toHaveText(["empty-dir/child/"]);
  await expect(page.locator(".lumir-qo-empty")).toBeHidden();
  await expect(page.locator(".lumir-qo-hint")).toHaveText("empty-dir 是目录 · 直接子项 1 条");
  await expect(page.locator(".lumir-qo-direct")).toHaveCount(0);
  await expect(page.locator('.lumir-qo-item[title="empty-dir/child/grand.md"]')).toHaveCount(0);

  await page.keyboard.press("Meta+a");
  await page.keyboard.type("empty-dir/");
  await expect(page.locator(".lumir-qo-hint")).toHaveText("empty-dir 是目录 · 直接子项 1 条");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeVisible();
  await expect(page.locator(".lumir-qo-input")).toHaveValue("empty-dir/child/");
  await expect(page.locator(".lumir-qo-item")).toHaveText(["empty-dir/child/grand.md"]);
  await expect(page.locator(".tab-open")).toHaveCount(0);
});
