// `<bin> info`：驱动自报身份（驱动名 + 工具版本），套件据此选能力清单并做漂移门禁。
// 工具版本取自 `dsh --version`（computer use 能力随 dsh 一起发版，同一个版本号）。读不到就如实失败，
// 不编一个版本号——读不到版本的驱动在套件侧等于无清单。

import { execFileSync } from "node:child_process";

export const DRIVER_NAME = "dsh";

/**
 * 驱动自己上报的投递面：8 个工具能投递哪些能力类，没有的能力类给原因（原因文本由驱动提供，
 * 套件主干不替驱动写事实）。变更这里就是变更驱动的能力口径，随版本一起提交。
 */
export const SURFACES = Object.freeze(["keyboard", "press", "set-value", "pointer-click", "scroll"]);
export const NO_SURFACE_REASONS = Object.freeze({
  "text-locate": "DSH 驱动的 8 个工具里没有选区 / 光标定位工具（手工读数：直接写选区后台无效）",
  "pointer-drag": "DSH 驱动的 8 个工具里没有拖拽工具（套件的拖拽走自带的系统级通道，与清单无关）",
  ime: "DSH 驱动没有输入法投递面",
});

export function driverInfo({ bin, run = execFileSync }) {
  const out = String(run(bin, ["--version"], { encoding: "utf8", timeout: 10_000 })).trim();
  const m = /(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.]+)*)/.exec(out.split("\n")[0] ?? "");
  if (!m) throw new Error("读不到 dsh 版本：`--version` 输出 " + JSON.stringify(out.slice(0, 80)));
  return { driver: DRIVER_NAME, toolVersion: m[1], surfaces: [...SURFACES], noSurfaceReasons: { ...NO_SURFACE_REASONS } };
}
