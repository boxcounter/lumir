// 壳层滚动边界探针的页面侧驱动（只在验收实例的 Vite dev server 注入）。
//
// 协议（与 ime-driver / vault-open-driver 同形）：GET /__lumir-scroll-probe/request 取一条待采样
// 请求 → 调只读采集器 → POST /__lumir-scroll-probe/result 回传。驱动不写 DOM、不滚页面、不点任何
// 控件；它只把「此刻的几何」送回 Node 侧。
//
// 注入条件：vite.config.ts 在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_SCROLL_PROBE=1` 时装本
// 脚本与端点。普通 dev（1420）与生产构建都看不到它。

import { SCROLL_PROBE_CHAIN, collectScrollProbe } from "../lib/scroll-probe.mjs";

const ENDPOINT = "/__lumir-scroll-probe";
const POLL_MS = 120;

if (!globalThis.__lumirScrollProbeDriver) {
  globalThis.__lumirScrollProbeDriver = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const postReady = async () => {
    for (;;) {
      try {
        const response = await fetch(`${ENDPOINT}/ready`, { method: "POST", cache: "no-store" });
        if (response.ok) return;
      } catch {
        // dev server 尚未就绪 / 重启中：继续等
      }
      await sleep(POLL_MS);
    }
  };

  const postResult = async (id, payload) => {
    try {
      await fetch(`${ENDPOINT}/result`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, ...payload }),
        cache: "no-store",
      });
    } catch {
      // Node 侧已超时放弃或 dev server 重启：不重试，下一轮请求会再来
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
              await postResult(request.id, { sample: collectScrollProbe(SCROLL_PROBE_CHAIN) });
            } catch (error) {
              await postResult(request.id, { error: String(error?.message ?? error) });
            }
          }
        }
      } catch {
        // 端点不可达（普通 dev / 页面重载）：下一拍再试
      }
      await sleep(POLL_MS);
    }
  };

  void postReady();
  void poll();
}
