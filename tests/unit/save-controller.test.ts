// src/save-controller.ts 的状态机单测：dirty 守卫、保存链路（成功 / 冲突 / 目标被删）、
// 崩溃备份的触发与生命周期、自身写盘回声判据、外部修改分流、另存为逃生口、世代号与诊断埋点。
//
// 这些判定此前只能靠浏览器场景间接兜底（228 个用例里只有少数几条覆盖保存链路），
// 而它们大多与 DOM / 渲染无关——是纯状态迁移（M153）。

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { RECOVERY_DEBOUNCE_MS, SAVE_GUARD_TOAST_CLASS, recoveryCopyPath } from "../../src/save-controller.ts";
import { commandError, createRig } from "./harness.ts";
import type { Rig } from "./harness.ts";

/** 让 await 链跑完：mock timers 只接管 setTimeout，setImmediate 仍是真家伙。 */
const flush = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

/** 收尾：清掉崩溃备份排期的定时器（否则测试结束后它还会跑一次真的备份写入）。 */
const stopTimers = (rig: Rig) => rig.controller.noteVaultReset();

test("guard：空工作区放行 / 不可编辑文件类 / 未登记基准 / 有基准，各给出口，clean 直接放行", () => {
  const rig = createRig();

  // 空工作区（无路径）结构性只读、恒 clean：没有可拦的内容，直接放行（change
  // make-no-tab-empty-workspace-nov28；旧的无路径 dirty 出口已不可达）。
  rig.editor.open(undefined, "");
  assert.equal(rig.controller.displayedPath(), undefined);
  assert.equal(rig.controller.guard("打开文件"), true);
  assert.equal(rig.toasts.live().length, 0);

  // 不可编辑文件类（image/binary 形态）：不能建议「请先保存」，改指撤销
  rig.editor.open("pic.png", "binary", { editable: false });
  rig.editor.edit("pic.png", "binary 改");
  assert.equal(rig.controller.guard("打开文件"), false);
  assert.match(rig.toasts.live()[0].text, /Cmd\+Z/);

  // 可编辑文本类但**未登记磁盘 revision**（M130 兜底口径保留的防再犯分支）
  rig.editor.open("notes.txt", "纯文本", { mode: "code" });
  rig.editor.edit("notes.txt", "纯文本改");
  assert.equal(rig.editor.handle.sessionForPath("notes.txt")!.editable, true, "文本类会话可编辑");
  assert.equal(rig.controller.guard("打开文件"), false);
  assert.match(rig.toasts.live()[1].text, /无法打开文件/);

  // 非 md 文本类登记了基准后同样是「请先保存」（editable-non-md-files 的核心翻转）
  rig.editor.open("notes2.txt", "纯文本", { mode: "code" });
  rig.controller.noteOpened("notes2.txt", "rev-1");
  rig.editor.edit("notes2.txt", "纯文本改");
  assert.equal(rig.controller.guard("打开文件"), false);
  assert.match(rig.toasts.live()[2].text, /请先保存（Cmd\+S）/);

  // 可编辑 + 有基准：正常出口是 ⌘S
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  assert.equal(rig.controller.guard("打开文件"), false);
  assert.match(rig.toasts.live()[3].text, /请先保存（Cmd\+S）/);

  // clean：放行（判据是前台会话，此处前台是 a.md）
  rig.editor.handle.markCleanOf("a.md", "# A 改");
  assert.equal(rig.controller.guard("打开文件"), true);

  // 守卫提示是整批撤下的（dirty 清除时不留残影）
  rig.controller.clearGuardToasts();
  assert.equal(rig.toasts.live().length, 0);
  stopTimers(rig);
});

test("vaultSwitchBlock：任一标签有未保存修改就给判据，无脏标签返回 null（判据不弹提示）", () => {
  const rig = createRig();
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.open("b.md", "# B");
  rig.controller.noteOpened("b.md", "rev-1");
  assert.equal(rig.controller.vaultSwitchBlock(), null);

  // 后台标签脏也照样计入（切 vault 会把全部标签一起作废，判据是全体）
  rig.editor.edit("a.md", "# A 改");
  assert.deepEqual(rig.controller.vaultSwitchBlock(), { dirtyCount: 1, hasUnsaveable: false });
  // 判据只给信息：提示与三条出口摆在拦下它的地方（装配层），这里零 toast
  assert.equal(rig.toasts.live().length, 0);

  // 无落盘基准的脏标签（可编辑文本类但未登记 revision / 不可编辑文件类）标出来：
  // 「保存并切换」那条出口给不出来
  rig.editor.open("notes.txt", "纯文本", { mode: "code" });
  rig.editor.edit("notes.txt", "纯文本改");
  assert.deepEqual(rig.controller.vaultSwitchBlock(), { dirtyCount: 2, hasUnsaveable: true });

  // 登记基准后它变成可保存（editable-non-md-files：非 md 文本类进保存链路）
  rig.controller.noteOpened("notes.txt", "rev-1");
  assert.deepEqual(rig.controller.vaultSwitchBlock(), { dirtyCount: 2, hasUnsaveable: false });
  stopTimers(rig);
});

test("4.5 跨 pane 口径（会话替身即跨 pane 并集）：⌘S 只落前台会话；退出守卫并集含后台脏会话", async () => {
  const rig = createRig();
  // 两个会话 = 两个 pane 各自的前台标签；装配层的 `editor.sessions()` 是跨 pane 并集，
  // 本替身的 sessions() 同形。
  rig.editor.open("left.md", "# L");
  rig.controller.noteOpened("left.md", "rev-L");
  rig.editor.open("right.md", "# R"); // 前台 = right
  rig.controller.noteOpened("right.md", "rev-R");
  rig.backend.handle("document_save", (args) => `rev-new-${args.path}`);

  // 后台会话（left）变脏：切 vault / 退出守卫取**并集**，必须计入。
  rig.editor.edit("left.md", "# L 改");
  assert.deepEqual(rig.controller.vaultSwitchBlock(), { dirtyCount: 1, hasUnsaveable: false });

  // ⌘S 只存前台（right，此刻 clean）——后台的 left 不因 ⌘S 被落盘。
  await rig.controller.save();
  assert.equal(rig.backend.countOf("document_save"), 0, "⌘S 不写后台脏会话");
  assert.equal(rig.editor.handle.sessionForPath("left.md")!.dirty, true, "后台脏会话保持 dirty");

  // 前台切到 left 后再 ⌘S：只写 left。
  rig.editor.activate("left.md");
  await rig.controller.save();
  const saves = rig.backend.argsOf("document_save");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].path, "left.md", "⌘S 只落活跃（前台）会话");
  stopTimers(rig);
});

test("未装载标签（壳态）不拦切换 / 退出，也不进「保存全部脏标签」（M283 的 3.4）", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", (args) => `rev-2-${args.path}`);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  // 壳态标签：有路径、内容未装载、没有任何落盘基准（vault 会话恢复的第一步的产物）
  const shell = rig.editor.openShell("b.md");

  assert.equal(shell.loaded, false);
  assert.equal(rig.controller.vaultSwitchBlock(), null, "壳不是 dirty ⇒ 切换 / 退出不被拦下");

  rig.editor.edit("a.md", "# A 改");
  assert.deepEqual(
    rig.controller.vaultSwitchBlock(),
    { dirtyCount: 1, hasUnsaveable: false },
    "只有真的脏标签计入；壳态 MUST NOT 因为「没有落盘基准」被算进来",
  );

  assert.equal(await rig.controller.saveAllDirty(), true);
  assert.deepEqual(
    rig.backend.argsOf("document_save").map((args) => args.path),
    ["a.md"],
    "保存全部脏标签跳过壳态（它的内容还没进内存，没有可写的缓冲）",
  );
  assert.equal(rig.editor.handle.sessionForPath("b.md")!.loaded, false, "壳态保持未装载");
  stopTimers(rig);
});

test("saveAllDirty：逐个保存全部可保存的脏标签，未闭环返回 false", async () => {  const rig = createRig();
  rig.backend.handle("document_save", (args) => `rev-2-${args.path}`);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.open("b.md", "# B");
  rig.controller.noteOpened("b.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  rig.editor.edit("b.md", "# B 改");

  assert.equal(await rig.controller.saveAllDirty(), true);
  assert.deepEqual(rig.backend.argsOf("document_save").map((args) => args.path), ["a.md", "b.md"]);
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false);
  assert.equal(rig.editor.handle.sessionForPath("b.md")!.dirty, false);

  // 非 md 文本类登记基准后走**同一条**保存链路（editable-non-md-files 裁决 D3）
  rig.editor.open("notes.txt", "纯文本", { mode: "code" });
  rig.controller.noteOpened("notes.txt", "rev-1");
  rig.editor.edit("notes.txt", "纯文本改");
  assert.equal(await rig.controller.saveAllDirty(), true);
  assert.ok(
    rig.backend.argsOf("document_save").some((args) => args.path === "notes.txt"),
    "非 md 文本的保存必须真的发出 document_save",
  );
  assert.equal(rig.editor.handle.sessionForPath("notes.txt")!.dirty, false);

  // 不可保存的脏标签（未登记基准）：给不出保存路径 → 仍然算未闭环（调用方据此不切换）
  rig.editor.open("draft.txt", "纯文本", { mode: "code" });
  rig.editor.edit("draft.txt", "纯文本改");
  assert.equal(await rig.controller.saveAllDirty(), false);

  // 冲突：未闭环，且提示与出口由保存链路给出（不在切换流程里另造一套）
  rig.editor.handle.markCleanOf("draft.txt", "纯文本改");
  rig.backend.handle("document_save", () => {
    throw commandError("document_conflict", "磁盘上的版本更新");
  });
  rig.editor.edit("a.md", "# A 又改");
  assert.equal(await rig.controller.saveAllDirty(), false);
  assert.match(rig.toasts.live().at(-1)!.text, /保存冲突/);
  stopTimers(rig);
});

test("save：成功后 revision 前进、dirty 清除、崩溃备份作废", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", (args) => {
    assert.equal(args.expected_revision, "rev-1");
    return "rev-2";
  });
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");

  await rig.controller.save();
  assert.equal(rig.backend.countOf("document_save"), 1);
  const session = rig.editor.handle.sessionForPath("a.md")!;
  assert.equal(session.dirty, false);
  assert.equal(session.cleanDoc, "# A 改");
  assert.deepEqual(
    [...new Set(rig.backend.argsOf("recovery_discard").map((args) => args.path))],
    ["a.md"],
    "保存成功即作废崩溃备份（动作处显式清除 + dirty 转 clean 的订阅各清一次，幂等）",
  );
  assert.ok(rig.toasts.texts().includes("已保存"));

  // 已 clean：再按 ⌘S 不发写入
  await rig.controller.save();
  assert.equal(rig.backend.countOf("document_save"), 1);

  // 下一次保存以新 revision 为 CAS 基准
  rig.editor.edit("a.md", "# A 再改");
  await rig.controller.save();
  assert.equal(rig.backend.argsOf("document_save")[1].expected_revision, "rev-2");
  stopTimers(rig);
});

test("save：不可保存的 dirty 文档按 ⌘S 必须给人话反馈，不静默", async () => {
  const rig = createRig();
  // 非 md 文本类：登记了基准就真的落盘（editable-non-md-files 的核心翻转）
  rig.backend.handle("document_save", (args) => `rev-2-${args.path}`);
  rig.editor.open("notes.txt", "纯文本", { mode: "code" });
  rig.controller.noteOpened("notes.txt", "rev-1");
  rig.editor.edit("notes.txt", "纯文本改");
  await rig.controller.save();
  assert.deepEqual(
    rig.backend.argsOf("document_save").map((args) => args.path),
    ["notes.txt"],
    "Cmd+S 必须走真实保存链路",
  );
  assert.equal(rig.editor.handle.sessionForPath("notes.txt")!.dirty, false);

  // 可编辑但未登记磁盘 revision：不可保存，必须给可见反馈（M130 兜底口径保留）
  rig.editor.open("other.txt", "纯文本", { mode: "code" });
  rig.editor.edit("other.txt", "纯文本改");
  await rig.controller.save();
  assert.equal(rig.backend.countOf("document_save"), 1, "无基准不得发起写入");
  assert.match(rig.toasts.live().at(-1)!.text, /尚未可保存/);

  // 空工作区：⌘S 是空操作，不给「不可保存」提示（没有活动文档 / dirty / 保存目标）
  rig.editor.open(undefined, "");
  const before = rig.toasts.live().length;
  await rig.controller.save();
  assert.equal(rig.toasts.live().length, before, "空工作区的 ⌘S MUST NOT 产生提示");
  stopTimers(rig);
});

test("save：冲突给 sticky 恢复提示（放弃 / 强覆），内容留在内存且不落盘", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", () => {
    throw commandError("document_conflict", "磁盘上的版本更新");
  });
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  await rig.controller.save();

  const prompt = rig.toasts.live().at(-1)!;
  assert.equal(prompt.sticky, true, "冲突在用户处置前不得自动消隐");
  assert.deepEqual(
    prompt.actions.map((action) => action.label),
    ["重新载入（放弃我的修改）", "强制覆盖保存"],
  );
  assert.match(prompt.text, /保存冲突/);
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, true, "失败不得丢内容");
  assert.equal(rig.backend.argsOf("document_save").at(-1)!.expected_revision, "rev-1");
  stopTimers(rig);
});

test("崩溃备份：停止输入满 debounce 才写，连续输入期间不写（无任何自动落盘）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A 1");

    mock.timers.tick(RECOVERY_DEBOUNCE_MS - 1);
    assert.equal(rig.backend.countOf("recovery_backup"), 0, "窗口未到不得写备份");
    rig.editor.edit("a.md", "# A 2"); // 每次内容变化重置窗口
    mock.timers.tick(RECOVERY_DEBOUNCE_MS - 1);
    assert.equal(rig.backend.countOf("recovery_backup"), 0, "连续输入期间不得写备份");
    mock.timers.tick(1);
    await flush();

    const backup = rig.backend.argsOf("recovery_backup")[0];
    assert.equal(backup.path, "a.md");
    assert.equal(backup.content, "# A 2");
    assert.equal(backup.base_revision, "rev-1", "备份基准取编辑器已知的磁盘 revision");
    assert.equal(rig.backend.countOf("document_save"), 0, "备份不得被当作落盘（备份≠保存）");
    assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, true, "备份不清 dirty");
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("崩溃备份：冲突之后也不自动重试写盘，dirty 内容只剩备份这一条定时写入", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.backend.handle("document_save", () => {
      throw commandError("document_conflict", "磁盘上的版本更新");
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A 改");
    await rig.controller.save(); // 制造冲突（CAS 已变，重试必败）
    rig.backend.reset();

    rig.editor.edit("a.md", "# A 改 2");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();

    assert.equal(rig.backend.countOf("document_save"), 0, "不得硬冲 CAS");
    assert.equal(rig.backend.argsOf("recovery_backup")[0].content, "# A 改 2");
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("备份生命周期：内容回到磁盘基线（撤销 / 重做）即清除该路径的备份", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 1, "前提：备份已落盘");

    rig.backend.reset();
    rig.editor.edit("a.md", "# A"); // 撤销回到已保存基线：dirty 转 false
    await flush();

    assert.deepEqual(
      rig.backend.argsOf("recovery_discard").map((args) => args.path),
      ["a.md"],
      "回到基线即作废备份（否则下次启动会追问要不要恢复用户已撤销的内容）",
    );
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("备份生命周期：vault 复位只清内存，不按相对路径删备份（源库清理归切换提交）", async () => {
  const rig = createRig();
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.open("b.md", "# B");
  rig.controller.noteOpened("b.md", "rev-1");
  rig.editor.edit("a.md", "# A 改"); // 只有 a 被放弃
  rig.backend.reset();

  rig.controller.noteVaultReset();

  assert.equal(
    rig.backend.countOf("recovery_discard"),
    0,
    "复位时后端可能已换到新库：按相对路径删会删错同名备份（change preserve-vault-handoff-dec25）",
  );
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, true);
});

test("handleExternalChange：clean 自动重载、dirty 交给用户、删除只提示", async () => {
  const rig = createRig();
  // 磁盘 revision 可变：回声判据（D2）读的就是它，反复返回同一个值会被正确判成回声。
  let disk = { revision: "rev-2", content: "# 磁盘版" };
  rig.backend.handle("fs_read_snapshot", () => disk);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");

  // clean：自动重载并提示
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.deepEqual(rig.editor.reloads, [{ path: "a.md", content: "# 磁盘版" }]);
  assert.ok(rig.toasts.texts().some((text) => text.includes("已自动重载")));
  assert.equal(rig.deps.invalidateResolveCalls, 1, "内容已换，wikilink 解析缓存要整批失效");

  // dirty：把选择权交给用户（sticky 浮条，不打断打字），不自动覆盖
  disk = { revision: "rev-3", content: "# 磁盘又改" }; // 磁盘确实又变了
  rig.editor.edit("a.md", "# 我的修改");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  const prompt = rig.toasts.live().at(-1)!;
  assert.equal(prompt.sticky, true);
  assert.deepEqual(
    prompt.actions.map((action) => action.label),
    ["重载（放弃我的修改）", "保留我的版本"],
  );
  assert.equal(rig.editor.reloads.length, 1, "dirty 时不得自动重载");
  assert.ok(
    rig.backend.logEvents.some(
      (record) => record.event === "save_external_change" && record.fields.change === "modified",
    ),
  );

  // deleted：无法重载，只如实提示内容未丢失
  rig.controller.handleExternalChange("a.md", "deleted");
  assert.match(rig.toasts.live().at(-1)!.text, /已被外部删除/);
  assert.equal(rig.editor.reloads.length, 1);
  stopTimers(rig);
});

test("外部重载前台文档：按装载口径恢复阅读位置 + 让文档派生浮层退出（M286）；后台标签两者都不做", async () => {
  const rig = createRig();
  let disk = { revision: "rev-2", content: "# 磁盘版" };
  rig.backend.handle("fs_read_snapshot", () => disk);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");

  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.deepEqual(rig.editor.reloads, [{ path: "a.md", content: "# 磁盘版" }]);
  assert.deepEqual(
    rig.deps.restoreReadingPositionCalls,
    ["a.md"],
    "重载把视口复位到篇首（reloadSession 的既有复位）：不补这一句读者就从篇首重新开始（M279 的 T6）",
  );
  assert.equal(rig.deps.documentReplacedCalls, 1, "内容取自旧一份文档的浮层必须退出");

  // 后台标签的就地重载：没有视口也没有浮层，两者都不许被调用
  rig.editor.open("b.md", "# B");
  rig.controller.noteOpened("b.md", "rev-1");
  disk = { revision: "rev-9", content: "# B 磁盘版" };
  rig.controller.handleExternalChange("b.md", "modified");
  await flush();
  assert.equal(rig.editor.reloads.length, 2);
  assert.deepEqual(rig.deps.restoreReadingPositionCalls, ["a.md", "b.md"], "b 已是前台，仍算前台重载");
  assert.equal(rig.deps.documentReplacedCalls, 2);

  // 真正的前台是 a.md 时重载 b.md：后台标签只换代 state
  rig.editor.activate("a.md");
  disk = { revision: "rev-10", content: "# B 再改" };
  rig.controller.handleExternalChange("b.md", "modified");
  await flush();
  assert.equal(rig.editor.reloads.length, 3);
  assert.deepEqual(
    rig.deps.restoreReadingPositionCalls,
    ["a.md", "b.md"],
    "后台标签的重载不得拽走前台的阅读位置，也不得关掉前台的浮层",
  );
  assert.equal(rig.deps.documentReplacedCalls, 2);
  stopTimers(rig);
});

test("保存目标被外部删除：另存为新文件走建文件 → 写入 → 就地替换前台标签", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", () => {
    throw commandError("fs_not_found", "文件不见了");
  });
  rig.editor.open("dir/a.md", "# A");
  rig.controller.noteOpened("dir/a.md", "rev-1");
  rig.editor.edit("dir/a.md", "# A 改");
  await rig.controller.save();

  const prompt = rig.toasts.live().at(-1)!;
  assert.equal(prompt.sticky, true);
  assert.deepEqual(prompt.actions.map((action) => action.label), ["另存为新文件"]);

  rig.backend.handle("wikilink_create", () => ({ created: "dir/a-恢复.md" }));
  rig.backend.handle("fs_read_snapshot", () => ({ revision: "rev-new", content: "" }));
  rig.backend.handle("document_save", (args) => {
    if (args.path === "dir/a-恢复.md") return "rev-new-2";
    throw commandError("fs_not_found", "文件不见了");
  });

  prompt.actions[0].run();
  await flush();

  const written = rig.backend.argsOf("document_save").at(-1)!;
  assert.equal(written.path, "dir/a-恢复.md");
  assert.equal(written.content, "# A 改");
  assert.equal(written.expected_revision, "rev-new", "空文件 revision 作新文件的 CAS 基准");
  assert.deepEqual(rig.deps.opened, [{ path: "dir/a-恢复.md", intent: "current" }]);
  assert.ok(rig.toasts.texts().some((text) => text.includes("已另存为")));
  stopTimers(rig);
});

test("保存目标被外部删除：非 md 文本另存走 create_file 且保留原扩展名", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", () => {
    throw commandError("fs_not_found", "文件不见了");
  });
  rig.editor.open("dir/config.yaml", "a: 1", { mode: "code" });
  rig.controller.noteOpened("dir/config.yaml", "rev-1");
  rig.editor.edit("dir/config.yaml", "a: 2");
  await rig.controller.save();
  const prompt = rig.toasts.live().at(-1)!;
  assert.deepEqual(prompt.actions.map((action) => action.label), ["另存为新文件"]);

  // 候选名逐级推进：第一次撞名（create_file_exists），第二次成功
  rig.backend.handle("create_file", (args) => {
    if (args.path === "dir/config-恢复.yaml") throw commandError("create_file_exists", "已存在");
    return args.path;
  });
  rig.backend.handle("fs_read_snapshot", () => ({ revision: "rev-new", content: "" }));
  rig.backend.handle("document_save", (args) => (args.path === "dir/config-恢复-2.yaml" ? "rev-new-2" : "rev-x"));

  prompt.actions[0].run();
  await flush();

  assert.deepEqual(
    rig.backend.argsOf("create_file").map((args) => args.path),
    ["dir/config-恢复.yaml", "dir/config-恢复-2.yaml"],
    "非 md 的恢复副本必须走 create_file（wikilink_create 会强拼 .md），且撞名逐级重试",
  );
  assert.equal(rig.backend.countOf("wikilink_create"), 0, "非 md 不得走 wikilink 建笔记链路");
  const written = rig.backend.argsOf("document_save").at(-1)!;
  assert.equal(written.path, "dir/config-恢复-2.yaml");
  assert.equal(written.content, "a: 2");
  assert.deepEqual(rig.deps.opened, [{ path: "dir/config-恢复-2.yaml", intent: "current" }]);
  stopTimers(rig);
});

test("恢复副本命名：保留原扩展名，无扩展名与 dotfile 不被误加扩展名", () => {
  assert.equal(recoveryCopyPath("note.txt", ""), "note-恢复.txt");
  assert.equal(recoveryCopyPath("dir/config.yaml", "-2"), "dir/config-恢复-2.yaml");
  assert.equal(recoveryCopyPath("LICENSE", ""), "LICENSE-恢复");
  assert.equal(recoveryCopyPath("dir/Makefile", "-5"), "dir/Makefile-恢复-5");
  assert.equal(recoveryCopyPath(".gitignore", ""), ".gitignore-恢复");
  assert.equal(recoveryCopyPath("a.md", ""), "a-恢复.md");
});

test("beginSwitch / isCurrent：世代号单调，换 vault 后旧世代一律作废", () => {
  const rig = createRig();
  const first = rig.controller.beginSwitch();
  assert.equal(rig.controller.isCurrent(first), true);
  const second = rig.controller.beginSwitch();
  assert.equal(rig.controller.isCurrent(first), false);
  assert.equal(rig.controller.isCurrent(second), true);
  rig.controller.noteVaultReset();
  assert.equal(rig.controller.isCurrent(second), false);
});

test("自身写盘回声（D2）：保存后立刻再键入，回声到达时不误报外部修改", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", () => "rev-2");
  rig.backend.handle("fs_read_snapshot", () => ({ revision: "rev-2", content: "# A 改" }));
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  await rig.controller.save();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false);
  rig.backend.reset();

  // 回声到达前继续键入（M266 实测的 177ms 窗口）：缓冲区重新 dirty
  rig.editor.edit("a.md", "# A 改 2");
  const before = rig.toasts.live().length; // 已有的是保存成功那条 toast
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();

  assert.equal(rig.toasts.live().length, before, "回声不得产生任何用户可见处置");
  assert.equal(rig.editor.reloads.length, 0, "回声不得重载，缓冲与选区不动");
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "# A 改 2");
  assert.equal(rig.backend.logEvents.length, 0, "回声不是外部修改，不记 save_external_change");
  stopTimers(rig);
});

test("自身写盘回声（D2）：读在途期间完成的那次保存也算进来（基准取在读取之后）", async () => {
  // r1 评审 P2-1：基准若在 `await fsReadSnapshot` **之前**取样，读在途期间的保存 #2 推进的
  // 基准就进不了比对——「R2 === R1」不成立 ⇒ 判成外部修改 ⇒ dirty 分支弹 sticky 提示，
  // 而磁盘上根本没有第三方写入。本用例把那段交错钉出来。
  const rig = createRig();
  rig.backend.handle("document_save", () => "rev-2");
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  await rig.controller.save(); // 保存 #1（基准 → rev-2）
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false);

  // 回声（保存 #1 产生的 modified 事件）到达并进入读取；读在途期间用户又按了 ⌘S（保存 #2
  // 完成、基准推进到 rev-3）并继续键入。
  rig.backend.handle("fs_read_snapshot", async () => {
    rig.backend.handle("document_save", () => "rev-3");
    rig.editor.edit("a.md", "# A 改 2");
    await rig.controller.save(); // 保存 #2（`save()` 的返回是 void，判据取会话状态）
    assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false, "保存 #2 在读在途期间完成");
    rig.editor.edit("a.md", "# A 改 3"); // 用户继续键入 ⇒ 缓冲区重新 dirty
    return { revision: "rev-3", content: "# A 改 3" };
  });

  rig.controller.handleExternalChange("a.md", "modified");
  await flush();

  // 判据按**文本**取而不是按 toast 计数：交错里的那次保存自己也会留一条「已保存」。
  assert.equal(
    rig.toasts.live().filter((t) => t.text.includes("检测到外部修改")).length,
    0,
    "读之后取的基准把保存 #2 算进来了 ⇒ 是回声，不弹提示",
  );
  assert.equal(rig.editor.reloads.length, 0, "回声不得重载");
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "# A 改 3");
  stopTimers(rig);
});

test("改名迁移（P2-2）：旧键备份作废、基准随键迁移、dirty 会话按新键立即补一份", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A 改");
    rig.backend.reset();

    rig.editor.rename("a.md", "b.md"); // 真内核 remapSessionPaths 的替身（只换路径）
    rig.controller.noteRenamed("a.md", "b.md");
    await flush();

    assert.deepEqual(
      rig.backend.argsOf("recovery_discard").map((args) => args.path),
      ["a.md"],
      "旧路径的备份随改名作废（否则下次启动弹一个指向已改名文件的恢复提示）",
    );
    const backup = rig.backend.argsOf("recovery_backup")[0];
    assert.equal(backup.path, "b.md", "dirty 内容按新路径立即补一份");
    assert.equal(backup.content, "# A 改");
    assert.equal(backup.base_revision, "rev-1", "CAS 基准随键迁移（改名不改字节）");

    // 旧键那条待写定时器随键作废：跨过一个窗口后不得再冒出第二份写入。
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 1, "旧键的定时器不得再写一份");
    assert.deepEqual(
      rig.backend.argsOf("recovery_backup").map((args) => args.path),
      ["b.md"],
    );

    // 基准迁移的直接后果：改名后 ⌘S 仍能保存（不迁则新路径落进「未登记磁盘版本」的不可保存态）。
    rig.backend.handle("document_save", () => "rev-2");
    await rig.controller.save();
    const written = rig.backend.argsOf("document_save").at(-1)!;
    assert.equal(written.path, "b.md");
    assert.equal(written.expected_revision, "rev-1", "CAS 基准确实是改名前那一个");
    assert.equal(rig.editor.handle.sessionForPath("b.md")!.dirty, false);
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("改名迁移：clean 会话只清旧备份、不补新备份；目录改名逐会话同口径（批量）", async () => {
  const rig = createRig();
  rig.editor.open("sub/a.md", "# A");
  rig.controller.noteOpened("sub/a.md", "rev-1");
  rig.editor.open("sub/deep/b.md", "# B");
  rig.controller.noteOpened("sub/deep/b.md", "rev-2");
  rig.editor.edit("sub/a.md", "# A 改");
  rig.editor.edit("sub/deep/b.md", "# B 改");
  // 先让 a.md 回到基线（clean）——它不该再补备份，但旧键仍要清。
  rig.editor.handle.markCleanOf("sub/a.md", "# A 改");
  rig.backend.reset();

  // 目录改名：装配层把 remapSessionPaths 返回的路径对逐条喂进来。
  for (const [from, to] of [
    ["sub/a.md", "sub2/a.md"],
    ["sub/deep/b.md", "sub2/deep/b.md"],
  ]) {
    rig.editor.rename(from, to);
    rig.controller.noteRenamed(from, to);
  }
  await flush();

  assert.deepEqual(
    rig.backend.argsOf("recovery_discard").map((args) => args.path),
    ["sub/a.md", "sub/deep/b.md"],
    "每个受影响会话的旧键都要清（含已 clean 的那一份残留）",
  );
  assert.deepEqual(
    rig.backend.argsOf("recovery_backup").map((args) => args.path),
    ["sub2/deep/b.md"],
    "只有仍 dirty 的那个按新键补一份",
  );
  assert.equal(rig.backend.argsOf("recovery_backup")[0].base_revision, "rev-2");
  stopTimers(rig);
});

test("自身写盘回声：磁盘读取失败按「不是回声」降级（宁可多提示一次）", async () => {
  const rig = createRig();
  rig.backend.handle("fs_read_snapshot", () => {
    throw commandError("fs_read_failed", "读不到");
  });
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");

  rig.controller.handleExternalChange("a.md", "modified");
  await flush();

  assert.match(rig.toasts.live().at(-1)!.text, /检测到外部修改/, "读失败不得静默忽略真实的外部修改");
  stopTimers(rig);
});

test("诊断埋点：外部修改命中打开中文件记一条 save_external_change；回声不记", async () => {
  const rig = createRig();
  rig.backend.handle("fs_read_snapshot", () => ({ revision: "rev-9", content: "# 磁盘版" }));
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 1");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();

  assert.equal(
    rig.backend.logEvents.filter((record) => record.event === "save_external_change").length,
    1,
  );

  rig.backend.reset();
  rig.backend.handle("fs_read_snapshot", () => ({ revision: "rev-1", content: "# A 1" }));
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.equal(rig.backend.logEvents.length, 0, "revision 一致即自身的写入回声，不记事件");
  stopTimers(rig);
});

test("语义命名改写引用后的基准推进：dirty 只换基准，clean 就地重载", async () => {
  const rig = createRig();
  const saves: Array<string | undefined> = [];
  rig.backend.handle("document_save", (args) => {
    saves.push(args.expected_revision);
    return "rev-op";
  });
  rig.backend.handle("fs_read_snapshot", (args) => ({
    content: `盘上内容 ${args.path}`,
    revision: "rev-disk-2",
  }));

  // dirty 文档：后端已在盘上改写（revision 从 rev-1 到 rev-op），内存改写由装配层完成——
  // 基准推进后 ⌘S 用新 revision，不再报假 CAS 冲突。
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改（dirty）");
  rig.controller.noteRevisionAdvanced("a.md", "rev-op");
  await rig.controller.save();
  assert.deepEqual(saves, ["rev-op"]);

  // clean 文档：按既有 reload 路径从磁盘重载（拿到盘上的新内容与新 revision）。
  rig.editor.open("b.md", "# B");
  rig.controller.noteOpened("b.md", "rev-1");
  await rig.controller.noteRewritten("b.md", "rev-disk-2");
  await flush();
  assert.deepEqual(rig.editor.reloads.at(-1), {
    path: "b.md",
    content: "盘上内容 b.md",
  });
  assert.equal(rig.editor.handle.sessionForPath("b.md")!.cleanDoc, "盘上内容 b.md");

  // 判定与重载之间用户开始输入（dirty）：只推进基准，MUST NOT 重载吞掉输入。
  rig.editor.open("c.md", "# C");
  rig.controller.noteOpened("c.md", "rev-1");
  rig.editor.edit("c.md", "# C 改");
  const before = rig.editor.reloads.length;
  await rig.controller.noteRewritten("c.md", "rev-disk-2");
  await flush();
  assert.equal(rig.editor.reloads.length, before, "dirty 文档不重载");
  assert.equal(rig.editor.handle.sessionForPath("c.md")!.state.doc.toString(), "# C 改");
  stopTimers(rig);
});

test("图片会话（M629）：⌘S / 保存全部脏标签都零 document_write，也不给「尚未可保存」提示", async () => {
  const rig = createRig();
  rig.backend.handle("document_save", (args) => `rev-${args.path}`);
  // 图片会话：生产中恒 clean（结构性只读、不进编辑器视图），这里把 dirty 人为置真——
  // 判据若被删掉，保存链路会落进 saveBaseline 的 null 分支弹「尚未可保存」（D234），
  // 那对一张图片是一句错话；两条提示断言因此都有区分度（写盘数本来就不会变，单看它不够）。
  const shot = rig.editor.open("shot.png", "", { kind: "image" });
  shot.dirty = true;

  await rig.controller.save();
  assert.equal(rig.backend.countOf("document_save"), 0, "图片会话上 ⌘S 零 document_write");
  assert.equal(rig.toasts.live().length, 0, "MUST NOT 给图片会话弹「尚未可保存」");

  const ok = await rig.controller.saveAllDirty();
  assert.equal(rig.backend.countOf("document_save"), 0, "图片会话不进「保存全部脏标签」");
  assert.equal(rig.toasts.live().length, 0, "同上：不产生保存侧提示");
  assert.equal(ok, true, "图片会话不是待保存项，不拦「保存并切换」的出口判据");

  // 对照：同一轮里的文本脏标签照常保存——判据没有把整类保存一起挡掉。
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  await rig.controller.saveAllDirty();
  assert.deepEqual(
    rig.backend.argsOf("document_save").map((args) => args.path),
    ["a.md"],
  );
  stopTimers(rig);
});

// ---------------------------------------------------------------------------
// change add-persistence-health-status-nov23：崩溃备份失败的双子条件（U1–U3 / U12）
// ---------------------------------------------------------------------------

test("U1 备份写失败进入失败集合、跨路径累积；某路径成功只清该条；全清且无枚举失败时集合为空", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    let changes = 0;
    rig.controller.onRecoveryFailureChange(() => void (changes += 1));
    rig.backend.handle("recovery_backup", (args: { path: string }) => {
      if (args.path === "a.md" || args.path === "b.md") {
        throw commandError("recovery_write_failed", "磁盘满");
      }
      return undefined;
    });

    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: ["a.md"],
      listFailed: false,
    });
    assert.ok(changes >= 1, "失败集合变化必须通知装配层（横幅 / 标签后缀的唯一数据源）");
    assert.ok(
      rig.backend.logEvents.some(
        (entry) => entry.event === "recovery_write_failed" && entry.fields.path === "a.md",
      ),
      "写失败必须落一条只含路径的诊断事件（全量失败路径在日志里，横幅只展示首个）",
    );

    rig.editor.open("b.md", "# B");
    rig.controller.noteOpened("b.md", "rev-b");
    rig.editor.edit("b.md", "# B 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(
      [...rig.controller.recoveryFailures().paths].sort(),
      ["a.md", "b.md"],
      "失败按路径累积（横幅的受影响数）",
    );

    // a 下一次备份成功：只清 a 的写失败子条件。
    rig.backend.handle("recovery_backup", () => undefined);
    rig.editor.activate("a.md");
    rig.editor.edit("a.md", "# A 再改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["b.md"]);

    // b 回到磁盘基线（放弃修改）：写失败子条件清空；没有枚举失败 ⇒ 空集合。
    rig.editor.activate("b.md");
    rig.editor.edit("b.md", "# B");
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: false,
    });
    assert.equal(rig.controller.isRecoveryFailure("b.md"), false);
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("U2 转 clean / 放弃 / 改名清对应路径；改名后仍 dirty 且备份失败则新路径出现在集合里", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.backend.handle("recovery_backup", () => {
      throw commandError("recovery_write_failed", "目录不可创建");
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["a.md"]);

    // 改名：旧路径的写失败随键迁移清除；新路径仍 dirty，立即补写并失败 ⇒ 新路径入集合。
    rig.editor.rename("a.md", "renamed.md");
    rig.controller.noteRenamed("a.md", "renamed.md");
    await flush();
    assert.equal(rig.controller.isRecoveryFailure("a.md"), false, "旧路径的失败随键作废");
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["renamed.md"]);

    // 关标签时放弃修改（forgetBackup 显式清除）。
    rig.controller.forgetBackup("renamed.md");
    assert.deepEqual(rig.controller.recoveryFailures().paths, []);

    // 另开一条路径制造失败，再用「打开换代」清除（noteOpened）。
    rig.editor.open("c.md", "# C");
    rig.controller.noteOpened("c.md", "rev-c");
    rig.editor.edit("c.md", "# C 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["c.md"]);
    rig.controller.noteOpened("c.md", "rev-c2");
    assert.deepEqual(rig.controller.recoveryFailures().paths, []);
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("U3 备份写失败不产生「已备份」类成功语义，也不冒充保存失败", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.backend.handle("recovery_backup", () => {
      throw commandError("recovery_write_failed", "磁盘满");
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["a.md"]);
    assert.deepEqual(rig.toasts.texts(), [], "备份失败不弹 toast，也不出现成功语义");
    assert.equal(rig.backend.countOf("document_save"), 0, "备份 ≠ 保存：不得写 vault");
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("U12 枚举失败子条件独立：写失败清空不撤下它；重新检查成功只清它", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.backend.handle("recovery_list", () => {
      throw commandError("recovery_list_failed", "目录不可读");
    });
    await rig.controller.checkRecovery();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: true,
    });
    assert.ok(
      rig.backend.logEvents.some(
        (entry) =>
          entry.event === "recovery_list_failed" &&
          entry.fields.code === "recovery_list_failed",
      ),
      "枚举失败必须落一条只含错误分类的诊断事件",
    );

    // 同时制造写失败：两个子条件并存。
    rig.backend.handle("recovery_backup", () => {
      throw commandError("recovery_write_failed", "磁盘满");
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["a.md"]);
    assert.equal(rig.controller.recoveryFailures().listFailed, true);

    // 写失败子条件清空（回到基线）——枚举失败仍在（横幅不得撤下）。
    rig.editor.edit("a.md", "# A");
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: true,
    });

    // 重新检查成功：只清枚举失败；写失败子条件本已为空，不伪造新状态。
    rig.backend.handle("recovery_list", () => []);
    await rig.controller.checkRecovery();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: false,
    });

    // 反向：重新检查成功 MUST NOT 清除写失败子条件。
    rig.backend.handle("recovery_backup", () => {
      throw commandError("recovery_write_failed", "磁盘满");
    });
    rig.editor.edit("a.md", "# A 再改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    rig.backend.handle("recovery_list", () => {
      throw commandError("recovery_list_failed", "目录不可读");
    });
    await rig.controller.checkRecovery();
    rig.backend.handle("recovery_list", () => []);
    await rig.controller.checkRecovery();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["a.md"]);
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("切 vault 复位清空失败集合与枚举失败（横幅不跨 vault 残留）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.backend.handle("recovery_backup", () => {
      throw commandError("recovery_write_failed", "磁盘满");
    });
    rig.backend.handle("recovery_list", () => {
      throw commandError("recovery_list_failed", "目录不可读");
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    await rig.controller.checkRecovery();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: ["a.md"],
      listFailed: true,
    });
    rig.controller.noteVaultReset();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: false,
    });
  } finally {
    mock.timers.reset();
  }
});

test("切 vault 之后旧 vault 的备份 / 枚举应答不写进新 vault（世代归属）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const backupDeferred: { reject?: (error: unknown) => void } = {};
    rig.backend.handle(
      "recovery_backup",
      () => new Promise((_resolve, reject) => void (backupDeferred.reject = reject)),
    );
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.ok(backupDeferred.reject !== undefined, "前提：备份写入在途");

    // 切 vault（放弃修改）之后，旧应答才失败：不得在新 vault 里弹出写失败横幅。
    rig.controller.noteVaultReset();
    backupDeferred.reject!(commandError("recovery_write_failed", "磁盘满"));
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: false,
    });

    // 枚举同理：旧 vault 在途的 list 失败不得写进新 vault 的子条件。
    const listDeferred: { reject?: (error: unknown) => void } = {};
    rig.backend.handle(
      "recovery_list",
      () => new Promise((_resolve, reject) => void (listDeferred.reject = reject)),
    );
    const pending = rig.controller.checkRecovery();
    await flush();
    assert.ok(listDeferred.reject !== undefined, "前提：枚举在途");
    rig.controller.noteVaultReset();
    listDeferred.reject!(commandError("recovery_list_failed", "目录不可读"));
    await pending;
    assert.deepEqual(rig.controller.recoveryFailures(), {
      paths: [],
      listFailed: false,
    });
  } finally {
    mock.timers.reset();
  }
});

// ---------------------------------------------------------------------------
// 独立评审 P1-1 / P1-2：备份与枚举的请求世代（旧应答不得覆盖新状态）
// ---------------------------------------------------------------------------

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("P1-1a 同一路径两次备份在途：旧成功晚于新失败，MUST NOT 清掉新的写失败", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const calls: Deferred<void>[] = [];
    rig.backend.handle("recovery_backup", () => {
      const call = deferred<void>();
      calls.push(call);
      return call.promise;
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A v1");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    rig.editor.edit("a.md", "# A v2");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(calls.length, 2, "前提：同一路径有两次备份在途");

    // 新（v2）失败：写失败子条件成立。
    calls[1].reject(commandError("recovery_write_failed", "磁盘满"));
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, ["a.md"]);

    // 旧（v1）迟到的成功：不得清掉 v2 的失败（v2 的 dirty 内容还没备份成功）。
    calls[0].resolve();
    await flush();
    assert.deepEqual(
      rig.controller.recoveryFailures().paths,
      ["a.md"],
      "旧请求的成功应答 MUST NOT 覆盖较新的失败",
    );
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("P1-1b 同一路径两次备份在途：旧失败晚于新成功，MUST NOT 重新标成写失败", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const calls: Deferred<void>[] = [];
    rig.backend.handle("recovery_backup", () => {
      const call = deferred<void>();
      calls.push(call);
      return call.promise;
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A v1");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    rig.editor.edit("a.md", "# A v2");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(calls.length, 2, "前提：同一路径有两次备份在途");

    calls[1].resolve();
    await flush();
    assert.deepEqual(rig.controller.recoveryFailures().paths, [], "新请求成功即清空");

    calls[0].reject(commandError("recovery_write_failed", "磁盘满"));
    await flush();
    assert.deepEqual(
      rig.controller.recoveryFailures().paths,
      [],
      "旧请求的失败应答 MUST NOT 覆盖较新的成功",
    );
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

test("P1-2a 两次枚举在途：旧成功晚于新失败，MUST NOT 清掉最新的枚举失败", async () => {
  const rig = createRig();
  const calls: Deferred<string[]>[] = [];
  rig.backend.handle("recovery_list", () => {
    const call = deferred<string[]>();
    calls.push(call);
    return call.promise;
  });
  const first = rig.controller.checkRecovery();
  const second = rig.controller.checkRecovery();
  await flush();
  assert.equal(calls.length, 2, "前提：两次枚举在途");

  calls[1].reject(commandError("recovery_list_failed", "目录不可读"));
  await flush();
  assert.equal(rig.controller.recoveryFailures().listFailed, true);

  calls[0].resolve([]);
  await Promise.all([first, second]);
  assert.equal(
    rig.controller.recoveryFailures().listFailed,
    true,
    "旧枚举的成功应答 MUST NOT 清掉较新的失败",
  );
});

test("P1-2b 两次枚举在途：旧失败晚于新成功，MUST NOT 重新标成枚举失败", async () => {
  const rig = createRig();
  const calls: Deferred<string[]>[] = [];
  rig.backend.handle("recovery_list", () => {
    const call = deferred<string[]>();
    calls.push(call);
    return call.promise;
  });
  const first = rig.controller.checkRecovery();
  const second = rig.controller.checkRecovery();
  await flush();
  assert.equal(calls.length, 2, "前提：两次枚举在途");

  calls[1].resolve([]);
  await flush();
  assert.equal(rig.controller.recoveryFailures().listFailed, false);

  calls[0].reject(commandError("recovery_list_failed", "目录不可读"));
  await Promise.all([first, second]);
  assert.equal(
    rig.controller.recoveryFailures().listFailed,
    false,
    "旧枚举的失败应答 MUST NOT 覆盖较新的成功",
  );
});

test("P1-1c 保存成功后，旧备份的迟到失败不得把已 clean 的路径重新标成失败", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const calls: Deferred<void>[] = [];
    rig.backend.handle("recovery_backup", () => {
      const call = deferred<void>();
      calls.push(call);
      return call.promise;
    });
    rig.backend.handle("document_save", () => "rev-saved");
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A 改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(calls.length, 1, "前提：备份在途");

    await rig.controller.save();
    assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false, "前提：保存成功转 clean");

    calls[0].reject(commandError("recovery_write_failed", "磁盘满"));
    await flush();
    assert.deepEqual(
      rig.controller.recoveryFailures().paths,
      [],
      "保存成功已放弃该备份请求；迟到失败 MUST NOT 复活写失败子条件",
    );
    stopTimers(rig);
  } finally {
    mock.timers.reset();
  }
});

// ---------------------------------------------------------------------------
// change quit-discard-all-dec06：退出前的备份静默化（取消待写 / 等完在途 / 失败后恢复）
// ---------------------------------------------------------------------------

test("prepareDiscard：取消待写定时器并 await 在途备份；清理后不得再有迟到写入", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const call = deferred<void>();
    rig.backend.handle("recovery_backup", () => call.promise);
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A v1");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 1, "前提：一份备份在途");

    // 再键入一次：排期第二份（准备阶段必须把它取消，否则删除之后它会重建备份）。
    rig.editor.edit("a.md", "# A v2");
    assert.equal(rig.controller.hasInFlightSave(), false);

    let prepared: boolean | undefined;
    const pending = rig.controller.prepareDiscard(["a.md"]).then((ok) => {
      prepared = ok;
    });
    await flush();
    assert.equal(prepared, undefined, "在途备份未结束时不得返回");

    call.resolve();
    await pending;
    assert.equal(prepared, true);

    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 1, "待写定时器已取消，清理后不得补写");
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

test("prepareDiscard：同路径两份在途、较新先完成时必须继续等较旧一份（不能只等最新）", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    const calls: Deferred<void>[] = [];
    rig.backend.handle("recovery_backup", () => {
      const call = deferred<void>();
      calls.push(call);
      return call.promise;
    });
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-a");
    rig.editor.edit("a.md", "# A v1");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    rig.editor.edit("a.md", "# A v2");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(calls.length, 2, "前提：同一路径有两份备份在途");

    let prepared: boolean | undefined;
    const pending = rig.controller.prepareDiscard(["a.md"]).then((ok) => {
      prepared = ok;
    });
    await flush();
    assert.equal(prepared, undefined, "前提：两份都还没完成");

    // 较新的一份先完成：只留最新一份的实现会在这里错误地放行，随后较旧的一份迟到落盘。
    calls[1].resolve();
    await flush();
    assert.equal(prepared, undefined, "较旧一份仍在写，prepare MUST NOT 返回");

    // 较旧的一份完成后才允许返回。
    calls[0].resolve();
    await pending;
    assert.equal(prepared, true);
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

test("prepareDiscard：文档保存在写盘时拒绝开始；保存结束后可重试", async () => {
  const rig = createRig();
  const save = deferred<string>();
  rig.backend.handle("document_save", () => save.promise);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");
  rig.editor.edit("a.md", "# A 改");
  const saving = rig.controller.save();
  await flush();
  assert.equal(rig.controller.hasInFlightSave(), true, "前提：保存写盘在途");
  assert.equal(await rig.controller.prepareDiscard(["a.md"]), false, "有写盘在途不得开始清理");

  save.resolve("rev-2");
  await saving;
  assert.equal(rig.controller.hasInFlightSave(), false);
  assert.equal(await rig.controller.prepareDiscard([]), true, "保存闭环后可重试");
  rig.controller.restoreBackupProtection([]);
  rig.controller.noteVaultReset();
});

test("prepareDiscard 后键入不排期；restoreBackupProtection 立即补备份且幂等", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createRig();
    rig.editor.open("a.md", "# A");
    rig.controller.noteOpened("a.md", "rev-1");
    rig.editor.edit("a.md", "# A 改");
    rig.editor.open("b.md", "# B");
    rig.controller.noteOpened("b.md", "rev-1");
    rig.backend.reset();

    assert.equal(await rig.controller.prepareDiscard(["a.md", "b.md"]), true);

    // 静默化期间（退出清理阶段）新的内容变化不得排期备份。
    rig.editor.activate("a.md");
    rig.editor.edit("a.md", "# A 再改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 0, "静默化期间不得写备份");

    // 清理失败 / 退出被拒：恢复保护，仍 dirty 的 a.md 立即补一份最新内容；clean 的 b.md 不补。
    rig.controller.restoreBackupProtection(["a.md", "b.md"]);
    await flush();
    const backups = rig.backend.argsOf("recovery_backup");
    assert.deepEqual(backups.map((args) => args.path), ["a.md"]);
    assert.equal(backups[0].content, "# A 再改", "恢复保护写的是当前缓冲，不是清理前的快照");

    // 幂等：再次恢复不产生第二份写入。
    rig.controller.restoreBackupProtection(["a.md", "b.md"]);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 1);

    // 恢复之后新的键入重新排期（抑制已解除）。
    rig.editor.edit("a.md", "# A 三改");
    mock.timers.tick(RECOVERY_DEBOUNCE_MS);
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 2, "恢复保护后备份排期回到正常");
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

// change add-external-change-marks-jan01 的 watch 分流接线（design §1 / spec「外部改动的比较基准」）。
test("外部改动标记：clean 走带基准的外部重载、基准取重载前内容；有标记时改动条替代 D50；无标记照旧提示", async () => {
  const rig = createRig();
  let disk = { revision: "rev-2", content: "# 磁盘版" };
  rig.backend.handle("fs_read_snapshot", () => disk);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");

  rig.editor.markOnExternalReload = true;
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.deepEqual(rig.editor.externalReloads, [{ path: "a.md", content: "# 磁盘版", baseline: "# A" }]);
  assert.equal(rig.toasts.texts().some((text) => text.includes("已自动重载")), false, "有标记：改动条替代提示，两者不同时出现");

  // 超上限 / 改回去等「重载后无标记」：照旧提示
  rig.editor.markOnExternalReload = false;
  disk = { revision: "rev-3", content: "# 磁盘又改" };
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.equal(rig.editor.externalReloads.length, 2);
  assert.ok(rig.toasts.texts().some((text) => text.includes("已自动重载")));
});

test("外部改动标记：自身写盘回声 / dirty / 放弃我的修改都不建基准；外部删除丢弃基准", async () => {
  const rig = createRig();
  let disk = { revision: "rev-1", content: "# A" };
  rig.backend.handle("fs_read_snapshot", () => disk);
  rig.editor.open("a.md", "# A");
  rig.controller.noteOpened("a.md", "rev-1");

  // 回声：磁盘 revision 与已知基准一致
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.equal(rig.editor.externalReloads.length, 0, "自己保存的回声 MUST NOT 建立基准");

  // dirty：sticky 提示，不建基准
  disk = { revision: "rev-2", content: "# 磁盘版" };
  rig.editor.edit("a.md", "# 我的修改");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  assert.equal(rig.editor.externalReloads.length, 0, "有未保存修改：维持现状，不建基准");
  // 点「重载（放弃我的修改）」：走普通重载，不是外部改动的自动重载
  rig.toasts.live().at(-1)!.actions[0].run();
  await flush();
  assert.equal(rig.editor.externalReloads.length, 0);
  assert.equal(rig.editor.reloads.at(-1)?.content, "# 磁盘版");

  rig.controller.handleExternalChange("a.md", "deleted");
  await flush();
  assert.deepEqual(rig.editor.clearedMarks, ["a.md"], "外部删除：基准丢弃");
  stopTimers(rig);
});
