// src/escape-router.ts 的单测（change fix-escape-overlay-close-oct24 的 tasks 2.3 / 3.5）。
//
// 这一层判的是**纯逻辑**：准入矩阵（键 × 修饰键 × 组合期 × 已消费）、层栈决策（0 / 1 / 2 层，
// 关栈顶、关闭恰一次、无层时只 `preventDefault` 不关任何层）、幂等与顺序。真实 DOM 上的监听链
// （就地处理器先于兜底运行、真实 `KeyboardEvent` 的 `isComposing`）归
// `tests/visual/scenes/escape-admission.spec.ts`；真机层归场景 238 / 239。三者分工的理由同
// tests/unit/README.md：纯函数层能把每种输入的口径钉死，DOM 层才能钉「谁先跑」。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createEscapeRouter,
  escapeDisposition,
  installEscapeRouter,
  focusPaneOf,
  quitDisposition,
  type EscapeKeyEvent,
  type EscapeLayer,
  type EscapeRouter,
} from "../../src/escape-router.ts";

/** 键事件的字面量替身：只承载准入判据读到的字段，`preventDefault` 置 `defaultPrevented`。 */
function keyEvent(init: Partial<EscapeKeyEvent> = {}): EscapeKeyEvent {
  const event: EscapeKeyEvent = {
    key: "Escape",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 27,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    ...init,
  };
  return event;
}

/** 记调用次数的层替身；`close` 的行为可按用例替换（抛错那条用在「栈前进」组）。 */
function layer(id: string, onClose?: () => void): EscapeLayer & { closes: number } {
  const record = {
    id,
    closes: 0,
    close() {
      record.closes += 1;
      onClose?.();
    },
  };
  return record;
}

/** 假 window：只需要 `addEventListener` / `removeEventListener` 与「按登记顺序派发」。 */
function fakeWindow(): {
  target: { addEventListener(t: "keydown", l: (e: Event) => void): void; removeEventListener(t: "keydown", l: (e: Event) => void): void };
  listeners: Array<(event: Event) => void>;
  dispatch(event: EscapeKeyEvent): void;
} {
  const listeners: Array<(event: Event) => void> = [];
  return {
    target: {
      addEventListener(_type, listener) {
        listeners.push(listener);
      },
      removeEventListener(_type, listener) {
        const at = listeners.indexOf(listener);
        if (at >= 0) listeners.splice(at, 1);
      },
    },
    listeners,
    dispatch(event) {
      for (const listener of [...listeners]) listener(event as unknown as Event);
    },
  };
}

test("escapeDisposition：非 Escape 一律 ignore（含拼写近邻与空串）", () => {
  for (const key of ["Enter", "Esc", "escape", "", "Tab"]) {
    assert.equal(escapeDisposition(keyEvent({ key })), "ignore", `key=${JSON.stringify(key)}`);
  }
});

test("escapeDisposition：输入法组合期归输入法（isComposing 与 keyCode 229 两条信号都要挡）", () => {
  assert.equal(escapeDisposition(keyEvent({ isComposing: true })), "ignore");
  assert.equal(escapeDisposition(keyEvent({ keyCode: 229 })), "ignore");
  // 组合期压过修饰键判断：组合中的 ⇧Escape 也不归关闭路由（归输入法）。
  assert.equal(escapeDisposition(keyEvent({ isComposing: true, shiftKey: true })), "ignore");
});

test("escapeDisposition：带修饰键只消费默认行为（swallow），不关层", () => {
  for (const init of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    assert.equal(escapeDisposition(keyEvent(init)), "swallow", JSON.stringify(init));
  }
  // 多修饰组合同路（⇧⌘Escape 也是「不是关闭意图」）。
  assert.equal(escapeDisposition(keyEvent({ shiftKey: true, metaKey: true })), "swallow");
});

test("escapeDisposition：无修饰的 Escape 才是关闭意图", () => {
  assert.equal(escapeDisposition(keyEvent()), "close");
});

test("handle：无层时消费默认行为但不关任何层（裁决 B——把「退出应用」这条缺陷路径堵死）", () => {
  const router = createEscapeRouter();
  const event = keyEvent();
  assert.equal(router.handle(event), true, "返回值 = 调用方要 preventDefault");
  assert.equal(event.defaultPrevented, true, "兜底必须消费默认行为，否则落到原生关窗链");
  assert.equal(router.top(), null, "无层时不得凭空产生层");
  assert.equal(router.size(), 0);
});

test("handle：一层时关闭它恰好一次，关闭后栈空", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  assert.equal(router.handle(keyEvent()), true);
  assert.equal(perm.closes, 1);
  assert.equal(router.top(), null, "层自己 close 时注销（或兜底 finally 兜住），栈必须前移");
  // 第二拍：无层，只消费。
  assert.equal(router.handle(keyEvent()), true);
  assert.equal(perm.closes, 1, "已关闭的层不得被再调一次");
});

test("handle：两层时只关栈顶（后打开者），一次一拍地往前收", () => {
  const router = createEscapeRouter();
  const first = layer("panel");
  const second = layer("permPop");
  router.push(first);
  router.push(second);
  assert.equal(router.handle(keyEvent()), true);
  assert.equal(second.closes, 1, "栈顶 = 最近打开的那一层");
  assert.equal(first.closes, 0, "MUST NOT 连带关闭下层");
  assert.equal(router.top(), first);
  assert.equal(router.handle(keyEvent()), true);
  assert.equal(first.closes, 1);
  assert.equal(router.top(), null);
});

test("handle：swallow 只消费默认行为、不关层、焦点与层序不变", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  for (const init of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    const event = keyEvent(init);
    assert.equal(router.handle(event), true, JSON.stringify(init));
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(perm.closes, 0, "带修饰键的 Escape MUST NOT 关层");
  assert.equal(router.top()?.id, "permPop");
});

test("handle：组合期不消费、不关层（按键留给输入法取消组合）", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    const event = keyEvent(init);
    assert.equal(router.handle(event), false, JSON.stringify(init));
    assert.equal(event.defaultPrevented, false, "组合期不 preventDefault");
  }
  assert.equal(perm.closes, 0);
});

test("handle：defaultPrevented 已置时让路（不重复消费、不关层）", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  const event = keyEvent({ defaultPrevented: true });
  assert.equal(router.handle(event), false);
  assert.equal(perm.closes, 0);
  assert.equal(router.top()?.id, "permPop", "让路时层栈不变");
});

test("handle：非 Escape 不动作（不消费、不关层）", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  const event = keyEvent({ key: "Enter" });
  assert.equal(router.handle(event), false);
  assert.equal(event.defaultPrevented, false);
  assert.equal(perm.closes, 0);
});

test("层栈：同 id 重复 push 只留一项且置顶（重复打开 = 提到最上层）", () => {
  const router = createEscapeRouter();
  const a1 = layer("panel");
  const b = layer("permPop");
  const a2 = layer("panel");
  router.push(a1);
  router.push(b);
  router.push(a2);
  assert.equal(router.size(), 2, "同 id 不重复入栈");
  assert.equal(router.top()?.id, "panel");
  router.handle(keyEvent());
  assert.equal(a2.closes, 1, "栈顶是最近一次打开的那个层对象");
  assert.equal(b.closes, 0);
  assert.equal(a1.closes, 0);
});

test("层栈：remove 幂等、未知 id 静默（关闭是幂等的）", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  router.remove("permPop");
  router.remove("permPop");
  router.remove("never-pushed");
  assert.equal(router.size(), 0);
  assert.equal(router.top(), null);
});

test("层栈：层 close 抛错时栈仍前进（一次异常不得卡死后续 Escape）", () => {
  const router = createEscapeRouter();
  const broken = layer("broken", () => {
    throw new Error("boom");
  });
  const next = layer("panel");
  // 坏层在栈顶（后打开者）：一次异常之后栈必须前移到下一层。
  router.push(next);
  router.push(broken);
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    assert.equal(router.handle(keyEvent()), true, "抛错也要按已消费返回（否则原生关窗链复活）");
    assert.equal(broken.closes, 1);
    assert.equal(router.top()?.id, "panel", "坏层必须离开栈顶");
    assert.equal(logged.length, 1, "异常要有诊断出口，不静默吞掉");
    assert.equal(router.handle(keyEvent()), true);
    assert.equal(next.closes, 1, "下一拍照常关下一层");
  } finally {
    console.error = originalError;
  }
});

test("装配顺序：兜底 MUST 最后装——先装的消费型监听器挡在它前面", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  const win = fakeWindow();
  // 模拟统一键位分发器（src/keys.ts）：命中绑定就 preventDefault。
  win.target.addEventListener("keydown", (event) => {
    (event as unknown as EscapeKeyEvent).preventDefault();
  });
  installEscapeRouter(win.target, router);
  const consumed = keyEvent();
  win.dispatch(consumed);
  assert.equal(perm.closes, 0, "被下游处理器消费的 Escape 不得再触发关层");

  // 未消费的事件落到兜底：照常关层。
  const win2 = fakeWindow();
  const router2 = createEscapeRouter();
  const layer2 = layer("permPop");
  router2.push(layer2);
  installEscapeRouter(win2.target, router2);
  win2.dispatch(keyEvent());
  assert.equal(layer2.closes, 1);
});

test("装配顺序：兜底装在下游处理器之前时，关层先发生（这条用例钉的是「必须最后装」的反例形态）", () => {
  // 反向形态的记录（不是推荐用法）：兜底先装 ⇒ 下游那个本来会消费事件的处理器
  // 看到的是 `defaultPrevented` 的事件、而层已经被关了。`escape-admission` 结构场景与
  // src/main.ts 的装配点（Keymap.attach 之后）共同保证运行期不会走到这个形态。
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  const win = fakeWindow();
  installEscapeRouter(win.target, router);
  const seen: boolean[] = [];
  win.target.addEventListener("keydown", (event) => {
    seen.push((event as unknown as EscapeKeyEvent).defaultPrevented);
  });
  win.dispatch(keyEvent());
  assert.equal(perm.closes, 1, "兜底抢在分发器之前：层已经被关");
  assert.deepEqual(seen, [true], "下游处理器看到的是已消费事件——这正是顺序反了的现场");
});

test("installEscapeRouter：返回的解绑函数真的摘掉监听（配置重绑时先解绑再重装）", () => {
  const router = createEscapeRouter();
  const perm = layer("permPop");
  router.push(perm);
  const win = fakeWindow();
  const detach = installEscapeRouter(win.target, router);
  assert.equal(win.listeners.length, 1);
  detach();
  assert.equal(win.listeners.length, 0);
  win.dispatch(keyEvent());
  assert.equal(perm.closes, 0, "解绑之后按键不再经过兜底");
});

test("installEscapeRouter：默认走应用级单例（组件在自己的开合点登记同一个实例）", async () => {
  const { escapeRouter } = await import("../../src/escape-router.ts");
  const win = fakeWindow();
  const detach = installEscapeRouter(win.target);
  try {
    const perm = layer("singleton-probe");
    escapeRouter.push(perm);
    win.dispatch(keyEvent());
    assert.equal(perm.closes, 1, "不传实例时必须绑到导出的 escapeRouter");
    assert.equal(escapeRouter.size(), 0, "关闭后自注销");
  } finally {
    escapeRouter.remove("singleton-probe");
    detach();
  }
});

test("handle：栈顶层的 close 只由 `handle` 调一次（就地处理器与兜底共用同一份实现）", () => {
  const router: EscapeRouter = createEscapeRouter();
  let calls = 0;
  router.push({
    id: "shared",
    close() {
      calls += 1;
      router.remove("shared");
    },
  });
  router.handle(keyEvent());
  assert.equal(calls, 1);
  router.handle(keyEvent());
  assert.equal(calls, 1, "层自己注销后，下一拍不得再调它");
});

// ── 就地键路径：与窗口兜底**同一条** `escapeRouter.handle`（M718 r1 P1-1 / r2 P1-1）──
//
// 这条组钉两件曾经各错一次的事：
//   - r1：就地路径必须对已消费（`defaultPrevented`）的事件让路，不重复消费、不关层；
//   - r2：就地路径必须按**层的打开序关栈顶**，不是「关事件所在的那一层」——不持焦的 hover
//     提示可以在下层保持焦点时后开（⌘P 先开、effort 提示后开），此时栈顶是提示。
// 实现上两者是同一个入口（组件不再各持一份「关本层」的分派），因此这组测试直接驱动
// `escapeRouter.handle` 并断言「谁被关」。

test("就地路径：已消费（defaultPrevented）的裸 Escape 让路——不重复消费、不关层", () => {
  const router = createEscapeRouter();
  let closes = 0;
  router.push({ id: "quick-open", close: () => (closes += 1) });
  const event = keyEvent({ defaultPrevented: true });
  assert.equal(router.handle(event), false, "已消费即让路（返回 false）");
  assert.equal(closes, 0, "MUST NOT 关层——更靠近目标的处理器已经消费了这一拍按键");
  assert.equal(event.defaultPrevented, true, "状态保持");
  assert.equal(router.top()?.id, "quick-open", "层栈原样");
});

test("就地路径：关**栈顶**而不是事件所在层——⌘P 先开、effort 提示后开时第一拍只收提示", () => {
  const router = createEscapeRouter();
  let quickOpenCloses = 0;
  let hintCloses = 0;
  // 打开序即栈序：⌘P 先开，不持焦的 effort 提示后开（焦点仍在 ⌘P 的输入框里）。
  router.push({ id: "quick-open", close: () => (quickOpenCloses += 1) });
  router.push({ id: "harness-eff-hint", close: () => (hintCloses += 1) });

  assert.equal(router.handle(keyEvent()), true);
  assert.equal(hintCloses, 1, "第一拍只收后开的提示");
  assert.equal(quickOpenCloses, 0, "先开的 ⌘P 必须保持（r2 P1-1 的缺陷形态是这里被关）");
  assert.equal(router.top()?.id, "quick-open");

  assert.equal(router.handle(keyEvent()), true);
  assert.equal(quickOpenCloses, 1, "第二拍才收 ⌘P");
  assert.equal(router.top(), null);
});

test("就地路径：修饰键只消费默认行为、不关层；组合期与别键一律让路（与兜底同一条判据）", () => {
  const router = createEscapeRouter();
  let closes = 0;
  router.push({ id: "probe", close: () => (closes += 1) });
  for (const init of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    const event = keyEvent(init);
    assert.equal(router.handle(event), true, JSON.stringify(init));
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(closes, 0, "⇧/⌘/⌃/⌥+Escape 不是关闭意图");
  for (const init of [{ isComposing: true }, { keyCode: 229 }, { key: "Enter" }]) {
    const event = keyEvent(init);
    assert.equal(router.handle(event), false, JSON.stringify(init));
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(closes, 0);
  assert.equal(router.top()?.id, "probe", "让路的几拍都没动层栈");
});

// ---------------------------------------------------------------------------
// ⌃G（change propose-popup-nav-contract-dec11 的 tasks 2.1–2.4）：与 Esc 同一层栈、同一准入、同一关闭函数；
// pane 层（harness 面板本体）豁免；没有可关的非 pane 层时不消费。
// ---------------------------------------------------------------------------

/** ⌃G 的键事件替身。 */
function ctrlG(init: Partial<EscapeKeyEvent> = {}): EscapeKeyEvent {
  return keyEvent({ key: "g", ctrlKey: true, keyCode: 71, ...init });
}

test("quitDisposition：只有仅带 Ctrl 的 g 是关闭意图（大小写不敏感）", () => {
  assert.equal(quitDisposition(ctrlG()), "close");
  assert.equal(quitDisposition(ctrlG({ key: "G" })), "close");
  assert.equal(quitDisposition(keyEvent({ key: "g" })), "ignore", "裸 g 是输入");
  for (const init of [{ shiftKey: true }, { metaKey: true }, { altKey: true }]) {
    assert.equal(quitDisposition(ctrlG(init)), "ignore", `⌃G + ${JSON.stringify(init)} 不是 ⌃G`);
  }
  assert.equal(quitDisposition(keyEvent({ key: "Escape" })), "ignore", "Esc 归 escapeDisposition");
});

test("quitDisposition：输入法组合期归输入法（与 Esc 同一份组合期判断）", () => {
  assert.equal(quitDisposition(ctrlG({ isComposing: true })), "ignore");
  assert.equal(quitDisposition(ctrlG({ keyCode: 229 })), "ignore");
});

test("handle：⌃G 关栈顶 popup、消费默认行为、关闭后离栈", () => {
  const router = createEscapeRouter();
  const a = layer("a");
  router.push(a);
  const event = ctrlG();
  assert.equal(router.handle(event), true);
  assert.equal(event.defaultPrevented, true);
  assert.equal(a.closes, 1);
  assert.equal(router.size(), 0);
});

test("handle：⌃G 与 Esc 结果逐项相同（同一关闭函数、同一栈）", () => {
  for (const make of [() => keyEvent(), () => ctrlG()]) {
    const router = createEscapeRouter();
    const a = layer("a");
    const b = layer("b");
    router.push(a);
    router.push(b);
    assert.equal(router.handle(make()), true);
    assert.deepEqual([a.closes, b.closes, router.size()], [0, 1, 1], "一次只关栈顶");
  }
});

test("handle：栈顶是 pane 层时 ⌃G 不关、不消费（面板收起只归 Esc）", () => {
  const router = createEscapeRouter();
  const pane = layer("pane");
  router.push({ ...pane, kind: "pane" });
  const event = ctrlG();
  assert.equal(router.handle(event), false);
  assert.equal(event.defaultPrevented, false, "⌃G 保持既有归属");
  assert.equal(pane.closes, 0);
  assert.equal(router.size(), 1);
  // Esc 仍然收 pane（既有语义不变）
  assert.equal(router.handle(keyEvent()), true);
  assert.equal(pane.closes, 1);
});

test("handle：pane 层之上有 popup 时 ⌃G 只关 popup，pane 留在栈里", () => {
  const router = createEscapeRouter();
  const pane = layer("pane");
  const pop = layer("pop");
  router.push({ ...pane, kind: "pane" });
  router.push(pop);
  assert.equal(router.handle(ctrlG()), true);
  assert.deepEqual([pop.closes, pane.closes, router.size()], [1, 0, 1]);
  assert.equal(router.handle(ctrlG()), false, "再按一次：栈顶变成 pane，⌃G 不再消费");
  assert.equal(pane.closes, 0);
});

test("handle：空栈时 ⌃G 不消费（保持 editor.keyboard-quit 等既有归属）", () => {
  const router = createEscapeRouter();
  const event = ctrlG();
  assert.equal(router.handle(event), false);
  assert.equal(event.defaultPrevented, false);
});

test("handle：⌃G 组合期 / 带 ⇧⌘⌥ / 已消费时都不关层", () => {
  for (const init of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { metaKey: true }, { altKey: true }, { defaultPrevented: true }]) {
    const router = createEscapeRouter();
    const a = layer("a");
    router.push(a);
    const event = ctrlG(init);
    assert.equal(router.handle(event), false, JSON.stringify(init));
    assert.equal(a.closes, 0, JSON.stringify(init));
    assert.equal(router.size(), 1);
    if (!("defaultPrevented" in init)) assert.equal(event.defaultPrevented, false, "未消费");
  }
});

test("handle：⌃G 的 close 抛错时栈仍前进（与 Esc 同一段 try/finally）", () => {
  const router = createEscapeRouter();
  const bad = layer("bad", () => {
    throw new Error("boom");
  });
  router.push(bad);
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(router.handle(ctrlG()), true);
  } finally {
    console.error = original;
  }
  assert.equal(router.size(), 0);
});

test("quitTop：关栈顶非 pane 层并返回 true；空栈或栈顶是 pane 时返回 false 且不关", () => {
  const router = createEscapeRouter();
  assert.equal(router.quitTop(), false);
  const pane = layer("pane");
  router.push({ ...pane, kind: "pane" });
  assert.equal(router.quitTop(), false);
  assert.equal(pane.closes, 0);
  const pop = layer("pop");
  router.push(pop);
  assert.equal(router.quitTop(), true);
  assert.equal(pop.closes, 1);
  assert.equal(router.quitTop(), false, "关完之后栈顶又是 pane");
});

test("registerEscapeLayer：第三参 kind 缺省为 popup、可显式标 pane", async () => {
  const mod = await import("../../src/escape-router.ts");
  mod.registerEscapeLayer("kind-default", () => {});
  mod.registerEscapeLayer("kind-pane", () => {}, "pane");
  try {
    assert.equal(mod.escapeRouter.top()?.id, "kind-pane");
    assert.equal(mod.escapeRouter.top()?.kind, "pane");
    mod.unregisterEscapeLayer("kind-pane");
    assert.equal(mod.escapeRouter.top()?.kind ?? "popup", "popup");
  } finally {
    mod.unregisterEscapeLayer("kind-pane");
    mod.unregisterEscapeLayer("kind-default");
  }
});

test("handle：pane 层压在 popup 之上（先开查找、后开 harness 面板）时 ⌃G 跳过 pane 关下面的 popup；只剩 pane 时不消费（评审 r1 P3-2）", () => {
  const router = createEscapeRouter();
  const search = layer("search");
  const pane = layer("pane");
  router.push(search);
  router.push({ ...pane, kind: "pane" });
  const event = ctrlG();
  assert.equal(router.handle(event), true);
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual([search.closes, pane.closes, router.size()], [1, 0, 1], "关的是 pane 之下的 popup，pane 留在栈里");
  const again = ctrlG();
  assert.equal(router.handle(again), false, "只剩 pane：⌃G 不消费");
  assert.equal(again.defaultPrevented, false);
  assert.equal(pane.closes, 0);
});

test("quitTop：同样跳过 pane 层，关最上面的非 pane 层", () => {
  const router = createEscapeRouter();
  const a = layer("a");
  const b = layer("b");
  const pane = layer("pane");
  router.push(a);
  router.push(b);
  router.push({ ...pane, kind: "pane" });
  assert.equal(router.quitTop(), true);
  assert.deepEqual([a.closes, b.closes, pane.closes], [0, 1, 0], "关的是最上面的非 pane 层 b");
  assert.equal(router.quitTop(), true);
  assert.deepEqual([a.closes, pane.closes], [1, 0]);
  assert.equal(router.quitTop(), false);
});

// ---------------------------------------------------------------------------
// ⌃G 只作用于焦点所在 pane 的浮层（评审 r1-delta P3-A）：层带 owner（editor / harness / global），
// 焦点所在 pane 取自事件目标。永远不关别的 pane 的浮层。
// ---------------------------------------------------------------------------

/** 目标在 harness pane 内 / 不在（`closest` 的字面替身）。 */
function target(inHarness: boolean): EscapeKeyEvent["target"] {
  return { closest: (selector: string) => (inHarness && selector.includes("harness") ? {} : null) } as unknown as EscapeKeyEvent["target"];
}
const owned = (id: string, owner: "editor" | "harness" | "global", kind: "popup" | "pane" = "popup") => {
  const l = layer(id);
  return Object.assign(l, { owner, kind });
};

test("focusPaneOf：事件目标在带 data-lumir-pane=harness 的祖先里即 harness，否则 other；无目标 / 无 closest 也是 other", () => {
  assert.equal(focusPaneOf(target(true)), "harness");
  assert.equal(focusPaneOf(target(false)), "other");
  assert.equal(focusPaneOf(null), "other");
  assert.equal(focusPaneOf({}), "other");
});

test("G4：查找（editor 层）开着、再开 harness 面板，焦点在 composer（harness）时 ⌃G 不关查找、不消费", () => {
  const router = createEscapeRouter();
  const search = owned("search", "editor");
  const pane = owned("pane", "harness", "pane");
  router.push(search);
  router.push(pane);
  const event = ctrlG({ target: target(true) });
  assert.equal(router.handle(event), false);
  assert.equal(event.defaultPrevented, false);
  assert.equal(search.closes, 0, "不关别的 pane 的浮层");
  assert.equal(router.quitTop("harness"), false);
});

test("P3-2 仍成立：焦点在查找输入框里（不在 harness pane），⌃G 关查找（跳过栈顶的 pane 层）", () => {
  const router = createEscapeRouter();
  const search = owned("search", "editor");
  router.push(search);
  router.push(owned("pane", "harness", "pane"));
  assert.equal(router.handle(ctrlG({ target: target(false) })), true);
  assert.equal(search.closes, 1);
});

test("焦点在 harness pane：关 harness 层，不关 editor 层；焦点在别处：关 editor / global 层，不关 harness 层", () => {
  const router = createEscapeRouter();
  const search = owned("search", "editor");
  const quick = owned("quick-open", "global");
  const perm = owned("perm", "harness");
  router.push(search);
  router.push(quick);
  router.push(perm);
  // 焦点在编辑器：栈顶的 perm 是 harness 的，跳过；最上面可关的是 quick（global）
  assert.equal(router.handle(ctrlG({ target: target(false) })), true);
  assert.deepEqual([search.closes, quick.closes, perm.closes], [0, 1, 0]);
  // 焦点在 harness：关 perm
  assert.equal(router.handle(ctrlG({ target: target(true) })), true);
  assert.deepEqual([search.closes, quick.closes, perm.closes], [0, 1, 1]);
  // 焦点在 harness：只剩 search（editor 层），不关
  assert.equal(router.handle(ctrlG({ target: target(true) })), false);
  assert.equal(search.closes, 0);
  // 焦点在编辑器：关 search
  assert.equal(router.handle(ctrlG({ target: target(false) })), true);
  assert.equal(search.closes, 1);
});

test("没有 owner 的层（缺省 global）不受 pane 限制——旧用例口径不变", () => {
  const router = createEscapeRouter();
  const a = layer("a");
  router.push(a);
  assert.equal(router.handle(ctrlG({ target: target(true) })), true);
  assert.equal(a.closes, 1);
});

test("Esc 不受 owner 约束（只关栈顶，既有语义）", () => {
  const router = createEscapeRouter();
  const search = owned("search", "editor");
  router.push(search);
  assert.equal(router.handle(keyEvent({ target: target(true) })), true);
  assert.equal(search.closes, 1);
});
