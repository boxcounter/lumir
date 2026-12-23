// 设置面板的视觉 / 结构场景（change add-model-automation-settings-oct24 tasks §7.5）。
//
// 这一层守**结构、计算属性与交互边界**：单页两节（无 TAB）、面板落位与不溢出（O1/O2）、
// 三主题的描边配方、焦点圈定、保存中禁用、错误按 path 回填的 ARIA、删除保护三块的出现
// 判据、命名目标「关闭禁用但保留」与一行生效说明。
//
// **像素基线待批**：本 mission 的新场景还没有经 Alex 过目的基线（基线更新是人肉裁决点，
// tests/visual/README.md），因此这里不调 `expectScreenshot`——候选截图由 mission 报告附上，
// 批准后另起一批补像素断言与基线。结构断言照常进 CI（`LUMIR_VISUAL_STRUCTURAL=1` 只关像素，
// 不关这些断言）。
//
// 桩：`settings_get` / `settings_apply` 由本文件在 `stubTauri` 之后包一层 invoke 覆写来提供
// （设置面是独立快照，不从 `config_get` 推导）。`settings_apply` 的行为按用例注入：
// applied / blocked / pending（保存中）。

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { expectScreenshot } from "./expect-screenshot";
import { COPY } from "../../../src/copy-data";
// Guards: openspec:settings/设置面板的形态、范围与阅读栏宽例外
// Guards: openspec:settings/provider 的增删改与稳定 id
// Guards: openspec:settings/provider 删除的保护与替代目标
// Guards: openspec:settings/设置面的校验与警告呈现
// Guards: openspec:settings/自动化开关与命名目标
// Guards: openspec:settings/网页访问设置
// Guards: openspec:settings/保存被挡与保存失败的指引

const DOC = "# 设置面板\n\n合成文档，只给面板一个背景。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "settings-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "settings-note.md": DOC },
  links: {},
};

// ---------------------------------------------------------------------------
// 设置面快照（与 Rust `SettingsSnapshot` 的序列化形状同形；合成数据）
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function modelDraft(id: string, effort: boolean, vision: boolean, window: number, jsonObject = false): Json {
  return { id, effort, vision, json_object: jsonObject, window, valid: true, diagnostics: [], unknown_keys: [] };
}

function provider(id: string, preset: string, fields: Json = {}): Json {
  const models = (fields.models as Json[] | undefined) ?? [modelDraft("k3-256k", true, true, 262144)];
  return {
    id,
    preset,
    raw_preset: preset,
    configured: true,
    status: "ok",
    api_key: { state: "set", hint: "3f9a" },
    models,
    model: (fields.model as string | undefined) ?? (models[0]?.id as string) ?? "",
    base_url: { kind: "absent" },
    wire_api: { kind: "absent" },
    effective: {
      official_base_url: preset === "kimi" ? "https://api.moonshot.cn/v1" : null,
      base_url: preset === "kimi" ? "https://api.moonshot.cn/v1" : null,
      wire_api: "responses",
      models,
    },
    references: { active: false, session_naming: false, attachment_naming: false, review: false },
    unknown_keys: [],
    ...fields,
  };
}

/** 后端视角的命名目标状态：**从同一份 provider 数据**推出选项与 resolved（有效行才算，
 *  vision 资格按目标模型声明）。夹具必须与真后端同源，否则「未编辑状态读后端」的场景会
 *  拿一份自相矛盾的快照去断言。 */
function namingTarget(
  providers: Json[],
  kind: "session" | "attachment",
  override: { provider: string | null; model: string | null },
): Json {
  const activeId = (providers.find((item) => (item.references as Json | undefined)?.active === true)?.id as string | undefined) ?? null;
  const targetId = override.provider !== null && providers.some((item) => item.id === override.provider) ? override.provider : activeId;
  const target = providers.find((item) => item.id === targetId) ?? null;
  const declared = ((target?.models as Json[] | undefined) ?? []).filter(
    (row) => row.valid !== false && String(row.id ?? "").trim() !== "",
  );
  const effective = (target?.model as string | undefined) ?? (declared[0]?.id as string | undefined) ?? "";
  const modelOptions = declared.map((row) => ({
    id: row.id,
    vision: row.vision === true,
    json_object: row.json_object === true,
    is_effective: row.id === effective,
  }));
  const requested = override.model;
  const inList = requested !== null && modelOptions.some((row) => row.id === requested);
  const model = kind === "session" ? (inList ? (requested as string) : effective) : (requested ?? effective);
  const vision = modelOptions.find((row) => row.id === model)?.vision === true;
  const eligible = target === null ? false : kind === "session" ? model !== "" : vision;
  return {
    override_provider: override.provider,
    override_model: override.model,
    provider_options: providers.map((item) => ({
      id: item.id,
      is_active: item.id === activeId,
      configured: true,
    })),
    model_options: modelOptions,
    resolved: {
      provider: targetId,
      model,
      follows_active: override.provider === null,
      dangling: override.provider !== null && targetId !== override.provider,
      eligible,
      reason: eligible ? null : model === "" ? "no_model" : "no_vision",
    },
  };
}

function reviewTarget(providers: Json[], override: { provider: string | null; model: string | null }): Json {
  const activeId = (providers.find((item) => (item.references as Json | undefined)?.active === true)?.id as string | undefined) ?? null;
  const targetId = override.provider !== null && providers.some((item) => item.id === override.provider) ? override.provider : activeId;
  const target = providers.find((item) => item.id === targetId) ?? null;
  const declared = ((target?.models as Json[] | undefined) ?? []).filter(
    (row) => row.valid !== false && String(row.id ?? "").trim() !== "",
  );
  const effective = (target?.model as string | undefined) ?? (declared[0]?.id as string | undefined) ?? "";
  const modelOptions = declared.map((row) => ({
    id: row.id,
    vision: row.vision === true,
    json_object: row.json_object === true,
    is_effective: row.id === effective,
  }));
  const inList = override.model !== null && modelOptions.some((row) => row.id === override.model);
  const model = inList ? (override.model as string) : effective;
  const wire = String(((target?.effective as Json | undefined)?.wire_api as string | undefined) ?? "responses");
  return {
    override_provider: override.provider,
    override_model: override.model,
    provider_options: providers.map((item) => ({ id: item.id, is_active: item.id === activeId, configured: true })),
    model_options: modelOptions,
    resolved: {
      provider: targetId,
      model,
      follows_active: override.provider === null,
      dangling: override.provider !== null && targetId !== override.provider,
      model_fallback: override.model !== null && !inList,
      json_object: modelOptions.find((row) => row.id === model)?.json_object === true,
      json_supported: wire === "responses" || wire === "chat_completions",
      reason: target === null ? "no_target_provider" : model === "" ? "no_model" : null,
    },
  };
}

function settingsSnapshot(overrides: Json = {}): Json {
  const {
    providers: providerOverride,
    active: activeOverride,
    naming: namingOverride,
    review: reviewOverride,
    automation: automationOverride,
    ...rest
  } = overrides;
  const providers = (providerOverride as Json[] | undefined) ?? [
    provider("kimi-work", "kimi"),
    provider("local-lab", "generic", {
      model: "local-chat",
      models: [modelDraft("local-chat", false, false, 131072)],
    }),
  ];
  const active = activeOverride !== undefined ? (activeOverride as string | null) : ((providers[0]?.id as string) ?? null);
  const namingOverrides = (namingOverride ?? {}) as { session?: Json; attachment?: Json };
  const reviewOverrides = (reviewOverride ?? {}) as { provider?: string | null; model?: string | null };
  const withRefs = providers.map((item) => ({
    ...item,
    references: {
      active: item.id === active,
      session_naming: namingOverrides.session?.provider === item.id,
      attachment_naming: namingOverrides.attachment?.provider === item.id,
      review: reviewOverrides.provider === item.id,
    },
  }));
  return {
    path: "/tmp/lumir-visual/config.json",
    file: { state: "valid" },
    revision: "rev-visual",
    providers: withRefs,
    active,
    active_explicit: true,
    automation: (automationOverride as Json | undefined) ?? {
      auto_compact: { value: true, explicit: false },
      session_naming: { value: true, explicit: false },
      attachment_naming: { value: true, explicit: false },
      subagents: { value: true, explicit: false },
    },
    naming: {
      session: namingTarget(withRefs, "session", {
        provider: (namingOverrides.session?.provider as string | null | undefined) ?? null,
        model: (namingOverrides.session?.model as string | null | undefined) ?? null,
      }),
      attachment: namingTarget(withRefs, "attachment", {
        provider: (namingOverrides.attachment?.provider as string | null | undefined) ?? null,
        model: (namingOverrides.attachment?.model as string | null | undefined) ?? null,
      }),
    },
    review: reviewTarget(withRefs, {
      provider: (reviewOverrides.provider as string | null | undefined) ?? null,
      model: (reviewOverrides.model as string | null | undefined) ?? null,
    }),
    capabilities: {
      presets: [
        { preset: "kimi", official_base_url: "https://api.moonshot.cn/v1", supported_wire_apis: ["responses", "chat_completions"], default_wire_api: "responses", requires_api_key: true },
        { preset: "deepseek", official_base_url: "https://api.deepseek.com", supported_wire_apis: ["responses"], default_wire_api: "responses", requires_api_key: true },
        { preset: "anthropic", official_base_url: "https://api.anthropic.com", supported_wire_apis: ["anthropic_messages"], default_wire_api: "anthropic_messages", requires_api_key: true },
        { preset: "generic", official_base_url: null, supported_wire_apis: ["chat_completions", "responses", "anthropic_messages"], default_wire_api: "chat_completions", requires_api_key: false },
        { preset: "mock", official_base_url: null, supported_wire_apis: [], default_wire_api: "responses", requires_api_key: false },
      ],
      provider_id_pattern: "^[a-z0-9][a-z0-9_-]{0,31}$",
      reserved_provider_ids: ["mock"],
      provider_order: ["kimi", "deepseek", "anthropic", "generic", "mock"],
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
    ...rest,
  };
}

interface SettingsStubOptions {
  snapshot: Json;
  /** 界面语言（缺省 zh，与 `stubTauri` 的桩同档）。en 档用来验「横幅 / 诊断取 English 列」。 */
  language?: "en" | "zh";
  /** applied（默认）→ 返回同一份快照；blocked → 每次带 errors；blocked-once → 第一次 blocked、
   *  之后 applied（改对后能存进去）；conflict → revision 已变；pending → 永不 resolve（保存中）。 */
  apply?: "applied" | "blocked" | "blocked-once" | "conflict" | "pending";
  errors?: Array<{ path: string; code: string; message: string }>;
  /** settings_get 失败（错误信封形状）：用来验「读取失败显示真实错误」，而不是停在加载文案。 */
  getError?: { code: string; message: string };
  /** 第一次 settings_apply **抛错**（IPC 拒绝的形态，不是 blocked）：用来验「保存失败横幅」的
   *  出现与就地编辑后的撤销；之后的 apply 按 `apply` 的语义走。 */
  applyThrowsOnce?: { code: string; message: string };
}

/** 在 `stubTauri` 之后包一层 invoke：设置面两条命令由这里提供。 */
async function stubSettings(page: Page, options: SettingsStubOptions): Promise<void> {
  await page.addInitScript((config: SettingsStubOptions) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const original = internals.invoke;
    let applyCalls = 0;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "settings_get") {
        if (config.getError !== undefined) throw config.getError;
        return config.snapshot;
      }
      if (cmd === "settings_apply") {
        applyCalls += 1;
        const patches = (w.__settingsPatches as unknown[] | undefined) ?? [];
        patches.push(JSON.parse(JSON.stringify(args?.patch ?? null)));
        w.__settingsPatches = patches;
        if (config.applyThrowsOnce !== undefined && applyCalls === 1) throw config.applyThrowsOnce;
        if (config.apply === "pending") return new Promise(() => {});
        if (config.apply === "blocked-once" && applyCalls > 1) {
          return { status: "applied", snapshot: config.snapshot, errors: [], warnings: [] };
        }
        if (config.apply === "blocked" || config.apply === "blocked-once") {
          return {
            status: "blocked",
            snapshot: config.snapshot,
            errors: config.errors ?? [],
            warnings: [],
          };
        }
        if (config.apply === "conflict") {
          return {
            status: "conflict",
            snapshot: { ...config.snapshot, revision: "rev-visual-external" },
            errors: [{ path: "base_revision", code: "settings_revision_conflict", message: "配置文件已在外部修改" }],
            warnings: [],
          };
        }
        return { status: "applied", snapshot: config.snapshot, errors: [], warnings: [] };
      }
      return original(cmd, args);
    };
  }, options);
}

async function openSettings(page: Page, options: SettingsStubOptions): Promise<void> {
  const { language, ...stub } = options;
  // 语言档走 `stubTauri` 的配置通道（`<html lang>` 由被测应用按 `ui.language` 写）——场景
  // 不自己改 DOM 属性，否则测到的是贴上去的 class 而不是真实配置消费点。
  await stubTauri(page, language === undefined ? VAULT : { ...VAULT, config: { language } });
  await stubSettings(page, stub);
  await page.goto("/");
  await page.locator("html[lang]").waitFor({ state: "attached" });
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-section-title")).toHaveCount(3);
  const contentWidth = page.locator("#lumir-settings-content-width");
  await expect(contentWidth).toBeVisible();
  await expect(contentWidth).toHaveAccessibleName(language === "en" ? "Content area width" : "内容区域宽度");
  await expect(contentWidth).toHaveAttribute("min", "760");
  await expect(contentWidth).toHaveAttribute("max", "1200");
  // 等 settings_get 落地：加载态里三节标题已经在 DOM 里（静态头），只看标题会读到半成品。
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
  await page.locator(".lumir-set-provider-row, .lumir-set-empty").first().waitFor();
}

/** 面板的元素级像素基线（Alex 已批准 11 张候选：已配置 / 两个窄窗 / eink / 空清单 /
 *  重复 id / 删除确认 / 命名关闭 / 图片无 vision / 校验错误 / 保存中）。基线更新是人肉裁决点
 *  （tests/visual/README.md）：新增断言前必须先拿到过目批准，本批的批准记录见 change tasks
 *  的「实现批记录」。 */
async function panelScreenshot(page: Page, name: string): Promise<void> {
  // 固定从正文顶部出图：交互过程中的焦点滚动（Tab 到最后一行的开关）会把画面停在半截，
  // 那样同一场景每次跑出来的基线都不一样（Alex 过目的候选就是按顶部口径截的）。
  await page.locator(".lumir-set-body").evaluate((node) => {
    (node as HTMLElement).scrollTop = 0;
  });
  await expectScreenshot(page.locator(".lumir-set-panel"), `${name}.png`);
}

async function setTheme(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await page.evaluate((value) => {
    document.documentElement.dataset.theme = value;
  }, theme);
}

// ---------------------------------------------------------------------------
// 1）单页两节、落位、焦点圈定、无 TAB
// ---------------------------------------------------------------------------

test("设置面板：单页三节、O1/O2 落位、无 TAB、背景 inert、焦点圈定", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });

  const titles = await page.locator(".lumir-set-section-title").allTextContents();
  expect(titles).toEqual(["阅读", "模型接入", "自动化"]);
  await expect(page.locator('.lumir-set-panel [role="tab"], .lumir-set-panel [role="tablist"]')).toHaveCount(0);
  // 背景 inert（键盘 / 指针 / AT 三者都不可达）。
  expect(await page.locator("#app").evaluate((node) => (node as HTMLElement).inert)).toBe(true);
  // 面板完整落在视口内（O1 / O2），且没有水平溢出。
  const box = await page.locator(".lumir-set-panel").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1200);
  expect(box!.y + box!.height).toBeLessThanOrEqual(800);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // 焦点圈定：把焦点放到最后一个自动开关上再 Tab，焦点仍在面板内。
  await page.locator('[data-auto-row="subagents"] [role="switch"]').focus();
  await page.keyboard.press("Tab");
  const inside = await page.evaluate(() => document.querySelector(".lumir-set-panel")!.contains(document.activeElement));
  expect(inside).toBe(true);

  await panelScreenshot(page, "01-configured");
  // Escape 关闭（干净态直接关），焦点回编辑器；背景解除 inert。
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
  expect(await page.locator("#app").evaluate((node) => (node as HTMLElement).inert)).toBe(false);
});

test("设置阅读节：实时预览松手一次写、不变脏、与 modeline 交叉一致且不进入 settings_apply", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const range = page.locator("#lumir-settings-content-width");
  await expect(range).toHaveAttribute("type", "range");
  await expect(range).toHaveValue("760");
  await expect(page.locator('label[for="lumir-settings-content-width"]')).toHaveText("内容区域宽度");
  const box = (await range.boundingBox())!;
  let x = box.x + ((840 - 760) / (1200 - 760)) * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 2, y);
  await page.mouse.down();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.mouse.move(x, y, { steps: 6 });
    const current = Number(await range.inputValue());
    if (current === 840) break;
    x += ((840 - current) / (1200 - 760)) * box.width;
  }
  await expect(range).toHaveValue("840");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--layout-doc-measure").trim())).toBe("840px");
  expect(await page.evaluate(() => (window as unknown as { __uiValueWrites?: unknown[] }).__uiValueWrites ?? [])).toEqual([]);
  await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as { __uiValueWrites?: unknown[] }).__uiValueWrites ?? [])).toEqual([{ key: "content_width", value: 840 }]);
  await expect(page.locator(".lumir-set-status")).toHaveText("没有未保存的修改");
  await page.locator(".lumir-set-actions .lumir-set-btn").first().click();
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
  await expect(page.locator(".lumir-set-discard")).toBeHidden();

  await page.locator(".modeline-content-width").click();
  const modelineRange = page.locator("#lumir-modeline-content-width");
  await expect(modelineRange).toHaveValue("840");
  await modelineRange.focus();
  await page.keyboard.press("ArrowRight");
  await expect(modelineRange).toHaveValue("841");
  expect(await page.evaluate(() => (window as unknown as { __uiValueWrites?: unknown[] }).__uiValueWrites ?? [])).toEqual([
    { key: "content_width", value: 840 },
    { key: "content_width", value: 841 },
  ]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".modeline-content-width")).toBeFocused();
  await page.keyboard.press("Meta+Comma");
  await expect(range).toHaveValue("841");

  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patches = await appliedPatches(page);
  expect(JSON.stringify(patches.at(-1))).not.toContain("content_width");
  await expect(range).toHaveValue("841");
});

test("设置面板：1280×800 与 900×700 下打开即完整可见（含窄窗）", async ({ page }) => {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 900, height: 700 },
  ]) {
    await page.setViewportSize(size);
    await openSettings(page, { snapshot: settingsSnapshot() });
    const box = await page.locator(".lumir-set-panel").boundingBox();
    expect(box, `${size.width}×${size.height}`).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
    expect(box!.width).toBeLessThanOrEqual(780);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await panelScreenshot(page, `02-narrow-${size.width}x${size.height}`);
    await page.keyboard.press("Escape");
    await expect(page.locator(".lumir-set-panel")).toBeHidden();
  }
});

// ---------------------------------------------------------------------------
// 2）三主题的描边配方（eink 1.4px / 无阴影）
// ---------------------------------------------------------------------------

test("设置面板：light / dark 同几何；eink 面板 1.4px 描边、无阴影", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });

  const geometry = async (): Promise<{ width: number; height: number }> => {
    const box = await page.locator(".lumir-set-panel").boundingBox();
    return { width: Math.round(box!.width), height: Math.round(box!.height) };
  };
  const light = await geometry();
  await setTheme(page, "dark");
  const dark = await geometry();
  expect(dark.width).toBe(light.width);
  expect(dark.height).toBe(light.height);

  await setTheme(page, "eink");
  // eink 线宽档：border-width 的计算值是设备像素取整后的 used value（1.4px → 1px，M293 实测），
  // 因此从样式表规则本身读声明值（与 m133 的 eink 断言同一口径）。
  const declared = await page.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (
          rule instanceof CSSStyleRule &&
          rule.selectorText.includes(':root[data-theme="eink"] .lumir-set-panel')
        ) {
          return { borderWidth: rule.style.borderWidth, boxShadow: rule.style.boxShadow };
        }
      }
    }
    return null;
  });
  expect(declared).toEqual({ borderWidth: "1.4px", boxShadow: "none" });
  expect((await geometry()).width).toBe(light.width);
  await panelScreenshot(page, "03-eink");
});

// ---------------------------------------------------------------------------
// 3）空清单与添加表单的错误回填
// ---------------------------------------------------------------------------

test("设置面板：空清单只给空态卡（不渲染空表单骨架）+「添加第一个 provider」", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({ providers: [], active: null }),
  });
  await expect(page.locator(".lumir-set-empty-title")).toHaveText("还没有 provider");
  await expect(page.locator(".lumir-set-empty .lumir-set-btn-primary")).toHaveText("添加第一个 provider");
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(0);
  await expect(page.locator(".lumir-set-api-key")).toHaveCount(0);
  await panelScreenshot(page, "04-empty");
});

test("设置面板：添加表单有 Anthropic 预设；Wire 下拉的 anthropic_messages 只对 anthropic / generic 可选（add-harness-anthropic-messages-dec08）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi"),
        provider("claude-main", "anthropic", {
          model: "claude-opus-5-5",
          models: [modelDraft("claude-opus-5-5", true, true, 1_000_000)],
        }),
        provider("local-lab", "generic", {
          model: "local-chat",
          models: [modelDraft("local-chat", false, false, 131072)],
        }),
      ],
    }),
  });
  // 添加表单：预设按钮按规范顺序 kimi → deepseek → anthropic → generic，Anthropic 可点。
  await page.locator(".lumir-set-add").click();
  const presets = page.locator(".lumir-set-preset");
  await expect(presets).toHaveCount(4);
  await expect(presets.nth(2)).toHaveAttribute("data-preset", "anthropic");
  await expect(presets.nth(2).locator(".lumir-set-preset-name")).toHaveText("Anthropic");
  await expect(presets.nth(2).locator(".lumir-set-preset-desc")).toHaveText("官方地址 + anthropic_messages");
  await expect(presets.nth(2)).toBeEnabled();
  await presets.nth(2).click();
  await expect(presets.nth(2)).toHaveAttribute("aria-pressed", "true");
  await page.locator(".lumir-set-add-card").getByRole("button", { name: "取消" }).click();
  // Wire 下拉：每个预设的可选档由后端能力矩阵决定（前端不复制常量）。
  const wireState = async (providerId: string) => {
    await page.locator(".lumir-set-provider-row", { hasText: providerId }).click();
    if (!(await page.locator("#lumir-set-wire").isVisible())) {
      await page.locator(".lumir-set-adv-toggle").click();
    }
    return page.locator("#lumir-set-wire option").evaluateAll((nodes) =>
      Object.fromEntries(nodes.map((node) => [(node as HTMLOptionElement).value, (node as HTMLOptionElement).disabled])),
    );
  };
  expect(await wireState("kimi-work")).toEqual({ responses: false, chat_completions: false, anthropic_messages: true });
  expect(await wireState("claude-main")).toEqual({ responses: true, chat_completions: true, anthropic_messages: false });
  expect(await wireState("local-lab")).toEqual({ responses: false, chat_completions: false, anthropic_messages: false });
});

test("设置面板：provider 列表行用短标签、id 不截断；完整标签留在 aria-label 与添加表单（rename-generic-preset-label-dec09）", async ({ page }) => {
  // Alex 2026-12-09「1」：列表栏 rail 固定 176px，完整标签（D725）会把 id 与标签一起挤成省略号
  // （实测 id 45/70、标签 96/150）；视觉面改用短标签 D1155，完整标签只留在有空间的面。
  await page.setViewportSize({ width: 900, height: 700 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const row = page.locator('.lumir-set-provider-row[data-provider-id="local-lab"]');
  // 读屏名仍说完整标签（短标签只是视觉降级，不能把能力说少）。
  await expect(row).toHaveAttribute("aria-label", "local-lab，兼容端点（OpenAI / Anthropic），已配置");
  await expect(row.locator(".lumir-set-ppreset")).toHaveText("· 兼容端点");
  // id 是行的主身份：典型 id（local-lab）必须完整显示，不能被预设标签挤成省略号。
  const pname = row.locator(".lumir-set-pname");
  await expect(pname).toHaveText("local-lab");
  expect(await pname.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  // 选中该条目：编辑表单头与只读预设字段是 design D1 表里的另外两个完整标签面（P3-1）。
  await row.click();
  await expect(page.locator(".lumir-set-provider-sub")).toHaveText("兼容端点（OpenAI / Anthropic）");
  await page.locator(".lumir-set-adv-toggle").click();
  await expect(page.locator("#lumir-set-advanced-body input[readonly]")).toHaveValue(
    "generic (兼容端点（OpenAI / Anthropic）)",
  );
  // 完整标签仍在添加表单（与列表行是两个展示面，不互相顶替）。
  await page.locator(".lumir-set-add").click();
  await expect(page.locator('[data-preset="generic"] .lumir-set-preset-name')).toHaveText("兼容端点（OpenAI / Anthropic）");
});

test("设置面板：新增 id 被拒 → 条目与其字段保留、id 就地可改，改对后可保存（r1 P1-1）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    apply: "blocked-once",
    errors: [{ path: "providers[0].id", code: "settings_provider_id_duplicate", message: "provider id \"kimi-work\" 已存在" }],
  });
  await page.locator(".lumir-set-add").click();
  await page.locator("#lumir-set-add-id").fill("kimi-work");
  await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  // 先填两样东西（Key 与模型）：被拒后必须还在。
  await page.locator("#lumir-set-api-key").fill("test-key-rejected-add");
  await page.locator(".lumir-set-models-field .lumir-set-btn-ghost").click();
  await page.locator(".lumir-set-model-row input[type=text]").first().fill("k3-256k");
  await page.locator(".lumir-set-btn-primary").click();
  // 条目没有被丢掉；错误挂在这条新增自己的 id 输入上（不是重开一个空白添加表单）。
  const idInput = page.locator("#lumir-set-draft-id");
  await expect(idInput).toHaveCount(1);
  await expect(idInput).toHaveAttribute("aria-invalid", "true");
  await expect(idInput).toHaveAttribute("aria-errormessage", "lumir-set-draft-id-error");
  await expect(page.locator("#lumir-set-draft-id-error")).toContainText("已存在");
  await expect(page.locator(".lumir-set-status")).toContainText("需要修正");
  await expect(page.locator("#lumir-set-api-key")).toHaveValue("test-key-rejected-add");
  await expect(page.locator(".lumir-set-model-row input[type=text]").first()).toHaveValue("k3-256k");
  // Alex 2026-10-25 确认的候选图即这一屏（被拒新增留在自己的 id 输入上，Key / 模型保留）。
  await panelScreenshot(page, "05-add-duplicate");
  // 就地改名后再存：走 applied 分支，第二笔 patch 里 Add 的 id 是改后的值，且 Key / 模型都在
  // （桩不会把新条目写回快照，因此判据落在请求形状上，而不是列表会不会多一行）。
  await idInput.fill("kimi-personal");
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patches = await page.evaluate(
    () => (window as unknown as { __settingsPatches: Array<{ providers: Array<Record<string, unknown>> }> }).__settingsPatches,
  );
  const second = patches[1]!;
  expect(second.providers[0]).toMatchObject({ action: "add", id: "kimi-personal", preset: "kimi" });
  expect(second.providers[1]).toMatchObject({
    action: "update",
    id: "kimi-personal",
    api_key: { kind: "replace", value: "test-key-rejected-add" },
  });
});

// ---------------------------------------------------------------------------
// 4）删除保护：三块说明按引用面出现
// ---------------------------------------------------------------------------

test("设置面板：删除当前使用项 + 两个命名引用 → 三块替代目标说明同时出现（不弹二级 modal）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      naming: { session: { provider: "kimi-work", model: "k3-256k" }, attachment: { provider: "kimi-work", model: "k3-256k" } },
    }),
  });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator(".lumir-set-delete-card")).toBeVisible();
  await expect(page.locator('[data-delete-block="active"]')).toHaveCount(1);
  await expect(page.locator('[data-delete-block="session"]')).toHaveCount(1);
  await expect(page.locator('[data-delete-block="attachment"]')).toHaveCount(1);
  // 删除是对草稿的动作：标题里明说「点保存才写入」。
  await expect(page.locator(".lumir-set-delete-card .lumir-set-hint").first()).toContainText("草稿");
  // 只有一层 dialog：没有二级 modal（面板内没有第二个 dialog）。
  await expect(page.locator(".lumir-set-panel")).toHaveCount(1);
  await expect(page.locator('.lumir-set-panel [role="dialog"]')).toHaveCount(0);
  await panelScreenshot(page, "06-delete-confirm");
});

/** 取本页发过的 settings_apply patch（桩记在 window.__settingsPatches 上）。 */
async function appliedPatches(page: Page): Promise<Array<{ providers: Array<Record<string, unknown>>; active_provider?: unknown; web_access?: Record<string, unknown> }>> {
  return page.evaluate(
    () => (window as unknown as { __settingsPatches: Array<{ providers: Array<Record<string, unknown>>; active_provider?: unknown }> }).__settingsPatches,
  );
}

// M811：确认删除会把草稿的当前使用立刻切到替代项（徽标按草稿走），但文件里的引用只有保存时才
// 变——delete 编辑必须自己带替代目标，否则后端锁内先执行删除、仍看到文件里的旧 active 而整笔
// 拒绝（「…是当前使用项，删除前必须选择替代 provider」）。判据落在真正发出去的 patch 形状上。
test("设置面板：删除当前使用项后保存 → delete 编辑带 active_after（M811）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [provider("kimi-work", "kimi"), provider("deepseek", "deepseek")],
      naming: { session: { provider: "kimi-work", model: "k3-256k" } },
    }),
  });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  // 徽标按草稿走：确认删除后「当前」已落到替代项。
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="deepseek"] .lumir-set-current')).toHaveCount(1);
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patches = await appliedPatches(page);
  expect(patches).toHaveLength(1);
  expect(patches[0]!.providers[0]).toMatchObject({
    action: "delete",
    id: "kimi-work",
    active_after: "deepseek",
    session_naming_after: { kind: "follow_active" },
  });
  expect(patches[0]!.active_provider).toEqual({ kind: "set", value: "deepseek" });
});

test("设置面板：连续删除当前项与另一项后保存 → 替代目标取最终幸存项（M811）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [provider("kimi-work", "kimi"), provider("deepseek", "deepseek"), provider("local-lab", "generic")],
    }),
  });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  await page.locator('.lumir-set-provider-row[data-provider-id="deepseek"]').click();
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator(".lumir-set-delete-card")).toBeVisible();
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patches = await appliedPatches(page);
  expect(patches).toHaveLength(1);
  // 中间项 deepseek 也在本笔删除清单里，不能当替代目标。
  expect(patches[0]!.providers).toEqual([
    { action: "delete", id: "kimi-work", active_after: "local-lab" },
    { action: "delete", id: "deepseek" },
  ]);
  expect(patches[0]!.active_provider).toEqual({ kind: "set", value: "local-lab" });
});

// ---------------------------------------------------------------------------
// 5）自动化：全局行不随 provider 切换重排；命名目标关闭禁用但保留
// ---------------------------------------------------------------------------

test("设置面板：切换 provider 不重排开关行；命名关闭时选择器禁用且值保留", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      automation: {
        auto_compact: { value: true, explicit: false },
        session_naming: { value: false, explicit: true },
        attachment_naming: { value: true, explicit: false },
        subagents: { value: true, explicit: false },
      },
      naming: { session: { provider: "local-lab", model: "local-chat" } },
    }),
  });

  const rowOrder = async (): Promise<string[]> =>
    page.locator("[data-auto-row]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-auto-row") ?? ""));
  const before = await rowOrder();

  // 会话命名关闭：两个选择器 disabled，值仍是 local-lab / local-chat。
  const sessionRow = page.locator('[data-auto-row="session_naming"]');
  const selects = sessionRow.locator("select.lumir-set-naming-select");
  await expect(selects).toHaveCount(2);
  await expect(selects.nth(0)).toBeDisabled();
  await expect(selects.nth(1)).toBeDisabled();
  await expect(selects.nth(0)).toHaveValue("local-lab");
  await expect(selects.nth(1)).toHaveValue("local-chat");
  await expect(sessionRow.locator(".lumir-set-auto-effective")).toContainText("已关闭：不发起命名调用；选择保留");

  // 切到另一个 provider：开关行同一组、同一顺序（DOM 不重渲染）。
  await page.locator('.lumir-set-provider-row[data-provider-id="local-lab"]').click();
  expect(await rowOrder()).toEqual(before);
  await expect(page.locator('[data-auto-row="session_naming"] .lumir-set-auto-effective')).toContainText("选择保留");
  await panelScreenshot(page, "07-naming-closed");
});

test("设置面板：图片命名的模型选项标 vision；不合格分支写跳过并保留暂存名", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi"),
        provider("local-lab", "generic", {
          model: "local-chat",
          models: [
            modelDraft("local-vision", false, true, 131072),
            modelDraft("local-chat", false, false, 131072),
            modelDraft("local-image", false, false, 131072),
          ],
        }),
      ],
      // 覆盖模型不在目标清单（"ghost"）：图片命名保留原值并标「不在清单，会跳过」（spec 的
      // 跳过分支）。模型选项同时含 vision / 未声明 vision 两档，验证选项上的资格后缀。
      naming: { attachment: { provider: "local-lab", model: "ghost" } },
    }),
  });
  const row = page.locator('[data-auto-row="attachment_naming"]');
  const modelSelect = row.locator("select.lumir-set-naming-select").nth(1);
  const labels = await modelSelect.locator("option").allTextContents();
  expect(labels.some((label) => label.includes("✓ vision"))).toBe(true);
  expect(labels.some((label) => label.includes("未声明 vision"))).toBe(true);
  expect(labels.some((label) => label.includes("不在清单，会跳过"))).toBe(true);
  await expect(row.locator(".lumir-set-auto-effective")).toContainText("未声明 vision → 粘贴图片不会改名，保留暂存名");
  await expect(row.locator(".lumir-set-auto-effective")).toContainText("下一次粘贴生效");
  await panelScreenshot(page, "08-image-no-vision");
});

// ---------------------------------------------------------------------------
// 6）校验错误（重复模型 id 两行都标）与保存中禁用全部编辑控件
// ---------------------------------------------------------------------------

test("设置面板：重复模型 id → 两行都标 aria-invalid；焦点落第一个错误控件", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi", {
          models: [modelDraft("dup", true, false, 131072), modelDraft("dup", true, false, 131072)],
        }),
      ],
    }),
    apply: "blocked",
    errors: [
      { path: "harness.providers.kimi-work.models[0].id", code: "harness_model_id_duplicate", message: "模型 id 重复" },
      { path: "harness.providers.kimi-work.models[1].id", code: "harness_model_id_duplicate", message: "模型 id 重复" },
    ],
  });
  // 保存钮只在草稿脏时可用（干净态点保存是空动作）；改一下 effort 制造一次真实提交。
  await page.locator(".lumir-set-model-row input[type=checkbox]").first().click();
  await page.locator(".lumir-set-btn-primary").click();
  const invalid = page.locator(".lumir-set-model-row input[aria-invalid='true']");
  await expect(invalid).toHaveCount(2);
  await expect(invalid.nth(0)).toBeFocused();
  await expect(page.locator(".lumir-set-status")).toContainText("需要修正（2 项）");
  await panelScreenshot(page, "09-validation-error");
});

test("设置面板：保存中禁用全部编辑控件（含取消 / 设置当前使用 / 恢复默认）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "pending" });
  // 先制造一个脏改动，保存钮才可点。
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toHaveText("保存中…");
  await expect(page.locator(".lumir-set-btn-primary")).toHaveText("保存中…");
  // 渲染是异步落定的（保存态的 render 与底栏刷新不在同一拍），用 poll 读到稳定值——单次快照
  // 会读到「保存中…」已上屏、控件还没全部禁用的中间态。
  await expect
    .poll(
      async () =>
        page.locator(".lumir-set-panel").evaluate((panel) =>
          [...panel.querySelectorAll<HTMLElement>("input, select, button")]
            .filter((node) => {
              if (node.getClientRects().length === 0) return false;
              if (node instanceof HTMLInputElement) return !node.readOnly && !node.disabled;
              return !(node as HTMLButtonElement).disabled;
            })
            .map((node) => `${node.tagName.toLowerCase()}.${node.className}`),
        ),
      { timeout: 5000 },
    )
    .toEqual([]);
  await panelScreenshot(page, "10-saving");
});

test("设置面板：外部冲突 → 横幅给「重新载入 / 仍然保存」两动作；底栏保存禁用", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "conflict" });
  // 制造一次脏改动再保存（干净态保存是空动作）。
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const banner = page.locator('[data-banner="conflict"]');
  await expect(banner).toBeVisible();
  await expect(banner.locator(".lumir-set-banner-title")).toHaveText("配置文件已在外部修改");
  await expect(banner.locator(".lumir-set-btn")).toHaveText(["重新载入", "仍然保存"]);
  // 冲突态只走横幅动作：底栏保存用的是旧 revision，不能让它再点出一次冲突。
  await expect(page.locator(".lumir-set-actions .lumir-set-btn-primary")).toBeDisabled();
  await expect(page.locator(".lumir-set-status")).toContainText("外部冲突");
  // 重新载入 → 横幅消失、回到干净态（外部值落地）。
  await banner.locator(".lumir-set-btn").first().click();
  await expect(banner).toBeHidden();
  await expect(page.locator(".lumir-set-status")).toHaveText("没有未保存的修改");
});

test("设置面板：装载期被忽略的条目仍可见、只读、诊断挂在该条目上", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const rawMessage = '配置项 harness.providers.legacy.preset 取值 "openai" 非法（可选：kimi、deepseek、anthropic、generic、mock），已忽略该 provider';
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi"),
        provider("legacy", null as unknown as string, { status: "invalid", configured: false, raw_preset: "openai" }),
      ],
      diagnostics: [
        {
          code: "harness_provider_preset_invalid",
          path: "harness.providers.legacy.preset",
          severity: "warning",
          message: rawMessage,
        },
      ],
    }),
  });
  const row = page.locator('.lumir-set-provider-row[data-provider-id="legacy"]');
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("aria-label", /装载期已忽略/);
  await row.click();
  // 只读：没有 API Key / 模型清单编辑面，只有删除入口。
  await expect(page.locator("#lumir-set-api-key")).toHaveCount(0);
  await expect(page.locator(".lumir-set-models-field")).toHaveCount(0);
  // M865：诊断行按 code 取文案表（键路径照旧单独渲染），Rust 中文 message 不上屏。
  await expect(page.locator(".lumir-set-ignore-note")).toContainText("harness.providers.legacy.preset");
  await expect(page.locator(".lumir-set-ignore-note")).toContainText(COPY.D904.zh);
  await expect(page.locator(".lumir-set-ignore-note")).not.toContainText(rawMessage);
  await expect(page.locator(".lumir-set-danger .lumir-set-btn-danger")).toBeVisible();
});

// ---------------------------------------------------------------------------
// 7）r1 返修回归：命名后端口径、删除保护以草稿为准、错误出口、显示状态
// ---------------------------------------------------------------------------

test("设置面板：命名未编辑时消费后端 resolved/model_options（不按 raw 自算，r1 P1-2）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const snapshot = settingsSnapshot();
  // 后端解析：目标 provider 的生效模型是 backend-effective（与草稿按清单首项自算的 k3-256k 不同）。
  snapshot.naming = {
    ...(snapshot.naming as Json),
    session: {
      override_provider: "kimi-work",
      override_model: "k3-256k",
      provider_options: [
        { id: "kimi-work", is_active: true, configured: true },
        { id: "local-lab", is_active: false, configured: true },
      ],
      model_options: [
        { id: "backend-effective", vision: false, is_effective: true },
        { id: "k3-256k", vision: true, is_effective: false },
      ],
      resolved: {
        provider: "kimi-work",
        model: "backend-effective",
        follows_active: false,
        dangling: false,
        eligible: true,
        reason: null,
      },
    },
  };
  await openSettings(page, { snapshot });
  const sessionRow = page.locator('[data-auto-row="session_naming"]');
  await expect(sessionRow.locator(".lumir-set-auto-effective")).toContainText("kimi-work / backend-effective");
  await expect(sessionRow.locator(".lumir-set-auto-effective")).toContainText("下一次评估触发点生效");
  await expect(sessionRow.locator("select.lumir-set-naming-select").nth(1)).toHaveValue("k3-256k");
});

test("设置面板：valid:false 的 raw 模型行不算有效声明——图片命名按后端资格跳过（r1 P1-2）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const snapshot = settingsSnapshot({
    providers: [
      provider("kimi-work", "kimi", {
        model: "broken-vision",
        models: [
          { id: "broken-vision", effort: true, vision: true, window: 0, valid: false, diagnostics: ["窗口非法"], unknown_keys: [] },
        ],
      }),
    ],
  });
  snapshot.naming = {
    ...(snapshot.naming as Json),
    attachment: {
      override_provider: "kimi-work",
      override_model: "broken-vision",
      provider_options: [{ id: "kimi-work", is_active: true, configured: true }],
      model_options: [{ id: "backend-effective", vision: false, is_effective: true }],
      resolved: {
        provider: "kimi-work",
        model: "broken-vision",
        follows_active: false,
        dangling: false,
        eligible: false,
        reason: "no_vision",
      },
    },
  };
  await openSettings(page, { snapshot });
  const row = page.locator('[data-auto-row="attachment_naming"]');
  const note = row.locator(".lumir-set-auto-effective");
  await expect(note).toContainText("未声明 vision → 粘贴图片不会改名，保留暂存名");
  await expect(note).not.toContainText("✓ vision");
  await expect(row.locator("select.lumir-set-naming-select").nth(1)).toHaveValue("broken-vision");
});

test("设置面板：先切 active / 命名目标再删除——保护块按当前草稿出现（r1 P1-3）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  // 切 active 到 local-lab。
  await page.locator('.lumir-set-provider-row[data-provider-id="local-lab"]').click();
  await page.locator(".lumir-set-provider-head .lumir-set-btn-ghost").click();
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="local-lab"] .lumir-set-current')).toHaveCount(1);
  // 会话命名切到 local-lab。
  await page.locator('[data-auto-row="session_naming"] select.lumir-set-naming-select').nth(0).selectOption("local-lab");
  // 删除 local-lab：当前使用 + 会话命名两块都必须出现（不能被旧快照引用吞掉）。
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator('[data-delete-block="active"]')).toHaveCount(1);
  await expect(page.locator('[data-delete-block="session"]')).toHaveCount(1);
  await expect(page.locator('[data-delete-block="attachment"]')).toHaveCount(0);
});

test("设置面板：删 active 且命名跟随 → 旧 model 覆盖当场清掉（r1 P1-3）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi"),
        provider("local-lab", "generic", {
          model: "local-chat",
          models: [modelDraft("local-chat", false, false, 131072)],
        }),
      ],
      naming: {
        session: { provider: null, model: "k3-256k" },
        attachment: { provider: null, model: "k3-256k" },
      },
    }),
  });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  const sessionSelect = page.locator('[data-auto-row="session_naming"] select.lumir-set-naming-select').nth(1);
  await expect(sessionSelect).toHaveValue("");
  await expect(page.locator('[data-auto-row="session_naming"] .lumir-set-auto-effective')).toContainText("local-lab / local-chat");
});

test("设置面板：active / 命名 / 文件级错误有可见出口并计入「需要修正」（r1 P2-4）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    apply: "blocked",
    errors: [
      { path: "harness.provider", code: "settings_active_provider_missing", message: "替代的当前使用项不可用" },
      { path: "harness.session_naming.provider", code: "settings_naming_target_missing", message: "会话命名的新目标不可用" },
      { path: "harness.attachment_naming.model", code: "settings_naming_model_missing", message: "图片命名模型不在清单" },
      { path: "", code: "settings_patch_invalid", message: "文件级校验失败" },
    ],
  });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const banner = page.locator('[data-banner="field-errors"]');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("harness.provider");
  // M858：这些 code 已进 ERROR_COPY（D886 / D890），上屏读 deck 中文列而不是后端 message——
  // 合成 message 与 deck 措辞不同，正好用来区分「迁移生效」与「回落原 message」。
  await expect(banner).toContainText("当前使用项不可用");
  await expect(banner).toContainText("设置变更的格式不符合要求");
  await expect(page.locator('[data-auto-row="session_naming"] .lumir-set-error-outlet')).toContainText("命名指向的 provider 不可用");
  await expect(page.locator('[data-auto-row="attachment_naming"] .lumir-set-error-outlet')).toContainText("命名模型不可用");
  await expect(page.locator(".lumir-set-status")).toContainText("需要修正（4 项）");
  // 没有绑定到控件的错误：首错焦点落到通用错误横幅（而不是留在保存钮上）。
  await expect(banner).toBeFocused();
});

test("设置面板：settings_get 失败显示真实错误（横幅 + 状态行），不停在加载文案（r1 P2-4）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  // 读取失败的路径没有 provider 行可等（面板正确地停在错误态），因此不走 openSettings 的
  // 「等到列表出现」门槛，直接开面板后等错误横幅。
  await stubTauri(page, VAULT);
  await stubSettings(page, {
    snapshot: settingsSnapshot(),
    getError: { code: "config_parse_failed", message: "配置文件（合成路径）无法解析" },
  });
  await page.goto("/");
  await page.locator("html[lang]").waitFor({ state: "attached" });
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator('[data-banner="load-error"]')).toContainText("设置面读取失败");
  await expect(page.locator('[data-banner="load-error"]')).toContainText("无法解析");
  await expect(page.locator(".lumir-set-status")).toHaveText("读取设置失败，保存已禁用");
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
});

test("设置面板：配置文件状态横幅按 code 上屏（zh，带行号；不露 parser 内部串）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const internal = "expected value at line 3 column 7";
  await openSettings(page, {
    snapshot: settingsSnapshot({
      file: {
        state: "invalid",
        code: "config_invalid_json",
        message: `配置文件不是合法 JSON：${internal}`,
        line: 3,
        column: 7,
      },
      revision: null,
      providers: [],
      active: null,
    }),
  });
  const banner = page.locator('[data-banner="file"]');
  await expect(banner).toBeVisible();
  await expect(banner.locator(".lumir-set-banner-title")).toHaveText(COPY.D849.zh);
  // 正文 = D850（行号前缀）+ D941（按 code 取到的原因句）——不是后端 message。
  await expect(banner).toContainText(
    COPY.D850.zh.replace("{line}", "3").replace("{reason}", COPY.D941.zh),
  );
  // 负向断言配正观测：同一屏里路径（D851）确实在，且内部串不在。
  await expect(banner).toContainText("/tmp/lumir-visual/config.json");
  await expect(banner).not.toContainText(internal);
  // 整文件无效（没有可用部分）：面板读数是默认值（无 provider 的空态），D851 用覆盖句如实说
  // 「可用部分按文件内容生效，其余用默认值」——既不说「全部默认」，也不说文件值在生效。
  await expect(page.locator(".lumir-set-empty")).toBeVisible();
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(0);
  await expect(banner).toContainText(
    COPY.D851.zh.replace("{path}", "/tmp/lumir-visual/config.json"),
  );
  await expect(banner).not.toContainText("生效的是默认配置");
  // 只读态：保存禁用、恢复默认按钮隐藏（横幅优先级高于字段级提示）。
  await expect(page.locator(".lumir-set-actions .lumir-set-btn-primary")).toBeDisabled();
  await expect(page.locator(".lumir-set-foot > .lumir-set-btn-ghost")).toBeHidden();
});

test("设置面板：读取失败横幅在 en 下是英文、可行动，且不露 os 内部串", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const internal = "Permission denied (os error 13)";
  await openSettings(page, {
    language: "en",
    snapshot: settingsSnapshot({
      file: {
        state: "invalid",
        code: "config_read_failed",
        message: `无法读取配置文件：${internal}`,
        line: null,
        column: null,
      },
      revision: null,
      providers: [],
      active: null,
    }),
  });
  const banner = page.locator('[data-banner="file"]');
  await expect(banner).toBeVisible();
  await expect(banner.locator(".lumir-set-banner-title")).toHaveText(COPY.D849.en);
  await expect(banner).toContainText(COPY.D940.en);
  await expect(banner).toContainText("/tmp/lumir-visual/config.json");
  // en 档的 D851 同样是覆盖句（可用部分按文件内容生效，其余默认），且没有旧的全称断言。
  await expect(banner).toContainText(
    COPY.D851.en.replace("{path}", "/tmp/lumir-visual/config.json"),
  );
  await expect(banner).not.toContainText("the defaults are in effect");
  // 读失败没有可用部分：面板读数是默认空态。
  await expect(page.locator(".lumir-set-empty")).toBeVisible();
  // en 档不出现中文：标题、原因、路径句都取 English 列。
  await expect(banner).not.toContainText(/[\u3400-\u4dbf\u4e00-\u9fff]/);
  await expect(banner).not.toContainText("os error");
});

test("设置面板：结构不符但 harness 子树有效——覆盖句说「可用部分按文件内容生效」，面板读数是文件里的 provider", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const internal = 'invalid type: string "15", expected usize';
  await openSettings(page, {
    snapshot: settingsSnapshot({
      file: {
        state: "invalid",
        code: "config_invalid_structure",
        message: `配置文件不是合法 JSON：${internal}`,
        line: null,
        column: null,
      },
      revision: null,
      providers: [provider("kimi-work", "kimi")],
    }),
  });
  const banner = page.locator('[data-banner="file"]');
  await expect(banner).toBeVisible();
  // 覆盖句在屏（含路径），旧的全称断言不在。
  await expect(banner).toContainText(
    COPY.D851.zh.replace("{path}", "/tmp/lumir-visual/config.json"),
  );
  await expect(banner).not.toContainText("生效的是默认配置");
  // 语义核心：面板读数是**文件里的 harness 段**，不是默认空态——provider 行与该当前使用项
  // 徽标都在场（与 Rust `structural_invalid_file_is_readonly_but_shows_harness_best_effort` 同现场）。
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(1);
  await expect(page.locator(".lumir-set-provider-row").first()).toContainText("kimi-work");
  await expect(page.locator(".lumir-set-provider-row .lumir-set-current")).toBeVisible();
  await expect(page.locator(".lumir-set-empty")).toHaveCount(0);
  // 内部 serde 串不上屏；只读态照旧。
  await expect(banner).not.toContainText(internal);
  await expect(page.locator(".lumir-set-actions .lumir-set-btn-primary")).toBeDisabled();
});

test("设置面板：清 Key 后显示未配置；Base URL / Wire 恢复默认后按钮消失（r1 P2-6）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [
        provider("kimi-work", "kimi", {
          base_url: { kind: "present", value: "https://example.invalid/v1" },
          wire_api: { kind: "present", value: { kind: "string", text: "chat_completions" } },
        }),
      ],
    }),
  });
  const keyField = page.locator(".lumir-set-field").filter({ has: page.locator("#lumir-set-api-key") });
  await expect(keyField.locator(".lumir-set-field-state")).toHaveText("已配置");
  await keyField.locator(".lumir-set-btn-ghost", { hasText: "清除" }).click();
  await expect(keyField.locator(".lumir-set-field-state")).toHaveText("未配置");
  // Base URL 在基础区（始终可见），恢复默认按钮在显式值存在时可见，点掉后消失；Wire 仍在高级区。
  const baseReset = page.locator(".lumir-set-field").filter({ has: page.locator("#lumir-set-base-url") }).locator(".lumir-set-btn-link");
  await expect(baseReset).toBeVisible();
  await baseReset.click();
  await expect(baseReset).toBeHidden();
  await page.locator(".lumir-set-adv-toggle").click();
  const wireReset = page.locator(".lumir-set-field").filter({ has: page.locator("#lumir-set-wire") }).locator(".lumir-set-btn-link");
  await expect(wireReset).toBeVisible();
  await wireReset.click();
  await expect(wireReset).toBeHidden();
  // 恢复默认 = 删键：保存后这两个键被删除（由单测覆盖 patch 形状），这里只验显示面。
  await expect(page.locator("#lumir-set-base-url")).toHaveValue("");
});

// ---------------------------------------------------------------------------
// 8）r2 返修回归：重复 id 的草稿身份（删除 / 改名）、命名行错误节点
// ---------------------------------------------------------------------------

const DUPLICATE_ID_ERROR = {
  path: "providers[0].id",
  code: "settings_provider_id_duplicate",
  message: 'provider id "kimi-work" 已存在',
};

/** 打开面板 → 新增一条与已保存 kimi-work 同 id 的条目、填 Key → 保存被后端拒绝。
 *  回到「右列停在这条被拒新增自己的表单上」的现场。 */
async function openRejectedDuplicateAdd(page: Page): Promise<void> {
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "blocked-once", errors: [DUPLICATE_ID_ERROR] });
  await page.locator(".lumir-set-add").click();
  await page.locator("#lumir-set-add-id").fill("kimi-work");
  await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  await page.locator("#lumir-set-api-key").fill("test-key-duplicate");
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator("#lumir-set-draft-id")).toHaveAttribute("aria-invalid", "true");
}

async function settingsPatches(page: Page): Promise<Array<Record<string, any>>> {
  return page.evaluate(
    () => (window as unknown as { __settingsPatches: Array<Record<string, any>> }).__settingsPatches,
  );
}

test("设置面板：被拒的重复新增按草稿身份删除——已保存条目仍在、撤销不写进 patch（r2 P1-1）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openRejectedDuplicateAdd(page);

  // 右列是那条被拒新增（它有脏字段）：删除确认必须选中**它**，不是同 id 的已保存条目——
  // 「有未保存的修改」块只有带字段修改的那条才会出现，用它判定靶子选对了。
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator(".lumir-set-delete-card")).toBeVisible();
  await expect(page.locator('[data-delete-block="draft"]')).toHaveCount(1);
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();

  // 撤销后：已保存的 kimi-work 与 local-lab 都还在（前者没有被标成删除）。
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(2);
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="kimi-work"]')).toHaveCount(1);
  await expect(page.locator(".lumir-set-delete-card")).toHaveCount(0);
  await expect(page.locator("#lumir-set-base-url, #lumir-set-api-key").first()).toBeVisible();

  // 再做一次真实改动并保存：撤销从未落盘的新增项不该产生任何 provider 编辑，active 也不动。
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const second = (await settingsPatches(page))[1]!;
  expect(second.providers).toEqual([]);
  expect(second.active_provider).toBeUndefined();
});

test("设置面板：重复 id 新增改名不动已保存 provider 的 active 与两个命名目标（r2 P1-2）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      naming: {
        session: { provider: "kimi-work", model: "k3-256k" },
        attachment: { provider: "kimi-work", model: "k3-256k" },
      },
    }),
    apply: "blocked-once",
    errors: [DUPLICATE_ID_ERROR],
  });
  await page.locator(".lumir-set-add").click();
  await page.locator("#lumir-set-add-id").fill("kimi-work");
  await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator("#lumir-set-draft-id")).toHaveAttribute("aria-invalid", "true");

  // 只改正这条新增的 id。引用按 id 寻址：该 id 的实体是盘上那条已保存 provider。
  await page.locator("#lumir-set-draft-id").fill("kimi-personal");
  // 触发一次整页重绘再看界面口径：当前使用徽标留在已保存的 kimi-work 上（点开另一条再点回来）。
  await page.locator('.lumir-set-provider-row[data-provider-id="local-lab"]').click();
  await page.locator('.lumir-set-provider-row[data-provider-id="kimi-personal"]').click();
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="kimi-work"] .lumir-set-current')).toHaveCount(1);
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="kimi-personal"] .lumir-set-current')).toHaveCount(0);
  const sessionSelect = page.locator('[data-auto-row="session_naming"] select.lumir-set-naming-select').nth(0);
  const attachmentSelect = page.locator('[data-auto-row="attachment_naming"] select.lumir-set-naming-select').nth(0);
  await expect(sessionSelect).toHaveValue("kimi-work");
  await expect(attachmentSelect).toHaveValue("kimi-work");

  // 保存：patch 里只有这条新增（id 已改正），active 与命名目标都不带编辑。
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const second = (await settingsPatches(page))[1]!;
  expect(second.providers[0]).toMatchObject({ action: "add", id: "kimi-personal", preset: "kimi" });
  expect(second.active_provider).toBeUndefined();
  expect(second.naming).toBeUndefined();
});

test("设置面板：命名行的后端错误在编辑清错后从持久行里移除（r2 P2-4）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    apply: "blocked",
    errors: [{ path: "harness.session_naming.provider", code: "settings_naming_target_missing", message: "会话命名的新目标不可用" }],
  });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const outlet = page.locator('[data-auto-row="session_naming"] .lumir-set-error-outlet');
  await expect(outlet).toHaveCount(1);
  // M858：`settings_naming_target_missing` 已进 ERROR_COPY（D894），上屏是 deck 文案。
  await expect(outlet).toContainText("命名指向的 provider 不可用");
  await expect(page.locator(".lumir-set-status")).toContainText("需要修正");

  // 就地编辑（输入框 input 不走整页重绘）：错误出口与「需要修正」计数必须同时消失，
  // 不能只剩计数清零、错误文字还挂在持久行上。
  await page.locator("#lumir-set-api-key").fill("test-key-clears-error");
  await expect(outlet).toHaveCount(0);
  await expect(page.locator(".lumir-set-status")).not.toContainText("需要修正");
  // 再走一次整页重绘（切开关）：也不能把旧错误重新画出来。
  await page.locator('[data-auto-row="subagents"] [role="switch"]').click();
  await expect(page.locator('[data-auto-row="session_naming"] .lumir-set-error-outlet')).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 9）r3 返修回归：多笔未落盘新增的删除替代 / 改名归属、横幅撤销、冲突守住、Key 草稿意图
// ---------------------------------------------------------------------------

test("设置面板：mock 基线下两笔新增，删掉当前使用那笔时替代项写进 patch（r3 P1-1）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  // 只剩 mock 的配置：列表为空、当前使用项指向列表外的 mock（新增的第一条接管它）。
  await openSettings(page, { snapshot: settingsSnapshot({ providers: [], active: "mock" }) });
  for (const id of ["first", "second"]) {
    await page.locator(".lumir-set-add, .lumir-set-empty .lumir-set-btn-primary").first().click();
    await page.locator("#lumir-set-add-id").fill(id);
    await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
    await expect(page.locator(`.lumir-set-provider-row[data-provider-id="${id}"]`)).toHaveCount(1);
  }
  // 删当前使用项 first：确认里给替代项（second），而不是静默回落到 mock。
  await page.locator('.lumir-set-provider-row[data-provider-id="first"]').click();
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator('[data-delete-block="active"]')).toHaveCount(1);
  await expect(page.locator(".lumir-set-delete-card select").first()).toHaveValue("second");
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");

  const first = (await settingsPatches(page))[0]!;
  expect(first.active_provider).toEqual({ kind: "set", value: "second" });
  expect(first.providers.map((edit: any) => [edit.action, edit.id])).toEqual([["add", "second"]]);
});

test("设置面板：mock 基线 + 两笔同 id 新增，删当前第一笔——替代选择出现且 patch 带幸存 Add 与 active（r4 P1-1）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot({ providers: [], active: "mock" }) });
  for (let i = 0; i < 2; i += 1) {
    await page.locator(".lumir-set-add, .lumir-set-empty .lumir-set-btn-primary").first().click();
    await page.locator("#lumir-set-add-id").fill("same");
    await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  }
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(2);

  // 第一笔接管了当前使用。危险区不能把「列表里还有另一笔同 id 新增」说成「这是最后一个 provider」。
  await page.locator(".lumir-set-provider-row").nth(0).click();
  await expect(page.locator(".lumir-set-danger-desc")).not.toContainText("最后一个");

  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator('[data-delete-block="active"]')).toHaveCount(1);
  await expect(page.locator(".lumir-set-delete-card select").first()).toHaveValue("same");
  await expect(page.locator(".lumir-set-delete-card")).not.toContainText("这是最后一个 provider");
  await page.locator(".lumir-set-delete-card .lumir-set-btn-danger").click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");

  const patch = (await settingsPatches(page))[0]!;
  expect(patch.providers).toEqual([{ action: "add", id: "same", preset: "kimi" }]);
  expect(patch.active_provider).toEqual({ kind: "set", value: "same" });
});

test("设置面板：两笔同 id 新增改第一笔，active 跟着它走（不静默转给第二笔，r3 P1-2）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot({ providers: [], active: null }) });
  for (let i = 0; i < 2; i += 1) {
    await page.locator(".lumir-set-add, .lumir-set-empty .lumir-set-btn-primary").first().click();
    await page.locator("#lumir-set-add-id").fill("same");
    await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  }
  await expect(page.locator(".lumir-set-provider-row")).toHaveCount(2);
  // 选中第一笔并改名（两笔同 id，按行序取第一条）。
  await page.locator(".lumir-set-provider-row").nth(0).click();
  await page.locator("#lumir-set-draft-id").fill("renamed");
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");

  const patch = (await settingsPatches(page))[0]!;
  expect(patch.providers.map((edit: any) => edit.id)).toEqual(["renamed", "same"]);
  expect(patch.active_provider).toEqual({ kind: "set", value: "renamed" });
});

test("设置面板：两笔同 id 新增改第二笔，第一笔的 active 留在原 id（反方向，r3 P1-2）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot({ providers: [], active: null }) });
  for (let i = 0; i < 2; i += 1) {
    await page.locator(".lumir-set-add, .lumir-set-empty .lumir-set-btn-primary").first().click();
    await page.locator("#lumir-set-add-id").fill("same");
    await page.locator(".lumir-set-add-card .lumir-set-btn-primary").click();
  }
  // 第一笔接管了 active（空配置新增首项）。改**第二笔**的 id：引用持有者是第一笔，不能被带走。
  await page.locator(".lumir-set-provider-row").nth(1).click();
  await page.locator("#lumir-set-draft-id").fill("other");
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patch = (await settingsPatches(page))[0]!;
  expect(patch.providers.map((edit: any) => edit.id)).toEqual(["same", "other"]);
  expect(patch.active_provider).toEqual({ kind: "set", value: "same" });
});

test("设置面板：字段错误 / 保存失败横幅在输入框就地编辑后撤销（r3 P2-3）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  // ① 后端 blocked 的字段错误（active + 文件级）→ 通用错误横幅。
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    apply: "blocked",
    errors: [
      { path: "harness.provider", code: "settings_active_provider_missing", message: "替代的当前使用项不可用" },
      { path: "", code: "settings_patch_invalid", message: "文件级校验失败" },
    ],
  });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const fieldBanner = page.locator('[data-banner="field-errors"]');
  await expect(fieldBanner).toBeVisible();
  await page.locator("#lumir-set-api-key").fill("test-key-clears-banner");
  await expect(fieldBanner).toHaveCount(0);

  // ② 保存失败（IPC 抛错）→ save-error 横幅，同样在就地编辑后撤销。
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    applyThrowsOnce: { code: "ipc_write_failed", message: "写入失败（合成）" },
  });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const saveBanner = page.locator('[data-banner="save-error"]');
  await expect(saveBanner).toBeVisible();
  await expect(saveBanner).toContainText("写入失败（合成）");
  await page.locator("#lumir-set-api-key").fill("test-key-clears-save-error");
  await expect(saveBanner).toHaveCount(0);
});

test("设置面板：冲突后继续编辑仍守住 conflict 与两个动作，底栏保存不再启用（r3 P2-4）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "conflict" });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  const banner = page.locator('[data-banner="conflict"]');
  await expect(banner).toBeVisible();

  // 冲突未解决时就地编辑：横幅与两个动作必须在，模式仍是 conflict（底栏保存保持禁用）。
  await page.locator("#lumir-set-api-key").fill("test-key-after-conflict");
  await expect(banner).toBeVisible();
  await expect(banner.locator(".lumir-set-btn")).toHaveText(["重新载入", "仍然保存"]);
  await expect(page.locator(".lumir-set-status")).toContainText("外部冲突");
  await expect(page.locator(".lumir-set-actions .lumir-set-btn-primary")).toBeDisabled();

  // 整页重绘同样不丢：切一次开关后横幅仍在、动作仍可用。
  await page.locator('[data-auto-row="subagents"] [role="switch"]').click();
  await expect(banner).toBeVisible();
  await expect(banner.locator(".lumir-set-btn").last()).toBeEnabled();
});

test("设置面板：清除 Key → 输入替换 → 再清空，仍发 api_key.clear 且显示未配置（r3 P2-5）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const keyField = page.locator(".lumir-set-field").filter({ has: page.locator("#lumir-set-api-key") });
  const state = keyField.locator(".lumir-set-field-state");
  await expect(state).toHaveText("已配置");
  await keyField.locator(".lumir-set-btn-ghost", { hasText: "清除" }).click();
  await expect(state).toHaveText("未配置");
  // 输入替换值再整个删掉：草稿意图必须回到「清除」，界面同步回「未配置」。
  await page.locator("#lumir-set-api-key").fill("replacement-key");
  await expect(state).toHaveText("待保存");
  await page.locator("#lumir-set-api-key").fill("");
  await expect(state).toHaveText("未配置");
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("已保存");
  const patch = (await settingsPatches(page))[0]!;
  expect(patch.providers[0].api_key).toEqual({ kind: "clear" });
});

// ---------------------------------------------------------------------------
// 10）底栏「取消」= 关闭（M799）：干净直关 / 脏草稿先确认 / 放弃后关闭且不写盘 / 保存中禁用
//
// 旧语义是「把草稿恢复成已保存配置、面板留着」，Alex 已否定（它满足不了「放弃修改」的目的，也
// 与按钮名对不上）。新语义与 × / Escape / 点遮罩同一条 requestClose：放弃一律走关闭，重新打开
// 时草稿按已保存值重建。这组用例因此必须能区分两种语义——旧实现下第一条断言（面板关闭）就会红。
// ---------------------------------------------------------------------------

const CANCEL_BUTTON = ".lumir-set-actions .lumir-set-btn:not(.lumir-set-btn-primary)";

test("设置面板：干净草稿点「取消」直接关闭（无确认、不调 settings_apply）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const cancel = page.locator(CANCEL_BUTTON);
  // 名称仍是「取消」：它现在表示关闭对话框，与常见对话框的 Cancel 一致。
  await expect(cancel).toHaveText("取消");
  await expect(cancel).toBeEnabled();
  await expect(page.locator(".lumir-set-status")).toHaveText("没有未保存的修改");

  await cancel.click();
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
  // 干净草稿没什么可放弃：不出现两步确认。
  await expect(page.locator(".lumir-set-discard")).toBeHidden();
  // 关闭不是保存：settings_apply 一次都没发过。
  expect(await page.evaluate(() => (window as unknown as { __settingsPatches?: unknown[] }).__settingsPatches ?? [])).toEqual([]);
  expect(await page.locator("#app").evaluate((node) => (node as HTMLElement).inert)).toBe(false);
});

test("设置面板：脏草稿点「取消」先给放弃确认；继续编辑保留草稿，确认放弃后关闭且未写盘", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const cancel = page.locator(CANCEL_BUTTON);
  const flag = page.locator('[data-auto-row="auto_compact"] [role="switch"]');
  await expect(flag).toHaveAttribute("aria-checked", "true");

  await flag.click();
  await expect(flag).toHaveAttribute("aria-checked", "false");
  await expect(page.locator(".lumir-set-status")).toHaveText("有未保存的修改");

  // 脏草稿：先确认，不关闭。（旧语义在这里会把开关恢复成已保存值并留在面板里。）
  await cancel.click();
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-discard-title")).toHaveText("放弃未保存的修改？");
  await expect(page.locator(".lumir-set-actions")).toBeHidden();

  // 继续编辑：草稿原样保留（开关仍是关、仍是脏），底栏动作回来。
  await page.locator(".lumir-set-discard .lumir-set-btn", { hasText: "继续编辑" }).click();
  await expect(page.locator(".lumir-set-discard")).toBeHidden();
  await expect(page.locator(".lumir-set-actions")).toBeVisible();
  await expect(flag).toHaveAttribute("aria-checked", "false");
  await expect(page.locator(".lumir-set-status")).toHaveText("有未保存的修改");

  // 再来一次并确认放弃：关闭面板，全程没有 settings_apply。
  await cancel.click();
  await expect(page.locator(".lumir-set-discard")).toBeVisible();
  await page.locator(".lumir-set-discard .lumir-set-btn-danger").click();
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __settingsPatches?: unknown[] }).__settingsPatches ?? [])).toEqual([]);

  // 重新打开：草稿按已保存值重建（开关回到开）——关闭路径真的丢弃了草稿，而不是留着旧草稿。
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
  await expect(page.locator('[data-auto-row="auto_compact"] [role="switch"]')).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".lumir-set-status")).toHaveText("没有未保存的修改");
});

test("设置面板：保存中「取消」禁用（关闭路径也被挡在请求期间之外）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "pending" });
  const cancel = page.locator(CANCEL_BUTTON);
  await expect(cancel).toBeEnabled();

  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toHaveText("保存中…");
  await expect(cancel).toBeDisabled();
  await expect(page.locator(".lumir-set-close")).toBeDisabled();
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
});

test("网页访问：独立两键、真实 provider、origin 新增/单删/全清统一进入 settings_apply", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({
      providers: [provider("deepseek-work", "deepseek")],
      web_access: {
        enabled: { kind: "absent" },
        approval: { kind: "absent" },
        backend: { kind: "absent" },
        tavily_key: { state: "unset" },
        effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid" },
        invalid: null,
        provider: { provider: "deepseek", provider_id: "deepseek-work", status: "ready" },
        origins: ["https://example.com", "https://example.org:8443"],
      },
    }),
  });
  const web = page.locator("[data-web-access]");
  await expect(web).toBeVisible();
  await expect(page.locator("[data-auto-row]")).toHaveCount(4);
  await expect(web.locator("[data-web-provider-status]")).toContainText("deepseek-work");
  await expect(web.locator("[data-web-origin-remove]")).toHaveCount(2);

  if (process.env.LUMIR_WEB_CANDIDATE_DIR !== undefined) {
    mkdirSync(process.env.LUMIR_WEB_CANDIDATE_DIR, { recursive: true });
    await page.locator(".lumir-set-body").evaluate((node) => {
      (node as HTMLElement).scrollTop = 0;
    });
    await page.locator(".lumir-set-panel").screenshot({
      path: join(process.env.LUMIR_WEB_CANDIDATE_DIR, "settings-web-access-top.png"),
    });
  }

  await web.locator("[data-web-enabled]").click();
  await web.locator("[data-web-approval]").selectOption("ask");
  await web.locator("[data-web-origin-input]").fill("HTTPS://EXAMPLE.NET:443/a?q=1");
  await web.locator("[data-web-origin-add]").click();
  await page.locator(".lumir-set-btn-primary").click();
  let patches = await appliedPatches(page);
  expect(patches.at(-1)).toMatchObject({
    web_access: {
      enabled: { kind: "set", value: false },
      approval: { kind: "set", value: "ask" },
      add_origin: "HTTPS://EXAMPLE.NET:443/a?q=1",
    },
  });

  await web.locator('[data-web-origin-remove="https://example.com"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  patches = await appliedPatches(page);
  expect(patches.at(-1)).toMatchObject({
    web_access: { remove_origin: "https://example.com" },
  });

  await web.locator("[data-web-origin-clear]").click();
  await page.locator(".lumir-set-btn-primary").click();
  patches = await appliedPatches(page);
  expect(patches.at(-1)).toMatchObject({ web_access: { clear_origins: true } });

  await web.locator("[data-web-provider-jump]").click();
  await expect(page.locator('.lumir-set-provider-row[data-provider-id="deepseek-work"]')).toHaveAttribute("aria-current", "true");

  if (process.env.LUMIR_WEB_CANDIDATE_DIR !== undefined) {
    mkdirSync(process.env.LUMIR_WEB_CANDIDATE_DIR, { recursive: true });
    await page.locator(".lumir-set-body").evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await page.locator(".lumir-set-panel").screenshot({
      path: join(process.env.LUMIR_WEB_CANDIDATE_DIR, "settings-web-access.png"),
    });
  }
});

test("网页访问：页级还原取消旧 origin 意图，后续 Web 字段编辑优先保存", async ({ page }) => {
  await openSettings(page, {
    snapshot: settingsSnapshot({
      web_access: {
        enabled: { kind: "present", value: { kind: "bool", text: "false" } },
        approval: { kind: "present", value: { kind: "string", text: "ask" } },
        backend: { kind: "absent" },
        tavily_key: { state: "unset" },
        effective: { enabled: false, approval: "ask", backend: "deepseek", status: "valid" },
        invalid: null,
        provider: { provider: null, provider_id: null, status: "not_evaluated" },
        origins: ["https://example.com"],
      },
    }),
  });
  const web = page.locator("[data-web-access]");
  await expect(web.locator("[data-web-origin-remove]")).toHaveCount(1);
  await web.locator("[data-web-origin-clear]").click();
  await page.locator(".lumir-set-foot > button:first-child").click();
  await web.locator("[data-web-enabled]").click();
  await web.locator("[data-web-approval]").selectOption("ask");
  await page.locator(".lumir-set-btn-primary").click();
  const patches = await appliedPatches(page);
  expect(patches.at(-1)).toMatchObject({
    web_access: {
      enabled: { kind: "set", value: false },
      approval: { kind: "set", value: "ask" },
    },
  });
  expect(patches.at(-1)?.web_access).not.toHaveProperty("clear_origins");
  await expect(web.locator("[data-web-origin-remove]")).toHaveCount(1);
});

test("网页访问：provider 异常状态显示并跳转，无条目时落到 DeepSeek 添加管理面", async ({ page }) => {
  const cases = [
    {
      status: "missing_key",
      text: COPY.D1001.zh,
      providers: [provider("deepseek-no-key", "deepseek", { configured: false, status: "missing_key", api_key: { state: "unset" } })],
      destination: "deepseek-no-key",
    },
    {
      status: "ambiguous",
      text: COPY.D1002.zh,
      providers: [provider("deepseek-one", "deepseek"), provider("deepseek-two", "deepseek")],
      destination: "deepseek-one",
    },
    {
      status: "custom_base_url",
      text: COPY.D1003.zh,
      providers: [provider("deepseek-custom", "deepseek", {
        base_url: { kind: "present", value: "https://example.invalid/v1" },
        effective: {
          official_base_url: "https://api.deepseek.com",
          base_url: "https://example.invalid/v1",
          wire_api: "responses",
          models: [modelDraft("deepseek-chat", true, true, 131072)],
        },
      })],
      destination: "deepseek-custom",
    },
  ];
  for (const item of cases) {
    const statusPage = await page.context().newPage();
    await openSettings(statusPage, {
      snapshot: settingsSnapshot({
        providers: item.providers,
        active: item.providers[0]!.id,
        web_access: {
          enabled: { kind: "absent" },
          approval: { kind: "absent" },
          backend: { kind: "absent" },
          tavily_key: { state: "unset" },
          effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid" },
          invalid: null,
          provider: { provider: null, provider_id: null, status: item.status },
          origins: [],
        },
      }),
    });
    await expect(statusPage.locator("[data-web-provider-status]")).toHaveText(item.text);
    await statusPage.locator("[data-web-provider-jump]").click();
    await expect(statusPage.locator(`.lumir-set-provider-row[data-provider-id="${item.destination}"]`)).toHaveAttribute("aria-current", "true");
    await statusPage.close();
  }

  await openSettings(page, { snapshot: settingsSnapshot({ providers: [], active: null }) });
  await expect(page.locator("[data-web-provider-status]")).toHaveText(COPY.D1000.zh);
  await page.locator("[data-web-provider-jump]").click();
  await expect(page.locator("#lumir-set-add-id")).toBeVisible();
  await expect(page.locator('[data-preset="deepseek"]')).toHaveAttribute("aria-pressed", "true");
});


const SETTINGS_WIDTH_REVIEW_DIR = process.env.LUMIR_SETTINGS_WIDTH_REVIEW_DIR;

test("设置阅读节候选：三主题与窄窗，range 完整可见且不溢出", async ({ page }) => {
  for (const item of [
    { theme: "light", width: 1200 },
    { theme: "dark", width: 1200 },
    { theme: "eink", width: 1200 },
    { theme: "light", width: 900 },
    { theme: "light", width: 560 },
  ] as const) {
    await page.setViewportSize({ width: item.width, height: 800 });
    await openSettings(page, { snapshot: settingsSnapshot() });
    await setTheme(page, item.theme);
    await expect(page.locator("#lumir-settings-content-width")).toBeVisible();
    const panel = await page.locator(".lumir-set-panel").boundingBox();
    expect(panel).not.toBeNull();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(item.width);
    if (SETTINGS_WIDTH_REVIEW_DIR !== undefined) {
      mkdirSync(SETTINGS_WIDTH_REVIEW_DIR, { recursive: true });
      await page.locator(".lumir-set-body").evaluate((node) => { (node as HTMLElement).scrollTop = 0; });
      await page.screenshot({
        path: join(SETTINGS_WIDTH_REVIEW_DIR, `settings-${item.theme}-${item.width}.png`),
        animations: "disabled",
      });
    }
    await page.keyboard.press("Escape");
  }
});

test("网页访问：说明行按后端分流——DeepSeek 保留 5 元 / 1000 次，Tavily 显示 credits", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const desc = page.locator("[data-web-access] .lumir-set-auto-desc").first();
  await expect(desc).toContainText("每次成功请求 5 元 / 1000 次");
  await expect(desc).not.toContainText("credits");

  // 切到 Tavily（草稿态）：说明行换成 Tavily credits，DeepSeek 价格不再出现（P2-2 双向判据）。
  await page.locator('[data-web-backend="tavily"]').check();
  await expect(desc).toContainText("1,000 credits");
  await expect(desc).toContainText("搜索与抓取都走 Tavily");
  await expect(desc).not.toContainText("5 元 / 1000 次");
  await expect(page.locator("[data-web-tavily-key]")).toBeVisible();

  // 切回 DeepSeek：价格恢复，credits 说明退场。
  await page.locator('[data-web-backend="deepseek"]').check();
  await expect(desc).toContainText("每次成功请求 5 元 / 1000 次");
  await expect(desc).not.toContainText("credits");
  await expect(page.locator("[data-web-tavily-key]")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// change add-eink-error-markers-dec11：错误态的非色彩标记（三主题）与保存被挡 / 写盘失败的指引
// ---------------------------------------------------------------------------
//
// 判据是**计算样式**（结构层，CI 照跑）：左条宽度 / 线型、字重、::before 生成内容、边线宽度、颜色。
// 每条正向断言都配一条同屏的反向观测（提示句 / 普通输入框 / 普通状态不带标记），否则
// 「标记误加到所有元素上」也会是绿的（REVIEW.md「断言等价于子串」条）。三主题字段错误各有一张
// 整面板像素基线（11-field-error-*，lead 按 Alex 授权代为过目后新建）。

interface MarkerReadout {
  borderLeftWidth: string;
  borderLeftStyle: string;
  borderLeftColor: string;
  borderTopWidth: string;
  fontWeight: string;
  before: string;
  color: string;
}

async function markerOf(page: Page, selector: string): Promise<MarkerReadout> {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el === null) throw new Error("找不到元素：" + sel);
    const style = getComputedStyle(el);
    return {
      borderLeftWidth: style.borderLeftWidth,
      borderLeftStyle: style.borderLeftStyle,
      borderLeftColor: style.borderLeftColor,
      borderTopWidth: style.borderTopWidth,
      fontWeight: style.fontWeight,
      before: getComputedStyle(el, "::before").content,
      color: style.color,
    };
  }, selector);
}

/** 当前主题下 `--danger` 解析成的计算色（用探针元素读，避免手写 rgb 字面量与 token 漂移）。 */
async function dangerColor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
}

function isAchromatic(rgb: string): boolean {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (match === null) return false;
  return match[1] === match[2] && match[2] === match[3];
}

/** 被挡夹具：当前选中的 kimi-work 的 Key 错误 + 另一条 provider（local-lab，未选中、不在 DOM 里）的
 *  模型 window 错误——后者就是「视野之外的那一处」。 */
const BLOCKED_TWO_ERRORS = [
  { path: "harness.providers.kimi-work.api_key", code: "harness_api_key_missing", message: "Key 不能为空（合成）" },
  { path: "harness.providers.local-lab.models[0].window", code: "harness_model_window_invalid", message: "window 超出范围（合成）" },
];

async function openBlockedTwo(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot(), apply: "blocked", errors: BLOCKED_TWO_ERRORS });
  await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
  await page.locator(".lumir-set-btn-primary").click();
  await expect(page.locator(".lumir-set-status")).toContainText("需要修正（2 项）");
}

for (const theme of ["light", "dark", "eink"] as const) {
  test(`错误态非色彩标记 / ${theme}：字段错误句带 3px 左条 + 600 + ✕，提示句不带；错态输入框 2px、普通 1px（add-eink-error-markers-dec11）`, async ({ page }) => {
    await openBlockedTwo(page);
    await setTheme(page, theme);
    const danger = await dangerColor(page);

    const error = await markerOf(page, "#lumir-set-key-error-kimi-work");
    expect(error.borderLeftWidth).toBe("3px");
    expect(error.borderLeftStyle).toBe("solid");
    expect(error.borderLeftColor).toBe(danger);
    expect(error.fontWeight).toBe("600");
    expect(error.before).toContain("✕");
    // 错误句文字色沿用 --danger（light / dark 是红，eink 是黑）。
    expect(error.color).toBe(danger);

    // 反向：同一字段的提示句不带任何一项。
    const hint = await markerOf(page, ".lumir-set-field:has(#lumir-set-api-key) .lumir-set-hint");
    expect(hint.borderLeftWidth).toBe("0px");
    expect(hint.fontWeight).not.toBe("600");
    expect(hint.before).toBe("none");

    // 错态输入框 2px，同页普通输入框 1px。
    const invalid = await markerOf(page, "#lumir-set-api-key");
    expect(invalid.borderTopWidth).toBe("2px");
    expect(invalid.borderLeftColor).toBe(danger);
    const plain = await markerOf(page, ".lumir-set-model-row .lumir-set-mi");
    expect(plain.borderTopWidth).toBe("1px");

    // 汇总横幅：5px 左条、其余 1px、首行 ✕；底栏错误态：✕ + 600。
    const banner = await markerOf(page, '[data-banner="field-errors"]');
    expect(banner.borderLeftWidth).toBe("5px");
    expect(banner.borderTopWidth).toBe("1px");
    const title = await markerOf(page, '[data-banner="field-errors"] > .lumir-set-banner-title');
    expect(title.before).toContain("✕");
    const status = await markerOf(page, ".lumir-set-status");
    expect(status.fontWeight).toBe("600");
    expect(status.before).toContain("✕");
    // 「✕」是生成内容：不进可见文本（既有 toContainText / toHaveText 断言不受影响）。
    await expect(page.locator(".lumir-set-status")).toHaveText("需要修正（2 项）");

    if (theme === "eink") {
      // eink 严格单色：全部错误呈现面无彩色。
      for (const value of [error.color, error.borderLeftColor, invalid.borderLeftColor, banner.borderLeftColor, status.color]) {
        expect(isAchromatic(value), "eink 下出现彩色：" + value).toBe(true);
      }
    } else {
      // light / dark 保留红色增强：--danger 本身是彩色。
      expect(isAchromatic(danger), theme + " 的 --danger 应为彩色").toBe(false);
    }

    // 像素基线（lead 2026-12-12 按 Alex 授权代为过目、准许新建）：三主题各一张整面板。
    await panelScreenshot(page, `11-field-error-${theme}`);
  });
}

test("保存被挡的汇总横幅：逐条列出两处错误（含未选中 provider 的那处），N 等于条目数；点击视野外那条后控件滚入视野并聚焦（add-eink-error-markers-dec11）", async ({ page }) => {
  await openBlockedTwo(page);
  const banner = page.locator('[data-banner="field-errors"]');
  await expect(banner.locator(".lumir-set-banner-title")).toHaveText("保存未生效：需要修正 2 处");
  const items = banner.locator(".lumir-set-summary-item");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("kimi-work · API Key");
  await expect(items.nth(1)).toContainText("local-lab");
  // 原因取文案表（errorText），不是合成 message。
  await expect(items.nth(1)).not.toContainText("（合成）");
  // 视野外那处：local-lab 未选中，它的模型行此刻不在 DOM 里。
  await expect(page.locator('.lumir-set-provider-row[aria-current="true"]')).toContainText("kimi-work");
  await items.nth(1).locator(".lumir-set-summary-link").click();
  await expect(page.locator('.lumir-set-provider-row[aria-current="true"]')).toContainText("local-lab");
  const target = page.locator('.lumir-set-model-row[data-model-index="0"] [aria-invalid="true"]');
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
});

test("保存被挡：滚到最下方点底栏「转到第一处」→ 第一处错误控件滚入视野并聚焦；汇总横幅粘顶（add-eink-error-markers-dec11）", async ({ page }) => {
  await openBlockedTwo(page);
  const jump = page.locator(".lumir-set-status-jump");
  await expect(jump).toBeVisible();
  await expect(jump).toHaveText("转到第一处");
  const body = page.locator(".lumir-set-body");
  await body.evaluate((node) => {
    (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
  });
  // 粘顶：滚到底后横幅仍贴着正文区顶部（不随滚动移出）。
  const geometry = await page.evaluate(() => {
    const bodyEl = document.querySelector(".lumir-set-body")!;
    const slot = document.querySelector(".lumir-set-banner-slot")!;
    return { scrollTop: bodyEl.scrollTop, body: bodyEl.getBoundingClientRect().top, slot: slot.getBoundingClientRect().top };
  });
  expect(geometry.scrollTop, "夹具必须真的能滚动").toBeGreaterThan(50);
  expect(Math.abs(geometry.slot - geometry.body)).toBeLessThan(1);
  await jump.click();
  await expect(page.locator("#lumir-set-api-key")).toBeFocused();
  await expect(page.locator("#lumir-set-api-key")).toBeInViewport();
  // 键盘可达：跳转钮是原生按钮，紧跟状态行（DOM 序 = 视觉序）。
  const order = await page.evaluate(() => {
    const status = document.querySelector(".lumir-set-status")!;
    return status.nextElementSibling?.classList.contains("lumir-set-status-jump") ?? false;
  });
  expect(order).toBe(true);
});

test("写盘失败：滚到下半部后保存抛错 → 底栏错误态「保存失败」+「转到说明」，说明横幅粘顶在视野内，草稿未丢（add-eink-error-markers-dec11）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot(),
    applyThrowsOnce: { code: "ipc_write_failed", message: "写入失败（合成）" },
  });
  const switchEl = page.locator('[data-auto-row="auto_compact"] [role="switch"]');
  await switchEl.scrollIntoViewIfNeeded();
  await switchEl.click();
  const checkedBefore = await switchEl.getAttribute("aria-checked");
  const body = page.locator(".lumir-set-body");
  await body.evaluate((node) => {
    (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
  });
  await page.locator(".lumir-set-btn-primary").click();
  const status = page.locator(".lumir-set-status");
  await expect(status).toHaveText("保存失败，改动未写入");
  await expect(status).toHaveAttribute("data-tone", "error");
  await expect(status).not.toHaveText("有未保存的修改");
  const banner = page.locator('[data-banner="save-error"]');
  await expect(banner).toBeInViewport();
  const geometry = await page.evaluate(() => {
    const bodyEl = document.querySelector(".lumir-set-body")!;
    const slot = document.querySelector(".lumir-set-banner-slot")!;
    return { scrollTop: bodyEl.scrollTop, body: bodyEl.getBoundingClientRect().top, slot: slot.getBoundingClientRect().top };
  });
  expect(geometry.scrollTop, "保存失败不得把正文滚回顶部来「显示」横幅").toBeGreaterThan(50);
  expect(Math.abs(geometry.slot - geometry.body)).toBeLessThan(1);
  const jump = page.locator(".lumir-set-status-jump");
  await expect(jump).toHaveText("转到说明");
  await jump.click();
  await expect(banner).toBeFocused();
  // 草稿未丢：开关仍是保存前的那个值，保存钮仍可用（还能再存）。
  await expect(switchEl).toHaveAttribute("aria-checked", checkedBefore ?? "");
  await expect(page.locator(".lumir-set-btn-primary")).toBeEnabled();
  // 编辑即回到普通脏态：错误态与跳转钮一起撤下。
  await switchEl.click();
  await switchEl.click();
  await expect(status).toHaveText("有未保存的修改");
  await expect(jump).toBeHidden();
});

test("汇总条目很多（11 条）时：列表限高内部滚动，粘顶横幅不盖住跳转目标（900×700 与 1200×800；评审 r1 P3-6）", async ({ page }) => {
  // 改前实测（900×700）：横幅槽 260px，三次跳转的目标全部落在横幅下面（elementFromPoint 命中横幅）。
  for (const size of [{ width: 900, height: 700 }, { width: 1200, height: 800 }]) {
    await page.setViewportSize(size);
    const models = Array.from({ length: 10 }, (_, i) => modelDraft("m" + i, true, false, 131072));
    const errors = [
      { path: "harness.providers.kimi-work.api_key", code: "harness_api_key_missing", message: "Key（合成）" },
      ...models.map((_, i) => ({ path: "harness.providers.kimi-work.models[" + i + "].window", code: "harness_model_window_invalid", message: "window（合成）" })),
    ];
    await openSettings(page, { snapshot: settingsSnapshot({ providers: [provider("kimi-work", "kimi", { models })] }), apply: "blocked", errors });
    await page.locator('[data-auto-row="auto_compact"] [role="switch"]').click();
    await page.locator(".lumir-set-btn-primary").click();
    await expect(page.locator(".lumir-set-summary-item")).toHaveCount(11);
    await expect(page.locator(".lumir-set-status")).toHaveText("需要修正（11 项）");
    const list = await page.locator(".lumir-set-summary-list").evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      overflowY: getComputedStyle(el).overflowY,
    }));
    expect(list.overflowY).toBe("auto");
    expect(list.scrollHeight, "夹具必须让列表超出限高").toBeGreaterThan(list.clientHeight);
    const links = page.locator(".lumir-set-summary-link");
    for (const index of [0, 5, 10]) {
      await links.nth(index).click();
      const probe = await page.evaluate(() => {
        const target = document.activeElement as HTMLElement;
        const r = target.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return {
          isInput: target.tagName === "INPUT",
          covered: !(hit === target || target.contains(hit as Node)),
          slotBottom: document.querySelector(".lumir-set-banner-slot")!.getBoundingClientRect().bottom,
          targetTop: r.top,
        };
      });
      expect(probe.isInput, "第 " + (index + 1) + " 条跳转后焦点应在输入框").toBe(true);
      expect(probe.covered, size.width + " 宽下第 " + (index + 1) + " 条的目标被粘顶横幅盖住").toBe(false);
      expect(probe.targetTop).toBeGreaterThanOrEqual(probe.slotBottom);
    }
  }
});
// ---------------------------------------------------------------------------
// 审查模型：自动化节内独立目标区（change add-reviewer-selector-dec22）
// ---------------------------------------------------------------------------

test("设置面板：审查模型区默认跟随当前 provider——标题 / 两个选择器 aria-label / 一行说明（新区域基线）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot() });
  const review = page.locator(".lumir-set-review");
  await review.scrollIntoViewIfNeeded();
  await expect(review).toBeVisible();
  await expect(review.locator(".lumir-set-review-title")).toHaveText(COPY.D1454.zh);
  const selects = review.locator("select");
  await expect(selects).toHaveCount(2);
  await expect(selects.nth(0)).toHaveAttribute("aria-label", COPY.D805.zh.replace("{label}", COPY.D1454.zh));
  await expect(selects.nth(1)).toHaveAttribute("aria-label", COPY.D806.zh.replace("{label}", COPY.D1454.zh));
  const note = review.locator(".lumir-set-auto-effective");
  await expect(note).toHaveCount(1);
  await expect(note).toContainText(COPY.D826.zh);
  await expect(note).toContainText(COPY.D1460.zh);
  await expect(note).toContainText(COPY.D1461.zh);
  await expectScreenshot(review, "12-review-default.png");
});

test("设置面板：审查模型显式目标 + 声明 JSON 的模型——说明行 / 模型选项 JSON 后缀（新区域基线）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const providers = [
    provider("kimi-work", "kimi"),
    provider("local-lab", "generic", {
      model: "local-json",
      models: [
        modelDraft("local-json", false, false, 131072, true),
        modelDraft("local-chat", false, false, 131072, false),
      ],
    }),
  ];
  await openSettings(page, {
    snapshot: settingsSnapshot({ providers, review: { provider: "local-lab", model: "local-json" } }),
  });
  const review = page.locator(".lumir-set-review");
  await review.scrollIntoViewIfNeeded();
  await expect(review).toBeVisible();
  const selects = review.locator("select");
  await expect(selects).toHaveCount(2);
  await expect(selects.nth(0)).toHaveValue("local-lab");
  await expect(selects.nth(1)).toHaveValue("local-json");
  const note = review.locator(".lumir-set-auto-effective");
  await expect(note).toContainText(COPY.D827.zh);
  await expect(note).toContainText(COPY.D1458.zh);
  const modelLabels = await selects.nth(1).locator("option").allTextContents();
  expect(modelLabels.some((label) => label.includes(COPY.D1463.zh))).toBe(true);
  expect(modelLabels.some((label) => label.includes(COPY.D1464.zh))).toBe(true);
  await expectScreenshot(review, "13-review-json.png");
});

test("设置面板：删除被审查模型引用的 provider → 删除确认列出审查引用与替代目标选择", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, {
    snapshot: settingsSnapshot({ review: { provider: "kimi-work", model: "k3-256k" } }),
  });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  await expect(page.locator(".lumir-set-delete-card")).toBeVisible();
  const block = page.locator('[data-delete-block="review"]');
  await expect(block).toBeVisible();
  await expect(block).toContainText(COPY.D1462.zh);
  await expect(block).toContainText(COPY.D1465.zh);
  await expect(block.locator(".lumir-set-label")).toHaveText(COPY.D1454.zh);
  const select = block.locator("select");
  await expect(select).toBeVisible();
  const options = await select.locator("option").allTextContents();
  expect(options).toContain(COPY.D786.zh);
  expect(options).toContain("local-lab");
  await expect(select).toHaveValue("follow");
});

test("设置面板：删除当前使用项且审查目标跟随当前 → 明说审查目标会随新的当前 provider 变化", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, { snapshot: settingsSnapshot({ review: { provider: null, model: "k3-256k" } }) });
  await page.locator(".lumir-set-danger .lumir-set-btn-danger").click();
  const active = page.locator('[data-delete-block="active"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText(COPY.D1466.zh);
  await expect(page.locator('[data-delete-block="review"]')).toHaveCount(0);
});

test("设置面板：改审查目标并保存 → patch 携带 review（provider / model）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const providers = [
    provider("kimi-work", "kimi"),
    provider("local-lab", "generic", {
      model: "local-chat",
      models: [modelDraft("local-chat", false, false, 131072, false), modelDraft("local-json", false, false, 131072, true)],
    }),
  ];
  await openSettings(page, { snapshot: settingsSnapshot({ providers }) });
  const review = page.locator(".lumir-set-review");
  const selects = review.locator("select");
  await selects.nth(0).selectOption("local-lab");
  // 换 provider 清掉 model 覆盖：模型回到「生效模型（默认）」。
  await expect(selects.nth(1)).toHaveValue("");
  await expect(review.locator(".lumir-set-auto-effective")).toContainText(COPY.D827.zh);
  await selects.nth(1).selectOption("local-json");
  await expect(review.locator(".lumir-set-auto-effective")).toContainText(COPY.D1458.zh);
  await page.locator(".lumir-set-btn-primary").click();
  const patches = await appliedPatches(page);
  expect(patches).toHaveLength(1);
  expect((patches[0] as { review?: unknown }).review).toEqual({
    provider: { kind: "set", value: "local-lab" },
    model: { kind: "set", value: "local-json" },
  });
});
