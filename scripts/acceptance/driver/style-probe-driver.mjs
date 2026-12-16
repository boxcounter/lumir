// 只读样式探针的页面侧驱动（change unify-selection-focus-style-dec16）：读当前焦点元素的计算焦点框 /
// 游标行样式与 `:root[data-input-source]`，回传 runner。真机 WKWebView 的 AX 树不暴露计算样式，
// 「鼠标关闭会话浮层后会话名钮有没有焦点框」只能在页面里读 getComputedStyle。
//
// 只读：不写 DOM（期望值探针元素读完即移除，不进可访问性树）、不动焦点 / 选区 / 滚动、不点任何控件。
// 协议复用 lib/scroll-probe-server.mjs（GET /request → 采样 → POST /result；runner GET /snapshot）。
// 注入条件：vite.config.ts 在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_STYLE_PROBE=1` 时装本脚本与端点。

import { collectStyleProbe } from "../lib/style-probe.mjs";

const ENDPOINT = "/__lumir-style-probe";
const POLL_MS = 120;

if (!globalThis.__lumirStyleProbeDriver) {
  globalThis.__lumirStyleProbeDriver = true;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const post = async (path, body) => {
    try {
      return await fetch(`${ENDPOINT}${path}`, {
        method: "POST",
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      return null;
    }
  };
  const ready = async () => {
    for (;;) {
      const response = await post("/ready");
      if (response?.ok) return;
      await sleep(POLL_MS);
    }
  };
  const poll = async () => {
    for (;;) {
      try {
        const response = await fetch(`${ENDPOINT}/request`, { cache: "no-store" });
        if (response.status === 200) {
          const request = await response.json();
          if (request && typeof request.id === "string") {
            try {
              await post("/result", { id: request.id, sample: collectStyleProbe(document) });
            } catch (error) {
              await post("/result", { id: request.id, error: String(error?.message ?? error) });
            }
          }
        }
      } catch {
        // 端点不可达（页面重载）：下一拍再试
      }
      await sleep(POLL_MS);
    }
  };
  void ready();
  void poll();
}
