// 工具调用行的状态图标（harness pane 的 tool call 完成态对勾 / 失败叉 / 运行中脉冲点）。
//
// **唯一实现**：harness 面板（`src/harness-panel.ts`）与定时任务面板（`src/cron-panel.ts`）
// 共用同一份图标资源与同一组颜色 token（`.lumir-hp-tool-ic` + `--ok` / `--danger`），
// MUST NOT 另造一份对勾。

const SVG_NS = "http://www.w3.org/2000/svg";

export type ToolIconKind = "running" | "done" | "fail";

/** 步骤行图标（图形，不进可访问名）：done = ✓、fail = ✕；running = 脉冲点（CSS 呼吸动画）。
 *  颜色由宿主行的状态类上色（`.is-done` → `--ok`、`.is-fail` → `--danger`）。 */
export function createToolIcon(kind: ToolIconKind): HTMLElement {
  const ic = document.createElement("span");
  ic.className = "lumir-hp-tool-ic";
  ic.setAttribute("aria-hidden", "true");
  if (kind !== "running") {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "11");
    svg.setAttribute("height", "11");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      kind === "done" ? "M2 6.5 4.8 9.3 10 3.5" : "M3.5 3.5l5 5M8.5 3.5l-5 5",
    );
    svg.append(path);
    ic.append(svg);
  } else {
    const pulse = document.createElement("span");
    pulse.className = "lumir-hp-tool-pulse";
    ic.append(pulse);
  }
  return ic;
}