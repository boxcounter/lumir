import type { Page } from "@playwright/test";

/** `harness_state` 的零态桩：与 Rust `StateSnapshot::empty` 同形（session.rs：messages 空、
 *  usage 零值、pending_approval null、warn_ctx_pct 85）。真后端对新会话返回的就是这份；
 * 通用 stub 不认识 harness_* 命令，不补这条桩 transcript 会停在未初始化态——那不是用户看到
 * 的空会话形态（HP1 起用量读数随头部栏退场，默认消息为空，分栏绘制场景注入合成对话）。
 * M406 起补两条会话清单桩：harness_list_sessions 返回两份合成留存（浮层只列历史会话），
 * harness_delete_session 记录参数并成功返回（行内删除的确认路径）。 */
export async function stubHarnessState(
  page: Page,
  sessions: Array<{ session_id: string; first_user_text: string; ts: number }> = [
    { session_id: "s1759912345678-k3x9ab", first_user_text: "帮我整理这份笔记", ts: 1759912345 },
    { session_id: "s1759912000000-a1b2c3", first_user_text: "旧会话草稿", ts: 1759912000 },
  ],
  messages: Array<Record<string, unknown>> = [],
): Promise<void> {
  await page.addInitScript(
    ({ rows, panelMessages }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
      w.__deletedSessions = [] as string[];
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") {
          return JSON.stringify({
            messages: panelMessages,
            usage: { ctx_pct: 0, cache_pct_session: 0 },
            pending_approval: null,
            warn_ctx_pct: 85,
          });
        }
        if (cmd === "harness_list_sessions") return JSON.stringify(rows);
        if (cmd === "harness_delete_session") {
          w.__deletedSessions.push(args.session_id as string);
          return null;
        }
        // 新建会话的成功桩（M350 的幂等语义由 Rust 单测钉住；本层只判界面后果）。
        if (cmd === "harness_new_session") return null;
        return invoke(cmd, args);
      };
    },
    { rows: sessions, panelMessages: messages },
  );
}
