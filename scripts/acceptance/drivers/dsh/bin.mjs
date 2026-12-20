#!/usr/bin/env node
// 驱动可执行入口：<bin> mcp —— 起一个 stdio JSON-RPC 的 MCP server，
// 内部把套件的 8 个工具翻译成 computer use 能力侧（dsh --profile cua-mcp）的 cua_run_code 程序。
//
// 环境变量（DSH 专有细节，canonical 居所在 docs/process/harness/dsh.md）：
//   LUMIR_DSH_BIN               dsh 可执行文件（缺省：PATH 上的 dsh，其次 app 包内路径）
//   LUMIR_DSH_HOME              Harness home（缺省：临时目录；MUST NOT 写 ~/.dsh）
//   LUMIR_DSH_WORKSPACE         程序工作目录（缺省：临时目录）
//   LUMIR_DSH_PERMISSION_MODE   服务端沙箱档位（缺省 danger-full-access：无人值守不能被 approval 卡住）

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { DshClient } from "./dsh-client.mjs";
import { driverInfo } from "./info.mjs";
import { serve } from "./server.mjs";

const PROFILE_MANIFEST = {
  name: "dsh-profile-cua-mcp",
  private: true,
  dependencies: {},
  dsh: { profile: { bundles: ["@deepseek-ai/dsh-cua-mcp"] } },
};

const BUNDLED_DSH = "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh";

function resolveDshBin(env) {
  if (env.LUMIR_DSH_BIN) return env.LUMIR_DSH_BIN;
  for (const dir of (env.PATH ?? "").split(":")) {
    if (!dir) continue;
    const candidate = path.join(dir, "dsh");
    if (existsSync(candidate)) return candidate;
  }
  if (existsSync(BUNDLED_DSH)) return BUNDLED_DSH;
  throw new Error(
    "找不到 dsh 可执行文件：设 LUMIR_DSH_BIN=<路径>，或把 dsh 放进 PATH" +
      "（computer use 能力入口见 docs/process/harness/dsh.md）",
  );
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] !== "mcp" && argv[0] !== "info") {
    process.stderr.write("用法：" + process.argv[1] + " mcp（stdio JSON-RPC 的 MCP server）| info（驱动名与工具版本）\n");
    process.exit(2);
  }
  const env = process.env;
  const bin = resolveDshBin(env);
  if (argv[0] === "info") {
    process.stdout.write(JSON.stringify(driverInfo({ bin })) + "\n");
    process.exit(0);
  }
  const owned = [];
  const home = env.LUMIR_DSH_HOME ?? mkdtempSync(path.join(tmpdir(), "lumir-dsh-home-"));
  const workspace = env.LUMIR_DSH_WORKSPACE ?? mkdtempSync(path.join(tmpdir(), "lumir-dsh-ws-"));
  if (!env.LUMIR_DSH_HOME) owned.push(home);
  if (!env.LUMIR_DSH_WORKSPACE) owned.push(workspace);
  mkdirSync(path.join(home, "profiles", "cua-mcp"), { recursive: true });
  mkdirSync(workspace, { recursive: true });
  writeFileSync(
    path.join(home, "profiles", "cua-mcp", "package.json"),
    JSON.stringify(PROFILE_MANIFEST, null, 2) + "\n",
  );

  const client = await DshClient.start({
    bin,
    args: ["--profile", "cua-mcp"],
    env: {
      ...env,
      DSH_HOME: home,
      DSH_CUA_CONSENT: "allow",
      DSH_CUA_WORKSPACE: workspace,
      DSH_PERMISSION_MODE: env.LUMIR_DSH_PERMISSION_MODE ?? "danger-full-access",
    },
  });

  const server = serve({
    input: process.stdin,
    output: process.stdout,
    runProgram: (program, opts) => client.runProgram(program, opts),
  });

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    server.close();
    await client.stop().catch(() => {});
    for (const dir of owned) rmSync(dir, { recursive: true, force: true });
    process.exit(0);
  };
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  process.stderr.write("驱动启动失败：" + (e instanceof Error ? e.message : String(e)) + "\n");
  process.exit(2);
});
