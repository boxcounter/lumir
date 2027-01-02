// 读负载等待常量（唯一真源 scripts/perf/load-wait.env，gate.sh 也 source 同一文件）。
// 只认 `KEY=数字` 行与 # 注释行；缺键、重复键、非数字一律抛错——读不懂就拒跑，不回退到内置默认值
// （内置默认值就是第二份真源）。
//
// 写法收紧到「node 接受的 ⇔ bash 也按同一个值用」（评审 r2 P3-1）：
//   - 行尾 \r（CRLF）拒绝：bash source 后值带 \r，gate.sh 的 $((…)) 会报错；不先 trim，遇到即抛。
//   - 前导零拒绝：bash 把 015 当八进制（=13），node 读成 15。
//   - 两个秒数键只收正整数 [1-9][0-9]*：gate.sh 用 [ -ge ] 与 $((…)) 做整数运算，小数会让等负载循环永不超时。
//   - 阈值收 [0-9]+(.[0-9]+)?、整数部分不许前导零（gate.sh 只交给 awk 做浮点比较）。
//   - 缩进、等号两侧空白、引号、export、行尾注释照旧拒绝（bash 虽能接受其中几种，node 更严才安全）。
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

/** 逐键返回文件里的原始字面（字符串，未转数字）；同值测试据此与 bash 的输出逐字比较。 */
export function readLoadWaitRaw(file = LOAD_WAIT_FILE) {
  const out = {};
  const text = readFileSync(file, "utf8");
  for (const [i, raw] of text.split("\n").entries()) {
    const where = `${file}:${i + 1}`;
    if (raw.includes("\r")) throw new Error(`${where} 含 \\r（CRLF 行尾），bash source 后值会带 \\r：改成 LF`);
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
