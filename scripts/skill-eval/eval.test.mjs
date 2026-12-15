import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { globToRegex, newRunDir, prepareConfigCopy } from "./eval.mjs";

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
  fs.writeFileSync(src, JSON.stringify({ last_vault: "/real/vault", cron: { tasks: [{ id: "x" }] }, harness: { provider: "p" } }));
  const before = fs.readFileSync(src, "utf8");
  const copy = prepareConfigCopy(src, path.join(dir, "copy.json"), "/synthetic");
  const cfg = JSON.parse(fs.readFileSync(copy, "utf8"));
  assert.deepEqual(cfg.cron.tasks, []);
  assert.equal(cfg.last_vault, "/synthetic");
  assert.equal(cfg.harness.provider, "p");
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
