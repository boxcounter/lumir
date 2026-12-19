// pin 标签（change add-pinned-tabs-dec19）：数据模型、显示顺序、批量关闭目标集、持久化快照与恢复口径。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendPinsInOrder,
  applyStoredPins,
  canPin,
  displayOrder,
  isPinned,
  pinSession,
  pinnedPaths,
  repinAtEnd,
  togglePin,
  unpinSession,
} from "../../src/tab-order.ts";
import {
  closeAllTargets,
  closeOtherTargets,
  closeRightTargets,
  visibleTabsOf,
} from "../../src/tabs.ts";
import { paneSnapshot, restorePlan, sameSnapshot } from "../../src/vault-switcher.ts";
import { KEYLESS_COMMAND_IDS, COMMAND_IDS, TAB_COMMAND_IDS } from "../../src/keys.ts";
import type { EditorSession } from "../../src/editor.ts";

const s = (path: string | undefined, over: Partial<EditorSession> = {}): EditorSession =>
  ({ path, dirty: false, ...over }) as unknown as EditorSession;
const paths = (list: readonly EditorSession[]): Array<string | undefined> => list.map((x) => x.path);

test("pin 追加在 pin 顺序末尾；显示顺序 = pinned（pin 顺序）在前 + 未 pin（打开顺序）在后", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((p) => s(p + ".md"));
  const open = [a, b, c, d];
  assert.deepEqual(paths(displayOrder(open)), ["a.md", "b.md", "c.md", "d.md"]);
  assert.equal(pinSession(c), true);
  assert.equal(pinSession(b), true);
  assert.deepEqual(paths(displayOrder(open)), ["c.md", "b.md", "a.md", "d.md"], "先 pin 的在前");
  assert.deepEqual(paths(open), ["a.md", "b.md", "c.md", "d.md"], "打开顺序不因 pin 改变");
});

test("unpin 回到未 pin 组按打开顺序的位置；重复 pin / unpin 是空动作", () => {
  const [a, b, c] = ["a", "b", "c"].map((p) => s(p + ".md"));
  const open = [a, b, c];
  pinSession(c);
  assert.equal(pinSession(c), false, "已 pin 再 pin 空动作");
  assert.equal(unpinSession(a), false, "未 pin 再 unpin 空动作");
  assert.equal(unpinSession(c), true);
  assert.deepEqual(paths(displayOrder(open)), ["a.md", "b.md", "c.md"]);
  assert.equal(isPinned(c), false);
});

test("vault 外只读标签与无路径占位会话不能 pin（togglePin 空动作）", () => {
  const ext = s("/tmp/x.md", { external: true });
  const blank = s(undefined);
  assert.equal(canPin(ext), false);
  assert.equal(togglePin(ext), false);
  assert.equal(togglePin(blank), false);
  assert.equal(isPinned(ext), false);
  assert.equal(togglePin(s("a.md")), true);
});

test("批量关闭目标集跳过 pin；全 pin 时三条均为空", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((p) => s(p + ".md"));
  const open = [a, b, c, d];
  pinSession(d);
  // 显示顺序 d, a, b, c
  assert.deepEqual(paths(closeOtherTargets(open, b)), ["a.md", "c.md"]);
  assert.deepEqual(paths(closeRightTargets(open, a)), ["b.md", "c.md"], "右侧按显示顺序、不含 pin");
  assert.deepEqual(paths(closeRightTargets(open, d)), ["a.md", "b.md", "c.md"]);
  assert.deepEqual(paths(closeAllTargets(open)), ["a.md", "b.md", "c.md"]);
  [a, b, c].forEach(pinSession);
  assert.deepEqual(closeOtherTargets(open, a), []);
  assert.deepEqual(closeRightTargets(open, d), []);
  assert.deepEqual(closeAllTargets(open), []);
});

test("visibleTabsOf 即显示顺序（⌘1–9 / 循环 / 序号提示的共同来源）", () => {
  const [a, b] = ["a", "b"].map((p) => s(p + ".md"));
  pinSession(b);
  assert.deepEqual(paths(visibleTabsOf([s(undefined), a, b])), ["b.md", "a.md"]);
});

test("跨 pane 移动 / 并 pane 重排 pin 顺序", () => {
  const [p1, p2, q1, q2] = ["p1", "p2", "q1", "q2"].map((p) => s(p + ".md"));
  pinSession(q1); // 即便 Q 先 pin
  pinSession(p1);
  pinSession(p2);
  pinSession(q2);
  appendPinsInOrder([p1, p2]);
  appendPinsInOrder([q1, q2]);
  assert.deepEqual(paths(displayOrder([p1, p2, q1, q2])), ["p1.md", "p2.md", "q1.md", "q2.md"]);
  repinAtEnd(p1);
  assert.deepEqual(paths(displayOrder([p1, p2, q1, q2])), ["p2.md", "q1.md", "q2.md", "p1.md"]);
  const loose = s("z.md");
  repinAtEnd(loose);
  assert.equal(isPinned(loose), false, "未 pin 的不因 repin 变 pin");
});

test("快照：pinned 按 pin 顺序入盘且是 tabs 的子集；vault 外只读不入盘；未 pin 时写空数组", () => {
  const [a, b, c] = ["a", "b", "c"].map((p) => s(p + ".md"));
  const ext = s("/tmp/e.md", { external: true });
  pinSession(c);
  pinSession(a);
  const snap = paneSnapshot({ sessions: [a, b, c, ext], activePath: "b.md" });
  assert.deepEqual(snap, { tabs: ["a.md", "b.md", "c.md"], pinned: ["c.md", "a.md"], active: "b.md" });
  assert.deepEqual(pinnedPaths([a, b, c, ext]), ["c.md", "a.md"]);
  assert.deepEqual(paneSnapshot({ sessions: [b], activePath: null as never }).pinned, []);
});

test("sameSnapshot：pin 顺序变化也算变化（触发写盘）", () => {
  const base = { tabs: ["a.md", "b.md"], pinned: ["a.md"], active: null };
  const mk = (pinned: string[]) => ({ panes: [{ ...base, pinned }], ratio: 0.5, harnessPane: false });
  assert.equal(sameSnapshot(mk(["a.md"]), mk(["a.md"])), true);
  assert.equal(sameSnapshot(mk(["a.md"]), mk([])), false);
  assert.equal(sameSnapshot(mk(["a.md", "b.md"]), mk(["b.md", "a.md"])), false);
});

test("恢复：按存储 pin 顺序落 pin，打开顺序不变；restorePlan 不为 pin 改写 open", () => {
  const [a, b, c] = ["a", "b", "c"].map((p) => s(p + ".md"));
  applyStoredPins([c, b]);
  assert.deepEqual(paths(displayOrder([a, b, c])), ["c.md", "b.md", "a.md"]);
  const plan = restorePlan(
    { tabs: ["a.md", "b.md", "c.md"], pinned: ["c.md", "b.md"], active: "a.md" },
    new Set(["a.md", "c.md"]),
  );
  assert.deepEqual(plan.open, ["a.md", "c.md"]);
  assert.equal(plan.skipped, 1);
});

test("tab.toggle-pin：默认不绑键（KEYLESS）、属标签命令族、在 COMMAND_IDS 里", () => {
  assert.ok((KEYLESS_COMMAND_IDS as readonly string[]).includes("tab.toggle-pin"));
  assert.ok((TAB_COMMAND_IDS as readonly string[]).includes("tab.toggle-pin"));
  assert.ok((COMMAND_IDS as readonly string[]).includes("tab.toggle-pin"));
});
