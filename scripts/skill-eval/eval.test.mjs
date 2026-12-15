import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { globToRegex, newRunDir, prepareConfigCopy, nextMeta } from "./eval.mjs";

test("globToRegex：* 单段、** 跨段、点按字面", () => {
  const api = new RegExp(globToRegex("harness.providers.*.api_key"));
  assert.ok(api.test("harness.providers.deepseek.api_key"));
  assert.ok(!api.test("harness.providers.deepseek.model"));
  assert.ok(!api.test("harnessXprovidersXdeepseekXapi_key"));
  const review = new RegExp(globToRegex("harness.review.**"));
  assert.ok(review.test("harness.review.model"));
  assert.ok(!review.test("harness.review"));
});

test("prepareConfigCopy：去掉 cron.tasks、last_vault 改指合成 vault、权限 0600、不动原件", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "se-test-"));
  const src = path.join(dir, "src.json");
  fs.writeFileSync(src, JSON.stringify({ last_vault: "/real/vault", cron: { tasks: [{ id: "x" }] }, harness: { provider: "p", providers: { p: { api_key: "KEY-P" }, q: { api_key: "KEY-Q" } }, web_access: { tavily: { api_key: "KEY-T" } } } }));
  const before = fs.readFileSync(src, "utf8");
  const copy = prepareConfigCopy(src, path.join(dir, "copy.json"), "/synthetic");
  const cfg = JSON.parse(fs.readFileSync(copy, "utf8"));
  assert.deepEqual(cfg.cron.tasks, []);
  assert.equal(cfg.last_vault, "/synthetic");
  assert.equal(cfg.harness.provider, "p");
  const text = fs.readFileSync(copy, "utf8");
  assert.ok(text.includes("KEY-P"), "所选 provider 的 key 保留");
  assert.ok(!text.includes("KEY-Q") && !text.includes("KEY-T"), "其余 provider 与 tavily 的 key 不进副本");
  prepareConfigCopy(src, path.join(dir, "c2.json"), "/s", "q");
  assert.ok(fs.readFileSync(path.join(dir, "c2.json"), "utf8").includes("KEY-Q"), "显式指定 provider 时留下它");
  assert.throws(() => prepareConfigCopy(src, path.join(dir, "c3.json"), "/s", "zzz"));
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(src, "utf8"), before);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("newRunDir：同日重跑不覆盖，加序号后缀", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "se-dir-"));
  const a = newRunDir(base, "2026-01-02");
  const b = newRunDir(base, "2026-01-02");
  assert.equal(path.basename(a), "2026-01-02");
  assert.equal(path.basename(b), "2026-01-02-2");
  fs.rmSync(base, { recursive: true, force: true });
});

test("nextMeta：run_commit 首写后不变，judge_commit 每次更新；旧 meta 的 git_commit 迁成 run_commit", () => {
  const first = nextMeta({}, { questionsSha: "q", skillSha: "s", errors: 0, head: "aaa" });
  assert.equal(first.run_commit, "aaa");
  assert.equal(first.judge_commit, "aaa");
  assert.equal(first.skill_sha_scope, "dir");
  const again = nextMeta(first, { questionsSha: "q", skillSha: "s2", errors: 1, head: "bbb" });
  assert.equal(again.run_commit, "aaa", "重判不得改 run_commit");
  assert.equal(again.judge_commit, "bbb");
  assert.equal(again.skill_sha, "s", "skill_sha 也首写后不变");
  const legacy = nextMeta({ git_commit: "old", skill_sha: "x" }, { questionsSha: "q", skillSha: "s", errors: 0, head: "ccc" });
  assert.equal(legacy.run_commit, "old");
  assert.equal("git_commit" in legacy, false);
  assert.equal(legacy.skill_sha_scope, "SKILL.md");
});
