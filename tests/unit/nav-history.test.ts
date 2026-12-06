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

type TraverseResult = NonNullable<ReturnType<typeof beginTraverse>>;

/** 模拟真实装载：成功导航后会话 path 变成目标（reloadSession 的职责）。 */
function push(s: EditorSession, path: string, line: number, external = false): void {
  commit(s, beginPush(s, { path, external }, line));
  Object.assign(s, { path, external });
}

function back(s: EditorSession, line: number): TraverseResult {
  const target = beginTraverse(s, "back", line);
  assert.ok(target);
  commit(s, target.pending);
  Object.assign(s, { path: target.entry.path, external: target.entry.external });
  return target;
}

function forward(s: EditorSession, line: number): TraverseResult {
  const target = beginTraverse(s, "forward", line);
  assert.ok(target);
  commit(s, target.pending);
  Object.assign(s, { path: target.entry.path, external: target.entry.external });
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
  // 失败不写历史：离开行也不更新（它只在成功 commit 时才落账）。
  assert.deepEqual(current(s), { path: "a.md", external: false, line: 1 });
  assert.equal(canForward(s), true, "失败不得截断已有的 Forward");
});

test("首次导航失败不 seed：空历史保持空", () => {
  const s = session("a.md");
  const failed = beginPush(s, { path: "missing.md", external: false }, 7);
  abort(s, failed);
  assert.equal(current(s), undefined, "失败的首次导航不得种下 A");
  assert.equal(canBack(s), false);
  assert.equal(canForward(s), false);
});

test("既有栈失败逐项不变：push 与 traverse 都不改 entries / index / 离开行", () => {
  const s = session("a.md");
  push(s, "b.md", 1); // [a(line 1), b]，当前 b
  back(s, 2); // b.line=2，index=0，当前 a
  const before = current(s);
  assert.deepEqual(before, { path: "a.md", external: false, line: 1 });

  const failedPush = beginPush(s, { path: "missing.md", external: false }, 9);
  abort(s, failedPush);
  assert.deepEqual(current(s), before);
  assert.equal(canForward(s), true, "失败 push 不得截断 Forward");

  const failedTraverse = beginTraverse(s, "forward", 8);
  assert.ok(failedTraverse !== undefined);
  abort(s, failedTraverse.pending);
  assert.deepEqual(current(s), before, "失败 traverse 不得写离开行");
  assert.equal(canForward(s), true, "失败 traverse 不得移动 index");

  // 下一次成功 Forward 读到的仍是 B 上次成功离开时的行 2，不是失败尝试的 8。
  const target = forward(s, 10);
  assert.deepEqual(target.entry, { path: "b.md", external: false, line: 2 });
});

test("不可用的 traverse 不写离开行", () => {
  const s = session("a.md");
  push(s, "b.md", 1);
  const before = current(s);
  assert.equal(beginTraverse(s, "forward", 9), undefined, "已在栈尾：没有可去目标");
  assert.deepEqual(current(s), before);
});

test("pending 期间改名：seed 随 remapAll 迁移，成功后 Back 打开新路径", () => {
  const s = session("dir/a.md");
  const pending = beginPush(s, { path: "dir/b.md", external: false }, 5);
  remapAll([s], "dir", "moved");
  s.path = "moved/a.md";
  commit(s, pending);
  s.path = "moved/b.md";
  const target = back(s, 6);
  assert.deepEqual(target.entry, { path: "moved/a.md", external: false, line: 5 });
});

test("快速连点 / 迟到回包：旧 token 的 commit / abort 不影响新 pending", () => {
  const s = session("a.md");
  const first = beginPush(s, { path: "b.md", external: false }, 1);
  const second = beginPush(s, { path: "c.md", external: false }, 2);
  commit(s, first); // 旧应答迟到：必须整体作废
  assert.equal(current(s), undefined, "旧 commit 不得先 seed A 或写入 B");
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
