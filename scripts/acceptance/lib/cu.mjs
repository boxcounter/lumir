// 驱动（driver）MCP 客户端 —— 验收套件驱动真实 app 的唯一通道。
//
// 为什么直接说 stdio JSON-RPC 而不是让 agent 手动调 MCP 工具：套件要能「一条命令跑完」，
// 且断言必须确定性（同一场景两次跑得到同一判定）。agent 手调的路径无法固化成制品。
//
// **驱动是 harness 无关的能力端口**：本文件只认「一个 stdio JSON-RPC 的 MCP server，暴露套件的
// 8 个工具（`list_apps` / `get_app_state` / `press_key` / `click` / `type_text` / `set_value` /
// `scroll` / `perform_secondary_action`）」，不认任何具体 harness。驱动实现由 `LUMIR_CU_BIN` 指定，
// 本仓提供的实现见 `scripts/acceptance/drivers/`；事件注入仍由驱动自己在后台执行，
// 不改前台、不动真实鼠标。
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { InfraError } from "./util.mjs";

/** 驱动命令的环境变量名（2026-12-06 起；旧名直接切断，不留别名——零外部消费者）。 */
export const DRIVER_ENV = "LUMIR_CU_BIN";
/** 显式选「会话内 agent 传输」的环境变量名（本批未实现，选它如实报错，不静默降级）。 */
export const AGENT_MODE_ENV = "LUMIR_CU_AGENT";

/**
 * 已知外部驱动的注册表：**当前为空**——套件不内置任何 harness 的安装路径，缺省即「无默认外部驱动」。
 * 要接一个 harness，就在 `scripts/acceptance/drivers/` 下放一个驱动实现并用 `LUMIR_CU_BIN` 指过去；
 * 往这里加条目等于给主干引入 harness 专有路径，违反「harness 无关」硬规则。
 */
export const KNOWN_EXTERNAL_DRIVERS = Object.freeze([]);

/**
 * 缺驱动时的报错文案：**单一真源**（`cu.mjs` 的 spawn 失败与 `run.mjs` 的 preflight 都调它）。
 *
 * 文案纪律：MUST NOT 出现任何 harness 的专有名词或安装脚本（换一个 harness 时这段话仍然成立），
 * 且必须给出可执行的下一步。回归测试见 `cu.test.mjs` 的「缺驱动报错」两条（含反向必红）。
 */
export function missingDriverMessage(reason) {
  return [
    `没有可用的 GUI 驱动：${reason}`,
    "下一步（二选一）：",
    `  1. 配一个驱动：${DRIVER_ENV}=<命令> node scripts/acceptance/run.mjs …`,
    "     <命令> 会被以 `<命令> mcp` 拉起，充当 stdio JSON-RPC 的 MCP server，暴露套件的 8 个工具；",
    "     本仓提供的驱动实现见 scripts/acceptance/drivers/（每个 harness 一个适配实现）。",
    `  2. 显式选 agent 模式：${AGENT_MODE_ENV}=1 node scripts/acceptance/run.mjs …`,
    "     （会话内 agent 传输本批未实现，选它会如实报错，不静默降级到别的通道。）",
    `发现顺序：显式参数 > ${DRIVER_ENV} > 已知外部驱动（当前注册表为空）> ${AGENT_MODE_ENV}；`,
    "任何一步都没有就停在这里，不会静默降级。",
  ].join("\n");
}

/** 显式选了 agent 模式时的报错（本批 Non-goal：不做会话内 agent 传输）。 */
export function agentModeMessage() {
  return (
    `${AGENT_MODE_ENV}=1 已显式选中 agent 模式，但会话内 agent 传输本批未实现（Non-goal）——` +
    `请改配 ${DRIVER_ENV}=<命令> 指向一个 stdio MCP 驱动。`
  );
}

/**
 * 驱动发现（**显式顺序，MUST NOT 静默降级**）：
 *   1. 显式参数（`CuClient.start({ bin })`）；
 *   2. `LUMIR_CU_BIN` 环境变量；
 *   3. 已知外部驱动（`KNOWN_EXTERNAL_DRIVERS`，当前为空）；
 *   4. 显式 agent 模式（`LUMIR_CU_AGENT=1`）——本批未实现，如实报错。
 * 都没有 → 抛 `CuError`（文案见 `missingDriverMessage`）。
 *
 * 环境变量给的是**命令**而不是路径：不含 `/` 的值交给 `spawn` 走 PATH 解析，只有含 `/` 的才按
 * 路径核存在性（核不到就报错，不静默换别的驱动）。
 */
export function resolveDriverBin({ explicit, env = process.env, exists = existsSync } = {}) {
  if (explicit) return { bin: explicit, source: "explicit" };
  const fromEnv = env[DRIVER_ENV];
  if (fromEnv) {
    if (fromEnv.includes("/") && !exists(fromEnv)) {
      throw new CuError(
        `${DRIVER_ENV} 指向的驱动不存在（${fromEnv}）。\n${missingDriverMessage(`${DRIVER_ENV} 配错了路径`)}`,
      );
    }
    return { bin: fromEnv, source: DRIVER_ENV };
  }
  for (const known of KNOWN_EXTERNAL_DRIVERS) {
    if (exists(known.bin)) return { bin: known.bin, source: `known:${known.name}` };
  }
  if (env[AGENT_MODE_ENV] === "1") throw new CuError(agentModeMessage());
  throw new CuError(missingDriverMessage(`未配 ${DRIVER_ENV}，也没有已知外部驱动`));
}

/**
 * 驱动 `press_key` 的键名 DSL 归一（M379；早期 backlog「验收套件 `press_key` 键名 DSL 没有 `-` 的拼法」条，
 * 原文见 git 历史；现行归一就在本文件与 README 的 `key` / `keys` 条；M324 现场）。
 *
 * `-` 在 DSL 里是**修饰键分隔符**（与 `+` 同义，实测 `a-b` 报 `unknown modifier \`a\``），
 * 因此字面量连字符没有拼法：`press_key("-")` 报 `error: empty key DSL`（本机实测），
 * 而键名表里有 `minus`。这里只做三处确定性改写：
 *   - 整串恰为 `-` → `minus`（`keys: ["-"]` / `key: "-"` 这条最常用的写法）；
 *   - `+` 分隔后某一段恰为 `-` → `minus`（`cmd+-` 这类 chord 里的主键）；
 *   - 整串恰为一个空格 → `space`（M455：空格同样没有字面量拼法，`press_key(" ")` 报
 *     `error: empty key DSL`——场景 144 键入 `alpha beta gamma` 时踩到；键名表里有 `space`）。
 * 其余含 `-` 的形态（`Cmd--` 之类）歧义不可消除，原样透传让驱动如实报错——不猜。
 *
 * 位置放在这一层（而不是场景层）：`do: key` 与 `do: keys` 都经 `drive.pressKey` 落到这里，
 * 单一入口；同时**不改场景侧的键名字面量**，`keys` 动作的可打印字符判定与回读期望值仍按
 * 场景写的 `-` / ` ` 走（注入 `minus` / `space` 键产出的就是 `-` / 空格）。
 *
 * 导出给驱动层的静态对账复用：场景键名能不能被某个驱动映射，必须在**归一之后**判，
 * 否则整串空格这类在运行期早已归一的名字会被误报成缺口（评审 r1 P3-1）。
 */
export function keyDsl(keys) {
  if (keys === "-") return "minus";
  if (keys === " ") return "space";
  if (typeof keys !== "string" || !keys.includes("+")) return keys;
  return keys
    .split("+")
    .map((token) => (token === "-" ? "minus" : token))
    .join("+");
}

export class CuError extends Error {}

/**
 * 目标 pid 校验（结构性保证，取代「别碰外来实例」的约定）：限定了目标集合时，对不在集合里的 pid
 * 一律拒发并按环境项（InfraError ⇒ 整场 INVALID）报。集合为 null = 不限定（前台跑道的既有行为）。
 */
/** 带目标 pid 的工具：限定目标集合时必须给 pid（缺 pid 的调用无从校验目标，一律拒发）。 */
const PID_TOOLS = new Set(["get_app_state", "press_key", "click", "type_text", "set_value", "scroll", "perform_secondary_action"]);

export function assertTargetAllowed(tool, pid, allowed) {
  if (allowed === null || allowed === undefined) return;
  if (pid === undefined) {
    if (!PID_TOOLS.has(tool)) return;
    throw new InfraError(`${tool} 没有给目标 pid，限定目标集合时无法校验它指向本次起的实例——拒发`);
  }
  if (!allowed.has(pid)) {
    throw new InfraError(
      `${tool} 的目标 pid ${pid} 不是本次套件起的实例（允许：${[...allowed].join(", ") || "无"}）——拒发，` +
        "不对外来实例投递任何输入，也不读取它的界面",
    );
  }
}

/** 接受 `delivery` 参数的动作类工具（读类工具 list_apps / get_app_state 与投递方式无关）。 */
const DELIVERY_TOOLS = new Set(["press_key", "click", "type_text", "set_value", "scroll", "perform_secondary_action"]);

export class CuClient {
  #proc;
  #buf = "";
  #serverInfo = null;
  #nextId = 1;
  #pending = new Map();
  #stderr = [];
  #spawnError = null;
  /** 投递方式：后台跑道设成 "background"，动作类工具的参数随之带 `delivery`；前台缺省不带（驱动缺省前台）。 */
  delivery = "foreground";
  /** 允许投递 / 读取的目标 pid 集合；null = 不限定。后台跑道与探针只放行本次起的实例。 */
  #allowedPids = null;

  restrictTo(pids) {
    this.#allowedPids = pids === null ? null : new Set(pids);
  }

  static async start({ bin } = {}) {
    const client = new CuClient();
    const { bin: resolved } = resolveDriverBin({ explicit: bin });
    await client.#spawn(resolved);
    return client;
  }

  async #spawn(bin) {
    try {
      this.#proc = spawn(bin, ["mcp"], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      throw new CuError(`无法启动驱动 MCP server（${bin}）：${e.message}\n${missingDriverMessage("驱动进程起不来")}`);
    }
    // spawn 失败（ENOENT 等）走 'error' 事件，不经同步 try/catch。这里**不 throw**（会变成
    // uncaughtException，进程带栈崩溃、绕过 README 的退出码约定），改为存下错误并 reject 在飞请求，
    // 让 initialize 正常 reject → run.mjs 走「运行失败 = exit 2」的路径留痕。
    this.#proc.on("error", (e) => {
      this.#spawnError = new CuError(
        `驱动不可用（${bin}）：${e.message}\n${missingDriverMessage("驱动进程起不来")}`,
      );
      for (const { reject } of this.#pending.values()) reject(this.#spawnError);
      this.#pending.clear();
    });
    this.#proc.stderr.on("data", (d) => this.#stderr.push(d.toString()));
    this.#proc.stdout.on("data", (d) => this.#onData(d.toString()));
    this.#proc.on("exit", (code) => {
      for (const { reject } of this.#pending.values()) {
        reject(new CuError(`驱动 MCP server 退出（code=${code}）：${this.#stderr.join("").slice(-500)}`));
      }
      this.#pending.clear();
    });

    const init = await this.#request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "lumir-acceptance", version: "0" },
    });
    this.#serverInfo = init?.serverInfo ?? null;
    this.#notify("notifications/initialized", {});
  }

  #onData(chunk) {
    this.#buf += chunk;
    let idx;
    while ((idx = this.#buf.indexOf("\n")) >= 0) {
      const line = this.#buf.slice(0, idx);
      this.#buf = this.#buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // server 的裸打印不算协议帧，丢弃
      }
      const entry = this.#pending.get(msg.id);
      if (!entry) continue;
      this.#pending.delete(msg.id);
      if (msg.error) entry.reject(new CuError(`MCP 错误：${JSON.stringify(msg.error)}`));
      else entry.resolve(msg.result);
    }
  }

  #send(obj) {
    this.#proc.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  #notify(method, params) {
    this.#send({ jsonrpc: "2.0", method, params });
  }

  #request(method, params, timeoutMs = 30_000) {
    // spawn 已失败时立刻 reject：否则请求会干等到超时才报错，掩盖真实原因。
    if (this.#spawnError) return Promise.reject(this.#spawnError);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new CuError(`MCP ${method} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      this.#pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.#send({ jsonrpc: "2.0", id, method, params });
    });
  }

  /**
   * 当前驱动的标签（MCP `initialize` 的 `serverInfo.name`；驱动没报就退成中性的 `driver`）。
   * 证据与报错里的「按键注入走的是哪条通道」用它，不再硬编码任何 harness 的名字。
   */
  get driverLabel() {
    return this.#serverInfo?.name ?? "driver";
  }

  /** 调一个驱动工具；返回 { text, image, json }。工具自报 ok:false 时抛 CuError。 */
  async call(name, args = {}, { timeoutMs = 30_000 } = {}) {
    assertTargetAllowed(name, args.pid, this.#allowedPids);
    // 只在后台跑道才带 delivery：没实现该参数的驱动不会在前台路径上看到多出来的字段。
    if (this.delivery === "background" && DELIVERY_TOOLS.has(name)) args = { ...args, delivery: "background" };
    const res = await this.#request("tools/call", { name, arguments: args }, timeoutMs);
    const blocks = res?.content ?? [];
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const image = blocks.find((b) => b.type === "image")?.data ?? null;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* get_app_state 的 text 是 markdown，不是 JSON */
    }
    if (res?.isError) throw new CuError(`${name} 失败：${text.slice(0, 400)}`);
    if (json && json.ok === false) throw new CuError(`${name} 失败：${text.slice(0, 400)}`);
    return { text, image, json };
  }

  async listApps() {
    const { json } = await this.call("list_apps");
    return json?.apps ?? [];
  }

  /** AX 树 + 截图。mode: full | ax | image。
   *
   *  `disable_diff: true` **无条件**随每次请求发出（M751）：上游新版缺省回「与上一次快照的
   *  增量 diff」，只给 pid/mode 时第二次读取拿到空 diff——空 diff 与「真的没有节点」在文本上
   *  无法区分，`settle` / `waitFor` 与 `ax.*` 断言会因此在空树上静默成立或静默判红。每一次
   *  读取都要能独立断言整棵树，所以不做「第二次才补」。口径与现场见 scripts/acceptance/README.md
   *  的「`get_app_state` 的缺省是增量 diff」条；回归测试 `cu.test.mjs` 读实际发到 MCP stdio 上的
   *  `tools/call` 帧，删掉这个字段或改动既有参数都会判红。 */
  async state(pid, { mode = "full", windowId, axFilter } = {}) {
    const args = { pid, mode, disable_diff: true };
    if (windowId !== undefined) args.window_id = windowId;
    if (axFilter) args.ax_filter = axFilter;
    return this.call("get_app_state", args, { timeoutMs: 60_000 });
  }

  async pressKey(pid, keys) {
    return this.call("press_key", { pid, keys: keyDsl(keys) });
  }

  async click(pid, { index, x, y, button = "left", count }) {
    const args = { pid };
    if (index !== undefined) args.index = index;
    if (x !== undefined) {
      args.x = x;
      args.y = y;
    }
    args.button = button;
    // count 是 MCP 的顶层参数（1..3），与 index / x,y 无关。
    // 实测边界（M184，2026-09-19）：**count: 2 在 WKWebView 里合成不出 DOM 的 `dblclick`**——
    // 坐标路径与 AX 索引路径（AXPress ×2）都试过，判据取既有行为「双击文件树行 = 新建固定标签」，
    // 两条路径下都停在 1 个标签，而同一点位的单次点击证明落点是准的（.local/missions/m184/16、17）。
    // 传 count 只是如实转发 MCP 参数；要验双击类交互，先看 README「已知边界」里那条。
    if (count !== undefined) args.count = count;
    return this.call("click", args);
  }

  async typeText(pid, text, { index, clear, submit, x, y } = {}) {
    const args = { pid, text };
    if (index !== undefined) args.index = index;
    if (x !== undefined) {
      args.x = x;
      args.y = y;
    }
    if (clear) args.clear = true;
    if (submit) args.submit = true;
    return this.call("type_text", args, { timeoutMs: 60_000 });
  }

  async setValue(pid, index, value) {
    return this.call("set_value", { pid, index, value });
  }

  /** 滚动（M379 接入场景 DSL）：驱动的 scroll 四种定位方式都透传——`index`（快照节点，
   *  = 该滚动区）、`page`（整页数，正上负下）、`dx`/`dy`（行式增量，旧口径）、`x`/`y`（截图像素
   *  落点）。只传进来的字段，不补缺省值：驱动侧「没给就是没给」，补 0 会变成另一种语义。
   *
   *  自报 `ok:false`（没检测到位移 / 已到末尾）由 `call()` 一律抛 CuError——那一刻**不许当成功**
   *  静默放过：后面的「某行在视口内」类断言会对着没滚动的现场判红/假绿（REVIEW.md 「读不到当成空」条同族）。 */
  async scroll(pid, { index, page, dx, dy, x, y } = {}) {
    const args = { pid };
    for (const [k, v] of Object.entries({ index, page, dx, dy, x, y })) {
      if (v !== undefined) args[k] = v;
    }
    return this.call("scroll", args);
  }

  async performSecondaryAction(pid, index, action) {
    const { json } = await this.call("perform_secondary_action", { pid, index, action });
    return json;
  }

  async stop() {
    this.#proc?.kill("SIGKILL");
    // 等进程收尸，避免僵尸影响下一次 start
    await new Promise((r) => setTimeout(r, 100));
  }
}