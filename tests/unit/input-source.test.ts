// src/input-source.ts：最近输入来源追踪（change unify-selection-focus-style-dec16）。
// 用注入的 target / root 替身断言转换本身；CSS 后果（焦点框随来源变化）归
// tests/visual/scenes/selection-focus-style-dec16.spec.ts。

import { test } from "node:test";
import assert from "node:assert/strict";
import { INPUT_SOURCE_ATTR, installInputSourceTracker } from "../../src/input-source.ts";

type Ev = { key?: string; shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean };
type Listener = (ev: Ev) => void;

function fakeTarget() {
  const listeners = new Map<string, Set<Listener>>();
  const captures: boolean[] = [];
  return {
    captures,
    addEventListener(type: string, fn: Listener, opts: { capture: boolean }) {
      captures.push(opts.capture);
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    fire(type: string, ev: Ev = { key: "a" }) {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    },
    count() {
      let n = 0;
      for (const s of listeners.values()) n += s.size;
      return n;
    },
  };
}

function fakeRoot() {
  const attrs: Record<string, string> = {};
  const writes: string[] = [];
  return { attrs, writes, setAttribute(name: string, value: string) { attrs[name] = value; writes.push(name); } };
}

test("启动初始为 pointer；keydown → keyboard；pointerdown → pointer", () => {
  const t = fakeTarget();
  const root = fakeRoot();
  const dispose = installInputSourceTracker(t, root);
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "pointer");
  t.fire("keydown");
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "keyboard");
  t.fire("pointerdown");
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "pointer");
  t.fire("keydown");
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "keyboard");
  dispose();
});

test("监听挂在捕获阶段；只监听 keydown / pointerdown（mousemove / click / focus 不改来源）", () => {
  const t = fakeTarget();
  const root = fakeRoot();
  const dispose = installInputSourceTracker(t, root);
  assert.deepEqual(t.captures, [true, true]);
  t.fire("keydown");
  for (const type of ["mousemove", "click", "focus", "blur", "keyup", "pointerup"]) t.fire(type);
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "keyboard");
  dispose();
});

test("安装幂等：同一 target 重复安装不重复挂监听、返回同一 dispose；dispose 后不再改写", () => {
  const t = fakeTarget();
  const root = fakeRoot();
  const d1 = installInputSourceTracker(t, root);
  const d2 = installInputSourceTracker(t, root);
  assert.equal(d1, d2);
  assert.equal(t.count(), 2);
  d1();
  assert.equal(t.count(), 0);
  t.fire("keydown");
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "pointer");
  // dispose 后可重新安装。
  const d3 = installInputSourceTracker(t, root);
  assert.notEqual(d3, d1);
  d3();
});

test("只写来源属性：不触碰其它属性（监听体只读 event.key，不调 preventDefault / stopPropagation、不动焦点 / 选区）", () => {
  const t = fakeTarget();
  const root = fakeRoot();
  const dispose = installInputSourceTracker(t, root);
  t.fire("keydown");
  t.fire("pointerdown");
  assert.deepEqual([...new Set(root.writes)], [INPUT_SOURCE_ATTR]);
  dispose();
});

test("只按修饰键（Meta / Control / Alt / Shift）的 keydown 不切换来源；带修饰的普通键照常记 keyboard", () => {
  const t = fakeTarget();
  const root = fakeRoot();
  const dispose = installInputSourceTracker(t, root);
  for (const key of ["Meta", "Control", "Alt", "Shift"]) {
    t.fire("keydown", { key });
    assert.equal(root.attrs[INPUT_SOURCE_ATTR], "pointer", `${key} 单按不得改成 keyboard`);
  }
  t.fire("keydown", { key: "Tab", shiftKey: true });
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "keyboard");
  t.fire("pointerdown", {});
  t.fire("keydown", { key: "Meta" });
  assert.equal(root.attrs[INPUT_SOURCE_ATTR], "pointer");
  dispose();
});
