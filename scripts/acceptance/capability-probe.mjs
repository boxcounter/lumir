#!/usr/bin/env node
// 能力自检探针（真机）：对驱动 × 投递方式 × 能力类跑最小实验，产出 capabilities/<驱动>.json。
//
//   LUMIR_CU_BIN=<驱动命令> node scripts/acceptance/capability-probe.mjs [--modes background|foreground|both] [--dry-run]
//
// 缺省只测 background：前台条件要把被测实例提到前台，会打断正在用电脑的人，须显式 --modes both|foreground
// 并事先申报机器窗口。没测的条件记 untested（沿用同驱动、同工具版本的既有读数；不冒充可用）。
// 判据与清单格式见 scripts/acceptance/README.md「输入投递」节；实验与判据本体在 lib/capability-probe.mjs。
// 外来实例（安装版 / 别的 worktree 的 dev 实例）按跑道推导：只测后台 ⇒ 放行并记录 pid 与路径、跑前跑后核对、
// 不读其界面；含前台条件 ⇒ 按起跑自检拒跑（与 run.mjs 同一份判据，README「输入投递」节）。
// 驱动客户端限定只对本次起的实例投递 / 读取。

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  acceptPort,
  assertSafeTargets,
  launchApp,
  prepareSeed,
  reclaimPort,
  resetAgentDefinitions,
  resetCronState,
  resetHarness,
  resetLogs,
  resetPositions,
  resetRecovery,
  resetRegistry,
  resetSecondVault,
  resetSessions,
  resetVault,
  resetWindowState,
  stopApp,
  writeConfig,
} from "./lib/app.mjs";
import { findNode } from "./lib/ax.mjs";
import { CuClient, resolveDriverBin } from "./lib/cu.mjs";
import { DELIVERY_MODES, manifestProblems, setDeliveryMode } from "./lib/delivery.mjs";
import { clickNode, frontmostPid, readAx, tryForeground, waitAppReady, waitUntil } from "./lib/drive.mjs";
import { assertNoForeignLumir, foreignDrift, foreignLines, foreignPolicyFor, snapshotForeign } from "./lib/foreign-lumir.mjs";
import { loadManifest, readDriverInfo, writeManifest } from "./lib/lanes.mjs";
import { PROBE_FILES, runProbe } from "./lib/capability-probe.mjs";
import { acquireRmachineLock, LockBusyError, needsRmachineLock, releaseRmachineLock } from "./lib/rmachine-lock.mjs";
import { log, repoRoot, resultsRoot, sleep, vaultDir } from "./lib/util.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const modesArg = args.includes("--modes") ? args[args.indexOf("--modes") + 1] : "background";
const MODES = { background: ["background"], foreground: ["foreground"], both: [...DELIVERY_MODES] };
if (!MODES[modesArg]) {
  log(`✗ --modes 取 background / foreground / both，实际 ${JSON.stringify(modesArg)}`);
  process.exit(2);
}
const modes = MODES[modesArg];

let handle = null;
let cu = null;
const logFile = path.join(resultsRoot(), "capability-probe.log");
const say = (line) => {
  log(line);
  try {
    mkdirSync(path.dirname(logFile), { recursive: true });
    appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* 日志尽力而为 */
  }
};

async function main() {
  const { bin } = resolveDriverBin();
  const info = readDriverInfo(bin);
  if (!info) throw new Error("驱动不支持 `<命令> info`（读不到驱动名 / 工具版本）：探针无法给清单署名，拒跑");
  say(`驱动 ${info.driver} 工具版本 ${info.toolVersion}；条件 ${modes.join("+")}${dryRun ? "（dry-run，不写清单）" : ""}`);

  assertSafeTargets();
  if (needsRmachineLock()) await acquireRmachineLock();
  const foreignRuns = modes.map((m) => ({ lane: m }));
  let foreignBefore = null;
  if (foreignPolicyFor(foreignRuns) === "refuse") {
    assertNoForeignLumir();
  } else {
    foreignBefore = snapshotForeign();
    for (const line of foreignLines(foreignBefore, "跑前")) say(line);
  }
  process.env.LUMIR_ACCEPTANCE_PORT ??= String(acceptPort());

  // 起点：隔离配置 + 合成 vault + 探针专用的三份文档（只写进合成 vault，不碰真实 vault）。
  const vault = await resetVault();
  for (const [name, text] of Object.entries(PROBE_FILES)) writeFileSync(path.join(vault, name), text);
  await resetSecondVault();
  await resetRecovery();
  await resetHarness();
  await resetAgentDefinitions();
  await resetLogs();
  await resetRegistry();
  await resetSessions();
  await resetPositions();
  await resetWindowState();
  await resetCronState();
  await prepareSeed(undefined);
  await writeConfig({ mode: "md", language: "zh" });
  const reclaimed = await reclaimPort(acceptPort());
  if (reclaimed.length) say(`回收上次残留进程：${reclaimed.join(", ")}`);

  // 后台条件：测试实例以验收后台启动标记起（不抢前台）；只测 foreground 时按前台策略起。
  const launchMode = modes.includes("background") ? "background" : "foreground";
  setDeliveryMode(launchMode);
  const frontBeforeLaunch = frontmostPid();
  handle = await launchApp({ logFile: path.join(resultsRoot(), "app.log") });
  cu = await CuClient.start();
  cu.restrictTo([handle.pid]);
  await waitAppReady(cu, handle.pid);
  const frontAfterLaunch = frontmostPid();
  const stole = frontAfterLaunch === handle.pid;
  say(`启动抢焦点：${stole ? "是" : "否"}（启动前台 pid ${frontBeforeLaunch} → 就绪后前台 pid ${frontAfterLaunch}；实例 pid ${handle.pid}）`);

  const pid = handle.pid;
  const editorOf = async (mode = "ax") => readAx(cu, pid, { mode });
  const env = {
    appPid: pid,
    frontPid: () => frontmostPid(),
    settle: (ms) => sleep(ms),
    async enter(mode) {
      setDeliveryMode(mode);
      cu.delivery = mode;
      if (mode === "foreground") {
        // 调度层负责前台：先取得前台，再调驱动（驱动自己不抢）。
        const fg = await tryForeground(cu, pid, { retries: 2 });
        say(`前台条件：${fg.frontmost ? "已取得" : "未取得"}（手段 ${fg.method}）`);
      } else {
        say(`后台条件：前台 pid ${frontmostPid()}（被测实例 ${pid}）`);
      }
    },
    async read() {
      const ax = await editorOf("full");
      return { editor: ax.editor ?? "", textareaY: ax.textarea?.bbox?.y ?? null };
    },
    async reset(file, marker) {
      const name = new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
      await waitUntil(async () => findNode((await readAx(cu, pid)).nodes, { role: "AXButton", name }), { timeoutMs: 20_000, label: `文件树出现 ${file}` });
      await clickNode(cu, pid, { role: "AXButton", name });
      await sleep(1200);
      const ok = (await readAx(cu, pid)).editor?.includes(marker) === true;
      return ok;
    },
    async focusEditor() {
      const ax = await readAx(cu, pid);
      if (!ax.textarea) return false;
      try {
        await cu.click(pid, { index: ax.textarea.index });
      } catch {
        return false;
      }
      await sleep(500);
      const after = await readAx(cu, pid);
      return after.nodes.some((n) => n.focused && n.role === "AXTextArea");
    },
    keyboardWorks() {
      return this.results?.keyboard?.[this.mode]?.status === "available";
    },
    async press(file) {
      const name = new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
      const r = await clickNode(cu, pid, { role: "AXButton", name });
      return r.result;
    },
    async typeText(text) {
      return (await cu.typeText(pid, text)).json;
    },
    async pressKey(k) {
      return (await cu.pressKey(pid, k)).json;
    },
    async setValue(value) {
      const ax = await readAx(cu, pid);
      if (!ax.textarea) throw new Error("读不到编辑器节点");
      return (await cu.setValue(pid, ax.textarea.index, value)).json;
    },
    async clickEditorBottom() {
      const ax = await readAx(cu, pid, { mode: "full" });
      const b = ax.textarea?.bbox;
      if (!b) throw new Error("编辑器节点没有 bbox");
      return (await cu.click(pid, { x: Math.round(b.x + b.w * 0.5), y: Math.round(b.y + b.h * 0.5) })).json;
    },
    async scroll(dy) {
      const ax = await readAx(cu, pid, { mode: "full" });
      const b = ax.textarea?.bbox;
      if (!b) throw new Error("编辑器节点没有 bbox");
      return (await cu.scroll(pid, { x: Math.round(b.x + b.w * 0.5), y: Math.round(Math.min(b.y + b.h * 0.5, b.y + 400)), dy })).json;
    },
  };

  const foreignCheck = async () => {
    if (!foreignBefore) return;
    const after = snapshotForeign();
    for (const line of foreignLines(after, "跑后")) say(line);
    const drift = foreignDrift(foreignBefore, after);
    say(drift.length ? `⚠ 外来实例核对：${drift.join("；")}` : `外来实例核对：跑前 ${foreignBefore.length} 个，跑后仍存活且 pid / 路径不变`);
    // 外来实例在探针期间消失 / 变了：环境前提不成立，整次探针 INVALID（退出码 2），不写清单。
    if (drift.length) throw new Error(`探针 INVALID：外来实例核对不一致（${drift.join("；")}）——不写清单，请复跑`);
  };
  const fresh = await runProbe({ env, info, modes, log: say });
  // 没测的条件沿用同驱动、同工具版本的既有读数；版本不同的旧读数一概不沿用。
  const prev = (() => {
    try {
      return loadManifest(info.driver);
    } catch {
      return null;
    }
  })();
  if (prev && !prev.foregroundOnly && prev.toolVersion === info.toolVersion) {
    for (const [cls, byMode] of Object.entries(fresh.classes)) {
      for (const mode of DELIVERY_MODES) {
        if (byMode[mode].status === "untested" && !modes.includes(mode) && prev.classes?.[cls]?.[mode]) {
          byMode[mode] = prev.classes[cls][mode];
        }
      }
    }
  }
  await foreignCheck();
  const problems = manifestProblems(fresh);
  if (problems.length) throw new Error(`探针产出的清单不合法：${problems.join("；")}`);
  say(JSON.stringify(fresh, null, 2));
  if (!dryRun) {
    writeManifest(fresh);
    say(`已写入 scripts/acceptance/capabilities/${info.driver}.json`);
  }
}

let exitCode = 0;
try {
  await main();
} catch (e) {
  if (e instanceof LockBusyError) process.stderr.write(`${e.message}\n`);
  else say(`探针失败：${e.message}`);
  exitCode = 2;
} finally {
  if (handle) await stopApp(handle).catch(() => {});
  await cu?.stop();
  releaseRmachineLock();
}
process.exit(exitCode);
