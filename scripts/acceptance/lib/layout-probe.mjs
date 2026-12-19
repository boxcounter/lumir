// runner 侧的只读布局探针 HTTP 客户端（零新依赖，Node 内置 fetch）。
//
// 端点只存在于验收实例：vite.config.ts 在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_LAYOUT=1`
// 时注入 driver 并挂 `/__lumir-acceptance-layout/*`。本文件不碰产品代码，也不改编辑器状态。

import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { envHome, InfraError, sleep } from "./util.mjs";

export const LAYOUT_ENDPOINT = () =>
  `http://127.0.0.1:${process.env.LUMIR_ACCEPTANCE_PORT ?? 1430}/__lumir-acceptance-layout`;

async function request(method, pathname, body) {
  return fetch(`${LAYOUT_ENDPOINT()}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
}

/** 命令静态校验（driver 端同一口径的重复防线：runner 先挡，driver 再判）。 */
export function validateLayoutCommand(command) {
  if (!command || typeof command !== "object") return "命令需要对象";
  if (typeof command.id !== "string" || command.id === "") return "命令需要非空 id";
  if (!Number.isInteger(command.line) || command.line < 1) return "line 需要正整数";
  if (command.indent !== undefined) {
    const indent = command.indent;
    if (!indent || typeof indent !== "object") return "indent 需要对象 { markerLine, k, bodyUnits }";
    for (const key of Object.keys(indent)) if (!["markerLine", "k", "bodyUnits"].includes(key)) return `indent.${key} 未知键（允许：markerLine / k / bodyUnits）`;
    if (!Number.isInteger(indent.markerLine) || indent.markerLine < 1) return "indent.markerLine 需要正整数";
    if (!Number.isInteger(indent.k) || indent.k < 1) return "indent.k 需要正整数";
    if (typeof indent.bodyUnits !== "number" || !(indent.bodyUnits > 0)) return "indent.bodyUnits 需要正数";
  }
  // 容器链行的列带读数（change show-quote-leading-whitespace-dec13）：{ markerLine?, bar?, band?, extra? }（项里的引用行 / lazy 行），
  // 或 { markerLine, quoteList: true, k, bodyUnits }（引用里的项内段落行）。
  if (command.container !== undefined) {
    const c = command.container;
    if (!c || typeof c !== "object") return "container 需要对象";
    for (const key of Object.keys(c)) if (!["markerLine", "bar", "band", "extra", "quoteList", "k", "bodyUnits"].includes(key)) return `container.${key} 未知键（允许：markerLine / bar / band / extra / quoteList / k / bodyUnits）`;
    if (c.markerLine !== undefined && (!Number.isInteger(c.markerLine) || c.markerLine < 1)) return "container.markerLine 需要正整数";
    if ((c.bar || c.band || c.quoteList) && c.markerLine === undefined) return "container.bar / band / quoteList 需要 markerLine";
    if (c.extra !== undefined && (!Number.isInteger(c.extra) || c.extra < 0)) return "container.extra 需要非负整数";
    if (c.quoteList && (!Number.isInteger(c.k) || c.k < 1 || typeof c.bodyUnits !== "number" || !(c.bodyUnits > 0))) return "container.quoteList 需要 k（正整数）与 bodyUnits（正数）";
  }
  // 空白字符标记读数（change blank-line-whitespace-markers-dec19）：wsMarks: true 才在报告里带
  // ws_count / ws_in_line / ws_space / ws_tab / ws_sequence / ws_glyphs / ws_color / ws_rects 只读读数。
  if (command.wsMarks !== undefined && command.wsMarks !== true) return "wsMarks 只能为 true";
  if (command.reveal !== undefined) {
    const r = command.reveal;
    if (!r || typeof r !== "object") return "reveal 需要对象 { anchor, widgets?, save?, against? }";
    for (const key of Object.keys(r)) if (!["anchor", "widgets", "save", "against"].includes(key)) return `reveal.${key} 未知键（允许：anchor / widgets / save / against）`;
    if (typeof r.anchor !== "string" || r.anchor === "") return "reveal.anchor 需要非空字符串";
    if (r.widgets !== undefined && (!Array.isArray(r.widgets) || r.widgets.some((s) => typeof s !== "string" || s === ""))) return "reveal.widgets 需要非空字符串数组（CSS 选择器）";
    for (const key of ["save", "against"]) if (r[key] !== undefined && (typeof r[key] !== "string" || r[key] === "")) return `reveal.${key} 需要非空字符串`;
  }
  return null;
}

/** 等驱动注入并报到。超时是基建错误（门没开 / 脚本没注入）。 */
export async function waitLayoutReady(timeoutMs = 10_000) {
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
    `布局探针未就绪（${timeoutMs}ms）：${last}。` +
      "驱动只在验收实例的 Vite dev server 注入——确认本次场景含 layoutProbe、runner 已设 LUMIR_ACCEPTANCE_LAYOUT=1，且 dev 端口是 LUMIR_ACCEPTANCE_PORT。",
  );
}

export async function sendLayoutCommand(command) {
  const problem = validateLayoutCommand(command);
  if (problem) throw new InfraError(`layoutProbe 命令非法：${problem}`);
  const response = await request("POST", "/command", command);
  if (!response.ok) {
    throw new InfraError(`layoutProbe 下发命令失败：HTTP ${response.status} ${await response.text().catch(() => "")}`.trim());
  }
}

export async function waitLayoutReport(id, timeoutMs = 20_000) {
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
  throw new InfraError(`layoutProbe 等待报告超时（${timeoutMs}ms，id=${id}）：驱动未回传（页面崩溃 / 注入缺失）。`);
}

/** 报告落到隔离 env：`<envHome>/lumir/acceptance/layout/<id>.jsonl`，一行一份。 */
export async function writeLayoutReport(id, report) {
  const dir = path.join(envHome(), "lumir", "acceptance", "layout");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  await writeFile(file, `${JSON.stringify(report)}\n`);
  return file;
}
