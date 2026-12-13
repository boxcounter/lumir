// 运行中消息注入（steer）的**前端接线层**结构对账（change add-harness-steer-message-dec06，
// tasks §2.1–2.4）。
//
// 这一层判的是「面板有没有按合同接上后端」——零 DOM 单测跑不起 `createHarnessPanel`
//（见 tests/unit/README.md），因此**绝大多数**对源码做结构对账；少数纯函数 / 纯 DOM 读取
//（change fix-steer-mark-dec08 的 `steerMarkAnchor`）用最小 DOM 替身驱动真实结构形态
//（评审 r1 P3-1：落位不能只有源码文本形状判据）。
//
// 反向纪律（REVIEW.md「断言等价于子串」条）：每条断言都要能对「实现退回旧形态」判红——
// 注释里点名的那种旧写法就是它的反例输入。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COPY } from "../../src/copy.ts";
import { steerMarkAnchor } from "../../src/harness-panel.ts";

const PANEL_SOURCE = readFileSync(new URL("../../src/harness-panel.ts", import.meta.url), "utf8");
const PANEL_CSS = readFileSync(new URL("../../src/harness-panel.css", import.meta.url), "utf8");
const IPC_SOURCE = readFileSync(new URL("../../src/ipc.ts", import.meta.url), "utf8");

/** `assert.doesNotMatch` 在本仓钉的 @types/node 档里没有声明——用同语义的本地断言替代。 */
function assertNoMatch(source: string, pattern: RegExp, message: string): void {
  assert.ok(!pattern.test(source), message);
}

/** 去掉行注释与块注释后的代码（断言「某机制已删除」时不能把文档里的点名当成实现）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** 取 `function <name>(...)...{` 之后配对到右花括号的函数体（含声明行）。 */
function functionBodyOf(source: string, name: string): string {
  const header = new RegExp(`function ${name}\\(`);
  const match = header.exec(source);
  if (match === null) throw new Error(`源码里找不到 function ${name}(`);
  let parens = 0;
  let afterParams = -1;
  for (let i = source.indexOf("(", match.index); i < source.length; i += 1) {
    if (source[i] === "(") parens += 1;
    else if (source[i] === ")") {
      parens -= 1;
      if (parens === 0) {
        afterParams = i;
        break;
      }
    }
  }
  if (afterParams === -1) throw new Error(`function ${name} 的括号没有配对`);
  const open = source.indexOf("{", afterParams);
  if (open === -1) throw new Error(`function ${name} 找不到函数体起点`);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(match.index, i + 1);
    }
  }
  throw new Error(`function ${name} 的花括号没有配对`);
}

/** 取 `case "<label>":` 到下一个同级 `case` / `default:` 之间的分支体。 */
function switchCaseOf(source: string, label: string): string {
  const start = source.indexOf(`case "${label}":`);
  if (start === -1) throw new Error(`源码里找不到 case "${label}":`);
  const next = source.slice(start + 1).search(/\n\s{6}(case "|default:)/);
  assert.notEqual(next, -1, `case "${label}" 之后找不到下一个分支`);
  return source.slice(start, start + 1 + next);
}

const HANDLE = functionBodyOf(PANEL_SOURCE, "handleEvent");
const PERFORM_SEND = functionBodyOf(PANEL_SOURCE, "performSend");
const PERFORM_STEER = functionBodyOf(PANEL_SOURCE, "performSteer");
const APPLY_SEND_PHASE = functionBodyOf(PANEL_SOURCE, "applySendPhase");
const RESTORE = functionBodyOf(PANEL_SOURCE, "restoreSnapshot");
const APPEND_SNAPSHOT = functionBodyOf(PANEL_SOURCE, "appendSnapshotMessage");
const CANCEL = functionBodyOf(PANEL_SOURCE, "cancelPendingSteer");
const CLEAR = functionBodyOf(PANEL_SOURCE, "clearTranscriptSurface");

// ── §2.1 发送闸与命令选择 ────────────────────────────────────────────────────

test("send() 不再按相位早退；performSend 按相位选命令（idle → harnessSend；处理中 → harnessSteer）", () => {
  const send = functionBodyOf(PANEL_SOURCE, "send");
  assertNoMatch(
    stripComments(send),
    /currentActivity\(\)\.phase/,
    "send() MUST NOT 再按相位早退（运行中 Enter / 发送钮要发 steer）",
  );
  assert.match(
    stripComments(PERFORM_SEND),
    /const steerMode = currentActivity\(\)\.phase !== "idle";/,
    "命令选择读当前 vault 的记录（不读局部副本）",
  );
  // steer 分支走 harnessSteer；普通分支仍走 harnessSend（busy 语义不变）。
  const steerBranch = PERFORM_SEND.slice(PERFORM_SEND.indexOf("if (steerMode)"));
  assert.match(steerBranch, /performSteer\(/, "处理中必须走 steer 路径");
  assert.match(stripComments(PERFORM_SEND), /harnessSend\(/, "空闲仍走普通发送");
  // 回执分派：queued = 待注入；started_new_turn = 按普通发送补乐观起点。
  assert.match(
    stripComments(PERFORM_STEER),
    /outcome\.disposition === "queued"/,
    "queued 回执保持待注入态（不开轮次闸门、不动相位）",
  );
  assert.match(
    stripComments(PERFORM_STEER),
    /beginSendActivity\(args\.sendVault\)/,
    "started_new_turn 必须补上普通发送的乐观起点（否则后续分片被闸门丢弃）",
  );
  // 幂等键：每次发送一个 request_id。
  assert.match(stripComments(PERFORM_STEER), /nextSteerRequestId\(\)/, "steer 必须带幂等键 request_id");
  // 预检类拒绝沿用既有回滚口径（原文在前、当前输入在后）。
  assert.match(
    stripComments(PERFORM_STEER),
    /mergeRejectedComposerContent\(/,
    "预检类拒绝沿用 rollbackRejectedSend 的合并口径",
  );
});

test("反向：把 send() 的相位早退放回去，本层必须判红", () => {
  const reverted = PANEL_SOURCE.replace(
    "  function send(): void {\n    composerIme.send(viewGeneration, composerIsComposing());",
    "  function send(): void {\n    if (currentActivity().phase !== \"idle\") return;\n    composerIme.send(viewGeneration, composerIsComposing());",
  );
  assert.notEqual(reverted, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  const send = functionBodyOf(reverted, "send");
  assert.ok(
    /currentActivity\(\)\.phase/.test(stripComments(send)),
    "旧形态（相位早退）必须被 send() 的判据抓出来",
  );
});

// ── §2.2 独立停止钮 ──────────────────────────────────────────────────────────

test("停止钮：独立、插在发送钮左侧、idle 零像素占位、stopping 禁用；发送钮恒 ↑ 且无脉冲", () => {
  // 控制行子项顺序（design §5）：modelWrap → permWrap → ctxWrap → ctlSpacer → 停止钮 → 发送钮。
  assert.match(
    PANEL_SOURCE,
    /ctl\.append\(modelWrap, permWrap, ctxWrap, ctlSpacer, stopButton, sendButton\);/,
    "停止钮必须在发送钮左侧（与发送钮之间沿用行内 gap）",
  );
  // 发送钮：glyph 恒 ↑，MUST NOT 再切 ■ 态、MUST NOT 加 is-busy 脉冲、MUST NOT 禁用。
  assertNoMatch(
    stripComments(APPLY_SEND_PHASE),
    /is-busy|sendButton\.disabled|sendStop/,
    "发送钮 MUST NOT 再切 ■ 态 / 加脉冲 / 变不可点",
  );
  assert.match(
    stripComments(APPLY_SEND_PHASE),
    /sendButton\.title = t\("D329"\)/,
    "发送钮的可读名恒为 D329（发送）",
  );
  // 停止钮：仅处理中可见、stopping 禁用、running 带脉冲。
  assert.match(
    stripComments(APPLY_SEND_PHASE),
    /stopButton\.hidden = !running;/,
    "idle 时停止钮 hidden（零像素占位）",
  );
  assert.match(
    stripComments(APPLY_SEND_PHASE),
    /stopButton\.disabled = next === "stopping";/,
    "stopping 时禁用（连点幂等）",
  );
  assert.match(
    stripComments(APPLY_SEND_PHASE),
    /stopButton\.classList\.toggle\("is-running", next === "running"\);/,
    "运行中的脉冲环在停止钮上",
  );
  // CSS：停止钮 26×26 / r6 / 描边非实心 / hover 底 --hover / 脉冲 / reduced-motion 不脉冲。
  const stopCss = PANEL_CSS.slice(PANEL_CSS.indexOf(".lumir-hp-stop {"), PANEL_CSS.indexOf(".lumir-hp-stop[hidden]"));
  assert.match(stopCss, /width: 26px;/, "停止钮 26×26");
  assert.match(stopCss, /height: 26px;/, "停止钮 26×26");
  assert.match(stopCss, /border-radius: var\(--r6\);/, "r6");
  assert.match(stopCss, /border: 1px solid var\(--border\);/, "描边");
  assert.match(stopCss, /background: transparent;/, "非实心（与实心发送钮分主次）");
  assert.match(PANEL_CSS, /\.lumir-hp-stop:hover:not\(:disabled\) \{\s*\n\s*background: var\(--hover\);/, "hover 底");
  assert.match(
    PANEL_CSS,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\n\s*\.lumir-hp-stop\.is-running \{\s*\n\s*animation: none;/,
    "reduced-motion 下不脉冲（状态由 glyph 承担）",
  );
  // 发送钮的脉冲规则已退场。
  assertNoMatch(PANEL_CSS, /\.lumir-hp-send\.is-busy/, "发送钮 MUST NOT 再有 is-busy 脉冲规则");
});

// ── §2.3 待注入态 ────────────────────────────────────────────────────────────

test("待注入气泡：乐观上屏 + meta 行 + 撤回钮；撤回只从收件箱移除并回填 composer", () => {
  assert.match(
    stripComments(PERFORM_STEER),
    /appendPendingSteerBubble\(/,
    "steer 发出后乐观上屏一条待注入气泡",
  );
  const bubble = functionBodyOf(PANEL_SOURCE, "appendPendingSteerBubble");
  assert.match(stripComments(bubble), /is-pending-steer/, "待注入态有独立类");
  assert.match(stripComments(bubble), /lumir-hp-pending-meta/, "气泡下方一条 meta 行");
  assert.match(stripComments(bubble), /t\("D1132"\)/, "meta 行文案 D1132");
  assert.match(stripComments(bubble), /lumir-hp-withdraw lumir-hp-steer-cancel/, "撤回入口沿用既有撤回钮形态");
  assert.match(stripComments(bubble), /t\("D1133"\)/, "撤回钮读屏名 D1133");
  // MUST NOT 动撤回目标：待注入项还没进会话。
  assertNoMatch(
    stripComments(bubble),
    /lastUserMessageEl|withdrawable|syncWithdrawButton/,
    "待注入气泡 MUST NOT 改撤回目标（撤回目标仍是本轮那条交互用户消息）",
  );
  // 撤回：调 harness_steer_cancel；null = 无事可做；非 null 回填 composer（原文在前）。
  assert.match(stripComments(CANCEL), /harnessSteerCancel\(steerId\)/, "撤回调 harness_steer_cancel");
  assert.match(stripComments(CANCEL), /if \(withdrawn === null\) return;/, "null 回执 = 无事可做，不弹错误");
  assert.match(
    stripComments(CANCEL),
    /mergeRejectedComposerContent\(/,
    "原文回填 composer 的合并口径沿用 mergeRejectedComposerContent",
  );
  // 待注入气泡：文字色降到次级，MUST NOT 加边框或底色。
  const pendingCss = PANEL_CSS.slice(PANEL_CSS.indexOf(".lumir-hp-msg-user.is-pending-steer"));
  assert.match(pendingCss, /color: var\(--text-3\);/, "文字色降到次级（text-3 档）");
  assertNoMatch(
    pendingCss.slice(0, pendingCss.indexOf("}")),
    /border|background/,
    "待注入气泡 MUST NOT 加边框或底色（避免与错误态混淆）",
  );
});

test("steer_consumed：转普通用户气泡；steer_queued 绑定 steer_id；两个事件不进轮次闸门", () => {
  const queued = switchCaseOf(HANDLE, "steer_queued");
  assert.match(stripComments(queued), /pendingSteerByRequest\.get\(event\.request_id\)/, "按 request_id 找乐观气泡");
  assert.match(stripComments(queued), /bindPendingSteerId\(/, "绑定 steer_id（撤回钮随之可点）");
  const consumed = switchCaseOf(HANDLE, "steer_consumed");
  assert.match(stripComments(consumed), /settlePendingSteerBubble\(/, "转普通用户气泡（去掉 meta 行与撤回钮）");
  assert.match(stripComments(consumed), /finalizeStreamingMessage\(\)/, "上一轮流式泡就地收口（下一轮另起一条）");
  // 判别键：preempted 且 has_text 才即时挂标注；只有「本视图没有这条气泡」才置对账标志。
  assert.match(
    stripComments(consumed),
    /event\.preempted === true && event\.has_text === true && sealed !== null\) \{\s*\n\s*attachSteerInterruptedMark\(sealed\);/,
    "preempted === true 且 has_text === true 时才即时挂「已按你的消息转向」",
  );
  assert.match(
    stripComments(consumed),
    /if \(el === undefined \|\| !transcript\.contains\(el\)\) \{\s*\n\s*steerReconcileNeeded = true;/,
    "只有本视图没有这条气泡（正文不在事件里）才置终态对账标志",
  );
  // 气泡在场时 MUST NOT 置对账标志（普通轮首消费不做终态全量重放）。
  const afterGuard = stripComments(consumed).slice(stripComments(consumed).indexOf("steerReconcileNeeded = true;") + 30);
  assertNoMatch(afterGuard, /steerReconcileNeeded = true;/, "气泡在场时 MUST NOT 再置对账标志");
  // 两个 type MUST NOT 进 GATED_EVENT_TYPES（消息可能在轮次闸门关闭的窗口到达）。
  const gated = PANEL_SOURCE.slice(
    PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES"),
    PANEL_SOURCE.indexOf("]);", PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES")) + 3,
  );
  assertNoMatch(gated, /steer_queued|steer_consumed/, "两个 steer 事件 MUST NOT 进轮次闸门");
  // 快照 pending_steer 重放；MUST NOT 并进 messages。
  assert.match(stripComments(RESTORE), /renderPendingSteerSnapshot\(state\.pending_steer\)/, "快照重放待注入气泡");
  assert.match(stripComments(CLEAR), /pendingSteerByRequest\.clear\(\)/, "清面即失效两张索引");
});

// ── §2.4 被打断的半截回答 ────────────────────────────────────────────────────

test("steer_interrupted：复用「已停止」的 meta 行位与样式，只换文案（D1131 / 已按你的消息转向）", () => {
  assert.match(
    stripComments(APPEND_SNAPSHOT),
    /record\.status === "steer_interrupted"\) attachSteerInterruptedMark\(el\)/,
    "快照路径消费面板 status = steer_interrupted",
  );
  const mark = functionBodyOf(PANEL_SOURCE, "attachSteerInterruptedMark");
  assert.match(stripComments(mark), /lumir-hp-stopped lumir-hp-steer-interrupted/, "复用「已停止」的同一处 meta 行位");
  assert.match(stripComments(mark), /t\("D1131"\)/, "只换文案");
  assertNoMatch(stripComments(mark), /D383/, "MUST NOT 用「已停止」（那是用户主动停止的语义）");
  // CSS：与 .lumir-hp-stopped 同组（同一处 meta 行位与样式）。
  assert.match(
    PANEL_CSS,
    /\.lumir-hp-stopped,[\s\S]*?\.lumir-hp-steer-interrupted,/,
    "CSS 与 .lumir-hp-stopped 同组",
  );
});

// ── 标注只在被抢占响应产出可见正文时出现（change fix-steer-mark-dec08）──────────

test("标注判据：被抢占响应没有可见正文时不挂（thinking-only / 只有未执行调用），文案为「已按你的消息转向」", () => {
  // ① 文案：D1131 新文案（Alex 2026-12-08 裁决 5A），不再把 steer 说成「打断」。
  assert.equal(COPY.D1131.zh, "已按你的消息转向");
  assert.equal(COPY.D1131.en, "Steered by your message");
  assertNoMatch(COPY.D1131.zh, /打断/, "zh 文案 MUST NOT 再说「打断」");
  assertNoMatch(COPY.D1131.en, /interrupted/i, "en 文案 MUST NOT 再说 interrupted");
  // ② 判别键：后端唯一真源 event.has_text（= 被抢占响应 output.text **trim 后非空**，与
  //    快照恢复只标可见正文面板行的判据同一事实）。前端 MUST NOT 改看 DOM——sealed 里可能
  //    挂着**上一轮**已完成工具的正文 / 工具行（真机现场：标注出现在已完成调用之下、重载后消失）。
  const consumed = stripComments(switchCaseOf(HANDLE, "steer_consumed"));
  assert.match(
    consumed,
    /event\.preempted === true && event\.has_text === true/,
    "标注必须同时要求 preempted 与 has_text（后端判据，不由正文或时序推断）",
  );
  // 反向必红：去掉 has_text 合取项（回到「只按 preempted」的旧实现），本判据必须判红。
  const withoutHasText = PANEL_SOURCE.replace(
    "event.preempted === true && event.has_text === true && sealed !== null",
    "event.preempted === true && sealed !== null",
  );
  assert.notEqual(withoutHasText, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/event\.preempted === true && event\.has_text === true/.test(
      stripComments(switchCaseOf(withoutHasText, "steer_consumed")),
    ),
    "去掉 has_text 判定后本判据必须如实判红",
  );
  // ③ 落位的行为判据在同文件下一条（`steerMarkAnchor` + 最小 DOM 替身），这里不再用源码
  //    正则冒充行为判据（评审 r1 P3-1）。
  // ④ IPC 联合必须带 has_text（漏字段 ⇒ handler 收不到真值 ⇒ 标注永不出现）。
  assert.match(IPC_SOURCE, /has_text: boolean/, "steer_consumed 联合必须带 has_text");
  const withoutField = IPC_SOURCE.replace("; has_text: boolean", "");
  assert.notEqual(withoutField, IPC_SOURCE, "反向输入必须真的改写了源码");
  assert.ok(!/has_text: boolean/.test(withoutField), "去掉 has_text 字段后本判据必须判红");
});

test("标注落位（行为）：插在最后一个正文段之后、其后的工具块之前", () => {
  /** 只覆盖本用例用到的 DOM 面：children / append / after / 兄弟访问 / `:scope > .class` 查询。 */
  class PlacementEl {
    readonly children: PlacementEl[] = [];
    parent: PlacementEl | null = null;
    readonly classNames = new Set<string>();
    get className(): string {
      return [...this.classNames].join(" ");
    }
    set className(value: string) {
      this.classNames.clear();
      for (const name of value.split(/\s+/)) if (name !== "") this.classNames.add(name);
    }
    append(...nodes: PlacementEl[]): void {
      for (const node of nodes) {
        node.parent = this;
        this.children.push(node);
      }
    }
    after(node: PlacementEl): void {
      const parent = this.parent;
      if (parent === null) throw new Error("after() 需要已挂载的节点");
      node.parent = parent;
      parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
    }
    get previousElementSibling(): PlacementEl | null {
      const parent = this.parent;
      if (parent === null) return null;
      const at = parent.children.indexOf(this);
      return at > 0 ? (parent.children[at - 1] ?? null) : null;
    }
    get nextElementSibling(): PlacementEl | null {
      const parent = this.parent;
      if (parent === null) return null;
      const at = parent.children.indexOf(this);
      return at >= 0 ? (parent.children[at + 1] ?? null) : null;
    }
    querySelectorAll(selector: string): PlacementEl[] {
      const match = /^:scope > \.([A-Za-z0-9_-]+)$/.exec(selector);
      if (match === null) throw new Error(`替身只服务 :scope > .class，收到 ${selector}`);
      const name = match[1] ?? "";
      return this.children.filter((child) => child.classNames.has(name));
    }
  }
  const body = (): PlacementEl => {
    const el = new PlacementEl();
    el.className = "lumir-hp-body";
    return el;
  };
  const tools = (): PlacementEl => {
    const el = new PlacementEl();
    el.className = "lumir-hp-tools";
    return el;
  };

  // 真实结构形态：第 1 轮正文 → 已完成工具块 → 被抢占轮正文 → 未执行工具块。
  const root = new PlacementEl();
  root.append(body(), tools());
  const preemptBody = body();
  const notRunTools = tools();
  root.append(preemptBody, notRunTools);

  const anchorEl = steerMarkAnchor(root as unknown as HTMLElement);
  assert.equal(anchorEl, preemptBody, "落点是最后一个正文段（不是消息尾、不是工具块）");
  const mark = new PlacementEl();
  anchorEl!.after(mark as unknown as HTMLElement);
  assert.equal(mark.previousElementSibling, preemptBody, "标注紧跟在最后一个正文段之后");
  assert.equal(
    mark.nextElementSibling,
    notRunTools,
    "标注在其后的工具块之前（MUST NOT 落在其后的工具行之下）",
  );

  // 无正文段的残形（旧快照 / 理论形态）：返回 null，调用方退回消息尾。
  const noBody = new PlacementEl();
  noBody.append(tools());
  assert.equal(steerMarkAnchor(noBody as unknown as HTMLElement), null);
});

// ── 判别键 withdraw_target（评审 F2）─────────────────────────────────────────

test("steer_consumed 的 withdraw_target：仅收口转新一轮的批次第一条为 true，前端据此搬撤回钮宿主", () => {
  // 联合成员必须带判别键（前端 MUST NOT 由时序推断）。
  assert.match(
    IPC_SOURCE,
    /\| \{ type: "steer_consumed"; steer_id: number; request_id: string; arrived_ts: number; preempted: boolean; has_text: boolean; withdraw_target: boolean \}/,
    "steer_consumed 联合成员必须带 has_text / withdraw_target: boolean",
  );
  const consumed = stripComments(switchCaseOf(HANDLE, "steer_consumed"));
  // true ⇒ 撤回钮宿主搬到这一条（批次第一条就是本轮的用户消息）。
  assert.match(
    consumed,
    /if \(event\.withdraw_target === true\) \{\s*\n\s*lastUserMessageEl = el;\s*\n\s*withdrawable = true;\s*\n\s*syncWithdrawButton\(\);\s*\n\s*\}/,
    "withdraw_target === true 时必须把撤回钮宿主（lastUserMessageEl）搬到这一条并重施可见性",
  );
  // 批次其余条目 / 轮首 / 抢占消费恒 false ⇒ MUST NOT 搬宿主（否则钮会挂到批次最后一条，
  // 预览范围与实际删除范围不一致）。
  // 判据用**计数 + 守卫归属**，不用「preempted 分支里没有搬宿主」那种形态——标注分支与
  // 搬宿主分支是两段独立逻辑，那类正则无区分度（评审 G2）。
  const moves = [...consumed.matchAll(/lastUserMessageEl = el;/g)];
  assert.equal(moves.length, 1, "`lastUserMessageEl = el;` 在该 case 体内只出现一次（唯一搬宿主点）");
  const guard = consumed.lastIndexOf("if (event.withdraw_target === true)");
  assert.ok(guard !== -1, "搬宿主必须被 withdraw_target 守卫");
  assert.ok(
    guard < (moves[0]?.index ?? -1),
    "搬宿主必须落在 `withdraw_target === true` 分支之内（不得在 preempted / 无条件路径上）",
  );
  // 事件只带元数据（正文不进事件）：withdraw_target 是判别键，不是正文。
  const line = IPC_SOURCE.split("\n").find((l) => l.includes('| { type: "steer_consumed"'));
  assert.ok(line !== undefined);
  // `has_text` 是布尔判别键，不是正文——正则用 \b 避开 `has_text:` 里的子串。
  assertNoMatch(line, /\btext:|\bcontent:/, "steer_consumed 的载荷 MUST NOT 带正文");
});

test("反向：把 withdraw_target 判别键从联合里去掉，本层必须判红", () => {
  const withoutKey = IPC_SOURCE.replace("; withdraw_target: boolean }", " }");
  assert.notEqual(withoutKey, IPC_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  const line = withoutKey.split("\n").find((l) => l.includes('| { type: "steer_consumed"'));
  assert.ok(line !== undefined);
  assert.ok(
    !/withdraw_target: boolean/.test(line),
    "去掉判别键后联合里不再有 withdraw_target —— 上一条的判据必须能判红",
  );
  // 反向：把 handler 的搬宿主分支去掉，同样必须判红。
  const withoutBranch = PANEL_SOURCE.replace(
    "        if (event.withdraw_target === true) {\n          lastUserMessageEl = el;\n          withdrawable = true;\n          syncWithdrawButton();\n        }",
    "",
  );
  assert.notEqual(withoutBranch, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/lastUserMessageEl = el;/.test(stripComments(switchCaseOf(withoutBranch, "steer_consumed"))),
    "去掉搬宿主分支后判据必须如实判红",
  );
});

// ── 快照重绘后的撤回钮宿主（评审 G1）────────────────────────────────────────

test("快照重绘：按 withdraw_target_panel 把撤回钮宿主指回批次第一条（多条批次）", () => {
  // `renderSnapshotMessages` 必须按**面板下标**记下每条 user 记录上屏出的气泡。
  const render = functionBodyOf(PANEL_SOURCE, "renderSnapshotMessages");
  assert.match(
    stripComments(render),
    /snapshotUserEls\.clear\(\);/,
    "重绘前必须清空面板下标表（否则跨次重绘会残留旧元素）",
  );
  assert.match(
    stripComments(render),
    /appendSnapshotMessage\(message as Record<string, unknown>, index\)/,
    "必须把面板下标传进单条上屏（否则无法按快照的 withdraw_target_panel 寻址）",
  );
  const append = functionBodyOf(PANEL_SOURCE, "appendSnapshotMessage");
  assert.match(
    stripComments(append),
    /snapshotUserEls\.set\(panelIndex, el\)/,
    "user 记录必须把上屏出的气泡登记到面板下标表",
  );
  // `restoreSnapshot` 必须按快照字段改回宿主（而不是留在 appendUserMessage 落到的最后一条）。
  const restore = stripComments(functionBodyOf(PANEL_SOURCE, "restoreSnapshot"));
  assert.match(
    restore,
    /const targetPanel = state\.withdraw_target_panel;/,
    "restoreSnapshot 必须读快照的 withdraw_target_panel",
  );
  assert.match(
    restore,
    /const targetEl = snapshotUserEls\.get\(targetPanel\);[\s\S]{0,80}?lastUserMessageEl = targetEl;/,
    "必须按面板下标把 lastUserMessageEl 改回撤回目标那一条",
  );
  // 该改写必须排在 `syncWithdrawButton()` 之前（否则钮已经挂到错误的宿主上）。
  const targetIdx = restore.indexOf("lastUserMessageEl = targetEl;");
  const syncIdx = restore.indexOf("syncWithdrawButton();", targetIdx);
  assert.ok(targetIdx !== -1 && syncIdx > targetIdx, "改宿主必须排在 syncWithdrawButton 之前");
});

test("反向：去掉快照重绘的宿主改写 / 面板下标登记，本层必须判红", () => {
  const withoutFix = PANEL_SOURCE.replace(
    "      const targetEl = snapshotUserEls.get(targetPanel);\n      if (targetEl !== undefined) lastUserMessageEl = targetEl;\n",
    "",
  );
  assert.notEqual(withoutFix, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  const restore = stripComments(functionBodyOf(withoutFix, "restoreSnapshot"));
  assert.ok(
    !/lastUserMessageEl = targetEl;/.test(restore),
    "去掉宿主改写后判据必须如实判红",
  );
  const withoutIndex = PANEL_SOURCE.replace(
    "      if (panelIndex >= 0) snapshotUserEls.set(panelIndex, el);",
    "",
  );
  assert.notEqual(withoutIndex, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/snapshotUserEls\.set\(panelIndex, el\)/.test(stripComments(functionBodyOf(withoutIndex, "appendSnapshotMessage"))),
    "去掉面板下标登记后判据必须如实判红",
  );
});
// ── 抢占时未执行的 tool call（评审 H，Alex 2026-12-06 裁决 (b)）─────────────────

test("未执行工具行：live 与快照恢复共用同一处渲染，事件只带元数据", () => {
  // 共享渲染出口（REVIEW.md「恢复渲染与默认渲染一致」）。
  const row = functionBodyOf(PANEL_SOURCE, "createNotRunToolRow");
  assert.match(stripComments(row), /lumir-hp-tool-row is-not-run/, "独立的行类");
  assert.match(stripComments(row), /t\("D1134"\)/, "行尾注取 D1134「未执行：被你的消息打断」");
  // live：`appendToolCall` 的 `not_run` 分支。
  const live = functionBodyOf(PANEL_SOURCE, "appendToolCall");
  assert.match(
    stripComments(live),
    /if \(status === "not_run"\) \{[\s\S]{0,400}?createNotRunToolRow\(name, summary\)/,
    "live 的 not_run 分支必须走共用的 createNotRunToolRow",
  );
  // 快照恢复：`appendRestoredToolRow` 的 `status === "not_run"` 分支。
  const restored = functionBodyOf(PANEL_SOURCE, "appendRestoredToolRow");
  assert.match(
    stripComments(restored),
    /if \(status === "not_run"\) \{[\s\S]{0,400}?createNotRunToolRow\(name, summary\)/,
    "快照恢复的 not_run 分支必须走同一处 createNotRunToolRow",
  );
  // 事件：tool_call 的 status 联合含 not_run，载荷仍只带元数据（正文不在事件里）。
  assert.match(
    IPC_SOURCE,
    /\| \{ type: "tool_call"; name: string; status: "started" \| "done" \| "not_run"; summary: string ; call_id: string; web\?: unknown; review\?: unknown \}/,
    "tool_call 的 status 联合必须含 not_run",
  );
  const line = IPC_SOURCE.split("\n").find((l) => l.includes('| { type: "tool_call"'));
  assert.ok(line !== undefined);
  assertNoMatch(line, /text:|content:/, "tool_call 载荷 MUST NOT 带正文");
  // 两个 steer type 仍不进 GATED_EVENT_TYPES。
  const gated = PANEL_SOURCE.slice(
    PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES"),
    PANEL_SOURCE.indexOf("]);", PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES")) + 3,
  );
  assertNoMatch(gated, /steer_queued|steer_consumed/, "两个 steer 事件 MUST NOT 进轮次闸门");
});

test("反向：把 live 的 not_run 分支去掉 / 把尾注改掉，本层必须判红", () => {
  const withoutLive = PANEL_SOURCE.replace(
    '    if (status === "not_run") {\n      const block = ensureToolsBlock();\n      const row = createNotRunToolRow(name, summary);\n      block.el.append(row);\n      block.rows.push(row);\n      syncEmptyHint();\n      follow.contentGrew();\n      return;\n    }',
    "",
  );
  assert.notEqual(withoutLive, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/createNotRunToolRow\(name, summary\)/.test(stripComments(functionBodyOf(withoutLive, "appendToolCall"))),
    "去掉 live 的 not_run 分支后判据必须如实判红",
  );
  const withoutTail = PANEL_SOURCE.replace('t("D1134")', 't("D383")');
  assert.notEqual(withoutTail, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/t\("D1134"\)/.test(stripComments(functionBodyOf(withoutTail, "createNotRunToolRow"))),
    "尾注改掉后判据必须如实判红（MUST NOT 用「已停止」文案）",
  );
});
// ── 收口转新一轮必须自己开轮次闸门（真机 2026-12-07 首跑 J1）─────────────────

test("批次轮发 auto_turn_started：前端据此开闸门，后续 text_chunk 不被丢", () => {
  // 后端在批次轮的循环之前发一次 `auto_turn_started`（复用既有事件，MUST NOT 新增类型）——
  // 该发射的次序由 Rust 单测 `steer_batch_turn_emits_auto_turn_started_before_any_content_event`
  // 钉住（批次轮在任何内容事件之前发出）。本条只判**前端**这一跳。
  // 前端：记账层把它映射成 `turn_started`（闸门 + 相位的唯一写点）。
  assert.match(
    stripComments(functionBodyOf(PANEL_SOURCE, "accountEventOf")),
    /case "auto_turn_started":\s*\n\s*return \{ type: "turn_started" \};/,
    "accountEventOf 必须把 auto_turn_started 映射成 turn_started",
  );
  // 投影层：`turn_started` 把闸门置真（`terminal` 才置假）——上一轮 done 置假、本轮重新打开。
  const project = stripComments(functionBodyOf(PANEL_SOURCE, "projectActivity"));
  assert.match(project, /case "turn_started":[\s\S]{0,300}?turnOpen = true;/, "turn_started 必须开闸门");
  assert.match(project, /case "terminal":[\s\S]{0,120}?turnOpen = false;/, "终态才关闸门");
  // handleEvent 里必须有 auto_turn_started 的 case（否则 default 走 uncoveredEventType）。
  assert.match(
    stripComments(HANDLE),
    /case "auto_turn_started":/,
    "handleEvent 必须有 auto_turn_started 的 case",
  );
  // 闸门确实管 text_chunk（否则「开闸门」这条断言没有意义）。
  const gated = PANEL_SOURCE.slice(
    PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES"),
    PANEL_SOURCE.indexOf("]);", PANEL_SOURCE.indexOf("const GATED_EVENT_TYPES")) + 3,
  );
  assert.match(gated, /"text_chunk"/, "text_chunk 必须在轮次闸门集合里（否则闸门无关）");
  assertNoMatch(gated, /steer_queued|steer_consumed/, "两个 steer 事件仍不进轮次闸门");
});

test("反向：把 accountEventOf 的 auto_turn_started 映射去掉 / 把 handleEvent 的 case 去掉，本层必须判红", () => {
  const withoutMapping = PANEL_SOURCE.replace(
    '      case "auto_turn_started":\n        return { type: "turn_started" };',
    "",
  );
  assert.notEqual(withoutMapping, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/case "auto_turn_started":\s*\n\s*return \{ type: "turn_started" \};/.test(
      stripComments(functionBodyOf(withoutMapping, "accountEventOf")),
    ),
    "去掉记账映射后判据必须如实判红",
  );
  // 两处都要去（`accountEventOf` 与 `handleEvent` 各有一个同名 case，`String.replace` 只替第一处）。
  const withoutCase = PANEL_SOURCE.split('      case "auto_turn_started":\n').join("");
  assert.notEqual(withoutCase, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    !/case "auto_turn_started":/.test(stripComments(functionBodyOf(withoutCase, "handleEvent"))),
    "去掉 handleEvent 的 case 后判据必须如实判红",
  );
});

// ── live 分派必须保留 not_run（真机 2026-12-07 首跑 J2）────────────────────────

test("live 分派原样透传 not_run（钉分派行本身，不只是「分支存在」）", () => {
  // 分派行：status 必须是三值透传，MUST NOT 钉成 `done ? "done" : "started"`（那会把 not_run 吞成
  // started——真机 908 现场：transcript 上只剩进行态蓝点、没有 D1134 尾注）。
  const dispatch = stripComments(HANDLE);
  assert.match(
    dispatch,
    /appendToolCall\(\s*\n\s*typeof event\.name === "string" \? event\.name : "\?",\s*\n\s*event\.status === "done" \|\| event\.status === "not_run" \? event\.status : "started",/,
    "live 分派必须原样透传 done / not_run，未知值落 started 兜底",
  );
  assertNoMatch(
    dispatch,
    /event\.status === "done" \? "done" : "started"/,
    "MUST NOT 把状态钉回两值（那会吞掉 not_run）",
  );
  // 签名接受三值 + 共用渲染出口（与恢复路径同形）。
  assert.match(
    stripComments(functionBodyOf(PANEL_SOURCE, "appendToolCall")),
    /status: "started" \| "done" \| "not_run"/,
    "appendToolCall 的 status 形参必须接受 not_run",
  );
  const row = functionBodyOf(PANEL_SOURCE, "createNotRunToolRow");
  assert.match(stripComments(row), /lumir-hp-tool-row is-not-run/, "独立行类");
  assert.match(stripComments(row), /t\("D1134"\)/, "尾注 D1134「未执行：被你的消息打断」");
  // 恢复路径同出口（恢复渲染与默认渲染一致）。
  assert.match(
    stripComments(functionBodyOf(PANEL_SOURCE, "appendRestoredToolRow")),
    /if \(status === "not_run"\) \{[\s\S]{0,400}?createNotRunToolRow\(name, summary\)/,
    "恢复路径的 not_run 分支走同一处 createNotRunToolRow",
  );
});

test("反向：把 live 分派钉回两值，本层必须判红", () => {
  const pinned = PANEL_SOURCE.replace(
    'event.status === "done" || event.status === "not_run" ? event.status : "started",',
    'event.status === "done" ? "done" : "started",',
  );
  assert.notEqual(pinned, PANEL_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  assert.ok(
    /event\.status === "done" \? "done" : "started"/.test(stripComments(functionBodyOf(pinned, "handleEvent"))),
    "钉回两值后判据必须如实判红",
  );
});
// ── 判别键 preempted 的反向输入 ──────────────────────────────────────────────

test("反向：把 preempted 判别键从事件联合里去掉，本层必须判红", () => {
  const withoutKey = IPC_SOURCE.replace(
    "; arrived_ts: number; preempted: boolean; has_text: boolean; withdraw_target: boolean }",
    "; arrived_ts: number; withdraw_target: boolean }",
  );
  assert.notEqual(withoutKey, IPC_SOURCE, "反向输入必须真的改写了源码（否则本用例恒真）");
  const line = withoutKey.split("\n").find((l) => l.includes('| { type: "steer_consumed"'));
  assert.ok(line !== undefined);
  assert.ok(
    !/preempted: boolean/.test(line),
    "去掉判别键后联合里不再有 preempted —— 上一条「只带元数据 + 判别键」的判据必须能判红",
  );
  // 判据本身：联合必须声明 preempted: boolean，且 handleEvent 必须读它。
  assert.match(
    IPC_SOURCE,
    /\| \{ type: "steer_consumed"; steer_id: number; request_id: string; arrived_ts: number; preempted: boolean;/,
    "steer_consumed 联合成员必须带 preempted: boolean",
  );
  assert.match(
    stripComments(switchCaseOf(HANDLE, "steer_consumed")),
    /event\.preempted === true/,
    "handleEvent 必须读判别键（不得由正文或时序推断）",
  );
});

// ── 事件面 ───────────────────────────────────────────────────────────────────

test("steer_queued / steer_consumed 只带元数据（正文不在事件里）", () => {
  for (const type of ["steer_queued", "steer_consumed"]) {
    const line = IPC_SOURCE.split("\n").find((l) => l.includes(`| { type: "${type}"`));
    assert.ok(line !== undefined, `ipc.ts 联合里找不到 ${type}`);
    // `has_text` 是布尔判别键，不是正文——正则用 \b 避开 `has_text:` 里的子串。
    assertNoMatch(line, /\btext:|\bcontent:/, `${type} 的事件载荷 MUST NOT 带正文`);
    assert.match(line, /steer_id: number; request_id: string; arrived_ts: number/, `${type} 只带元数据`);
  }
});
