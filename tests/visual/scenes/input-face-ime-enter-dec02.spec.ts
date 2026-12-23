import { expect, test, type Page } from "@playwright/test";
import { fsMutations, invokes, stubTauri, type VaultFixture, type VaultListRow } from "./tauri-stub";
// Guards: docs/specs/text-input-faces.md#T4 — 组合期与 IME 确认拍的就地键归输入法
// Guards: openspec:file-tree/内联编辑的 Enter / Escape IME 准入
// Guards: openspec:keymap-commands/浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）
// Guards: docs/specs/selector-contract.md#C5 — IME：组合期冻结，结束后按最终文档重算一次

// 文本输入面的就地键 IME 准入（change fix-input-face-ime-keys-dec02）。
//
// 合同：docs/specs/text-input-faces.md 的 T4（扩展后）——组合期与 IME 确认拍的就地键归输入法，
// 不执行产品动作、不 preventDefault；普通 Enter / Escape 照常由应用接管并 preventDefault。
//
// 三条序列（缺陷现场 `.local/probes/tree-ime-enter-dec02/evidence.json`）：
//   ① compositionstart → Enter(isComposing=true, keyCode=229)
//   ② compositionstart → Enter(isComposing=false, keyCode=229)
//   ③ compositionstart → compositionend → Enter(isComposing=false, keyCode=13)
// ①②③ 都 MUST NOT 提交重命名 / 新建、MUST NOT 导航搜索、MUST NOT 新增 origin。
// 普通 Enter 是正向对照（必须动作 + defaultPrevented=true）；普通 Escape 同样。
//
// 本场景只跑 chromium 的真实 DOM：它证明产品 JS 路径，不证明 WKWebView 原生 TSM / 候选窗。
// 真机合成序列在验收场景 `input-face-ime-enter-dec02`；原生终判仍归 156 / 262 人工矩阵。

const PLAN_DOC = "# 计划\n\nPLAN-A 第一处。\n\nPLAN-B 第二处。\n";
const OTHER_DOC = "# 其它\n\nOTHER-MARKER。\n";
const TOC_DOC = "# 第一部分\n第一部分说明段落。\n\n## 甲小节\n甲小节正文。\n";
const LONG_DOC = "# 长文\n\n第一行。\n第二行。\n第三行。\n第四行。\n";

const VAULT_ROWS: VaultListRow[] = [
  {
    id: "fixture-vault",
    path: "/v",
    name: "demo-vault",
    available: true,
    last_opened_at: 1757000002000,
    tab_count: 1,
  },
  {
    id: "fv-notes",
    path: "/Users/alex/notes-vault",
    name: "notes-vault",
    available: true,
    last_opened_at: 1757000001000,
    tab_count: 0,
  },
];

const VAULT: VaultFixture = {
  root: "/v",
  entries: [
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "plan.md", kind: "file", size: PLAN_DOC.length, mtime_ms: 0 },
    { path: "other.md", kind: "file", size: OTHER_DOC.length, mtime_ms: 0 },
    { path: "toc.md", kind: "file", size: TOC_DOC.length, mtime_ms: 0 },
    { path: "long.md", kind: "file", size: LONG_DOC.length, mtime_ms: 0 },
  ],
  files: { "plan.md": PLAN_DOC, "other.md": OTHER_DOC, "toc.md": TOC_DOC, "long.md": LONG_DOC },
  links: {},
  vaults: VAULT_ROWS,
};

type Sequence = "composing-229" | "resolved-229" | "end-first";

const SEQUENCES: Array<{ name: Sequence; label: string }> = [
  { name: "composing-229", label: "组合期（isComposing=true / keyCode=229）" },
  { name: "resolved-229", label: "组合期确认拍（isComposing=false / keyCode=229）" },
  { name: "end-first", label: "end-first 确认拍（compositionend 后普通 Enter）" },
];

interface KeySpec {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/** 在目标元素上派发一拍 keydown，返回 `defaultPrevented`（判「应用有没有接管」）。 */
async function dispatchKey(
  page: Page,
  selector: string,
  spec: KeySpec,
): Promise<{ prevented: boolean }> {
  return page.locator(selector).evaluate((el, init) => {
    const event = new KeyboardEvent("keydown", {
      key: init.key,
      bubbles: true,
      cancelable: true,
      isComposing: init.isComposing === true,
      shiftKey: init.shiftKey === true,
      metaKey: init.metaKey === true,
      ctrlKey: init.ctrlKey === true,
      altKey: init.altKey === true,
    });
    if (init.keyCode !== undefined) {
      Object.defineProperty(event, "keyCode", { get: () => init.keyCode });
    }
    el.dispatchEvent(event);
    return { prevented: event.defaultPrevented };
  }, spec);
}

/**
 * 跑一条 IME 序列并返回确认拍 keydown 的 `defaultPrevented`。
 * ①② 在断言后补一次 compositionend 收尾；③ 的 compositionend 在 keydown 之前。
 */
async function runImeSequence(
  page: Page,
  selector: string,
  sequence: Sequence,
): Promise<{ prevented: boolean }> {
  return page.locator(selector).evaluate((el, seq) => {
    const composition = (type: string): void => {
      el.dispatchEvent(new CompositionEvent(type, { bubbles: true, cancelable: true }));
    };
    const key = (init: { key: string; isComposing: boolean; keyCode: number }): boolean => {
      const event = new KeyboardEvent("keydown", {
        key: init.key,
        bubbles: true,
        cancelable: true,
        isComposing: init.isComposing,
      });
      Object.defineProperty(event, "keyCode", { get: () => init.keyCode });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    composition("compositionstart");
    if (seq === "composing-229") {
      const prevented = key({ key: "Enter", isComposing: true, keyCode: 229 });
      composition("compositionend");
      return { prevented };
    }
    if (seq === "resolved-229") {
      const prevented = key({ key: "Enter", isComposing: false, keyCode: 229 });
      composition("compositionend");
      return { prevented };
    }
    composition("compositionend");
    return { prevented: key({ key: "Enter", isComposing: false, keyCode: 13 }) };
  }, sequence);
}

async function openDoc(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="plan.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("PLAN-A");
}

async function beginRename(page: Page, file = "plan.md"): Promise<void> {
  await page.locator(`.ft-row[title="${file}"]`).click({ button: "right" });
  await expect(page.locator(".ft-menu")).toBeVisible();
  await page.locator(".ft-menu .ft-menu-item", { hasText: "重命名…" }).click();
  await expect(page.locator(".ft-row.is-editing .ft-edit")).toBeFocused();
}

async function beginCreateFile(page: Page): Promise<void> {
  await page.locator('.ft-row[title="notes"]').click({ button: "right" });
  await expect(page.locator(".ft-menu")).toBeVisible();
  await page.locator(".ft-menu .ft-menu-item", { hasText: "新建文件…" }).click();
  await expect(page.locator(".ft-item.is-new .ft-edit")).toBeFocused();
}

async function editorDoc(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { doc: { toString(): string } } } } };
    };
    return el.cmTile.root.view.state.doc.toString();
  });
}

async function editorSelection(page: Page): Promise<{ anchor: number; head: number }> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: { state: { selection: { main: { anchor: number; head: number } } } } } };
    };
    const main = el.cmTile.root.view.state.selection.main;
    return { anchor: main.anchor, head: main.head };
  });
}

async function editorLine(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as {
      cmTile: {
        root: {
          view: {
            state: {
              doc: { lineAt: (pos: number) => { number: number } };
              selection: { main: { head: number } };
            };
          };
        };
      };
    };
    const view = el.cmTile.root.view;
    return view.state.doc.lineAt(view.state.selection.main.head).number;
  });
}

async function inputState(
  page: Page,
  selector: string,
): Promise<{ start: number | null; end: number | null; value: string }> {
  return page.locator(selector).evaluate((el) => {
    const input = el as HTMLInputElement;
    return { start: input.selectionStart, end: input.selectionEnd, value: input.value };
  });
}

// ---------------------------------------------------------------------------
// 文件树：重命名
// ---------------------------------------------------------------------------

test("文件树重命名：三种 IME 序列都不提交、编辑态与输入串保留、不 preventDefault", async ({ page }) => {
  await openDoc(page);
  for (const sequence of SEQUENCES) {
    // 每条序列都从干净现场开始：缺陷实现会在第一拍提交并退出编辑，不 reload 时后续序列
    // 连输入框都找不到，红读数就退化成「元素不存在」而不是「动作被误触发」。
    await page.reload();
    await page.locator('.ft-row[title="plan.md"]').click();
    await expect(page.locator(".cm-content")).toContainText("PLAN-A");
    await beginRename(page);
    const before = await inputState(page, ".ft-row.is-editing .ft-edit");
    const key = await runImeSequence(page, ".ft-row.is-editing .ft-edit", sequence.name);
    // 提交链路是异步的：给缺陷实现一拍时间真的发出 fs_rename_entry。
    await page.waitForTimeout(150);
    expect.soft(key.prevented, `${sequence.label}：确认拍 MUST NOT 被应用消费`).toBe(false);
    expect.soft(
      await page.locator(".ft-row.is-editing .ft-edit").count(),
      `${sequence.label}：编辑态 MUST 保留`,
    ).toBe(1);
    expect.soft(
      await page.locator(".ft-row.is-editing .ft-edit").inputValue(),
      `${sequence.label}：输入串 MUST 逐字保留`,
    ).toBe(before.value);
    expect.soft(
      (await fsMutations(page)).filter((row) => row.cmd === "fs_rename_entry"),
      `${sequence.label}：MUST NOT 提交重命名`,
    ).toEqual([]);
  }
});

test("文件树重命名：普通 Enter 正向对照（提交一次 + preventDefault）", async ({ page }) => {
  await openDoc(page);
  await beginRename(page);
  await page.keyboard.press("End");
  await page.keyboard.type(".md");
  const key = await dispatchKey(page, ".ft-row.is-editing .ft-edit", { key: "Enter", keyCode: 13 });
  expect(key.prevented, "普通 Enter 由应用接管").toBe(true);
  await expect(page.locator(".ft-row.is-editing")).toHaveCount(0);
  await expect
    .poll(async () => (await fsMutations(page)).filter((row) => row.cmd === "fs_rename_entry"))
    .toEqual([{ cmd: "fs_rename_entry", rel: "plan.md", new_name: "plan.md.md", to: "plan.md.md" }]);
});

test("文件树重命名：组合期 Escape 不取消，普通 Escape 取消（preventDefault 各按其位）", async ({ page }) => {
  await openDoc(page);
  await beginRename(page);
  const composing = await dispatchKey(page, ".ft-row.is-editing .ft-edit", {
    key: "Escape",
    isComposing: true,
    keyCode: 229,
  });
  expect(composing.prevented, "组合期 Escape 归输入法").toBe(false);
  await expect(page.locator(".ft-row.is-editing .ft-edit")).toHaveCount(1);

  const plain = await dispatchKey(page, ".ft-row.is-editing .ft-edit", { key: "Escape", keyCode: 27 });
  expect(plain.prevented, "普通 Escape 由应用接管").toBe(true);
  await expect(page.locator(".ft-row.is-editing")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 文件树：新建文件
// ---------------------------------------------------------------------------

test("文件树新建：三种 IME 序列都不创建、编辑态与输入串保留、不 preventDefault", async ({ page }) => {
  await openDoc(page);
  for (const sequence of SEQUENCES) {
    await page.reload();
    await page.locator('.ft-row[title="plan.md"]').click();
    await expect(page.locator(".cm-content")).toContainText("PLAN-A");
    await beginCreateFile(page);
    const before = await inputState(page, ".ft-item.is-new .ft-edit");
    const key = await runImeSequence(page, ".ft-item.is-new .ft-edit", sequence.name);
    await page.waitForTimeout(150);
    expect.soft(key.prevented, `${sequence.label}：确认拍 MUST NOT 被应用消费`).toBe(false);
    expect.soft(
      await page.locator(".ft-item.is-new .ft-edit").count(),
      `${sequence.label}：新建编辑态 MUST 保留`,
    ).toBe(1);
    expect.soft(
      await page.locator(".ft-item.is-new .ft-edit").inputValue(),
      `${sequence.label}：默认名 MUST 逐字保留`,
    ).toBe(before.value);
    expect.soft(
      (await fsMutations(page)).filter((row) => row.cmd === "fs_create_file" || row.cmd === "fs_create_dir"),
      `${sequence.label}：MUST NOT 创建条目`,
    ).toEqual([]);
  }
});

test("文件树新建：普通 Enter 正向对照（创建一次 + preventDefault）", async ({ page }) => {
  await openDoc(page);
  await beginCreateFile(page);
  const prefill = (await inputState(page, ".ft-item.is-new .ft-edit")).value;
  const key = await dispatchKey(page, ".ft-item.is-new .ft-edit", { key: "Enter", keyCode: 13 });
  expect(key.prevented, "普通 Enter 由应用接通").toBe(true);
  await expect(page.locator(".ft-item.is-new")).toHaveCount(0);
  await expect
    .poll(async () => (await fsMutations(page)).filter((row) => row.cmd === "fs_create_file"))
    .toEqual([{ cmd: "fs_create_file", path: `notes/${prefill}.md` }]);
});

// ---------------------------------------------------------------------------
// 文件内搜索
// ---------------------------------------------------------------------------

async function openSearch(page: Page): Promise<void> {
  await page.keyboard.press("Meta+f");
  const input = page.locator(".lumir-search-input");
  await expect(input).toBeFocused();
  await input.fill("PLAN");
  await expect(page.locator(".lumir-search-count")).toHaveText("0/2");
}

test("文件内搜索：三种 IME 序列都不导航、面板与查询串保留、不 preventDefault", async ({ page }) => {
  await openDoc(page);
  await openSearch(page);
  for (const sequence of SEQUENCES) {
    const before = await editorSelection(page);
    const inputBefore = await inputState(page, ".lumir-search-input");
    const key = await runImeSequence(page, ".lumir-search-input", sequence.name);
    expect.soft(key.prevented, `${sequence.label}：确认拍 MUST NOT 被应用消费`).toBe(false);
    expect.soft(await editorSelection(page), `${sequence.label}：MUST NOT 移动匹配`).toEqual(before);
    expect.soft(
      await page.locator(".lumir-search").count(),
      `${sequence.label}：搜索面板 MUST 保留`,
    ).toBeGreaterThan(0);
    expect.soft(
      await inputState(page, ".lumir-search-input"),
      `${sequence.label}：查询串与选区 MUST 保留`,
    ).toEqual(inputBefore);
  }
});

test("文件内搜索：普通 Enter / ⇧Enter 正向对照（导航 + preventDefault）", async ({ page }) => {
  await openDoc(page);
  await openSearch(page);
  const before = await editorSelection(page);
  const next = await dispatchKey(page, ".lumir-search-input", { key: "Enter", keyCode: 13 });
  expect(next.prevented, "普通 Enter 由应用接管").toBe(true);
  const afterNext = await editorSelection(page);
  expect(afterNext, "普通 Enter 必须导航到匹配").not.toEqual(before);

  const prev = await dispatchKey(page, ".lumir-search-input", {
    key: "Enter",
    keyCode: 13,
    shiftKey: true,
  });
  expect(prev.prevented, "⇧Enter 由应用接管").toBe(true);
  expect(await editorSelection(page), "⇧Enter 必须导航（不是停在原位）").not.toEqual(afterNext);
});

test("文件内搜索替换框：三种 IME 序列都不替换、不消费；普通 Enter 触发替换", async ({ page }) => {
  await openDoc(page);
  await openSearch(page);
  await page.locator(".lumir-search-replace-input").fill("R");
  for (const sequence of SEQUENCES) {
    const before = await editorSelection(page);
    const docBefore = await editorDoc(page);
    const inputBefore = await inputState(page, ".lumir-search-replace-input");
    const key = await runImeSequence(page, ".lumir-search-replace-input", sequence.name);
    expect.soft(key.prevented, `${sequence.label}：确认拍 MUST NOT 被应用消费`).toBe(false);
    expect.soft(await editorSelection(page), `${sequence.label}：MUST NOT 替换 / 移动匹配`).toEqual(before);
    expect.soft(await editorDoc(page), `${sequence.label}：文档逐字节不变`).toBe(docBefore);
    expect.soft(await page.locator(".lumir-search-count").textContent(), `${sequence.label}：计数不变`).toBe("0/2");
    expect.soft(
      await page.locator(".lumir-search").count(),
      `${sequence.label}：搜索面板 MUST 保留`,
    ).toBeGreaterThan(0);
    expect.soft(
      await inputState(page, ".lumir-search-replace-input"),
      `${sequence.label}：替换串与选区 MUST 保留`,
    ).toEqual(inputBefore);
  }
  const plain = await dispatchKey(page, ".lumir-search-replace-input", { key: "Enter", keyCode: 13 });
  expect(plain.prevented, "普通 Enter 由应用接管（替换）").toBe(true);
  await expect(page.locator(".lumir-search-count")).toHaveText("1/1");
  expect(await editorDoc(page)).toContain("R-A 第一处");
  expect(await page.locator(".lumir-search-replace-input").inputValue()).toBe("R");
});

test("文件内搜索：组合期 Escape 不关面板，普通 Escape 关闭并 preventDefault", async ({ page }) => {
  await openDoc(page);
  await openSearch(page);
  const composing = await dispatchKey(page, ".lumir-search-input", {
    key: "Escape",
    isComposing: true,
    keyCode: 229,
  });
  expect(composing.prevented, "组合期 Escape 归输入法").toBe(false);
  await expect(page.locator(".lumir-search-input")).toBeVisible();

  const plain = await dispatchKey(page, ".lumir-search-input", { key: "Escape", keyCode: 27 });
  expect(plain.prevented, "普通 Escape 由应用接管").toBe(true);
  await expect(page.locator(".lumir-search-input")).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 设置面板：网页访问 origin 输入框
// ---------------------------------------------------------------------------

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
    references: { active: true, session_naming: false, attachment_naming: false, review: false },
    unknown_keys: [],
  };
}

function settingsSnapshot(origins: string[] = []): Json {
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
    naming: {
      session: {
        override_provider: null,
        override_model: null,
        provider_options: [{ id: "kimi-work", is_active: true, configured: true }],
        model_options: [{ id: "k3-256k", vision: true, is_effective: true }],
        resolved: {
          provider: "kimi-work",
          model: "k3-256k",
          follows_active: true,
          dangling: false,
          eligible: true,
          reason: null,
        },
      },
      attachment: {
        override_provider: null,
        override_model: null,
        provider_options: [{ id: "kimi-work", is_active: true, configured: true }],
        model_options: [{ id: "k3-256k", vision: true, is_effective: true }],
        resolved: {
          provider: "kimi-work",
          model: "k3-256k",
          follows_active: true,
          dangling: false,
          eligible: true,
          reason: null,
        },
      },
    },
    review: { override_provider: null, override_model: null, provider_options: [{ id: "kimi-work", is_active: true, configured: true }], model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }], resolved: { provider: "kimi-work", model: "k3-256k", follows_active: true, dangling: false, model_fallback: false, json_object: false, json_supported: true, reason: null } },
    capabilities: {
      presets: [
        {
          preset: "kimi",
          official_base_url: "https://api.moonshot.cn/v1",
          supported_wire_apis: ["responses", "chat_completions"],
          default_wire_api: "responses",
          requires_api_key: true,
        },
      ],
      provider_id_pattern: "^[a-z0-9][a-z0-9_-]{0,31}$",
      reserved_provider_ids: ["mock"],
      provider_order: ["kimi", "deepseek", "generic", "mock"],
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
      effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid", origin_deny: [] },
      invalid: null,
      provider: { provider: "kimi", provider_id: "kimi-work", status: "ready" },
      origins,
    },
  };
}

async function openSettings(page: Page, snapshot: Json): Promise<void> {
  await stubTauri(page, VAULT);
  await page.addInitScript((config: Json) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const original = internals.invoke;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "settings_get") return config;
      if (cmd === "settings_apply") {
        const patches = (w.__settingsPatches as unknown[] | undefined) ?? [];
        patches.push(JSON.parse(JSON.stringify(args?.patch ?? null)));
        w.__settingsPatches = patches;
        return { status: "applied", snapshot: config, errors: [], warnings: [] };
      }
      return original(cmd, args);
    };
  }, snapshot);
  await page.goto("/");
  await page.locator("html[lang]").waitFor({ state: "attached" });
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  await expect(page.locator(".lumir-set-status")).not.toHaveText("正在读取配置文件…");
  await expect(page.locator("[data-web-origin-input]")).toBeVisible();
}

async function appliedPatches(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(
    () => (window as unknown as { __settingsPatches?: Array<Record<string, unknown>> }).__settingsPatches ?? [],
  );
}

test("设置 origin：三种 IME 序列都不新增、草稿不脏、输入串保留、不 preventDefault", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, settingsSnapshot());
  for (const sequence of SEQUENCES) {
    // 缺陷实现会在上一拍把 origin 加进草稿并清空输入框；reload 让每条序列独立判。
    await page.reload();
    await page.locator("html[lang]").waitFor({ state: "attached" });
    await page.keyboard.press("Meta+Comma");
    await expect(page.locator("[data-web-origin-input]")).toBeVisible();
    const input = page.locator("[data-web-origin-input]");
    await input.fill("https://example.net");
    const key = await runImeSequence(page, "[data-web-origin-input]", sequence.name);
    expect.soft(key.prevented, `${sequence.label}：确认拍 MUST NOT 被应用消费`).toBe(false);
    expect.soft(
      await page.locator("[data-web-origin-remove]").count(),
      `${sequence.label}：MUST NOT 新增 origin`,
    ).toBe(0);
    expect.soft(
      await page.locator(".lumir-set-status").textContent(),
      `${sequence.label}：草稿 MUST NOT 被标记为脏`,
    ).toContain("没有未保存的修改");
    expect.soft(
      await input.inputValue(),
      `${sequence.label}：输入串 MUST 逐字保留`,
    ).toBe("https://example.net");
    expect.soft(await appliedPatches(page), `${sequence.label}：MUST NOT 写盘`).toEqual([]);
  }
});

test("设置 origin：普通 Enter 正向对照（新增 + 脏 + preventDefault）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, settingsSnapshot());
  const input = page.locator("[data-web-origin-input]");
  await input.fill("https://example.net");
  const key = await dispatchKey(page, "[data-web-origin-input]", { key: "Enter", keyCode: 13 });
  expect(key.prevented, "普通 Enter 由应用接管").toBe(true);
  // 新增先落在草稿：origin 列表读的是已保存快照，所以判据是「脏」+ 保存 patch 的 add_origin。
  await expect(page.locator(".lumir-set-status")).toHaveText("有未保存的修改");
  await page.locator(".lumir-set-btn-primary").click();
  const patches = await appliedPatches(page);
  expect(patches.at(-1)).toMatchObject({
    web_access: { add_origin: "https://example.net" },
  });
});

test("设置 origin：组合期 Escape 不关面板，普通 Escape 关闭并 preventDefault", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openSettings(page, settingsSnapshot());
  const composing = await dispatchKey(page, "[data-web-origin-input]", {
    key: "Escape",
    isComposing: true,
    keyCode: 229,
  });
  expect(composing.prevented, "组合期 Escape 归输入法").toBe(false);
  await expect(page.locator(".lumir-set-panel")).toBeVisible();

  const plain = await dispatchKey(page, "[data-web-origin-input]", { key: "Escape", keyCode: 27 });
  expect(plain.prevented, "普通 Escape 由应用接管").toBe(true);
  await expect(page.locator(".lumir-set-panel")).toBeHidden();
});

// ---------------------------------------------------------------------------
// 迁移面：从组合期谓词升级为确认窗的四个 Enter 接纳面
// ---------------------------------------------------------------------------

test("Quick Open：end-first 确认拍不打开候选，普通 Enter 正向（prevented 各按其位）", async ({ page }) => {
  await openDoc(page);
  const before = await editorDoc(page);
  await page.keyboard.press("Meta+p");
  const input = page.locator(".lumir-qo-input");
  await expect(input).toBeFocused();
  await input.fill("other");
  await expect(page.locator(".lumir-qo-item")).toHaveCount(1);

  const key = await runImeSequence(page, ".lumir-qo-input", "end-first");
  expect(key.prevented, "end-first 确认拍归输入法").toBe(false);
  await expect(page.locator(".lumir-qo")).toBeVisible();
  expect(await input.inputValue(), "查询串保留").toBe("other");
  expect(await editorDoc(page), "MUST NOT 打开候选").toBe(before);

  const positive = await dispatchKey(page, ".lumir-qo-input", { key: "Enter", keyCode: 13 });
  expect(positive.prevented, "普通 Enter 由应用接管").toBe(true);
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".cm-content")).toContainText("OTHER-MARKER");
});

test("TOC：end-first 确认拍不接受当前项，普通 Enter 正向（prevented 各按其位）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="toc.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一部分");
  await page.locator(".modeline-section").click();
  await expect(page.locator(".lumir-toc")).toBeVisible();
  await page.locator(".lumir-toc-input").focus();
  await page.keyboard.press("ArrowDown");
  const active = page.locator(".lumir-toc-item.is-active");
  await expect(active).toHaveText("甲小节");
  const before = await editorLine(page);

  const key = await runImeSequence(page, ".lumir-toc-input", "end-first");
  expect(key.prevented, "end-first 确认拍归输入法").toBe(false);
  await expect(page.locator(".lumir-toc")).toBeVisible();
  await expect(active, "游标不动").toHaveText("甲小节");
  expect(await editorLine(page), "MUST NOT 接受当前项").toBe(before);

  const positive = await dispatchKey(page, ".lumir-toc-input", { key: "Enter", keyCode: 13 });
  expect(positive.prevented, "普通 Enter 由应用接管").toBe(true);
  await expect(page.locator(".lumir-toc")).toBeHidden();
  expect(await editorLine(page), "普通 Enter 跳到甲小节标题行").toBe(4);
});

test("vault 切换器：end-first 确认拍不切换，普通 Enter 正向（prevented 各按其位）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await expect(page.locator(".ft-vault")).toBeVisible();
  await page.locator(".ft-vault").click();
  await expect(page.locator(".vault-pop")).toBeVisible();
  await page.locator(".vault-filter").focus();
  await page.keyboard.press("ArrowDown");
  const active = page.locator(".vault-row.is-active");
  await expect(active.locator(".vault-row-name")).toHaveText("notes-vault");
  const switches = async (): Promise<number> =>
    (await invokes(page)).filter((cmd) => cmd === "vault_open_path").length;
  const before = await switches();

  const key = await runImeSequence(page, ".vault-filter", "end-first");
  expect(key.prevented, "end-first 确认拍归输入法").toBe(false);
  await expect(page.locator(".vault-pop")).toBeVisible();
  await expect(active.locator(".vault-row-name"), "游标不动").toHaveText("notes-vault");
  expect(await switches(), "MUST NOT 发起切换").toBe(before);

  const positive = await dispatchKey(page, ".vault-filter", { key: "Enter", keyCode: 13 });
  expect(positive.prevented, "普通 Enter 由应用接管").toBe(true);
  await expect(page.locator(".vault-pop")).toBeHidden();
  await expect.poll(switches, { message: "普通 Enter 发起一次 vault_open_path" }).toBe(before + 1);
});

test("goto-line：end-first 确认拍不跳转，普通 Enter 正向（prevented 各按其位）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="long.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一行");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Alt+g");
  const input = page.locator(".lumir-goto-input");
  await expect(input).toBeFocused();
  await input.fill("4");
  const before = await editorLine(page);

  const key = await runImeSequence(page, ".lumir-goto-input", "end-first");
  expect(key.prevented, "end-first 确认拍归输入法").toBe(false);
  await expect(page.locator(".lumir-goto")).toBeVisible();
  expect(await input.inputValue(), "行号保留").toBe("4");
  expect(await editorLine(page), "MUST NOT 跳转").toBe(before);

  const positive = await dispatchKey(page, ".lumir-goto-input", { key: "Enter", keyCode: 13 });
  expect(positive.prevented, "普通 Enter 由应用接管").toBe(true);
  await expect(page.locator(".lumir-goto")).toBeHidden();
  expect(await editorLine(page), "普通 Enter 跳到第 4 行").toBe(4);
});
