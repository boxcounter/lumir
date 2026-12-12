// 全局修饰键镜像（change align-link-activation-dec11）：⌃ 按住 → 根节点属性，松开 / 失焦 / 卸载 → 清除。
import assert from "node:assert/strict";
import { test } from "node:test";
import { installModifierState, MOD_CTRL_ATTR } from "../../src/modifier-state.ts";

function fakeWindow() {
  const listeners = new Map<string, Array<(e: any) => void>>();
  return {
    addEventListener(type: string, fn: (e: any) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: (e: any) => void) {
      listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
    },
    fire(type: string, event: object = {}) {
      for (const fn of listeners.get(type) ?? []) fn(event);
    },
    count: () => [...listeners.values()].reduce((n, l) => n + l.length, 0),
  };
}
function fakeRoot() {
  const attrs = new Set<string>();
  const writes = { count: 0 };
  return {
    setAttribute: (name: string) => {
      writes.count += 1;
      attrs.add(name);
    },
    removeAttribute: (name: string) => {
      writes.count += 1;
      attrs.delete(name);
    },
    hasAttribute: (name: string) => attrs.has(name),
    has: (name: string) => attrs.has(name),
    writes,
  };
}

test("keydown / keyup 按事件自带的 ctrlKey 镜像", () => {
  const win = fakeWindow();
  const root = fakeRoot();
  installModifierState(win as any, root as any);
  win.fire("keydown", { ctrlKey: true });
  assert.equal(root.has(MOD_CTRL_ATTR), true);
  win.fire("keyup", { ctrlKey: false });
  assert.equal(root.has(MOD_CTRL_ATTR), false);
});

test("窗口失焦清空（keyup 收不到时不卡在按住态）；鼠标移动校正漂移", () => {
  const win = fakeWindow();
  const root = fakeRoot();
  installModifierState(win as any, root as any);
  win.fire("keydown", { ctrlKey: true });
  win.fire("blur");
  assert.equal(root.has(MOD_CTRL_ATTR), false);
  win.fire("keydown", { ctrlKey: true });
  win.fire("mousemove", { ctrlKey: false });
  assert.equal(root.has(MOD_CTRL_ATTR), false);
});

test("卸载移除全部监听并清属性", () => {
  const win = fakeWindow();
  const root = fakeRoot();
  const off = installModifierState(win as any, root as any);
  win.fire("keydown", { ctrlKey: true });
  off();
  assert.equal(win.count(), 0);
  assert.equal(root.has(MOD_CTRL_ATTR), false);
});

test("状态没变时不写根属性（打字热路径上每拍都带 ctrlKey，重复写会白白触发样式失效）", () => {
  const win = fakeWindow();
  const root = fakeRoot();
  installModifierState(win as any, root as any);
  for (let i = 0; i < 5; i += 1) win.fire("keydown", { ctrlKey: true });
  assert.equal(root.writes.count, 1, "按住期间只写一次");
  for (let i = 0; i < 5; i += 1) win.fire("keyup", { ctrlKey: false });
  assert.equal(root.writes.count, 2, "松开后只清一次");
  win.fire("mousemove", { ctrlKey: false });
  assert.equal(root.writes.count, 2, "没按 ⌃ 的鼠标移动不写");
});
