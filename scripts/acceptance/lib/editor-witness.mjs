// runner 侧的只读编辑器文档见证探针客户端（零新依赖，Node 内置 fetch）。
//
// 端点只存在于验收实例：vite.config.ts 在 `LUMIR_ACCEPTANCE_PORT` +
// `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1` 时注入 driver 并挂 `/__lumir-acceptance-editor-witness/*`。
// 本文件不碰产品代码，也不改编辑器状态。

import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { envHome, InfraError, sleep } from "./util.mjs";

export const EDITOR_WITNESS_ENDPOINT = () =>
  `http://127.0.0.1:${process.env.LUMIR_ACCEPTANCE_PORT ?? 1430}/__lumir-acceptance-editor-witness`;

/** 输入通道的闭集合（真键盘事件 / 驱动 press_key / type_text）。`declaredRoute` 是**场景作者
 *  声明的标签**（照实登记上一步编辑动作的通道），不经过运行期与上一步 channel 的对账——
 *  命名里的 `declared` 就是这个意思，别把它读成已核验事实。写进报告仅供 FAIL 形态分诊。 */
export const EDITOR_WITNESS_ROUTES = new Set(["cgevent", "press_key", "type_text"]);

/** tag 安全字符集：tag 直接拼进报告文件名（<env>/lumir/acceptance/editor-witness/<tag>.jsonl），
 *  字母数字开头、只含字母数字 / 下划线 / 连字符；排除路径分隔符与 `..`（路径逃逸）。
 *  --check 与运行期 `validateEditorWitnessCommand` 共用这一份（REVIEW.md「同一语义两处真源」条）。 */
export const EDITOR_WITNESS_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

async function request(method, pathname, body) {
  return fetch(`${EDITOR_WITNESS_ENDPOINT()}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
}

/** 命令静态校验（driver 端同一口径的重复防线：runner 先挡，driver 再判）。 */
export function validateEditorWitnessCommand(command) {
  if (!command || typeof command !== "object") return "命令需要对象";
  if (typeof command.id !== "string" || command.id === "") return "命令需要非空 id";
  if (!EDITOR_WITNESS_TAG_RE.test(command.id))
    return "id 需要匹配安全字符集（字母数字开头，仅字母数字 / 下划线 / 连字符，禁止 / \\ . ..）";
  if (!EDITOR_WITNESS_ROUTES.has(command.declaredRoute))
    return `declaredRoute 需要是 ${[...EDITOR_WITNESS_ROUTES].map((r) => JSON.stringify(r)).join(" / ")}`;
  return null;
}

/** 等驱动注入并报到。超时是基建错误（门没开 / 脚本没注入）。 */
export async function waitEditorWitnessReady(timeoutMs = 10_000) {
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
    `编辑器文档见证探针未就绪（${timeoutMs}ms）：${last}。` +
      "驱动只在验收实例的 Vite dev server 注入——确认本次场景含 editorWitness、runner 已设 LUMIR_ACCEPTANCE_EDITOR_WITNESS=1，且 dev 端口是 LUMIR_ACCEPTANCE_PORT。",
  );
}

export async function sendEditorWitnessCommand(command) {
  const problem = validateEditorWitnessCommand(command);
  if (problem) throw new InfraError(`editorWitness 命令非法：${problem}`);
  const response = await request("POST", "/command", command);
  if (!response.ok) {
    throw new InfraError(`editorWitness 下发命令失败：HTTP ${response.status} ${await response.text().catch(() => "")}`.trim());
  }
}

export async function waitEditorWitnessReport(id, timeoutMs = 20_000) {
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
  throw new InfraError(`editorWitness 等待报告超时（${timeoutMs}ms，id=${id}）：驱动未回传（页面崩溃 / 注入缺失）。`);
}

/** 报告落到隔离 env：`<envHome>/lumir/acceptance/editor-witness/<id>.jsonl`，一行一份。 */
export async function writeEditorWitnessReport(id, report) {
  const dir = path.join(envHome(), "lumir", "acceptance", "editor-witness");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  await writeFile(file, `${JSON.stringify(report)}\n`);
  return file;
}
