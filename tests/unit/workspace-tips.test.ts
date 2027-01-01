// 空工作区 tips 的机械对账（Alex 2026-11-28 重设计；2026-12-06 调整；2026-12-17 加文件树；
// 2026-12-19 change slim-chrome-tips-modeline-dec19 改四条）：
// 1) content pane 四条，顺序固定：outline / Quick Open / File tree / View shortcuts；
// 2) 产品特有命令从默认键位表派生的字位，默认 + spaced 两档都由 key-glyphs 单一实现；
// 3) ⌘/ 查看快捷键是 Lumir 自有命令 app.describe-bindings 的入口，属允许项；
//    文件内查找 / 设置 / vault 切换等其它通用快捷键与“查看全部”脚注不得回流；
// 4) Harness 空态变体只有面板 / 会话 / 新建会话三条（change add-harness-new-session-tip-jan01），
//    与 content pane 共用同一个构建函数；
// 5) 所有可见文案都能在文案表找到，运行时不另藏第二份文案真源。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COPY } from "../../src/copy-data.ts";
import { KEY_BINDINGS } from "../../src/keys.ts";
import { glyphForCommand } from "../../src/key-glyphs.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = readFileSync(path.join(root, "src/workspace-tips.ts"), "utf8");
const split = source.indexOf("const HARNESS_FEATURES");
assert.ok(split > 0, "找不到 HARNESS_FEATURES 分界");
const contentSource = source.slice(0, split);
const harnessSource = source.slice(split);

test("content pane 四条：outline / quick-open / toggle-sidebar / describe-bindings，顺序唯一", () => {
  const features = [
    ...contentSource.matchAll(/^    id: "(outline|quick-open|toggle-sidebar|describe-bindings)",$/gm),
  ].map((match) => match[1]);
  assert.deepEqual(features, ["outline", "quick-open", "toggle-sidebar", "describe-bindings"]);
  assert.equal(new Set(features).size, 4);
  for (const old of ["wikilink", "split-pane", "close-pane"]) {
    assert.equal(contentSource.includes(`id: "${old}"`), false, `${old} 旧条目已切断`);
  }
});

test("产品特有命令显示键位，字形全部从默认表派生且使用 spaced 展示档", () => {
  const commands = [...contentSource.matchAll(/command: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(commands, ["toc.toggle", "app.quick-open", "view.toggle-sidebar", "app.describe-bindings"]);
  const harnessCommands = [...harnessSource.matchAll(/command: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(harnessCommands, ["harness.toggle", "harness.sessions", "harness.new-session"]);
  for (const command of [...commands, ...harnessCommands]) {
    assert.ok(KEY_BINDINGS.some((binding) => binding.command === command), `${command} 不在默认键位表`);
  }
  assert.equal(source.includes("⌘"), false, "tips 源码不得硬编码键位字形");
  assert.match(source, /glyphForCommand\(feature\.token\.command, true\)/);
  assert.equal(glyphForCommand("app.describe-bindings", true), "⌘ /");
});

test("Harness 变体只有面板 / 会话 / 新建会话三条（新建会话在末位），不含 Quote to chat / Select text 手势", () => {
  const ids = [...harnessSource.matchAll(/^    id: "([^"]+)",$/gm)].map((match) => match[1]);
  assert.deepEqual(ids, ["harness-panel", "harness-sessions", "harness-new-session"]);
  assert.equal(glyphForCommand("harness.new-session", true), "⇧ ⌘ N");
  assert.equal(harnessSource.includes('kind: "gesture"'), false);
  assert.equal(source.includes("D1043") || source.includes("D1046"), false);
});

test("通用快捷键与右键新建不拿来回填条目；⌘/ 查看快捷键是允许项", () => {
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
  for (const present of ["app.quick-open", "view.toggle-sidebar", "app.describe-bindings"]) {
    assert.ok(source.includes(present), `${present} 应作为产品特有动作出现在 tips`);
  }
  // 文件内查找 / 设置 / vault 切换的命令 id 一律不在 tips 源码里。
  for (const generic of ["editor.find", "app.find", "app.settings-open", "vault.switch", "vault.switcher"]) {
    assert.equal(source.includes(generic), false, `${generic} 是通用快捷键，不得回流`);
  }
});

test("标题 / 描述 / 区域名都有文案表来源；旧三条文案键与零消费者键已切断", () => {
  const keys = [...source.matchAll(/"(D\d+)"/g)].map((match) => match[1]);
  assert.ok(keys.includes("D1366"));
  assert.ok(keys.includes("D1367"));
  for (const key of keys) assert.ok(key in COPY, `${key} 不在文案表里`);
  assert.equal(COPY.D1366.zh, "查看快捷键");
  assert.equal(COPY.D1366.en, "View shortcuts");
  assert.equal(COPY.D1367.zh, "打开键位速查，查看全部快捷键。");
  assert.equal(COPY.D1367.en, "Open the keyboard shortcuts reference to see every shortcut.");
  assert.equal(COPY.D1352.zh, "文件树");
  assert.equal(COPY.D1353.en, "Collapse or expand the file tree.");
  for (const retired of ["D1043", "D1046", "D1093", "D1095", "D1042", "D1094", "D1109", "D1110", "D1112", "D1113", "D317", "D577", "D346"]) {
    assert.equal(retired in COPY, false, `${retired} 零消费者后必须从文案表切断`);
  }
  assert.equal(COPY.D1114.zh, "展开或收起。");
  assert.equal(COPY.D1640.zh, "新建会话");
  assert.equal(COPY.D1640.en, "New session");
  assert.equal(COPY.D1641.zh, "开始新的对话。");
  assert.equal(COPY.D1641.en, "Start a new chat.");
});
