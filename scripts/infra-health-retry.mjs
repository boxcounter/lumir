import { appendHistory } from "./infra-health-log.mjs";
import { execFileSync } from "node:child_process";

// 与 gate.sh 共用主仓日志；事件不是 gate 判定，不落 URL、错误或测试正文。
export function recordChannelRetry(attempt, testInfo, cwd = import.meta.dirname) {
  try {
    const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const row = { event: "page-channel-retry", attempt,
      commit: git("rev-parse", "--short=8", "HEAD"), testId: testInfo?.testId,
      synthetic: testInfo?.title?.startsWith("通道守卫：") ?? false };
    appendHistory(row, cwd);
  } catch {
    console.warn("INFO page-channel-retry 写入失败（不影响判定）");
  }
}
