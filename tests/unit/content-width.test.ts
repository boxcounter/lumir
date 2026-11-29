// 阅读内容区域宽度：默认/钳制、原生 range 手势的预览与提交、双入口共享运行期值。
import { test } from "node:test";
import assert from "node:assert/strict";
import { COPY } from "../../src/copy-data.ts";
import {
  CONTENT_WIDTH_MAX,
  CONTENT_WIDTH_MIN,
  CONTENT_WIDTH_TOKEN,
  DEFAULT_CONTENT_WIDTH,
  WIDTH_ENTRY_LABEL,
  WIDTH_SAVE_FAILED_TEXT,
  clampContentWidth,
  createContentWidthGesture,
} from "../../src/content-width.ts";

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
