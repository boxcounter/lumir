import test from "node:test";
import assert from "node:assert/strict";
import { budgets, measure, inspectDoc, checkExit, staleNames } from "./doc-budget-check.mjs";

test("字节、非空行均值、无尾换行的行数分别拦截", () => {
  assert.equal(measure("中", [3, 3]).ok, true);
  assert.equal(measure("中", [2, 3]).ok, false);
  assert.equal(measure("abcd\n\n", [100, 3]).ok, false);
  assert.equal(measure("x\n".repeat(300) + "x", budgets["scripts/acceptance/README.md"]).ok, false);
  assert.equal(measure("x\n".repeat(80), budgets["docs/backlog.md"]).ok, true);
  assert.equal(measure("x\n".repeat(81), budgets["docs/backlog.md"]).ok, false);
});

test("同句在居所不报，复刻必报；指针不是复刻，已存在的防线才提示降级", () => {
  const sentence = "推送方对该次推送触发的每条 workflow 负责到终态。";
  const inspect = (file, text) => inspectDoc(file, text, new Set(["scripts/check.sh"]), "2027-02-01");
  assert.deepEqual(inspect("docs/adr/0017-ci-observation.md", sentence), []);
  assert.match(inspect("README.md", sentence)[0], /口径复刻/);
  assert.deepEqual(inspect("README.md", "CI 观察者见 ADR 0017"), []);
  assert.equal(inspect("REVIEW.md", "防线：`scripts/check.sh` `scripts/gone.sh`").length, 1);
  assert.match(inspect("README.md", "试行至 2027-01-31")[0], /试行已到期/);
});

test("删 EXIT、过期、无删除条件或非法日期必提醒", () => {
  const valid = "// EXIT: 2027-02-01 | 等根因：偶发；删除判据：修好后删。";
  const check = s => checkExit(s, "2027-01-02");
  assert.equal(check(valid), null);
  for (const broken of ["", valid.split("；")[0], valid.replace("02-01", "02-31"), valid.replace("2027", "2026")]) assert.ok(check(broken));
});

test("只比较完整标识符，不拿子串冒充命中", () => {
  assert.deepEqual(staleNames("`fooBar` `foo_bar` `foo_bar` `foo`", new Set(["fooBar", "foo_bar2"])), ["foo_bar"]);
});
