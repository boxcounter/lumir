// WINDOW_CHANGED 有界重试：只包 **观察** 步骤，绝不重放输入动作。
//
// 为什么只到观察层：
//   - cua 对 WINDOW_CHANGED 的口径是「这次观察作废、重新观察」
//     （"Window moved or resized during capture; observe again"），重新截图 / 重读树是安全的；
//   - 输入动作一旦可能已经投递，重试就是第二次点击 / 第二次键入。所以 invoke / click /
//     scroll / setValue / performAction / pressKey / typeText 一律不包在这里，它们抛
//     WINDOW_CHANGED 时原样上抛（宁可判 FAIL，也不重放）。
//
// 判据本体是纯函数，程序里用 toString() 嵌同一份源码（与 landing.mjs 同手法）；单测直接跑
// 这份源码的行为，不另写文本形状的判据（REVIEW.md「断言等价于子串，没有区分度」条）。
//
// @param {() => Promise<any>} fn 观察步骤（窗口枚举 / AX 读 / 截图）
// @param {{ attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<void> }} [options]
export async function retryWindowChanged(fn, options = {}) {
  const attempts = options.attempts ?? 4;
  const delayMs = options.delayMs ?? 400;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let last;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      // 判据是完整 token 的 `code` 或 `message`：host 侧 transportError 的 message 不带 code 前缀
      // （code 只在 `.code`），native 侧 NativeError 的 message 带 `WINDOW_CHANGED: …` 前缀——两路都要接。
      // 只认完整 `WINDOW_CHANGED`，不做 `WINDOW` / `CHANGED` 子串放宽（放宽只会多几次重新观察，
      // 但这正是「只重试 WINDOW_CHANGED」这条口径要钉的宽度）。
      const code = error && error.code !== undefined ? String(error.code) : "";
      const message = error && error.message !== undefined ? String(error.message) : String(error);
      // 只重试 WINDOW_CHANGED；其余错误（-25201 已由读树那档处理、SESSION_LOCKED 等环境项）
      // 一次都不重试。最后第 4 次也照样抛**原始**错误对象，不包装。
      if ((code !== "WINDOW_CHANGED" && !message.includes("WINDOW_CHANGED")) || attempt === attempts - 1) break;
      await sleep(delayMs);
    }
  }
  throw last;
}
