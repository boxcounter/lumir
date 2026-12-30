// 驱动（driver）：套件的 8 个工具 → computer use 能力侧的 cua_run_code 程序 + 快照重排。
//
// 端口协议不变（stdio JSON-RPC 的 MCP server，工具名与参数与套件 lib/cu.mjs 逐字对齐）；
// 判定层、场景文件、断言零改动。所有 harness 专有细节都收在本目录里。
//
// 投递方式（change background-acceptance-lanes-dec20）：每个动作类工具接受可选的 `delivery`
//（background / foreground，缺省 foreground），回执如实带回 `delivery` 与 `verified`。驱动**不**自己
// 抢前台（不再 app.activate()）：前台投递由调度层先取得前台再调驱动，驱动只按指定方式投递并如实报告。
//
// 三条实现纪律（都有实测依据，见同目录 README）：
//   ① 快照重排走 ax-render.mjs，并用套件自己的 lib/ax.mjs 解析器对过账；
//   ② 动作类工具**不重读 AX 树**（能力侧每次显式读树都会作废上一次快照）；
//   ③ 能力侧「不自报失败」的地方（scroll 位移、元素默认动作缺失）由 shim 自验并如实报 ok:false。

import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SYNTHETIC_INDEX_BASE, renderSnapshot } from "./ax-render.mjs";
import { SYSTEM_UI_TARGETS } from "./relay-guard.mjs";
import { clampPointToWindow } from "./landing.mjs";
import { mapChord } from "./keys.mjs";
import {
  clickProgram,
  listAppsProgram,
  performActionProgram,
  pressKeyProgram,
  scrollProgram,
  setValueProgram,
  stateProgram,
  typeTextProgram,
} from "./programs.mjs";

/** 套件经驱动用到的 8 个工具（名字与参数面由套件 lib/cu.mjs 定义，这里只实现）。 */
export const TOOL_NAMES = Object.freeze([
  "list_apps",
  "get_app_state",
  "press_key",
  "click",
  "type_text",
  "set_value",
  "scroll",
  "perform_secondary_action",
]);

/** 每个工具的 program 超时：必须小于套件侧对应 MCP 请求的超时（state / type_text 60s，其余 30s）。 */
const TIMEOUT_MS = { get_app_state: 50_000, type_text: 50_000, default: 25_000 };

class ToolError extends Error {}

/** 「索引已失效且动作没发出去」——套件侧 isStaleIndexError 认这一族，允许重读重试。 */
class StaleIndexError extends Error {}

function textResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

function errorResult(message) {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** 能力侧报错里「索引失效且动作没发出去」的那一族 → 套件 isStaleIndexError 认的措辞。 */
const STALE_RE = /elementId is absent from the selected snapshot/i;

function staleIndexMessage(index, raw) {
  return (
    "AX target index " + index + " is stale: the element is absent from the current accessibility snapshot; " +
    "no action was sent. Re-read with get_app_state and retry.（驱动侧原文：" + raw + "）"
  );
}

/**
 * 能力侧的 webp 截图 → JPEG 字节（套件侧按 base64 图片块消费，交给 `sips` 解成 BMP 再逐点取色）。
 *
 * 为什么必须是 JPEG 而不是 PNG（2026-12-06 真机跑批实测的 shim 缺陷）：`sips -s format bmp` 对
 * **PNG 源**产出的 BMP 头是 124 字节的 BITMAPV5HEADER（32bpp），套件 `lib/pixel.mjs` 的 `parseBmp`
 * 只认 40 字节的 BITMAPINFOHEADER，于是像素 / 几何断言一律抛「BMP 头不是 BITMAPINFOHEADER」；
 * 对 **JPEG 源**产出的正是 40 字节 / 24bpp。质量取 95，尽量不再叠一层可感知的压缩损失。
 */
export function convertImageToJpeg({ data, mimeType }) {
  if (mimeType === "image/jpeg") return { data, mimeType };
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-dsh-driver-shot-"));
  try {
    const src = path.join(dir, "shot." + (mimeType ?? "image/webp").split("/")[1]);
    const out = path.join(dir, "shot.jpg");
    writeFileSync(src, Buffer.from(data, "base64"));
    execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "95", src, "--out", out], {
      stdio: "pipe",
    });
    return { data: readFileSync(out).toString("base64"), mimeType: "image/jpeg" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 投递方式闭集；缺省 foreground（前台由调度层先取得，驱动不自己抢）。 */
const DELIVERY_MODES = ["background", "foreground"];

function deliveryOf(tool, args) {
  const mode = args.delivery ?? "foreground";
  if (!DELIVERY_MODES.includes(mode)) {
    throw new ToolError(tool + "：delivery=" + JSON.stringify(mode) + " 不认识（background / foreground）");
  }
  return mode;
}

/**
 * 回执如实标注投递方式与是否验证过落地：`verified: true` = 驱动自己读树验过界面状态真的变了
 * （type_text 的落地自验、scroll 的位移自验）；`false` = 只能报「已发送」，生没生效要由调用方
 * （探针 / 场景断言）用界面状态判。回执里的 ok 仍沿用既有口径。
 */
function stamp(payload, delivery, verified) {
  return { ...payload, delivery, verified };
}

function parsePayload(texts, tool) {
  const text = texts.join("\n").trim();
  if (text === "") throw new ToolError(tool + "：能力侧没有返回任何文本（程序没 inspect 结果）");
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ToolError(tool + "：能力侧返回的不是 JSON：" + text.slice(0, 300));
  }
  return payload;
}

/**
 * pid 是系统界面进程时返回它在 `SYSTEM_UI_TARGETS` 里的名字，否则 null。身份按**完整可执行路径**认
 * （与转接闸口 relay-guard 同一份清单、同一把尺）：只看文件名会把 `/tmp/NotificationCenter` 也认成系统界面。
 */
export function systemUiNameOf(pid, run = execFileSync) {
  let exe;
  try {
    exe = String(run("/bin/ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf8" })).trim();
  } catch {
    return null;
  }
  for (const [name, appPath] of Object.entries(SYSTEM_UI_TARGETS)) {
    if (exe === path.join(appPath, "Contents", "MacOS", name)) return name;
  }
  return null;
}

/**
 * @param {object} deps
 * @param {(program: {code: string, description: string}, opts: {timeoutMs: number}) => Promise<{texts: string[], images: object[]}>} deps.runProgram
 * @param {(image: {data: string, mimeType?: string}) => {data: string, mimeType: string}} [deps.convertImage]
 * @param {(pid: number) => string|null} [deps.systemUiName] pid → 系统界面进程名或 null（按完整可执行路径认）
 */
export function createDriver({ runProgram, convertImage = convertImageToJpeg, systemUiName = systemUiNameOf }) {
  /** 上一次 get_app_state 的读数：动作类工具靠它定位窗口与 index。 */
  const state = { windowId: null, nodes: new Map(), lastFull: null, windowBounds: null };

  function requireWindow(tool) {
    if (state.windowId === null) {
      throw new ToolError(tool + "：还没有任何 get_app_state 读数——先读一次快照（动作要用它的窗口与 index）");
    }
    return state.windowId;
  }

  function elementIdFor(tool, index) {
    if (!Number.isInteger(index)) throw new ToolError(tool + "：index 必须是整数，收到 " + JSON.stringify(index));
    const node = state.nodes.get(index);
    if (!node) {
      // 动作**没有发出**（驱动在自己的读数里就找不到它），按套件的可重试族报。
      throw new StaleIndexError(tool + "：index=" + index + " 不在最近一次快照里（快照已变）");
    }
    if (node.kind === "synthetic") {
      throw new ToolError(
        tool + "：index=" + index + " 是驱动合成的索引——该节点（" + node.role +
          "）在能力侧不可寻址，既没有 elementId 也没有 bounds，点不了；请改点可寻址的祖先或用坐标。",
      );
    }
    return node.elementId;
  }

  function pixelToGlobal(tool, px, py) {
    const full = state.lastFull;
    if (!full) {
      throw new ToolError(
        tool + "：坐标动作需要先读一次 mode=full 的快照（拿不到窗口矩形 / 截图尺寸就换算不出落点）",
      );
    }
    return {
      x: full.bounds.x + (px * full.bounds.w) / full.shot.w,
      y: full.bounds.y + (py * full.bounds.h) / full.shot.h,
    };
  }

  function pointFor(tool, args) {
    if (args.index !== undefined) {
      const node = state.nodes.get(args.index);
      if (!node) throw new StaleIndexError(tool + "：index=" + args.index + " 不在最近一次快照里（快照已变）");
      if (!node.globalBounds) {
        throw new ToolError(tool + "：index=" + args.index + " 的节点没有 bounds，算不出落点");
      }
      const b = node.globalBounds;
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }
    if (args.x === undefined || args.y === undefined) {
      throw new ToolError(tool + "：既没有 index 也没有 {x, y}，定位不到落点");
    }
    return pixelToGlobal(tool, args.x, args.y);
  }

  async function run(tool, program) {
    try {
      return await runProgram(program, { timeoutMs: TIMEOUT_MS[tool] ?? TIMEOUT_MS.default });
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      throw new ToolError(raw);
    }
  }

  const handlers = {
    async list_apps() {
      const { texts } = await run("list_apps", listAppsProgram());
      return textResult(parsePayload(texts, "list_apps"));
    },

    async get_app_state(args) {
      const mode = args.mode ?? "full";
      if (mode !== "ax" && mode !== "full") {
        throw new ToolError(
          "get_app_state：mode=" + JSON.stringify(mode) + " 未实现（驱动只支持 ax / full；" +
            "不给未知模式回退成空树——那是最像假绿的形态）",
        );
      }
      if (args.ax_filter !== undefined) {
        throw new ToolError("get_app_state：ax_filter 未实现（套件当前无调用点；不静默忽略）");
      }
      const { texts, images } = await run(
        "get_app_state",
        stateProgram({
          pid: args.pid,
          mode,
          windowId: args.window_id ?? null,
          // 系统界面进程（通知中心面板收起时零窗口）：ax 模式下报空树，让套件的轮询继续，不当成读失败。
          systemUiName: mode === "ax" && args.window_id == null ? systemUiName(args.pid) : null,
        }),
      );
      const payload = parsePayload(texts, "get_app_state");
      const rendered = renderSnapshot({
        appName: payload.appName,
        pid: payload.pid,
        window: payload.window,
        tree: payload.tree,
        shot: payload.shot ? { w: payload.shot.width, h: payload.shot.height } : null,
        snapshotId: randomUUID(),
        screenshotId: randomUUID(),
        windowless: payload.windowless === true,
      });
      state.windowId = payload.window.windowId;
      state.nodes = rendered.nodes;
      state.windowBounds = {
        x: payload.window.bounds.x,
        y: payload.window.bounds.y,
        w: payload.window.bounds.width,
        h: payload.window.bounds.height,
      };
      if (payload.shot) {
        state.lastFull = {
          bounds: {
            x: payload.window.bounds.x,
            y: payload.window.bounds.y,
            w: payload.window.bounds.width,
            h: payload.window.bounds.height,
          },
          shot: { w: payload.shot.width, h: payload.shot.height },
        };
      }
      const content = [{ type: "text", text: rendered.text }];
      if (mode === "full") {
        const image = images[0];
        if (!image) throw new ToolError("get_app_state：mode=full 但能力侧没有返回截图（截图通道退化）");
        content.push({ type: "image", ...convertImage({ data: image.data, mimeType: image.mimeType }) });
      }
      return { content };
    },

    async press_key(args) {
      let chord;
      try {
        chord = mapChord(args.keys);
      } catch (e) {
        throw new ToolError(e instanceof Error ? e.message : String(e));
      }
      const delivery = deliveryOf("press_key", args);
      const { texts } = await run("press_key", pressKeyProgram({ pid: args.pid, key: chord.key, modifiers: chord.modifiers }));
      return textResult(stamp(parsePayload(texts, "press_key"), delivery, false));
    },

    async click(args) {
      const button = args.button ?? "left";
      if (!["left", "right", "middle"].includes(button)) {
        throw new ToolError("click：button=" + JSON.stringify(button) + " 不认识（left / right / middle）");
      }
      const count = args.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > 2) {
        throw new ToolError(
          "click：count=" + JSON.stringify(args.count) + " 不支持——能力侧只接受 1 或 2（不静默改次数）",
        );
      }
      const delivery = deliveryOf("click", args);
      const windowId = requireWindow("click");
      const program =
        args.index !== undefined
          ? clickProgram({ pid: args.pid, windowId, elementId: elementIdFor("click", args.index), button, count })
          : clickProgram({
              pid: args.pid,
              windowId,
              globalPoint: pixelToGlobal("click", args.x, args.y),
              button,
              count,
            });
      const { texts } = await run("click", program);
      return textResult(stamp(parsePayload(texts, "click"), delivery, false));
    },

    async type_text(args) {
      if (typeof args.text !== "string") throw new ToolError("type_text：text 必须是字符串");
      const delivery = deliveryOf("type_text", args);
      const windowId = requireWindow("type_text");
      // index 分支的聚焦落点（2026-12-09 扫掠，场景 50 / 100 / 866）：套件在**同一步**刚读的
      // 快照里已带 focused 与元素全局 bbox，因此这里不需要再读树。
      //   - 目标已聚焦 ⇒ 不点击（点击会清掉 ⌘A 选区，866 的现场；也省掉长文中心越窗）。
      //   - 未聚焦 ⇒ 点「元素 × 窗口可见交集」的中心（长文 AXTextArea 框高 = 文档总高，整框中
      //     心会越窗，50 / 100 的 INVALID_ARGUMENT 即此），换算与坐标分支同一套（截图 + 窗口矩形）。
      //   - 没有 bbox ⇒ 退回元素中心点击（能力侧旧行为，至少不静默丢输入）。
      const node = args.index !== undefined ? state.nodes.get(args.index) : null;
      const skipClick = node?.focused === true;
      const clamped =
        !skipClick && node?.globalBounds && state.windowBounds
          ? clampPointToWindow(node.globalBounds, state.windowBounds)
          : null;
      // 后台投递没有「用指针建立焦点」这条路（指针点击在后台不生效，见能力清单）：需要点击才能聚焦时
      // 如实拒发，不假装投递——否则落地自验之前就已把输入送进了别的焦点。
      if (delivery === "background" && ((args.index !== undefined && !skipClick) || args.x !== undefined)) {
        throw new ToolError(
          "type_text：后台投递不能用指针点击建立焦点（目标未聚焦或给了坐标）；先让目标已是 focused，或改前台投递",
        );
      }
      const program =
        args.index !== undefined
          ? typeTextProgram({
              pid: args.pid,
              windowId,
              elementId: elementIdFor("type_text", args.index),
              globalPoint: clamped,
              skipClick,
              text: args.text,
              clear: args.clear === true,
              submit: args.submit === true,
            })
          : typeTextProgram({
              pid: args.pid,
              windowId,
              globalPoint: args.x !== undefined ? pixelToGlobal("type_text", args.x, args.y) : null,
              text: args.text,
              clear: args.clear === true,
              submit: args.submit === true,
            });
      const { texts } = await run("type_text", program);
      return textResult(stamp(parsePayload(texts, "type_text"), delivery, true));
    },

    async set_value(args) {
      const delivery = deliveryOf("set_value", args);
      const windowId = requireWindow("set_value");
      const { texts } = await run(
        "set_value",
        setValueProgram({ pid: args.pid, windowId, elementId: elementIdFor("set_value", args.index), value: args.value }),
      );
      return textResult(stamp(parsePayload(texts, "set_value"), delivery, false));
    },

    async scroll(args) {
      if (args.page !== undefined) {
        throw new ToolError(
          "scroll：page（整页数）形态未实现——能力侧只有行式增量，换算成行数要猜视口高度，驱动不猜；" +
            "请改写 dy / dx（套件的滚轮兜底同样只接 dy / dx）。",
        );
      }
      const dx = args.dx ?? 0;
      const dy = args.dy ?? 0;
      if (!Number.isInteger(dx) || !Number.isInteger(dy)) {
        throw new ToolError("scroll：dx / dy 必须是整数，收到 " + JSON.stringify({ dx: args.dx, dy: args.dy }));
      }
      if (dx === 0 && dy === 0) throw new ToolError("scroll：dy 与 dx 都是 0（等于没滚）");
      const delivery = deliveryOf("scroll", args);
      const windowId = requireWindow("scroll");
      const { texts } = await run(
        "scroll",
        scrollProgram({ pid: args.pid, windowId, globalPoint: pointFor("scroll", args), dx, dy }),
      );
      return textResult(stamp(parsePayload(texts, "scroll"), delivery, true));
    },

    async perform_secondary_action(args) {
      const delivery = deliveryOf("perform_secondary_action", args);
      const windowId = requireWindow("perform_secondary_action");
      const { texts } = await run(
        "perform_secondary_action",
        performActionProgram({
          pid: args.pid,
          windowId,
          elementId: elementIdFor("perform_secondary_action", args.index),
          action: args.action,
        }),
      );
      return textResult(stamp(parsePayload(texts, "perform_secondary_action"), delivery, false));
    },
  };

  /** MCP tools/call 入口：成功回 result，失败回 isError（套件侧一律抛 CuError）。 */
  async function callTool(name, args = {}) {
    const handler = handlers[name];
    if (!handler) {
      return errorResult("未知工具 " + JSON.stringify(name) + "（驱动只实现：" + TOOL_NAMES.join(" / ") + "）");
    }
    try {
      return await handler(args);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const index = args.index ?? "?";
      // 两族都满足「索引失效 + 动作没发出去」：驱动自己的读数里没有它，或能力侧按快照拒发。
      if (e instanceof StaleIndexError || STALE_RE.test(message)) {
        return errorResult(staleIndexMessage(index, message));
      }
      // 不再加 "<tool> 失败：" 前缀——套件侧 lib/cu.mjs 的 call() 已经统一加过一遍。
      return errorResult(message);
    }
  }

  return { callTool, state };
}

/** 供单测读取合成 index 的起点（驱动不把合成 index 当 elementId 用）。 */
export { SYNTHETIC_INDEX_BASE };
