import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { closeSync, constants as fs, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const validCommit = value => typeof value === "string" && /^[0-9a-f]{8,40}$/i.test(value);
export function localRoot(cwd = process.cwd()) {
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trimEnd();
  return join(dirname(common), ".local");
}

// 以 git 主仓为信任根，逐层 lstat，不能用 recursive mkdir 跨越已有链接。
export function localDirectory(local, parts, create = false) {
  let path = local;
  for (const part of ["", ...parts]) {
    if (part) path = join(path, part);
    if (create) {
      try { mkdirSync(path, { mode: 0o700 }); }
      catch (error) { if (error.code !== "EEXIST") throw error; }
    }
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isDirectory()) throw new Error("不是本地证据目录");
  }
  return path;
}

function withFile(path, flags, action) {
  const fd = openSync(path, flags | fs.O_NOFOLLOW | fs.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("非独立普通文件");
    return action(fd);
  } finally { closeSync(fd); }
}

export function readLocal(local, parts, name) {
  try {
    const dir = localDirectory(local, parts);
    if (dir) return withFile(join(dir, name), fs.O_RDONLY, fd => readFileSync(fd, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.log(`INFO ${name} 路径异常或不可读，缺证`);
  }
  return null;
}

export function appendHistory(row, cwd) {
  if (!validCommit(row.commit)) throw new Error("commit 缺证");
  const dir = localDirectory(localRoot(cwd), ["gate"], true);
  const bytes = Buffer.from(JSON.stringify({ ...row, ts: new Date().toISOString() }) + "\n");
  withFile(join(dir, "history.jsonl"), fs.O_WRONLY | fs.O_CREAT | fs.O_APPEND, fd => {
    if (writeSync(fd, bytes) !== bytes.length) throw new Error("追加不完整");
  });
}

// gate.sh 持有开跑时的提交；写入异常只返回非零，由调用方报 INFO，不改门禁结论。
if (process.argv[1] && entryExists(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [tier, item, result, secs, commit, reused] = process.argv.slice(2);
  try {
    if (!["quick", "visual", "all"].includes(tier) || !/^[a-z][a-z0-9-]*$/.test(item)
        || !["PASS", "FAIL", "SKIP"].includes(result) || !/^\d+$/.test(secs) || !Number.isSafeInteger(Number(secs))
        || !["true", "false"].includes(reused) || (reused === "true" && result !== "PASS")) throw new Error();
    appendHistory({ tier, item, result, secs: Number(secs), commit, reused: reused === "true" });
  } catch { process.exitCode = 1; }
}
