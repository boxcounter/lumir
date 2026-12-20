// stdio JSON-RPC 的 MCP server 外壳：initialize / notifications/initialized / tools/list / tools/call。
//
// 协议面与套件 lib/cu.mjs 的客户端逐字对齐（行分隔 JSON-RPC、2024-11-05）；工具实现全在 driver.mjs。

import { createInterface } from "node:readline";

import { TOOL_NAMES, createDriver } from "./driver.mjs";

const TOOL_SCHEMAS = {
  list_apps: { type: "object", properties: {} },
  get_app_state: {
    type: "object",
    properties: {
      pid: { type: "number" },
      mode: { type: "string", enum: ["ax", "full"] },
      window_id: { type: "number" },
      disable_diff: { type: "boolean" },
    },
    required: ["pid"],
  },
  press_key: {
    type: "object",
    properties: { pid: { type: "number" }, keys: { type: "string" }, delivery: { type: "string", enum: ["background", "foreground"] } },
    required: ["pid", "keys"],
  },
  click: {
    type: "object",
    properties: {
      pid: { type: "number" },
      index: { type: "number" },
      x: { type: "number" },
      y: { type: "number" },
      button: { type: "string", enum: ["left", "right", "middle"] },
      count: { type: "number", enum: [1, 2] },
      delivery: { type: "string", enum: ["background", "foreground"] },
    },
    required: ["pid"],
  },
  type_text: {
    type: "object",
    properties: {
      pid: { type: "number" },
      text: { type: "string" },
      index: { type: "number" },
      x: { type: "number" },
      y: { type: "number" },
      clear: { type: "boolean" },
      submit: { type: "boolean" },
      delivery: { type: "string", enum: ["background", "foreground"] },
    },
    required: ["pid", "text"],
  },
  set_value: {
    type: "object",
    properties: { pid: { type: "number" }, index: { type: "number" }, value: {}, delivery: { type: "string", enum: ["background", "foreground"] } },
    required: ["pid", "index", "value"],
  },
  scroll: {
    type: "object",
    properties: {
      pid: { type: "number" },
      index: { type: "number" },
      x: { type: "number" },
      y: { type: "number" },
      dx: { type: "number" },
      dy: { type: "number" },
      page: { type: "number" },
      delivery: { type: "string", enum: ["background", "foreground"] },
    },
    required: ["pid"],
  },
  perform_secondary_action: {
    type: "object",
    properties: { pid: { type: "number" }, index: { type: "number" }, action: { type: "string" }, delivery: { type: "string", enum: ["background", "foreground"] } },
    required: ["pid", "index", "action"],
  },
};

/**
 * 起一个 MCP server。
 *
 * @param {object} deps
 * @param {NodeJS.ReadableStream} deps.input
 * @param {NodeJS.WritableStream} deps.output
 * @param {(program: object, opts: object) => Promise<object>} deps.runProgram
 * @param {(image: object) => object} [deps.convertImage]
 */
export function serve({ input, output, runProgram, convertImage }) {
  const driver = createDriver({ runProgram, convertImage });
  const write = (obj) => output.write(JSON.stringify(obj) + "\n");
  const rl = createInterface({ input });

  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return; // 非协议帧，丢弃（与套件侧客户端同口径）
    }
    if (msg.id === undefined) return; // 通知不回应答
    void handle(msg).catch((e) => {
      write({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32603, message: e instanceof Error ? e.message : String(e) },
      });
    });
  });

  async function handle(msg) {
    if (msg.method === "initialize") {
      write({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "lumir-acceptance-dsh-driver", version: "0" },
        },
      });
      return;
    }
    if (msg.method === "tools/list") {
      write({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          tools: TOOL_NAMES.map((name) => ({
            name,
            description: "lumir acceptance driver tool: " + name,
            inputSchema: TOOL_SCHEMAS[name],
          })),
        },
      });
      return;
    }
    if (msg.method === "tools/call") {
      const result = await driver.callTool(msg.params?.name, msg.params?.arguments ?? {});
      write({ jsonrpc: "2.0", id: msg.id, result });
      return;
    }
    write({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "未知方法 " + msg.method } });
  }

  return {
    close() {
      rl.close();
    },
    driver,
  };
}
