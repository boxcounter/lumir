// src/popup-nav.ts 的单测（change propose-popup-nav-contract-dec11 的 tasks 1.2）。
//
// 判的是纯逻辑：popupNavIntent 的 键 × 修饰 × 组合期 表驱动、moveCursor 的 长度 × 位置 × enabled 矩阵、
// bindPopupNav 的就地分派顺序（组合期 → 前置 → 层栈 → 导航键）与 bindFocusLeave 的被动关闭判据。
// 真实 DOM 上的行为归 tests/visual/scenes/popup-nav-matrix.spec.ts。每条判据的反向必红见
// .local/missions/impl-popup-nav-contract-dec11/（把钳制改成环绕、去掉组合期判断，对应用例必须判红）。

import assert from "node:assert/strict";
import { test } from "node:test";
import { createEscapeRouter } from "../../src/escape-router.ts";
import {
  bindFocusLeave,
  bindPopupNav,
  bindPopupPointer,
  installPointerTracker,
  moveCursor,
  pointerCoordsChanged,
  pointerMoved,
  pointerRowIndex,
  resetPointerTracker,
  popupNavIntent,
  type PopupNavKeyEvent,
  type PopupNavSpec,
} from "../../src/popup-nav.ts";

function key(init: Partial<PopupNavKeyEvent> & { key: string }): PopupNavKeyEvent {
  return { shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...init };
}

// ---------------------------------------------------------------------------
// popupNavIntent
// ---------------------------------------------------------------------------

test("popupNavIntent：↓ ≡ ⌃N → next，↑ ≡ ⌃P → prev，Enter → accept", () => {
  assert.equal(popupNavIntent(key({ key: "ArrowDown" })), "next");
  assert.equal(popupNavIntent(key({ key: "n", ctrlKey: true })), "next");
  assert.equal(popupNavIntent(key({ key: "ArrowUp" })), "prev");
  assert.equal(popupNavIntent(key({ key: "p", ctrlKey: true })), "prev");
  assert.equal(popupNavIntent(key({ key: "Enter" })), "accept");
});

test("popupNavIntent：带 ⇧ ⌘ ⌥ 的同名键不命中（⌃⇧N 是 composer 的扩选，⌘N / ⌥↓ 归别处）", () => {
  const cases: Array<Partial<PopupNavKeyEvent> & { key: string }> = [
    { key: "n", ctrlKey: true, shiftKey: true },
    { key: "p", ctrlKey: true, shiftKey: true },
    { key: "n", metaKey: true },
    { key: "p", metaKey: true },
    { key: "n", ctrlKey: true, metaKey: true },
    { key: "ArrowDown", altKey: true, code: "ArrowDown" },
    { key: "ArrowDown", shiftKey: true },
    { key: "ArrowUp", metaKey: true },
    { key: "ArrowUp", ctrlKey: true },
    { key: "Enter", shiftKey: true },
    { key: "Enter", metaKey: true },
    { key: "Enter", ctrlKey: true },
    { key: "Enter", altKey: true, code: "Enter" },
  ];
  for (const c of cases) assert.equal(popupNavIntent(key(c)), null, JSON.stringify(c));
});

test("popupNavIntent：无关键与裸 n / p 不命中", () => {
  for (const k of ["a", "n", "p", "Tab", "Escape", "g", "Delete", "ArrowLeft", " "]) {
    assert.equal(popupNavIntent(key({ key: k })), null, k);
  }
  assert.equal(popupNavIntent(key({ key: "g", ctrlKey: true })), null, "⌃G 归层栈，不是导航意图");
});

test("popupNavIntent：组合期整组让路（isComposing 与 keyCode 229 两条信号，含 WebKit 的 229 且 isComposing=false 形态）", () => {
  const keys: Array<Partial<PopupNavKeyEvent> & { key: string }> = [
    { key: "ArrowDown" },
    { key: "ArrowUp" },
    { key: "n", ctrlKey: true },
    { key: "p", ctrlKey: true },
    { key: "Enter" },
  ];
  for (const k of keys) {
    assert.equal(popupNavIntent(key({ ...k, isComposing: true })), null, `isComposing ${k.key}`);
    assert.equal(popupNavIntent(key({ ...k, keyCode: 229, isComposing: false })), null, `229 ${k.key}`);
    assert.notEqual(popupNavIntent(key({ ...k, keyCode: 13, isComposing: false })), null, `对照：非组合期照常命中 ${k.key}`);
  }
});

// ---------------------------------------------------------------------------
// moveCursor
// ---------------------------------------------------------------------------

test("moveCursor：长度 × 位置 属性矩阵——到端钳制、不环绕、恒在 [0, count-1]", () => {
  for (let count = 1; count <= 7; count += 1) {
    for (let current = 0; current < count; current += 1) {
      const down = moveCursor(count, current, 1);
      const up = moveCursor(count, current, -1);
      assert.equal(down, Math.min(count - 1, current + 1), `count=${count} cur=${current} ↓`);
      assert.equal(up, Math.max(0, current - 1), `count=${count} cur=${current} ↑`);
    }
    // 连按越过末项 / 首项：停住，不回卷
    let at = 0;
    for (let i = 0; i < count + 3; i += 1) at = moveCursor(count, at, 1);
    assert.equal(at, count - 1);
    for (let i = 0; i < count + 3; i += 1) at = moveCursor(count, at, -1);
    assert.equal(at, 0);
  }
});

test("moveCursor：空列表返回 -1", () => {
  assert.equal(moveCursor(0, 0, 1), -1);
  assert.equal(moveCursor(0, -1, -1), -1);
});

test("moveCursor：没有游标（current 越界）时缺省两个方向都落首个可用项（迁移前 quick-open / link-suggest 的口径）", () => {
  assert.equal(moveCursor(4, -1, 1), 0);
  assert.equal(moveCursor(4, -1, -1), 0, "↑ 也落首行：quick-open 无高亮行时的原行为（评审 r1 P3-3）");
  assert.equal(moveCursor(4, 9, 1), 0);
  assert.equal(moveCursor(4, 9, -1), 0);
});

test("moveCursor：当前项被禁用等同没有游标——落首个可用项（迁移前 link-suggest 的口径）", () => {
  const usable = (i: number): boolean => i !== 2;
  assert.equal(moveCursor(5, 2, 1, usable), 0, "↓");
  assert.equal(moveCursor(5, 2, -1, usable), 0, "↑ 也是首个可用项，不是沿方向找");
  assert.equal(moveCursor(5, 1, 1, usable), 3, "游标在可用项上：照常跳过禁用项");
});

test("moveCursor：directional 入口——没有游标时 ↓ 取首个、↑ 取最后一个可用项（键位面板的口径）", () => {
  assert.equal(moveCursor(4, -1, 1, undefined, "directional"), 0);
  assert.equal(moveCursor(4, -1, -1, undefined, "directional"), 3);
  assert.equal(moveCursor(5, -1, -1, (i) => i < 3, "directional"), 2);
  assert.equal(moveCursor(0, -1, -1, undefined, "directional"), -1);
});

test("moveCursor：被禁用项被跳过；到端无可去时留在原位；全禁用时留在原位", () => {
  const off = new Set([1, 2]);
  const enabled = (i: number): boolean => !off.has(i);
  assert.equal(moveCursor(5, 0, 1, enabled), 3, "跳过 1、2");
  assert.equal(moveCursor(5, 3, -1, enabled), 0);
  assert.equal(moveCursor(5, 4, 1, enabled), 4, "末项之后无可去");
  const tailOff = (i: number): boolean => i < 2;
  assert.equal(moveCursor(4, 1, 1, tailOff), 1, "后面全禁用：不动");
  assert.equal(moveCursor(3, 1, 1, () => false), 1, "全禁用：不动");
  assert.equal(moveCursor(3, -1, 1, () => false), -1, "全禁用且无游标：仍无游标");
  assert.equal(moveCursor(5, -1, 1, enabled), 0);
  assert.equal(moveCursor(5, -1, -1, (i) => i < 3), 0, "无游标 ↑（缺省入口）：首个可用项");
});

// ---------------------------------------------------------------------------
// bindPopupNav / bindFocusLeave
// ---------------------------------------------------------------------------

interface FakeEvent extends PopupNavKeyEvent {
  defaultPrevented: boolean;
  preventDefault(): void;
}

function ev(init: Partial<PopupNavKeyEvent> & { key: string }): FakeEvent {
  const e = {
    ...key(init),
    defaultPrevented: false,
    preventDefault() {
      e.defaultPrevented = true;
    },
  };
  return e as FakeEvent;
}

function fakeHost(): {
  host: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  fire(type: string, event: unknown): void;
  count(type: string): number;
} {
  const map = new Map<string, Array<(e: Event) => void>>();
  return {
    host: {
      addEventListener(type: string, listener: unknown) {
        map.set(type, [...(map.get(type) ?? []), listener as (e: Event) => void]);
      },
      removeEventListener(type: string, listener: unknown) {
        map.set(type, (map.get(type) ?? []).filter((l) => l !== listener));
      },
    },
    fire(type, event) {
      for (const l of [...(map.get(type) ?? [])]) l(event as Event);
    },
    count: (type) => (map.get(type) ?? []).length,
  };
}

function harness(init: { count?: number; cursor?: number; enabled?: PopupNavSpec["enabled"] } = {}) {
  const state = { cursor: init.cursor ?? 0, accepted: [] as number[], sets: [] as number[], extras: 0, pre: 0, moves: 0 };
  const router = createEscapeRouter();
  const closes = { n: 0 };
  router.push({ id: "t", close: () => { closes.n += 1; } });
  const fake = fakeHost();
  const spec: PopupNavSpec = {
    count: () => init.count ?? 4,
    cursor: () => state.cursor,
    setCursor(i) {
      state.cursor = i;
      state.sets.push(i);
    },
    accept(i) {
      state.accepted.push(i);
    },
    enabled: init.enabled,
  };
  const unbind = bindPopupNav(fake.host, spec, router);
  return { state, fake, spec, router, closes, unbind, press: (e: FakeEvent) => fake.fire("keydown", e) };
}

test("bindPopupNav：↑↓ 与 ⌃N / ⌃P 轨迹逐拍一致（7 键序列），被消费的键 preventDefault", () => {
  const seq: Array<Partial<PopupNavKeyEvent> & { key: string }> = [
    { key: "ArrowDown" }, { key: "ArrowDown" }, { key: "ArrowUp" }, { key: "ArrowUp" }, { key: "ArrowUp" },
    { key: "ArrowDown" }, { key: "ArrowDown" },
  ];
  const ctrl = seq.map((k) => (k.key === "ArrowDown" ? { key: "n", ctrlKey: true } : { key: "p", ctrlKey: true }));
  const trace = (keys: typeof seq): number[] => {
    const h = harness({ count: 3 });
    return keys.map((k) => {
      const e = ev(k);
      h.press(e);
      assert.equal(e.defaultPrevented, true, "导航键被消费");
      return h.state.cursor;
    });
  };
  assert.deepEqual(trace(seq), trace(ctrl));
  assert.deepEqual(trace(seq), [1, 2, 1, 0, 0, 1, 2]);
});

test("bindPopupNav：到端钳制时不调 setCursor（不触发无谓重绘），但键仍被消费", () => {
  const h = harness({ count: 2, cursor: 1 });
  const e = ev({ key: "ArrowDown" });
  h.press(e);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(h.state.sets, []);
});

test("bindPopupNav：Enter 调 accept(cursor) 并消费；accept 返回 false = 未消费", () => {
  const h = harness({ cursor: 2 });
  const e = ev({ key: "Enter" });
  h.press(e);
  assert.deepEqual(h.state.accepted, [2]);
  assert.equal(e.defaultPrevented, true);
  const h2 = harness();
  h2.spec.accept = () => false;
  const e2 = ev({ key: "Enter" });
  h2.press(e2);
  assert.equal(e2.defaultPrevented, false);
});

test("bindPopupNav：组合期不移动、不接受、不关闭、不消费（isComposing 与 keyCode 229 两种形态）", () => {
  for (const comp of [{ isComposing: true }, { keyCode: 229, isComposing: false }]) {
    const h = harness();
    for (const k of [
      { key: "ArrowDown" }, { key: "n", ctrlKey: true }, { key: "ArrowUp" }, { key: "Enter" },
      { key: "Escape" }, { key: "g", ctrlKey: true },
    ]) {
      const e = ev({ ...k, ...comp });
      h.press(e);
      assert.equal(e.defaultPrevented, false, `${k.key} ${JSON.stringify(comp)}`);
    }
    assert.deepEqual([h.state.sets, h.state.accepted, h.closes.n], [[], [], 0]);
  }
});

test("bindPopupNav：Esc 与 ⌃G 经同一层栈关闭，且关闭后同一拍不再走导航", () => {
  for (const k of [{ key: "Escape" }, { key: "g", ctrlKey: true }]) {
    const h = harness();
    const e = ev(k);
    h.press(e);
    assert.equal(h.closes.n, 1, JSON.stringify(k));
    assert.equal(e.defaultPrevented, true);
    assert.deepEqual(h.state.sets, []);
  }
});

test("bindPopupNav：blocks 为真（输入法确认窗）时整拍让路，且每拍都被调用（状态机要逐拍推进）", () => {
  const h = harness();
  let calls = 0;
  h.spec.blocks = () => {
    calls += 1;
    return calls === 2;
  };
  h.press(ev({ key: "ArrowDown" }));
  h.press(ev({ key: "ArrowDown" })); // 被确认窗吞
  h.press(ev({ key: "ArrowDown" }));
  assert.equal(calls, 3);
  assert.deepEqual(h.state.sets, [1, 2], "第二拍被吞，第三拍从 1 走到 2");
});

test("bindPopupNav：preempt 先于层栈：返回 true 则整拍到此为止（vault 确认态「先撤确认」）", () => {
  const h = harness();
  h.spec.preempt = (event) => event.key === "Escape";
  const e = ev({ key: "Escape" });
  h.press(e);
  assert.equal(h.closes.n, 0, "层没关");
});

test("bindPopupNav：beforeMove 在读 cursor 之前调用（取消确认态会改游标）", () => {
  const h = harness({ count: 5, cursor: 2 });
  h.spec.beforeMove = () => {
    h.state.cursor = 0; // 模拟「取消确认态把游标放回原位」
  };
  h.press(ev({ key: "ArrowDown" }));
  assert.equal(h.state.cursor, 1, "位移从 beforeMove 之后的游标算起");
});

test("bindPopupNav：extra 处理浮层自有键，返回 true 才消费；未处理的键不被吞", () => {
  const h = harness();
  const seen: string[] = [];
  h.spec.extra = (_event, token) => {
    seen.push(token);
    return token === "Delete";
  };
  const del = ev({ key: "Delete" });
  const tab = ev({ key: "Tab" });
  h.press(del);
  h.press(tab);
  assert.equal(del.defaultPrevented, true);
  assert.equal(tab.defaultPrevented, false);
  assert.deepEqual(seen, ["Delete", "Tab"]);
});

test("bindPopupNav：组合期内浮层自有键（Delete / Backspace）也不触发 extra", () => {
  const h = harness();
  let extras = 0;
  h.spec.extra = () => {
    extras += 1;
    return true;
  };
  for (const comp of [{ isComposing: true }, { keyCode: 229, isComposing: false }]) {
    const e = ev({ key: "Backspace", ...comp });
    h.press(e);
    assert.equal(e.defaultPrevented, false);
  }
  assert.equal(extras, 0);
});

test("bindPopupNav：enabled 跳过被禁用项", () => {
  const h = harness({ count: 4, enabled: (i) => i !== 1 });
  h.press(ev({ key: "ArrowDown" }));
  assert.equal(h.state.cursor, 2);
});

test("bindPopupNav：空列表时导航键被消费但不动；解绑后不再响应", () => {
  const h = harness({ count: 0 });
  const e = ev({ key: "ArrowDown" });
  h.press(e);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(h.state.sets, []);
  h.unbind();
  assert.equal(h.fake.count("keydown"), 0);
});

test("bindFocusLeave：焦点移到宿主之外的节点才被动关闭；relatedTarget 为空或在宿主内不关", () => {
  const fake = fakeHost();
  const inside = { id: "in" } as unknown as Node;
  const outside = { id: "out" } as unknown as Node;
  let left = 0;
  const unbind = bindFocusLeave(
    fake.host as unknown as HTMLElement,
    () => {
      left += 1;
    },
    { probe: { isNode: (x): x is Node => x === inside || x === outside, contains: (x) => x === inside } },
  );
  fake.fire("focusout", { relatedTarget: inside });
  fake.fire("focusout", { relatedTarget: null });
  assert.equal(left, 0);
  fake.fire("focusout", { relatedTarget: outside });
  assert.equal(left, 1);
  unbind();
  assert.equal(fake.count("focusout"), 0);
});

test("bindFocusLeave：触发钮——鼠标按下触发钮引起的焦点移动不关（让触发钮自己的 click 去开合），键盘移到触发钮照常关", () => {
  const fake = fakeHost();
  const docFake = fakeHost();
  const trigger = { id: "chip" } as unknown as Node;
  const outside = { id: "out" } as unknown as Node;
  let left = 0;
  bindFocusLeave(
    fake.host as unknown as HTMLElement,
    () => {
      left += 1;
    },
    {
      trigger: { contains: (x: Node | null) => x === trigger } as unknown as HTMLElement,
      doc: docFake.host as unknown as Document,
      probe: { isNode: (x): x is Node => x === trigger || x === outside, contains: () => false },
    },
  );
  // 鼠标按在触发钮上 → 随后焦点移到触发钮：不关
  docFake.fire("mousedown", { target: trigger });
  fake.fire("focusout", { relatedTarget: trigger });
  assert.equal(left, 0, "鼠标按触发钮：不关");
  // 同一次按下只豁免一次：键盘（⇧Tab）再移到触发钮，关
  fake.fire("focusout", { relatedTarget: trigger });
  assert.equal(left, 1, "键盘移到触发钮：关");
  // 鼠标按在别处，焦点移到别处：关
  docFake.fire("mousedown", { target: outside });
  fake.fire("focusout", { relatedTarget: outside });
  assert.equal(left, 2);
});

test("bindFocusLeave：鼠标按下触发钮来「打开」浮层后，键盘（⇧Tab）移回触发钮必须关闭（评审 r1 P2-1）", () => {
  const fake = fakeHost();
  const docFake = fakeHost();
  const trigger = { id: "chip" } as unknown as Node;
  let left = 0;
  bindFocusLeave(
    fake.host as unknown as HTMLElement,
    () => {
      left += 1;
    },
    {
      trigger: { contains: (x: Node | null) => x === trigger } as unknown as HTMLElement,
      doc: docFake.host as unknown as Document,
      probe: { isNode: (x): x is Node => x === trigger, contains: () => false },
    },
  );
  // 鼠标点 chip 打开浮层：mousedown → click（打开动作在 click 里）。焦点随后由 focusMenuCursor 移进浮层，浮层自己没有 focusout，
  // 「按下触发钮」标记若不在 click 复位就会一直挂着。
  docFake.fire("mousedown", { target: trigger });
  docFake.fire("click", { target: trigger });
  // 键盘 ⇧Tab：焦点从浮层项回到 chip → 算离开
  fake.fire("focusout", { relatedTarget: trigger });
  assert.equal(left, 1, "鼠标打开之后的 ⇧Tab 回触发钮必须关闭");
});

test("bindFocusLeave：浮层已开时鼠标按触发钮（mousedown → focusout → click）仍不关，让 click 去收起", () => {
  const fake = fakeHost();
  const docFake = fakeHost();
  const trigger = { id: "chip" } as unknown as Node;
  let left = 0;
  bindFocusLeave(
    fake.host as unknown as HTMLElement,
    () => {
      left += 1;
    },
    {
      trigger: { contains: (x: Node | null) => x === trigger } as unknown as HTMLElement,
      doc: docFake.host as unknown as Document,
      probe: { isNode: (x): x is Node => x === trigger, contains: () => false },
    },
  );
  docFake.fire("mousedown", { target: trigger });
  fake.fire("focusout", { relatedTarget: trigger });
  docFake.fire("click", { target: trigger });
  assert.equal(left, 0);
});

// ---------------------------------------------------------------------------
// 指针接管游标（change popup-nav-pointer-cursor-dec16）
// ---------------------------------------------------------------------------

interface FakeMouse {
  clientX: number;
  clientY: number;
  target: unknown;
}
const mouse = (clientX: number, clientY: number, target: unknown = "row-0"): FakeMouse => ({ clientX, clientY, target });

/** 目标是字符串 "row-N" 的行映射；其他（"gap" / "disabled-2"）不是可接管行。 */
function pointerHarness(init: { cursor?: number; enabled?: PopupNavSpec["enabled"] } = {}) {
  resetPointerTracker();
  const state = { cursor: init.cursor ?? 0, sets: [] as number[], before: 0, accepted: 0 };
  const fake = fakeHost();
  const spec: PopupNavSpec = {
    count: () => 5,
    cursor: () => state.cursor,
    setCursor(i) {
      state.cursor = i;
      state.sets.push(i);
    },
    accept() {
      state.accepted += 1;
    },
    beforeMove() {
      state.before += 1;
    },
    enabled: init.enabled,
    pointerTarget: (target) => {
      const m = /^row-(\d)$/.exec(String(target));
      return m === null ? null : Number(m[1]);
    },
  };
  const unbind = bindPopupNav(fake.host, spec, createEscapeRouter());
  return { state, fake, unbind, move: (m: FakeMouse) => fake.fire("mousemove", m) };
}

test("pointerCoordsChanged：x / y 任一不同才算变化；没有上一次坐标（null）算变化（harness Skill 候选的既有口径）", () => {
  assert.equal(pointerCoordsChanged(10, 20, 10, 20), false);
  assert.equal(pointerCoordsChanged(10, 20, 11, 20), true);
  assert.equal(pointerCoordsChanged(10, 20, 10, 21), true);
  assert.equal(pointerCoordsChanged(null, null, 0, 0), true);
});

test("指针接管：坐标真实变化 → 游标移到指针所在行，不 accept", () => {
  const h = pointerHarness();
  h.move(mouse(5, 5, "row-0")); // 首拍只建基线
  h.move(mouse(5, 40, "row-3"));
  assert.deepEqual(h.state.sets, [3]);
  assert.equal(h.state.accepted, 0, "指针移动不是接受");
});

test("指针接管：同坐标 mousemove（WKWebView 在滚动 / 重排后对静止指针补发）不改游标", () => {
  const h = pointerHarness();
  h.move(mouse(5, 5, "row-0"));
  h.move(mouse(5, 5, "row-4"));
  h.move(mouse(5, 5, "row-2"));
  assert.deepEqual(h.state.sets, []);
});

test("指针接管：首拍（没有已知坐标）只建基线、不接管；之后的真实移动才接管", () => {
  const h = pointerHarness();
  h.move(mouse(7, 7, "row-4"));
  assert.deepEqual(h.state.sets, [], "浮层打开时静止指针所在行不抢初态");
  h.move(mouse(7, 8, "row-4"));
  assert.deepEqual(h.state.sets, [4]);
});

test("指针接管：不注册 mouseenter / mouseover（它们会在重排把行放到静止指针下时触发）", () => {
  const h = pointerHarness();
  assert.equal(h.fake.count("mouseenter"), 0);
  assert.equal(h.fake.count("mouseover"), 0);
  assert.equal(h.fake.count("mousemove"), 1);
});

test("指针接管：目标不是可接管行（空白 / 分隔线 / 非行区）不改游标，但仍更新坐标基线", () => {
  const h = pointerHarness();
  h.move(mouse(1, 1, "gap"));
  h.move(mouse(1, 2, "gap"));
  assert.deepEqual(h.state.sets, []);
  // 基线已是 (1,2)：同坐标落到行上不算移动
  h.move(mouse(1, 2, "row-3"));
  assert.deepEqual(h.state.sets, []);
});

test("指针接管：被 enabled 跳过的禁用项不接管", () => {
  const h = pointerHarness({ enabled: (i) => i !== 2 });
  h.move(mouse(1, 1, "row-0"));
  h.move(mouse(1, 9, "row-2"));
  assert.deepEqual(h.state.sets, []);
  h.move(mouse(1, 19, "row-3"));
  assert.deepEqual(h.state.sets, [3]);
});

test("指针接管：目标行就是当前游标行（含同一行内移动）→ 无操作，不调 setCursor 也不调 beforeMove（vault 确认态不被误取消）", () => {
  const h = pointerHarness({ cursor: 1 });
  h.move(mouse(1, 1, "row-1"));
  h.move(mouse(2, 3, "row-1"));
  h.move(mouse(4, 6, "row-1"));
  assert.deepEqual(h.state.sets, []);
  assert.equal(h.state.before, 0);
});

test("指针接管：移到另一行时先 beforeMove 再 setCursor", () => {
  const h = pointerHarness({ cursor: 1 });
  h.move(mouse(1, 1, "row-1"));
  h.move(mouse(1, 30, "row-3"));
  assert.equal(h.state.before, 1);
  assert.deepEqual(h.state.sets, [3]);
});

test("指针接管：解绑后卸掉 mousemove 监听", () => {
  const h = pointerHarness();
  h.unbind();
  assert.equal(h.fake.count("mousemove"), 0);
  assert.equal(h.fake.count("keydown"), 0);
});

test("指针接管：没有 pointerTarget 的浮层（候选类 / 旧形态）不挂 mousemove", () => {
  const fake = fakeHost();
  bindPopupNav(fake.host, { count: () => 1, cursor: () => 0, setCursor() {}, accept() {} }, createEscapeRouter());
  assert.equal(fake.count("mousemove"), 0);
});

test("bindPopupPointer：单独装配（键位面板这类自己处理 keydown 的浮层）", () => {
  resetPointerTracker();
  const fake = fakeHost();
  let cursor = 0;
  bindPopupPointer(fake.host, {
    cursor: () => cursor,
    setCursor: (i) => { cursor = i; },
    pointerTarget: (t) => ((t as unknown) === "r" ? 2 : null),
  });
  fake.fire("mousemove", mouse(0, 0, "x"));
  fake.fire("mousemove", mouse(0, 5, "r"));
  assert.equal(cursor, 2);
});

test("全局指针跟踪：同一事件只比较一次——全局捕获监听先写坐标，浮层监听读到的仍是『是否真实移动』的同一判定", () => {
  resetPointerTracker();
  const win = fakeHost();
  const dispose = installPointerTracker(win.host);
  const popup = fakeHost();
  let cursor = 0;
  bindPopupPointer(popup.host, {
    cursor: () => cursor,
    setCursor: (i) => { cursor = i; },
    pointerTarget: (t) => ((t as unknown) === "r1" ? 1 : null),
  });
  const deliver = (m: FakeMouse): void => {
    win.fire("mousemove", m); // 捕获阶段：全局先收
    popup.fire("mousemove", m);
  };
  deliver(mouse(3, 3, "x"));
  deliver(mouse(3, 9, "r1"));
  assert.equal(cursor, 1, "真实移动不会因全局监听先写坐标而被吃掉");
  cursor = 0;
  deliver(mouse(3, 9, "r1"));
  assert.equal(cursor, 0, "同坐标补发被忽略");
  dispose();
  assert.equal(win.count("mousemove"), 0);
});

test("全局指针跟踪：浮层打开前指针就有基线——打开后补发同坐标事件不接管；没有基线的首拍才只建基线", () => {
  resetPointerTracker();
  const win = fakeHost();
  installPointerTracker(win.host);
  win.fire("mousemove", mouse(10, 10, "x")); // 浮层还没开，指针已在这里
  assert.equal(pointerMoved(mouse(10, 10)), false);
  assert.equal(pointerMoved(mouse(11, 10)), true);
});

test("pointerRowIndex：目标在行内（后代也算）→ 行下标；不在任何行 → null", () => {
  const rowEls = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const inner = { closest: (sel: string) => (sel === ".row" ? rowEls[1] : null) };
  const outside = { closest: () => null };
  assert.equal(pointerRowIndex(inner, rowEls, ".row"), 1);
  assert.equal(pointerRowIndex(outside, rowEls, ".row"), null);
  assert.equal(pointerRowIndex(null, rowEls, ".row"), null);
  assert.equal(pointerRowIndex("text", rowEls, ".row"), null);
  // closest 命中了但不在登记行集合里（例如另一个浮层的同名类）→ null
  assert.equal(pointerRowIndex({ closest: () => ({ id: "z" }) }, rowEls, ".row"), null);
});
