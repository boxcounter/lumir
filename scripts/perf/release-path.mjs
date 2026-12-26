// 只消费本次 cargo build 的 JSON 流。不要从目录名、时间戳或上一次运行猜测程序路径。
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const manifest = path.resolve("src-tauri/Cargo.toml");
const binaries = [];
let finished = false;
for await (const line of createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line);
  if (msg.reason === "build-finished") finished = msg.success === true;
  if (msg.reason === "compiler-artifact" && msg.manifest_path === manifest &&
      msg.target?.kind?.includes("bin") && msg.target.name === "lumir" && !msg.profile?.test) {
    binaries.push(msg.executable);
  }
}
const [bin] = binaries;
if (!finished || binaries.length !== 1 || typeof bin !== "string" || !path.isAbsolute(bin) ||
    /[\r\n]/.test(bin) || !statSync(bin).isFile()) {
  throw new Error("未从成功构建中确认唯一的 Lumir 可执行文件，停止性能测量");
}
accessSync(bin, constants.X_OK);
console.log(bin);
