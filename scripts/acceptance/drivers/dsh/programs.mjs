// 套件 8 个工具 → computer use 能力侧 cua_run_code 程序（纯字符串构造，单测逐条对账）。
//
// 程序纪律（读 dsh-cua / dsh-cua-mcp 的 README 与 2026-12-06 实测）：
//   - 程序是 TypeScript REPL 语句，只能用可擦除语法；顶层不能 return、不能用 console；
//     这里一律把主体包进一个立即执行的 async 函数，因此没有任何顶层声明——
//     多次调用之间不会因为「复制进来的顶层名字」撞车。
//   - 结果靠 inspect(...) 带出：文本 → text block，截图 → image block。
//   - 一次连接独占一个 Agent，app / window 对象在多次调用之间保留；但每次调用都重新
//     cua.getApp(String(pid))——套件会 do: restart 换 pid，缓存句柄会指向死进程。
//   - AX 读偶发 NATIVE_ERROR: Accessibility read node attributes failed with error -25201
//     （实测：同一窗口连续读，失败后重试即成功）⇒ 读树一律带重试。
//   - 动作类程序不读 AX 树：能力侧「每次显式读树都会作废上一次快照」，动作前重读会让
//     套件刚拿到的 index 全部失效。动作只用上一次 get_app_state 留下的 windowId。

import { pickTargetLine, pickTargetValue, subtreeFingerprint, treeFingerprint } from "./landing.mjs";

const RETRY_READ = [
  "const readTree = async (win) => {",
  "  let last;",
  "  for (let attempt = 0; attempt < 4; attempt += 1) {",
  "    try { return await win.getAccessibilityTree({ details: true }); }",
  "    catch (e) { last = e; await new Promise((r) => setTimeout(r, 400)); }",
  "  }",
  "  throw last;",
  "};",
].join("\n");

const ROOT_OF = [
  "const rootOf = (tree) => {",
  '  const line = tree.split("\\n").find((l) => /^\\s*- /.test(l)) ?? "";',
  '  const m = /- (?:\\[\\d+\\] )?(AX[A-Za-z0-9_]*)(?: subrole=([A-Za-z0-9_]+))?/.exec(line);',
  "  return { role: m ? m[1] : null, subrole: m && m[2] ? m[2] : null };",
  "};",
].join("\n");

/** 动作类程序共用的「按上次读的 windowId 取窗口」——不读树（见文件头）。 */
function windowByIdSnippet(pid, windowId) {
  const id = JSON.stringify(String(windowId));
  return [
    "const app = await cua.getApp(String(" + pid + "));",
    "const wins = await app.getWindows();",
    "const w = wins.find((x) => x.windowId === " + id + ");",
    'if (!w) throw new Error("window_id=" + ' + id + ' + " 不在该 pid 的窗口清单里（现有：" + wins.map((x) => x.windowId).join(",") + "）");',
    "const win = await app.getWindow(w.windowId);",
  ].join("\n");
}

/** 全局点 → 当前截图像素（能力侧的坐标动作只吃「最近一次返回的截图」的像素）。 */
function globalToShotSnippet(gx, gy) {
  return [
    "const shot = await win.getScreenshot();",
    "const px = Math.round(((" + gx + ") - w.bounds.x) * shot.width / w.bounds.width);",
    "const py = Math.round(((" + gy + ") - w.bounds.y) * shot.height / w.bounds.height);",
  ].join("\n");
}

/**
 * get_app_state：读树（+ mode=full 时截图），返回 shim 渲染快照要的全部原料。
 *
 * 主窗选择与套件 lib/ax.mjs 的 mainWindowPlan 同一把尺：只认 AXStandardWindow，
 * 多扇标准窗 / 一扇都没有都如实报错（不按面积猜、不退而求其次）。
 */
export function stateProgram({ pid, mode, windowId = null }) {
  const code = [
    "await (async () => {",
    RETRY_READ,
    ROOT_OF,
    "const pid = " + pid + ";",
    "const mode = " + JSON.stringify(mode) + ";",
    "const wantWindowId = " + (windowId === null ? "null" : JSON.stringify(String(windowId))) + ";",
    "const app = await cua.getApp(String(pid));",
    "const wins = await app.getWindows();",
    'if (wins.length === 0) throw new Error("pid=" + pid + " 没有可枚举的窗口");',
    "let chosen = null;",
    "if (wantWindowId !== null) {",
    "  const w = wins.find((x) => x.windowId === wantWindowId);",
    '  if (!w) throw new Error("window_id=" + wantWindowId + " 不在该 pid 的窗口清单里");',
    "  const win = await app.getWindow(w.windowId);",
    "  const tree = await readTree(win);",
    "  chosen = { w, win, tree };",
    "} else {",
    "  let candidates = wins.filter((x) => x.isOnScreen);",
    "  if (candidates.length === 0) candidates = wins;",
    "  const reads = [];",
    "  for (const w of candidates) {",
    "    const win = await app.getWindow(w.windowId);",
    "    const tree = await readTree(win);",
    "    reads.push({ w, win, tree, root: rootOf(tree) });",
    "  }",
    '  const standards = reads.filter((r) => r.root.role === "AXWindow" && r.root.subrole === "AXStandardWindow");',
    '  const listing = reads.map((r) => r.w.windowId + ":" + r.root.role + "/" + (r.root.subrole ?? "-")).join(" / ");',
    '  if (standards.length === 0) throw new Error("没有 AXStandardWindow 主窗——窗口清单：" + listing);',
    '  if (standards.length > 1) throw new Error("有 " + standards.length + " 扇 AXStandardWindow，主窗不可判定（不按面积猜）——窗口清单：" + listing);',
    "  chosen = standards[0];",
    "  // 能力侧「最后一次显式读树」才是当前快照：选中的窗不是最后读的那扇时补读一次。",
    "  if (reads.at(-1) !== chosen) chosen = { ...chosen, tree: await readTree(chosen.win) };",
    "}",
    'const shot = mode === "full" ? await chosen.win.getScreenshot() : null;',
    "const payload = {",
    "  ok: true,",
    "  appName: chosen.w.appName,",
    "  pid,",
    "  window: { windowId: chosen.w.windowId, title: chosen.w.title, bounds: chosen.w.bounds },",
    "  tree: chosen.tree,",
    "  shot: shot ? { width: shot.width, height: shot.height } : null,",
    "};",
    "if (shot) inspect(JSON.stringify(payload), shot);",
    "else inspect(JSON.stringify(payload));",
    "})();",
  ].join("\n");
  return { code, description: "Read window accessibility tree and screenshot" };
}

/** list_apps：能力侧的应用清单 → 套件要的 { apps: [{ pid, bundle_id, name }] }。 */
export function listAppsProgram() {
  const code = [
    "await (async () => {",
    "const apps = await cua.listApps();",
    'const rows = apps.filter((a) => a.isRunning !== false && typeof a.pid === "number").map((a) => ({ pid: a.pid, bundle_id: a.id, name: a.displayName }));',
    "inspect(JSON.stringify({ ok: true, apps: rows }));",
    "})();",
  ].join("\n");
  return { code, description: "List running applications" };
}

/** press_key：键盘注入在应用级（能力侧 keyboard: ['app']）。 */
export function pressKeyProgram({ pid, key, modifiers }) {
  const code = [
    "await (async () => {",
    "const app = await cua.getApp(String(" + pid + "));",
    "const res = await app.pressKey(" + JSON.stringify(key) + ", " + JSON.stringify(modifiers) + ");",
    "inspect(JSON.stringify({ ok: res.dispatched !== false, key: " + JSON.stringify(key) + ", modifiers: " + JSON.stringify(modifiers) + ", result: res }));",
    "})();",
  ].join("\n");
  return { code, description: "Press a key chord" };
}

/**
 * click：
 *   - 索引路径：左键单次先走默认动作（invoke，与套件既有 AXPress 语义一致），
 *     dispatched === false（该元素没有默认动作）时退到指针点击并把 path 如实写进结果；
 *     count === 2 / 非左键直接走指针点击（invoke 没有次数与按键参数）。
 *   - 坐标路径：套件给的是上一次 mode=full 快照的截图像素，shim 先折成全局点，
 *     程序里再按当前窗口矩形与一张新截图折回当前截图像素（窗口挪动 / 缩放后仍落在同一物理点）。
 *     **先 `app.activate()` 再点**：这条通道的语义是「真实鼠标点击」（套件 `clickEditor` 的非 real
 *     分支与 `do: click {x,y}` 都靠它建立 WKWebView 的 DOM 焦点）。能力侧缺省是**进程定向**投递，
 *     2026-12-06 实测会自报 `dispatched: true` 而焦点仍停在文件树按钮上（场景 42 连续 4 次判红，
 *     `focused=AXButton「notes.txt」`）。**系统指针这条路走不通**：能力侧要求目标进程是它自己判定的
 *     前台，实测报 `FOREGROUND_REQUIRED: Pointer input requires foreground PID 1`（本机环境）。
 *     所以改为投递前显式激活目标 app。
 */
export function clickProgram({ pid, windowId, elementId = null, globalPoint = null, button = "left", count = 1 }) {
  const lines = ["await (async () => {", windowByIdSnippet(pid, windowId)];
  if (elementId !== null) {
    if (count === 1 && button === "left") {
      lines.push(
        "const invoked = await win.invoke(" + JSON.stringify(elementId) + ");",
        'let path = "invoke";',
        "let res = invoked;",
        "if (invoked.dispatched === false) {",
        "  res = await win.click(" + JSON.stringify(elementId) + ', { mouseButton: "left", clickCount: 1 });',
        '  path = "pointer-fallback";',
        "}",
        "inspect(JSON.stringify({ ok: res.dispatched !== false, path, elementId: " + JSON.stringify(elementId) + ", result: res }));",
      );
    } else {
      lines.push(
        "const res = await win.click(" + JSON.stringify(elementId) + ", { mouseButton: " + JSON.stringify(button) + ", clickCount: " + count + " });",
        'inspect(JSON.stringify({ ok: res.dispatched !== false, path: "pointer", elementId: ' + JSON.stringify(elementId) + ", result: res }));",
      );
    }
  } else {
    lines.push(
      globalToShotSnippet(globalPoint.x, globalPoint.y),
      "await app.activate();",
      "const res = await win.click([px, py], { mouseButton: " + JSON.stringify(button) + ", clickCount: " + count + " });",
      'inspect(JSON.stringify({ ok: res.dispatched !== false, path: "pointer", point: [px, py], result: res }));',
    );
  }
  lines.push("})();");
  return { code: lines.join("\n"), description: "Click an element or point" };
}

/**
 * type_text：能力侧只有「在当前焦点键入」，没有 index / clear / submit —— 这里合成：
 *   - index / x,y：先做一次真实点击把焦点交给目标（与套件既有语义一致）；
 *   - clear：⌘A + Backspace（能力侧没有「清空」原语）；
 *   - submit：键入后补一个 Return。
 *
 * **三条分支一律先 `app.activate()`**（2026-12-07 返修，独立评审 P1-1）：能力侧缺省是进程定向投递，
 * 不激活时自报 `dispatched: true` 而焦点没落到目标——`2026-12-06-r6-22pass` 的 07 / 08c 就是这个形状
 * （目标串出现 0 次、编辑器内容前后逐字节一致，工具却回 `ok: true`）。
 *
 * **落地自验**（纪律 ③：能力侧不自报失败的地方由 shim 自验并如实报 `ok: false`）：注入前后各读一次树，
 * 比对**目标控件的 value**（给了 elementId 就比那个元素，否则比 focused 链的**叶子**；目标行没有
 * `= "…"` 时退到**目标子树**指纹；目标行根本定位不到才退到整树指纹，且整树指纹只是 best-effort、
 * 不当作「落地」的证明），纹丝不动就回 `ok: false`——与 `scrollProgram` 的 before/after 同一手法。
 * 判据本体在 `landing.mjs`（纯函数），这里用 `toString()` 把**同一份源码**嵌进程序；单测直接跑那份
 * 纯函数的行为，不另写文本形状的判据（REVIEW.md「断言等价于子串 / 没有区分度」条）。
 *
 * 取样时机：`before` 在**点击与 clear 之后**、`typeText` 之前（否则 clear 会把「没注入」伪装成
 * 「有变化」）；`after` 在 `typeText` 之后、**`submit` 的 Return 之前**（否则「提交即清空」的目标上
 * 会假红——composer 的 `before` 是 `""`、submit 后 `after` 又是 `""`）。
 */
export function typeTextProgram({ pid, windowId, elementId = null, globalPoint = null, text, clear = false, submit = false }) {
  const lines = ["await (async () => {", RETRY_READ, windowByIdSnippet(pid, windowId)];
  if (elementId !== null) {
    lines.push(
      "await app.activate();",
      "await win.click(" + JSON.stringify(elementId) + ', { mouseButton: "left", clickCount: 1 });',
    );
  } else if (globalPoint !== null) {
    lines.push(globalToShotSnippet(globalPoint.x, globalPoint.y), "await app.activate();", 'await win.click([px, py], { mouseButton: "left", clickCount: 1 });');
  } else {
    // 最常用形态（无 index / 无坐标）：原先既不点击也不激活，直接键入——焦点没落到目标时就是假绿。
    lines.push("await app.activate();");
  }
  if (clear) {
    lines.push('await app.pressKey("a", ["cmd"]);', 'await app.pressKey("backspace");');
  }
  const wanted = elementId === null ? "null" : JSON.stringify(elementId);
  lines.push(
    // 判据本体来自 landing.mjs（纯函数），用 toString() 原样嵌进程序——单一真源。
    "const pickTargetLine = " + pickTargetLine.toString() + ";",
    "const targetValue = " + pickTargetValue.toString() + ";",
    "const subtreeFingerprint = " + subtreeFingerprint.toString() + ";",
    "const treeFingerprint = " + treeFingerprint.toString() + ";",
    "const wanted = " + wanted + ";",
    "const fingerprint = (tree) => targetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree);",
    "const beforeTree = await readTree(win);",
    "const before = fingerprint(beforeTree);",
    "const res = await app.typeText(" + JSON.stringify(text) + ");",
    "await new Promise((r) => setTimeout(r, 250));",
    "const afterTree = await readTree(win);",
    "const after = fingerprint(afterTree);",
    "const landed = before !== after;",
  );
  // submit 的 Return 在**取完 after 之后**才按（P2-2）：否则「提交即清空」的目标上 before/after 都是空串 ⇒ 假红。
  if (submit) lines.push('await app.pressKey("return");');
  lines.push(
    "inspect(JSON.stringify({ ok: landed, landed, target: " + (elementId === null ? '"focused-leaf-or-subtree"' : JSON.stringify(elementId)) + ", clear: " + clear + ", submit: " + submit + ", dispatched: res.dispatched !== false, result: res }));",
    "})();",
  );
  return { code: lines.join("\n"), description: "Type text at the current focus and verify it landed" };
}

/** set_value：写控件值（能力侧 setValue(elementId, value)）。 */
export function setValueProgram({ pid, windowId, elementId, value }) {
  const code = [
    "await (async () => {",
    windowByIdSnippet(pid, windowId),
    "const res = await win.setValue(" + JSON.stringify(elementId) + ", " + JSON.stringify(value) + ");",
    "inspect(JSON.stringify({ ok: res.dispatched !== false, elementId: " + JSON.stringify(elementId) + ", result: res }));",
    "})();",
  ].join("\n");
  return { code, description: "Set a control value" };
}

/**
 * scroll：能力侧只吃「点 + 行数增量」（-10..10，正 = 露出上方 / 左侧内容），且不自报
 * 「没位移」。所以位移由 shim 自验：滚动前后各读一次树，比对「角色 + 全局 bounds」指纹——
 * 指纹不变即判 ok:false（套件会因此抛错并退到滚轮兜底，不静默假绿）。
 *
 * 增量超过 ±10 时分多次投递（不静默截断）。
 */
export function scrollProgram({ pid, windowId, globalPoint, dx = 0, dy = 0 }) {
  const code = [
    "await (async () => {",
    RETRY_READ,
    windowByIdSnippet(pid, windowId),
    "const fingerprint = (tree) => tree",
    '  .split("\\n")',
    '  .filter((l) => /- \\[\\d+\\]/.test(l))',
    "  .map((l) => {",
    '    const role = /- \\[\\d+\\] (AX[A-Za-z0-9_]*)/.exec(l);',
    '    const bounds = /bounds=\\[([^\\]]*)\\]/.exec(l);',
    '    return (role ? role[1] : "?") + "|" + (bounds ? bounds[1] : "-");',
    "  })",
    '  .join(";");',
    "const before = fingerprint(await readTree(win));",
    globalToShotSnippet(globalPoint.x, globalPoint.y),
    "let remainingX = " + dx + ";",
    "let remainingY = " + dy + ";",
    "const steps = [];",
    "while (remainingX !== 0 || remainingY !== 0) {",
    "  const stepX = Math.max(-10, Math.min(10, remainingX));",
    "  const stepY = Math.max(-10, Math.min(10, remainingY));",
    "  steps.push(await win.scroll({ x: px, y: py, deltaLinesX: stepX, deltaLinesY: stepY }));",
    "  remainingX -= stepX;",
    "  remainingY -= stepY;",
    "}",
    "await new Promise((r) => setTimeout(r, 250));",
    "const after = fingerprint(await readTree(win));",
    "inspect(JSON.stringify({ ok: before !== after, moved: before !== after, point: [px, py], steps }));",
    "})();",
  ].join("\n");
  return { code, description: "Scroll at a point and verify displacement" };
}

/** perform_secondary_action：套件给的动作名先与元素实际广告的动作对一遍，再投递。 */
export function performActionProgram({ pid, windowId, elementId, action }) {
  const id = JSON.stringify(elementId);
  const code = [
    "await (async () => {",
    windowByIdSnippet(pid, windowId),
    "const actions = await win.listActions(" + id + ");",
    "const wanted = " + JSON.stringify(action) + ";",
    "const resolved = actions.find((a) => a === wanted) ?? actions.find((a) => a.toLowerCase() === wanted.toLowerCase()) ?? null;",
    'if (resolved === null) throw new Error("元素 " + ' + id + ' + " 没有动作 " + wanted + "（可用：" + actions.join(", ") + "）");',
    "const res = await win.performAction(" + id + ", resolved);",
    "inspect(JSON.stringify({ ok: res.dispatched !== false, action: resolved, result: res }));",
    "})();",
  ].join("\n");
  return { code, description: "Perform an element action" };
}
