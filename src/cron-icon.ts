// cron 时钟图标（change add-cron-task-visibility-dec20 的 modeline 指示钮与被拒提示条共用）：
// modeline 指示钮（src/shell.ts）与被拒点击提示条（src/main.ts）用同一份 SVG，MUST NOT 另造
// 一份时钟（REVIEW.md「同一语义两处真源」条）。SVG 只画图形、aria-hidden——可访问名由宿主承载
// （指示钮的 title / aria-label，或提示条正文）。
const SVG_NS = "http://www.w3.org/2000/svg";

export function createCronIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("aria-hidden", "true");
  const face = document.createElementNS(SVG_NS, "circle");
  face.setAttribute("cx", "8");
  face.setAttribute("cy", "8");
  face.setAttribute("r", "6.2");
  const hands = document.createElementNS(SVG_NS, "path");
  hands.setAttribute("d", "M8 4.6V8l2.3 1.5");
  hands.setAttribute("stroke-linecap", "round");
  svg.append(face, hands);
  return svg;
}
