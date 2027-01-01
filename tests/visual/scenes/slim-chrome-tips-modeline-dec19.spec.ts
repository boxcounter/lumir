import { expect, test, type Locator, type Page } from "@playwright/test";
import { COPY } from "../../../src/copy-data";
import { glyphForCommand } from "../../../src/key-glyphs";
import { configApplied, stubTauri, SYNTHETIC_PNG_BASE64, type VaultFixture } from "./tauri-stub";
import { providerEntry } from "./provider-config";
import { expectCurrentDoc, expectCurrentDocContains, expectNoCurrentDoc } from "./current-doc";
// Guards: openspec:pane-layout/无标签文档 pane 的空工作区
// Guards: openspec:first-run-onboarding/首启工作区初始构成
// Guards: openspec:harness/Harness 空态 tips 与显式新建会话焦点
// Guards: openspec:ui-design-system/应用骨架布局
// Guards: openspec:ui-design-system/产品名与版本号常显
// Guards: openspec:ui-design-system/行号指示钮
// Guards: openspec:ui-language/运行期语言切换与单一施加点
// Guards: openspec:ui-language/语言切换入口与指示钮
// Guards: openspec:keymap-commands/界面语言切换命令（view.language-cycle）
// Guards: openspec:settings/设置面板的形态、范围与阅读栏宽例外
// Guards: openspec:content-width/设置与 modeline 调宽入口
// Guards: openspec:harness/上下文注入与可见性
// Guards: openspec:harness/Harness composer、空态与运行提示排版

// change slim-chrome-tips-modeline-dec19（Alex 2026-12-19 节点 1 批准）的机器断言落点：
//   A. content pane 共享 tips 四条（第 4 条「查看快捷键」/ ⌘ /）；Harness 空态仍两条。
//   B. modeline 去语法 / 编码 / 语言钮，保留总行数与图片读数；窄窗顺序与无溢出。
//   C. 设置页「阅读」节界面语言设置项：即时生效、写回 [ui] language、不入 Draft / settings_apply。
//   D. Harness 上下文标签：可见文本去前缀；hover / 读屏名改成功能说明。
//   E. view.language-cycle 命令与默认 ⌘⇧L 保留；[keys] 重绑仍生效。
// 所有 fixture 均为合成内容；反向必红读数落
// .local/missions/slim-chrome-tips-modeline-dec19/mutations.md。

const DOC = "# Alpha\n\n正文一段。\n\n## Beta\n\n正文二段。";
const OTHER = "# Gamma\n\n另一份文档。\n";

const VAULT: VaultFixture = {
  entries: [
    { path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "other.md", kind: "file", size: OTHER.length, mtime_ms: 0 },
  ],
  files: { "doc.md": DOC, "other.md": OTHER },
  links: {},
};

const EMPTY_VAULT: VaultFixture = {
  root: "/mock/empty-vault",
  vault_id: "empty-vault",
  entries: [],
  files: {},
  config: { language: "en" },
};

const FIRST_RUN_VAULT: VaultFixture = {
  root: "/mock/first-run-vault",
  vault_id: "first-run-vault",
  entries: [{ path: "note.md", kind: "file", size: OTHER.length, mtime_ms: 1 }],
  files: { "note.md": OTHER },
  lastVault: null,
  config: { language: "en", line_numbers: "on" },
};

const TIP_ORDER = ["outline", "quick-open", "toggle-sidebar", "describe-bindings"];
const TIP_COPY = {
  en: {
    labels: ["Outline", "Quick open", "File tree", "View shortcuts"],
    descriptions: [
      COPY.D1092.en,
      COPY.D1111.en,
      COPY.D1353.en,
      COPY.D1367.en,
    ],
    tokens: [glyphForCommand("toc.toggle", true), glyphForCommand("app.quick-open", true), glyphForCommand("view.toggle-sidebar", true), glyphForCommand("app.describe-bindings", true)],
  },
  zh: {
    labels: ["大纲", "快速打开", "文件树", "查看快捷键"],
    descriptions: [
      COPY.D1092.zh,
      COPY.D1111.zh,
      COPY.D1353.zh,
      COPY.D1367.zh,
    ],
    tokens: [glyphForCommand("toc.toggle", true), glyphForCommand("app.quick-open", true), glyphForCommand("view.toggle-sidebar", true), glyphForCommand("app.describe-bindings", true)],
  },
} as const;

const FORBIDDEN_TIPS = [
  "Knowledge links",
  "Split pane",
  "Close pane",
  "知识链接",
  "拆分窗格",
  "关闭窗格",
  "Find in the current file",
  "Switch or add a vault",
  "Settings",
  "文件内查找",
  "切换或新增 vault",
  "设置",
  "press ⌘/ for all shortcuts",
];

const TIP_REGION = ".workspace-tips:not(.pane-empty-workspace):not(.workspace-tips-embedded)";

async function bootDoc(page: Page, path = "doc.md", extra: Partial<VaultFixture> = {}): Promise<void> {
  await stubTauri(page, { ...VAULT, ...extra });
  await page.goto("/");
  await page.locator(`.ft-row[title="${path}"]`).click();
  await expectCurrentDoc(page, path);
  await configApplied(page);
}

async function expectFourTips(surface: Locator, language: "en" | "zh"): Promise<void> {
  await expect(surface).toBeVisible();
  await expect(surface).toHaveAttribute("role", "region");
  const items = surface.locator(".workspace-tips-item");
  await expect(items).toHaveCount(4);
  const ids = await items.evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.tip ?? null));
  expect(ids).toEqual(TIP_ORDER);
  const copy = TIP_COPY[language];
  for (let index = 0; index < TIP_ORDER.length; index += 1) {
    const item = items.nth(index);
    await expect(item.locator(".workspace-tips-label")).toHaveText(copy.labels[index]);
    await expect(item.locator(".workspace-tips-description")).toHaveText(copy.descriptions[index]);
    await expect(item.locator(".workspace-tips-token")).toHaveText(copy.tokens[index]);
  }
  await expect(items.nth(3).locator(".workspace-tips-label")).toHaveText(language === "en" ? "View shortcuts" : "查看快捷键");
  await expect(items.nth(3).locator(".workspace-tips-token")).toHaveText(glyphForCommand("app.describe-bindings", true));
  await expect(surface.locator("button, input, textarea, [contenteditable='true']")).toHaveCount(0);
  const text = (await surface.textContent()) ?? "";
  for (const forbidden of FORBIDDEN_TIPS) {
    expect(text, `旧条目 / 通用提示不得回流：${forbidden}`).not.toContain(forbidden);
  }
  for (const oldId of ["wikilink", "split-pane", "close-pane"]) {
    await expect(surface.locator(`[data-tip="${oldId}"]`)).toHaveCount(0);
  }
}

// ── A. content pane 共享 tips 四条 ──────────────────────────────────────────

test("tips：首启、普通无 Tab、空 vault、双 pane 四处都恰好四条，顺序固定且第 4 条 ⌘ / 可开键位速查", async ({ page }) => {
  // 1) 普通无 Tab：打开后关掉最后一个标签。
  await bootDoc(page);
  await page.locator(".tab-close").click();
  const noTabSurface = page.locator(".editor-pane .pane-empty-workspace");
  await expectFourTips(noTabSurface, "zh");
  // 第 4 条是允许项（Lumir 自有命令 app.describe-bindings），按 ⌘/ 打开键位速查面板。
  await page.keyboard.press("Meta+/");
  await expect(page.locator(".lumir-bindings-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-bindings-panel")).toBeHidden();

  // 2) 空 vault。
  await stubTauri(page, EMPTY_VAULT);
  await page.goto("/");
  await expectFourTips(page.locator(".pane-empty-workspace"), "en");

  // 3) 双 pane：左 pane 有文档，右 pane 空工作区。
  await bootDoc(page, "doc.md", { config: { language: "en", keys: { F2: "pane.split" } } });
  await page.locator(".cm-content").click();
  await page.keyboard.press("F2");
  await expect(page.locator(".editor-pane")).toHaveCount(2);
  await expectFourTips(page.locator(".editor-pane").nth(1).locator(".pane-empty-workspace"), "en");

  // 4) 首启：与普通空态同一份内容。
  await stubTauri(page, FIRST_RUN_VAULT);
  await page.goto("/");
  const firstRunTips = page.locator(".editor-pane").first().locator(TIP_REGION);
  await expectFourTips(firstRunTips, "en");
  await expect(page.locator(".lumir-harness")).toBeVisible();
});

test("tips：Harness 空态是三条，context pane 四条不串到 Harness 变体", async ({ page }) => {
  await stubTauri(page, { ...EMPTY_VAULT, config: { language: "zh" } });
  await stubHarness(page);
  await page.goto("/");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  const empty = page.locator(".lumir-hp-empty");
  await expect(empty.locator(".workspace-tips-item")).toHaveCount(3);
  await expect(empty.locator(".workspace-tips-label")).toHaveText(["Harness 面板", "Harness 会话", "新建会话"]);
  await expect(page.locator(".pane-empty-workspace .workspace-tips-item")).toHaveCount(4);
});

// ── B. modeline：去语法 / 编码 / 语言钮，保留总行数与图片读数 ────────────────

test("modeline：无语言钮、meta 只显示总行数；右段顺序固定；520px 无溢出无遮挡", async ({ page }) => {
  await bootDoc(page);
  await expect(page.locator(".modeline-language")).toHaveCount(0);
  // `.modeline-language` 相关 CSS 选择器不再存在（不只是 DOM 匹配不到）。
  const legacyCss = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (rules: CSSRuleList): void => {
      for (const rule of Array.from(rules)) {
        const any = rule as CSSStyleRule & { cssRules?: CSSRuleList };
        if (any.selectorText !== undefined && any.selectorText.includes(".modeline-language")) out.push(any.selectorText);
        if (any.cssRules !== undefined) walk(any.cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
    return out;
  });
  expect(legacyCss).toEqual([]);
  await expect(page.locator(".modeline-meta")).toHaveText("7 行");
  await expect(page.locator(".modeline-meta")).not.toContainText("Markdown");
  await expect(page.locator(".modeline-meta")).not.toContainText("UTF-8");
  // DOM 相对顺序：meta → version（仅窄窗可见）→ cron 指示钮（无任务时隐藏，排在栏宽入口之前）
  // → content-width → line-numbers → theme。
  const childClasses = await page.locator(".modeline-right > *").evaluateAll((nodes) => nodes.map((node) => node.className));
  expect(childClasses).toEqual([
    // change add-external-change-marks-jan01：改动处数段常驻 DOM、无标记时 hidden（不进下面的在场项）。
    "modeline-changes",
    "modeline-meta",
    "modeline-version",
    "modeline-cron",
    "modeline-content-width",
    "modeline-line-numbers",
    "modeline-theme",
  ]);
  // 宽窗：版本号在标题栏，右段在场项按序为 meta → 栏宽 → 行号 → 主题。
  const visibleAt = () =>
    page.evaluate(() => {
      const right = document.querySelector(".modeline-right") as HTMLElement;
      return [...right.children]
        .filter((node) => {
          const el = node as HTMLElement;
          const rect = el.getBoundingClientRect();
          return !el.hidden && getComputedStyle(el).display !== "none" && rect.width > 0;
        })
        .map((node) => node.className);
    });
  expect(await visibleAt()).toEqual([
    "modeline-meta",
    "modeline-content-width",
    "modeline-line-numbers",
    "modeline-theme",
  ]);
  // 语言切换后 meta 英文列也只含总行数。
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".modeline-meta")).toHaveText("7 lines");
  await expect(page.locator(".modeline-meta")).not.toContainText("UTF-8");
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");

  // 窄窗 520px：版本号退到 modeline 总行数之后、栏宽入口之前，保留前导「 · 」；无溢出、无遮挡。
  await page.setViewportSize({ width: 520, height: 800 });
  await expect(page.locator(".modeline-version")).toBeVisible();
  await expect(page.locator(".modeline-version")).toHaveText(/^ · /);
  expect(await visibleAt()).toEqual([
    "modeline-meta",
    "modeline-version",
    "modeline-content-width",
    "modeline-line-numbers",
    "modeline-theme",
  ]);
  const layout = await page.evaluate(() => {
    const right = document.querySelector(".modeline-right") as HTMLElement;
    const boxes = [...right.children]
      .map((node) => node as HTMLElement)
      .filter((el) => !el.hidden && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: el.className, left: r.left, right: r.right };
      });
    const modeline = document.querySelector(".modeline") as HTMLElement;
    return { boxes, overflow: modeline.scrollWidth - modeline.clientWidth, rightEdge: window.innerWidth };
  });
  expect(layout.overflow).toBeLessThanOrEqual(0);
  for (let i = 1; i < layout.boxes.length; i += 1) {
    expect(layout.boxes[i].left, `${layout.boxes[i].cls} 压住了 ${layout.boxes[i - 1].cls}`).toBeGreaterThanOrEqual(
      layout.boxes[i - 1].right - 0.5,
    );
  }
  for (const box of layout.boxes) expect(box.right).toBeLessThanOrEqual(layout.rightEdge);

  // 三主题下 meta 颜色取 --text-3（无新色值）；行号钮 / 主题钮点击仍可用。
  await page.setViewportSize({ width: 1200, height: 800 });
  for (const theme of ["light", "dark", "eink"] as const) {
    const metaColor = await page.locator(".modeline-meta").evaluate((el) => getComputedStyle(el).color);
    const token = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--text-3)";
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(metaColor).toBe(token);
    await page.locator(".modeline-theme").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "light" ? "dark" : theme === "dark" ? "eink" : "light");
  }
  await page.locator(".modeline-line-numbers").click();
  await expect(page.locator(".modeline-line-numbers")).toHaveText("on");
  // 行号开关默认不绑键（change add-harness-new-session-key-jan01）：钮是默认入口，再点一次切回。
  await page.locator(".modeline-line-numbers").click();
  await expect(page.locator(".modeline-line-numbers")).toHaveText("off");
});

test("modeline：图片读数仍显示「图片 · 宽×高 · 文件大小」；vault 外只读会话无「vault 外 · 只读」后缀", async ({ page }) => {
  const IMAGE = "pic.png";
  const external = "/tmp/lumir-visual/slim-chrome-external.md";
  const externalDoc = "# 外部\n\n只读会话。\n";
  await stubTauri(page, {
    ...VAULT,
    entries: [...VAULT.entries!, { path: IMAGE, kind: "file", size: 69, mtime_ms: 0 }],
    files: { ...VAULT.files, [IMAGE]: "" },
    attachments: { [IMAGE]: SYNTHETIC_PNG_BASE64 },
    externalFiles: { [external]: externalDoc },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${IMAGE}"]`).click();
  await expect(page.locator(".image-viewer")).toBeVisible();
  await expect(page.locator(".modeline-meta")).toHaveText("图片 · 1×1 · 69 B");
  await expect(page.locator(".modeline-language")).toHaveCount(0);

  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
  await page.keyboard.type(external);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expectCurrentDocContains(page, "slim-chrome-external.md");
  await expect(page.locator(".modeline-meta")).not.toContainText("vault 外 · 只读");
  await expect(page.locator(".modeline-meta")).not.toContainText("只读");
  await expect(page.locator(".modeline-meta")).toHaveText(/^\d+ 行$/);
  await expect(page.locator(".tab-open .tab-readonly")).toHaveCount(1);
});

// ── C. 设置页「阅读」节界面语言设置项 ─────────────────────────────────────────

type Json = Record<string, unknown>;

function modelDraft(id: string, effort: boolean, vision: boolean, window: number): Json {
  return { id, effort, vision, window, valid: true, diagnostics: [], unknown_keys: [] };
}

function provider(id: string, preset: string): Json {
  const models = [modelDraft("k3-256k", true, true, 262144)];
  return {
    id,
    preset,
    raw_preset: preset,
    configured: true,
    status: "ok",
    api_key: { state: "set", hint: "3f9a" },
    models,
    model: "k3-256k",
    base_url: { kind: "absent" },
    wire_api: { kind: "absent" },
    effective: {
      official_base_url: "https://api.moonshot.cn/v1",
      base_url: "https://api.moonshot.cn/v1",
      wire_api: "responses",
      models,
    },
    references: { active: id === "kimi-work", session_naming: false, attachment_naming: false, review: false },
    unknown_keys: [],
  };
}

function namingTarget(providers: Json[], kind: "session" | "attachment"): Json {
  const activeId = (providers.find((item) => (item.references as Json).active === true)?.id as string | undefined) ?? null;
  const target = providers.find((item) => item.id === activeId) ?? null;
  const declared = ((target?.models as Json[] | undefined) ?? []).filter((row) => row.valid !== false);
  const effective = (target?.model as string | undefined) ?? (declared[0]?.id as string | undefined) ?? "";
  const modelOptions = declared.map((row) => ({ id: row.id, vision: row.vision === true, json_object: row.json_object === true, is_effective: row.id === effective }));
  const vision = modelOptions.find((row) => row.id === effective)?.vision === true;
  const eligible = target !== null && (kind === "session" ? effective !== "" : vision);
  return {
    override_provider: null,
    override_model: null,
    provider_options: providers.map((item) => ({ id: item.id, is_active: item.id === activeId, configured: true })),
    model_options: modelOptions,
    resolved: { provider: activeId, model: effective, follows_active: true, dangling: false, eligible, reason: eligible ? null : "no_model" },
  };
}

function settingsSnapshot(): Json {
  const providers = [provider("kimi-work", "kimi")];
  return {
    path: "/tmp/lumir-visual/config.json",
    file: { state: "valid" },
    revision: "rev-visual",
    providers,
    active: "kimi-work",
    active_explicit: true,
    automation: {
      auto_compact: { value: true, explicit: false },
      session_naming: { value: true, explicit: false },
      attachment_naming: { value: true, explicit: false },
      subagents: { value: true, explicit: false },
    },
    naming: { session: namingTarget(providers, "session"), attachment: namingTarget(providers, "attachment") },
    review: { override_provider: null, override_model: null, provider_options: [{ id: "kimi-work", is_active: true, configured: true }], model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }], resolved: { provider: "kimi-work", model: "k3-256k", follows_active: true, dangling: false, model_fallback: false, json_object: false, json_supported: true, reason: null } },
    capabilities: {
      presets: [{ preset: "kimi", official_base_url: "https://api.moonshot.cn/v1", supported_wire_apis: ["responses"], default_wire_api: "responses", requires_api_key: true }],
      provider_id_pattern: "^[a-z0-9][a-z0-9_-]{0,31}$",
      reserved_provider_ids: ["mock"],
      provider_order: ["kimi", "mock"],
      model_window_min: 1,
      model_window_max: 10_000_000,
      web_approval_options: ["allow_all", "ask"],
      web_backend_options: ["deepseek", "tavily"],
    },
    defaults: {
      auto_compact: true,
      session_naming_enabled: true,
      attachment_naming_enabled: true,
      subagents_enabled: true,
      model_window: 131072,
      web_access_enabled: true,
      web_access_approval: "allow_all",
      web_access_backend: "deepseek",
    },
    diagnostics: [],
    web_access: {
      enabled: { kind: "absent" },
      approval: { kind: "absent" },
      backend: { kind: "absent" },
      tavily_key: { state: "unset" },
      effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid" },
      invalid: null,
      provider: { provider: null, provider_id: null, status: "missing" },
      origins: [],
    },
  };
}

interface SettingsStubOptions {
  apply?: "applied" | "pending";
}

async function stubSettings(page: Page, options: SettingsStubOptions = {}): Promise<void> {
  await page.addInitScript((config: SettingsStubOptions & { snapshot: Json }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const original = internals.invoke;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "settings_get") return config.snapshot;
      if (cmd === "settings_apply") {
        const patches = (w.__settingsPatches as unknown[] | undefined) ?? [];
        patches.push(JSON.parse(JSON.stringify(args?.patch ?? null)));
        w.__settingsPatches = patches;
        if (config.apply === "pending") return new Promise(() => {});
        return { status: "applied", snapshot: config.snapshot, errors: [], warnings: [] };
      }
      return original(cmd, args);
    };
  }, { ...options, snapshot: settingsSnapshot() });
}

async function openSettings(page: Page, options: SettingsStubOptions = {}): Promise<void> {
  await stubTauri(page, VAULT);
  await stubSettings(page, options);
  await page.goto("/");
  await configApplied(page);
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
}

const uiWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { __uiValueWrites?: Array<{ key: string; value: unknown }> }).__uiValueWrites ?? []);

function fillTemplate(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
}

test("设置页界面语言：阅读节有 zh / en 两档；选择即生效、写回、不入草稿；面板文案即时重取、焦点留存", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openSettings(page);
  const select = page.locator("#lumir-settings-language");
  await expect(select).toBeVisible();
  await expect(page.locator('label[for="lumir-settings-language"]')).toHaveText("界面语言");
  await expect(page.locator("#lumir-settings-language-hint")).toHaveText("切换后立即生效，并写回配置文件。");
  await expect(select.locator("option")).toHaveText(["中文", "English"]);
  expect(await select.locator("option").evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value))).toEqual(["zh", "en"]);
  await expect(select).toHaveValue("zh");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  // Alex 2026-12-19：下拉框按内容宽度显示，不占满整行。
  const selectGeom = await select.evaluate((el) => {
    const field = el.closest(".lumir-set-language") as HTMLElement;
    const pane = el.closest(".lumir-set-pane") as HTMLElement;
    const sel = el.getBoundingClientRect();
    const fr = field.getBoundingClientRect();
    return {
      width: sel.width,
      paneWidth: pane.getBoundingClientRect().width,
      leftGap: sel.left - fr.left,
      rightGap: fr.right - sel.right,
    };
  });
  expect(selectGeom.width, "下拉框不占满整行（< 容器宽一半）").toBeLessThan(selectGeom.paneWidth * 0.5);
  expect(selectGeom.width, "下拉框仍有可点内容宽度").toBeGreaterThan(20);
  expect(selectGeom.rightGap, "右侧留出明显空余").toBeGreaterThan(40);
  expect(selectGeom.leftGap, "左缘与字段对齐").toBeLessThanOrEqual(1);
  // 初始面板（zh）标题 = 设置
  await expect(page.locator(".lumir-set-title")).toHaveText(COPY.D698.zh);
  expect(await uiWrites(page)).toEqual([]);

  // 先改一个草稿（自动化开关），验证切语言不丢草稿。
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await expect(page.locator(".lumir-set-status")).toContainText("有未保存的修改");

  await select.focus();
  await select.selectOption("en");
  // 即时生效：html lang 与面板文案一起换成英文。
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".lumir-set-section-title").first()).toHaveText(COPY.D1096.en);
  await expect(page.locator('label[for="lumir-settings-language"]')).toHaveText(COPY.D1368.en);
  await expect(page.locator("#lumir-settings-language-hint")).toHaveText(COPY.D1369.en);
  await expect(select).toHaveValue("en");
  await expect(select).toBeFocused();
  expect(await uiWrites(page)).toEqual([{ key: "language", value: "en" }]);
  // 草稿仍在（未因重取文案被重置），面板不关。
  await expect(page.locator('[data-auto-row="auto_compact"] [role="switch"]')).toHaveAttribute("aria-checked", "false");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-status")).toHaveText(COPY.D833.en);
  // 仍在 dirty：按 Escape 走放弃确认（证明没进「切语言就变干净」的假绿）。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-set-discard")).toBeVisible();
  await page.locator(".lumir-set-discard .lumir-set-btn").nth(1).click();
  await expect(page.locator(".lumir-set-panel")).toBeHidden();

  // 重开仍是 en；关闭面板不回滚已切换语言。
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator("#lumir-settings-language")).toHaveValue("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // 该项本身不入脏判定：只切语言（新开一份干净草稿）→ 状态干净、Escape 直接关闭。
  await page.locator("#lumir-settings-language").selectOption("zh");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await expect(page.locator("#lumir-settings-language")).toHaveValue("zh");
  await expect(page.locator(".lumir-set-status")).toHaveText("没有未保存的修改");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
  await expect(page.locator(".lumir-set-discard")).toBeHidden();

  // 保存请求：settings_apply 的 patch 不含 ui.language；保存中 select 与其它编辑控件一起 disabled。
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patches = await page.evaluate(() => (window as unknown as { __settingsPatches?: unknown[] }).__settingsPatches ?? []);
  expect(patches.length).toBeGreaterThan(0);
  expect(JSON.stringify(patches.at(-1))).not.toContain("language");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
});

test("设置页界面语言：保存请求进行中设置项与其它编辑控件一起禁用", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openSettings(page, { apply: "pending" });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toHaveText("保存中…");
  await expect(page.locator("#lumir-settings-language")).toBeDisabled();
  await expect(page.locator('[data-auto-row="auto_compact"] [role="switch"]')).toBeDisabled();
  await expect.poll(async () => page.locator("#lumir-settings-language").isDisabled()).toBe(true);
});

test("设置页界面语言：写回失败弹 D319 toast 且运行期语言不回滚", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await stubTauri(page, { ...VAULT, failures: { config_set_ui_value: { code: "config_write_failed", message: "只读文件系统" } } });
  await stubSettings(page, {});
  await page.goto("/");
  await configApplied(page);
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
  await page.locator("#lumir-settings-language").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("#lumir-settings-language")).toHaveValue("en");
  await expect(page.locator(".lumir-toast")).toContainText("Language switched, but saving the config failed");
  await expect(page.locator(".lumir-toast")).toContainText("只读文件系统");
});

// ── D. Harness 上下文标签 ──────────────────────────────────────────────────

const HARNESS_DOC = "# 上下文笔记\n\n第一段正文。\n\n第三行。\n";
const HARNESS_VAULT: VaultFixture = {
  entries: [
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/a.md", kind: "file", size: HARNESS_DOC.length, mtime_ms: 0 },
  ],
  files: { "notes/a.md": HARNESS_DOC },
  links: {},
};
const PROVIDERS = { mock: providerEntry("mock", { fixture: "f.json" }) };

async function stubHarness(page: Page, options: { denied?: boolean; messages?: Array<Record<string, unknown>> } = {}): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript((opts: { denied: boolean; messages: Array<Record<string, unknown>> }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_path_denied") return opts.denied;
      if (cmd === "harness_list_sessions") return JSON.stringify([]);
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: opts.messages,
          in_flight: false,
          pending_approvals: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approval: null,
          warn_ctx_pct: 85,
          thinking: { level: "high", supported: true },
        });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: w.__VISUAL_PROVIDERS,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  }, { denied: options.denied === true, messages: options.messages ?? [] });
}

async function openHarness(page: Page, options: { denied?: boolean; messages?: Array<Record<string, unknown>> } = {}): Promise<void> {
  await stubTauri(page, HARNESS_VAULT);
  await stubHarness(page, options);
  await page.goto("/");
  await page.locator('.ft-row[title="notes"]').click();
  await expect(page.locator('.ft-row[title="notes/a.md"]')).toBeVisible();
  await page.locator('.ft-row[title="notes/a.md"]').click();
  await expect(page.locator(".cm-content").first()).toContainText("第一段正文");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  // 点一下 composer 触发一次 chip 刷新（focusin）。
  await page.locator(".lumir-hp-composer .cm-content").click();
  await expect(page.locator(".lumir-hp-chip")).toBeVisible();
}

test("上下文标签正常态：可见文本无前缀；title / aria-label 为功能说明（含完整路径与行号）", async ({ page }) => {
  await openHarness(page);
  const chip = page.locator(".lumir-hp-chip");
  const text = (await chip.textContent())?.trim() ?? "";
  expect(text).toMatch(/^notes\/a\.md · 视口 \d+–\d+ 行$/);
  expect(text).not.toContain("上下文：");
  const match = /^notes\/a\.md · 视口 (\d+)–(\d+) 行$/.exec(text);
  const expected = fillTemplate(COPY.D1363.zh, { path: "notes/a.md", from: match![1], to: match![2] });
  await expect(chip).toHaveAttribute("title", expected);
  await expect(chip).toHaveAttribute("aria-label", expected);
  expect(expected).not.toBe(text);
  expect(expected).toContain("只发送路径与行号，不发送文件内容；模型需要时会自行读取。");
  expect(expected).not.toContain("引用卡片");
  // 英文文案与中文列同义（D1363 en 缺参自检）。
  expect(fillTemplate(COPY.D1363.en, { path: "notes/a.md", from: 1, to: 3 })).toContain("Only the path and line numbers are sent, not the file content");
});

test("上下文标签带摘录态：可见文本只有路径；hover / 读屏名含完整路径且不出现「引用卡片」", async ({ page }) => {
  await openHarness(page, { messages: [{ role: "assistant", text: "这是一段可摘录的回答。", ts: 1765900000 }] });
  const chip = page.locator(".lumir-hp-chip");
  // 选中消息正文并点浮动「摘录到对话」钮，使 composer 携带引用卡片。
  await page.evaluate(() => {
    const body = document.querySelector(".lumir-hp-msg-assistant .lumir-hp-body") as HTMLElement | null;
    if (body === null) throw new Error("assistant body missing");
    const range = document.createRange();
    range.selectNodeContents(body);
    const selection = window.getSelection();
    if (selection === null) throw new Error("no selection");
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const quoteButton = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await expect(quoteButton).toBeVisible();
  await quoteButton.click();
  await expect(page.locator(".lumir-hp-composer .lumir-hp-qcard")).toHaveCount(1);
  await expect(chip).toHaveText("notes/a.md");
  expect(await chip.textContent()).not.toContain("上下文：");
  const expected = fillTemplate(COPY.D1364.zh, { path: "notes/a.md" });
  await expect(chip).toHaveAttribute("title", expected);
  await expect(chip).toHaveAttribute("aria-label", expected);
  expect(expected).not.toContain("引用卡片");
  expect(expected).toContain("你摘录的内容会随消息一起发送");
});

test("上下文标签无文件态：未打开文件 + 功能说明；不再清空 title / aria-label", async ({ page }) => {
  await openHarness(page);
  const chip = page.locator(".lumir-hp-chip");
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+w");
  await page.locator(".lumir-hp-composer .cm-content").click();
  await expect(chip).toHaveClass(/is-none/);
  await expect(chip).toHaveText("未打开文件");
  await expect(chip).toHaveAttribute("title", COPY.D1365.zh);
  await expect(chip).toHaveAttribute("aria-label", COPY.D1365.zh);
});

test("上下文标签受保护态：D1235 原文不变（text + title，无 aria-label）；窄宽度仍降级为文件名且说明保留完整路径", async ({ page }) => {
  await openHarness(page, { denied: true });
  const chip = page.locator(".lumir-hp-chip");
  await expect(chip).toHaveClass(/is-protected/);
  await expect(chip).toHaveText(COPY.D1235.zh);
  await expect(chip).toHaveAttribute("title", COPY.D1235.zh);
  await expect(chip).not.toHaveAttribute("aria-label", /.+/);

  // 窄宽度：降级为文件名；title / aria-label 仍是含完整路径 + 行范围的功能说明。
  await leafDeniedOff(page);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(200);
  const compactChip = page.locator(".lumir-hp-chip");
  const text = (await compactChip.textContent())?.trim() ?? "";
  expect(text).toBe("a.md");
  const title = (await compactChip.getAttribute("title")) ?? "";
  const aria = (await compactChip.getAttribute("aria-label")) ?? "";
  expect(title).toMatch(/^发送时告诉模型你在看哪里：notes\/a\.md 第 \d+–\d+ 行。只发送路径与行号，不发送文件内容；模型需要时会自行读取。$/);
  expect(aria).toBe(title);
});

/** 让当前页面的 harness_path_denied 返回 false（受保护 → 正常态），用于窄宽断言。 */
async function leafDeniedOff(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const prev = internals.invoke;
    internals.invoke = async (cmd: string, args: any) => (cmd === "harness_path_denied" ? false : prev(cmd, args));
  });
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer .cm-content").click();
  await expect(page.locator(".lumir-hp-chip")).not.toHaveClass(/is-protected/);
}

// ── B2. 无打开文件时 modeline 隐藏行数（Alex 2026-12-19 裁决） ──────────────

test("modeline：空工作区启动时无当前文件，行数读数隐藏", async ({ page }) => {
  await stubTauri(page, { ...EMPTY_VAULT, config: { language: "zh" } });
  await page.goto("/");
  await expect(page.locator(".pane-empty-workspace")).toBeVisible();
  await expectNoCurrentDoc(page);
  await expect(page.locator(".modeline-meta")).toHaveText("");
});

test("modeline：打开时有行数正观测；关掉最后一个标签后行数读数清空", async ({ page }) => {
  await bootDoc(page);
  await expect(page.locator(".modeline-meta")).toHaveText("7 行");
  await page.locator(".tab-close").click();
  await expect(page.locator(".pane-empty-workspace")).toBeVisible();
  await expect(page.locator(".modeline-meta")).toHaveText("");
});
// ── E. view.language-cycle 命令保留 ─────────────────────────────────────────

test("语言命令：⌘⇧L 仍切换；键位面板仍列该命令；[keys] 重绑后新键生效，设置页设置项仍可用", async ({ page }) => {
  await bootDoc(page, "doc.md", {
    config: { language: "zh", keys: { "Cmd-Shift-L": null, F3: "view.language-cycle" } },
  });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+Shift+L");
  // 默认键位已被重绑到 F3：原 ⌘⇧L 不再触发切换（仍是 zh）。
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await page.locator(".cm-content").click();
  await page.keyboard.press("F3");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // 键位速查面板仍列出该命令。
  await page.keyboard.press("Meta+/");
  await expect(page.locator(".lumir-bindings-panel")).toBeVisible();
  await expect(page.locator('.lumir-bindings-row[data-command="view.language-cycle"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-bindings-panel")).toBeHidden();
  // 设置页设置项仍可用（另一条同源入口）。
  await openSettings(page);
  await expect(page.locator("#lumir-settings-language")).toHaveValue("zh");
  await page.locator("#lumir-settings-language").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
