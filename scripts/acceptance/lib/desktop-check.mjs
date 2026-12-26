// 只用于支持系统元数据读取的外部驱动入口。会话入口只使用宿主报告，不走此通道。
import { execFileSync } from "node:child_process";
import { InfraError } from "./util.mjs";

function registry(args) {
  try {
    return execFileSync("/usr/sbin/ioreg", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 3000 });
  } catch {
    throw new InfraError("无法读取桌面状态，不执行原生操作");
  }
}

export function assertDesktopUnlocked(read = registry) {
  const root = read(["-n", "Root", "-d1"]);
  const values = [...root.matchAll(/"IOConsoleLocked"\s*=\s*(Yes|No)\b/g)];
  if (values.length !== 1 || values[0][1] !== "No") {
    throw new InfraError("桌面锁定或状态不明确：停止界面操作，保留现场，继续非桌面工作");
  }
}

// 保存期间也检查是否有新输入。只比较系统空闲计数，不采集按键内容或窗口信息。
export function pauseActivityGuard({ read = registry, now = () => performance.now() } = {}) {
  let firstCheck;
  return () => {
    assertDesktopUnlocked(read);
    const stamp = now();
    const values = [...read(["-c", "IOHIDSystem", "-r", "-d1"]).matchAll(/"HIDIdleTime"\s*=\s*(\d+)\b/g)];
    const idleMs = Math.min(...values.map(m => Number(m[1]) / 1e6));
    if (!Number.isFinite(idleMs) || idleMs < 1000 || (firstCheck !== undefined && idleMs < stamp - firstCheck)) {
      throw new InfraError("检测到用户活动或无法确认输入空闲，停止安装版操作");
    }
    firstCheck ??= stamp;
  };
}
