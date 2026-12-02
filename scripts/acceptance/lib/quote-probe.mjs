// 验收 runner 侧的「消息摘录片段跳回」只读几何探针 HTTP 客户端（change
// fix-message-quote-fragment-dec02）。零新依赖，Node 内置 fetch。
//
// 端点只存在于验收实例：vite.config.ts 在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_QUOTE_PROBE=1`
// 时注入 driver 并挂 `/__lumir-acceptance-quote/*`。本文件不碰产品代码，也不改页面状态。

import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { envHome, InfraError, sleep } from "./util.mjs";

export const QUOTE_ENDPOINT = () =>
  `http://127.0.0.1:${process.env.LUMIR_ACCEPTANCE_PORT ?? 1430}/__lumir-acceptance-quote`;

async function request(method, pathname, body) {
  return fetch(`${QUOTE_ENDPOINT()}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
}

/** 命令静态校验（driver 端同一口径的重复防线：runner 先挡，driver 再判）。 */
export function validateQuoteCommand(command) {
  if (!command || typeof command !== "object") return "命令需要对象";
  if (typeof command.id !== "string" || command.id === "") return "命令需要非空 id";
  if (!Number.isInteger(command.cardIndex) || command.cardIndex < -1) return "cardIndex 需要 ≥ -1 的整数";
  return null;
}

/** 等驱动注入并报到。超时是基建错误（门没开 / 脚本没注入）。 */
export async function waitQuoteReady(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await request("GET", "/ready");
      if (response.ok) {
        const payload = await response.json();
        if (payload?.ready === true) return;
        last = JSON.stringify(payload);
      } else {
        last = `HTTP ${response.status}`;
      }
    } catch (error) {
      last = String(error?.message ?? error);
    }
    await sleep(150);
  }
  throw new InfraError(
    `消息摘录几何探针未就绪（${timeoutMs}ms）：${last}。` +
      "驱动只在验收实例的 Vite dev server 注入——确认本次场景含 quoteProbe、runner 已设 LUMIR_ACCEPTANCE_QUOTE_PROBE=1，且 dev 端口是 LUMIR_ACCEPTANCE_PORT。",
  );
}

export async function sendQuoteCommand(command) {
  const problem = validateQuoteCommand(command);
  if (problem) throw new InfraError(`quoteProbe 命令非法：${problem}`);
  const response = await request("POST", "/command", command);
  if (!response.ok) {
    throw new InfraError(`quoteProbe 下发命令失败：HTTP ${response.status} ${await response.text().catch(() => "")}`.trim());
  }
}

export async function waitQuoteReport(id, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await request("GET", `/report?id=${encodeURIComponent(id)}`);
      if (response.ok) return await response.json();
    } catch {
      // driver 尚未 post / 页面重载：继续等
    }
    await sleep(150);
  }
  throw new InfraError(`quoteProbe 等待报告超时（${timeoutMs}ms，id=${id}）：驱动未回传（页面崩溃 / 注入缺失）。`);
}

/** 报告落到隔离 env：`<envHome>/lumir/acceptance/quote/<id>.jsonl`，一行一份。 */
export async function writeQuoteReport(id, report) {
  const dir = path.join(envHome(), "lumir", "acceptance", "quote");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  await writeFile(file, `${JSON.stringify(report)}\n`);
  return file;
}
