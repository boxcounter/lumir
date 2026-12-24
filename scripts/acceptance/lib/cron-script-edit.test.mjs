// 脚本任务验收的套件侧闸门自测（change add-cron-script-executor-dec22 §7.1）：
// 手改配置只能动白名单字段、授权记录不可由场景预置 / 伪造、每场景清掉上一场景的授权记录。
// 全程只写临时目录，不起 app、不碰真实配置。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-cron-script-edit-test-"));
process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(root, "results", "run");
const envDir = path.join(root, "results", "env", "lumir");
fs.mkdirSync(envDir, { recursive: true });

const { applyCronTaskEdit, CRON_TASK_SET_FIELDS } = await import("./execute.mjs");
const { resetCronScriptApprovals } = await import("./app.mjs");
const { envRelPath, CRON_APPROVALS_FILE } = await import("./util.mjs");

const writeConfig = (tasks) =>
  fs.writeFileSync(path.join(envDir, "config.json"), JSON.stringify({ cron: { tasks } }, null, 2));
const readTasks = () => JSON.parse(fs.readFileSync(path.join(envDir, "config.json"), "utf8")).cron.tasks;

test("cronTaskEdit.set 改白名单字段，其余任务与字段逐字不变", async () => {
  writeConfig([
    { id: "a", write_dirs: ["logs"], net_hosts: [], interpreter: "bash" },
    { id: "b", write_dirs: ["x"], net_hosts: [] },
  ]);
  await applyCronTaskEdit({ id: "a", set: { net_hosts: ["x.invalid"] } });
  assert.deepEqual(readTasks(), [
    { id: "a", write_dirs: ["logs"], net_hosts: ["x.invalid"], interpreter: "bash" },
    { id: "b", write_dirs: ["x"], net_hosts: [] },
  ]);
});

test("cronTaskEdit.set 拒绝授权类 / 未知字段（反向必红：伪造指纹的写法必须抛错且文件不变）", async () => {
  writeConfig([{ id: "a", net_hosts: [] }]);
  const before = fs.readFileSync(path.join(envDir, "config.json"), "utf8");
  for (const key of ["script_sha256", "script_body", "approved", "script", "executor"]) {
    assert.ok(!CRON_TASK_SET_FIELDS.includes(key), key);
    await assert.rejects(applyCronTaskEdit({ id: "a", set: { [key]: "x" } }), /拒绝字段/);
  }
  assert.equal(fs.readFileSync(path.join(envDir, "config.json"), "utf8"), before);
  await assert.rejects(applyCronTaskEdit({ id: "nope", set: { net_hosts: [] } }), /没有任务/);
});

test("cronTaskEdit.drop 仍可删任务（既有形态不变）", async () => {
  writeConfig([{ id: "a" }, { id: "b" }]);
  await applyCronTaskEdit({ drop: "a" });
  assert.deepEqual(readTasks(), [{ id: "b" }]);
});

test("授权记录不可由套件写盘动作触碰（envWrite / mockFill / seed.envFiles / envChmod 共用判定点）", () => {
  for (const rel of [CRON_APPROVALS_FILE, `sub/${CRON_APPROVALS_FILE}`]) {
    assert.throws(() => envRelPath(rel, "do=envWrite"), /拒绝触碰/);
  }
  // 宿主原子落盘的临时路径（目录形态）可用来制造「收窄持久化失败」，不是授权记录本身。
  assert.equal(envRelPath(`${CRON_APPROVALS_FILE}.tmp/hold`, "do=envWrite"), `${CRON_APPROVALS_FILE}.tmp/hold`);
});

test("每场景清掉上一场景的授权记录与残留临时路径（同 id 任务不继承旧批准）", async () => {
  const file = path.join(envDir, CRON_APPROVALS_FILE);
  fs.writeFileSync(file, "{}");
  fs.mkdirSync(`${file}.tmp`, { recursive: true });
  fs.writeFileSync(path.join(`${file}.tmp`, "hold"), "x");
  await resetCronScriptApprovals();
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
});
