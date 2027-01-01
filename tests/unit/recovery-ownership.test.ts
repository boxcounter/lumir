// 前端恢复 / 切库归属（change preserve-vault-handoff-dec25）：提示绑定具体记录、恢复前后复核、
// 恢复后的精确接手、切库最终段抑制写入、watch 乱序与迟到 sticky 动作。
// 平台边界用 harness.ts 的假后端 / 假编辑器；src/save-controller.ts 是真的。

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { t } from "../../src/copy.ts";
import { createSaveController } from "../../src/save-controller.ts";
import { createEditorDouble, createToastHost, installBackend } from "./harness.ts";

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** 装配层的点击语义：按钮先撤下提示 DOM，再调用动作（main.ts 的 showToast）。 */
function click(prompt: { actions: Array<{ run(): void }>; element: HTMLElement }, index: number): void {
  prompt.element.remove();
  prompt.actions[index]!.run();
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Record_ { path: string; token: string; content: string; base: string | null }

/** 装配：openFile 替身登记基准（生产装配层同样在读快照后 noteOpened），返回值可控。 */
function createOwnershipRig(records: Record_[] = []) {
  const backend = installBackend();
  const editor = createEditorDouble();
  const toasts = createToastHost();
  const opened: Array<{ path: string; intent: string | undefined }> = [];
  const state = { openResult: true, disk: new Map<string, string>() };
  backend.handle("recovery_list", () => records.map(({ path, token }) => ({ path, token })));
  backend.handle("recovery_load", (args: { path: string; token: string }) => {
    const r = records.find((x) => x.path === args.path && x.token === args.token);
    return r === undefined ? null : { content: r.content, base_revision: r.base };
  });
  backend.handle("fs_read_snapshot", (args: { path: string }) => ({
    content: state.disk.get(args.path) ?? "",
    revision: `disk:${state.disk.get(args.path) ?? ""}`,
  }));
  const controller = createSaveController({
    editor: editor.handle,
    container: toasts.container,
    toast: toasts.toast,
    openFile: async (path, intent) => {
      opened.push({ path, intent });
      if (!state.openResult) return false;
      editor.open(path, state.disk.get(path) ?? "");
      controller.noteOpened(path, "r-open");
      return true;
    },
    invalidateResolve: () => {},
    showEditor: () => {},
    isNoticeHidden: () => true,
    restoreReadingPosition: () => {},
    documentReplaced: () => {},
  });
  (editor.handle as unknown as { view: unknown }).view = {
    get state() {
      return editor.handle.activeSession().state;
    },
    dispatch(tr: { changes: { from: number; to: number; insert: string } }) {
      const session = editor.handle.activeSession();
      const cur = session.state.doc.toString();
      editor.edit(session.path, cur.slice(0, tr.changes.from) + tr.changes.insert + cur.slice(tr.changes.to));
    },
  };
  const prompts = () => toasts.live().filter((x) => x.actions.some((a) => a.label === t("D58")));
  return { backend, editor, toasts, controller, opened, state, prompts };
}

test("库内切换标签不应取消整库恢复枚举，换库则必须丢弃旧结果", async () => {
  for (const changeVault of [false, true]) {
    const rig = createOwnershipRig();
    const load = deferred<Array<{ path: string; token: string }>>();
    rig.backend.handle("recovery_list", () => load.promise);
    const pending = rig.controller.checkRecovery();
    if (changeVault) rig.controller.noteVaultReset();
    else rig.controller.beginSwitch();
    load.resolve([{ path: "other.md", token: "before" }]);
    await pending;
    assert.equal(rig.prompts().length, changeVault ? 0 : 1);
  }
});

test("A 的恢复尚未返回，B 同路径记录仍能独立处置", async () => {
  const records = [{ path: "a.md", token: "old", content: "A", base: "r0" }];
  const rig = createOwnershipRig(records);
  const late = deferred<{ content: string; base_revision: string }>();
  rig.backend.handle("recovery_load", () => late.promise);
  await rig.controller.checkRecovery();
  rig.prompts()[0]!.actions[0]!.run();
  rig.controller.noteVaultReset();
  records[0]!.token = "current";
  await rig.controller.checkRecovery();
  rig.prompts()[0]!.actions[1]!.run();
  await flush();
  late.resolve({ content: "A", base_revision: "r0" });
  await flush();
  assert.deepEqual(rig.backend.argsOf("recovery_discard"), [{ path: "a.md", token: "current", generation: 0 }]);
  assert.deepEqual(rig.opened, []);
});

test("提示按记录去重：同路径两份待处理各一条，重复枚举不叠加", async () => {
  const rig = createOwnershipRig([
    { path: "a.md", token: "old", content: "旧", base: "r0" },
    { path: "a.md", token: "work", content: "新", base: "r0" },
  ]);
  await rig.controller.checkRecovery();
  await rig.controller.checkRecovery();
  assert.equal(rig.prompts().length, 2);
});

test("丢弃只清提示指向的那份精确记录，提示撤下", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "旧", base: "r0" }]);
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 1);
  await flush();
  assert.deepEqual(rig.backend.argsOf("recovery_discard"), [{ path: "a.md", token: "old", generation: 0 }]);
  assert.equal(rig.prompts().length, 0);
});

test("恢复：正文与基准一次读；原未打开的目标新开固定标签，不就地替换当前文件", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份正文", base: "r0" }]);
  rig.editor.open("other.md", "别的文件");
  rig.controller.noteOpened("other.md", "ro");
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.deepEqual(rig.opened, [{ path: "a.md", intent: "pinned" }]);
  assert.equal(rig.backend.countOf("recovery_load"), 1);
  assert.equal(rig.backend.countOf("recovery_base_revision"), 0, "不再二次取基准");
  assert.equal(rig.editor.handle.sessionForPath("other.md")!.state.doc.toString(), "别的文件");
  const session = rig.editor.handle.sessionForPath("a.md")!;
  assert.equal(session.state.doc.toString(), "备份正文");
  assert.equal(session.dirty, true);
  assert.equal(rig.toasts.texts().at(-1), t("D60"));
  rig.controller.noteVaultReset();
});

test("恢复：缺基准按哨兵保存必冲突，不吸收当前磁盘版本", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: null }]);
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  rig.backend.handle("document_save", () => {
    throw { code: "document_conflict", message: "冲突" };
  });
  await rig.controller.save();
  // 在请求完成后查真实入参。回调中的断言异常会被保存流程当作普通失败捕获。
  assert.deepEqual(rig.backend.argsOf("document_save").map(args => args.expected_revision), ["recovery-unknown-base"]);
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, true);
  rig.controller.noteVaultReset();
});

test("恢复：openFile 返回 false 即停止，不回填、不清记录", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
  rig.state.openResult = false;
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md"), undefined);
  assert.equal(rig.backend.countOf("recovery_discard"), 0);
  assert.ok(!rig.toasts.texts().includes(t("D60")));
});

test("恢复：目标已有未保存修改即停止（D1548），正文与记录都不动", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  rig.editor.edit("a.md", "用户新输入");
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "用户新输入");
  assert.ok(rig.toasts.texts().includes(t("D1548")));
  assert.equal(rig.backend.countOf("recovery_load"), 0);
  assert.equal(rig.prompts().length, 1, "提示保留，处理当前修改后可再恢复");
  rig.controller.noteVaultReset();
});

test("恢复：读取在途期间用户编辑 ⇒ 停止，不覆盖新输入", async () => {
  const rig = createOwnershipRig();
  const load = deferred<{ content: string; base_revision: string | null } | null>();
  rig.backend.handle("recovery_list", () => [{ path: "a.md", token: "old" }]);
  rig.backend.handle("recovery_load", () => load.promise);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  rig.editor.edit("a.md", "等待中输入");
  load.resolve({ content: "备份", base_revision: "r0" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "等待中输入");
  assert.ok(rig.toasts.texts().includes(t("D1548")));
  rig.controller.noteVaultReset();
});

test("恢复：读取在途期间同路径被重开 ⇒ 停止，旧值不回填新文档", async () => {
  const rig = createOwnershipRig();
  const load = deferred<{ content: string; base_revision: string | null } | null>();
  rig.backend.handle("recovery_list", () => [{ path: "a.md", token: "old" }]);
  rig.backend.handle("recovery_load", () => load.promise);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  rig.editor.open("a.md", "重开后的内容");
  rig.controller.noteOpened("a.md", "r2");
  load.resolve({ content: "备份", base_revision: "r0" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "重开后的内容");
  rig.controller.noteVaultReset();
});

test("恢复：记录已变（读回 null）⇒ D1549，提示撤下", async () => {
  const rig = createOwnershipRig();
  rig.backend.handle("recovery_list", () => [{ path: "a.md", token: "gone" }]);
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.ok(rig.toasts.texts().includes(t("D1549")));
  assert.equal(rig.prompts().length, 0);
});

test("迟到提示：换库（含同库重开）后旧提示的恢复 / 丢弃不作用于新装载", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "A 的备份", base: "r0" }]);
  await rig.controller.checkRecovery();
  const stale = rig.toasts.live().at(-1)!;
  rig.controller.noteVaultReset();
  rig.backend.reset();
  click(stale, 1);
  click(stale, 0);
  await flush();
  assert.equal(rig.backend.countOf("recovery_discard"), 0);
  assert.equal(rig.backend.countOf("recovery_load"), 0);
});

test("恢复后接手：工作备份携带 restored_token；成功后保存不再另发删除", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
    await rig.controller.checkRecovery();
    click(rig.prompts()[0]!, 0);
    await flush();
    mock.timers.tick(2000);
    await flush();
    const backup = rig.backend.argsOf("recovery_backup")[0]!;
    assert.equal(backup.content, "备份");
    assert.equal(backup.restored_token, "old");
    rig.backend.handle("document_save", () => "r-saved");
    await rig.controller.save();
    assert.ok(
      rig.backend.argsOf("recovery_discard").every((a) => a.token === undefined),
      "只清本代工作备份；旧记录已由带 token 的备份接手",
    );
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

test("恢复后接手：备份写失败时旧记录不退出；保存成功后按精确 token 丢弃", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
    rig.backend.handle("recovery_backup", () => {
      throw { code: "recovery_write_failed", message: "磁盘满" };
    });
    await rig.controller.checkRecovery();
    click(rig.prompts()[0]!, 0);
    await flush();
    mock.timers.tick(2000);
    await flush();
    assert.equal(rig.backend.countOf("recovery_discard"), 0, "未可靠接手不得清旧记录");
    rig.backend.handle("document_save", () => "r-saved");
    await rig.controller.save();
    assert.ok(
      rig.backend.argsOf("recovery_discard").some((a) => a.path === "a.md" && a.token === "old"),
      "保存成功即接手：按精确 token 清那份记录",
    );
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

test("prepareVaultSwitch：有保存在途即拒绝", async () => {
  const rig = createOwnershipRig();
  const save = deferred<string>();
  rig.backend.handle("document_save", () => save.promise);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  rig.editor.edit("a.md", "改");
  const saving = rig.controller.save();
  await flush();
  assert.equal(await rig.controller.prepareVaultSwitch(), false);
  save.resolve("r2");
  await saving;
  assert.equal(await rig.controller.prepareVaultSwitch(), true);
  rig.controller.abortVaultSwitch();
  rig.controller.noteVaultReset();
});

test("prepareVaultSwitch：排净在途备份与删除，之后不再排入写入；中止恢复保护并补删", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const rig = createOwnershipRig();
    const backup = deferred();
    const discard = deferred();
    rig.backend.handle("recovery_backup", () => backup.promise);
    rig.backend.handle("recovery_discard", () => discard.promise);
    rig.editor.open("a.md", "A");
    rig.controller.noteOpened("a.md", "r1");
    rig.editor.open("b.md", "B");
    rig.controller.noteOpened("b.md", "r1");
    rig.editor.edit("b.md", "B 改");
    rig.editor.edit("b.md", "B"); // 回基线 ⇒ 发出删除（在途）
    rig.editor.edit("a.md", "A 改");
    mock.timers.tick(2000); // a 的备份在途
    let done = false;
    const prep = rig.controller.prepareVaultSwitch().then((ok) => ((done = true), ok));
    await flush();
    assert.equal(done, false, "在途备份 / 删除未结束不得放行");
    backup.resolve();
    await flush();
    assert.equal(done, false);
    discard.resolve();
    assert.equal(await prep, true);

    rig.backend.reset();
    rig.backend.handle("recovery_discard", () => undefined);
    rig.backend.handle("recovery_backup", () => undefined);
    rig.editor.edit("a.md", "A 再改");
    mock.timers.tick(5000);
    await rig.controller.save();
    rig.editor.open("c.md", "C");
    rig.controller.noteOpened("c.md", "r1");
    rig.editor.edit("c.md", "C 改");
    rig.editor.edit("c.md", "C"); // 最终段内回基线：删除推迟
    await flush();
    assert.equal(rig.backend.countOf("recovery_backup"), 0, "最终段不写备份");
    assert.equal(rig.backend.countOf("document_save"), 0, "最终段不开始保存");
    assert.equal(rig.backend.countOf("recovery_discard"), 0, "最终段不发删除");

    rig.controller.abortVaultSwitch();
    await flush();
    assert.deepEqual(rig.backend.argsOf("recovery_discard").map((a) => a.path), ["c.md"], "中止后补做推迟的删除");
    assert.deepEqual(rig.backend.argsOf("recovery_backup").map((a) => a.path), ["a.md"], "中止后脏文档立即补备份");
    rig.controller.noteVaultReset();
  } finally {
    mock.timers.reset();
  }
});

test("切换提交（noteVaultReset）只清内存：推迟的删除不在新库补发", async () => {
  const rig = createOwnershipRig();
  rig.editor.open("a.md", "A");
  rig.controller.noteOpened("a.md", "r1");
  assert.equal(await rig.controller.prepareVaultSwitch(), true);
  rig.editor.edit("a.md", "A 改");
  rig.editor.edit("a.md", "A");
  rig.controller.noteVaultReset();
  rig.controller.abortVaultSwitch(); // 提交后的迟到中止是 no-op
  await flush();
  assert.equal(rig.backend.countOf("recovery_discard"), 0);
});

test("确认重载后再输入：迟到的重读不能覆盖确认之后的输入", async () => {
  const rig = createOwnershipRig();
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  rig.editor.edit("a.md", "原来有修改");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  const reload = deferred<{ content: string; revision: string }>();
  rig.backend.handle("fs_read_snapshot", () => reload.promise);
  rig.toasts.live().at(-1)!.actions[0]!.run();
  await flush();
  assert.equal(rig.backend.countOf("fs_read_snapshot"), 2);
  rig.editor.edit("a.md", "后来补充的内容");
  reload.resolve({ content: "磁盘", revision: "r1" });
  await flush();
  const doc = rig.editor.handle.sessionForPath("a.md")!;
  assert.equal(doc.state.doc.toString(), "后来补充的内容");
  assert.equal(doc.dirty, true);
  rig.controller.noteVaultReset();
});

test("外部重读后本地保存先完成：旧快照不能回退刚保存的正文", async () => {
  const rig = createOwnershipRig();
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  const read = deferred<{ content: string; revision: string }>();
  rig.backend.handle("fs_read_snapshot", () => read.promise);
  rig.controller.handleExternalChange("a.md", "modified");
  rig.editor.edit("a.md", "已保存");
  rig.backend.handle("document_save", () => "r1");
  await rig.controller.save();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.dirty, false);
  read.resolve({ content: "v0", revision: "r0" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "已保存");
  rig.controller.noteVaultReset();
});

test("watch 乱序：同路径较早通知的读数晚到，不得回写旧快照", async () => {
  const rig = createOwnershipRig();
  const first = deferred<{ content: string; revision: string }>();
  const second = deferred<{ content: string; revision: string }>();
  const reads = [first, second];
  rig.backend.handle("fs_read_snapshot", () => reads.shift()!.promise);
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  rig.controller.handleExternalChange("a.md", "modified");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  second.resolve({ content: "v2", revision: "r2" });
  await flush();
  first.resolve({ content: "v1", revision: "r1" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "v2");
  rig.controller.noteVaultReset();
});

test("watch：读取在途期间同路径被重开 / 换库，旧读数整体丢弃", async () => {
  const rig = createOwnershipRig();
  const read = deferred<{ content: string; revision: string }>();
  rig.backend.handle("fs_read_snapshot", () => read.promise);
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  rig.controller.noteVaultReset();
  rig.editor.open("a.md", "B 的 a");
  rig.controller.noteOpened("a.md", "rb");
  read.resolve({ content: "A 的新读数", revision: "r1" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "B 的 a");
  assert.equal(rig.toasts.live().length, 0, "旧读数不在新库弹提示");
  rig.controller.noteVaultReset();
});

test("迟到 sticky 动作：外部修改提示的「重载」在同路径重开后不作用于新文档", async () => {
  const rig = createOwnershipRig();
  rig.backend.handle("fs_read_snapshot", () => ({ content: "外部", revision: "r-ext" }));
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  rig.editor.edit("a.md", "dirty");
  rig.controller.handleExternalChange("a.md", "modified");
  await flush();
  const prompt = rig.toasts.live().at(-1)!;
  rig.editor.open("a.md", "重开");
  rig.controller.noteOpened("a.md", "r9");
  rig.editor.edit("a.md", "重开后输入");
  rig.backend.reset();
  prompt.actions[0]!.run();
  await flush();
  assert.equal(rig.backend.countOf("fs_read_snapshot"), 0);
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "重开后输入");
  rig.controller.noteVaultReset();
});

test("另存为新文件：await openFile 的结果；期间换库不再写入", async () => {
  const rig = createOwnershipRig();
  const snap = deferred<{ content: string; revision: string }>();
  rig.backend.handle("document_save", () => {
    throw { code: "fs_not_found", message: "没了" };
  });
  rig.backend.handle("wikilink_create", () => ({ created: "a-恢复.md" }));
  rig.editor.open("a.md", "v0");
  rig.controller.noteOpened("a.md", "r0");
  rig.editor.edit("a.md", "最后副本");
  await rig.controller.save();
  const prompt = rig.toasts.live().at(-1)!;
  rig.backend.handle("fs_read_snapshot", () => snap.promise);
  rig.backend.reset();
  prompt.actions[0]!.run();
  await flush();
  rig.controller.noteVaultReset();
  snap.resolve({ content: "", revision: "r-new" });
  await flush();
  assert.equal(rig.backend.countOf("document_save"), 0, "旧装载的另存不得写进新库");
});

test("同路径两份记录：按后端顺序分「较早 / 较新」文案，避免同文案去重合并；单份沿用原文案", async () => {
  const rig = createOwnershipRig([
    { path: "a.md", token: "old", content: "旧", base: "r0" },
    { path: "a.md", token: "work", content: "新", base: "r0" },
    { path: "b.md", token: "only", content: "B", base: "r0" },
  ]);
  await rig.controller.checkRecovery();
  assert.deepEqual(rig.prompts().map((p) => p.text), [
    t("D1554", { path: "a.md" }),
    t("D1555", { path: "a.md" }),
    t("D57", { path: "b.md" }),
  ]);
});

test("丢弃失败：提示重新挂出，用户可继续处理同一记录", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "旧", base: "r0" }]);
  let fail = true;
  rig.backend.handle("recovery_discard", () => {
    if (fail) throw { code: "recovery_discard_failed", message: "删除失败" };
  });
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 1);
  await flush();
  assert.equal(rig.prompts().length, 1, "失败后动作不得丢失");
  fail = false;
  click(rig.prompts()[0]!, 1);
  await flush();
  assert.equal(rig.prompts().length, 0);
  assert.equal(rig.backend.argsOf("recovery_discard").filter((a) => a.token === "old").length, 2);
});

test("恢复停止（D1548）后提示挂回；处理完当前修改可再恢复同一记录", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  rig.editor.edit("a.md", "改");
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.equal(rig.prompts().length, 1);
  rig.editor.edit("a.md", "原文");
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "备份");
  assert.equal(rig.prompts().length, 0);
  rig.controller.noteVaultReset();
});

test("同路径两条同时动作：后到的不并发执行、挂回提示，旧异步结果不覆盖", async () => {
  const rig = createOwnershipRig();
  const load = deferred<{ content: string; base_revision: string | null } | null>();
  rig.backend.handle("recovery_list", () => [
    { path: "a.md", token: "old" },
    { path: "a.md", token: "work" },
  ]);
  rig.backend.handle("recovery_load", () => load.promise);
  await rig.controller.checkRecovery();
  const [older, newer] = rig.prompts();
  click(older!, 0); // 恢复较早那份，读取在途
  await flush();
  click(newer!, 1); // 同时丢弃较新那份：不得并发
  await flush();
  assert.equal(rig.backend.countOf("recovery_discard"), 0);
  assert.ok(rig.prompts().some((p) => p.text === t("D1555", { path: "a.md" })), "被挡下的记录提示仍在");
  load.resolve({ content: "较早内容", base_revision: "r0" });
  await flush();
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "较早内容");
  assert.deepEqual(rig.prompts().map((p) => p.text), [t("D1555", { path: "a.md" })]);
  rig.controller.noteVaultReset();
});

test("打开后复查：本次打开产生的文档已脏则停止，提示挂回", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份", base: "r0" }]);
  rig.state.disk.set("a.md", "盘上");
  const handle = rig.editor.handle as unknown as { sessionForPath(p: string): { dirty: boolean } | undefined };
  const original = handle.sessionForPath.bind(handle);
  let dirtyAfterOpen = true;
  handle.sessionForPath = (p) => {
    const session = original(p);
    if (session !== undefined && dirtyAfterOpen && rig.opened.length > 0) session.dirty = true;
    return session;
  };
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  dirtyAfterOpen = false;
  assert.ok(rig.toasts.texts().includes(t("D1548")));
  assert.equal(rig.prompts().length, 1);
  rig.controller.noteVaultReset();
});

// change add-external-change-marks-jan01（评审 F4）：有改动标记时恢复备份。替身按真编辑器的只读语义建模——
// 会话有基准时 dispatch 被拒（change-filter 的 allowMarkedChange 不放行 backupRestore）；clearChangeMarks 撤基准。
test("恢复：有改动标记时先清标记再写入；写入真的落地才改基准并报「已恢复」", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份正文", base: "r0" }]);
  rig.editor.open("a.md", "外部改过的正文");
  rig.controller.noteOpened("a.md", "r1");
  const marked = new Set<string>(["a.md"]);
  rig.editor.clearedMarks.length = 0;
  const view = (rig.editor.handle as unknown as { view: { dispatch(tr: unknown): void } }).view;
  const inner = view.dispatch.bind(view);
  view.dispatch = (tr: unknown) => {
    if (marked.has(rig.editor.handle.activeSession().path ?? "")) return; // 只读兜底拒收
    inner(tr);
  };
  const clear = rig.editor.handle.clearChangeMarks.bind(rig.editor.handle);
  rig.editor.handle.clearChangeMarks = (session) => {
    marked.delete(session.path ?? "");
    clear(session);
  };
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.deepEqual(rig.editor.clearedMarks, ["a.md"], "恢复是显式动作：先清标记（design §1）");
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "备份正文");
  assert.equal(rig.toasts.texts().at(-1), t("D60"));
  rig.controller.noteVaultReset();
});

test("恢复：写入被拒时不改基准、不报「已恢复」", async () => {
  const rig = createOwnershipRig([{ path: "a.md", token: "old", content: "备份正文", base: "r0" }]);
  rig.editor.open("a.md", "原文");
  rig.controller.noteOpened("a.md", "r1");
  const view = (rig.editor.handle as unknown as { view: { dispatch(tr: unknown): void } }).view;
  view.dispatch = () => {}; // 任何一层兜底拒收
  await rig.controller.checkRecovery();
  click(rig.prompts()[0]!, 0);
  await flush();
  assert.ok(!rig.toasts.texts().includes(t("D60")), "写入没落地 MUST NOT 报成功");
  rig.backend.handle("document_save", () => ({ revision: "r2" }));
  assert.equal(rig.editor.handle.sessionForPath("a.md")!.state.doc.toString(), "原文");
  rig.controller.noteVaultReset();
});
