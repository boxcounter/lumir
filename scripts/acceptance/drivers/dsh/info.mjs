// `<bin> info`：驱动自报身份（驱动名 + 工具版本），套件据此选能力清单并做漂移门禁。
// 工具版本取自 `dsh --version`（computer use 能力随 dsh 一起发版，同一个版本号）。读不到就如实失败，
// 不编一个版本号——读不到版本的驱动在套件侧等于无清单。

import { execFileSync } from "node:child_process";

export const DRIVER_NAME = "dsh";

export function driverInfo({ bin, run = execFileSync }) {
  const out = String(run(bin, ["--version"], { encoding: "utf8", timeout: 10_000 })).trim();
  const m = /(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.]+)*)/.exec(out.split("\n")[0] ?? "");
  if (!m) throw new Error("读不到 dsh 版本：`--version` 输出 " + JSON.stringify(out.slice(0, 80)));
  return { driver: DRIVER_NAME, toolVersion: m[1] };
}
