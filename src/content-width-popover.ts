import { onRelabel, t } from "./copy";
import { CONTENT_WIDTH_MAX, CONTENT_WIDTH_MIN, WIDTH_POPOVER_TITLE, WIDTH_PREVIEW_HINT } from "./content-width";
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
  popover.append(title, hint, row, ends);
  deps.mount.append(popover);
  deps.controls.register(range, output);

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
    deps.controls.sync();
  };
  relabel();
  onRelabel(relabel);

  return { close, isOpen: () => open };
}
