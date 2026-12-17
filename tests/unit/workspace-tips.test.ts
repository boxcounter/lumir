// 空工作区 tips 的机械对账（Alex 2026-11-28 重设计；2026-12-06 调整；2026-12-17 加第 06 条 + Harness 变体）：
// 1) content pane 六条，顺序固定：outline / Quick Open / wikilink / Split Pane / Close Pane / File tree；
// 2) 产品特有命令从默认键位表派生字位，默认 + spaced 两档都由 key-glyphs 单一实现；
// 3) 通用启动 / 查找 / 设置 / vault 快捷键与“查看全部”脚注不得回流；
// 4) Harness 空态变体只有面板 / 会话两条，与 content pane 共用同一个构建函数；
// 5) 所有可见文案都能在文案表找到，运行时不另藏第二份文案真源。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COPY } from "../../src/copy-data.ts";
import { KEY_BINDINGS } from "../../src/keys.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = readFileSync(path.join(root, "src/workspace-tips.ts"), "utf8");
const split = source.indexOf("const HARNESS_FEATURES");
assert.ok(split > 0, "找不到 HARNESS_FEATURES 分界");
const contentSource = source.slice(0, split);
const harnessSource = source.slice(split);

test("content pane 六条：outline / quick-open / wikilink / split-pane / close-pane / toggle-sidebar，顺序唯一", () => {
  const features = [
    ...contentSource.matchAll(/^    id: "(outline|quick-open|wikilink|split-pane|close-pane|toggle-sidebar)",$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(features, ["outline", "quick-open", "wikilink", "split-pane", "close-pane", "toggle-sidebar"]);
  assert.equal(new Set(features).size, 6);
});

test("产品特有命令显示键位，字形全部从默认表派生且使用 spaced 展示档", () => {
  const commands = [...contentSource.matchAll(/command: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(commands, ["toc.toggle", "app.quick-open", "pane.split", "pane.close", "view.toggle-sidebar"]);
  const harnessCommands = [...harnessSource.matchAll(/command: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(harnessCommands, ["harness.toggle", "harness.sessions"]);
  for (const command of [...commands, ...harnessCommands]) {
    assert.ok(KEY_BINDINGS.some((binding) => binding.command === command), `${command} 不在默认键位表`);
  }
  assert.equal(source.includes("⌘"), false, "tips 源码不得硬编码键位字形");
  assert.match(source, /glyphForCommand\(feature\.token\.command, true\)/);
});

test("Harness 变体只有面板 / 会话两条，不含 Quote to chat / Select text 手势", () => {
  const ids = [...harnessSource.matchAll(/^    id: "([^"]+)",$/gm)].map((match) => match[1]);
  assert.deepEqual(ids, ["harness-panel", "harness-sessions"]);
  assert.equal(harnessSource.includes('kind: "gesture"'), false);
  assert.equal(source.includes("D1043") || source.includes("D1046"), false);
});

test("通用快捷键与右键新建不拿来回填条目；Quick Open 现在是显式成员", () => {
  for (const forbidden of [
    "app.search-open",
    "app.settings-open",
    "vault.switcher",
    "D1036",
    "D1037",
    "D1039",
    "D1041",
    "D1044",
    "D1047",
  ]) {
    assert.equal(source.includes(forbidden), false, `${forbidden} 不应出现在共享 tips`);
  }
  for (const present of ["app.quick-open", "pane.split", "pane.close", "view.toggle-sidebar"]) {
    assert.ok(source.includes(present), `${present} 应作为产品特有动作出现在 tips`);
  }
});

test("标题 / 描述 / 区域名都有文案表来源；旧 quote 手势与已切断条目零消费者", () => {
  const keys = [...source.matchAll(/"(D\d+)"/g)].map((match) => match[1]);
  assert.ok(keys.length >= 11, `tips 文案键数量异常：${keys.length}`);
  for (const key of keys) assert.ok(key in COPY, `${key} 不在文案表里`);
  assert.equal(COPY.D1034.zh, "添加 vault");
  assert.equal(COPY.D1034.en, "Add vault");
  assert.equal(COPY.D1035.zh, "使用小贴士");
  assert.equal(COPY.D1035.en, "Tips");
  assert.equal(COPY.D1352.zh, "文件树");
  assert.equal(COPY.D1353.en, "Collapse or expand the file tree.");
  for (const retired of ["D1043", "D1046", "D1093", "D1095", "D346"]) {
    assert.equal(retired in COPY, false, `${retired} 零消费者后必须从文案表切断`);
  }
  assert.equal(COPY.D1114.zh, "展开或收起。");
});
