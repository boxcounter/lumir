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
//   - 截图 / 窗口解析偶发 WINDOW_CHANGED（"Window moved or resized during capture; observe again"）
//     ⇒ 外层 4 次 × 400ms，但只包**投递前的观察步骤**（get_app_state 的整次观察、坐标动作
//     投递前的窗口解析 + 新截图、索引动作投递前的窗口解析）；输入调用不重试、不重放。
//     读树另有内层 4 次，AX 读阶段抛 WINDOW_CHANGED 时最坏 16 次读树 / 约 7.6s（有界；见 README
//     「WINDOW_CHANGED 有界重试」节的「重试上限要说准」段与逐项清单）。
//   - 动作类程序不读 AX 树：能力侧「每次显式读树都会作废上一次快照」，动作前重读会让
//     套件刚拿到的 index 全部失效。动作只用上一次 get_app_state 留下的 windowId。

import { pickTargetLine, pickTargetValue, subtreeFingerprint, treeFingerprint } from "./landing.mjs";
import { retryWindowChanged } from "./retry.mjs";
import { SYSTEM_UI_APP_NAMES } from "./ax-render.mjs";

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

/** WINDOW_CHANGED 有界重试的判据本体（retry.mjs）；程序里嵌同一份源码，不另写一份。 */
const RETRY_WINDOW_CHANGED = "const retryWindowChanged = " + retryWindowChanged.toString() + ";";

/**
 * 动作类程序共用的「按上次读的 windowId 取窗口」——不读树（见文件头）。
 *
 * 返回的 `resolveWindow` 是**纯观察**（getApp / getWindows / getWindow）：可以安全地被
 * retryWindowChanged 包住重试；窗口清单 / 矩形随重试刷新，不拿旧 bounds 配新动作。
 */
function windowResolverLines(pid, windowId) {
  const id = JSON.stringify(String(windowId));
  return [
    "const resolveWindow = async () => {",
    "const app = await cua.getApp(String(" + pid + "));",
    "const wins = await app.getWindows();",
    "const w = wins.find((x) => x.windowId === " + id + ");",
    'if (!w) throw new Error("window_id=" + ' + id + ' + " 不在该 pid 的窗口清单里（现有：" + wins.map((x) => x.windowId).join(",") + "）");',
    "const win = await app.getWindow(w.windowId);",
    "return { app, w, win };",
    "};",
  ].join("\n");
}

/**
 * 坐标动作投递前的**观察单元**：重新解析窗口 + 取一张新截图，再按最新窗口矩形把全局点折回
 * 当前截图像素。整个单元可被 retryWindowChanged 包住——里面没有输入调用，重试只是重新观察。
 *
 * 为什么不是只重试 getScreenshot：窗口移动 / 缩放时旧 `w.bounds` 已过期，拿它换算落点会点偏；
 * 重试整个单元保证「窗口矩形 / 截图 / 像素换算」来自同一次观察。
 */
function observeShotLines(gx, gy) {
  return [
    "const observeShot = async () => {",
    "const { app, w, win } = await resolveWindow();",
    "const shot = await win.getScreenshot();",
    "const px = Math.round(((" + gx + ") - w.bounds.x) * shot.width / w.bounds.width);",
    "const py = Math.round(((" + gy + ") - w.bounds.y) * shot.height / w.bounds.height);",
    "return { app, win, px, py };",
    "};",
    "const { app, win, px, py } = await retryWindowChanged(observeShot);",
  ].join("\n");
}

/**
 * get_app_state：读树（+ mode=full 时截图），返回 shim 渲染快照要的全部原料。
 *
 * 主窗选择与套件 lib/ax.mjs 的 mainWindowPlan 同一把尺：只认 AXStandardWindow，
 * 多扇标准窗 / 一扇都没有都如实报错（不按面积猜、不退而求其次）。
 *
 * 唯一例外：窗口属主是系统界面进程（`SYSTEM_UI_APP_NAMES`：菜单栏宿主 / 通知中心 / 控制中心）、
 * 场上只有**一扇**可读窗口、它又不是标准窗——读这扇窗。菜单栏宿主只有一扇 `AXWindow`（无 subrole，
 * 2026-12-30 真机读数），套件对这些进程本就不做主窗判定（`findMenuBarClock` 直接用 `cu.state`）。
 * 只有一扇窗时没有「选哪扇」的问题，不是猜。身份按窗口的 appName 认：`cua.listApps()` 不列这些
 * 后台进程（同日实测），查不到 bundle id。其余进程（含 Lumir）照旧只认标准窗：主窗没了、只剩辅助窗时
 * 不能拿辅助窗的树冒充界面。
 *
 * `systemUiName`（driver 按 `ps` 进程名判定，仅 ax 模式、未指定窗口时给）：该进程零窗口时返回空树而不是报错。
 */
export function stateProgram({ pid, mode, windowId = null, systemUiName = null }) {
  const code = [
    "await (async () => {",
    RETRY_READ,
    RETRY_WINDOW_CHANGED,
    ROOT_OF,
    "const pid = " + pid + ";",
    "const SYSTEM_UI_APP_NAMES = " + JSON.stringify(SYSTEM_UI_APP_NAMES) + ";",
    "const mode = " + JSON.stringify(mode) + ";",
    "const systemUiName = " + JSON.stringify(systemUiName) + ";",
    "const wantWindowId = " + (windowId === null ? "null" : JSON.stringify(String(windowId))) + ";",
    // 整个观察（窗口枚举 + AX 读 + 截图）包进 WINDOW_CHANGED 有界重试：无输入调用，重试是
    // 重新观察；三者同一次观察也保证窗口矩形 / 树 / 截图配套（不拿旧 bounds 配新截图）。
    "const observe = async () => {",
    "  const app = await cua.getApp(String(pid));",
    "  const wins = await app.getWindows();",
    // 零窗口：系统界面进程（driver 按进程名判定后传 systemUiName）是合法状态——通知中心面板收起、
    // 无在屏横幅时就是这样（2026-12-30 真机读数）。上游驱动此时给的是只有应用根的树，套件的轮询据此
    // 继续等；照旧抛错会让 waitForNotification 第一次读就判失败。其余进程照旧报错。
    "  if (wins.length === 0 && systemUiName !== null) {",
    '    return { appName: systemUiName, windowless: true, window: { windowId: null, title: "", bounds: { x: 0, y: 0, width: 0, height: 0 } }, tree: "AX scope=window offsets=UTF-16 bounds=global-points", shotImage: null, shot: null };',
    "  }",
    '  if (wins.length === 0) throw new Error("pid=" + pid + " 没有可枚举的窗口");',
    "  let chosen = null;",
    "  if (wantWindowId !== null) {",
    "    const w = wins.find((x) => x.windowId === wantWindowId);",
    '    if (!w) throw new Error("window_id=" + wantWindowId + " 不在该 pid 的窗口清单里");',
    "    const win = await app.getWindow(w.windowId);",
    "    const tree = await readTree(win);",
    "    chosen = { w, win, tree };",
    "  } else {",
    "    let candidates = wins.filter((x) => x.isOnScreen);",
    "    if (candidates.length === 0) candidates = wins;",
    "    const reads = [];",
    // 读取失败会作废当前快照：跳过过任何窗口时，最后必须重读选中的主窗。
    "    let skippedRead = false;",
    "    for (const w of candidates) {",
    // 枚举之后才关闭的临时窗口（菜单、浮层）不是主窗候选：只在读取它时跳过，主窗判定不变。
    "      let win, tree;",
    "      try { win = await app.getWindow(w.windowId); tree = await readTree(win); }",
    '      catch (e) { if (String(e && e.message).includes("WINDOW_UNAVAILABLE")) { skippedRead = true; continue; } throw e; }',
    "      reads.push({ w, win, tree, root: rootOf(tree) });",
    "    }",
    '    const standards = reads.filter((r) => r.root.role === "AXWindow" && r.root.subrole === "AXStandardWindow");',
    '    const listing = reads.map((r) => r.w.windowId + ":" + r.root.role + "/" + (r.root.subrole ?? "-") + "@" + JSON.stringify(r.w.appName)).join(" / ");',
    "    let lone = null;",
    "    if (standards.length === 0 && reads.length === 1) {",
    "      if (SYSTEM_UI_APP_NAMES.includes(reads[0].w.appName)) lone = reads[0];",
    "    }",
    '    if (standards.length === 0 && lone === null) throw new Error("没有 AXStandardWindow 主窗——窗口清单：" + listing);',
    '    if (standards.length > 1) throw new Error("有 " + standards.length + " 扇 AXStandardWindow，主窗不可判定（不按面积猜）——窗口清单：" + listing);',
    "    chosen = lone ?? standards[0];",
    "    // 能力侧「最后一次显式读树」才是当前快照：选中的窗不是最后读的那扇时补读一次。",
    "    if (reads.at(-1) !== chosen || skippedRead) chosen = { ...chosen, tree: await readTree(chosen.win) };",
    "  }",
    '  const shot = mode === "full" ? await chosen.win.getScreenshot() : null;',
    "  return {",
    "    appName: chosen.w.appName,",
    "    window: { windowId: chosen.w.windowId, title: chosen.w.title, bounds: chosen.w.bounds },",
    "    tree: chosen.tree,",
    "    shotImage: shot,",
    "    shot: shot ? { width: shot.width, height: shot.height } : null,",
    "  };",
    "};",
    "const observed = await retryWindowChanged(observe);",
    "const payload = { ok: true, appName: observed.appName, pid, window: observed.window, tree: observed.tree, shot: observed.shot, windowless: observed.windowless === true };",
    "if (observed.shotImage) inspect(JSON.stringify(payload), observed.shotImage);",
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
 *     **驱动不再抢前台**（change background-acceptance-lanes-dec20）：此前这里投递前显式 `app.activate()`
 *     （2026-12-06 绕过「进程定向点击拿不到 DOM 焦点」的版本特定办法）。前台投递改由调度层负责：
 *     需要指针点击的场景进前台跑道，runner 先 tryForeground 再调驱动；驱动只按指定方式投递并如实报告。
 *
 * **WINDOW_CHANGED 只重试投递前的观察**：索引路径只重试 `resolveWindow`（getWindows / getWindow）；
 * 坐标路径把「重新解析窗口 + 新截图 + 像素换算」作为一个观察单元重试。`invoke` / `click` 是输入，
 * 不重试、不重放（重试点击等于点两次）。
 */
export function clickProgram({ pid, windowId, elementId = null, globalPoint = null, button = "left", count = 1 }) {
  const lines = ["await (async () => {", RETRY_WINDOW_CHANGED, windowResolverLines(pid, windowId)];
  if (elementId !== null) {
    // 只重试投递前的窗口解析；下面的 invoke / click 是输入调用，不在重试范围内。
    lines.push("const { win } = await retryWindowChanged(resolveWindow);");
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
    // 坐标路径：观察单元（窗口解析 + 新截图）整体重试；随后的 click 只投递一次。
    lines.push(
      observeShotLines(globalPoint.x, globalPoint.y),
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
 * **index 分支的聚焦点击不点元素整框中心**（2026-12-09 全量扫掠，驱动缺口）：
 *   - 目标在快照里已 `(focused)` ⇒ **完全不点**（不点、不激活）。点一次会把 ⌘A 选区点没，
 *     场景 866 的「⌘A + type 重置查询」因此变成追加；长文场景 50 / 100 也免掉越窗中心。
 *   - 未聚焦 ⇒ 点「元素 bbox × 窗口可见交集」的中心（驱动 precompute 成 globalPoint 传进来）。
 *     长文 AXTextArea 的框高 = 文档内容总高，整框中心会落到窗口外：场景 50 中心 y≈1362、
 *     场景 100 顶边 -1503 中心 y≈-158，能力侧报 `Point is outside the selected window`。
 *   - 没有 bbox ⇒ 退回元素中心点击（旧行为；套件快照里可寻址节点通常都有 bbox）。
 *
 * **不再 `app.activate()`**：激活是调度层的事（见 clickProgram 的说明）；落地自验（下一条）仍对每条分支生效，
 * 焦点没落到目标时照旧回 ok:false，不会假绿。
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
export function typeTextProgram({ pid, windowId, elementId = null, globalPoint = null, skipClick = false, text, clear = false, submit = false }) {
  const lines = ["await (async () => {", RETRY_READ, RETRY_WINDOW_CHANGED, windowResolverLines(pid, windowId)];
  let focusMode;
  if (elementId !== null) {
    if (skipClick) {
      // 已聚焦：不点、不激活。点一次会清掉 ⌘A 选区（866），也是长文中心越窗的成因（50 / 100）。
      lines.push("const { app, win } = await retryWindowChanged(resolveWindow);");
      focusMode = "already-focused";
    } else if (globalPoint !== null) {
      // 未聚焦但有 bbox：点「元素 × 窗口可见交集」的中心。观察单元（窗口解析 + 新截图）整体重试；
      // 聚焦点击只投递一次（与坐标分支同一套，不重放输入）。
      lines.push(
        observeShotLines(globalPoint.x, globalPoint.y),
        'await win.click([px, py], { mouseButton: "left", clickCount: 1 });',
      );
      focusMode = "clamped-point";
    } else {
      // 没有 bbox：退回元素中心点击（旧行为）；只重试投递前的窗口解析。
      lines.push(
        "const { app, win } = await retryWindowChanged(resolveWindow);",
        "await win.click(" + JSON.stringify(elementId) + ', { mouseButton: "left", clickCount: 1 });',
      );
      focusMode = "element-center";
    }
  } else if (globalPoint !== null) {
    // 坐标形态：观察单元（窗口解析 + 新截图）整体重试；聚焦点击只投递一次。
    lines.push(observeShotLines(globalPoint.x, globalPoint.y), 'await win.click([px, py], { mouseButton: "left", clickCount: 1 });');
    focusMode = "point";
  } else {
    // 最常用形态（无 index / 无坐标）：原先既不点击也不激活，直接键入——焦点没落到目标时就是假绿。
    lines.push("const { app, win } = await retryWindowChanged(resolveWindow);");
    focusMode = "current-focus";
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
    "inspect(JSON.stringify({ ok: landed, landed, target: " + (elementId === null ? '"focused-leaf-or-subtree"' : JSON.stringify(elementId)) + ", focus: " + JSON.stringify(focusMode) + ", clear: " + clear + ", submit: " + submit + ", dispatched: res.dispatched !== false, result: res }));",
    "})();",
  );
  return { code: lines.join("\n"), description: "Type text at the current focus and verify it landed" };
}

/** set_value：写控件值（能力侧 setValue(elementId, value)）。WINDOW_CHANGED 只重试窗口解析。 */
export function setValueProgram({ pid, windowId, elementId, value }) {
  const code = [
    "await (async () => {",
    RETRY_WINDOW_CHANGED,
    windowResolverLines(pid, windowId),
    "const { win } = await retryWindowChanged(resolveWindow);",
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
 *
 * **WINDOW_CHANGED 只重试投递前的观察**：before 指纹 + 窗口解析 + 新截图是一个观察单元；
 * `win.scroll(...)` 是输入调用，不重试、不重放（滚两次不是滚一次）。
 */
export function scrollProgram({ pid, windowId, globalPoint, dx = 0, dy = 0 }) {
  const code = [
    "await (async () => {",
    RETRY_READ,
    RETRY_WINDOW_CHANGED,
    windowResolverLines(pid, windowId),
    "const fingerprint = (tree) => tree",
    '  .split("\\n")',
    '  .filter((l) => /- \\[\\d+\\]/.test(l))',
    "  .map((l) => {",
    '    const role = /- \\[\\d+\\] (AX[A-Za-z0-9_]*)/.exec(l);',
    '    const bounds = /bounds=\\[([^\\]]*)\\]/.exec(l);',
    '    return (role ? role[1] : "?") + "|" + (bounds ? bounds[1] : "-");',
    "  })",
    '  .join(";");',
    "const observe = async () => {",
    "const { w, win } = await resolveWindow();",
    "const before = fingerprint(await readTree(win));",
    "const shot = await win.getScreenshot();",
    "const px = Math.round(((" + globalPoint.x + ") - w.bounds.x) * shot.width / w.bounds.width);",
    "const py = Math.round(((" + globalPoint.y + ") - w.bounds.y) * shot.height / w.bounds.height);",
    "return { win, before, px, py };",
    "};",
    "const { win, before, px, py } = await retryWindowChanged(observe);",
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

/**
 * perform_secondary_action：套件给的动作名先与元素实际广告的动作对一遍，再投递。
 * WINDOW_CHANGED 只重试投递前的观察（窗口解析 + listActions）；performAction 是输入，不重试。
 */
export function performActionProgram({ pid, windowId, elementId, action }) {
  const id = JSON.stringify(elementId);
  const code = [
    "await (async () => {",
    RETRY_WINDOW_CHANGED,
    windowResolverLines(pid, windowId),
    "const { win } = await retryWindowChanged(resolveWindow);",
    "const actions = await retryWindowChanged(() => win.listActions(" + id + "));",
    "const wanted = " + JSON.stringify(action) + ";",
    "const resolved = actions.find((a) => a === wanted) ?? actions.find((a) => a.toLowerCase() === wanted.toLowerCase()) ?? null;",
    'if (resolved === null) throw new Error("元素 " + ' + id + ' + " 没有动作 " + wanted + "（可用：" + actions.join(", ") + "）");',
    "const res = await win.performAction(" + id + ", resolved);",
    "inspect(JSON.stringify({ ok: res.dispatched !== false, action: resolved, result: res }));",
    "})();",
  ].join("\n");
  return { code, description: "Perform an element action" };
}
