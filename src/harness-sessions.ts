// 同一 vault 内多会话的活动账本（change harness-multisession-dec16 design D3）。
//
// 纯函数 + 一个很薄的 store，零 DOM、零定时器，可直接单测。记账单位是**会话**（键 = vault 根 +
// 逻辑会话令牌）；既有的按 vault 的活动 store（`createVaultActivityStore`）不动，vault 级读数
// 由 [`mergeVaultReading`] 在读侧把两者聚合——本模块 MUST NOT 另立第二套发送相位机：
// 「在途 / 空闲」的转移规则仍在 `reduceSendPhase`，这里只记「这个会话此刻处在哪一档」。
//
// 状态词（会话列表行 / 入口条）的取值只来自 [`rowStatusOf`]，面板与列表不各算一遍。

import type { ActivityState, ActivityUnread } from "./harness-activity";

/** 一个会话此刻的在途档位：运行中 / 等批准 / 排队（含批准后等续跑的「限速等待」）/ 空闲。 */
export type SessionPhase = "idle" | "running" | "waiting" | "queued";

/** 终态记忆：下一轮开始前一直保留，列表据此区分「完成未读 / 已完成 / 失败」。 */
export type SessionLast = null | "done" | "failed";

export interface SessionRec {
  phase: SessionPhase;
  /** 待批项数（interactive + 子运行透传的卡都算）。 */
  waiting: number;
  /** 排队原因：false = 额度满（排队中），true = 批准后等续跑名额（限速等待中）。 */
  resumed: boolean;
  unread: ActivityUnread;
  last: SessionLast;
}

export const INITIAL_SESSION: SessionRec = {
  phase: "idle",
  waiting: 0,
  resumed: false,
  unread: null,
  last: null,
};

export type SessionEvent =
  /** 轮次开始（用户发送 / 自动回合 / 排队的轮次拿到名额）。 */
  | { type: "turn_started" }
  /** 额度已满，进入排队；`resumed` = 批准之后等续跑。 */
  | { type: "queued"; resumed: boolean }
  | { type: "approval_request" }
  /** 一张批准卡被处理（采纳 / 拒绝）。 */
  | { type: "approval_decided" }
  /** 终态。`displayed` = 该会话的 transcript 此刻在屏幕上（在屏幕上 = 已读）。 */
  | { type: "terminal"; kind: "done" | "error" | "aborted"; displayed: boolean }
  /** 该会话的 transcript 上屏（切到它 / 面板打开）：清未读。 */
  | { type: "viewed" }
  /** 进入快照：后端的 `in_flight` 与待批数是权威。 */
  | { type: "snapshot"; inFlight: boolean; waiting: number };

export function reduceSession(rec: SessionRec, event: SessionEvent): SessionRec {
  switch (event.type) {
    case "turn_started":
      return {
        phase: rec.waiting > 0 ? "waiting" : "running",
        waiting: rec.waiting,
        resumed: false,
        unread: rec.unread,
        // 新一轮开始：上一轮的终态记忆作废（重试 / 再发送后「失败」标记退场）。
        last: null,
      };
    case "queued":
      return { ...rec, phase: "queued", resumed: event.resumed };
    case "approval_request":
      return { ...rec, phase: "waiting", waiting: rec.waiting + 1 };
    case "approval_decided": {
      const waiting = Math.max(0, rec.waiting - 1);
      return { ...rec, waiting, phase: waiting > 0 ? "waiting" : rec.phase === "waiting" ? "running" : rec.phase };
    }
    case "terminal": {
      // 终态收口：在途档位与待批一并清零（停止 / 失败时挂起的批准项已被后端收回）。
      let unread = rec.unread;
      let last = rec.last;
      if (event.kind === "aborted") {
        // 用户自己停的：不产生未读，也不清既有未读；终态记忆回空（既不是完成也不是失败）。
        last = rec.last;
      } else {
        last = event.kind === "done" ? "done" : "failed";
        if (event.displayed) unread = null;
        else unread = event.kind === "done" ? "reply" : "failure";
      }
      return { phase: "idle", waiting: 0, resumed: false, unread, last };
    }
    case "viewed":
      return { ...rec, unread: null };
    case "snapshot":
      return {
        ...rec,
        phase: event.inFlight ? (event.waiting > 0 ? "waiting" : rec.phase === "queued" ? "queued" : "running") : "idle",
        waiting: event.waiting,
      };
  }
}

/** 会话列表行的状态读数（形状 + 文字双通道由渲染层按它取图标与词）。 */
export type RowStatus =
  | "running"
  | "waiting"
  | "queued"
  | "unread"
  | "failed"
  | "done"
  | "idle";

export function rowStatusOf(rec: SessionRec | undefined): RowStatus {
  if (rec === undefined) return "idle";
  if (rec.phase === "waiting") return "waiting";
  if (rec.phase === "queued") return "queued";
  if (rec.phase === "running") return "running";
  if (rec.last === "failed") return "failed";
  if (rec.unread !== null) return "unread";
  if (rec.last === "done") return "done";
  return "idle";
}

/** 这个会话此刻是否「正在进行中」（拒删 / 驻留判据）：运行中、待批、排队。 */
export function isLiveRec(rec: SessionRec | undefined): boolean {
  return rec !== undefined && rec.phase !== "idle";
}

export interface SessionBook {
  of(vault: string, token: number): SessionRec;
  dispatch(vault: string, token: number, event: SessionEvent): void;
  /** 某 vault 全部已记账会话（令牌升序）。 */
  list(vault: string): Array<{ token: number; rec: SessionRec }>;
  /** 某 vault 里除 `exceptToken` 之外有待批项的会话（「N 个会话等你」的数据源，只数非当前）。 */
  awaiting(vault: string, exceptToken: number | null): Array<{ token: number; waiting: number }>;
  /** 令牌 → vault（通知点击只带令牌）。 */
  vaultOf(token: number): string | null;
  /** 会话被替换 / 删除 / vault 关闭：丢弃记录。 */
  drop(token: number): void;
  subscribe(listener: () => void): () => void;
}

export function createSessionBook(): SessionBook {
  const recs = new Map<number, { vault: string; rec: SessionRec }>();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  return {
    of(vault, token) {
      const entry = recs.get(token);
      return entry !== undefined && entry.vault === vault ? entry.rec : INITIAL_SESSION;
    },
    dispatch(vault, token, event) {
      const entry = recs.get(token);
      const before = entry !== undefined && entry.vault === vault ? entry.rec : INITIAL_SESSION;
      const after = reduceSession(before, event);
      const same =
        after.phase === before.phase &&
        after.waiting === before.waiting &&
        after.resumed === before.resumed &&
        after.unread === before.unread &&
        after.last === before.last;
      recs.set(token, { vault, rec: after });
      if (!same) notify();
    },
    list(vault) {
      return [...recs.entries()]
        .filter(([, e]) => e.vault === vault)
        .map(([token, e]) => ({ token, rec: e.rec }))
        .sort((a, b) => a.token - b.token);
    },
    awaiting(vault, exceptToken) {
      return [...recs.entries()]
        .filter(([token, e]) => e.vault === vault && token !== exceptToken && e.rec.waiting > 0)
        .map(([token, e]) => ({ token, waiting: e.rec.waiting }))
        .sort((a, b) => a.token - b.token);
    },
    vaultOf(token) {
      return recs.get(token)?.vault ?? null;
    },
    drop(token) {
      if (recs.delete(token)) notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * vault 级读数（标题栏钮 / 切换器行）：该 vault 全部会话的聚合——任一会话在途 ⇒ 在途；否则
 * 任一会话有未读 ⇒ 有未读，失败档优先于回复档。`base` 是既有按 vault 的 store 读数（视图会话 /
 * 跨 vault 事件的记账），会话账本只在**读侧**并入，不回写 store（单一相位机）。
 */
export function mergeVaultReading(
  base: ActivityState,
  sessions: ReadonlyArray<{ rec: SessionRec }>,
): ActivityState {
  let phase = base.phase;
  if (phase === "idle" && sessions.some(({ rec }) => rec.phase !== "idle")) phase = "running";
  let unread: ActivityUnread = base.unread;
  for (const { rec } of sessions) {
    if (rec.unread === "failure") unread = "failure";
    else if (rec.unread === "reply" && unread === null) unread = "reply";
  }
  return { phase, unread };
}
