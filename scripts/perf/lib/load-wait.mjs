// 读负载等待常量（唯一真源 scripts/perf/load-wait.env，gate.sh 也 source 同一文件）。
// 只认 `KEY=数字` 行与 # 注释行；缺键、重复键、非数字一律抛错——读不懂就拒跑，不回退到内置默认值
// （内置默认值就是第二份真源）。
import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./stats.mjs";

export const LOAD_WAIT_FILE = path.join(repoRoot(), "scripts/perf/load-wait.env");
export const LOAD_WAIT_KEYS = ["LOAD_AVG_THRESHOLD", "LOAD_SAMPLE_INTERVAL_SECONDS", "LOAD_WAIT_MAX_SECONDS"];

export function readLoadWait(file = LOAD_WAIT_FILE) {
  const out = {};
  for (const [i, raw] of readFileSync(file, "utf8").split("\n").entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = line.match(/^([A-Z_]+)=([0-9]+(?:\.[0-9]+)?)$/);
    if (!m) throw new Error(`${file}:${i + 1} 不是 KEY=数字：${raw}`);
    if (!LOAD_WAIT_KEYS.includes(m[1])) throw new Error(`${file}:${i + 1} 未知键 ${m[1]}`);
    if (m[1] in out) throw new Error(`${file}:${i + 1} 重复键 ${m[1]}`);
    out[m[1]] = Number(m[2]);
  }
  for (const key of LOAD_WAIT_KEYS) {
    if (!(key in out)) throw new Error(`${file} 缺键 ${key}`);
  }
  return out;
}
