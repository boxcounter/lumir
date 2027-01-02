import { appendFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";

// 与 gate.sh 共用主仓日志；事件不是 gate 判定，不落 URL、错误或测试正文。
export function recordChannelRetry(attempt, testInfo, cwd = import.meta.dirname) {
  try {
    const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const root = dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
    const dir = join(root, ".local/gate");
    const row = { ts: new Date().toISOString(), event: "page-channel-retry", attempt,
      commit: git("rev-parse", "--short=8", "HEAD"), testId: testInfo?.testId,
      synthetic: testInfo?.title?.startsWith("通道守卫：") ?? false };
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "history.jsonl"), JSON.stringify(row) + "\n");
  } catch {
    console.warn("INFO page-channel-retry 写入失败（不影响判定）");
  }
}
