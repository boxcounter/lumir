// 设置面板（change add-model-automation-settings-oct24 tasks §5；capability `settings`）。
//
// 单页三节，没有 TAB / 侧边导航：**阅读**（栏宽原生 range，即时预览、松手提交；界面语言
// select，选择即切换并写回）、**模型接入**（provider 列表 + 选中项的编辑表单，可增删改）与
// **自动化**（四个全局开关 + 会话命名 / 图片命名各自内联的目标选择与一行生效说明，另有独立的
// 网页访问网络授权区）。栏宽与界面语言是即时提交例外，不进入下方 Draft / patch / 页级还原。
//
// 分层（与本仓既有面板同一条纪律）：
//   - **纯模型层**（本文件上半部，零 DOM）：草稿 `Draft`、脏判定、patch 构造、命名目标预览、
//     错误按 path 回填的分类。`tests/unit/settings-panel.test.ts` 直接驱动这些函数。
//   - **视图层**（`createSettingsPanel`）：只渲染纯模型的产物，不自行判定校验规则。
//
// 三条不可越界的口径：
//   1. **校验只在 Rust**（design §6.3）：前端不做 id 字符集 / 窗口区间 / 重复 / 互斥判定，
//      只做输入整形（trim、number input、按 `capabilities` 置灰选项）；保存失败后按后端返回的
//      `path` 把错误挂到控件上。原型里的 `validateDraft` 是演示形态的模拟，MUST NOT 搬进实现。
//   2. **单一来源**：预设表、id 规则、窗口区间、默认值全部来自后端快照的 `capabilities` /
//      `defaults`，前端不复制常量；命名目标的**已保存读数**由后端在快照里给出，草稿改过时
//      才用 `namingRowModel` 做「便于预判」的预览（design §10.5）。
//   3. **删除保护**：删除只改草稿；替代目标在删除确认里就位，同一笔 patch 原子落盘。前端算的
//      引用面只用于**显示**，后端在锁内重新计算（design §4.2）。
//
// 可访问性：`role="dialog"` + `aria-modal`、背景 `inert`、焦点圈定与交还、四条关闭路径
// （Escape / 点遮罩 / 再按 ⌘, / 底栏「取消」）、脏面板两步确认、`role="status"` 的 polite live region。
// 「取消」与另外三条同义（关闭 + 丢弃草稿），MUST NOT 有「恢复已保存配置」这第三条语义。

import { currentLanguage, errorText, t, onRelabel } from "./copy";
import type { Language } from "./copy";
import { FIELD_ERROR_COPY } from "./copy-data";
import type { CopyKey } from "./copy-data";
import { escapeDisposition, escapeRouter, registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";
import { bindImeLifecycle, imeEnterAdmission, isImeKeydown } from "./ime-keys";
import { settingsApply, settingsGet } from "./ipc";
import type { SettingsSnapshot } from "./bindings/SettingsSnapshot";
import type { SettingsFileState } from "./bindings/SettingsFileState";
import type { SettingsPatch } from "./bindings/SettingsPatch";
import type { ProviderEdit } from "./bindings/ProviderEdit";
import type { ProviderPreset } from "./bindings/ProviderPreset";
import type { ProviderStatus } from "./bindings/ProviderStatus";
import type { ProviderReferences } from "./bindings/ProviderReferences";
import type { SettingsFieldError } from "./bindings/SettingsFieldError";
import type { SettingsApplyOutcome } from "./bindings/SettingsApplyOutcome";
import type { NamingEdit } from "./bindings/NamingEdit";
import type { NamingRetarget } from "./bindings/NamingRetarget";
import type { ModelInput } from "./bindings/ModelInput";
import type { WireApi } from "./bindings/WireApi";
import type { FieldEdit } from "./bindings/FieldEdit";
import type { ApiKeyEdit } from "./bindings/ApiKeyEdit";
import type { AutomationPatch } from "./bindings/AutomationPatch";
import type { WebAccessPatch } from "./bindings/WebAccessPatch";
import type { WebApproval } from "./bindings/WebApproval";
import type { WebBackend } from "./bindings/WebBackend";
import type { WebProviderStatus } from "./bindings/WebProviderStatus";
import {
  CONTENT_WIDTH_MAX,
  CONTENT_WIDTH_MIN,
  HARNESS_WIDTH_LABEL,
  HARNESS_WIDTH_MAX,
  HARNESS_WIDTH_MIN,
  HARNESS_WIDTH_TOGGLE_LABEL,
} from "./content-width";
import type { ContentWidthControls } from "./content-width";

// ---------------------------------------------------------------------------
// 文案键（全部走文案表；本文件零 CJK 串字面量——文案层门禁扫描 src/**）
// ---------------------------------------------------------------------------

const C = {
  title: "D698",
  subtitle: "D699",
  closeLabel: "D700",
  sectionModel: "D701",
  modelNote: "D702",
  modelSource: "D703",
  providerRail: "D704",
  providerAdd: "D705",
  emptyTitle: "D706",
  emptyBody: "D707",
  emptyAction: "D708",
  statusOk: "D709",
  statusMissingKey: "D710",
  statusMissingModels: "D711",
  statusMissingBaseUrl: "D712",
  statusIgnored: "D713",
  currentBadge: "D714",
  setCurrent: "D715",
  addTitle: "D716",
  addSub: "D717",
  addIdLabel: "D718",
  addIdState: "D719",
  addIdHint: "D720",
  addIdPlaceholder: "D721",
  presetLabel: "D722",
  presetKimi: "D723",
  presetDeepseek: "D724",
  presetGeneric: "D725",
  presetGenericList: "D1155",
  presetKimiDesc: "D726",
  presetDeepseekDesc: "D727",
  presetGenericDesc: "D728",
  presetAnthropic: "D1135",
  presetAnthropicDesc: "D1136",
  addConfirm: "D729",
  apiKey: "D730",
  keyStateSet: "D731",
  keyStateUnset: "D732",
  keyStatePending: "D733",
  keyPlaceholderSet: "D734",
  keyPlaceholderUnset: "D735",
  keyReplace: "D736",
  keyClear: "D737",
  keyNote: "D738",
  keyNoteGeneric: "D739",
  models: "D740",
  modelAdd: "D741",
  modelId: "D742",
  modelEffort: "D743",
  modelVision: "D744",
  modelWindow: "D745",
  modelJson: "D1449",
  modelRowJsonAria: "D1453",
  deleteReviewModelNote: "D1465",
  deleteReviewFollowNote: "D1466",
  reviewTitle: "D1454",
  reviewLine: "D1455",
  reviewNoProvider: "D1456",
  reviewNoModel: "D1457",
  reviewJsonDeclared: "D1458",
  reviewJsonNotDeclared: "D1459",
  reviewTiming: "D1460",
  reviewAiNote: "D1461",
  reviewDeleteUses: "D1462",
  reviewJsonTag: "D1463",
  reviewNoJsonTag: "D1464",
  jsonUnsupported: "D1450",
  jsonStale: "D1451",
  modelsEmpty: "D746",
  modelsHint: "D747",
  modelMissing: "D748",
  modelRowIdAria: "D749",
  modelRowEffortAria: "D750",
  modelRowVisionAria: "D751",
  modelRowWindowAria: "D752",
  modelRowRemoveAria: "D753",
  advanced: "D754",
  readonly: "D755",
  presetHint: "D756",
  baseUrl: "D757",
  baseCustom: "D758",
  baseOfficial: "D759",
  baseMissing: "D760",
  restoreDefault: "D761",
  basePlaceholderGeneric: "D762",
  basePlaceholderOfficial: "D763",
  baseHintGeneric: "D764",
  baseHintOfficial: "D765",
  baseWarnKey: "D766",
  baseWarnPlain: "D767",
  wire: "D768",
  wireHintDeepseek: "D769",
  wireHint: "D770",
  wireRawNote: "D771",
  dangerTitle: "D772",
  dangerDesc: "D773",
  dangerLast: "D774",
  dangerButton: "D775",
  deleteTitle: "D776",
  deleteSub: "D777",
  deleteActiveLead: "D778",
  deleteActiveLabel: "D779",
  deleteLast: "D780",
  deleteSessionLead: "D781",
  deleteAttachmentLead: "D782",
  deleteSessionModelNote: "D783",
  deleteAttachmentModelNote: "D784",
  deleteDraftNote: "D785",
  deleteCancel: "D136",
  deleteConfirm: "D419",
  followActive: "D786",
  sectionAutomation: "D787",
  automationNote: "D788",
  automationBody: "D789",
  autoCompact: "D790",
  autoCompactDesc: "D791",
  autoCompactMeta: "D792",
  sessionNaming: "D793",
  sessionNamingDesc: "D794",
  sessionNamingMeta: "D795",
  attachmentNaming: "D796",
  attachmentNamingDesc: "D797",
  attachmentNamingMeta: "D798",
  subagents: "D799",
  subagentsDesc: "D800",
  subagentsMeta: "D801",
  defaultBadge: "D802",
  restartNote: "D803",
  sendTo: "D804",
  namingProviderAria: "D805",
  namingModelAria: "D806",
  followActiveOption: "D807",
  providerOptionCurrent: "D808",
  providerOptionDangling: "D809",
  effectiveModelOption: "D810",
  effectiveModelOptionPlain: "D811",
  modelOptionDangling: "D812",
  modelOptionSkipped: "D813",
  visionTag: "D814",
  noVisionTag: "D815",
  namingClosed: "D816",
  namingClosedNoTarget: "D817",
  namingNoProviderAttachment: "D819",
  namingNoProviderSession: "D820",
  namingAttachmentEligible: "D821",
  namingAttachmentSkip: "D822",
  namingSessionNoModel: "D823",
  namingLine: "D824",
  namingSessionFallback: "D825",
  provenanceFollow: "D826",
  provenanceExplicit: "D827",
  provenanceDangling: "D828",
  timingSession: "D829",
  timingAttachment: "D830",
  resetPage: "D831",
  statusClean: "D832",
  statusDirty: "D833",
  statusSaving: "D834",
  statusSaved: "D835",
  statusSavedRestart: "D836",
  statusBlocked: "D837",
  statusConflict: "D838",
  statusFileInvalid: "D839",
  statusLoading: "D840",
  save: "D841",
  discardTitle: "D842",
  discardContinue: "D843",
  discardConfirm: "D844",
  conflictTitle: "D845",
  conflictBody: "D846",
  reload: "D847",
  forceSave: "D848",
  fileInvalidTitle: "D849",
  fileInvalidLine: "D850",
  fileInvalidBody: "D851",
  diagnosticsTitle: "D852",
  loadFailed: "D853",
  saveFailed: "D854",
  providerListAria: "D855",
  providerRowAria: "D866",
  statusLoadFailed: "D868",
  // change add-eink-error-markers-dec11：保存被挡的汇总横幅（标题沿用 D867，改为带计数）、写盘失败的
  // 底栏错误态与两个跳转动作。
  summaryTitle: "D867",
  statusSaveFailed: "D1183",
  summaryReason: "D1184",
  jumpFirst: "D1185",
  jumpDetails: "D1186",
  loadFailedTitle: "D869",
  presetGroupAria: "D856",
  unknownPreset: "D857",
  providerIgnoredBody: "D858",
  targetNone: "D818",
  webTitle: "D992",
  webDesc: "D993",
  webEnabled: "D994",
  webApproval: "D995",
  webAllowAll: "D996",
  webAsk: "D997",
  webProviderLabel: "D998",
  webProviderReady: "D999",
  webProviderMissing: "D1000",
  webProviderMissingKey: "D1001",
  webProviderAmbiguous: "D1002",
  webProviderCustom: "D1003",
  webProviderNotEvaluated: "D1004",
  webProviderJump: "D1005",
  webBackend: "D1145",
  webBackendDeepseek: "D1146",
  webBackendTavily: "D1147",
  webTavilyKey: "D1148",
  webTavilyReady: "D1149",
  webTavilyMissingKey: "D1150",
  webTavilyNote: "D1151",
  webOriginsTitle: "D1006",
  webOriginsEmpty: "D1007",
  webOriginPlaceholder: "D1008",
  webOriginAdd: "D1009",
  webOriginRemove: "D1010",
  webOriginClear: "D1011",
  webNextTurn: "D1012",
  webReason: "D1013",
  webSearchAsk: "D1014",
  webFetchAsk: "D1015",
  webQuery: "D1016",
  webUrl: "D1017",
  webOrigin: "D1018",
  webProvider: "D1019",
  webProviderUnresolved: "D1020",
  webSearchEgress: "D1021",
  webFetchEgress: "D1022",
  webUntrusted: "D1023",
  sectionReading: "D1096",
  contentWidthLabel: "D1097",
  contentWidthHint: "D1098",
  contentWidthNote: "D1104",
  languageLabel: "D1368",
  languageHint: "D1369",
} satisfies Record<string, CopyKey>;

// ---------------------------------------------------------------------------
// 草稿模型（纯数据；视图只读这里）
// ---------------------------------------------------------------------------

export type NamingKind = "session" | "attachment";
/** 自动化节内按同一份解析渲染的目标行：两个命名目标 + 审查模型目标。 */
export type TargetKind = NamingKind | "review";
export type AutomationKey = "auto_compact" | "session_naming" | "attachment_naming" | "subagents";

/** 一行模型草稿：`effort` / `vision` / `window` 的 `null` = 文件里未声明（装载期按默认），
 *  渲染时标「未声明」，保存时按默认显式写入（design §9.1 的显式归一化）。 */
export interface DraftModelRow {
  id: string;
  effort: boolean | null;
  vision: boolean | null;
  json_object: boolean | null;
  window: number | null;
  /** 装载期诊断（坏行必须可见，MUST NOT 从编辑面消失）。 */
  notes: readonly string[];
  valid: boolean;
}

export interface DraftKeyEdit {
  kind: "replace" | "clear";
  value: string;
}

export interface DraftFieldEdit<T> {
  kind: "set" | "reset";
  value: T;
}

export interface DraftProvider {
  id: string;
  preset: ProviderPreset | null;
  rawPreset: string;
  /** 装载期被忽略的条目：只读、只能删除（design §6.6）。 */
  ignored: boolean;
  added: boolean;
  removed: boolean;
  status: ProviderStatus;
  configured: boolean;
  references: ProviderReferences;
  /** 生效模型（后端解析；草稿改动后由 `draftEffectiveModel` 现算）。 */
  effectiveModel: string;
  /** Key 的可见状态：完整值永不回传，至多末 4 位。 */
  hasKey: boolean;
  keyHint: string | null;
  /** **盘上**是否有 Key（快照事实，草稿里的清除 / 替换都不改它）。输入框清空时「= 清除」还是
   *  「= 什么都没改」只能按它判：`hasKey` 是显示态，清过一次之后就不再是盘上事实（P2-5 r3）。 */
  keyWasSet: boolean;
  keyEdit: DraftKeyEdit | null;
  /** 模型清单草稿（含未声明字段与会被丢弃的坏行）。 */
  models: DraftModelRow[];
  /** `null` = 未编辑（patch 不带 models）；数组 = 整表替换。 */
  modelsEdit: DraftModelRow[] | null;
  baseUrlPresent: boolean;
  baseUrlValue: string;
  baseUrlEffective: string | null;
  baseUrlEdit: DraftFieldEdit<string> | null;
  wirePresent: boolean;
  wireRawText: string | null;
  wireEffective: WireApi;
  wireValue: WireApi;
  wireEdit: DraftFieldEdit<WireApi> | null;
  presetCapability: DraftPresetCapability | null;
  /** 仅 `added` 有意义：加入草稿前的 active 值（撤销这次新增时恢复它，P1-1 r1）。 */
  activeBeforeAdd: string | null;
  /** 后端拒绝这条新增的 id 时的错误（挂在条目自己的 id 输入上，不丢已填字段，P1-1 r1）。 */
  idError: string | null;
}

export interface DraftPresetCapability {
  officialBaseUrl: string | null;
  supportedWires: WireApi[];
  defaultWire: WireApi;
  requiresApiKey: boolean;
}

export interface DraftAddForm {
  id: string;
  preset: ProviderPreset;
  error: string | null;
}

export interface DraftDeleteForm {
  /** 被删条目在 `draft.providers` 里的**草稿下标**——删除计划的唯一身份。id 可以被复制（新增撞上
   *  已有 id 被后端拒绝时，草稿里同时有一条已保存条目和一条 `added` 条目同 id），按 id 反查会
   *  稳定命中前面那条已保存条目：用户在新增条目上点「删除…」会误删既有配置（P1-1 r2）。 */
  index: number;
  activeAfter: string;
  sessionAfter: string;
  attachmentAfter: string;
  reviewAfter: string;
}

export interface DraftAutomationFlag {
  value: boolean;
  explicit: boolean;
}

export interface DraftNamingTarget {
  provider: string | null;
  model: string | null;
}

export type DraftWebOriginEdit =
  | { kind: "add"; value: string }
  | { kind: "remove"; value: string }
  | { kind: "clear" };

export interface DraftWebTavilyKey {
  /** 草稿里的编辑意图；null = 本笔不改 Key。语义与 provider Key 同口径（空串 = 清除）。 */
  edited: DraftKeyEdit | null;
  /** 快照事实：盘上是否已有 Key（决定空输入是「清除」还是「什么都不改」）。 */
  wasSet: boolean;
  hint: string | null;
}

export interface DraftWebAccess {
  enabled: DraftAutomationFlag;
  approval: { value: WebApproval; explicit: boolean };
  backend: { value: WebBackend; explicit: boolean };
  tavilyKey: DraftWebTavilyKey;
  origins: string[];
  originEdit: DraftWebOriginEdit | null;
}

export interface Draft {
  providers: DraftProvider[];
  active: string | null;
  activeTouched: boolean;
  /** `active` / 两个命名目标各自的**持有者条目**（草稿对象身份，不是 id 字面）。id 可以被多条草稿
   *  复用（两笔未落盘的同 id 新增），改名与删除都必须按持有者改引用：「存在另一个同 id 条目」
   *  推不出归属（P1-2 r3）。`null` = 引用指向盘上 / 列表外的值（`mock`、悬空 id）或没有引用。 */
  activeOwner: DraftProvider | null;
  namingOwner: Record<NamingKind, DraftProvider | null>;
  reviewOwner: DraftProvider | null;
  automation: Record<AutomationKey, DraftAutomationFlag>;
  naming: Record<NamingKind, DraftNamingTarget>;
  namingTouched: Record<NamingKind, { provider: boolean; model: boolean }>;
  /** 审查模型目标：与命名目标同形的两个覆盖键 + 编辑标记。 */
  review: DraftNamingTarget;
  reviewTouched: { provider: boolean; model: boolean };
  web: DraftWebAccess;
  selection: string | null;
  /** 表单正在编辑的 provider 的**草稿下标**（id 可能重复：新增撞已有 id 时两条草稿同 id，
   *  按 id 查会稳定命中第一条，P1-1 r1 实测）。`null` = 按 `selection` 反查。 */
  focusedIndex: number | null;
  add: DraftAddForm | null;
  remove: DraftDeleteForm | null;
  /** 页级「还原此页默认」已把全部条目字段标为删键。 */
  pageReset: boolean;
  /** 打开（或上次保存成功）时的快照读数：开关 / 命名目标 / active 的「显式 vs 默认」比较基准。
   *  没有它，一份本来就显式写了开关的配置一打开就是「有未保存的修改」。 */
  baseline: {
    active: string | null;
    automation: Record<AutomationKey, DraftAutomationFlag>;
    naming: Record<NamingKind, DraftNamingTarget>;
    review: DraftNamingTarget;
    web: {
      enabled: DraftAutomationFlag;
      approval: { value: WebApproval; explicit: boolean };
      backend: { value: WebBackend; explicit: boolean };
    };
  };
}

export const AUTOMATION_KEYS: readonly AutomationKey[] = [
  "auto_compact",
  "session_naming",
  "attachment_naming",
  "subagents",
];

const NAMING_KINDS: readonly NamingKind[] = ["session", "attachment"];

const DEFAULT_PRESET_FOR_ADD: ProviderPreset = "kimi";

function capabilityOf(snapshot: SettingsSnapshot, preset: ProviderPreset | null): DraftPresetCapability | null {
  const cap =
    preset === null ? undefined : snapshot.capabilities.presets.find((item) => item.preset === preset);
  if (cap === undefined) return null;
  return {
    officialBaseUrl: cap.official_base_url,
    supportedWires: [...cap.supported_wire_apis],
    defaultWire: cap.default_wire_api,
    requiresApiKey: cap.requires_api_key,
  };
}

/** 模型行的装载期诊断文案（视图层唯一入口，M865）：`ModelDraft.diagnostics` 只有 Rust 的
 *  message，code 在**同一个快照**的 `diagnostics` 里按同一条键路径
 *  （`harness.providers.<id>.models[<i>]` 及其后代）——与 Rust `model_drafts` 的归属规则同源。
 *  条数对齐时逐条按 code 取文案表（`errorText`，未登记的 code 自动回落 message）；对齐不上
 *  （后端换了清单口径 / 单测只给 message）时整行回落原 message：宁可少译，不丢诊断。 */
export function localizeModelNotes(
  snapshot: SettingsSnapshot | null,
  providerId: string,
  index: number,
  notes: readonly string[],
): readonly string[] {
  if (snapshot === null || notes.length === 0) return notes;
  const prefix = `harness.providers.${providerId}.models[${index}]`;
  const entries = snapshot.diagnostics.filter(
    (entry) => entry.path === prefix || (entry.path !== null && entry.path.startsWith(`${prefix}.`)),
  );
  if (entries.length !== notes.length) return notes;
  return entries.map((entry) => errorText(entry));
}

/** 文件状态横幅里的一档（`SettingsFileState` 的 Invalid 变体）。 */
export type FileInvalidState = Extract<SettingsFileState, { state: "invalid" }>;

/** 文件状态横幅的**原因**文本（M866）：`message` 是诊断日志内容与未知 code 的兜底，可能含
 *  `os error` / parser 内部串——按 `code` 取文案表后才上屏（`errorText` 的唯一取值口）。
 *  未登记的 code 回落 message（与 M865 的诊断同口径：宁可显示后端原文，也不显示空白或裸 code）。 */
export function fileInvalidReason(
  file: FileInvalidState,
  lang: Language = currentLanguage(),
): string {
  return errorText(file, lang);
}

/** 文件状态横幅的正文：有行号时套 D850——行号是结构化读数（不是后端串），由模板承担；
 *  原因句本身不含行号 / 文件路径 / 内部错误串。 */
export function fileInvalidBody(
  file: FileInvalidState,
  lang: Language = currentLanguage(),
): string {
  const reason = fileInvalidReason(file, lang);
  return file.line === null ? reason : t(C.fileInvalidLine, { line: file.line, reason }, lang);
}

/** 快照 → 草稿（打开面板 / 保存成功 / 重新载入后的唯一入口）。 */
export function createDraft(snapshot: SettingsSnapshot): Draft {
  const providers: DraftProvider[] = snapshot.providers.map((provider) => ({
    id: provider.id,
    preset: provider.preset,
    rawPreset: provider.raw_preset,
    ignored: provider.status === "invalid",
    added: false,
    removed: false,
    status: provider.status,
    configured: provider.configured,
    references: provider.references,
    effectiveModel: provider.model,
    hasKey: provider.api_key.state === "set",
    keyHint: provider.api_key.state === "set" ? provider.api_key.hint : null,
    keyWasSet: provider.api_key.state === "set",
    keyEdit: null,
    models: provider.models.map((model) => ({
      id: model.id,
      effort: model.effort,
      vision: model.vision,
      json_object: model.json_object,
      window: model.window === null ? null : Number(model.window),
      notes: model.diagnostics,
      valid: model.valid,
    })),
    modelsEdit: null,
    baseUrlPresent: provider.base_url.kind === "present",
    baseUrlValue: provider.base_url.kind === "present" ? provider.base_url.value : "",
    baseUrlEffective: provider.effective.base_url,
    baseUrlEdit: null,
    wirePresent: provider.wire_api.kind === "present",
    wireRawText: provider.wire_api.kind === "present" ? provider.wire_api.value.text : null,
    wireEffective: provider.effective.wire_api,
    wireValue: provider.effective.wire_api,
    wireEdit: null,
    presetCapability: capabilityOf(snapshot, provider.preset),
    activeBeforeAdd: null,
    idError: null,
  }));
  // 快照里的引用只可能指向已保存条目（或列表外的 `mock` / 悬空 id → 无持有者）。
  const ownerOf = (id: string | null): DraftProvider | null =>
    id === null ? null : (providers.find((item) => item.id === id) ?? null);
  return {
    providers,
    active: snapshot.active,
    activeOwner: ownerOf(snapshot.active),
    namingOwner: {
      session: ownerOf(snapshot.naming.session.override_provider),
      attachment: ownerOf(snapshot.naming.attachment.override_provider),
    },
    reviewOwner: ownerOf(snapshot.review.override_provider),
    activeTouched: false,
    automation: {
      auto_compact: { ...snapshot.automation.auto_compact },
      session_naming: { ...snapshot.automation.session_naming },
      attachment_naming: { ...snapshot.automation.attachment_naming },
      subagents: { ...snapshot.automation.subagents },
    },
    naming: {
      session: {
        provider: snapshot.naming.session.override_provider,
        model: snapshot.naming.session.override_model,
      },
      attachment: {
        provider: snapshot.naming.attachment.override_provider,
        model: snapshot.naming.attachment.override_model,
      },
    },
    namingTouched: {
      session: { provider: false, model: false },
      attachment: { provider: false, model: false },
    },
    review: {
      provider: snapshot.review.override_provider,
      model: snapshot.review.override_model,
    },
    reviewTouched: { provider: false, model: false },
    web: {
      enabled: {
        value: snapshot.web_access.effective.enabled,
        explicit: snapshot.web_access.enabled.kind === "present",
      },
      approval: {
        value: snapshot.web_access.effective.approval,
        explicit: snapshot.web_access.approval.kind === "present",
      },
      backend: {
        value: snapshot.web_access.effective.backend,
        explicit: snapshot.web_access.backend.kind === "present",
      },
      tavilyKey: {
        edited: null,
        wasSet: snapshot.web_access.tavily_key.state === "set",
        hint: snapshot.web_access.tavily_key.state === "set" ? snapshot.web_access.tavily_key.hint : null,
      },
      origins: [...snapshot.web_access.origins],
      originEdit: null,
    },
    selection: defaultSelection(snapshot.providers),
    focusedIndex: null,
    add: null,
    remove: null,
    pageReset: false,
    baseline: {
      active: snapshot.active,
      automation: {
        auto_compact: { ...snapshot.automation.auto_compact },
        session_naming: { ...snapshot.automation.session_naming },
        attachment_naming: { ...snapshot.automation.attachment_naming },
        subagents: { ...snapshot.automation.subagents },
      },
      naming: {
        session: {
          provider: snapshot.naming.session.override_provider,
          model: snapshot.naming.session.override_model,
        },
        attachment: {
          provider: snapshot.naming.attachment.override_provider,
          model: snapshot.naming.attachment.override_model,
        },
      },
      review: {
        provider: snapshot.review.override_provider,
        model: snapshot.review.override_model,
      },
      web: {
        enabled: {
          value: snapshot.web_access.effective.enabled,
          explicit: snapshot.web_access.enabled.kind === "present",
        },
        approval: {
          value: snapshot.web_access.effective.approval,
          explicit: snapshot.web_access.approval.kind === "present",
        },
        backend: {
          value: snapshot.web_access.effective.backend,
          explicit: snapshot.web_access.backend.kind === "present",
        },
      },
    },
  };
}

/** 默认选中项：provider 列表首项（规范顺序由后端给），空清单 = null。 */
export function defaultSelection(providers: readonly { id: string }[]): string | null {
  return providers.length > 0 ? providers[0]!.id : null;
}

export function findProvider(draft: Draft, id: string | null): DraftProvider | null {
  return id === null ? null : (draft.providers.find((provider) => provider.id === id) ?? null);
}

/** 列表可见的 provider：装载期被忽略的条目**保留**（可见、只能删除），已删的不再出现。 */
export function visibleProviders(draft: Draft): DraftProvider[] {
  return draft.providers.filter((provider) => !provider.removed);
}

/** 可替代候选（**已保存条目**的删除）：合法、非 mock、未被装载期忽略、未被本笔删除（与 Rust
 *  §4.2 同口径，只用于删除确认的选项渲染；后端在锁内重新计算）。按 **id** 排除：后端就是按 id
 *  删这一条，同 id 的条目不能被当成替代目标（那等于把 active 指回正在删除的 id）。 */
export function deleteCandidates(draft: Draft, exclude: string): string[] {
  return uniqueIds(
    draft.providers
      .filter((provider) => provider.id !== exclude && !provider.removed && !provider.ignored)
      .map((provider) => provider.id),
  );
}

/** 删除确认真正的候选清单：**未落盘的条目只排除它自己**——同 id 的幸存新增是合法替代目标
 *  （它没进过文件、保存后就是这个 id 的实体）。按 id 排除会把整组同 id 一起丢掉，删掉当前的
 *  那笔之后 active 只能回落到 `mock`、patch 里也不会带 `active_provider`（P1-1 r4）。 */
export function replacementCandidates(draft: Draft, provider: DraftProvider): string[] {
  if (!provider.added) return deleteCandidates(draft, provider.id);
  return uniqueIds(
    draft.providers
      .filter((item) => item !== provider && !item.removed && !item.ignored)
      .map((item) => item.id),
  );
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

/** 把「当前使用」切给某一条草稿（`id` 与**持有者**一起写）：同 id 的另一条不能被当成同一个引用
 *  （P1-2 r3）。UI 的「设为当前使用」与测试都走这里。 */
export function setActiveDraft(draft: Draft, provider: DraftProvider): void {
  draft.active = provider.id;
  draft.activeOwner = provider;
  draft.activeTouched = true;
}

/** provider 的生效模型（草稿态）：显式 `providers.<id>.model` 优先（不在清单也保留），
 *  否则清单首项，否则空串（design §9.1）。 */
export function draftEffectiveModel(
  provider: DraftProvider,
  options: { validOnly?: boolean } = {},
): string {
  const explicit = provider.effectiveModel.trim();
  if (explicit !== "") return explicit;
  return (
    provider.models
      .filter((row) => options.validOnly !== true || row.valid !== false)
      .map((row) => row.id.trim())
      .find((id) => id !== "") ?? ""
  );
}

export function draftProviderDirty(provider: DraftProvider): boolean {
  return (
    provider.keyEdit !== null ||
    provider.modelsEdit !== null ||
    provider.baseUrlEdit !== null ||
    provider.wireEdit !== null
  );
}

/** Wire 方言是否支持 JSON 模式（契约：仅 Responses / ChatCompletions；与 Rust
 *  WireApi::supports_json_object 同源。前端只做渲染禁用，不另做校验）。 */
export function wireSupportsJsonObject(wire: WireApi): boolean {
  return wire === "responses" || wire === "chat_completions";
}

/** 去尾斜杠（与 isCustomBase 的端点归一化同口径）。 */
function trimTrailingSlash(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

/** 草稿当前生效的 Base URL（端点是否改变的判据）：显式值优先，否则预设官方地址；
 *  与保存基线都按「trim + 去尾斜杠」归一化后比较（契约「基于有效值比较」）。 */
function draftEffectiveBaseUrl(provider: DraftProvider): string {
  const value = trimTrailingSlash(provider.baseUrlValue.trim());
  if (value !== "") return value;
  return trimTrailingSlash((provider.presetCapability?.officialBaseUrl ?? "").trim());
}

/** 保存时的有效 Base URL（快照事实，草稿编辑不改它）。 */
function savedEffectiveBaseUrl(provider: DraftProvider): string {
  return trimTrailingSlash((provider.baseUrlEffective ?? "").trim());
}

/** 端点（Base URL）或协议（Wire）相对保存基线是否已改变。新 provider 没有基线，不受限。 */
export function endpointOrProtocolChanged(provider: DraftProvider): boolean {
  if (provider.added) return false;
  return (
    provider.wireValue !== provider.wireEffective ||
    draftEffectiveBaseUrl(provider) !== savedEffectiveBaseUrl(provider)
  );
}

/** 模型 JSON 模式的渲染闸门：unsupported = 当前协议不支持（禁选 + 提示）；stale =
 *  端点/协议已改变、旧 JSON 授权失效（禁选 + 提示，须先保存再重选）；ok = 正常可编辑。 */
export type JsonObjectGate = "ok" | "unsupported" | "stale";

export function jsonObjectGate(provider: DraftProvider): JsonObjectGate {
  if (!wireSupportsJsonObject(provider.wireValue)) return "unsupported";
  if (endpointOrProtocolChanged(provider)) return "stale";
  return "ok";
}

/** 输入框内容 → Key 的草稿编辑意图。空串的含义取决于**盘上**是否有 Key：有 ⇒ 清除（删键），
 *  没有 ⇒ 什么都不改。判据用 `keyWasSet`（快照事实）而不是 `hasKey`（显示态）——
 *  「清除 → 输入替换值 → 再清空」这条链里 `hasKey` 早就是 false 了，按它判会把清除意图丢掉，
 *  界面说「未配置」而盘上原 Key 留着（P2-5 r3）。 */
export function keyEditForInput(provider: DraftProvider, value: string): DraftKeyEdit | null {
  if (value !== "") return { kind: "replace", value };
  return provider.keyWasSet ? { kind: "clear", value: "" } : null;
}

/** 草稿是否有未保存的修改（保存钮启用 / 关闭两步确认的判据）。 */
export function draftIsDirty(draft: Draft): boolean {
  if (draft.pageReset) return true;
  if (draft.providers.some((provider) => provider.added || provider.removed || draftProviderDirty(provider))) {
    return true;
  }
  if (draft.activeTouched) return true;
  if (AUTOMATION_KEYS.some((key) => automationTouched(draft, key))) return true;
  if (webAccessTouched(draft)) return true;
  if (draft.reviewTouched.provider || draft.reviewTouched.model) return true;
  return NAMING_KINDS.some((kind) => draft.namingTouched[kind].provider || draft.namingTouched[kind].model);
}

/** 与基线比：该开关是否会被写进 patch（显式状态或值任一变化）。 */
export function automationTouched(draft: Draft, key: AutomationKey): boolean {
  const flag = draft.automation[key];
  const base = draft.baseline.automation[key];
  if (flag.explicit !== base.explicit) return true;
  return flag.explicit && flag.value !== base.value;
}

function webFieldTouched<T>(value: T, explicit: boolean, baseline: { value: T; explicit: boolean }): boolean {
  if (explicit !== baseline.explicit) return true;
  return explicit && value !== baseline.value;
}

function webAccessTouched(draft: Draft): boolean {
  return (
    webFieldTouched(draft.web.enabled.value, draft.web.enabled.explicit, draft.baseline.web.enabled) ||
    webFieldTouched(draft.web.approval.value, draft.web.approval.explicit, draft.baseline.web.approval) ||
    webFieldTouched(draft.web.backend.value, draft.web.backend.explicit, draft.baseline.web.backend) ||
    draft.web.tavilyKey.edited !== null ||
    draft.web.originEdit !== null
  );
}

export function setWebEnabledDraft(draft: Draft, value: boolean): void {
  draft.web.enabled = { value, explicit: true };
}

export function setWebApprovalDraft(draft: Draft, value: WebApproval): void {
  draft.web.approval = { value, explicit: true };
}

export function setWebBackendDraft(draft: Draft, value: WebBackend): void {
  draft.web.backend = { value, explicit: true };
}

/** 输入框内容 → Tavily Key 的草稿编辑意图。空串的含义取决于**盘上**是否有 Key：
 *  有 ⇒ 清除（删键），没有 ⇒ 什么都不改（与 provider Key 的 keyEditForInput 同口径）。 */
export function setWebTavilyKeyDraft(draft: Draft, value: string): void {
  if (value !== "") {
    draft.web.tavilyKey.edited = { kind: "replace", value };
  } else if (draft.web.tavilyKey.wasSet) {
    draft.web.tavilyKey.edited = { kind: "clear", value: "" };
  } else {
    draft.web.tavilyKey.edited = null;
  }
}

export function clearWebTavilyKeyDraft(draft: Draft): void {
  draft.web.tavilyKey.edited = { kind: "clear", value: "" };
}

export function addWebOriginDraft(draft: Draft, value: string): void {
  const origin = value.trim();
  if (origin === "") return;
  draft.web.originEdit = { kind: "add", value: origin };
}

export function removeWebOriginDraft(draft: Draft, value: string): void {
  draft.web.originEdit = { kind: "remove", value };
}

export function clearWebOriginsDraft(draft: Draft): void {
  draft.web.originEdit = { kind: "clear" };
}

export type WebProviderDestination = { kind: "provider"; id: string } | { kind: "add_deepseek" };

export function webProviderDestination(draft: Draft, snapshot: SettingsSnapshot): WebProviderDestination {
  const resolved = snapshot.web_access.provider.provider_id;
  const actual = resolved === null ? null : findProvider(draft, resolved);
  if (actual !== null && !actual.removed) return { kind: "provider", id: actual.id };
  const deepseek = draft.providers.find((provider) => provider.preset === "deepseek" && !provider.removed);
  return deepseek === undefined ? { kind: "add_deepseek" } : { kind: "provider", id: deepseek.id };
}

function buildWebAccess(draft: Draft): WebAccessPatch | undefined {
  if (!draft.pageReset && !webAccessTouched(draft)) return undefined;
  const patch: WebAccessPatch = {};
  const enabledTouched = webFieldTouched(
    draft.web.enabled.value,
    draft.web.enabled.explicit,
    draft.baseline.web.enabled,
  );
  const approvalTouched = webFieldTouched(
    draft.web.approval.value,
    draft.web.approval.explicit,
    draft.baseline.web.approval,
  );
  const backendTouched = webFieldTouched(
    draft.web.backend.value,
    draft.web.backend.explicit,
    draft.baseline.web.backend,
  );
  if (draft.pageReset || enabledTouched) {
    patch.enabled = draft.web.enabled.explicit
      ? { kind: "set", value: draft.web.enabled.value }
      : { kind: "reset" };
  }
  if (draft.pageReset || approvalTouched) {
    patch.approval = draft.web.approval.explicit
      ? { kind: "set", value: draft.web.approval.value }
      : { kind: "reset" };
  }
  if (draft.pageReset || backendTouched) {
    patch.backend = draft.web.backend.explicit
      ? { kind: "set", value: draft.web.backend.value }
      : { kind: "reset" };
  }
  // 页级还原删键（含 Tavily Key）；否则只带本笔真实编辑意图。
  const tavilyKey = draft.pageReset
    ? { kind: "clear" as const }
    : draft.web.tavilyKey.edited === null
      ? null
      : draft.web.tavilyKey.edited.kind === "clear"
        ? { kind: "clear" as const }
        : { kind: "replace" as const, value: draft.web.tavilyKey.edited.value };
  if (tavilyKey !== null) patch.tavily_api_key = tavilyKey;
  const origin = draft.web.originEdit;
  if (origin?.kind === "add") patch.add_origin = origin.value;
  if (origin?.kind === "remove") patch.remove_origin = origin.value;
  if (origin?.kind === "clear") patch.clear_origins = true;
  return patch;
}

function automationEdit(draft: Draft, key: AutomationKey): FieldEdit<boolean> | undefined {
  if (!automationTouched(draft, key)) return undefined;
  const flag = draft.automation[key];
  return flag.explicit ? { kind: "set", value: flag.value } : { kind: "reset" };
}

function providerUpdate(provider: DraftProvider): ProviderEdit | null {
  // `added` 也允许：`Add` 只带 id + preset（design §6.1），用户在同一份草稿里继续填的
  // Key / 模型 / Base URL 必须作为同一笔 patch 的 `Update` 跟上（后端顺序是先 Add 后 Update），
  // 否则「添加后填完保存」会静默丢掉刚填的内容。
  if (provider.ignored || provider.removed) return null;
  const edit: Extract<ProviderEdit, { action: "update" }> = { action: "update", id: provider.id };
  let touched = false;
  if (provider.keyEdit !== null) {
    edit.api_key =
      provider.keyEdit.kind === "clear"
        ? { kind: "clear" }
        : { kind: "replace", value: provider.keyEdit.value };
    touched = true;
  }
  // 模型清单：用户编辑过 → modelsEdit；端点/协议改变且有 JSON 能力待清 → 当前草稿清单
  // （json_object 强制清 false，旧授权不随旧端点/协议残留；前端 patch 恒带 bool）。
  const jsonGated = jsonObjectGate(provider) !== "ok";
  const modelsPatch =
    provider.modelsEdit ??
    (jsonGated && provider.models.some((row) => row.json_object === true) ? provider.models : null);
  if (modelsPatch !== null) {
    edit.models = modelsPatch.map((row) => ({
      id: row.id.trim(),
      effort: row.effort === true,
      vision: row.vision === true,
      json_object: row.json_object === true && !jsonGated,
      // ts-rs 把 u64 导出成 bigint，IPC 载荷是 JSON 数字；边界处按数字发送。
      window: Math.trunc(row.window ?? 0) as unknown as bigint,
    })) satisfies ModelInput[];
    touched = true;
  }
  if (provider.baseUrlEdit !== null) {
    edit.base_url =
      provider.baseUrlEdit.kind === "reset"
        ? { kind: "reset" }
        : { kind: "set", value: provider.baseUrlEdit.value.trim() };
    touched = true;
  }
  if (provider.wireEdit !== null) {
    edit.wire_api =
      provider.wireEdit.kind === "reset" ? { kind: "reset" } : { kind: "set", value: provider.wireEdit.value };
    touched = true;
  }
  return touched ? edit : null;
}

/** 当前**草稿**的引用面（P1-3 r1）：删除保护块与删除计划的默认值都必须看用户此刻的 active /
 *  命名选择，而不是打开面板时的快照（用户可能先切了 active / 命名目标再删）。
 *  **只用于显示与确认默认值**：保存时 delete 编辑要补的替代目标按盘上引用面判（见
 *  `fileReferences`）——确认删除会先把草稿的引用改到替代项，按这里判会丢掉编辑字段。 */
export function draftReferences(draft: Draft, id: string): ProviderReferences {
  return {
    active: draft.active === id,
    session_naming: draft.naming.session.provider === id,
    attachment_naming: draft.naming.attachment.provider === id,
    review: draft.review.provider === id,
  };
}

/** 删除编辑要补的替代目标按**盘上**的引用面给（`baseline` = 打开面板 / 上次保存成功时的快照；
 *  保存走 revision CAS，文件不会在打开后被改掉而这里仍按旧值算）。不能用当前草稿：确认删除时
 *  `applyDraftDelete` 已经把 draft.active / 命名目标改到替代项，再按草稿判会让「删的正是当前
 *  使用项」这条编辑丢掉 `active_after`，后端锁内仍看到文件里的旧引用而整笔拒绝（M811；命名
 *  引用同形态，delete 编辑会丢掉重定向）。替代目标本身取自**最终草稿**：链式删除时中间项也在
 *  本笔删除清单里、不能当替代目标，最终落点才是最后的幸存项。 */
function fileReferences(draft: Draft, id: string): ProviderReferences {
  return {
    active: draft.baseline.active === id,
    session_naming: draft.baseline.naming.session.provider === id,
    attachment_naming: draft.baseline.naming.attachment.provider === id,
    review: draft.baseline.review.provider === id,
  };
}

function providerDelete(provider: DraftProvider, draft: Draft): ProviderEdit {
  const candidates = deleteCandidates(draft, provider.id);
  const refs = fileReferences(draft, provider.id);
  const edit: Extract<ProviderEdit, { action: "delete" }> = { action: "delete", id: provider.id };
  if (refs.active) {
    // 页级「还原此页默认」会把 active 清成 null（它随后用 active_provider 的 Reset 删键），
    // 但删除本身仍需要一个合法替代目标才能过删保护——回落到候选首项。
    const target = candidates.includes(draft.active ?? "") ? draft.active : (candidates[0] ?? null);
    if (target !== null) edit.active_after = target;
  }
  if (refs.session_naming) {
    edit.session_naming_after = retargetOf(draft.naming.session.provider ?? "follow", candidates);
  }
  if (refs.attachment_naming) {
    edit.attachment_naming_after = retargetOf(draft.naming.attachment.provider ?? "follow", candidates);
  }
  if (refs.review) {
    edit.review_after = retargetOf(draft.review.provider ?? "follow", candidates);
  }
  return edit;
}

function retargetOf(value: string, candidates: readonly string[]): NamingRetarget {
  return value !== "follow" && candidates.includes(value)
    ? { kind: "provider", value }
    : { kind: "follow_active" };
}

/** provider 编辑序列 + 每条 `Add` 在 `patch.providers` 里的下标（P1-1 r1：后端拒绝 Add 时
 *  错误路径是 `providers[<patch 下标>].id`，必须能定位到**具体哪一条**草稿新增）。 */
export interface ProviderEditsPlan {
  edits: ProviderEdit[];
  /** 每条 `Add` 的位置：`index` = `patch.providers` 下标，`providerIndex` = 草稿 providers 下标。
   *  用**草稿下标**而不是 id 关联——草稿里可能出现同 id 的两条（新增撞已有 id 时），按 id 查
   *  会命中错的那一条（r1 P1-1 实测）。 */
  adds: Array<{ index: number; providerIndex: number; id: string }>;
}

export function planProviderEdits(draft: Draft): ProviderEditsPlan {
  const edits: ProviderEdit[] = [];
  const adds: ProviderEditsPlan["adds"] = [];
  draft.providers.forEach((provider, providerIndex) => {
    if (provider.removed) {
      // 从未落盘的新增项被删掉 = 草稿里的一次撤销，不是文件的 delete（后端会报 not_found）。
      if (!provider.added) edits.push(providerDelete(provider, draft));
      return;
    }
    if (provider.added) {
      if (provider.preset !== null) {
        adds.push({ index: edits.length, providerIndex, id: provider.id });
        edits.push({ action: "add", id: provider.id, preset: provider.preset });
        const edit = providerUpdate(provider);
        if (edit !== null) edits.push(edit);
      }
      return;
    }
    const update = providerUpdate(provider);
    if (update !== null) edits.push(update);
  });
  return { edits, adds };
}

/** 草稿 + revision → 一笔强类型 patch（design §6）。`baseRevision` 是 CAS 基准：正常保存用
 *  快照里的 revision；「仍然保存」用冲突返回的新 revision 重新应用同一批意图。 */
export function buildPatch(draft: Draft, snapshot: SettingsSnapshot, baseRevision: string): SettingsPatch {
  const { edits: providers } = planProviderEdits(draft);
  const patch: SettingsPatch = {
    base_revision: baseRevision,
    providers,
    automation: buildAutomation(draft, snapshot),
  };

  if (draft.activeTouched || draft.active !== draft.baseline.active) {
    patch.active_provider = draft.active === null ? { kind: "reset" } : { kind: "set", value: draft.active };
  }

  const naming = buildNaming(draft);
  if (naming !== undefined) patch.naming = naming;
  const review = buildTargetEdit(draft, "review");
  if (review !== undefined) patch.review = review;
  const webAccess = buildWebAccess(draft);
  if (webAccess !== undefined) patch.web_access = webAccess;
  return patch;
}

function buildAutomation(draft: Draft, snapshot: SettingsSnapshot): AutomationPatch {
  void snapshot;
  const patch: AutomationPatch = {};
  for (const key of AUTOMATION_KEYS) {
    const edit = automationEdit(draft, key);
    if (edit !== undefined) patch[key] = edit;
  }
  return patch;
}

function buildNaming(draft: Draft): SettingsPatch["naming"] {
  const session = buildTargetEdit(draft, "session");
  const attachment = buildTargetEdit(draft, "attachment");
  if (session === undefined && attachment === undefined) return undefined;
  return { session, attachment };
}

export function targetOf(draft: Draft, kind: TargetKind): DraftNamingTarget {
  return kind === "review" ? draft.review : draft.naming[kind];
}

export function targetTouchedOf(
  draft: Draft,
  kind: TargetKind,
): { provider: boolean; model: boolean } {
  return kind === "review" ? draft.reviewTouched : draft.namingTouched[kind];
}

function targetBaselineOf(draft: Draft, kind: TargetKind): DraftNamingTarget {
  return kind === "review" ? draft.baseline.review : draft.baseline.naming[kind];
}

function buildTargetEdit(draft: Draft, kind: TargetKind): NamingEdit | undefined {
  const touched = targetTouchedOf(draft, kind);
  if (!touched.provider && !touched.model) return undefined;
  const target = targetOf(draft, kind);
  const base = targetBaselineOf(draft, kind);
  const edit: NamingEdit = {};
  if (touched.provider) {
    edit.provider = target.provider === null ? { kind: "reset" } : { kind: "set", value: target.provider };
  }
  // 换 provider 时模型覆盖由后端清除（design §6「provider 先、model 后」）；只有草稿里的
  // model 选择**与基线不同**时才带 model 键——「清回默认」只在基线确实有覆盖时才是删键，
  // 否则是一条无消费者的冗余 Reset。
  if (touched.model && target.model !== base.model) {
    edit.model = target.model === null ? { kind: "reset" } : { kind: "set", value: target.model };
  }
  if (edit.provider === undefined && edit.model === undefined) return undefined;
  return edit;
}

// ---------------------------------------------------------------------------
// 草稿操作（纯函数；视图只调用它们，测试直接驱动）
// ---------------------------------------------------------------------------

/** 在草稿里新增一个 provider（添加表单确认后的唯一入口）。第一个 provider 自动成为当前使用
 *  （design §4.4：否则「添加成功但还不能用，得再去找 chip」）。 */
export function addProviderDraft(
  draft: Draft,
  id: string,
  preset: ProviderPreset,
  capability: DraftPresetCapability | null,
): DraftProvider {
  const provider: DraftProvider = {
    id,
    preset,
    rawPreset: preset,
    ignored: false,
    added: true,
    removed: false,
    // 显示用状态：新条目的真实状态由后端在保存后的快照里给（这里只求列表徽标不撒谎）。
    status: preset === "generic" ? "missing_base_url" : "missing_api_key",
    configured: false,
    references: { active: false, session_naming: false, attachment_naming: false, review: false },
    effectiveModel: "",
    hasKey: false,
    keyHint: null,
    keyWasSet: false,
    keyEdit: null,
    models: [],
    modelsEdit: null,
    baseUrlPresent: false,
    baseUrlValue: "",
    baseUrlEffective: null,
    baseUrlEdit: null,
    wirePresent: false,
    wireRawText: null,
    wireEffective: capability?.defaultWire ?? "responses",
    wireValue: capability?.defaultWire ?? "responses",
    wireEdit: null,
    presetCapability: capability,
    activeBeforeAdd: null,
    idError: null,
  };
  provider.activeBeforeAdd = draft.active;
  draft.providers.push(provider);
  draft.focusedIndex = draft.providers.length - 1;
  draft.selection = id;
  // 当前使用项**不可用**（没有 / 指向列表外的 id——典型是只剩 mock 的配置：mock 不呈现、
  // 也不该被缺省选中）时，新增的这条同一笔成为当前使用，否则用户体验是「添加成功但还不能用，
  // 得再去找 chip」（design §4.4）。
  const activeListed =
    draft.active !== null &&
    draft.providers.some((item) => item.id === draft.active && !item.removed && !item.ignored);
  if (!activeListed) {
    draft.active = id;
    draft.activeOwner = provider;
    draft.activeTouched = true;
  }
  return provider;
}

/** 按 id 字面寻址时「这个 id 的实体」是哪一条：**已保存条目优先**（它在盘上，后端解析的就是它），
 *  否则取第一条未删的草稿条目。用户在选择器里选的引用与删除计划给的替代目标都按这条落到具体
 *  条目上（引用持有者的初始值 / 重定向后的新持有者）。 */
export function referenceOwner(draft: Draft, id: string | null): DraftProvider | null {
  if (id === null) return null;
  const holders = draft.providers.filter((provider) => provider.id === id && !provider.removed);
  return holders.find((provider) => !provider.added) ?? holders[0] ?? null;
}

/** 给「尚未落盘的新增项」改 id（新增被后端按 id 拒绝后，用户就地改正）。
 *
 *  引用是否跟着改名只看**持有者身份**（`activeOwner` / `namingOwner`）：这条草稿是不是该引用的
 *  持有者。按 id 字面推（「有别的同 id 条目 ⇒ 引用属于它」）会在两笔同 id 未落盘新增上把引用
 *  静默转给另一条（P1-2 r3）——第一笔取了 active、用户也可能把它选成命名目标。 */
export function renameDraftProviderId(draft: Draft, provider: DraftProvider, next: string): void {
  const previous = provider.id;
  if (next === previous) return;
  provider.id = next;
  for (const kind of NAMING_KINDS) {
    if (draft.namingOwner[kind] === provider) {
      draft.naming[kind].provider = next;
      draft.namingTouched[kind].provider = true;
    }
  }
  if (draft.reviewOwner === provider) {
    draft.review.provider = next;
    draft.reviewTouched.provider = true;
  }
  if (draft.activeOwner === provider) {
    draft.active = next;
    draft.activeTouched = next !== draft.baseline.active;
  }
  // 选中态只是「哪一行高亮」，不是配置语义：焦点确实在这条草稿上（或它没有同 id 邻居）时跟着改。
  if (draft.selection === previous) {
    const focused = draft.focusedIndex === null ? null : (draft.providers[draft.focusedIndex] ?? null);
    const hasNeighbour = draft.providers.some(
      (item) => item !== provider && !item.removed && item.id === previous,
    );
    if (focused === provider || (focused === null && !hasNeighbour)) draft.selection = next;
  }
}

/** 这个条目的引用面（按**持有者身份**判，不按 id 字面）：同 id 的其它草稿条目可能有自己的引用，
 *  两者不能互相顶替（P1-2 r3）。删除确认的三块说明与删除计划都读它。 */
function ownedReferences(draft: Draft, provider: DraftProvider): ProviderReferences {
  return {
    active: draft.activeOwner === provider,
    session_naming: draft.namingOwner.session === provider,
    attachment_naming: draft.namingOwner.attachment === provider,
    review: draft.reviewOwner === provider,
  };
}

/** 删除确认要展示、也是删除时要兑现的引用面：已保存条目按 id 字面（盘上那个 id 就是它），
 *  未落盘的新增项按持有者身份（它可能只是与别人同 id）。 */
export function deleteReferences(draft: Draft, provider: DraftProvider): ProviderReferences {
  return provider.added ? ownedReferences(draft, provider) : draftReferences(draft, provider.id);
}

/** 删除确认的确认侧（design §4.3 / §11.5）：只改草稿——标记移除、按计划改写 active 与两个
 *  命名目标、清掉属于旧 provider 的 model 覆盖，并把选中态落到替代项或列表首项。
 *
 *  两条不同的语义（r3 才拆开）：**未被任何引用指着的未落盘新增** = 撤销这次添加（从草稿里摘掉，
 *  不进 patch）；**被 active / 命名指着的**（含未落盘的新增）仍是「删除当前/被引用项」，必须兑现
 *  删除确认里选的替代目标（design §4.2：删后仍有 provider 时采用所选替代项）。 */
export function applyDraftDelete(draft: Draft): void {
  const plan = draft.remove;
  if (plan === null) return;
  // 按草稿下标取，不按 id：同 id 的多条草稿里，只有下标能指出用户点的是哪一条。
  const provider = draft.providers[plan.index] ?? null;
  if (provider === null) {
    draft.remove = null;
    return;
  }
  const refs = deleteReferences(draft, provider);
  // 候选清单与删除确认里渲染的是同一份：未落盘的新增只排除它自己（同 id 的幸存新增仍可当替代）。
  const candidates = replacementCandidates(draft, provider);
  // 计划里的替代目标可能已失效（例如打开确认后另一个 provider 也被删了）：回落第一个候选。
  const activeAfter =
    plan.activeAfter !== "" && candidates.includes(plan.activeAfter) ? plan.activeAfter : (candidates[0] ?? "");

  if (provider.added) {
    // 从未落盘的条目：**从草稿里摘掉**（它从来没进过文件，后端也没有它可删）。引用重定向照旧
    // 兑现——它是当前使用项 / 命名目标时，删除确认里选的替代项必须生效（design §4.2 / P1-1 r3）；
    // 没有任何引用指着它时，这就是一次纯粹的「撤销添加」，不改写任何引用、patch 里也不留东西。
    const removedIndex = draft.providers.indexOf(provider);
    draft.providers = draft.providers.filter((item) => item !== provider);
    if (draft.focusedIndex !== null) {
      if (draft.focusedIndex === removedIndex) draft.focusedIndex = null;
      else if (draft.focusedIndex > removedIndex) draft.focusedIndex -= 1;
    }
  } else {
    provider.removed = true;
    provider.keyEdit = null;
    provider.modelsEdit = null;
    provider.baseUrlEdit = null;
    provider.wireEdit = null;
  }
  if (refs.active) {
    if (candidates.length > 0) {
      draft.active = activeAfter;
    } else {
      // 没有替代项：未落盘的新增回到「加入草稿前」的值（可能是 `mock` / null）；已保存条目删到
      // 零则不留当前使用项（design §4.4 的删键）。
      draft.active = provider.added ? provider.activeBeforeAdd : null;
    }
    draft.activeOwner = referenceOwner(draft, draft.active);
    draft.activeTouched = draft.active !== draft.baseline.active;
  }
  for (const kind of NAMING_KINDS) {
    const referenced = kind === "session" ? refs.session_naming : refs.attachment_naming;
    if (referenced) {
      const target = kind === "session" ? plan.sessionAfter : plan.attachmentAfter;
      draft.naming[kind].provider = target === "follow" ? null : target;
      draft.naming[kind].model = null;
      draft.namingOwner[kind] = referenceOwner(draft, draft.naming[kind].provider);
      draft.namingTouched[kind].provider = true;
      draft.namingTouched[kind].model = true;
      continue;
    }
    // 删除的是当前使用项、该命名目标是「跟随当前」：目标随之隐式变化，旧 model 覆盖属于旧
    // provider 的清单，必须**当场**清掉（design §4.1 / §10.5；不能等后端保存后再清，否则草稿
    // 与说明还停在旧读数，P1-3 r1）。
    if (refs.active && draft.naming[kind].provider === null && draft.naming[kind].model !== null) {
      draft.naming[kind].model = null;
      draft.namingTouched[kind].model = true;
    }
  }
  if (refs.review) {
    const target = plan.reviewAfter ?? "follow";
    draft.review.provider = target === "follow" ? null : target;
    draft.review.model = null;
    draft.reviewOwner = referenceOwner(draft, draft.review.provider);
    draft.reviewTouched.provider = true;
    draft.reviewTouched.model = true;
  } else if (refs.active && draft.review.provider === null && draft.review.model !== null) {
    // 删除的是当前使用项、审查目标是「跟随当前」：旧 model 覆盖属于旧 provider 的清单。
    draft.review.model = null;
    draft.reviewTouched.model = true;
  }
  draft.remove = null;
  if (draft.selection === provider.id) {
    draft.selection = draft.active ?? visibleProviders(draft)[0]?.id ?? null;
    draft.focusedIndex = null;
  }
  if (draft.focusedIndex !== null && draft.providers[draft.focusedIndex] === provider) draft.focusedIndex = null;
}

/** 页级「还原此页默认」（spec「页级还原默认只改草稿」）：把设置面拥有的键全部标为删键；
 *  provider 条目本身保留（id 与预设是身份，不是设置值），还原后的空条目仍可保存。 */
export function pageResetDraft(draft: Draft, snapshot: SettingsSnapshot): void {
  for (const provider of draft.providers) {
    if (provider.removed || provider.ignored) continue;
    provider.keyEdit = { kind: "clear", value: "" };
    provider.hasKey = false;
    provider.keyHint = null;
    provider.models = [];
    provider.modelsEdit = [];
    provider.baseUrlValue = "";
    provider.baseUrlPresent = false;
    provider.baseUrlEdit = { kind: "reset", value: "" };
    provider.wireValue = provider.wireEffective;
    provider.wirePresent = false;
    provider.wireEdit = { kind: "reset", value: provider.wireEffective };
  }
  draft.active = null;
  draft.activeOwner = null;
  draft.activeTouched = true;
  draft.pageReset = true;
  for (const key of AUTOMATION_KEYS) {
    draft.automation[key] = { value: snapshot.defaults[FLAG_KEYS[key]], explicit: false };
  }
  draft.web.enabled = { value: snapshot.defaults.web_access_enabled, explicit: false };
  draft.web.approval = { value: snapshot.defaults.web_access_approval, explicit: false };
  draft.web.backend = { value: snapshot.defaults.web_access_backend, explicit: false };
  // 页级还原删键：Tavily Key 与 provider Key 同口径（clear = 删键）。
  draft.web.tavilyKey = { edited: { kind: "clear", value: "" }, wasSet: false, hint: null };
  draft.web.originEdit = null;
  for (const kind of NAMING_KINDS) {
    draft.naming[kind] = { provider: null, model: null };
    draft.namingOwner[kind] = null;
    draft.namingTouched[kind] = { provider: true, model: true };
  }
  draft.review = { provider: null, model: null };
  draft.reviewOwner = null;
  draft.reviewTouched = { provider: true, model: true };
  draft.add = null;
  draft.remove = null;
}

/** 命名目标的 provider 选择：换目标即清 model 覆盖（它属于旧 provider 的清单，design §6）。 */
export function setNamingProviderDraft(draft: Draft, kind: NamingKind, value: string): void {
  setTargetProviderDraft(draft, kind, value);
}

/** 命名目标的 model 选择：`""` = 回到「生效模型（默认）」，即删键。 */
export function setNamingModelDraft(draft: Draft, kind: NamingKind, value: string): void {
  setTargetModelDraft(draft, kind, value);
}

/** 审查目标与命名目标共用同一套草稿语义：换 provider 清 model 覆盖、空串 = 删键。 */
export function setTargetProviderDraft(draft: Draft, kind: TargetKind, value: string): void {
  const target = targetOf(draft, kind);
  target.provider = value === "" ? null : value;
  target.model = null;
  if (kind === "review") draft.reviewOwner = referenceOwner(draft, target.provider);
  else draft.namingOwner[kind] = referenceOwner(draft, target.provider);
  const touched = targetTouchedOf(draft, kind);
  touched.provider = true;
  touched.model = true;
}

export function setTargetModelDraft(draft: Draft, kind: TargetKind, value: string): void {
  targetOf(draft, kind).model = value === "" ? null : value;
  targetTouchedOf(draft, kind).model = true;
}

export function setReviewProviderDraft(draft: Draft, value: string): void {
  setTargetProviderDraft(draft, "review", value);
}

export function setReviewModelDraft(draft: Draft, value: string): void {
  setTargetModelDraft(draft, "review", value);
}

// ---------------------------------------------------------------------------
// 命名目标：行内选项与那一行生效说明（design §10.5；纯模型层）
// ---------------------------------------------------------------------------

export interface NamingOptionModel {
  value: string;
  label: string;
}

export interface NamingRowModel {
  providerOptions: NamingOptionModel[];
  modelOptions: NamingOptionModel[];
  providerValue: string;
  modelValue: string;
  /** 唯一一行生效说明：任何分支都同时含「来源」与「生效时机」（design §10.5）。 */
  note: string;
  bad: boolean;
  disabled: boolean;
}

export interface NamingRowInput {
  kind: TargetKind;
  draft: Draft;
  enabled: boolean;
  locked: boolean;
  /** 打开 / 上次保存时的快照：**未编辑状态**直接消费后端解析出的 `resolved` 与两个选项表
   *  （后端用装载后的有效清单与 `vision_supported` 判资格，P1-2 r1）。草稿改过时才做预览，
   *  预览同样只把 `valid !== false` 的行当作有效声明。 */
  snapshot?: SettingsSnapshot | null;
}

interface TargetOptionView {
  id: string;
  vision: boolean;
  jsonObject: boolean;
  isEffective: boolean;
}

interface TargetResolutionView {
  provider: string | null;
  model: string;
  follows: boolean;
  dangling: boolean;
  eligible: boolean;
  requested: string | null;
  inList: boolean;
  /** 该模型是否声明 JSON 对象输出（解析后的模型）；当前协议是否支持 JSON 模式。 */
  jsonObject: boolean;
  jsonSupported: boolean;
  /** 目标 provider 的生效模型（「生效模型（默认：…）」标签用）。 */
  effective: string;
  /** 目标 provider 的有效模型清单（后端已逐项校验；草稿预览过滤 `valid:false`）。 */
  options: TargetOptionView[];
  /** 审查目标是否判为「没有可用模型」：以后端 `reason` 为准（mock 的模型维度为空是正常状态，不判失败）。 */
  noModel: boolean;
  /** provider 选择器的候选（不含「跟随」那一项）。 */
  providerChoices: Array<{ id: string; isActive: boolean }>;
}

function snapshotTargetState(
  snapshot: SettingsSnapshot,
  kind: TargetKind,
): SettingsSnapshot["naming"]["session"] | SettingsSnapshot["review"] {
  if (kind === "review") return snapshot.review;
  return kind === "session" ? snapshot.naming.session : snapshot.naming.attachment;
}

/** 未编辑状态：后端的已保存解析结果。（`reference` 只用于判定 `inList` 与回落文案。） */
function backendResolution(
  state: SettingsSnapshot["naming"]["session"] | SettingsSnapshot["review"],
  kind: TargetKind,
): TargetResolutionView {
  const review = kind === "review" ? (state as SettingsSnapshot["review"]) : null;
  const options: TargetOptionView[] = state.model_options.map((item) => ({
    id: item.id,
    vision: item.vision,
    jsonObject: item.json_object === true,
    isEffective: item.is_effective,
  }));
  const requested = state.override_model;
  const inList = requested !== null && options.some((item) => item.id === requested);
  const eligible = review !== null ? state.resolved.model !== "" : (state as SettingsSnapshot["naming"]["session"]).resolved.eligible;
  return {
    provider: state.resolved.provider,
    model: state.resolved.model,
    follows: state.resolved.follows_active,
    dangling: state.resolved.dangling,
    eligible,
    requested,
    inList: review !== null ? !review.resolved.model_fallback : inList,
    noModel: review !== null ? state.resolved.reason === "no_model" : state.resolved.model === "",
    jsonObject: review !== null ? review.resolved.json_object === true : false,
    jsonSupported: review !== null ? review.resolved.json_supported !== false : true,
    effective: options.find((item) => item.isEffective)?.id ?? "",
    options,
    providerChoices: state.provider_options.map((item) => ({ id: item.id, isActive: item.is_active })),
  };
}

/** 草稿预览：从草稿的 provider / 有效模型行现算（只用于用户改过目标或改过 provider 的场合）。 */
function draftResolution(draft: Draft, kind: TargetKind): TargetResolutionView {
  const target = targetOf(draft, kind);
  const providers = visibleProviders(draft).filter((provider) => !provider.ignored);
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const danglingProvider = target.provider !== null && !providerById.has(target.provider);
  const follows = target.provider === null || danglingProvider;
  const resolvedId = danglingProvider ? draft.active : (target.provider ?? draft.active);
  const resolved = resolvedId === null ? null : (providerById.get(resolvedId) ?? null);
  // `valid === false` 的行会被装载期丢弃：预览不得把它们当成有效声明（否则 vision / JSON /
  // 清单资格会给出与后端相反的结论，P1-2 r1）。
  const declared = resolved === null ? [] : resolved.models.filter((row) => row.id.trim() !== "" && row.valid !== false);
  const options: TargetOptionView[] = declared.map((row) => ({
    id: row.id.trim(),
    vision: row.vision === true,
    jsonObject: row.json_object === true,
    isEffective: false,
  }));
  const effective = resolved === null ? "" : draftEffectiveModel(resolved, { validOnly: true });
  for (const item of options) item.isEffective = item.id === effective;
  const requested = target.model;
  // 审查目标与会话命名同口径：覆盖模型不在有效清单时回落生效模型（不把无效值计入解析）。
  const fallbackKind = kind !== "attachment";
  const model =
    resolved === null ? "" : fallbackKind ? modelForSessionOf(requested, options, effective) : (requested ?? effective);
  const eligible =
    resolved !== null &&
    (kind === "attachment"
      ? options.find((item) => item.id === (requested ?? effective))?.vision === true
      : model !== "");
  const selected = options.find((item) => item.id === model);
  return {
    provider: resolvedId,
    model,
    follows,
    dangling: danglingProvider,
    eligible,
    requested,
    inList: requested !== null && options.some((item) => item.id === requested),
    // mock 是 fixture 驱动档：没有模型维度是正常状态，审查照常走 fixture，不判「没有可用模型」。
    noModel: resolved !== null && model === "" && (kind !== "review" || resolved.preset !== "mock"),
    jsonObject: selected?.jsonObject === true,
    jsonSupported: resolved !== null && wireSupportsJsonObject(resolved.wireValue),
    effective,
    options,
    providerChoices: providers.map((provider) => ({ id: provider.id, isActive: provider.id === draft.active })),
  };
}

function modelForSessionOf(
  requested: string | null,
  options: readonly TargetOptionView[],
  effective: string,
): string {
  if (requested === null) return effective;
  return options.some((item) => item.id === requested) ? requested : effective;
}

function modelOptionSuffix(kind: TargetKind, item: { vision?: boolean; jsonObject?: boolean }): string {
  if (kind === "attachment") return item.vision === true ? t(C.visionTag) : t(C.noVisionTag);
  if (kind === "review") return item.jsonObject === true ? t(C.reviewJsonTag) : t(C.reviewNoJsonTag);
  return "";
}

/** 一行目标（命名 / 审查）的选择器选项 + 唯一一行生效说明。
 *
 *  会话命名的覆盖模型不在清单时是**回落**（写「已回落生效模型」），MUST NOT 写成
 *  「无模型 / 会跳过」；图片命名保留原值、按 vision 资格跳过（design §2.6 / §10.2）；
 *  审查模型与命名目标共用同一份解析，只换 JSON 声明 / 时机 / AI 提示的文案。
 *  **未编辑状态消费后端 `resolved` / `model_options`**：草稿预览与后端解析只有一份规则在
 *  生效——用户没改过目标、也没改过 provider 时，读数就是后端算出来的那一份。 */
export function namingRowModel(input: NamingRowInput): NamingRowModel {
  const { kind, draft, enabled, locked, snapshot = null } = input;
  const touched = targetTouchedOf(draft, kind);
  const providersDirty = draft.providers.some(
    (provider) => provider.added || provider.removed || draftProviderDirty(provider),
  );
  const clean =
    !touched.provider && !touched.model && !draft.activeTouched && !providersDirty && snapshot !== null;
  const view =
    clean && snapshot !== null
      ? backendResolution(snapshotTargetState(snapshot, kind), kind)
      : draftResolution(draft, kind);
  const target = targetOf(draft, kind);
  const snapshotState = clean && snapshot !== null ? snapshotTargetState(snapshot, kind) : null;
  const providerValue = snapshotState !== null ? snapshotState.override_provider ?? "" : target.provider ?? "";
  const modelValue = snapshotState !== null ? snapshotState.override_model ?? "" : target.model ?? "";

  const providerOptions: NamingOptionModel[] = [{ value: "", label: t(C.followActiveOption) }];
  for (const choice of view.providerChoices) {
    providerOptions.push({
      value: choice.id,
      label: choice.isActive ? t(C.providerOptionCurrent, { id: choice.id }) : choice.id,
    });
  }
  const danglingProvider = providerValue !== "" && !view.providerChoices.some((item) => item.id === providerValue);
  if (danglingProvider) {
    providerOptions.push({ value: providerValue, label: t(C.providerOptionDangling, { id: providerValue }) });
  }

  const modelOptions: NamingOptionModel[] = [
    {
      value: "",
      label:
        view.effective === ""
          ? t(C.effectiveModelOptionPlain)
          : t(C.effectiveModelOption, { model: view.effective }),
    },
  ];
  for (const item of view.options) {
    if (item.isEffective) continue; // 「生效模型（默认）」那一项已经覆盖它
    const suffix = modelOptionSuffix(kind, item);
    modelOptions.push({ value: item.id, label: `${item.id}${suffix}` });
  }
  // raw 覆盖值必须能在选择器里显示出来（MUST NOT 静默规范化）：两种情况——
  //   ① 覆盖值就是生效模型（清单里被「生效模型（默认）」那一项吸收了）；
  //   ② 覆盖值不在有效清单（悬空 / 会被丢弃的坏行）。
  if (modelValue !== "" && !modelOptions.some((item) => item.value === modelValue)) {
    // 「是生效模型」只在它确实出现在**有效清单**里时才算数；否则（被装载期丢弃的坏行 / 悬空
    // 覆盖）按「不在清单」标注，资格一律不通过。
    const known = view.options.some((item) => item.id === modelValue);
    const knownOption = view.options.find((item) => item.id === modelValue);
    const isEffective = known && modelValue === view.effective;
    const suffix = modelOptionSuffix(kind, knownOption ?? {});
    modelOptions.push({
      value: modelValue,
      label: isEffective
        ? `${modelValue}${suffix}`
        : kind === "attachment"
          ? t(C.modelOptionSkipped, { id: modelValue })
          : t(C.modelOptionDangling, { id: modelValue }),
    });
  }

  const timing =
    kind === "review" ? t(C.reviewTiming) : kind === "session" ? t(C.timingSession) : t(C.timingAttachment);
  const provenance = view.dangling
    ? t(C.provenanceDangling)
    : view.follows
      ? t(C.provenanceFollow)
      : t(C.provenanceExplicit);
  const targetText =
    view.provider === null ? "" : `${view.provider} / ${view.model === "" ? t(C.targetNone) : view.model}`;

  let note: string;
  let bad = false;
  if (kind === "review") {
    let base: string;
    if (view.provider === null) {
      bad = true;
      base = t(C.reviewNoProvider);
    } else if (view.model === "" && view.noModel) {
      bad = true;
      base = t(C.reviewNoModel, {
        target: `${view.provider} / ${t(C.targetNone)}`,
        source: provenance,
        timing,
      });
    } else {
      const json = view.jsonSupported === false
        ? t(C.jsonUnsupported)
        : view.jsonObject
          ? t(C.reviewJsonDeclared)
          : t(C.reviewJsonNotDeclared);
      base = t(C.reviewLine, {
        target: `${view.provider} / ${view.model === "" ? t(C.targetNone) : view.model}`,
        source: provenance,
        json,
        timing,
      });
      if (view.requested !== null && !view.inList) {
        base += t(C.namingSessionFallback, { model: view.requested });
      }
    }
    note = `${base} · ${t(C.reviewAiNote)}`;
  } else if (!enabled) {
    note = view.provider === null ? t(C.namingClosedNoTarget) : t(C.namingClosed, { target: targetText });
  } else if (view.provider === null) {
    bad = true;
    note = kind === "attachment" ? t(C.namingNoProviderAttachment) : t(C.namingNoProviderSession);
  } else if (kind === "attachment") {
    const target = `${view.provider} / ${view.model === "" ? t(C.targetNone) : view.model}`;
    if (view.eligible) {
      note = t(C.namingAttachmentEligible, { target, source: provenance, timing });
    } else {
      bad = true;
      note = t(C.namingAttachmentSkip, { target, source: provenance, timing });
    }
  } else if (view.model === "") {
    bad = true;
    note = t(C.namingSessionNoModel, {
      target: `${view.provider} / ${t(C.targetNone)}`,
      source: provenance,
      timing,
    });
  } else {
    note = t(C.namingLine, {
      target: `${view.provider} / ${view.model}`,
      source: provenance,
      timing,
    });
    if (view.requested !== null && !view.inList) {
      note += t(C.namingSessionFallback, { model: view.requested });
    }
  }

  return {
    providerOptions,
    modelOptions,
    providerValue,
    modelValue,
    note,
    bad,
    disabled: locked || !enabled || view.providerChoices.length === 0,
  };
}

export interface ReviewRowInput {
  draft: Draft;
  locked: boolean;
  snapshot?: SettingsSnapshot | null;
}

/** 审查模型目标的同一份解析入口：无开关（恒启用），其余选项 / 说明 / 禁用口径照命名目标。 */
export function reviewRowModel(input: ReviewRowInput): NamingRowModel {
  return namingRowModel({
    kind: "review",
    draft: input.draft,
    enabled: true,
    locked: input.locked,
    snapshot: input.snapshot,
  });
}

// ---------------------------------------------------------------------------
// 错误回填（design §5.6 / §6.3：按后端返回的 path 分类，不重做校验）
// ---------------------------------------------------------------------------

export interface FieldErrors {
  /** `providers[<n>].id`（新增表单）。 */
  addId: string | null;
  /** 该错误的 patch 下标（定位到具体哪一条草稿新增；P1-1 r1）。 */
  addIdIndex: number | null;
  /** `harness.provider`。 */
  active: string | null;
  provider: Record<string, string>;
  apiKey: Record<string, string>;
  baseUrl: Record<string, string>;
  wireApi: Record<string, string>;
  models: Record<string, Record<number, { id?: string; window?: string; other?: string }>>;
  sessionNaming: string | null;
  attachmentNaming: string | null;
  /** `harness.review.provider` / `harness.review.model`（审查目标区的一行错误）。 */
  review: string | null;
  web: string | null;
  fileLevel: string | null;
  conflict: string | null;
}

export function emptyFieldErrors(): FieldErrors {
  return {
    addId: null,
    addIdIndex: null,
    active: null,
    provider: {},
    apiKey: {},
    baseUrl: {},
    wireApi: {},
    models: {},
    sessionNaming: null,
    attachmentNaming: null,
    review: null,
    web: null,
    fileLevel: null,
    conflict: null,
  };
}

const MODEL_FIELD = /^harness\.providers\.([^.]+)\.models\[(\d+)\](?:\.(.+))?$/;
const PROVIDER_FIELD = /^harness\.providers\.([^.]+)(?:\.(.+))?$/;
const ADD_PATH = /^providers\[(\d+)\]\.id$/;

/** 字段级错误按 path 归类：patch 相对路径（新增表单）与配置绝对路径（校验诊断）都要认。 */
export function mapFieldErrors(errors: readonly SettingsFieldError[]): FieldErrors {
  const out = emptyFieldErrors();
  for (const error of errors) {
    const path = error.path;
    // 上屏文本走 errorText（按 code 取文案表的唯一入口）：后端 field_error 的 message 是
    // Rust 侧中文原文，直接上屏等于 en 界面透出中文。表里没有该 code、或模板需要字段错误
    // 不携带的占位参数时，errorText 回落到 message——既有行为不变。
    // `FIELD_ERROR_COPY` 只登记参数面不同的两栖 code（`config_parse_failed`：CommandError
    // 构造点带 path、字段错误构造点没有 params）；其余 code 在这张表里查不到，行为不变。
    const text = errorText(error, undefined, FIELD_ERROR_COPY);
    if (path === "" || path === "providers" || path === "automation" || path === "naming" || path === "review") {
      out.fileLevel ??= text;
      continue;
    }
    if (path === "base_revision") {
      out.conflict ??= text;
      continue;
    }
    const addPath = ADD_PATH.exec(path);
    if (addPath !== null) {
      out.addId ??= text;
      out.addIdIndex ??= Number(addPath[1]);
      continue;
    }
    if (path === "harness.provider" || path === "active_provider") {
      out.active ??= text;
      continue;
    }
    if (
      path === "web_access" ||
      path.startsWith("web_access.") ||
      path.startsWith("harness.web_access")
    ) {
      out.web ??= text;
      continue;
    }
    if (path.startsWith("harness.session_naming")) {
      out.sessionNaming ??= text;
      continue;
    }
    if (path.startsWith("harness.attachment_naming")) {
      out.attachmentNaming ??= text;
      continue;
    }
    if (path.startsWith("harness.review")) {
      out.review ??= text;
      continue;
    }
    const model = MODEL_FIELD.exec(path);
    if (model !== null) {
      const id = model[1]!;
      const index = Number(model[2]);
      const field = model[3];
      const rows = (out.models[id] ??= {});
      const row = (rows[index] ??= {});
      if (field === "id") row.id ??= text;
      else if (field === "window") row.window ??= text;
      else row.other ??= text;
      continue;
    }
    const provider = PROVIDER_FIELD.exec(path);
    if (provider !== null) {
      const id = provider[1]!;
      const field = provider[2];
      if (field === undefined) out.provider[id] ??= text;
      else if (field === "api_key") out.apiKey[id] ??= text;
      else if (field === "base_url") out.baseUrl[id] ??= text;
      else if (field === "wire_api") out.wireApi[id] ??= text;
      else out.provider[id] ??= text;
      continue;
    }
    out.fileLevel ??= text;
  }
  return out;
}

/** 一条需要修正的错误（汇总横幅的一行；change add-eink-error-markers-dec11）。`kind` 决定字段
 *  显示名与跳转目标，`message` 是已经过 `errorText` 的上屏原因。 */
export type FieldErrorEntry =
  | { kind: "addId" | "active" | "sessionNaming" | "attachmentNaming" | "review" | "web" | "file"; message: string }
  | { kind: "apiKey" | "baseUrl" | "wireApi" | "provider"; providerId: string; message: string }
  | { kind: "model"; providerId: string; index: number; field: "id" | "window" | "other"; message: string };

/**
 * 把字段级错误摊成**有序清单**：汇总横幅的条目与底栏「需要修正（N 项）」的 N 都只从这里来
 * （settings「保存被挡与保存失败的指引」：N SHALL 等于汇总条目数——单一来源，不两处各数一次）。
 * 次序跟面板的视觉次序：新增 id → 各 provider 的 Key / Base URL / Wire / 模型行 / 条目级 →
 * 当前使用项 → 两个命名目标 → 网页访问 → 文件级。模型行按行计一条（一行的 id 与 window 都错只算
 * 一处，原因取先出现的那条），与改前的计数口径一致。`web` 计入（改前漏计：被挡时它有可见出口，
 * 却不进「需要修正」的计数）。
 */
export function fieldErrorEntries(errors: FieldErrors): FieldErrorEntry[] {
  const out: FieldErrorEntry[] = [];
  if (errors.addId !== null) out.push({ kind: "addId", message: errors.addId });
  const providers: string[] = [];
  for (const map of [errors.apiKey, errors.baseUrl, errors.wireApi, errors.models, errors.provider]) {
    for (const id of Object.keys(map)) if (!providers.includes(id)) providers.push(id);
  }
  for (const providerId of providers) {
    const key = errors.apiKey[providerId];
    if (key !== undefined) out.push({ kind: "apiKey", providerId, message: key });
    const base = errors.baseUrl[providerId];
    if (base !== undefined) out.push({ kind: "baseUrl", providerId, message: base });
    const wire = errors.wireApi[providerId];
    if (wire !== undefined) out.push({ kind: "wireApi", providerId, message: wire });
    const rows = errors.models[providerId] ?? {};
    for (const index of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
      const row = rows[index]!;
      const field = row.id !== undefined ? "id" : row.window !== undefined ? "window" : "other";
      const message = row.id ?? row.window ?? row.other ?? "";
      out.push({ kind: "model", providerId, index, field, message });
    }
    const general = errors.provider[providerId];
    if (general !== undefined) out.push({ kind: "provider", providerId, message: general });
  }
  if (errors.active !== null) out.push({ kind: "active", message: errors.active });
  if (errors.sessionNaming !== null) out.push({ kind: "sessionNaming", message: errors.sessionNaming });
  if (errors.attachmentNaming !== null) out.push({ kind: "attachmentNaming", message: errors.attachmentNaming });
  if (errors.review !== null) out.push({ kind: "review", message: errors.review });
  if (errors.web !== null) out.push({ kind: "web", message: errors.web });
  if (errors.fileLevel !== null) out.push({ kind: "file", message: errors.fileLevel });
  return out;
}

export function errorCount(errors: FieldErrors): number {
  return fieldErrorEntries(errors).length;
}

// ---------------------------------------------------------------------------
// 状态机（design §5.4）
// ---------------------------------------------------------------------------

export type PanelMode =
  | "loading"
  | "clean"
  | "dirty"
  | "saving"
  | "saved"
  | "blocked"
  /** 保存调用抛错（写盘失败 / 通道错误），区别于后端「需要修正」的 blocked；草稿原样保留，
   *  编辑即回到 dirty / clean（change add-eink-error-markers-dec11）。 */
  | "saveFailed"
  | "conflict"
  | "fileInvalid";

const STATUS_COPY: Record<PanelMode, CopyKey> = {
  loading: C.statusLoading,
  clean: C.statusClean,
  dirty: C.statusDirty,
  saving: C.statusSaving,
  saved: C.statusSaved,
  blocked: C.statusBlocked,
  saveFailed: C.statusSaveFailed,
  conflict: C.statusConflict,
  fileInvalid: C.statusFileInvalid,
};

export type StatusTone = "clean" | "dirty" | "saved" | "error" | "warn";

/** 状态行语气：颜色只是辅助，可见文本恒在 `role="status"` 里（spec「保存状态可被辅助技术
 *  读到」）。`saved` 的文案按「图片命名是否被关→开」二选一（design §6.7）。 */
export function statusFor(
  mode: PanelMode,
  attachmentTurnedOn: boolean,
  fieldErrorCount: number,
): { text: string; tone: StatusTone } {
  const key = mode === "saved" && attachmentTurnedOn ? C.statusSavedRestart : STATUS_COPY[mode];
  const tone: StatusTone =
    mode === "saved"
      ? "saved"
      : mode === "blocked" || mode === "fileInvalid" || mode === "saveFailed"
        ? "error"
        : mode === "conflict"
          ? "warn"
          : mode === "dirty" || mode === "saving"
            ? "dirty"
            : "clean";
  // 需要修正的计数来自后端返回的字段级错误（不另做前端校验）；其余状态不带占位名。
  return { text: mode === "blocked" ? t(key, { count: fieldErrorCount }) : t(key), tone };
}

// ---------------------------------------------------------------------------
// 视图
// ---------------------------------------------------------------------------

export interface SettingsPanelDeps {
  /** 遮罩的挂载点（`document.body`：它必须是 `#app` 的兄弟，才能把 `#app` 整体置为 inert）。 */
  mount: HTMLElement;
  /** 打开期间置 `inert` 的背景根（`#app`）。 */
  inertRoot: HTMLElement;
  /** 关闭后把焦点交还打开前的元素。 */
  restoreFocus(): void;
  /** 面板关闭后的一次取数（chip 重取；不引入全局配置状态层）。 */
  onClosed?(): void;
  /** 与 modeline 共用的栏宽控件注册口；不复制当前宽度。 */
  contentWidth: ContentWidthControls;
  /** 界面语言端口：current 读运行期真源 `<html lang>`；set 走装配层的共享 setLanguage
   *  （唯一施加点 + 同一 config_set_ui_value 写回）。面板不另存语言状态，不自己写 lang / 配置。 */
  language: { current(): Language; set(next: Language): void };
}

export interface SettingsPanelHandle {
  toggle(): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 条目级 provider 错误节点的 id（汇总横幅跳转用；只经 getElementById 取，不进选择器）。 */
function providerErrorId(providerId: string): string {
  return `lumir-set-provider-error-${providerId}`;
}

function button(className: string, label: string): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  return node;
}

function option(label: string, value: string, selected: boolean): HTMLOptionElement {
  const node = element("option", undefined, label);
  node.value = value;
  node.selected = selected;
  return node;
}

export function createSettingsPanel(deps: SettingsPanelDeps): SettingsPanelHandle {
  const overlay = element("div", "lumir-set-overlay");
  overlay.hidden = true;

  const card = element("section", "lumir-set-panel");
  card.tabIndex = -1;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.id = "lumir-settings-panel";

  const head = element("header", "lumir-set-head");
  const titles = element("div", "lumir-set-titles");
  const title = element("h1", "lumir-set-title");
  title.id = "lumir-set-title";
  card.setAttribute("aria-labelledby", title.id);
  const subtitle = element("p", "lumir-set-sub");
  titles.append(title, subtitle);
  const closeButton = element("button", "lumir-set-close", "×");
  closeButton.type = "button";
  head.append(titles, closeButton);

  const body = element("div", "lumir-set-body");
  const bannerSlot = element("div", "lumir-set-banner-slot");

  const readingSection = element("section", "lumir-set-section lumir-set-reading");
  const readingHead = element("div", "lumir-set-section-head");
  const readingTitle = element("h2", "lumir-set-section-title");
  const readingNote = element("span", "lumir-set-section-note");
  readingHead.append(readingTitle, readingNote);
  const readingPane = element("div", "lumir-set-pane");
  const widthLabel = element("label", "lumir-set-label");
  widthLabel.htmlFor = "lumir-settings-content-width";
  const widthHint = element("p", "lumir-set-hint");
  widthHint.id = "lumir-settings-content-width-hint";
  const widthRow = element("div", "lumir-set-range-row");
  const widthRange = element("input", "lumir-set-range");
  widthRange.id = "lumir-settings-content-width";
  widthRange.name = "content_width";
  widthRange.type = "range";
  widthRange.min = String(CONTENT_WIDTH_MIN);
  widthRange.max = String(CONTENT_WIDTH_MAX);
  widthRange.step = "1";
  widthRange.setAttribute("aria-describedby", widthHint.id);
  const widthOutput = element("output", "lumir-set-range-value");
  widthOutput.id = "lumir-settings-content-width-value";
  widthOutput.htmlFor = widthRange.id;
  widthRow.append(widthRange, widthOutput);
  const widthEnds = element("div", "lumir-set-range-ends");
  widthEnds.setAttribute("aria-hidden", "true");
  widthEnds.append(element("span", undefined, String(CONTENT_WIDTH_MIN)), element("span", undefined, String(CONTENT_WIDTH_MAX)));
  // Harness 栏宽（change widen-harness-reading-column-dec17）：既有编辑器 range 下方一个复选框，
  // 勾选后才显示第二条 range（760–1200，可见 label + px 读数）。走与 modeline 浮层同一状态与
  // 写通道，**不进** Draft / 脏判定 / `settings_apply`（即时预览、松手保存）。
  const harnessToggleLabel = element("label", "lumir-set-harness-toggle");
  const harnessToggle = element("input", "lumir-set-cb");
  harnessToggle.id = "lumir-settings-harness-content-width-toggle";
  harnessToggle.name = "harness_content_width_separate";
  harnessToggle.type = "checkbox";
  const harnessToggleText = element("span");
  harnessToggleLabel.append(harnessToggle, harnessToggleText);
  const harnessDetails = element("div", "lumir-set-harness");
  harnessDetails.id = "lumir-settings-harness-content-width-details";
  harnessDetails.hidden = true;
  const harnessLabel = element("label", "lumir-set-label");
  harnessLabel.id = "lumir-settings-harness-content-width-label";
  harnessLabel.htmlFor = "lumir-settings-harness-content-width";
  const harnessRow = element("div", "lumir-set-range-row");
  const harnessRange = element("input", "lumir-set-range");
  harnessRange.id = "lumir-settings-harness-content-width";
  harnessRange.name = "harness_content_width";
  harnessRange.type = "range";
  harnessRange.min = String(HARNESS_WIDTH_MIN);
  harnessRange.max = String(HARNESS_WIDTH_MAX);
  harnessRange.step = "1";
  const harnessOutput = element("output", "lumir-set-range-value");
  harnessOutput.id = "lumir-settings-harness-content-width-value";
  harnessOutput.htmlFor = harnessRange.id;
  harnessRow.append(harnessRange, harnessOutput);
  const harnessEnds = element("div", "lumir-set-range-ends");
  harnessEnds.setAttribute("aria-hidden", "true");
  harnessEnds.append(element("span", undefined, String(HARNESS_WIDTH_MIN)), element("span", undefined, String(HARNESS_WIDTH_MAX)));
  harnessDetails.append(harnessLabel, harnessRow, harnessEnds);
  // 界面语言（change slim-chrome-tips-modeline-dec19）：阅读节末尾的原生 select，选项文本用
  // 语言自称（endonym）不随界面语言译文。选择即经 deps.language.set 走共享 setLanguage
  // （applyLanguage 唯一施加点 + config_set_ui_value 写回），不进 Draft / 脏判定 / 关闭确认 /
  // settings_apply；保存中随 locked() 禁用。
  const languageField = element("div", "lumir-set-field lumir-set-language");
  const languageLabel = element("label", "lumir-set-label");
  languageLabel.htmlFor = "lumir-settings-language";
  const languageSelect = element("select", "lumir-set-select");
  languageSelect.id = "lumir-settings-language";
  languageSelect.name = "language";
  const languageHint = element("p", "lumir-set-hint");
  languageHint.id = "lumir-settings-language-hint";
  languageSelect.setAttribute("aria-describedby", languageHint.id);
  const zhOption = option("中文", "zh", false); // i18n-exempt: data（语言自称 endonym，不随界面语言译文）
  const enOption = option("English", "en", false);
  languageSelect.append(zhOption, enOption);
  languageField.append(languageLabel, languageSelect, languageHint);
  // 注意：这个 field 在 close 时从 DOM 摘下、open 时挂回（见 open()/close()）——Chromium 中
  // 隐藏子树里的原生 <select> 会让「从 DOM 末尾的浮层按 Tab 离开」落到 body（relatedTarget
  // 为 null），popup-nav-matrix 的 tab-menu / tree-menu 焦点离开即关闭因此判红（2026-12-19 实证）。
  // 惰性挂载保持面板关闭时的 Tab 序与改动前一致；面板打开时背景已 inert，不存在该路径。
  readingPane.append(
    widthLabel,
    widthHint,
    widthRow,
    widthEnds,
    harnessToggleLabel,
    harnessDetails,
  );
  readingSection.append(readingHead, readingPane);

  const modelSection = element("section", "lumir-set-section");
  const modelHead = element("div", "lumir-set-section-head");
  const modelTitle = element("h2", "lumir-set-section-title");
  const modelNote = element("span", "lumir-set-section-note");
  modelHead.append(modelTitle, modelNote);
  const modelPane = element("div", "lumir-set-pane lumir-set-pane-model");
  const modelSource = element("p", "lumir-set-source");
  const modelDiags = element("div", "lumir-set-diags");
  const providerLayout = element("div", "lumir-set-provider-layout");
  const rail = element("aside", "lumir-set-rail");
  const railHead = element("div", "lumir-set-rail-head");
  const providerList = element("div", "lumir-set-provider-list");
  providerList.setAttribute("role", "group");
  const addButton = button("lumir-set-add", "");
  rail.append(railHead, providerList, addButton);
  const form = element("div", "lumir-set-form");
  form.tabIndex = -1;
  providerLayout.append(rail, form);
  modelPane.append(modelSource, modelDiags, providerLayout);
  modelSection.append(modelHead, modelPane);

  const automationSection = element("section", "lumir-set-section");
  const automationHead = element("div", "lumir-set-section-head");
  const automationTitle = element("h2", "lumir-set-section-title");
  const automationNote = element("span", "lumir-set-section-note");
  automationHead.append(automationTitle, automationNote);
  const automationPane = element("div", "lumir-set-pane lumir-set-pane-automation");
  const automationBody = element("p", "lumir-set-source");
  const automationDiags = element("div", "lumir-set-diags");
  const automationList = element("div", "lumir-set-auto-list");
  // 审查模型：自动化节内、两个命名目标之后、网页访问之前的独立区域（不新增顶层分区）。
  const reviewArea = element("section", "lumir-set-review");
  reviewArea.dataset.review = "";
  const reviewTitle = element("h3", "lumir-set-review-title");
  const reviewTargets = element("div", "lumir-set-auto-target");
  const reviewSelectors = element("div", "lumir-set-target-slots");
  reviewTargets.append(reviewSelectors);
  const reviewNote = element("p", "lumir-set-auto-effective");
  reviewArea.append(reviewTitle, reviewTargets, reviewNote);
  const webAccess = element("section", "lumir-set-web");
  webAccess.dataset.webAccess = "";
  automationPane.append(automationBody, automationDiags, automationList, reviewArea, webAccess);
  automationSection.append(automationHead, automationPane);

  body.append(bannerSlot, readingSection, modelSection, automationSection);

  const foot = element("footer", "lumir-set-foot");
  const resetPageButton = button("lumir-set-btn lumir-set-btn-ghost", "");
  const statusLine = element("span", "lumir-set-status");
  statusLine.setAttribute("role", "status");
  statusLine.setAttribute("aria-live", "polite");
  const spacer = element("span", "lumir-set-spacer");
  const discardBox = element("div", "lumir-set-discard");
  const discardTitle = element("span", "lumir-set-discard-title");
  const discardContinue = button("lumir-set-btn", "");
  const discardConfirm = button("lumir-set-btn lumir-set-btn-danger", "");
  discardBox.append(discardTitle, discardContinue, discardConfirm);
  const actions = element("div", "lumir-set-actions");
  const cancelButton = button("lumir-set-btn", "");
  const saveButton = button("lumir-set-btn lumir-set-btn-primary", "");
  actions.append(cancelButton, saveButton);
  // 底栏错误态旁的跳转动作（change add-eink-error-markers-dec11）：被挡 =「转到第一处」，写盘失败 =
  // 「转到说明」；其余状态隐藏。紧跟状态行，Tab 序与视觉序一致。
  const statusJump = button("lumir-set-btn lumir-set-status-jump", "");
  statusJump.hidden = true;
  statusJump.addEventListener("click", () => {
    if (mode === "blocked") jumpToFirstError();
    else if (mode === "saveFailed") focusOutlet(bannerSlot.querySelector<HTMLElement>('[data-banner="save-error"]'));
  });
  foot.append(resetPageButton, statusLine, statusJump, spacer, discardBox, actions);

  card.append(head, body, foot);
  overlay.append(card);
  deps.mount.append(overlay);
  deps.contentWidth.register(widthRange, widthOutput);
  deps.contentWidth.registerHarness({
    checkbox: harnessToggle,
    range: harnessRange,
    output: harnessOutput,
    details: harnessDetails,
  });

  // ── 状态 ────────────────────────────────────────────────────────────────
  interface AutomationRow {
    switchEl: HTMLButtonElement;
    badge: HTMLElement;
    restore: HTMLButtonElement;
    targets: HTMLElement | null;
    note: HTMLElement | null;
    restart: HTMLElement | null;
    /** 该行当前挂着的后端错误节点（命名行才有）。行是持久 DOM，节点必须自己持有才能在下一次
     *  重绘 / 编辑清错时移除（P2-4 r2）。 */
    error: HTMLElement | null;
  }

  let snapshot: SettingsSnapshot | null = null;
  let draft: Draft | null = null;
  let mode: PanelMode = "loading";
  let errors: FieldErrors = emptyFieldErrors();
  let conflictRevision: string | null = null;
  let attachmentTurnedOn = false;
  let advanced = false;
  let discardPending = false;
  let lastError: string | null = null;
  let returnFocus: HTMLElement | null = null;
  const automationRows = new Map<AutomationKey, AutomationRow>();
  /** 审查目标区的后端错误节点（持久区域；重绘 / 编辑时先撤旧节点）。 */
  let reviewError: HTMLElement | null = null;

  function locked(): boolean {
    return mode === "saving" || mode === "fileInvalid" || draft === null;
  }

  function dirty(): boolean {
    return draft !== null && draftIsDirty(draft);
  }

  // ── 文案 ────────────────────────────────────────────────────────────────
  function relabel(): void {
    title.textContent = t(C.title);
    closeButton.setAttribute("aria-label", t(C.closeLabel));
    closeButton.title = t(C.closeLabel);
    readingTitle.textContent = t(C.sectionReading);
    readingNote.textContent = t(C.contentWidthNote);
    widthLabel.textContent = t(C.contentWidthLabel);
    widthHint.textContent = t(C.contentWidthHint);
    harnessToggleText.textContent = HARNESS_WIDTH_TOGGLE_LABEL();
    harnessLabel.textContent = HARNESS_WIDTH_LABEL();
    deps.contentWidth.sync();
    languageLabel.textContent = t(C.languageLabel);
    languageHint.textContent = t(C.languageHint);
    languageSelect.value = deps.language.current();
    languageSelect.setAttribute("aria-label", t(C.languageLabel));
    modelTitle.textContent = t(C.sectionModel);
    modelNote.textContent = t(C.modelNote);
    automationTitle.textContent = t(C.sectionAutomation);
    automationNote.textContent = t(C.automationNote);
    automationBody.textContent = t(C.automationBody);
    providerList.setAttribute("aria-label", t(C.providerListAria));
    addButton.textContent = t(C.providerAdd);
    resetPageButton.textContent = t(C.resetPage);
    discardTitle.textContent = t(C.discardTitle);
    discardContinue.textContent = t(C.discardContinue);
    discardConfirm.textContent = t(C.discardConfirm);
    cancelButton.textContent = t(C.deleteCancel);
    saveButton.textContent = mode === "saving" ? t(C.statusSaving) : t(C.save);
    subtitle.textContent = snapshot === null ? "" : t(C.subtitle, { path: snapshot.path });
    modelSource.textContent = snapshot === null ? "" : t(C.modelSource, { path: snapshot.path });
    if (!overlay.hidden && draft !== null) render();
  }

  // ── 渲染 ────────────────────────────────────────────────────────────────
  function render(): void {
    // 横幅先渲染且**不依赖快照**：`settings_get` 失败时 snapshot 为 null，若只在快照就绪后
    // 才画横幅，用户会一直停在「正在读取配置文件…」（r1 P2-4）。
    renderBanner();
    if (draft === null || snapshot === null) {
      renderLoading();
      return;
    }
    // 副标题与清单来源取自快照：`relabel()` 在取数之前跑过一次（那时 snapshot 还是 null），
    // 取数落地后必须在这里补一次，否则整个面板会停在没有路径 / 没有来源说明的状态。
    subtitle.textContent = t(C.subtitle, { path: snapshot.path });
    modelSource.textContent = t(C.modelSource, { path: snapshot.path });
    renderModelPane();
    renderAutomation();
    renderWebAccess();
    renderDiagnostics();
    renderFooter();
  }

  function renderLoading(): void {
    subtitle.textContent = "";
    modelSource.textContent = "";
    railHead.textContent = "";
    providerList.replaceChildren();
    form.replaceChildren(element("p", "lumir-set-hint", t(C.statusLoading)));
    automationList.replaceChildren();
    automationRows.clear();
    reviewTitle.textContent = "";
    reviewSelectors.replaceChildren();
    reviewNote.textContent = "";
    reviewError?.remove();
    reviewError = null;
    webAccess.replaceChildren();
    renderFooter();
  }

  function renderFooter(): void {
    // 底栏「取消」是第四条关闭路径（与 × / Escape / 点遮罩同义）：只有保存中禁用。读取中 /
    // 读取失败也允许关——那时草稿还没有内容，没有什么可丢弃的。
    cancelButton.disabled = mode === "saving";
    widthRange.disabled = locked();
    // Harness 栏宽入口与编辑器 range 同一锁定口径（保存中 / 读取失败时禁用全部编辑控件）。
    harnessToggle.disabled = locked();
    harnessRange.disabled = locked();
    // 界面语言设置项同口径：保存请求进行中与其它编辑控件一起禁用。
    languageSelect.disabled = locked();
    if (snapshot === null) {
      const failed = lastError !== null;
      statusLine.textContent = failed ? t(C.statusLoadFailed) : t(C.statusLoading);
      statusLine.dataset.tone = failed ? "error" : "clean";
      statusJump.hidden = true;
      resetPageButton.disabled = true;
      saveButton.disabled = true;
      discardBox.hidden = true;
      actions.hidden = false;
      return;
    }
    const status = statusFor(mode, attachmentTurnedOn, errorCount(errors));
    statusLine.textContent = status.text;
    statusLine.dataset.tone = status.tone;
    statusJump.hidden = mode !== "blocked" && mode !== "saveFailed";
    statusJump.textContent = mode === "saveFailed" ? t(C.jumpDetails) : t(C.jumpFirst);
    resetPageButton.disabled = locked();
    resetPageButton.hidden = mode === "fileInvalid";
    closeButton.disabled = mode === "saving";
    // 冲突态只走横幅里的两个动作（重新载入 / 仍然保存）；底栏的保存按钮用的是打开时的旧
    // revision，再点只会再冲突一次。
    saveButton.disabled = locked() || !dirty() || mode === "conflict";
    saveButton.textContent = mode === "saving" ? t(C.statusSaving) : t(C.save);
    discardBox.hidden = !discardPending;
    actions.hidden = discardPending;
  }

  function renderBanner(): void {
    bannerSlot.replaceChildren();
    // 粘顶只给「保存被挡的汇总」与「写盘失败的说明」两种横幅；其余（读取失败 / 文件无效 / 冲突）照旧。
    bannerSlot.classList.remove("is-sticky");
    if (snapshot === null) {
      if (lastError === null) return;
      const banner = element("div", "lumir-set-banner is-danger lumir-set-error-outlet");
      banner.dataset.banner = "load-error";
      banner.tabIndex = -1;
      banner.append(element("div", "lumir-set-banner-title", t(C.loadFailedTitle)));
      banner.append(element("p", "lumir-set-banner-body", lastError));
      bannerSlot.append(banner);
      return;
    }
    if (snapshot.file.state === "invalid") {
      const banner = element("div", "lumir-set-banner is-danger");
      banner.dataset.banner = "file";
      banner.append(element("div", "lumir-set-banner-title", t(C.fileInvalidTitle)));
      banner.append(element("p", "lumir-set-banner-body", fileInvalidBody(snapshot.file)));
      banner.append(element("p", "lumir-set-banner-body", t(C.fileInvalidBody, { path: snapshot.path })));
      bannerSlot.append(banner);
      return;
    }
    if (mode === "conflict") {
      const banner = element("div", "lumir-set-banner is-warn");
      banner.dataset.banner = "conflict";
      banner.append(element("div", "lumir-set-banner-title", t(C.conflictTitle)));
      banner.append(element("p", "lumir-set-banner-body", t(C.conflictBody)));
      const bannerActions = element("div", "lumir-set-banner-actions");
      const reload = button("lumir-set-btn", t(C.reload));
      reload.addEventListener("click", () => {
        void reloadFromDisk();
      });
      const force = button("lumir-set-btn lumir-set-btn-primary", t(C.forceSave));
      force.addEventListener("click", () => void save(true));
      bannerActions.append(reload, force);
      banner.append(bannerActions);
      bannerSlot.append(banner);
      return;
    }
    if (lastError !== null) {
      const banner = element("div", "lumir-set-banner is-danger lumir-set-error-outlet");
      banner.dataset.banner = "save-error";
      banner.tabIndex = -1;
      banner.append(element("p", "lumir-set-banner-body", lastError));
      bannerSlot.append(banner);
      // 写盘失败：说明横幅粘在正文区顶部，用户滚到页面下半部也看得到（settings「保存被挡与保存
      // 失败的指引」）。
      if (mode === "saveFailed") bannerSlot.classList.add("is-sticky");
    }
    // 汇总横幅（change add-eink-error-markers-dec11，取代改前只列「当前使用项 / 文件级」的通用错误
    // 横幅）：逐条列出本次**所有**需要修正的错误——字段显示名 + 原因；有控件的条目字段名是按钮，
    // 点击把控件滚入视野并聚焦（控件属于别的 provider / 收起的「高级」时先切过去）。条目与底栏
    // 计数同源（fieldErrorEntries）。
    const entries = fieldErrorEntries(errors);
    if (entries.length > 0) {
      const banner = element("div", "lumir-set-banner is-danger lumir-set-error-outlet");
      banner.dataset.banner = "field-errors";
      banner.tabIndex = -1;
      banner.append(element("div", "lumir-set-banner-title", t(C.summaryTitle, { count: entries.length })));
      const list = element("ul", "lumir-set-summary-list");
      for (const entry of entries) {
        const row = element("li", "lumir-set-summary-item");
        const label = entryLabel(entry);
        if (label !== null && hasJumpTarget(entry)) {
          const link = button("lumir-set-summary-link", label);
          link.addEventListener("click", () => jumpToEntry(entry));
          row.append(link, document.createTextNode(t(C.summaryReason, { message: entry.message })));
        } else if (label !== null) {
          row.append(element("span", "lumir-set-diag-path", label));
          row.append(document.createTextNode(entry.message));
        } else {
          row.append(document.createTextNode(entry.message));
        }
        list.append(row);
      }
      banner.append(list);
      bannerSlot.append(banner);
      bannerSlot.classList.add("is-sticky");
    }
  }

  /** 汇总条目的字段显示名：取各控件当时的标签文案；属于某个 provider 的字段前缀 provider id
   *  （错误可能落在当前没选中的那一条上）。没有控件的条目：当前使用项沿用配置路径，文件级无名。 */
  function entryLabel(entry: FieldErrorEntry): string | null {
    switch (entry.kind) {
      case "addId":
        return t(C.addIdLabel);
      case "apiKey":
        return `${entry.providerId} · ${t(C.apiKey)}`;
      case "baseUrl":
        return `${entry.providerId} · ${t(C.baseUrl)}`;
      case "wireApi":
        return `${entry.providerId} · ${t(C.wire)}`;
      case "model": {
        const field = entry.field === "id" ? t(C.modelId) : entry.field === "window" ? t(C.modelWindow) : t(C.models);
        return `${entry.providerId} · ${field} #${entry.index + 1}`;
      }
      case "provider":
        return entry.providerId;
      case "active":
        return "harness.provider";
      case "sessionNaming":
        return t(C.sessionNaming);
      case "attachmentNaming":
        return t(C.attachmentNaming);
      case "review":
        return t(C.reviewTitle);
      case "web":
        return t(C.webTitle);
      case "file":
        return null;
    }
  }

  /** 有没有可跳转的控件：当前使用项与文件级错误没有专属控件，条目只读（文字仍在横幅里）。 */
  function hasJumpTarget(entry: FieldErrorEntry): boolean {
    return entry.kind !== "active" && entry.kind !== "file";
  }

  /** 让条目对应的控件出现在 DOM 里（必要时切 provider；Wire 在「高级」里时先展开），返回要聚焦的元素。 */
  function revealEntry(entry: FieldErrorEntry): HTMLElement | null {
    if (draft === null) return null;
    const ensureProvider = (id: string, expandAdvanced: boolean): void => {
      if (draft === null) return;
      const index = draft.providers.findIndex((provider) => provider.id === id);
      const needsSwitch = index >= 0 && (draft.selection !== id || draft.add !== null);
      if (expandAdvanced) advanced = true;
      if (needsSwitch) selectProvider(index);
      else if (expandAdvanced) renderModelPane();
    };
    switch (entry.kind) {
      case "addId": {
        if (draft.add !== null) return card.querySelector<HTMLElement>("#lumir-set-add-id");
        const rejected = draft.providers.find((provider) => provider.idError !== null);
        if (rejected !== undefined) ensureProvider(rejected.id, false);
        return card.querySelector<HTMLElement>("#lumir-set-draft-id");
      }
      case "apiKey":
        ensureProvider(entry.providerId, false);
        return card.querySelector<HTMLElement>("#lumir-set-api-key");
      case "baseUrl":
        // Base URL 在基础区（change propose-provider-base-url-visible-dec11），不必展开「高级」。
        ensureProvider(entry.providerId, false);
        return card.querySelector<HTMLElement>("#lumir-set-base-url");
      case "wireApi":
        ensureProvider(entry.providerId, true);
        return card.querySelector<HTMLElement>("#lumir-set-wire");
      case "model": {
        ensureProvider(entry.providerId, false);
        const row = card.querySelector<HTMLElement>(`.lumir-set-model-row[data-model-index="${entry.index}"]`);
        return row?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? row?.querySelector<HTMLElement>("input") ?? null;
      }
      case "provider":
        ensureProvider(entry.providerId, false);
        return document.getElementById(providerErrorId(entry.providerId));
      case "sessionNaming":
        return card.querySelector<HTMLElement>('[data-error-outlet="session"]');
      case "attachmentNaming":
        return card.querySelector<HTMLElement>('[data-error-outlet="attachment"]');
      case "review":
        return card.querySelector<HTMLElement>('[data-error-outlet="review"]');
      case "web":
        return card.querySelector<HTMLElement>('[data-error-outlet="web"]');
      case "active":
      case "file":
        return null;
    }
  }

  function focusOutlet(target: HTMLElement | null): void {
    if (target === null) return;
    target.scrollIntoView({ block: "center" });
    // 粘顶横幅（汇总 / 写盘失败）会盖住正文区顶部：滚完若目标仍有一部分落在横幅槽下面，再把正文
    // 往回滚出重叠量（+8px 留白）。目标本身在横幅里（「转到说明」）时不用让。
    if (bannerSlot.classList.contains("is-sticky") && !bannerSlot.contains(target)) {
      const overlap = bannerSlot.getBoundingClientRect().bottom - target.getBoundingClientRect().top;
      if (overlap > 0) body.scrollTop -= overlap + 8;
    }
    target.focus({ preventScroll: true });
  }

  function jumpToEntry(entry: FieldErrorEntry): void {
    focusOutlet(revealEntry(entry));
  }

  /** 底栏「转到第一处」：第一条有控件的错误；全是无控件错误时落到汇总横幅本身。 */
  function jumpToFirstError(): void {
    const first = fieldErrorEntries(errors).find((entry) => hasJumpTarget(entry));
    const target = first === undefined ? null : revealEntry(first);
    focusOutlet(target ?? bannerSlot.querySelector<HTMLElement>('[data-banner="field-errors"]'));
  }

  function renderDiagnostics(): void {
    if (snapshot === null) return;
    const automationScoped = (path: string | null): boolean =>
      path !== null && /^harness\.(session_naming|attachment_naming|auto_compact|subagents|review)\b/.test(path);
    fillDiagnostics(modelDiags, snapshot.diagnostics.filter((entry) => !automationScoped(entry.path)));
    fillDiagnostics(automationDiags, snapshot.diagnostics.filter((entry) => automationScoped(entry.path)));
  }

  function fillDiagnostics(slot: HTMLElement, entries: SettingsSnapshot["diagnostics"]): void {
    slot.replaceChildren();
    slot.hidden = entries.length === 0;
    if (entries.length === 0) return;
    const callout = element("div", "lumir-set-diag");
    callout.append(element("div", "lumir-set-diag-title", t(C.diagnosticsTitle)));
    const list = element("ul", "lumir-set-diag-list");
    for (const entry of entries) {
      const item = element("li", "lumir-set-diag-item");
      if (entry.path !== null) item.append(element("span", "lumir-set-diag-path", entry.path));
      // 诊断是第三条后端信封（`ConfigDiagnostic{code, path, message}`）：与 CommandError /
      // 字段错误同一条「Rust 只发 code + 人话兜底，上屏取文案表」的口径。没有 params 通道，
      // 模板不带占位；未知 code / 缺参回落 message（`errorText` 的既有兜底）。
      item.append(document.createTextNode(errorText(entry)));
      list.append(item);
    }
    callout.append(list);
    slot.append(callout);
  }

  // ── provider 列表与表单 ─────────────────────────────────────────────────
  function statusLabel(status: ProviderStatus): string {
    switch (status) {
      case "invalid":
        return t(C.statusIgnored);
      case "missing_api_key":
        return t(C.statusMissingKey);
      case "missing_models":
        return t(C.statusMissingModels);
      case "missing_base_url":
        return t(C.statusMissingBaseUrl);
      default:
        return t(C.statusOk);
    }
  }

  function presetLabel(preset: ProviderPreset | null): string {
    switch (preset) {
      case "kimi":
        return t(C.presetKimi);
      case "deepseek":
        return t(C.presetDeepseek);
      case "anthropic":
        return t(C.presetAnthropic);
      case "generic":
        return t(C.presetGeneric);
      default:
        return t(C.unknownPreset);
    }
  }
  /** provider 列表行的短标签（D1155）。列表 rail 固定 176px：完整标签（D725）会把 provider id
   *  与标签本身一起挤成省略号（实测 id 45/70、标签 96/150），因此视觉面只保留预设的类别词；
   *  完整标签仍用于添加表单 / 编辑表单头 / 只读预设字段与列表行的 aria-label（D725 是唯一真源）。 */
  function presetListLabel(preset: ProviderPreset | null): string {
    return preset === "generic" ? t(C.presetGenericList) : presetLabel(preset);
  }

  function renderModelPane(): void {
    if (draft === null) return;
    const currentDraft = draft;
    providerList.replaceChildren();
    const providers = visibleProviders(draft);
    railHead.textContent = providers.length === 0 ? t(C.providerRail) : `${t(C.providerRail)} ${providers.length}`;
    addButton.disabled = locked();
    providers.forEach((provider) => {
      const providerIndex = currentDraft.providers.indexOf(provider);
      const row = element("button", "lumir-set-provider-row");
      row.type = "button";
      row.dataset.providerId = provider.id;
      row.dataset.providerIndex = String(providerIndex);
      row.setAttribute("aria-current", String(currentDraft.selection === provider.id));
      // 可用状态对辅助技术可达（视觉面是状态点 + 表单头徽标；读屏名把 id / 预设 / 状态一次说全）。
      row.setAttribute(
        "aria-label",
        t(C.providerRowAria, {
          id: provider.id,
          preset: presetLabel(provider.preset),
          status: statusLabel(provider.status),
        }),
      );
      // 保存中禁用 provider 切换（design §11.7：避免请求期间的编辑被返回快照覆盖）。
      row.disabled = locked();
      if (currentDraft.selection === provider.id) row.classList.add("is-on");
      const dot = element("span", "lumir-set-dot");
      dot.classList.add(provider.status === "ok" ? "is-ok" : "is-warn");
      dot.setAttribute("aria-hidden", "true");
      row.append(dot, element("span", "lumir-set-pname", provider.id));
      row.append(element("span", "lumir-set-ppreset", `· ${presetListLabel(provider.preset)}`));
      if (currentDraft.active === provider.id) row.append(element("span", "lumir-set-current", t(C.currentBadge)));
      row.addEventListener("click", () => selectProvider(providerIndex));
      providerList.append(row);
    });
    renderForm();
  }

  function renderForm(): void {
    if (draft === null) return;
    form.replaceChildren();
    if (draft.add !== null) {
      renderAddForm();
      return;
    }
    if (draft.remove !== null) {
      renderDeleteForm();
      return;
    }
    const focused = draft.focusedIndex === null ? null : (draft.providers[draft.focusedIndex] ?? null);
    const provider = focused !== null && !focused.removed ? focused : findProvider(draft, draft.selection);
    if (provider === null) renderEmptyState();
    else renderProviderForm(provider);
  }

  function renderEmptyState(): void {
    const empty = element("div", "lumir-set-empty");
    empty.append(element("h3", "lumir-set-empty-title", t(C.emptyTitle)));
    empty.append(element("p", "lumir-set-empty-body", t(C.emptyBody)));
    const action = button("lumir-set-btn lumir-set-btn-primary", t(C.emptyAction));
    action.disabled = locked();
    action.addEventListener("click", () => openAdd());
    empty.append(action);
    form.append(empty);
  }

  function renderAddForm(): void {
    if (draft === null || draft.add === null || snapshot === null) return;
    const addForm = draft.add;
    const wrap = element("div", "lumir-set-add-card");
    wrap.append(element("div", "lumir-set-form-title", t(C.addTitle)));
    wrap.append(element("p", "lumir-set-hint", t(C.addSub)));

    const idField = element("div", "lumir-set-field");
    const idHead = element("div", "lumir-set-field-head");
    const idLabel = element("label", "lumir-set-label", t(C.addIdLabel));
    idLabel.htmlFor = "lumir-set-add-id";
    idHead.append(idLabel, element("span", "lumir-set-field-state", t(C.addIdState)));
    const idInput = element("input", "lumir-set-input lumir-set-mono");
    idInput.id = "lumir-set-add-id";
    idInput.type = "text";
    idInput.autocomplete = "off";
    idInput.spellcheck = false;
    idInput.placeholder = t(C.addIdPlaceholder);
    idInput.value = addForm.id;
    idInput.readOnly = locked();
    idInput.addEventListener("input", () => {
      if (draft === null || draft.add === null) return;
      draft.add.id = idInput.value;
      draft.add.error = null;
      errors.addId = null;
      idInput.removeAttribute("aria-invalid");
    });
    idField.append(idHead, idInput, element("p", "lumir-set-hint", t(C.addIdHint)));
    const idError = errors.addId ?? addForm.error;
    if (idError !== null) {
      idInput.setAttribute("aria-invalid", "true");
      idInput.setAttribute("aria-errormessage", "lumir-set-add-id-error");
      const node = element("p", "lumir-set-field-error", idError);
      node.id = "lumir-set-add-id-error";
      idField.append(node);
    }
    wrap.append(idField);

    const presetField = element("div", "lumir-set-field");
    presetField.append(element("div", "lumir-set-label", t(C.presetLabel)));
    const row = element("div", "lumir-set-preset-row");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", t(C.presetGroupAria));
    const addPresets: ProviderPreset[] = ["kimi", "deepseek", "anthropic", "generic"];
    for (const preset of addPresets) {
      const optionEl = element("button", "lumir-set-preset");
      optionEl.type = "button";
      optionEl.dataset.preset = preset;
      optionEl.setAttribute("aria-pressed", String(addForm.preset === preset));
      if (addForm.preset === preset) optionEl.classList.add("is-on");
      optionEl.disabled = locked() || capabilityOf(snapshot, preset) === null;
      optionEl.append(element("span", "lumir-set-preset-name", presetLabel(preset)));
      optionEl.append(
        element(
          "span",
          "lumir-set-preset-desc",
          preset === "kimi"
            ? t(C.presetKimiDesc)
            : preset === "deepseek"
              ? t(C.presetDeepseekDesc)
              : preset === "anthropic"
                ? t(C.presetAnthropicDesc)
                : t(C.presetGenericDesc),
        ),
      );
      optionEl.addEventListener("click", () => {
        if (draft === null || draft.add === null) return;
        draft.add.preset = preset;
        renderForm();
      });
      row.append(optionEl);
    }
    presetField.append(row);
    wrap.append(presetField);

    const actionsRow = element("div", "lumir-set-form-actions");
    const cancel = button("lumir-set-btn", t(C.deleteCancel));
    cancel.disabled = locked();
    cancel.addEventListener("click", () => {
      if (draft === null) return;
      draft.add = null;
      renderForm();
    });
    const confirm = button("lumir-set-btn lumir-set-btn-primary", t(C.addConfirm));
    confirm.disabled = locked();
    confirm.addEventListener("click", () => confirmAdd());
    actionsRow.append(cancel, confirm);
    wrap.append(actionsRow);
    form.append(wrap);
  }

  function confirmAdd(): void {
    if (draft === null || draft.add === null || snapshot === null) return;
    const id = draft.add.id.trim();
    const preset = draft.add.preset;
    draft.add = null;
    addProviderDraft(draft, id, preset, capabilityOf(snapshot, preset));
    markDirty();
    render();
    focusAfterRender(`.lumir-set-provider-row[data-provider-index="${draft.focusedIndex}"]`);
  }

  function renderProviderForm(provider: DraftProvider): void {
    if (snapshot === null) return;
    const wrap = element("div", "lumir-set-provider-form");

    const headRow = element("div", "lumir-set-provider-head");
    headRow.append(element("span", "lumir-set-provider-title", provider.id));
    headRow.append(element("span", "lumir-set-provider-sub", presetLabel(provider.preset)));
    const status = element("span", "lumir-set-provider-status");
    status.dataset.tone = provider.status === "ok" ? "ok" : "warn";
    status.textContent = statusLabel(provider.status);
    headRow.append(status);
    if (draft?.active === provider.id) {
      headRow.append(element("span", "lumir-set-current", t(C.currentBadge)));
    } else if (!provider.ignored) {
      const setCurrent = button("lumir-set-btn lumir-set-btn-ghost", t(C.setCurrent));
      setCurrent.disabled = locked();
      setCurrent.addEventListener("click", () => {
        if (draft === null) return;
        // 引用持有者是**这一条**（同 id 的另一条不算），改名 / 删除时按它判。
        setActiveDraft(draft, provider);
        markDirty();
        render();
      });
      headRow.append(setCurrent);
    }
    wrap.append(headRow);

    if (provider.ignored) {
      const note = element("div", "lumir-set-ignore-note");
      note.append(element("p", "lumir-set-hint", t(C.providerIgnoredBody)));
      const reason = errors.provider[provider.id];
      if (reason !== undefined) {
        const node = element("p", "lumir-set-field-error", reason);
        node.id = providerErrorId(provider.id);
        node.tabIndex = -1;
        note.append(node);
      }
      // 装载期诊断挂在这一条上（键路径 + 原因，spec「provider 条目诊断挂在条目上」）：
      // 只取 `harness.providers.<id>` 及其后代的诊断，其它条目的问题不串到这一行。
      const prefix = `harness.providers.${provider.id}`;
      const scoped =
        snapshot === null
          ? []
          : snapshot.diagnostics.filter(
              (entry) => entry.path !== null && (entry.path === prefix || entry.path.startsWith(`${prefix}.`)),
            );
      for (const entry of scoped) {
        const line = element("p", "lumir-set-hint");
        line.append(element("span", "lumir-set-diag-path", entry.path ?? ""));
        line.append(document.createTextNode(errorText(entry)));
        note.append(line);
      }
      wrap.append(note);
      wrap.append(renderDangerZone(provider));
      form.append(wrap);
      return;
    }

    if (provider.added) wrap.append(renderDraftIdField(provider));
    wrap.append(renderKeyField(provider));
    wrap.append(renderModelsField(provider));
    wrap.append(renderBaseUrlField(provider));
    wrap.append(renderAdvanced(provider));
    wrap.append(renderDangerZone(provider));
    form.append(wrap);
  }

  /** 尚未落盘的新增条目的 id 编辑面（P1-1 r1）：新增被后端按 id 拒绝时，用户在这里就地改名，
   *  已填的 Key / 模型 / Base URL 全部保留。落盘后 id 不可变，本控件不再出现。 */
  function renderDraftIdField(provider: DraftProvider): HTMLElement {
    const field = element("div", "lumir-set-field");
    const head = element("div", "lumir-set-field-head");
    const label = element("label", "lumir-set-label", t(C.addIdLabel));
    label.htmlFor = "lumir-set-draft-id";
    head.append(label, element("span", "lumir-set-field-state", t(C.addIdState)));
    const input = element("input", "lumir-set-input lumir-set-mono");
    input.id = "lumir-set-draft-id";
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = t(C.addIdPlaceholder);
    input.value = provider.id;
    input.readOnly = locked();
    input.addEventListener("input", () => {
      renameDraftProvider(provider, input.value);
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-errormessage");
      const existing = field.querySelector(".lumir-set-field-error");
      if (existing !== null) existing.remove();
    });
    // 不在 change / blur 上整页重绘：重绘会把用户紧接着点向的按钮从 DOM 里换掉，
    // 那一次点击（mousedown 落在旧节点、mouseup 落在新节点）就静默丢失（r1 DOM 回归实测）。
    input.addEventListener("blur", () => renderFooter());
    field.append(head, input, element("p", "lumir-set-hint", t(C.addIdHint)));
    if (provider.idError !== null) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-errormessage", "lumir-set-draft-id-error");
      const node = element("p", "lumir-set-field-error", provider.idError);
      node.id = "lumir-set-draft-id-error";
      field.append(node);
    }
    return field;
  }

  function renderKeyField(provider: DraftProvider): HTMLElement {
    const field = element("div", "lumir-set-field");
    const head = element("div", "lumir-set-field-head");
    const label = element("label", "lumir-set-label", t(C.apiKey));
    label.htmlFor = "lumir-set-api-key";
    head.append(label);
    const pending = provider.keyEdit?.kind === "replace";
    const state = element(
      "span",
      "lumir-set-field-state",
      pending ? t(C.keyStatePending) : provider.hasKey ? t(C.keyStateSet) : t(C.keyStateUnset),
    );
    head.append(state);
    const row = element("div", "lumir-set-key-row");
    const input = element("input", "lumir-set-input");
    input.id = "lumir-set-api-key";
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = provider.keyEdit?.kind === "replace" ? provider.keyEdit.value : "";
    input.placeholder = provider.hasKey
      ? t(C.keyPlaceholderSet, { hint: provider.keyHint ?? "…" })
      : t(C.keyPlaceholderUnset);
    input.readOnly = locked();
    input.addEventListener("input", () => {
      provider.keyEdit = keyEditForInput(provider, input.value);
      // 显示与实际草稿一致：替换中 = 待保存；空输入 = 按草稿意图（清除 / 未改）回到盘上事实。
      provider.hasKey = provider.keyEdit === null && provider.keyWasSet;
      state.textContent =
        provider.keyEdit?.kind === "replace"
          ? t(C.keyStatePending)
          : provider.hasKey
            ? t(C.keyStateSet)
            : t(C.keyStateUnset);
      markDirty();
      renderFooter();
    });
    const replace = button("lumir-set-btn lumir-set-btn-ghost", t(C.keyReplace));
    replace.disabled = locked();
    replace.addEventListener("click", () => {
      input.focus();
      input.select();
    });
    const clear = button("lumir-set-btn lumir-set-btn-ghost", t(C.keyClear));
    clear.disabled = locked() || (!provider.hasKey && provider.keyEdit === null);
    clear.addEventListener("click", () => {
      provider.keyEdit = { kind: "clear", value: "" };
      // 草稿显示同步：清掉后就是「未配置」，不能还挂着「已配置 · …末 4 位」（P2-6 r1）。
      provider.hasKey = false;
      provider.keyHint = null;
      markDirty();
      render();
    });
    row.append(input, replace, clear);
    field.append(head, row);
    field.append(element("p", "lumir-set-hint", provider.preset === "generic" ? t(C.keyNoteGeneric) : t(C.keyNote)));
    const keyError = errors.apiKey[provider.id];
    if (keyError !== undefined) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-errormessage", `lumir-set-key-error-${provider.id}`);
      const node = element("p", "lumir-set-field-error", keyError);
      node.id = `lumir-set-key-error-${provider.id}`;
      field.append(node);
    }
    return field;
  }

  function renderModelsField(provider: DraftProvider): HTMLElement {
    const field = element("div", "lumir-set-field lumir-set-models-field");
    const head = element("div", "lumir-set-models-head");
    head.append(element("span", "lumir-set-label", t(C.models)));
    const addModelButton = button("lumir-set-btn lumir-set-btn-ghost", t(C.modelAdd));
    addModelButton.disabled = locked();
    addModelButton.addEventListener("click", () => addModelRow(provider));
    head.append(addModelButton);
    field.append(head);
    const jsonGate = jsonObjectGate(provider);
    if (jsonGate === "unsupported") {
      field.append(element("p", "lumir-set-inline-warning", t(C.jsonUnsupported)));
    } else if (jsonGate === "stale") {
      field.append(element("p", "lumir-set-inline-warning", t(C.jsonStale)));
    }
    field.append(renderModelTable(provider));
    field.append(
      element(
        "p",
        "lumir-set-hint",
        snapshot === null
          ? ""
          : t(C.modelsHint, {
              min: Number(snapshot.capabilities.model_window_min),
              max: Number(snapshot.capabilities.model_window_max).toLocaleString("en-US"),
            }),
      ),
    );
    const providerError = errors.provider[provider.id];
    if (providerError !== undefined) {
      const node = element("p", "lumir-set-field-error", providerError);
      // 汇总横幅的跳转目标（没有单一输入框的条目级错误）：可程序聚焦、不进 Tab 序。
      node.id = providerErrorId(provider.id);
      node.tabIndex = -1;
      field.append(node);
    }
    return field;
  }

  function renderModelTable(provider: DraftProvider): HTMLElement {
    const table = element("div", "lumir-set-model-table");
    const headRow = element("div", "lumir-set-model-head");
    headRow.setAttribute("aria-hidden", "true");
    for (const label of [t(C.modelId), t(C.modelEffort), t(C.modelVision), t(C.modelJson), t(C.modelWindow), ""]) {
      headRow.append(element("span", "lumir-set-model-head-cell", label));
    }
    table.append(headRow);
    if (provider.models.length === 0) {
      table.append(element("p", "lumir-set-models-empty", t(C.modelsEmpty)));
      return table;
    }
    provider.models.forEach((rowModel, index) => {
      const row = element("div", "lumir-set-model-row");
      row.dataset.modelIndex = String(index);
      const idInput = element("input", "lumir-set-mi lumir-set-mono");
      idInput.type = "text";
      idInput.value = rowModel.id;
      idInput.placeholder = t(C.modelId);
      idInput.setAttribute("aria-label", t(C.modelRowIdAria, { n: index + 1 }));
      idInput.readOnly = locked();
      idInput.addEventListener("input", () => {
        rowModel.id = idInput.value;
        markModelsEdited(provider);
        markDirty();
        renderFooter();
      });
      const effort = element("input", "lumir-set-cb");
      effort.type = "checkbox";
      effort.checked = rowModel.effort === true;
      effort.setAttribute("aria-label", t(C.modelRowEffortAria, { n: index + 1 }));
      effort.disabled = locked();
      effort.addEventListener("change", () => {
        rowModel.effort = effort.checked;
        markModelsEdited(provider);
        markDirty();
      });
      const vision = element("input", "lumir-set-cb");
      vision.type = "checkbox";
      vision.checked = rowModel.vision === true;
      vision.setAttribute("aria-label", t(C.modelRowVisionAria, { n: index + 1 }));
      vision.disabled = locked();
      vision.addEventListener("change", () => {
        rowModel.vision = vision.checked;
        markModelsEdited(provider);
        markDirty();
      });
      const json = element("input", "lumir-set-cb");
      json.type = "checkbox";
      json.checked = rowModel.json_object === true;
      json.setAttribute("aria-label", t(C.modelRowJsonAria, { n: index + 1 }));
      json.disabled = locked() || jsonObjectGate(provider) !== "ok";
      json.addEventListener("change", () => {
        rowModel.json_object = json.checked;
        markModelsEdited(provider);
        markDirty();
      });
      const windowInput = element("input", "lumir-set-mi lumir-set-win");
      windowInput.type = "number";
      windowInput.step = "1";
      if (snapshot !== null) {
        windowInput.min = String(Number(snapshot.capabilities.model_window_min));
        windowInput.max = String(Number(snapshot.capabilities.model_window_max));
      }
      windowInput.value = rowModel.window === null ? "" : String(rowModel.window);
      windowInput.placeholder = "131072";
      windowInput.setAttribute("aria-label", t(C.modelRowWindowAria, { n: index + 1 }));
      windowInput.readOnly = locked();
      windowInput.addEventListener("input", () => {
        rowModel.window = windowInput.value === "" ? null : Number(windowInput.value);
        markModelsEdited(provider);
        markDirty();
        renderFooter();
      });
      const remove = element("button", "lumir-set-icon-btn lumir-set-row-del", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", t(C.modelRowRemoveAria, { n: index + 1 }));
      remove.disabled = locked();
      remove.addEventListener("click", () => {
        provider.models.splice(index, 1);
        markModelsEdited(provider);
        markDirty();
        render();
      });
      row.append(idInput, effort, vision, json, windowInput, remove);
      const missing = (["effort", "vision", "window"] as const)
        .filter((fieldName) => rowModel[fieldName] === null)
        .map((fieldName) =>
          t(fieldName === "effort" ? C.modelEffort : fieldName === "vision" ? C.modelVision : C.modelWindow),
        );
      if (missing.length > 0) row.append(element("p", "lumir-set-row-note", t(C.modelMissing, { fields: missing.join(" / ") })));
      for (const note of localizeModelNotes(snapshot, provider.id, index, rowModel.notes)) {
        row.append(element("p", "lumir-set-row-note", note));
      }
      const rowError = errors.models[provider.id]?.[index];
      if (rowError?.id !== undefined) {
        idInput.setAttribute("aria-invalid", "true");
        idInput.setAttribute("aria-errormessage", `lumir-set-model-${provider.id}-${index}-id`);
        const node = element("p", "lumir-set-field-error lumir-set-row-error", rowError.id);
        node.id = `lumir-set-model-${provider.id}-${index}-id`;
        row.append(node);
      }
      if (rowError?.window !== undefined) {
        windowInput.setAttribute("aria-invalid", "true");
        windowInput.setAttribute("aria-errormessage", `lumir-set-model-${provider.id}-${index}-win`);
        const node = element("p", "lumir-set-field-error lumir-set-row-error", rowError.window);
        node.id = `lumir-set-model-${provider.id}-${index}-win`;
        row.append(node);
      }
      if (rowError?.other !== undefined) {
        row.append(element("p", "lumir-set-field-error lumir-set-row-error", rowError.other));
      }
      table.append(row);
    });
    return table;
  }

  function markModelsEdited(provider: DraftProvider): void {
    provider.modelsEdit = provider.models.map((row) => ({ ...row }));
  }

  function addModelRow(provider: DraftProvider): void {
    const fallback = snapshot === null ? 131072 : Number(snapshot.defaults.model_window);
    provider.models.push({
      id: "",
      effort: false,
      vision: false,
      json_object: false,
      window: fallback,
      notes: [],
      valid: true,
    });
    markModelsEdited(provider);
    markDirty();
    render();
    const rows = form.querySelectorAll<HTMLInputElement>(".lumir-set-model-row input[type=text]");
    rows[rows.length - 1]?.focus();
  }

  function isCustomBase(provider: DraftProvider): boolean {
    const value = trimTrailingSlash(provider.baseUrlValue.trim());
    if (value === "") return false;
    const official = trimTrailingSlash((provider.presetCapability?.officialBaseUrl ?? "").trim());
    return official === "" || value !== official;
  }

  function renderBaseUrlField(provider: DraftProvider): HTMLElement {
    const baseField = element("div", "lumir-set-field");
    const baseHead = element("div", "lumir-set-field-head");
    const baseLabel = element("label", "lumir-set-label", t(C.baseUrl));
    baseLabel.htmlFor = "lumir-set-base-url";
    baseHead.append(baseLabel);
    const baseRight = element("span", "lumir-set-field-head-right");
    const custom = isCustomBase(provider);
    const baseState = element(
      "span",
      "lumir-set-field-state",
      custom ? t(C.baseCustom) : provider.preset === "generic" ? t(C.baseMissing) : t(C.baseOfficial),
    );
    baseRight.append(baseState);
    const baseReset = button("lumir-set-btn-link", t(C.restoreDefault));
    const baseResetVisible = (): boolean =>
      provider.baseUrlEdit?.kind === "reset"
        ? false
        : provider.baseUrlPresent || provider.baseUrlEdit?.kind === "set";
    // 显式值才给「恢复默认」：键存在、或草稿里刚填了值；点了恢复默认（reset）后按钮消失
    // （P2-6 r1：此前 hidden 只看 present，reset 之后仍然挂着）。
    baseReset.hidden = !baseResetVisible();
    baseReset.disabled = locked();
    baseReset.addEventListener("click", () => {
      provider.baseUrlEdit = { kind: "reset", value: "" };
      provider.baseUrlValue = "";
      provider.baseUrlPresent = false;
      markDirty();
      render();
    });
    baseRight.append(baseReset);
    baseHead.append(baseRight);
    const baseInput = element("input", "lumir-set-input lumir-set-mono");
    baseInput.id = "lumir-set-base-url";
    baseInput.type = "text";
    baseInput.value = provider.baseUrlValue;
    baseInput.placeholder =
      provider.preset === "generic"
        ? t(C.basePlaceholderGeneric)
        : t(C.basePlaceholderOfficial, { url: provider.presetCapability?.officialBaseUrl ?? "" });
    baseInput.readOnly = locked();
    baseInput.addEventListener("input", () => {
      provider.baseUrlValue = baseInput.value;
      provider.baseUrlEdit = { kind: "set", value: baseInput.value };
      const customNow = isCustomBase(provider);
      baseState.textContent = customNow
        ? t(C.baseCustom)
        : provider.preset === "generic"
          ? t(C.baseMissing)
          : t(C.baseOfficial);
      warning.hidden = !customNow;
      baseReset.hidden = !baseResetVisible();
      markDirty();
      renderFooter();
    });
    baseField.append(baseHead, baseInput);
    baseField.append(
      element(
        "p",
        "lumir-set-hint",
        provider.preset === "generic"
          ? t(C.baseHintGeneric)
          : t(C.baseHintOfficial, { url: provider.presetCapability?.officialBaseUrl ?? "" }),
      ),
    );
    const warning = element(
      "p",
      "lumir-set-inline-warning",
      provider.hasKey || provider.keyEdit !== null ? t(C.baseWarnKey) : t(C.baseWarnPlain),
    );
    warning.hidden = !custom;
    baseField.append(warning);
    const baseError = errors.baseUrl[provider.id];
    if (baseError !== undefined) {
      baseInput.setAttribute("aria-invalid", "true");
      baseInput.setAttribute("aria-errormessage", `lumir-set-base-error-${provider.id}`);
      const node = element("p", "lumir-set-field-error", baseError);
      node.id = `lumir-set-base-error-${provider.id}`;
      baseField.append(node);
    }
    return baseField;
  }

  function renderAdvanced(provider: DraftProvider): HTMLElement {
    const wrap = element("div", "lumir-set-advanced");
    const toggle = button("lumir-set-adv-toggle", t(C.advanced));
    toggle.disabled = locked();
    toggle.setAttribute("aria-expanded", String(advanced));
    toggle.setAttribute("aria-controls", "lumir-set-advanced-body");
    toggle.addEventListener("click", () => {
      advanced = !advanced;
      renderForm();
    });
    wrap.append(toggle);
    if (!advanced) return wrap;

    const bodyEl = element("div", "lumir-set-adv-body");
    bodyEl.id = "lumir-set-advanced-body";

    const presetField = element("div", "lumir-set-field");
    const presetHead = element("div", "lumir-set-field-head");
    presetHead.append(element("span", "lumir-set-label", t(C.presetLabel)));
    presetHead.append(element("span", "lumir-set-field-state", t(C.readonly)));
    const presetInput = element("input", "lumir-set-input lumir-set-mono");
    presetInput.type = "text";
    presetInput.readOnly = true;
    presetInput.value = `${provider.preset ?? provider.rawPreset} (${presetLabel(provider.preset)})`;
    presetInput.setAttribute("aria-label", t(C.presetLabel));
    presetField.append(presetHead, presetInput, element("p", "lumir-set-hint", t(C.presetHint)));
    bodyEl.append(presetField);

    const wireField = element("div", "lumir-set-field");
    const wireHead = element("div", "lumir-set-field-head");
    const wireLabel = element("label", "lumir-set-label", t(C.wire));
    wireLabel.htmlFor = "lumir-set-wire";
    wireHead.append(wireLabel);
    const wireReset = button("lumir-set-btn-link", t(C.restoreDefault));
    wireReset.hidden = provider.wireEdit?.kind === "reset"
      ? true
      : !(provider.wirePresent || provider.wireEdit?.kind === "set");
    wireReset.disabled = locked();
    wireReset.addEventListener("click", () => {
      provider.wireEdit = { kind: "reset", value: provider.wireEffective };
      provider.wireValue = provider.wireEffective;
      provider.wirePresent = false;
      markDirty();
      render();
    });
    wireHead.append(wireReset);
    const wireSelect = element("select", "lumir-set-select");
    wireSelect.id = "lumir-set-wire";
    wireSelect.disabled = locked();
    for (const wire of ["responses", "chat_completions", "anthropic_messages"] as const) {
      const node = option(wire, wire, provider.wireValue === wire);
      node.disabled = !(provider.presetCapability?.supportedWires.includes(wire) ?? false);
      wireSelect.append(node);
    }
    const wireResetVisible = (): boolean =>
      provider.wireEdit?.kind === "reset" ? false : provider.wirePresent || provider.wireEdit?.kind === "set";
    wireSelect.addEventListener("change", () => {
      const value = wireSelect.value as WireApi;
      provider.wireValue = value;
      provider.wireEdit = { kind: "set", value };
      wireReset.hidden = !wireResetVisible();
      markDirty();
      renderFooter();
    });
    wireField.append(wireHead, wireSelect);
    wireField.append(
      element(
        "p",
        "lumir-set-hint",
        provider.preset === "deepseek"
          ? t(C.wireHintDeepseek)
          : t(C.wireHint, {
              wire: provider.presetCapability?.defaultWire ?? "responses",
              base: provider.presetCapability?.officialBaseUrl ?? "…",
            }),
      ),
    );
    if (provider.wireRawText !== null && provider.wireRawText !== provider.wireEffective) {
      wireField.append(
        element(
          "p",
          "lumir-set-inline-warning",
          t(C.wireRawNote, { raw: provider.wireRawText, effective: provider.wireEffective }),
        ),
      );
    }
    const wireError = errors.wireApi[provider.id];
    if (wireError !== undefined) {
      wireSelect.setAttribute("aria-invalid", "true");
      wireSelect.setAttribute("aria-errormessage", `lumir-set-wire-error-${provider.id}`);
      const node = element("p", "lumir-set-field-error", wireError);
      node.id = `lumir-set-wire-error-${provider.id}`;
      wireField.append(node);
    }
    bodyEl.append(wireField);
    wrap.append(bodyEl);
    return wrap;
  }

  function renderDangerZone(provider: DraftProvider): HTMLElement {
    const zone = element("div", "lumir-set-danger");
    const copy = element("div", "lumir-set-danger-copy");
    copy.append(element("div", "lumir-set-danger-title", t(C.dangerTitle)));
    // 「还有别的 provider 吗」同样按条件候选判：同 id 的幸存新增算一个（否则会把「还有替代项」
    // 误写成「这是最后一个 provider」，P1-1 r4）。
    const others = draft === null ? [] : replacementCandidates(draft, provider);
    copy.append(element("div", "lumir-set-danger-desc", others.length === 0 ? t(C.dangerLast) : t(C.dangerDesc)));
    const remove = button("lumir-set-btn lumir-set-btn-danger", t(C.dangerButton));
    remove.disabled = locked();
    // 传**草稿下标**而不是 id：同 id 的两条草稿（已保存 + 被拒新增）里，id 会指向前面那条。
    remove.addEventListener("click", () => {
      if (draft === null) return;
      const index = draft.providers.indexOf(provider);
      if (index >= 0) openDelete(index);
    });
    zone.append(copy, remove);
    return zone;
  }

  function renderDeleteForm(): void {
    if (draft === null || draft.remove === null) return;
    const plan = draft.remove;
    const provider = draft.providers[plan.index] ?? null;
    if (provider === null || provider.removed) {
      draft.remove = null;
      renderForm();
      return;
    }
    const candidates = replacementCandidates(draft, provider);
    const wrap = element("div", "lumir-set-delete-card");
    wrap.append(element("div", "lumir-set-form-title", t(C.deleteTitle, { id: provider.id })));
    wrap.append(element("p", "lumir-set-hint", t(C.deleteSub)));

    // 与删除确认的实际动作同源：已保存条目按 id、未落盘新增按持有者身份（P1-2 r3）。
    const refs = deleteReferences(draft, provider);
    if (refs.active) {
      const block = element("div", "lumir-set-delete-block");
      block.dataset.deleteBlock = "active";
      if (candidates.length > 0) {
        block.append(element("strong", undefined, t(C.deleteActiveLead)));
        const row = element("div", "lumir-set-delete-row");
        row.append(element("label", "lumir-set-label", t(C.deleteActiveLabel)));
        const select = element("select", "lumir-set-select");
        select.disabled = locked();
        for (const id of candidates) select.append(option(id, id, plan.activeAfter === id));
        select.addEventListener("change", () => {
          plan.activeAfter = select.value;
        });
        row.append(select);
        block.append(row);
      } else {
        block.append(element("strong", undefined, t(C.deleteLast)));
      }
      // 审查目标是「跟随当前」时被删的是当前使用项：明说它会随新的当前 provider 变化，并清掉 model 覆盖。
      // 与草稿 / 后端的清除条件同源：只有 `review.provider` 为 null（真·跟随当前）才清 model 覆盖；
      // 悬空覆盖（raw 指向不存在的 id）不清，也不显示这句（评审 r3 P3-5）。
      if (!refs.review && draft.review.provider === null) {
        block.append(element("p", "lumir-set-delete-note", t(C.deleteReviewFollowNote)));
      }
      wrap.append(block);
    }
    for (const kind of NAMING_KINDS) {
      const referenced = kind === "session" ? refs.session_naming : refs.attachment_naming;
      if (!referenced) continue;
      const block = element("div", "lumir-set-delete-block");
      block.dataset.deleteBlock = kind;
      block.append(element("strong", undefined, kind === "session" ? t(C.deleteSessionLead) : t(C.deleteAttachmentLead)));
      const row = element("div", "lumir-set-delete-row");
      row.append(element("label", "lumir-set-label", kind === "session" ? t(C.sessionNaming) : t(C.attachmentNaming)));
      const select = element("select", "lumir-set-select");
      select.disabled = locked();
      const current = kind === "session" ? plan.sessionAfter : plan.attachmentAfter;
      select.append(option(t(C.followActive), "follow", current === "follow"));
      for (const id of candidates) select.append(option(id, id, current === id));
      select.addEventListener("change", () => {
        if (kind === "session") plan.sessionAfter = select.value;
        else plan.attachmentAfter = select.value;
      });
      row.append(select);
      block.append(row);
      block.append(
        element(
          "p",
          "lumir-set-delete-note",
          kind === "session" ? t(C.deleteSessionModelNote) : t(C.deleteAttachmentModelNote),
        ),
      );
      wrap.append(block);
    }
    if (refs.review) {
      const block = element("div", "lumir-set-delete-block");
      block.dataset.deleteBlock = "review";
      block.append(element("strong", undefined, t(C.reviewDeleteUses)));
      const row = element("div", "lumir-set-delete-row");
      row.append(element("label", "lumir-set-label", t(C.reviewTitle)));
      const select = element("select", "lumir-set-select");
      select.disabled = locked();
      const current = plan.reviewAfter;
      select.append(option(t(C.followActive), "follow", current === "follow"));
      for (const id of candidates) select.append(option(id, id, current === id));
      select.addEventListener("change", () => {
        plan.reviewAfter = select.value;
      });
      row.append(select);
      block.append(row);
      block.append(element("p", "lumir-set-delete-note", t(C.deleteReviewModelNote)));
      wrap.append(block);
    }
    if (draftProviderDirty(provider)) {
      const block = element("div", "lumir-set-delete-block");
      block.dataset.deleteBlock = "draft";
      block.append(element("strong", undefined, t(C.deleteDraftNote)));
      wrap.append(block);
    }

    const actionsRow = element("div", "lumir-set-form-actions");
    const cancel = button("lumir-set-btn", t(C.deleteCancel));
    cancel.disabled = locked();
    cancel.addEventListener("click", () => {
      if (draft === null) return;
      draft.remove = null;
      renderForm();
    });
    const confirm = button("lumir-set-btn lumir-set-btn-danger", t(C.deleteConfirm));
    confirm.disabled = locked();
    confirm.addEventListener("click", () => confirmDelete());
    actionsRow.append(cancel, confirm);
    wrap.append(actionsRow);
    form.append(wrap);
  }

  function openDelete(index: number): void {
    if (draft === null) return;
    const provider = draft.providers[index] ?? null;
    if (provider === null || provider.removed) return;
    const candidates = replacementCandidates(draft, provider);
    draft.remove = {
      index,
      activeAfter: candidates[0] ?? "",
      sessionAfter: "follow",
      attachmentAfter: "follow",
      reviewAfter: "follow",
    };
    draft.add = null;
    draft.selection = provider.id;
    draft.focusedIndex = index;
    render();
  }

  function confirmDelete(): void {
    if (draft === null) return;
    applyDraftDelete(draft);
    markDirty();
    render();
    focusAfterRender('.lumir-set-provider-row[aria-current="true"]');
  }

  // ── 自动化 ──────────────────────────────────────────────────────────────
  function automationCopy(key: AutomationKey): { title: string; desc: string; meta: string } {
    switch (key) {
      case "auto_compact":
        return { title: t(C.autoCompact), desc: t(C.autoCompactDesc), meta: t(C.autoCompactMeta) };
      case "session_naming":
        return { title: t(C.sessionNaming), desc: t(C.sessionNamingDesc), meta: t(C.sessionNamingMeta) };
      case "attachment_naming":
        return { title: t(C.attachmentNaming), desc: t(C.attachmentNamingDesc), meta: t(C.attachmentNamingMeta) };
      default:
        return { title: t(C.subagents), desc: t(C.subagentsDesc), meta: t(C.subagentsMeta) };
    }
  }

  function namingKindOf(key: AutomationKey): NamingKind | null {
    if (key === "session_naming") return "session";
    if (key === "attachment_naming") return "attachment";
    return null;
  }

  function renderAutomation(): void {
    if (draft === null) return;
    // 开关行只在首次建；provider 增删 / 切换只刷新命名行的选项与说明（design §11.6：
    // MUST NOT 重渲染开关行——DOM 与开关值不变）。
    if (automationRows.size !== AUTOMATION_KEYS.length) buildAutomationRows();
    for (const key of AUTOMATION_KEYS) {
      const row = automationRows.get(key);
      if (row === undefined) continue;
      const flag = draft.automation[key];
      row.switchEl.setAttribute("aria-checked", String(flag.value));
      row.switchEl.classList.toggle("is-on", flag.value);
      row.switchEl.disabled = locked();
      row.badge.hidden = flag.explicit;
      row.restore.hidden = !flag.explicit;
      row.restore.disabled = locked();
      if (row.restart !== null) row.restart.hidden = !(key === "attachment_naming" && attachmentTurnedOn);
      const kind = namingKindOf(key);
      if (kind !== null && row.targets !== null && row.note !== null) {
        renderNamingRow(kind, row);
      }
    }
    renderReview();
  }

  function buildAutomationRows(): void {
    if (draft === null) return;
    automationList.replaceChildren();
    automationRows.clear();
    for (const key of AUTOMATION_KEYS) {
      const copy = automationCopy(key);
      const root = element("div", "lumir-set-auto-row");
      root.dataset.autoRow = key;
      const copyCol = element("div", "lumir-set-auto-copy");
      const titleRow = element("div", "lumir-set-auto-title");
      titleRow.append(document.createTextNode(copy.title));
      const badge = element("span", "lumir-set-badge", t(C.defaultBadge));
      titleRow.append(badge);
      copyCol.append(
        titleRow,
        element("p", "lumir-set-auto-desc", copy.desc),
        element("p", "lumir-set-auto-meta", copy.meta),
      );
      let restart: HTMLElement | null = null;
      if (key === "attachment_naming") {
        restart = element("p", "lumir-set-auto-restart", t(C.restartNote));
        restart.hidden = true;
        copyCol.append(restart);
      }
      let targets: HTMLElement | null = null;
      let note: HTMLElement | null = null;
      if (namingKindOf(key) !== null) {
        const line = element("div", "lumir-set-auto-target");
        line.append(element("span", "lumir-set-target-label", t(C.sendTo)));
        targets = element("div", "lumir-set-target-slots");
        line.append(targets);
        copyCol.append(line);
        note = element("p", "lumir-set-auto-effective");
        copyCol.append(note);
      }
      const actionsCol = element("div", "lumir-set-auto-actions");
      const restore = button("lumir-set-btn-link", t(C.restoreDefault));
      restore.addEventListener("click", () => {
        if (draft === null) return;
        draft.automation[key] = { value: defaultFlagValue(key), explicit: false };
        markDirty();
        render();
      });
      actionsCol.append(restore);
      const switchEl = element("button", "lumir-set-switch");
      switchEl.type = "button";
      switchEl.setAttribute("role", "switch");
      switchEl.setAttribute("aria-label", copy.title);
      switchEl.append(element("span", "lumir-set-knob"));
      switchEl.addEventListener("click", () => {
        if (draft === null || locked()) return;
        const flag = draft.automation[key];
        flag.value = !flag.value;
        flag.explicit = true;
        markDirty();
        render();
      });
      actionsCol.append(switchEl);
      root.append(copyCol, actionsCol);
      automationList.append(root);
      automationRows.set(key, { switchEl, badge, restore, targets, note, restart, error: null });
    }
  }

  function webProviderStatusText(status: WebProviderStatus, providerId: string | null): string {
    switch (status) {
      case "ready":
        return t(C.webProviderReady, { id: providerId ?? "" });
      case "missing":
        return t(C.webProviderMissing);
      case "missing_key":
        return t(C.webProviderMissingKey);
      case "ambiguous":
        return t(C.webProviderAmbiguous);
      case "custom_base_url":
        return t(C.webProviderCustom);
      default:
        return t(C.webProviderNotEvaluated);
    }
  }

  /** 设置面状态行：按**已保存**的后端读数取文案（draft 切换在下一回合生效，状态仍描述当前配置）。
   *  Tavily 只有 Ready / MissingKey / NotEvaluated 三态，不伪造 DeepSeek 的 id / base URL 读数。 */
  function webStatusText(web: SettingsSnapshot["web_access"]): string {
    if (web.effective.backend === "tavily") {
      switch (web.provider.status) {
        case "ready":
          return t(C.webTavilyReady);
        case "missing_key":
          return t(C.webTavilyMissingKey);
        default:
          return t(C.webProviderNotEvaluated);
      }
    }
    return webProviderStatusText(web.provider.status, web.provider.provider_id);
  }

  function renderWebAccess(): void {
    if (draft === null || snapshot === null) return;
    const web = snapshot.web_access;
    webAccess.replaceChildren();
    const title = element("h3", "lumir-set-web-title", t(C.webTitle));
    // 说明行按**草稿选中的后端**分流（P2-2）：DeepSeek 保留「5 元 / 1000 次」，
    // Tavily 换成 credits 口径；两者都只陈述代价，不暗示网页可改授权。
    const description = element(
      "p",
      "lumir-set-auto-desc",
      draft.web.backend.value === "tavily" ? t(C.webTavilyNote) : t(C.webDesc),
    );
    const timing = element("p", "lumir-set-auto-meta", t(C.webNextTurn));
    webAccess.append(title, description, timing);

    const enabledRow = element("div", "lumir-set-auto-row");
    const enabledCopy = element("div", "lumir-set-auto-copy");
    const enabledTitle = element("div", "lumir-set-auto-title", t(C.webEnabled));
    const enabledBadge = element("span", "lumir-set-badge", t(C.defaultBadge));
    enabledBadge.hidden = draft.web.enabled.explicit;
    enabledTitle.append(enabledBadge);
    enabledCopy.append(enabledTitle);
    const enabledActions = element("div", "lumir-set-auto-actions");
    const enabledRestore = button("lumir-set-btn-link", t(C.restoreDefault));
    enabledRestore.hidden = !draft.web.enabled.explicit;
    enabledRestore.disabled = locked();
    enabledRestore.addEventListener("click", () => {
      if (draft === null || snapshot === null) return;
      draft.web.enabled = { value: snapshot.defaults.web_access_enabled, explicit: false };
      markDirty();
      render();
    });
    const enabledSwitch = element("button", "lumir-set-switch");
    enabledSwitch.type = "button";
    enabledSwitch.dataset.webEnabled = "";
    enabledSwitch.setAttribute("role", "switch");
    enabledSwitch.setAttribute("aria-label", t(C.webEnabled));
    enabledSwitch.setAttribute("aria-checked", String(draft.web.enabled.value));
    enabledSwitch.classList.toggle("is-on", draft.web.enabled.value);
    enabledSwitch.disabled = locked();
    enabledSwitch.append(element("span", "lumir-set-knob"));
    enabledSwitch.addEventListener("click", () => {
      if (draft === null || locked()) return;
      setWebEnabledDraft(draft, !draft.web.enabled.value);
      markDirty();
      render();
    });
    enabledActions.append(enabledRestore, enabledSwitch);
    enabledRow.append(enabledCopy, enabledActions);
    webAccess.append(enabledRow);

    const approvalRow = element("div", "lumir-set-auto-row");
    const approvalCopy = element("div", "lumir-set-auto-copy");
    const approvalTitle = element("div", "lumir-set-auto-title", t(C.webApproval));
    const approvalBadge = element("span", "lumir-set-badge", t(C.defaultBadge));
    approvalBadge.hidden = draft.web.approval.explicit;
    approvalTitle.append(approvalBadge);
    approvalCopy.append(approvalTitle);
    const approvalActions = element("div", "lumir-set-auto-actions");
    const approvalRestore = button("lumir-set-btn-link", t(C.restoreDefault));
    approvalRestore.hidden = !draft.web.approval.explicit;
    approvalRestore.disabled = locked();
    approvalRestore.addEventListener("click", () => {
      if (draft === null || snapshot === null) return;
      draft.web.approval = { value: snapshot.defaults.web_access_approval, explicit: false };
      markDirty();
      render();
    });
    const approvalSelect = element("select", "lumir-set-naming-select");
    approvalSelect.dataset.webApproval = "";
    approvalSelect.setAttribute("aria-label", t(C.webApproval));
    approvalSelect.disabled = locked();
    for (const approval of snapshot.capabilities.web_approval_options) {
      approvalSelect.append(
        option(approval === "allow_all" ? t(C.webAllowAll) : t(C.webAsk), approval, draft.web.approval.value === approval),
      );
    }
    approvalSelect.addEventListener("change", () => {
      if (draft === null || locked()) return;
      setWebApprovalDraft(draft, approvalSelect.value as WebApproval);
      markDirty();
      render();
    });
    approvalActions.append(approvalRestore, approvalSelect);
    approvalRow.append(approvalCopy, approvalActions);
    webAccess.append(approvalRow);

    // 后端单选（change add-harness-web-tavily-dec08）：只写 harness.web_access.backend，
    // 不进 providers 表；缺省徽标与恢复默认同既有行形态。
    const backendRow = element("div", "lumir-set-auto-row");
    backendRow.dataset.webBackendRow = "";
    const backendCopy = element("div", "lumir-set-auto-copy");
    const backendTitle = element("div", "lumir-set-auto-title", t(C.webBackend));
    const backendBadge = element("span", "lumir-set-badge", t(C.defaultBadge));
    backendBadge.hidden = draft.web.backend.explicit;
    backendTitle.append(backendBadge);
    backendCopy.append(backendTitle);
    const backendActions = element("div", "lumir-set-auto-actions");
    const backendRestore = button("lumir-set-btn-link", t(C.restoreDefault));
    backendRestore.dataset.webBackendRestore = "";
    backendRestore.hidden = !draft.web.backend.explicit;
    backendRestore.disabled = locked();
    backendRestore.addEventListener("click", () => {
      if (draft === null || snapshot === null) return;
      draft.web.backend = { value: snapshot.defaults.web_access_backend, explicit: false };
      markDirty();
      render();
    });
    const backendChoices = element("div", "lumir-set-web-backends");
    backendChoices.setAttribute("role", "radiogroup");
    backendChoices.setAttribute("aria-label", t(C.webBackend));
    for (const backend of snapshot.capabilities.web_backend_options) {
      const choice = element("label", "lumir-set-web-backend");
      const radio = element("input", "lumir-set-cb");
      radio.type = "radio";
      radio.name = "lumir-web-backend";
      radio.value = backend;
      radio.dataset.webBackend = backend;
      radio.checked = draft.web.backend.value === backend;
      radio.disabled = locked();
      radio.addEventListener("change", () => {
        if (draft === null || locked()) return;
        setWebBackendDraft(draft, backend);
        markDirty();
        render();
      });
      choice.append(
        radio,
        document.createTextNode(backend === "tavily" ? t(C.webBackendTavily) : t(C.webBackendDeepseek)),
      );
      backendChoices.append(choice);
    }
    backendActions.append(backendRestore, backendChoices);
    backendRow.append(backendCopy, backendActions);
    webAccess.append(backendRow);

    if (draft.web.backend.value === "tavily") {
      // Tavily 后端：就地编辑 Key，不出现「前往模型接入」；状态按**已保存**的后端读数。
      const keyField = element("div", "lumir-set-field lumir-set-web-tavily-key");
      keyField.dataset.webTavilyKey = "";
      const keyHead = element("div", "lumir-set-field-head");
      const keyLabel = element("label", "lumir-set-label", t(C.webTavilyKey));
      keyLabel.htmlFor = "lumir-set-web-tavily-key";
      keyHead.append(keyLabel);
      const keyState = element(
        "span",
        "lumir-set-field-state",
        draft.web.tavilyKey.edited?.kind === "replace"
          ? t(C.keyStatePending)
          : draft.web.tavilyKey.wasSet
            ? t(C.keyStateSet)
            : t(C.keyStateUnset),
      );
      keyState.dataset.webTavilyKeyState = "";
      keyHead.append(keyState);
      const keyRow = element("div", "lumir-set-key-row");
      const keyInput = element("input", "lumir-set-input");
      keyInput.id = "lumir-set-web-tavily-key";
      keyInput.type = "password";
      keyInput.autocomplete = "off";
      keyInput.spellcheck = false;
      keyInput.dataset.webTavilyKeyInput = "";
      keyInput.value = draft.web.tavilyKey.edited?.kind === "replace" ? draft.web.tavilyKey.edited.value : "";
      keyInput.placeholder = draft.web.tavilyKey.wasSet
        ? t(C.keyPlaceholderSet, { hint: draft.web.tavilyKey.hint ?? "…" })
        : t(C.keyPlaceholderUnset);
      keyInput.readOnly = locked();
      keyInput.addEventListener("input", () => {
        if (draft === null || locked()) return;
        setWebTavilyKeyDraft(draft, keyInput.value);
        keyState.textContent =
          draft.web.tavilyKey.edited?.kind === "replace"
            ? t(C.keyStatePending)
            : draft.web.tavilyKey.wasSet
              ? t(C.keyStateSet)
              : t(C.keyStateUnset);
        markDirty();
        renderFooter();
      });
      const keyClear = button("lumir-set-btn lumir-set-btn-ghost", t(C.keyClear));
      keyClear.dataset.webTavilyKeyClear = "";
      keyClear.disabled = locked() || (!draft.web.tavilyKey.wasSet && draft.web.tavilyKey.edited === null);
      keyClear.addEventListener("click", () => {
        if (draft === null || locked()) return;
        clearWebTavilyKeyDraft(draft);
        markDirty();
        render();
      });
      keyRow.append(keyInput, keyClear);
      keyField.append(keyHead, keyRow);
      webAccess.append(
        keyField,
        // 计费 / 后端说明已在说明行按草稿后端渲染（D1151），这里只留已保存配置的状态读数。
        element(
          "p",
          "lumir-set-auto-meta",
          web.effective.backend === "tavily"
            ? webStatusText(web)
            : t(C.webProviderNotEvaluated),
        ),
      );
    } else {
      const providerRow = element("div", "lumir-set-web-provider");
      const providerLabel = element("span", "lumir-set-label", t(C.webProviderLabel));
      const providerStatus = element("span", "lumir-set-auto-effective", webStatusText(web));
      providerStatus.dataset.webProviderStatus = "";
      const providerJump = button("lumir-set-btn-link", t(C.webProviderJump));
      providerJump.dataset.webProviderJump = "";
      providerJump.disabled = locked();
      providerJump.addEventListener("click", () => {
        if (draft === null || snapshot === null || locked()) return;
        const destination = webProviderDestination(draft, snapshot);
        if (destination.kind === "add_deepseek") {
          draft.add = { id: "", preset: "deepseek", error: null };
          draft.remove = null;
          renderModelPane();
          focusAfterRender("#lumir-set-add-id");
          return;
        }
        const index = draft.providers.findIndex((provider) => provider.id === destination.id);
        if (index >= 0) selectProvider(index);
      });
      providerRow.append(providerLabel, providerStatus, providerJump);
      webAccess.append(providerRow);
    }

    if (web.invalid !== null) {
      webAccess.append(element("p", "lumir-set-field-error", errorText(web.invalid)));
    }
    if (errors.web !== null) {
      const outlet = element("p", "lumir-set-field-error lumir-set-error-outlet", errors.web);
      outlet.tabIndex = -1;
      outlet.dataset.errorOutlet = "web";
      webAccess.append(outlet);
    }

    const originsTitle = element("h4", "lumir-set-web-subtitle", t(C.webOriginsTitle));
    webAccess.append(originsTitle);
    if (web.origins.length === 0) {
      webAccess.append(element("p", "lumir-set-auto-meta", t(C.webOriginsEmpty)));
    } else {
      const list = element("ul", "lumir-set-origin-list");
      for (const origin of web.origins) {
        const item = element("li", "lumir-set-origin-row");
        item.append(element("code", "lumir-set-origin", origin));
        const remove = button("lumir-set-btn-link", t(C.webOriginRemove));
        remove.dataset.webOriginRemove = origin;
        remove.disabled = locked();
        remove.addEventListener("click", () => {
          if (draft === null || locked()) return;
          removeWebOriginDraft(draft, origin);
          markDirty();
          render();
        });
        item.append(remove);
        list.append(item);
      }
      webAccess.append(list);
    }
    const addRow = element("div", "lumir-set-origin-add");
    const originInput = element("input", "lumir-set-input lumir-set-mono");
    originInput.dataset.webOriginInput = "";
    originInput.type = "text";
    originInput.placeholder = t(C.webOriginPlaceholder);
    originInput.setAttribute("aria-label", t(C.webOriginsTitle));
    originInput.disabled = locked();
    const add = button("lumir-set-btn", t(C.webOriginAdd));
    add.dataset.webOriginAdd = "";
    add.disabled = locked();
    const addOrigin = (): void => {
      if (draft === null || locked()) return;
      addWebOriginDraft(draft, originInput.value);
      markDirty();
      render();
    };
    add.addEventListener("click", addOrigin);
    // IME 准入（合同 docs/specs/text-input-faces.md 的 T4）：组合期与 WebKit end-first 的
    // 确认拍 MUST NOT 新增 origin、MUST NOT 把草稿标记为脏、MUST NOT preventDefault。
    const originIme = imeEnterAdmission();
    bindImeLifecycle(originInput, originIme);
    originInput.addEventListener("keydown", (event: KeyboardEvent) => {
      if (originIme.blocks(event)) return;
      if (event.key === "Enter") {
        event.preventDefault();
        addOrigin();
      }
    });
    addRow.append(originInput, add);
    webAccess.append(addRow);
    if (web.origins.length > 0) {
      const clear = button("lumir-set-btn-link", t(C.webOriginClear));
      clear.dataset.webOriginClear = "";
      clear.disabled = locked();
      clear.addEventListener("click", () => {
        if (draft === null || locked()) return;
        clearWebOriginsDraft(draft);
        markDirty();
        render();
      });
      webAccess.append(clear);
    }
  }

  function defaultFlagValue(key: AutomationKey): boolean {
    if (snapshot === null) return true;
    return snapshot.defaults[FLAG_KEYS[key]];
  }

  function renderNamingRow(kind: NamingKind, row: AutomationRow): void {
    if (draft === null || row.targets === null || row.note === null) return;
    const { targets, note } = row;
    const enabled = draft.automation[kind === "session" ? "session_naming" : "attachment_naming"].value;
    // 未编辑状态直接消费后端 resolved / model_options（P1-2 r1）。
    const model = namingRowModel({ kind, draft, enabled, locked: locked(), snapshot });
    targets.replaceChildren();
    const label = kind === "session" ? t(C.sessionNaming) : t(C.attachmentNaming);
    const providerSelect = element("select", "lumir-set-naming-select");
    providerSelect.setAttribute("aria-label", t(C.namingProviderAria, { label }));
    providerSelect.disabled = model.disabled;
    for (const item of model.providerOptions) {
      providerSelect.append(option(item.label, item.value, model.providerValue === item.value));
    }
    providerSelect.addEventListener("change", () => setNamingProvider(kind, providerSelect.value));
    const modelSelect = element("select", "lumir-set-naming-select");
    modelSelect.setAttribute("aria-label", t(C.namingModelAria, { label }));
    modelSelect.disabled = model.disabled;
    for (const item of model.modelOptions) {
      modelSelect.append(option(item.label, item.value, model.modelValue === item.value));
    }
    modelSelect.addEventListener("change", () => setNamingModel(kind, modelSelect.value));
    targets.append(providerSelect, modelSelect);
    note.textContent = model.note;
    note.classList.toggle("is-bad", model.bad);
    // 命名目标的后端错误挂在这一行（最近的入口）；同时是「首错」的可见出口之一（P2-4 r1）。
    // 行是持久 DOM：每次都先撤掉上一次的节点，否则 `errors` 已清零、错误文字还留在屏幕上
    // （P2-4 r2 —— 只在有错时追加、从不在重绘前移除的写法会一直叠旧内容）。
    row.error?.remove();
    row.error = null;
    const rowError =
      kind === "session" ? errors.sessionNaming : errors.attachmentNaming;
    if (rowError !== null) {
      const outlet = element("p", "lumir-set-field-error lumir-set-error-outlet", rowError);
      outlet.tabIndex = -1;
      outlet.dataset.errorOutlet = kind;
      note.after(outlet);
      row.error = outlet;
    }
  }

  function setNamingProvider(kind: NamingKind, value: string): void {
    if (draft === null || locked()) return;
    setNamingProviderDraft(draft, kind, value);
    markDirty();
    renderAutomation();
    renderFooter();
  }

  function setNamingModel(kind: NamingKind, value: string): void {
    if (draft === null || locked()) return;
    setNamingModelDraft(draft, kind, value);
    markDirty();
    renderAutomation();
    renderFooter();
  }

  function renderReview(): void {
    if (draft === null) return;
    const model = reviewRowModel({ draft, locked: locked(), snapshot });
    const label = t(C.reviewTitle);
    reviewTitle.textContent = label;
    reviewSelectors.replaceChildren();
    const providerSelect = element("select", "lumir-set-naming-select");
    providerSelect.dataset.reviewProvider = "";
    providerSelect.setAttribute("aria-label", t(C.namingProviderAria, { label }));
    providerSelect.disabled = model.disabled;
    for (const item of model.providerOptions) {
      providerSelect.append(option(item.label, item.value, model.providerValue === item.value));
    }
    providerSelect.addEventListener("change", () => setReviewProvider(providerSelect.value));
    const modelSelect = element("select", "lumir-set-naming-select");
    modelSelect.dataset.reviewModel = "";
    modelSelect.setAttribute("aria-label", t(C.namingModelAria, { label }));
    modelSelect.disabled = model.disabled;
    for (const item of model.modelOptions) {
      modelSelect.append(option(item.label, item.value, model.modelValue === item.value));
    }
    modelSelect.addEventListener("change", () => setReviewModel(modelSelect.value));
    reviewSelectors.append(providerSelect, modelSelect);
    reviewNote.textContent = model.note;
    reviewNote.classList.toggle("is-bad", model.bad);
    reviewError?.remove();
    reviewError = null;
    if (errors.review !== null) {
      const outlet = element("p", "lumir-set-field-error lumir-set-error-outlet", errors.review);
      outlet.tabIndex = -1;
      outlet.dataset.errorOutlet = "review";
      reviewNote.after(outlet);
      reviewError = outlet;
    }
  }

  function setReviewProvider(value: string): void {
    if (draft === null || locked()) return;
    setReviewProviderDraft(draft, value);
    markDirty();
    renderAutomation();
    renderFooter();
  }

  function setReviewModel(value: string): void {
    if (draft === null || locked()) return;
    setReviewModelDraft(draft, value);
    markDirty();
    renderAutomation();
    renderFooter();
  }

  // ── 交互 ────────────────────────────────────────────────────────────────
  function selectProvider(providerIndex: number): void {
    if (draft === null || locked()) return;
    const provider = draft.providers[providerIndex];
    if (provider === undefined) return;
    draft.focusedIndex = providerIndex;
    draft.selection = provider.id;
    draft.add = null;
    draft.remove = null;
    renderModelPane();
  }

  function openAdd(): void {
    if (draft === null || locked()) return;
    draft.add = { id: "", preset: DEFAULT_PRESET_FOR_ADD, error: null };
    draft.remove = null;
    renderModelPane();
    focusAfterRender("#lumir-set-add-id");
  }

  /** 任何把草稿改脏的操作都经过这里：切状态、清旧错误、**刷新底栏**。底栏必须随每次编辑重算
   *  （保存钮的可用性 = 有脏改动），否则「改了但保存钮还是灰的」——勾一个复选框不触发整页
   *  重绘，漏掉这一次刷新就是死按钮（本 mission 的场景实测踩到）。 */
  function markDirty(): void {
    if (draft === null) return;
    // 冲突未解决时**守住 conflict 模式**：老 revision 的底栏保存仍要禁用，两个动作只留在冲突横幅
    // 里（重新载入 / 仍然保存）。把模式改回 dirty 会让用户拿旧 revision 再撞一次冲突、并把横幅
    // 连同「仍然保存」一起弄丢（P2-4 r3）。
    // 其余情况按草稿真实脏态取：编辑也可能把草稿改回干净态（典型：撤销一条从未落盘的新增），
    // 那时状态行必须回到「没有未保存的修改」（真机场景 250 实测）。
    if (mode !== "saving") {
      mode = mode === "conflict" ? "conflict" : draftIsDirty(draft) ? "dirty" : "clean";
    }
    errors = emptyFieldErrors();
    lastError = null;
    // 清 `errors` 的同时把已上屏的错误出口撤掉：就地编辑（输入框 input）不走整页重绘，光清状态
    // 会把旧错误文字留在持久行里（P2-4 r2）。
    clearErrorOutlets();
    // 通用字段错误 / 保存失败横幅同理：它们只描述上一次保存的结果，编辑即失效（P2-3 r3）。
    // 冲突横幅不会被这条抹掉——上面守住了 conflict 模式，renderBanner 会照 mode 重画它。
    renderBanner();
    renderFooter();
  }

  function clearErrorOutlets(): void {
    for (const row of automationRows.values()) {
      row.error?.remove();
      row.error = null;
    }
    reviewError?.remove();
    reviewError = null;
  }

  function resetDraftFrom(next: SettingsSnapshot): void {
    const selection = draft?.selection ?? null;
    snapshot = next;
    draft = createDraft(next);
    draft.selection = findProvider(draft, selection)?.id ?? defaultSelection(next.providers);
    mode = next.file.state === "invalid" ? "fileInvalid" : "clean";
    errors = emptyFieldErrors();
    lastError = null;
    conflictRevision = null;
    discardPending = false;
    attachmentTurnedOn = false;
    automationRows.clear();
    render();
  }

  async function reloadFromDisk(): Promise<void> {
    try {
      resetDraftFrom(await settingsGet());
      focusInitial();
    } catch (error) {
      lastError = t(C.loadFailed, { message: errorText(error) });
      render();
    }
  }

  async function save(force: boolean): Promise<void> {
    if (draft === null || snapshot === null) return;
    if (mode === "saving" || mode === "fileInvalid") return;
    // 冲突未解决时普通保存一律拒绝：唯一可写的是横幅里的「仍然保存」（force，用冲突返回的新
    // revision）。否则拿打开时的旧 revision 再存只会再冲突一次，并丢掉已经拿到的「仍然保存」
    // （P2-4 r3）。
    if (mode === "conflict" && !force) return;
    const revision = force ? conflictRevision : snapshot.revision;
    if (revision === null) return;
    const patch = buildPatch(draft, snapshot, revision);
    // 图片命名的方向不对称只认**落盘前后**的取值：落盘前关、落盘后开 ⇒ 重启后生效。
    // 用「用户点过开关」当判据会把「关掉再开回来」误报成需要重启。
    const restartNeeded =
      snapshot.automation.attachment_naming.value === false &&
      draft.automation.attachment_naming.value === true;
    mode = "saving";
    errors = emptyFieldErrors();
    lastError = null;
    render();
    try {
      applyOutcome(await settingsApply(patch), restartNeeded);
    } catch (error) {
      // 写盘失败 / 通道错误：底栏转错误态「保存失败」（MUST NOT 仍写「有未保存的修改」），说明横幅
      // 粘顶（change add-eink-error-markers-dec11）。草稿不动；编辑即回到 dirty / clean。
      mode = dirty() ? "saveFailed" : "clean";
      lastError = t(C.saveFailed, { message: errorText(error) });
      render();
    }
  }

  function applyOutcome(outcome: SettingsApplyOutcome, restartNeeded: boolean): void {
    if (draft === null) return;
    if (outcome.status === "applied") {
      const selection = draft.selection;
      snapshot = outcome.snapshot;
      draft = createDraft(outcome.snapshot);
      draft.selection = findProvider(draft, selection)?.id ?? defaultSelection(outcome.snapshot.providers);
      mode = "saved";
      errors = emptyFieldErrors();
      conflictRevision = null;
      attachmentTurnedOn = restartNeeded;
      automationRows.clear();
      render();
      return;
    }
    if (outcome.status === "conflict") {
      // 只换 CAS 基准，**不换快照**：草稿的 diff 必须仍以打开（或上次保存）时那份为基线，
      // 否则「仍然保存」会拿用户没编辑过的外部值重算出一笔不同的 patch（design §6 的
      // 「以本页为准」= 在当前文件上重新应用同一 patch）。重新载入走 settingsGet 现读。
      conflictRevision = outcome.snapshot.revision;
      mode = "conflict";
      errors = mapFieldErrors(outcome.errors);
      render();
      return;
    }
    if (outcome.status === "file_invalid") {
      snapshot = outcome.snapshot;
      mode = "fileInvalid";
      errors = mapFieldErrors(outcome.errors);
      render();
      return;
    }
    // blocked：文件逐字节不变，草稿保留；错误按 path 挂到控件，焦点落第一个错误控件
    // （没有绑到控件的错误 → 落第一个错误出口，P2-4 r1）。
    mode = "blocked";
    errors = mapFieldErrors(outcome.errors);
    if (errors.addId !== null && errors.addIdIndex !== null) {
      applyRejectedAdd(errors.addIdIndex, errors.addId);
    }
    render();
    const invalid = card.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalid !== null) invalid.focus();
    else card.querySelector<HTMLElement>(".lumir-set-error-outlet")?.focus();
  }

  /** 新增被后端拒绝（id 重复 / 非法 / 保留 id）：**按 patch 下标**定位那条草稿新增（P1-1 r1），
   *  保留它已经填好的 Key / 模型 / Base URL，把错误挂到它自己的 id 输入上——用户就地改名即可
   *  再存，不必重填。MUST NOT 猜「最后一条新增」或整条丢弃。 */
  function applyRejectedAdd(patchIndex: number, message: string): void {
    if (draft === null) return;
    const { adds } = planProviderEdits(draft);
    const rejected = adds.find((item) => item.index === patchIndex);
    if (rejected === undefined) return;
    const provider = draft.providers[rejected.providerIndex] ?? null;
    if (provider === null) return;
    provider.idError = message;
    draft.add = null;
    draft.focusedIndex = rejected.providerIndex;
    draft.selection = provider.id;
  }

  /** 给「尚未落盘的新增项」改 id：仅这一处允许改 id（落盘后 id 不可变）。引用面（active / 命名
   *  目标）是否跟着改由 `renameDraftProviderId` 按「这条草稿是否该 id 的唯一持有者」判定；这里
   *  只负责清掉回填的错误。 */
  function renameDraftProvider(provider: DraftProvider, raw: string): void {
    if (draft === null) return;
    renameDraftProviderId(draft, provider, raw);
    provider.idError = null;
    errors.addId = null;
    markDirty();
  }

  function focusAfterRender(selector: string): void {
    queueMicrotask(() => {
      card.querySelector<HTMLElement>(selector)?.focus();
    });
  }

  function focusInitial(): void {
    const row = card.querySelector<HTMLElement>('.lumir-set-provider-row[aria-current="true"]');
    if (row !== null) {
      row.focus();
      return;
    }
    const empty = card.querySelector<HTMLElement>(".lumir-set-empty .lumir-set-btn-primary");
    if (empty !== null) {
      empty.focus();
      return;
    }
    closeButton.focus();
  }

  // ── 打开 / 关闭 ─────────────────────────────────────────────────────────
  function open(): void {
    if (!overlay.hidden) return;
    if (document.activeElement instanceof HTMLElement) returnFocus = document.activeElement;
    overlay.hidden = false;
    readingPane.append(languageField);
    deps.inertRoot.inert = true;
    registerEscapeLayer("settings-panel", requestClose);
    mode = "loading";
    snapshot = null;
    draft = null;
    errors = emptyFieldErrors();
    lastError = null;
    conflictRevision = null;
    discardPending = false;
    attachmentTurnedOn = false;
    advanced = false;
    automationRows.clear();
    relabel();
    renderLoading();
    // 取数放在下一拍：`open()` 自身同步完成（Escape / 焦点 / 层栈都已就位），异步返回时的
    // 渲染因此不会撞上「面板还没显示」的中间态。
    queueMicrotask(() => {
      settingsGet()
        .then((next) => {
          if (overlay.hidden) return; // 取数落地前面板已被关掉：不渲染、也不抢焦点
          resetDraftFrom(next);
          focusInitial();
        })
        .catch((error: unknown) => {
          if (overlay.hidden) return;
          mode = "fileInvalid";
          lastError = t(C.loadFailed, { message: errorText(error) });
          render();
          closeButton.focus();
        });
    });
  }

  function requestClose(): void {
    if (overlay.hidden) return;
    if (mode === "saving") return;
    if (discardPending) {
      discardPending = false;
      renderFooter();
      return;
    }
    if (dirty()) {
      discardPending = true;
      renderFooter();
      discardContinue.focus();
      return;
    }
    close();
  }

  function close(): void {
    if (overlay.hidden) return;
    overlay.hidden = true;
    languageField.remove();
    discardPending = false;
    deps.inertRoot.inert = false;
    unregisterEscapeLayer("settings-panel");
    const target = returnFocus;
    returnFocus = null;
    if (target !== null && target.isConnected) target.focus();
    else deps.restoreFocus();
    deps.onClosed?.();
  }

  function toggle(): void {
    if (overlay.hidden) open();
    else requestClose();
  }

  // ── 事件接线 ────────────────────────────────────────────────────────────
  closeButton.addEventListener("click", () => requestClose());
  // 「取消」= 关闭（放弃草稿）；不是「恢复已保存配置」。语义与 × / Escape / 点遮罩同一条
  // requestClose：干净直接关、脏先走「放弃未保存的修改？」两步确认、保存中禁用。
  cancelButton.addEventListener("click", () => requestClose());
  saveButton.addEventListener("click", () => void save(false));
  resetPageButton.addEventListener("click", () => {
    if (draft === null || locked()) return;
    pageReset(draft);
    markDirty();
    render();
  });
  discardContinue.addEventListener("click", () => {
    discardPending = false;
    renderFooter();
    card.focus();
  });
  discardConfirm.addEventListener("click", () => {
    discardPending = false;
    close();
  });
  addButton.addEventListener("click", () => openAdd());
  // 界面语言：选择即生效（共享 setLanguage → applyLanguage → runRelabels → 本面板 relabel），
  // 不改草稿；运行期不回滚写回失败由共享路径的 D319 toast 承担。
  languageSelect.addEventListener("change", () => {
    const next: Language = languageSelect.value === "zh" ? "zh" : "en";
    if (next === deps.language.current()) return;
    deps.language.set(next);
  });

  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) requestClose();
  });

  overlay.addEventListener("keydown", (event) => {
    if (isImeKeydown(event)) return;
    if (event.defaultPrevented) return;
    const topLayer = escapeRouter.top();
    if (topLayer !== null && topLayer.id !== "settings-panel") {
      if (escapeRouter.handle(event)) return;
    }
    const disposition = escapeDisposition(event);
    if (disposition === "close") {
      event.preventDefault();
      requestClose();
      return;
    }
    if (disposition === "swallow") {
      event.preventDefault();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      moveFocus(event.shiftKey);
    }
  });

  function focusables(): HTMLElement[] {
    return [...card.querySelectorAll<HTMLElement>("button, input, select, textarea, [tabindex]")].filter(
      (node) =>
        !node.hasAttribute("disabled") &&
        node.tabIndex >= 0 &&
        !(node instanceof HTMLInputElement && node.readOnly && node.type !== "checkbox") &&
        node.getClientRects().length > 0,
    );
  }

  function moveFocus(backward: boolean): void {
    const stops = focusables();
    if (stops.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const index = active === null ? -1 : stops.indexOf(active);
    const next =
      index < 0 ? (backward ? stops.length - 1 : 0) : (index + (backward ? -1 : 1) + stops.length) % stops.length;
    stops[next]?.focus();
  }

  // ── 页级还原（默认值来自快照，纯函数在模块层）──────────────────────────
  function pageReset(target: Draft): void {
    if (snapshot === null) return;
    pageResetDraft(target, snapshot);
    automationRows.clear();
  }

  relabel();
  onRelabel(relabel);

  return {
    toggle,
    open,
    close,
    isOpen: () => !overlay.hidden,
  };
}

const FLAG_KEYS: Record<
  AutomationKey,
  "auto_compact" | "session_naming_enabled" | "attachment_naming_enabled" | "subagents_enabled"
> = {
  auto_compact: "auto_compact",
  session_naming: "session_naming_enabled",
  attachment_naming: "attachment_naming_enabled",
  subagents: "subagents_enabled",
};
