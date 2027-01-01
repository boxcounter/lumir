// 场景执行器：把场景文件里的步骤与断言跑成 PASS/FAIL，并留下证据。
//
// 场景格式（design: docs/process/real-machine-acceptance.md「形态」）用 YAML front-matter +
// 人读正文；一个验收项一个文件。步骤是动作，`expect` 是断言列表，逐条独立记结果——
// 一条断言失败不阻断后续步骤，好让一次运行把该场景的问题一次暴露齐。
import { foregroundGuardViolation } from "./delivery.mjs";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { appendFile, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os, { tmpdir } from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import { coordsSpace, findNode, nextSiblingNode, nodeName, parseNodes, uiNodes, windowBounds } from "./ax.mjs";
import { clickNativeMenuItem } from "./native-menu.mjs";
import {
  attachRelaunchedBundle,
  bundleBinary,
  bundleEntryPath,
  findBundleAppPid,
  fixturesDir,
  listOtherBundleInstances,
  quitBundleApp,
  quiesceStrayBundleInstances,
  resolveFixtureEntry,
  resolveVaultActionPath,
  SCENARIO_CONFIG_KEYS,
  substituteSeedTokens,
  waitForAppExit,
  writeWindowState,
} from "./app.mjs";
import { GENERATED_FIXTURE_NAMES } from "./generated-fixtures.mjs";
import { encodePng, syntheticScreenshot } from "./png.mjs";
import { DEFAULT_MIN_DIFF, DEFAULT_TOL, colorDiff, decodeScreenshot, dominantColor, formatColor, lumaSpread } from "./pixel.mjs";
import {
  clickNode,
  foregroundNote,
  foregroundWhy,
  frontmostLabel,
  frontmostPid,
  injectClickWithClickState,
  injectClickWithModifiers,
  injectChordCGEvent,
  injectDrag,
  injectPointer,
  injectHover,
  injectModifierCGEvent,
  injectWheel,
  isChordSpec,
  isNamedKeySpec,
  openFile,
  parseChordSpec,
  pressKey,
  pressKeys,
  readAx,
  readKeyWindowState,
  resizeWindowAX,
  screenWorkArea,
  settle,
  SETTLE_SAMPLE_MS,
  snapshotBody,
  StepError,
  tryForeground,
  typeInEditor,
  typeInNode,
  waitUntil,
} from "./drive.mjs";
import { envHome, envRelPath, InfraError, mkdirp, readText, repoRoot, secondVaultDir, sleep, vaultDir } from "./util.mjs";
import { applyEnvChmod, restoreEnvChmods, validateEnvChmod } from "./env-chmod.mjs";
import { waitReady, sendCommand, waitReport, writeImeReport } from "./ime-driver.mjs";
import { sendVaultOpenCommand, waitVaultOpenReady, waitVaultOpenReport } from "./vault-open-driver.mjs";
import { sendLayoutCommand, validateLayoutCommand, waitLayoutReady, waitLayoutReport, writeLayoutReport } from "./layout-probe.mjs";
import { sendQuoteCommand, waitQuoteReady, waitQuoteReport, writeQuoteReport } from "./quote-probe.mjs";
import { judgeStyleProbe } from "./style-probe.mjs";
import { EDITOR_WITNESS_ROUTES, EDITOR_WITNESS_TAG_RE, sendEditorWitnessCommand, waitEditorWitnessReady, waitEditorWitnessReport, writeEditorWitnessReport } from "./editor-witness.mjs";
import { takeFsScrollSnapshot, waitFsScrollReady } from "./fs-scroll-origin.mjs";
import { IME_CASES, IME_CASE_NAMES, IME_NATIVE_SEQUENCES } from "../driver/ime-cases.mjs";

/** 真实用户 HOME（不依赖隔离的 `envHome()`）。 */
function homeDir() {
  return process.env.HOME ?? os.homedir();
}

/** 只读 stat 一棵目录（仅一层：dir 本身 + 直接子项）；缺失即 `absent`。
 *  导出只为自测（`execute.test.mjs` 的 `realConfigStat` 判据用例）。 */
export async function readOnlyStatTree(dir) {
  try {
    const info = await stat(dir);
    const entries = {};
    for (const name of await readdir(dir)) {
      try {
        const child = await stat(path.join(dir, name));
        entries[name] = {
          ino: child.ino,
          size: child.size,
          mtimeMs: child.mtimeMs,
          isDir: child.isDirectory(),
        };
      } catch {
        // 子项在两次 stat 之间消失：记成不存在，比较时如实报差异。
        entries[name] = { missing: true };
      }
    }
    return { absent: false, dir: { ino: info.ino, mtimeMs: info.mtimeMs }, entries };
  } catch (e) {
    if (e.code === "ENOENT") return { absent: true, dir: null, entries: {} };
    throw new InfraError(`无法只读 stat 真实配置目录（环境项）：${e.message}`);
  }
}

/** 两份快照的差异（空数组 = 完全一致）。导出只为自测。 */
export function diffStatTrees(before, after) {
  const diffs = [];
  if (before.absent !== after.absent) {
    diffs.push(before.absent ? "目录从无到有" : "目录消失了");
    return diffs;
  }
  if (before.absent) return diffs;
  if (before.dir.ino !== after.dir.ino) diffs.push(`dir inode ${before.dir.ino} → ${after.dir.ino}`);
  if (before.dir.mtimeMs !== after.dir.mtimeMs) {
    diffs.push(`dir mtime ${before.dir.mtimeMs} → ${after.dir.mtimeMs}`);
  }
  for (const name of Object.keys(before.entries)) {
    const a = before.entries[name];
    const b = after.entries[name];
    if (!b) {
      diffs.push(`${name} 消失了`);
      continue;
    }
    for (const key of ["ino", "size", "mtimeMs"]) {
      if (a[key] !== b[key]) diffs.push(`${name}.${key} ${a[key]} → ${b[key]}`);
    }
  }
  for (const name of Object.keys(after.entries)) {
    if (!before.entries[name]) diffs.push(`${name} 新增`);
  }
  return diffs;
}

/**
 * 与本条任务当前记录**不同**的一个真实会话 id（判据 9 的现场：`tasks.<task>.session_id`
 * 被改成另一场真实会话，而通知快照指向它自己那场）。
 *
 * 只从磁盘上真实存在的会话文件里挑：编一个不存在的 id 也能让「读最新会话」的实现判红，但那样
 * 分不清「读错了会话」与「会话恢复失败」——判据要的是前者。
 */
async function otherVaultSessionId(current) {
  const root = path.join(envHome(), "lumir", "harness", "sessions");
  let vaults = [];
  try {
    vaults = await readdir(root, { withFileTypes: true });
  } catch {
    throw new StepError(`没有会话目录（${root}）：先让任务真跑一次再改状态`);
  }
  const ids = [];
  for (const vault of vaults) {
    if (!vault.isDirectory()) continue;
    const dir = path.join(root, vault.name);
    for (const entry of await readdir(dir)) {
      if (entry.endsWith(".jsonl")) ids.push(entry.slice(0, -".jsonl".length));
    }
  }
  const picked = ids.find((id) => id !== current);
  if (!picked) {
    throw new StepError(`找不到与本条记录不同的真实会话（当前 ${current ?? "无"}，磁盘 ${ids.length} 个）`);
  }
  return picked;
}

/**
 * 改 `config.json` 里一条 cron 任务（`cronTaskEdit` 动作与 `restart.cronTaskEdit` 共用）。
 * 两种形态：`{ drop: <id> }` 删任务；`{ id, set: { 字段: 值 } }` 手改任务字段（模拟用户手改配置）。
 *
 * **只改任务配置，绝不碰授权记录**：脚本任务的授权只能经产品的批准卡写入
 * （`cron-script-approvals.json`，change add-cron-script-executor-dec22 §2.6）。`set` 因此是**字段白名单**——
 * 脚本指纹 / 授权类字段不在名单里，写了直接拒绝，验收场景不得借手改配置伪造授权。
 */
export const CRON_TASK_SET_FIELDS = Object.freeze([
  "write_dirs", "net_hosts", "interpreter", "script_args", "timeout", "at", "delivery", "paused",
]);
export async function applyCronTaskEdit(spec) {
  if (!spec || typeof spec !== "object") throw new StepError("cronTaskEdit 需要说明对象");
  const file = path.join(envHome(), "lumir", "config.json");
  const config = JSON.parse(await readText(file));
  const tasks = config.cron?.tasks ?? [];
  if (spec.drop) {
    const next = tasks.filter((task) => task.id !== spec.drop);
    if (next.length === tasks.length) throw new StepError(`config.json 里没有任务 ${spec.drop}`);
    config.cron.tasks = next;
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    return `从 config.json 删掉任务 ${spec.drop}（剩 ${next.length} 条）`;
  }
  if (!spec.id || !spec.set || typeof spec.set !== "object") {
    throw new StepError("cronTaskEdit 需要 { drop } 或 { id, set }");
  }
  const bad = Object.keys(spec.set).filter((key) => !CRON_TASK_SET_FIELDS.includes(key));
  if (bad.length > 0) {
    throw new StepError(
      `cronTaskEdit.set 拒绝字段 ${bad.join(", ")}：只允许 ${CRON_TASK_SET_FIELDS.join(" / ")}（授权凭据不得手改伪造）`,
    );
  }
  const task = tasks.find((item) => item.id === spec.id);
  if (!task) throw new StepError(`config.json 里没有任务 ${spec.id}`);
  Object.assign(task, spec.set);
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return `手改 config.json 的任务 ${spec.id}：${JSON.stringify(spec.set)}`;
}

/** 动作与断言的白名单：`--check` 用它做静态校验，避免写错 key 要等一整轮真机才发现。 */
export const ACTIONS = new Set([
  "settle", "waitFor", "sleep", "key", "keys", "modifier", "type", "typeInNode", "click", "clickNodeText", "clickInNode", "clickEditor",
  "doubleClick", "drag", "pointer", "hover", "scroll", "focusWindow", "frontmost", "open", "configWrite", "restart", "record", "recordEditor",
  "vaultWrite", "vaultAppend", "vaultRm", "vaultSparse", "resizeWindow", "clipboardRead",
  "clipboardImage", "clipboardText", "note", "migrateHarnessSessions", "invalidate", "envWrite", "envChmod", "mockFill",
  "waitForNotification", "clickNotification", "openNotificationCenter", "closeNotificationCenter",
  // 验收专用「模拟 tap」探针（change add-acceptance-tap-probe-dec23）：把一条模拟响应按**与真实 tap
  // 同一条入队 / 归一化 / 处理链路**送进验收 bundle（触发文件 → `notify::report_response`），
  // 不经 OS 通知中心，因此不需要人点。探针只编进 `--features acceptance-tap-probe` 的验收构建。
  "simulateNotificationTap",
  // 预取通知新鲜度基线（2026-12-20 场景 252 现场）：同一 tick 触发的两条通知相隔约 0.25s 投递，
  // 第二条等待若在第一条等完（~90s）之后才取基线，就把本次投递当成旧条目、永远等不到。
  "snapshotNotification",
  // 退出后点击（change add-cron-notification-relaunch）：正常退出 + 按 bundle id 重新附着 +
  // 改 cron-state.json 的现场（跨天 / 台账外 id / 快照会话三条判据都要它）。
  "quitApp", "attachRelaunched", "cronStateEdit", "cronTaskEdit", "realConfigStat",
  // `waitForFile`（M616）：轮询**磁盘事实**直到成立——「等日志里出现某个事件」这类判据此前只能
  // 靠 `sleep` 猜时长，或借通知横幅（M616 之前横幅会被**更早一次 run 的同标题通知**满足；M617
  // 给通知等待加了新鲜度基线，横幅不再有这个缺口，但「等某个日志事件」仍应直接读那份日志）。
  "waitForFile",
  // 等 runner 当前实例的 app 进程退出（change quit-discard-all-dec06）：只接受 ctx.pid，场景
  // YAML 不能传 pid / shell；用于区分「受控命令真的退出」与「随后被 restart 的 stopApp 收掉」。
  "expectAppGone",
  // WKWebView 合成 IME 序列（change fix-ime-list-composition-nov20 收尾）：只在验收实例的
  // Vite 注入驱动里跑；报告写隔离 env，由场景用 file.jsonl 断言。
  "imeDrive",
  // 只读编辑器几何探针（change fix-logical-line-selection-nov30）：读当次 WKWebView 的屏行
  // 序列，证明「这一行真的软折行」；报告写隔离 env，由场景用 file.jsonl 断言。
  "layoutProbe",
  // 消息摘录片段跳回的真实 WKWebView Range 几何（change fix-message-quote-fragment-dec02）：
  // 只读卡片摘录对应的 Range 与 transcript 客户盒的相对几何；报告写隔离 env。
  "quoteProbe",
  // 只读样式探针（change unify-selection-focus-style-dec16）：读焦点元素的计算焦点框 / 游标行样式与
  // `:root[data-input-source]`；AX 不暴露计算样式。
  "styleProbe",
  // 编辑器文档见证探针（只读 CM doc 全文 + 选区 + 输入 route）：读当次 WKWebView 的
  // `view.state.doc`（⌘S 保存链路读的同一份 source of truth）；报告写隔离 env，场景用
  // file.jsonl 断言，用于区分视图 / 源码发散的三类根因。
  "editorWitness",
  // 全屏滚动原点断言（change fix-fullscreen-scroll-origin-dec11）：读 /__lumir-scroll-probe 的
  // 表格 / 代码块全屏滚动壳 scrollLeft / scrollTop，断言为原点。
  "fsScrollOrigin",
  // 首启验收的首个 vault 打开（change add-first-run-onboarding-nov25）：只在验收实例的
  // Vite 注入桥里跑，内部走 switchToVault 完整链路；不重启、不 reload。
  "vaultOpenPath",
  // 原生菜单点击（880/880b）：KimiCU 的 AX 文本不暴露 AXMenuBarItem 节点，按 pid 的 Swift
  // Accessibility helper 打开 File 菜单并按下菜单项；找不到菜单 / 项即非零退出。
  "clickMenuItem",
  // 只读壳层滚动探针读数（change align-link-activation-dec11 的 12v）：读 .cm-scroller scrollTop，
  // 供「链接菜单关闭路径不改变滚动位置」的漂移断言。记录模式给 `as`，断言模式给 `driftFrom`+`maxDrift`。
  "scrollProbe",
]);
export const EXPECT_KINDS = new Set(["ax", "editor", "file", "glob", "shot", "window", "clipboard", "pixel", "geom", "bytes", "node", "metaLine"]);

export function scopedAxOrder(nodes, scope, markers) {
  const role = scope?.role;
  const name = scope?.name;
  const re = name instanceof RegExp ? name : name ? new RegExp(String(name)) : null;
  const hits = nodes.filter((node) => {
    if (role && node.role !== role) return false;
    if (!re) return true;
    return re.test(node.title ?? "") || re.test(node.label ?? "") || re.test(node.value ?? "");
  });
  if (hits.length !== 1) return { ok: false, error: `scope 应唯一，实际 ${hits.length} 个` };
  const root = hits[0];
  const subtree = [];
  for (let index = root === nodes[0] ? 0 : nodes.indexOf(root); index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node !== root && node.depth <= root.depth) break;
    subtree.push(node);
  }
  const texts = subtree.map((node) => `${node.role} ${nodeName(node)} ${node.help ?? ""}`.trim());
  let cursor = 0;
  const offsets = new Map();
  const positions = [];
  for (const marker of markers) {
    let position = -1;
    for (let index = 0; index < texts.length; index += 1) {
      const revisitableTextArea = subtree[index].role === "AXTextArea" && offsets.has(index);
      if (index < cursor && !revisitableTextArea) continue;
      const offset = offsets.get(index) ?? 0;
      if (texts[index].includes(String(marker), offset)) {
        position = index;
        if (subtree[index].role === "AXTextArea") {
          offsets.set(index, texts[index].indexOf(String(marker), offset) + String(marker).length);
          cursor = Math.max(cursor, index);
        } else {
          cursor = index + 1;
        }
        break;
      }
    }
    if (position < 0) return { ok: false, error: `composer 子树缺少或乱序 marker ${JSON.stringify(marker)}`, texts, positions };
    positions.push(position);
  }
  const textAreas = subtree.filter((node) => node.role === "AXTextArea");
  if (textAreas.some((node) => node.value === null)) return { ok: false, error: "composer 的 AXTextArea.value 不可读", texts, positions };
  return { ok: true, root, subtree, texts, positions, textAreas };
}

/** 焦点读数（M678）：`ax: { focused: … }` 断言与 `focusWindow click` 的焦点校验**唯一**的实现
 *  （同一条语义两处实现，会在下一次改判定时只改到一处——REVIEW.md「同一语义两处真源」条）。
 *
 *  `focused` 走**解析结果**而不是 AX 原始文本：原始文本上的正则没有节点边界意识，
 *  `AXTextArea[\s\S]*?\(focused\)` 在 `(focused)` 落在后面的节点上时照样匹配（r1 评审实证：冲突
 *  toast 的 AXButton 就在 AXTextArea 之后）。判定 = AX 里**恰有一个** focused 节点。
 *
 *  `isEditor` 必须按**节点身份**判、不能只看 role：编辑器与 harness composer 都是 `AXTextArea`
 *  （224 的首个 dump 里 `[166]` 是编辑器、`[250]` 是 composer）。只看「恰有一个 AXTextArea 有
 *  焦点」时，**单击没落地、焦点还留在 composer** 也判通过——正是本动作要防的假绿。编辑器节点
 *  取 `ax.textarea`（与 `clickEditor` / `keys` 的「第一个 AXTextArea」同一口径）。 */
export function focusedRoleReading(nodes, { editor = null } = {}) {
  const focused = nodes.filter((n) => n.focused);
  return {
    count: focused.length,
    roles: focused.map((n) => n.role),
    role: focused.length === 1 ? focused[0].role : null,
    // 名称取 `nodeName`（title > label > value）：`ax.focused` 的 `{ role, name }` 形态据此
    // 区分「同一个 role 的哪一个节点」——只认 role 时焦点落在任意 AXButton 都能通过（P3-1）。
    name: focused.length === 1 ? nodeName(focused[0]) : null,
    isEditor: Boolean(editor) && focused.length === 1 && focused[0] === editor,
  };
}

/** 「角色 · 时间」行的结构化读数（场景 152 的假 FAIL 收口，2026-11-23）。
 *
 *  真机 AX 把 who 行渲染成**两个相邻的 AXStaticText**——`你` 与 `· 3秒前` 各占一个节点（Agent
 *  同形）。连续文本判据 `/你 · ?[0-9]+ ?(秒|分钟|小时)前/` 因此永远跨不过节点边界：读数明明在场
 *  （截图可证）而断言判红。这里改判**解析后的树结构**：文本恰等于 `role` 的节点之后，紧邻的下一个
 *  同级节点必须是可读的 AXStaticText 且其文本命中 `time`（`matcher()` 口径）。
 *
 *  失败面全部判红、不静默：角色节点缺失、文本为角色的节点不是文本节点、后面没有同级节点、
 *  相邻节点不可读、相邻节点不是 AXStaticText、相邻文本不匹配时间读数（错配）。**每一条**匹配到
 *  角色的节点都要有读数——多消息里只有一条带读数同样是回归，不是「至少有一条就行」。
 *
 *  `role` 是**角色节点的完整文本**（逐字比较，不是正则）；`time` 是 `matcher()` 口径（子串或
 *  `/…/`），与其余断言一致。 */
export function metaLineReading(nodes, { role, time }) {
  const m = matcher(time);
  const roleNodes = nodes.filter((n) => nodeName(n) === role);
  if (roleNodes.length === 0)
    return { ok: false, reason: `角色节点缺失：AX 树里没有文本恰为 ${JSON.stringify(role)} 的节点`, readings: [] };
  const readings = [];
  const problems = [];
  for (const roleNode of roleNodes) {
    if (roleNode.role !== "AXStaticText") {
      problems.push(`文本为 ${JSON.stringify(role)} 的节点角色是 ${roleNode.role}（不是可读文本节点）`);
      continue;
    }
    const sibling = nextSiblingNode(nodes, roleNode);
    if (!sibling) {
      problems.push(`「${role}」后面没有同级节点（时间读数缺失）`);
      continue;
    }
    const text = nodeName(sibling);
    if (!text) {
      problems.push(`「${role}」的相邻节点 ${sibling.role} 不可读（没有文本）`);
      continue;
    }
    if (sibling.role !== "AXStaticText") {
      problems.push(`「${role}」的相邻节点是 ${sibling.role} ${JSON.stringify(text)}（不是时间读数节点）`);
      continue;
    }
    if (!m.test(text)) {
      problems.push(`「${role}」的相邻节点是 ${JSON.stringify(text)}，不匹配时间读数 ${m.show}`);
      continue;
    }
    readings.push(`${role} → ${text}`);
  }
  return problems.length === 0 ? { ok: true, readings } : { ok: false, reason: problems.join("；"), readings };
}

/** 真实正文单击的落点（相对 AXTextArea bbox 的**窗口局部点**偏移，M678；M762 改单位）：
 *  `focusWindow click` 与 `clickEditor real` 共用同一份坐标口径。
 *
 *  **落点在编辑器正文里，绝不在标题栏**——这是本动作合同的核心。标题栏整条是
 *  `data-tauri-drag-region="deep"` 拖拽区（`src/shell.ts:104`），真实单击打在那里会让 WKWebView
 *  **失去**焦点（AX 的 `(focused)` 标记消失），此后整页 `mouseMoved` 不再投递、键盘注入也不可靠：
 *  M669 给 222/224/228 加的「标题栏单击买 key window」因此买到的是相反的东西（M670 现场读数：
 *  `.local/probes/m670-hover-probe.md`）。正文单击同一拍买到三样——窗口成为 key、webview 拿到
 *  焦点、编辑器拿到 DOM 焦点（键盘有落点），且单击本身不写文档。
 *
 *  `dx=40` 落在正文行首前的顶部留白（`clickEditor` 多年的缺省落点；`dx=0` 在编辑器左缘的滚动 /
 *  留白带上），`dy=6` 同理。文档以块 widget 开头时这两个偏移仍在 widget 之上的留白里——别把
 *  它们改成会落进渲染块的点（落进块里可能撤下渲染态，那是场景没声明的副作用）。
 *
 *  **单位是窗口局部点**（M762）：标定值描述的是「离编辑器左缘 / 顶边多远」，属**物理量**；
 *  上游改截图密度不该让同一份标定换一个落点。M761 之前这里按**截图像素**加偏移，KimiCU 0.6.8
 *  把截图长边从 1152 提到 2048（0.96 → 1.707 像素/点）之后，53 的 `dx=110` 从 114.6pt 缩到
 *  64.4pt（落点左移 50.2pt，点到了粗体行上方的空行）。换算因此分两步：bbox（截图像素）先按
 *  `窗口宽 ÷ 截图宽` 折成窗口点，再加 dx/dy；证据行仍折算回截图像素打印（与截图同一空间）。 */
const CONTENT_FOCUS_DX = 40;
const CONTENT_FOCUS_DY = 6;

/** 焦点手势的重试与复读节拍（M678）：第一次真实单击可能被窗口激活过程吃掉（M667 现场：第一次
 *  KimiCU 点击后红绿灯转灰、后续手势对着空转现场），所以「点一次就断言」不够——每轮单击后读
 *  焦点，未建立再点一次。AX 的 focused 标记滞后于 DOM 焦点，故每轮补一次复读。 */
const CONTENT_FOCUS_ATTEMPTS = 3;
const CONTENT_FOCUS_REREAD_MS = 400;

/** `do: click` 的 `target.modifiers` 允许的修饰键（M379；早期 backlog「`click` 不支持修饰键」条，原文见 git 历史，现行能力见 README 的 `click.modifiers`）：KimiCU 与 swift 两侧的
 *  别名都收（`meta`/`cmd` 是同一个键的两种说法），小写比较。 */
const MODIFIER_ALIASES = new Set(["meta", "cmd", "command", "super", "control", "ctrl", "shift", "alt", "option"]);

/** YAML 表（非数组、非 null 的对象）：`config.editor` / `configWrite.editor` 的形状判据。 */
function isPlainTable(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** `file` 断言的判据键（M543）：一条断言里写了几个就**逐条判几条**、每条落一条结果记录
 *  （删掉了旧的「按优先级只判第一个命中键」的 `if` 链——多写的键在旧实现里静默失效）。顺序只
 *  决定 steps.md 里记录的先后，不再决定「谁生效」。 */
const FILE_JUDGE_KEYS = [
  "exists", "changedSince", "unchangedSince", "mtimeUnchangedSince", "mtimeNewerThan", "has", "not", "count",
  // 整篇逐字判据（M832）：保存后「盘上内容 = 编辑模型终态」这类判据需要它——`has` 是子串，
  // 对多余字符 / 顺序错误没有区分度。
  "exact",
  "jsonl",
  // 会话留存里的**工具结果**（M783）：`messages[]` 中 `type=function_call_output` 的 `output` 是
  // 字符串化 JSON，按解析后的字段判——手写转义层的子串断言写错即静默（M777 现场三条全错）。
  "jsonlOutput",
  // 结构化比对（change add-cron-notification-relaunch r1 P2-2）：绑定台账条目与 `tasks` 段
  // 的会话标识并**逐字**比较——`has` 只能证明「文件里某处有 session_id」。
  "cronNoticeSession",
];

// runScenario 会在步骤之后执行 teardown；单个 file 定义也可能产生多条结果。
export function expectedAssertionCount(scenario) {
  const checks = [...scenario.steps.flatMap(step => step.expect ?? []), ...(scenario.teardown ?? [])];
  return checks.reduce((count, check) => count + (check.file
    ? Math.max(1, FILE_JUDGE_KEYS.filter(key => check.file[key] !== undefined).length) : 1), 0);
}

/** 只可能出自「以为在写正则」的转义序列（M556）：转义元字符，或 `\d` / `\w` / `\s` 这类字符组。
 *  `\n` / `\t` 与 `\\` 不在内——裸串里它们是**字面量**（匹配 JSONL / 代码里的 `\n`、转义的反斜杠
 *  本身），有正当写法；`\int` 这类也不是正则转义（场景 02 的 LaTeX 判据即此）。 */
const REGEX_ESCAPE = /\\(?:[(){}[\]|.*+?^$]|[dDwWsSbB])/;

/** 一个 `matcher()` 判据值的形态问题（M556）：返回命中的转义序列，无问题返回 null。
 *
 *  `matcher()`（本文件下方）对**不带 `/…/` 包裹**的串按**子串**匹配，只有 `/…/` 才解成正则。
 *  裸串里写 `\(` / `\.` / `\d` 时，子串找的是「反斜杠 + 字符」两字符序列，而被匹配文本里只有
 *  字符本身 ⇒ 永远命中 0 次：正向断言恒假红、负向断言恒绿。M553 的场景 161/162 首跑即此（AX
 *  证明元素都在、断言假红），故 `--check` 挡住这个形态。
 *
 *  不在此判的两类：① `/…/` 形态（正则，转义正是要写的）；② `target.name` / `marker` /
 *  `glob.pattern` 这些**裸正则源**字段——它们不走 `matcher()`，`\.` 在那里是对的。 */
function barePatternEscape(value) {
  if (typeof value !== "string" || value.length <= 1) return null;
  if (parsePatternString(value).kind === "regex") return null;
  return REGEX_ESCAPE.exec(value)?.[0] ?? null;
}

export function modifierSpecProblem(step) {
  if (step.side !== "left" && step.side !== "right") return `do=modifier 的 side 只支持 left / right，实际 ${JSON.stringify(step.side)}`;
  if (step.phase !== "down" && step.phase !== "up") return `do=modifier 的 phase 只支持 down / up，实际 ${JSON.stringify(step.phase)}`;
  return null;
}

export function modifierTransitionProblem(step, heldSide) {
  if (step.phase === "down") return heldSide === null ? null : `Meta ${heldSide} 仍按住，不能再次 down；先同侧 up`;
  return heldSide === null ? "Meta phase=up 没有配对的 down" : heldSide === step.side ? null : `按住的 Meta ${heldSide} 与松开的 ${step.side} 不同侧`;
}

/** 正常 up 与场景 finally 共用；失败时保留状态，让 finally 能再试一次。 */
export function releaseModifier(vars, inject = injectModifierCGEvent) {
  const side = vars.__heldMetaSide ?? null;
  if (side === null) return null;
  const out = inject(side, "up");
  vars.__heldMetaSide = null;
  return out;
}

/** 左键按住兜底（change native-drag-reveal-scenario-dec14，评审 r1 P2-1）：`pointer down` 记 `vars.__heldPointer`，
 *  `pointer up` 成功才清；场景收尾 finally 若仍置位就补一次 up（与 `releaseModifier` 同口径）。失败时保留状态让 finally 能再试。 */
export async function releasePointer(vars, inject = injectPointer) {
  const held = vars.__heldPointer ?? null;
  if (held === null) return null;
  const out = await inject("up", held);
  vars.__heldPointer = null;
  return out;
}

/** 保存动作分类（静态 lint 用，2026-12-09）：⌘S / Save All / 保存类对话框按钮 / 设置面板「保存」。
 *  返回 null = 不是保存动作；`settings` 单独标出，供 264 的跟进期豁免使用。 */
const SAVE_CHORD = /^(?:cmd|command|meta|super)\+s$/i;
const SAVE_WAIT_TIMEOUT_MS = 15_000;
/** no-op 保存的缺席窗口下限（README「保存后的磁盘断言」第 4 条）：266p 实测 ~400ms 写盘 + IPC 裕量，
 *  且不短于旧写法的 1200ms。窗口更短时不得把「读了旧字节」当成「没有写」。 */
const NO_WRITE_ABSENCE_WINDOW_MS = 1500;
function saveStepKind(step) {
  if (!step) return null;
  const chords = [];
  if (typeof step.key === "string") chords.push(step.key);
  if (Array.isArray(step.keys)) chords.push(...step.keys.filter((k) => typeof k === "string"));
  if (chords.some((c) => SAVE_CHORD.test(c.trim()))) return "key";
  if (step.do === "clickMenuItem" && typeof step.item === "string" && /^save(?:\s+all)?$/i.test(step.item.trim()))
    return "menu";
  if (step.do !== "click") return null;
  const target = step.target?.name ?? step.target?.any;
  if (typeof target !== "string") return null;
  // target.name 是**裸正则源**（`^保存$` 形态）；去掉首尾锚点后按字面判，避免把 `保存并…` 误当设置面保存。
  const bare = target.replace(/^\^/, "").replace(/\$$/, "");
  if (bare === "保存" || bare === "Save") return "settings";
  if (/保存全部|全部保存|保存并|覆盖保存|另存为/.test(bare)) return "dialog";
  if (/^Save All$|^Save and /i.test(bare)) return "dialog";
  return null;
}

const FILE_POSITIVE_KEYS = ["has", "exact", "changedSince"];

/** 保存窗口里**不关闭窗口**的动作：读盘 / 等状态 / 键盘（含 Escape 取消） / 记录基线。
 *  P3-3 的窗口边界：只有真正改变文档 / 磁盘 / 打开上下文的动作才结束窗口；
 *  `⌘S → Escape → file.has` 这类写法因此仍会被检查（不会靠一个取消键把窗口关掉）。 */
const SAVE_WINDOW_KEEP = new Set([
  "sleep",
  "settle",
  "waitFor",
  "waitForFile",
  "key",
  "keys",
  "record",
  "recordEditor",
  "note",
  "focusWindow",
  "hover",
  "scroll",
]);

/** fixture 的已知字节（与 `resetVault` 同源：fixtures/ 下的全部 .md 都会拷进验收 vault）。 */
let fixtureBytesCache = null;
function fixtureBytes() {
  if (fixtureBytesCache) return fixtureBytesCache;
  const out = new Map();
  try {
    for (const name of readdirSync(fixturesDir())) {
      if (!name.endsWith(".md")) continue;
      try {
        out.set(name, readFileSync(path.join(fixturesDir(), name), "utf8"));
      } catch {
        // 读不到的 fixture 留未知：宁可不报，也不猜字节。
      }
    }
  } catch {
    // fixtures 目录不可读（单测里的合成场景）：全部留未知。
  }
  fixtureBytesCache = out;
  return out;
}

function diskState(scenario) {
  const state = new Map();
  for (const [name, bytes] of fixtureBytes()) state.set(name, { bytes, stale: false, facts: [] });
  for (const name of scenario.fixtures ?? []) {
    if (typeof name !== "string" || state.has(name)) continue;
    try {
      state.set(name, { bytes: readFileSync(path.join(fixturesDir(), name), "utf8"), stale: false, facts: [] });
    } catch {
      // 非 .md fixture / 生成式文件：留未知。
    }
  }
  return state;
}

/** 把等待判据在「保存前已知字节 / 上一次保存窗口建立的事实」上求值：true / false / null（不可判定）。 */
function evalSavePredicate(kind, want, st, baselines) {
  const bytes = st && !st.stale && typeof st.bytes === "string" ? st.bytes : null;
  const facts = st?.facts ?? [];
  if (kind === "exact") {
    if (bytes !== null) return bytes === want;
    if (facts.some((f) => f.exact === want)) return true;
    return null;
  }
  if (kind === "has") {
    const m = matcher(want);
    if (bytes !== null) return m.test(bytes);
    if (
      facts.some(
        (f) =>
          (f.has !== undefined && String(f.has) === String(want)) ||
          (f.exact !== undefined && m.test(f.exact)),
      )
    )
      return true;
    return null;
  }
  if (kind === "changedSince") {
    const baseBytes = baselines.get(want);
    if (typeof baseBytes !== "string") return null;
    if (bytes !== null) return bytes !== baseBytes;
    // 上一次保存窗口建立的事实若在基线字节上不成立，说明盘上已经不是基线了。
    if (
      facts.some(
        (f) =>
          (f.exact !== undefined && f.exact !== baseBytes) ||
          (f.has !== undefined && !matcher(f.has).test(baseBytes)),
      )
    )
      return true;
    return null;
  }
  if (kind === "count") {
    if (bytes === null) return null;
    const m = matcher(want.pattern);
    return bytes.split("\n").filter((line) => m.test(line)).length === want.exact;
  }
  return null;
}

function addSaveFact(facts, path, fact) {
  if (!facts.has(path)) facts.set(path, []);
  facts.get(path).push(fact);
}

/** 窗口结束：把窗口内建立的事实写成下一次保存的「已知前置字节」。 */
function closeSaveWindow(save, state) {
  if (!save) return;
  for (const [pathName, facts] of save.facts) {
    const exact = [...facts].reverse().find((f) => f.exact !== undefined);
    state.set(pathName, { bytes: exact ? exact.exact : null, stale: exact === undefined, facts });
  }
}

/**
 * 保存后的**正向** `file` 断言必须先 `do: waitForFile` 等同一个磁盘事实，且等待条件本身要有区分度
 * （2026-12-09；P1 / P2 评审后重写）。
 *
 * 真机 266p 现场（2026-12-09 20:58，`.local/acceptance/2026-12-09/266p-editor-witness-divergence/steps.md`）：
 * 编辑后文档与 dirty 都对，`⌘S` 后约 400ms 读盘仍是旧字节，下一条基线才看到写入落地。所以：
 * - 正向断言必须先用 `waitForFile` 等同一 path 同一判据（`changedSince` 可覆盖 exact / has）；
 * - 等待条件不许在**保存前字节**上已经成立——fixture / `vaultWrite` / 上一条 exact 都是已知源；
 * - 负向 `not` / `unchangedSince` / `mtimeUnchangedSince` 是「没写」的缺席检查；`unchangedSince`
 *   与 `mtimeUnchangedSince` 成对出现时整条断言豁免（字节等于基线已蕴含正键）；
 * - 保存类等待 MUST 显式写 `timeoutMs`（默认 120s 会让坏链路逐个耗满两分钟）。
 */
function checkSaveResultWaits(scenario, steps, push) {
  const state = diskState(scenario);
  const baselines = new Map();
  let save = null;

  for (const [i, step] of steps.entries()) {
    const at = `steps[${i}]${step.name ? `(${step.name})` : ""}`;
    const kind = saveStepKind(step);
    const saveStep = kind !== null;

    // 窗口结束：非等待动作，或另一次保存开始。纯 expect 步（无 do）保持窗口。
    const keepsWindow = !step.do || step.do === "none" || SAVE_WINDOW_KEEP.has(step.do);
    if (save && (saveStep || !keepsWindow)) closeSaveWindow(save, state);
    if (save && (saveStep || !keepsWindow)) save = null;

    // 外部写先落进磁盘模型（它们本身就是窗口边界）。
    if (step.do === "vaultWrite" && step.vault === undefined && typeof step.file === "string" && typeof step.content === "string") {
      state.set(step.file, { bytes: step.content, stale: false, facts: [] });
    } else if (
      step.do === "vaultAppend" &&
      step.vault === undefined &&
      typeof step.file === "string" &&
      typeof step.content === "string"
    ) {
      const st = state.get(step.file);
      state.set(
        step.file,
        st && !st.stale && typeof st.bytes === "string"
          ? { bytes: st.bytes + step.content, stale: false, facts: [] }
          : { bytes: null, stale: true, facts: [] },
      );
    } else if (step.do === "vaultRm" && typeof step.file === "string") {
      state.set(step.file, { bytes: null, stale: true, facts: [] });
    }

    if (saveStep) {
      save = {
        index: i,
        pre: new Map(),
        facts: new Map(),
        waited: new Map(),
        // no-op 保存的「没写」判据需要缺席窗口或正向屏障（README 第 4 条）。
        absenceWindowMs: 0,
        diskBarrier: false,
      };
      for (const [pathName, st] of state)
        save.pre.set(pathName, { bytes: st.bytes, stale: st.stale, facts: st.facts.slice() });
    }

    // 缺席窗口：保存窗口里的 `sleep` 取最长的一次。窗口不因读盘 / 键盘 / record 重置；
    // 下一次保存或改变文档 / 磁盘 / 上下文的动作会关窗。
    if (step.do === "sleep" && save) {
      const ms = Number(step.ms);
      if (Number.isFinite(ms) && ms > save.absenceWindowMs) save.absenceWindowMs = ms;
    }

    if (step.do === "waitForFile" && save) {
      const spec = step.waitForFile ?? {};
      if (typeof spec.path === "string") {
        if (step.timeoutMs === undefined)
          push(
            `${at} 的保存等待没有写 timeoutMs：保存链路整体坏掉时会耗满默认 120s；保存类等待统一写 ${SAVE_WAIT_TIMEOUT_MS}` ,
          );
        const st = save.pre.get(spec.path) ?? null;
        const checks = [];
        if (spec.exact !== undefined) checks.push(["exact", evalSavePredicate("exact", spec.exact, st, baselines)]);
        if (spec.has !== undefined) checks.push(["has", evalSavePredicate("has", spec.has, st, baselines)]);
        if (spec.changedSince !== undefined)
          checks.push(["changedSince", evalSavePredicate("changedSince", spec.changedSince, st, baselines)]);
        if (spec.count !== undefined) checks.push(["count", evalSavePredicate("count", spec.count, st, baselines)]);
        if (checks.length > 0 && checks.every(([, v]) => v === true))
          push(
            `${at} 的保存等待（path=${spec.path}，判据 ${checks.map(([k]) => k).join("/")}）在保存前的已知字节上已经成立——` +
              "保存没落地时它会立即放行，等于没有等；改成保存前 record + changedSince，或等一个保存后才会出现的 exact",
          );
        // 正向 waitForFile 是「保存的写盘已经落地」的等价屏障：条件不是在保存前字节上已经成立
        // （全部已成立的是伪等待，上面会单独报）就说明它是保存之后才出现的事实。此后同一
        // 保存窗口里的「没写」判据不必再等缺席窗口。
        if (checks.length > 0 && !checks.every(([, v]) => v === true)) save.diskBarrier = true;
        const keys = save.waited.get(spec.path) ?? new Set();
        for (const key of FILE_POSITIVE_KEYS) if (spec[key] !== undefined) keys.add(key);
        save.waited.set(spec.path, keys);
        if (spec.exact !== undefined) addSaveFact(save.facts, spec.path, { exact: String(spec.exact) });
        if (spec.has !== undefined) addSaveFact(save.facts, spec.path, { has: spec.has });
      }
    } else if (step.do === "waitForFile") {
      // 窗口外的 exact 等待同样给出可信字节（后续保存的前置字节来源之一）。
      const spec = step.waitForFile ?? {};
      if (typeof spec.path === "string" && spec.exact !== undefined)
        state.set(spec.path, { bytes: String(spec.exact), stale: false, facts: [{ exact: String(spec.exact) }] });
    }

    for (const [j, exp] of (Array.isArray(step.expect) ? step.expect : []).entries()) {
      const spec = exp?.file;
      if (!spec || typeof spec.path !== "string") continue;
      const positive = FILE_POSITIVE_KEYS.filter((key) => spec[key] !== undefined);
      // 无写配对是缺席检查：字节等于基线已经蕴含随后的 has / exact。
      const noWrite = spec.unchangedSince !== undefined && spec.mtimeUnchangedSince !== undefined;
      // 负向「没写」判据（unchangedSince / mtimeUnchangedSince）在保存窗口里同样要有时序屏障：
      // 没有 ≥1500ms 的缺席窗口、也没有正向 waitForFile 证明写盘已落地时，读到的是保存前旧字节，
      // 错误路径的迟到写盘会整条空过（r1-delta P3-a：219 / 230b / 874）。
      if (save && (spec.unchangedSince !== undefined || spec.mtimeUnchangedSince !== undefined)) {
        const absenceWindow = save.absenceWindowMs >= NO_WRITE_ABSENCE_WINDOW_MS;
        const written = [
          spec.unchangedSince !== undefined ? "unchangedSince" : "",
          spec.mtimeUnchangedSince !== undefined ? "mtimeUnchangedSince" : "",
        ]
          .filter(Boolean)
          .join(" + ");
        if (!absenceWindow && !save.diskBarrier)
          push(
            `${at} expect[${j}] 的「没写」判据（path=${spec.path}，${written}）在保存动作 ` +
              `steps[${save.index}] 之后既没有 ≥${NO_WRITE_ABSENCE_WINDOW_MS}ms 的缺席窗口（do: sleep），也没有正向的 waitForFile 屏障——` +
              "读到的是保存前的旧字节，迟到的写盘会让这条判据空过；" +
              `补 do: sleep {ms: ${NO_WRITE_ABSENCE_WINDOW_MS}} 并把 unchangedSince 与 mtimeUnchangedSince 成对写（见 README「保存后的磁盘断言」第 4 条）`,
          );
        else if (
          absenceWindow &&
          !save.diskBarrier &&
          (spec.unchangedSince === undefined || spec.mtimeUnchangedSince === undefined)
        )
          push(
            `${at} expect[${j}] 的 no-op 保存缺席检查只写了 ${written}——` +
              "写了同一份内容时 sha256 相同而 mtime 会推进，两半必须成对写才能判「真的没写」（见 README「保存后的磁盘断言」第 4 条）",
          );
      }
      if (save && positive.length > 0 && !noWrite) {
        const waited = save.waited.get(spec.path) ?? new Set();
        const missing = positive.filter((key) => !waited.has(key) && !waited.has("changedSince"));
        if (missing.length > 0)
          push(
            `${at} expect[${j}] 的 file 正向断言（path=${spec.path}，判据 ${missing.join("/")}）在保存动作 ` +
              `steps[${save.index}] 之后没有先 do: waitForFile 等同一个磁盘事实——保存写入与断言读盘会抢跑；` +
              "负向判据（not / unchangedSince / mtimeUnchangedSince）不受这条限制",
          );
      }
      if (save) {
        if (spec.exact !== undefined) addSaveFact(save.facts, spec.path, { exact: String(spec.exact) });
        if (spec.has !== undefined) addSaveFact(save.facts, spec.path, { has: spec.has });
      } else if (spec.exact !== undefined) {
        state.set(spec.path, { bytes: String(spec.exact), stale: false, facts: [{ exact: String(spec.exact) }] });
      }
    }

    if (step.do === "record" && typeof step.file === "string") {
      let bytes = null;
      if (save) {
        // 保存窗口还开着：盘上可能已经是窗口里那次保存的新字节（只有 exact 事实能给出可信值；
        // 没有 exact 就记 null——宁可跳过区分度检查，也不拿保存前字节冒充保存后基线）。
        const pending = save.facts.get(step.file);
        const pendingExact = pending ? [...pending].reverse().find((f) => f.exact !== undefined) : undefined;
        if (pendingExact) bytes = pendingExact.exact;
      } else {
        const st = state.get(step.file);
        if (st && !st.stale && typeof st.bytes === "string") bytes = st.bytes;
      }
      baselines.set(step.as ?? step.name, bytes);
    }
  }
  closeSaveWindow(save, state);
}
/** 静态校验一个场景，返回问题列表（空 = 通过）。 */
/** `node.bbox` 支持的相对几何关系（P3：868 的候选列表揭示几何）。
 *
 *  参照物是同一次 AX 读数里的另一个 UI 节点；两个 bbox 因此天然在同一坐标空间（mode=ax 是窗口
 *  局部点，mode=full 是截图像素），不在这里做单位换算。关系都取**整盒**语义：
 *  - `above`：节点盒整体在参照盒上沿之上（`node.y + node.h <= ref.y`）；
 *  - `below`：节点盒整体在参照盒下沿之下（`node.y >= ref.y + ref.h`）；
 *  - `inside`：节点盒整体落在参照盒内。
 *  只给整盒关系、不做「部分重叠」：候选行被滚出列表视口时是整行在视口外，部分可见的行
 *  （贴边的上下文行）不该被这两条判据误判。 */
export const NODE_BBOX_RELATIONS = ["above", "below", "inside"];

/** 节点盒与参照盒的整盒关系（纯函数；`node.bbox` 运行时与单测共用这一份）。 */
export function nodeBboxRelationOk(relation, nodeBox, refBox) {
  if (nodeBox === null || refBox === null) return false;
  if (relation === "above") return nodeBox.y + nodeBox.h <= refBox.y;
  if (relation === "below") return nodeBox.y >= refBox.y + refBox.h;
  if (relation === "inside") {
    return (
      nodeBox.x >= refBox.x &&
      nodeBox.y >= refBox.y &&
      nodeBox.x + nodeBox.w <= refBox.x + refBox.w &&
      nodeBox.y + nodeBox.h <= refBox.y + refBox.h
    );
  }
  return false;
}

export function checkScenario(scenario) {
  const problems = [];
  const push = (m) => problems.push(`${scenario.id}: ${m}`);
  /** `snapshotNotification` 的 `as` → { title, body }：按步骤顺序登记，供后续 `baseline:` 引用校验。 */
  const notificationSnapshots = new Map();
  /** 走 `matcher()` 的判据值形态检查（M556）：`where` 是给人看的字段路径（`steps[2](名字) expect[0] ax.has`）。 */
  const pushBare = (where, value) => {
    const flagProblem = patternFlagProblem(value);
    if (flagProblem) {
      push(`${where} 的 /…/flags 写法无法解析：${flagProblem}`);
      return;
    }
    const hit = barePatternEscape(value);
    if (!hit) return;
    push(
      `${where} 的裸串含正则转义「${hit}」：matcher() 对不带 /…/ 的串按**子串**匹配，` +
        "子串找的是「反斜杠 + 字符」两字符序列，永远命中 0 次（正向断言恒假红、负向断言恒绿）；" +
        "要正则语义请写成 /…/ 形态",
    );
  };
  if (!scenario.id) push("缺少 id");
  if (scenario.item === undefined) push("缺少 item");
  if (scenario.open && !scenario.marker) push(`open=${scenario.open} 但没写 marker（无法判断是否打开成功）`);
  // `requires: bundle`（M605）：通知点击类场景只能在打包实例下判——dev flavour 把通知归属写成
  // `com.apple.Terminal`，点击响应到不了本进程（见 README「实例 flavour」）。写错值会让 runner
  // 静默忽略这条声明、场景在 dev 下跑出一串与产品缺陷无法区分的 FAIL，故在静态校验里挡。
  if (scenario.requires !== undefined && scenario.requires !== "bundle")
    push(`requires 只支持 "bundle"（当前声明 ${JSON.stringify(scenario.requires)}）`);
  // 空步骤表（M543）：`steps:` 写到 front-matter 的闭合 `---` 之后时，`loadScenario` 只解析第一段
  // front-matter、整份步骤表落进 body 被丢掉；而本函数遍历的是 `(scenario.steps ?? [])`——空数组
  // 时循环体一次都不进、零问题返回，于是 `run.mjs --check` 报 PASS，真机跑批里该场景**零断言判
  // PASS**（场景 158 的实证，M535 才补上场景本体）。「零断言假绿」是本套件最该挡的形态，因此在
  // 静态校验的第一屏就挡：场景必须有非空步骤表。
  if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) {
    push("缺少 steps（步骤表必须写在 front-matter 内）");
    // 精确定位（M543，finding 20261016-worker-scenfix-bug-pass-loader-check-0）：front-matter 里
    // 没有步骤表、而正文里出现了顶层 `steps:` / `teardown:` 行 ⇒ 整表写在了闭合 `---` 之外。直接
    // 点出这个形态，比只说「缺少 steps」好排查。只在步骤表确实为空时报——正文里的 YAML 示例
    //（围栏代码块）不该把一份正常场景判红。
    for (const key of scenario.bodyStepKeys ?? [])
      push(
        `正文里出现了顶层 \`${key}:\` 行——整表写在 front-matter 的闭合 \`---\` 之外了` +
          "（loadScenario 只解析第一段 front-matter，写在外面的整表被丢弃）",
      );
  }
  for (const [i, e] of (scenario.seed?.registry ?? []).entries()) {
    if (!e?.id || !e?.path) push(`seed.registry[${i}] 需要 id 与 path`);
  }
  // front-matter `fixtures:` 的路径闸门（finding-727 P2-3）：与运行期 `copyFixture` 共用
  // `app.mjs::resolveFixtureEntry` / `resolveVaultActionPath`。此前 `..` 条目能把 fixture 拷到
  // vault 外而 `--check` 零问题——静态层必须同口径挡下。
  if (scenario.fixtures !== undefined && !Array.isArray(scenario.fixtures)) {
    push("fixtures 需要数组");
  } else {
    for (const [i, name] of (scenario.fixtures ?? []).entries()) {
      try {
        resolveFixtureEntry(name, { label: `fixtures[${i}]` });
      } catch (e) {
        push(e.message);
      }
    }
  }
  // 旧名注册表（M248）：迁移场景 48 用它构造「升级前现场」，校验口径与现名同一条。
  for (const [i, e] of (scenario.seed?.legacyRegistry ?? []).entries()) {
    if (!e?.id || !e?.path) push(`seed.legacyRegistry[${i}] 需要 id 与 path`);
  }
  // 平铺会话种子（M433）：`seed.harnessFlatSessions` 预置的是**旧布局现场**（`sessions/` 根下的
  // `*.jsonl`），是一次性归位脚本场景的输入。键名写错 = 静默不写 = 归位断言在空输入上假绿，
  // 故在此按形态挡住。
  for (const [i, e] of (scenario.seed?.harnessFlatSessions ?? []).entries()) {
    if (typeof e?.name !== "string" || !e.name.endsWith(".jsonl"))
      push(`seed.harnessFlatSessions[${i}].name 需要 *.jsonl 文件名`);
    if (e?.raw === undefined && typeof e?.vaultRoot !== "string")
      push(`seed.harnessFlatSessions[${i}] 需要 vaultRoot（字符串）或 raw（原样落盘）之一`);
  }
  // 新布局会话种子（change add-session-auto-naming）：`seed.harnessSessions` 写的是
  // `sessions/<vault 稳定 id>/<name>.jsonl`——场景 165 用它构造「本 change 之前的旧文件」。
  // `vaultId` 必须与 `seed.registry` 的某个 id 同名（产品自生成的 id 场景侧预知不到，写错即
  // 文件落在没人会读的目录、回落断言在空目录上假绿），故这里连同注册表一起校验。
  const seededIds = new Set((scenario.seed?.registry ?? []).map((e) => e?.id));
  for (const [i, e] of (scenario.seed?.harnessSessions ?? []).entries()) {
    if (typeof e?.vaultId !== "string" || e.vaultId === "") {
      push(`seed.harnessSessions[${i}].vaultId 需要非空字符串`);
    } else if (!seededIds.has(e.vaultId)) {
      push(`seed.harnessSessions[${i}].vaultId=${e.vaultId} 不在 seed.registry 的 id 里（目录名取注册表 id，写错即文件落进没人会读的目录）`);
    }
    if (typeof e?.name !== "string" || !e.name.endsWith(".jsonl"))
      push(`seed.harnessSessions[${i}].name 需要 *.jsonl 文件名`);
    if (e?.raw !== undefined && typeof e.raw !== "string")
      push(`seed.harnessSessions[${i}].raw 需要字符串（原样落盘）`);
  }
  // 会话种子（M321）：`panes` 是**分栏现场**的形状，写错会静默退化成 v1 空会话——预置的标签
  // 根本没进盘，断言恒红且归因指向别处（写错的键 = 不生效，与其余种子同一条假绿/假红口径）。
  for (const [id, s] of Object.entries(scenario.seed?.sessions ?? {})) {
    if (s?.panes === undefined) continue;
    if (!Array.isArray(s.panes) || s.panes.length === 0) push(`seed.sessions.${id}.panes 需要非空数组`);
    else
      for (const [i, p] of s.panes.entries()) {
        if (!Array.isArray(p?.tabs)) push(`seed.sessions.${id}.panes[${i}].tabs 需要数组`);
        if (p?.active !== null && p?.active !== undefined && typeof p.active !== "string")
          push(`seed.sessions.${id}.panes[${i}].active 需要字符串或 null`);
      }
  }
  // 隔离配置目录的文件预置（M745，`seed.envFiles`）：mock fixture 模板必须在**起 app 之前**就位
  // ——`config.harness.fixture` 在 launchApp 里先被读一遍（时刻记号展开），模板晚到就在启动处
  // ENOENT、整场 INVALID。静态层把两种写错形态都挡住：路径不合纪律（`envRelPath` 同一判定点），
  // 以及 `from` 指向的文件不存在（这正是 M743 里「只有共享 env 有残留时才通过」的根因）。
  for (const [i, e] of (scenario.seed?.envFiles ?? []).entries()) {
    try {
      envRelPath(e?.path, `seed.envFiles[${i}].path`);
    } catch (err) {
      push(err.message);
    }
    if (typeof e?.from !== "string" || e.from === "") {
      push(`seed.envFiles[${i}] 需要 from（仓库 fixture 路径，场景里通常写 $fixtures/...）`);
    } else if (!existsSync(e.from)) {
      push(`seed.envFiles[${i}].from 指向的文件不存在：${e.from}（预置源缺失 = 起 app 前 ENOENT、整场 INVALID）`);
    }
  }
  // 生成式 vault fixture（change fix-block-math-partial-tree-dec05）：`name` / `path` / 选项
  // 写错会在 prepareSeed 前静默不生成（或落错文件），断言对着缺文件的 vault 判红——静态层
  // 把未知生成器、非法路径、未知选项都挡在起跑前。
  const generated = scenario.seed?.generatedFixtures;
  if (generated !== undefined) {
    if (!Array.isArray(generated)) push("seed.generatedFixtures 需要数组");
    else {
      for (const [i, e] of generated.entries()) {
        if (!isPlainTable(e)) {
          push(`seed.generatedFixtures[${i}] 需要对象（{ name, path, options? }）`);
          continue;
        }
        if (!GENERATED_FIXTURE_NAMES.includes(e.name)) {
          push(`seed.generatedFixtures[${i}].name 未知生成器 ${JSON.stringify(e.name)}（可用：${GENERATED_FIXTURE_NAMES.join(" / ")}）`);
        }
        if (typeof e.path !== "string" || e.path === "" || path.isAbsolute(e.path) || e.path.split(/[\\/]/).includes("..")) {
          push(`seed.generatedFixtures[${i}].path 需要相对验收 vault 的路径（拒绝绝对路径与 ..），收到 ${JSON.stringify(e.path)}`);
        }
        if (e.options !== undefined && !isPlainTable(e.options)) push(`seed.generatedFixtures[${i}].options 需要对象`);
        else {
          const options = e.options ?? {};
          for (const key of Object.keys(options)) {
            if (!["fillerLines", "positionPath"].includes(key)) {
              push(`seed.generatedFixtures[${i}].options 未知键 ${key}（允许：fillerLines / positionPath）`);
            }
          }
          if (options.fillerLines !== undefined && (!Number.isInteger(options.fillerLines) || options.fillerLines <= 0)) {
            push(`seed.generatedFixtures[${i}].options.fillerLines 需要正整数，实际 ${JSON.stringify(options.fillerLines)}`);
          }
          if (options.positionPath !== undefined) {
            try {
              envRelPath(options.positionPath, `seed.generatedFixtures[${i}].options.positionPath`);
            } catch (err) {
              push(err.message);
            }
          }
        }
      }
    }
  }
  // 显式探针开关（change fix-block-math-partial-tree-dec05）：probe 写错会让 Vite 不注入 driver、
  // 场景等不到报告而红在「文件不存在」，归因指向别处。
  const probe = scenario.probe;
  if (probe !== undefined && probe !== "partial-tree") {
    push(`probe 只支持 partial-tree（实际 ${JSON.stringify(probe)}）`);
  }
  // 合成 Web 验收 opt-in（change add-acceptance-web-build-dec09）：`web: synthetic` 让 runner 只用
  // `--features acceptance-web` 起该场景、并注入 LUMIR_ACCEPTANCE_WEB_ENDPOINTS。写错值会让 runner
  // 静默忽略声明、场景照普通 dev 起（Web 走 production official 装配）而跑出一串与产品缺陷无法
  // 区分的失败，故静态校验按闭集合挡拼错。
  if (scenario.web !== undefined && scenario.web !== "synthetic") {
    push(`web 只支持 synthetic（实际 ${JSON.stringify(scenario.web)}）`);
  }
  // 本机回环桩 opt-in（change add-cron-script-executor-dec22 §7.1）：`loopback: true` 让 runner 起 127.0.0.1 桩，
  // fixture 用 $loopbackPort 引用。写成别的值会静默不起桩，$loopbackPort 在展开处才炸，故静态挡。
  if (scenario.loopback !== undefined && scenario.loopback !== true) {
    push(`loopback 只支持 true（实际 ${JSON.stringify(scenario.loopback)}）`);
  }
  // mock fixture 的可达性（M745）：`config.harness.fixture` 在 `launchApp()` 之前就被读一遍
  // （`materializeMockFixture` 的时刻记号展开），文件不在场就在启动处 ENOENT、整场 INVALID。
  // 「谁在什么时候把它写进去」从 front-matter 上看不出来——189/190/191/206 就是靠共享 env 里
  // 上一次运行的残留文件「通过」的（M743）。静态层因此要求：此刻在盘上，或由 `seed.envFiles`
  // 预置到同一路径。`$env` 记号在加载期已换成 `<envHome>/lumir`，与预置落点是同一套换算。
  const fixture = scenario.config?.harness?.fixture;
  if (typeof fixture === "string" && fixture !== "") {
    const seeded = new Set(
      (scenario.seed?.envFiles ?? [])
        .filter((e) => typeof e?.path === "string")
        .map((e) => path.join(envHome(), "lumir", e.path)),
    );
    if (!existsSync(fixture) && !seeded.has(fixture)) {
      push(
        `config.harness.fixture 指向的文件不存在、也没有 seed.envFiles 预置它：${fixture}` +
          "（起 app 时会 ENOENT、整场 INVALID——运行期才写的模板必须由 seed.envFiles 在启动前预置）",
      );
    }
  }
  // 批量真实形状 vault（M283）：形状参数写错会静默退化成缺省值（生成出来不是那个规模），
  // 与「断言字段名写错 = 恒真」同类，因此在静态检查里挡住。
  const bulk = scenario.seed?.bulkVault;
  if (bulk !== undefined && bulk !== true) {
    if (typeof bulk !== "object" || bulk === null) push("seed.bulkVault 只能是 true 或形状参数对象");
    else {
      const NUM_KEYS = ["markdown", "files", "dirs", "mdBytes", "maxMdBytes", "ignoredMd"];
      // 两类忽略探针（M296）：`ignoredDirs` 是「名字 → md 条数」、`lazyDirs` 是三份目录名清单。
      // 与其余参数同一条口径校验：键名写错 = 静默不生成 = 场景的负向断言在空输入上假绿。
      const LAZY_KEYS = ["gitignore", "gitignoreNegations", "exclude"];
      for (const [k, v] of Object.entries(bulk)) {
        if (NUM_KEYS.includes(k)) {
          if (!Number.isInteger(v) || v <= 0) push(`seed.bulkVault.${k} 需要正整数，实际 ${JSON.stringify(v)}`);
        } else if (k === "ignoredDirs") {
          if (typeof v !== "object" || v === null || Array.isArray(v)) push("seed.bulkVault.ignoredDirs 需要「目录名 → md 条数」对象");
          else {
            for (const [name, n] of Object.entries(v)) {
              if (!Number.isInteger(n) || n <= 0) push(`seed.bulkVault.ignoredDirs.${name} 需要正整数，实际 ${JSON.stringify(n)}`);
            }
          }
        } else if (k === "lazyDirs") {
          if (typeof v !== "object" || v === null || Array.isArray(v)) push("seed.bulkVault.lazyDirs 需要对象（gitignore / gitignoreNegations / exclude）");
          else {
            for (const lk of Object.keys(v)) {
              if (!LAZY_KEYS.includes(lk)) push(`seed.bulkVault.lazyDirs 未知键 ${lk}（拼错即静默不生成规则文件）`);
              else if (!Array.isArray(v[lk]) || v[lk].some((s) => typeof s !== "string" || !s))
                push(`seed.bulkVault.lazyDirs.${lk} 需要非空字符串数组，实际 ${JSON.stringify(v[lk])}`);
            }
          }
        } else {
          push(`seed.bulkVault 未知参数 ${k}（写错即静默用缺省值）`);
        }
      }
    }
  }
  // **语言面**（M284）：断言里的 chrome 文案是**某一档语言**的取值（`src/copy-data.ts` 的 zh / en
  // 两列各一份）。套件自己钉住默认面（run.mjs 的 `SUITE_LANGUAGE`，见 README「语言面」），场景
  // 只在需要别的面时用 `config.language` 覆盖——因此这里校验的是「声明了就必须是合法档」，而不是
  // 「必须声明」：跟随**套件**默认是设计，跟随**产品**默认才是 M282 那个假红的成因。
  // 沿革：M282 把产品出厂默认从 zh 裁成 en，50 余个断言中文文案的场景随之在默认面下系统性假红
  // （finding `.tower/comms/findings/20260928-worker-impl-vault-perf-bug-m282-en-27-chrome.md`）。
  const lang = scenario.config?.language;
  if (lang !== undefined && lang !== "zh" && lang !== "en") {
    push(`config.language 只能是 zh/en（实际 ${JSON.stringify(lang)}）——写错会静默落回产品出厂口径`);
  }
  // 权限旧键（change replace-permission-modes-with-review-tiers-dec12 起退役）：`config.harness.permission_mode` /
  // `config.harness.permissions` 在应用侧只剩一条「已退役」warning、值被忽略——场景若还写它们，会拿到默认的
  // 「审查代批」而断言对着没有闸的界面判红，归因指向别处。静态层直接点名新位置。
  for (const retired of ["permission_mode", "permissions"]) {
    if (scenario.config?.harness?.[retired] !== undefined) {
      push(`config.harness.${retired} 已随旧三档权限模式退役（值会被应用忽略）——审批档位 / 沙箱级别 / deny / 命令规则写进顶层 policy:（写进 <vault>/.lumir/permissions.json）`);
    }
  }
  // 顶层 `policy:`：整表落 `<vault>/.lumir/permissions.json`。档位 / 沙箱级别写错在应用侧是装载期 fail-closed
  //（策略文件非法 ⇒ 回合被拒）或静默取缺省——静态层按闭集合挡拼错。
  const policy = scenario.policy;
  if (policy !== undefined) {
    if (!isPlainTable(policy)) {
      push(`policy 需要对象（{ tier, sandbox, deny, grants, commands, review_guidance }），实际 ${JSON.stringify(policy)}`);
    } else {
      const allowedKeys = ["tier", "sandbox", "deny", "grants", "commands", "review_guidance"];
      for (const k of Object.keys(policy)) {
        if (!allowedKeys.includes(k)) push(`policy 未知键 ${k}（拼错即静默不生效或整文件被拒，允许：${allowedKeys.join(" / ")}）`);
      }
      if (policy.tier !== undefined && !["review", "ask", "full"].includes(policy.tier)) {
        push(`policy.tier 只能是 review/ask/full（实际 ${JSON.stringify(policy.tier)}）`);
      }
      if (policy.sandbox !== undefined && !["strict", "permissive", "off"].includes(policy.sandbox)) {
        push(`policy.sandbox 只能是 strict/permissive/off（实际 ${JSON.stringify(policy.sandbox)}）`);
      }
      for (const [k, v] of Object.entries({ deny: policy.deny, grants: policy.grants, commands: policy.commands })) {
        if (v !== undefined && !Array.isArray(v)) push(`policy.${k} 需要数组（实际 ${JSON.stringify(v)}）`);
      }
      if (Array.isArray(policy.commands)) {
        for (const [i, c] of policy.commands.entries()) {
          if (!isPlainTable(c) || typeof c.pattern !== "string" || c.pattern === "" || !["forbid", "review", "allow"].includes(c.decision)) {
            push(`policy.commands[${i}] 需要 { pattern: 非空字符串, decision: forbid/review/allow }（实际 ${JSON.stringify(c)}）`);
          }
        }
      }
    }
  }
  // 子代理运行（change add-harness-subagents §14 / M590 验收批）：`config.harness.subagents`
  // 整表直落 `[harness].subagents`——键名 / 类型写错在 Rust 侧是「整节回落 + warning」的
  // 静默形态（场景会跑在出厂值上，8.12 的闸场景对着没有闸的界面判红）。静态层逐键挡。
  const subagents = scenario.config?.harness?.subagents;
  if (subagents !== undefined) {
    if (!isPlainTable(subagents)) {
      push(`config.harness.subagents 需要对象（{ enabled, max_turns, max_tokens, timeout_secs, max_subruns_per_turn, max_concurrent }），实际 ${JSON.stringify(subagents)}——类型不符会整节回落出厂值`);
    } else {
      const allowed = ["enabled", "max_turns", "max_tokens", "timeout_secs", "max_subruns_per_turn", "max_concurrent"];
      for (const k of Object.keys(subagents)) {
        if (!allowed.includes(k)) push(`config.harness.subagents 未知键 ${k}（拼错即静默不生效，允许：${allowed.join(" / ")}）`);
      }
      if (subagents.enabled !== undefined && typeof subagents.enabled !== "boolean") {
        push(`config.harness.subagents.enabled 需要布尔值（实际 ${JSON.stringify(subagents.enabled)}）`);
      }
      for (const k of allowed.slice(1)) {
        if (subagents[k] !== undefined && !(Number.isInteger(subagents[k]) && subagents[k] > 0)) {
          push(`config.harness.subagents.${k} 需要正整数（实际 ${JSON.stringify(subagents[k])}）`);
        }
      }
    }
  }
  // 会话自动命名（change add-session-auto-naming，task 5.2b）：`config.sessionNaming` 是
  // `{ enabled, provider, model }` 整表直落 `[harness].session_naming`——对象形状、子键名与
  // 子键类型在静态层挡住。Rust 侧的回落全是静默的（整表类型不符 ⇒ 整文件回落；非法 provider
  // 只产生一条 warning），场景写错会拿到默认口径、断言对着没起作用的开关判红，归因指向别处
  //（与 permission_mode 同一条口径）。
  //
  // **`provider` 只挡类型、不挡取值**：闭集合外的值正是场景 167 要验的现场（Rust 侧回落
  // 会话 provider + 一条人话 warning），静态层若按闭集合挡掉，那条场景就写不出来。类型写错
  //（数字 / 对象）会在 Rust 侧整文件回落，同样必须挡住。
  const sessionNaming = scenario.config?.sessionNaming;
  if (sessionNaming !== undefined) {
    if (!isPlainTable(sessionNaming)) {
      push(
        `config.sessionNaming 需要对象（{ enabled, provider, model }），实际 ${JSON.stringify(sessionNaming)}` +
          "——类型不符会整文件回落默认配置",
      );
    } else {
      // 子键名写错 = 被 Rust 侧按未知键静默忽略（会话命名整表同 key 解析），断言因此对着
      // 默认口径判——与其余「拼错即静默」同一口径，在这里逐键挡掉。
      for (const k of Object.keys(sessionNaming)) {
        if (!["enabled", "provider", "model"].includes(k))
          push(`config.sessionNaming 未知键 ${k}（拼错即静默不生效，允许：enabled / provider / model）`);
      }
      if (sessionNaming.enabled !== undefined && typeof sessionNaming.enabled !== "boolean") {
        push(`config.sessionNaming.enabled 需要布尔值（实际 ${JSON.stringify(sessionNaming.enabled)}）——写错会整文件回落默认（自动命名仍为开）`);
      }
      if (sessionNaming.provider !== undefined && typeof sessionNaming.provider !== "string") {
        push(`config.sessionNaming.provider 需要字符串（实际 ${JSON.stringify(sessionNaming.provider)}）——类型不符会整文件回落默认配置`);
      }
      if (sessionNaming.model !== undefined && (typeof sessionNaming.model !== "string" || sessionNaming.model === "")) {
        push(`config.sessionNaming.model 需要非空字符串（实际 ${JSON.stringify(sessionNaming.model)}）`);
      }
    }
  }
  // 配置文件原生键位 `config.harness.session_naming` **不接受**：套件口径是顶层
  // `config.sessionNaming`，而 `writeConfig` 的 `harness` 表只认白名单子键——写在 harness 表
  // 里会被静默丢弃（与旧键同一形态），故点名替代写法。
  if (scenario.config?.harness?.session_naming !== undefined) {
    push(
      "config.harness.session_naming 不是套件键位：请写顶层 config.sessionNaming（{ enabled, provider, model }）" +
        "——写在 harness 表里会被静默丢弃、场景会跑在默认配置上",
    );
  }
  // 已废除但仍可能被旧场景 / 旧注释抄回来的键：**出现即报错**并点名替代键位（2026-10-18 配置面
  // 重塑把附件命名从顶层 `attachments` 表搬进 `harness.attachment_naming`，把会话自动命名的
  // 三个顶层键收成 `sessionNaming` 表）。不拦的话 writeConfig 会静默丢弃它、场景跑在默认配置上
  // ——正是最该挡的「拼错即静默」形态（finding 20261018-worker-m579 报告的现场即此）。专属
  // 检查在前、通用未知键检查里排除这些键，避免同一条配置报两次。
  const REMOVED_CONFIG_KEYS = new Map([
    [
      "attachments",
      "config.attachments 已废除：附件命名配置改到 config.harness.attachment_naming（{ enabled, provider, model }）——写旧键会被静默丢弃、场景会跑在默认配置上",
    ],
    [
      "autoTitle",
      "config.autoTitle 已废除（2026-10-18 配置面重塑）：会话自动命名改到 config.sessionNaming.enabled（整表直落 [harness].session_naming）——写旧键会被静默丢弃、场景会跑在默认配置上（自动命名仍为开）",
    ],
    [
      "titleProvider",
      "config.titleProvider 已废除（2026-10-18 配置面重塑）：命名 provider 改到 config.sessionNaming.provider（整表直落 [harness].session_naming）——写旧键会被静默丢弃、命名调用会跑在会话当前 provider 上",
    ],
    [
      "titleModel",
      "config.titleModel 已废除（2026-10-18 配置面重塑）：命名模型改到 config.sessionNaming.model（整表直落 [harness].session_naming，不再挂在 provider 条目上）——写旧键会被静默丢弃、命名调用会跑在该 provider 的生效模型上",
    ],
  ]);
  for (const [key, message] of REMOVED_CONFIG_KEYS) {
    if (scenario.config?.[key] !== undefined) push(message);
  }
  for (const k of Object.keys(scenario.config ?? {})) {
    if (REMOVED_CONFIG_KEYS.has(k)) continue;
    if (!SCENARIO_CONFIG_KEYS.includes(k)) push(`config 未知键 ${k}（拼错即静默不生效，允许：${SCENARIO_CONFIG_KEYS.join(" / ")}）`);
  }
  // `config.editor`（M379；早期 backlog「验收套件表达力缺口」条，原文见 git 历史，现行口径见 README 的 `configWrite` 条）：**整表透传**的 `[editor]` 表（snake_case 键），给
  // 「M180 之后新增的 editor 配置项」构造启动口径用——不写这条，每个新键都要回来改一次套件。
  // 写成非表（如列表 / 字符串）时 writeConfig 会把它当普通值铺开，静默丢掉半张表，故在此挡住。
  if (scenario.config?.editor !== undefined && !isPlainTable(scenario.config.editor))
    push(`config.editor 需要对象（[editor] 表，snake_case 键），实际 ${JSON.stringify(scenario.config.editor)}`);
  // 行号 gutter 的全局开关（change global-line-numbers-toggle-nov23）：闭集合与 Rust 侧
  // `LineNumbers` 同值域；写错会被应用静默回落成 `off`，场景跑在默认档上。
  if (
    scenario.config?.lineNumbers !== undefined &&
    !["on", "off"].includes(scenario.config.lineNumbers)
  )
    push(
      `config.lineNumbers 只能是 on / off，实际 ${JSON.stringify(scenario.config.lineNumbers)}`,
    );
  // `config.cron`（change add-cron-runtime-daemon §7）：`{ tasks: [...] }`，逐项至少带
  // id / vault / at / prompt 四个字段——写错形状会被后端整节回落，场景静默跑在无任务配置上。
  if (scenario.config?.cron !== undefined) {
    const cron = scenario.config.cron;
    if (!isPlainTable(cron) || !Array.isArray(cron.tasks)) {
      push(`config.cron 需要 { tasks: [...] }，实际 ${JSON.stringify(cron)}`);
    } else {
      cron.tasks.forEach((task, index) => {
        if (
          !isPlainTable(task) ||
          typeof task.id !== "string" ||
          typeof task.vault !== "string" ||
          typeof task.at !== "string" ||
          typeof task.prompt !== "string"
        ) {
          push(`config.cron.tasks[${index}] 需要 id / vault / at / prompt 四个字符串字段`);
        }
      });
    }
  }
  // `config.harness.attachment_naming`（change add-semantic-image-naming，2026-10-18 配置面重塑）：
  // 三键 `{ enabled, provider, model }` 写进 `harness` 表。写成非表时后端按类型不符整文件回落，
  // 场景会静默跑到默认配置上，故在此挡住。
  if (
    scenario.config?.harness?.attachment_naming !== undefined &&
    !isPlainTable(scenario.config.harness.attachment_naming)
  )
    push(
      `config.harness.attachment_naming 需要对象（{ enabled, provider, model }），实际 ${JSON.stringify(scenario.config.harness.attachment_naming)}`,
    );
  let heldModifier = null;
  // editorWitness 的 tag 直接拼进报告文件名（<env>/lumir/acceptance/editor-witness/<tag>.jsonl），
  // 同一 tag 复用会在运行期静默拿到陈旧报告（driver 按 lastId 跳过重读），故场景内 tag 必须唯一。
  const witnessTags = new Set();
  for (const [i, step] of (scenario.steps ?? []).entries()) {
    const at = `steps[${i}]${step.name ? `(${step.name})` : ""}`;
    if (!step.name) push(`${at} 缺少 name`);
    if (step.do !== undefined && !ACTIONS.has(step.do)) push(`${at} 未知动作 do=${step.do}`);
    if (step.do === "modifier") {
      const problem = modifierSpecProblem(step) ?? modifierTransitionProblem(step, heldModifier);
      if (problem) push(`${at} ${problem}`);
      else heldModifier = step.phase === "down" ? step.side : null;
    }
    if (step.do === "envChmod") {
      try {
        validateEnvChmod(step);
      } catch (error) {
        push(`${at} ${error.message}`);
      }
    }
    if (step.do === "imeDrive") {
      const spec = step.ime;
      if (!isPlainTable(spec)) {
        push(`${at} do=imeDrive 需要 ime 对象 { case, line?, selector?, sequence?, timeoutMs? }`);
      } else {
        for (const key of Object.keys(spec)) {
          if (!["case", "line", "timeoutMs", "selector", "sequence"].includes(key)) {
            push(`${at} do=imeDrive 的 ime.${key} 未知键（拼错即静默不生效，允许：case / line / selector / sequence / timeoutMs）`);
          }
        }
        const native = spec.case === "native-input";
        if (!IME_CASE_NAMES.includes(spec.case)) {
          push(`${at} do=imeDrive 的 ime.case 必须是 ${IME_CASE_NAMES.join(" / ")}，实际 ${JSON.stringify(spec.case)}`);
        } else if (native) {
          if (typeof spec.selector !== "string" || spec.selector === "") {
            push(`${at} ime case native-input 需要非空 selector`);
          }
          if (!IME_NATIVE_SEQUENCES.includes(spec.sequence)) {
            push(`${at} ime case native-input 的 sequence 必须是 ${IME_NATIVE_SEQUENCES.join(" / ")}`);
          }
        } else {
          const data = IME_CASES[spec.case];
          if (typeof data.text !== "string" || data.text === "") push(`${at} ime case ${spec.case} 缺非空 text`);
          if (spec.case === "commit" && (typeof data.commit !== "string" || data.commit === "")) {
            push(`${at} ime case commit 缺非空 commit`);
          }
        }
        if (!native && (!Number.isInteger(spec.line) || spec.line < 1)) {
          push(`${at} do=imeDrive 的 ime.line 需要正整数`);
        }
        if (spec.timeoutMs !== undefined && (!Number.isFinite(spec.timeoutMs) || spec.timeoutMs <= 0)) {
          push(`${at} do=imeDrive 的 ime.timeoutMs 需要正数`);
        }
      }
    }
    if (step.do === "layoutProbe") {
      const spec = step.layout;
      if (!isPlainTable(spec)) {
        push(`${at} do=layoutProbe 需要 layout 对象 { line, minRows?, indent?, container?, reveal?, wsMarks? }`);
      } else {
        for (const key of Object.keys(spec)) {
          if (!["line", "minRows", "indent", "container", "reveal", "wsMarks"].includes(key)) {
            push(`${at} do=layoutProbe 的 layout.${key} 未知键（拼错即静默不生效，允许：line / minRows / indent / container / reveal / wsMarks）`);
          }
        }
        // indent 与 runner / driver 同一份校验（validateLayoutCommand），这里静态先挡一次。
        if (spec.indent !== undefined || spec.container !== undefined || spec.reveal !== undefined || spec.wsMarks !== undefined) {
          const problem = validateLayoutCommand({ id: "check", line: 1, ...(spec.indent !== undefined ? { indent: spec.indent } : {}), ...(spec.container !== undefined ? { container: spec.container } : {}), ...(spec.reveal !== undefined ? { reveal: spec.reveal } : {}), ...(spec.wsMarks !== undefined ? { wsMarks: spec.wsMarks } : {}) });
          if (problem) push(`${at} do=layoutProbe 的 layout.${problem}`);
        }
        if (!Number.isInteger(spec.line) || spec.line < 1) push(`${at} do=layoutProbe 的 layout.line 需要正整数`);
        if (spec.minRows !== undefined && (!Number.isInteger(spec.minRows) || spec.minRows < 1)) {
          push(`${at} do=layoutProbe 的 layout.minRows 需要正整数`);
        }
      }
    }
    if (step.do === "styleProbe") {
      const spec = step.style;
      if (!spec || typeof spec !== "object") push(`${at} do=styleProbe 需要 style 对象 { inputSource?, focusedClass?, outline?, cursorRow? }`);
      else {
        for (const key of Object.keys(spec)) {
          if (!["inputSource", "focusedClass", "outline", "cursorRow"].includes(key)) {
            push(`${at} do=styleProbe 的 style.${key} 未知键（拼错即静默不生效，允许：inputSource / focusedClass / outline / cursorRow）`);
          }
        }
        if (spec.inputSource !== undefined && !["keyboard", "pointer"].includes(spec.inputSource)) push(`${at} do=styleProbe 的 style.inputSource 只能是 keyboard / pointer`);
        if (spec.outline !== undefined && !["none", "thin-currentColor"].includes(spec.outline)) push(`${at} do=styleProbe 的 style.outline 只能是 none / thin-currentColor`);
        if (spec.cursorRow !== undefined && spec.cursorRow !== true) push(`${at} do=styleProbe 的 style.cursorRow 只能是 true`);
      }
    }
    if (step.do === "quoteProbe") {
      const spec = step.quote;
      if (spec !== undefined) {
        if (!isPlainTable(spec)) {
          push(`${at} do=quoteProbe 的 quote 需要对象 { cardIndex?, kind?, fullyVisible? }`);
        } else {
          for (const key of Object.keys(spec)) {
            if (!["cardIndex", "kind", "fullyVisible"].includes(key)) {
              push(`${at} do=quoteProbe 的 quote.${key} 未知键（拼错即静默不生效，允许：cardIndex / kind / fullyVisible）`);
            }
          }
          if (spec.cardIndex !== undefined && (!Number.isInteger(spec.cardIndex) || spec.cardIndex < 0)) {
            push(`${at} do=quoteProbe 的 quote.cardIndex 需要非负整数`);
          }
          if (spec.kind !== undefined && !["unique", "ambiguous", "missing"].includes(spec.kind)) {
            push(`${at} do=quoteProbe 的 quote.kind 只能是 unique / ambiguous / missing`);
          }
          if (spec.fullyVisible !== undefined && typeof spec.fullyVisible !== "boolean") {
            push(`${at} do=quoteProbe 的 quote.fullyVisible 需要布尔`);
          }
        }
      }
    }
    if (step.do === "scrollProbe") {
      if (step.as !== undefined && (typeof step.as !== "string" || step.as === "")) {
        push(`${at} do=scrollProbe 的 as 需要非空字符串`);
      }
      if (step.driftFrom !== undefined && (typeof step.driftFrom !== "string" || step.driftFrom === "")) {
        push(`${at} do=scrollProbe 的 driftFrom 需要非空字符串`);
      }
      if (step.maxDrift !== undefined && (!Number.isFinite(step.maxDrift) || step.maxDrift < 0)) {
        push(`${at} do=scrollProbe 的 maxDrift 需要非负数`);
      }
      if (step.as !== undefined && step.driftFrom !== undefined) {
        push(`${at} do=scrollProbe 的 as 与 driftFrom 不能同时给（记录与断言是两种模式）`);
      }
      if (step.link !== undefined && (typeof step.link !== "string" || step.link === "")) {
        push(`${at} do=scrollProbe 的 link 需要非空字符串（.cm-lp-link 的 title=目标 URL）`);
      }
      if (step.link !== undefined && (step.as !== undefined || step.driftFrom !== undefined)) {
        push(`${at} do=scrollProbe 的 link（点击模式）不能与 as / driftFrom 同给`);
      }
      if (step.point !== undefined) {
        const okPoint = Array.isArray(step.point) && step.point.length === 2 &&
          step.point.every((n) => Number.isFinite(n));
        if (!okPoint) push(`${at} do=scrollProbe 的 point 需要 [x, y]（窗口局部点）`);
        if (step.point !== undefined && (step.as !== undefined || step.driftFrom !== undefined || step.link !== undefined)) {
          push(`${at} do=scrollProbe 的 point（点击模式）不能与 as / driftFrom / link 同给`);
        }
      }
    }
    if (step.do === "fsScrollOrigin") {
      if (step.surface !== "table" && step.surface !== "codeblock") {
        push(`${at} do=fsScrollOrigin 的 surface 只能是 table / codeblock`);
      }
      if (step.moved !== undefined && !["x", "y"].includes(step.moved)) {
        push(`${at} do=fsScrollOrigin 的 moved 只能是 "x" / "y"`);
      }
    }
    if (step.do === "editorWitness") {
      const spec = step.witness;
      const validShape = isPlainTable(spec) && typeof spec.tag === "string" && spec.tag !== "";
      if (!validShape) {
        push(`${at} do=editorWitness 需要 witness 对象 { tag, declaredRoute }（tag 非空字符串，报告文件名 = <tag>.jsonl）`);
      } else {
        for (const key of Object.keys(spec)) {
          if (!["tag", "declaredRoute"].includes(key)) {
            push(`${at} do=editorWitness 的 witness.${key} 未知键（拼错即静默不生效，允许：tag / declaredRoute）`);
          }
        }
        if (!EDITOR_WITNESS_TAG_RE.test(spec.tag)) {
          push(
            `${at} do=editorWitness 的 witness.tag 需要匹配安全字符集` +
              "（字母数字开头，仅字母数字 / 下划线 / 连字符，禁止 / \\ . ..）——tag 直接拼进报告文件名",
          );
        }
        if (witnessTags.has(spec.tag)) {
          push(`${at} do=editorWitness 的 witness.tag 与场景内另一处重复：同 tag 复用会静默拿到陈旧报告（driver 按 lastId 跳过重读）`);
        } else {
          witnessTags.add(spec.tag);
        }
        if (!EDITOR_WITNESS_ROUTES.has(spec.declaredRoute)) {
          push(
            `${at} do=editorWitness 的 witness.declaredRoute 需要 ${[...EDITOR_WITNESS_ROUTES].map((r) => JSON.stringify(r)).join(" / ")}` +
              "（declaredRoute 是场景作者声明的输入通道标签，未经运行期与上一步 channel 对账）",
          );
        }
      }
    }
    if (step.do === "vaultOpenPath") {
      for (const key of Object.keys(step)) {
        if (!["do", "name", "expect", "channel", "vault", "timeoutMs"].includes(key)) {
          push(`${at} do=vaultOpenPath 的 ${key} 未知键（允许：vault / timeoutMs）`);
        }
      }
      if (step.vault !== undefined && !["main", "second"].includes(step.vault)) {
        push(`${at} do=vaultOpenPath 的 vault 只能是 main / second，实际 ${JSON.stringify(step.vault)}`);
      }
      if (step.timeoutMs !== undefined && (!Number.isFinite(step.timeoutMs) || step.timeoutMs <= 0)) {
        push(`${at} do=vaultOpenPath 的 timeoutMs 需要正数`);
      }
    }
    if (step.do === "clickMenuItem") {
      if (typeof step.menu !== "string" || step.menu.trim() === "") {
        push(`${at} do=clickMenuItem 需要非空 menu（原生菜单标题，如 File）`);
      }
      if (typeof step.item !== "string" || step.item.trim() === "") {
        push(`${at} do=clickMenuItem 需要非空 item（菜单项标题，如 Save All）`);
      }
      if (step.settleMs !== undefined && (!Number.isFinite(step.settleMs) || step.settleMs < 0)) {
        push(`${at} do=clickMenuItem 的 settleMs 需要非负数`);
      }
    }
    if (step.do === "keys" && !Array.isArray(step.keys)) push(`${at} do=keys 需要 keys 数组`);
    if (step.do === "key" && !step.key) push(`${at} do=key 需要 key`);
    // `channel`（M767；M768 起 `do: key` 单数同样可写）：真键盘事件通道。这些形态都会**静默失效**，
    // 因此在静态期挡：① 挂在别的动作上（没人读它）；② 值拼错（运行期外的拼法会让通道不生效）；
    // ③ 写了 channel 但这一步没有 chord（通道无事可做，场景以为在验真键盘事件）。
    // 判定与运行期共用 `channelSpecProblem` 一份（REVIEW.md「同一语义两处真源」条）。
    const channelProblem = channelSpecProblem(step);
    if (channelProblem !== null) push(`${at} ${channelProblem}`);
    // verify（M507）：chord 步的「副作用回读」重试（`do: key` / `do: keys` 可选）。写错键名 /
    // 类型会**静默不生效**（与不挂 verify 同形，真机跑一整轮才发现），按「拼错即静默」的同一
    // 口径在这里挡。**换行写法提醒**：YAML 双引号 `"\n"` = 换行字符，单引号 `'\n'` = 反斜杠+n
    // 两个字符（不匹配换行）——写成后者会永远判「未落地」。
    if ((step.do === "key" || step.do === "keys") && step.verify !== undefined) {
      const v = step.verify;
      if (!isPlainTable(v)) {
        push(`${at} 的 verify 需要对象 {pattern, delta?, target?}`);
      } else {
        if (typeof v.pattern !== "string" || v.pattern.length === 0)
          push(`${at} 的 verify 需要非空字符串 pattern（读目标值里该 pattern 的出现次数）`);
        if (v.delta !== undefined && (!Number.isInteger(v.delta) || v.delta <= 0))
          push(`${at} 的 verify.delta 需要正整数，实际 ${JSON.stringify(v.delta)}`);
        if (v.target !== undefined) {
          if (!isPlainTable(v.target)) push(`${at} 的 verify.target 需要对象（{role,name|any,nth}，与 clickInNode 同一解析）`);
          else if (v.target.name === undefined && v.target.any === undefined)
            push(`${at} 的 verify.target 需要 name 或 any 至少一项`);
        }
        for (const k of Object.keys(v))
          if (!["pattern", "delta", "target"].includes(k)) push(`${at} 的 verify 未知键 verify.${k}（拼错即静默不生效）`);
      }
    }
    // `do: type` 的 text 漏写会在真机注入 `undefined`（`String(undefined)`），连报 3 次「未落地」
    // 才暴露成因——静态校验期就该挡住（M379；早期 backlog「`do: type` 的 text 非空校验」条，
    // 原文见 git 历史，现行校验在 `checkScenario`；finding `20260916-worker-typefix-improve-checkscenario-do-type-text-undefined`）。
    if (step.do === "type" && (typeof step.text !== "string" || step.text.length === 0))
      push(`${at} do=type 需要非空 text（漏写会注入 undefined，真机上表现为连报 3 次未落地）`);
    // typeInNode（M498，composer 素材注入从 do:keys 迁移的新原语）：target 解析口径与
    // clickInNode 同一套，漏写/写错会在真机等一整轮才发现；gapMs / keys 是迁移残留，
    // 整串一次粘贴没有逐键间隔，留着是静默无效键——按「拼错即静默不生效」的同一口径挡掉。
    if (step.do === "typeInNode") {
      if (!step.target) {
        push(`${at} do=typeInNode 需要 target（{role,name|any,nth}，与 clickInNode 同一解析）`);
      } else {
        if (step.target.role === undefined || typeof step.target.role !== "string")
          push(`${at} do=typeInNode 的 target.role 需要字符串（AX 角色，如 AXTextArea）`);
        if (step.target.name === undefined && step.target.any === undefined)
          push(`${at} do=typeInNode 的 target 需要 name 或 any 至少一项（读读两个状态都要能命中：注入前与注入后）`);
      }
      if (typeof step.text !== "string" || step.text.length === 0)
        push(`${at} do=typeInNode 需要非空 text`);
      if (step.gapMs !== undefined)
        push(`${at} do=typeInNode 不接受 gapMs（整串一次粘贴，无逐键间隔——迁移自 do:keys 时请删掉）`);
      if (step.keys !== undefined)
        push(`${at} do=typeInNode 与 keys 互斥（迁移自 do:keys 时把 keys 数组合成 text 字符串后删掉 keys）`);
      if (step.replace !== undefined && typeof step.replace !== "boolean")
        push(`${at} do=typeInNode 的 replace 需要布尔值（缺省 false=追加；true=全选后替换）`);
      if (step.allowNoLanding !== undefined && typeof step.allowNoLanding !== "boolean")
        push(`${at} do=typeInNode 的 allowNoLanding 需要布尔值（缺省 false=必须落地）`);
    }
    if (step.do === "waitFor") {
      // 轮询判据（M296）：`has` / `not` 两份字符串清单，至少一项非空；写错键名会静默变成
      // 「立刻成立」的空条件（本套件最该挡的假绿形态），因此在这里死板校验。
      const wf = step.waitFor ?? {};
      const lists = [wf.has, wf.not].filter((v) => v !== undefined);
      if (!lists.length) push(`${at} do=waitFor 需要 waitFor.has / waitFor.not 至少一项`);
      for (const [k, v] of [["has", wf.has], ["not", wf.not]]) {
        if (v === undefined) continue;
        if (!Array.isArray(v) || v.length === 0 || v.some((s) => typeof s !== "string" || !s))
          push(`${at} do=waitFor 的 waitFor.${k} 需要非空字符串数组，实际 ${JSON.stringify(v)}`);
      }
      for (const k of Object.keys(wf)) {
        if (!["has", "not"].includes(k)) push(`${at} do=waitFor 未知键 waitFor.${k}（拼错即静默不判）`);
      }
      if (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs <= 0))
        push(`${at} do=waitFor 的 timeoutMs 需要正整数，实际 ${JSON.stringify(step.timeoutMs)}`);
    }
    // 通知横幅的等待 / 点击（change add-cron-runtime-daemon §7.7 的可点击化）：title 是唯一
    // 必填项（= cron 任务 id，通知标题）。漏写或写错会在真机等满 timeout 才暴露，且报错形态
    // 与「通知没投递」混在一起——静态这里先挡。body 可选，用来区分同一任务的 trigger / result
    // 通知（两档的标题相同、正文不同）。
    if (step.do === "waitForNotification" || step.do === "clickNotification") {
      if (typeof step.title !== "string" || step.title.trim() === "")
        push(`${at} do=${step.do} 需要非空字符串 title（通知标题 = cron 任务 id）`);
      if (step.body !== undefined && typeof step.body !== "string")
        push(`${at} do=${step.do} 的 body 需要字符串（通知正文），实际 ${JSON.stringify(step.body)}`);
      if (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs <= 0))
        push(`${at} do=${step.do} 的 timeoutMs 需要正整数，实际 ${JSON.stringify(step.timeoutMs)}`);
      if (step.do === "waitForNotification" && step.fresh !== undefined && typeof step.fresh !== "boolean")
        push(`${at} do=waitForNotification 的 fresh 需要布尔值，实际 ${JSON.stringify(step.fresh)}`);
      if (step.do === "clickNotification" && step.fresh !== undefined)
        push(`${at} do=clickNotification 不接受 fresh（新鲜度判据只属于 waitForNotification）`);
      const allowed = ["do", "name", "title", "body", "timeoutMs", "expect"];
      if (step.do === "waitForNotification") allowed.push("fresh", "baseline");
      for (const k of Object.keys(step)) {
        if (!allowed.includes(k))
          push(`${at} do=${step.do} 未知键 ${k}（拼错即静默不生效，允许：${allowed.join(" / ")}）`);
      }
      if (step.do === "waitForNotification" && step.baseline !== undefined) {
        const ref = notificationSnapshots.get(step.baseline);
        if (typeof step.baseline !== "string" || !ref)
          push(`${at} do=waitForNotification 的 baseline 必须引用此前某个 snapshotNotification 步骤的 as，实际 ${JSON.stringify(step.baseline)}`);
        else if (ref.title !== step.title || ref.body !== step.body)
          push(`${at} do=waitForNotification 的 baseline ${JSON.stringify(step.baseline)} 记的是 title/body ${JSON.stringify([ref.title, ref.body])}，与本步 ${JSON.stringify([step.title, step.body])} 不一致`);
        if (step.fresh === false) push(`${at} do=waitForNotification 的 baseline 与 fresh: false 互斥（后者不判新鲜度）`);
      }
    }
    if (step.do === "snapshotNotification") {
      if (typeof step.title !== "string" || step.title.trim() === "")
        push(`${at} do=snapshotNotification 需要非空字符串 title`);
      if (step.body !== undefined && typeof step.body !== "string")
        push(`${at} do=snapshotNotification 的 body 需要字符串`);
      if (typeof step.as !== "string" || step.as.trim() === "")
        push(`${at} do=snapshotNotification 需要非空字符串 as（供 waitForNotification 的 baseline 引用）`);
      else if (notificationSnapshots.has(step.as)) push(`${at} do=snapshotNotification 的 as ${JSON.stringify(step.as)} 重复`);
      else notificationSnapshots.set(step.as, { title: step.title, body: step.body });
      for (const k of Object.keys(step)) {
        if (!["do", "name", "title", "body", "as", "expect"].includes(k))
          push(`${at} do=snapshotNotification 未知键 ${k}（允许：do / name / title / body / as / expect）`);
      }
    }
    // `do: simulateNotificationTap`（change add-acceptance-tap-probe-dec23）：模拟 tap 的形状判据与
    // 运行期共用 `simulateTapProblem` 一份——两处各判一遍必然漂移（REVIEW.md「同一语义两处真源」条）。
    if (step.do === "simulateNotificationTap") {
      const problem = simulateTapProblem(step);
      if (problem) push(`${at} do=simulateNotificationTap ${problem}`);
    }
    // `do: waitForFile`（M616）：轮询磁盘事实。形状写错会静默等到超时（或恒真）——按本套件
    // 「拼错即静默」的同一口径在这里挡：path 必填、至少一个判据、jsonl 值为标量、count 形状。
    // 2026-12-09 补 `exact` / `changedSince`：保存后的正向磁盘断言必须先等同一个事实成立
    // （`⌘S` 后立刻读盘会读到旧字节；同一条纪律的静态检查见 `checkSaveResultWaits`）。
    if (step.do === "waitForFile") {
      const spec = step.waitForFile;
      if (!isPlainTable(spec))
        push(`${at} do=waitForFile 需要对象 { path, has|jsonl|count|exact|changedSince, timeoutMs? }`);
      else {
        if (typeof spec.path !== "string" || spec.path === "")
          push(`${at} do=waitForFile 需要非空 path（与 file 断言同一路径口径）`);
        if (
          spec.has === undefined &&
          spec.jsonl === undefined &&
          spec.count === undefined &&
          spec.exact === undefined &&
          spec.changedSince === undefined
        )
          push(`${at} do=waitForFile 需要 has / jsonl / count / exact / changedSince 至少一项（判据不明确即无法判成立）`);
        if (spec.has !== undefined && typeof spec.has !== "string")
          push(`${at} do=waitForFile 的 has 需要字符串（子串或 /…/ 正则，与 ax.has 同口径）`);
        if (spec.exact !== undefined && typeof spec.exact !== "string")
          push(`${at} do=waitForFile 的 exact 需要字符串（整篇逐字内容，允许空串），实际 ${JSON.stringify(spec.exact)}`);
        if (spec.changedSince !== undefined && (typeof spec.changedSince !== "string" || spec.changedSince === ""))
          push(`${at} do=waitForFile 的 changedSince 需要非空基线名（record 的 as），实际 ${JSON.stringify(spec.changedSince)}`);
        if (spec.count !== undefined) {
          const c = spec.count;
          if (!isPlainTable(c) || typeof c.pattern !== "string" || !Number.isInteger(c.exact) || c.exact < 0)
            push(`${at} do=waitForFile 的 count 需要 { pattern: 字符串, exact: 非负整数 }，实际 ${JSON.stringify(c)}`);
        }
        if (spec.jsonl !== undefined) {
          if (!isPlainTable(spec.jsonl) || Object.keys(spec.jsonl).length === 0)
            push(`${at} do=waitForFile 的 jsonl 需要至少一个字段（如 { event: cron_notified }）`);
          else
            for (const [k, v] of Object.entries(spec.jsonl))
              if (!["string", "number", "boolean"].includes(typeof v))
                push(`${at} do=waitForFile 的 jsonl.${k} 需要标量，实际 ${JSON.stringify(v)}`);
        }
        for (const k of Object.keys(spec)) {
          if (!["path", "has", "jsonl", "count", "exact", "changedSince"].includes(k))
            push(`${at} do=waitForFile 的 waitForFile.${k} 未知键（拼错即静默不判，允许：path / has / jsonl / count / exact / changedSince）`);
        }
      }
      pushBare(`${at} 的 waitForFile.has`, spec?.has);
      pushBare(`${at} 的 waitForFile.count.pattern`, spec?.count?.pattern);
    }
    // `do: expectAppGone`（change quit-discard-all-dec06）：只判 **runner 当前实例**的 pid。
    // 场景不能传 pid / shell / command（也不接受拼错的 timeout），否则会静默变成「什么都不判」。
    if (step.do === "expectAppGone") {
      if (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs <= 0))
        push(`${at} do=expectAppGone 的 timeoutMs 需要正整数，实际 ${JSON.stringify(step.timeoutMs)}`);
      const allowed = ["do", "name", "timeoutMs", "expect"];
      for (const k of Object.keys(step)) {
        if (!allowed.includes(k))
          push(
            `${at} do=expectAppGone 不接受键 ${k}（只判 runner 当前实例 pid；允许：${allowed.join(" / ")}）`,
          );
      }
    }
    if (step.do === "doubleClick" && !step.target) push(`${at} do=doubleClick 需要 target（节点或 {x,y} 窗口局部坐标）`);
    // `clickEditor.real`（M669）：只在 clickEditor 上有意义；非布尔会在 `=== true` 上静默不生效。
    if (step.real !== undefined && step.do !== "clickEditor")
      push(`${at} real 参数只属于 do=clickEditor（真实鼠标通道），当前 do=${step.do}`);
    if (step.do === "clickEditor" && step.real !== undefined && typeof step.real !== "boolean")
      push(`${at} do=clickEditor 的 real 需要布尔值，实际 ${JSON.stringify(step.real)}`);
    // focusWindow 的 `click`（M669，key window 前置）：它只在这一条动作上有意义；写成别的动作
    // 会静默无效（场景以为做了前置、实际没做），写成非布尔会在 `=== true` 上静默不执行——都挡掉。
    if (step.click !== undefined && step.do !== "focusWindow")
      push(`${at} click 参数只属于 do=focusWindow（key window 前置），当前 do=${step.do}`);
    if (step.do === "focusWindow" && step.click !== undefined && typeof step.click !== "boolean")
      push(`${at} do=focusWindow 的 click 需要布尔值，实际 ${JSON.stringify(step.click)}`);
    if (step.do === "focusWindow" && step.settleMs !== undefined && (!Number.isInteger(step.settleMs) || step.settleMs < 0))
      push(`${at} do=focusWindow 的 settleMs 需要非负整数`);
    // hover（M443）：与 doubleClick / drag 同一条坐标口径，`target` 是唯一必填项——漏写会让
    // windowLocalTarget 抛「找不到带 bbox 的节点」，但那要等一整轮真机；静态这里先挡。
    if (step.do === "hover" && !step.target) push(`${at} do=hover 需要 target（节点 / {x,y} / anchor 锚点）`);
    if (step.do === "hover" && step.target?.anchor !== undefined) {
      // 锚点形态：`anchor` 是「有 bbox 的邻居节点」，偏移是**像素**（offsetX / offsetY）。
      // 与节点形态的 dx/dy（0..1 比例）不同名不通用——写错键就是静默用 0 偏移，落点跑到
      // 节点边缘（gap 里）而 hover 不到目标，症状与产品缺陷无法区分（M443 的 ctx 读数即此：
      // 它在 AX 里没有 bbox，只能锚左邻 chip）。
      //
      // role-only 锚点是合法形态（2026-12-09，场景 223）：需要锚的只是「某个有 bbox 的角色」
      // 时（如整棵树唯一的 AXTable），按 role + nth 定位比造一个文本条件更诚实；空锚点仍挡。
      const a = step.target.anchor;
      if (
        typeof a !== "object" ||
        a === null ||
        (a.any === undefined && a.name === undefined && a.text === undefined && a.role === undefined)
      )
        push(`${at} do=hover 的 target.anchor 需要 {role|any|name|text, nth?}（有 bbox 的邻居节点）`);
      if (typeof step.target.offsetX !== "number")
        push(`${at} do=hover 的 target.anchor 需要数值 offsetX（像素，自锚点右缘起算）`);
      for (const k of ["dx", "dy"])
        if (step.target[k] !== undefined)
          push(`${at} do=hover 的 target.anchor 与 target.${k}（0..1 比例）不能同写——锚点形态用像素的 offsetX/offsetY`);
    }
    if (step.do === "click" && step.target?.button !== undefined && !["left", "right", "middle"].includes(step.target.button))
      push(`${at} do=click 的 target.button 只能是 left/right/middle，实际 ${JSON.stringify(step.target.button)}`);
    if (step.do === "click" && step.target?.x !== undefined && typeof step.target.y !== "number")
      push(`${at} do=click 的 target 给了 x 就必须给数值 y（两者都是窗口局部点）`);
    if (step.do === "click" && step.target?.modifiers !== undefined) {
      // 修饰键（M379；早期 backlog「`click` 不支持修饰键」条，原文见 git 历史，现行能力见 README 的 `click.modifiers`）：写错键名会静默变成「无修饰键的普通点击」，而场景的断言
      //（如「⌘-点击跟随链接」）会因此假红——在这里按白名单挡掉（KimiCU 之外的通道由套件自己译）。
      const mods = step.target.modifiers;
      if (!Array.isArray(mods) || mods.length === 0 || mods.some((m) => typeof m !== "string" || !m))
        push(`${at} do=click 的 target.modifiers 需要非空字符串数组，实际 ${JSON.stringify(mods)}`);
      else
        for (const m of mods)
          if (!MODIFIER_ALIASES.has(String(m).toLowerCase()))
            push(`${at} do=click 的 target.modifiers 含未知修饰键 ${JSON.stringify(m)}（允许：${[...MODIFIER_ALIASES].join(" / ")}）`);
      // 修饰键通道**恒为左键**（swift 侧 mode 6 的 clickWithFlags 硬编码 `.left`）：与 `button`
      // 同写会静默退化成「修饰键 + 左键」，场景作者从字面上看不出来（M379 r1 P2-2）。直接挡掉——
      // 真要右键就写 `button: right`（那条走 KimiCU 自己的通道）。
      if (step.target.button !== undefined)
        push(`${at} do=click 的 target.modifiers 与 target.button 不能同写（修饰键通道恒为左键，button 不生效）`);
    }
    if (step.do === "scroll") {
      const nums = ["page", "dx", "dy", "index"].filter((k) => step[k] !== undefined);
      if (!nums.length && !step.target) push(`${at} do=scroll 需要 target（滚动区节点或 {x,y}）或 page/dx/dy/index 之一`);
      for (const k of nums)
        if (!Number.isInteger(step[k])) push(`${at} do=scroll 的 ${k} 需要整数，实际 ${JSON.stringify(step[k])}`);
      if (step.page === 0) push(`${at} do=scroll 的 page 不能为 0（KimiCU 侧等价于「没滚」）`);
      if (step.target && step.target.x !== undefined && typeof step.target.y !== "number")
        push(`${at} do=scroll 的 target 给了 x 就必须给数值 y（窗口点落点）`);
    }
    // `wheel`（M669）：只在 do=scroll 上有意义；非布尔会在 `=== true` 上静默不生效。
    if (step.wheel !== undefined && step.do !== "scroll")
      push(`${at} wheel 参数只属于 do=scroll（强制走 CGEvent 滚轮通道），当前 do=${step.do}`);
    if (step.do === "scroll" && step.wheel !== undefined && typeof step.wheel !== "boolean")
      push(`${at} do=scroll 的 wheel 需要布尔值，实际 ${JSON.stringify(step.wheel)}`);
    if (step.do === "configWrite" && step.editor !== undefined && !isPlainTable(step.editor))
      push(`${at} do=configWrite 的 editor 需要对象（[editor] 表，snake_case 键），实际 ${JSON.stringify(step.editor)}`);
    if (step.do === "configWrite" && step.mode !== undefined && typeof step.mode !== "string")
      push(`${at} do=configWrite 的 mode 需要字符串（editor.mode），实际 ${JSON.stringify(step.mode)}`);
    if (step.do === "configWrite" && step.harness !== undefined && !isPlainTable(step.harness))
      push(`${at} do=configWrite 的 harness 需要对象（[harness] 表，与 config.harness 同形状），实际 ${JSON.stringify(step.harness)}`);
    if (step.do === "drag" && (!step.target || (step.dx === undefined && step.dy === undefined)))
      push(`${at} do=drag 需要 target（带 bbox 的节点或 {x,y} 窗口局部坐标）与 dx/dy 位移（窗口局部点）`);
    // 选区正观测（M501）：与 ax.has 同一 matcher 口径（子串或 /正则/），写错类型会在真机
    // 等一整轮才发现——静态这里按「拼错即静默不生效」的同一口径挡掉。
    if (step.do === "drag" && step.selection !== undefined && (typeof step.selection !== "string" || !step.selection))
      push(`${at} do=drag 的 selection 需要非空字符串（选区正观测，与 ax.has 同一 matcher 口径）`);
    if (step.do === "pointer") {
      if (!["down", "move", "up"].includes(step.phase)) push(`${at} do=pointer 需要 phase: down | move | up`);
      for (const key of ["dx", "dy"]) if (!Number.isFinite(step[key])) push(`${at} do=pointer 的 ${key} 需要数值（相对编辑器 AXTextArea 左上角的窗口局部点，与 clickEditor 同一口径）`);
      if (step.phase === "move") for (const key of ["toDx", "toDy"]) if (!Number.isFinite(step[key])) push(`${at} do=pointer phase=move 的 ${key} 需要数值（终点，同一口径）`);
    }
    if (step.do === "resizeWindow" && typeof step.width !== "number")
      push(`${at} do=resizeWindow 需要数值 width（height 缺省保持当前）`);
    if (step.do === "vaultSparse" && (!Number.isInteger(step.size) || step.size <= 0))
      push(`${at} do=vaultSparse 需要正整数 size（字节）`);
    // vault 类动作的路径闸门（finding-727）：静态层与运行期共用 resolveVaultActionPath / 同一份
    // 参数与键表。真机跑批不重跑 checkScenario，所以这里只是「写错路径别等到真机才发现」的
    // 第一道；逃逸判定本体在动作里，同一函数，不各写一份。
    if (VAULT_ACTION_KEYS[step.do]) {
      const unknownKeyProblem = vaultActionUnknownKeysProblem(step);
      if (unknownKeyProblem) push(`${at} ${unknownKeyProblem}`);
    }
    if (["vaultWrite", "vaultAppend", "vaultSparse"].includes(step.do)) {
      if (step.vault !== undefined && step.vault !== "second")
        push(`${at} do=${step.do} 的 vault 只能是 "second"（缺省 = 验收 vault）`);
      try {
        resolveVaultActionPath(step.file, { vault: step.vault, label: `do=${step.do}` });
      } catch (e) {
        push(`${at} ${e.message}`);
      }
    }
    if (step.do === "vaultRm") {
      if (step.recursive !== undefined && typeof step.recursive !== "boolean")
        push(`${at} do=vaultRm 的 recursive 需要布尔值，实际 ${JSON.stringify(step.recursive)}`);
      const files = step.files ?? [step.file];
      if (!Array.isArray(files) || files.length === 0) {
        push(`${at} do=vaultRm 需要 file 或非空的 files 数组，实际 ${JSON.stringify(step.files)}`);
      } else {
        for (const [j, f] of files.entries()) {
          try {
            resolveVaultActionPath(f, { label: "do=vaultRm", followFinal: false });
          } catch (e) {
            push(`${at} ${files.length > 1 ? `files[${j}] ` : ""}${e.message}`);
          }
        }
      }
    }
    // 合成图片置剪贴板（M416）：只有 width/height/seed 三个正整数参数。键名写错会静默走缺省
    // （合成出不是场景以为的那张图），因此在静态检查里挡掉。
    if (step.do === "clipboardImage") {
      for (const [key, value] of Object.entries(step.synth ?? {})) {
        if (!["width", "height", "seed"].includes(key))
          push(`${at} do=clipboardImage 的 synth 只认 width/height/seed，多出 ${key}`);
        else if (!Number.isInteger(value) || value <= 0)
          push(`${at} do=clipboardImage 的 synth.${key} 需要正整数，收到 ${JSON.stringify(value)}`);
      }
    }
    if (step.do === "clipboardText" && typeof step.text !== "string")
      push(`${at} do=clipboardText 的 text 需要字符串`);
    if (step.do === "note" && step.text === undefined && step.file === undefined)
      push(`${at} do=note 至少要 text 或 file 之一`);
    if (step.do === "note" && step.text !== undefined && typeof step.text !== "string")
      push(`${at} do=note 的 text 需要字符串`);
    // `do: restart` 的 `windowState`（M437）：只有这一处能构造「启动时的窗口尺寸存档」现场
    // （写在停止之后、启动之前——app 活着时预置会被退出 flush 覆盖）。形态写错 = 静默不写 =
    // 场景以为是「越界存档」而实际是首启，断言因此在错误现场上判绿/判红，故在这里逐键挡掉。
    if (step.windowState !== undefined) {
      const ws = step.windowState;
      if (step.do !== "restart")
        push(`${at} windowState 只在 do=restart 上生效（写在停止与启动之间的空窗里），当前 do=${step.do}`);
      else if (!isPlainTable(ws)) push(`${at} restart.windowState 需要对象（{clear:true} / {width,height} / {raw}）`);
      else {
        const hasPair = ws.width !== undefined || ws.height !== undefined;
        const shapes = [ws.clear !== undefined, ws.raw !== undefined, hasPair].filter(Boolean).length;
        if (shapes !== 1)
          push(`${at} restart.windowState 需恰取一种形态：{clear:true} / {raw:"…"} / {width,height}，实际 ${JSON.stringify(ws)}`);
        else if (ws.clear !== undefined && ws.clear !== true) push(`${at} restart.windowState.clear 只能是 true`);
        else if (ws.raw !== undefined && typeof ws.raw !== "string") push(`${at} restart.windowState.raw 需要字符串`);
        else if (hasPair) {
          for (const k of ["width", "height"])
            if (!Number.isInteger(ws[k]) || ws[k] <= 0)
              push(`${at} restart.windowState.${k} 需要正整数（逻辑点），实际 ${JSON.stringify(ws[k])}`);
        }
        for (const k of Object.keys(ws)) {
          if (!["clear", "raw", "width", "height"].includes(k)) push(`${at} restart.windowState 未知键 ${k}`);
        }
      }
    }
    // 步骤级判据的裸串形态（M556）：`waitFor` 清单与 chord `verify.pattern` 同 `ax` 断言一样走
    // `matcher()`；`do: drag` 的 `selection` 也是。节点定位里只有 `any` / `help` 走 `matcher()`
    // （`target.name` 是裸正则源，`\.` 在那里是对的，别拿来判）。`verify.target` 是**嵌套的**
    // 回读目标定位（`verifyReadValue` → `findByAny`），与步骤的 `target` 不是同一处，单独列。
    if (step.do === "drag") pushBare(`${at} do=drag 的 selection`, step.selection);
    if ((step.do === "key" || step.do === "keys") && isPlainTable(step.verify)) {
      pushBare(`${at} 的 verify.pattern`, step.verify.pattern);
      pushBare(`${at} 的 verify.target.any`, step.verify.target?.any);
    }
    if (step.do === "waitFor" && isPlainTable(step.waitFor)) {
      for (const k of ["has", "not"])
        for (const [n, s] of (Array.isArray(step.waitFor[k]) ? step.waitFor[k] : []).entries())
          pushBare(`${at} do=waitFor 的 waitFor.${k}[${n}]`, s);
    }
    pushBare(`${at} 的 target.any`, step.target?.any);
    pushBare(`${at} 的 target.help`, step.target?.help);
    pushBare(`${at} 的 target.anchor.any`, step.target?.anchor?.any);
    for (const [j, exp] of (step.expect ?? []).entries()) {
      const kinds = Object.keys(exp).filter((k) => k !== "label");
      if (kinds.length !== 1) push(`${at} expect[${j}] 应恰好一个断言形态，实际 ${JSON.stringify(kinds)}`);
      else if (!EXPECT_KINDS.has(kinds[0])) push(`${at} expect[${j}] 未知断言 ${kinds[0]}`);
      else if (kinds[0] === "file" && !exp.file.path) push(`${at} expect[${j}] file 断言缺 path`);
      else if (kinds[0] === "file" && exp.file.exact !== undefined) {
        if (typeof exp.file.exact !== "string")
          push(`${at} expect[${j}] file.exact 需要字符串（整篇逐字内容，允许空串），实际 ${JSON.stringify(exp.file.exact)}`);
      }
      else if (kinds[0] === "file" && exp.file.count !== undefined) {
        const c = exp.file.count;
        if (!isPlainTable(c) || typeof c.pattern !== "string" || !Number.isInteger(c.exact) || c.exact < 0)
          push(`${at} expect[${j}] file.count 需要 { pattern: 字符串, exact: 非负整数 }，实际 ${JSON.stringify(c)}`);
        else pushBare(`${at} expect[${j}] file.count.pattern`, c.pattern);
      }
      else if (kinds[0] === "file" && exp.file.jsonl !== undefined) {
        // 字段序无关的 JSONL 断言（M612）：值必须是标量——日志字段恒为字符串（logging.rs 的
        // field_text），写成嵌套对象 / 数组一定是拼错，静默比较会变成「永不命中」的假红。
        const spec = exp.file.jsonl;
        if (!isPlainTable(spec) || Object.keys(spec).length === 0)
          push(`${at} expect[${j}] file.jsonl 需要至少一个字段（如 { event: cron_click, ok: \"true\" }）`);
        else
          for (const [k, v] of Object.entries(spec)) {
            if (!["string", "number", "boolean"].includes(typeof v))
              push(`${at} expect[${j}] file.jsonl.${k} 需要标量（字符串 / 数值 / 布尔），实际 ${JSON.stringify(v)}`);
          }
      }
      else if (kinds[0] === "file" && exp.file.jsonlOutput !== undefined) {
        // 工具结果两层 JSON 的判据（M783）：形状写错不会报错——`has` 恒不命中（假红）、`not` 恒成立
        // （假绿），故在这里逐键挡掉：只收 `tool?` + `has | not` 恰一种，期望值只收标量 / 非空
        // 数组 / 非空对象（`null` 是 YAML 空值的常态，比较时永远不等）。
        const specOut = exp.file.jsonlOutput;
        if (!isPlainTable(specOut) || Object.keys(specOut).length === 0)
          push(`${at} expect[${j}] file.jsonlOutput 需要 { tool?, has | not }`);
        else {
          const shapes = [specOut.has !== undefined, specOut.not !== undefined].filter(Boolean).length;
          if (shapes !== 1)
            push(
              `${at} expect[${j}] file.jsonlOutput 需要恰取一种判据：has（要求存在）或 not（要求不存在），实际 ${JSON.stringify(Object.keys(specOut))}`,
            );
          for (const k of Object.keys(specOut)) {
            if (!["tool", "has", "not", "singleRead"].includes(k))
              push(`${at} expect[${j}] file.jsonlOutput 未知键 ${k}（允许：tool / has / not / singleRead）`);
          }
          if (specOut.singleRead !== undefined) {
            const problem = singleReadProblem(specOut);
            if (problem) push(`${at} expect[${j}] file.jsonlOutput ${problem}`);
          }
          if (specOut.tool !== undefined && (typeof specOut.tool !== "string" || specOut.tool === ""))
            push(`${at} expect[${j}] file.jsonlOutput.tool 需要非空字符串（工具名，如 vault_list / cli_run）`);
          // 方向按「键是否**写过**」选，判定形状取该方向的**实际值**——MUST NOT 用 `has ?? not`
          // 合并：`has: null`（YAML 里空值 `has:` 的常态）与没写 `has` 都是「键不在场」之外的两种
          // 事实，`??` 会把前者吞成 undefined 从而跳过下面的形状校验（r1 P1-1：静态放行、判定期
          // `Object.keys(null)` 抛 TypeError）。
          const direction = specOut.has !== undefined ? "has" : "not";
          if (shapes === 1) {
            const shape = specOut[direction];
            if (!isPlainTable(shape) || Object.keys(shape).length === 0) {
              push(`${at} expect[${j}] file.jsonlOutput.${direction} 需要非空对象（要匹配的字段），实际 ${JSON.stringify(shape)}`);
            } else {
              const bad = jsonlOutputShapeProblem(shape);
              if (bad)
                push(`${at} expect[${j}] file.jsonlOutput 的 ${bad} 需要标量 / 非空数组 / 非空对象（null 与空容器只可能出自写错）`);
              // `message#json`（M784）的窄域口径：只认这一个精确键名，值是「解析后的字段表」——
              // 必须非空对象。写成数组 / 标量时运行期恒不命中：正向假红、负向恒绿。
              const badEmbedded = embeddedJsonProblem(shape);
              if (badEmbedded)
                push(`${at} expect[${j}] file.jsonlOutput 的 ${badEmbedded} 需要非空对象（message#json 的期望值是「解析后的字段表」）`);
            }
          }
        }
      }
      else if (
        (kinds[0] === "ax" || kinds[0] === "file") &&
        ["has", "not"].some((k) => Array.isArray(exp[kinds[0]]?.[k]))
      ) {
        // 数组形态只属于 `waitFor.has`（逐项判）。`ax.has` / `file.has` 走 `matcher()`：数组会被
        // `String()` 拼成「a,b,c」一个字面串，恒不命中——判据看着在、实际不判任何东西
        // （场景 250/251 首次真跑即此形态，2026-10-25 实测）。
        push(
          `${at} expect[${j}] ${kinds[0]}.has/not 只收单个字符串或 /…/ 正则；数组让 matcher() 拼成「a,b,c」一个字面串而恒不命中——多项判据请拆成多条 expect（数组只有 waitFor.has 支持）`,
        );
      }
      else if (kinds[0] === "glob" && (!exp.glob.dir || !exp.glob.pattern)) push(`${at} expect[${j}] glob 断言缺 dir/pattern`);
      else if (kinds[0] === "bytes" && !exp.bytes.path) push(`${at} expect[${j}] bytes 断言缺 path`);
      else if (kinds[0] === "bytes" && exp.bytes.magic === undefined && exp.bytes.nameHash === undefined)
        push(`${at} expect[${j}] bytes 断言缺 magic/nameHash（写错字段名会静默变成恒真断言）`);
      else if (kinds[0] === "ax" && !["has", "not", "count", "focused", "scope", "order", "notInValue"].some((k) => exp.ax[k] !== undefined))
        push(`${at} expect[${j}] ax 断言缺 has/not/count/focused/scope/order/notInValue（写错字段名会静默变成恒真断言）`);
      else if (
        kinds[0] === "ax" &&
        exp.ax.focused !== undefined &&
        typeof exp.ax.focused !== "string" &&
        (!isPlainTable(exp.ax.focused) ||
          typeof exp.ax.focused.role !== "string" ||
          (exp.ax.focused.name !== undefined && typeof exp.ax.focused.name !== "string"))
      )
        push(`${at} expect[${j}] ax.focused 只收角色字符串或 { role, name }（name 可选；写错会静默变成恒真断言）`);
      else if (kinds[0] === "node") {
        // 节点在场性断言（M669）：`present` 必填（在场 / 不在场方向相反，缺省会让写错键静默变味）；
        // `name` 是**裸正则源**（与 `target.name` 同口径，`findNode` 直接 `new RegExp`），因此
        // 这里只挡「编译不过」，**不**走 pushBare 的正则转义检查（`\.` 在那个口径里是对的）。
        const spec = exp.node;
        if (!isPlainTable(spec) || typeof spec.name !== "string" || spec.name === "")
          push(`${at} expect[${j}] node 断言需要 { name: 裸正则源, role?, present }`);
        else {
          if (typeof spec.present !== "boolean")
            push(`${at} expect[${j}] node.present 必填布尔（true = 要求在场，false = 要求不在场）`);
          if (spec.role !== undefined && (typeof spec.role !== "string" || !/^AX[A-Za-z]+$/.test(spec.role)))
            push(`${at} expect[${j}] node.role 需要 AX 角色名（如 AXButton），实际 ${JSON.stringify(spec.role)}`);
          if (spec.nth !== undefined && (!Number.isInteger(spec.nth) || spec.nth < 0))
            push(`${at} expect[${j}] node.nth 需要非负整数`);
          try {
            new RegExp(spec.name);
          } catch (e) {
            push(`${at} expect[${j}] node.name 不是合法正则（${e.message}）`);
          }
          // `bbox`（2026-12-10，868 的候选揭示几何）：与另一个 UI 节点做整盒关系判定。形状错
          // 会静默变成恒真/恒假断言，因此静态层逐字段挡：只收一个关系键、参照物必须有 name、
          // 角色名走 AX 形态、未知键报 problem。`present:false` 上挂 bbox 没有语义（节点必须先
          // 在场才谈几何），同挡。
          if (spec.bbox !== undefined) {
            const bbox = spec.bbox;
            if (spec.present !== true) {
              push(`${at} expect[${j}] node.bbox 只能与 present: true 同写（几何判定需要节点在场）`);
            } else if (!isPlainTable(bbox)) {
              push(`${at} expect[${j}] node.bbox 需要 { above | below | inside: { name, role?, nth? } }`);
            } else {
              const relations = Object.keys(bbox);
              if (relations.length !== 1 || !NODE_BBOX_RELATIONS.includes(relations[0])) {
                push(
                  `${at} expect[${j}] node.bbox 只收一个关系键（${NODE_BBOX_RELATIONS.join(" / ")}），实际 ${JSON.stringify(relations)}`,
                );
              } else {
                const ref = bbox[relations[0]];
                if (!isPlainTable(ref) || typeof ref.name !== "string" || ref.name === "") {
                  push(`${at} expect[${j}] node.bbox.${relations[0]} 需要 { name: 裸正则源, role?, nth? }`);
                } else {
                  if (ref.role !== undefined && (typeof ref.role !== "string" || !/^AX[A-Za-z]+$/.test(ref.role)))
                    push(`${at} expect[${j}] node.bbox.${relations[0]}.role 需要 AX 角色名（如 AXList）`);
                  if (ref.nth !== undefined && (!Number.isInteger(ref.nth) || ref.nth < 0))
                    push(`${at} expect[${j}] node.bbox.${relations[0]}.nth 需要非负整数`);
                  try {
                    new RegExp(ref.name);
                  } catch (e) {
                    push(`${at} expect[${j}] node.bbox.${relations[0]}.name 不是合法正则（${e.message}）`);
                  }
                  for (const k of Object.keys(ref)) {
                    if (!["role", "name", "nth"].includes(k))
                      push(`${at} expect[${j}] node.bbox.${relations[0]} 未知键 ${k}（拼错即静默不判）`);
                  }
                }
              }
            }
          }
          for (const k of Object.keys(spec)) {
            if (!["role", "name", "present", "nth", "bbox"].includes(k))
              push(`${at} expect[${j}] node 未知键 ${k}（拼错即静默不判）`);
          }
        }
      }
      else if (kinds[0] === "metaLine") {
        // 「角色 · 时间」行（场景 152）：role 是角色节点的**完整文本**（逐字比较），time 走
        // `matcher()`。形状写错（缺键 / 非字符串 / 未知键）会让判定对着空 role 或恒不命中的
        // time 跑，故在静态层挡住。
        const spec = exp.metaLine;
        if (!isPlainTable(spec)) push(`${at} expect[${j}] metaLine 需要 { role, time }`);
        else {
          if (typeof spec.role !== "string" || spec.role === "")
            push(`${at} expect[${j}] metaLine.role 需要非空字符串（角色节点的完整文本，逐字比较）`);
          if (typeof spec.time !== "string" || spec.time === "")
            push(`${at} expect[${j}] metaLine.time 需要非空字符串（子串或 /…/ 正则）`);
          for (const k of Object.keys(spec)) {
            if (!["role", "time"].includes(k)) push(`${at} expect[${j}] metaLine 未知键 ${k}（拼错即静默不判）`);
          }
        }
      }
      else if (kinds[0] === "window") {
        // 窗口几何断言（M236；相对判据 M437）：至少一维或 moved；width/height 各是数值（绝对）
        // 或 `{ ofWork: 比例 }`（工作区 × 比例）。字段名 / 键名写错会静默变成「无期望值」，
        // 因此在这里逐键挡掉（本套件最该挡的假绿形态）。
        const spec = exp.window;
        if (!["moved", "width", "height"].some((k) => spec[k] !== undefined))
          push(`${at} expect[${j}] window 断言缺 moved/width/height（写错字段名会静默变成恒真断言）`);
        for (const dim of ["width", "height"]) {
          const v = spec[dim];
          if (v === undefined || typeof v === "number") continue;
          if (!isPlainTable(v) || typeof v.ofWork !== "number" || Object.keys(v).length !== 1)
            push(`${at} expect[${j}] window.${dim} 需要数值或 { ofWork: <比例> }，实际 ${JSON.stringify(v)}`);
        }
        if (spec.tol !== undefined && (!Number.isInteger(spec.tol) || spec.tol <= 0))
          push(`${at} expect[${j}] window.tol 需要正整数（容差，缺省 8pt），实际 ${JSON.stringify(spec.tol)}`);
        // 窗口拖拽类断言（change classify-window-drag-env-invalid-dec07）：`moved: true` 判红时靠同窗
        // 控制拖拽区分「环境不能拖」与「目标点被阻断」，故 `moved: true` MUST 带 `control`
        // （控制点 + 拖拽向量）；`moved: false` 带 `control` 无意义（不分类），直接挡。
        if (spec.moved === true) {
          const c = spec.control;
          if (!isPlainTable(c)) {
            push(`${at} expect[${j}] window.moved=true 需要 control { x, y, dx, dy }（控制拖拽点与向量），实际 ${JSON.stringify(c)}`);
          } else {
            for (const key of ["x", "y", "dx", "dy"]) {
              if (!Number.isFinite(c[key]))
                push(`${at} expect[${j}] window.control.${key} 需要有限数值，实际 ${JSON.stringify(c[key])}`);
            }
            if (Number.isFinite(c.dx) && Number.isFinite(c.dy) && c.dx === 0 && c.dy === 0)
              push(`${at} expect[${j}] window.control 的 dx/dy 不能同时为 0（控制拖拽没有位移，判不出任何东西）`);
            const t = step.target;
            if (t && Number.isFinite(t.x) && Number.isFinite(t.y) && c.x === t.x && c.y === t.y)
              push(`${at} expect[${j}] window.control 与步骤 target 同点（${JSON.stringify({ x: t.x, y: t.y })}）——控制退化成「再拖一次同一点」，判不出环境 vs 产品`);
          }
        } else if (spec.control !== undefined) {
          push(`${at} expect[${j}] window.control 只在 moved=true 时有效（moved 当前为 ${JSON.stringify(spec.moved)}）`);
        }
        for (const k of Object.keys(spec)) {
          if (!["moved", "width", "height", "tol", "control"].includes(k))
            push(`${at} expect[${j}] window 未知键 ${k}（拼错即静默不判）`);
        }
      }
      else if (kinds[0] === "clipboard" && !["has", "not", "exact"].some((k) => exp.clipboard[k] !== undefined))
        push(`${at} expect[${j}] clipboard 断言缺 has/not/exact（写错字段名会静默变成恒真断言）`);
      else if (kinds[0] === "pixel") {
        // 像素断言（M285）：`same` / `differ` 各是一组采样点对，每组至少两个点；点必须有数值
        // x/y。字段名写错 = 断言恒真（本套件最该挡的假绿形态，见 README 的「断言」表）。
        const spec = exp.pixel;
        const groups = [["same", spec.same], ["differ", spec.differ]];
        if (!groups.some(([, g]) => Array.isArray(g) && g.length > 0) && !(spec.contrast ?? []).length)
          push(`${at} expect[${j}] pixel 断言缺 same/differ/contrast（写错字段名会静默变成恒真断言）`);
        // origin 只收 "editor"（缺省 = 窗口原点）：写错值会静默退回窗口原点、整组采样点平移。
        if (spec.origin !== undefined && spec.origin !== "editor")
          push(`${at} expect[${j}] pixel.origin 只接受 "editor"（缺省 = 窗口左上角），实际 ${JSON.stringify(spec.origin)}`);
        for (const [key, group] of groups) {
          if (group === undefined) continue;
          if (!Array.isArray(group) || group.length === 0) push(`${at} expect[${j}] pixel.${key} 必须是非空数组`);
          for (const [g, points] of (group ?? []).entries()) {
            if (!Array.isArray(points) || points.length < 2)
              push(`${at} expect[${j}] pixel.${key}[${g}] 至少两个采样点（一个点的「同色」恒真）`);
            for (const [p, pt] of (points ?? []).entries()) {
              if (typeof pt?.x !== "number" || typeof pt?.y !== "number")
                push(`${at} expect[${j}] pixel.${key}[${g}][${p}] 缺数值 x/y（窗口局部点，与 click/drag 同一空间）`);
            }
          }
        }
        for (const [p, pt] of (spec.contrast ?? []).entries()) {
          if (typeof pt?.x !== "number" || typeof pt?.y !== "number")
            push(`${at} expect[${j}] pixel.contrast[${p}] 缺数值 x/y`);
          // 阈值必须显式给：contrast 是**绝对阈值**断言，缺省值会让「写错的键」静默变成另一条断言。
          if (typeof pt?.min !== "number") push(`${at} expect[${j}] pixel.contrast[${p}] 缺 min（亮度跨度的下限）`);
        }
      } else if (kinds[0] === "geom") {
        // 几何可见性断言（M397）：必须有 target（节点定位），否则恒判不出。minWidth / minHeight
        // 可选（正数）。painted 若给，其 min 必须显式——它是**绝对阈值**（亮度跨度下限），缺省
        // 会让写错的键静默变成另一条断言（与 pixel.contrast 同一条口径）。未知键一律挡掉：
        // 字段名写错 = 断言静默少判一段（本套件最该挡的假绿形态）。
        const spec = exp.geom;
        if (!spec.target || (spec.target.name === undefined && spec.target.any === undefined))
          push(`${at} expect[${j}] geom 断言缺 target.name/any（节点定位）`);
        // 几何断言的 target 是**嵌套**定位（`findByAny` → `matcher()`），与步骤级 `target` 无关。
        pushBare(`${at} expect[${j}] geom.target.any`, spec.target?.any);
        for (const k of ["minWidth", "minHeight"])
          if (spec[k] !== undefined && (typeof spec[k] !== "number" || spec[k] <= 0))
            push(`${at} expect[${j}] geom.${k} 需要正数，实际 ${JSON.stringify(spec[k])}`);
        for (const k of ["record", "unchangedSince"])
          if (spec[k] !== undefined && (typeof spec[k] !== "string" || spec[k].trim() === ""))
            push(`${at} expect[${j}] geom.${k} 需要非空字符串基线名`);
        if (spec.record !== undefined && spec.unchangedSince !== undefined)
          push(`${at} expect[${j}] geom.record 与 unchangedSince 互斥（记录与比较分两步写）`);
        if (spec.allowOutside !== undefined && typeof spec.allowOutside !== "boolean")
          push(`${at} expect[${j}] geom.allowOutside 需要布尔`);
        if (spec.allowOutside === true && spec.painted !== undefined)
          push(`${at} expect[${j}] geom.allowOutside 与 painted 互斥（越界盒的绘制段没有完整采样面）`);
        if (spec.compare !== undefined) {
          if (!Array.isArray(spec.compare) || spec.compare.length === 0)
            push(`${at} expect[${j}] geom.compare 需要非空数组（x/y/w/h 的子集）`);
          else if (spec.compare.some((key) => !["x", "y", "w", "h"].includes(key)))
            push(`${at} expect[${j}] geom.compare 只接受 x/y/w/h，实际 ${JSON.stringify(spec.compare)}`);
          else if (new Set(spec.compare).size !== spec.compare.length)
            push(`${at} expect[${j}] geom.compare 有重复维度 ${JSON.stringify(spec.compare)}`);
        }
        if (spec.painted !== undefined) {
          if (!isPlainTable(spec.painted)) push(`${at} expect[${j}] geom.painted 需要对象`);
          else {
            if (typeof spec.painted.min !== "number") push(`${at} expect[${j}] geom.painted 缺 min（亮度跨度的下限）`);
            if (spec.painted.patch !== undefined && (!Number.isInteger(spec.painted.patch) || spec.painted.patch <= 0))
              push(`${at} expect[${j}] geom.painted.patch 需要正整数`);
          }
        }
        for (const k of Object.keys(spec)) {
          if (!["target", "minWidth", "minHeight", "painted", "record", "unchangedSince", "allowOutside", "compare"].includes(k))
            push(`${at} expect[${j}] geom 未知键 ${k}（拼错即静默不判）`);
        }
      }
      // 断言判据的裸串形态（M556）：这四处走 `matcher()`，裸串按子串匹配。不在此列的是同一
      // 断言形态里的**逐字 / 读数 / 坐标**判据（`clipboard.exact`、file 的 sha256 与 mtime、
      // 像素与窗口几何），它们不经过 matcher。
      if (kinds.length === 1) {
        const spec = exp[kinds[0]] ?? {};
        const judged =
          kinds[0] === "ax"
            ? { has: spec.has, not: spec.not, focused: spec.focused, notInValue: spec.notInValue, "count.pattern": spec.count?.pattern }
            : kinds[0] === "metaLine"
              ? { time: spec.time }
              : ["editor", "file", "clipboard"].includes(kinds[0])
                ? { has: spec.has, not: spec.not }
                : {};
        for (const [field, value] of Object.entries(judged))
          pushBare(`${at} expect[${j}] ${kinds[0]}.${field}`, value);
        if (kinds[0] === "ax" && isPlainTable(spec.focused)) {
          pushBare(`${at} expect[${j}] ax.focused.role`, spec.focused.role);
          pushBare(`${at} expect[${j}] ax.focused.name`, spec.focused.name);
        }
      }
    }
  }
  if (heldModifier !== null) push(`steps 末尾仍按住 Meta ${heldModifier}：必须有同侧 phase=up，finally 只作异常兜底`);
  // 保存后的正向磁盘断言必须先用 waitForFile 等同一个事实（2026-12-09；现场见 checkSaveResultWaits）。
  checkSaveResultWaits(scenario, scenario.steps ?? [], push);
  return problems;
}

/**
 * 本次运行唯一的短记号（**同一进程内恒定**）：给「跨运行不能重名」的场景用——典型是 cron
 * 任务的 `id`，而它同时就是系统通知的标题（M752 的现场：上一次运行留在通知中心里的同标题
 * 通知会满足 `waitForNotification` 的新鲜度基线，被当成这次投递的横幅，随后的「等
 * `cron_notified` 落盘」必然超时）。
 *
 * 形状 = `<base36 时间戳><base36 pid>`：无空白、无 `/`，可直接做 cron 任务的 `id`
 * （配置校验只要求非空且不含空白）；进程内取一次，于是同一次运行的 `config:` 与 `steps:`
 * 拿到**同一个值**（占位符对整个 front-matter 生效，见 `loadScenario`）。
 */
const RUN_TAG = `${Date.now().toString(36)}${process.pid.toString(36)}`;

export function runTag() {
  return RUN_TAG;
}

/**
 * `$appName` / `$appVersion` 占位替换（M236）：期望值里要引用「当前构建的产品名 / 版本号」时
 * 写占位符，加载时从本仓 src-tauri/tauri.conf.json 读真值代入——场景 MUST NOT 硬编码一份
 * 版本号副本（真源唯一，REVIEW.md 「同一语义两处真源」条），版本 bump 后场景跟着真源走。
 * repoRoot() 是本 checkout 的根（worktree 跑就取 worktree 的 conf），与被测构建同源。
 */
async function appMetaTokens() {
  const conf = JSON.parse(await readText(path.join(repoRoot(), "src-tauri/tauri.conf.json")));
  return {
    $appName: String(conf.productName),
    $appVersion: String(conf.version),
    // 合成验收 vault 的绝对路径（M244）：剪贴板类断言要比对**绝对路径**，而它随
    // LUMIR_ACCEPTANCE_VAULT 覆写而变——场景 MUST NOT 硬编码 /tmp 那一份。
    $vault: vaultDir(),
    // 第二合成 vault 与主 vault 同属步骤级 token：loadScenario 对整棵 front-matter 只解析一次，
    // typeInNode.text/target、ax、record/file 等消费者因此拿到同一个绝对路径，不再只有 seed 能解析。
    $vault2: secondVaultDir(),
    // 套件 fixtures 目录的绝对路径（M304）：只读引用 fixture 原文（如 harness mock 脚本）
    // 走这个 token——不拷进 vault，避免在 vault 根留下非 .md 残留（resetVault 的 M296 缺口
    // 不清这类文件，场景 28/65 的「vault 里无 json/tmp 产物」断言会被串红）。
    $fixtures: fixturesDir(),
    // 隔离配置目录下的场景工作区（M590）：`<envHome>/lumir`。给「运行期需要被改写的 fixture」
    // 用（子运行 resume 场景的 run_id 是运行期才产生的，静态 fixture 写不出来）——模板由
    // front-matter 的 `seed.envFiles` 在**起 app 之前**预置到 `$env` 下（M745：`config.harness.fixture`
    // 在 launchApp 里先被读一遍，运行期才写的模板会让干净 env 直接 INVALID），再由
    // `do: mockFill` 就地替换占位；仓库里的 fixture 原文不被改写（场景可重复跑）。
    $env: path.join(envHome(), "lumir"),
    // 「vault、临时目录、Lumir 配置目录之外」的合成目录（change replace-permission-modes-with-review-tiers-dec12）：
    // `<envHome>/../outside`。严格沙箱的可写根只有 vault / write 授权 / 临时目录，**Lumir 配置目录（$env）任何级别都不可写**，
    // 所以「宽松级别不限写」「严格级别写沙箱外被拒」这类判据的目标路径必须落在这里，不能用 /tmp（严格本就可写）也不能用 $env。
    $outside: path.join(path.dirname(envHome()), "outside"),
    // 本次运行唯一的记号（M752）：cron 任务的 `id` 就是系统通知标题，跨运行必须不同——
    // 否则上一次运行留在通知中心里的同标题通知会让「新鲜度基线」失效（见 [`runTag`]）。
    $runTag: runTag(),
  };
}

/** 深度遍历 YAML 产物，字符串里的占位符全部替换。
 *
 *  **词边界替换**（M252 finding）：`$vault` 与 `$vault2` 共享前缀；两个 token 都在本表时，
 *  仍须防止 `$vault2x` 这类近名标识符被截成「第二 vault 路径 + x」。因此 token 后面紧跟
 *  标识符字符（字母 / 数字 / 下划线）时不替换；`$vault-b` 照常替换（`-` 不是标识符字符），
 *  它与 `secondVaultDir()` 的兜底口径 `${vaultDir()}-b` 逐字一致。
 *  `$appName` / `$appVersion` 同样受这条边界保护（`$appNameX` 之类不会被误吃）。 */
function substituteTokens(value, tokens) {
  if (typeof value === "string") {
    let out = value;
    for (const [token, text] of Object.entries(tokens)) {
      out = out.replace(new RegExp(`${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "g"), text);
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((v) => substituteTokens(v, tokens));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substituteTokens(v, tokens)]));
  }
  return value;
}

export async function loadScenario(file) {
  const raw = await readText(file);
  // **只取第一段 front-matter**（非贪婪：首个闭合 `---` 之前的内容）：这是本函数的既有口径，
  // 也是 M543 那条假绿的来源——`steps:` 写到闭合 `---` 之后时整表落进 body 被丢弃。此处不改成
  // 「多段合并」（正文里合法地出现 `---` 分隔线是常态），而是把命中的形态**报给静态校验**：
  // 见下面的 bodyStepKeys。
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`场景文件缺少 YAML front-matter：${file}`);
  const meta = substituteTokens(yaml.load(m[1]), await appMetaTokens());
  const body = m[2];
  // 正文里出现**顶层** `steps:` / `teardown:` 行（M543）：这正是「整表写到了 front-matter 的
  // 闭合 `---` 之外」的形态。这里只做定位、不直接报错——报错口径归 checkScenario（`--check` 的
  // 唯一出口），只在 front-matter 里确实没有步骤表时报出（正文里的 YAML 示例不该误伤）。
  const bodyStepKeys = [...new Set([...body.matchAll(/^(steps|teardown):/gm)].map((mm) => mm[1]))];
  const idDeclared = typeof meta.id === "string" && meta.id.trim() !== "";
  const id = idDeclared ? meta.id : path.basename(file, ".md");
  // `idDeclared`（M690）：`id` 的回落（文件名）让「front-matter 没写 id」在运行期不可见——
  // 覆盖表 COVERAGE.md 以 id 为场景唯一键，缺声明必须判红，故把「是否声明」单独带出来给校验面用
  // （scripts/acceptance/coverage.mjs）。运行期继续用回落值，行为一字不变。
  return { ...meta, id, idDeclared, body, bodyStepKeys, file };
}

/** 断言判据串的解析（单一真源：`matcher` / `countOccurrences` / `--check` 共用）。
 *
 *  - `/源码/` 或 `/源码/flags`：正则。flags 只收 `m i s u`（不可重复），**恒带 `m`**（`^` / `$` 按行锚，
 *    存量口径）；`g y d v` 等其余 flag 一律报错。
 *  - 其余（含 `/usr/local` 这类末尾不是纯 flag 字母的串）：子串。
 *  - 末尾是 flag 字母却写了不支持 / 重复的 flag，或正则源码本身非法：报错——**不得**静默降级成子串
 *    （降级后 `not` 恒绿、`has` 恒红：`editor: { not: "/^> /m" }` 曾在旧构建上假绿的根因）。
 *  返回 `{ kind: "substring" | "regex" | "error", ... }`。 */
function hasUnescapedSlash(source) {
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) return true;
  }
  return false;
}

export function parsePatternString(s) {
  if (s.length > 1 && s.startsWith("/")) {
    const k = s.lastIndexOf("/");
    if (k > 0) {
      const suffix = s.slice(k + 1);
      if (suffix === "" || /^[dgimsuvy]+$/.test(suffix)) {
        const source = s.slice(1, k);
        // 带 flag 后缀且源码里有**未转义的 `/`**（类 `[...]` 内除外）⇒ 不可能是正则字面量，按子串
        // （`/usr/local/sim` 是路径）。无 flag 后缀的 `/a/b/` 保持旧口径（正则源码 `a/b`，866 即此形态）。
        if (suffix !== "" && hasUnescapedSlash(source)) return { kind: "substring" };
        const bad = [...suffix].filter((c) => !"misu".includes(c));
        if (bad.length) return { kind: "error", reason: `不支持的 flag「${[...new Set(bad)].join("")}」（只收 m i s u）` };
        if (new Set(suffix).size !== suffix.length) return { kind: "error", reason: `flag「${suffix}」重复` };
        const flags = [...new Set("m" + suffix)].join("");
        try {
          new RegExp(source, flags);
        } catch (e) {
          return { kind: "error", reason: `正则源码非法：${e.message}` };
        }
        return { kind: "regex", source, flags };
      }
    }
  }
  return { kind: "substring" };
}

/** `--check` 用：判据值的 `/…/flags` 形态问题，无问题返回 null。 */
export function patternFlagProblem(value) {
  if (typeof value !== "string") return null;
  const p = parsePatternString(value);
  return p.kind === "error" ? p.reason : null;
}

/** 断言里的匹配：字符串按子串；`/.../flags` 按正则（恒带 m，见 `parsePatternString`）。 */
export function matcher(pattern) {
  if (pattern instanceof RegExp) return { test: (s) => pattern.test(s), show: String(pattern) };
  const s = String(pattern);
  const p = parsePatternString(s);
  if (p.kind === "error") throw new Error(`判据 ${JSON.stringify(s)} 无法解析：${p.reason}`);
  if (p.kind === "regex") {
    const re = new RegExp(p.source, p.flags);
    return { test: (v) => re.test(v), show: s };
  }
  return { test: (v) => String(v).includes(s), show: JSON.stringify(s) };
}

/**
 * JSONL 的**字段序无关**匹配（M612）：找一行同时满足 `want` 的全部字段，命中返回该行，否则 `null`。
 *
 * 为什么按字段算而不是拼正则：diagnostic 日志由 `serde_json` 落盘，Map 默认是 BTreeMap ⇒ 字段
 * 按**字母序**输出；把 `event→task→ok→action` 的顺序写死进正则永远命中 0 行。期望值按日志的
 * 字符串化口径比较（`logging.rs` 的 `field_text` 把布尔 / 数值一并转成字符串）。
 *
 * 单一实现：`file.jsonl` 断言（[`checkFileExpectation`] 的 jsonl 分支）与 `do: waitForFile`
 * 共用这一份——两处各写一遍会在下一次改判定口径时只改到一处（REVIEW.md「同一语义两处真源」条）。
 */
export function findJsonlRecord(content, want) {
  const fields = Object.keys(want);
  const asText = (value) => (typeof value === "object" ? JSON.stringify(value) : String(value));
  for (const line of content.split("\n")) {
    if (line.trim() === "") continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue; // 非 JSONL 行（日志截断 / 空行）不参与匹配
    }
    if (typeof record !== "object" || record === null || Array.isArray(record)) continue;
    if (fields.every((field) => field in record && asText(record[field]) === asText(want[field]))) return line;
  }
  return null;
}

/** JSON 值的深度相等（`jsonlOutput` 的字段比较用）：对象比全部键、数组比全部元素、标量严格相等。
 *  不用 `JSON.stringify` 比对——键序随序列化来源变化，那样会把「值相同、键序不同」判成不等。 */
function jsonValueEquals(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => jsonValueEquals(item, b[i]));
  }
  if (isPlainTable(a) && isPlainTable(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((k) => k in b && jsonValueEquals(a[k], b[k]));
  }
  return false;
}

/** 在解析后的工具结果里找**任意层级**的一个对象，使 `want` 的每个字段都在场且值深度相等；返回命中
 *  位置的路径（`entries[2]` / `(根对象)`，供证据读），没命中返回 null。
 *
 *  为什么要下探：`vault_list` 的条目在 `entries[]` 数组里、`cli_run` 的读数在根对象上——同一个判据
 *  形态要覆盖两种位置。**字段是子集语义**：`has: { kind: directory, path: … }` 只要求这两个字段
 *  按值在场，不要求对象只有这两个字段（不把序列化形状钉进判据）。
 *
 *  `problems`（可选）：`message#json` 的二次解析在**有 `message` 的结果**上取不出可解析的 JSON 对象
 *  （不是字符串 / 里面没有平衡的花括号块 / 块不合法）时收进这里，由调用方显式 FAIL——静默跳过会让
 *  正向假红、负向恒绿（REVIEW.md「读不到当成空」条）。 */
export function findToolResultMatch(value, want, problems = null) {
  const walk = (node, at) => {
    if (Array.isArray(node)) {
      for (const [i, item] of node.entries()) {
        const hit = walk(item, `${at}[${i}]`);
        if (hit !== null) return hit;
      }
      return null;
    }
    if (isPlainTable(node)) {
      if (objectFieldsMatch(node, want, problems)) return at === "" ? "(根对象)" : at;
      for (const [k, child] of Object.entries(node)) {
        const hit = walk(child, at === "" ? k : `${at}.${k}`);
        if (hit !== null) return hit;
      }
    }
    return null;
  };
  return walk(value, "");
}

/** 内层字符串二次解析的**唯一**触发键（M784）。`has/not` 里字段名精确等于它时，把候选对象的
 *  `message`（字符串）里**每一段可解析成 JSON 对象的花括号块**取出来，按字段子集 / 深度相等匹配
 *  （任一段满足即命中；`message` 是「人话 + 固定标记 + 载荷」的一整段文本时，载荷就是其中一段）。
 *
 *  为什么需要它：`Redirect::message()` 这类工具结果把结构化载荷（`suggested_tool` / `targets` /
 *  `reason`）拼进 `message` **字符串**，字段判据（深度相等、不下探字符串）够不到，只能整段逐字钉
 *  ——那会把模型可见的文案复制进场景当第二真源（REVIEW.md「同一语义两处真源」条）。
 *
 *  为什么只认这一个精确键名：通用的 `<字段>#json` 后缀会让**任意**字符串字段变成「可解析对象」，
 *  判据语义随字段名漂移，写错一个字符还不报错。窄到一行、一个字段名，写错就是普通字段名——
 *  正向恒不命中（静态校验另见 `embeddedJsonProblem`）。普通 `message` 的逐字语义完全不变。 */
const EMBEDDED_JSON_KEY = "message#json";

/** 判据里是否带了 `message#json`（任意层级）。方向无关：`has` 与 `not` 都要过「有载体才可判」的门
 *  ——没有一条结果带 `message` 时，负向断言会在空输入上恒绿。 */
function wantsEmbeddedJson(want) {
  if (Array.isArray(want)) return want.some(wantsEmbeddedJson);
  if (!isPlainTable(want)) return false;
  return Object.keys(want).some((k) => k === EMBEDDED_JSON_KEY || wantsEmbeddedJson(want[k]));
}

/** 工具结果（任意层级）里是否**有** `message` 字段——`message#json` 的可判载体。 */
function hasMessageField(node) {
  if (Array.isArray(node)) return node.some(hasMessageField);
  if (!isPlainTable(node)) return false;
  if ("message" in node) return true;
  return Object.values(node).some(hasMessageField);
}

/** 一个对象是否满足 `want` 的全部字段（子集语义）。`message#json` 走二次解析分支：对象**没有**
 *  `message` ⇒ 非候选、不命中（子集语义：缺字段不算命中）；有但类型不对 / 里面取不出一段可解析的
 *  JSON 对象 ⇒ 记 `problems`，由调用方判 FAIL——不静默当成「不含」。 */
function objectFieldsMatch(node, want, problems) {
  return Object.keys(want).every((k) => {
    if (k !== EMBEDDED_JSON_KEY) return k in node && jsonValueEquals(node[k], want[k]);
    if (!("message" in node)) return false;
    const raw = node.message;
    if (typeof raw !== "string") {
      problems?.push(`message 不是字符串（${JSON.stringify(raw)}），无法按 message#json 解析`);
      return false;
    }
    const objects = scanEmbeddedJson(raw).objects;
    if (objects.length === 0) {
      problems?.push(`message 里没有可解析成 JSON 对象的片段（前 120 字符：${JSON.stringify(raw.slice(0, 120))}）`);
      return false;
    }
    const sub = want[k];
    if (!isPlainTable(sub) || Object.keys(sub).length === 0) {
      problems?.push("message#json 的期望值需要非空对象");
      return false;
    }
    // 期望侧只判一层：在解析出的对象上按字段子集 / 深度相等比；**任一段**内嵌对象满足即命中
    // （`message` 可能是「人话 + 标记 + 载荷」，载荷只是其中一段花括号块）。
    return objects.some((parsed) => Object.keys(sub).every((f) => f in parsed && jsonValueEquals(parsed[f], sub[f])));
  });
}

/** 取出 `message` 里的候选 JSON 对象：**单趟**扫描切成花括号平衡的区块（字符串感知），只对**最外层**
 *  区块做 `JSON.parse`，再把解析出的对象连同它的嵌套对象一起作为候选。
 *
 *  为什么只解析最外层：旧实现从每一个 `{` 重扫后缀，连续 n 个未闭合 `{` 是 O(n²)（评审 P2-1 现场：
 *  20k 个 `{` 约 430ms，而「花括号不平衡」正是本功能承诺要判红的输入）。改成「字符串 / 转义状态 +
 *  未闭合起点栈」后每个字符只看一次；解析成本是**最外层区块长度之和**（≤ 文本长度），内层对象靠
 *  `collectJsonObjects` 从外层结果里递归收集——嵌套对象的候选集合与旧实现等价，代价只有一趟遍历。
 *
 *  返回 `{ objects, parsed }`：`objects` = 候选对象（外层解析结果 + 其全部嵌套对象）；`parsed` = 实际
 *  调用 `JSON.parse` 的次数，供复杂度回归断言（连续未闭合 `{` 必须是 **0** 次、且不随 n 增长）。
 *
 *  语义边界（与「逐起点重扫」的旧实现不同，且是刻意的）：
 *  - 无配对的 `}` 忽略（栈空时不动），扫描继续向后；
 *  - 花括号不平衡的尾段不产出候选，但**前面**的完整区块照旧解析——「坏 JSON 之后继续找」；
 *  - **外层区块解析失败时不再向内找**：那一整段本身已畸形，内层碎片不可信（fail-closed，调用方按
 *    「取不出 JSON 对象」显式 FAIL）。旧实现会试内层起点，代价是 O(n²)。
 *
 *  字符串感知那一层是必须的：载荷的值里可能含 `"}"` / `"\\"`，裸数括号会把块切错。 */
export function scanEmbeddedJson(text) {
  const spans = [];
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") stack.push(i);
    else if (ch === "}") {
      if (stack.length === 0) continue; // 未配对的 `}`：不是任何区块的边界，忽略后继续扫
      const start = stack.pop();
      if (stack.length === 0) spans.push([start, i + 1]); // 只有最外层配对块进候选区
    }
  }
  const objects = [];
  let parsed = 0;
  for (const [start, end] of spans) {
    parsed += 1;
    let value;
    try {
      value = JSON.parse(text.slice(start, end));
    } catch {
      continue; // 该区块不是合法 JSON：跳过它，后面的区块照旧解析
    }
    collectJsonObjects(value, objects);
  }
  return { objects, parsed };
}

/** 把一个解析结果里**所有**对象（任意层级、数组下探）收进 `out`——嵌套 / 数组里的对象因此不必各自
 *  再 parse 一次（见 `scanEmbeddedJson` 的成本口径）。 */
function collectJsonObjects(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonObjects(item, out);
    return;
  }
  if (!isPlainTable(value)) return;
  out.push(value);
  for (const child of Object.values(value)) collectJsonObjects(child, out);
}

/**
 * 会话留存里的**工具结果**（M783）：`llm_request.request.messages[]` 中 `type: "function_call_output"`
 * 的 `output` 是**字符串化的 JSON**——`turn.rs` 把工具结果 `serde_json::to_string` 后放进该字段
 * （design §2 的 wire 形态），原文的 `"` 落到 JSONL 字节是 `\"`、原文的 `\n`（反斜杠 + n 两字符）
 * 是 `\\n`。于是工具结果在留存里是**两层 JSON**：外层是行对象（`session_open` 这类，引号不转义），
 * 内层 `output` 字符串再 parse 一次才是工具结果对象。
 *
 * 为什么需要专用入口：`file.has` / `file.count` 只认字节（手写转义写错不报错：正向恒假红、负向
 * 恒绿——M777 现场三条断言全错），`file.jsonl` 只比较**行顶层**字段（够不到 `messages[].output`）。
 *
 * 口径（窄域）：只认 `payload.kind === "llm_request"` 的行、只看其 `request.messages[]`；输出项自身
 * **不带工具名**，`tool` 经 `call_id` 配对同文件里的 `function_call.name`（同一份留存里
 * `llm_request` 的历史是累积的，同一结果会在后续多行重复出现——按 `call_id` + 原文去重）。
 *
 * **形态不对一律收进 `problems`，由调用方显式判 FAIL**：与 `findJsonlRecord` 的「坏行不参与匹配」
 * 语义相反——工具结果文件里出现坏行 / 缺 `output` / 类型错误，就是现场坏了，静默跳过会让正向
 * 假红、负向恒绿（REVIEW.md「读不到当成空」条）。
 */
export function collectToolOutputs(content, timeline = null) {
  const problems = [];
  const toolByCall = new Map();
  const raw = [];
  for (const [index, line] of content.split("\n").entries()) {
    if (line.trim() === "") continue;
    const where = `第 ${index + 1} 行`;
    let record;
    try {
      record = JSON.parse(line);
    } catch (e) {
      problems.push(`${where}不是合法 JSON（${e.message}）`);
      continue;
    }
    if (!isPlainTable(record)) {
      problems.push(`${where}不是 JSON 对象`);
      continue;
    }
    const payload = record.payload;
    if (timeline) {
      if (!isPlainTable(payload) || typeof payload.kind !== "string") problems.push(`${where}缺少事件类型`);
      else timeline.push(payload);
    }
    if (!isPlainTable(payload) || payload.kind !== "llm_request") continue;
    const messages = payload.request?.messages;
    if (!Array.isArray(messages)) {
      problems.push(`${where}是 llm_request，但 payload.request.messages 不是数组`);
      continue;
    }
    for (const [n, item] of messages.entries()) {
      const at = `messages[${n}]`;
      if (!isPlainTable(item)) {
        problems.push(`${where} ${at} 不是对象`);
        continue;
      }
      if (item.type === "function_call") {
        if (typeof item.call_id !== "string" || item.call_id === "") problems.push(`${where} ${at} 的 function_call 缺 call_id`);
        else if (typeof item.name !== "string" || item.name === "")
          problems.push(`${where} ${at} 的 function_call（${item.call_id}）缺 name`);
        else toolByCall.set(item.call_id, item.name);
      } else if (item.type === "function_call_output") {
        raw.push({ where, at, callId: item.call_id, output: item.output });
      }
    }
  }
  const outputs = [];
  const seen = new Set();
  for (const rec of raw) {
    if (typeof rec.callId !== "string" || rec.callId === "") {
      problems.push(`${rec.where} ${rec.at} 的 function_call_output 缺 call_id（无法判定工具归属）`);
      continue;
    }
    const dedupeKey = `${rec.callId}\u0000${typeof rec.output === "string" ? rec.output : ""}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    if (typeof rec.output !== "string") {
      problems.push(`${rec.where} ${rec.at} 的 function_call_output（${rec.callId}）缺 output 或不是字符串：${JSON.stringify(rec.output)}`);
      continue;
    }
    let value;
    try {
      value = JSON.parse(rec.output);
    } catch (e) {
      problems.push(`${rec.where} ${rec.at} 的 function_call_output（${rec.callId}）的 output 不是合法 JSON（${e.message}）`);
      continue;
    }
    if (!isPlainTable(value)) {
      problems.push(`${rec.where} ${rec.at} 的 function_call_output（${rec.callId}）的 output 不是 JSON 对象`);
      continue;
    }
    outputs.push({ where: rec.where, at: rec.at, callId: rec.callId, tool: toolByCall.get(rec.callId) ?? null, value });
  }
  return { outputs, problems };
}

// 仅限原件是短 Markdown、一次完整读取的脚本。普通 jsonlOutput 仍按工具和结果去重，
// 不能拿那个集合判断本次回送的顺序（被停止的响应和下一问甚至可以用同一个编号）。
function singleReadProblem(spec) {
  const opt = spec.singleRead;
  if (!isPlainTable(opt) || Object.keys(opt).some(k => !["callId", "afterAbort", "answer"].includes(k)) ||
      typeof opt.callId !== "string" || !opt.callId.trim() || typeof opt.afterAbort !== "boolean" ||
      typeof opt.answer !== "string" || !opt.answer.trim()) {
    return "singleRead 需要非空 callId、布尔 afterAbort 与非空 answer";
  }
  if (spec.tool !== "vault_read" || spec.not !== undefined || !isPlainTable(spec.has) ||
      spec.has.ok !== true || spec.has.truncated !== false || typeof spec.has.path !== "string" ||
      !/^[a-zA-Z0-9_-]+[.]md$/.test(spec.has.path)) {
    return "singleRead 只核对 vault_read 的 has: { ok: true, truncated: false, path: 夹具名.md }";
  }
  return null;
}

async function checkSingleRead(spec, timeline, outputs) {
  const reject = reason => ({ ok: false, reason: `（${reason}）` });
  const problem = singleReadProblem(spec);
  if (problem) return reject(problem);
  const { callId, afterAbort, answer } = spec.singleRead;
  // 只按请求/响应和中断边界核对，跳过无关的日志旁注。此形状不适用于一般多轮会话。
  const kinds = ["session_open", "llm_request", "llm_response", "turn_aborted"];
  const turns = timeline.filter(p => kinds.includes(p.kind));
  const expected = ["session_open", ...(afterAbort ? ["llm_request", "llm_response", "turn_aborted"] : []),
    "llm_request", "llm_response", "llm_request", "llm_response"];
  if (!jsonValueEquals(turns.map(p => p.kind), expected)) return reject("读取与中断、请求或回答的先后次序不符");
  const [response, request, reply] = turns.slice(-3);
  if (reply.text !== answer || (reply.tool_calls !== undefined && !jsonValueEquals(reply.tool_calls, []))) {
    return reject("读取后不是预期的最终回答");
  }
  const toolItems = p => p.request.messages.filter(m => ["function_call", "function_call_output"].includes(m.type));
  if (turns.some(p => p.kind === "llm_request" && p !== request && toolItems(p).length)) {
    return reject("工具项出现在读取前或被取消的轮次");
  }
  const items = toolItems(request);
  const [call, output] = items;
  if (!Array.isArray(response.tool_calls) || response.tool_calls.length !== 1 || items.length !== 2 ||
      call.type !== "function_call" || output.type !== "function_call_output" || output.call_id !== callId ||
      outputs.length !== 1 || outputs[0].callId !== callId) return reject("读取调用与回送未按序唯一配对");
  const declared = response.tool_calls[0];
  const correctCall = c => {
    if (c?.name !== spec.tool || typeof c.arguments !== "string") return false;
    try {
      return jsonValueEquals(JSON.parse(c.arguments), { path: spec.has.path });
    } catch {
      return false;
    }
  };
  if (declared?.id !== callId || call.call_id !== callId || !correctCall(declared) || !correctCall(call)) {
    return reject("模型请求的读取与回送中的工具、编号或参数不符");
  }
  // 期望来自仓内原件，绝不能读可能已经被改写的运行库，或从实际工具结果生成期望。
  let source;
  try {
    source = await readFile(resolveFixtureEntry(spec.has.path).source, "utf8");
  } catch {
    return reject("无法确认读取夹具原件");
  }
  const lines = source.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const width = String(lines.length).length;
  const content = lines.map((line, i) => String(i + 1).padStart(width) + "→" + line).join("\n");
  const value = outputs[0].value;
  if (!objectFieldsMatch(value, spec.has) || value.from_line !== 1 || value.to_line !== lines.length ||
      value.total_lines !== lines.length || value.content !== content) return reject("读取失败或回送的路径、范围、全文与原件不符");
  return { ok: true, detail: `${spec.tool}(${callId}) 在本轮最终回答前回送完整的 ${lines.length} 行` };
}

/** `message#json` 期望值的静态检查（M784）：任意层级的 `message#json` 都必须是**非空对象**（要匹配
 *  的字段表）。返回第一个不合规的字段路径（null = 通过）——值写成数组 / 标量 / null 时，运行期
 *  恒不命中：正向假红、负向恒绿。 */
function embeddedJsonProblem(value, at = "") {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const bad = embeddedJsonProblem(item, `${at}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (!isPlainTable(value)) return null;
  for (const [k, v] of Object.entries(value)) {
    const here = at === "" ? k : `${at}.${k}`;
    if (k === EMBEDDED_JSON_KEY) {
      if (!isPlainTable(v) || Object.keys(v).length === 0) return here;
      continue;
    }
    const bad = embeddedJsonProblem(v, here);
    if (bad) return bad;
  }
  return null;
}

/** `jsonlOutput.has/not` 的期望值形状检查：只收标量 / 非空数组 / 非空对象（逐层同规则），返回第一个
 *  不合规的字段路径（null = 通过）。`null`（YAML 空值）与空容器只可能出自写错，而它们会让判据
 *  恒不命中 / 恒成立——这条是「写错即静默」的静态防线（与 `file.jsonl` 的标量口径同源）。 */
function jsonlOutputShapeProblem(value, at = "") {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return null;
  const here = at === "" ? "(根)" : at;
  if (Array.isArray(value)) {
    if (value.length === 0) return here;
    for (const [i, item] of value.entries()) {
      const bad = jsonlOutputShapeProblem(item, `${at}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (isPlainTable(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return here;
    for (const k of keys) {
      const bad = jsonlOutputShapeProblem(value[k], at === "" ? k : `${at}.${k}`);
      if (bad) return bad;
    }
    return null;
  }
  return here;
}

/** 一处文本里 `pattern` 出现的次数（M507 的 chord `verify` 用）。**与 `matcher` 同一口径**：
 *  裸串按子串计、`/.../ `按正则计（这里按全局匹配计次数；`matcher` 只判有无，故两处口径同源）。
 *  空 pattern 一律 0 次（`--check` 已挡非空，这里是兜底）。 */
function countOccurrences(value, pattern) {
  const s = String(value ?? "");
  if (pattern instanceof RegExp) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    return (s.match(new RegExp(pattern.source, flags)) ?? []).length;
  }
  const p = String(pattern);
  const parsed = parsePatternString(p);
  if (parsed.kind === "error") throw new Error(`判据 ${JSON.stringify(p)} 无法解析：${parsed.reason}`);
  if (parsed.kind === "regex") {
    return (s.match(new RegExp(parsed.source, `${parsed.flags}g`)) ?? []).length;
  }
  return p ? s.split(p).length - 1 : 0;
}

/** `file.count` / `waitForFile.count` 的唯一判定：`pattern` 在**整篇内容**里出现的次数。
 *
 *  口径与 `has` 同源（`countOccurrences` 与 `matcher` 同一套解析：裸串按子串、`/…/` 按正则且恒带
 *  `m`，`^` / `$` 仍是行锚）。因此 JSONL 一行一事件时与「按行计数」同值；跨行正则（`\s` / `[^…]`
 *  这类能吃掉换行的）只有整篇口径才数得到；一行里出现多次算多次；`exact: 0` 等价于「全文一次都没
 *  出现」。
 *
 *  为什么不是按行计数：旧实现是 `content.split("\n").filter((line) => m.test(line)).length`——
 *  跨行判据在任何单行上都不成立，计数恒为 0。2026-12-29 真机 r2：1340 / 1341 / 1343 的被拒记录
 *  （pretty JSON 里的 `failure` 对象）因此在「等第 N 条被拒记录落记录」上超时（读数 count=0），
 *  而同一份状态文件上的 `has` 变体（1338）成立。README 的 `count` 条按「计数」描述（一次误路由
 *  让计数变 2），没有按行口径。
 *
 *  两处共用这一份——REVIEW.md「同一语义两处真源」条。 */
function countContentMatches(content, pattern) {
  return countOccurrences(content, pattern);
}

async function sha256(file) {
  return createHash("sha256").update(await readFile(file)).digest("hex").slice(0, 12);
}

/** 文件断言路径：`env:` 前缀指隔离配置目录，绝对路径原样，其余相对验收 vault。 */
function resolveSpecPath(p) {
  if (p.startsWith("env:")) return path.join(envHome(), "lumir", p.slice(4));
  return path.isAbsolute(p) ? p : path.join(vaultDir(), p);
}

/**
 * file 断言的路径解析：字面路径直接用；含 `*` 时按 glob 取**匹配文件里 mtime 最新的那一份**。
 *
 * 为什么需要它：诊断日志按 UTC 日期命名（`<config>/logs/YYYY-MM-DD.jsonl`），而验收环境
 * 的 `env/` 目录跨天复用（`envHome()` 不带日期）——写死日期的断言会在之后每一天读到**上次
 * run 留下的旧文件**，其余内容照样命中，于是断言永久空过（假绿）；换台机器又因文件不存在
 * 直接 FAIL。glob 取最新一份让断言始终对着「这次 run 刚落的那份」。
 *
 * `*` 可出现在**目录段**（M433：会话留存按 vault 分目录后，「sessions 下再带一层 vault 目录」
 * 的两层 glob 是常态）：逐段展开、逐段匹配。任一段不存在 ⇒ 返回**未展开的原路径**，
 * 让 fileInfo 走「不存在」分支（报错信息仍是原路径；`exists: false` 类断言据此成立）。
 */
async function resolveSpecFile(p) {
  if (!p.includes("*")) return resolveSpecPath(p);
  const full = resolveSpecPath(p);
  const hits = await globFiles(full);
  const found = await Promise.all(hits.map(async (file) => ({ file, info: await fileInfo(file) })));
  found.sort((a, b) => (b.info?.mtimeMs ?? 0) - (a.info?.mtimeMs ?? 0));
  return found[0]?.file ?? full;
}

/**
 * 逐段 glob（绝对路径形态）：`*` 段按目录名匹配展开，其余段原样下探；只回**文件**匹配
 * （目录条目不算命中——`.jsonl` 类断言不该被同名目录骗过）。
 */
async function globFiles(full) {
  const segments = full.split(path.sep).filter((s) => s.length > 0);
  let paths = [path.sep];
  for (const segment of segments) {
    const next = [];
    if (!segment.includes("*")) {
      for (const dir of paths) next.push(path.join(dir, segment));
    } else {
      const re = new RegExp(
        `^${segment.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
      );
      for (const dir of paths) {
        let names;
        try {
          names = await readdir(dir);
        } catch {
          continue; // 该目录不存在：这一支不再下探
        }
        for (const name of names) if (re.test(name)) next.push(path.join(dir, name));
      }
    }
    paths = next;
    if (paths.length === 0) break;
  }
  const out = [];
  for (const candidate of paths) {
    const info = await fileInfo(candidate);
    if (info && !info.isDir) out.push(candidate);
  }
  return out;
}

/**
 * vault 类动作认识的键（finding-727 P3-1）：动作对不认识的键**报错**，不静默忽略——写错键名
 * （如把 `vault` 写在 `vaultRm` 上）原本会静默落回主 vault，场景作者却以为写进了第二 vault。
 * 静态 `--check` 与运行期共用本表。
 */
const VAULT_ACTION_KEYS = {
  vaultWrite: new Set(["name", "do", "expect", "file", "content", "vault"]),
  vaultAppend: new Set(["name", "do", "expect", "file", "content", "vault"]),
  vaultSparse: new Set(["name", "do", "expect", "file", "size", "vault"]),
  vaultRm: new Set(["name", "do", "expect", "file", "files", "recursive"]),
};

function vaultActionUnknownKeys(step) {
  const allowed = VAULT_ACTION_KEYS[step?.do];
  if (!allowed) return [];
  return Object.keys(step).filter((key) => !allowed.has(key));
}

function vaultActionUnknownKeysProblem(step) {
  const unknown = vaultActionUnknownKeys(step);
  if (unknown.length === 0) return null;
  return `do=${step.do} 不认识的键 ${unknown.join(", ")}（允许：${[...VAULT_ACTION_KEYS[step.do]].join(" / ")}）`;
}


/**
 * 读系统剪贴板（M244）：**只有这一条固定命令**——套件刻意不引入通用 shell 通道
 *（套件刻意不引入通用 shell 通道），这里要的只是一个可断言的读数出口。
 * 返回值区分「读到空串」与「读失败」：后者由调用方一律判 FAIL，不许当成空。
 *
 * **行尾归一（M277 补，实测踩到）**：AppleScript 把粘贴板的文本强制按**经典 Mac 行尾**（CR）
 * 返回——`osascript -e 'the clipboard'` 读一份用 `\n` 写进去的多行文本，拿回来的是 `\r` 分隔的。
 * 不归一的话，多行内容的 `clipboard: { exact }` 断言**必然**假红（app 侧写的是 LF）。因此这里把
 * CRLF / CR 统一成 LF，再去掉 AppleScript 附加的那一个尾换行。单行内容（如场景 47 的完整路径）
 * 不受影响；归一不改变「读到空串 vs 读失败」的区分，也不吞内容差异。
 */
function readClipboard() {
  try {
    const out = execFileSync("/usr/bin/osascript", ["-e", "the clipboard"], { encoding: "utf8" });
    const normalized = out.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    return { ok: true, text: normalized.replace(/\n$/, "") };
  } catch (e) {
    return { ok: false, text: "", error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 把一张 png 文件**置入系统剪贴板**（M416，change paste-clipboard-image 的真机验收）。
 *
 * 与 `readClipboard` 同一条纪律：**只有这一条固定命令**，不接受通用 shell 通道。`«class PNGf»`
 * 是 AppleScript 的标准图形类型——osascript 读文件进粘贴板后，pasteboard 上同时有 `public.png`
 * 与 `public.tiff`，正是系统截图进剪贴板时的形态（M415 探针实测），因此后续的
 * 「右键 → Paste」走的是与真实用户同一段 WebKit 归一化链路。
 *
 * 失败即抛错（`osascript` 非零退出）——不许把「没置上」当成「置上了」。
 */
function setClipboardImage(file) {
  execFileSync("/usr/bin/osascript", [
    "-e",
    `set the clipboard to (read (POSIX file "${file}") as «class PNGf»)`,
  ]);
}

/** 把**纯文本**置入系统剪贴板（M416 的场景 S3：文本粘贴回归）。同样是固定命令，不接受
 *  通用 shell 通道——`text` 经 `osascript` 的字符串字面量传入，引号与反斜杠做转义。 */
function setClipboardText(text) {
  const literal = `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  execFileSync("/usr/bin/osascript", ["-e", `set the clipboard to ${literal}`]);
}

/**
 * 坐标点击 + 有界重试——**只重试「动作未发送」那一族**。
 *
 * 判据是套件既有的 harness-agnostic 族 [`isStaleIndexError`]（要求错误文本同时给出「AX target
 * index」与 `no action was sent` 两段）：只有能证明动作**没发出去**的错误才重读再点；其余错误
 * （含驱动侧的瞬时观察错误、通用错误）原样上抛——已投递的点击重放一次就是双击，会伪装成产品缺陷。
 *
 * 该族只对**索引点击**成立；本函数的三个调用点（`click` 非左键、clickEditor 非 real、
 * clickInNode）都是坐标点击，产不出这一族，因此实际不会命中重试。重试循环保留为「未投递」族的
 * 单一出口（M135 曾对任何错误盲重试）。坐标越界这类坐标点击错误现在原样判 FAIL（收窄前是静默
 * 自愈），不应靠伪造索引措辞去蹭这一族。
 */
export async function clickWithRetry(cu, pid, x, y, { retries = 3, count, button, sleepFn = sleep } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      return await cu.click(pid, { x, y, count, ...(button ? { button } : {}) });
    } catch (e) {
      if (!isStaleIndexError(e)) throw e;
      lastErr = e;
      await cu.state(pid, { mode: "full" });
      await sleepFn(400);
    }
  }
  throw lastErr;
}

/**
 * 真实正文单击的坐标换算（M678；M762 把偏移量的单位定成**窗口局部点**）：
 * `focusWindow click` 与 `clickEditor real` 共用的**唯一**一份。
 *
 * 三个坐标空间在一处换算：AXTextArea 的 bbox 是 mode=full 快照的**截图像素**；`dx` / `dy` 是
 * **窗口局部点**（与 `drag {x,y}` / mode=ax 的 bbox 同一空间）；两者相加之前先
 * 把 bbox 折成点（`窗口宽 ÷ 截图宽`），最后加窗口原点 = Quartz 屏幕点
 * （`injectClickWithClickState` 的口径）。
 *
 * **为什么偏移量不能是截图像素**（M762 的现场）：截图是窗口的等比缩放，它的密度由上游决定
 * （KimiCU 0.6.8 把长边 1152 → 2048，0.96 → 1.707 像素/点）。偏移量的语义是「离编辑器左缘多远」，
 * 属物理量 ⇒ 必须用点。M761 之前用截图像素时，同一份标定在两次上游版本之间换了物理落点（53 的
 * `dx=110` 从 114.6pt 缩到 64.4pt，落点左移 50.2pt）。截图尺寸与窗口尺寸仍从**同一份**快照现取
 * （不同快照之间的缩放比会变，混用会让点击落到别处，见 README「已知边界」的 doubleClick 条）。
 * 窗口矩形来自 header 的 `captured_bounds`（mode=full）或 `window_bounds`（mode=ax）——两者都是
 * 屏幕点上的同一件事，见 `ax.mjs` 的 `windowBounds`。
 *
 * 返回 `shotPoint`（截图像素，证据行用：与截图上的落点同一空间）、`local`（窗口局部点）、
 * `point`（Quartz 屏幕点）。
 *
 * 读不到编辑器 bbox = 文档没开（或快照退化）——这是场景/状态问题，普通 Error；
 * 读不到窗口矩形 / 截图尺寸 = 快照退化——环境问题，InfraError（整场 INVALID）。
 */
export function contentClickGeometry({ textarea, bounds, shot, dx = CONTENT_FOCUS_DX, dy = CONTENT_FOCUS_DY, label = "正文单击" }) {
  const origin = editorOriginPt({ textarea, bounds, shot, label });
  const local = { x: origin.x + dx, y: origin.y + dy };
  return {
    shotPoint: { x: local.x * (shot.w / bounds.w), y: local.y * (shot.h / bounds.h) },
    local,
    point: { x: bounds.x + local.x, y: bounds.y + local.y },
    bounds,
    shot,
  };
}

/**
 * 编辑器 AXTextArea 左上角的**窗口局部点**（mode=full 快照的 bbox 是截图像素，按同一份 header 折回点）。
 * `clickEditor` / `focusWindow click` / `pointer` 的落点（经 `contentClickGeometry`）与
 * `pixel.origin: editor` 的采样点都从这里取原点——同一个「相对编辑器」的坐标基准只有这一份，
 * 场景里点击与像素校验写同一组偏移即可，重标定只改一处（场景 1380，评审 r1 P3-1）。
 * 读不到编辑器 bbox = 文档没开（或快照退化），普通 Error；读不到窗口矩形 / 截图尺寸 = 快照退化，InfraError。
 */
export function editorOriginPt({ textarea, bounds, shot, label = "正文单击" }) {
  if (!textarea?.bbox) {
    throw new Error(
      `${label}：AX 快照里没有带 bbox 的 AXTextArea（文档未打开 / modal 打开期间 / 快照退化），` +
        "算不出正文落点——本动作点的是编辑器正文，不是标题栏",
    );
  }
  if (!bounds || !shot) {
    throw new InfraError(
      `${label}：读不到窗口矩形（header 的 captured_bounds / window_bounds）或截图尺寸，算不出落点（快照退化）`,
    );
  }
  return { x: textarea.bbox.x * (bounds.w / shot.w), y: textarea.bbox.y * (bounds.h / shot.h) };
}

/**
 * 一次真实正文单击（M678）：拿前台 → 取几何 → swift + CGEvent mode 1 左键单击。
 * `focusWindow click` 与 `clickEditor real` 都走这一条，**没有任何标题栏分支**——别再引回来：
 * 标题栏是 `data-tauri-drag-region="deep"` 拖拽区，真实单击会让 webview 失焦（M670）。
 *
 * 前台是硬前提（真鼠标事件落在该点最上层那扇窗上），拿不到抛 InfraError（环境项）。
 * 单击本身不写文档；它会移动光标 / 可能撤下编辑器里的瞬时态（渲染块源码态、选区浮钮）——
 * 需要这类状态的场景应在手势之后重建，别把它当前的副作用当无副作用（README 动作表）。
 */
async function realContentClick(cu, p, { dx = CONTENT_FOCUS_DX, dy = CONTENT_FOCUS_DY, label = "正文单击", foregroundRetries = 2 } = {}) {
  const fg = await tryForeground(cu, p, { retries: foregroundRetries });
  if (!fg.frontmost) {
    throw new InfraError(
      `${label} 需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：真鼠标事件落在最上层那扇窗上。` +
        `激活尝试：${foregroundWhy(fg)}`,
    );
  }
  const ax = await readAx(cu, p, { mode: "full" });
  const geometry = contentClickGeometry({
    textarea: ax.textarea,
    bounds: windowBounds(ax.text),
    shot: screenshotSize(ax.text),
    dx,
    dy,
    label,
  });
  const out = await injectClickWithClickState(p, geometry.point, { mode: 1 });
  return { ...geometry, out, fg };
}

/**
 * 建立「窗口是 key window + webview 拿到焦点 + 编辑器拿到 DOM 焦点」的正文单击手势（M678）。
 *
 * 判定（MUST 同时成立）：
 *   1. 真实单击落在**编辑器正文**里（不是标题栏拖拽区——M670 的根因）；
 *   2. 单击后 AX 里**恰有一个** focused 节点，且它就是编辑器的 `AXTextArea`（`isEditor`）——
 *      role 级判定不够：composer 也是 `AXTextArea`，「焦点还留在 composer」会假绿；
 *   3. app 的 `AXFocusedWindow` 就是本套件的主窗口且**读数严格为 true** = 窗口是 key：
 *      DOM 焦点可以留在非 key 窗口上，第 2 条证明不了「窗口是 key」。**别改用窗口自己的
 *      `AXFocused`**——该属性在本 app 上恒 false（M678 首轮 224/228 的 INVALID 现场）。
 *      `false`（确定不是主窗口）、`unknown`（AX 读取失败）、读数缺失一律**判未建立**——
 *      把不可读当通过就是 REVIEW.md「读不到当成空」的假绿形态（r1 评审 P1-1）；
 *   4. 建立不起来就**再点一次**（第一次可能被窗口激活吃掉，M667），上限 `attempts`；
 *   5. 耗尽仍不成立 → InfraError（本场读数不算数）：此时后续 hover / 键盘注入都不可信，
 *      继续跑只会产出与产品缺陷无法区分的假红 / 假绿。
 *
 * 为什么必须自校验：上一版「单击标题栏」的失败形态是**静默**的——点击"成功"、窗口看起来也在
 * 前台，但 webview 失去焦点，之后整页 mouseMoved 停投、`:hover` 不更新、键盘注入整批不可靠
 * （222 长期红的直接原因）。没有这条校验，动作本身只能证明「点了一下」。
 *
 * 依赖注入（`clickOnce` / `readFocus` / `readKeyWindow` / `sleepFn`）只为套件自测能在不起真机的
 * 情况下驱动「重试 + 判据翻面」——判定逻辑不依赖 KimiCU。
 */
export async function establishEditorFocus({
  clickOnce,
  readFocus,
  readKeyWindow = null,
  attempts = CONTENT_FOCUS_ATTEMPTS,
  rereadMs = CONTENT_FOCUS_REREAD_MS,
  sleepFn = sleep,
  label = "focusWindow.click",
}) {
  const tries = [];
  const readOnce = async (attempt, click) => {
    const reading = await readFocus();
    // key window（M678）：编辑器焦点证明不了「窗口是 key」，所以再读一次 app 的 AXFocusedWindow
    // （**不是**窗口自己的 AXFocused——那个属性在本 app 上恒 false，见 `readKeyWindowState`）。
    // 未给 reader / 读数为 null（unknown / 读取失败）不在这里归一成可通过——判据要求严格 true。
    const key = readKeyWindow ? await readKeyWindow() : null;
    const entry = { attempt, click, reading, key };
    tries.push(entry);
    return entry;
  };
  // 两条判据必须同时为真（r1 评审 P1-1）：`focused` 严格 `=== true`——false / null（unknown /
  // 读不到）/ 缺失 reader 一律判未建立。旧写法 `!== false` 会让 key-window 通道失效时静默退化成
  // 单判据（REVIEW.md「读不到当成空」的假绿形态），重试也不触发。
  const established = (entry) => entry.reading.isEditor && entry.key?.focused === true;

  for (let i = 1; i <= attempts; i++) {
    const click = await clickOnce(i);
    const first = await readOnce(i, click);
    if (established(first)) return { attempt: i, reading: first.reading, key: first.key, tries };
    // focused 标记可能滞后于 DOM 焦点：每轮补一次复读再判定（不把「读早了」当成「没建立」）。
    await sleepFn(rereadMs);
    const second = await readOnce(i, click);
    if (established(second)) return { attempt: i, reading: second.reading, key: second.key, tries };
  }
  const last = tries.at(-1) ?? { reading: { count: 0, roles: [] }, key: null };
  // 三种失败形态分开写：确定不是主窗口 / 读数不可用 / 根本没给 reader——环境归因不能混。
  const keyNote =
    last.key?.focused === false
      ? "窗口 AXfocusedWindow=false（AX 读到了聚焦窗口，但不是主窗口）"
      : last.key?.focused === true
        ? "窗口 AXfocusedWindow=true（key 成立，但编辑器焦点未建立）"
        : last.key
          ? "窗口 AXfocusedWindow=unknown（AX 读数不可用 / 主窗不可判定，不得当成通过）"
          : "窗口 AXfocusedWindow=未读（没有提供 key 读数通道，不得当成通过）";
  throw new InfraError(
    `${label}：真实正文单击 ${attempts} 次仍未建立「key window + 编辑器焦点」` +
      `（最后一次 focused=${last.reading.roles.join(",") || "无"}，共 ${last.reading.count} 个节点；${keyNote}）。` +
      // 原始读数必须带出来（M761 真机实证）：`ax-key-window.swift` 打的是
      // `focusedWindow=false … main=<主窗> focused=<聚焦窗> windows=…`。M761 时代判据还是
      // `AXWindows[0]`，只写 false 时无法区分「焦点真在别处」与「多了一扇窗把索引假设打翻」；
      // M762 起选窗按 `AXSubrole == AXStandardWindow`（探针自己带出两边窗口的身份），读数里
      // 直接能看出是哪扇窗、场上几扇。
      `原始读数：${last.key?.raw ?? "无"}。` +
      "这个状态下的后续 hover 与键盘注入都不可信——本次运行该场景读数不算数（环境项，非产品缺陷）；" +
      "先把前台让给 Lumir 再复跑。",
  );
}


/** 可读的原生输入框角色（WKWebView 的 `<input>` 在 AX 里落成这几类）。
 *  `AXComboBox` 是 ARIA 组合框（`<input role="combobox">`，change list-filter 的筛选输入框）——
 *  它是真正的可编辑文本宿主，键盘落进去的字在 AXValue 里。M199 实测：漏了它时 `keys` 的回读盯在
 *  节点的 label（"筛选"）上、永远判「未落地」，而注入其实部分落地并逐次拼接（实测值 "banbab" =
 *  三次注入的残段累积）——正是 README「历史教训（别再回到旧口径）」那类假绿/脏文本形态。 */
const TEXT_FIELD_ROLES = new Set(["AXTextField", "AXSearchField", "AXSecureTextField", "AXComboBox"]);

/** 单个可打印字符（ASCII 可打印段，含空格）：keys 动作里只有这种键名有唯一的文本语义。
 *  空格（`\x20`）也计入——它插入的就是一个空格字符，`keys: [" ", …]` 因此同样走回读通道
 *  （M455：场景 144 键入 `alpha beta gamma` 需要它；`lib/cu.mjs` 的 `keyDsl` 把 `" "` 译为
 *  键名 `space`）。 */
const PRINTABLE_KEY_RE = /^[\x20-\x7e]$/;

/** `do: keys` 的注入通道（M767）。缺省（不写 `channel`）= KimiCU `press_key`，行为一字不变；
 *  `cgevent` = 真键盘事件（`lib/cgevent-key.swift --key`，keycode + flags）。
 *
 *  为什么需要它：KimiCU 0.6.8 的 `press_key` 在文本控件上把 `ctrl+a` / `cmd+a` 特判成 AX「全选」
 *  兼容路径、**零键盘事件**，应用自己的键位层命中不到 `Ctrl-a`——「应用处理了 ⌃A」这类判据在
 *  那条通道上根本不可验（M766 探针：`.local/reports/ctrl-a-channel-oct28/README.md`）。
 *
 *  **通道只作用于 chord 键**（规格里带 `+` 的，如 `ctrl+a`）；同一行里的普通字符仍走 KimiCU
 *  ——探针 A1/C1 证明普通字符与 ⌃B 没有这条兼容路径，而 keycode 按物理布局映射，把任意可打印
 *  字符也搬过来只会引入键盘布局依赖。这个语义由 `keyChannel` 一处判定，`keys` 分支与静态校验
 *  共用（REVIEW.md「同一语义两处真源」条）。 */
export const KEY_CHANNELS = new Set(["cgevent"]);

/**
 * 某个键在这条 step 上该走哪个通道：`<驱动标签>` | `cgevent`。
 *
 * **驱动标签由调用方给**（`CuClient.driverLabel`，取自 MCP `initialize` 的 `serverInfo.name`）：
 * 按键注入走的是当前驱动，早先这里硬编码某个 harness 的名字，换驱动后证据与报错会误报通道
 * （2026-12-06，change harness-agnostic-driver-dec06 收尾）。
 *
 *
 *  未知的 `channel` 值在**运行期**也抛错（不只在 `--check`）：真机跑批不重跑 `checkScenario`，
 *  静默退回驱动通道会让「场景以为在验真键盘事件、实际验的是全选兼容路径」——正是 M766 的假红 /
 *  假绿形态（README「拼错即静默不生效」口径）。 */
export function keyChannel(step, key, driverLabel = "driver") {
  if (step.channel === undefined) return driverLabel;
  if (!KEY_CHANNELS.has(step.channel))
    throw new Error(
      `do=${step.do} 的 channel 只支持 ${[...KEY_CHANNELS].join(" / ")}（真键盘事件通道），实际 ` +
        `${JSON.stringify(step.channel)}——不静默退回驱动 press_key`,
    );
  // chord（含 +）走 cgevent；**非打印控制键白名单**（escape / tab / return / 方向 / 删除 …）
  // 只在 `do: key` 单数形态放行（M885 的 Esc 丢键实证），`do: keys` 列表里的命名控制键仍走
  // KimiCU——既有 100 等场景的「chord 走真键盘、同一行普通键 / return 走 KimiCU」逐键分工保持
  // 不变。可打印命名键（space / minus / comma …）MUST NOT 放行：它们是普通字符的另一种拼写，
  // 走 CGEvent 会引入物理 keycode 的布局依赖（K3 r3 P2-1）。放行集合见 drive.mjs 的
  // `NAMED_CONTROL_KEYS` / `isNamedKeySpec`。
  const singleNamed = step.do === "key" && isNamedKeySpec(key);
  return isChordSpec(key) || singleNamed ? "cgevent" : driverLabel;
}

/** 一步的 `channel` 形态问题（M767；M768 扩到 `do: key`）：合法返回 `null`，否则返回问题串。
 *
 *  `--check`（{@link checkScenario}）与运行期的入口守卫共用这一份——静态层挡过的形态在真机跑批里
 *  必须同样判红（run.mjs 的正常路径不重跑 `checkScenario`），两处各写一遍判定就会在下一次改口径时
 *  只改到一处（REVIEW.md「同一语义两处真源」条）。
 *
 *  **`do: key` 单数多一条判据**：`keys` 里 chord 与普通字符可以共存（通道只接 chord 那一半；
 *  列表里的命名控制键仍走 KimiCU，保持既有逐键分工），而单数步只有一个键——它既不是 chord 也不是
 *  非打印控制键时通道无事可做、运行期会退回 KimiCU，与「以为在验应用自己的键位」正好相反，故按
 *  静默失效挡掉。
 */
export function channelSpecProblem(step) {
  if (step.channel === undefined) return null;
  // typeInNode 的显式 Unicode 通道也接受静态 region（885）；其余 channel 仍只服务键位动作。
  if (step.do === "typeInNode" && step.channel === "cgevent") return null;
  const doName = `do=${step.do}`;
  if (step.do !== "keys" && step.do !== "key")
    return `channel 参数只属于 do=keys / do=key（真键盘事件通道），当前 do=${step.do}`;
  if (!KEY_CHANNELS.has(step.channel))
    return (
      `${doName} 的 channel 只支持 ${[...KEY_CHANNELS].map((c) => JSON.stringify(c)).join(" / ")}` +
      `（真键盘事件，keycode+flags），实际 ${JSON.stringify(step.channel)}`
    );
  const list =
    step.do === "keys" ? (Array.isArray(step.keys) ? step.keys : []) : typeof step.key === "string" ? [step.key] : [];
  const routable = list.filter(
    (k) => isChordSpec(k) || (step.do === "key" && isNamedKeySpec(k)),
  );
  if (routable.length === 0)
    return (
      `${doName} 写了 channel: ${JSON.stringify(step.channel)}，但 ` +
      (step.do === "keys" ? "keys 里没有 chord（含 + 的键）" : `key「${step.key}」不是 chord（含 + 的键）或非打印控制键（escape / tab / return …）`) +
      "——通道不会生效（普通键仍走驱动 press_key）"
    );
  for (const k of routable) {
    try {
      parseChordSpec(k);
    } catch (e) {
      return `${doName} 的 channel: ${JSON.stringify(step.channel)} 无法投递「${k}」：${e.message}`;
    }
  }
  return null;
}

/** cgevent 通道的前台硬前提（M767）：HID tap 的键盘事件投给**前台** app，不按 pid 寻址。
 *
 *  Lumir 不在前台时 chord 会投给别的 app（等于把 ⌃A 打进用户正在用的窗口），而场景断言只会莫名
 *  其妙地红；读不到前台（lsappinfo 失败）同样不算通过（REVIEW.md「读不到当成空」条）。两类都按
 *  环境项 `InfraError` 报——`noteIfFocusLost` 已经在键盘动作前尽力抢过一次前台。
 *  `do: keys` 与 `do: key` 共用这一份判定（M768 起）。 */
function requireFrontmostForChords(pid, chords, readFrontmost = frontmostPid) {
  const front = readFrontmost();
  if (front === pid) return;
  throw new InfraError(
    `cgevent 通道要求 Lumir 在前台（HID tap 的键盘事件投给前台 app，不按 pid 寻址）：` +
      `当前前台 = ${front === null ? "读不到（lsappinfo 失败）" : front}，Lumir pid = ${pid}；` +
      `拒绝投递 chord ${JSON.stringify(chords)}——真键位事件落进别的 app 是不可逆副作用。` +
      "先把前台让给 Lumir（focusWindow）再跑本步。",
  );
}

/** `do: settle` 的等待上限（M249）。15s 是「两次一致」的宽裕上界（每拍 `SETTLE_SAMPLE_MS`），同时给
 *  「界面一直不收敛」这种异常收一个可预期的代价——到点走兜底，不无限等。 */
const SETTLE_TIMEOUT_MS = 15_000;

/** AX 文本里的**状态标记**（不是节点的可读名）：`parseNodes` 的 label 取第一段括号文本，
 *  没有真 label 的节点（AXTextArea / AXStaticText）会把行尾的 `(focused)` / `(disabled)`
 *  抓成 label。拿它当身份会让「注入前 focused、注入后失焦」被误判成两个不同节点。 */
const AX_STATE_MARKERS = new Set(["focused", "disabled"]);

/** 回读目标的**稳定名**：label / help / title 里第一个非空、不是状态标记、且不等于当前值的字段。
 *
 *  `= "…"` 形态的文本节点把当前文本也渲染在 title 位上（AXTextArea 的正文、AXTextField 的
 *  值），拿它当身份会随键入变化——回读按身份重解析时必然落空。value 本身显式排除；三者都没有
 *  时返回 null，身份只剩 role + 同身份节点里的序号（编辑器 / composer 就是这种形态）。 */
function keysTargetName(node) {
  for (const candidate of [node.label, node.help, node.title]) {
    if (typeof candidate !== "string" || candidate.length === 0) continue;
    if (candidate === node.value || AX_STATE_MARKERS.has(candidate)) continue;
    return candidate;
  }
  return null;
}

function keysTargetKind(node) {
  if (node.role === "AXTextArea") return "editor";
  if (TEXT_FIELD_ROLES.has(node.role)) return "input";
  return node.role;
}

function keysTargetValue(node, kind) {
  if (kind === "editor" || kind === "input") return node.value ?? "";
  // 焦点在非文本节点上（按钮 / toast 动作条 / 面板）：键盘落在它身上，注入进不了任何文档文本。
  // 把它自己也当回读目标，才能把这种情况如实判成「按键未落地」而不是盯错编辑器。
  return node.title ?? node.label ?? node.value ?? "";
}

/**
 * keys 动作的回读目标——「键盘往哪儿落」必须可证，否则回读会盯错节点：
 *   1. AX 快照里标了 `(focused)` 的节点（键盘注入就落在它身上）；
 *   2. 没有 focused 标记时退到「可读的文本目标」：编辑器（AXTextArea.value）优先，
 *      其次第一个有可读 value 的原生输入框（WKWebView 的 `<input>`）。
 * 三者都不存在 → 返回 null（该步无可回读目标，保持盲发口径）。
 *
 * 返回的 `identity` 是**注入前**捕获的节点身份（role + 稳定名 + 同身份节点里的序号）；
 * 注入后的复读走 {@link resolveKeysTarget}，不重新按 `focused` 选节点——WKWebView 会把
 * ARIA combobox 的 `aria-activedescendant` 候选行标成 `(focused)`，而键盘落点仍是输入框
 * （230d 现场：combobox 的 Value 已完整落地成 `qo-dir`，focused 却在候选 AXStaticText 上，
 * 旧口径因此判「回读目标变了」，把一次成功输入报成动作失败）。
 */
export function keysTarget(ax) {
  const node =
    ax.nodes.find((n) => n.focused) ??
    ax.textarea ??
    ax.nodes.find((n) => TEXT_FIELD_ROLES.has(n.role) && typeof n.value === "string");
  if (!node) return null;
  const kind = keysTargetKind(node);
  const name = keysTargetName(node);
  // 序号只在「role + 稳定名」相同的节点之间数：编辑器与 composer 都是 AXTextArea、往往都没有
  // 可读名，序号是唯一能分开它们的信息（与旧口径一样取树里的先后顺序）。
  const peers = ax.nodes.filter((n) => n.role === node.role && keysTargetName(n) === name);
  const nth = Math.max(peers.indexOf(node), 0);
  // role 内的文档序序号（跨「稳定名」数）：占位名 → 值 的转换会让可访问名消失（见
  // resolveKeysTarget 的容错分支），那一刻只有它在同 role 节点里的位置还是稳定的。
  const roleNth = ax.nodes.filter((n) => n.role === node.role).indexOf(node);
  // 控件盒的 x / w（有 bbox 时）：容错回退拿它当**位置约束**（高度随内容长，不记）。
  const bbox = node.bbox ? { x: node.bbox.x, w: node.bbox.w } : null;
  return {
    kind,
    value: keysTargetValue(node, kind),
    identity: { kind, role: node.role, name, nth, roleNth, bbox },
  };
}

/**
 * 按注入前捕获的身份重解析回读目标；身份不在快照里时返回 **null**，调用方一律判 FAIL。
 *
 * MUST NOT 退回 `keysTarget` 的「focused 优先」口径：那样会把候选行当键盘目标（230d），
 * 而按身份重解析只回答一个问题——注入前的那个输入框还在不在、它的值现在是什么。
 * 身份消失（输入面被收起 / 被替换）时没有可观测的落点，不重试、不改盯别的节点。
 */
export function resolveKeysTarget(ax, identity) {
  const peers = ax.nodes.filter((n) => n.role === identity.role && keysTargetName(n) === identity.name);
  let node = peers[identity.nth] ?? null;
  if (!node && identity.name !== null && typeof identity.roleNth === "number" && isTextHostKind(identity.kind)) {
    // 占位名 → 值 的转换（2026-12-09，场景 163b / 83 / 85）：空 composer 在 AX 里是
    // `AXTextArea (问点什么…)`（占位句是可访问名），第一次键落后变成 `AXTextArea = "q"`——
    // 值把可访问名顶掉了（字段形态见驱动 README「文本控件有值时不带可访问名」），严格身份
    // 因此落空。回退只接受「同 role 同位、且名字确实已消失」的文本宿主：名字还在却换了人
    // （模态替换 / 面板重建）不是同一次转换，仍判 FAIL；非文本宿主一律不回退。
    const sameRole = ax.nodes.filter((n) => n.role === identity.role);
    const candidate = sameRole[identity.roleNth] ?? null;
    // 位置约束（评审 r1 P3-3）：同 role 序列里若在原节点之前插进另一个无名文本区，单看序号
    // 会落到别人身上。占位名 → 值 的转换不动控件盒的 x / w（高度会随内容长），两边都有
    // bbox 时要求一致（容差 2pt）；一侧没有 bbox 时退回名字判据——读不到不冒充成约束。
    const sameBox =
      !identity.bbox || !candidate?.bbox
        ? true
        : Math.abs(identity.bbox.x - candidate.bbox.x) <= 2 && Math.abs(identity.bbox.w - candidate.bbox.w) <= 2;
    if (candidate && keysTargetName(candidate) === null && sameBox) node = candidate;
  }
  if (!node) return null;
  const kind = keysTargetKind(node);
  return { kind, value: keysTargetValue(node, kind) };
}

/** 回读目标是否为「键盘会落字的文本宿主」（容错分支只对它们开）。 */
function isTextHostKind(kind) {
  return kind === "editor" || kind === "input";
}

/**
 * chord `verify` 的回读目标值（M507）：从一次 AX 快照里取「这次 chord 的副作用落在哪」的
 * 文本。两种解析口径——
 *   1. `verify.target` 显式给时，按与 `clickInNode` / `typeInNode` 同一套选择子
 *      （`{role,name|any,nth}`）解析，取 `node.value ?? ""`；
 *   2. 不给时退到 `keysTarget(ax)`（focused 节点优先）——与 `keys` / `type` 的回读同一目标，
 *      composer / 编辑器 / 原生输入框都覆盖。
 * 节点解析不到时返回 **null**（不可读）：调用方一律判 FAIL，不把「读不到」当「为空」
 * （REVIEW.md 「读不到当成空」条）。
 */
function verifyReadValue(ax, spec) {
  const t = spec?.target;
  if (t) {
    const node =
      t.any !== undefined
        ? findByAny(ax.nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
        : findNode(ax.nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
    if (!node) return null;
    return node.value ?? "";
  }
  const kt = keysTarget(ax);
  return kt ? kt.value : null;
}

/**
 * chord 步的「副作用回读」verify-retry（M507，`do: key` / `do: keys` 的可选 `verify`）。
 *
 * **适用面（挂之前必须先确认副作用在 AX 里可读）**：只有「按下去的直接副作用会改变
 * 目标文本」的 chord 才能挂 `verify`——如 ⌘V 把剪贴板文本贴进 composer（值里多出那段
 * 文本）。**副作用在 AX 里逐字节不可见的 chord 一律不能挂**：段末 ⇧Enter 落空段落
 * （AX 只在**块之间**插 `\\n`，末尾空段落不产字符；几何又受 composer min-height 下限压住，
 * 1 块与 2 块 bbox 同值）、纯导航键（⌃B/⌃A/⌃P）、浮层内被列表消费的 ⌃N（overlay 游标不进
 * AX）。这些 chord 若挂 verify，命中时目标字节不变，会被判成「未落地」重注到上限后 **假 FAIL**
 * ——比不挂更糟。判据来自 M507 的 dump 核查（`.local/acceptance/**`，git 外）。
 *
 * 判据（M143，与 `keys` / `type` 同一口径，只把「目标串」换成 `verify.pattern`）：
 *   注入前记 pattern 在目标值里出现 N 次，落地要求恰为 N + delta（delta 缺省 1）；
 *   **目标字节完全未变才重注（≤3 次）**；值变了却次数不对（partial）直接判败、不在残段后重注；
 *   次数超出（duplicated）判败。每次重试落一条证据 note，判败的诊断随抛出的错误进证据。
 *
 * 返回 void（失败抛错）。`inject()` 由调用方给（`key` / `keys` 各自的注入路径）。
 */
async function runChordVerify(cu, p, step, inject, evidence) {
  const spec = step.verify ?? {};
  const where = spec.target ? JSON.stringify(spec.target) : "默认 keysTarget 口径";
  const tag = `chord verify(pattern=${JSON.stringify(spec.pattern)}, delta=${spec.delta ?? 1}, 目标=${where})`;
  const countOf = (v) => countOccurrences(v, spec.pattern);
  const delta = spec.delta ?? 1;
  const max = Math.min(step.retries ?? 3, 3);

  const read = async () => verifyReadValue(await readAx(cu, p), spec);
  const baselineValue = await read();
  if (baselineValue === null) {
    throw new Error(
      `${tag} 的回读目标不可读（${where}）——读不到一律判 FAIL，不在不可观测的窗口里下结论` +
        "（REVIEW.md 「读不到当成空」条）",
    );
  }
  const baseline = countOf(baselineValue);
  const goal = baseline + delta;
  const classify = (v) => {
    const c = countOf(v);
    if (c === goal) return "landed";
    if (c > goal) return "duplicated";
    return v === baselineValue ? "unchanged" : "partial";
  };

  let attempt = 0;
  let lastValue = baselineValue;
  let verdict = "unchanged";
  for (attempt = 1; attempt <= max; attempt++) {
    await inject();
    await sleep(600);
    const v1 = await read();
    if (v1 === null) throw new Error(`${tag} 回读目标在注入过程中不可读——不在不可观测的窗口里下结论，不重试`);
    lastValue = v1;
    verdict = classify(v1);
    if (verdict === "landed") break;
    // 再等一拍复读：DOM 落地与 AX 快照之间有时序，不能拿一次过早的读当结论。
    await sleep(700);
    const v2 = await read();
    if (v2 === null) throw new Error(`${tag} 回读目标在注入过程中不可读——不在不可观测的窗口里下结论，不重试`);
    lastValue = v2;
    verdict = classify(v2);
    if (verdict === "landed") break;
    // 只有「目标字节完全没变」才允许再注入——整批丢键正是本重试要修的场景；值变了却没达
    // 到期望（partial）绝不能重试：再注入会叠加副作用（重复粘贴 / 重复跳转 / 重复换行）。
    if (verdict !== "unchanged") break;
    if (attempt < max) {
      evidence.record({
        kind: "note",
        text: `${tag} 第 ${attempt} 次注入后目标值逐字节未变（疑似丢键），按「未变才重注」再注一次`,
      });
    }
  }
  if (verdict === "landed") {
    if (attempt > 1) {
      evidence.record({
        kind: "note",
        text: `${tag} 第 ${attempt} 次注入才落地（前 ${attempt - 1} 次目标值逐字节未变；已按出现次数校验无重复）`,
      });
    }
    return;
  }
  const seen = `pattern 出现 ${countOf(lastValue)} 次（期望 ${goal}）`;
  if (verdict === "duplicated") {
    throw new Error(`${tag} 副作用重复落地：${seen} ——疑似重试叠加，目标文本已被破坏，不按 PASS 处理`);
  }
  if (verdict === "partial") {
    throw new Error(
      `${tag} 副作用部分落地：${seen}，且目标内容已变——不重试（再注入会叠加副作用）。` +
        `基线=${JSON.stringify(baselineValue.slice(0, 200))} 现值=${JSON.stringify(lastValue.slice(0, 200))}`,
    );
  }
  throw new Error(
    `${tag} 副作用未落地：${max} 次注入后 ${seen}，目标值每次注入前后逐字节一致（丢在注入链路，` +
      "见 README 已知边界）。若这条 chord 的副作用本就不可见（段末 ⇧Enter / 纯导航键 / 浮层 ⌃N），" +
      "说明它不该挂 verify——判据见 `runChordVerify` 的适用面注释。",
  );
}

/** 编辑器内 widget 没有 title/label，只有 help（如 mermaid 的 AXGroup.help = 围栏原文）。 */
function findByHelp(nodes, { role, help, nth = 0 }) {
  const m = matcher(help);
  const hits = nodes.filter((n) => (!role || n.role === role) && n.help && m.test(n.help));
  return hits[nth] ?? null;
}

/** 四个可读字段里任一命中即可（title 属性在 AX 里可能落 AXDescription/AXHelp，角色不定）。 */
function findByAny(nodes, { role, any, nth = 0 }) {
  const m = matcher(any);
  const hits = nodes.filter((n) => {
    if (role && n.role !== role) return false;
    return [n.title, n.label, n.value, n.help].some((v) => v && m.test(v));
  });
  return hits[nth] ?? null;
}

/**
 * 路径读数：**文件路径的语义逐字不变**（`stat` + sha256），目录单独走一条旁路（M324）。
 *
 * 为什么必须有这条旁路：目录上 `readFile` 抛 EISDIR、被下面的 catch 吞成 `null`，于是
 * `file: { path: <目录>, exists: true }` **恒红**、`exists: false` **恒绿**——正是 REVIEW.md「读不到当成空」条那类「读不到被当成不存在」。目录只回 `{ mtimeMs, size, isDir: true }`（不读 sha256，
 * 目录没有内容这一说），`exists` 因此拿到真值；要判「没变过」用 `mtimeUnchangedSince`，
 * sha256 类判据（`changedSince` / `unchangedSince`）在目录上**一律判 FAIL**（见文件断言分支）。
 */
async function fileInfo(file) {
  try {
    const st = await stat(file);
    if (st.isDirectory()) return { mtimeMs: st.mtimeMs, size: st.size, isDir: true };
    return { sha256: await sha256(file), mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

/** 目录上的 sha256 类判据没有可观测量（两边都缺 sha256 会让 `undefined === undefined` 恒真）。 */
const DIR_SHA256_HINT =
  "是目录：sha256 类判据对目录没有可观测量，请改用 mtimeUnchangedSince / exists";

/** 编辑器文本的**稳定读数**（M864）：KimiCU 的 AX 长值偶发在 UTF-8 字节边界截断
 *  （尾字变 U+FFFD，下一拍又完整；148 真机 run2/run3/run5/run6 的证据：残读在头、在尾都出现过）。
 *  `recordEditor` 的基线只读一次时，残读会让 `editor.unchangedSince` 的比较直接假红。
 *
 *  口径（与 M143 的重试纪律同族）：**连续两次读数逐字节相同且不含 U+FFFD** 才算稳定。
 *  U+FFFD 是 AX 值截断的判别信号——run6 实测**连续两拍返回同一份残读**，只比「两次一致」
 *  会把它当稳定值接受，因此残读既不更新 `prev`，也不能成为结论。
 *
 *  返回值（fail-closed）：
 *  - 稳定：`{ found: true, text, stable: true, unclean }`；
 *  - **耗尽**（上限内没有两拍一致的干净读数）：`{ stable: false, undecidable: true, ... }`
 *    ——**不返回 `text`**。调用方 MUST 把这种情况当「不可判定」（InfraError / 整场 INVALID），
 *    不得拿最后一次残读/抖动值去写基线或判 PASS/FAIL；`lastSeen` 只供证据诊断，不是断言输入。
 *  - 编辑器节点不可读：`{ found: false, stable: false, unclean }`——调用方按「不可读」处理
 *    （REVIEW.md「读不到当成空」条），不在这里退化成空串。
 *
 *  `readOnce` 返回 `{ found, text }`。默认上限 6 次 × 200ms。
 */
export async function readStableEditor(readOnce, { attempts = 6, gapMs = 200 } = {}) {
  let prev = null;
  let last = null;
  let unclean = false;
  const samples = [];
  for (let i = 0; i < attempts; i += 1) {
    if (i > 0) await sleep(gapMs);
    const cur = await readOnce();
    if (!cur.found) return { found: false, stable: false, unclean };
    last = cur;
    samples.push({
      length: cur.text.length,
      hasReplacement: cur.text.includes("\uFFFD"),
      head: cur.text.slice(0, 16),
      tail: cur.text.slice(-8),
    });
    if (cur.text.includes("\uFFFD")) {
      unclean = true;
      prev = null;
      continue;
    }
    if (prev !== null && prev === cur.text) return { found: true, text: cur.text, stable: true, unclean };
    prev = cur.text;
  }
  return {
    found: Boolean(last?.found),
    stable: false,
    unclean,
    undecidable: true,
    attempts,
    samples,
    lastSeen: last
      ? { length: last.text.length, hasReplacement: last.text.includes("\uFFFD"), head: last.text.slice(0, 40) }
      : null,
  };
}

/** bbox 基线比较。`compare` 是参与比较的维度子集（缺省 x/y/w/h 全比）——
 *  超视口元素（编辑器 AXTextArea，高度 = 文档总高）的位置随滚动变化，只有宽高是稳定量；
 *  这类消费者用 `compare: ["w","h"]`，避免把「滚动」误判成「几何变化」。 */
export function geomBaselineProblem(baseline, current, compare = ["x", "y", "w", "h"]) {
  if (!baseline) return "缺已记录的 bbox 基线";
  if (!current) return "当前目标缺 bbox";
  const changes = compare
    .filter((key) => baseline[key] !== current[key])
    .map((key) => `${key}: ${baseline[key]} → ${current[key]}`);
  return changes.length === 0 ? null : `bbox 逐值变化（${changes.join("，")}）`;
}

/**
 * 窗口拖拽类断言判红后的分类（change classify-window-drag-env-invalid-dec07，Alex 2026-12-07 裁「可以。」）。
 *
 * 只在 `window.moved === true` 判红（目标拖拽没让窗口移动）时调用；targetDelta 此时恒 < threshold。
 * 控制拖拽点**同窗**（场景声明）补拖一次，按控制点是否移动分两类：
 *   - `controlDelta >= threshold` → `"FAIL"`：环境能把原生窗口拖起来，目标点被阻断 = 产品回归；
 *   - `controlDelta < threshold`  → `"INVALID"`：环境不能做原生窗口拖拽（合成拖拽整体失效），非产品缺陷。
 *
 * 判据本体是纯函数（判据与编排分离：单测直接跑行为，不跑「生成代码的文本形状」，REVIEW.md「断言等价于子串」条）。
 * 阈值 8pt 与 `window.moved` 断言的既有判据同源（`Math.abs(dx) >= 8 || Math.abs(dy) >= 8`）。
 */
export function classifyWindowDragFailure({ targetDelta, controlDelta, threshold = 8 }) {
  return controlDelta >= threshold ? "FAIL" : "INVALID";
}

/**
 * 跑一个场景。ctx: { cu, app, evidence, resultsRoot, restartApp() }
 * 返回 { status, fails, records }
 */
export async function runScenario(ctx, scenario) {
  const { cu, evidence } = ctx;
  const vars = {};
  const scenarioDir = await evidence.startScenario(scenario.id, {
    id: scenario.id,
    item: scenario.item,
    title: scenario.title,
    file: path.relative(ctx.repoRoot, scenario.file),
    startedAt: new Date().toISOString(),
  });

  if (ctx.foregroundNote) evidence.record({ kind: "note", text: ctx.foregroundNote });

  const fail = async (label, detail, axSnapshot) => {
    const rec = evidence.record({ kind: "assert", label, ok: false, detail });
    if (axSnapshot) {
      const axFile = await evidence.saveAx(axSnapshot.text, label);
      evidence.logLine(`    AX dump: ${path.relative(scenarioDir, axFile)}`);
      if (axSnapshot.image) await evidence.saveShot(axSnapshot.image, label);
    }
    return rec;
  };
  const pass = (label, detail) => evidence.record({ kind: "assert", label, ok: true, detail });

  // 运行期兜底（M543）：`--check` 会挡空步骤表，但真机跑批**不复跑** `checkScenario`（run.mjs 的
  // 正常路径只 `loadScenario`）——只靠静态校验时，一份「步骤表写到 front-matter 之外」的场景仍会
  // **零断言判 PASS**（场景 158 的实证）。与 `do: waitFor` 双空清单同一惯例（M296 r2）：静态与
  // 运行期同口径 fail-loud，不把「一条判据都没跑」记成绿。teardown-only 的场景仍有断言可跑，
  // 不在此列。
  if ((scenario.steps ?? []).length === 0 && (scenario.teardown ?? []).length === 0) {
    await fail(
      `${scenario.id} 场景零断言`,
      "steps 为空（步骤表必须写在 front-matter 内；写在闭合 `---` 之外会被 loadScenario 丢弃）" +
        "——零断言的场景一律判 FAIL，不记 PASS",
    );
  }

  /** 窗口拖拽类断言（`window.moved === true`）判红后的控制拖拽分类（change classify-window-drag-env-invalid-dec07）。
   *  控制点与目标点同窗、同一条 CGEvent 通道（`injectDrag`）：控制点动了 → 目标点被阻断（产品回归，FAIL）；
   *  控制点也没动 → 环境不能做原生窗口拖拽（本次运行无效，抛 InfraError 记 INVALID）。
   *  `ctx.injectDrag` 是可注入替身（与 `ctx.injectModifierCGEvent` 同口径），自测用假拖拽模拟「控制点动/不动」。 */
  async function classifyDragFailureInRun({ spec, label, detail, before, bounds, ax }) {
    const c = spec.control;
    const inject = ctx.injectDrag ?? injectDrag;
    const controlFrom = { x: bounds.x + c.x, y: bounds.y + c.y };
    // 控制点几何校验（P2-2a）：控制点落在窗口外 = 场景 oracle 失效（布局漂移 / 把断言挪进窄窗阶段），
    // 不是环境问题——按 FAIL 报（不按 INVALID），别让「控制点落在窗外」静默变成「环境不能拖拽」。
    if (
      controlFrom.x < bounds.x ||
      controlFrom.x > bounds.x + bounds.w ||
      controlFrom.y < bounds.y ||
      controlFrom.y > bounds.y + bounds.h
    ) {
      return await fail(
        `${label}（控制点 (${c.x},${c.y}) 折到屏幕 ${JSON.stringify(controlFrom)} 落在窗口 ${JSON.stringify(bounds)} 之外——场景 oracle 失效，按 FAIL 不按 INVALID）`,
        "控制点越界不是环境问题",
        ax,
      );
    }
    // 前台守卫（design §4.2，P3-1）：目标拖拽拿到前台后、控制拖拽注入前前台可能被抢走；拿不到前台
    // 按环境项抛 InfraError（理由写「前台丢失」），不把「拖到别的 app」记成「环境不能做原生窗口拖拽」。
    const fg = await (ctx.tryForeground ?? tryForeground)(cu, ctx.pid, { retries: 2 });
    if (!fg.frontmost) {
      throw new InfraError(
        `窗口拖拽类断言判红，控制拖拽前拿不到前台（环境项，前台丢失）：${detail}；当前前台 pid=${fg.frontPid ?? "未知"}；` +
          `激活尝试：${foregroundWhy(fg)}；控制拖拽未投递，不按「环境不能做原生窗口拖拽」判`,
      );
    }
    const controlTo = { x: controlFrom.x + c.dx, y: controlFrom.y + c.dy };
    let out;
    try {
      out = await inject(controlFrom, controlTo);
    } catch (e) {
      // 控制拖拽注入失败 = 环境不能做原生窗口拖拽（与目标拖拽同一条 CGEvent 通道）。
      throw new InfraError(
        `窗口拖拽类断言判红，控制拖拽注入失败（环境项）：${detail}；控制点 (${c.x},${c.y}) 向量 (+${c.dx},+${c.dy})；注入报错 ${e.message}`,
      );
    }
    await sleep(500); // 与 drag case 松手后的 settle 同一拍
    const axAfter = await readAx(cu, ctx.pid);
    const boundsAfter = windowBounds(axAfter.text);
    if (!boundsAfter) {
      throw new InfraError(
        `窗口拖拽类断言判红，控制拖拽后读不到窗口矩形（AX 快照退化，环境项）：${detail}；控制点 (${c.x},${c.y}) 向量 (+${c.dx},+${c.dy})`,
      );
    }
    const controlDelta = Math.max(Math.abs(boundsAfter.x - bounds.x), Math.abs(boundsAfter.y - bounds.y));
    const targetDelta = Math.max(Math.abs(bounds.x - before.x), Math.abs(bounds.y - before.y));
    const verdict = classifyWindowDragFailure({ targetDelta, controlDelta });
    const reading =
      `${detail}；控制拖拽点 (${c.x},${c.y}) 向量 (+${c.dx},+${c.dy})，` +
      `控制后窗口 ${JSON.stringify(bounds)} → ${JSON.stringify(boundsAfter)}，控制 Δ=(${boundsAfter.x - bounds.x},${boundsAfter.y - bounds.y})；` +
      `控制拖拽自报 ${out}`;
    if (verdict === "FAIL") {
      // 控制点动了、目标点没动：环境能拖，目标点被阻断 = 产品回归（不记 INVALID，保留产品判红）。
      return await fail(`${label}（期望 moved=true，实际 ${detail}；控制拖拽动了，判定为目标点被阻断）`, reading, ax);
    }
    // 控制点也没动：环境不能做原生窗口拖拽，本次运行无效（INVALID），不是产品缺陷。
    throw new InfraError(
      `窗口拖拽类断言判红，控制拖拽同未移动 → 环境不能做原生窗口拖拽（INVALID）。${reading}；` +
        "复跑于拖拽可用的环境以取得产品判决。",
    );
  }

  async function check(expect, state) {
    const label = expect.label ?? describeExpect(expect);
    if (typeof expect.shot === "string" || expect.shot === true) {
      // 截图是「动作之后」的证据：瞬时 UI（toast）要几百毫秒才渲染出来，立刻读会拍到空档。
      // 同一步骤里后面的断言共享这份快照，所以这个等待同时决定 toast 类断言能不能看见提示。
      await sleep(600);
      const shot = await readAx(cu, ctx.pid, { mode: "full" });
      // 同一步骤内共享快照：toast 是瞬时的，shot 之后再读一次 AX 常常已经看不到它
      // （实证：07c 的「检测到外部修改，已自动重载」只在 shot 那次读里存在）。
      state.ax = shot;
      const f = shot.image ? await evidence.saveShot(shot.image, expect.shot === true ? label : expect.shot) : null;
      const ok = Boolean(shot.image);
      await evidence.saveAx(shot.text, expect.shot === true ? label : expect.shot);
      return ok ? pass(label, f && `证据：shots/${path.basename(f)}`) : fail(label, "截图未取到");
    }
    if (expect.ax) {
      const ax = state.ax ?? (await readAx(cu, ctx.pid));
      state.ax = ax;
      const spec = expect.ax;
      if (spec.scope !== undefined || spec.order !== undefined || spec.notInValue !== undefined) {
        if (!isPlainTable(spec.scope) || !Array.isArray(spec.order) || spec.order.length === 0) {
          return fail(`${label}（scoped AX 需要唯一 scope 与非空 order）`, "", ax);
        }
        const reading = scopedAxOrder(ax.nodes, spec.scope, spec.order);
        if (!reading.ok) return fail(`${label}（${reading.error}）`, reading.texts?.join("\n") ?? "", ax);
        if (spec.notInValue !== undefined) {
          if (reading.textAreas.length === 0) return fail(`${label}（composer 内没有可读的 AXTextArea）`, "", ax);
          const m = matcher(spec.notInValue);
          for (const area of reading.textAreas) {
            if (m.test(area.value)) return fail(`${label}（composer 的 AXTextArea.value 含禁用标记 ${m.show}）`, area.value, ax);
          }
        }
        return pass(label, `composer 子树顺序 ${spec.order.join(" → ")}`);
      }
      if (spec.focused !== undefined) {
        // 判定逻辑与 `focusWindow click` 的焦点校验同源（`focusedRoleReading`，M678）：
        // AX 里**恰有一个** focused 节点，且它的 role 命中 spec.focused（子串或 /…/ 正则）；
        // 给 `{ role, name }` 时另要求节点名（title > label > value）命中 name——只认 role 时
        // 「焦点落在任意 AXButton」也能通过，对空工作区主操作的断言没有区分度（P3-1）。
        // 不直接用 AX 原始文本做正则——没有节点边界，`(focused)` 落在别的节点上照样匹配。
        const wantRole = typeof spec.focused === "string" ? spec.focused : spec.focused.role;
        const wantName = typeof spec.focused === "string" ? undefined : spec.focused.name;
        const m = matcher(wantRole);
        const mn = wantName === undefined ? null : matcher(wantName);
        const reading = focusedRoleReading(ax.nodes);
        const roles = reading.roles.join(",") || "无";
        const name = reading.name ?? "";
        const actual = `focused=${roles}${name ? ` 「${name}」` : ""}，共 ${reading.count} 个`;
        if (reading.count === 1 && m.test(reading.role) && (mn === null || mn.test(name))) {
          return pass(label, `focused=${roles}${name ? ` 「${name}」` : ""}`);
        }
        const expected = `${m.show}${mn === null ? "" : ` 且名称匹配 ${mn.show}`}`;
        return fail(`${label}（期望唯一 focused 节点为 ${expected}，实际 ${actual}）`, "", ax);
      }
      if (spec.has !== undefined) {
        const m = matcher(spec.has);
        if (m.test(ax.text)) return pass(label);
        // 人工点击模式的「短暂 UI」兜底：live 读取时 toast 已消失，但它在点击等待窗口里被采样过
        // （命中即缓存进 vars.transientAx）。只放宽「曾在等待窗口真实出现」这一种情形，不放宽
        // 「从未出现」——缓存为空时照旧 FAIL。自动模式不填缓存，行为不变。
        if (transientAxObserved(vars.transientAx, spec.has)) {
          return pass(label, "短暂 UI（人工点击等待窗口采样命中，live 读取时已消失）");
        }
        return fail(`${label}（期望 AX 含 ${m.show}）`, tailAround(ax.text), ax);
      }
      if (spec.not !== undefined) {
        const m = matcher(spec.not);
        if (!m.test(ax.text)) return pass(label);
        return fail(`${label}（期望 AX 不含 ${m.show}）`, m.test(ax.text) ? "匹配到了" : "", ax);
      }
      if (spec.count !== undefined) {
        const { pattern, exact, min, max } = spec.count;
        const m = matcher(pattern);
        const n = ax.text.split("\n").filter((l) => m.test(l)).length;
        const ok = (exact === undefined || n === exact) && (min === undefined || n >= min) && (max === undefined || n <= max);
        return ok ? pass(label, `命中 ${n} 次`) : fail(`${label}（期望命中 ${exact ?? `${min ?? ""}..${max ?? ""}`}，实际 ${n}）`, "", ax);
      }
      return fail(`${label}（ax 断言缺少 has/not/count/focused）`, "", ax);
    }
    if (expect.node !== undefined) {
      // 节点在场性断言（M669）：`ax.has` / `ax.not` 在 AX 树**文本**上匹配，判据串一旦同时
      // 出现在正文（`AXStaticText` 的 value / 编辑器 value）里，负向断言恒红、正向断言恒绿
      // ——场景 224 的现场（fixture 正文自带「回到底部」）：修好产品也永远红，而正向那条
      // 是假绿。这里改判**解析结果**：`findNode` 按 role（精确）+ name（裸正则源，匹配
      // title / label / value）定位，与 `click` / `clickInNode` 的 `target` 同一套口径。
      // `present` 必填：在场与不在场是两条方向相反的判据，缺省值会让写错键静默变味。
      const spec = expect.node;
      const ax = state.ax ?? (await readAx(cu, ctx.pid));
      state.ax = ax;
      // 读不到 ≠ 不在场（REVIEW.md 「读不到当成空」条）：去退化的快照（KimiCU 只回菜单栏 /
      // 空树）上 `findNode` 必然返回 null，负向断言会因此恒真。先要求「快照有节点」这条
      // 正观测，否则一律判 FAIL——节点在场性在不可观测的窗口里没有结论。
      if (ax.nodes.length === 0) {
        return fail(`${label}（AX 快照退化：0 个节点，节点在场性无法判定）`, "读不到一律判 FAIL，不在不可观测的窗口下结论", ax);
      }
      // 编辑器内部文本（AXTextArea 的后代）不算 UI 节点：CodeMirror 把正文拆成 AXStaticText
      // 子节点，同一串文字既在正文里也在编辑器 value 里——真机 882 的现场（撤回后 composer
      // 里的原文被当成 transcript 里的消息，`present:false` 恒红）。同理，节点在场性一旦
      // 被编辑器内容命中，`present:true` 也会恒绿。判据收窄到「UI 节点」，编辑器内容经
      // `AXTextArea` 的 value 判。过滤本体在 `ax.mjs` 的 `uiNodes`（drag 共用同一份）。
      const candidates = uiNodes(ax.nodes);
      const hit = findNode(candidates, { role: spec.role, name: spec.name, nth: spec.nth ?? 0 });
      const what = `${spec.role ?? "任意角色"}${spec.name ? ` name≈${spec.name}` : ""}`;
      // `node.bbox`（2026-12-10）：节点在场 + 与另一个 UI 节点的整盒几何关系。给 868 的候选
      // 列表用——该驱动的 AX 不裁离屏行，所以「行在不在 AX 里」不再等价于「行在不在可视带里」；
      // 判据改读 bbox（离屏行会滚到列表视口上/下沿之外）。参照物必须在场且有 bbox，否则如实
      // 判 FAIL（读不到不当「在带外」，REVIEW.md「读不到当成空」条）。
      if (spec.bbox !== undefined && spec.present !== true) {
        return fail(`${label}（node.bbox 只能与 present:true 同写）`, tailAround(ax.text), ax);
      }
      if (hit) {
        const seen = `${hit.role} ${nodeName(hit)}`.trim();
        if (spec.present === true && spec.bbox !== undefined) {
          const relation = Object.keys(spec.bbox)[0];
          const refSpec = spec.bbox[relation];
          const ref = findNode(candidates, { role: refSpec?.role, name: refSpec?.name, nth: refSpec?.nth ?? 0 });
          const boxText = (box) => (box === null ? "无 bbox" : `@${box.x},${box.y} ${box.w}×${box.h}`);
          const refWhat = `${refSpec?.role ?? "任意角色"} name≈${refSpec?.name ?? ""}`;
          if (!ref) {
            return fail(`${label}（bbox 参照节点不在场：${refWhat}）`, tailAround(ax.text), ax);
          }
          if (hit.bbox === null) return fail(`${label}（${seen} 没有 bbox，几何关系无法判定）`, tailAround(ax.text), ax);
          if (ref.bbox === null) return fail(`${label}（参照节点 ${refWhat} 没有 bbox，几何关系无法判定）`, tailAround(ax.text), ax);
          if (!nodeBboxRelationOk(relation, hit.bbox, ref.bbox)) {
            return fail(
              `${label}（期望 ${seen} bbox ${boxText(hit.bbox)} ${relation} 参照 ${refWhat} bbox ${boxText(ref.bbox)}）`,
              tailAround(ax.text),
              ax,
            );
          }
          return pass(label, `${seen} bbox ${boxText(hit.bbox)} ${relation} 参照 ${refWhat} bbox ${boxText(ref.bbox)}`);
        }
        if (spec.present === true) return pass(label, `节点在场：${seen}`);
        return fail(`${label}（期望 ${what} 节点不在场，实际在场：${seen}）`, tailAround(ax.text), ax);
      }
      if (spec.present === true) return fail(`${label}（期望 ${what} 节点在场，实际 AX 树里没有）`, tailAround(ax.text), ax);
      return pass(label, `节点不在场：${what}`);
    }
    if (expect.metaLine !== undefined) {
      // 「角色 · 时间」行（场景 152）：判**树结构**而不是整棵树的连续文本——真机 dump 里 who 行
      // 是两个相邻的 AXStaticText（`你` / `· 3秒前`），连续文本正则跨不过节点边界。判定与失败面
      // 见 `metaLineReading`；这里只补「快照退化不下结论」（REVIEW.md「读不到当成空」条）与证据落盘。
      const spec = expect.metaLine;
      const ax = state.ax ?? (await readAx(cu, ctx.pid));
      state.ax = ax;
      if (ax.nodes.length === 0) {
        return fail(`${label}（AX 快照退化：0 个节点，角色行与时间读数无法判定）`, "读不到一律判 FAIL，不在不可观测的窗口下结论", ax);
      }
      const reading = metaLineReading(ax.nodes, spec);
      if (reading.ok) return pass(label, reading.readings.join("；"));
      return fail(`${label}（${reading.reason}）`, tailAround(ax.text), ax);
    }
    if (expect.clipboard !== undefined) {
      // 剪贴板的断言形态（M244）：与 clipboardRead 动作共用同一个固定命令。
      // **读不到一律 FAIL**，不许在不可观测的窗口里下结论（REVIEW.md 「读不到当成空」条：
      // 「读不到」被当成「为空」时，not 类断言会退化成恒真）。
      const spec = expect.clipboard;
      const clip = readClipboard();
      if (!clip.ok) {
        return fail(`${label}（剪贴板不可读：${clip.error}）`, "读不到一律判 FAIL，不在不可观测的窗口下结论");
      }
      if (spec.exact !== undefined) {
        if (clip.text === String(spec.exact)) return pass(label, `剪贴板 = ${clip.text}`);
        return fail(`${label}（期望剪贴板逐字等于 ${JSON.stringify(spec.exact)}，实际 ${JSON.stringify(clip.text)}）`);
      }
      if (spec.has !== undefined) {
        const m = matcher(spec.has);
        return m.test(clip.text)
          ? pass(label, `剪贴板 = ${clip.text}`)
          : fail(`${label}（期望剪贴板含 ${m.show}，实际 ${JSON.stringify(clip.text)}）`);
      }
      const m = matcher(spec.not);
      return m.test(clip.text)
        ? fail(`${label}（期望剪贴板不含 ${m.show}，实际 ${JSON.stringify(clip.text)}）`)
        : pass(label, `剪贴板 = ${clip.text}`);
    }
    if (expect.pixel !== undefined) {
      // 像素断言（M285）：在**窗口截图**上按窗口局部点取底色。通道与边界见 lib/pixel.mjs。
      // 取不到图 / 取不到坐标口径一律 FAIL——不许在不可观测的窗口里下结论（REVIEW.md 「读不到当成空」条：
      // 「读不到」被当成「空」时负向断言会退化成恒真）。
      //
      // **恒自取 mode=full 快照，MUST NOT 复用 state.ax**（M702 实证）：同一 expect 列表里前面的
      // `ax` 断言会把 state.ax 钉成 mode=ax 的口径——那份快照没有图，像素断言因此报「取不到窗口
      // 截图」而同一帧的 `shot` 却拍得到图。与 geom 段同一条纪律（见下方 geom 的注释），修法也相同。
      const spec = expect.pixel;
      const ax = await readAxWithScreenshot(cu, ctx.pid);
      state.ax = ax;
      if (!ax.image) return fail(`${label}（取不到窗口截图，像素断言无法判定）`, "按 README「已知边界」的 KimiCU 截图通道条处理", ax);
      const bounds = windowBounds(ax.text);
      const shot = screenshotSize(ax.text);
      if (!bounds || !shot) {
        return fail(
          `${label}（AX 快照缺窗口矩形（captured_bounds / window_bounds）或截图尺寸，算不出两点之间的换算）`,
          `窗口矩形=${JSON.stringify(bounds)} / screenshot=${JSON.stringify(shot)}`,
          ax,
        );
      }
      const patch = spec.patch ?? DEFAULT_PATCH_PT;
      const tol = spec.tol ?? DEFAULT_TOL;
      const minDiff = spec.min ?? DEFAULT_MIN_DIFF;
      // `origin: editor`：采样点是相对编辑器 AXTextArea 左上角的偏移（与 clickEditor 的 dx/dy 同一基准，
      // 原点取自同一份快照，走 `editorOriginPt` 唯一实现）。读不到编辑器 bbox 即 FAIL，不退回窗口原点。
      let origin = { x: 0, y: 0 };
      if (spec.origin === "editor") {
        try {
          origin = editorOriginPt({ textarea: ax.textarea, bounds, shot, label: "pixel.origin=editor" });
        } catch (error) {
          if (error instanceof InfraError) throw error;
          return fail(`${label}（${error.message}）`, "origin: editor 需要编辑器 AXTextArea 的 bbox", ax);
        }
      }
      const img = decodeScreenshot(ax.image);
      try {
        // 采样点与方块边长都是窗口点，换算到截图像素只在这一处（`sampleWindowPx`，M762）。
        const sample = (raw) => {
          const pt = { x: raw.x + origin.x, y: raw.y + origin.y };
          const { px, py, patchPx } = sampleWindowPx({ pt, patch, bounds, shot });
          const color = dominantColor(img, px, py, patchPx);
          if (color === null) throw new Error(`采样点 ${pt.x},${pt.y}（截图像素 ${px},${py}）落在图外`);
          return { pt, px, py, patchPx, color, as: raw.as ?? `${raw.x},${raw.y}` };
        };
        const groups = [
          ...(spec.same ?? []).map((points) => ({ key: "same", points })),
          ...(spec.differ ?? []).map((points) => ({ key: "differ", points })),
        ];
        const readings = [];
        const problems = [];
        for (const { key, points } of groups) {
          const samples = points.map(sample);
          for (const s of samples) readings.push(`${key}: ${s.as} @窗口(${Math.round(s.pt.x)},${Math.round(s.pt.y)}) → ${formatColor(s.color)}`);
          const head = samples[0];
          for (const other of samples.slice(1)) {
            const diff = colorDiff(head.color, other.color);
            const pair = `${head.as} vs ${other.as}（${formatColor(head.color)} / ${formatColor(other.color)}，最大通道差 ${diff}）`;
            if (key === "same" && diff > tol) problems.push(`应同色却不同：${pair}（容差 ${tol}）`);
            if (key === "differ" && diff < minDiff) problems.push(`应异色却相近：${pair}（下限 ${minDiff}）`);
          }
        }
        // 亮度跨度（`contrast`）：判「这一块里真有字形」（选中区里字色若与底色撞上，就是这一条红）。
        for (const point of spec.contrast ?? []) {
          const s = sample(point);
          const spread = lumaSpread(img, s.px, s.py, s.patchPx);
          if (spread === null) {
            problems.push(`${s.as} @窗口(${Math.round(s.pt.x)},${Math.round(s.pt.y)})：采样点落在图外`);
            continue;
          }
          readings.push(`contrast: ${s.as} @窗口(${Math.round(s.pt.x)},${Math.round(s.pt.y)}) → 亮度 ${spread.min}..${spread.max}（跨度 ${spread.spread}）`);
          if (spread.spread < point.min) {
            problems.push(`对比不足：${s.as} 的亮度跨度 ${spread.spread} < ${point.min}（这一块里没有可辨的字形）`);
          }
        }
        const detail =
          (spec.origin === "editor" ? `原点=编辑器左上角 窗口(${Math.round(origin.x)},${Math.round(origin.y)})；` : "") +
          `换算 ${bounds.w}pt→${shot.w}px / 方块 ${patch}pt（${sampleWindowPx({ pt: { x: 0, y: 0 }, patch, bounds, shot }).patchPx}px）；` +
          readings.join("；");
        if (problems.length > 0) return fail(`${label}（${problems.join("；")}）`, detail, ax);
        return pass(label, detail);
      } finally {
        img.close();
      }
    }
    if (expect.geom !== undefined) {
      // 几何可见性断言（M397；合同 docs/specs/overlay-visibility.md 的 O1/O2）：对一个**浮层类**
      // 节点取几何包围盒，断言它完整落在视口内、非退化，并在包围盒区域内确有已绘制的字形。
      //
      // 为什么必须有「绘制」那一段：WKWebView 的 AX 对**被祖先 overflow 裁掉**的内容照样暴露
      // 节点与**未裁的** bbox（场景 106 的实证：整段被裁的浮层项仍报完整包围盒），因此纯几何
      // 断言在这一类缺陷上无区分度——它会对着「几何上存在、实际没画出来」的现场判绿。绘制段在
      // 包围盒内扫描亮度跨度，等价于「这块区域里真有字形」，是唯一能证伪「被裁」的读数。
      //
      // 坐标空间：mode=full 的 bbox 与截图尺寸同为**截图像素**（README「断言」表的 M244 口径），
      // 两侧读数取自同一份快照的 header，不与窗口矩形（屏幕点）混空间。
      const spec = expect.geom;
      // **恒自取 mode=full 快照，MUST NOT 复用 state.ax**：同一 expect 列表里前面的 `ax` 断言会把
      // state.ax 钉成 mode=ax 的口径——那份快照既没有图（`painted` 段无从取色），bbox 也是**窗口
      // 局部点**而不是截图像素（与下面的截图尺寸混空间，正是 M244 那条「两种空间不能混用」的纪律）。
      // 首跑踩过这一条：geom 复用 state.ax 报了「取不到窗口截图」，同一帧的 `shot` 却拍得到图。
      const ax = await readAxWithScreenshot(cu, ctx.pid);
      state.ax = ax;
      if (!ax.image) return fail(`${label}（取不到窗口截图，几何可见性断言无法判定）`, "按 README「已知边界」的 KimiCU 截图通道条处理", ax);
      const shot = screenshotSize(ax.text);
      if (!shot) return fail(`${label}（AX 快照缺截图尺寸，算不出视口边界）`, "按 README「已知边界」的 AX 退化条处理", ax);
      const t = spec.target ?? {};
      const node =
        t.any !== undefined
          ? findByAny(ax.nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
          : findNode(ax.nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
      if (!node) return fail(`${label}（找不到节点 ${JSON.stringify(t)}）`, "", ax);
      if (!node.bbox) return fail(`${label}（节点 ${JSON.stringify(t)} 没有 bbox——AX 量不到几何）`, "", ax);
      const { x, y, w, h } = node.bbox;
      vars.geomBaselines ??= {};
      if (spec.record !== undefined) vars.geomBaselines[spec.record] = { x, y, w, h };
      if (spec.unchangedSince !== undefined) {
        const problem = geomBaselineProblem(vars.geomBaselines[spec.unchangedSince], node.bbox, spec.compare);
        if (problem !== null) {
          return fail(`${label}（${spec.unchangedSince}：${problem}）`, `当前包围盒 @${x},${y} ${w}×${h}`, ax);
        }
      }
      const minW = spec.minWidth ?? 1;
      const minH = spec.minHeight ?? 1;
      const problems = [];
      if (!(w >= minW)) problems.push(`宽 ${w} < 下限 ${minW}`);
      if (!(h >= minH)) problems.push(`高 ${h} < 下限 ${minH}`);
      // `allowOutside`：元素盒大于视口（编辑器 AXTextArea 的 bbox 高度 = 文档总高）时跳过
      // 「完整落在视口内」那一段——那一段只服务浮层可见性；消费方用 compare 子集守住宽高。
      if (!spec.allowOutside && (x < 0 || y < 0 || x + w > shot.w || y + h > shot.h))
        problems.push(`包围盒 @${x},${y} ${w}×${h} 越出视口 ${shot.w}×${shot.h}`);
      let painted = null;
      let paintedPatch = null;
      if (problems.length === 0 && spec.painted !== undefined) {
        // `painted.patch` 与 `pixel.patch` 同一口径：窗口点（M762），这里折成截图像素再进扫描。
        // 折算是「点 → 像素」，所以要多读一处窗口矩形（与 `pixel` 断言同一条退化判据）。
        const paintedBounds = windowBounds(ax.text);
        if (!paintedBounds) return fail(`${label}（AX 快照缺窗口矩形，算不出采样方块的物理边长）`, "", ax);
        paintedPatch = patchToPx({ patch: spec.painted.patch ?? DEFAULT_PATCH_PT, bounds: paintedBounds, shot });
        const img = decodeScreenshot(ax.image);
        try {
          painted = maxLumaSpread(img, { x, y, w, h }, paintedPatch);
          if (painted === null) problems.push("包围盒内取不到采样像素（落在图外）");
          else if (painted.spread < spec.painted.min)
            problems.push(
              `区域内没有已绘制的字形：最大亮度跨度 ${painted.spread} < ${spec.painted.min}（采样 @${painted.x},${painted.y}）——` +
                "几何上存在但实际未被绘制（被祖先容器裁切）",
            );
        } finally {
          img.close();
        }
      }
      const detail =
        `包围盒 @${x},${y} ${w}×${h}（视口 ${shot.w}×${shot.h}，宽高下限 ${minW}×${minH}）` +
        (spec.record ? `；已记录基线 ${spec.record}` : "") +
        (spec.unchangedSince ? `；与基线 ${spec.unchangedSince} 逐值一致` : "") +
        (painted
          ? `；区域最大亮度跨度 ${painted.spread} @${painted.x},${painted.y}（采样方块 ${paintedPatch}px）`
          : "");
      if (problems.length > 0) return fail(`${label}（${problems.join("；")}）`, detail, ax);
      return pass(label, detail);
    }
    if (expect.editor) {
      const spec = expect.editor;
      // `*Since` 是逐字节比较，读数必须先稳定（M864）：KimiCU 的 AX 长值偶发在 UTF-8 边界
      // 截断，单次残读会把「没变」判成「变了」（148 真机 run2/run3/run5 现场）。`has` / `not`
      // 保持单次读——只在比较类判据上做重读，既有语义不变。
      let ax;
      let text;
      let stabilityNote = "";
      if (spec.unchangedSince !== undefined || spec.changedSince !== undefined) {
        const reading = await readStableEditor(async () => {
          const snap = await readAx(cu, ctx.pid);
          ax = snap;
          return { found: Boolean(snap.textarea), text: snap.editor ?? "" };
        });
        state.ax = ax;
        if (!reading.found) {
          return fail(
            `${label}（编辑器节点不可读：AX 快照里没有 AXTextArea——modal 打开期间常见）`,
            "该断言形态需要读文档内容才能成立；请在编辑器可读时记录基线/断言，或避开 modal 窗口",
            ax,
          );
        }
        if (reading.undecidable) {
          // fail-closed：读数耗尽 = 不可判定，不能拿最后的残读/抖动值判 PASS/FAIL（r1 P1-1）。
          throw new InfraError(
            `${label}：编辑器 AX 读数在 ${reading.attempts} 次重读内没有稳定` +
              `${reading.unclean ? "（含 U+FFFD 残读）" : "（连续不一致）"}——无法判定编辑器是否变化，` +
              "本次运行标 INVALID（不按 PASS/FAIL 判；稍后重跑本场景）。" +
              `读数千样：${JSON.stringify(reading.samples)}`,
          );
        }
        text = reading.text;
        if (reading.unclean) {
          stabilityNote = "；读数过程中出现过 AX 残读（U+FFFD），已重读到稳定值";
          evidence.record({
            kind: "note",
            text: `editor 断言：读数过程中出现过 AX 残读（U+FFFD），已重读到稳定值（${reading.text.length} 字符）`,
          });
        }
      } else {
        ax = state.ax ?? (await readAx(cu, ctx.pid));
        state.ax = ax;
        // 「编辑器节点不在 AX 快照里」≠「文档为空」。modal（键位面板/对话框）打开时 AX 里没有
        // AXTextArea，若把它当空串，负向断言与逐字节比较会全部空转（实证：09 面板不穿透 "" === ""）。
        // 因此只要拿不到编辑器节点，editor.* 一律记 FAIL——不许在不可观测的窗口里下结论。
        if (!ax.textarea) {
          return fail(
            `${label}（编辑器节点不可读：AX 快照里没有 AXTextArea——modal 打开期间常见）`,
            "该断言形态需要读文档内容才能成立；请在编辑器可读时记录基线/断言，或避开 modal 窗口",
            ax,
          );
        }
        text = ax.editor ?? "";
      }
      if (spec.unchangedSince !== undefined) {
        // 逐字节比较：比 not/match 强——负向匹配在「基线里本来就没有该串」时会假 PASS。
        const before = vars[spec.unchangedSince];
        if (before === undefined) return fail(`${label}（未记录编辑器基线 ${spec.unchangedSince}）`);
        return before === text
          ? pass(label, `${text.length} 字节逐字节一致${stabilityNote}`)
          : fail(`${label}（编辑器文本已变${stabilityNote}）`, `before=${JSON.stringify(before.slice(0, 120))} / now=${JSON.stringify(text.slice(0, 120))}`, state.ax);
      }
      if (spec.changedSince !== undefined) {
        const before = vars[spec.changedSince];
        if (before === undefined) return fail(`${label}（未记录编辑器基线 ${spec.changedSince}）`);
        return before !== text ? pass(label, `${before.length} → ${text.length} 字节${stabilityNote}`) : fail(`${label}（编辑器文本未变：${before.length} 字节${stabilityNote}）`, "", state.ax);
      }
      if (spec.has !== undefined) {
        const m = matcher(spec.has);
        return m.test(text) ? pass(label) : fail(`${label}（期望编辑器含 ${m.show}）`, JSON.stringify(text.slice(0, 400)), state.ax);
      }
      if (spec.not !== undefined) {
        const m = matcher(spec.not);
        return !m.test(text) ? pass(label) : fail(`${label}（期望编辑器不含 ${m.show}）`, JSON.stringify(text.slice(0, 400)), state.ax);
      }
      return fail(`${label}（editor 断言缺少 has/not）`, "", state.ax);
    }
    if (expect.file) {
      // 上次窗口快照到文件断言之间仍可能发生替换；先复核本轮隔离，再解析通配符。
      if (ctx.sessionInput) await ctx.verifySession({ beforeFile: true });
      // 一条 `file` 断言里写了几个判据键，就**逐键判几条、逐键落一条记录**（M543）。
      //
      // 旧实现是一条 `if` 链、命中优先级最高的键就 `return`：同一个 `file` 对象里多写的键被
      // **静默忽略**。而 README 的「file 断言」条恰恰要求「不落盘」这类判据把 `unchangedSince`
      //（sha256）与 `mtimeUnchangedSince`（mtime）**成对用**——照 README 直写也只判了 sha256
      // 那一半，「mtime 未推进」看着写了、实际没判（REVIEW.md 「读不到当成空」条：断言看着有覆盖、实际不判；
      // finding 20261016-worker-scenfix-bug-file-readme-sha256-mtime）。修法取该 finding 的路线
      // ①（逐键判、删优先级链），不是路线②（静态只许写一个键）——README 已写下的判据口径本来
      // 就是「两个一起用」，限制写法会把口径改窄。
      const spec = expect.file;
      const file = await resolveSpecFile(spec.path);
      const info = await fileInfo(file);
      const label2 = spec.label ?? label;
      const keys = FILE_JUDGE_KEYS.filter((k) => spec[k] !== undefined);
      if (keys.length === 0) return fail(`${label2}（file 断言无法识别）`);
      // 多键时给每条记录冠上键名，好在 steps.md 里一眼分出「哪一条判败」；单键的 label 逐字不变
      //（既有单键断言的证据形状不因此变化）。
      const tag = keys.length > 1 ? (k) => `［${k}］` : () => "";
      // has / not 的内容读数：整个 expect 读一次缓存起来；读不出来一律判 FAIL，不把「读不到」
      // 当「为空」（REVIEW.md 「读不到当成空」条）。
      let content;
      let contentErr;
      const readContent = async () => {
        if (!info) contentErr = `（文件不存在：${spec.path}）`;
        // 目录没有内容这一说：读了会抛 EISDIR（M324 起路径读数认得目录，这里必须自己挡）。
        else if (info.isDir) contentErr = `（${spec.path} 是目录：内容类判据 has/not/exact 只对文件成立）`;
        else content = await readText(file);
      };
      /** 单键判定：成立 → `{ok:true, detail?}`；不成立 → `{ok:false, reason, detail?}`。
       *  `reason` 拼进 label 的括注、`detail` 是记录末尾的读数——与旧实现逐条对齐，单键场景的
       *  steps.md 因此逐字不变。 */
      const judge = async (key) => {
        const missingFile = () => ({ ok: false, reason: `（文件不存在：${spec.path}）` });
        switch (key) {
          case "exists": {
            const exists = Boolean(info);
            return spec.exists === exists
              ? { ok: true, detail: info ? `${spec.path} ${info.isDir ? "（目录）" : ""}存在` : `${spec.path} 不存在` }
              : { ok: false, reason: `（期望 exists=${spec.exists}，实际 ${exists}）` };
          }
          case "changedSince":
          case "unchangedSince": {
            const base = spec[key];
            const before = vars[base];
            if (info?.isDir || before?.isDir) return { ok: false, reason: `（${spec.path} ${DIR_SHA256_HINT}）` };
            if (!before) return { ok: false, reason: `（未记录基线 ${base}）` };
            if (!info) return missingFile();
            if (key === "changedSince") {
              return before.sha256 !== info.sha256
                ? { ok: true, detail: `${before.sha256} -> ${info.sha256}` }
                : { ok: false, reason: `（sha256 未变：${before.sha256}）`, detail: `mtime=${info.mtimeMs}` };
            }
            return before.sha256 === info.sha256
              ? { ok: true, detail: `仍为 ${info.sha256}` }
              : { ok: false, reason: `（内容已变：${before.sha256} -> ${info.sha256}）` };
          }
          case "mtimeUnchangedSince": {
            // mtime 逐字节口径的「没写过」判据（M195）：sha256 相同只说明内容没变，还可能存在
            // 「写了同一份内容」（内容不变而 mtime 推进）。D5 的「不落盘」要同时排掉这两种，
            // 因此保留一个与 unchangedSince 成对的 mtime 判据；精确相等（不是 +1 容差）——
            // 两次 stat 之间没有写入时 mtimeMs 完全相同。它与 `unchangedSince` 同写时才真正判到
            // 两半——这正是 M543 修掉的那条静默少判（26 条现存断言用这个配对写法）。
            const base = spec.mtimeUnchangedSince;
            const before = vars[base];
            if (!before) return { ok: false, reason: `（未记录基线 ${base}）` };
            if (!info) return missingFile();
            return before.mtimeMs === info.mtimeMs
              ? { ok: true, detail: `mtime 仍为 ${info.mtimeMs}` }
              : { ok: false, reason: `（mtime 已推进：${before.mtimeMs} -> ${info.mtimeMs}）` };
          }
          case "mtimeNewerThan": {
            const base = vars[spec.mtimeNewerThan]?.mtimeMs ?? 0;
            if (!info) return missingFile();
            return info.mtimeMs > base + 1
              ? { ok: true, detail: `mtime ${info.mtimeMs} > ${base}` }
              : { ok: false, reason: `（mtime 未推进：${info.mtimeMs} vs ${base}）` };
          }
          case "count": {
            // 出现次数计数（见 `countContentMatches`）：pattern 在整篇内容里出现的次数。日志是
            // JSONL 一行一事件时与旧的按行计数同值（「全程只有一条 cron_notified」这类判据靠它，
            // 不能靠 has / not）；跨行判据（pretty JSON 的对象）也只有整篇口径数得到。
            const specCount = spec.count;
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            const m = matcher(specCount.pattern);
            const matches = countContentMatches(content, specCount.pattern);
            return matches === specCount.exact
              ? { ok: true, detail: `${m.show} 命中 ${matches} 次` }
              : {
                  ok: false,
                  reason: `（期望 ${m.show} 命中 ${specCount.exact} 次，实际 ${matches} 次）`,
                };
          }
          case "jsonl": {
            // 字段序无关的 JSONL 判据（M612）：按字段名逐项比较，不把对象序列化顺序写进判据。
            // 为什么需要它：diagnostic 日志由 serde_json 落盘，Map 默认是 BTreeMap ⇒ 字段按
            // **字母序**输出（cron_click 实际是 action→event→ok→task）；把 event→task→ok→action
            // 写死的正则永远命中 0 行（场景 171 的「已验证」红因）。期望值按日志的字符串化口径
            // 比较——logging.rs 的 field_text 把布尔 / 数值一并转成字符串。
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            const want = spec.jsonl;
            if (findJsonlRecord(content, want) !== null) return { ok: true, detail: `命中 ${JSON.stringify(want)}` };
            const lines = content.split("\n").filter((line) => line.trim() !== "");
            return {
              ok: false,
              reason: `（${lines.length} 行里没有一行同时满足 ${JSON.stringify(want)}）`,
            };
          }
          case "jsonlOutput": {
            // 工具结果的**解析后**判据（M783）：`messages[]` 里 `type=function_call_output` 的 `output`
            // 是字符串化 JSON（见 `collectToolOutputs` 的注释），按解析后的对象判、不再手写转义。
            //
            // 判据形态 `{ tool?, has | not }` 恰取一种方向：`has` = 存在一条（可限定工具名的）结果
            // 里有个对象满足全部字段；`not` = 一条都没有。**解析不出东西一律 FAIL**——包括坏 JSON、
            // 缺 output、类型错误，以及「一条工具结果都没有」：负向断言在没有输入的现场上是恒绿的
            // （REVIEW.md「读不到当成空」条），不能算成立。
            const specOut = spec.jsonlOutput;
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            const timeline = specOut.singleRead === undefined ? null : [];
            const { outputs, problems } = collectToolOutputs(content, timeline);
            if (problems.length > 0) {
              const shown = problems.slice(0, 3).join("；");
              const more = problems.length > 3 ? `；另有 ${problems.length - 3} 处` : "";
              return { ok: false, reason: `（工具结果解析失败：${shown}${more}）` };
            }
            if (timeline) return checkSingleRead(specOut, timeline, outputs);
            const toolCount = (list) => [...new Set(list.map((o) => o.tool ?? "(未配对)"))].sort().join(", ") || "无";
            if (specOut.tool !== undefined) {
              const t = specOut.tool;
              const orphans = outputs.filter((o) => o.tool === null);
              if (orphans.length > 0) {
                return {
                  ok: false,
                  reason: `（${orphans.length} 条工具结果的 call_id 配不上 function_call（${orphans
                    .slice(0, 3)
                    .map((o) => o.callId)
                    .join(", ")}），无法判定是否属于 ${t}）`,
                };
              }
            }
            const scoped = specOut.tool === undefined ? outputs : outputs.filter((o) => o.tool === specOut.tool);
            if (scoped.length === 0) {
              return {
                ok: false,
                reason:
                  specOut.tool === undefined
                    ? "（文件里没有任何可解析的工具结果：messages[] 里没有 type=function_call_output 的项）"
                    : `（没有 ${specOut.tool} 的工具结果——无法判定；在场的工具：${toolCount(outputs)}）`,
              };
            }
            // 方向按「键是否**写过**」选（`has: null` 也算写过），形状取该方向的**实际值**：这里
            // MUST NOT 用 `has ?? not` 合并两个方向——`null` 会被 `??` 吞成 undefined，后续
            // `Object.keys(null)` 抛 TypeError（r1 P1-1）。真机跑批不重跑静态校验，所以运行期
            // 也必须自己判一次形状：非空对象之外的形态一律显式 FAIL（`has: 42` 这类在
            // `Object.keys(42) === []` 上会退化成「匹配一切」的假绿）。
            const direction = specOut.has !== undefined ? "has" : specOut.not !== undefined ? "not" : null;
            const wantShape = direction === null ? undefined : specOut[direction];
            if (direction === null || !isPlainTable(wantShape) || Object.keys(wantShape).length === 0) {
              return {
                ok: false,
                reason: `（jsonlOutput 需要 has 或 not，且判据是非空对象；实际 direction=${direction}，值 ${JSON.stringify(wantShape)}）`,
              };
            }
            // `message#json`（M784）：先过「有载体才可判」的门——没有一条结果带 `message` 时，负向
            // 断言会在空输入上恒绿（REVIEW.md「读不到当成空」条）；二次解析失败一律显式 FAIL。
            if (wantsEmbeddedJson(wantShape) && !scoped.some((o) => hasMessageField(o.value))) {
              return {
                ok: false,
                reason: `（${scoped.length} 条 ${specOut.tool ?? ""} 工具结果里没有任何对象带 message 字段——message#json 无从判定）`,
              };
            }
            const matchProblems = [];
            const matches = [];
            for (const out of scoped) {
              const at = findToolResultMatch(out.value, wantShape, matchProblems);
              if (at !== null) matches.push({ out, at });
            }
            if (matchProblems.length > 0) {
              const shown = matchProblems.slice(0, 3).join("；");
              const more = matchProblems.length > 3 ? `；另有 ${matchProblems.length - 3} 处` : "";
              return { ok: false, reason: `（message#json 二次解析失败：${shown}${more}）` };
            }
            const who = (m) => `${m.out.where} ${m.out.at} 的 ${m.out.tool}(${m.out.callId}) ${m.at}`;
            if (direction === "has") {
              return matches.length > 0
                ? { ok: true, detail: `${who(matches[0])} 命中 ${JSON.stringify(wantShape)}` }
                : {
                    ok: false,
                    reason: `（${scoped.length} 条工具结果里没有任何对象同时满足 ${JSON.stringify(wantShape)}；在场的工具：${toolCount(scoped)}）`,
                  };
            }
            return matches.length === 0
              ? { ok: true, detail: `${scoped.length} 条工具结果均不含 ${JSON.stringify(wantShape)}` }
              : { ok: false, reason: `（期望不含 ${JSON.stringify(wantShape)}，实际命中 ${matches.length} 处：${who(matches[0])}）` };
          }
          case "cronNoticeSession": {
            // 台账条目与 `tasks` 段的**逐字**一致性（change add-cron-notification-relaunch
            // §4 结果 / 失败路径；r1 P2-2）：`has` 只能证明「文件里某处有 session_id」，即使
            // `notices.<id>.session_id = A`、`tasks.<task>.session_id = B` 也照样通过。这条判据
            // 绑定**同一条通知**（task + kind）与**同一个任务**，要求值逐字相等。
            const specNotice = spec.cronNoticeSession;
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            let state;
            try {
              state = JSON.parse(content);
            } catch (e) {
              return { ok: false, reason: `（cron-state.json 不是合法 JSON：${e.message}）` };
            }
            const entries = Object.entries(state.notices ?? {}).filter(
              ([, notice]) =>
                notice?.task === specNotice.task && notice?.kind === specNotice.kind,
            );
            if (entries.length === 0) {
              return {
                ok: false,
                reason: `（台账里没有 task=${specNotice.task} kind=${specNotice.kind} 的条目）`,
              };
            }
            const taskSession = state.tasks?.[specNotice.task]?.session_id;
            if (typeof taskSession !== "string" || taskSession === "") {
              return {
                ok: false,
                reason: `（tasks.${specNotice.task}.session_id 缺失或为空：${JSON.stringify(taskSession)}）`,
              };
            }
            const mismatched = entries.filter(([, notice]) => notice.session_id !== taskSession);
            return mismatched.length === 0
              ? {
                  ok: true,
                  detail:
                    `台账 ${entries.map(([id]) => id).join(",")} 的 session_id = ` +
                    `tasks.${specNotice.task}.session_id = ${taskSession}`,
                }
              : {
                  ok: false,
                  reason:
                    `（会话快照不一致：${mismatched
                      .map(([id, notice]) => `${id}=${JSON.stringify(notice.session_id)}`)
                      .join("、")} vs tasks.${specNotice.task}.session_id=${JSON.stringify(taskSession)}）`,
                };
          }
          case "exact": {
            // 整篇逐字比较：缺失 / 目录 / 读失败一律 FAIL（REVIEW.md「读不到当成空」条）。
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            if (content === spec.exact) return { ok: true, detail: `${content.length} 字符逐字一致` };
            return {
              ok: false,
              reason: `（内容不一致：期望 ${spec.exact.length} 字符，实际 ${content.length} 字符）`,
              detail: `expected=${JSON.stringify(spec.exact.slice(0, 200))} actual=${JSON.stringify(content.slice(0, 200))}`,
            };
          }
          case "has":
          case "not": {
            // has / not
            if (content === undefined && contentErr === undefined) await readContent();
            if (contentErr) return { ok: false, reason: contentErr };
            const m = matcher(spec[key]);
            if (key === "has")
              return m.test(content)
                ? { ok: true }
                : { ok: false, reason: `（期望含 ${m.show}）`, detail: JSON.stringify(content.slice(0, 300)) };
            return m.test(content) ? { ok: false, reason: `（期望不含 ${m.show}）` } : { ok: true };
          }
        }
      };
      // 逐键落记录。返回值无人消费（调用方只 `await check(...)`），多键时也没有「唯一一条记录」
      // 可言——这里只负责把每条判据都落成记录，不再让任何一条静默缺席。
      for (const key of keys) {
        const r = await judge(key);
        if (r.ok) pass(`${label2}${tag(key)}`, r.detail);
        else fail(`${label2}${tag(key)}${r.reason}`, r.detail);
      }
      return;
    }
    // 二进制文件的字节级断言（M416，change paste-clipboard-image）：`file` 的 has/not 读的是
    // UTF-8 文本，对 WebP 这类二进制没有可观测量。两种判据都在这里：
    //   - `magic`：文件首字节的十六进制前缀（WebP 容器 = RIFF….WEBP，取 `52494646` + 偏移 8 的
    //     `57454250` 两段，用 `magic` 的字符串形式 `"52494646……57454250"` 表达不了「中间跳过」，
    //     因此这里只判**前缀**，容器标识由随后的渲染断言兜）；
    //   - `nameHash`：内容寻址命名的一致性——文件名里 `pasted-<hex16>.` 的 `<hex16>` 必须等于
    //     落盘字节 SHA-256 的前 16 位（spec「哈希以转码后字节计算」）。
    if (expect.bytes) {
      const spec = expect.bytes;
      const file = await resolveSpecFile(spec.path);
      const buf = await readFile(file).catch(() => null);
      if (buf === null) return fail(`${spec.label ?? label}（文件不存在：${spec.path}）`);
      if (spec.magic !== undefined) {
        const want = spec.magic.toLowerCase();
        const got = buf.subarray(0, want.length / 2).toString("hex");
        if (got !== want) {
          return fail(`${spec.label ?? label}（首字节期望 ${want}，实际 ${got}）`);
        }
      }
      if (spec.nameHash) {
        const name = path.basename(file);
        const embedded = /^pasted-([0-9a-f]{16})\./.exec(name)?.[1];
        const digest = createHash("sha256").update(buf).digest("hex").slice(0, 16);
        if (embedded === undefined) {
          return fail(`${spec.label ?? label}（文件名不是 pasted-<hash16>.<ext> 形态：${name}）`);
        }
        if (embedded !== digest) {
          return fail(`${spec.label ?? label}（文件名哈希 ${embedded} ≠ 落盘字节 sha256 前 16 位 ${digest}）`);
        }
      }
      return pass(spec.label ?? label, `${path.basename(file)}（${buf.length} bytes）`);
    }
    if (expect.glob) {
      if (ctx.sessionInput) await ctx.verifySession({ beforeFile: true });
      // 崩溃备份、另存副本这类「文件名由 app 决定」的产物只能用 glob 断言。
      // `recursive: false`（M433）：只数**该目录一层**里的命中——会话留存改按 vault 分目录后，
      // 「sessions/ 根下零 *.jsonl」这类判据必须与「所有 vault 目录里有 N 份」分开表达，
      // 递归统计做不到这件事（默认 true = 沿用既有语义）。
      const spec = expect.glob;
      const dir = resolveSpecPath(spec.dir);
      const re = spec.pattern instanceof RegExp ? spec.pattern : new RegExp(spec.pattern);
      let hits = [];
      try {
        hits = (await readdir(dir, { recursive: spec.recursive !== false, withFileTypes: true }))
          .filter((e) => e.isFile())
          .map((e) => path.join(e.parentPath ?? e.path, e.name))
          .filter((f) => re.test(f));
      } catch {
        hits = [];
      }
      const ok = (spec.min === undefined || hits.length >= spec.min) && (spec.exact === undefined || hits.length === spec.exact);
      return ok
        ? pass(spec.label ?? label, `${hits.length} 个：${hits.slice(0, 3).map((f) => path.basename(f)).join(", ")}`)
        : fail(`${spec.label ?? label}（期望 ${spec.exact ?? `≥${spec.min}`} 个，实际 ${hits.length}）`, `${dir} 下无匹配 ${spec.pattern}`);
    }
    if (expect.window) {
      // 窗口几何断言（M236；相对判据 M437）：标题栏拖拽移动窗口、resizeWindow 调尺寸、
      // 启动尺寸三类判据。
      // - `moved` 对比的是动作前的基线（boundsBefore，步骤执行 do 之前由 runScenario 记录）；
      // - `width` / `height` 各是**数值**（绝对，容差 `tol`，缺省 8pt——窗口管理器可能钳制 /
      //   取整，断言对生效值不对请求值）或 **`{ ofWork: 比例 }`**（工作区 × 比例，逻辑点；
      //   工作区现场读 `NSScreen.visibleFrame`，与产品侧 `Monitor::work_area()` 同源）。
      //   M437 的首启 90% / 越界钳制两条相对判据走后者——不把某台机器的像素写死进场景。
      const spec = expect.window;
      const ax = await readAx(cu, ctx.pid);
      const bounds = windowBounds(ax.text);
      if (!bounds) return fail(`${label}（读不到窗口矩形（captured_bounds / window_bounds）：AX 快照退化）`, "", ax);
      if (spec.moved !== undefined) {
        const before = state.boundsBefore;
        if (!before) return fail(`${label}（缺少动作前窗口位置基线——window.moved 断言的步骤必须有 do 动作）`, "", ax);
        const dx = bounds.x - before.x;
        const dy = bounds.y - before.y;
        const moved = Math.abs(dx) >= 8 || Math.abs(dy) >= 8;
        const detail = `(${before.x},${before.y}) → (${bounds.x},${bounds.y})，目标 Δ=(${dx},${dy})`;
        if (moved === Boolean(spec.moved)) return pass(label, detail);
        // 判红。`moved: true` 判红（拖拽没让窗口移动）用同窗控制拖拽区分「环境不能拖」与
        // 「目标点被阻断」（change classify-window-drag-env-invalid-dec07，Alex 2026-12-07 裁「可以。」）。
        // `moved: false` 判红（窗口动了但期望没动）是产品回归，直接 FAIL——环境不能拖会让
        // `moved: false` 假绿，那是另一个问题，不在此分类。
        if (spec.moved === true) return await classifyDragFailureInRun({ spec, label, detail, before, bounds, ax });
        return fail(`${label}（期望 moved=false，实际 ${detail}）`, "", ax);
      }
      // 一维一条读数，两维都给时并成一条记录（任一维超容差即判红）。
      const tol = spec.tol ?? 8;
      const readings = [];
      const over = [];
      for (const [dim, axis, zh] of [["width", "w", "宽"], ["height", "h", "高"]]) {
        const v = spec[dim];
        if (v === undefined) continue;
        let expected;
        if (typeof v === "number") expected = v;
        else {
          // 工作区读不到 → InfraError（本机环境问题，交 runner 标 INVALID），不在这里吞成判红。
          const work = screenWorkArea();
          expected = Math.round(work[axis] * v.ofWork);
        }
        const got = bounds[axis];
        readings.push(`${zh} ${got}${Math.abs(got - expected) <= tol ? " ≈ " : " ≠ "}${expected}`);
        if (Math.abs(got - expected) > tol) over.push(`${zh}期望 ≈${expected}，实际 ${got}（容差 ${tol}）`);
      }
      if (!readings.length) return fail(`${label}（window 断言缺 moved/width/height）`, "", ax);
      return over.length === 0
        ? pass(label, `窗口 ${readings.join("；")}`)
        : fail(`${label}（${over.join("；")}）`, "", ax);
    }
    return fail(`${label}（未知断言形态）`, JSON.stringify(expect).slice(0, 200));
  }

  let result = null;
  let primaryInfra = null; // try 里抛出的 InfraError：finally 合并复位失败时作 cause 保留
  try {
    // 场景 front-matter 的 `fixtures:` **不在这里拷贝**（M516）：它是场景的**初始状态**，
    // 必须早于 app 打开 vault（否则产品的首次枚举/会话恢复看到的是缺文件的 vault，见 run.mjs
    // 起 app 之前那一句）。此前这里在 `runScenario` 开头（起 app 之后）补拷，场景 49 的 3 个
    // 非 md 标签因此被恢复段按「不在 vault 内」丢掉。
    // 场景 front-matter 的 `config:` **不在这里生效**：它由 run.mjs 在 `launchApp()` 之前
    // 折进隔离 config.json（M284）——早先在这里是「起一次 app → 写配置 → 重启」，每个声明
    // config 的场景都多付一次重启。折叠之后 app 的**首帧**就是场景声明的起点，语义更强
    // （与窗口配置只有一份真源同一取向，见 REVIEW.md 「同一语义两处真源」条）。
    if (scenario.open) {
      await openFile(cu, ctx.pid, scenario.open, { marker: scenario.marker });
      evidence.record({ kind: "note", text: `已打开 ${scenario.open}` });
    }

    // 后台跑道的前台守卫（README「输入投递」节）：起点是启动后的稳定点——这里先采一次基线并落证据，
    // 之后每步动作前后各采一次；任何一次读到前台是被测实例（或读不到）即该场景 INVALID（环境项，不是产品 FAIL）。
    const guardFront = (step, when) => {
      if (ctx.lane !== "background") return null;
      const frontPid = (ctx.readFrontmostPid ?? frontmostPid)();
      const violation = foregroundGuardViolation({ frontPid, appPid: ctx.pid });
      if (violation) {
        throw new InfraError(
          `后台跑道前台守卫触发：步骤「${step?.name ?? "基线"}」${when}${violation}——本场景读数不算数（环境项，非产品缺陷）；` +
            "复跑或改前台跑道（--lane foreground）",
        );
      }
      return frontPid;
    };
    if (ctx.lane === "background") {
      const baseFront = guardFront(null, "（启动稳定后的基线采样）");
      evidence.record({
        kind: "note",
        text: `前台守卫基线：前台 pid ${baseFront ?? "未知"}，被测实例 pid ${ctx.pid}（之后每步动作前后各采样一次）`,
      });
    }
    for (const step of scenario.steps ?? []) {
      evidence.record({ kind: "step", name: step.name });
      const state = {};
      try {
        // window.moved 断言需要动作前的窗口位置基线（M236：标题栏拖拽移动窗口的判据）。
        if ((step.expect ?? []).some((e) => e.window?.moved !== undefined)) {
          state.boundsBefore = windowBounds((await readAx(cu, ctx.pid)).text);
        }
        // 动作前采样：把「前台在这一步之前就已是被测实例」与「这一步把它变成前台」分开归因。
        guardFront(step, "之前");
        if (ctx.sessionInput) await ctx.verifySession();
        await doAction(step, { ctx, scenario, vars, pid: () => ctx.pid, evidence, cu });
        // 后台跑道的前台守卫（README「输入投递」节）：动作之后再采一次（动作前的采样在循环顶部）。
        guardFront(step, "之后");
      } catch (e) {
        // 基建错误（app 起不来 / 重启后前端未就绪）不在这里吞成一条动作 FAIL：它说明**本次
        // 运行的读数整体不可用**，交回 runner 把整场判 INVALID（退出码 2，见 run.mjs 的退出码
        // 分档与 README）——否则无效运行与产品判红在读数上无法区分（README 的「退出码」三档）。
        if (e instanceof InfraError) throw e;
        await fail(`[动作] ${step.name}`, e.message, await readAx(cu, ctx.pid).catch(() => null));
        evidence.record({ kind: "note", text: "动作失败，后续步骤跳过；teardown 仍执行" });
        break;
      }
      for (const expect of step.expect ?? []) {
        await check(expect, state);
      }
    }
    if (scenario.teardown?.length) {
      for (const expect of scenario.teardown) await check(expect, {});
    }
  } catch (e) {
    // 基建错误：记一条并把终态钉成 INVALID（statusOverride 压过按失败项推出来的 FAIL），
    // 再原样抛给 runner——退出码分档与「请复跑」的措辞归它（M379）。
    if (e instanceof InfraError) {
      primaryInfra = e;
      evidence.record({ kind: "assert", ok: false, label: "[运行环境无效]", detail: e.message });
      evidence.statusOverride = "INVALID";
      throw e;
    }
    // 场景级异常（打不开文件、app 未就绪等）不能吞：记成一条 FAIL 断言，保留已收集的证据。
    const ax = await readAx(cu, ctx.pid).catch(() => null);
    await fail(`[场景异常] ${e.message}`, String(e.stack ?? "").split("\n").slice(1, 3).join(" | "), ax);
  } finally {
    // 复位链（评审 r1-delta P3-1′）：左键 → Command → envChmod 依次**全部尝试**，失败只收集；
    // 末尾合并成一个 InfraError 抛出（try 里原有的 InfraError 作为 cause 保留），任何一环失败都不跳过后面的复位。
    const resetFailures = [];
    if (vars.__heldPointer) {
      try {
        const out = await releasePointer(vars, ctx.injectPointer ?? injectPointer);
        evidence.record({ kind: "note", text: `场景收尾复位左键（pointer 异常安全兜底）｜${out}` });
      } catch (error) {
        evidence.record({ kind: "assert", ok: false, label: "[运行环境无效] 左键复位", detail: error.message });
        resetFailures.push(`左键在场景收尾仍未抬起：${error.message}`);
      }
    }
    if (vars.__heldMetaSide) {
      try {
        const out = releaseModifier(vars, ctx.injectModifierCGEvent ?? injectModifierCGEvent);
        evidence.record({ kind: "note", text: `场景收尾复位 Command（异常安全兜底）｜${out}` });
      } catch (error) {
        evidence.record({ kind: "assert", ok: false, label: "[运行环境无效] Command 复位", detail: error.message });
        resetFailures.push(`Command 在场景收尾仍未复位：${error.message}`);
      }
    }
    try {
      restoreEnvChmods();
    } catch (error) {
      evidence.record({ kind: "assert", ok: false, label: "[运行环境无效] envChmod 复位", detail: error.message });
      resetFailures.push(error.message);
    }
    if (resetFailures.length) {
      evidence.statusOverride = "INVALID";
      throw new InfraError(resetFailures.join("；"), primaryInfra ? { cause: primaryInfra } : undefined);
    }
    const fails = evidence.records.filter((r) => r.kind === "assert" && !r.ok);
    if (fails.length && /未取得|中途丢失/.test(ctx.foregroundNote ?? "")) {
      evidence.record({
        kind: "note",
        text:
          "⚠ 本次运行前台焦点未取得（或被中途抢走）：上述 FAIL 需先按 tower 纪律排除 " +
          "「frontmost-required 且未通过」这一可能，再判定为 app 缺陷。",
      });
    }
    // 注意：finally 里**不能 return**——那会吞掉 try 里抛出的异常，把异常场景误判成 PASS
    // （本套件实证过一次：openFile 超时被吞，证据目录只剩空 PASS）。
    const { status } = await evidence.finish();
    result = { status, records: evidence.records };
  }
  return result;
}

/** 键盘动作前复查前台；中途丢失（可能被别的窗口抢走）就尽力抢回并留痕。
 *  M478：抢回的**手段与失败原因**一并留痕——`foregroundNote` 把 AXRaise 与 System Events
 *  两条通道的尝试记录成一行（此前只写「已尽力抢回，前台 pid=…」，看不出是两条通道都投过）。 */
async function noteIfFocusLost(ctx, pid) {
  if ((ctx.readFrontmostPid ?? frontmostPid)() === pid) return;
  const fg = await tryForeground(ctx.cu, pid, { retries: 2 });
  ctx.foregroundNote =
    "键盘注入前复检：前台焦点中途丢失（已按 AXRaise → System Events 两条通道尽力抢回）——" +
    `${foregroundNote(fg)}；若后续键盘断言 FAIL，先按 tower 纪律排除 frontmost-required 因素再判 app 缺陷`;
}

/** `do: settle` 的真实语义（M249）：**连续两次 AX 快照正文逐字节一致**才算界面已落定。
 *
 * 「正文」= 原始快照剥掉 KimiCU 的快照产物 id 行（`AX snapshot_id=…` / `Screenshot: … screenshot_id=…`，
 * 见 `drive.mjs` 的 `snapshotBody`，M759）。M751 起每次读取都换快照 id，比整份原文会让「连续两次
 * 一致」永远不成立（post-M751 观察到的 settle 全部 15s 超时，2026-10-27 调查报告
 * `.local/reports/settle-stability-oct27/README.md`）；剥掉的是句柄，不是任何界面状态。
 *
 * 为什么改（finding 20260927-worker-watch-mkdir-improve-vaultwrite-ax-do-settle-60）：旧实现
 * 是单次 `readAx`，与动作名不符——写场景的人按名字理解成「等界面稳定」，于是
 * `vaultWrite` → 立刻 `settle` → AX 断言会与那次 DOM 刷新抢（实测：外部写入后紧跟的第一次读
 * 会漏掉新增的树行，先留一拍再读必过），并级联成「几十秒不刷新」的假缺陷（M245 已翻转）。
 *
 * 编辑器在位时直接复用 `drive.mjs` 的 `settle()`（同一口径的 canonical 实现）；不在位时走
 * `settleEditorless`——那两种合法终态里 `AXTextArea` 本就不存在，带编辑器门会白等满超时。
 * 超时一律**兜底**：退回最后一次读取 + 落一条 note，不把这步升级成动作 FAIL——settle 只是
 * 断言前的稳定等待，界面是否真的收敛由场景自己的断言证明（AX 里有持续微抖元素时把 settle
 * 判红会让本来正常的场景无故变红）。 */
async function settleAction(cu, pid, evidence) {
  const probe = await readAx(cu, pid);
  if (probe.textarea) {
    try {
      return await settle(cu, pid, { timeoutMs: SETTLE_TIMEOUT_MS });
    } catch (e) {
      if (!(e instanceof StepError)) throw e;
      evidence?.record({
        kind: "note",
        text:
          `do: settle：界面在 ${SETTLE_TIMEOUT_MS}ms 内没有连续两次一致的 AX 快照正文（${e.message}）——` +
          "已退回单次读取继续，本步不因此判 FAIL",
      });
      return readAx(cu, pid);
    }
  }
  return settleEditorless(cu, pid, evidence);
}

/** `do: settle` 在**没有编辑器节点**的合法终态下的等待（M249）。
 *
 * 两种终态（都是正观测，见 waitAppReady）：已装载 vault 但一个标签都没有（空工作区表面盖住
 * 正文，M163 起的启动常态）、未打开 vault 的空态。两者里 `AXTextArea` 都不存在，`drive.mjs`
 * 的 `settle()` 的编辑器门因此永远不成立。等待口径与它一致（连续两次 AX **快照正文**相同，
 * 产物 id 行除外——与 `settle()` 共用 `drive.mjs` 的 `snapshotBody` 与采样间隔
 * `SETTLE_SAMPLE_MS`，避免下次只改一处），只是不带编辑器门；超时同样只落 note、不抛错。
 *
 * `timeoutMs` / `now` / `sleepFn` 只为自测放开（execute.test.mjs 用短预算构造必超时的正文抖动
 * 现场），生产路径一律取 `SETTLE_TIMEOUT_MS` 与真实墙钟。注入 `now` / `sleepFn` 与 `settle()`
 * 同一口径（M786）：吃真实墙钟的自测把「预算内读到第几轮」判成了机器速度——满载时首读被拖过
 * 预算就只读 1 次、自测假红（finding
 * `20261028-worker-stabilize-acceptance-se-bug-settleeditorless-m785-drive-mjs.md`）。 */
export async function settleEditorless(
  cu,
  pid,
  evidence,
  { timeoutMs = SETTLE_TIMEOUT_MS, now = Date.now, sleepFn = sleep } = {},
) {
  const deadline = now() + timeoutMs;
  let prev = await readAx(cu, pid);
  while (now() < deadline) {
    await sleepFn(SETTLE_SAMPLE_MS);
    const ax = await readAx(cu, pid);
    if (snapshotBody(prev.text) === snapshotBody(ax.text)) return ax;
    prev = ax;
  }
  evidence?.record({
    kind: "note",
    text:
      `do: settle：界面（本步无编辑器节点）在 ${timeoutMs}ms 内没有连续两次一致的 AX 快照正文` +
      "（快照产物 id 行除外）——已退回最后一次读取继续，本步不因此判 FAIL",
  });
  return prev;
}

/**
 * 系统通知中心进程 pid（change add-cron-runtime-daemon §7.7 的可点击化）。
 *
 * 通知横幅由 `NotificationCenter.app` 渲染，**不在 Lumir 的 AX 树 / 窗口截图里**；KimiCU 的
 * `list_apps` 也不列后台 app，因此按进程名直接取 pid。拿不到即报错（通知链路整体不可用，
 * 别静默把「没有通知可点」当成「点击通过」——REVIEW.md 「读不到当成空」条）。
 */
function notificationCenterPid() {
  try {
    const out = execFileSync("/usr/bin/pgrep", ["-x", "NotificationCenter"], { encoding: "utf8" }).trim();
    const pid = Number(out.split("\n")[0]);
    if (Number.isInteger(pid) && pid > 0) return pid;
  } catch {
    /* 下面统一报错 */
  }
  throw new Error(
    "系统通知中心进程 NotificationCenter 不在场：无法定位可点击的通知横幅" +
      "（通知点击链路的前置；先确认 macOS 通知服务正常）",
  );
}

/**
 * 菜单栏时钟项的候选宿主进程（按序）。macOS 27.3（26C62）起菜单栏右侧的 extras（Wi‑Fi / 电池 /
 * Control Center / Clock）由 `MenuBarAgent`（`com.apple.MenuBarAgent`）承载，`ControlCenter`
 * 进程的 AX 树只剩一个 `AXApplication`（2026-12-20 只读探查：KimiCU 与原生 AX 读数一致，
 * `AXExtrasMenuBar` 只挂在 MenuBarAgent 上，时钟项是 `AXMenuBarItem (Clock)`、
 * identifier `com.apple.menuextra.clock`）。旧系统上它在 ControlCenter，两处都试。
 */
const MENU_BAR_CLOCK_HOSTS = ["MenuBarAgent", "ControlCenter", "Control Center"];

/** 时钟项的定位判据（纯函数，自测共用）：`AXMenuBarItem` 且名字是 Clock / 时钟 / Date & Time。 */
export function pickMenuBarClock(nodes) {
  return nodes.find((node) => node.role === "AXMenuBarItem" && /\(Clock\)|时钟|Date & Time/.test(node.raw)) ?? null;
}

/**
 * 在候选宿主里找菜单栏时钟项，返回 `{ pid, host, node }`。读树用原始 `cu.state` + `parseNodes`：
 * MenuBarAgent 的窗口是两扇 `AXDialog`，`readAx` 的主窗判定会拒读（它只为 app 主窗设计）。
 */
async function findMenuBarClock(cu) {
  const tried = [];
  for (const host of MENU_BAR_CLOCK_HOSTS) {
    let pid;
    try {
      pid = Number(execFileSync("/usr/bin/pgrep", ["-x", host], { encoding: "utf8" }).trim().split("\n")[0]);
    } catch {
      tried.push(`${host}（不在场）`);
      continue;
    }
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const snap = await cu.state(pid, { mode: "ax" });
    const node = pickMenuBarClock(parseNodes(snap.text));
    if (node) return { pid, host, node };
    tried.push(`${host}（pid ${pid}，无时钟项）`);
  }
  throw new InfraError(
    `菜单栏里找不到时钟项（Clock）——无法切换通知中心面板（环境项，不是产品缺陷）；已试：${tried.join("、")}`,
  );
}

/**
 * 通知中心面板开合态的纯判定（2026-12-20 场景 170 人工模式 INVALID 的修复）。
 *
 * `facts` 是 `ax-nc-panel.swift` 每扇窗一行的读数数组（`{ subrole, w, h, overlayW, overlayH, scrollItems }`，
 * overlay 为 -1 = 没找到 `widgets-overlay-view`）。返回 `{ open: true|false|null, why }`，null = 判不了。
 *
 * - 没有窗口 ⇒ 关闭（旧系统面板收起后 NC 只剩菜单栏）。
 * - 有 `widgets-overlay-view` ⇒ 以它的尺寸为准：非零 = 打开，0×0 = 关闭。macOS 27.3 面板收起后
 *   NC 仍常驻一扇全屏 AXWindow，里面还可能挂着在屏的提醒条目（2026-12-20 关闭态只读探查），
 *   所以「有 AXWindow」与「有条目」都不能当「打开」。打开态 overlay 铺开是推断，待真机首跑核实
 *   （见 README「openNotificationCenter」条）。
 * - 有窗口但没有 overlay 元素（旧系统形态）⇒ 沿用旧判据：有 AXWindow = 打开。
 */
export function classifyNotificationCenterPanel(facts) {
  if (!Array.isArray(facts)) return { open: null, why: "读数不可解析" };
  if (facts.length === 0) return { open: false, why: "NC 无窗口" };
  // 2026-12-21 真机开/合对照（macOS 27.3）：打开态窗内有 `widget-editor-button`、widgets-overlay-view 仍是 0×0；
  // 收起态 NC 无窗口，或只剩挂着在屏提醒的常驻窗（无该按钮）。读数带 editorButton 字段时以它为准。
  const withEditorField = facts.filter((f) => typeof f.editorButton === "boolean");
  if (withEditorField.length > 0) {
    return withEditorField.some((f) => f.editorButton)
      ? { open: true, why: "NC 窗内有 widget-editor-button（面板打开态）" }
      : { open: false, why: "NC 窗内无 widget-editor-button（常驻提醒窗，面板收起态）" };
  }
  const withOverlay = facts.filter((f) => Number(f.overlayW) >= 0 && Number(f.overlayH) >= 0);
  if (withOverlay.length > 0) {
    const spread = withOverlay.find((f) => f.overlayW > 0 && f.overlayH > 0);
    return spread
      ? { open: true, why: `widgets-overlay-view ${spread.overlayW}×${spread.overlayH}` }
      : {
          open: false,
          why: `NC 常驻窗在场但 widgets-overlay-view 为 0×0（面板收起态；窗内条目 ${withOverlay
            .map((f) => f.scrollItems)
            .join("/")} 个不算打开）`,
        };
  }
  return { open: true, why: `NC 有 ${facts.length} 扇窗、无 widgets-overlay-view（旧判据：有 AXWindow = 打开）` };
}

/** 解析 `ax-nc-panel.swift` 的输出（每行一个 JSON）；坏行 ⇒ null。 */
export function parseNotificationCenterPanelFacts(raw) {
  const lines = String(raw ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  try {
    return lines.map((l) => JSON.parse(l));
  } catch {
    return null;
  }
}

/** `ax-nc-panel.swift` 单次读取的上限（毫秒）。冷启动解释执行实测约 1–3s；超时即按读取失败退回。 */
export const NC_PANEL_PROBE_TIMEOUT_MS = 15_000;

/** 探针失败的原文（落进证据）：超时 / 退出码 / stderr 前 300 字。 */
export function describeProbeFailure(error) {
  const stderr = String(error?.stderr ?? "").trim().slice(0, 300);
  const head = error?.signal === "SIGTERM" || error?.code === "ETIMEDOUT" ? "超时" : `退出码 ${error?.status ?? "?"}`;
  return [head, error?.message ? String(error.message).split("\n")[0] : "", stderr].filter(Boolean).join("；");
}

/** 只读判定面板是否打开（不发任何动作）。swift 读不到时退回旧判据（NC 的 AX 树里有没有 AXWindow）。 */
async function notificationCenterPanelState(cu, pid) {
  const script = new URL("./ax-nc-panel.swift", import.meta.url).pathname;
  let failure;
  try {
    // timeout：swift 解释执行偶发卡住（编译缓存锁 / AX 无响应）时不让收起步骤挂死；超时按读取失败退回。
    const raw = execFileSync("/usr/bin/swift", [script, String(pid)], {
      encoding: "utf8",
      timeout: NC_PANEL_PROBE_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const verdict = classifyNotificationCenterPanel(parseNotificationCenterPanelFacts(raw));
    if (verdict.open !== null) return verdict;
    failure = `${verdict.why}：${JSON.stringify(String(raw).slice(0, 300))}`;
  } catch (error) {
    failure = describeProbeFailure(error);
  }
  const ax = await readAx(cu, pid);
  return {
    open: ax.nodes.some((node) => node.role === "AXWindow"),
    why: `ax-nc-panel 读取失败（${failure}），退回 AXWindow 判据`,
  };
}

/**
 * 点菜单栏时钟，切换通知中心面板；`want` 是目标态（true = 打开）。
 *
 * 为什么需要它（M620）：通知条目只有在**面板打开**时才出现在 NotificationCenter 的 AX 树里
 * （面板关着时只剩菜单栏）。冷启动投递的条目早就躺在通知中心里，等横幅上屏太晚、也抓不到——
 * 场景先把面板打开再读，才有一条稳定的机器判据。
 *
 * **开关态竞态（M622，213 连续两次 INVALID 的现场）**：面板的开态可能在「读状态」与「点时钟」
 * 之间被别的动作改掉（前一场景的 clickNotification 会把面板留在打开态；随后前台切换 / 应用激活
 * 又可能把它收掉）。此时这一次点击恰好把它**打开**，而收起步骤等的是「关闭」，5s 后判 INVALID。
 * 对策：点击前后都以 NC 的 AX 树为准，最多点两次（每次 5s 验证）——第一次被竞态翻转掉，第二次
 * 会把状态拨回目标；收起方向最后再用 Escape 兜底（macOS 面板的默认收起键，2026-10-21 实测有效）。
 */
export async function toggleNotificationCenter(
  cu,
  {
    want,
    evidence,
    action,
    ncPid = notificationCenterPid(),
    readPanel = notificationCenterPanelState,
    findClock = findMenuBarClock,
    pollMs = 200,
  },
) {
  const isOpen = async () => (await readPanel(cu, ncPid)).open;
  // 先只读判一次（2026-12-20 场景 170）：macOS 27.3 上点横幅不会打开面板，点面板里的条目会收起它；
  // 人工模式点完通知后面板通常本就关闭——此时不点时钟，否则这一点反而把面板打开、再判「没关上」。
  const first = await readPanel(cu, ncPid);
  if (first.open === want) {
    evidence.record({
      kind: "note",
      text: `${action}：通知中心面板已在${want ? "打开" : "关闭"}态（只读判定：${first.why}），无需点击`,
    });
    return want ? "notification-center-open" : "notification-center-closed";
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    const clock = await findClock(cu);
    evidence.record({ kind: "note", text: `${action}：时钟项宿主 ${clock.host}（pid ${clock.pid}）：${clock.node.raw}` });
    await cu.click(clock.pid, { index: clock.node.index });
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if ((await isOpen()) === want) {
        evidence.record({
          kind: "note",
          text: `${action}：第 ${attempt} 次点菜单栏时钟 → 通知中心面板${
            want ? "打开" : "关闭"
          }（验证：NC AX 树里 ${want ? "出现" : "消失"} AXWindow）`,
        });
        return want ? "notification-center-open" : "notification-center-closed";
      }
      await sleep(pollMs);
    }
    evidence.record({
      kind: "note",
      text: `${action}：第 ${attempt} 次点菜单栏时钟后 5s 内未达到目标态（面板${
        (await isOpen()) ? "仍打开" : "仍关闭"
      }）——重读状态后再点一次`,
    });
  }
  if (!want) {
    await cu.pressKey(ncPid, "escape");
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      if (!(await isOpen())) {
        evidence.record({
          kind: "note",
          text: `${action}：两次点时钟都未收起 → Escape 收起通知中心面板成功（M622 兜底通道）`,
        });
        return "notification-center-closed";
      }
      await sleep(200);
    }
  }
  throw new InfraError(
    `点了菜单栏时钟但通知中心面板 5s 内没有${want ? "出现" : "关闭"}——环境项（系统通知服务异常），不是产品缺陷`,
  );
}

/**
 * 前置 `waitForNotification` 留给紧随其后 `clickNotification` 的新鲜度基线（场景级 `vars` 的
 * 内部键，`__` 前缀与 `__foreground` 同惯例）。键是「title + body」，body 精确到档——170 的
 * 「到点」与 171 的「已完成」不会被彼此误用。
 */
const NOTIFICATION_FRESHNESS_KEY = "__notificationFreshness";

/** `snapshotNotification` 预取的命名基线（`as` → { title, body, baseline }），供
 *  `waitForNotification` 的 `baseline:` 引用。 */
const NOTIFICATION_SNAPSHOTS_KEY = "__notificationSnapshots";

/** 点击通知横幅的「重读再点」上限（M752）：读树到按下之间横幅会重排（堆叠组尤其明显），
 *  KimiCU 对失效索引**拒发**（错误文本自己就要求先 `get_app_state` 重读）。上限 3 次：
 *  每次重试前都重新定位同 title/body 的条目，定位不到照旧判 FAIL——不伪造成功。 */
const CLICK_NOTIFICATION_ATTEMPTS = 3;

/** KimiCU 的「索引已失效、动作**未发送**」错误（M752）：**只有**这一类可以安全重读重试。
 *  判据要求错误文本同时给出两件事——索引失效 + 动作没发出去；缺后者的错误（例如只报索引
 *  不匹配）可能已经生效，重试会变成两次点击，一律原样抛给调用方判 FAIL。 */
export function isStaleIndexError(error) {
  const text = String(error?.message ?? error);
  return /AX target index/i.test(text) && /no action was sent/i.test(text);
}

/** 系统 AX 对已失效元素的拒绝：`AXUIElementPerformAction(AXPress)` 返回 **-25202**
 *  （`kAXErrorInvalidUIElement`）。2026-12-20 macOS 27.3 场景 171 现场：读到 stacked 条目到按下之间
 *  元素已失效（推测与 Summarize / 分组重排有关，未核实），动作没有执行。元素失效时系统不执行动作，
 *  因此与「未发送」同族、可以重读再点；其它 AX 错误码（例如 -25205 不支持该动作）一律不重试。 */
export function isInvalidElementError(error) {
  const text = String(error?.message ?? error);
  return /AXUIElementPerformAction/.test(text) && /returned -25202\b/.test(text);
}

/** `clickNotification` 可重读重试的错误族：只有「动作确定没执行」的两类。 */
export function isRetryableNotificationClickError(error) {
  return isStaleIndexError(error) || isInvalidElementError(error);
}

/**
 * 「暂停等人点击」模式（`LUMIR_ACCEPTANCE_MANUAL_CLICK=1`）：`clickNotification` 不发 AXPress，
 * 打印要点的标题 / 正文，等人点完后创建标记文件。标记文件路径与超时：
 * `LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER`（缺省 `/tmp/lumir-acceptance-manual-click-<runner pid>.done`——
 * 带 pid，并行或残留的另一条跑批的标记不会被认成本次）、
 * `LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS`（缺省 180000）。超时判 INVALID（人没到场是环境项）。
 * 判据不变：点击后的 `cron_click` / 运行断言照旧，人点了但没有 `cron_click` 照样 FAIL。
 */
export function manualClickConfig(env = process.env, { pid = process.pid } = {}) {
  if (env.LUMIR_ACCEPTANCE_MANUAL_CLICK !== "1") return null;
  const timeoutMs = Number(env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS ?? 180_000);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new InfraError(`LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS 不是正整数：${env.LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS}`);
  }
  return { marker: env.LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER || `/tmp/lumir-acceptance-manual-click-${pid}.done`, timeoutMs };
}

/**
 * 重新附着后把 runner 的「当前实例」切到新 pid：之后的 AX 读取、截图、expectAppGone 都读 `ctx.pid`，
 * 只记 `vars.cronRelaunchPid` 而不改 `ctx.pid` 时，断言仍读已退出的旧实例（252 现场：重新附着到
 * pid 24261 后 AX 仍报 pid 24171、截图未取到）。唯一写入点，单测钉住。
 */
export function adoptRelaunchedPid(ctx, vars, pid) {
  ctx.pid = pid;
  vars.cronRelaunchPid = pid;
}

/** 人工点击标记的宽限（毫秒）：进入等待前这么久之内的 touch 仍算本次确认。 */
export const MANUAL_CLICK_GRACE_MS = 3_000;

/**
 * 人工点击等待窗口里采样到的 AX 正文片段（每段一次采样）上，判「短暂 UI」文本是否曾出现：
 * 任一段命中即算出现。不把多段拼成一个串再判——跨采样边界的子串 / 跨行正则会因此假命中
 * （REVIEW.md「断言等价于子串」条的同族：判据要跑在真实采样形态上，不是拼接后的形状）。
 */
export function transientAxObserved(samples, pattern) {
  if (!Array.isArray(samples) || samples.length === 0) return false;
  const m = matcher(pattern);
  return samples.some((text) => typeof text === "string" && m.test(text));
}

/**
 * 人工点击等待期间的后台 AX 采样器：发现「点击拉起的新 bundle 实例」后读它的 AX，把每次采样的
 * 正文 push 进 samples（供 transientAxObserved 给后续 ax.has 断言兜底）。采样失败
 * （pid 尚未出现 / 新实例 AX 未就绪 / 主窗不可判定）静默跳过——这只是「尽量多看一眼」，最终判据
 * 仍由 live 读取兜底，不放宽判据（从没采到命中的文本，断言照旧 FAIL）。
 *
 * findPid / entry / previousPid 可注入（自测用）：生产调用点是 findBundleAppPid +
 * bundleEntryPath() + 点击前的 ctx.pid。只认「新出现的、不同于点击前实例」的 pid，避免把
 * 点击前仍在运行的旧实例界面当成本次点击的短暂 UI。
 */
export function manualTransientSampler({ cu, samples, findPid, entry, previousPid }) {
  return async () => {
    let pid = null;
    try {
      pid = findPid(entry);
    } catch {
      return;
    }
    if (pid === null || pid === previousPid) return;
    try {
      const ax = await readAx(cu, pid);
      samples.push(ax.text);
    } catch {
      /* 采样失败静默跳过 */
    }
  };
}

/**
 * 人工点击「短暂 UI」采样器的**缺省装配**：无 bundle（bundleEntryPath() 为 null）时返回 null（不采样），
 * 否则用 findBundleAppPid 发现点击拉起的新实例并采样。生产走这里；自测用 ctx.manualTransientSample
 * 注入替身（与 ctx.injectDrag / ctx.tryForeground 同一口径），不必碰真实 ps / bundle。
 */
export function defaultManualTransientSample({ cu, samples, previousPid }) {
  const entry = bundleEntryPath();
  if (entry === null) return null;
  return manualTransientSampler({ cu, samples, findPid: findBundleAppPid, entry, previousPid });
}

/**
 * 人工点击的等待：等标记文件出现；超时抛 InfraError（INVALID）。
 *
 * 新旧判据按 **mtime** 而不是「进入时先删」：人点得快、在提示打印出来之前就 touch 了（陪同的
 * agent 按口头确认代为 touch 时尤其常见），「先删」会把这次确认吞掉、干等到超时。因此 mtime 不早于
 * `since`（缺省 = **本次进入**时刻减 `MANUAL_CLICK_GRACE_MS`）的标记即算本次确认；更早的是上一次
 * 等待（含超时后迟到的 touch）或上一条跑批的残留，删掉再等。`since` 每次进入重取，不用 runner 启动
 * 时刻——否则前一次超时后迟到的 touch 会被下一次等待当成确认。
 * 用掉即删。
 */
export async function waitManualClick({
  title,
  body,
  marker,
  timeoutMs,
  evidence,
  since = Date.now() - MANUAL_CLICK_GRACE_MS,
  print = (t) => process.stderr.write(t),
  sample = null,
}) {
  const fresh = () => {
    try {
      return statSync(marker).mtimeMs >= since;
    } catch {
      return false;
    }
  };
  if (existsSync(marker) && !fresh()) await rm(marker, { force: true });
  const what = `标题「${title}」${body ? `、正文「${body}」` : ""}`;
  print(
    `\n>>> 人工点击：请在通知中心 / 横幅上点 Lumir 的通知 ${what}（点正文，不要点清除）。\n` +
      `>>> 点完后执行：touch ${marker}（${Math.round(timeoutMs / 1000)}s 内）\n`,
  );
  evidence.record({ kind: "note", text: `clickNotification 人工模式：等人点击 ${what}，标记文件 ${marker}` });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (sample) {
      try {
        await sample();
      } catch {
        /* 采样失败不打断等待：它只是给「短暂 UI」断言多一次看到的机会 */
      }
    }
    if (fresh()) {
      await rm(marker, { force: true });
      evidence.record({ kind: "note", text: "clickNotification 人工模式：收到人工点击确认（标记文件出现）" });
      return;
    }
    await sleep(500);
  }
  throw new InfraError(`人工点击 ${timeoutMs}ms 内没有确认（标记文件 ${marker} 未出现）——环境项，不是产品缺陷`);
}

/**
 * 通知条目的定位判据（M617 抽成单一实现）：`AXGroup` 的 `raw` 同时含标题与正文。
 *
 * 通知标题 = cron 任务 id、正文 = 到点 / 已完成 / 运行失败；同一任务的 trigger / result 两档
 * 标题相同，靠正文区分。wait / click / 套件自测共用这一份，别各写一遍
 * （REVIEW.md 「同一语义两处真源」条）。
 */
export function notificationMatches(nodes, { title, body }) {
  return nodes.filter(
    (n) => n.role === "AXGroup" && n.raw.includes(title) && (body === undefined || n.raw.includes(body)),
  );
}

/**
 * 基线快照 = 匹配条目的**多重集合**（签名 → 出现次数），签名取条目的 AX 原文。
 *
 * 为什么是多重集合而不是集合（M617，finding
 * `20261020-worker-m616-bug-waitfornotification-run-ax`）：更早一次 run 投递的同标题通知在
 * NotificationCenter 的 AX 树里存活数分钟（M616 实测：约 6 分钟后仍被命中，等待因此提前约 56s
 * 返回，随后的日志断言在事件落盘前执行 ⇒ 假红）。而**同一条任务的新旧通知在 AX 里逐字相同**
 * （label 只有 `(Lumir, <task>, <body>)`，没有时间戳 / 投递 id 这类可区分字段），单看一条根本
 * 分不出新旧——能判的只有「同签名条目比基线多出来的那条一定是新的」。因此：
 *   - 基线里有 0 条 ⇒ 任何匹配条目都算新投递；
 *   - 基线里有 1 条 ⇒ 必须看到第 2 条同签名条目才算新投递（旧条目被系统清掉、新条目又恰好
 *     同签名时这条会等不到——方向是安全的：超时判 FAIL，不会把旧条目当新投递放行）。
 */
export function notificationBaseline(nodes, spec) {
  const counts = new Map();
  for (const node of notificationMatches(nodes, spec)) {
    counts.set(node.raw, (counts.get(node.raw) ?? 0) + 1);
  }
  return counts;
}

/**
 * 相对基线**新出现**的条目；没有返回 null（M617）。
 *
 * 同签名条目（标题 / 正文逐字相同）在 AX 里没有可区分字段，新旧只能按**列表位置**挑：本函数按
 * 文档顺序取第一条「出现次数超出基线」的条目，即列表顶部那条（macOS 把新投递插在列表顶部）。
 * 位置判错的后果是点到了旧条目——随后的 `cron_click` 日志断言会判红，不会假绿；`clickNotification`
 * 另有一条「拿不到可辨的新条目时退回顶部条目」的兜底（见 findNotificationNode 的
 * `fallbackToExisting`）。
 *
 * **已知的保守角落（M617 真机探针实测，2026-10-21 07:38–07:40）**：基线里 1 条旧条目 → 旧条目
 * 在等待中过期（通知中心日志 `Dismissing`，banner 存活 ~32s）→ 新投递到达时**同签名**（同任务
 * id、同正文），当前匹配数 1 与基线 1 相等，判不出「新投递」，等待会超时判 FAIL。方向是安全的
 * （M616 的「旧条目让等待提前返回」不会再发生：旧条目在基线里，永远不算新），但同文替换场景
 * 下这条等待不可用——场景若要判「本次确实投递」，用 `waitForFile` 等 `cron_notified` 落盘。
 * 替代方案（把「匹配数掉到基线以下再回升」当新投递）**未采用**：AX 快照偶发退化（只剩菜单栏）
 * 也会让匹配数暂时归零，回升时会把旧条目误判成新投递——正是本 finding 要消灭的形态。
 */
export function pickFreshNotification(nodes, spec, baseline) {
  const seen = new Map();
  for (const node of notificationMatches(nodes, spec)) {
    const appeared = (seen.get(node.raw) ?? 0) + 1;
    seen.set(node.raw, appeared);
    if (appeared > (baseline.get(node.raw) ?? 0)) return node;
  }
  return null;
}

/** 基线 / 当前读数的证据串：`2 条（…；…）`，给 steps.md 复盘「等的时候在场几条」。 */
function describeNotificationSet(nodes) {
  if (nodes.length === 0) return "0 条";
  return `${nodes.length} 条：${nodes.map((n) => n.raw).join("；")}`;
}

/**
 * 轮询通知中心 AX 树，找到标题/正文都匹配、且相对基线**新出现**的通知条目（`AXGroup`，label
 * 形如 `(Terminal, acc-cron-click, 到点)`）。
 *
 * 为什么必须轮询：横幅只在屏幕上停留几秒，错过那一刻就再也点不到——先 sleep 再点会永远点空。
 * 因此「等通知」与「点通知」都走本函数，命中即返回（第几次读取、pid 与条目原文一并进证据）。
 *
 * 新鲜度判据（M617，见 `notificationBaseline`）：等待类用法在**动作开始时**快照当前匹配条目
 * 作为基线（记进证据），只认基线之外的新条目——更早一次 run 的同标题条目不再能满足等待。
 * `snapshotBaseline` 由 `waitForNotification` 传；`clickNotification` 用它留下的基线。
 */
async function findNotificationNode(
  cu,
  {
    title,
    body,
    timeoutMs = 20_000,
    evidence,
    action,
    baseline = null,
    snapshotBaseline = false,
    fallbackToExisting = false,
  },
) {
  const pid = notificationCenterPid();
  const spec = { title, body };
  const deadline = Date.now() + timeoutMs;
  const startedAt = Date.now();
  let lastText = "";
  let lastMatches = [];
  let base = baseline;
  for (let attempt = 1; ; attempt += 1) {
    const ax = await readAx(cu, pid);
    lastText = ax.text;
    lastMatches = notificationMatches(ax.nodes, spec);
    if (base === null && snapshotBaseline) {
      // 第一次读取同时充当基线快照：动作开始时**已经在场**的匹配条目一律算旧条目。
      base = notificationBaseline(ax.nodes, spec);
      evidence.record({
        kind: "note",
        text:
          `${action} 基线快照（pid ${pid}）：动作开始时匹配 title=${JSON.stringify(title)}` +
          `${body === undefined ? "" : `、body=${JSON.stringify(body)}`} 的条目 ${describeNotificationSet(lastMatches)}` +
          "——等待期间只认基线之外新出现的条目（更早一次 run 的同标题条目不算）",
      });
    }
    if (base === null) base = new Map();
    const node = pickFreshNotification(ax.nodes, spec, base);
    if (node) {
      evidence.record({
        kind: "note",
        text:
          `${action} 第 ${attempt} 次读取通知中心（pid ${pid}）命中：${node.raw}` +
          `（title=${JSON.stringify(title)}${body === undefined ? "" : `，body=${JSON.stringify(body)}`}；` +
          `用时 ${Date.now() - startedAt}ms，基线 ${base.size} 个签名 → 当前匹配 ${lastMatches.length} 条）`,
      });
      return { pid, node, baseline: base, matches: lastMatches };
    }
    if (fallbackToExisting && lastMatches.length > 0) {
      // 只给 click 用：前置 waitForNotification 已经证明「新投递发生过」，但同签名新旧不可辨
      // （旧条目在同一时刻被系统清掉、新条目同文）时按位置退回列表顶部那条——比空等 20s 再判
      // 「通知不在场」更接近真实成因。点击目标对不对由场景自己的 cron_click 日志断言兜底。
      evidence.record({
        kind: "note",
        text:
          `${action} 第 ${attempt} 次读取：没有可辨的新条目（基线 ${base.size} 个签名，当前匹配 ` +
          `${lastMatches.length} 条），退回列表顶部那条：${lastMatches[0].raw}`,
      });
      return { pid, node: lastMatches[0], baseline: base, matches: lastMatches };
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `${action} 超时（${timeoutMs}ms / ${attempt} 次读取）：通知中心 AX 树里找不到` +
          `${snapshotBaseline ? "基线之后新出现的" : ""}标题含 ${JSON.stringify(title)}` +
          `${body === undefined ? "" : `、正文含 ${JSON.stringify(body)}`} 的 AXGroup` +
          `（基线 ${base.size} 个签名；当前匹配 ${describeNotificationSet(lastMatches)}）。` +
          `最后一份 NotificationCenter AX 树：\n${lastText.slice(0, 1500)}`,
      );
    }
    await sleep(400);
  }
}

/** `do: waitForNotification` 的入参校验（运行期 fail-loud，与 `--check` 同口径）。 */
// ── 验收专用「模拟 tap」探针（change add-acceptance-tap-probe-dec23）─────────────────────────
//
// 探针把一条模拟响应按**与真实 tap 完全相同的入队 / 归一化 / 处理链路**送进验收 bundle：套件写触发
// 文件 → Rust 侧 `acceptance_tap_probe` 线程读它 → `cron::normalize_action(系统动作标识)` →
// `notify::report_response(request_id, action)` → 平台层缓冲 → `drain_platform_responses` →
// `handle_click_request` → `accept_click` → `handle_click`。**不绕过任何一环**（探针 MUST NOT 直接调
// `handle_click`），因此「点通知 → 应用内后果」这条链路可以被机器驱动，不依赖人点。
//
// 不覆盖的一段：OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程 / 按 bundle id 拉起
// 进程」。跨进程段落的做法是套件自己重新拉起应用，再向**新进程**注入模拟 tap（新进程的进程内上下文表
// 是空的，来源因此由链路自己判成 `relaunch`）。

/** 触发文件名（相对 `<隔离配置>/lumir`；与 `src-tauri/src/acceptance_tap_probe.rs` 逐字同名）。 */
export const TAP_PROBE_TRIGGER_FILE = "acceptance-tap-probe.json";
/** 回执文件名（相对 `<隔离配置>/lumir`）。 */
export const TAP_PROBE_RECEIPT_FILE = "acceptance-tap-probe.receipt.json";
/** 系统默认动作标识（点通知本体）：探针按**原始系统标识**交给 `cron::normalize_action`。 */
export const UN_DEFAULT_ACTION_IDENTIFIER = "com.apple.UNNotificationDefaultActionIdentifier";
/** 台账里 `kind` 的闭集合（`cron::NoticeKind` 的 serde 形态）。 */
export const TAP_PROBE_KINDS = new Set(["trigger", "result", "failure"]);
/** `cron_click.source` 的闭集合（`cron::ClickSource`）。 */
export const TAP_PROBE_SOURCES = new Set(["in-process", "relaunch"]);
/** 模拟 tap 步骤允许的键（拼错即静默不生效，按本套件同一口径静态挡掉）。 */
const TAP_PROBE_KEYS = ["do", "name", "task", "kind", "requestId", "source", "timeoutMs", "expect"];

/** `do: simulateNotificationTap` 的形状问题（`null` = 合法）。静态校验与运行期共用这一份判据。 */
export function simulateTapProblem(step) {
  const hasTask = typeof step.task === "string" && step.task.trim() !== "";
  const hasRequestId = typeof step.requestId === "string" && step.requestId.trim() !== "";
  if (!hasTask && !hasRequestId)
    return "需要 task（cron 任务 id，从台账取 request_id）或 requestId（显式给出）至少一项";
  if (step.task !== undefined && !hasTask) return "task 需要非空字符串（cron 任务 id）";
  if (step.requestId !== undefined && !hasRequestId) return "requestId 需要非空字符串";
  if (step.kind !== undefined && !TAP_PROBE_KINDS.has(step.kind))
    return `kind 只能是 ${[...TAP_PROBE_KINDS].join(" / ")}，实际 ${JSON.stringify(step.kind)}`;
  if (step.source !== undefined && !TAP_PROBE_SOURCES.has(step.source))
    return `source 只能是 ${[...TAP_PROBE_SOURCES].join(" / ")}，实际 ${JSON.stringify(step.source)}`;
  if (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs <= 0))
    return `timeoutMs 需要正整数，实际 ${JSON.stringify(step.timeoutMs)}`;
  for (const key of Object.keys(step)) {
    if (!TAP_PROBE_KEYS.includes(key))
      return `未知键 ${key}（拼错即静默不生效，允许：${TAP_PROBE_KEYS.join(" / ")}）`;
  }
  return null;
}

/** 运行期规格（`simulateTapProblem` 已判过形状）。 */
export function simulateTapSpec(step) {
  const problem = simulateTapProblem(step);
  if (problem) throw new Error(`do=simulateNotificationTap ${problem}`);
  return {
    task: step.task ?? null,
    kind: step.kind ?? "trigger",
    requestId: step.requestId ?? null,
    source: step.source ?? null,
    timeoutMs: step.timeoutMs ?? 20_000,
  };
}

/**
 * 从 `cron-state.json` 的通知台账里挑目标通知的 request_id。
 *
 * **为什么台账可靠**：`register_notice` 在投递成功的同一 tick 把条目写进内存台账，紧接着的
 * `mark_fired` / `persist_state` 把它原子落盘（结果 / 失败通知同理）——也就是「系统确认送达」之后、
 * 任何点击可能发生之前，磁盘上就有这条 request_id；它同时是产品跨进程通道自己读的那份真源
 * （`resolve_context` 的 `state.notice(request_id)`），套件读的是同一个文件，不是另造一份映射。
 *
 * 同任务同种类可能有多条（多次投递）：取 request_id 尾部毫秒段最大的一条；尾部解析不出来时按
 * 字符串序取最大（方向安全：取到的不是本次那条时，随后的 `cron_click` 断言会判红，不会假绿）。
 */
export function pickNoticeRequestId(state, { task, kind } = {}) {
  const notices = state?.notices ?? {};
  const candidates = Object.entries(notices)
    .filter(([, record]) => record?.task === task && (kind === undefined || record?.kind === kind))
    .map(([requestId]) => requestId);
  if (candidates.length === 0) return { requestId: null, candidates: [] };
  const millisOf = (id) => {
    const hit = /-(\d+)$/.exec(id);
    return hit ? Number(hit[1]) : Number.NaN;
  };
  const sorted = [...candidates].sort((a, b) => {
    const ma = millisOf(a);
    const mb = millisOf(b);
    if (Number.isFinite(ma) && Number.isFinite(mb) && ma !== mb) return mb - ma;
    return b.localeCompare(a);
  });
  return { requestId: sorted[0], candidates: sorted };
}

/**
 * 等探针回执。三种结局各有各的归类：
 *   - 回执 `ok=true` 且 id 相符 ⇒ 注入已进平台层缓冲；
 *   - 回执 `ok=false` / id 不符 ⇒ 探针在（构建带了 feature），是触发内容或残留回执的问题 ⇒ `InfraError`；
 *   - 超时没有回执 ⇒ 探针不在场（验收构建没带 `--features acceptance-tap-probe`）⇒ `InfraError`。
 * 两者都是环境 / 基建项（INVALID，退出码 2），不是产品判红。
 */
export async function waitForTapProbeReceipt({
  receiptPath,
  id,
  timeoutMs = 20_000,
  sleepFn = sleep,
  readTextFn = readText,
}) {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 1; ; attempt += 1) {
    let text = null;
    try {
      text = await readTextFn(receiptPath);
    } catch {
      text = null;
    }
    if (text !== null) {
      let receipt = null;
      try {
        receipt = JSON.parse(text);
      } catch {
        throw new InfraError(`模拟 tap 回执不是合法 JSON（${receiptPath}）：${text.slice(0, 200)}`);
      }
      if (receipt?.ok === true && receipt.id === id) return receipt;
      if (receipt?.ok !== true) {
        throw new InfraError(
          `模拟 tap 探针拒绝了触发：${receipt?.error ?? "回执没有 ok=true"}（回执 ${receiptPath}）`,
        );
      }
      throw new InfraError(
        `模拟 tap 回执 id 不符（期望 ${id}，实际 ${receipt?.id}）：上一次注入的回执没清干净（${receiptPath}）`,
      );
    }
    if (Date.now() >= deadline) {
      throw new InfraError(
        `模拟 tap 探针在 ${timeoutMs}ms 内没有回执（${receiptPath}，第 ${attempt} 次读取）：` +
          "验收构建必须带 `--features acceptance-tap-probe`（node scripts/acceptance/build-bundle.mjs 已打开）；" +
          "探针缺席是环境项，不是产品缺陷",
      );
    }
    await sleepFn(200);
  }
}

function notificationSpec(step, action) {
  if (typeof step.title !== "string" || step.title.trim() === "") {
    throw new Error(`do=${action} 需要非空的 title（通知标题 = cron 任务 id）`);
  }
  if (step.body !== undefined && typeof step.body !== "string") {
    throw new Error(`do=${action} 的 body 需要字符串（通知正文：到点 / 已完成 / 运行失败）`);
  }
  if (step.timeoutMs !== undefined && !(Number.isFinite(step.timeoutMs) && step.timeoutMs > 0)) {
    throw new Error(`do=${action} 的 timeoutMs 需要正数`);
  }
  if (step.fresh !== undefined && typeof step.fresh !== "boolean") {
    throw new Error(`do=${action} 的 fresh 需要布尔值（false = 接受动作开始前已在场的匹配条目）`);
  }
  if (step.fresh !== undefined && action !== "waitForNotification") {
    throw new Error(`do=${action} 不接受 fresh（新鲜度判据只属于 waitForNotification）`);
  }
  return {
    title: step.title,
    body: step.body,
    timeoutMs: step.timeoutMs ?? 20_000,
    fresh: step.fresh ?? true,
  };
}

async function doAction(step, { ctx, cu, scenario, vars, pid, evidence }) {
  const p = pid();
  // finding-727 P3-1：vault 动作的未知键在运行期同样 fail-loud（run.mjs 正常路径不复跑
  // checkScenario）；`vaultRm` 上误写 `vault: second` 这类错误不得静默落回主 vault。
  const vaultKeyProblem = vaultActionUnknownKeysProblem(step);
  if (vaultKeyProblem) throw new StepError(vaultKeyProblem);
  switch (step.do) {
    case undefined:
    case "none":
      return;
    case "settle":
      return settleAction(cu, p, evidence);
    case "waitFor": {
      // 轮询「某个状态成立」直到超时（M296）——**状态驱动**的等待，与 `settle` 分工不同：
      // `settle` 判的是「界面此刻静止」（连续两次 AX 快照逐字节一致），**不能**当「等一件异步
      // 活儿干完」用：change vault-open-ignore-set 把打开段移出 IPC 主线程之后，装载期间界面
      // 保持响应、快照逐字节不变 ⇒ `settle` 会在装载**途中**就返回（M296 首跑实测：它返回时
      // AX 里还是旧 vault 的标签栏 + 装载指示在场）。场景要「等装载完成 / 等某个按键生效」就得
      // 用本动作轮询一个**可观测的终态**。
      //
      // 判据形态与 `ax` 断言同源（`matcher()`：字符串按子串、`/…/` 按正则，正则带 `m` 标志）。
      // 命中不到就每 700ms 再读一次（一次 `readAx` 本身是秒级往返，实际采样间隔因此是秒级）；
      // 超时抛错 —— 如实判 FAIL，不静默放过。成立时把「第几次读取成立 / 耗时」记进证据。
      const spec = step.waitFor ?? {};
      const has = spec.has ?? [];
      const not = spec.not ?? [];
      // **运行期兜底**（M296 r2 评审 P2-3）：`--check` 会挡空清单，但 `run.mjs` 的正常执行路径
      // **不**复跑 `checkScenario`——只走 `--check` 的话，一份空清单能落到真机批里并**静默全过**
      // （第一轮读取即判成立）。这正是本套件最该挡的假绿形态，因此运行期与静态校验同口径 fail-loud
      // （与 `vaultSparse` 的运行时 size 复核同一惯例）。
      if (!has.length && !not.length) {
        throw new Error("do=waitFor 需要 waitFor.has / waitFor.not 至少一项非空（双空即恒真，不判任何东西）");
      }
      const timeoutMs = step.timeoutMs ?? 60_000;
      const deadline = Date.now() + timeoutMs;
      const startedAt = Date.now();
      for (let attempt = 1; ; attempt += 1) {
        const ax = await readAx(cu, p);
        const missing = has.filter((s) => !matcher(s).test(ax.text));
        const present = not.filter((s) => matcher(s).test(ax.text));
        if (missing.length === 0 && present.length === 0) {
          evidence.record({
            kind: "note",
            text: `do=waitFor 第 ${attempt} 次读取成立（用时 ${Date.now() - startedAt}ms）`,
          });
          return;
        }
        if (Date.now() >= deadline) {
          throw new Error(
            `do=waitFor 超时（${timeoutMs}ms / ${attempt} 次读取）：` +
              `${missing.length ? `仍缺 ${JSON.stringify(missing)}；` : ""}` +
              `${present.length ? `仍出现（要求不出现）${JSON.stringify(present)}；` : ""}` +
              "——若是装载类等待，先核错因是不是「等的是 settle 而不是状态」（本动作的注释）。",
          );
        }
        await sleep(700);
      }
    }
    case "waitForFile": {
      // 轮询**磁盘事实**直到成立（M616）。与 `waitFor`（AX 终态）同一分工：场景要「等日志里
      // 出现某个事件」时，此前只能靠 `sleep` 猜时长，或者借通知横幅——而横幅会被**更早一次 run
      // 的同标题通知**满足（M616 现场：通知列表在 NotificationCenter 的 AX 树里存活数分钟，
      // `waitForNotification` 在到点前 56s 就命中了上一次批的同名通知，随后的日志断言在事件落盘
      // 之前执行 ⇒ 假红）。M617 已给通知等待加了新鲜度基线（见 findNotificationNode），但「等
      // 某个日志事件」仍应直接读那份日志：等待与判定同源。
      //
      // 判据：路径口径与 `file` 断言同源（`env:` / vault 相对 / 绝对 / glob 取 mtime 最新一份）；
      // `has` / `exact` / `changedSince` / `jsonl` / `count` 写多个时**同时成立**才返回；文件不存在
      // = 未成立（继续轮询）。`exact` / `changedSince`（2026-12-09）：保存后的正向磁盘断言必须先
      // 等**同一个事实**成立——`⌘S` 的写盘与断言读盘会抢跑（真机 266p 实测：⌘S 后约 400ms 读到的
      // 还是旧字节，下一条基线才看到写入落地）。
      const spec = step.waitForFile ?? {};
      if (typeof spec.path !== "string" || spec.path === "")
        throw new Error("do=waitForFile 需要非空 path（与 file 断言同一路径口径）");
      if (
        spec.has === undefined &&
        spec.jsonl === undefined &&
        spec.count === undefined &&
        spec.exact === undefined &&
        spec.changedSince === undefined
      )
        throw new Error("do=waitForFile 需要 has / jsonl / count / exact / changedSince 至少一项（否则等价于「等文件出现」，判据不明确）");
      const has = spec.has === undefined ? null : matcher(spec.has);
      const exact = spec.exact === undefined ? null : String(spec.exact);
      const changedSince = spec.changedSince === undefined ? null : spec.changedSince;
      if (changedSince !== null) {
        const base = vars[changedSince];
        if (!base) throw new Error(`do=waitForFile 的 changedSince 基线 ${changedSince} 未记录（先 do: record）`);
        if (base.isDir)
          throw new Error(`do=waitForFile 的 changedSince 基线 ${changedSince} 是目录：sha256 类判据对目录没有可观测量`);
      }
      const count =
        spec.count === undefined
          ? null
          : { show: matcher(spec.count.pattern).show, pattern: spec.count.pattern, exact: spec.count.exact };
      const want = spec.jsonl ?? null;
      const timeoutMs = step.timeoutMs ?? 120_000;
      const deadline = Date.now() + timeoutMs;
      const startedAt = Date.now();
      let last = `（${spec.path} 不存在）`;
      for (let attempt = 1; ; attempt += 1) {
        const file = await resolveSpecFile(spec.path);
        const info = await fileInfo(file);
        const content = info && !info.isDir ? await readText(file).catch(() => null) : null;
        if (content !== null) {
          const detail = [];
          let ok = true;
          if (has !== null) {
            ok = has.test(content);
            detail.push(`has ${has.show}=${ok}`);
          }
          if (ok && exact !== null) {
            ok = content === exact;
            detail.push(`exact=${ok}（期望 ${exact.length} 字符，实际 ${content.length} 字符）`);
          }
          if (ok && changedSince !== null) {
            const base = vars[changedSince];
            ok = info.sha256 !== base.sha256;
            detail.push(`changedSince ${base.sha256} -> ${info.sha256}=${ok}`);
          }
          if (ok && count !== null) {
            // 与 `file.count` 同一份判定（`countContentMatches`）：整篇内容里的出现次数。
            const n = countContentMatches(content, count.pattern);
            ok = n === count.exact;
            detail.push(`count ${count.show}=${n}（期望 ${count.exact}）`);
          }
          if (ok && want !== null) {
            ok = findJsonlRecord(content, want) !== null;
            detail.push(`jsonl ${JSON.stringify(want)}=${ok}`);
          }
          if (ok) {
            evidence.record({
              kind: "note",
              text: `do=waitForFile 第 ${attempt} 次读取成立（用时 ${Date.now() - startedAt}ms；${file}）`,
            });
            return;
          }
          last = `${file}：${detail.join("，")}；内容前 200 字 ${JSON.stringify(content.slice(0, 200))}`;
        }
        if (Date.now() >= deadline)
          throw new Error(`do=waitForFile 超时（${timeoutMs}ms / ${attempt} 次读取）：${last}`);
        await sleep(500);
      }
    }
    case "expectAppGone": {
      // 只判 **runner 当前实例**：pid 来自 ctx.pid（doAction 顶部的 p），场景 YAML 不能传
      // pid / shell（静态校验拒绝这些键）。这是「受控退出真的结束了进程」的机器判据——
      // 后续 `do: restart` 会先 stopApp，重启后的读数区分不了「命令退出」与「被收掉」。
      if (!Number.isInteger(p) || p <= 0) {
        throw new InfraError("do=expectAppGone 没有 runner 当前实例 pid（ctx.pid 缺失）");
      }
      const timeoutMs = step.timeoutMs ?? 15_000;
      const result = await waitForAppExit(p, { timeoutMs });
      if (!result.gone) {
        throw new StepError(
          `do=expectAppGone 超时（${timeoutMs}ms）：app 进程 pid ${p} 仍在——` +
            "受控退出没有结束进程（不是被后续 restart 的 stopApp 收掉）",
        );
      }
      evidence.record({
        kind: "note",
        text: `do=expectAppGone：原实例 pid ${result.pid} 已退出（等待 ${result.waitedMs}ms）`,
      });
      return;
    }
    case "sleep": {
      // 人工窗口的提示（opt-in：LUMIR_ACCEPTANCE_ANNOUNCE=1）：套件不实时打印步骤，人不知道窗口何时开始。
      // 开窗时把步骤名打到 stdout 并朗读，结束时朗读「时间到」。只读出提示，不碰任何应用。
      const announce = process.env.LUMIR_ACCEPTANCE_ANNOUNCE === "1" && /^人工窗口/.test(step.name ?? "");
      const say = (text) => {
        try { // spawn 找不到程序时异步发 'error'，try/catch 接不住；不监听会让跑批崩掉。
          spawn("/usr/bin/say", ["-v", "Tingting", text], { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* 朗读失败不影响跑批 */ }
      };
      if (announce) {
        process.stdout.write(`MANUAL-WINDOW start ${new Date().toISOString()} ${step.name}\n`);
        // 念出要做的事：去掉「人工窗口 N 秒——」前缀、「先点一下 Lumir 标题栏，」与括号里的备注。
        const action = step.name
          .replace(/^人工窗口\s*\d+\s*秒——/, "")
          .replace(/^先点一下 Lumir 标题栏，/, "")
          .replace(/（[^）]*）/g, "")
          .replace(/\bshi\b/g, "s h i")
          .replace(/\bxyz\b/g, "x y z");
        // 只有步骤本身要求点标题栏时才念这一句；有的窗口明确要求「不要动鼠标」。
        const clickFirst = /先点一下 Lumir 标题栏/.test(step.name);
        say(`开始。${clickFirst ? "点标题栏，然后" : ""}${action.replace(/^矩形仍在：/, "")}`);
      }
      await sleep(step.ms ?? 1000);
      if (announce) {
        process.stdout.write(`MANUAL-WINDOW end ${new Date().toISOString()}\n`);
        say("时间到，请停手。");
      }
      return;
    }
    case "scroll": {
      // 滚动（M379 接入；早期 backlog 表达力缺口的「缺 `scroll` 动作」项，原文见 git 历史，
      // 现行动作见 README 的 `scroll` 条）：此前只有 `lib/cu.mjs:184` 的 MCP 封装，场景 DSL
      // 里没有这个动作——「先滚动容器再断言」类场景因此写不出来（受影响的是「左栏滚到中部后
      // ⌘O 浮层被裁」这类定位缺陷，判据只能退回代码级复算）。
      //
      // 定位方式与 KimiCU 同形，**只透传写了的字段**：`target` 给节点（取 index，滚那个滚动区）
      // 或 `{x,y}`（**窗口点**，M762 起）；也可在 step 上直接写 `page`（整页，正上负下）/ `dx`/`dy`
      //（行式增量）/ `index`。自报 `ok:false`（没检测到位移 / 已到末尾）由 cu.scroll 一律抛错
      // ——不静默放过：后面的「某行在视口内」类断言会对着没滚动的现场判红/假绿（README 同条）。
      //
      // **先取一次 mode=full 快照**（M252 三轮探针的 ①：点路径不带图时报 `no cached geometry —
      // call get_app_state first`，KimiCU 的 scroll 依赖最近一次快照的几何）。它同时给出
      // 「窗口点 → 截图像素」的换算比例（KimiCU 的 scroll 只吃截图像素）。
      //
      // **`{x,y}` 的单位是窗口点**（M762）：与 `clickEditor` 的 dx/dy、`pixel.patch` 同一条纪律——
      // 落点是物理量，上游改截图长边（KimiCU 0.6.8：1152 → 2048）不该把它搬到别处。2026-10-28
      // 的 224 现场：`{x:900, y:350}` 在 1152 密度落到窗口 (938,365)（harness pane 里），到 2048
      // 密度只剩 (527,205)——那是左侧编辑器，滚的是编辑器、transcript 没动。KimiCU 的 scroll 通道
      // 与滚轮兜底因此共用**同一份**换算（`pointToShotPx`），只有一处会错。
      const snapshot = await readAx(cu, p, { mode: "full" });
      const t = step.target;
      let index = step.index;
      let node = null;
      let shotTarget;
      if (t && t.x === undefined) {
        node =
          t.any !== undefined
            ? findByAny(snapshot.nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
            : findNode(snapshot.nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
        if (!node) throw new Error(`scroll：找不到目标节点 ${JSON.stringify(t)}`);
        index = node.index;
      } else if (t) {
        const bounds = windowBounds(snapshot.text);
        const shot = screenshotSize(snapshot.text);
        if (!bounds || !shot) {
          throw new Error(
            "scroll：AX 快照缺窗口矩形（captured_bounds）或截图尺寸，算不出「窗口点 → 截图像素」的换算" +
              "（target {x,y} 的单位是窗口点，不是截图像素）",
          );
        }
        shotTarget = pointToShotPx({ pt: t, bounds, shot });
      }

      // wheel 兜底（M644）：KimiCU 的 scroll 在本 app 上从未产出过位移（M252 / M379 的通道
      // 边界，见下方错误文案），滚轮注入因此是唯一可能真正滚起来的通道（swift + CGEvent
      // mode 8，与 doubleClick / drag 同一条已验证通路）。只在 KimiCU 失败时启用、只在
      // dy / dx 显式给出时启用——`page` 是「视口页」语义，换算成行数要猜视口高度，套件不猜
      //（给 page 的步骤仍按原样报通道边界错误，场景改写成 dy）。
      //
      // **算不出来的原因必须带出来（M761，`planWheelFallback`）**：此前「缺几何 ⇒ 返回 null」，
      // 而 KimiCU 失败时 `if (wheelPlan !== null)` 把兜底分支整段跳过，最后落到一句「通道边界」
      // 的文案——读者看不出「兜底压根没跑，因为几何读不到」。这正是 REVIEW.md「读不到当成空」条
      // 禁止的形态，只是它藏在兜底路径里（2026-10-27 的 header 改名让 224/234 的滚轮兜底这样静默
      // 消失）。现在 `{ reason }` 一律落一条证据 note，并附在最终错误里。
      const wheelPlan = planWheelFallback({
        text: snapshot.text,
        target: shotTarget,
        node,
        page: step.page,
        dy: step.dy,
        dx: step.dx,
      });
      const wheelReady = wheelPlan.point !== undefined;
      const scrollOrExplain = async (args) => {
        // `wheel: true`（M669）：**跳过 KimiCU、直接用 CGEvent 滚轮**。起因是 224 的实测：
        // KimiCU 的 scroll 有时自报「成功」（无异常）却滚的是别的元素——转写面（transcript）
        // 自己的 scrollTop 没变，于是「脱离态 → 浮钮浮现」判据整条红，而证据里没有兜底自报行
        // （兜底只在 KimiCU 报错时启用）。显式声明通道，场景要的「真实滚轮」就不再取决于
        // KimiCU 自报的真假。
        if (step.wheel === true) {
          if (!wheelReady) {
            throw new Error(`do=scroll 的 wheel: true 不可用——${wheelPlan.reason}`);
          }
          const out = await injectWheel(wheelPlan.point, { dy: wheelPlan.dy, dx: wheelPlan.dx });
          evidence.record({
            kind: "note",
            text:
              `scroll：按 step.wheel 直接走 swift + CGEvent 滚轮注入 ` +
              `(dy=${wheelPlan.dy}, dx=${wheelPlan.dx} @屏幕 ${Math.round(wheelPlan.point.x)},${Math.round(wheelPlan.point.y)})｜${out}`,
          });
          await sleep(step.settleMs ?? 700);
          return out;
        }
        try {
          return (await cu.scroll(p, args)).json;
        } catch (e) {
          if (wheelReady) {
            const out = await injectWheel(wheelPlan.point, { dy: wheelPlan.dy, dx: wheelPlan.dx });
            evidence.record({
              kind: "note",
              text:
                `scroll：KimiCU 通道自报「${e.message}」，退到 swift + CGEvent 滚轮注入 ` +
                `(dy=${wheelPlan.dy}, dx=${wheelPlan.dx} @屏幕 ${Math.round(wheelPlan.point.x)},${Math.round(wheelPlan.point.y)})｜${out}`,
            });
            await sleep(step.settleMs ?? 700);
            return out;
          }
          // 兜底不可用也要落证据：否则「KimiCU 说没位移」与「兜底根本没跑」在证据里同形。
          evidence.record({ kind: "note", text: `scroll：滚轮兜底不可用——${wheelPlan.reason}` });
          throw new Error(
            `scroll 失败：${e.message}——KimiCU 的 scroll 在**本 app** 上产不出位移：M252 的三轮探针` +
              "（树行 bbox 中心 × page 正/负、左栏 padding 点、legacy dy）与 M379 在 299 行长文档上的复验" +
              "（编辑器中心点 + dy）都是 no movement / already at end；CM 的 .cm-scroller 与树滚动区都没有" +
              "作为可滚对象暴露给 KimiCU。这是通道边界不是产品缺陷，见 README「已知边界」的滚动条：" +
              "显式写 dy（或 dx）即可启用 M644 的滚轮兜底（lib/cgevent-click.swift mode 8）；" +
              `本次滚轮兜底不可用：${wheelPlan.reason}。finding ` +
              "20260927-worker-vault-switch-fb-improve-scroll-m252。",
          );
        }
      };
      if (t && t.x !== undefined) {
        // 点形态也要带位移量：只给 x/y 时 KimiCU 报 `dy and dx both zero`（M379 探针实测）。
        // `shotTarget` 是窗口点折出来的截图像素（M762）：KimiCU 的 scroll 只吃这个空间。
        return await scrollOrExplain({ x: shotTarget.x, y: shotTarget.y, page: step.page, dx: step.dx, dy: step.dy });
      }
      return await scrollOrExplain({ index, page: step.page, dx: step.dx, dy: step.dy });
    }
    case "modifier": {
      const problem = modifierSpecProblem(step) ?? modifierTransitionProblem(step, vars.__heldMetaSide ?? null);
      if (problem) throw new StepError(problem);
      await noteIfFocusLost(ctx, p);
      requireFrontmostForChords(p, [`meta-${step.side}-${step.phase}`], ctx.readFrontmostPid ?? frontmostPid);
      const inject = ctx.injectModifierCGEvent ?? injectModifierCGEvent;
      // down 在调用前就登记：回执缺失 / 包装失败也可能发生在事件已经投递之后，finally 必须见得到。
      if (step.phase === "down") vars.__heldMetaSide = step.side;
      const out = step.phase === "down"
        ? inject(step.side, "down")
        : releaseModifier(vars, inject);
      evidence.record({ kind: "note", text: `Meta ${step.side} ${step.phase}（cgevent flagsChanged）｜${out}` });
      return out;
    }
    case "key": {
      // 通道路由（M768）：与 `do: keys` 同一份判据与翻译（`channelSpecProblem` / `keyChannel` /
      // `injectChordCGEvent`）。不写 `channel` 的既有步行为一字不变（仍是 KimiCU `press_key`）。
      // 起因同 140：KimiCU 0.6.8 把 `ctrl+a` 特判成 AX 全选、零键盘事件，而 117 / 150 的 ⌃A 走的是
      // 单数形态——不接这条路由，那两步验的仍是「全选」而不是应用自己的 `editor.line-start`。
      // **配置错误先判**（在任何注入 / 抢前台之前）：写错的 channel 不该先产生副作用再报错。
      const channelProblem = channelSpecProblem(step);
      if (channelProblem !== null) throw new StepError(`${channelProblem}——不静默退回驱动 press_key`);
      const route = keyChannel(step, step.key, cu.driverLabel);
      // 会话只允许前置核验过的应用定向键；不进入外部驱动的抢前台或系统输入路径。
      if (ctx.sessionInput) {
        if (route === "cgevent" || step.verify) throw new InfraError("会话不支持该按键通道");
        await ctx.sessionInput.beforeKey?.(step.key);
        return pressKey(cu, p, step.key);
      }
      await noteIfFocusLost(ctx, p);
      if (route === "cgevent") requireFrontmostForChords(p, [step.key]);
      const inject = async () => {
        if (route !== "cgevent") return pressKey(cu, p, step.key);
        const out = injectChordCGEvent(step.key);
        // 通道自证落证据（与 `keys` 分支同一口径）：真机复跑时「走的是哪条通道、投了什么」一眼可查。
        evidence.record({ kind: "note", text: `key「${step.key}」走真键盘事件通道（cgevent: keycode+flags）｜${out}` });
        return out;
      };
      // verify（M507）：chord 的「副作用回读」重试——只给「副作用在 AX 里可读」的 chord 挂
      // （适用面见 runChordVerify 注释）；不给 verify 的既有步行为一字不变（仍是盲发）。
      if (step.verify) return await runChordVerify(cu, p, step, inject, evidence);
      return inject();
    }
    case "keys": {
      // 未显式设置 verify 时，只有以下两个条件都满足才按文本回读和重试：
      //   1) 整串都是单个可打印字符——此时「注入的文本」有唯一语义（拼接起来的串），
      //      才有可判定的期望值；chord（⌘S/⌃N/escape）没有文本语义，且重试会重复触发
      //      副作用（⌘S 再存一次盘、⌃N 再挪一次光标），默认不重发；
      //   2) AX 里有可回读目标——编辑器取 AXTextArea.value，原生 input 取 AX value
      //      （目标怎么选见 keysTarget）。
      // 显式 verify 走下面独立的副作用回读分支。
      /** 注入通道自报的结果（失败诊断用：KimiCU 的 press_key 会报 occluded/ok 等字段；cgevent
       *  通道记 swift 的回读行）。 */
      const results = [];
      // 通道路由（M767；M768 扩到 `do: key`）：只对 chord 键生效，判定集中在 `keyChannel`（与静态
      // 校验同一份口径）。入口先过 `channelSpecProblem`——真机跑批不重跑 checkScenario，把「值拼错 /
      // 没有 chord / 键名不认识」留给运行期静默退回驱动通道，就是 M766 的假红 / 假绿形态。
      // **配置错误先判**（在注入 / 抢前台之前）：写错的 channel 不该先产生副作用再报错。
      const channelProblem = channelSpecProblem(step);
      if (channelProblem !== null) throw new StepError(`${channelProblem}——不静默退回驱动 press_key`);
      if (ctx.sessionInput) {
        // 翻页限受审原件的应用定向键；逐键重新核对焦点和次序，不进入前台补救或重发。
        if (ctx.sessionInput.paging) {
          if (step.channel != null || step.verify != null || step.gapMs !== 500 ||
              !step.keys.every(k => k === "ctrl+v" || k === "alt+v")) throw new InfraError("会话不支持该翻页序列");
          return pressKeys(cu, p, step.keys, { gapMs: step.gapMs });
        }
        if (!ctx.sessionInput.activity || step.keys.length !== 1 || step.keys[0] !== "cmd+shift+a" ||
            step.channel !== undefined || step.verify !== undefined) throw new InfraError("会话不支持该按键序列");
        await pressKey(cu, p, step.keys[0]);
        await sleep(step.gapMs ?? 250);
        return;
      }
      await noteIfFocusLost(ctx, p);
      const chords = step.keys.filter((k) => keyChannel(step, k, cu.driverLabel) === "cgevent");
      // 真键盘事件是 **HID tap → 前台 app**，不是 pid 寻址：Lumir 不在前台时 chord 会投给别的
      // app（等于把 ⌃A 打进用户正在用的窗口），而场景断言只会莫名其妙地红。读不到前台（lsappinfo
      // 失败）同样不算通过（REVIEW.md「读不到当成空」条）。两类都按环境项 InfraError 报——
      // `noteIfFocusLost` 已经在前面尽力抢过一次前台。
      if (chords.length) requireFrontmostForChords(p, chords);
      const inject = async () => {
        for (const k of step.keys) {
          if (keyChannel(step, k, cu.driverLabel) === "cgevent") {
            const out = injectChordCGEvent(k);
            results.push({ channel: "cgevent", spec: k, out });
            // 通道自证落证据：真机复跑时「走的是哪条通道、投了什么」一眼可查，不必从场景推断。
            evidence.record({ kind: "note", text: `keys「${k}」走真键盘事件通道（cgevent: keycode+flags）｜${out}` });
          } else {
            results.push(await pressKey(cu, p, k));
          }
          await sleep(step.gapMs ?? 250);
        }
      };
      const printable = step.keys.every((k) => PRINTABLE_KEY_RE.test(k));
      // verify（M507）：显式挂了 verify 的步走「副作用回读」重试（适用面见 runChordVerify 的
      // 注释——只有副作用在 AX 里可读的 chord 才能挂）。**不挂 verify 的步（含整串可打印序列）
      // 行为一字不变**，仍是下面那条判定边界。
      if (step.verify) {
        return await runChordVerify(cu, p, step, inject, evidence);
      }
      const target = printable ? keysTarget(await readAx(cu, p)) : null;
      if (!target) {
        if (printable) {
          evidence.record({
            kind: "note",
            text:
              `keys「${step.keys.join("")}」是可打印字符序列，但 AX 里没有可回读目标` +
              "（无 focused 节点、无 AXTextArea、无可读输入框）——本步只盲发、不重试",
          });
        }
        await inject();
        return;
      }

      // 判据沿用 M135 r3 的**出现次数**口径：注入前记 N，注入后要求恰为 N+1。
      // 只断言「目标串是子串」会让 partial landing 后重试拼接出的脏文本假绿。
      const want = step.keys.join("");
      const countOf = (t) => t.split(want).length - 1;
      const baselineValue = target.value;
      const baseline = countOf(baselineValue);
      const max = Math.min(step.retries ?? 3, 3);
      const reread = async () => {
        // 按注入前捕获的身份重解析（见 keysTarget / resolveKeysTarget）：focused 会在输入后
        // 从 combobox 挪到 `aria-activedescendant` 候选行，按它重选就会盯错节点（230d 现场）。
        const t = resolveKeysTarget(await readAx(cu, p), target.identity);
        if (!t) {
          const id = target.identity;
          throw new Error(
            `keys 回读目标在注入过程中消失（注入前是 ${target.kind}，身份 role=${id.role}` +
              `${id.name === null ? "" : ` name=${JSON.stringify(id.name)}`} #${id.nth}）——` +
              "身份不在了就没有可观测的落点：不重试，也不改盯 focused 节点（候选行会把 focused 抢走）",
          );
        }
        return t.value;
      };
      const classify = (v) => {
        const c = countOf(v);
        if (c === baseline + 1) return "landed";
        if (c > baseline + 1) return "duplicated";
        return v === baselineValue ? "unchanged" : "partial";
      };

      let attempt = 0;
      let lastValue = baselineValue;
      let verdict = "unchanged";
      for (attempt = 1; attempt <= max; attempt++) {
        await inject();
        await sleep(600);
        lastValue = await reread();
        verdict = classify(lastValue);
        if (verdict === "landed") break;
        // 再等一拍复读：DOM 落地与 AX 快照之间有时序，不能拿一次过早的读当结论。
        await sleep(700);
        lastValue = await reread();
        verdict = classify(lastValue);
        // 只有「目标字节完全没变」才允许再注入一次——整批丢键正是本重试要修的场景。
        // 值变了却没凑齐目标串（partial landing）绝不能重试：再注入整串会原地拼接
        // （如 "ndl" + "needle" → "ndlneedle"），而子串断言反而可能假绿。
        if (verdict !== "unchanged") break;
      }
      if (verdict === "duplicated") {
        throw new Error(
          `按键重复落地：目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}）——` +
            "疑似 partial landing 后重试拼接，目标文本已被破坏，不按 PASS 处理",
        );
      }
      if (verdict === "partial") {
        throw new Error(
          `按键部分落地：目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}），但目标内容已变——` +
            `不重试：再注入整串会拼出脏文本。${target.kind} 基线=${JSON.stringify(baselineValue.slice(0, 200))} ` +
            `现值=${JSON.stringify(lastValue.slice(0, 200))}`,
        );
      }
      if (verdict !== "landed") {
        const where =
          target.kind === "editor" || target.kind === "input"
            ? `${target.kind} 的内容每次注入前后逐字节一致（丢在注入链路，见 README 已知边界）`
            : `焦点不在文本目标上（focused=${target.kind}）：按键没有落进任何文档文本`;
        throw new Error(
          `按键未落地：${max} 次注入后目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}）；${where}；` +
            `工具返回 ${JSON.stringify(results.slice(-step.keys.length)).slice(0, 300)}`,
        );
      }
      if (attempt > 1) {
        evidence.record({
          kind: "note",
          text:
            `keys「${want}」第 ${attempt} 次注入才落地（前 ${attempt - 1} 次 ${target.kind} 内容逐字节未变；` +
            "已按出现次数校验确认无重复）",
        });
      }
      return;
    }
    case "type": {
      // KimiCU 的文本注入对 WKWebView 偶发不落地（返回 ok 但编辑器没变，M134 实证）。
      // 重试口径与 `keys` 一致（M143 对齐）——**只在目标字节完全未变时**再注入一次（≤3 次）；
      // 值变了却没凑齐目标串（partial landing）直接报错，不再注入：整串重试会原地拼到已落地的
      // 残段后面，而出现次数校验反而可能放行。
      //   判据：注入前记目标串出现 N 次，落地要求恰为 N+1；
      //   N+2 → 重复落地；次数不够 + 字节未变 → 未落地（可重试）；次数不够 + 字节已变 → partial（报错）。
      // 历史教训（M135 旧注释已删）：旧实现「次数 ≠ N+1 就重试」是假绿路径——真机例（M140 r1 复验）：
      // 搜索框先有 "n"，注入 "eedle" 只落地 "dl" 得 "ndl"，重试拼成 "ndleedle"，`eedle` 恰现 1 次
      // = N+1 即放行，而输入框已坏。旧注释举的 `MEM-` + `MEM-EDIT-2` → `MEM-MEM-EDIT-2` 记 2 次
      // 也是算错的：后者在该串里只出现 1 次（split 计数），那个例子本身就走在假绿路径上。
      const want = step.text;
      const countOf = (t) => (want ? t.split(want).length - 1 : 0);
      const first = await readAx(cu, p);
      if (!first.textarea) throw new Error("type 前无法确认编辑器可读：AX 快照里没有 AXTextArea");
      const baselineValue = first.editor ?? "";
      // clear=true 时注入会先清空编辑器，注入前的旧内容不参与计数，基线按 0 算。
      const baseline = step.clear ? 0 : countOf(baselineValue);
      const max = ctx.sessionInput ? 1 : Math.min(step.retries ?? 3, 3);
      const reread = async () => {
        const ax = await readAx(cu, p);
        if (!ax.textarea) {
          throw new Error(
            "type 回读目标在注入过程中不可读了（AX 快照里没有 AXTextArea，modal 打开期间常见）——" +
              "不在不可观测的窗口里下结论",
          );
        }
        return ax.editor ?? "";
      };
      const classify = (v) => {
        const c = countOf(v);
        if (c === baseline + 1) return "landed";
        if (c > baseline + 1) return "duplicated";
        return v === baselineValue ? "unchanged" : "partial";
      };

      let attempt = 0;
      let res = null;
      let lastValue = baselineValue;
      let verdict = "unchanged";
      for (attempt = 1; attempt <= max; attempt++) {
        res = await typeInEditor(cu, p, want, { clear: step.clear });
        await sleep(800);
        lastValue = await reread();
        verdict = classify(lastValue);
        if (verdict === "landed") break;
        // 再等一拍复读：DOM 落地与 AX 快照之间有时序，不能拿一次过早的读当结论。
        await sleep(700);
        lastValue = await reread();
        verdict = classify(lastValue);
        if (verdict !== "unchanged") break;
      }
      if (verdict === "duplicated") {
        throw new Error(
          `注入重复落地：目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}）——` +
            "疑似 partial landing 后重试拼接，文档已被破坏，不按 PASS 处理",
        );
      }
      if (verdict === "partial") {
        throw new Error(
          `文本注入部分落地：目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}），但编辑器内容已变——` +
            `不重试：再注入整串会在残段后拼出脏文本。基线=${JSON.stringify(baselineValue.slice(0, 200))} ` +
            `现值=${JSON.stringify(lastValue.slice(0, 200))}`,
        );
      }
      if (verdict !== "landed") {
        throw new Error(
          `文本注入未落地：${max} 次注入后目标串「${want}」出现 ${countOf(lastValue)} 次（期望 ${baseline + 1}）；` +
            "编辑器内容每次注入前后逐字节一致（丢在注入链路，见 README 已知边界）；" +
            `工具返回 ${JSON.stringify(res ?? {}).slice(0, 200)}`,
        );
      }
      if (attempt > 1) {
        evidence.record({
          kind: "note",
          text:
            `type 注入第 ${attempt} 次才落地（前 ${attempt - 1} 次编辑器内容逐字节未变；` +
            "已按出现次数校验确认无重复）",
        });
      }
      return;
    }
    // composer 素材注入（M498）：type_text 无 index 整串追加 + M143 口径回读重试。
    // 为什么存在：press_key 逐键注入对 composer 丢键（'e' 本机确定性丢失 + 随机连续丢键段，
    // M497 归因定论），composer 上「整串都是可打印单字符」的 do:keys 步骤因此迁到本动作；
    // do:keys 从此只留 chord 与编辑器/原生输入框目标（判定边界见 README 动作表 keys 条）。
    // 通道盘点（M498 探针 1–7，全在 lib/drive.mjs typeInNode 注释）：press_key 逐键丢键、
    // press_key("cmd+v") 8/9 不落地、type_text 带 index 点 bbox 中心不保留 caret、
    // **type_text 不带 index 追加到当前焦点元素末尾 4/4 落地**——唯一可靠通道。
    // 语义注意：本动作 = 「追加到 composer 末尾」，不是「在 caret 处键入」；caret 由键盘导航
    // 定位、落点即判据的步骤（141/154 的 ⌃B/⌃A 后落字）不迁（留在 do:keys，finding 已报）。
    // 前置：composer 须持 DOM 焦点（场景各自的 clickInNode / 发送后焦点 retained 建立）。
    case "typeInNode": {
      const channelProblem = channelSpecProblem(step);
      if (channelProblem !== null) throw new StepError(`${channelProblem}——不静默退回 type_text`);
      if (ctx.sessionInput && (!ctx.sessionInput.activity || step.target?.role !== "AXTextArea" ||
          step.channel !== undefined || step.replace || step.allowNoLanding)) {
        throw new InfraError("会话只允许审查过的对话输入区定向键入");
      }
      if (step.channel === "cgevent") await noteIfFocusLost(ctx, p);
      const t = step.target ?? {};
      const resolve = (ax) =>
        t.any !== undefined
          ? findByAny(ax.nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
          : findNode(ax.nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
      const out = await typeInNode(cu, p, {
        resolve,
        text: step.text,
        retries: ctx.sessionInput ? 1 : step.retries ?? 3,
        label: JSON.stringify(t),
        replace: step.replace === true,
        channel: step.channel,
      });
      if (!out.focused) {
        evidence.record({
          kind: "note",
          text:
            `typeInNode「${step.text}」注入前目标节点没有 (focused) 标记——type_text 无 index 注入落在` +
            "当前焦点元素上，若焦点在别处会漏进焦点元素；以下判据以回读为准" +
            (out.focusClicked ? "（本次已按 M501 守卫先点目标建立焦点再注）" : ""),
        });
      }
      if (out.verdict === "landed") {
        if (out.attempts > 1) {
          evidence.record({
            kind: "note",
            text:
              `typeInNode「${step.text}」第 ${out.attempts} 次注入才落地（前 ${out.attempts - 1} 次目标内容逐字节未变；` +
              "已按出现次数校验确认无重复）",
          });
        }
        return;
      }
      if (out.verdict === "unchanged" && step.allowNoLanding === true) {
        evidence.record({
          kind: "note",
          text:
            `typeInNode「${step.text}」目标内容逐字节未变；allowNoLanding=true，按只读宿主的负向注入接受` +
            "（partial / duplicated / target-lost 仍判败）",
        });
        return;
      }
      const countOf = (v) => v.split(step.text).length - 1;
      if (out.verdict === "target-lost") {
        throw new Error(
          `typeInNode 回读目标在注入过程中从 AX 里消失（${JSON.stringify(t)}）——` +
            "不在不可观测的窗口里下结论，不重试",
        );
      }
      if (out.verdict === "duplicated") {
        throw new Error(
          `typeInNode 注入重复落地：目标串「${step.text}」出现 ${countOf(out.lastValue)} 次（期望 ${out.baseline + 1}）——` +
            "疑似重试叠打，目标内容已被破坏，不按 PASS 处理",
        );
      }
      if (out.verdict === "partial") {
        throw new Error(
          `typeInNode 注入部分落地：目标串「${step.text}」出现 ${countOf(out.lastValue)} 次（期望 ${step.replace === true ? `整个值=${JSON.stringify(step.text)}` : out.baseline + 1}），但目标内容已变——` +
            `不重试：再注入整串会拼出脏文本。基线=${JSON.stringify(out.baselineValue.slice(0, 200))} ` +
            `现值=${JSON.stringify(out.lastValue.slice(0, 200))}`,
        );
      }
      throw new Error(
        `typeInNode 注入未落地：${out.attempts} 次注入后目标串「${step.text}」出现 ${countOf(out.lastValue)} 次（期望 ${step.replace === true ? `整个值=${JSON.stringify(step.text)}` : out.baseline + 1}）；` +
          `目标内容每次注入前后逐字节一致（丢在注入链路；前置诊断：目标节点${out.focused ? "有" : "无"} (focused) 标记，` +
          "无标记时注入落在当前焦点元素上、回读必然未落地）",
      );
    }
    case "click": {
      const t = step.target ?? {};
      // **AXPress 通道的静默失效边界（M549，2026-10-17）**：索引路径在 KimiCU 侧发的是 AXPress
      // （「按下这个元素」）。页面新加的 **document 级 pointer 监听**可以把这次按下当成「新拖拽
      // 开始」，目标自摘 DOM、随后的 click 因此落不到它身上——读数是「元素消失 + 前端零后果」，
      // KimiCU 只在返回值里自报 `suspected_noop`（`ok:true`，判红仍由场景断言给出，不静默）。
      // 分离口径：同一坐标上真实 CGEvent 单击（`doubleClick` + `mode: 1`；`drag` / `modifiers`
      // 同一条 swift 通道）有效 ⇒ 先按**通道差异**复跑一次再归因，别急着记成产品缺陷。现场与
      // 四跑对照见 `.local/acceptance/m549-122/` 与 M549 的 finding。
      // 修饰键点击（M379；早期 backlog「`click` 不支持修饰键」条，原文见 git 历史，现行能力见 README 的 `click.modifiers`）：KimiCU 的 click **没有修饰键参数**（工具 schema 实测
      // 只有 button / mouse_button / count / hold_ms），因此 ⌘-Click 这类路径（跟随链接）在真机上
      // 原本无法触发。这里走 doubleClick 同一条 swift + CGEvent 通道，把修饰键作为**鼠标事件的
      // flags** 投递——DOM 侧收到的就是 `metaKey: true` 的点击（与 Playwright 的
      // `click({ modifiers })` 同形）。
      //
      // 代价与 doubleClick 相同（README「已知边界」）：会移动真实光标、要求目标窗口在前台，坐标用
      // **窗口局部点**（mode=ax 的口径，header 的 `coords:` 行自述 WINDOW-LOCAL POINTS，与
      // doubleClick / drag 同一空间）——不是 KimiCU click 那套截图像素。
      const modifiers = t.modifiers ?? [];
      if (modifiers.length) {
        const { point } = await windowLocalTarget(cu, p, t, {
          retries: step.retries ?? 4,
          label: `click（modifiers=${modifiers.join("+")}）`,
          dx: step.dx,
          dy: step.dy,
          note: (text) => evidence.record({ kind: "note", text }),
        });
        const out = await injectClickWithModifiers(p, point, { modifiers, count: t.count ?? 1 });
        evidence.record({ kind: "note", text: `修饰键点击（${modifiers.join("+")}）自报：${out}` });
        await sleep(step.settleMs ?? 600); // 点击到前端处理完（跟随链接 / 开标签）之间有一拍
        return `修饰键点击 ${modifiers.join("+")} → 屏幕 ${Math.round(point.x)},${Math.round(point.y)}｜${out}`;
      }
      // `count` 两条路径都如实透传（M184 实测：坐标路径与 AX 索引路径在 WKWebView 里**都不
      // 产生** DOM 的 `dblclick`，见 README「已知边界」——要验双击类交互时别指望它）。
      // `button` 两条路径都透传（M244）：右键是上下文菜单唯一的真实入口，而 KimiCU 的
      // click 本来就支持 `button: right|middle`（lib/cu.mjs 的 click 早已带这个参数，
      // 之前只是场景层没把它接出来）。左键仍是默认值，未写 button 的行为一字不变。
      const button = t.button ? { button: t.button } : {};
      if (t.x !== undefined) {
        // **`{x,y}` 是窗口局部点**（2026-12-16）：与 drag / doubleClick / clickEditor 的 dx/dy 同口径，
        // 不再是驱动侧的截图像素。修复前这里原样透传给驱动，驱动按上一次 mode=full 快照的截图像素
        // 解释：KimiCU 0.6.8 把截图长边 1152 → 2048 后，同一组数落到另一个物理点（场景 1303 按
        // mode=ax 窗口点写 753,20 就点空）。换算只走 `pointToShotPx` 一处（与 scroll / clickEditor
        // 同一把尺），把窗口点按同一份快照的 `截图尺寸 ÷ 窗口矩形` 折成驱动要的截图像素。
        //
        // 这里自己取 mode=full 快照，**不依赖前一步先有 shot**（旧隐性要求：驱动拿不到最近一次
        // 带图快照就报 `no cached geometry`）。快照同时给换算几何与驱动侧的最近一次 full 读数；
        // 读不到窗口矩形 / 截图尺寸就抛 InfraError，绝不退回裸坐标透传（那是坐标空间串味）。
        const ax = await readAx(cu, p, { mode: "full" });
        const bounds = windowBounds(ax.text);
        const shot = screenshotSize(ax.text);
        if (!bounds || !shot) {
          throw new InfraError(
            `do=click 的 {x,y} 是窗口局部点，需要一份 mode=full 快照的窗口矩形与截图尺寸来折算成截图像素；` +
              `本次快照读不到（窗口矩形=${JSON.stringify(bounds)} / 截图尺寸=${JSON.stringify(shot)}）——` +
              "快照退化时不能回退成未换算的裸坐标点击",
          );
        }
        const shotPoint = pointToShotPx({ pt: { x: t.x, y: t.y }, bounds, shot });
        evidence.record({
          kind: "note",
          text:
            `click：窗口局部 ${t.x},${t.y} → 截图 ${shotPoint.x},${shotPoint.y}` +
            `（窗口 ${bounds.w}×${bounds.h} / 截图 ${shot.w}×${shot.h}）`,
        });
        return cu.click(p, { x: shotPoint.x, y: shotPoint.y, ...button, ...(t.count ? { count: t.count } : {}) });
      }
      // 非左键且目标是**节点**时改走坐标路径（M244）：AX 索引路径发的是 AXPress——
      // 「按下这个元素」，产不出鼠标右键（DOM 的 `contextmenu` 靠真实指针事件）。
      // 因此需要一个带 bbox 的快照（full 才有截图坐标），在节点中心注入真实鼠标事件
      //（cursor-safe，不移动用户指针）。左键 / 未写 button 的行为一字不变。
      const pointerButton = t.button !== undefined && t.button !== "left";
      const ax = pointerButton ? await readAxWithScreenshot(cu, p) : await readAx(cu, p);
      const node =
        t.help !== undefined
          ? findByHelp(ax.nodes, { role: t.role, help: t.help, nth: t.nth ?? 0 })
          : t.any !== undefined
            ? findByAny(ax.nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
            : findNode(ax.nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
      if (!node) throw new Error(`找不到可点节点 ${JSON.stringify(t)}`);
      if (pointerButton) {
        if (!node.bbox) throw new Error(`节点没有 bbox，无法用 ${t.button} 键点击：${JSON.stringify(t)}`);
        const { x, y, w, h } = node.bbox;
        const px = x + w * (t.dx ?? 0.5);
        const py = y + h * (t.dy ?? 0.5);
        // 坐标必须落在窗口可视区内：树里的条目可能远在视口之外（AX 报的是内容坐标，
        // 例如 40 个 fixture 时靠后的行 y≈1300 而窗口高 800），此时注入坐标只会得到
        // 驱动的一句「坐标落在最近截图之外」——看不出真实成因。这里提前给一句能指出下一步
        // 的话（M244 实测）。
        // 可视区上界取**截图像素**（与 px/py 同空间）：带图的 dump 里 `screenshot: 2048×1365 px`
        // 才是坐标通道的边界，而窗口矩形（captured_bounds / window_bounds）是屏幕点（1200×800）
        // ——两者混用会把 2048–1200 之外那一条带算成「在视口内」，驱动仍会拒绝该坐标。
        const shot = screenshotSize(ax.text);
        const bounds = windowBounds(ax.text);
        const vw = shot?.w ?? bounds?.w;
        const vh = shot?.h ?? bounds?.h;
        if (vw && vh && (px > vw || py > vh || px < 0 || py < 0)) {
          throw new Error(
            `${t.button} 键目标不在可视区内（节点 @${Math.round(px)},${Math.round(py)}，可视区 ${vw}×${vh}）：` +
              `请先用 open / 滚动把该行带进视口再右键（右键走真实指针事件，坐标必须在窗口内）`,
          );
        }
        return clickWithRetry(cu, p, px, py, { button: t.button });
      }
      return cu.click(p, { index: node.index, ...button, ...(t.count ? { count: t.count } : {}) });
    }
    case "clickMenuItem": {
      // 原生菜单点击（880/880b）：KimiCU 的 AX 文本不暴露 AXMenuBarItem 节点（菜单栏被折叠成
      // 一行），按节点点菜单项结构性做不到。这里按 pid 走 Swift AX helper，直接读真实菜单层级、
      // 按标题打开并按下菜单项；helper 失败会带回「现有菜单 / 项标题」，不静默。安装版暂停的
      // 保存屏障（`triggerSaveAllMenuItem`）与本动作共用 `native-menu.mjs` 的同一份实现。
      if (
        typeof step.menu !== "string" ||
        step.menu.trim() === "" ||
        typeof step.item !== "string" ||
        step.item.trim() === ""
      ) {
        throw new Error("do=clickMenuItem 需要非空 menu / item（运行期复核，不只依赖 --check）");
      }
      let out = "";
      try {
        out = clickNativeMenuItem({ pid: p, menu: step.menu, item: step.item });
      } catch (e) {
        throw new Error(
          `do=clickMenuItem 失败（${step.menu} → ${step.item}，pid ${p}）：${e?.message ?? String(e)}`,
        );
      }
      evidence.record({
        kind: "note",
        text: `原生菜单点击：${step.menu} → ${step.item}（pid ${p}）${out ? `｜${out}` : ""}`,
      });
      await sleep(step.settleMs ?? 400);
      return `原生菜单 ${step.menu} → ${step.item}`;
    }
    case "clipboardRead": {
      const clip = readClipboard();
      if (!clip.ok) throw new Error(`读剪贴板失败：${clip.error}`);
      return clip.text;
    }
    // 合成一张 png 并置入系统剪贴板（M416）：`synth` 给分辨率与确定性种子。
    // 截图字节量进证据（S5 的「剪贴板字节 vs 落盘字节」比值要这两个数）。
    case "clipboardImage": {
      const synth = step.synth ?? {};
      const width = synth.width ?? 320;
      const height = synth.height ?? 200;
      const seed = synth.seed ?? 1;
      const png = encodePng(width, height, syntheticScreenshot(width, height, seed));
      const file = path.join(tmpdir(), `lumir-acceptance-clip-${process.pid}-${seed}.png`);
      await writeFile(file, png);
      setClipboardImage(file);
      evidence.record({
        kind: "note",
        text: `剪贴板置合成 png：${width}×${height}，seed=${seed}，png ${png.length} bytes（${file}）`,
      });
      return file;
    }
    // 纯文本置剪贴板（M416 S3）：与 clipboardImage 同一条固定命令纪律。
    case "clipboardText": {
      setClipboardText(step.text ?? "");
      evidence.record({ kind: "note", text: `剪贴板置纯文本：${JSON.stringify(step.text ?? "")}` });
      return step.text ?? "";
    }
    // 等通知横幅出现在系统通知中心（change add-cron-runtime-daemon §7.7 的可点击化）：
    // 只等到场、不点击——给「未点击 ⇒ 零运行」这类负向断言留一个客观时点。
    // 横幅由 NotificationCenter 进程渲染，不在 Lumir 的 AX 树里，定位见 findNotificationNode。
    // **新鲜度（M617）**：动作开始时快照当前匹配条目作基线，只认那之后新出现的条目——更早一次
    // run 投递的同标题条目在通知列表里存活数分钟，不挡掉它就会提前命中（M616 的 56s 提前现场）。
    // 打开 / 关闭通知中心面板（M620）：面板关着时 NC 的 AX 树只剩菜单栏，任何条目都读不到；
    // 冷启动投递早于场景轮询，必须先把面板打开再读（见 toggleNotificationCenter）。
    case "openNotificationCenter":
      return await toggleNotificationCenter(cu, { want: true, evidence, action: step.do });
    case "closeNotificationCenter":
      return await toggleNotificationCenter(cu, { want: false, evidence, action: step.do });
    case "snapshotNotification": {
      // 只读一次通知中心作基线，不等待：此刻已在场的匹配条目（更早 run 的同标题通知）记为旧条目。
      const spec = notificationSpec(step, "snapshotNotification");
      if (typeof step.as !== "string" || step.as.trim() === "") throw new Error("do=snapshotNotification 需要非空的 as");
      const pid = notificationCenterPid();
      const ax = await readAx(cu, pid);
      const baseline = notificationBaseline(ax.nodes, spec);
      vars[NOTIFICATION_SNAPSHOTS_KEY] = {
        ...(vars[NOTIFICATION_SNAPSHOTS_KEY] ?? {}),
        [step.as]: { title: spec.title, body: spec.body ?? null, baseline },
      };
      evidence.record({
        kind: "note",
        text:
          `snapshotNotification ${JSON.stringify(step.as)}（pid ${pid}）：匹配 title=${JSON.stringify(spec.title)}` +
          `${spec.body === undefined ? "" : `、body=${JSON.stringify(spec.body)}`} 的条目 ${describeNotificationSet(notificationMatches(ax.nodes, spec))}` +
          // 驱动在零窗口时报 `- windowless: true`：基线取于面板收起态，旧条目可能不在树里（读不到 ≠ 没有）。
          (/^- windowless: true$/m.test(ax.text) ? "（基线取于通知中心零窗口态：已在通知中心但不可见的旧条目不在基线里）" : ""),
      });
      return `${step.as}: ${baseline.size} 个签名`;
    }
    case "waitForNotification": {
      const spec = notificationSpec(step, "waitForNotification");
      let preset = null;
      if (step.baseline !== undefined) {
        // 引用先前预取的基线：基线取在任务触发之前，等待开始前已到达的本次投递也算新条目；
        // 预取时已在场的条目（更早 run 的同标题通知）仍是旧条目——判据不放宽。
        const snap = vars[NOTIFICATION_SNAPSHOTS_KEY]?.[step.baseline];
        if (!snap) throw new Error(`do=waitForNotification 的 baseline ${JSON.stringify(step.baseline)} 没有对应的 snapshotNotification（须在本步之前执行）`);
        if (snap.title !== spec.title || snap.body !== (spec.body ?? null))
          throw new Error(`do=waitForNotification 的 baseline ${JSON.stringify(step.baseline)} 的 title/body 与本步不一致`);
        if (!spec.fresh) throw new Error("do=waitForNotification 的 baseline 与 fresh: false 互斥");
        preset = snap.baseline;
        evidence.record({
          kind: "note",
          text: `waitForNotification 沿用预取基线 ${JSON.stringify(step.baseline)}（${[...preset.values()].reduce((a, b) => a + b, 0)} 条旧条目）：等待开始前、预取之后到达的匹配条目也算新投递`,
        });
      }
      if (!spec.fresh) {
        // `fresh: false`（M620）：接受**动作开始前就已送达**的匹配条目。只给「投递早于步骤」
        // 的冷启动场景用——那类通知在套件开始轮询之前就已上屏，基线会把唯一的那条当旧条目挡掉。
        // 代价是它不再区分新旧条目：场景必须另配一条本轮才可能成立的判据（按场景重置的日志，
        // 如 `cron_notified(trigger=startup)`）来排除「上一轮残留条目」的假绿。
        evidence.record({
          kind: "note",
          text:
            "waitForNotification fresh=false：接受动作开始前已在场的匹配条目（冷启动投递早于步骤；" +
            "新旧不可辨，场景须另配本轮日志判据）",
        });
      }
      const out = await findNotificationNode(cu, {
        ...spec,
        evidence,
        action: "waitForNotification",
        baseline: preset,
        snapshotBaseline: spec.fresh && preset === null,
      });
      // 基线留给紧随其后的 clickNotification：点击要落在**本次等到**的那条上，不是更早一次
      // run 的旧条目（点旧通知会被系统路由到已退出的实例，cron_click 日志不出现）。
      vars[NOTIFICATION_FRESHNESS_KEY] = { title: spec.title, body: spec.body ?? null, baseline: out.baseline };
      return out.node.raw;
    }
    // 点击通知横幅本体（Default action = AXPress；与真实用户点横幅同一条系统动作）。
    // 场景 170 / 171 的点击链路（cron_click → 运行 / 恢复会话）由此可客观驱动。
    case "clickNotification": {
      const spec = notificationSpec(step, "clickNotification");
      const last = vars[NOTIFICATION_FRESHNESS_KEY];
      const reuse =
        last && last.title === spec.title && last.body === (spec.body ?? null) ? last : null;
      evidence.record({
        kind: "note",
        text: reuse
          ? "clickNotification 沿用前置 waitForNotification 的基线：只点它之后新出现的那条"
          : "clickNotification 前没有同一 title/body 的 waitForNotification：按当前在场的匹配条目点击" +
            "（新旧不可辨——同签名条目在 AX 里逐字相同）",
      });
      const findClickTarget = () =>
        findNotificationNode(cu, {
          ...spec,
          evidence,
          action: "clickNotification",
          baseline: reuse ? reuse.baseline : null,
          fallbackToExisting: true,
        });
      const manual = manualClickConfig();
      let found = manual ? null : await findClickTarget();
      const ncPid = found?.pid;
      // 点击窗口起点先记下：M619 的游离实例清退只认「这个时刻之后新起的」`.app` 实例——跑批
      // 开始时 M478 起跑自检已确认场上零实例，因此点击窗口内新起的只可能是这次点击拉起的。
      // 点击**前**若场上已有别的 bundle 实例（用户在跑批期间自己打开了 Lumir），归因前提不成立：
      // 不清退，只记证据交人判断——硬约束是绝不误伤用户实例。
      const preexisting = bundleBinary() ? listOtherBundleInstances() : [];
      const clickStartedAt = Date.now();
      // 「读树 → 按下」是一对快照相关动作：横幅只在屏上数秒，**堆叠组**还会在点击前后重排，
      // 读到的 index 到按下时可能已失效——KimiCU 此时**拒发**并在错误里说明「动作未发送」
      // （M752 现场）。这类失败可以安全地重读再点：每轮重新定位同一 title/body 的条目，
      // 定位不到照旧判 FAIL。判据只认「未发送动作」那一族（见 [`isStaleIndexError`]）。
      let node = found?.node ?? null;
      if (manual) {
        // 人工模式下「短暂 UI」（toast 只停约 3.5s）会在人点完、agent touch 标记、attachRelaunched
        // 之后早就消失——其后才读 AX 的 ax.has 断言必然假 FAIL（252 判据 6 现场）。因此等待期间
        // 后台采样被拉起的新实例 AX，把「首次命中」缓存进 vars.transientAx，供后续 ax.has 断言兜底；
        // 自动模式不采样，行为不变。每次点击先复位缓存，防止上一次点击的采样漏进下一次断言。
        vars.transientAx = [];
        const makeSample = ctx.manualTransientSample ?? defaultManualTransientSample;
        const sample = makeSample({ cu, samples: vars.transientAx, previousPid: pid() });
        evidence.record({
          kind: "note",
          text:
            sample === null
              ? "clickNotification 人工模式：未配置 bundle，等待期间不做短暂 UI 采样"
              : "clickNotification 人工模式：等待期间后台采样新实例 AX，缓存短暂 UI 首次命中供后续 ax.has 断言",
        });
        await waitManualClick({
          title: spec.title,
          body: spec.body,
          ...manual,
          evidence,
          sample,
        });
      } else {
        let out;
        for (let attempt = 1; ; attempt += 1) {
          try {
            out = await cu.click(ncPid, { index: node.index });
            break;
          } catch (error) {
            if (!isRetryableNotificationClickError(error) || attempt >= CLICK_NOTIFICATION_ATTEMPTS) throw error;
            evidence.record({
              kind: "note",
              text:
                `clickNotification 第 ${attempt} 次按下未执行（${
                  isInvalidElementError(error) ? "AX -25202 元素已失效" : "索引已失效，KimiCU 未发送动作"
                }，横幅重排）：重读通知中心后重试`,
            });
            found = await findClickTarget();
            node = found.node;
          }
        }
        evidence.record({
          kind: "note",
          text:
            `点击通知横幅 AXPress 已送达：${node.raw}（KimiCU 自报 ${JSON.stringify(out.json ?? out.text).slice(0, 200)}）` +
            "——是否唤起由随后的 cron_click 断言判定；送达但无 cron_click = 只清除了通知，判 FAIL",
        });
      }
      // M619 / M622：UN 点击的系统侧动作是「按 bundle id 激活 app」，走 LaunchServices。M619 真机
      // 实测（2026-10-21）两个副本同 id 时点击落到安装版的注册 URL（/Applications/Lumir.app）；
      // M622 起验收副本构建期带独立 id，点击应激活本副本。清退保留作**纵深防御**——若仍有点击
      // 窗口内新起的副本（旧注册残留 / 同路径第二份副本），在 3s 内识别并按 pid 清退（只动这些
      // pid，不按 `.app` 通配）。dev flavour 的点击响应路由给 Terminal，不会拉起 Lumir，跳过扫描。
      if (bundleBinary()) {
        if (preexisting.length) {
          evidence.record({
            kind: "note",
            text:
              "点击前场上已有其他 bundle 实例：" +
              `${preexisting.map((i) => `pid ${i.pid}（${i.cmd}）`).join("；")}——` +
              "归因前提不成立，本次点击后**不做**游离实例清退（可能是用户自己打开的，不误伤）",
          });
        } else {
          await quiesceStrayBundleInstances({
            sinceMs: clickStartedAt - 1_000,
            evidence,
            action: "clickNotification",
          });
        }
      }
      // 用掉即清：下一次 clickNotification 不该沿用一条早已翻篇的基线。
      delete vars[NOTIFICATION_FRESHNESS_KEY];
      return node ? node.raw : `manual:${spec.title}`;
    }
    // 正常退出应用（change add-cron-notification-relaunch §8.2 判据 1 的前置）：走 app 自己的
    // 退出路径（AppleEvent quit），不是 SIGTERM——「应用退出后点击通知」要的正是这条路径。
    // 退出被挡住（含 dirty 守卫）即判 FAIL：那是异常边界，套件不代为丢弃更改。
    case "imeDrive": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=imeDrive 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑。",
        );
      }
      const spec = step.ime ?? {};
      const caseName = spec.case;
      const native = caseName === "native-input";
      const data = native ? null : IME_CASES[caseName];
      const timeoutMs = spec.timeoutMs ?? 20_000;
      const tag = vars.$runTag ?? runTag();
      await waitReady(10_000);
      const id = `${tag}-${caseName}-${Date.now().toString(36)}`;
      await sendCommand(
        native
          ? { id, runTag: tag, case: caseName, selector: spec.selector, sequence: spec.sequence, timeoutMs }
          : { id, runTag: tag, case: caseName, line: spec.line, text: data.text, commit: data.commit ?? null, timeoutMs },
      );
      const report = await waitReport(id, timeoutMs + 4_000);
      if (report.fatal) {
        throw new InfraError(`imeDrive ${caseName} fatal（驱动场不成立，不是产品 FAIL）：${report.error}`);
      }
      const file = await writeImeReport(native ? `${caseName}-${spec.sequence}` : caseName, report);
      evidence.record({ kind: "note", text: `imeDrive ${caseName} 报告：${path.relative(ctx.repoRoot, file)}` });
      return;
    }
    // 只读编辑器几何探针（change fix-logical-line-selection-nov30）：证明目标逻辑行在**当次**
    // WKWebView 排版下真的软折成多屏。动作内判 `minRows`——不满足即场景前提失败（StepError），
    // 不把源文件长文本当成折行证据；报告落隔离 env 供 file.jsonl 复核。
    case "layoutProbe": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=layoutProbe 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const spec = step.layout ?? {};
      await waitLayoutReady(10_000);
      const tag = vars.$runTag ?? runTag();
      const id = `${tag}-layout-${Date.now().toString(36)}`;
      await sendLayoutCommand({ id, line: spec.line, ...(spec.indent ? { indent: spec.indent } : {}), ...(spec.container ? { container: spec.container } : {}), ...(spec.reveal ? { reveal: spec.reveal } : {}), ...(spec.wsMarks ? { wsMarks: spec.wsMarks } : {}) });
      const report = await waitLayoutReport(id, 20_000);
      if (report.fatal) {
        throw new InfraError(`layoutProbe fatal（探针场不成立，不是产品 FAIL）：${report.error}`);
      }
      const file = await writeLayoutReport(id, report);
      evidence.record({
        kind: "note",
        text: `layoutProbe 第 ${report.line} 行：${report.row_count} 屏（行高 ${report.line_height}，文本 ${report.text_len} 字符` +
          (spec.indent ? `；行首 ${report.indent_cols} 列、B ${report.indent_b}、终点 ${report.indent_end} / X(c) ${report.indent_x_end}、最大偏差 ${report.indent_max_dev}、光标列 ${report.caret_col} 偏差 ${report.caret_dev}` : "") +
          `，报告 ${path.relative(ctx.repoRoot, file)}）`,
      });
      const minRows = spec.minRows ?? 1;
      if (!(report.row_count >= minRows)) {
        throw new StepError(
          `layoutProbe 前提失败：第 ${spec.line} 行在当次窗口里只有 ${report.row_count} 屏（要求 ≥ ${minRows}；` +
            `行高 ${report.line_height}，行元素高 ${report.line_element_height}，文本 ${report.text_len} 字符）。` +
            "这是场景排版前提不成立（宽度 / 字体 / 缩放变了），不是产品缺陷。",
        );
      }
      return;
    }
    // 消息摘录片段跳回的真实 WKWebView Range 几何（change fix-message-quote-fragment-dec02）：
    // 只读卡片摘录对应的 Range 与 transcript 客户盒的相对几何。真机不暴露 scrollTop，AX 也不给
    // 静态文本 bbox；报告落隔离 env，动作内按场景期望判 kind / fullyVisible。
    // 只读样式探针（change unify-selection-focus-style-dec16）：GET /__lumir-style-probe/snapshot，
    // 用 lib/style-probe.mjs 的 judgeStyleProbe（有单测的同一条判据）判场景期望。
    case "styleProbe": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=styleProbe 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const port = process.env.LUMIR_ACCEPTANCE_PORT ?? 1430;
      const resp = await fetch(`http://127.0.0.1:${port}/__lumir-style-probe/snapshot`, { cache: "no-store" });
      if (!resp.ok) {
        throw new InfraError(`styleProbe 读不到快照（HTTP ${resp.status}）——驱动未注入或端点不可达，不是产品 FAIL`);
      }
      const sample = (await resp.json())?.sample;
      if (!sample || typeof sample !== "object") throw new InfraError("styleProbe：快照里没有 sample（探针场不成立，不是产品 FAIL）");
      const f = sample.focused;
      evidence.record({
        kind: "note",
        text:
          `styleProbe 来源 ${sample.inputSource}；焦点 ${f ? `${f.tag}[${f.classes.join(" ")}] outline ${f.outlineStyle} ${f.outlineWidth} ${f.outlineColor} offset ${f.outlineOffset}，` +
            `color ${f.color}，底 ${f.backgroundColor}（--sel ${f.sel}），box-shadow ${f.boxShadow}` : "无"}`,
      });
      const fails = judgeStyleProbe(sample, step.style ?? {});
      if (fails.length > 0) throw new StepError(`styleProbe：${fails.join("；")}`);
      return `styleProbe 通过（来源 ${sample.inputSource}）`;
    }
    case "quoteProbe": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=quoteProbe 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const spec = step.quote ?? {};
      await waitQuoteReady(10_000);
      const tag = vars.$runTag ?? runTag();
      const id = `${tag}-quote-${Date.now().toString(36)}`;
      await sendQuoteCommand({ id, cardIndex: spec.cardIndex ?? -1 });
      const report = await waitQuoteReport(id, 20_000);
      if (report.fatal) {
        throw new InfraError(`quoteProbe fatal（探针场不成立，不是产品 FAIL）：${report.error}`);
      }
      const file = await writeQuoteReport(id, report);
      evidence.record({
        kind: "note",
        text:
          `quoteProbe 卡片 #${report.card_index}/${report.card_count}：${report.kind}，` +
          `引文 ${report.quote_top}..${report.quote_bottom}（transcript 高 ${report.transcript_height}，` +
          `scrollTop ${report.scroll_top}，整段可见 ${report.quote_fully_visible}），报告 ${path.relative(ctx.repoRoot, file)}`,
      });
      if (spec.kind !== undefined && report.kind !== spec.kind) {
        throw new StepError(
          `quoteProbe 期望 ${spec.kind}，实际 ${report.kind}（候选 ${report.candidate_count}，` +
            `引文 ${report.quote_top}..${report.quote_bottom}，transcript 高 ${report.transcript_height}）。`,
        );
      }
      if (spec.fullyVisible !== undefined && report.quote_fully_visible !== spec.fullyVisible) {
        throw new StepError(
          `quoteProbe 期望整段可见=${spec.fullyVisible}，实际 ${report.quote_fully_visible}` +
            `（引文 ${report.quote_top}..${report.quote_bottom}，transcript 高 ${report.transcript_height}）。`,
        );
      }
      return;
    }
    // 只读壳层滚动探针读数（change align-link-activation-dec11 的 12v）：读 .cm-scroller scrollTop，
    // 供「链接菜单四条关闭路径都不改变滚动位置」的漂移断言。记录模式给 `as`，断言模式给 `driftFrom`+`maxDrift`。
    case "scrollProbe": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=scrollProbe 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const port = process.env.LUMIR_ACCEPTANCE_PORT ?? 1430;
      const resp = await fetch(`http://127.0.0.1:${port}/__lumir-scroll-probe/snapshot`, { cache: "no-store" });
      if (!resp.ok) {
        throw new InfraError(`scrollProbe 读不到快照（HTTP ${resp.status}）——驱动未注入或端点不可达，不是产品 FAIL`);
      }
      const body = await resp.json();
      const cm = body?.sample?.elements?.cmScroller;
      if (!cm?.present || typeof cm.scrollTop !== "number") {
        throw new InfraError("scrollProbe：sample 里没有 .cm-scroller 的 scrollTop（探针场不成立，不是产品 FAIL）");
      }
      const top = cm.scrollTop;
      const clickWindowPoint = async (px, py) => {
        const fg = await tryForeground(cu, p, { retries: 2 });
        if (!fg.frontmost) {
          throw new InfraError(`scrollProbe 点击需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）`);
        }
        const axw = await readAx(cu, p, { mode: "ax" });
        const bounds = windowBounds(axw.text);
        if (!bounds) throw new InfraError("scrollProbe 点击：读不到窗口矩形（快照退化），算不出屏幕落点");
        const screenPoint = { x: bounds.x + px, y: bounds.y + py };
        const out = await injectClickWithClickState(p, screenPoint, { mode: 1 });
        await sleep(step.settleMs ?? 500);
        return { screenPoint, out };
      };
      if (step.point !== undefined) {
        const [px, py] = step.point;
        const r = await clickWindowPoint(px, py);
        return `clickPoint 窗口局部 ${px},${py} → 屏幕 ${Math.round(r.screenPoint.x)},${Math.round(r.screenPoint.y)}｜${r.out}`;
      }
      if (step.link !== undefined) {
        // 点击模式：按 title=目标 URL 选中 .cm-lp-link，用其 rect（页面视口坐标 = 窗口点）换算
        // 屏幕落点，走 swift + CGEvent mode 1 真实左键单击——编辑器正文链接没有 AX 节点，这是
        // 唯一能「点中滚动态外链」的坐标来源。
        const links = body?.sample?.elements?.cmLinks ?? [];
        const link = links.find((l) => l?.title === step.link);
        if (!link?.present || !link.rect) {
          throw new InfraError(`scrollProbe link: 找不到 .cm-lp-link[title="${step.link}"]（探针场不成立，不是产品 FAIL）`);
        }
        const cx = link.rect.x + link.rect.width / 2;
        const cy = link.rect.y + link.rect.height / 2;
        const r = await clickWindowPoint(cx, cy);
        return `clickLink 窗口局部 ${Math.round(cx)},${Math.round(cy)} → 屏幕 ${Math.round(r.screenPoint.x)},${Math.round(r.screenPoint.y)}｜${r.out}`;
      }
      if (step.as !== undefined) {
        vars[step.as] = top;
        return `scrollTop=${top}（已记录为 ${step.as}）`;
      }
      const from = step.driftFrom ?? "__lastScrollTop";
      const baseline = vars[from];
      if (baseline === undefined || typeof baseline !== "number") {
        throw new Error(`scrollProbe 缺基线：先 do=scrollProbe as: ${from} 记录 scrollTop`);
      }
      const maxDrift = step.maxDrift ?? 1;
      const drift = Math.abs(top - baseline);
      if (drift > maxDrift) {
        throw new StepError(
          `scrollProbe 滚动漂移 ${drift}px（> ${maxDrift}px；基线 ${baseline}，当前 ${top}）——菜单关闭路径改变了滚动位置`,
        );
      }
      return `scrollTop=${top}（漂移 ${drift}px ≤ ${maxDrift}px）`;
    }
    // 全屏滚动原点断言（change fix-fullscreen-scroll-origin-dec11）：读 /__lumir-scroll-probe
    // 的 snapshot，取表格 / 代码块全屏滚动壳的 scrollLeft / scrollTop，非原点即 StepError。
    case "fsScrollOrigin": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=fsScrollOrigin 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const surface = step.surface;
      const moved = step.moved; // "x" | "y" | undefined（undefined = 断言原点）
      await waitFsScrollReady(10_000);
      const { sample } = await takeFsScrollSnapshot(20_000);
      const key = surface === "codeblock" ? "codeBlockFsPanel" : "tableFsPanel";
      const panel = sample?.elements?.[key];
      if (!panel || panel.present !== true) {
        throw new InfraError(`fsScrollOrigin 未读到 ${surface} 全屏滚动壳（探针场不成立，不是产品 FAIL）。`);
      }
      // P3-A：滚动壳必须可见（宽高非零），隐藏面板的读数不得判 PASS（遮罩没打开时宽高为 0）。
      const rect = panel.rect;
      if (!rect || !(rect.width > 0 && rect.height > 0)) {
        throw new InfraError(
          `fsScrollOrigin ${surface} 滚动壳不可见（rect=${JSON.stringify(rect ?? null)}，遮罩可能未打开），不是产品 FAIL。`,
        );
      }
      const atOrigin = panel.scrollLeft === 0 && panel.scrollTop === 0;
      if (moved === "x") {
        if (panel.scrollLeft <= 0) {
          throw new StepError(`fsScrollOrigin ${surface} 期望横向滚离原点，但 scrollLeft=${panel.scrollLeft}。`);
        }
      } else if (moved === "y") {
        if (panel.scrollTop <= 0) {
          throw new StepError(`fsScrollOrigin ${surface} 期望纵向滚离原点，但 scrollTop=${panel.scrollTop}。`);
        }
      } else if (!atOrigin) {
        throw new StepError(
          `fsScrollOrigin ${surface} 初始滚动位置非原点：scrollLeft=${panel.scrollLeft} scrollTop=${panel.scrollTop}。`,
        );
      }
      return;
    }
    // 编辑器文档见证探针（只读 CM doc 全文 + 选区 + 输入 route）：给「视图 / 源码发散」缺陷
    // 一个机器读数。动作内只写报告（<env>/lumir/acceptance/editor-witness/<tag>.jsonl），判据全部
    // 由场景用 file.jsonl 断言——每个编辑步后分别断 AX 值 / CM doc / dirty 标记 / ⌘S 磁盘，FAIL 形态自分类。
    case "editorWitness": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=editorWitness 只在 dev flavour 可用：驱动由验收实例的 Vite dev server 注入，bundle 实例没有该端点。" +
            "请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑；本次读数是 INVALID，不用于判产品缺陷。",
        );
      }
      const spec = step.witness ?? {};
      await waitEditorWitnessReady(10_000);
      await sendEditorWitnessCommand({ id: spec.tag, declaredRoute: spec.declaredRoute });
      const report = await waitEditorWitnessReport(spec.tag, 20_000);
      if (report.fatal) {
        throw new InfraError(`editorWitness fatal（探针场不成立，不是产品 FAIL）：${report.error}`);
      }
      const file = await writeEditorWitnessReport(spec.tag, report);
      evidence.record({
        kind: "note",
        text:
          `editorWitness ${spec.tag}（declaredRoute=${report.declaredRoute}）：doc ${report.doc_len} 字符 / ${report.lines} 行，` +
          `selection [${report.from},${report.to}] head=${report.head}，报告 ${path.relative(ctx.repoRoot, file)}`,
      });
      return;
    }
    // 验收专用「模拟 tap」（change add-acceptance-tap-probe-dec23）：不经 OS 通知中心，把一条模拟
    // 响应按**与真实 tap 同一条链路**送进验收 bundle——macOS 27.3 上套件点不到通知中心里的条目，
    // 「点通知」类场景因此不再需要人点。request_id 默认从 `cron-state.json` 台账取（见
    // `pickNoticeRequestId` 的可靠性说明），也可显式给 `requestId`。
    case "simulateNotificationTap": {
      if (!bundleBinary()) {
        throw new InfraError(
          "do=simulateNotificationTap 只适用于打包实例：探针编在 `--features acceptance-tap-probe` 的验收构建里" +
            "（node scripts/acceptance/build-bundle.mjs 已打开），dev flavour 没有它。",
        );
      }
      const spec = simulateTapSpec(step);
      const dir = path.join(envHome(), "lumir");
      const triggerPath = path.join(dir, TAP_PROBE_TRIGGER_FILE);
      const receiptPath = path.join(dir, TAP_PROBE_RECEIPT_FILE);
      await mkdirp(dir);
      let requestId = spec.requestId;
      let candidates = [];
      if (!requestId) {
        // 台账条目在投递成功的同一 tick 落盘（见 pickNoticeRequestId）：等它出现再注入，
        // 而不是拿一个「也许还没写」的 id 去点。
        const deadline = Date.now() + spec.timeoutMs;
        for (let attempt = 1; ; attempt += 1) {
          let state = null;
          try {
            state = JSON.parse(await readText(path.join(dir, "cron-state.json")));
          } catch (error) {
            if (error?.code !== "ENOENT") {
              throw new StepError(`读不到可解析的 cron-state.json（${dir}）：${error?.message ?? error}`);
            }
          }
          const picked = state ? pickNoticeRequestId(state, { task: spec.task, kind: spec.kind }) : { requestId: null, candidates: [] };
          if (picked.requestId) {
            requestId = picked.requestId;
            candidates = picked.candidates;
            break;
          }
          if (Date.now() >= deadline) {
            throw new StepError(
              `台账里 ${spec.timeoutMs}ms 内没有 task=${JSON.stringify(spec.task)} kind=${JSON.stringify(spec.kind)} 的通知条目` +
                `（${path.join(dir, "cron-state.json")}，第 ${attempt} 次读取）：通知没投递成功或还没落盘`,
            );
          }
          await sleep(300);
        }
      }
      const id = `tap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // 上一次的回执先清掉：本次等的是**这一份**触发对应的回执。
      await rm(receiptPath, { force: true });
      const trigger = { id, request_id: requestId, action: UN_DEFAULT_ACTION_IDENTIFIER };
      if (spec.source) trigger.expect_source = spec.source;
      // 原子写：先写 .tmp 再 rename，探针不会读到半截 JSON。
      const temp = `${triggerPath}.tmp`;
      await writeFile(temp, `${JSON.stringify(trigger)}\n`, "utf8");
      await rename(temp, triggerPath);
      const receipt = await waitForTapProbeReceipt({ receiptPath, id, timeoutMs: spec.timeoutMs });
      evidence.record({
        kind: "note",
        text:
          `模拟 tap 已注入：request_id=${requestId}（` +
          `${spec.requestId ? "显式给出" : `台账候选 ${candidates.length} 条，取最新一条`}）；` +
          `${spec.source ? `期望 source=${spec.source}（来源由链路自己判，探针不伪造）；` : ""}` +
          `回执 ${JSON.stringify(receipt)}`,
      });
      return requestId;
    }
    case "quitApp": {
      if (!bundleBinary()) {
        throw new InfraError("quitApp 只适用于打包实例（先设 LUMIR_ACCEPTANCE_BUNDLE 构建 bundle）。");
      }
      const out = await quitBundleApp();
      // 记下退出前的 pid：`attachRelaunched` 据此确认「等到的是一个**新**进程」。
      vars.cronQuitPid = out.pid;
      evidence.record({
        kind: "note",
        text: `正常退出应用：pid ${out.pid}（AppleEvent quit 后进程已消失）`,
      });
      return String(out.pid);
    }
    // 点击通知后**按验收 bundle id 重新附着**到被系统拉起的新进程：校验二进制路径是本副本、
    // bundle id 是验收 id，并把新 pid 登记为本次跑批自己的实例（收尾时 stopApp 才收得对）。
    case "attachRelaunched": {
      if (!bundleBinary()) {
        throw new InfraError(
          "attachRelaunched 只适用于打包实例（点击通知只会拉起 .app 形式的实例）。",
        );
      }
      const previousPid = vars.cronQuitPid ?? null;
      const out = await attachRelaunchedBundle({ previousPid });
      adoptRelaunchedPid(ctx, vars, out.pid);
      evidence.record({
        kind: "note",
        text: `重新附着到被系统拉起的实例：pid ${out.pid}（上一实例 pid ${previousPid ?? "无"}；二进制路径与 bundle id 已核）`,
      });
      return String(out.pid);
    }
    // 改 `cron-state.json` 的现场（design §8.2 判据 7 / 8 / 9）：跨天、台账外 request id、
    // 「任务最新会话 ≠ 通知快照会话」三条判据都需要在**退出后、点击前**改状态文件。
    // 只认三个具名编辑，不做通用 JSON patch——通用 patch 等于把断言细节散进场景文本。
    case "cronStateEdit": {
      const edit = step.cronStateEdit;
      if (edit === undefined) throw new StepError("cronStateEdit 步骤缺 cronStateEdit 说明");
      const file = path.join(envHome(), "lumir", "cron-state.json");
      const state = JSON.parse(await readText(file));
      const notices = state.notices ?? {};
      const ids = Object.keys(notices);
      if (ids.length === 0) throw new StepError("cron-state.json 里没有台账条目，无法执行该编辑");
      let detail = "";
      if (edit === "notice_date_yesterday") {
        const target = process.env.LUMIR_ACCEPTANCE_YESTERDAY ?? "";
        const yesterday =
          target !== ""
            ? target
            : new Date(Date.now() - 24 * 60 * 60 * 1000).toLocaleDateString("sv-SE");
        for (const id of ids) notices[id].date = yesterday;
        detail = `把 ${ids.length} 条台账的派发日期改成 ${yesterday}`;
      } else if (edit === "notice_drop") {
        state.notices = {};
        detail = `删掉全部 ${ids.length} 条台账条目（模拟「台账外 request id」）`;
      } else if (edit === "task_session") {
        const target = step.task;
        if (!target) throw new StepError("cronStateEdit: task_session 需要 step.task");
        const current = state.tasks?.[target]?.session_id ?? null;
        const sessionId =
          step.sessionId === "$otherVaultSession"
            ? await otherVaultSessionId(current)
            : step.sessionId;
        if (!sessionId) throw new StepError("cronStateEdit: task_session 需要 step.sessionId");
        state.tasks = state.tasks ?? {};
        state.tasks[target] = { ...(state.tasks[target] ?? {}), session_id: sessionId };
        detail = `把 tasks.${target}.session_id 改成 ${sessionId}（与通知快照不同）`;
      } else {
        throw new StepError(`未知的 cronStateEdit：${edit}`);
      }
      await writeFile(file, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      evidence.record({ kind: "note", text: `cronStateEdit(${edit})：${detail}（${file}）` });
      return detail;
    }
    // 从 config.json 里删掉一条 cron 任务（design §8.2 判据 6：点击已删除任务的通知）。
    // 必须在应用**退出时**做：运守护线程只在启动装载与工具触发的重载时读配置，运行期改文件
    // 不会生效，删任务与点击之间的因果也就断了。
    case "cronTaskEdit": {
      const spec = step.cronTaskEdit;
      const detail = await applyCronTaskEdit(spec);
      evidence.record({ kind: "note", text: `cronTaskEdit：${detail}` });
      return detail;
    }
    // 真实配置目录的只读 stat 基线 / 终态比较（design §8.2「拉起后的正向验证」；r1 P2-1）。
    //
    // **这不是防线**（防线是包装脚本 + 拉起前的静态前置门），而是「没写过」的正向证据：新进程
    // 如果真回落到 `~/.config/lumir`，mtime / size / inode 至少有一项会动。只做 stat 与
    // readdir，不读文件内容、不写、不备份——真实配置目录**只读**。
    case "realConfigStat": {
      const phase = step.realConfigStat;
      if (phase !== "baseline" && phase !== "compare") {
        throw new StepError("realConfigStat 只接受 baseline / compare");
      }
      const dir = path.join(homeDir(), ".config", "lumir");
      const snapshot = await readOnlyStatTree(dir);
      if (phase === "baseline") {
        vars.realConfigStat = snapshot;
        evidence.record({
          kind: "note",
          text: `真实配置目录只读 stat 基线：${snapshot.absent ? "目录不存在" : `${Object.keys(snapshot.entries).length} 个条目`}（dir ino ${snapshot.dir?.ino ?? "—"}）`,
        });
        return snapshot.absent ? "absent" : String(Object.keys(snapshot.entries).length);
      }
      const base = vars.realConfigStat;
      if (!base) throw new StepError("realConfigStat: compare 之前没有 baseline");
      const changed = diffStatTrees(base, snapshot);
      evidence.record({
        kind: "assert",
        ok: changed.length === 0,
        label: "真实 ~/.config/lumir 的只读 stat 前后无变化（mtime / size / inode）",
        detail:
          changed.length === 0
            ? `与基线一致（${Object.keys(snapshot.entries).length} 个条目）`
            : changed.slice(0, 8).join("；"),
      });
      if (changed.length > 0) {
        // 归环境项（INVALID）：design §8.2 把这项定位为「正向验证」，出现变化说明隔离没成立
        // 或真实配置被动过——那是环境问题，不是「某个行为不对」，因此不用 StepError（FAIL）。
        throw new InfraError(
          `真实配置目录被改动（拉起的实例应只写隔离 env）：${changed.slice(0, 8).join("；")}`,
        );
      }
      return "unchanged";
    }
    // 显式「本次运行无效」（change add-cron-runtime-daemon §7.7）：某个步骤在当前环境下无法
    // 客观判定时，用它把整场标 INVALID（退出码 2）——**不伪造 PASS**。`reason` 写进证据与
    // 运行日志，复跑条件由场景正文说明。
    case "invalidate":
      throw new InfraError(`场景声明 INVALID：${step.reason ?? "该步骤当前环境无法客观判定"}`);
    // 证据型读数（`do: note`）：把文本与（可选的）某个文件的大小写进证据目录。
    // 给**不卡 PASS/FAIL 的实证场景**用（S5 的转码体积），不是断言形态。
    case "note": {
      let suffix = "";
      if (step.file !== undefined) {
        const file = await resolveSpecFile(step.file);
        const info = await fileInfo(file);
        if (!info) throw new Error(`note 目标文件不存在：${step.file}`);
        suffix = `；${step.file} = ${info.size} bytes`;
      }
      const text = `${step.text ?? ""}${suffix}`;
      evidence.record({ kind: "note", text });
      return text;
    }
    case "clickNodeText": {
      const ax = await readAx(cu, p);
      const node = ax.nodes.find((n) => n.value === step.text || n.title === step.text);
      if (!node) throw new Error(`找不到节点文本 ${step.text}`);
      return cu.click(p, { index: node.index });
    }
    case "clickEditor": {
      // 仅限已审查为「建立焦点」的场景。精确命中不能用默认动作替代。
      if (ctx.sessionInput) {
        if (step.real || (!ctx.sessionInput.focusOnly && !ctx.sessionInput.paging) ||
            (ctx.sessionInput.paging && (step.dx != null || step.dy != null))) throw new InfraError("会话不支持坐标点击");
        evidence.record({ kind: "note", text: "编辑器聚焦：控件默认动作并复核焦点，未测坐标命中" });
        return cu.focusEditor(p);
      }
      // 编辑器内没有可点节点（AX 里正文节点无 bbox），只能按坐标点：
      // 取 AXTextArea 的 bbox（full 模式下的坐标即截图像素），**从左上角按窗口点偏移**（M762：
      // `dx` / `dy` 是窗口点，密度无关），再用 ⌃N 逐行下行定位——比猜行高可靠。
      //
      // `real: true`（M669）：同一落点改走 **swift + CGEvent 真实左键单击**（mode 1，与
      // doubleClick / drag 同一条通道）。两个动因：① 真实点击同时把窗口做成 key，KimiCU 的
      // 坐标点击在实测里会让窗口**失去 key**（随后 `do: keys` 的键盘整批不落地——场景 163b
      // 的选区手势即此）；② 需要「真的能在渲染块上落下」的判据（228 的属性盒）时，真实
      // 点击与用户手势同形。坐标换算与 `focusWindow click` 共用 `realContentClick`（M678 起
      // 唯一实现；落点**永远在正文里**，没有标题栏分支——M670 的根因见 `CONTENT_FOCUS_DX` 注释）。
      // 本动作**不做焦点校验**（M678）：它承载的是「点到某个渲染块」的语义，落点可能正是会撤下
      // 渲染态的块；要「建立 key window + webview/编辑器焦点」用 `focusWindow click: true`。
      const dx = step.dx ?? CONTENT_FOCUS_DX;
      const dy = step.dy ?? CONTENT_FOCUS_DY;
      if (step.real === true) {
        const c = await realContentClick(cu, p, {
          dx,
          dy,
          label: "clickEditor(real)",
          foregroundRetries: step.retries ?? 4,
        });
        evidence.record({
          kind: "note",
          text:
            `clickEditor(real)：窗口局部 ${Math.round(c.local.x)},${Math.round(c.local.y)}` +
            ` → 截图 ${Math.round(c.shotPoint.x)},${Math.round(c.shotPoint.y)}` +
            ` → 屏幕 ${Math.round(c.point.x)},${Math.round(c.point.y)}｜${c.out}`,
        });
        await sleep(step.settleMs ?? 500);
        return `真实点击 @截图 ${Math.round(c.shotPoint.x)},${Math.round(c.shotPoint.y)}｜${c.out}`;
      }
      // 非 `real` 分支走**同一份**换算（`contentClickGeometry`，r1 评审 P2-1）：KimiCU 的
      // `click x,y` 是截图像素，而 `dx`/`dy` 是窗口点——`shotPoint` 就是「窗口点标定 → 截图像
      // 素落点」的产物。**不要在这里另写一份 `bbox + dx*scale` 公式**：两条通道各写一份，
      // 下次改口径必然只改到一处，而 53 的原始故障恰恰发生在这条通道（真机口径错了、单测
      // 全绿的形态，REVIEW.md「同一语义两处真源」条）。
      //
      // 这份 mode=full 快照本身也不能省：KimiCU 的 `click x,y` 要求「最近一次 get_app_state
      // 带图」（见 `readAxWithScreenshot` 的注释），它同时是落点换算的几何来源。
      const ax = await readAx(cu, p, { mode: "full" });
      const { shotPoint } = contentClickGeometry({
        textarea: ax.textarea,
        bounds: windowBounds(ax.text),
        shot: screenshotSize(ax.text),
        dx,
        dy,
        label: "clickEditor",
      });
      return clickWithRetry(cu, p, shotPoint.x, shotPoint.y);
    }
    case "open":
      return openFile(cu, p, step.file, { marker: step.marker });
    case "vaultOpenPath": {
      if (bundleBinary()) {
        throw new InfraError(
          "do=vaultOpenPath 只在 dev flavour 可用：桥由验收实例的 Vite dev server 注入，" +
            "bundle 实例没有该端点。请去掉 LUMIR_ACCEPTANCE_BUNDLE 后复跑。",
        );
      }
      const target = step.vault === "second" ? secondVaultDir() : vaultDir();
      const timeoutMs = step.timeoutMs ?? 20_000;
      const tag = vars.$runTag ?? runTag();
      const id = `${tag}-vault-open-${Date.now().toString(36)}`;
      await waitVaultOpenReady(10_000);
      await sendVaultOpenCommand({ id, path: target });
      const report = await waitVaultOpenReport(id, timeoutMs + 4_000);
      if (report.ok !== true) {
        throw new StepError(`vaultOpenPath 失败：${report.error ?? "驱动未给出原因"}`);
      }
      evidence.record({
        kind: "note",
        text: `vaultOpenPath：${target}（switchToVault 完整链路，不重启 / 不 reload）`,
      });
      return target;
    }
    case "configWrite": {
      const { readConfig, writeConfig } = await import("./app.mjs");
      const cur = await readConfig().catch(() => ({}));
      const next = {
        // lastVault 缺省沿用当前值（缺省行为与加固前逐字一致）；显式给 step.lastVault 才覆盖
        // ——启动恢复的失效路径要把它指向一个不存在的目录（M159 的 16-startup-restore）。
        lastVault: step.lastVault ?? cur.last_vault ?? (await import("./util.mjs")).vaultDir(),
        mode: cur.editor?.mode ?? "md",
        keys: step.keys !== undefined ? step.keys : cur.keys,
        // 排版三项（M195）：缺省**沿用当前值**，与 keys 同形——否则一次 configWrite 会把上一个
        // 场景／本场景前面设过的 font_size 悄悄抹掉（那正是「改了配置却没生效」最难查的形态）。
        // Enter 自动缩进（M272）：口径与 keys / 排版三项**完全同形**——缺省沿用当前值，
        // 否则一次 configWrite 会把前面设过的 auto_indent 悄悄抹回出厂 true
        //（「改了配置却没生效」里最难查的那一类：改的是 false，看起来是 true）。
        autoIndent: step.autoIndent !== undefined ? step.autoIndent : cur.editor?.auto_indent,
        fontFamily: step.fontFamily !== undefined ? step.fontFamily : cur.editor?.font_family,
        monoFontFamily: step.monoFontFamily !== undefined ? step.monoFontFamily : cur.editor?.mono_font_family,
        fontSize: step.fontSize !== undefined ? step.fontSize : cur.editor?.font_size,
        // 主题（M210）同理缺省**沿用当前值**：否则一次 configWrite 会把前面设过的 ui.theme
        // 连表一起抹掉（`ui` 不写 = 回落 light），归因成本最高的那种「改了配置却没生效」形态。
        theme: step.theme !== undefined ? step.theme : cur.ui?.theme,
        // 栏宽（M228）同形沿用：一次 configWrite MUST NOT 抹掉 `ui.content_width`。
        contentWidth: step.contentWidth !== undefined ? step.contentWidth : cur.ui?.content_width,
        // 界面语言（M282）同形沿用：一次 configWrite MUST NOT 抹掉 `ui.language`
        //（本场景的第一步就要把语言设成 zh，后续步骤若抹掉它，语言切换的起点就没了）。
        language: step.language !== undefined ? step.language : cur.ui?.language,
        // 行号开关（change global-line-numbers-toggle-nov23）同形沿用：一次 configWrite
        // MUST NOT 把前面设过的 `ui.line_numbers` 抹回出厂 `off`。
        lineNumbers:
          step.lineNumbers !== undefined ? step.lineNumbers : cur.ui?.line_numbers,
        // `[editor]` 表**整表透传**（M379；早期 backlog「验收套件表达力缺口」条，原文见 git 历史，现行口径见 README 的 `configWrite` 条）：当前表整份带过来、`step.editor` 覆盖，
        // 具名参数（autoIndent / 排版三项…）在 writeConfig 里排在这张表之后，显式值仍然优先。
        //
        // 为什么要有这条：早先这里逐键列举，M180 新增的 `editor.line_wrap` / `code_block_wrap`
        // 之后每加一个 `[editor]` 键都得回来改套件，否则只能构造「运行期改配置」的场景，构造不出
        // 「启动口径来自 config.json」那一类。整表透传之后新增键不必再动套件（并且顺带保证
        // 「一次 configWrite 不抹掉当前表里任何键」——这正是本文件反复踩过的假红形态）。
        editor: { ...(cur.editor ?? {}), ...(step.editor ?? {}) },
        // [harness] 表整表透传（change add-acceptance-web-build-dec09）：与 front-matter 的
        // config.harness 同一形状、同一 writeConfig 装配。给「运行期切 Web 后端」这类场景用：
        // web: synthetic 场景切 backend 靠 configWrite 写一张完整的 [harness] 表（provider: mock
        // + fixture + web_access.backend），缺省不写 = 本步不动 harness（既有 configWrite 行为
        // 一字不变）。$fixtures / $vault 记号在 loadScenario 已替换为绝对路径。
        harness: step.harness !== undefined ? step.harness : undefined,
      };
      await writeConfig(next);
      // requireVault: false 只对本步的重启生效（该步期待「未打开空态」或首启模式，就绪门里
      // 「树里有 .md 行」这一条必然不成立）；非重启场景照旧走严格门。
      if (step.restart !== false) await ctx.restartApp({ requireVault: step.requireVault !== false });
      return next;
    }
    case "clickInNode": {
      // 点「某个有 bbox 的节点内部」的相对位置：表格这类容器在 AX 里是有坐标的
      // （AXTable @x,y w×h），用它把光标送进指定 cell——比按行数数 ⌃N 稳。
      const ax = await readAx(cu, p, { mode: "full" }); // full 才有截图坐标，与 click x/y 同空间
      const target =
        step.target?.any !== undefined
          ? findByAny(ax.nodes, { role: step.target.role, any: step.target.any, nth: step.target.nth ?? 0 })
          : findNode(ax.nodes, { role: step.target?.role, name: step.target?.name, nth: step.target?.nth ?? 0 });
      if (!target?.bbox) throw new Error(`找不到带 bbox 的节点 ${JSON.stringify(step.target)}`);
      const { x, y, w, h } = target.bbox;
      const px = x + w * (step.dx ?? 0.5);
      const py = y + h * (step.dy ?? 0.5);
      // `count` 原样透传（实测在 WKWebView 里产生不出 DOM 的 `dblclick`，见 README「已知边界」）。
      return clickWithRetry(cu, p, px, py, step.count ? { count: step.count } : {});
    }
    case "doubleClick": {
      // 双击（M209）：KimiCU 的注入通道造不出 WKWebView 的 DOM `dblclick`（坐标 count:2 /
      // AXPress ×2 / 两次独立 click / drag_paths 都试过），唯一能造出来的是 swift + CGEvent
      // 显式设 `kCGMouseEventClickState`（判据与现场见 README「已知边界」的 dblclick 条）。
      //
      // 坐标换算要说清：swift 要的是 **Quartz 全局屏幕坐标**，而 KimiCU 的两种空间都不是它——
      // mode=full（clickInNode / shot 用的那个）给的是**截图像素**（实测 1152×768，是 1200 点的
      // 0.96 倍缩放），mode=ax 给的是**窗口局部点**。本动作走 `readAx`（mode=ax）+ `windowBounds`
      // 的原点相加；混用会让点击落到别处（本 mission 第一轮就踩过：把窗口局部坐标当屏幕坐标，
      // 整轮探针跑成了假现场）。因此这里**核 header**：拿不到窗口局部口径就直接报错，不猜。
      //
      // 还必须先拿前台：真鼠标点击落在**该点最上层的那扇窗**上，目标窗口被别的应用盖住时点击
      // 会打到别人身上（表现为「遮罩不出现」这类与产品无关的假红）。KimiCU 的键盘注入可以后台
      // 走，这条通道不行。
      // 还必须先拿前台：真鼠标点击落在**该点最上层的那扇窗**上，目标窗口被别的应用盖住时点击
      // 会打到别人身上（表现为「遮罩不出现」这类与产品无关的假红）。KimiCU 的键盘注入可以后台
      // 走，这条通道不行。换算与前台前置收在 windowLocalTarget（与修饰键点击共用一份，M379）。
      const { local, point } = await windowLocalTarget(cu, p, step.target, {
        retries: step.retries ?? 4,
        label: "doubleClick",
        dx: step.dx,
        dy: step.dy,
        note: (text) => evidence.record({ kind: "note", text }),
      });
      const out = await injectClickWithClickState(p, point, { mode: step.mode ?? 2 });
      evidence.record({ kind: "note", text: `doubleClick 自报：${out}` });
      await sleep(step.settleMs ?? 900); // 双击到前端处理完（遮罩建 DOM、标签栏重绘）之间有一拍
      return `窗口局部 ${Math.round(local.x)},${Math.round(local.y)} → 屏幕 ${Math.round(point.x)},${Math.round(point.y)}｜${out}`;
    }
    case "drag": {
      // 拖拽：KimiCU 的 drag 工具在 WKWebView 里不产生 DOM 拖拽，因此走 doubleClick 同一条
      // swift + CGEvent 通道（mode 5：down → 插值 dragged → up），坐标换算也完全同口径：
      // 先拿前台（真鼠标拖拽落在最上层那扇窗），再把窗口局部点换算成 Quartz 屏幕坐标。
      // target 两种形态（窗口局部点空间，mode=ax 的 bbox）：
      //   1. `{role,name|any,nth}`：节点 bbox 中心（target.dx0/dy0 给 0..1 偏移）；
      //   2. `{x,y}`：窗口局部坐标。
      // `ctx.tryForeground` / `ctx.injectDrag` 是可注入替身（与 `window.moved` 的判红分类同一口径，
      // 见 `classifyWindowDragFailure` 的注释）：自测用假拖拽验「节点形态落到哪个点」，真实跑批不设这两个
      // 字段，取下面两个实现。MUST NOT 把注入面扩到其它动作——它们没有「注入点是否对」这类判据。
      const fg = await (ctx.tryForeground ?? tryForeground)(cu, p, { retries: step.retries ?? 4 });
      if (!fg.frontmost) {
        throw new Error(
          `drag 需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：真鼠标拖拽会落到最上层那扇窗上，` +
            `此时拖拽不会到达 Lumir。跑拖拽类场景时目标窗口需可见且未被别的应用盖住。` +
            `激活尝试：${foregroundWhy(fg)}`, // M478：两条通道的成败与 osascript stderr 一并给出，不再只有一句「未取得」
        );
      }
      const performDrag = async () => {
        const ax = await readAxForScreenPoint(cu, p, { label: "drag" });
        const bounds = windowBounds(ax.text);
        const t = step.target ?? {};
        let local;
        if (t.x !== undefined) {
          // 窗口局部坐标直给（M236：标题栏标识块这类不一定有 AX bbox 的展示元素）
          local = { x: t.x, y: t.y };
        } else {
          // 节点形态的解析排除**编辑器内部文本**（`uiNodes`，与 `node` 断言同一份过滤）：
          // CodeMirror 把正文拆成 `AXStaticText` 子节点，正文里恰好有一行与目标同名时，按名字
          // 取「文档序第一个」会拿到编辑器内的那个——落点被拖到正文上，而断言还以为拖的是
          // 候选行 / 列表行（2026-12-09 的 866 现场：`^notes/alphabet\.md$` 第 0 个命中是编辑器
          // 内的 index 223）。消费方：866（wikilink 候选行）。
          const nodes = uiNodes(ax.nodes);
          const node =
            t.any !== undefined
              ? findByAny(nodes, { role: t.role, any: t.any, nth: t.nth ?? 0 })
              : findNode(nodes, { role: t.role, name: t.name, nth: t.nth ?? 0 });
          if (!node?.bbox) throw new Error(`drag：找不到带 bbox 的节点 ${JSON.stringify(t)}`);
          local = { x: node.bbox.x + node.bbox.w * (t.dx0 ?? 0.5), y: node.bbox.y + node.bbox.h * (t.dy0 ?? 0.5) };
        }
        const from = { x: bounds.x + local.x, y: bounds.y + local.y };
        const to = { x: from.x + (step.dx ?? 0), y: from.y + (step.dy ?? 0) };
        // 越界检查默认开着（防坐标空间错乱假现场）；拖标题栏移动窗口时终点**故意**出窗
        // （窗口跟着光标走），这种步骤显式写 allowOutOfBounds: true 跳过终点检查。
        const checkPoints = step.allowOutOfBounds === true ? [from] : [from, to];
        for (const pt of checkPoints) {
          if (pt.x < bounds.x || pt.x > bounds.x + bounds.w || pt.y < bounds.y || pt.y > bounds.y + bounds.h) {
            throw new Error(`drag：算出的屏幕点 ${JSON.stringify(pt)} 落在窗口 (${bounds.x},${bounds.y} ${bounds.w}×${bounds.h}) 之外`);
          }
        }
        const out = await (ctx.injectDrag ?? injectDrag)(from, to);
        // 通道自报写入当次证据，不能只留在终端里。
        // 这三个 swift 通道的动作只回一行文本，落进 steps.md 才能复盘「frontmost 是谁 / 点在哪」。
        evidence.record({ kind: "note", text: `drag 自报：${out}` });
        await sleep(step.settleMs ?? 500); // 松手后的提交（rAF 末帧 + 写盘）之间有一拍
        return { out, local };
      };
      const first = await performDrag();
      // 选区建立的正观测 + 有界重试（M501，121 的独立拖选 flake 落地）：真实 CGEvent 拖选
      // 偶发造不出选区（121 当日 4 跑 1 PASS）——选区本身 AX 读不到（README「已知边界」），
      // 可观测的下游产物由场景给 `selection` 模式（与 ax.has 同一 matcher 口径：子串或 /正则/，
      // 如选区驱动的浮动钮）。给了才启用：拖完即验，未命中重试拖选（每次重选重新解析坐标），
      // 至多 2 次；耗尽仍无选区如实判 FAIL，见验收 README「动作」的 drag.selection。
      // 不给 `selection` 的步骤（53 等）行为一字不变。
      if (step.selection !== undefined) {
        const want = matcher(step.selection);
        const maxRetry = 2;
        let attempts = 1;
        while (true) {
          const axNow = await readAx(cu, p);
          if (want.test(axNow.text)) {
            if (attempts > 1) {
              evidence.record({
                kind: "note",
                text: `drag 选区正观测第 ${attempts} 次拖选才建立（前 ${attempts - 1} 次真实拖选未造出选区）`,
              });
            }
            break;
          }
          if (attempts > maxRetry) {
            throw new Error(
              `drag 后选区未建立：正观测 ${want.show} 在 ${maxRetry + 1} 次真实拖选后仍未命中——` +
                "真实拖选通道本次未造出选区（121 实证过的 flake 形态），如实判 FAIL，不静默放过；" +
                "先复跑一次场景再归因；仍失败按产品缺陷排查。见 scripts/acceptance/README.md「动作」中 drag 的 selection 说明。",
            );
          }
          evidence.record({
            kind: "note",
            text: `drag 后选区未建立（正观测 ${want.show} 未命中），重试拖选第 ${attempts}/${maxRetry} 次`,
          });
          await sleep(600); // 前一次松手到下一次按下之间留一拍（连发可能合成一次长按）
          await performDrag();
          attempts += 1;
        }
      }
      return `窗口局部 ${Math.round(first.local.x)},${Math.round(first.local.y)} → +${step.dx ?? 0},${step.dy ?? 0}｜${first.out}`;
    }
    // 拆开的按压序列（change native-drag-reveal-scenario-dec14）：phase=down 按住 → move 拖动 → up 抬起，
    // 三段之间场景可以插 layoutProbe 读数（mode 5 的 `drag` 一气呵成，中途无法采样）。落点 = 编辑器
    // AXTextArea bbox 左上角 + (dx,dy)（窗口局部点，与 clickEditor 同一份 contentClickGeometry 换算）。
    // 场景应以 up 收尾；动作失败时按键可能仍按住，场景收尾 finally 会用 `releasePointer` 补一次 up（vars.__heldPointer）。
    case "pointer": {
      const fg = await (ctx.tryForeground ?? tryForeground)(cu, p, { retries: step.retries ?? 2 });
      if (!fg.frontmost) {
        throw new InfraError(`pointer 需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：${foregroundWhy(fg)}`);
      }
      const ax = await readAx(cu, p, { mode: "full" });
      const geo = (dx, dy) => contentClickGeometry({ textarea: ax.textarea, bounds: windowBounds(ax.text), shot: screenshotSize(ax.text), dx, dy, label: "pointer" });
      const from = geo(step.dx, step.dy);
      const to = step.phase === "move" ? geo(step.toDx, step.toDy) : null;
      const inject = ctx.injectPointer ?? injectPointer;
      // down 可能已投递而回执丢失：先记再注入（多一次 up 无害，漏一次 up 会让左键一直按住）。
      if (step.phase === "down") vars.__heldPointer = from.point;
      const out = await inject(step.phase, from.point, to?.point);
      if (step.phase === "up") vars.__heldPointer = null;
      evidence.record({ kind: "note", text: `pointer ${step.phase} 自报：${out}` });
      await sleep(step.settleMs ?? 150);
      return `pointer ${step.phase}｜${out}`;
    }
    case "hover": {
      // 悬停（M443）：真机层驱动 hover 类 UI 的唯一通道（此前套件没有 hover 动词，hover 判据
      // 只能写负向——见 README「已知边界」原条目）。通道 = cgevent-click.swift 的 mode 0
      // （只投 `mouseMoved`，不按鼠标键），坐标换算复用 doubleClick / drag 同一份
      // `windowLocalTarget`（三种 target 形态：节点中心 / `{x,y}` 窗口局部点 / `anchor` 锚点 +
      // 像素偏移——ctx 读数在 AX 里没有 bbox，只能锚它左邻的权限 chip）。
      //
      // **前台是硬前提，拿不到按「环境项」报 INVALID**：真鼠标事件落在该点最上层的那扇窗上，
      // 窗口被别的应用盖住时事件根本不到 Lumir。AXRaise **无法**把后台 app 抢到前台（M135 r2
      // 实测，tower 纪律明令不抢焦点），因此后台跑批时这一条会红——而红的是环境不是产品。
      // 抛 InfraError（而不是普通 Error）让整场标 INVALID、退出码升到 2（README「退出码」节
      // 的语义：本次运行的读数不算数），复跑条件 = 把前台让给 Lumir。
      //
      // **先 park 再移**：`mouseenter` 只在「hover 目标发生变化」时触发——光标恰好已在目标上
      // 时单次 mouseMoved 不产生事件，气泡不会开，场景会得到一条与产品无关的假红（REVIEW.md「断言等价于子串」条：「先造一个必须让它 FAIL 的输入」）。park 点取窗口左上角内侧 2px（标题栏区，
      // 不带 hover UI），与目标点接近时跳过 park（不值得为几像素多起一次 swift 进程）。
      const fg = await tryForeground(cu, p, { retries: step.retries ?? 4 });
      if (!fg.frontmost) {
        throw new InfraError(
          `hover 需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：真实鼠标事件落在最上层的那扇窗上，` +
            `窗口被别的应用盖住时事件不会到达 Lumir。本次运行该场景读数不算数（环境项，非产品缺陷）——` +
            `把前台让给 Lumir 后复跑。激活尝试：${foregroundWhy(fg)}`,
        );
      }
      const { bounds, local, point } = await windowLocalTarget(cu, p, step.target, {
        retries: 1,
        label: "hover",
        dx: step.dx,
        dy: step.dy,
        requireFrontmost: false,
        note: (text) => evidence.record({ kind: "note", text }),
      });
      const park = { x: bounds.x + 2, y: bounds.y + 2 };
      if (Math.abs(park.x - point.x) > 4 || Math.abs(park.y - point.y) > 4) {
        await injectHover(p, park);
      }
      const out = await injectHover(p, point);
      evidence.record({ kind: "note", text: `hover 自报：${out}` });
      await sleep(step.settleMs ?? 500); // hover 到前端开浮层之间有一拍（mouseenter → 建 DOM）
      return `窗口局部 ${Math.round(local.x)},${Math.round(local.y)} → 屏幕 ${Math.round(point.x)},${Math.round(point.y)}｜${out}`;
    }
    case "resizeWindow": {
      // AX 直写窗口尺寸（M236，窄窗退让的真机验证）：确定值通道。高度缺省保持当前。
      const ax = await readAx(cu, p);
      const bounds = windowBounds(ax.text);
      if (!bounds) throw new Error("resizeWindow：读不到窗口矩形（header 的 captured_bounds / window_bounds，AX 快照退化）");
      const out = await resizeWindowAX(p, step.width, step.height ?? bounds.h);
      await sleep(step.settleMs ?? 500); // matchMedia change → DOM 显隐切换有一拍
      return out;
    }
    case "record": {
      // 路径口径与 file 断言同源（M180）：`env:` 前缀此前不被识别，记出来的是一个不存在的
      // 路径、基线成 null——`unchangedSince` 于是报「内容已变：undefined -> …」（方向是安全的
      // 假红），但同一个 null 基线在 `mtimeNewerThan` 那边会退化成「0 基线」的假绿。统一走
      // resolveSpecPath：`env:` 前缀、绝对路径与 vault 相对路径三种写法都按 file 断言的口径解析。
      // 路径解析与 file 断言**同源**（走 resolveSpecFile，含 glob）：M272 实测到的一条静默坑——
      // `resolveSpecPath` 不展开 glob，诊断日志这类「文件名由 app 决定」的产物会记成 null 基线，
      // 而 `mtimeNewerThan` 的 null 基线会退化成「0 基线」（README 已记过这条假绿形态），
      // 其余 `*Since` 则报「未记录基线」。这里两条一起堵：支持 glob 取 mtime 最新一份，
      // 且目标不存在即报错（不把「读不到」记成 null）。
      const file = await resolveSpecFile(step.file);
      const info = await fileInfo(file);
      if (!info) {
        throw new Error(`记录基线失败：${step.file} 不存在（基线记成 null 会让配对断言退化）`);
      }
      vars[step.as ?? step.name] = info;
      return info;
    }
    case "recordEditor": {
      // 记录编辑器文本，供 editor.unchangedSince 做逐字节比较（负向匹配不够强）。
      // 读数走 readStableEditor（M864）：AX 长值偶发在 UTF-8 边界截断，单次残读会把基线记坏，
      // 后续比较直接假红（148 真机 run3 的现场：基线里的「第」读成 U+FFFD）。
      // 编辑器节点不在 AX 快照里时**报错**，不许存成空串基线——否则后面对比 "" === "" 会假绿
      // （实证：⌘/ 面板打开期间 AX 里没有 AXTextArea）。
      const reading = await readStableEditor(async () => {
        const ax = await readAx(cu, p);
        return { found: Boolean(ax.textarea), text: ax.editor ?? "" };
      });
      if (!reading.found) {
        throw new Error("记录编辑器基线失败：AX 快照里没有 AXTextArea（modal 打开期间常见），基线不能记成空串");
      }
      if (reading.undecidable) {
        // fail-closed（r1 P1-1）：读数耗尽 = 基线不可信，拒记；整场按 INVALID 报，不写入 vars。
        throw new InfraError(
          `记录编辑器基线失败：AX 读数在 ${reading.attempts} 次重读内没有稳定` +
            `${reading.unclean ? "（含 U+FFFD 残读）" : "（连续不一致）"}——基线不可信，拒记；` +
            "本场景标 INVALID（不按产品缺陷判；稍后重跑）。" +
            `读数千样：${JSON.stringify(reading.samples)}`,
        );
      }
      vars[step.as] = reading.text;
      if (reading.unclean) {
        evidence.record({
          kind: "note",
          text: `recordEditor：读数过程中出现过 AX 残读（U+FFFD），已重读到稳定基线（${reading.text.length} 字符）`,
        });
      }
      return `${reading.text.length} 字节`;
    }
    case "vaultRm": {
      // finding-727：非递归与递归 MUST 共用同一道路径闸门（resolveVaultActionPath）——递归只改
      // `rm` 的 flag，不放松落点。旧实现里非递归分支直接 `path.isAbsolute(f) ? f : …`，任意绝对
      // 路径都能删（只差一个 recursive 就把「删一个文件」升级成「删一棵目录」）。
      const files = step.files ?? [step.file];
      if (!Array.isArray(files) || files.length === 0) {
        throw new StepError(`do=vaultRm 需要 file 或非空的 files 数组，实际 ${JSON.stringify(step.files)}`);
      }
      if (step.recursive !== undefined && typeof step.recursive !== "boolean") {
        throw new StepError(`do=vaultRm 的 recursive 需要布尔值，实际 ${JSON.stringify(step.recursive)}`);
      }
      const removed = [];
      for (const f of files) {
        // followFinal: false —— 最后一段是符号链接时删链接本身、不删目标（只校验链接所在位置）。
        const target = resolveVaultActionPath(f, { label: "do=vaultRm", followFinal: false });
        await rm(target, { recursive: step.recursive === true, force: false }); // 真删除；不存在则报错，避免「删了个寂寞」还当成功
        removed.push(path.basename(target));
      }
      return removed.join(", ");
    }
    // 只读前台读数（change align-snapshot-link-activation-dec11 的 40l 窗口失活探针）：读 lsappinfo front
    // 的可读化 pid（名字），写进 steps 证明「切换前非 Lumir / 切换后 Lumir」；不抢前台。
    case "frontmost": {
      const label = frontmostLabel();
      evidence.record({ kind: "note", text: `前台读数：${label}` });
      return `前台：${label}`;
    }
    case "focusWindow": {
      const fg = await tryForeground(cu, p, { retries: step.retries ?? 2 });
      vars.__foreground = fg;
      // M478：这一步的结果（手段与失败原因）就是它的产出，直接写进证据，不再只回一句「已取得 / 未取得」。
      const note = foregroundNote(fg);
      if (step.click !== true) return note;
      // key window 前置 + webview 焦点（M669 引入，M678 换落点并加校验）。`tryForeground` 只保证
      // **app 在前台**，而真鼠标点击与 CGEvent 滚轮落在 **key window** 上；「启动即在前台」时它
      // 直接早退、窗口未必是 key（M667：随后第一次 KimiCU 点击被激活吃掉、截图里红绿灯转灰）。
      //
      // **单击落在编辑器正文里，不是标题栏**（M670 的实证）：标题栏整条是
      // `data-tauri-drag-region="deep"` 拖拽区，真实单击打在那里让 WKWebView **失去**焦点——
      // 此后整页 mouseMoved 停投、`:hover` 不更新、键盘注入整批不可靠，而点击本身"成功"且无报错。
      // 正文单击同一拍买到三样：窗口 key、webview 焦点、编辑器焦点（键盘有落点），且不写文档。
      //
      // 动作**自校验**（M678）：只证明「点了一下」不够——每次单击后读 AX，要求恰有一个 focused
      // 节点且它就是编辑器的 AXTextArea；未建立就再点（第一次可能被激活吃掉），上限 `retries`；
      // 耗尽抛 InfraError（本场读数不算数，因为后续 hover / 键盘都不可信）。
      if (!fg.frontmost) {
        throw new InfraError(
          `focusWindow.click 需要窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：` +
            `真鼠标事件落在最上层那扇窗上。激活尝试：${foregroundWhy(fg)}`,
        );
      }
      const result = await establishEditorFocus({
        label: "focusWindow.click",
        attempts: step.retries ?? CONTENT_FOCUS_ATTEMPTS,
        clickOnce: async (attempt) => {
          const c = await realContentClick(cu, p, {
            dx: CONTENT_FOCUS_DX,
            dy: CONTENT_FOCUS_DY,
            label: "focusWindow.click",
            foregroundRetries: step.retries ?? 2,
          });
          evidence.record({
            kind: "note",
            text:
              `focusWindow.click：第 ${attempt} 次真实正文单击 @窗口 ` +
              `${Math.round(c.local.x)},${Math.round(c.local.y)} → 截图 ` +
              `${Math.round(c.shotPoint.x)},${Math.round(c.shotPoint.y)} → ` +
              `屏幕 ${Math.round(c.point.x)},${Math.round(c.point.y)}｜${c.out}`,
          });
          await sleep(step.settleMs ?? 500);
          return c;
        },
        readFocus: async () => {
          const ax = await readAx(cu, p);
          return focusedRoleReading(ax.nodes, { editor: ax.textarea });
        },
        readKeyWindow: async () => readKeyWindowState(p),
      });
      const last = result.tries.at(-1).click;
      const keyText = result.key
        ? `窗口 AXfocusedWindow=${result.key.focused ?? "unknown"}`
        : "窗口 AXfocusedWindow=未读";
      evidence.record({
        kind: "note",
        text:
          `focusWindow.click：焦点已建立（第 ${result.attempt} 次单击）｜focused=${result.reading.roles.join(",")}` +
          `｜${keyText}｜落点 窗口 ${Math.round(last.local.x)},${Math.round(last.local.y)}` +
          ` → 截图 ${Math.round(last.shotPoint.x)},${Math.round(last.shotPoint.y)}`,
      });
      return (
        `${note}｜key window + webview 焦点：真实正文单击 @窗口 ` +
        `${Math.round(last.local.x)},${Math.round(last.local.y)} → 截图 ` +
        `${Math.round(last.shotPoint.x)},${Math.round(last.shotPoint.y)} → 屏幕 ` +
        `${Math.round(last.point.x)},${Math.round(last.point.y)}｜focused=${result.reading.roles.join(",")}` +
        `｜${keyText}（第 ${result.attempt} 次）`
      );
    }
    case "vaultWrite": {
      // finding-727：相对路径限本 vault、绝对路径限套件自有根、`..` 与符号链接逃逸一律拒。
      const file = resolveVaultActionPath(step.file, { vault: step.vault, label: "do=vaultWrite" });
      if (ctx.sessionInput?.readOnly) {
        // 隔离场景不能进入普通写入路径；只准受审步骤在本轮创建尚不存在的合成文档。
        if (!ctx.createSessionSample) throw new InfraError("本场景没有创建样本的权限");
        return ctx.createSessionSample(step, file);
      }
      await mkdirp(path.dirname(file)); // 嵌套路径（M221 场景 36 起）：目录行的 chevron 对齐需要真目录
      await writeFile(file, step.content ?? "");
      return file;
    }
    case "mockFill": {
      // 运行期把 mock fixture 里的 `${run_id}` 占位替换为最近一段子运行审计的 run_id
      // （M590）：resume 语义（§8.8 / §8.9）要求调用参数带上真实 run_id，而 mock 脚本是
      // 静态文件——run_id 只存在于运行期（审计文件名 = `<run_id>.jsonl`，真源一处）。
      // 落点是 `$env` 工作区下的副本（M745 起模板由 front-matter 的 `seed.envFiles` 在起 app
      // **之前**预置，见 app.mjs 的 writeSeedEnvFile），仓库 fixtures 原文不动。
      const rel = envRelPath(step.file, "do=mockFill");
      const target = path.join(envHome(), "lumir", rel);
      const runsRoot = path.join(envHome(), "lumir", "harness", "subruns");
      const entries = [];
      for (const vaultDirName of await readdir(runsRoot).catch(() => [])) {
        const dir = path.join(runsRoot, vaultDirName);
        for (const name of await readdir(dir).catch(() => [])) {
          if (!name.endsWith(".jsonl")) continue;
          const full = path.join(dir, name);
          const info = await stat(full).catch(() => null);
          if (info) entries.push({ runId: name.slice(0, -".jsonl".length), mtime: info.mtimeMs });
        }
      }
      if (entries.length === 0) {
        throw new Error("do=mockFill：找不到任何子运行审计文件（run_id 无可填入的来源）——先跑一段子运行");
      }
      entries.sort((a, b) => b.mtime - a.mtime);
      const runId = entries[0].runId;
      const text = await readFile(target, "utf8");
      const replaced = text.split("${run_id}").join(runId);
      if (replaced === text) {
        throw new Error(`do=mockFill：${rel} 里没有 \${run_id} 占位（写错文件？）`);
      }
      await writeFile(target, replaced);
      return `${runId} → ${rel}`;
    }
    case "envChmod": {
      const target = applyEnvChmod(step);
      return `${target} → ${step.mode}`;
    }
    case "envWrite": {
      // 隔离配置目录下的写入（change add-harness-subagents §8.4 的现场需要：用户级子代理定义
      // 落在 `<config_dir>/agents/`，`vaultWrite` 只能写 vault）。路径相对 `<隔离配置>/lumir`，
      // 绝对路径与 `..` 一律拒绝——允许逃逸就等于给场景开了写用户 HOME 的口子（判定点唯一：
      // util.mjs 的 envRelPath）。
      const rel = envRelPath(step.file, "do=envWrite");
      const target = path.join(envHome(), "lumir", rel);
      await mkdirp(path.dirname(target));
      // `$vault` / `$vault2` 记号替换：预置 JSONL 的 `vault_root` 必须是当前验收 vault 的
      // 真实路径（场景 724 现场）；不含记号的内容逐字不变。
      await writeFile(target, substituteSeedTokens(step.content ?? ""));
      return target;
    }
    case "vaultAppend": {
      // finding-727：与 vaultWrite 同一道闸门（同族逃逸路径，只修 write 会留下 append 这个口子）。
      // P3-1：与 --check 传同一组参数——`vault: second` 在运行期同样落到第二合成 vault。
      const file = resolveVaultActionPath(step.file, { vault: step.vault, label: "do=vaultAppend" });
      await appendFile(file, step.content ?? "");
      return file;
    }
    case "vaultSparse": {
      // 稀疏文件（M241，editable-non-md-files 场景 42）：`ftruncate` 出一个「大小 = size
      // 字节、内容为零、几乎不占磁盘」的文件。用途只有一个——把 app 的**按大小拒绝**
      // 分支（`ATTACHMENT_MAX_BYTES` 50MB）在真机上变成可达：提交一份 50MB+ 的实体
      // fixture 不可接受，`vaultWrite` 的 content 是字符串也造不出来。
      // `step.size` 是**大小**（字节，必须 > 0）；文件若已存在会被截断到该大小（幂等）。
      // `step.vault: "second"` 指定第二个合成 vault（M283 场景 60 需要给**切换目标**撑窗口
      // ——指示那条断言追的是「切到目标 vault 的装载窗口」，放大器必须落在目标一侧）；
      // 缺省仍是验收 vault（既有场景逐字不变）。
      // finding-727：与 vaultWrite 同一道闸门（稀疏文件同样是写盘能力）。
      const file = resolveVaultActionPath(step.file, { vault: step.vault, label: "do=vaultSparse" });
      if (!Number.isInteger(step.size) || step.size <= 0) {
        throw new Error(`do=vaultSparse 需要正整数 size（字节），收到 ${JSON.stringify(step.size)}`);
      }
      await mkdirp(path.dirname(file));
      const handle = await open(file, "w");
      try {
        await handle.truncate(step.size);
      } finally {
        await handle.close();
      }
      return `${file}（${step.size} 字节，稀疏）`;
    }
    case "restart": {
      // `windowState`（M437）：构造「启动时的窗口尺寸存档」现场——必须落在 stop 与 launch
      // 之间的空窗里（app 退出时会 flush 存档，活着时预置会被覆盖），所以走 restartApp 的
      // `beforeLaunch` 钩子，而不是一个独立的「先写文件再 restart」步骤。
      const ws = step.windowState;
      const edit = step.cronTaskEdit;
      await ctx.restartApp({
        requireVault: step.requireVault !== false,
        beforeLaunch:
          ws === undefined && edit === undefined
            ? undefined
            : async () => {
                if (edit !== undefined) {
                  // 应用已退出、尚未拉起：手改配置的唯一安全窗口（守护线程只在启动装载时读配置）。
                  evidence.record({ kind: "note", text: `restart.cronTaskEdit：${await applyCronTaskEdit(edit)}` });
                }
                if (ws === undefined) return;
                const out = await writeWindowState(ws);
                evidence.record({
                  kind: "note",
                  text:
                    out.content === null
                      ? `restart.windowState：清空存档（${out.file}）`
                      : `restart.windowState：写入存档 ${out.file}\n${out.content}`,
                });
              },
      });
      if (ctx.foregroundNote) evidence.record({ kind: "note", text: ctx.foregroundNote });
      return;
    }
    case "migrateHarnessSessions": {
      // 一次性归位脚本（change harness-sessions-per-vault，M433）：**手动执行**这一步的现场化
      // ——脚本不进产品运行时，验收里由本动作以隔离配置目录为入参跑一次，等价于「用户手跑一遍」。
      // 判据两件可机读的事：退出码 0（有文件搬不动时脚本自报并返回 1）与 stdout 计数；完整输出
      // 落证据（kind=note），复盘时与目录结构对账。脚本本体：
      // `scripts/migrate-harness-sessions.mjs`（门禁不含它，属一次性制品）。
      const script = path.join(ctx.repoRoot, "scripts", "migrate-harness-sessions.mjs");
      const configDir = path.join(envHome(), "lumir");
      let out = "";
      let code = 0;
      try {
        out = execFileSync(process.execPath, [script, configDir], {
          encoding: "utf8",
          cwd: ctx.repoRoot,
        });
      } catch (e) {
        out = `${e.stdout ?? ""}${e.stderr ?? ""}`;
        code = e.status ?? 1;
      }
      evidence.record({
        kind: "note",
        text: `do: migrateHarnessSessions（退出码 ${code}）\n${out.trim()}`,
      });
      evidence.record({
        kind: "assert",
        ok: code === 0,
        label: "一次性归位脚本退出码 0（有文件搬不动时脚本自报非零，重跑收敛）",
        detail: out.trim().split("\n").slice(-4).join(" / "),
      });
      return;
    }
    default:
      throw new Error(`未知动作 do=${step.do}`);
  }
}

/** 坐标注入（`click` 的非左键路径）要的那份快照：**带截图的 mode=full**。
 *
 *  为什么不复用 `readAxForScreenPoint`（mode=ax）：KimiCU 的 `click` x,y 是**截图像素**，且它要求
 *  「最后一次 `get_app_state` 带图」——而 mode=ax 的快照按设计不带图（header 自述
 *  `screenshot: none — no image attached`）。旧实现用 mode=ax 找 bbox、又要求 `ax.image` 在场，
 *  于是 `button: right` 的节点路径**必然**走到 `取不到窗口截图` 那条错因（M244 / M249 / M251 /
 *  M252 / M254 同族；M256 的 47 / 50 整段 FAIL 即此）。mode=full 的 bbox 本来就是截图像素口径
 *  （header 自述 `bbox @x,y w×h and click/scroll/drag x,y are screenshot pixels`），一份快照同时
 *  满足「有图」与「坐标同空间」两件事。
 *
 *  截图偶发缺席（KimiCU 服务退化，README「已知边界」）时重试几拍再判死；判死时如实报通道取不到图，
 *  不静默换一个坐标空间去点。 */
async function readAxWithScreenshot(cu, pid, { retries = 3 } = {}) {
  let last = null;
  for (let i = 0; i < retries; i++) {
    const ax = await readAx(cu, pid, { mode: "full" });
    last = ax;
    if (ax.image && screenshotSize(ax.text)) return ax;
    await sleep(700);
  }
  throw new Error(
    `取不到窗口截图，无法用坐标注入点击（连试 ${retries} 次 mode=full 都无图，末次 element_count=` +
      `${last?.nodes.length ?? 0}）——KimiCU 的截图通道退化，见 README「已知边界」的「AX 快照可能退化」条` +
      `（处理办法是重启 KimiCU 服务，不是改场景）`,
  );
}

/** 截图尺寸（header 的 `screenshot: 2048×1365 px`）：坐标注入通道的可视区上界，与 bbox 同一空间。
 *  无图时 header 写的是 `screenshot: none — …`，解析不到即 null（调用方退到窗口矩形）。
 *  上游 0.6.8 起长边上限从 1152 提到 2048，缩放比例因此不再是「点 × 0.96」——套件一律按
 *  `截图尺寸 ÷ 窗口矩形` 现算（见 `contentClickGeometry` / `pixel` 断言），不写死常数。 */
export function screenshotSize(axText) {
  const m = /screenshot:\s*(\d+)×(\d+)\s*px/.exec(axText);
  return m ? { w: +m[1], h: +m[2] } : null;
}

/** 采样方块的缺省边长，单位是**窗口点**（M762；`pixel.patch` / `geom.painted.patch` 共用）。
 *
 *  与 `pixel.mjs` 的 `DEFAULT_PATCH`（截图像素，底层取色函数的缺省）同名不同单位，故另起一处：
 *  场景面的 `patch` 描述的是「采样方块在多宽的物理区域里取色」——笔画宽度、行高都是点，方块边长
 *  也必须是点，否则上游一改截图密度（0.6.8：1152 → 2048），同一份标定的物理面积就缩掉 1.78×
 *  （64 的 eink 字形采样因此落进行间、亮度跨度从 64 塌到 10）。
 *
 *  7pt 就是 1152 时代 7px 的物理尺寸（0.96 px/pt ⇒ 7.3pt）：那一刻的标定语义原样保留，改单位
 *  不改变当时的读数。 */
const DEFAULT_PATCH_PT = 7;

/** 采样方块的边长：窗口点 → 截图像素（M762）。两个轴的缩放比只差抗锯齿级的零头，取均值。 */
function patchToPx({ patch, bounds, shot }) {
  const scale = (shot.w / bounds.w + shot.h / bounds.h) / 2;
  return Math.max(1, Math.round(patch * scale));
}

/** 窗口局部点 → 截图像素（M762）：**场景面的坐标一律是窗口点**，截图像素只在「取图 / KimiCU
 *  坐标注入」这一层出现，换算集中在这一处。
 *
 *  为什么必须有这一层：截图的密度由上游决定（KimiCU 0.6.8 把长边从 1152 提到 2048，0.96 →
 *  1.707 像素/点），同一组「截图像素」常量在上游改版后指向另一个物理点。已收口的三处消费者：
 *  `sampleWindowPx`（像素断言）、`do: scroll` 的 `target {x,y}`（KimiCU scroll 与滚轮兜底共用）、
 *  `clickEditor`（走 `contentClickGeometry` 的同一套算式）、`do: click` 的 `target {x,y}`
 *  （2026-12-16，runner 自己取 mode=full 快照后折成驱动的截图像素）。 */
export function pointToShotPx({ pt, bounds, shot }) {
  return {
    x: Math.round(pt.x * (shot.w / bounds.w)),
    y: Math.round(pt.y * (shot.h / bounds.h)),
  };
}

/** 一处采样窗口（M762）：采样点与方块边长都是**窗口点**，这里唯一一次折成截图像素。
 *
 *  为什么集中在一处：`pixel` 断言的三种形态（same / differ / contrast）与 `geom.painted` 的扫描
 *  都吃「一个点 + 一个方块」，各自的换算若各写一遍，改口径时必然只改到一处（REVIEW.md「同一语义
 *  两处真源」条）。换算比例从**同一份** AX 快照的 header 现取（`screenshotSize` / `windowBounds`），
 *  不写死常数——上游改截图长边时这里跟着走。 */
export function sampleWindowPx({ pt, patch, bounds, shot }) {
  const { x, y } = pointToShotPx({ pt, bounds, shot });
  return { px: x, py: y, patchPx: patchToPx({ patch, bounds, shot }) };
}

/** scroll 的滚轮兜底方案（M644 / M761）。**不返回 null**：算不出来时给 `{ reason }`，让调用方把
 *  「兜底为什么没跑」写进证据与错误；算得出时给 `{ point, dy, dx }`（`point` 是 Quartz 屏幕点）。
 *
 *  为什么强调这一点：旧实现「缺几何 ⇒ null」，而 KimiCU 通道失败时兜底分支按 `!== null` 跳过，
 *  最终只报一句「通道边界」——2026-10-27 的 header 改名（`window_bounds` → `captured_bounds`）
 *  让 224/234 的兜底这样静默消失，读证据的人分不出「兜底没跑」与「兜底跑了也没用」
 *  （REVIEW.md「读不到当成空」条的同族形态，只是藏在兜底路径里）。
 *
 *  落点口径：`target: {x,y}` 与节点 bbox 都是**截图像素**（与 KimiCU 的 scroll / click 同空间），
 *  再按 `窗口矩形 ÷ 截图尺寸` 换算成窗口局部点、加窗口原点 = Quartz 屏幕点（与 `windowLocalTarget`
 *  同一把尺）。`page` 形态不换算行数（套件不猜视口高度）。 */
export function planWheelFallback({ text, target, node, page, dy, dx }) {
  if (page !== undefined) return { reason: "`page` 是视口页语义，套件不换算行数（不猜视口高度），要兜底请改写 dy / dx" };
  if (dy === undefined && dx === undefined) return { reason: "没有显式写 dy / dx（滚轮按行投递）" };
  const bounds = windowBounds(text);
  const shot = screenshotSize(text);
  if (!bounds || !shot) {
    return {
      reason:
        `读不到窗口几何（窗口矩形=${JSON.stringify(bounds)} / 截图尺寸=${JSON.stringify(shot)}）——` +
        "快照退化时兜底算不出落点",
    };
  }
  let px;
  let py;
  if (target && target.x !== undefined) {
    px = target.x;
    py = target.y;
  } else if (node?.bbox) {
    px = node.bbox.x + node.bbox.w / 2;
    py = node.bbox.y + node.bbox.h / 2;
  } else {
    return { reason: "落点不可定位：target 既没给 {x,y}，节点也没有 bbox" };
  }
  return {
    point: { x: bounds.x + (px * bounds.w) / shot.w, y: bounds.y + (py * bounds.h) / shot.h },
    dy: dy ?? 0,
    dx: dx ?? 0,
  };
}

/** 在一个包围盒内扫描亮度跨度的**最大值**（M397，`geom` 断言的绘制段）：证明「这块区域里真的
 *  画着东西」。采样方块按步长在盒内滑动，返回跨度最大的一处（含其位置）——浮层的文字/描边总是
 *  落进某个滑动窗，因此「最大值 ≥ 阈值」等价于「区域里存在已绘制的字形」；被祖先裁掉的区域是
 *  纯底色，最大值塌到个位数即可判红。盒小到放不下一个方块时退化为取盒中心一处（仍给出读数）。
 *  采样点与 patch 都是**截图像素**（与 mode=full 的 bbox 同一空间）。 */
function maxLumaSpread(img, { x, y, w, h }, patch) {
  const half = Math.floor(patch / 2);
  const cx0 = x + half;
  const cy0 = y + half;
  const cx1 = x + w - 1 - half;
  const cy1 = y + h - 1 - half;
  if (cx1 < cx0 || cy1 < cy0) {
    const px = x + Math.floor(w / 2);
    const py = y + Math.floor(h / 2);
    const s = lumaSpread(img, px, py, patch);
    return s ? { ...s, x: px, y: py } : null;
  }
  const step = Math.max(2, Math.round(patch / 2));
  let best = null;
  for (let py = cy0; py <= cy1; py += step) {
    for (let px = cx0; px <= cx1; px += step) {
      const s = lumaSpread(img, px, py, patch);
      if (!s) continue;
      if (!best || s.spread > best.spread) best = { ...s, x: px, y: py };
    }
  }
  return best;
}

/** `doubleClick` / `drag` / `hover` / `click.modifiers` 用的 AX 读数：必须是**窗口局部坐标口径**
 *（mode=ax，header 的 `coords:` 行自述 `… are WINDOW-LOCAL POINTS …`）。
 *
 *  口径按 `coordsSpace` 的语义判，**不按字面量**：KimiCU 0.6.8 起说明搬到了独立的 `coords:` 行且
 *  全大写，按小写 `/window-local/` 匹配会把合格的 ax 快照拒成「口径不是它」——2026-10-27 core 批的
 *  53 / 159 就是这么红的（快照完全正常：element_count 201~202、窗口矩形在场）。
 *
 *  三种拒绝情形分开报，别混成一句「找不到口径」：
 *  - KimiCU 的 AX 服务退化——实测会返回只剩菜单栏的树（`element_count` 十几个、没有窗口矩形）。
 *    README「已知边界」记了这条，处理办法是重启 KimiCU 服务，不是改场景；
 *  - 口径是**截图像素**（mode=full）——两个坐标空间混用会让点击落到别处，宁可报错也不猜；
 *  - 没有 `coords:` 行 / 那行的措辞认不出来——口径不可判定，同样报错。
 *  退化是偶发的，所以先重试几拍再判死。 */
export async function readAxForScreenPoint(cu, pid, { retries = 3, label = "双击" } = {}) {
  let last = null;
  for (let i = 0; i < retries; i++) {
    const ax = await readAx(cu, pid);
    last = ax;
    if (coordsSpace(ax.text) === "window-local" && windowBounds(ax.text)) return ax;
    await sleep(700);
  }
  const bounds = last ? windowBounds(last.text) : null;
  const space = last ? coordsSpace(last.text) : null;
  if (!bounds) {
    throw new Error(
      `${label} 拿不到窗口坐标：AX 快照退化（只剩菜单栏/无窗口矩形）——KimiCU 的 AX 服务需要重启` +
        "（README「已知边界」的「AX 快照可能退化」条），不是产品问题",
    );
  }
  throw new Error(
    `${label} 需要 mode=ax 的窗口局部坐标口径（header 的 coords: 行应自述 WINDOW-LOCAL POINTS），` +
      `本次读到 ${space === null ? "没有可识别的 coords: 行" : `「${space}」口径`}——` +
      "两个坐标空间混用会让注入落到别处，套件不猜",
  );
}

/** 目标节点「在窗口内」的判定 + 滚轮滚入视口的计划（纯函数，单测钉 `execute.test.mjs`）。
 *
 *  背景（2026-11-27 真机 14-tabs 现场）：树/列表里滚出视口的行，AX 仍会给节点与 bbox，但 bbox 的
 *  窗口局部 y 是负的（内容坐标）——真实指针通道（修饰键点击 / doubleClick / hover / drag）拿这个
 *  点去注入会落在窗口外。这不是坐标换算错误（screenshot → window-local 的折算是对的），也不是产品
 *  布局问题：行本来就在可视区外。套件在这里把「把目标滚进视口」做成**通用前置**，而不是让每个场景
 *  自己猜滚动量。
 *
 *  `bbox` 是**窗口局部点**（mode=ax 的口径）；`bounds` 是窗口矩形（屏幕点，w/h 用于局部比较）。
 *  返回 null = 纵向已在窗口内（横向越界不在这里处理，交给调用方的窗口边界检查）；
 *  否则给出 CGEvent 滚轮计划：`dy` 正 = 上滚（README 的 `scroll` 口径），`point` 是屏幕点。
 *  滚动点取目标横向中心（夹进窗口）与窗口上/下三分之一处的可滚区（树的表头之下 / 底部之上），
 *  让滚轮落在目标所在的滚动容器上，而不是标题栏或 modeline。 */
export function planNodeIntoView({ bbox, bounds, topInset = 44, bottomInset = 27, linePx = 40, maxLines = 20 }) {
  if (!bbox || !bounds || !(bounds.w > 16 && bounds.h > 16)) return null;
  // 判据是**点击点（bbox 中心）落在安全带内**，不是「bbox 在窗口矩形内」：本 app 的标题栏
  // （42pt）与 modeline（25pt）盖住窗口上下缘，bbox 在窗口内但中心落在标题栏 / modeline 上时
  // 点击打不到目标（2026-11-27 r4 现场：callout.md 被滚到 bbox y=-12..13、中心 0.5，点击落在
  // 标题栏，标签没开出来；plain.md 被滚到中心 786，点击落在 modeline）。安全带 =
  // [标题栏 42+2, 高 - modeline 25-2]；这是本 app 的固定 chrome 高度，改布局时同步缺省值。
  const top = Math.min(topInset, bounds.h / 2);
  const bottom = Math.max(bounds.h - bottomInset, bounds.h / 2);
  const center = bbox.y + bbox.h / 2;
  if (center >= top && center <= bottom) return null;
  const above = center < top;
  const targetCenter = above ? top + bbox.h / 2 : bottom - bbox.h / 2;
  const distance = Math.abs(center - targetCenter);
  const dy = (above ? 1 : -1) * Math.min(maxLines, Math.max(1, Math.ceil(distance / linePx)));
  const x = Math.min(Math.max(bbox.x + bbox.w / 2, 8), bounds.w - 8);
  // 滚轮点落在窗口内的可滚区（不是标题栏 / modeline）：上滚用窗口上部、下滚用窗口下部。
  const y = above
    ? Math.min(Math.max(120, 8), bounds.h - 8)
    : Math.max(Math.min(bounds.h - 120, bounds.h - 8), 8);
  return { dy, distance, point: { x: bounds.x + x, y: bounds.y + y } };
}

/** 在 AX 快照里按 target 取节点（与 windowLocalTarget 的 node 形态同一条解析口径）。 */
function windowNodeOf(nodes, target) {
  return target?.any !== undefined
    ? findByAny(nodes, { role: target.role, any: target.any, nth: target.nth ?? 0 })
    : findNode(nodes, { role: target?.role, name: target?.name ?? target?.text, nth: target?.nth ?? 0 });
}

/** 把不在可点击安全带内的目标节点滚进视口（通用前置，最多 6 次 CGEvent 滚轮）。
 *
 *  只用滚轮（`injectWheel`）不用 KimiCU 的 scroll：README「已知边界」的滚动条已记——本 app 的树
 *  滚动区与 CM `.cm-scroller` 都没作为可滚对象暴露给 KimiCU，滚轮是唯一真正产生位移的通道。
 *  每次滚完重读 AX 再判，距离按剩余量重算（首步大、越近越小），不猜视口高度；
 *  6 次仍出不来就报错并把每次的 bbox / 滚轮量写进证据——不静默、不无限重试。 */
async function scrollNodeIntoWindow(cu, pid, target, label, note) {
  const attempts = 6;
  let last = "";
  let lastBounds = null;
  for (let i = 0; i < attempts; i += 1) {
    const ax = await readAxForScreenPoint(cu, pid, { label });
    const bounds = windowBounds(ax.text);
    if (!bounds) throw new Error(`${label}：滚入视口时读不到窗口矩形（AX 快照退化）`);
    lastBounds = bounds;
    const node = windowNodeOf(ax.nodes, target);
    if (!node?.bbox) {
      throw new Error(`${label}：滚入视口时目标节点从 AX 里消失（${JSON.stringify(target)}）`);
    }
    const plan = planNodeIntoView({ bbox: node.bbox, bounds });
    if (plan === null) return { ax, bounds, node };
    last = `bbox @${Math.round(node.bbox.x)},${Math.round(node.bbox.y)} ${Math.round(node.bbox.w)}×${Math.round(node.bbox.h)}`;
    if (i === attempts - 1) break;
    const out = await injectWheel(plan.point, { dy: plan.dy });
    note?.(
      `${label}：目标节点不在可点击安全带内（${last}），第 ${i + 1}/${attempts} 次滚轮滚入视口 ` +
        `dy=${plan.dy} @屏幕 ${Math.round(plan.point.x)},${Math.round(plan.point.y)}｜${out}`,
    );
    await sleep(500);
  }
  const b = lastBounds ?? { x: 0, y: 0, w: 0, h: 0 };
  throw new Error(
    `${label}：目标节点不在可点击安全带内且 ${attempts} 次滚轮后仍未进入视口（${last}，` +
      `窗口 (${b.x},${b.y} ${b.w}×${b.h})）——若它位于不可滚动的容器里，该动作无法执行；` +
      "否则检查滚轮通道（swift + 辅助功能权限，README「已知边界」的滚动条）",
  );
}

/**
 * 「真鼠标事件类」动作的公共前置（M379 抽出，doubleClick 与 click 的 modifiers 分支共用——
 * 同一套坐标换算只应有一份，REVIEW.md 「同一语义两处真源」条）：先拿前台，再把**窗口局部点**换算成
 * **Quartz 全局屏幕坐标**（swift + CGEvent 那条通道要的空间）。
 *
 * `target` 两种形态（与 doubleClick 同形）：`{role,name|any,nth}` 取节点 bbox 中心（`dx`/`dy`
 * 按其宽高比例偏移，默认 0.5；step 级的 dx/dy 也可作缺省）、或 `{x,y}` 直接给窗口局部点
 *（全屏遮罩这类没有 AX 节点的目标用）。越出窗口边界一律报错——坐标空间混用的症状是「点到了
 * 别处」，比报错更难查。
 *
 * 前台是硬前提：真鼠标事件落在**该点最上层的那扇窗**上，目标被别的应用盖住时事件打到别人身上
 *（表现为「遮罩不出现」这类与产品无关的假红）。KimiCU 的键盘注入可以后台走，这条通道不行。
 */
async function windowLocalTarget(cu, pid, target, { retries = 4, label = "动作", dx, dy, requireFrontmost = true, note } = {}) {
  const fg = await tryForeground(cu, pid, { retries });
  if (requireFrontmost && !fg.frontmost) {
    throw new Error(
      `${label} 需要目标窗口在前台（当前前台 pid=${fg.frontPid ?? "未知"}）：真鼠标事件会落到最上层那扇窗上，` +
        `此时不会到达 Lumir。跑这类场景时目标窗口需可见且未被别的应用盖住。` +
        `激活尝试：${foregroundWhy(fg)}`, // M478：两条通道的成败与 osascript stderr 一并给出
    );
  }
  let ax = await readAxForScreenPoint(cu, pid, { label });
  let bounds = windowBounds(ax.text);
  let local;
  if (target?.x !== undefined) {
    local = { x: target.x, y: target.y };
  } else if (target?.anchor !== undefined) {
    // 锚点形态（M443，hover 用）：以**有 bbox 的邻居节点**为基点，右缘中点 + 像素偏移。
    // 为什么需要它：WKWebView 对 inline-flex 里的裸 span（ctx 读数）在 AX 树里给节点但不给
    // bbox，`{role,name}` 形态因此定位不到；把窗口坐标写死进场景又会在窗口尺寸 / 字号 / 主题
    // 变化时静默漂走。锚在紧邻的节点上（如权限 chip，ctx 读数的左邻）按像素偏移既确定又跟着
    // 布局走。offsetX/offsetY 是**像素**（与节点形态的 dx/dy 比例不是一回事，故另起键名）。
    const a = target.anchor;
    const anchorNode =
      a.any !== undefined
        ? findByAny(ax.nodes, { role: a.role, any: a.any, nth: a.nth ?? 0 })
        : findNode(ax.nodes, { role: a.role, name: a.name ?? a.text, nth: a.nth ?? 0 });
    if (!anchorNode?.bbox) throw new Error(`${label}：锚点节点没有 bbox（${JSON.stringify(a)}）`);
    local = {
      x: anchorNode.bbox.x + anchorNode.bbox.w + (target.offsetX ?? 0),
      y: anchorNode.bbox.y + anchorNode.bbox.h / 2 + (target.offsetY ?? 0),
    };
  } else {
    let node = windowNodeOf(ax.nodes, target);
    if (!node?.bbox) throw new Error(`${label}：找不到带 bbox 的节点 ${JSON.stringify(target)}`);
    // 行在可视区外时先滚进来（通用前置；只对节点形态生效——`{x,y}` / 锚点形态的点由作者负责）。
    if (planNodeIntoView({ bbox: node.bbox, bounds }) !== null) {
      const ensured = await scrollNodeIntoWindow(cu, pid, target, label, note);
      ax = ensured.ax;
      bounds = ensured.bounds;
      node = ensured.node;
    }
    local = {
      x: node.bbox.x + node.bbox.w * (target.dx ?? dx ?? 0.5),
      y: node.bbox.y + node.bbox.h * (target.dy ?? dy ?? 0.5),
    };
  }
  const point = { x: bounds.x + local.x, y: bounds.y + local.y };
  if (point.x < bounds.x || point.x > bounds.x + bounds.w || point.y < bounds.y || point.y > bounds.y + bounds.h) {
    throw new Error(`${label}：算出的屏幕点 ${JSON.stringify(point)} 落在窗口 (${bounds.x},${bounds.y} ${bounds.w}×${bounds.h}) 之外`);
  }
  return { ax, bounds, local, point };
}

function describeExpect(expect) {
  if (expect.ax) {
    const s = expect.ax;
    return `AX ${
      s.has !== undefined
        ? `含 ${matcher(s.has).show}`
        : s.not !== undefined
          ? `不含 ${matcher(s.not).show}`
          : s.focused !== undefined
            ? `焦点在 ${matcher(s.focused).show}`
            : JSON.stringify(s)
    }`;
  }
  if (expect.editor) return `编辑器 ${expect.editor.has !== undefined ? `含 ${matcher(expect.editor.has).show}` : `不含 ${matcher(expect.editor.not).show}`}`;
  if (expect.file) return `文件 ${expect.file.path} ${JSON.stringify(Object.keys(expect.file).filter((k) => k !== "path" && k !== "label"))}`;
  if (expect.window) return `窗口 ${JSON.stringify(expect.window)}`;
  if (expect.pixel) {
    const n = (expect.pixel.same?.length ?? 0) + (expect.pixel.differ?.length ?? 0) + (expect.pixel.contrast?.length ?? 0);
    return `像素底色（${n} 组采样点）`;
  }
  if (expect.geom) return `几何可见性（${JSON.stringify(expect.geom.target ?? {})}${expect.geom.painted ? " + 已绘制字形" : ""}）`;
  if (expect.node) {
    const s = expect.node;
    return `节点${s.present ? "在场" : "不在场"}：${s.role ?? "任意角色"}${s.name ? ` name≈${s.name}` : ""}`;
  }
  if (expect.metaLine) {
    const s = expect.metaLine;
    return `角色行 ${JSON.stringify(s.role)} 带时间读数 ${matcher(s.time).show}`;
  }
  if (expect.shot) return `截图证据 ${expect.shot}`;
  return JSON.stringify(expect).slice(0, 80);
}

function tailAround(text, n = 20) {
  return text.split("\n").filter((l) => l.trim().startsWith("-")).slice(0, n).join("\n").slice(0, 1500);
}
