import { webkit } from "@playwright/test";
import { existsSync } from "node:fs";

export const REAL_WEBKIT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

// 本地装了 Playwright 的 webkit 构建才挂这个 project；缺构建时打一行日志明示未执行，不静默少跑。
function webkitBuildPresent(): boolean {
  try {
    return existsSync(webkit.executablePath());
  } catch {
    return false;
  }
}

export const webkitRealuaPresent = webkitBuildPresent();
