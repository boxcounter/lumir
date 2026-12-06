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

function renderNodeLine(node, index, bbox) {
  let line = `${"  ".repeat(node.level)}- [${index}] ${node.role}`;
  const label = node.title ?? node.description ?? null;
  if (label !== null && label !== "") line += ` (${encodeText(label)})`;
  if (node.url) line += ` URL: ${node.url}`;
  if (node.valueForm === "quoted") {
    if (QUOTED_VALUE_ROLES.has(node.role)) line += ` = "${encodeText(node.value)}"`;
    else line += ` Value: ${encodeText(formatRawValue(node.role, node.value))}`;
  }
  if (bbox) line += ` @${bbox.x},${bbox.y} ${bbox.w}×${bbox.h}`;
  if (node.actions.length > 0) line += ` actions=[${node.actions.join(",")}]`;
  if (node.help !== null && node.help !== "") line += ` help="${encodeText(node.help)}"`;
  if (node.focused) line += " (focused)";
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
 * @returns {{ text: string, nodes: Map<number, object>, notices: string[] }}
 */
export function renderSnapshot({ appName, pid, window: win, tree, shot, snapshotId, screenshotId }) {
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
  for (const node of nodes) {
    const synthetic = node.index === null;
    const index = synthetic ? nextSynthetic++ : node.index;
    const bbox = node.bounds
      ? mode === "full"
        ? toShotBounds(node.bounds, windowBounds, shot)
        : toLocalBounds(node.bounds, windowBounds)
      : null;
    lines.push(renderNodeLine(node, index, bbox));
    nodeMap.set(index, {
      kind: synthetic ? "synthetic" : "element",
      elementId: synthetic ? null : String(node.index),
      role: node.role,
      label: node.title ?? node.description ?? null,
      // 全局点：点击 / 滚动的落点换算只认这一份，不受渲染口径影响
      globalBounds: node.bounds ? { ...node.bounds } : null,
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
    `- element_count: ${nodes.length}`,
    "- is_electron: false",
    truncatedLine,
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