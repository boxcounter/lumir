import { onRelabel, t } from "./copy";
import {
  CONTENT_WIDTH_MAX,
  CONTENT_WIDTH_MIN,
  HARNESS_WIDTH_LABEL,
  HARNESS_WIDTH_MAX,
  HARNESS_WIDTH_MIN,
  HARNESS_WIDTH_TOGGLE_LABEL,
  WIDTH_POPOVER_TITLE,
  WIDTH_PREVIEW_HINT,
} from "./content-width";
import type { ContentWidthControls } from "./content-width";
import { registerEscapeLayer, unregisterEscapeLayer } from "./escape-router";

export interface ContentWidthPopoverDeps {
  mount: HTMLElement;
  trigger: HTMLButtonElement;
  controls: ContentWidthControls;
}

export interface ContentWidthPopover {
  close(): void;
  isOpen(): boolean;
}

export function createContentWidthPopover(deps: ContentWidthPopoverDeps): ContentWidthPopover {
  const popover = document.createElement("div");
  popover.id = "lumir-content-width-popover";
  popover.className = "content-width-popover";
  popover.setAttribute("popover", "auto");
  popover.setAttribute("aria-labelledby", "lumir-content-width-popover-title");

  const title = document.createElement("h2");
  title.id = "lumir-content-width-popover-title";
  const hint = document.createElement("p");
  hint.id = "lumir-content-width-popover-hint";
  const row = document.createElement("div");
  row.className = "content-width-range-row";
  const label = document.createElement("label");
  label.className = "visually-hidden";
  label.htmlFor = "lumir-modeline-content-width";
  const range = document.createElement("input");
  range.id = "lumir-modeline-content-width";
  range.name = "content_width";
  range.type = "range";
  range.min = String(CONTENT_WIDTH_MIN);
  range.max = String(CONTENT_WIDTH_MAX);
  range.step = "1";
  range.setAttribute("aria-describedby", hint.id);
  const output = document.createElement("output");
  output.id = "lumir-modeline-content-width-value";
  output.className = "content-width-range-value";
  output.htmlFor = range.id;
  row.append(label, range, output);
  const ends = document.createElement("div");
  ends.className = "content-width-range-ends";
  ends.setAttribute("aria-hidden", "true");
  const min = document.createElement("span");
  min.textContent = String(CONTENT_WIDTH_MIN);
  const max = document.createElement("span");
  max.textContent = String(CONTENT_WIDTH_MAX);
  ends.append(min, max);
  // Harness 栏宽（change widen-harness-reading-column-dec17）：既有编辑器 range 下方一个复选框，
  // 勾选后才显示第二条 range（760–1200，可见 label + px 读数）；不新增 modeline 按钮。
  const harnessToggleLabel = document.createElement("label");
  harnessToggleLabel.className = "content-width-harness-toggle";
  const harnessToggle = document.createElement("input");
  harnessToggle.id = "lumir-modeline-harness-content-width-toggle";
  harnessToggle.name = "harness_content_width_separate";
  harnessToggle.type = "checkbox";
  const harnessToggleText = document.createElement("span");
  harnessToggleLabel.append(harnessToggle, harnessToggleText);
  const harnessDetails = document.createElement("div");
  harnessDetails.id = "lumir-modeline-harness-content-width-details";
  harnessDetails.className = "content-width-harness";
  harnessDetails.hidden = true;
  const harnessLabel = document.createElement("label");
  harnessLabel.id = "lumir-modeline-harness-content-width-label";
  harnessLabel.htmlFor = "lumir-modeline-harness-content-width";
  const harnessRow = document.createElement("div");
  harnessRow.className = "content-width-range-row";
  const harnessRange = document.createElement("input");
  harnessRange.id = "lumir-modeline-harness-content-width";
  harnessRange.name = "harness_content_width";
  harnessRange.type = "range";
  harnessRange.min = String(HARNESS_WIDTH_MIN);
  harnessRange.max = String(HARNESS_WIDTH_MAX);
  harnessRange.step = "1";
  harnessRange.setAttribute("aria-describedby", hint.id);
  const harnessOutput = document.createElement("output");
  harnessOutput.id = "lumir-modeline-harness-content-width-value";
  harnessOutput.className = "content-width-range-value";
  harnessOutput.htmlFor = harnessRange.id;
  harnessRow.append(harnessRange, harnessOutput);
  const harnessEnds = document.createElement("div");
  harnessEnds.className = "content-width-range-ends";
  harnessEnds.setAttribute("aria-hidden", "true");
  const harnessMin = document.createElement("span");
  harnessMin.textContent = String(HARNESS_WIDTH_MIN);
  const harnessMax = document.createElement("span");
  harnessMax.textContent = String(HARNESS_WIDTH_MAX);
  harnessEnds.append(harnessMin, harnessMax);
  harnessDetails.append(harnessLabel, harnessRow, harnessEnds);
  popover.append(title, hint, row, ends, harnessToggleLabel, harnessDetails);
  deps.mount.append(popover);
  deps.controls.register(range, output);
  deps.controls.registerHarness({
    checkbox: harnessToggle,
    range: harnessRange,
    output: harnessOutput,
    details: harnessDetails,
  });

  let open = false;
  function close(): void {
    if (!open) return;
    popover.hidePopover();
    open = false;
    unregisterEscapeLayer("content-width-popover");
    deps.trigger.setAttribute("aria-expanded", "false");
    if (popover.contains(document.activeElement) || document.activeElement === document.body) {
      deps.trigger.focus();
    }
  }

  function show(): void {
    if (open) return;
    deps.controls.sync();
    popover.showPopover();
    open = true;
    deps.trigger.setAttribute("aria-expanded", "true");
    registerEscapeLayer("content-width-popover", close);
    range.focus();
  }

  deps.trigger.addEventListener("click", () => {
    if (open) close();
    else show();
  });
  popover.addEventListener("toggle", (raw) => {
    const event = raw as Event & { newState: string };
    if (event.newState !== "closed") return;
    open = false;
    unregisterEscapeLayer("content-width-popover");
    deps.trigger.setAttribute("aria-expanded", "false");
    if (popover.contains(document.activeElement) || document.activeElement === document.body) {
      deps.trigger.focus();
    }
  });

  const relabel = (): void => {
    title.textContent = WIDTH_POPOVER_TITLE();
    hint.textContent = WIDTH_PREVIEW_HINT();
    label.textContent = t("D1097");
    harnessToggleText.textContent = HARNESS_WIDTH_TOGGLE_LABEL();
    harnessLabel.textContent = HARNESS_WIDTH_LABEL();
    deps.controls.sync();
  };
  relabel();
  onRelabel(relabel);

  return { close, isOpen: () => open };
}
