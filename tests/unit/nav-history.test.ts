// per-tab 文档访问历史的纯状态机（change unify-document-navigation-dec06）。
//
// 这一层不碰 DOM / 编辑器 / IPC：A→B→Back→Forward、Back 后 C 截断、失败 / 快速连点不写乱序、
// 关闭 / 重命名 / 外部只读的身份与路径迁移都能在毫秒级单测里驱动。真实 EditorView + 生产
// openFile 的接线由 tests/visual/scenes/unify-document-navigation-dec06.spec.ts 判。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorSession } from "../../src/editor.ts";
import {
  abort,
  beginPush,
  beginTraverse,
  canBack,
  canForward,
  clear,
  commit,
  current,
  remapAll,
} from "../../src/nav-history.ts";

function session(path: string | undefined, external = false): EditorSession {
  return { path, external } as EditorSession;
}

/** 模拟真实装载：成功导航后会话 path 变成目标（reloadSession 的职责）。 */
function push(s: EditorSession, path: string, line: number, external = false): void {
  commit(s, beginPush(s, { path, external }, line));
  s.path = path;
  s.external = external;
}

function back(s: EditorSession, line: number): ReturnType<typeof beginTraverse> {
  const target = beginTraverse(s, "back", line)!;
  commit(s, target.pending);
  s.path = target.entry.path;
  s.external = target.entry.external;
  return target;
}

function forward(s: EditorSession, line: number): ReturnType<typeof beginTraverse> {
  const target = beginTraverse(s, "forward", line)!;
  commit(s, target.pending);
  s.path = target.entry.path;
  s.external = target.entry.external;
  return target;
}

test("A→B→Back→Forward：Back/Forward 只移动当前标签的 index，不 push 新 entry", () => {
  const s = session("a.md");
  push(s, "b.md", 10);
  assert.deepEqual(current(s), { path: "b.md", external: false });
  assert.equal(canBack(s), true);
  assert.equal(canForward(s), false);

  const back1 = back(s, 20);
  assert.deepEqual(back1.entry, { path: "a.md", external: false, line: 10 });
  assert.deepEqual(current(s), { path: "a.md", external: false, line: 10 });
  assert.equal(canBack(s), false);
  assert.equal(canForward(s), true);

  const forward1 = forward(s, 30);
  assert.deepEqual(forward1.entry, { path: "b.md", external: false, line: 20 });
  assert.deepEqual(current(s), { path: "b.md", external: false, line: 20 });
  assert.equal(canBack(s), true);
  assert.equal(canForward(s), false);

  // 离开 A 时又记了 30；Forward 回来仍用离开 B 时的 20。
  const back2 = beginTraverse(s, "back", 40)!;
  assert.deepEqual(back2.entry, { path: "a.md", external: false, line: 30 });
});

test("Back 后普通导航截断 Forward；Back 后没有新导航则 Forward 仍在", () => {
  const s = session("a.md");
  push(s, "b.md", 1);
  push(s, "c.md", 2);
  assert.deepEqual(current(s), { path: "c.md", external: false });

  back(s, 3);
  assert.equal(canForward(s), true);
  assert.deepEqual(current(s), { path: "b.md", external: false, line: 2 });

  // Back 到 B 后再普通导航到 D：C 被截断。
  push(s, "d.md", 4);
  assert.equal(canForward(s), false);
  assert.equal(canBack(s), true);
  back(s, 5);
  assert.deepEqual(current(s), { path: "b.md", external: false, line: 4 });
});

test("同一目标重复导航不产生第二条 entry", () => {
  const s = session("a.md");
  push(s, "b.md", 1);
  push(s, "b.md", 2);
  // 若重复入栈，Back 会先回到 b 自己；正确行为是直接回到 a。
  const target = back(s, 3);
  assert.deepEqual(target.entry, { path: "a.md", external: false, line: 1 });
  assert.equal(canBack(s), false);
});

test("失败 / abort：不写 entry、不截断 Forward、不移动 index", () => {
  const s = session("a.md");
  push(s, "b.md", 1);
  back(s, 2);
  assert.equal(canForward(s), true);

  const failed = beginPush(s, { path: "missing.md", external: false }, 3);
  abort(s, failed);
  // 离开行是「当前光标位置」的捕获，失败导航也如实更新（A 仍在前台，3 就是它的当前位置）。
  assert.deepEqual(current(s), { path: "a.md", external: false, line: 3 });
  assert.equal(canForward(s), true, "失败不得截断已有的 Forward");
});

test("快速连点 / 迟到回包：旧 token 的 commit / abort 不影响新 pending", () => {
  const s = session("a.md");
  const first = beginPush(s, { path: "b.md", external: false }, 1);
  const second = beginPush(s, { path: "c.md", external: false }, 2);
  commit(s, first); // 旧应答迟到：必须整体作废
  assert.equal(current(s)?.path, "a.md", "旧 commit 不得先写入 B");
  commit(s, second);
  assert.equal(current(s)?.path, "c.md");
  const back = beginTraverse(s, "back", 3)!;
  assert.equal(back.entry.path, "a.md", "只有 C 入栈，Back 直接回 A");

  const third = beginPush(s, { path: "d.md", external: false }, 4);
  const fourth = beginPush(s, { path: "e.md", external: false }, 5);
  abort(s, third); // 旧 abort 不得清掉新 pending
  commit(s, fourth);
  assert.equal(current(s)?.path, "e.md");
});

test("空工作区不记无路径占位：第一次导航只产生目标 entry，Back 不可用", () => {
  const s = session(undefined);
  assert.equal(current(s), undefined);
  push(s, "a.md", 1);
  assert.deepEqual(current(s), { path: "a.md", external: false });
  assert.equal(canBack(s), false);

  // 下一次导航把 A 种成前一 entry，Back 才回得去。
  push(s, "b.md", 2);
  assert.equal(canBack(s), true);
  const target = back(s, 3);
  // A 的离开行是「离开 A 去 B」那一刻的 2，不是第一次打开时的 1。
  assert.deepEqual(target.entry, { path: "a.md", external: false, line: 2 });
});

test("clear：关闭 / 新标签 / vault 换代后历史为空，不继承旧 entry", () => {
  const s = session("a.md");
  push(s, "b.md", 1);
  clear(s);
  assert.equal(current(s), undefined);
  assert.equal(canBack(s), false);
  assert.equal(canForward(s), false);

  s.path = "c.md";
  push(s, "d.md", 2);
  const target = back(s, 3);
  assert.equal(target.entry.path, "c.md", "旧 A/B 不得残留");
});

test("重命名 / 目录移动：内部 entry 同步重映射，外部绝对路径不动", () => {
  const s = session("dir/a.md");
  push(s, "dir/b.md", 1);
  push(s, "/outside/readme.md", 2, true);
  assert.equal(current(s)?.external, true);

  // 文件改名：当前 entry（外部）不受影响。
  remapAll([s], "dir/a.md", "dir/a2.md");
  const back1 = back(s, 3);
  assert.equal(back1.entry.path, "dir/b.md");
  const back2 = back(s, 4);
  assert.equal(back2.entry.path, "dir/a2.md", "A 的改名必须写进历史");
  assert.equal(canBack(s), false);

  // 目录移动：前缀下的所有内部 entry 一起迁移。
  remapAll([s], "dir", "moved");
  const forward1 = forward(s, 5);
  assert.equal(forward1.entry.path, "moved/b.md");
  const forward2 = forward(s, 6);
  assert.equal(forward2.entry.path, "/outside/readme.md", "外部只读路径不参与 vault 重映射");
  assert.equal(forward2.entry.external, true);
});

test("canBack / canForward 的边界：单 entry 两边都不可用", () => {
  const s = session("a.md");
  commit(s, beginPush(s, { path: "a.md", external: false }, 1));
  assert.equal(canBack(s), false);
  assert.equal(canForward(s), false);
  assert.equal(beginTraverse(s, "back", 2), undefined);
  assert.equal(beginTraverse(s, "forward", 2), undefined);
});
