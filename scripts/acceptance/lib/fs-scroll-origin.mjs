// 全屏滚动原点探针的 Node 侧 HTTP 客户端（change fix-fullscreen-scroll-origin-dec11）。
// 复用既有的 /__lumir-scroll-probe 端点（vite.config.ts 在 LUMIR_ACCEPTANCE_SCROLL_PROBE=1 时挂载，
// 驱动脚本由 scroll-probe-driver.mjs 注入），只读全屏滚动壳的 scrollLeft / scrollTop。

import { InfraError, sleep } from "./util.mjs";

const ENDPOINT = () =>
  `http://127.0.0.1:${process.env.LUMIR_ACCEPTANCE_PORT ?? 1430}/__lumir-scroll-probe`;

export async function waitFsScrollReady(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${ENDPOINT()}/ready`, { cache: "no-store" });
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ready === true) return;
        last = JSON.stringify(payload);
      } else last = `HTTP ${res.status}`;
    } catch (error) {
      last = String(error?.message ?? error);
    }
    await sleep(150);
  }
  throw new InfraError(`滚动探针未就绪（${timeoutMs}ms）：${last}。确认场景含 do=fsScrollOrigin、runner 已设 LUMIR_ACCEPTANCE_SCROLL_PROBE=1。`);
}

/** 取一份 snapshot（GET /snapshot 挂起直到页面回传，或超时）。返回 { sample }。 */
export async function takeFsScrollSnapshot(timeoutMs = 20_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${ENDPOINT()}/snapshot`, { cache: "no-store", signal: controller.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new InfraError(`滚动探针 snapshot 失败：HTTP ${res.status} ${body}`.trim());
    }
    return await res.json();
  } catch (error) {
    if (error?.name === "AbortError") throw new InfraError(`滚动探针 snapshot 超时（${timeoutMs}ms）`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
