// 单机独占的会话入口。无界面副作用的检查先行；只有已授权且能举证的宿主可以提供 installed。
import { statfs } from "node:fs/promises";
import { productBundleId, readBundleId } from "./app.mjs";
import { InfraError } from "./util.mjs";
import { runPreflight } from "./preflight-order.mjs";
import {
  acquirePauseLock, assertNoActivePause, assertPauseExclusive, pauseClosingNote,
  quitInstalledByCmdQ, readSaveAllLog, registerActiveRunner, releasePauseLock,
  runInstalledPause, unregisterActiveRunner, verifyInstalledTarget, waitSaveAllCompletion,
} from "./installed-app.mjs";

const locks = { acquirePauseLock, assertNoActivePause, assertPauseExclusive,
  registerActiveRunner, releasePauseLock, unregisterActiveRunner };

// registerActiveRunner 按 pid 登记；持久会话的两个并发请求不能共用或互删这条记录。
let busy = false;
export async function withSessionRegistration(requested, body, registry = locks) {
  if (busy) throw new InfraError("会话内已有验收在运行");
  busy = true;
  try {
    registry.registerActiveRunner({ mode: requested ? "session-with-pause" : "session" });
    try {
      registry.assertNoActivePause();
      return await body();
    } finally {
      if (!registry.unregisterActiveRunner()) throw new InfraError("会话运行登记归属变动，收尾无效");
    }
  } finally {
    busy = false;
  }
}

export async function checkSessionDisk(root) {
  const fs = await statfs(root);
  if (!(fs.bavail * fs.bsize >= 2e9)) throw new InfraError("验收磁盘可用空间不足 2 GB 或不可读");
}

const required = ["assertReady", "listInstances", "activate", "readState", "triggerSaveAll", "pressKey"];

// 此处不接受上游传来的“保存成功”或“可以关了”。真实日志、目标归属、退出判据与命令行共用。
export async function admitSession({ driver, pauseInstalled, verify, record }, registry = locks,
  identity = { productId: productBundleId(), readBundleId }) {
  const preflight = async () => {
    await verify();
    await driver.ready();
  };
  const port = driver.installed;
  const state = {};
  const pause = async () => {
    // 没有适配能力时不能触碰安装版，仍须经最终实例检查。
    if (!port) {
      record({ operation: "installed", phase: "skipped-no-port" });
      return;
    }
    for (const method of required) {
      if (typeof port[method] !== "function") throw new InfraError(`宿主无法安全暂停安装版：缺 ${method}`);
    }
    await registry.acquirePauseLock();
    try {
      registry.assertPauseExclusive();
      const listInstances = () => port.listInstances();
      const check = async (pid) => {
        await verify();
        registry.assertPauseExclusive();
        if (await port.assertReady(pid) !== true) throw new InfraError("授权、用户活动或宿主状态无法确认，暂停中止");
        verifyInstalledTarget(state.target, { ...identity, instances: await listInstances() });
      };
      const readState = async (pid) => { await check(pid); return port.readState(pid); };
      await runInstalledPause({
        requested: true, state, ...identity, listInstances,
        activate: async (pid) => { await check(pid); await port.activate(pid); },
        readLog: (pid) => readSaveAllLog({ pid, readState }),
        triggerSaveAll: async (pid) => { await check(pid); await port.triggerSaveAll(pid); },
        waitSaveAll: (pid, baseline) => waitSaveAllCompletion({ pid, readState,
          baselineSeq: baseline.seq, baselineGeneration: baseline.generation }),
        quit: (pid) => quitInstalledByCmdQ({ pid, findInstances: listInstances,
          activate: async (target) => { await check(target); await port.activate(target); },
          pressKey: async (target, key) => { await check(target); await port.pressKey(target, key); },
        }),
        // 宿主异常文本可能包含用户内容；只保留阶段，不抄写任意异常原文或 AX 树。
        evidence: (line) => record({ operation: "installed", phase: line.split("phase=")[1]?.split(" ")[0] }),
      });
    } catch {
      // 不让宿主返回的窗口正文随异常进入公共场景证据。
      throw new InfraError(`安装版暂停失败（${state.touched ? "保存或正常退出" : "身份或访问复核"}），保留现场`);
    } finally {
      const released = registry.releasePauseLock();
      record({ operation: "pause-end", state: state.state, note: pauseClosingNote(state) });
      if (!released) throw new InfraError("安装版暂停锁已换主，拒绝继续");
    }
  };
  // 当前会话场景都未认证后台运行；机器锁已由外层 withSessionFixture 持有。
  await runPreflight({ requested: pauseInstalled === true, independent: verify,
    plan: () => [{ lane: "foreground" }], pause, preflight });
}
