// 浏览器预算只从 load-wait.env 读负载配置；缺键、重复、非法数字均拒跑。
import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./stats.mjs";

export const LOAD_WAIT_FILE = path.join(repoRoot(), "scripts/perf/load-wait.env");
export const LOAD_WAIT_KEYS = ["LOAD_AVG_THRESHOLD", "LOAD_SAMPLE_INTERVAL_SECONDS", "LOAD_WAIT_MAX_SECONDS"];

/** 每个键允许的字面形态（整行锚定）。 */
export const LOAD_WAIT_VALUE_RE = {
  LOAD_AVG_THRESHOLD: /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/,
  LOAD_SAMPLE_INTERVAL_SECONDS: /^[1-9][0-9]*$/,
  LOAD_WAIT_MAX_SECONDS: /^[1-9][0-9]*$/,
};

/** 逐键返回文件里的原始字面（字符串，未转数字）。 */
export function readLoadWaitRaw(file = LOAD_WAIT_FILE) {
  const out = {};
  const text = readFileSync(file, "utf8");
  for (const [i, raw] of text.split("\n").entries()) {
    const where = `${file}:${i + 1}`;
    if (raw.includes("\r")) throw new Error(`${where} 含 \\r（CRLF 行尾）：改成 LF`);
    if (raw === "" || raw.startsWith("#")) continue;
    const m = raw.match(/^([A-Z_]+)=([^\s]+)$/);
    if (!m) throw new Error(`${where} 不是 KEY=值（不许缩进、空白、引号、export、行尾注释）：${raw}`);
    const [, key, value] = m;
    if (!LOAD_WAIT_KEYS.includes(key)) throw new Error(`${where} 未知键 ${key}`);
    if (key in out) throw new Error(`${where} 重复键 ${key}`);
    if (!LOAD_WAIT_VALUE_RE[key].test(value)) {
      throw new Error(`${where} ${key} 的值 ${value} 不合写法（${LOAD_WAIT_VALUE_RE[key]}；秒数只收正整数，不许前导零）`);
    }
    out[key] = value;
  }
  for (const key of LOAD_WAIT_KEYS) {
    if (!(key in out)) throw new Error(`${file} 缺键 ${key}`);
  }
  return out;
}

export function readLoadWait(file = LOAD_WAIT_FILE) {
  return Object.fromEntries(Object.entries(readLoadWaitRaw(file)).map(([k, v]) => [k, Number(v)]));
}
