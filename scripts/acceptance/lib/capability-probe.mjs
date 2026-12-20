// 能力自检探针的实验与判据（纯逻辑 + 注入的 env；真机接线在 scripts/acceptance/capability-probe.mjs）。
//
// 判据只认两件事：界面状态**真的变了**（独立读树核对，不看工具自报），以及前台**有没有变成被测实例**。
// 「已发送 / dispatched / ok」一概不算数——手工探针里后台点击与直接写选区都自报已发送而界面纹丝不动
//（.local/probes/2026-12-20-cua-background/README.md），这正是本探针存在的理由。

import { CAPABILITY_CLASSES, DELIVERY_MODES } from "./delivery.mjs";

export const PROBE_VERSION = 1;

/** 探针用的合成文档：内容固定、互不相同，状态变化因此可凭文本判定。 */
export const PROBE_FILES = Object.freeze({
  "probe-a.md": "alpha-1\nalpha-2\nalpha-3\nalpha-4\nalpha-5\nalpha-6\n",
  "probe-b.md": "bravo-1\nbravo-2\nbravo-3\n",
  "probe-long.md": Array.from({ length: 160 }, (_, i) => `long-${i + 1}`).join("\n") + "\n",
});

/** 驱动没报告投递面、也没给原因时的通用文案（具体事实由驱动经 info 的 noSurfaceReasons 提供）。 */
export const GENERIC_NO_SURFACE = "驱动未上报该能力类的投递面";

/**
 * 判一格：
 *   - 工具抛错（拒发 / 报错）⇒ unavailable，依据写错误原文；
 *   - 界面没变 ⇒ unavailable，依据写「自报 … 但界面未变」；
 *   - 界面变了但后台条件下前台变成了被测实例 ⇒ unavailable（后台投递不得改前台）；
 *   - 其余 ⇒ available。
 */
export function judgeCell({ mode, changed, detail, report, error, frontBefore, frontAfter, appPid }) {
  const said = report === undefined ? "" : `（工具自报 ${JSON.stringify(report).slice(0, 120)}）`;
  if (error) return { status: "unavailable", evidence: `工具报错：${String(error).slice(0, 160)}` };
  if (!changed) return { status: "unavailable", evidence: `界面未变：${detail}${said}` };
  if (mode === "background" && frontAfter === appPid) {
    return { status: "unavailable", evidence: `界面变了但前台变成了被测实例（前台 ${frontBefore ?? "?"} → ${frontAfter}）：${detail}` };
  }
  if (mode === "background" && (frontAfter === null || frontAfter === undefined)) {
    return { status: "unavailable", evidence: "读不到前台，无法证明后台不变量" };
  }
  return { status: "available", evidence: `界面真变了：${detail}；前台 ${frontBefore ?? "?"} → ${frontAfter ?? "?"}` };
}

const count = (s, needle) => (needle ? s.split(needle).length - 1 : 0);

/**
 * 每个有投递面的能力类一个最小实验。
 *   prepare(env)：回到已知起点，返回 true / false（false ⇒ 前置不成立 ⇒ untested，不冒充不可用）；
 *   act(env)：投递一次，返回工具自报（只用于证据，不参与判定）；
 *   verdict(before, after)：{ changed, detail }，只读界面状态。
 */
export const EXPERIMENTS = {
  press: {
    // 回到起点要用「按下」本身；它在该模式不可用时 reset 失败，但只要起点不是目标文档，实验照样能判。
    prepare: async (env) => {
      await env.reset("probe-a.md", "alpha-1").catch(() => false);
      return !(await env.read()).editor.includes("bravo-1");
    },
    act: (env) => env.press("probe-b.md"),
    verdict: (b, a) => ({
      changed: a.editor.includes("bravo-1") && !b.editor.includes("bravo-1"),
      detail: `编辑器内容 ${JSON.stringify(b.editor.slice(0, 12))} → ${JSON.stringify(a.editor.slice(0, 12))}`,
    }),
  },
  keyboard: {
    // 打开文件后焦点留在文件树按钮上（真机读数），键盘要先有编辑器焦点：用「按下」把焦点交给编辑器。
    // 建立不了编辑器焦点 ⇒ 前置不成立（untested），不把它记成「键盘不可用」。
    prepare: async (env) => (await env.reset("probe-a.md", "alpha-1")) && (await env.focusEditor()),
    act: async (env) => ({ type: await env.typeText("KBD1"), key: await env.pressKey("z") }),
    verdict: (b, a) => ({
      changed: count(a.editor, "KBD1") === count(b.editor, "KBD1") + 1 && count(a.editor, "z") === count(b.editor, "z") + 1,
      detail: `KBD1 出现 ${count(b.editor, "KBD1")}→${count(a.editor, "KBD1")} 次，z 出现 ${count(b.editor, "z")}→${count(a.editor, "z")} 次`,
    }),
  },
  "set-value": {
    prepare: (env) => env.reset("probe-a.md", "alpha-1"),
    act: (env) => env.setValue("alpha-1\nSETV-1\n"),
    verdict: (b, a) => ({
      changed: a.editor.includes("SETV-1") && !b.editor.includes("SETV-1"),
      detail: `SETV-1 出现 ${count(b.editor, "SETV-1")}→${count(a.editor, "SETV-1")} 次`,
    }),
  },
  "pointer-click": {
    // 先键入基线标记 B0 量出点击前的光标位置（聚焦后光标不一定在文首），点击后再键入 PCK：
    // PCK 不紧跟在 B0 后面 ⇒ 点击真的移动了光标。键入走键盘（前置：键盘在该模式可用，否则 untested）。
    prepare: async (env) =>
      (await env.reset("probe-a.md", "alpha-1")) && (await env.focusEditor()) && (await env.keyboardWorks()),
    act: async (env) => {
      await env.typeText("B0");
      const report = await env.clickEditorBottom();
      await env.typeText("PCK");
      return report;
    },
    verdict: (b, a) => {
      const base = a.editor.indexOf("B0");
      const at = a.editor.indexOf("PCK");
      return {
        changed: base >= 0 && at >= 0 && at !== base + 2,
        detail: `基线标记 B0 在偏移 ${base}，点击后键入的 PCK 在偏移 ${at}（紧跟 B0 = ${base + 2} 说明光标没动）`,
      };
    },
  },
  scroll: {
    prepare: (env) => env.reset("probe-long.md", "long-1"),
    act: (env) => env.scroll(-5),
    verdict: (b, a) => ({
      changed: b.textareaY !== null && a.textareaY !== null && b.textareaY !== a.textareaY,
      detail: `编辑器节点 y ${b.textareaY} → ${a.textareaY}`,
    }),
  },
};

/**
 * 跑一个驱动的整套探针，产出清单。env 的形态见 scripts/acceptance/capability-probe.mjs（真机）与
 * capability-probe.test.mjs（模拟）。modes 里没跑的投递方式记 untested（不冒充可用或不可用）。
 */
export async function runProbe({ env, info, modes = DELIVERY_MODES, now = () => new Date().toISOString(), log = () => {} }) {
  if (!Array.isArray(info.surfaces)) {
    throw new Error("驱动的 info 没有上报 surfaces（它能投递哪些能力类）：探针无法区分「没有投递面」与「实验失败」，拒跑");
  }
  const classes = {};
  for (const cls of CAPABILITY_CLASSES) classes[cls] = {};
  for (const mode of DELIVERY_MODES) {
    for (const cls of CAPABILITY_CLASSES) {
      if (!modes.includes(mode)) {
        classes[cls][mode] = { status: "untested", evidence: `本次探针没跑 ${mode} 条件` };
        continue;
      }
    }
    if (!modes.includes(mode)) continue;
    // 供 env 里依赖「前一个实验结论」的前置（如指针实验要先确认键盘可用）读取。
    env.results = classes;
    env.mode = mode;
    await env.enter(mode);
    // 驱动没有投递面的能力类：不跑实验，直接记不可用，原因由驱动提供。
    for (const cls of CAPABILITY_CLASSES) {
      if (info.surfaces.includes(cls)) continue;
      classes[cls][mode] = { status: "unavailable", evidence: info.noSurfaceReasons?.[cls] ?? GENERIC_NO_SURFACE };
    }
    for (const cls of [...Object.keys(EXPERIMENTS), ...CAPABILITY_CLASSES.filter((c) => !EXPERIMENTS[c])]) {
      if (!info.surfaces.includes(cls)) continue;
      const exp = EXPERIMENTS[cls];
      if (!exp) {
        classes[cls][mode] = { status: "untested", evidence: "驱动上报有该投递面，但探针还没有对应的实验" };
        continue;
      }
      const frontBefore = env.frontPid();
      if (mode === "background" && frontBefore === env.appPid) {
        classes[cls][mode] = { status: "untested", evidence: "后台条件不成立：被测实例已是前台，不能证明后台投递" };
        continue;
      }
      let ready = false;
      try {
        ready = await exp.prepare(env);
      } catch (e) {
        classes[cls][mode] = { status: "untested", evidence: `前置不成立：${e.message.slice(0, 140)}` };
        continue;
      }
      if (!ready) {
        classes[cls][mode] = { status: "untested", evidence: "前置不成立（回到起点失败或依赖的能力在该模式不可用）" };
        continue;
      }
      const before = await env.read();
      const fb = env.frontPid();
      let report;
      let error;
      try {
        report = await exp.act(env);
      } catch (e) {
        error = e.message;
      }
      await env.settle(900);
      const after = await env.read();
      const verdict = exp.verdict(before, after);
      classes[cls][mode] = judgeCell({
        mode,
        changed: verdict.changed,
        detail: verdict.detail,
        report,
        error,
        frontBefore: fb,
        frontAfter: env.frontPid(),
        appPid: env.appPid,
      });
      log(`  ${mode} ${cls}: ${classes[cls][mode].status}（${classes[cls][mode].evidence}）`);
    }
  }
  return {
    schema: 1,
    driver: info.driver,
    toolVersion: info.toolVersion,
    probedAt: now(),
    probeVersion: PROBE_VERSION,
    classes,
  };
}
