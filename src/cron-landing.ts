// 落地位置的三档降级判定与标题重算（change add-cron-run-landing-dec22）：纯函数，零 DOM / 零
// 编辑器内核，单测直接驱动。落地发生在前端（文档已在编辑器里），因此标题解析用前端这一份
// extractHeadings（MUST NOT 新写第三份标题解析）。

import type { CopyKey } from "./copy";

/** 落地目标：vault 相对 path + 可选 heading / line + 回报时刻的 revision（不含 vault 根）。 */
export type LandingTarget = {
  path: string;
  heading: string | null;
  line: number | null;
  revision: string;
};

/** 三档降级的判定结果：line = 用行号落点；heading = 打开后按标题重算；open-only = 只打开。 */
export type LandingPlan =
  | { kind: "line"; line: number }
  | { kind: "heading" }
  | { kind: "open-only"; message: CopyKey | null };

/** 三档降级判定（spec「落地定位的三档降级与收口」）的唯一实现：
 *  - 档 1：当前指纹与回报一致且带 line ⇒ 用行号；越界只打开 + 提示，MUST NOT 静默钳到末行；
 *  - 档 2：带 heading（指纹一致但没有 line，或已不一致）⇒ 打开后按标题重算；
 *  - 档 3：其余（没有任何定位口径；或指纹已不一致且没有 heading）⇒ 只打开 + 一句人话。 */
export function landingPlan(input: {
  revisionMatch: boolean;
  line: number | null;
  heading: string | null;
  totalLines: number;
}): LandingPlan {
  if (input.revisionMatch && input.line !== null) {
    if (input.line < 1 || input.line > input.totalLines) {
      return { kind: "open-only", message: "D1445" };
    }
    return { kind: "line", line: input.line };
  }
  if (input.heading !== null) {
    return { kind: "heading" };
  }
  if (!input.revisionMatch) {
    return { kind: "open-only", message: "D1442" };
  }
  return { kind: "open-only", message: null };
}

/** 标题重算的判定（spec「落地定位的三档降级与收口」第 2 档）：唯一匹配才落点，零 / 多匹配只
 *  打开并给一句人话，MUST NOT 猜第一个。 */
export type HeadingResolution =
  | { kind: "line"; line: number }
  | { kind: "open-only"; message: CopyKey };

export function resolveLandingHeading(
  headings: readonly { text: string; line: number }[],
  heading: string,
): HeadingResolution {
  const matches = headings.filter((entry) => entry.text === heading);
  if (matches.length === 1) return { kind: "line", line: matches[0].line };
  if (matches.length === 0) return { kind: "open-only", message: "D1443" };
  return { kind: "open-only", message: "D1444" };
}

/** 落地读失败（逃逸 / 不可读）的收口：fsReadSnapshot 抛出的 fs_path_escape（路径出界）与
 *  fs_not_found（不存在 / deny / 非文件）都只给「运行结果指向的文件已不存在」一类人话，不打开任何
 *  文件、不做模糊匹配；其它错误码不在此收口（回落到调用方的通用错误提示）。 */
export function landingUnavailableMessage(errorCode: string | null): CopyKey | null {
  return errorCode === "fs_path_escape" || errorCode === "fs_not_found" ? "D1440" : null;
}

/** 目标会话 dirty 的收口判定：dirty → 只打开不定位 + 一句人话（D1441），MUST NOT 触碰未保存内容。 */
export function landingDirtyDecision(targetDirty: boolean): {
  openOnly: boolean;
  message: CopyKey | null;
} {
  return targetDirty
    ? { openOnly: true, message: "D1441" }
    : { openOnly: false, message: null };
}

/** cron:landing 事件的 mode 判定：prompt = 给带动作的提示、用户点了才落地；immediate = 直接落地
 *  （结果通知点击本身就是用户动作，MUST NOT 再要用户点第二次）。 */
export function landingModeIsPrompt(mode: "prompt" | "immediate"): boolean {
  return mode === "prompt";
}

/** 落地「打开 + 落点」段的**唯一执行实现**（`landAt` 的四个分支共用）：打开失败（`openFile` /
 *  `openPathAtLine` 返回 false）与任何异常都 MUST 收成一句人话，MUST NOT 静默返回。
 *
 *  真机现场（2026-12-23，验收场景 1324）：点击结果通知后目标文件没被打开、编辑器仍是空态、
 *  也没有任何提示——`loadSessionContent` 在并发 vault 重载下按 `save.isCurrent` 早退返回 false，
 *  而调用方既不看返回值也没有 try/catch。
 *
 *  `notOpenedText` 是「打开返回 false」那句人话（调用方从文案表取）；异常一律走调用方注入的
 *  `errorText`（与落地其它失败提示同一出口）。`afterOpened` 里的异常同样收口。 */
export async function runLandingOpen(input: {
  open: () => Promise<boolean>;
  afterOpened?: () => void;
  onFailure: (text: string) => void;
  notOpenedText: string;
  errorText: (error: unknown) => string;
}): Promise<void> {
  let opened: boolean;
  try {
    opened = await input.open();
  } catch (error) {
    input.onFailure(input.errorText(error));
    return;
  }
  if (!opened) {
    input.onFailure(input.notOpenedText);
    return;
  }
  if (input.afterOpened === undefined) return;
  try {
    input.afterOpened();
  } catch (error) {
    input.onFailure(input.errorText(error));
  }
}

