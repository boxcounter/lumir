// 每一行是经动作与副作用审查的完整场景。改了文件后必须重审，不能继承上次的能力结论。
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { scenarioFingerprint } from "./lanes.mjs";
import { AGENT_MODE_ENV, DRIVER_ENV } from "./cu.mjs";
import { InfraError, envHome, repoRoot, resultsRoot, secondVaultDir, vaultDir } from "./util.mjs";

// 权限来自固定清单，不通过动作名称或来自调用方的场景对象推断。
function readPlan(fingerprint, readMock, mockHash, {
  stopAfter, sends = 1, namingOff = false, namingFallback = false, disclosures,
} = {}) {
  return { fingerprint, focusOnly: false, activity: true, readOnly: true, readMock,
    sends, stopAfter, namingOff, namingFallback, disclosures,
    inputs: Object.freeze({ "harness-note.md": "4b350f1e40e46bbc", [readMock]: mockHash }) };
}

const reviewed = new Map([
  ["09b-keys-config", { fingerprint: "e6c67283784b1743", focusOnly: true }],
  ["07c-external-reload", { fingerprint: "ea88ff8c08edc77d", focusOnly: false }],
  ["252-harness-activity-presence", { fingerprint: "0f6b21821bca596d", focusOnly: false, activity: true, stopAfter: 3,
    inputs: Object.freeze({ "harness-note.md": "4b350f1e40e46bbc", "harness-mock-activity.json": "94a056e9a811da34" }) }],
  ["253-harness-vault-activity", { fingerprint: "1af76c8fdb6d241c", focusOnly: false, activity: true,
    switchAfter: Object.freeze([1, 1, 2, 2, 3, 3, 3, 3]),
    inputs: Object.freeze({ "harness-note.md": "4b350f1e40e46bbc", "harness-mock-activity-vault.json": "99bdaaa19d98a380" }) }],
  ["71-harness-tool-loop-read", readPlan("324905873761393e", "harness-mock-read.json", "460617a8f849f92b")],
  ["103-harness-tool-order", readPlan("536dea7a54856bca", "harness-mock-tool-order.json", "29c1f30539f8d43b")],
  ["105-harness-wire-retention", readPlan("411e9c5d8afe1f15", "harness-mock-thinking-tool-order.json", "210c3aace86d1319")],
  ["104-harness-thinking-tool-order", readPlan("f4ae4b58be92ecdf", "harness-mock-thinking-tool-order.json",
    "210c3aace86d1319", { disclosures: Object.freeze([0, 1, 0, 1]) })],
  ["1306-harness-round-single-block-dec17", readPlan("14c56b01c7a63f60", "harness-mock-tool-order.json", "29c1f30539f8d43b")],
  ["104-harness-stop-immediacy", readPlan("1f672e14d48be4b8", "harness-mock-stop-fast.json", "d8ab3241a53d565b", { stopAfter: 1, sends: 2 })],
  ["875-harness-markdown-bold", readPlan("f122bf5bfef5da9e", "harness-mock-markdown-bold.json", "9ab8b25461a7aa5c")],
  ["879-harness-stream-boundary-newline", readPlan("07437e87551d1b45", "harness-mock-newline-chunks.json", "089336aa179cb0c5")],
  ["88-harness-turn-abort", readPlan("928e9ddd681a24b3", "harness-mock-abort.json", "3cd63040743cd26f", { stopAfter: 1 })],
  ["914-harness-anthropic-reasoning-roundtrip", readPlan("a9cfe2a097814d45", "harness-mock-anthropic-thinking.json", "845fc4085efaa835", { sends: 2 })],
  ["94-harness-thinking-absent", readPlan("c7cbd9cca836645a", "harness-mock-no-reasoning.json", "ed429a2caeb8a3fc")],
  ["97-harness-stream-visible", readPlan("0150b33bda248a3c", "harness-mock-stream.json", "6b4f34149746e901", { stopAfter: 1 })],
  ["1304-harness-message-action-row-dec16", readPlan("9a6e274b750bb8ac", "harness-mock-stream.json", "6b4f34149746e901", { stopAfter: 3, sends: 3 })],
  ["166-harness-auto-title-off", readPlan("def076d67842ee29", "harness-mock-title-initial.json", "930f5e538b8e12a6", { namingOff: true })],
  ["167-harness-auto-title-provider-fallback", readPlan("b70affdb8951364d", "harness-mock-title-fallback.json",
    "af28a82d64fe3c9c", { namingFallback: true })],
  ["993-harness-plan-progress-dec16", readPlan("032c19d9032417bc", "harness-mock-update-plan.json", "1540b42878472f99")],
  ["18-vault-session-restore", { fingerprint: "0dec49c95d4502e7", focusOnly: false, readOnly: true, observeOnly: true,
    restorePanes: 1, inputs: Object.freeze({ "tabs-a.md": "8746f2c7e54c1991", "tabs-b.md": "8c0cc9e55180d2e2" }) }],
  ["80-pane-session-restore", { fingerprint: "12c8cd230293eab9", focusOnly: false, readOnly: true, observeOnly: true,
    restorePanes: 2, inputs: Object.freeze({ "tabs-a.md": "8746f2c7e54c1991", "tabs-b.md": "8c0cc9e55180d2e2" }) }],
  ["01-mermaid-click", { fingerprint: "91e67f4f38db7598", focusOnly: false, readOnly: true, observeOnly: true,
    diagram: true, inputs: Object.freeze({ "mermaid.md": "bb87fe3fa4c7202a" }) }],
  ["23-image-first-open-width", { fingerprint: "561b35ba6d5e02c3", focusOnly: false, readOnly: true, observeOnly: true,
    imageBounds: true, revisit: "image-width-probe-other.md", inputs: Object.freeze({
      "image-width-probe.md": "d063794b0bc48f21", "image-width-probe-other.md": "c045fb1179373efc",
      "image-width-probe-wide.svg": "bbe7106a4898bfea", "image-width-probe-narrow.svg": "b750a0860229d65b",
      "image-width-probe-percent.svg": "dc7b58b02b8c244c",
    }) }],
  ["26-svg-scroll-stability", { fingerprint: "fa621999a87bd4a2", focusOnly: false, readOnly: true, observeOnly: true,
    paging: true, inputs: Object.freeze({ "svg-scroll.md": "2e5787b184b2ac6b", "svg-scroll-tall.svg": "4b5fc88c024b1120" }) }],
  ["86-harness-pane-toggle", { fingerprint: "908452ad3a4e15a3", focusOnly: false, readOnly: true, observeOnly: true,
    activity: true, emptyPane: "toggle", inputs: Object.freeze({
      "tabs-a.md": "8746f2c7e54c1991", "harness-mock-basic.json": "bb7f03b66f562110",
    }) }],
  ["91-harness-pane-restore", { fingerprint: "edca4572e589ec6a", focusOnly: false, readOnly: true, observeOnly: true,
    emptyPane: "return", inputs: Object.freeze({ "tabs-a.md": "8746f2c7e54c1991" }) }],
  ["95-harness-thinking-effort", { fingerprint: "b7a14341312c6de8", focusOnly: false, readOnly: true, observeOnly: true,
    effortFixture: "harness-mock-thinking.json", inputs: Object.freeze({
      "harness-note.md": "4b350f1e40e46bbc", "harness-mock-thinking.json": "6fe956e473eb7632",
    }) }],
  ["48-vault-registry-migration", { fingerprint: "b7791cb8102075b4", focusOnly: false, readOnly: true, observeOnly: true,
    migration: true, inputs: Object.freeze({ "plain.md": "02c030c35103d09e" }) }],
  ["13b-toc-ctrl-g-dec11", { fingerprint: "f8c57e449d1fe042", focusOnly: false, readOnly: true, observeOnly: true,
    outline: true, inputs: Object.freeze({ "toc-outline.md": "173f8c19d08f9c91" }) }],
  ["20-image-fallback", { fingerprint: "293399552016fa5e", focusOnly: false, readOnly: true, observeOnly: true,
    imageBounds: true, inputs: Object.freeze({
      "image-fallback.md": "d0015597d2ef9376", "image-fallback-normal.svg": "ea49adf706b5db78",
      "image-fallback-percent.svg": "caf6abeb7edaa963", "image-fallback-empty.png": "e3b0c44298fc1c14",
      "image-fallback-script.svg": "f022f3d78a83e123",
    }) }],
  ["render-markdown", { fingerprint: "98f3da10a72aa65a", focusOnly: false, readOnly: true, observeOnly: true,
    sibling: "render-toml-yaml.md", inputs: Object.freeze({ "render-markdown.md": "da0b44c0e9cce8c0" }) }],
  ["709-persistence-health-healthy", { fingerprint: "01809517fda362d3", focusOnly: false, readOnly: true,
    observeOnly: true, activity: true, revealOnly: true,
    inputs: Object.freeze({ "plain.md": "02c030c35103d09e", "harness-note.md": "4b350f1e40e46bbc" }) }],
  ["34-restyle-theme-skeleton", { fingerprint: "196fa163239c364c", focusOnly: false, readOnly: true, observeOnly: true,
    theme: "eink", inputs: Object.freeze({ "keys.md": "c44452396e046516" }) }],
  ["render-table-degrade", { fingerprint: "9e40b291b254667c", focusOnly: false, readOnly: true, observeOnly: true,
    inputs: Object.freeze({ "render-table-degrade.md": "c341a5a8433bc76a" }) }],
]);

export const sessionIds = Object.freeze([...reviewed.keys()]);

export function sessionRequested(env = process.env) {
  return env[AGENT_MODE_ENV] === "1" && !env[DRIVER_ENV];
}

function matchesReviewedFile(file, fingerprint) {
  try {
    if (realpathSync(file) !== path.resolve(file)) return false;
    const stat = statSync(file);
    return stat.isFile() && stat.nlink === 1 && scenarioFingerprint(file) === fingerprint;
  } catch { return false; }
}

export function sessionPlan(id, file) {
  const plan = reviewed.get(id);
  if (!plan) throw new InfraError(`会话模式未支持场景 ${id}，不得回落到外部驱动`);
  if (!matchesReviewedFile(file, plan.fingerprint)) {
    throw new InfraError(`场景 ${id} 内容已变；请重新审查动作、判据和输入通道`);
  }
  if (plan.inputs) {
    // 资源不在场景文件本身，必须与场景一起锁定，不能因 YAML 未变沿用新内容。
    const fixtures = path.resolve(path.dirname(file), "../fixtures");
    for (const [name, pinned] of Object.entries(plan.inputs)) {
      const input = path.join(fixtures, name);
      if (!matchesReviewedFile(input, pinned)) throw new InfraError(`会话夹具 ${name} 已变、不可读或非规范文件`);
    }
  }
  return { ...plan };
}

export function isReadOnlyScenario(id) { return reviewed.get(id)?.readOnly === true; }

// 仅在即将建立会话时按仓内原件生成技术约束。输入文字来自经过审查的原文件，
// 不从调用方传入的对象获取权限；切库和停止的权限也不能由场景自行增加。
export async function sessionActionPolicy(scenario) {
  const id = scenario?.id;
  const allowed = reviewed.get(id);
  if (!allowed) throw new InfraError("未受审的会话场景");
  if (!allowed.activity && !allowed.observeOnly) return null;
  const file = path.join(repoRoot(), "scripts/acceptance/scenarios", `${id}.md`);
  sessionPlan(id, file);
  const { loadScenario } = await import("./execute.mjs?session");
  const original = await loadScenario(file);
  sessionPlan(id, file);
  if (!isDeepStrictEqual(original, scenario)) throw new InfraError("操作与已审场景不符");
  if (allowed.emptyPane) {
    const toggle = allowed.emptyPane === "toggle";
    const keys = original.steps.flatMap(s => s.do === "key" ? [s.key] : s.do === "keys" ? s.keys : []);
    const expected = toggle ? ["cmd+shift+a", "cmd+shift+a", "cmd+shift+a", "alt+w"] : ["cmd+o", "cmd+o"];
    if (!isDeepStrictEqual(keys, expected) || !isDeepStrictEqual(original.fixtures, ["tabs-a.md"]) ||
        original.steps.some(s => s.channel != null || s.verify != null || s.real) ||
        (toggle ? original.open !== "tabs-a.md" : original.open !== undefined)) {
      throw new InfraError("空面板文档或定向按键不符");
    }
    return Object.freeze({ observeOnly: true, emptyPane: allowed.emptyPane, keys: Object.freeze(keys),
      open: original.fixtures[0], marker: toggle ? original.marker : "标签场景 A" });
  }
  if (allowed.observeOnly) {
    // 文件操作按原件出现次序取标题标记。许可仅来自上面的固定路线，不能由步骤自行添加。
    const route = original.open ? [{ file: original.open, marker: original.marker }] : [];
    for (const { do: action, file, marker } of original.steps) if (action === "open") route.push({ file, marker });
    const expected = allowed.restorePanes ? [] : allowed.migration ? ["plain.md"] :
      allowed.revisit ? [original.open, allowed.revisit, original.open] :
      allowed.sibling ? [original.open, allowed.sibling] : [original.open];
    if (!isDeepStrictEqual(route.map(s => s.file), expected) || route.some(s => !s.marker)) {
      throw new InfraError("文档切换不符合受审次序");
    }
    let diagram;
    if (allowed.diagram) {
      const text = readFileSync(path.resolve(path.dirname(file), "../fixtures", original.open), "utf8");
      sessionPlan(id, file);
      diagram = text.match(/^```mermaid\n[\s\S]*?^```$/m)?.[0];
      if (!diagram) throw new InfraError("原件缺少受审图表");
    }
    let pages, paragraphs;
    if (allowed.paging) {
      const focus = original.steps.filter(s => s.do === "clickEditor");
      const groups = original.steps.filter(s => s.do === "keys");
      if (focus.length !== 1 || focus[0].real || focus[0].dx != null || focus[0].dy != null ||
          !isDeepStrictEqual(groups.map(s => s.keys), [Array(7).fill("ctrl+v"), Array(10).fill("ctrl+v"), Array(5).fill("alt+v")]) ||
          groups.some(s => s.channel != null || s.verify != null || s.gapMs !== 500)) {
        throw new InfraError("不是受审的定向翻页顺序");
      }
      pages = Object.freeze(groups.flatMap(s => s.keys));
      // 首行滚出可读范围后，只接受仍可逐行匹配合成原件的视口。
      const text = readFileSync(path.resolve(path.dirname(file), "../fixtures", original.open), "utf8");
      sessionPlan(id, file);
      paragraphs = Object.freeze(text.split("\n").filter(line => /^段落 [0-9]+：/.test(line)));
      if (!paragraphs.length) throw new InfraError("无可核对的翻页原文");
    }
    return Object.freeze({ observeOnly: true, open: original.open, marker: original.marker,
      pages, paragraphs, effortFixture: allowed.effortFixture,
      theme: allowed.theme, restorePanes: allowed.restorePanes, revealOnly: allowed.revealOnly,
      files: Object.freeze(Object.keys(allowed.inputs)), outline: allowed.outline, imageBounds: allowed.imageBounds,
      route: Object.freeze(route.map(Object.freeze)), diagram, migration: allowed.migration, sibling: allowed.sibling });
  }
  const messages = original.steps.filter(s => s.do === "typeInNode").map(s => s.text);
  if (allowed.readOnly && (messages.length !== allowed.sends || messages.some(m => !m))) {
    throw new InfraError("只读提问数不符合受审顺序");
  }
  return Object.freeze({
    messages: Object.freeze(messages),
    readMock: allowed.readMock,
    sends: allowed.sends,
    namingOff: allowed.namingOff, namingFallback: allowed.namingFallback, disclosures: allowed.disclosures,
    stopAfter: allowed.stopAfter,
    switchAfter: allowed.switchAfter,
  });
}

export function sessionGuards(fixture, scenario) {
  function denied() { throw new InfraError("会话不使用外部前台和系统输入通道"); }
  // 文件判定直接从执行器调用，错误不一定经过驱动。不能在 finally 中因复核成功而恢复退出权限。
  const readOnly = isReadOnlyScenario(scenario?.id);
  let failure;
  async function verifySession(options) {
    if (failure) throw failure;
    try {
      if ((fixture.secondVault && secondVaultDir() !== fixture.secondVault) ||
          vaultDir() !== fixture.vault || envHome() !== fixture.env || resultsRoot() !== fixture.results) {
        throw new InfraError("场景输入或证据目录已偏离本次会话隔离路径");
      }
      await fixture.verify(options);
      if (scenario) sessionPlan(scenario.id, scenario.file);
    } catch (e) {
      if (readOnly) failure = e instanceof InfraError ? e : new InfraError("无法核对只读会话的隔离状态", { cause: e });
      throw failure ?? e;
    }
  }
  // 只有带原件约束的隔离环境才提供独占创建；拒绝后与文件复核失败一样停止。
  const create = fixture.createSample && (async (step, file) => {
    await verifySession();
    try {
      return await fixture.createSample(step, file);
    } catch (e) {
      failure ??= e instanceof InfraError ? e : new InfraError("无法独占创建本轮合成样本", { cause: e });
      throw failure;
    }
  });
  return { verifySession, ...(create && { createSessionSample: create }),
    readFrontmostPid: denied, tryForeground: denied, injectPointer: denied,
    injectDrag: denied, injectModifierCGEvent: denied };
}
