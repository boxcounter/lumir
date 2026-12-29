// 转接驱动的执行器侧运行核：驱动自己的动作程序（programs.mjs）照旧在本进程里跑，其中对
// cua / app / window 的每次方法调用经套接字转成一次 `call`，交给会话里的接收端（relay-host.mjs）
// 在真实对象上执行。
//
// 为什么不把程序代码发给会话执行：会话运行时禁止从字符串生成代码（`new Function` 不可用）；
// 而且会话只该开放原语操作，不该执行外部代码。程序本身是仓库里的驱动代码，在普通 Node 进程里跑。
//
// 远端对象：接收端把应用 / 窗口对象编码成 { $ref, props }，这里还原成同形的代理对象——
// 方法调用转发、属性（appHandle / windowId）直读；其余返回值按 JSON 原样。

import path from "node:path";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const MIME_BY_EXT = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

function mimeOf(file) {
  return MIME_BY_EXT[path.extname(file).toLowerCase()] ?? "image/png";
}

function isImageLike(value) {
  return value !== null && typeof value === "object" && typeof value.path === "string" && typeof value.width === "number";
}

/**
 * 远端对象代理。
 *
 * @param {(request: object) => Promise<any>} call 发一条 `call` 给接收端；接收端报错时以同名同文的 Error 拒绝
 */
export function createRemote({ call }) {
  const decode = (value) => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(decode);
    if (typeof value.$ref === "string") return remoteObject(value.$ref, value.props ?? {});
    return value;
  };
  const remoteObject = (ref, props = {}) =>
    new Proxy(
      { $ref: ref, ...props },
      {
        get(target, prop) {
          if (typeof prop === "symbol" || prop === "then" || prop === "toJSON" || prop === "constructor") return undefined;
          if (prop in target) return target[prop];
          return (...args) => call({ kind: "call", target: ref, method: prop, args }).then((reply) => decode(reply.value));
        },
      },
    );
  return { cua: remoteObject("cua"), decode };
}

/**
 * 在本进程跑一条驱动程序，cua 换成远端代理；收集 inspect 的文本与截图。
 *
 * @param {object} deps
 * @param {(request: object) => Promise<any>} deps.call
 * @param {string} deps.code 驱动程序源码
 * @param {string} [deps.description]
 * @param {number} deps.timeoutMs 程序上限（驱动按工具给）
 * @param {(file: string) => Promise<Uint8Array>} deps.readFile 读截图文件（与接收端同机）
 */
export async function runProgramRemotely({ call, code, description, timeoutMs, readFile }) {
  // 超时之后这条程序再发出的调用一律本地拒绝：驱动已判失败并进入下一步，迟到的点击 / 按键 / 打字
  // 会与下一步的调用交错（独立评审 P1）。超时瞬间已在途的那一次调用由接收端串行执行完，
  // 不会与下一条程序的调用交错。
  let aborted = false;
  const guardedCall = (request) =>
    aborted ? Promise.reject(new Error("转接驱动：程序已超时，不再接受调用")) : call(request);
  const { cua: remoteCua } = createRemote({ call: guardedCall });
  const texts = [];
  const shots = [];
  const inspectShim = (...values) => {
    for (const value of values) {
      if (typeof value === "string") texts.push(value);
      else if (isImageLike(value)) shots.push(value);
      else texts.push(String(value));
    }
  };
  const program = new AsyncFunction("cua", "inspect", code)(remoteCua, inspectShim);
  // 超时先赢时，程序自己的拒绝要有人接，否则变成 unhandled rejection。
  program.catch(() => {});
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => {
        aborted = true;
        reject(new Error(`转接驱动：程序超时（${timeoutMs}ms）：${description || "(无描述)"}`));
      },
      timeoutMs,
    );
  });
  try {
    await Promise.race([program, timeout]);
  } finally {
    clearTimeout(timer);
  }
  const images = [];
  for (const shot of shots) {
    const bytes = await readFile(shot.path);
    images.push({ type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: mimeOf(shot.path) });
  }
  return { texts, images };
}
