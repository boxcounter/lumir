// 场景 × DSH 驱动键码表的静态对账：**全部场景里走 driver 通道的键名都必须能被 keys.mjs 映射**。
//
// 为什么需要它：键名映射错误在真机上的症状是「场景跑到某一步才抛 press_key 失败」，一轮跑批
// 才发现；而场景文件里混着 KimiCU 时代的英文键名（semicolon / leftbracket / rightbracket）、
// 字面空格（`key: " "`）与能力侧没有的字符（`$`）——键码表一有缺口，对应场景就整条红。
// 这份对账把缺口提前到 check-suite（gate quick / docs CI）的静态层判红。
//
// 为什么放在**驱动层**而不是 run.mjs 的 --check：键码表是 DSH 能力侧的事实，主干静态校验
// MUST NOT 依赖某一家 harness 的键名表（AGENTS.md「harness 无关」）；run.mjs --check 保持
// harness 中立，本文件由 check-suite.sh 在 quick / docs CI 拉起，等价于「静态门禁时判红」。
//
// 判定与运行期共用同一份实现与同一顺序：`keyDsl`（整串空格 / `-` 归一）→ `keyChannel`
// （cgevent 旁路的键不查驱动键码表）→ `mapChord`（驱动键码表 / 别名表）——就是
// `lib/drive.pressKey` → `cu.pressKey` → 驱动 `press_key` 的实际链路。**跳过 keyDsl 直接
// 拿场景原文调 mapChord 会多报**：整串 `" "` 运行期早已归一成 `space`（评审 r1 P3-1）。
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readdir } from "node:fs/promises";

import { mapChord } from "./keys.mjs";
import { keyDsl } from "../../lib/cu.mjs";
import { keyChannel, loadScenario } from "../../lib/execute.mjs";
import { repoRoot } from "../../lib/util.mjs";

const SCENARIOS = path.join(repoRoot(), "scripts/acceptance/scenarios");

/** 抽出一个场景的键用法；形状错误单独收进 errors（不静默跳过，否则扫描面会悄悄变窄）。 */
function keyUses(scenario) {
  const uses = [];
  const errors = [];
  for (const [where, list] of [
    ["steps", scenario.steps],
    ["teardown", scenario.teardown],
  ]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      errors.push(`${scenario.id}: ${where} 不是数组`);
      continue;
    }
    list.forEach((step, i) => {
      const at = `${scenario.id}/${where}[${i + 1}]`;
      if (step?.do === "key") {
        if (typeof step.key !== "string" || step.key === "") errors.push(`${at}: do=key 缺非空 key`);
        else uses.push({ at, step, spec: step.key });
      } else if (step?.do === "keys") {
        if (!Array.isArray(step.keys)) errors.push(`${at}: do=keys 缺 keys 数组`);
        else
          step.keys.forEach((spec, j) => {
            if (typeof spec !== "string" || spec === "") errors.push(`${at}.keys[${j}]: 需要非空字符串`);
            else uses.push({ at: `${at}.keys[${j}]`, step, spec });
          });
      }
    });
  }
  return { uses, errors };
}

/** 判据本体：driver 通道的键名（先过运行期的 keyDsl 归一）必须能被 keys.mjs 映射；
 *  cgevent 旁路不查驱动键码表。 */
function findGaps(uses) {
  const gaps = [];
  for (const use of uses) {
    if (keyChannel(use.step, use.spec, "dsh") === "cgevent") continue;
    const normalised = keyDsl(use.spec);
    try {
      mapChord(normalised);
    } catch (e) {
      gaps.push(`${use.at} key=${JSON.stringify(use.spec)}${normalised === use.spec ? "" : ` (keyDsl→${JSON.stringify(normalised)})`} :: ${e.message}`);
    }
  }
  return gaps;
}

test("反向必红：driver 通道的坏键名必须被判出来，cgevent 旁路的 chord 不算驱动缺口", () => {
  const bad = findGaps([{ at: "synthetic", step: { do: "key" }, spec: "bogus-key" }]);
  assert.equal(bad.length, 1, "坏键名必须报出，否则这条对账没有区分度");
  assert.match(bad[0], /bogus-key/);
  assert.equal(
    findGaps([{ at: "synthetic", step: { do: "key", channel: "cgevent" }, spec: "ctrl+bogus" }]).length,
    0,
    "channel: cgevent 的 chord 走套件侧真键盘通道，不归驱动键码表管",
  );
});

test("与运行期同源：keyDsl 归一之后的键名才进 mapChord（整串空格 / `-` 不是缺口）", () => {
  assert.equal(
    findGaps([{ at: "synthetic", step: { do: "key" }, spec: " " }]).length,
    0,
    "运行期 keyDsl 先把整串空格归一成 space，静态对账不能跳过它（r1 P3-1 的假阳性）",
  );
  assert.equal(findGaps([{ at: "synthetic", step: { do: "key" }, spec: "-" }]).length, 0);
  assert.throws(() => mapChord(" "), /键码表/, "跳过 keyDsl 时才报错——这正是那 4 处假阳性的来源");
  assert.deepEqual(mapChord(keyDsl(" ")), { key: "space", modifiers: [] });
  assert.deepEqual(mapChord(keyDsl("-")), { key: "-", modifiers: [] });
});

test("真仓库对账：全部场景 driver 通道的键名都能被 keys.mjs 映射（新缺口在 check-suite 判红）", async () => {
  const names = (await readdir(SCENARIOS)).filter((n) => n.endsWith(".md")).sort();
  const loaded = [];
  const loadErrors = [];
  for (const name of names) {
    try {
      loaded.push(await loadScenario(path.join(SCENARIOS, name)));
    } catch (e) {
      loadErrors.push(`${name}: ${e.message}`);
    }
  }
  assert.deepEqual(loadErrors, [], "场景加载失败会让扫描面静默变窄，必须判红");
  assert.ok(loaded.length > 200, `场景数与预期量级不符（读到 ${loaded.length} 个）——加载面可能错了`);

  const uses = [];
  const shapeErrors = [];
  for (const scenario of loaded) {
    const reading = keyUses(scenario);
    uses.push(...reading.uses);
    shapeErrors.push(...reading.errors);
  }
  assert.deepEqual(shapeErrors, [], "do:key / do:keys 的形状错误必须判红");
  assert.ok(uses.length > 1000, `键用法数与预期量级不符（读到 ${uses.length} 处）——扫描器可能没读到 steps`);

  const gaps = findGaps(uses);
  assert.deepEqual(
    gaps,
    [],
    "以下 driver 通道键名不在 keys.mjs 的键码表 / 别名表里（补别名，不要改场景）:\n" + gaps.join("\n"),
  );
});
