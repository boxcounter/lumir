// 设置面板的纯模型层单测（change add-model-automation-settings-oct24 tasks §7.4）。
//
// 这一层是零 DOM 环境（tests/unit/README.md）：只驱动 src/settings-panel.ts 导出的纯函数
// ——草稿构造 / 脏判定 / patch 构造 / 命名目标预览 / 错误按 path 归类。DOM 面的断言
// （保存中禁用、ARIA 回填、焦点、单页无 TAB 的可见结构）归视觉场景
// `tests/visual/scenes/m734-settings-panel.spec.ts` 与真机验收场景。
//
// 判据方向刻意是「patch 的形状」而不是「前端校验」：design §6.3 规定校验只在 Rust，所以
// 本层 MUST NOT 出现「重复 id 被前端拒绝」这类断言——前端只负责把后端的错误按 path 挂回去。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addProviderDraft,
  applyDraftDelete,
  buildPatch,
  createDraft,
  defaultSelection,
  deleteCandidates,
  deleteReferences,
  draftEffectiveModel,
  draftIsDirty,
  draftProviderDirty,
  draftReferences,
  endpointOrProtocolChanged,
  jsonObjectGate,
  wireSupportsJsonObject,
  keyEditForInput,
  emptyFieldErrors,
  errorCount,
  fieldErrorEntries,
  fileInvalidBody,
  fileInvalidReason,
  localizeModelNotes,
  planProviderEdits,
  findProvider,
  mapFieldErrors,
  namingRowModel,
  reviewRowModel,
  pageResetDraft,
  renameDraftProviderId,
  replacementCandidates,
  setActiveDraft,
  setNamingModelDraft,
  setNamingProviderDraft,
  setReviewModelDraft,
  setReviewProviderDraft,
  setWebBackendDraft,
  setWebTavilyKeyDraft,
  clearWebTavilyKeyDraft,
} from "../../src/settings-panel.ts";
import type { Draft, DraftPresetCapability } from "../../src/settings-panel.ts";
import type { FileInvalidState } from "../../src/settings-panel.ts";
import type { SettingsSnapshot } from "../../src/bindings/SettingsSnapshot.ts";
import type { ProviderSettings } from "../../src/bindings/ProviderSettings.ts";
import type { ModelDraft } from "../../src/bindings/ModelDraft.ts";
import type { SettingsFieldError } from "../../src/bindings/SettingsFieldError.ts";
import { COPY } from "../../src/copy.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PRESETS = [
  {
    preset: "kimi",
    official_base_url: "https://api.moonshot.cn/v1",
    supported_wire_apis: ["responses", "chat_completions"],
    default_wire_api: "responses",
    requires_api_key: true,
  },
  {
    preset: "anthropic",
    official_base_url: "https://api.anthropic.com",
    supported_wire_apis: ["anthropic_messages"],
    default_wire_api: "anthropic_messages",
    requires_api_key: true,
  },
  {
    preset: "deepseek",
    official_base_url: "https://api.deepseek.com",
    supported_wire_apis: ["responses"],
    default_wire_api: "responses",
    requires_api_key: true,
  },
  {
    preset: "generic",
    official_base_url: null,
    supported_wire_apis: ["chat_completions", "responses", "anthropic_messages"],
    default_wire_api: "chat_completions",
    requires_api_key: false,
  },
  {
    preset: "mock",
    official_base_url: null,
    supported_wire_apis: [],
    default_wire_api: "responses",
    requires_api_key: false,
  },
] as const;

function modelDraft(
  id: string,
  fields: {
    effort?: boolean | null;
    vision?: boolean | null;
    window?: number | null;
    json_object?: boolean | null;
  } = {},
): ModelDraft {
  return {
    id,
    effort: fields.effort === undefined ? true : fields.effort,
    vision: fields.vision === undefined ? false : fields.vision,
    json_object: fields.json_object === undefined ? null : fields.json_object,
    window: (fields.window === undefined ? 262144 : fields.window) as unknown as bigint,
    valid: true,
    diagnostics: [],
    unknown_keys: [],
  };
}

function provider(id: string, fields: Partial<ProviderSettings> = {}): ProviderSettings {
  const preset = fields.preset === undefined ? "kimi" : fields.preset;
  const official = PRESETS.find((item) => item.preset === preset)?.official_base_url ?? null;
  return {
    id,
    preset,
    raw_preset: preset ?? "",
    configured: true,
    status: "ok",
    api_key: { state: "set", hint: "3f9a" },
    models: [modelDraft("k3-256k", { effort: true, vision: true, window: 262144 })],
    model: "k3-256k",
    base_url: { kind: "absent" },
    wire_api: { kind: "absent" },
    effective: {
      official_base_url: official,
      base_url: official,
      wire_api: "responses",
      models: [{ id: "k3-256k", effort: true, vision: true, json_object: false, window: 262144 as unknown as bigint }],
    },
    references: { active: false, session_naming: false, attachment_naming: false, review: false },
    unknown_keys: [],
    ...fields,
  };
}

function snapshot(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  const providers = overrides.providers ?? [provider("kimi-work")];
  const active = overrides.active !== undefined ? overrides.active : (providers[0]?.id ?? null);
  const withRefs = providers.map((item) => ({
    ...item,
    references: { active: item.id === active, session_naming: false, attachment_naming: false, review: false },
  }));
  const providerOptions = withRefs.map((item) => ({ id: item.id, is_active: item.id === active, configured: true }));
  return {
    path: "/tmp/config.json",
    file: { state: "valid" },
    revision: "rev-1",
    providers: withRefs,
    active,
    active_explicit: false,
    web_access: {
      enabled: { kind: "absent" },
      approval: { kind: "absent" },
      backend: { kind: "absent" },
      tavily_key: { state: "unset" },
      effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid", origin_deny: [] },
      invalid: null,
      provider: { provider: null, provider_id: null, status: "missing" },
      origins: [],
    },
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
        provider_options: providerOptions,
        model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
        resolved: {
          provider: active,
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
        provider_options: providerOptions,
        model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
        resolved: {
          provider: active,
          model: "k3-256k",
          follows_active: true,
          dangling: false,
          eligible: true,
          reason: null,
        },
      },
    },
    review: {
      override_provider: null,
      override_model: null,
      provider_options: providerOptions,
      model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
      resolved: {
        provider: active,
        model: "k3-256k",
        follows_active: true,
        dangling: false,
        model_fallback: false,
        json_object: false,
        json_supported: true,
        reason: null,
      },
    },
    capabilities: {
      presets: PRESETS.map((item) => ({ ...item, supported_wire_apis: [...item.supported_wire_apis] })),
      provider_id_pattern: "^[a-z0-9][a-z0-9_-]{0,31}$",
      reserved_provider_ids: ["mock"],
      provider_order: ["kimi", "deepseek", "generic", "mock"],
      model_window_min: 1n,
      model_window_max: 10_000_000n,
      web_approval_options: ["allow_all", "ask"],
      web_backend_options: ["deepseek", "tavily"],
    },
    defaults: {
      auto_compact: true,
      session_naming_enabled: true,
      attachment_naming_enabled: true,
      subagents_enabled: true,
      model_window: 131072n,
      web_access_enabled: true,
      web_access_approval: "allow_all",
      web_access_backend: "deepseek",
    },
    diagnostics: [],
    ...overrides,
  };
}

/** 草稿层的预设能力（camelCase；视图从快照的 snake_case 映射一次，测试直接用草稿形状）。 */
function metaOf(_id: string, preset: "kimi" | "deepseek" | "anthropic" | "generic" | "mock") {
  const found = PRESETS.find((item) => item.preset === preset)!;
  return {
    officialBaseUrl: found.official_base_url,
    supportedWires: [...found.supported_wire_apis] as DraftPresetCapability["supportedWires"],
    defaultWire: found.default_wire_api as DraftPresetCapability["defaultWire"],
    requiresApiKey: found.requires_api_key,
  };
}

// ── 草稿构造 ───────────────────────────────────────────────────────────

test("createDraft：raw 与「键缺席」状态原样落到草稿（逐项恢复默认的出现判据）", () => {
  const draft = createDraft(
    snapshot({
      providers: [
        provider("kimi-work", {
          model: "explicit-model",
          base_url: { kind: "present", value: "http://127.0.0.1:8080/v1" },
          wire_api: { kind: "present", value: { kind: "string", text: "chat" } },
          effective: {
            official_base_url: "https://api.moonshot.cn/v1",
            base_url: "http://127.0.0.1:8080/v1",
            wire_api: "responses",
            models: [],
          },
        }),
      ],
    }),
  );
  const entry = draft.providers[0]!;
  assert.equal(entry.baseUrlPresent, true);
  assert.equal(entry.baseUrlValue, "http://127.0.0.1:8080/v1");
  assert.equal(entry.wirePresent, true);
  assert.equal(entry.wireRawText, "chat");
  assert.equal(entry.wireEffective, "responses");
  assert.equal(entry.effectiveModel, "explicit-model");
  assert.equal(draftIsDirty(draft), false);
});

test("createDraft：装载期被忽略的条目保留在列表里（可见、只读、只能删）", () => {
  const draft = createDraft(
    snapshot({
      providers: [provider("legacy", { preset: null, raw_preset: "openai", status: "invalid", configured: false })],
    }),
  );
  assert.equal(draft.providers[0]!.ignored, true);
  assert.equal(draft.providers[0]!.rawPreset, "openai");
});

test("createDraft：空清单 → 无选中项；defaultSelection 只取列表首项", () => {
  const draft = createDraft(snapshot({ providers: [], active: null }));
  assert.equal(draft.providers.length, 0);
  assert.equal(draft.selection, null);
  assert.equal(defaultSelection([]), null);
  assert.equal(defaultSelection([{ id: "a" }, { id: "b" }]), "a");
});

// ── patch 构造：增删改 ────────────────────────────────────────────────

test("buildPatch：干净草稿 → 空 patch（providers 空、无 active / naming）", () => {
  const base = snapshot();
  const patch = buildPatch(createDraft(base), base, base.revision!);
  assert.deepEqual(patch.providers, []);
  assert.equal(patch.active_provider, undefined);
  assert.equal(patch.naming, undefined);
  assert.deepEqual(patch.automation, {});
  assert.equal(patch.base_revision, "rev-1");
});

test("buildPatch：添加 provider 只带 id + preset；第一个 provider 同一笔设为当前使用", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  draft.active = null;
  addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [{ action: "add", id: "kimi-work", preset: "kimi" }]);
  assert.deepEqual(patch.active_provider, { kind: "set", value: "kimi-work" });
  assert.equal(draftIsDirty(draft), true);
});

test("buildPatch：添加 anthropic 预设只带 id + preset；能力矩阵缺省 wire 与官方地址随预设下发（前端不复制常量）", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  draft.active = null;
  addProviderDraft(draft, "claude-main", "anthropic", metaOf("claude-main", "anthropic"));
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [{ action: "add", id: "claude-main", preset: "anthropic" }]);
  const capability = base.capabilities.presets.find((entry) => entry.preset === "anthropic");
  assert.deepEqual(capability?.supported_wire_apis, ["anthropic_messages"]);
  assert.equal(capability?.default_wire_api, "anthropic_messages");
  assert.equal(capability?.official_base_url, "https://api.anthropic.com");
  // 面板源码里的预设按钮序与 wire 下拉都含新档（DOM 渲染不在 node 单测里，按源码口径钉住）。
  const source = readFileSync(path.join(root, "src/settings-panel.ts"), "utf8");
  assert.match(source, /\["kimi", "deepseek", "anthropic", "generic"\]/);
  assert.match(source, /\["responses", "chat_completions", "anthropic_messages"\] as const/);
});

test("buildPatch：编辑只带脏字段（Key 替换 / 清空、模型整表、Base URL 删键、Wire 写入）", () => {
  const base = snapshot();
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  entry.keyEdit = { kind: "replace", value: "test-key-1234" };
  entry.models = [{ id: "m1", effort: false, vision: true, json_object: false, window: 8192, notes: [], valid: true }];
  entry.modelsEdit = [...entry.models];
  entry.baseUrlEdit = { kind: "reset", value: "" };
  entry.wireEdit = { kind: "set", value: "chat_completions" };
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    {
      action: "update",
      id: "kimi-work",
      api_key: { kind: "replace", value: "test-key-1234" },
      models: [{ id: "m1", effort: false, vision: true, json_object: false, window: 8192 }],
      base_url: { kind: "reset" },
      wire_api: { kind: "set", value: "chat_completions" },
    },
  ]);
});

test("buildPatch：Key 清除 = 删键（不是写空串）", () => {
  const base = snapshot();
  const draft = createDraft(base);
  draft.providers[0]!.keyEdit = { kind: "clear", value: "" };
  assert.deepEqual(buildPatch(draft, base, base.revision!).providers[0], {
    action: "update",
    id: "kimi-work",
    api_key: { kind: "clear" },
  });
});

test("buildPatch：删除当前使用项 + 草稿把命名指到它（真实确认流程）→ active_after 在 delete，命名改写走 naming 编辑", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  // 用户先把两个命名目标显式指到 kimi-work，再删它：保护块按当前草稿出现（P1-3 r1）。
  draft.naming.session = { provider: "kimi-work", model: "k3-256k" };
  draft.naming.attachment = { provider: "kimi-work", model: "k3-256k" };
  draft.remove = {
    index: 0,
    activeAfter: "deepseek",
    sessionAfter: "follow",
    attachmentAfter: "deepseek", reviewAfter: "follow",
  };
  applyDraftDelete(draft);
  const patch = buildPatch(draft, base, base.revision!);
  // 盘上没写过这两个命名引用（baseline 为 null）：delete 编辑只需补 active，命名改写由同一笔的
  // naming 编辑落盘——两者同一笔原子保存，不会留下悬空引用。
  assert.deepEqual(patch.providers, [
    { action: "delete", id: "kimi-work", active_after: "deepseek" },
  ]);
  assert.deepEqual(patch.naming, {
    session: { provider: { kind: "reset" } },
    attachment: { provider: { kind: "set", value: "deepseek" } },
  });
});

test("buildPatch：删除最后一个 provider → 不带 active_after（后端删键），mock 不算可替代候选", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        references: { active: true, session_naming: false, attachment_naming: false, review: false },
      }),
    ],
  });
  const draft = createDraft(base);
  findProvider(draft, "kimi-work")!.removed = true;
  draft.active = null;
  draft.activeTouched = true;
  draft.remove = { index: 0, activeAfter: "", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [{ action: "delete", id: "kimi-work" }]);
  assert.deepEqual(patch.active_provider, { kind: "reset" });
  assert.deepEqual(deleteCandidates(draft, "kimi-work"), []);
});

// ── 真实流程（确认删除 → 保存）的 delete 编辑形状（M811） ──────────────
//
// 界面上删除的唯一入口是 `applyDraftDelete`：确认时它先把草稿的 active / 命名目标改到替代项。
// 若 delete 编辑再按**最终草稿**判引用面，就会丢掉 `active_after`——后端锁内仍看到文件里的
// 旧引用而整笔拒绝（「provider "kimi" 是当前使用项，删除前必须选择替代 provider」）。下面五条
// 都从快照出发、走确认侧再构造 patch，不用「手工摆 removed = true」的草稿态。

test("buildPatch：删除当前使用项（真实确认流程）→ delete 编辑仍带 active_after", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  // 确认删除后草稿的当前使用已切到替代项（徽标按草稿走），文件里仍是 kimi-work。
  assert.equal(draft.active, "deepseek");
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    { action: "delete", id: "kimi-work", active_after: "deepseek" },
  ]);
  assert.deepEqual(patch.active_provider, { kind: "set", value: "deepseek" });
});

test("buildPatch：连续删除当前项与另一项（一笔保存）→ 替代目标取最终的幸存项", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work"),
      provider("deepseek", { preset: "deepseek" }),
      provider("local-lab", { preset: "generic" }),
    ],
  });
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  draft.remove = {
    index: draft.providers.indexOf(findProvider(draft, "deepseek")!),
    activeAfter: "local-lab",
    sessionAfter: "follow",
    attachmentAfter: "follow", reviewAfter: "follow",
  };
  applyDraftDelete(draft);
  assert.equal(draft.active, "local-lab");
  const patch = buildPatch(draft, base, base.revision!);
  // 中间项 deepseek 也在本笔删除清单里，不能当替代目标；后端只在处理第一条时看到文件里的
  // 旧 active，所以 active_after 取最终的幸存项。
  assert.deepEqual(patch.providers, [
    { action: "delete", id: "kimi-work", active_after: "local-lab" },
    { action: "delete", id: "deepseek" },
  ]);
  assert.deepEqual(patch.active_provider, { kind: "set", value: "local-lab" });
});

test("buildPatch：连续删除到空清单（真实确认流程）→ 不带 active_after，当前使用键删键", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  draft.remove = {
    index: draft.providers.indexOf(findProvider(draft, "deepseek")!),
    activeAfter: "",
    sessionAfter: "follow",
    attachmentAfter: "follow", reviewAfter: "follow",
  };
  applyDraftDelete(draft);
  assert.equal(draft.active, null);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    { action: "delete", id: "kimi-work" },
    { action: "delete", id: "deepseek" },
  ]);
  assert.deepEqual(patch.active_provider, { kind: "reset" });
});

test("buildPatch：删掉当前项后再「还原此页默认」→ delete 仍带替代目标（否则删保护挡住整笔）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  // 页级还原把 active 清成 null（Reset）——删除本身仍需要一个合法替代目标才能过删保护，
  // 随后同一笔的 Reset 再把键删掉。
  pageResetDraft(draft, base);
  assert.equal(draft.active, null);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers[0], { action: "delete", id: "kimi-work", active_after: "deepseek" });
  assert.deepEqual(patch.active_provider, { kind: "reset" });
});

test("buildPatch：命名目标指向被删项（真实确认流程）→ delete 编辑带重定向", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  base.naming.session.override_provider = "kimi-work";
  base.naming.session.override_model = "k3-256k";
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    {
      action: "delete",
      id: "kimi-work",
      active_after: "deepseek",
      session_naming_after: { kind: "follow_active" },
    },
  ]);
  // 同一笔还要把草稿里的跟随状态与旧 model 覆盖写回：delete 编辑清掉盘上引用，naming 编辑落新值。
  assert.deepEqual(patch.naming?.session, {
    provider: { kind: "reset" },
    model: { kind: "reset" },
  });
});

// ── 删除确认的草稿改写（active / 命名目标） ────────────────────────────

test("applyDraftDelete：命名目标被引用时改写为计划目标，并清掉旧 provider 的 model 覆盖", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        references: { active: true, session_naming: true, attachment_naming: true, review: false },
      }),
      provider("deepseek", { preset: "deepseek" }),
    ],
  });
  const draft = createDraft(base);
  draft.naming.session = { provider: "kimi-work", model: "k3-256k" };
  draft.naming.attachment = { provider: "kimi-work", model: "k3-256k" };
  draft.remove = {
    index: 0,
    activeAfter: "deepseek",
    sessionAfter: "follow",
    attachmentAfter: "deepseek", reviewAfter: "follow",
  };
  applyDraftDelete(draft);
  assert.equal(findProvider(draft, "kimi-work")!.removed, true);
  assert.equal(draft.active, "deepseek");
  assert.deepEqual(draft.naming.session, { provider: null, model: null });
  assert.deepEqual(draft.naming.attachment, { provider: "deepseek", model: null });
  assert.equal(draft.remove, null);
  assert.equal(draft.selection, "deepseek");
  // 同一笔保存里两个命名目标都会被写入（follow = Reset，指定 = Set）。
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.naming, {
    session: { provider: { kind: "reset" } },
    attachment: { provider: { kind: "set", value: "deepseek" } },
  });
});

test("applyDraftDelete：未被引用的 provider 删除不影响 active / 命名目标", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.naming.session = { provider: "kimi-work", model: null };
  draft.namingTouched.session.provider = false;
  draft.remove = { index: 1, activeAfter: "kimi-work", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.active, "kimi-work");
  assert.deepEqual(draft.naming.session, { provider: "kimi-work", model: null });
});

// ── 命名目标：内联选择与一行生效说明 ──────────────────────────────────

function namingInput(draft: Draft, kind: "session" | "attachment", enabled = true) {
  return { kind, draft, enabled, locked: false } as const;
}

test("namingRowModel：跟随当前 provider——选项首项是「跟随」，说明含目标 / 来源 / 时机", () => {
  const draft = createDraft(snapshot());
  const row = namingRowModel(namingInput(draft, "session"));
  assert.equal(row.providerOptions[0]!.value, "");
  assert.equal(row.providerValue, "");
  assert.equal(row.modelValue, "");
  assert.match(row.note, /kimi-work \/ k3-256k/);
  assert.match(row.note, /跟随当前 provider/);
  assert.match(row.note, /下一次评估触发点生效/);
  assert.equal(row.bad, false);
});

test("namingRowModel：换 provider 时草稿清 model 覆盖，选择器回到「生效模型（默认）」", () => {
  const draft = createDraft(
    snapshot({
      providers: [
        provider("kimi-work"),
        provider("deepseek", { preset: "deepseek", models: [modelDraft("ds-chat", { window: 65536 })], model: "ds-chat" }),
      ],
    }),
  );
  draft.naming.session = { provider: "kimi-work", model: "k3-256k" };
  setNamingProviderDraft(draft, "session", "deepseek");
  assert.equal(draft.naming.session.model, null);
  const row = namingRowModel(namingInput(draft, "session"));
  assert.equal(row.providerValue, "deepseek");
  assert.equal(row.modelValue, "");
  assert.match(row.note, /deepseek \/ ds-chat/);
  assert.match(row.note, /指定目标/);
  // 同一笔里显式重选模型时按新目标的清单校验（这里只验证 patch 会带上 model 键）。
  setNamingModelDraft(draft, "session", "ds-chat");
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.naming?.session, {
    provider: { kind: "set", value: "deepseek" },
    model: { kind: "set", value: "ds-chat" },
  });
});

test("namingRowModel：会话命名的覆盖模型不在目标清单时回落生效模型（MUST NOT 写成「会跳过」）", () => {
  const draft = createDraft(
    snapshot({
      providers: [provider("deepseek", { preset: "deepseek", models: [modelDraft("ds-chat")], model: "ds-chat" })],
    }),
  );
  draft.naming.session = { provider: "deepseek", model: "k3-256k" };
  const row = namingRowModel(namingInput(draft, "session"));
  assert.match(row.note, /deepseek \/ ds-chat/);
  assert.match(row.note, /覆盖模型 k3-256k 不在清单，已回落生效模型/);
  assert.equal(/跳过/.test(row.note), false);
  assert.equal(row.modelValue, "k3-256k", "选择器保留原值，让用户看见文件里的旧值");
  assert.ok(row.modelOptions.some((item) => item.value === "k3-256k" && /已回落生效模型/.test(item.label)));
});

test("namingRowModel：图片命名按 vision 资格分流——合格写 ✓ vision，不合格写跳过并保留暂存名", () => {
  const draft = createDraft(
    snapshot({
      providers: [
        provider("local-lab", {
          preset: "generic",
          models: [
            modelDraft("local-vision", { vision: true }),
            modelDraft("local-chat", { vision: false }),
          ],
          // effective = local-chat：它占「生效模型（默认）」那一项，不再重复列出；
          // local-vision 作为可选的其它模型带 ✓ vision 后缀。
          model: "local-chat",
        }),
      ],
    }),
  );
  const optionLabels = namingRowModel(namingInput(draft, "attachment")).modelOptions.map((item) => item.label);
  assert.ok(optionLabels.some((label) => label.includes("local-vision") && label.includes("✓ vision")));
  assert.ok(optionLabels.some((label) => label.includes("生效模型（默认：local-chat）")));
  draft.naming.attachment = { provider: "local-lab", model: "local-chat" };
  const row = namingRowModel(namingInput(draft, "attachment"));
  assert.equal(row.bad, true);
  assert.match(row.note, /未声明 vision → 粘贴图片不会改名，保留暂存名/);
  assert.match(row.note, /指定目标/);
  assert.match(row.note, /下一次粘贴生效/);
});

test("namingRowModel：目标 provider 悬空时保留原始 id（选项标「不存在，已回落」）并回落到当前 provider", () => {
  const draft = createDraft(snapshot());
  draft.naming.session = { provider: "gone", model: null };
  const row = namingRowModel(namingInput(draft, "session"));
  assert.equal(row.providerValue, "gone");
  assert.ok(row.providerOptions.some((item) => item.value === "gone" && /不存在，已回落/.test(item.label)));
  assert.match(row.note, /覆盖项悬空，已回落当前 provider/);
  assert.match(row.note, /kimi-work/);
});

test("namingRowModel：关闭功能时禁用但保留选择，说明写「已关闭 … 选择保留」", () => {
  const draft = createDraft(snapshot());
  draft.naming.session = { provider: "kimi-work", model: "k3-256k" };
  draft.automation.session_naming = { value: false, explicit: true };
  const row = namingRowModel(namingInput(draft, "session", false));
  assert.equal(row.disabled, true);
  assert.equal(row.providerValue, "kimi-work");
  assert.equal(row.modelValue, "k3-256k");
  assert.match(row.note, /^已关闭：不发起命名调用；选择保留/);
  assert.equal(row.bad, false);
  // 关闭状态下 patch MUST NOT 删除或清空这两个键：这里没有任何 touched → 不带 naming。
  const base = snapshot();
  const patch = buildPatch(draft, base, base.revision!);
  assert.equal(patch.naming, undefined);
});

test("namingRowModel：没有任何 provider 时给出无目标说明（会话 / 图片两套后果）", () => {
  const draft = createDraft(snapshot({ providers: [], active: null }));
  const session = namingRowModel(namingInput(draft, "session"));
  assert.match(session.note, /无可用 provider · 不会生成标题/);
  const attachment = namingRowModel(namingInput(draft, "attachment"));
  assert.match(attachment.note, /无可用 provider · 粘贴图片不会改名/);
  assert.equal(session.disabled, true);
});

// ── 生效模型与显式值 ────────────────────────────────────────────────

test("draftEffectiveModel：显式 model 优先；空清单仍取显式值；都没有才是空串", () => {
  const draft = createDraft(
    snapshot({
      providers: [
        provider("a", { model: "explicit", models: [] }),
        provider("b", { model: "", models: [modelDraft("first"), modelDraft("second")] }),
        provider("c", { model: "", models: [] }),
      ],
    }),
  );
  assert.equal(draftEffectiveModel(draft.providers[0]!), "explicit");
  assert.equal(draftEffectiveModel(draft.providers[1]!), "first");
  assert.equal(draftEffectiveModel(draft.providers[2]!), "");
});

// ── 自动化：全局键，不随 provider 变化 ────────────────────────────────

test("buildPatch：四个开关各自独立（显式关闭 → Set；恢复默认 → Reset；键缺席不改）", () => {
  const base = snapshot();
  const draft = createDraft(base);
  draft.automation.auto_compact = { value: false, explicit: true };
  draft.automation.session_naming = { value: true, explicit: false };
  draft.automation.attachment_naming = { value: true, explicit: true };
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.automation, {
    auto_compact: { kind: "set", value: false },
    attachment_naming: { kind: "set", value: true },
  });
  const base2 = snapshot();
  const draft2 = createDraft(base2);
  draft2.automation.subagents = { value: true, explicit: false };
  assert.deepEqual(buildPatch(draft2, base2, base2.revision!).automation, {});
});

test("自动化不随 provider 增删改：开关值与显式状态在草稿操作前后不变", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.automation.session_naming = { value: false, explicit: true };
  const before = JSON.stringify(draft.automation);
  addProviderDraft(draft, "local-lab", "generic", metaOf("local-lab", "generic"));
  draft.remove = { index: 1, activeAfter: "kimi-work", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(JSON.stringify(draft.automation), before);
});

test("pageResetDraft：条目字段全标删键、active 与命名覆盖删键、开关回默认；provider 条目本身保留", () => {
  const base = snapshot();
  const draft = createDraft(base);
  pageResetDraft(draft, base);
  const entry = draft.providers[0]!;
  assert.equal(entry.removed, false, "provider id / preset 是身份，不是设置值");
  assert.deepEqual(entry.keyEdit, { kind: "clear", value: "" });
  assert.deepEqual(entry.modelsEdit, []);
  assert.deepEqual(entry.baseUrlEdit, { kind: "reset", value: "" });
  assert.deepEqual(entry.wireEdit, { kind: "reset", value: "responses" });
  assert.equal(draft.active, null);
  assert.equal(draft.naming.session.provider, null);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.active_provider, { kind: "reset" });
  assert.deepEqual(patch.providers[0], {
    action: "update",
    id: "kimi-work",
    api_key: { kind: "clear" },
    models: [],
    base_url: { kind: "reset" },
    wire_api: { kind: "reset" },
  });
  // 基线没有 model 覆盖：页级还原只发 provider 的删键（无消费者的冗余 Reset 不发）。
  assert.deepEqual(patch.naming, {
    session: { provider: { kind: "reset" } },
    attachment: { provider: { kind: "reset" } },
  });

  // 基线**有** model 覆盖时，同一动作要把两个键都标为删键。
  const withOverride = snapshot();
  withOverride.naming.session.override_model = "k3-256k";
  withOverride.naming.attachment.override_model = "k3-256k";
  const draftWithOverride = createDraft(withOverride);
  pageResetDraft(draftWithOverride, withOverride);
  assert.deepEqual(buildPatch(draftWithOverride, withOverride, withOverride.revision!).naming, {
    session: { provider: { kind: "reset" }, model: { kind: "reset" } },
    attachment: { provider: { kind: "reset" }, model: { kind: "reset" } },
  });
});

// ── 错误按 path 回填 ─────────────────────────────────────────────────

const errors = (items: Array<[string, string]>): SettingsFieldError[] =>
  items.map(([path, message]) => ({ path, code: "x", message }));

test("mapFieldErrors：重复模型 id 的两行都标（同一 code 落在两个 index 上）", () => {
  const mapped = mapFieldErrors(
    errors([
      ["harness.providers.kimi-work.models[0].id", "模型 id 重复"],
      ["harness.providers.kimi-work.models[1].id", "模型 id 重复"],
    ]),
  );
  assert.equal(mapped.models["kimi-work"]?.[0]?.id, "模型 id 重复");
  assert.equal(mapped.models["kimi-work"]?.[1]?.id, "模型 id 重复");
});

test("mapFieldErrors：新增 id 冲突（patch 相对路径）与保留 id 错误回到新增表单", () => {
  const mapped = mapFieldErrors(errors([["providers[0].id", "provider id 已存在"]]));
  assert.equal(mapped.addId, "provider id 已存在");
});

test("mapFieldErrors：条目级 / Base URL / Key / active / 命名目标 / 文件级各自归类", () => {
  const mapped = mapFieldErrors(
    errors([
      ["harness.providers.local-lab", "已填 Key 但模型清单为空"],
      ["harness.providers.local-lab.base_url", "generic 预设必须填 Base URL"],
      ["harness.providers.local-lab.api_key", "Key 非法"],
      ["harness.provider", "删除前必须选择替代 provider"],
      ["harness.session_naming.provider", "命名目标不可用"],
      ["harness.attachment_naming.model", "模型不在清单"],
      ["", "配置文件无法解析"],
    ]),
  );
  assert.equal(mapped.provider["local-lab"], "已填 Key 但模型清单为空");
  assert.equal(mapped.baseUrl["local-lab"], "generic 预设必须填 Base URL");
  assert.equal(mapped.apiKey["local-lab"], "Key 非法");
  assert.equal(mapped.active, "删除前必须选择替代 provider");
  assert.equal(mapped.sessionNaming, "命名目标不可用");
  assert.equal(mapped.attachmentNaming, "模型不在清单");
  assert.equal(mapped.fileLevel, "配置文件无法解析");
});

test("mapFieldErrors：revision 冲突归到 conflict（横幅两动作的判据）", () => {
  const mapped = mapFieldErrors(errors([["base_revision", "配置文件已在外部修改"]]));
  assert.equal(mapped.conflict, "配置文件已在外部修改");
  assert.equal(mapped.fileLevel, null);
});

// ── 模型行诊断（M865：第三条信封 ConfigDiagnostic） ─────────────────────

test("localizeModelNotes：模型行 notes 按同路径诊断的 code 取文案；条数对不上 / 未知 code 回落原 message", () => {
  const snap = snapshot({
    providers: [provider("kimi-work", { models: [modelDraft("k3-256k"), modelDraft("bad")] })],
    diagnostics: [
      {
        code: "harness_model_window_missing",
        path: "harness.providers.kimi-work.models[0]",
        severity: "warning",
        message: "配置项 harness.providers.kimi-work.models[0]（id \"k3-256k\"）未声明 window，已回退为 131072",
      },
      {
        code: "harness_model_id_duplicate",
        path: "harness.providers.kimi-work.models[1].id",
        severity: "reject_on_write",
        message: "配置项 harness.providers.kimi-work.models[1] 的 id \"k3-256k\" 重复，已忽略",
      },
    ],
  });
  // 逐条对齐（含 path 后代）：code → 文案表，Rust 中文 message 不上屏。
  assert.deepEqual(localizeModelNotes(snap, "kimi-work", 0, ["后端原文一"]), [COPY.D921.zh]);
  assert.deepEqual(localizeModelNotes(snap, "kimi-work", 1, ["后端原文二"]), [COPY.D915.zh]);
  assert.notEqual(COPY.D921.zh, "后端原文一");
  // 条数对不上（后端换了清单口径 / 单测只给 message）→ 整行回落原 message，不吞诊断。
  assert.deepEqual(localizeModelNotes(snap, "kimi-work", 0, ["a", "b"]), ["a", "b"]);
  assert.deepEqual(localizeModelNotes(snap, "kimi-work", 2, ["没有这一行"]), ["没有这一行"]);
  // 未知 code → errorText 的既有兜底（回落 message）。
  const unknown = snapshot({
    diagnostics: [
      {
        code: "no_such_diagnostic_code",
        path: "harness.providers.kimi-work.models[0]",
        severity: "warning",
        message: "后端人话",
      },
    ],
  });
  assert.deepEqual(localizeModelNotes(unknown, "kimi-work", 0, ["后端人话"]), ["后端人话"]);
  // 快照缺失（读取失败态）与空 notes 原样返回。
  assert.deepEqual(localizeModelNotes(null, "kimi-work", 0, ["x"]), ["x"]);
  assert.deepEqual(localizeModelNotes(snap, "kimi-work", 0, []), []);
});

// ── 文件状态横幅（M866）────────────────────────────────────────────

/** 内部串样本：真实构造点里会出现的 os / parser 原文（只许留在 message 里）。 */
const INTERNAL_OS = "Permission denied (os error 13)";
const INTERNAL_PARSER = "expected value at line 3 column 7";
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function invalidFile(overrides: Partial<FileInvalidState> = {}): FileInvalidState {
  return {
    state: "invalid",
    code: "config_invalid_json",
    message: `配置文件不是合法 JSON：${INTERNAL_PARSER}`,
    line: 3,
    column: 7,
    ...overrides,
  };
}

test("fileInvalidReason：按 code 取文案表，zh / en 两档都是可行动句，不露 os / parser 内部串", () => {
  const parser = invalidFile();
  assert.equal(fileInvalidReason(parser, "zh"), COPY.D941.zh);
  assert.equal(fileInvalidReason(parser, "en"), COPY.D941.en);
  // 两档真的是两份文案（en 列无中文；zh 列不是英文列的复制）。
  assert.ok(!CJK.test(COPY.D941.en), "en 列含中文");
  assert.match(COPY.D941.zh, CJK);
  // 可行动方向在句子里，不是只说「失败了」。
  assert.match(fileInvalidReason(parser, "zh"), /重新载入/);
  assert.match(fileInvalidReason(parser, "en"), /reload/);
  // 内部串不上屏（正向对照见上：文案表条目确实被取到，不是空串）。
  for (const lang of ["zh", "en"] as const) {
    const text = fileInvalidReason(parser, lang);
    assert.ok(!text.includes(INTERNAL_PARSER), `${lang} 露了 parser 内部串`);
    assert.ok(!text.includes("os error"), `${lang} 露了 os 内部串`);
  }

  const readFailed = invalidFile({
    code: "config_read_failed",
    message: `无法读取配置文件：${INTERNAL_OS}`,
    line: null,
    column: null,
  });
  assert.equal(fileInvalidReason(readFailed, "zh"), COPY.D940.zh);
  assert.equal(fileInvalidReason(readFailed, "en"), COPY.D940.en);
  assert.ok(!fileInvalidReason(readFailed, "en").includes("os error 13"));
  assert.match(fileInvalidReason(readFailed, "en"), /permission/i);

  const structure = invalidFile({
    code: "config_invalid_structure",
    message: 'invalid type: string "15", expected usize',
    line: null,
    column: null,
  });
  assert.equal(fileInvalidReason(structure, "zh"), COPY.D942.zh);
  assert.equal(fileInvalidReason(structure, "en"), COPY.D942.en);
  assert.ok(!fileInvalidReason(structure, "en").includes("invalid type"));
});

test("fileInvalidBody：有行号套 D850（行号是结构化读数）；未知 code 回落 message，不显示空白 / 裸 code", () => {
  const withLine = invalidFile();
  assert.equal(
    fileInvalidBody(withLine, "zh"),
    COPY.D850.zh.replace("{line}", "3").replace("{reason}", COPY.D941.zh),
  );
  assert.equal(
    fileInvalidBody(withLine, "en"),
    COPY.D850.en.replace("{line}", "3").replace("{reason}", COPY.D941.en),
  );
  // 无行号（读失败 / 结构不符）只给原因句，不留「第 null 行」这类残形。
  const noLine = invalidFile({ code: "config_read_failed", line: null, column: null });
  assert.equal(fileInvalidBody(noLine, "en"), COPY.D940.en);
  assert.ok(!fileInvalidBody(noLine, "en").includes("null"));

  // 未知 code：安全回落（与 M865 的诊断同口径），而不是空白或裸 code。
  const unknown = invalidFile({ code: "no_such_file_code", line: null, column: null });
  assert.equal(fileInvalidReason(unknown, "en"), unknown.message);
  assert.equal(fileInvalidBody(unknown, "en"), unknown.message);
  assert.notEqual(fileInvalidReason(unknown, "en"), "");
  assert.notEqual(fileInvalidReason(unknown, "en"), "no_such_file_code");
});

test("D851：正文覆盖两类 Invalid 现场（可用部分按文件内容生效 / 其余默认），保留修复与只读指引", () => {
  // 两类现场共用这一句：
  //   ① `config_invalid_structure` 且结构错误只在 harness 之外——harness 子树 best-effort
  //      有效，面板读数是文件内容（Rust `structural_invalid_file_is_readonly_but_shows_harness_best_effort`）；
  //   ② 读失败 / JSON 非法 / 顶层非对象——没有可用部分，面板读数是默认值。
  // 因此句子必须同时容纳「部分生效」与「其余默认」，不能写死成「生效的是默认配置」。
  assert.match(COPY.D851.zh, /可用部分按文件内容生效，其余用默认值/);
  assert.match(COPY.D851.en, /usable parts take effect from the file/);
  assert.match(COPY.D851.en, /the rest fall back to defaults/);
  // 修复指引与只读态保留（用户仍要知道下一步与当前可做什么）。
  assert.match(COPY.D851.zh, /先修复该文件再回来保存/);
  assert.match(COPY.D851.zh, /字段暂为只读/);
  assert.match(COPY.D851.en, /Fix the file before saving/);
  assert.match(COPY.D851.en, /read-only/);
  // 旧的全称断言已退场：它在 best-effort 现场是事实错误（M866 finding 的现场）。
  assert.ok(!COPY.D851.zh.includes("生效的是默认配置"), "旧句会让 best-effort 现场说错事实");
  assert.ok(!COPY.D851.en.includes("the defaults are in effect"), "旧句会让 best-effort 现场说错事实");
});

// ── 脏判定 ───────────────────────────────────────────────────────────

test("draftIsDirty：只改草稿的选定 provider 不变脏；任何字段编辑 / 增删 / 开关 / 命名选择都脏", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.selection = "deepseek";
  assert.equal(draftIsDirty(draft), false);
  assert.equal(draftProviderDirty(findProvider(draft, "kimi-work")!), false);
  draft.providers[0]!.keyEdit = { kind: "replace", value: "x" };
  assert.equal(draftIsDirty(draft), true);
  assert.equal(draftProviderDirty(draft.providers[0]!), true);
});

test("draftIsDirty：关闭命名开关（不触及其他键）算脏——显式值要落盘", () => {
  const base = snapshot();
  const draft = createDraft(base);
  draft.automation.attachment_naming = { value: false, explicit: true };
  assert.equal(draftIsDirty(draft), true);
});

// ── 反向文案与结构断言（spec 的 MUST NOT） ───────────────────────────

test("文案：会话命名的节奏不承诺「每轮生成 / 下一轮必定生效」", () => {
  const desc = COPY.D794.zh;
  assert.match(desc, /5 轮/);
  assert.equal(/每轮生成/.test(desc), false);
  assert.equal(/下一轮必定生效/.test(desc), false);
});

test("结构：设置面板源码里没有 TAB / 侧边导航与独立命名摘要框", () => {
  const source = readFileSync(path.join(root, "src/settings-panel.ts"), "utf8");
  assert.equal(/role="tab(list)?"/.test(source), false);
  assert.equal(/naming-readout/.test(source), false);
  assert.equal(/摘要/.test(source), false);
});

test("结构：单页三节——阅读 / 模型接入 / 自动化，栏宽不进 Draft", () => {
  const source = readFileSync(path.join(root, "src/settings-panel.ts"), "utf8");
  assert.equal((source.match(/element\("section", "lumir-set-section(?:\s|")/g) ?? []).length, 3);
  assert.equal((source.match(/lumir-set-section-title/g) ?? []).length, 3);
  assert.match(source, /lumir-set-reading/);
  const draftBody = source.slice(source.indexOf("export function createDraft"), source.indexOf("export function defaultSelection"));
  assert.doesNotMatch(draftBody, /content_width/);
});

test("结构：Harness 栏宽在设置「阅读」节与 modeline 浮层各有一入口，且不进 Draft / settings_apply", () => {
  const settingsSource = readFileSync(path.join(root, "src/settings-panel.ts"), "utf8");
  const popoverSource = readFileSync(path.join(root, "src/content-width-popover.ts"), "utf8");
  for (const [name, source] of [["settings", settingsSource], ["popover", popoverSource]] as const) {
    assert.match(source, /registerHarness\(/, `${name} 入口必须注册共享的 Harness 栏宽控件`);
    assert.match(source, /harness_content_width_separate/, `${name} 必须有「Agent 单独设置」复选框`);
    assert.match(source, /type = "checkbox"/, `${name} 的复选框是原生 checkbox`);
  }
  assert.match(settingsSource, /lumir-settings-harness-content-width-toggle/);
  assert.match(popoverSource, /lumir-modeline-harness-content-width-toggle/);
  const draftBody = settingsSource.slice(settingsSource.indexOf("export function createDraft"), settingsSource.indexOf("export function defaultSelection"));
  assert.doesNotMatch(draftBody, /harness_content_width/);
  assert.doesNotMatch(draftBody, /harnessWidth|HARNESS_WIDTH/);
  // 保存中 / 文件无效时与编辑器 range 同一锁定口径（m734「保存中禁用全部编辑控件」）。
  assert.match(settingsSource, /harnessToggle\.disabled = locked\(\);/);
  assert.match(settingsSource, /harnessRange\.disabled = locked\(\);/);
});

test("draftIsDirty：配置里本来就有显式开关 → 打开即干净（基线比较，不把既有显式值当 dirty）", () => {
  const base = snapshot();
  base.automation.auto_compact = { value: false, explicit: true };
  const draft = createDraft(base);
  assert.equal(draftIsDirty(draft), false);
  // 改回默认（显式 → 删键）才变脏，patch 带 Reset。
  draft.automation.auto_compact = { value: true, explicit: false };
  assert.equal(draftIsDirty(draft), true);
  assert.deepEqual(buildPatch(draft, base, base.revision!).automation, {
    auto_compact: { kind: "reset" },
  });
});

test("buildPatch：同一笔「新增 + 继续填字段」→ Add 后跟 Update（否则填的内容会丢）", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  const added = addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  added.keyEdit = { kind: "replace", value: "test-key-1234" };
  added.models = [{ id: "k3-256k", effort: true, vision: false, json_object: false, window: 262144, notes: [], valid: true }];
  added.modelsEdit = [...added.models];
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    { action: "add", id: "kimi-work", preset: "kimi" },
    {
      action: "update",
      id: "kimi-work",
      api_key: { kind: "replace", value: "test-key-1234" },
      models: [{ id: "k3-256k", effort: true, vision: false, json_object: false, window: 262144 }],
    },
  ]);
});

test("buildPatch：删掉一条从未落盘的新增项 = 草稿撤销，不发 delete（否则后端 not_found）", () => {
  const base = snapshot();
  const draft = createDraft(base);
  addProviderDraft(draft, "tmp-lab", "generic", metaOf("tmp-lab", "generic"));
  draft.selection = "tmp-lab";
  draft.remove = { index: 1, activeAfter: "kimi-work", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, []);
  assert.equal(findProvider(draft, "tmp-lab"), null);
  assert.equal(draftIsDirty(draft), false);
});

test("applyDraftDelete：替代目标失效时回落到第一个候选，不留空 active", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" }), provider("local-lab", { preset: "generic" })],
  });
  const draft = createDraft(base);
  draft.remove = { index: 0, activeAfter: "gone", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.active, "deepseek");
});

// ── r1 返修回归：新增被拒 / 撤销 / 引用面 / 命名后端口径 ─────────────────

test("planProviderEdits：Add 的 patch 下标能被定位（后端错误路径 providers[<n>].id 的锚点）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.providers[0]!.keyEdit = { kind: "replace", value: "k" }; // 一条 Update 插在最前
  addProviderDraft(draft, "first-new", "kimi", metaOf("first-new", "kimi"));
  addProviderDraft(draft, "second-new", "deepseek", metaOf("second-new", "deepseek"));
  const plan = planProviderEdits(draft);
  assert.deepEqual(
    plan.adds.map((item) => ({ index: item.index, id: item.id })),
    [
      { index: 1, id: "first-new" },
      { index: 2, id: "second-new" },
    ],
  );
  assert.equal(plan.edits[1]?.action, "add");
});

test("mapFieldErrors：Add 的 id 错误带 patch 下标（不靠「最后一条新增」猜）", () => {
  // code 刻意用一个**没有 copy 映射**的占位值：这条用例判的是「错误按 path 归类 + 带 patch
  // 下标」，不是文案。M852 起 `mapFieldErrors` 的上屏文本走 `errorText`；用
  // `settings_provider_id_duplicate` 这类已进 ERROR_COPY 的 code 时，上屏文本由文案表给出，
  // 「message 原样透传」的断言就与该行为冲突。文案面由 `first-run-error-copy.test.ts` 判。
  const mapped = mapFieldErrors([{ path: "providers[2].id", code: "field_route_probe", message: "已存在" }]);
  assert.equal(mapped.addId, "已存在");
  assert.equal(mapped.addIdIndex, 2);
});

test("applyDraftDelete：撤销未落盘新增恢复 active 基线（空配置加第一项再删）", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  addProviderDraft(draft, "first", "kimi", metaOf("first", "kimi"));
  assert.equal(draft.active, "first");
  draft.remove = { index: 0, activeAfter: "", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.providers.length, 0);
  assert.equal(draft.active, null);
  assert.equal(draft.activeTouched, false);
  const patch = buildPatch(draft, base, base.revision!);
  assert.equal(patch.active_provider, undefined, "不能留下指向已删 id 的 active_provider");
  assert.deepEqual(patch.providers, []);
});

test("applyDraftDelete：新增前的 active 仍有条目时撤销回到它（不是 null）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  addProviderDraft(draft, "tmp-lab", "generic", metaOf("tmp-lab", "generic"));
  // 用户在新增后把 active 切到新条目（引用持有者随之落到它身上），再撤销它。
  setActiveDraft(draft, draft.providers[2]!);
  draft.remove = { index: 2, activeAfter: "kimi-work", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.active, "kimi-work", "删除确认里选的替代项生效");
  assert.equal(draft.activeTouched, false, "回到基线值就不必再写一笔 active_provider");
  assert.equal(draft.providers.length, 2, "未落盘的新增从草稿里摘掉");
});

test("draftReferences：引用面读当前草稿（先切 active / 命名再删除仍有保护块）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  draft.active = "deepseek";
  draft.activeTouched = true;
  draft.naming.session = { provider: "deepseek", model: null };
  draft.naming.attachment = { provider: "deepseek", model: null };
  assert.deepEqual(draftReferences(draft, "deepseek"), {
    active: true,
    session_naming: true,
    attachment_naming: true,
    review: false,
  });
  // 删除计划据此带替代目标，而不是按打开时的快照静默 follow / 首个候选。
  draft.remove = { index: 1, activeAfter: "kimi-work", sessionAfter: "follow", attachmentAfter: "kimi-work", reviewAfter: "follow" };
  applyDraftDelete(draft);
  const patch = buildPatch(draft, base, base.revision!);
  // 盘上引用面没指向 deepseek（引用是草稿里刚切的）：delete 编辑不带替代目标，换目标由同一笔的
  // active / naming 编辑落盘。文件里原本 active 就是 kimi-work，因此 active 编辑也是空的。
  assert.deepEqual(patch.providers, [{ action: "delete", id: "deepseek" }]);
  assert.equal(patch.active_provider, undefined);
  assert.deepEqual(patch.naming, {
    session: { provider: { kind: "reset" } },
    attachment: { provider: { kind: "set", value: "kimi-work" } },
  });
});

test("applyDraftDelete：删 active 且命名 follow 时当场清掉旧 model 覆盖", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
  });
  const draft = createDraft(base);
  // 两个命名目标都是「跟随当前」，但文件里有旧 model 覆盖（属于 kimi-work 的清单）。
  draft.naming.session = { provider: null, model: "k3-256k" };
  draft.naming.attachment = { provider: null, model: "k3-256k" };
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  findProvider(draft, "kimi-work")!.removed = true;
  applyDraftDelete(draft);
  assert.deepEqual(draft.naming.session, { provider: null, model: null });
  assert.deepEqual(draft.naming.attachment, { provider: null, model: null });
  assert.equal(draft.namingTouched.session.model, true);
  assert.equal(draft.namingTouched.attachment.model, true);
});

// ── r2 返修回归：重复 id 的草稿身份（删除 / 改名都按条目、不按 id 字面） ─────────

test("addProviderDraft：当前使用项指向列表外（只剩 mock 的配置）时，新增的第一条同一笔成为当前使用", () => {
  // mock 不出现在快照的 providers 里，但可是显式写下的 active（`provider: "mock"`）。
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  const added = addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  assert.equal(draft.active, "kimi-work");
  assert.equal(draft.activeTouched, true);
  assert.deepEqual(buildPatch(draft, base, base.revision!).active_provider, { kind: "set", value: "kimi-work" });
  // 撤销这条新增：active 回到盘上的 mock（不是 null，也不发一笔把 mock 删掉的 reset）。
  draft.remove = { index: draft.providers.indexOf(added), activeAfter: "", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.active, "mock");
  assert.equal(draft.activeTouched, false);
  assert.equal(buildPatch(draft, base, base.revision!).active_provider, undefined);
});

test("addProviderDraft：当前使用项指向列表内条目时不改写它（新增不抢当前使用）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  addProviderDraft(draft, "local-lab", "generic", metaOf("local-lab", "generic"));
  assert.equal(draft.active, "kimi-work");
  assert.equal(draft.activeTouched, false);
});

test("applyDraftDelete：同 id 的已保存条目 + 被拒新增，计划按草稿下标删掉的是新增那条", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  // 新增撞上已有 id（后端会按重复 id 拒绝，草稿里于是两条同 id：0 = 已保存，2 = 新增）。
  addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  assert.equal(draft.focusedIndex, 2);
  draft.remove = { index: 2, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.providers.length, 2, "只撤销新增那条");
  assert.equal(draft.providers[0]!.id, "kimi-work");
  assert.equal(draft.providers[0]!.removed, false, "已保存的 kimi-work 不能被标成删除");
  assert.equal(draft.active, "kimi-work", "active 指的是盘上那条，撤销新增不得改写它");
  assert.equal(draft.activeTouched, false);
  assert.deepEqual(buildPatch(draft, base, base.revision!).providers, []);
});

test("applyDraftDelete：同 id 时计划指向已保存条目 → 删的是它（不误删新增草稿）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  draft.remove = { index: 0, activeAfter: "deepseek", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.providers[0]!.removed, true, "计划指向 0 = 已保存条目");
  assert.equal(draft.providers[2]!.added, true, "同 id 的新增草稿还在");
  assert.equal(draft.providers[2]!.removed, false);
  assert.equal(draft.active, "deepseek");
});

test("renameDraftProviderId：草稿里另有同 id 条目时，改名不动 active 与两个命名目标", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  // 引用持有者是**已保存**那条（盘上这个 id 的实体就是它）。
  draft.naming.session = { provider: "kimi-work", model: "k3-256k" };
  draft.naming.attachment = { provider: "kimi-work", model: "k3-256k" };
  draft.namingOwner.session = draft.providers[0]!;
  draft.namingOwner.attachment = draft.providers[0]!;
  const added = addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  renameDraftProviderId(draft, added, "kimi-personal");
  assert.equal(added.id, "kimi-personal");
  // 引用按 id 字面寻址：这个 id 的实体是盘上那条已保存条目，改新增项的 id 不能把它带走。
  assert.equal(draft.active, "kimi-work");
  assert.deepEqual(draft.naming.session, { provider: "kimi-work", model: "k3-256k" });
  assert.deepEqual(draft.naming.attachment, { provider: "kimi-work", model: "k3-256k" });
  assert.equal(draft.namingTouched.session.provider, false);
  assert.equal(draft.namingTouched.attachment.provider, false);
  const patch = buildPatch(draft, base, base.revision!);
  assert.equal(patch.active_provider, undefined);
  assert.equal(patch.naming, undefined);
  assert.deepEqual(
    patch.providers,
    [{ action: "add", id: "kimi-personal", preset: "kimi" }],
    "同一笔仍是这条新增，只是 id 换成了改正后的值",
  );
});

test("renameDraftProviderId：草稿是该 id 的唯一持有者时，active 与命名目标跟着改名", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  const added = addProviderDraft(draft, "first", "kimi", metaOf("first", "kimi"));
  assert.equal(draft.active, "first", "空配置首项自动成为当前使用");
  assert.equal(draft.activeOwner, added, "持有者身份跟着 active 一起记");
  setNamingProviderDraft(draft, "session", "first");
  assert.equal(draft.namingOwner.session, added);
  renameDraftProviderId(draft, added, "renamed");
  assert.equal(draft.active, "renamed");
  assert.equal(draft.naming.session.provider, "renamed");
});

test("namingRowModel：未编辑状态消费后端 resolved / model_options（与草稿自算结果不同时以后端为准）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "deepseek",
  });
  // 后端解析：显式 provider kimi-work，但 model 因清单/资格回落成 k3-256k（草稿层看到的是同一份
  // 数据也未必同结论——这里刻意让后端的 model 与草稿首项不同，钉住「读后端」这条）。
  base.naming.session = {
    override_provider: "kimi-work",
    override_model: "k3-256k",
    provider_options: [
      { id: "kimi-work", is_active: false, configured: true },
      { id: "deepseek", is_active: true, configured: true },
    ],
    model_options: [
      { id: "backend-effective", vision: false, json_object: false, is_effective: true },
      { id: "k3-256k", vision: true, json_object: false, is_effective: false },
    ],
    resolved: {
      provider: "kimi-work",
      model: "backend-effective",
      follows_active: false,
      dangling: false,
      eligible: true,
      reason: null,
    },
  };
  const draft = createDraft(base);
  const row = namingRowModel({ kind: "session", draft, enabled: true, locked: false, snapshot: base });
  assert.match(row.note, /kimi-work \/ backend-effective/);
  assert.match(row.note, /指定目标/);
  assert.equal(row.modelValue, "k3-256k");
  assert.ok(row.modelOptions.some((item) => item.label === "生效模型（默认：backend-effective）"));
});

test("namingRowModel：valid:false 的 raw 行不算有效声明——vision 不得假绿（会话回落 / 图片跳过）", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        models: [modelDraft("broken-vision", { vision: true, window: 0 })],
        model: "broken-vision",
      }),
    ],
  });
  // 草稿里这一行会被装载期丢弃（valid = false）。
  const draft = createDraft(base);
  draft.providers[0]!.models = [
    { id: "broken-vision", effort: true, vision: true, json_object: false, window: 0, notes: ["窗口非法"], valid: false },
  ];
  draft.providers[0]!.effectiveModel = "broken-vision";
  draft.naming.attachment = { provider: "kimi-work", model: "broken-vision" };
  draft.namingTouched.attachment.provider = true;
  draft.namingTouched.attachment.model = true;
  const attachment = namingRowModel({ kind: "attachment", draft, enabled: true, locked: false });
  assert.match(attachment.note, /未声明 vision → 粘贴图片不会改名/);
  assert.equal(/✓ vision/.test(attachment.note), false);
  assert.ok(attachment.modelOptions.some((item) => item.label.includes("不在清单，会跳过")));
  // 会话命名：覆盖模型不在（有效）清单 → 回落生效模型，而不是显示「无模型」。
  draft.naming.session = { provider: "kimi-work", model: "broken-vision" };
  draft.namingTouched.session.provider = true;
  draft.namingTouched.session.model = true;
  const session = namingRowModel({ kind: "session", draft, enabled: true, locked: false });
  assert.match(session.note, /覆盖模型 broken-vision 不在清单，已回落生效模型/);
});

test("draftEffectiveModel(validOnly)：跳过 valid:false 的行", () => {
  const base = snapshot();
  const draft = createDraft(base);
  draft.providers[0]!.models = [
    { id: "bad", effort: true, vision: false, json_object: false, window: 1, notes: [], valid: false },
    { id: "good", effort: true, vision: false, json_object: false, window: 1, notes: [], valid: true },
  ];
  draft.providers[0]!.effectiveModel = "";
  assert.equal(draftEffectiveModel(draft.providers[0]!, { validOnly: true }), "good");
});

test("errorCount：命名目标的两个错误也计入「需要修正」的计数", () => {
  const counted = errorCount({
    ...emptyFieldErrors(),
    sessionNaming: "a",
    attachmentNaming: "b",
  });
  assert.equal(counted, 2);
});

// ── r3 返修回归：多笔未落盘新增的删除替代与改名归属、Key 草稿意图 ─────────────

test("applyDraftDelete：mock 基线下两笔新增，删除**当前**那笔时兑现替代项（不回落到 mock）", () => {
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  addProviderDraft(draft, "first", "kimi", metaOf("first", "kimi"));
  const second = addProviderDraft(draft, "second", "deepseek", metaOf("second", "deepseek"));
  assert.equal(draft.active, "first", "第一笔接管了不可用的 mock");
  assert.equal(draft.activeOwner, draft.providers[0]);

  // 删除当前使用项 first：确认里选 second 作为替代（design §4.2）。
  draft.remove = { index: 0, activeAfter: "second", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.equal(draft.providers.length, 1, "未落盘的 first 从草稿里摘掉");
  assert.equal(draft.providers[0], second);
  assert.equal(draft.active, "second");
  assert.equal(draft.activeOwner, second);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(
    patch.providers.map((edit) => [edit.action, edit.id]),
    [["add", "second"]],
  );
  assert.deepEqual(patch.active_provider, { kind: "set", value: "second" }, "用户选的替代项必须落进 patch");
});

test("applyDraftDelete：未落盘新增未被引用时仍是纯撤销——active 与命名都不动", () => {
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  addProviderDraft(draft, "first", "kimi", metaOf("first", "kimi"));
  addProviderDraft(draft, "second", "deepseek", metaOf("second", "deepseek"));
  // 删第二笔（它没接管 active、也没被命名引用）。
  draft.remove = { index: 1, activeAfter: "first", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.deepEqual(
    draft.providers.map((item) => item.id),
    ["first"],
  );
  assert.equal(draft.active, "first");
  assert.equal(draft.activeTouched, true, "第一笔接管 active 的那一笔写入仍然要在");
});

test("applyDraftDelete：被命名引用的新增删除时兑现命名重定向并清掉 model 覆盖", () => {
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  addProviderDraft(draft, "first", "kimi", metaOf("first", "kimi"));
  addProviderDraft(draft, "second", "deepseek", metaOf("second", "deepseek"));
  setNamingProviderDraft(draft, "session", "second");
  setNamingModelDraft(draft, "session", "k3-256k");
  // 删除被会话命名引用的 second（它不是当前使用项）。
  draft.remove = { index: 1, activeAfter: "first", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.deepEqual(draft.naming.session, { provider: null, model: null }, "follow + 清掉旧 provider 的 model 覆盖");
  assert.equal(draft.namingOwner.session, null);
  assert.equal(draft.active, "first", "未被删除的当前使用项不动");
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.naming, { session: { provider: { kind: "reset" } }, attachment: undefined });
});

test("deleteReferences：未落盘新增只看持有者身份，同 id 的已保存条目不算它", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "kimi-work",
  });
  const draft = createDraft(base);
  const added = addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  assert.deepEqual(deleteReferences(draft, added), {
    active: false,
    session_naming: false,
    attachment_naming: false,
    review: false,
  });
  assert.equal(deleteReferences(draft, draft.providers[0]!).active, true, "已保存条目仍按 id 认领");
});

test("replacementCandidates：未落盘新增只排除自己——同 id 的幸存新增仍是合法替代（r4 P1-1）", () => {
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  const first = addProviderDraft(draft, "same", "kimi", metaOf("same", "kimi"));
  addProviderDraft(draft, "same", "deepseek", metaOf("same", "deepseek"));
  assert.deepEqual(replacementCandidates(draft, first), ["same"], "同 id 的幸存新增算候选");
  assert.deepEqual(deleteCandidates(draft, "same"), [], "按 id 的清单（已保存条目删除用）才是空");
});

test("applyDraftDelete：mock 基线 + 两笔同 id 新增，删当前第一笔——幸存 Add 与 active_provider 同时进 patch", () => {
  const base = snapshot({ providers: [], active: "mock" });
  const draft = createDraft(base);
  const first = addProviderDraft(draft, "same", "kimi", metaOf("same", "kimi"));
  const second = addProviderDraft(draft, "same", "deepseek", metaOf("same", "deepseek"));
  assert.equal(draft.active, "same");
  assert.equal(draft.activeOwner, first);
  // 计划里不带替代项（评审复现的最小形态）：也必须回落到候选首项，而不是「没有候选 → mock」。
  draft.remove = { index: 0, activeAfter: "", sessionAfter: "follow", attachmentAfter: "follow", reviewAfter: "follow" };
  applyDraftDelete(draft);
  assert.deepEqual(
    draft.providers.map((item) => item.id),
    ["same"],
  );
  assert.equal(draft.providers[0], second, "幸存的是第二笔");
  assert.equal(draft.active, "same");
  assert.equal(draft.activeOwner, second, "引用持有者落到幸存条目");
  assert.equal(draft.activeTouched, true);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [{ action: "add", id: "same", preset: "deepseek" }], "幸存 Add 仍在 patch 里");
  assert.deepEqual(patch.active_provider, { kind: "set", value: "same" }, "active 必须一并写，不能留在 mock");
});

test("renameDraftProviderId：两笔同 id 新增，改第一笔时引用跟着它走（不转给第二笔）", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  const first = addProviderDraft(draft, "same", "kimi", metaOf("same", "kimi"));
  const second = addProviderDraft(draft, "same", "deepseek", metaOf("same", "deepseek"));
  assert.equal(draft.active, "same");
  assert.equal(draft.activeOwner, first);
  setNamingProviderDraft(draft, "session", "same");
  assert.equal(draft.namingOwner.session, first, "没有已保存条目时，id 的实体是第一笔持有者");

  renameDraftProviderId(draft, first, "renamed");
  assert.equal(draft.active, "renamed");
  assert.equal(draft.activeOwner, first);
  assert.equal(draft.naming.session.provider, "renamed");
  assert.equal(second.id, "same", "第二笔不被改名");
});

test("renameDraftProviderId：两笔同 id 新增，改第二笔时第一笔的 active / 命名留在原 id", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  const first = addProviderDraft(draft, "same", "kimi", metaOf("same", "kimi"));
  const second = addProviderDraft(draft, "same", "deepseek", metaOf("same", "deepseek"));
  setNamingProviderDraft(draft, "attachment", "same");
  assert.equal(draft.namingOwner.attachment, first);

  renameDraftProviderId(draft, second, "other");
  assert.equal(draft.active, "same");
  assert.equal(draft.activeOwner, first);
  assert.equal(draft.naming.attachment.provider, "same");
});

test("renameDraftProviderId：引用被显式切到第二笔后，改第一笔不再带走它（按持有者判）", () => {
  const base = snapshot({ providers: [], active: null });
  const draft = createDraft(base);
  const first = addProviderDraft(draft, "same", "kimi", metaOf("same", "kimi"));
  const second = addProviderDraft(draft, "same", "deepseek", metaOf("same", "deepseek"));
  // 同 id 两条草稿里，用户用「设为当前使用」明确选了第二笔。
  setActiveDraft(draft, second);
  renameDraftProviderId(draft, first, "renamed");
  assert.equal(draft.active, "same", "引用持有者是第二笔，改第一笔不能把它带走");
  assert.equal(draft.activeOwner, second);
  // 改第二笔（真正的持有者）时跟着改名。
  renameDraftProviderId(draft, second, "renamed-second");
  assert.equal(draft.active, "renamed-second");
  assert.equal(draft.activeOwner, second);
});

test("keyEditForInput：清除 → 输入替换 → 再清空，草稿意图仍是 clear（盘上原 Key 必须删掉）", () => {
  const base = snapshot();
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  assert.equal(entry.keyWasSet, true);
  // 清除按钮
  entry.keyEdit = { kind: "clear", value: "" };
  entry.hasKey = false;
  // 输入替换值
  entry.keyEdit = keyEditForInput(entry, "new-key");
  assert.deepEqual(entry.keyEdit, { kind: "replace", value: "new-key" });
  // 再清空输入：盘上有 Key ⇒ 清除意图（不是 null）
  entry.keyEdit = keyEditForInput(entry, "");
  assert.deepEqual(entry.keyEdit, { kind: "clear", value: "" });
  assert.deepEqual(buildPatch(draft, base, base.revision!).providers[0], {
    action: "update",
    id: "kimi-work",
    api_key: { kind: "clear" },
  });
});

test("keyEditForInput：盘上没有 Key 时输入后清空 = 什么都不改（不发空的 clear）", () => {
  const base = snapshot({ providers: [provider("bare", { api_key: { state: "unset" } })] });
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  assert.equal(entry.keyWasSet, false);
  assert.deepEqual(keyEditForInput(entry, "x"), { kind: "replace", value: "x" });
  entry.keyEdit = keyEditForInput(entry, "");
  assert.equal(entry.keyEdit, null);
  assert.equal(buildPatch(draft, base, base.revision!).providers[0], undefined, "没有改动就不发 update");
});

test("Web 后端切换：patch 只带 backend set，不写 providers 表", () => {
  const base = snapshot();
  const draft = createDraft(base);
  setWebBackendDraft(draft, "tavily");
  assert.equal(draft.web.backend.explicit, true);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.web_access?.backend, { kind: "set", value: "tavily" });
  assert.equal(patch.web_access?.tavily_api_key, undefined);
  assert.equal(patch.providers.length, 0, "后端选择不产生 provider 编辑");
});

test("Web 后端恢复默认：patch 发 reset（删键），不写默认值", () => {
  const base = snapshot({
    web_access: {
      ...snapshot().web_access,
      backend: { kind: "present", value: { kind: "string", text: "tavily" } },
      effective: { enabled: true, approval: "allow_all", backend: "tavily", status: "valid", origin_deny: [] },
    },
  });
  const draft = createDraft(base);
  draft.web.backend = { value: "deepseek", explicit: false };
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.web_access?.backend, { kind: "reset" });
});

test("Tavily Key 草稿意图：替换 / 盘上有 Key 时清空 = clear / 盘上无 Key 清空 = 不改", () => {
  const unset = snapshot();
  const draftUnset = createDraft(unset);
  setWebTavilyKeyDraft(draftUnset, "tvly-1");
  assert.deepEqual(draftUnset.web.tavilyKey.edited, { kind: "replace", value: "tvly-1" });
  assert.deepEqual(buildPatch(draftUnset, unset, unset.revision!).web_access?.tavily_api_key, {
    kind: "replace",
    value: "tvly-1",
  });
  setWebTavilyKeyDraft(draftUnset, "");
  assert.equal(draftUnset.web.tavilyKey.edited, null, "盘上无 Key：清空输入 = 什么都不改");

  const set = snapshot({
    web_access: {
      ...snapshot().web_access,
      tavily_key: { state: "set", hint: "9f2a" },
    },
  });
  const draftSet = createDraft(set);
  assert.equal(draftSet.web.tavilyKey.wasSet, true);
  setWebTavilyKeyDraft(draftSet, "");
  assert.deepEqual(draftSet.web.tavilyKey.edited, { kind: "clear", value: "" });
  assert.deepEqual(buildPatch(draftSet, set, set.revision!).web_access?.tavily_api_key, {
    kind: "clear",
  });
  clearWebTavilyKeyDraft(draftSet);
  assert.deepEqual(draftSet.web.tavilyKey.edited, { kind: "clear", value: "" });
});

test("页级还原：backend 与 Tavily Key 同笔发出 reset / clear（删键）", () => {
  const base = snapshot({
    web_access: {
      ...snapshot().web_access,
      backend: { kind: "present", value: { kind: "string", text: "tavily" } },
      tavily_key: { state: "set", hint: "9f2a" },
      effective: { enabled: true, approval: "ask", backend: "tavily", status: "valid", origin_deny: [] },
    },
  });
  const draft = createDraft(base);
  pageResetDraft(draft, base);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.web_access?.backend, { kind: "reset" });
  assert.deepEqual(patch.web_access?.tavily_api_key, { kind: "clear" });
});

test("非法 backend 在文件里：点同名单选不发 patch（沿用 enabled/approval 既有语义），选 Tavily / 恢复默认才修复", () => {
  // 文件里 backend="browser" → effective 回落 deepseek 且 explicit=true（装载期 fail-closed）。
  const base = snapshot({
    web_access: {
      ...snapshot().web_access,
      backend: { kind: "present", value: { kind: "string", text: "browser" } },
      effective: { enabled: true, approval: "allow_all", backend: "deepseek", status: "valid", origin_deny: [] },
    },
  });
  const draft = createDraft(base);
  assert.deepEqual(draft.web.backend, { value: "deepseek", explicit: true });
  // 点「DeepSeek」与草稿现值相同 → 不发 patch（非法值仍在文件里；这是既有 enabled/approval 的同款边界）。
  const untouched = buildPatch(draft, base, base.revision!);
  assert.equal(untouched.web_access?.backend, undefined, "同值点选不构成修改");
  // 选 Tavily 是一次真实修改，能把非法值修掉；恢复默认则删键。
  setWebBackendDraft(draft, "tavily");
  assert.deepEqual(buildPatch(draft, base, base.revision!).web_access?.backend, {
    kind: "set",
    value: "tavily",
  });
  draft.web.backend = { value: base.defaults.web_access_backend, explicit: false };
  assert.deepEqual(buildPatch(draft, base, base.revision!).web_access?.backend, { kind: "reset" });
});

// change add-eink-error-markers-dec11：汇总横幅条目与底栏「需要修正（N 项）」同源。
test("fieldErrorEntries：逐条列出全部错误、次序跟视觉次序，N 恒等于条目数（含网页访问）", () => {
  const errors = mapFieldErrors([
    { path: "", code: "settings_patch_invalid", message: "文件级" },
    { path: "web_access.origins", code: "web_access_origin_invalid", message: "网页访问" },
    { path: "harness.provider", code: "settings_active_provider_missing", message: "当前使用" },
    { path: "harness.providers.kimi-work.models[1].window", code: "harness_model_window_range", message: "窗口" },
    { path: "harness.providers.kimi-work.models[1].id", code: "harness_model_id_duplicate", message: "同行 id" },
    { path: "harness.providers.kimi-work.models[0].id", code: "harness_model_id_duplicate", message: "首行 id" },
    { path: "harness.providers.kimi-work.api_key", code: "harness_api_key_empty", message: "Key" },
    { path: "providers[0].id", code: "settings_provider_id_invalid", message: "新增 id" },
  ]);
  const entries = fieldErrorEntries(errors);
  assert.deepEqual(
    entries.map((entry) => entry.kind),
    ["addId", "apiKey", "model", "model", "active", "web", "file"],
  );
  // 模型行按行计一条，原因取 id（先于 window）
  const models = entries.filter((entry) => entry.kind === "model");
  assert.deepEqual(models.map((entry) => (entry.kind === "model" ? [entry.index, entry.field] : null)), [[0, "id"], [1, "id"]]);
  assert.equal(errorCount(errors), entries.length);
  // 反向：空错误 = 零条
  assert.equal(fieldErrorEntries(emptyFieldErrors()).length, 0);
});
// ── 逐模型 JSON 输出能力（lead 批准：逐模型 json_object 取代 DeepSeek 白名单） ──

test("wireSupportsJsonObject：仅 Responses / ChatCompletions 支持 JSON 对象输出", () => {
  assert.equal(wireSupportsJsonObject("responses"), true);
  assert.equal(wireSupportsJsonObject("chat_completions"), true);
  assert.equal(wireSupportsJsonObject("anthropic_messages"), false);
});

test("createDraft：模型 json_object 原样落到草稿（null = 未声明，true/false = 显式）", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        models: [
          modelDraft("json-on", { json_object: true }),
          modelDraft("json-off", { json_object: false }),
          modelDraft("json-absent", { json_object: null }),
        ],
      }),
    ],
  });
  const rows = createDraft(base).providers[0]!.models;
  assert.equal(rows[0]!.json_object, true);
  assert.equal(rows[1]!.json_object, false);
  assert.equal(rows[2]!.json_object, null);
});

test("保存重开：json_object 显式 true 经 createDraft → buildPatch 往返保留", () => {
  const saved = snapshot({
    providers: [
      provider("kimi-work", {
        models: [modelDraft("k3-256k", { effort: true, vision: true, window: 262144, json_object: true })],
      }),
    ],
  });
  const draft = createDraft(saved);
  assert.equal(draft.providers[0]!.models[0]!.json_object, true);
  draft.providers[0]!.modelsEdit = draft.providers[0]!.models.map((row) => ({ ...row }));
  const patch = buildPatch(draft, saved, saved.revision!);
  assert.deepEqual(patch.providers, [
    { action: "update", id: "kimi-work", models: [{ id: "k3-256k", effort: true, vision: true, json_object: true, window: 262144 }] },
  ]);
  // 后端回读快照仍带 true → 再次 createDraft 读到 true（不因保存静默清掉）。
  assert.equal(createDraft(saved).providers[0]!.models[0]!.json_object, true);
});

test("buildPatch：逐模型 json_object 隔离 + 未声明按默认 false 显式写入", () => {
  const base = snapshot();
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  entry.models = [
    { id: "a", effort: false, vision: false, json_object: true, window: 8192, notes: [], valid: true },
    { id: "b", effort: false, vision: false, json_object: null, window: 8192, notes: [], valid: true },
  ];
  entry.modelsEdit = [...entry.models];
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    {
      action: "update",
      id: "kimi-work",
      models: [
        { id: "a", effort: false, vision: false, json_object: true, window: 8192 },
        { id: "b", effort: false, vision: false, json_object: false, window: 8192 },
      ],
    },
  ]);
});

test("jsonObjectGate：anthropic_messages → unsupported；responses / chat_completions 未改 → ok", () => {
  const anthropic = snapshot({
    providers: [
      provider("claude", {
        preset: "anthropic",
        effective: {
          official_base_url: "https://api.anthropic.com",
          base_url: "https://api.anthropic.com",
          wire_api: "anthropic_messages",
          models: [],
        },
      }),
    ],
  });
  assert.equal(jsonObjectGate(createDraft(anthropic).providers[0]!), "unsupported");
  const kimi = snapshot();
  assert.equal(jsonObjectGate(createDraft(kimi).providers[0]!), "ok");
});

test("jsonObjectGate：改 Wire 或 Base URL → stale；新 provider 无基线不受限 → ok", () => {
  const base = snapshot();
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  assert.equal(jsonObjectGate(entry), "ok");
  entry.wireEdit = { kind: "set", value: "chat_completions" };
  entry.wireValue = "chat_completions";
  assert.equal(jsonObjectGate(entry), "stale");
  // 新 provider（added）没有基线：改 wire 不判 stale。
  const added = addProviderDraft(draft, "new-lab", "kimi", metaOf("new-lab", "kimi"));
  added.wireValue = "chat_completions";
  added.wireEdit = { kind: "set", value: "chat_completions" };
  assert.equal(jsonObjectGate(added), "ok");
});

test("buildPatch：改 Base URL 使旧 JSON 授权失效 → 即便未碰模型清单，json_object 也强制清 false", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        models: [modelDraft("k3-256k", { effort: true, vision: true, window: 262144, json_object: true })],
      }),
    ],
  });
  const draft = createDraft(base);
  const entry = draft.providers[0]!;
  entry.baseUrlEdit = { kind: "set", value: "https://other.example.com/v1" };
  entry.baseUrlValue = "https://other.example.com/v1";
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers, [
    {
      action: "update",
      id: "kimi-work",
      models: [{ id: "k3-256k", effort: true, vision: true, json_object: false, window: 262144 }],
      base_url: { kind: "set", value: "https://other.example.com/v1" },
    },
  ]);
});
// ── 审查模型：自动化节内的独立目标区 ────────────────────────────────

test("reviewRowModel：默认跟随当前 provider——目标 / 生效模型 / JSON 声明 / 时机 / AI 提示同在一行", () => {
  const base = snapshot();
  const draft = createDraft(base);
  const row = reviewRowModel({ draft, locked: false, snapshot: base });
  assert.equal(row.providerValue, "");
  assert.equal(row.modelValue, "");
  assert.ok(row.providerOptions[0]!.label.includes("跟随当前 provider"));
  assert.ok(row.modelOptions.some((item) => item.label === "生效模型（默认：k3-256k）"));
  assert.ok(row.note.startsWith("实际："));
  assert.ok(row.note.includes("kimi-work / k3-256k"));
  assert.ok(row.note.includes("跟随当前 provider"));
  assert.ok(row.note.includes("未声明 JSON 对象输出"));
  assert.ok(row.note.includes("下一次审查生效"));
  assert.ok(row.note.endsWith(" · AI 不能修改审查模型"));
  assert.equal(row.bad, false);
  assert.equal(row.disabled, false);
  // 默认值以删键表达：未编辑不产生任何 review patch。
  assert.equal(buildPatch(draft, base, base.revision!).review, undefined);
});

test("reviewRowModel：草稿选择与保存往返——specified provider/model 写进 patch，重开消费后端 review", () => {
  const providers = [
    provider("kimi-work"),
    provider("local-lab", {
      preset: "generic",
      models: [modelDraft("m-json", { json_object: true }), modelDraft("m-plain", { json_object: false })],
      model: "m-plain",
    }),
  ];
  const base = snapshot({ providers });
  const draft = createDraft(base);
  setReviewProviderDraft(draft, "local-lab");
  setReviewModelDraft(draft, "m-json");
  assert.equal(draftIsDirty(draft), true);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.review, {
    provider: { kind: "set", value: "local-lab" },
    model: { kind: "set", value: "m-json" },
  });
  assert.ok(reviewRowModel({ draft, locked: false }).note.includes("local-lab / m-json"));

  const saved = snapshot({
    providers,
    review: {
      override_provider: "local-lab",
      override_model: "m-json",
      provider_options: [
        { id: "kimi-work", is_active: true, configured: true },
        { id: "local-lab", is_active: false, configured: true },
      ],
      model_options: [
        { id: "m-json", vision: false, json_object: true, is_effective: false },
        { id: "m-plain", vision: false, json_object: false, is_effective: true },
      ],
      resolved: {
        provider: "local-lab",
        model: "m-json",
        follows_active: false,
        dangling: false,
        model_fallback: false,
        json_object: true,
        json_supported: true,
        reason: null,
      },
    },
  });
  const reopened = createDraft(saved);
  const row = reviewRowModel({ draft: reopened, locked: false, snapshot: saved });
  assert.equal(row.providerValue, "local-lab");
  assert.equal(row.modelValue, "m-json");
  assert.ok(row.note.includes("local-lab / m-json"));
  assert.ok(row.note.includes("指定目标"));
  assert.ok(row.note.includes("已声明 JSON 对象输出"));
  assert.equal(buildPatch(reopened, saved, saved.revision!).review, undefined);
});

test("reviewRowModel：悬空 provider 保留原始 id、标注「不存在，已回落」，并回落当前 provider", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work"),
      provider("deepseek", { preset: "deepseek", models: [modelDraft("ds-chat")], model: "ds-chat" }),
    ],
    active: "kimi-work",
  });
  base.review = {
    override_provider: "gone",
    override_model: null,
    provider_options: [
      { id: "kimi-work", is_active: true, configured: true },
      { id: "deepseek", is_active: false, configured: true },
    ],
    model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
    resolved: {
      provider: "kimi-work",
      model: "k3-256k",
      follows_active: true,
      dangling: true,
      model_fallback: false,
      json_object: false,
      json_supported: true,
      reason: null,
    },
  };
  const draft = createDraft(base);
  for (const row of [
    reviewRowModel({ draft, locked: false, snapshot: base }),
    reviewRowModel({ draft, locked: false }),
  ]) {
    assert.equal(row.providerValue, "gone");
    assert.ok(row.providerOptions.some((item) => item.value === "gone" && item.label.includes("不存在，已回落")));
    assert.ok(row.note.includes("覆盖项悬空，已回落当前 provider"));
    assert.ok(row.note.includes("kimi-work / k3-256k"));
    assert.ok(row.note.endsWith(" · AI 不能修改审查模型"));
  }
  // 保存其它键 MUST NOT 静默改写悬空的 review 键。
  assert.equal(buildPatch(draft, base, base.revision!).review, undefined);
});

test("审查目标：换 provider 清掉 draft.review.model 覆盖，保存时发 model 删键", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work"),
      provider("deepseek", { preset: "deepseek", models: [modelDraft("ds-chat")], model: "ds-chat" }),
    ],
  });
  base.review = {
    override_provider: "kimi-work",
    override_model: "k3-256k",
    provider_options: [
      { id: "kimi-work", is_active: true, configured: true },
      { id: "deepseek", is_active: false, configured: true },
    ],
    model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
    resolved: {
      provider: "kimi-work",
      model: "k3-256k",
      follows_active: false,
      dangling: false,
      model_fallback: false,
      json_object: false,
      json_supported: true,
      reason: null,
    },
  };
  const draft = createDraft(base);
  setReviewProviderDraft(draft, "deepseek");
  assert.equal(draft.review.provider, "deepseek");
  assert.equal(draft.review.model, null);
  const row = reviewRowModel({ draft, locked: false });
  assert.equal(row.providerValue, "deepseek");
  assert.equal(row.modelValue, "");
  assert.ok(row.note.includes("deepseek / ds-chat"));
  assert.ok(row.note.includes("指定目标"));
  assert.deepEqual(buildPatch(draft, base, base.revision!).review, {
    provider: { kind: "set", value: "deepseek" },
    model: { kind: "reset" },
  });
  // 同一笔里显式重选新目标的模型，按新目标写 set。
  setReviewModelDraft(draft, "ds-chat");
  assert.deepEqual(buildPatch(draft, base, base.revision!).review, {
    provider: { kind: "set", value: "deepseek" },
    model: { kind: "set", value: "ds-chat" },
  });
});

test("reviewRowModel：模型选项按 json_object 标 ✓ JSON / 未声明 JSON，说明行三分支", () => {
  const base = snapshot({
    providers: [
      provider("local-lab", {
        preset: "generic",
        models: [
          modelDraft("m-json", { json_object: true }),
          modelDraft("m-plain", { json_object: false }),
        ],
        model: "m-plain",
      }),
    ],
    active: "local-lab",
  });
  const draft = createDraft(base);
  setReviewProviderDraft(draft, "local-lab");
  setReviewModelDraft(draft, "m-json");
  const declared = reviewRowModel({ draft, locked: false });
  assert.ok(declared.modelOptions.some((item) => item.value === "m-json" && item.label.includes("✓ JSON")));
  // 生效模型被「生效模型（默认：…）」那一项覆盖（与命名目标同口径，不另建模型表）。
  assert.ok(declared.modelOptions.some((item) => item.label === "生效模型（默认：m-plain）"));
  assert.ok(declared.note.includes("已声明 JSON 对象输出"));
  assert.equal(declared.note.includes("未声明 JSON 对象输出"), false);

  setReviewModelDraft(draft, "m-plain");
  const plain = reviewRowModel({ draft, locked: false });
  assert.ok(plain.modelOptions.some((item) => item.value === "m-plain" && item.label.includes("· 未声明 JSON")));
  assert.ok(plain.note.includes("未声明 JSON 对象输出"));
  assert.equal(plain.note.includes("已声明 JSON 对象输出"), false);

  setReviewModelDraft(draft, "m-json");
  draft.providers[0]!.wireValue = "anthropic_messages";
  const unsupported = reviewRowModel({ draft, locked: false });
  assert.ok(unsupported.note.includes("当前协议不支持 JSON 对象输出"));
  assert.equal(unsupported.note.includes("已声明 JSON 对象输出"), false);
  assert.ok(unsupported.note.endsWith(" · AI 不能修改审查模型"));
});

test("reviewRowModel：无可用 provider / 无可用模型各有独立说明，且都追加 AI 提示", () => {
  const emptyBase = snapshot({ providers: [], active: null });
  const emptyDraft = createDraft(emptyBase);
  const noProvider = reviewRowModel({ draft: emptyDraft, locked: false, snapshot: emptyBase });
  assert.ok(noProvider.note.startsWith("实际：无可用 provider"));
  assert.ok(noProvider.note.endsWith(" · AI 不能修改审查模型"));
  assert.equal(noProvider.bad, true);
  assert.equal(noProvider.disabled, true);

  const bareBase = snapshot({
    providers: [provider("bare", { preset: "generic", models: [], model: "" })],
    active: "bare",
  });
  const bareDraft = createDraft(bareBase);
  const noModel = reviewRowModel({ draft: bareDraft, locked: false });
  assert.ok(noModel.note.includes("bare / （无模型）"));
  assert.ok(noModel.note.includes("没有可用模型，审查调用会失败"));
  assert.ok(noModel.note.includes("下一次审查生效"));
  assert.ok(noModel.note.endsWith(" · AI 不能修改审查模型"));
  assert.equal(noModel.bad, true);
});

test("reviewRowModel：目标是 mock 时不判「没有可用模型」（fixture 驱动档照常审查）", () => {
  const base = snapshot({ providers: [provider("kimi-work")], active: "kimi-work" });
  const mockBase: SettingsSnapshot = {
    ...base,
    review: {
      ...base.review,
      resolved: {
        provider: "mock",
        model: "",
        follows_active: false,
        dangling: false,
        model_fallback: false,
        json_object: false,
        json_supported: true,
        reason: null,
      },
    },
  };
  const draft = createDraft(mockBase);
  const row = reviewRowModel({ draft, locked: false, snapshot: mockBase });
  assert.ok(row.note.includes("mock / （无模型）"));
  assert.equal(row.note.includes("审查调用会失败"), false);
  assert.ok(row.note.endsWith(" · AI 不能修改审查模型"));
  assert.equal(row.bad, false);
});

test("reviewRowModel：未编辑状态消费 snapshot.review 的后端解析（resolved / json_object / json_supported）", () => {
  const base = snapshot({
    providers: [provider("kimi-work"), provider("deepseek", { preset: "deepseek" })],
    active: "deepseek",
  });
  base.review = {
    override_provider: "kimi-work",
    override_model: "k3-256k",
    provider_options: [
      { id: "kimi-work", is_active: false, configured: true },
      { id: "deepseek", is_active: true, configured: true },
    ],
    model_options: [
      { id: "backend-effective", vision: false, json_object: true, is_effective: true },
      { id: "k3-256k", vision: true, json_object: false, is_effective: false },
    ],
    resolved: {
      provider: "kimi-work",
      model: "backend-effective",
      follows_active: false,
      dangling: false,
      model_fallback: false,
      json_object: true,
      json_supported: false,
      reason: null,
    },
  };
  const draft = createDraft(base);
  const row = reviewRowModel({ draft, locked: false, snapshot: base });
  assert.ok(row.note.includes("kimi-work / backend-effective"));
  assert.ok(row.note.includes("指定目标"));
  assert.ok(row.note.includes("当前协议不支持 JSON 对象输出"));
  assert.ok(row.note.includes("下一次审查生效"));
  assert.ok(row.note.endsWith(" · AI 不能修改审查模型"));
  assert.equal(row.modelValue, "k3-256k");
  assert.ok(row.modelOptions.some((item) => item.label === "生效模型（默认：backend-effective）"));
});

test("reviewRowModel：草稿预览只把 valid !== false 的行当有效声明（JSON 不得假绿）", () => {
  const base = snapshot({
    providers: [
      provider("kimi-work", {
        model: "",
        models: [
          modelDraft("bad-json", { json_object: true }),
          modelDraft("good", { json_object: false }),
        ],
      }),
    ],
  });
  const draft = createDraft(base);
  draft.providers[0]!.models[0]!.valid = false;
  draft.review = { provider: "kimi-work", model: "bad-json" };
  draft.reviewTouched = { provider: true, model: true };
  const row = reviewRowModel({ draft, locked: false });
  assert.ok(row.note.includes("kimi-work / good"));
  assert.ok(row.note.includes("覆盖模型 bad-json 不在清单，已回落生效模型"));
  assert.ok(row.note.includes("未声明 JSON 对象输出"));
  assert.equal(row.note.includes("已声明 JSON 对象输出"), false);
  assert.ok(row.modelOptions.some((item) => item.value === "bad-json" && !item.label.includes("✓ JSON")));
});

test("删除保护：审查引用显示替代目标，review_after 与 review patch 同笔携带", () => {
  const providers = [
    provider("kimi-work"),
    provider("local-lab", {
      preset: "generic",
      models: [modelDraft("m-local")],
      model: "m-local",
    }),
  ];
  const base = snapshot({
    providers,
    review: {
      override_provider: "kimi-work",
      override_model: "k3-256k",
      provider_options: [
        { id: "kimi-work", is_active: true, configured: true },
        { id: "local-lab", is_active: false, configured: true },
      ],
      model_options: [{ id: "k3-256k", vision: true, json_object: false, is_effective: true }],
      resolved: {
        provider: "kimi-work",
        model: "k3-256k",
        follows_active: false,
        dangling: false,
        model_fallback: false,
        json_object: false,
        json_supported: true,
        reason: null,
      },
    },
  });
  const draft = createDraft(base);
  assert.equal(draftReferences(draft, "kimi-work").review, true);
  draft.remove = {
    index: 0,
    activeAfter: "local-lab",
    sessionAfter: "follow",
    attachmentAfter: "follow",
    reviewAfter: "local-lab",
  };
  applyDraftDelete(draft);
  assert.equal(draft.review.provider, "local-lab");
  assert.equal(draft.review.model, null);
  const patch = buildPatch(draft, base, base.revision!);
  assert.deepEqual(patch.providers[0], {
    action: "delete",
    id: "kimi-work",
    active_after: "local-lab",
    review_after: { kind: "provider", value: "local-lab" },
  });
  assert.deepEqual(patch.review, {
    provider: { kind: "set", value: "local-lab" },
    model: { kind: "reset" },
  });

  // 选择「跟随当前 provider」：delete 带 follow_active，同笔删除 review 两个覆盖键。
  const followDraft = createDraft(base);
  followDraft.remove = {
    index: 0,
    activeAfter: "local-lab",
    sessionAfter: "follow",
    attachmentAfter: "follow",
    reviewAfter: "follow",
  };
  applyDraftDelete(followDraft);
  const followPatch = buildPatch(followDraft, base, base.revision!);
  const followDelete = followPatch.providers[0]!;
  assert.equal(followDelete.action, "delete");
  if (followDelete.action === "delete") {
    assert.deepEqual(followDelete.review_after, { kind: "follow_active" });
  }
  assert.deepEqual(followPatch.review, {
    provider: { kind: "reset" },
    model: { kind: "reset" },
  });
});

test("删除当前使用项且审查目标「跟随当前」：当场清掉 review.model 覆盖", () => {
  const base = snapshot();
  base.review.override_model = "k3-256k";
  const draft = createDraft(base);
  draft.remove = {
    index: 0,
    activeAfter: "",
    sessionAfter: "follow",
    attachmentAfter: "follow",
    reviewAfter: "follow",
  };
  applyDraftDelete(draft);
  assert.equal(draft.review.provider, null);
  assert.equal(draft.review.model, null);
  assert.equal(draft.reviewTouched.model, true);
  assert.deepEqual(buildPatch(draft, base, base.revision!).review, {
    model: { kind: "reset" },
  });
});

test("deleteReferences：审查引用按持有者身份判，未落盘新增同 id 不吃已保存条目的引用", () => {
  const draft = createDraft(snapshot({ providers: [provider("kimi-work")] }));
  const added = addProviderDraft(draft, "kimi-work", "kimi", metaOf("kimi-work", "kimi"));
  setReviewProviderDraft(draft, "kimi-work");
  // referenceOwner 优先已保存条目：未落盘新增不是审查引用的持有者。
  assert.equal(deleteReferences(draft, added).review, false);
  assert.equal(deleteReferences(draft, draft.providers[0]!).review, true);
  const fresh = createDraft(snapshot({ providers: [provider("kimi-work")] }));
  const another = addProviderDraft(fresh, "new-lab", "generic", metaOf("new-lab", "generic"));
  setReviewProviderDraft(fresh, "new-lab");
  assert.equal(deleteReferences(fresh, another).review, true);
});

test("pageResetDraft：审查目标的 provider / model 覆盖一并标为删键", () => {
  const base = snapshot();
  base.review.override_provider = "kimi-work";
  base.review.override_model = "k3-256k";
  const draft = createDraft(base);
  pageResetDraft(draft, base);
  assert.deepEqual(draft.review, { provider: null, model: null });
  assert.deepEqual(draft.reviewTouched, { provider: true, model: true });
  assert.deepEqual(buildPatch(draft, base, base.revision!).review, {
    provider: { kind: "reset" },
    model: { kind: "reset" },
  });
  // 基线没有 model 覆盖时不发无消费者的冗余 Reset。
  const bare = snapshot();
  const bareDraft = createDraft(bare);
  pageResetDraft(bareDraft, bare);
  assert.deepEqual(buildPatch(bareDraft, bare, bare.revision!).review, {
    provider: { kind: "reset" },
  });
});

test("mapFieldErrors：harness.review.provider / .model 归到 review，并计入「需要修正」汇总", () => {
  const mapped = mapFieldErrors(errors([
    ["harness.review.provider", "bad provider"],
    ["harness.review.model", "bad model"],
  ]));
  assert.equal(mapped.review, "bad provider");
  const entries = fieldErrorEntries({
    ...emptyFieldErrors(),
    sessionNaming: "s",
    attachmentNaming: "a",
    review: "r",
    web: "w",
  });
  assert.deepEqual(entries.map((entry) => entry.kind), ["sessionNaming", "attachmentNaming", "review", "web"]);
  assert.equal(errorCount({ ...emptyFieldErrors(), review: "r" }), 1);
});

test("结构：审查模型区在自动化节内、两个命名目标之后与网页访问之前", () => {
  const source = readFileSync(path.join(root, "src/settings-panel.ts"), "utf8");
  assert.match(source, /automationPane\.append\(automationBody, automationDiags, automationList, reviewArea, webAccess\)/);
  assert.match(source, /reviewArea\.dataset\.review = ""/);
  assert.equal((source.match(/element\("section", "lumir-set-section(?:\s|")/g) ?? []).length, 3);
});
