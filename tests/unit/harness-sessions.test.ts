// 多会话活动账本的纯模型回归（change harness-multisession-dec16 design D3）。
// 判据全落在 reduceSession / rowStatusOf / mergeVaultReading 的返回值上——零 DOM。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSessionBook,
  INITIAL_SESSION,
  isLiveRec,
  mergeVaultReading,
  reduceSession,
  rowStatusOf,
  type SessionEvent,
  type SessionRec,
} from "../../src/harness-sessions";

const run = (events: SessionEvent[], from: SessionRec = INITIAL_SESSION): SessionRec =>
  events.reduce(reduceSession, from);

test("待批计数：两张卡 → 待批 2；处理一张仍待批；处理完回到运行中", () => {
  let rec = run([{ type: "turn_started" }, { type: "approval_request" }, { type: "approval_request" }]);
  assert.equal(rowStatusOf(rec), "waiting");
  assert.equal(rec.waiting, 2);
  rec = reduceSession(rec, { type: "approval_decided" });
  assert.equal(rowStatusOf(rec), "waiting");
  rec = reduceSession(rec, { type: "approval_decided" });
  assert.equal(rowStatusOf(rec), "running");
  assert.equal(rec.waiting, 0);
});

test("后台完成 → 完成未读；查看后 → 已完成；下一轮开始清终态记忆", () => {
  let rec = run([{ type: "turn_started" }, { type: "terminal", kind: "done", displayed: false }]);
  assert.equal(rowStatusOf(rec), "unread");
  rec = reduceSession(rec, { type: "viewed" });
  assert.equal(rowStatusOf(rec), "done");
  rec = reduceSession(rec, { type: "turn_started" });
  assert.equal(rowStatusOf(rec), "running");
  assert.equal(rec.last, null);
});

test("当前会话（displayed）完成不产生未读", () => {
  const rec = run([{ type: "turn_started" }, { type: "terminal", kind: "done", displayed: true }]);
  assert.equal(rec.unread, null);
  assert.equal(rowStatusOf(rec), "done");
});

test("失败：失败档未读，列表呈失败，直到重试开始新一轮", () => {
  let rec = run([{ type: "turn_started" }, { type: "terminal", kind: "error", displayed: false }]);
  assert.equal(rowStatusOf(rec), "failed");
  assert.equal(rec.unread, "failure");
  rec = reduceSession(rec, { type: "viewed" });
  assert.equal(rowStatusOf(rec), "failed", "查看不清失败标记");
  rec = reduceSession(rec, { type: "turn_started" });
  assert.equal(rowStatusOf(rec), "running");
});

test("停止（aborted）不产生未读，也不清既有未读", () => {
  const unread = run([{ type: "turn_started" }, { type: "terminal", kind: "done", displayed: false }]);
  const rec = run([{ type: "turn_started" }, { type: "terminal", kind: "aborted", displayed: false }], unread);
  assert.equal(rec.unread, "reply");
  assert.equal(rec.phase, "idle");
  const fresh = run([{ type: "turn_started" }, { type: "terminal", kind: "aborted", displayed: false }]);
  assert.equal(fresh.unread, null);
  assert.equal(rowStatusOf(fresh), "idle");
});

test("排队：额度满 / 批准后续跑都是 queued，拿到名额回运行中", () => {
  let rec = run([{ type: "queued", resumed: false }]);
  assert.equal(rowStatusOf(rec), "queued");
  assert.equal(rec.resumed, false);
  rec = run([{ type: "turn_started" }, { type: "approval_request" }, { type: "approval_decided" }, { type: "queued", resumed: true }]);
  assert.equal(rowStatusOf(rec), "queued");
  assert.equal(rec.resumed, true);
  rec = reduceSession(rec, { type: "turn_started" });
  assert.equal(rowStatusOf(rec), "running");
  assert.equal(rec.resumed, false);
});

test("终态收口清掉待批与排队（停止时后端已收回批准项）", () => {
  const rec = run([{ type: "turn_started" }, { type: "approval_request" }, { type: "terminal", kind: "aborted", displayed: false }]);
  assert.equal(rec.waiting, 0);
  assert.equal(isLiveRec(rec), false);
});

test("快照是权威：in_flight=false 就地收口；待批数以快照为准", () => {
  const stale = run([{ type: "turn_started" }, { type: "approval_request" }]);
  const closed = reduceSession(stale, { type: "snapshot", inFlight: false, waiting: 0 });
  assert.equal(closed.phase, "idle");
  const waiting = reduceSession(INITIAL_SESSION, { type: "snapshot", inFlight: true, waiting: 2 });
  assert.equal(rowStatusOf(waiting), "waiting");
  assert.equal(waiting.waiting, 2);
});

test("账本：入口条只数非当前的待批会话，N 是会话数不是待批项数", () => {
  const book = createSessionBook();
  book.dispatch("/v", 1, { type: "approval_request" });
  book.dispatch("/v", 1, { type: "approval_request" });
  book.dispatch("/v", 2, { type: "approval_request" });
  book.dispatch("/v", 3, { type: "turn_started" });
  book.dispatch("/other", 9, { type: "approval_request" });
  const strip = book.awaiting("/v", 2);
  assert.deepEqual(strip, [{ token: 1, waiting: 2 }], "当前会话 2 不计；别的 vault 不计；运行中的 3 不计");
  assert.equal(book.vaultOf(9), "/other");
  assert.equal(book.of("/wrong-vault", 1), INITIAL_SESSION, "键含 vault：跨 vault 同令牌不串");
});

test("vault 级聚合：任一会话在途 ⇒ 在途；未读失败档优先于回复档", () => {
  const running = run([{ type: "turn_started" }]);
  const reply = run([{ type: "turn_started" }, { type: "terminal", kind: "done", displayed: false }]);
  const failure = run([{ type: "turn_started" }, { type: "terminal", kind: "error", displayed: false }]);
  assert.deepEqual(mergeVaultReading({ phase: "idle", unread: null }, [{ rec: running }]), { phase: "running", unread: null });
  assert.deepEqual(mergeVaultReading({ phase: "idle", unread: null }, [{ rec: reply }, { rec: failure }]), { phase: "idle", unread: "failure" });
  assert.deepEqual(mergeVaultReading({ phase: "idle", unread: "reply" }, [{ rec: reply }]), { phase: "idle", unread: "reply" });
});
