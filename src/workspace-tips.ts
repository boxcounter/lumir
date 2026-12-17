// 无 Tab 空工作区与首启共用的产品特有 tips（Alex 2026-11-28 重设计）。
//
// 本模块只产 DOM，不读全局状态、不注册事件。首启与普通 / 双 pane 空态由装配层选择挂载点，
// 但内容、顺序与语义只能来自这里。静态 region 用 tabindex=-1 承接程序焦点，不进入 Tab 序；
// 可见 h2 同时是它的读屏名，h3 让各条进入读屏标题导航。

import type { CopyKey } from "./copy";
import { t } from "./copy";
import { glyphForCommand } from "./key-glyphs";
import type { CommandId } from "./keys";

interface TipFeature {
  id: "outline" | "quick-open" | "wikilink" | "split-pane" | "close-pane" | "toggle-sidebar" | "harness-panel" | "harness-sessions";
  title: CopyKey;
  description: CopyKey;
  token:
    | { kind: "key"; command: CommandId }
    | { kind: "token"; text: string }
    | { kind: "gesture"; token: CopyKey };
}

// 2026-12-06 重排（change refine-pane-tips-session-focus-dec06）：保留 outline / wikilink
// 的既有槽位，quote 槽换 Quick Open、Harness 槽换 Split Pane，Close Pane 接在 Split 之后。
// 键位字形从默认绑定表派生，不硬编码。
const FEATURES: readonly TipFeature[] = [
  {
    id: "outline",
    title: "D1038",
    description: "D1092",
    token: { kind: "key", command: "toc.toggle" },
  },
  {
    id: "quick-open",
    title: "D1108",
    description: "D1111",
    token: { kind: "key", command: "app.quick-open" },
  },
  {
    id: "wikilink",
    title: "D1042",
    description: "D1094",
    token: { kind: "token", text: "[[" },
  },
  {
    id: "split-pane",
    title: "D1109",
    description: "D1112",
    token: { kind: "key", command: "pane.split" },
  },
  {
    id: "close-pane",
    title: "D1110",
    description: "D1113",
    token: { kind: "key", command: "pane.close" },
  },
  // 2026-12-17（change harness-composer-and-tips-dec17）：第 06 条，文件树开合；字形仍从默认绑定表派生。
  {
    id: "toggle-sidebar",
    title: "D1352",
    description: "D1353",
    token: { kind: "key", command: "view.toggle-sidebar" },
  },
];

// Harness 空态与 content pane 共用同一份结构 / 样式来源（同一个 createWorkspaceTips），只是条目不同：
// 面板开合与会话浮层两条。数值不另抄一份平行样式。
const HARNESS_FEATURES: readonly TipFeature[] = [
  {
    id: "harness-panel",
    title: "D1040",
    description: "D1114",
    token: { kind: "key", command: "harness.toggle" },
  },
  {
    id: "harness-sessions",
    title: "D1308",
    description: "D1309",
    token: { kind: "key", command: "harness.sessions" },
  },
];

/** 建一块共享空态 tips。id 由调用方按 pane 提供，保证可见标题与 region 的引用唯一。 */
export function createWorkspaceTips(id: string, variant: "workspace" | "harness" = "workspace"): HTMLElement {
  const features = variant === "harness" ? HARNESS_FEATURES : FEATURES;
  const root = document.createElement("section");
  root.className = variant === "harness" ? "workspace-tips workspace-tips-embedded" : "workspace-tips";
  root.tabIndex = -1;
  root.setAttribute("role", "region");
  root.setAttribute("aria-labelledby", `${id}-title`);

  const body = document.createElement("div");
  body.className = "workspace-tips-body";
  const title = document.createElement("h2");
  title.id = `${id}-title`;
  title.className = "workspace-tips-title";
  title.textContent = t("D1035");
  body.append(title);

  const list = document.createElement("ol");
  list.className = "workspace-tips-list";
  // Safari 在 list-style:none + grid 下会移除原生列表语义，显式恢复（modern-web-guidance）。
  list.setAttribute("role", "list");
  features.forEach((feature, index) => {
    const item = document.createElement("li");
    item.className = "workspace-tips-item";
    item.dataset.tip = feature.id;

    const marker = document.createElement("span");
    marker.className = "workspace-tips-index";
    marker.setAttribute("aria-hidden", "true");
    marker.textContent = String(index + 1).padStart(2, "0");

    const copy = document.createElement("div");
    copy.className = "workspace-tips-copy";
    const label = document.createElement("h3");
    label.className = "workspace-tips-label";
    label.textContent = t(feature.title);
    const description = document.createElement("p");
    description.className = "workspace-tips-description";
    description.textContent = t(feature.description);
    copy.append(label, description);

    const token = document.createElement(feature.token.kind === "gesture" ? "span" : "kbd");
    token.className = `workspace-tips-token workspace-tips-${feature.token.kind}`;
    token.textContent =
      feature.token.kind === "key"
        ? glyphForCommand(feature.token.command, true)
        : feature.token.kind === "gesture"
          ? `${t(feature.token.token)} →`
          : feature.token.text;
    item.append(marker, copy, token);
    list.append(item);
  });

  body.append(list);
  root.append(body);
  return root;
}
