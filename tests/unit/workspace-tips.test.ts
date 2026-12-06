// 空工作区 tips 的机械对账（Alex 2026-11-28 重设计；2026-12-06 调整）：
// 1) 五条不同的 Lumir 卖点，顺序固定：
//    outline / Quick Open / wikilink / Split Pane / Close Pane；
// 2) 四条产品特有命令从默认键位表派生字位，默认 + spaced 两档都由 key-glyphs 单一实现；
// 3) 通用启动 / 查找 / 设置 / vault 快捷键与“查看全部”脚注不得回流；
// 4) 所有可见文案都能在文案表找到，运行时不另藏第二份文案真源。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COPY } from "../../src/copy-data.ts";
import { KEY_BINDINGS } from "../../src/keys.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = readFileSync(path.join(root, "src/workspace-tips.ts"), "utf8");

test("空工作区只保留五条：outline / quick-open / wikilink / split-pane / close-pane，顺序唯一", () => {
  const features = [...source.matchAll(/^    id: "(outline|quick-open|wikilink|split-pane|close-pane)",$/gm)].map(
    (match) => match[1],
  );
  assert.deepEqual(features, ["outline", "quick-open", "wikilink", "split-pane", "close-pane"]);
  assert.equal(new Set(features).size, 5);
});

test("产品特有命令显示键位，字形全部从默认表派生且使用 spaced 展示档", () => {
  const commands = [...source.matchAll(/command: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(commands, ["toc.toggle", "app.quick-open", "pane.split", "pane.close"]);
  for (const command of commands) {
    assert.ok(KEY_BINDINGS.some((binding) => binding.command === command), `${command} 不在默认键位表`);
  }
  assert.equal(source.includes("⌘"), false, "tips 源码不得硬编码键位字形");
  assert.match(source, /glyphForCommand\(feature\.token\.command, true\)/);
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
  for (const present of ["app.quick-open", "pane.split", "pane.close"]) {
    assert.ok(source.includes(present), `${present} 应作为产品特有动作出现在 tips`);
  }
});

test("五条标题 / 描述 / 手势与区域名都有文案表来源；旧 quote / harness 说明已切断", () => {
  const keys = [...source.matchAll(/"(D\d+)"/g)].map((match) => match[1]);
  assert.ok(keys.length >= 11, `tips 文案键数量异常：${keys.length}`);
  for (const key of keys) assert.ok(key in COPY, `${key} 不在文案表里`);
  assert.equal(COPY.D1034.zh, "添加 vault");
  assert.equal(COPY.D1034.en, "Add vault");
  for (const retired of ["D1043", "D1093", "D1095", "D1040"]) {
    assert.equal(source.includes(retired), false, `${retired} 已从共享 tips 切开`);
  }
  assert.equal("D1093" in COPY, false, "D1093 零消费者后必须从文案表切断");
  assert.equal("D1095" in COPY, false, "D1095 零消费者后必须从文案表切断");
  assert.equal("D346" in COPY, false, "D346 长提示零消费者后必须从文案表切断");
  assert.equal(COPY.D1114.zh, "展开或收起。");
});
