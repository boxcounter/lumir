// computer use 能力侧的 AX 文本 → 套件能解析的快照格式（纯函数，单测逐字段对账）。
//
// 两侧格式不同（实测，2026-12-06）：
//   能力侧一行一个元素：`- [N] AXRole subrole=… disabled focused expanded=… selected…
//   valueWritable=… "title" = "value" description="…" help="…" url="…" id="…" actions=["AXPress"]
//   bounds=[x,y,w,h]`，bounds 是**全局点**（浮点），且**只有可寻址节点才有 `[N]` 与 bounds**
//   （`AXTreeProjection.swift`：`node.index = node.addressable ? indexed.count : nil`）。
//   套件侧（`lib/ax.mjs`）认的是：缩进 2 空格一层的 `- [N] AXRole (label) = "value" @x,y w×h
//   actions=[AXPress] help="…" (focused) (disabled)`，bbox 是**窗口局部点**（mode=ax）或
//   **截图像素**（mode=full），外加一段 header（app / pid / element_count / 窗口矩形 / coords）。
//
// 这里做四件事：① 解析能力侧的行；② 字段名与形态对齐（含 `Value:` / `= "…"` 两种 value 形态、
// `(focused)` / `(disabled)` 标记、actions 去引号）；③ 坐标口径换算；④ 给无 `[N]` 的节点编**合成
// index**（套件的解析器只认带 `[N]` 的行，不补就会静默丢节点）。

/** 合成 index 的起点：远高于能力侧的真实 index（真实 index 从 0 连续编到可寻址节点数），不碰撞。 */
export const SYNTHETIC_INDEX_BASE = 1_000_000;

/** 套件侧用 `= "…"` 渲染 value 的角色（实测：AXTextField / AXTextArea / AXStaticText）。 */
const QUOTED_VALUE_ROLES = new Set(["AXTextField", "AXTextArea", "AXStaticText"]);

/**
 * 能力侧广告、但上游 dump 里**从不出现**的动作（实测 6773 行上游 dump：AXButton 只带
 * `[AXPress]`、AXTextArea 只带 `[AXPress]` 或 `[AXPress, AXShowWritingTools]`、AXMenuBar 带
 * `[AXCancel, AXPress, AXPick]`）。能力侧给 WKWebView 的每个节点都加 `AXShowMenu` /
 * `AXScrollToVisible`，照搬会让行尾多出一截、也会让 `AXStaticText` 之类「上游没有动作」的
 * 节点凭空多出动作——两者都会改掉既有断言的解析结果。
 */
const DROPPED_ACTIONS = new Set(["AXShowMenu", "AXScrollToVisible", "AXShowDefaultUI", "AXShowAlternateUI"]);

/** 上游 dump 里「有 bbox 但没有动作」的角色（实测：AXScrollArea / AXTable / AXList）。 */
const BBOX_WITHOUT_ACTIONS = new Set(["AXScrollArea", "AXTable", "AXList", "AXWindow"]);

/** 上游 dump 里「有动作但没有 bbox」的角色（实测：AXMenuBar / AXMenu）。 */
const ACTIONS_WITHOUT_BBOX = new Set(["AXMenuBar", "AXMenu"]);

/** 上游 dump 里不作为独立节点出现的角色（菜单栏子项被折叠进 AXMenuBar 行）。 */
const DROPPED_ROLES = new Set(["AXMenuBarItem"]);

/**
 * 系统界面进程（菜单栏宿主 / 通知中心 / 控制中心）的窗口属主名。这些进程的菜单栏子项**要**保留：
 * 套件靠 `AXMenuBarItem (Clock)` 点时钟开合通知中心（`lib/execute.mjs` 的 `pickMenuBarClock`），上游对
 * 菜单栏宿主的读数也是独立节点（2026-12-20 只读探查）。折叠只针对应用自己的菜单栏（Lumir 的 File / Edit…）。
 */
export const SYSTEM_UI_APP_NAMES = Object.freeze(["MenuBarAgent", "NotificationCenter", "Notification Center", "ControlCenter", "Control Center"]);

/**
 * 上游 dump 里「help 与可访问名同值」的角色（实测：AXButton 4680 行里 4568 行带 help，
 * 且取值与括号里的可访问名逐字相同；AXCheckBox / AXPopUpButton 同形；AXRadioButton 未保存时
 * 两者不同、已保存时相同）。能力侧对**同值字段去重**（`AXTextFormatter.field` 的
 * `deduplicate`），于是这些节点的 help 被吞掉——而套件的就绪门 `hasFiles` 正是靠
 * `n.title`（`lib/ax.mjs` 的宽松口径会吃到 `help="…"`）判「树里有 .md 行」。
 * 所以驱动按同值把 help 补回来：这不是凭空造数据，被吞掉的就是同一个字符串。
 */
const HELP_FROM_LABEL_ROLES = new Set(["AXButton", "AXPopUpButton", "AXRadioButton", "AXCheckBox"]);

const NODE_LINE_RE = /^(\s*)- (?:\[(\d+)\] )?([A-Za-z][A-Za-z0-9_]*)(.*)$/;

/**
 * 读一个 Swift 字面量字符串（能力侧用 `String(reflecting:)` 渲染文本字段）。
 * 只解 Swift 字面量的转义；套件侧只把 `\n` 两字符还原成换行（`lib/ax.mjs` 的 `decodeAxText`），
 * 所以**引号 / 反斜杠 / tab 必须在这里解掉**，否则套件会读到字面量反斜杠。
 */
function readSwiftString(text, start) {
  let out = "";
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") {
      const next = text[i + 1];
      if (next === "n") { out += "\n"; i += 2; continue; }
      if (next === "t") { out += "\t"; i += 2; continue; }
      if (next === "r") { out += "\r"; i += 2; continue; }
      if (next === "0") { out += "\0"; i += 2; continue; }
      if (next === "u" && text[i + 2] === "{") {
        const end = text.indexOf("}", i);
        if (end < 0) { out += text.slice(i); return { value: out, end: text.length }; }
        out += String.fromCodePoint(Number.parseInt(text.slice(i + 3, end), 16));
        i = end + 1;
        continue;
      }
      if (next === '"' || next === "\\" || next === "'") { out += next; i += 2; continue; }
      out += next ?? "";
      i += 2;
      continue;
    }
    if (ch === '"') return { value: out, end: i + 1 };
    out += ch;
    i += 1;
  }
  return { value: out, end: text.length };
}

/** 从 `[...]` 里读出一串 Swift 字面量字符串（actions 用）。 */
function readStringList(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '"') { i += 1; continue; }
    const s = readSwiftString(text, i);
    out.push(s.value);
    i = s.end;
  }
  return out;
}

function assignField(node, key, value) {
  switch (key) {
    case "subrole": node.subrole = value; break;
    case "expanded": node.expanded = value; break;
    case "selected": node.selected = value; break;
    case "valueWritable": node.valueWritable = value; break;
    case "selectionWritable": node.selectionWritable = value; break;
    case "placeholder": node.placeholder = value; break;
    case "description": node.description = value; break;
    case "help": node.help = value; break;
    case "url": node.url = value; break;
    case "id": node.identifier = value; break;
    case "selectedText": node.selectedText = value; break;
    case "selection": node.selection = value; break;
    case "value":
      node.value = value;
      node.valueForm = value === "unavailable" ? "unavailable" : "quoted";
      break;
    case "actions": node.actions = readStringList(value); break;
    case "bounds":
      node.bounds = value === "unavailable" ? null : parseBounds(value);
      break;
    default:
      node.unknown[key] = value;
  }
}

function parseBounds(value) {
  const parts = String(value).split(",").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
}

/** 解析能力侧的一行节点；不是节点行回 null。 */
export function parseNodeLine(line) {
  const m = NODE_LINE_RE.exec(line);
  if (!m) return null;
  const [, indent, indexText, role, rest] = m;
  const node = {
    level: indent.length / 2,
    index: indexText === undefined ? null : Number(indexText),
    role,
    subrole: null,
    disabled: false,
    focused: false,
    expanded: null,
    selected: null,
    valueWritable: null,
    selectionWritable: null,
    title: null,
    value: null,
    valueForm: null,
    placeholder: null,
    description: null,
    help: null,
    url: null,
    identifier: null,
    selection: null,
    selectedText: null,
    actions: [],
    bounds: null,
    unknown: {},
  };
  let i = 0;
  while (i < rest.length) {
    if (/\s/.test(rest[i])) { i += 1; continue; }
    if (rest[i] === '"') {
      const s = readSwiftString(rest, i);
      if (node.title === null) node.title = s.value;
      i = s.end;
      continue;
    }
    if (rest[i] === "=") {
      let j = i + 1;
      while (j < rest.length && /\s/.test(rest[j])) j += 1;
      if (rest[j] === '"') {
        const s = readSwiftString(rest, j);
        node.value = s.value;
        node.valueForm = "quoted";
        i = s.end;
        continue;
      }
      i += 1;
      continue;
    }
    const keyMatch = /^([A-Za-z][A-Za-z0-9_]*)=/.exec(rest.slice(i));
    if (keyMatch) {
      const key = keyMatch[1];
      const j = i + keyMatch[0].length;
      if (rest[j] === '"') {
        const s = readSwiftString(rest, j);
        assignField(node, key, s.value);
        i = s.end;
        continue;
      }
      if (rest[j] === "[") {
        const end = rest.indexOf("]", j);
        assignField(node, key, rest.slice(j + 1, end < 0 ? rest.length : end));
        i = end < 0 ? rest.length : end + 1;
        continue;
      }
      let k = j;
      while (k < rest.length && !/\s/.test(rest[k])) k += 1;
      assignField(node, key, rest.slice(j, k));
      i = k;
      continue;
    }
    let k = i;
    while (k < rest.length && !/\s/.test(rest[k])) k += 1;
    const word = rest.slice(i, k);
    if (word === "disabled") node.disabled = true;
    else if (word === "focused") node.focused = true;
    else if (word === "selected") node.selected = "true";
    i = k;
  }
  return node;
}

/** 解析整棵树：节点数组 + 能力侧的收尾提示行（截断 / 菜单折叠等）。 */
export function parseDshTree(tree) {
  const nodes = [];
  const notices = [];
  for (const line of String(tree).split("\n")) {
    if (line.trim() === "") continue;
    const node = parseNodeLine(line);
    if (node) nodes.push(node);
    else notices.push(line.trim());
  }
  return { nodes, notices };
}

/**
 * 文本字段的首尾空白裁掉（实测：上游 6773 行 dump 里 value / label / help **没有一处**带首尾空白，
 * 而能力侧原样保留——例如工具行徽章的 `"vault_read "` 会被原样带出来，钉行尾的判据因此恒红）。
 */
export function trimText(text) {
  return text === null || text === undefined ? null : String(text).trim();
}

/** 能力侧文本字段 → 套件侧编码：只把真换行写成 `\n` 两字符（套件只解这一条）。 */
export function encodeText(text) {
  return String(text).replace(/\n/g, "\\n");
}

/** 非文本控件的 `Value:` 形态：AXRadioButton 的 1 / 0 渲染成 true / false（套件断言按这个写）。 */
export function formatRawValue(role, value) {
  if (role === "AXRadioButton") {
    if (value === "1") return "true";
    if (value === "0") return "false";
  }
  return value;
}

/** 节点 i 之下（更深层）是否还有 focused 节点——焦点链的叶子判据。 */
function hasFocusedDescendant(nodes, i) {
  const level = nodes[i].level;
  for (let j = i + 1; j < nodes.length; j += 1) {
    if (nodes[j].level <= level) return false;
    if (nodes[j].focused) return true;
  }
  return false;
}

function toLocalBounds(bounds, windowBounds) {
  return {
    x: Math.round(bounds.x - windowBounds.x),
    y: Math.round(bounds.y - windowBounds.y),
    w: Math.round(bounds.w),
    h: Math.round(bounds.h),
  };
}

function toShotBounds(bounds, windowBounds, shot) {
  const kx = shot.w / windowBounds.w;
  const ky = shot.h / windowBounds.h;
  return {
    x: Math.round((bounds.x - windowBounds.x) * kx),
    y: Math.round((bounds.y - windowBounds.y) * ky),
    w: Math.round(bounds.w * kx),
    h: Math.round(bounds.h * ky),
  };
}

function renderNodeLine(node, index, bbox, { actions, focused }) {
  let line = `${"  ".repeat(node.level)}- [${index}] ${node.role}`;
  const label = trimText(node.title ?? node.description ?? null);
  const value = node.valueForm === "quoted" ? trimText(node.value) : null;
  // 文本控件（AXTextField / AXTextArea / AXStaticText）**有值时不带可访问名**（实测上游 dump：
  // 空 composer 是 `AXTextArea (问点什么…) @…`，有值时是 `AXTextArea = "…" @…`，两者从不同时出现；
  // 0 行同时带括号名与 `= "…"`）。照搬会让钉 `AXTextArea = "…"` 形态的判据恒红。
  // **空值不算「有值」**：能力侧对空值给 `value=""`，而上游对空 composer 只给可访问名、不写
  // `= ""`（套件按 `name: "问点什么"` 定位空 composer，丢了名就找不到节点）。
  const quotedValue = value !== null && value !== "" && QUOTED_VALUE_ROLES.has(node.role);
  if (label !== null && label !== "" && !quotedValue) line += ` (${encodeText(label)})`;
  if (node.url) line += ` URL: ${node.url}`;
  if (value !== null) {
    if (QUOTED_VALUE_ROLES.has(node.role)) {
      if (value !== "") line += ` = "${encodeText(value)}"`;
    } else {
      line += ` Value: ${encodeText(formatRawValue(node.role, value))}`;
    }
  }
  if (bbox) line += ` @${bbox.x},${bbox.y} ${bbox.w}×${bbox.h}`;
  if (actions.length > 0) line += ` actions=[${actions.join(",")}]`;
  const ownHelp = trimText(node.help);
  const help =
    ownHelp !== null && ownHelp !== ""
      ? ownHelp
      : label !== null && label !== "" && !quotedValue && HELP_FROM_LABEL_ROLES.has(node.role)
        ? label
        : null;
  if (help !== null && help !== "") line += ` help="${encodeText(help)}"`;
  if (focused) line += " (focused)";
  if (node.disabled) line += " (disabled)";
  return line;
}

const COORDS_WINDOW_LOCAL =
  "- coords: bbox `@x,y w×h` are WINDOW-LOCAL POINTS (origin = window top-left, 1:1 points — NOT screenshot pixels; they run LARGER than screenshot pixels by ~window_w/screenshot_w). Do NOT feed these to click/scroll/drag x,y — those still resolve as screenshot pixels against the most recent image observation's anchor (error if none). Use index-based actions, or re-observe with a screenshot (mode:\"full\"/\"image\") to get pixel coordinates";
const COORDS_SCREENSHOT_PIXELS =
  "- coords: bbox `@x,y w×h` and click/scroll/drag x,y are screenshot pixels (origin = top-left of the screenshot)";

/**
 * 合成套件侧快照。
 *
 * @param {object} input
 * @param {string} input.appName      能力侧窗口的 appName
 * @param {number} input.pid
 * @param {object} input.window       `{ windowId, title, bounds: {x,y,width,height} }`（全局点）
 * @param {string} input.tree         能力侧的 AX 文本（details: true）
 * @param {{w:number,h:number}|null} input.shot  截图尺寸（mode=full 才有）
 * @param {string} input.snapshotId
 * @param {string} input.screenshotId
 * @param {boolean} [input.imageBounds] 仅观察图片的会话可保留宿主提供的真实尺寸，不补造可点击动作。
 * @returns {{ text: string, nodes: Map<number, object>, notices: string[] }}
 */
export function renderSnapshot({ appName, pid, window: win, tree, shot, snapshotId, screenshotId, imageBounds = false, windowless = false }) {
  const { nodes, notices } = parseDshTree(tree);
  const windowBounds = {
    x: Math.round(win.bounds.x),
    y: Math.round(win.bounds.y),
    w: Math.round(win.bounds.width),
    h: Math.round(win.bounds.height),
  };
  const mode = shot ? "full" : "ax";
  const lines = [];
  const nodeMap = new Map();
  let nextSynthetic = SYNTHETIC_INDEX_BASE;
  let rendered = 0;
  const keepMenuBarItems = SYSTEM_UI_APP_NAMES.includes(appName);
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    // 菜单栏子项在上游 dump 里被折叠进 AXMenuBar 行，不作为独立节点出现（套件因此用 Swift helper
    // 点菜单）。照搬成独立节点会改掉既有断言的解析结果，也会让菜单点击的兜底判据失效。
    // 系统界面进程例外（见 SYSTEM_UI_APP_NAMES）：时钟项是套件要点的目标。
    if (DROPPED_ROLES.has(node.role) && !keepMenuBarItems) continue;
    const synthetic = node.index === null;
    const index = synthetic ? nextSynthetic++ : node.index;
    const actions = node.actions.filter((a) => !DROPPED_ACTIONS.has(a));
    // bbox 口径（实测上游 dump）：有可见动作的节点给 bbox；AXScrollArea / AXTable / AXList /
    // AXWindow 即使没有动作也给；AXMenuBar / AXMenu 只给动作不给 bbox；只观察图片时另保留原有图像尺寸。
    const wantBbox =
      (actions.length > 0 && !ACTIONS_WITHOUT_BBOX.has(node.role)) || BBOX_WITHOUT_ACTIONS.has(node.role) ||
      (imageBounds && node.role === "AXImage");
    const bbox =
      wantBbox && node.bounds
        ? mode === "full"
          ? toShotBounds(node.bounds, windowBounds, shot)
          : toLocalBounds(node.bounds, windowBounds)
        : null;
    // 能力侧把整条焦点链（祖先 + 叶子）都标 focused，而套件的 `focusedRoleReading` 要求**恰有一个**
    // focused 节点（上游 dump 也只标叶子）。所以只保留「没有 focused 后代」的那个。
    const focused = node.focused && !hasFocusedDescendant(nodes, i);
    lines.push(renderNodeLine(node, index, bbox, { actions, focused }));
    rendered += 1;
    nodeMap.set(index, {
      kind: synthetic ? "synthetic" : "element",
      elementId: synthetic ? null : String(node.index),
      role: node.role,
      label: trimText(node.title ?? node.description ?? null),
      // 全局点：点击 / 滚动的落点换算只认这一份，不受渲染口径影响
      globalBounds: node.bounds ? { ...node.bounds } : null,
      // 焦点叶子（与 dump 里的 `(focused)` 同一判据）：type_text 的 index 分支据此决定
      // 「目标已聚焦就跳过点击」——点一次会把 ⌘A 选区点没（2026-12-09 扫掠场景 866）。
      focused,
    });
  }
  const truncated = notices.some((n) => /truncated/i.test(n));
  const menuCollapsed = notices.some((n) => /Menu contents omitted/i.test(n));
  const truncatedLine = truncated
    ? "- truncated: true [limits]"
    : menuCollapsed
      ? "- truncated: true [closed_menu]"
      : "- truncated: false";
  const header = [
    `AX snapshot_id=${snapshotId}. Pass this ID with index-based actions; it is separate from the screenshot_id and diff revision.`,
    `# ${appName} App State`,
    "",
    `- app: ${appName}`,
    `- pid: ${pid}`,
    `- window_title: ${win.title ?? ""}`,
    `- element_count: ${rendered}`,
    "- is_electron: false",
    truncatedLine,
    // 系统界面进程零窗口（通知中心面板收起）：空树是「没有窗口」，不是「窗口里没东西」。
    ...(windowless ? ["- windowless: true"] : []),
    `- ${mode === "full" ? "captured_bounds" : "window_bounds"}: x=${windowBounds.x} y=${windowBounds.y} w=${windowBounds.w} h=${windowBounds.h} (screen points)`,
    mode === "full" ? `- screenshot: ${shot.w}×${shot.h} px` : "- screenshot: none — no image attached",
    mode === "full" ? COORDS_SCREENSHOT_PIXELS : COORDS_WINDOW_LOCAL,
  ].join("\n");
  const body = ["```text", ...lines, "```"].join("\n");
  const tail =
    mode === "full"
      ? `\nScreenshot: window_id=${win.windowId}, screenshot_id=${screenshotId}; ${shot.w}×${shot.h} pixels. Use these IDs with coordinates in this image's pixels, origin (0,0) at its top-left.`
      : "";
  return { text: `${header}\n\n${body}${tail}`, nodes: nodeMap, notices };
}
