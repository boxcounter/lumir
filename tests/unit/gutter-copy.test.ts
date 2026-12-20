// 行号 gutter 右键复制菜单的纯取值层（change gutter-copy-menu-dec20）：
// `gutterCopyItems` 是菜单项清单的唯一来源（vault 内两项 / vault 外一项），`pathLineText` 是
// `{path}:{line}` 的唯一拼法。DOM 接线（右键 → 菜单 → 剪贴板）归
// tests/visual/scenes/gutter-copy-path-line.spec.ts，剪贴板失败面也归那一层。
import assert from "node:assert/strict";
import { test } from "node:test";
import { gutterCopyItems, pathLineText } from "../../src/gutter-copy.ts";
import { vaultAbsolutePath } from "../../src/tree.ts";
import { setLanguageRoot, t } from "../../src/copy.ts";

const ROOT = "/tmp/lumir-gutter-fixture/vault";

test("gutterCopyItems：vault 内两项、相对在前；绝对路径只经注入函数取值，本模块不拼", () => {
  const calls: Array<[string, string]> = [];
  const items = gutterCopyItems(
    { path: "notes/plan.md", external: false, line: 1, root: ROOT },
    (root, rel) => {
      calls.push([root, rel]);
      return `ABS<${root}>/${rel}`;
    },
  );
  assert.deepEqual(items.map((item) => item.id), ["relative", "absolute"]);
  assert.deepEqual(items.map((item) => item.label), [t("D1372"), t("D1373")]);
  assert.equal(items[0]?.text, "notes/plan.md:1");
  assert.equal(items[1]?.text, `ABS<${ROOT}>/notes/plan.md:1`);
  assert.deepEqual(calls, [[ROOT, "notes/plan.md"]], "只在绝对项上以 (root, rel) 调一次注入函数");
});

test("gutterCopyItems：vault 内绝对项用 vaultAbsolutePath（唯一拼法）——含空格与中文逐字保留", () => {
  const rel = "笔记/日本 旅行.md";
  const items = gutterCopyItems({ path: rel, external: false, line: 1, root: ROOT }, vaultAbsolutePath);
  assert.equal(items.length, 2);
  assert.equal(items[0]?.text, "笔记/日本 旅行.md:1");
  assert.equal(items[1]?.text, `/tmp/lumir-gutter-fixture/vault/笔记/日本 旅行.md:1`);
  assert.equal(items[1]?.text, pathLineText(vaultAbsolutePath(ROOT, rel), 1));
});

test("gutterCopyItems：vault 外只读文档只有「复制绝对路径」一项，不产出置灰的相对项", () => {
  let called = 0;
  const external = "/tmp/lumir-gutter-fixture/外部 笔记.md";
  const items = gutterCopyItems(
    { path: external, external: true, line: 7, root: ROOT },
    (root, rel) => {
      called += 1;
      return vaultAbsolutePath(root, rel);
    },
  );
  assert.deepEqual(items.map((item) => item.id), ["absolute"]);
  assert.equal(items[0]?.label, t("D1373"));
  assert.equal(items[0]?.text, "/tmp/lumir-gutter-fixture/外部 笔记.md:7");
  assert.equal(called, 0, "vault 外路径不走 vaultAbsolutePath / 不改写成 vault 相对路径");
});

test("gutterCopyItems：首行 / 末行 1 基、输出无字面花括号、路径与行号间只有一个冒号", () => {
  for (const line of [1, 9999]) {
    const items = gutterCopyItems({ path: "a.md", external: false, line, root: ROOT }, vaultAbsolutePath);
    assert.equal(items[0]?.text, `a.md:${line}`);
    assert.equal(items[1]?.text, `${ROOT}/a.md:${line}`);
    for (const item of items) {
      assert.ok(!item.text.includes("{") && !item.text.includes("}"), "不得输出字面花括号占位");
      assert.ok(item.text.endsWith(":" + line));
      assert.equal(item.text.charAt(item.text.length - String(line).length - 1), ":");
    }
  }
});

test("gutterCopyItems：无路径文档返回空清单（不编造路径）、不调用注入函数", () => {
  let called = 0;
  const items = gutterCopyItems(
    { path: undefined, external: false, line: 1, root: ROOT },
    (root, rel) => {
      called += 1;
      return vaultAbsolutePath(root, rel);
    },
  );
  assert.deepEqual(items, []);
  assert.equal(called, 0);
});

test("gutterCopyItems：中英两档菜单项文案来自文案表 D1372 / D1373", () => {
  setLanguageRoot(() => ({ lang: "zh" }));
  try {
    const zh = gutterCopyItems({ path: "a.md", external: false, line: 1, root: ROOT }, vaultAbsolutePath);
    assert.deepEqual(zh.map((item) => item.label), ["复制相对路径", "复制绝对路径"]);
  } finally {
    setLanguageRoot(undefined);
  }
  setLanguageRoot(() => ({ lang: "en" }));
  try {
    const en = gutterCopyItems({ path: "a.md", external: false, line: 1, root: ROOT }, vaultAbsolutePath);
    assert.deepEqual(en.map((item) => item.label), ["Copy relative path", "Copy absolute path"]);
  } finally {
    setLanguageRoot(undefined);
  }
});

test("pathLineText：`{path}:{line}` 唯一拼法——路径逐字、1 基、无字面花括号", () => {
  assert.equal(pathLineText("notes/plan.md", 1), "notes/plan.md:1");
  assert.equal(pathLineText("notes/plan.md", 42), "notes/plan.md:42");
  assert.equal(pathLineText("笔记/日本 旅行.md", 12), "笔记/日本 旅行.md:12");
  assert.equal(pathLineText("/tmp/lumir-gutter-fixture/外部 笔记.md", 1), "/tmp/lumir-gutter-fixture/外部 笔记.md:1");
  const last = pathLineText("a.md", 9999);
  assert.equal(last, "a.md:9999");
  assert.ok(!last.includes("{") && !last.includes("}"));
});
