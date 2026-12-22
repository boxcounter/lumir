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

