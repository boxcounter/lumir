// 阅读内容区域宽度：默认/钳制、原生 range 手势的预览与提交、双入口共享运行期值。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COPY } from "../../src/copy-data.ts";
import {
  CONTENT_WIDTH_MAX,
  CONTENT_WIDTH_MIN,
  CONTENT_WIDTH_TOKEN,
  DEFAULT_CONTENT_WIDTH,
  HARNESS_WIDTH_LABEL,
  HARNESS_WIDTH_MAX,
  HARNESS_WIDTH_MIN,
  HARNESS_WIDTH_TOKEN,
  HARNESS_WIDTH_TOGGLE_LABEL,
  HARNESS_WIDTH_VALUE_TEXT,
  WIDTH_ENTRY_LABEL,
  WIDTH_SAVE_FAILED_TEXT,
  applyHarnessWidth,
  clampContentWidth,
  createContentWidthGesture,
  createHarnessWidthControls,
  effectiveHarnessWidth,
} from "../../src/content-width.ts";
import type { CssTokenRoot, HarnessWidthControls, HarnessWidthEntry } from "../../src/content-width.ts";

test("出厂默认与 Rust `UiConfig` 同值（两处真源对账）", () => {
  assert.equal(DEFAULT_CONTENT_WIDTH, 760);
  assert.equal(CONTENT_WIDTH_MIN, 760);
  assert.equal(CONTENT_WIDTH_MAX, 1200);
  assert.equal(CONTENT_WIDTH_TOKEN, "--layout-doc-measure");
  assert.equal(clampContentWidth(DEFAULT_CONTENT_WIDTH), 760);
});

test("clamp：区间内取整，越界收端点", () => {
  assert.equal(clampContentWidth(760), 760);
  assert.equal(clampContentWidth(1200), 1200);
  assert.equal(clampContentWidth(900.5), 901);
  assert.equal(clampContentWidth(400), 760);
  assert.equal(clampContentWidth(5000), 1200);
});

test("range input 只实时预览，change 且变化才提交一次", () => {
  let width = 760;
  const applied: number[] = [];
  const committed: number[] = [];
  const synced: number[] = [];
  const gesture = createContentWidthGesture({
    getWidth: () => width,
    setWidth: (next) => { width = next; applied.push(next); },
    onCommit: (next) => committed.push(next),
    onSync: (next) => synced.push(next),
  });
  gesture.begin();
  gesture.input(820);
  gesture.input(920.4);
  assert.equal(width, 920);
  assert.deepEqual(applied, [820, 920]);
  assert.deepEqual(committed, [], "预览期间零配置写入");
  assert.deepEqual(synced, [820, 920], "两个入口每次都读同一新值");
  gesture.change(920.4);
  assert.deepEqual(committed, [920], "松手只合并写一次");
});

test("无变化 change 不写；越界值只提交钳制后的意图", () => {
  let width = 760;
  const committed: number[] = [];
  const gesture = createContentWidthGesture({
    getWidth: () => width,
    setWidth: (next) => { width = next; },
    onCommit: (next) => committed.push(next),
  });
  gesture.begin();
  gesture.change(760);
  assert.deepEqual(committed, []);
  gesture.begin();
  gesture.input(5000);
  gesture.change(5000);
  assert.equal(width, 1200);
  assert.deepEqual(committed, [1200]);
});

test("两个入口只共享运行期值，手势起点互不串用", () => {
  let width = 760;
  const committed: number[] = [];
  const deps = {
    getWidth: () => width,
    setWidth: (next: number) => { width = next; },
    onCommit: (next: number) => committed.push(next),
  };
  const settings = createContentWidthGesture(deps);
  const modeline = createContentWidthGesture(deps);
  settings.begin();
  settings.input(840);
  settings.change(840);
  modeline.begin();
  modeline.input(960);
  modeline.change(960);
  assert.equal(width, 960);
  assert.deepEqual(committed, [840, 960], "第二个入口从最新运行期值起手势，不覆盖成旧值");
});

test("未显式 pointerdown/keydown 的输入也从当前运行期值补记起点", () => {
  let width = 800;
  const committed: number[] = [];
  const gesture = createContentWidthGesture({
    getWidth: () => width,
    setWidth: (next) => { width = next; },
    onCommit: (next) => committed.push(next),
  });
  gesture.input(880);
  gesture.change(880);
  assert.deepEqual(committed, [880]);
});

test("入口读屏名与写失败文案同 deck 逐字一致", () => {
  assert.equal(WIDTH_ENTRY_LABEL(), "栏宽：调整阅读内容区域宽度");
  assert.equal(WIDTH_ENTRY_LABEL(), COPY.D1100.zh);
  assert.equal(
    WIDTH_SAVE_FAILED_TEXT("磁盘只读"),
    "内容宽度没能存进配置：磁盘只读（本次调整仍生效，重启后恢复）",
  );
});

// ---------------------------------------------------------------------------
// Harness 阅读栏宽（change widen-harness-reading-column-dec17）：跟随 / 单独 / 越界钳制 /
// 取消勾选写 null / 两入口同步。零 DOM：入口用结构替身，token 根注入 `setProperty` 捕获。
// ---------------------------------------------------------------------------

class FakeControl {
  checked = false;
  value = "";
  valueAsNumber = 0;
  readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Array<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  setRangeValue(width: number): void {
    this.value = String(width);
    this.valueAsNumber = width;
  }
}

interface FakeEntry {
  entry: HarnessWidthEntry;
  checkbox: FakeControl;
  range: FakeControl;
  output: { value: string };
  details: { hidden: boolean };
}

function fakeEntry(): FakeEntry {
  const checkbox = new FakeControl();
  const range = new FakeControl();
  const output = { value: "" };
  const details = { hidden: false };
  return {
    entry: { checkbox, range, output, details } as unknown as HarnessWidthEntry,
    checkbox,
    range,
    output,
    details,
  };
}

function fakeTokenRoot(): CssTokenRoot & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    style: {
      setProperty(name: string, value: string): void {
        values.set(name, value);
      },
    },
  };
}

function makeHarness(initialEditorWidth = 760) {
  let editorWidth = initialEditorWidth;
  const commits: Array<number | null> = [];
  const tokenRoot = fakeTokenRoot();
  const controls: HarnessWidthControls = createHarnessWidthControls({
    getEditorWidth: () => editorWidth,
    onCommit: (value) => commits.push(value),
    tokenRoot,
  });
  return {
    controls,
    commits,
    tokenRoot,
    setEditorWidth(width: number): void {
      editorWidth = width;
    },
  };
}

test("Harness 栏宽：token 名、区间与编辑器同值、文案三键", () => {
  assert.equal(HARNESS_WIDTH_TOKEN, "--layout-harness-measure");
  assert.equal(HARNESS_WIDTH_MIN, CONTENT_WIDTH_MIN);
  assert.equal(HARNESS_WIDTH_MAX, CONTENT_WIDTH_MAX);
  assert.equal(effectiveHarnessWidth(900, null), 900, "跟随 = 编辑器当前值");
  assert.equal(effectiveHarnessWidth(900, 1100), 1100, "单独设置 = 配置值");
  assert.equal(HARNESS_WIDTH_TOGGLE_LABEL(), "Agent 单独设置");
  assert.equal(HARNESS_WIDTH_LABEL(), "Agent 阅读栏宽");
  assert.equal(HARNESS_WIDTH_VALUE_TEXT(1100), "1100 px");

  const root = fakeTokenRoot();
  applyHarnessWidth(900, null, root);
  assert.equal(root.values.get(HARNESS_WIDTH_TOKEN), "900px");
  applyHarnessWidth(900, 1100, root);
  assert.equal(root.values.get(HARNESS_WIDTH_TOKEN), "1100px");
});

test("Harness 栏宽 token 的 TS 写入点只有 src/content-width.ts", () => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const srcDir = path.join(repo, "src");
  const hits: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".ts") && readFileSync(full, "utf8").includes(HARNESS_WIDTH_TOKEN)) {
        hits.push(path.relative(repo, full).replaceAll("\\", "/"));
      }
    }
  };
  walk(srcDir);
  assert.deepEqual(hits, ["src/content-width.ts"], "不许在别处另写 --layout-harness-measure");
});

test("跟随态：两入口读编辑器当前栏宽，编辑器变宽后同一调用同步 token 与读数", () => {
  const rig = makeHarness(800);
  const a = fakeEntry();
  const b = fakeEntry();
  rig.controls.register(a.entry);
  rig.controls.register(b.entry);
  rig.controls.restore(null); // 缺省 / 显式 null = 跟随

  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "800px");
  for (const e of [a, b]) {
    assert.equal(e.checkbox.checked, false);
    assert.equal(e.details.hidden, true, "默认只见一条 range");
    assert.equal(e.range.value, "800");
    assert.equal(e.output.value, "800 px");
  }
  rig.setEditorWidth(1000);
  rig.controls.editorWidthChanged();
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "1000px");
  assert.equal(a.range.value, "1000");
  assert.equal(b.output.value, "1000 px");
  assert.deepEqual(rig.commits, [], "跟随态不把编辑器栏宽写进配置");
});

test("单独设置态：token 取配置值，编辑器栏宽变化不跟随", () => {
  const rig = makeHarness(800);
  const a = fakeEntry();
  rig.controls.register(a.entry);
  rig.controls.restore(1100);

  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "1100px");
  assert.equal(a.checkbox.checked, true);
  assert.equal(a.details.hidden, false);
  assert.equal(a.range.value, "1100");
  assert.equal(a.output.value, "1100 px");
  rig.setEditorWidth(900);
  rig.controls.editorWidthChanged();
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "1100px");
  assert.equal(a.output.value, "1100 px");
  assert.deepEqual(rig.commits, [], "启动装入不写配置");
});

test("勾选写一次编辑器当前栏宽；取消勾选写一次 null；另一入口同步", () => {
  const rig = makeHarness(800);
  const a = fakeEntry();
  const b = fakeEntry();
  rig.controls.register(a.entry);
  rig.controls.register(b.entry);
  rig.controls.restore(null);
  rig.setEditorWidth(880);
  rig.controls.editorWidthChanged();

  a.checkbox.checked = true;
  a.checkbox.dispatch("change");
  assert.deepEqual(rig.commits, [880], "勾选写入勾选时刻的编辑器栏宽，恰好一次");
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "880px");
  assert.equal(rig.controls.value(), 880);
  assert.equal(b.checkbox.checked, true, "另一入口同步已勾选");
  assert.equal(b.details.hidden, false);
  assert.equal(b.range.value, "880", "另一入口的 range 取同一初值");
  assert.equal(b.output.value, "880 px");

  a.checkbox.dispatch("change"); // 状态未变：重复 change 事件不写
  assert.deepEqual(rig.commits, [880]);

  b.checkbox.checked = false;
  b.checkbox.dispatch("change");
  assert.deepEqual(rig.commits, [880, null], "取消勾选写一次 null（恢复跟随）");
  assert.equal(rig.controls.value(), null);
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "880px", "token 回到编辑器当前栏宽");
  assert.equal(a.checkbox.checked, false);
  assert.equal(a.details.hidden, true);
  b.checkbox.dispatch("change");
  assert.deepEqual(rig.commits, [880, null], "重复取消不写");
});

test("第二条 range：input 只预览，change 且变化才写一次；越界钳到端点；两入口同值", () => {
  const rig = makeHarness(800);
  const a = fakeEntry();
  const b = fakeEntry();
  rig.controls.register(a.entry);
  rig.controls.register(b.entry);
  rig.controls.restore(null);
  a.checkbox.checked = true;
  a.checkbox.dispatch("change");
  assert.deepEqual(rig.commits, [800]);

  b.range.setRangeValue(1000);
  b.range.dispatch("input");
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "1000px");
  assert.deepEqual(rig.commits, [800], "input 只预览不写配置");
  assert.equal(a.range.value, "1000", "另一入口实时看到预览值");
  assert.equal(a.output.value, "1000 px");

  b.range.setRangeValue(1000);
  b.range.dispatch("change");
  assert.deepEqual(rig.commits, [800, 1000], "change 且值有变化写一次");
  b.range.setRangeValue(1000);
  b.range.dispatch("change");
  assert.deepEqual(rig.commits, [800, 1000], "值没变不写");

  b.range.setRangeValue(5000);
  b.range.dispatch("input");
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "1200px", "越界上限钳到 1200");
  assert.equal(a.range.value, "1200");
  b.range.setRangeValue(5000);
  b.range.dispatch("change");
  assert.equal(rig.commits.at(-1), 1200, "只提交钳制后的意图值");

  b.range.setRangeValue(300);
  b.range.dispatch("input");
  assert.equal(rig.tokenRoot.values.get(HARNESS_WIDTH_TOKEN), "760px", "越界下限钳到 760");
  b.range.setRangeValue(300);
  b.range.dispatch("change");
  assert.equal(rig.commits.at(-1), 760);
});
