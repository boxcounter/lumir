// scripts/acceptance/drivers/dsh/dsh.test.mjs —— DSH 驱动的对账自测（node:test，零新增依赖）。
//
// 纪律：全部用假 runProgram（记录发出的程序 + 回放固定结果），**不起 dsh、不碰真机、不碰 ~/.dsh**。
//
// 判据分三层，每条都配**反向必红**（把该有的东西拿掉，判据必须判红——否则判据没有区分度，
// REVIEW.md「断言等价于子串」条同族）：
//   ① 纯函数层：键名映射（keys.mjs）与快照重排（ax-render.mjs）逐字段对账，**并用套件自己的
//      lib/ax.mjs 解析器回读**——重排的产物必须真的能被判定层解析，不是「看着像」。
//   ② 程序层：8 个工具各一条用例，钉住发到能力侧的程序（调了哪个方法、带什么参数）。
//   ③ 结果层：驱动回给套件的 MCP result 形状（ok / isError / 图片块 / 可重试的失效索引措辞）。

import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { parseNodes, coordsSpace, windowBounds, nodeName, findNode } from "../../lib/ax.mjs";
import { snapshotBody } from "../../lib/drive.mjs";
import { pickMenuBarClock, screenshotSize } from "../../lib/execute.mjs";
import { SYNTHETIC_INDEX_BASE, parseDshTree, renderSnapshot } from "./ax-render.mjs";
import { TOOL_NAMES, convertImageToJpeg, createDriver, systemUiNameOf } from "./driver.mjs";
import { clampPointToWindow, pickTargetLine, pickTargetValue, subtreeFingerprint, treeFingerprint } from "./landing.mjs";
import { mapChord } from "./keys.mjs";
import * as programs from "./programs.mjs";
import { retryWindowChanged } from "./retry.mjs";

// --------------------------------------------------------------------------
// 夹具：一份能力侧（details: true）的 AX 文本，覆盖各字段形态。
// --------------------------------------------------------------------------

const DSH_TREE = [
  "AX scope=window offsets=UTF-16 bounds=global-points",
  '- [0] AXWindow subrole=AXStandardWindow "Lumir" actions=["AXRaise"] bounds=[8.0,40.0,1200.0,800.0]',
  '  - [1] AXScrollArea id="_NS:61" actions=["AXScrollToVisible"] bounds=[8.0,40.0,1200.0,800.0]',
  '    - [2] AXWebArea description="Lumir" url="tauri://localhost" actions=["AXShowMenu"] bounds=[8.0,40.0,1200.0,800.0]',
  '      - [3] AXRadioButton expanded=false selected valueWritable=false "tabs-a.md" = "1" help="a.md" actions=["AXPress"] bounds=[199.0,45.0,55.0,15.0]',
  '      - [4] AXRadioButton expanded=false selected=false valueWritable=false "tabs-b.md" = "0" actions=["AXPress"] bounds=[300.0,45.0,52.0,15.0]',
  '      - [5] AXCheckBox subrole=AXToggle expanded=false selected=false valueWritable=false "Harness pane" = "0" actions=["AXPress"] bounds=[1470.0,38.0,30.0,29.0]',
  '      - [6] AXButton disabled "保存" actions=[] bounds=[100.0,60.0,40.0,20.0]',
  '      - [7] AXTextArea valueWritable=true selectionWritable=true = "第一行\\n第二行 \\"引号\\" 与 \\\\ 反斜杠" actions=["AXPress"] bounds=[220.0,300.0,900.0,600.0]',
  '      - [8] AXStaticText selectionWritable=false = "无当前文件" bounds=[300.0,700.0,120.0,24.0]',
  '      - [9] AXComboBox valueWritable=true "筛选" = "acceptance" actions=["AXPress"] bounds=[400.0,100.0,200.0,24.0]',
  "      - AXStaticText selectionWritable=false = \"没有 index 的文本\"",
  '      - [10] AXButton focused "发送" actions=["AXPress"] bounds=[1000.0,740.0,60.0,24.0]',
  "Menu contents omitted; request includeMenus=true to expand.",
].join("\n");

const WINDOW = { windowId: "11500", title: "Lumir", bounds: { x: 8, y: 40, width: 1200, height: 800 } };
const SHOT = { width: 2048, height: 1365 };

function statePayload(mode) {
  return {
    ok: true,
    appName: "Lumir",
    pid: 4321,
    window: WINDOW,
    tree: DSH_TREE,
    shot: mode === "full" ? SHOT : null,
  };
}

/** 假 runProgram：记录程序，按 tool 名回放固定结果。 */
function fakeRunner(responder) {
  const calls = [];
  const runProgram = async (program, opts) => {
    calls.push({ program, opts });
    return responder(program, opts, calls.length);
  };
  return { runProgram, calls };
}

function driverWith(responder, { convertImage } = {}) {
  const { runProgram, calls } = fakeRunner(responder);
  const driver = createDriver({
    runProgram,
    convertImage: convertImage ?? (({ data }) => ({ data, mimeType: "image/jpeg" })),
  });
  return { driver, calls };
}

const jsonOf = (result) => JSON.parse(result.content[0].text);

// --------------------------------------------------------------------------
// ① 纯函数层
// --------------------------------------------------------------------------

test("键名映射：chord 串 → 能力侧主键 + 修饰键数组（别名 minus / equals / plus / 英文键名 / 空格 / $ 显式映射）", () => {
  assert.deepEqual(mapChord("cmd+minus"), { key: "-", modifiers: ["cmd"] });
  assert.deepEqual(mapChord("cmd+equals"), { key: "=", modifiers: ["cmd"] });
  assert.deepEqual(mapChord("ctrl+shift+n"), { key: "n", modifiers: ["ctrl", "shift"] });
  assert.deepEqual(mapChord("ctrl-shift-n"), { key: "n", modifiers: ["ctrl", "shift"] });
  assert.deepEqual(mapChord("alt+g"), { key: "g", modifiers: ["option"] });
  assert.deepEqual(mapChord("space"), { key: "space", modifiers: [] });
  assert.deepEqual(mapChord("-"), { key: "-", modifiers: [] });
  assert.deepEqual(mapChord("Down"), { key: "Down", modifiers: [] });
  // forward Delete 的两种场景写法都映射到能力侧 `del`（场景 265 写 `forwarddelete`）。
  assert.deepEqual(mapChord("forwarddelete"), { key: "del", modifiers: [] });
  assert.deepEqual(mapChord("forward_delete"), { key: "del", modifiers: [] });
  // KimiCU 时代的英文键名（45 / 230a / 230c / 865 / 899）：能力侧只认字面量。
  assert.deepEqual(mapChord("semicolon"), { key: ";", modifiers: [] });
  assert.deepEqual(mapChord("shift+semicolon"), { key: ";", modifiers: ["shift"] });
  assert.deepEqual(mapChord("leftbracket"), { key: "[", modifiers: [] });
  assert.deepEqual(mapChord("cmd+leftbracket"), { key: "[", modifiers: ["cmd"] });
  assert.deepEqual(mapChord("cmd+shift+rightbracket"), { key: "]", modifiers: ["cmd", "shift"] });
  // `$` 不在能力侧键码表里 ⇒ 驱动侧按物理键 + Shift 表达（场景文件保持 `$`，不写 shift+4）。
  assert.deepEqual(mapChord("$"), { key: "4", modifiers: ["shift"] });
  assert.deepEqual(mapChord("cmd+$"), { key: "4", modifiers: ["cmd", "shift"] });
  // 别名自带 shift 时不叠加成两个 shift。
  assert.deepEqual(mapChord("shift+$"), { key: "4", modifiers: ["shift"] });
});

test("键名映射反向必红：认不出的键名 / 修饰键必须抛错（不猜键码）", () => {
  for (const bad of ["cmd+bogus", "meta+n", "", "cmd+", "a-b"]) {
    assert.throws(() => mapChord(bad), /不认识|不在能力侧的键码表|空段|必须是非空字符串/, "应抛错的输入：" + bad);
  }
  // 反向：把别名映射拿掉（minus 直通）必须被拦下——能力侧键码表里没有 minus。
  assert.notEqual(mapChord("minus").key, "minus", "minus 必须映射成 -，直通会让能力侧报 Unknown key name");
});

test("快照重排：能力侧行 → 套件可解析的节点行（逐字段对账）", () => {
  const { text, nodes } = renderSnapshot({
    appName: "Lumir",
    pid: 4321,
    window: WINDOW,
    tree: DSH_TREE,
    shot: null,
    snapshotId: "S-1",
    screenshotId: "I-1",
  });
  const parsed = parseNodes(text);
  // 12 行节点（11 个带 index + 1 个无 index 的合成节点）全部要能被套件解析器认出来。
  assert.equal(nodes.size, 12);
  assert.equal(parsed.length, 12, "重排后套件解析器必须认出全部节点（含合成 index 的那一个）");

  const radio = findNode(parsed, { role: "AXRadioButton", name: /tabs-a\.md/ });
  assert.equal(radio.label, "tabs-a.md", "可访问名走 label（括号形态）");
  assert.match(radio.raw, /Value: true/, "AXRadioButton 的 1 必须渲染成 Value: true（套件断言按这个写）");
  assert.ok(!/AXRadioButton \(tabs-a\.md\) = /.test(radio.raw), "AXRadioButton MUST NOT 渲染成 = \"…\" 形态（那是文本控件的形态）");
  // 套件解析器的已知宽松口径：`= "` 出现在 `help="…"` 里也算 value 命中（lib/ax.mjs 的 valueStart）。
  // 驱动的字段顺序与上游一致（label → value → bbox → actions → help），所以这条 quirk 原样保留——
  // 不在这里「顺手修好」，否则与上游 dump 的解析结果不一致。
  assert.equal(radio.value, "a.md", "help 仍会被套件的宽松 value 口径命中（与上游同形）");
  const radioOff = findNode(parsed, { role: "AXRadioButton", name: /tabs-b\.md/ });
  assert.match(radioOff.raw, /Value: false/, "AXRadioButton 的 0 必须渲染成 Value: false");

  const checkbox = findNode(parsed, { role: "AXCheckBox", name: /Harness pane/ });
  assert.match(checkbox.raw, /Value: 0/, "AXCheckBox 的 value 走 Value: 形态且不翻成布尔");

  const combo = findNode(parsed, { role: "AXComboBox", name: /筛选/ });
  assert.match(combo.raw, /Value: acceptance/, "AXComboBox 的 value 走 Value: 形态（无引号）");

  const textarea = parsed.find((n) => n.role === "AXTextArea");
  assert.equal(textarea.value, '第一行\n第二行 "引号" 与 \\ 反斜杠', "Swift 字面量转义必须解掉（套件只解 \\n）");
  assert.equal(textarea.bbox.x, 212, "mode=ax 的 bbox 必须是窗口局部点（220 - 8）");
  assert.equal(textarea.bbox.y, 260);

  const web = parsed.find((n) => n.role === "AXWebArea");
  assert.equal(nodeName(web), "Lumir", "无 title 时用 description 当可访问名");
  assert.match(web.raw, /URL: tauri:\/\/localhost/);

  const send = findNode(parsed, { role: "AXButton", name: /发送/ });
  assert.equal(send.focused, true, "focused 必须渲染成 (focused)");
  const save = findNode(parsed, { role: "AXButton", name: /保存/ });
  assert.match(save.raw, /\(disabled\)/, "disabled 必须渲染成 (disabled)");

  // 无 index 的节点拿到合成 index，且不与真实 index 碰撞。
  const synthetic = [...nodes.entries()].filter(([, v]) => v.kind === "synthetic");
  assert.equal(synthetic.length, 1);
  assert.ok(synthetic[0][0] >= SYNTHETIC_INDEX_BASE);
  assert.equal(synthetic[0][1].elementId, null, "合成 index MUST NOT 冒充 elementId");

  // nodeMap 带焦点叶子标记与全局 bbox：type_text 的 index 分支据此决定「已聚焦不点 /
  // 未聚焦点可见交集」（2026-12-09 扫掠：50 / 100 的中心越窗、866 的选区被点没）。
  assert.equal(nodes.get(7).focused, false, "AXTextArea 在夹具里未聚焦");
  assert.equal(nodes.get(10).focused, true, "AXButton「发送」是焦点叶子");
  assert.deepEqual(nodes.get(7).globalBounds, { x: 220, y: 300, w: 900, h: 600 }, "globalBounds 必须是全局点");
});

test("快照重排：header 与坐标口径（mode=ax 窗口局部点 / mode=full 截图像素）", () => {
  const ax = renderSnapshot({ appName: "Lumir", pid: 4321, window: WINDOW, tree: DSH_TREE, shot: null, snapshotId: "S", screenshotId: "I" });
  assert.deepEqual(windowBounds(ax.text), { x: 8, y: 40, w: 1200, h: 800 });
  assert.equal(coordsSpace(ax.text), "window-local");
  assert.equal(screenshotSize(ax.text), null);
  assert.match(ax.text, /^- window_bounds: x=8 y=40 w=1200 h=800 \(screen points\)$/m);
  assert.match(ax.text, /^- truncated: true \[closed_menu\]$/m, "菜单折叠提示要落到 header 的 truncated 上");

  const full = renderSnapshot({ appName: "Lumir", pid: 4321, window: WINDOW, tree: DSH_TREE, shot: { w: SHOT.width, h: SHOT.height }, snapshotId: "S", screenshotId: "I" });
  assert.deepEqual(windowBounds(full.text), { x: 8, y: 40, w: 1200, h: 800 });
  assert.equal(coordsSpace(full.text), "screenshot-pixels");
  assert.deepEqual(screenshotSize(full.text), { w: 2048, h: 1365 });
  assert.match(full.text, /^- captured_bounds: /m);
  const textarea = parseNodes(full.text).find((n) => n.role === "AXTextArea");
  // (220-8) * 2048/1200 = 361.8 → 362；(300-40) * 1365/800 = 443.6 → 444
  assert.equal(textarea.bbox.x, 362);
  assert.equal(textarea.bbox.y, 444);
});

test("快照重排：同一份树两次渲染的正文逐字节相同（settle 的前提；产物 id 行被剥掉）", () => {
  const a = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree: DSH_TREE, shot: null, snapshotId: "A", screenshotId: "X" });
  const b = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree: DSH_TREE, shot: null, snapshotId: "B", screenshotId: "Y" });
  assert.equal(snapshotBody(a.text), snapshotBody(b.text), "换了 snapshot id 的两次读数正文必须相同，否则 settle 永远不稳定");
  assert.notEqual(a.text, b.text, "产物 id 行本身仍应不同（否则剥 id 这条防线没有输入）");
});

test("快照重排反向必红：不补合成 index / 不解转义 / 不翻布尔，判据必须判红", () => {
  const { text } = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree: DSH_TREE, shot: null, snapshotId: "S", screenshotId: "I" });
  const parsed = parseNodes(text);
  // ① 不补合成 index ⇒ 套件解析器少认一个节点。
  const withoutSynthetic = parseNodes(text.split("\n").filter((l) => !l.includes("没有 index 的文本")).join("\n"));
  assert.equal(parsed.length - withoutSynthetic.length, 1, "去掉合成 index 的那一行，解析器就少一个节点——判据靠这条差值才有区分度");
  // ② 不解转义 ⇒ 引号 / 反斜杠以字面量形式留在 value 里。
  const escaped = '第一行\\n第二行 \\"引号\\" 与 \\\\ 反斜杠';
  assert.notEqual(parsed.find((n) => n.role === "AXTextArea").value, escaped, "不解 Swift 转义就会等于这份字面量");
  // ③ 不翻布尔 ⇒ AXRadioButton 的 raw 里没有 Value: true。
  assert.ok(!/AXRadioButton \(tabs-a\.md\) = "1"/.test(text), "不翻布尔就会退回 = \"1\" 形态，套件的 Value: true 断言必红");
});

// --------------------------------------------------------------------------
// ② + ③ 程序层与结果层：8 个工具各一条
// --------------------------------------------------------------------------

test("list_apps：程序调 cua.listApps()，结果带 pid + bundle_id（反向必红：缺 bundle_id 判红）", async () => {
  const { driver, calls } = driverWith(async () => ({
    texts: [JSON.stringify({ ok: true, apps: [{ pid: 7, bundle_id: "com.lumir.app.acceptance", name: "Lumir" }] })],
    images: [],
  }));
  const result = await driver.callTool("list_apps", {});
  assert.match(calls[0].program.code, /cua\.listApps\(\)/);
  const payload = jsonOf(result);
  assert.equal(result.isError, undefined);
  assert.deepEqual(payload.apps[0], { pid: 7, bundle_id: "com.lumir.app.acceptance", name: "Lumir" });
  // 反向必红：判据要求每行都有 pid 与 bundle_id（套件 app.mjs 的 cuSeesApp 按这两个字段核身份）。
  const shapeOk = (apps) => apps.every((a) => Number.isInteger(a.pid) && typeof a.bundle_id === "string" && a.bundle_id !== "");
  assert.ok(shapeOk(payload.apps));
  assert.ok(!shapeOk([{ pid: 7, name: "Lumir" }]), "缺 bundle_id 的清单必须被这条判据判红");
});

test("get_app_state（mode=ax）：程序读 details:true 的树 + 选 AXStandardWindow 主窗，结果是套件可解析的快照", async () => {
  const { driver, calls } = driverWith(async () => ({ texts: [JSON.stringify(statePayload("ax"))], images: [] }));
  const result = await driver.callTool("get_app_state", { pid: 4321, mode: "ax", disable_diff: true });
  const code = calls[0].program.code;
  assert.match(code, /getAccessibilityTree\(\{ details: true \}\)/, "必须读 details:true（否则没有 bounds 与完整动作名）");
  assert.match(code, /AXStandardWindow/, "主窗选择只认 AXStandardWindow");
  assert.match(code, /attempt < 4/, "AX 读必须带重试（实测偶发 -25201）");
  assert.equal(result.content.length, 1, "mode=ax 不带图");
  assert.equal(parseNodes(result.content[0].text).length, 12);
  assert.equal(coordsSpace(result.content[0].text), "window-local");
  // 记录 windowId 与节点表，供后续动作用。
  assert.equal(driver.state.windowId, "11500");
  assert.equal(driver.state.nodes.size, 12);
});

test("get_app_state（mode=full）：带截图块，bbox 换算成截图像素", async () => {
  const { driver, calls } = driverWith(async () => ({
    texts: [JSON.stringify(statePayload("full"))],
    images: [{ type: "image", data: "BASE64", mimeType: "image/webp" }],
  }));
  const result = await driver.callTool("get_app_state", { pid: 4321, mode: "full" });
  assert.match(calls[0].program.code, /getScreenshot\(\)/);
  assert.equal(result.content.length, 2);
  assert.equal(result.content[1].type, "image");
  assert.equal(result.content[1].mimeType, "image/jpeg", "webp 必须转成 JPEG 再回给套件——sips 对 PNG 源产出的 BMP 头是 124 字节，套件 parseBmp 只认 40 字节");
  assert.equal(coordsSpace(result.content[0].text), "screenshot-pixels");
  assert.deepEqual(screenshotSize(result.content[0].text), { w: 2048, h: 1365 });
  assert.ok(driver.state.lastFull, "mode=full 必须记下窗口矩形 + 截图尺寸，供坐标动作换算");
});

test("get_app_state 反向必红：未知 mode / ax_filter 必须 isError，不回退成空树", async () => {
  const { driver } = driverWith(async () => ({ texts: [JSON.stringify(statePayload("ax"))], images: [] }));
  for (const args of [{ pid: 1, mode: "image" }, { pid: 1, mode: "ax", ax_filter: "AXButton" }]) {
    const result = await driver.callTool("get_app_state", args);
    assert.equal(result.isError, true, JSON.stringify(args) + " 必须报错");
    assert.match(result.content[0].text, /未实现/);
  }
});

test("press_key：程序调 app.pressKey(主键, 修饰键数组)（键盘在应用级）", async () => {
  const { driver, calls } = driverWith(async () => ({
    texts: [JSON.stringify({ ok: true, key: "-", modifiers: ["cmd"], result: { dispatched: true } })],
    images: [],
  }));
  const result = await driver.callTool("press_key", { pid: 4321, keys: "cmd+minus" });
  assert.match(calls[0].program.code, /app\.pressKey\("-", \["cmd"\]\)/);
  assert.equal(jsonOf(result).ok, true);
});

test("click（索引）：左键单次走 invoke，dispatched:false 才退指针并在结果里报 path", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true, path: "invoke", elementId: "10", result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("click", { pid: 4321, index: 10 });
  const code = calls[1].program.code;
  assert.match(code, /win\.invoke\("10"\)/, "左键单次必须先走默认动作（与套件既有 AXPress 语义一致）");
  assert.match(code, /pointer-fallback/, "没有默认动作时退指针，且 path 如实写进结果");
  assert.equal(jsonOf(result).path, "invoke");
});

test("click（坐标）：先折成全局点，程序里按新截图折回当前截图像素", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("full"))], images: [{ type: "image", data: "B", mimeType: "image/webp" }] };
    return { texts: [JSON.stringify({ ok: true, path: "pointer", point: [1024, 683], result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "full" });
  const result = await driver.callTool("click", { pid: 4321, x: 1024, y: 683 });
  const code = calls[1].program.code;
  // 套件像素 (1024,683) → 全局点：8 + 1024*1200/2048 = 608；40 + 683*800/1365 = 440.3
  assert.match(code, /getScreenshot\(\)/, "坐标动作前必须取一张新截图（能力侧的坐标以最近一次截图为准）");
  assert.match(code, /\(608[\d.]*\) - w\.bounds\.x/, "必须用上一次 full 快照的窗口矩形把套件像素折成全局点");
  assert.match(code, /win\.click\(\[px, py\]/);
  assert.equal(jsonOf(result).ok, true);
});

test("click 反向必红：count=3 / 合成 index / 失效 index / 没读过快照都必须 isError", async () => {
  const { driver } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true })], images: [] };
  });
  // 没读过快照：动作不能猜窗口。
  const cold = await driver.callTool("click", { pid: 4321, index: 10 });
  assert.equal(cold.isError, true);
  assert.match(cold.content[0].text, /还没有任何 get_app_state 读数/);
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const bad3 = await driver.callTool("click", { pid: 4321, index: 10, count: 3 });
  assert.equal(bad3.isError, true);
  assert.match(bad3.content[0].text, /count=3 不支持/);
  const synthetic = await driver.callTool("click", { pid: 4321, index: SYNTHETIC_INDEX_BASE });
  assert.equal(synthetic.isError, true);
  assert.match(synthetic.content[0].text, /合成的索引/);
  const stale = await driver.callTool("click", { pid: 4321, index: 999 });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /AX target index/i);
  assert.match(stale.content[0].text, /no action was sent/i, "失效索引必须带「动作没发出去」，套件才敢重读重试");
});

test("clampPointToWindow：元素整框中心越窗时夹到「元素 × 窗口可见交集」内", () => {
  // 普通元素：整框中心本来就是交集中心（不改变旧语义）。
  assert.deepEqual(
    clampPointToWindow({ x: 220, y: 300, w: 900, h: 600 }, { x: 8, y: 40, w: 1200, h: 800 }),
    { x: 670, y: 569.5 },
  );
  // 场景 100 的现场：长文翻到底后 AXTextArea 顶边 -1503、高 2689，整框中心 y ≈ -158.5 在窗口上方。
  const tall = { x: 577, y: -1503, w: 1297, h: 2689 };
  const win = { x: 8, y: 40, w: 1200, h: 800 };
  const clamped = clampPointToWindow(tall, win);
  assert.ok(-1503 + 2689 / 2 < win.y, "前提：整框中心确实越窗（旧行为的落点必被能力侧拒收）");
  assert.ok(clamped.x > win.x && clamped.x < win.x + win.w, "x 必须在窗口内");
  assert.ok(clamped.y > win.y && clamped.y < win.y + win.h, "y 必须在窗口内");
  assert.deepEqual(clamped, { x: 892, y: 440 }, "落点 = 可见交集中心（x 577..1207 / y 41..839）");
  // 完全在窗口外的元素：必须回 null（P2-1）——调用方退回元素中心点击，由能力侧如实报错；
  // 旧行为「夹到窗口边缘盲点」会点到标题栏 / 标签栏并触发后续注入，评审已否决。
  assert.equal(
    clampPointToWindow({ x: 5000, y: 5000, w: 10, h: 10 }, win),
    null,
    "无交集必须回 null，不得盲点窗口边缘",
  );
  // 反向必红：参数不可用同样回 null，不猜一个点。
  assert.equal(clampPointToWindow(null, win), null);
  assert.equal(clampPointToWindow({ x: 0, y: 0, w: 0, h: 0 }, win), null);
});

test("type_text：index 未聚焦点可见交集、已聚焦完全不点；clear/submit 照旧合成", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true, clear: true, submit: true, result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  // index 7 = AXTextArea（未聚焦，bbox 220,300 900×600）：点 bbox × 窗口交集中心（670,569.5），
  // 不再走 win.click("7") 的元素整框中心（长文会越窗——50 / 100）。
  const result = await driver.callTool("type_text", { pid: 4321, text: "hi", index: 7, clear: true, submit: true });
  const code = calls[1].program.code;
  assert.match(code, /win\.click\(\[px, py\]/, "未聚焦时用夹到可见交集的坐标点击");
  assert.ok(!/win\.click\("7"/.test(code), "不得再点元素整框中心");
  const gx = Number(/Math\.round\(\(\(([-\d.]+)\) - w\.bounds\.x\)/.exec(code)?.[1]);
  const gy = Number(/Math\.round\(\(\(([-\d.]+)\) - w\.bounds\.y\)/.exec(code)?.[1]);
  assert.deepEqual([gx, gy], [670, 569.5], "落点 = 元素与窗口可见交集中心（y 见 839 的下界）");
  assert.match(code, /focus: "clamped-point"/);
  assert.match(code, /app\.pressKey\("a", \["cmd"\]\)/);
  assert.match(code, /app\.pressKey\("backspace"\)/);
  assert.match(code, /app\.typeText\("hi"\)/);
  assert.match(code, /app\.pressKey\("return"\)/);
  assert.equal(jsonOf(result).ok, true);

  // index 10 = AXButton「发送」（focused）：已聚焦 ⇒ 完全不点、不截图（866 的 ⌘A 选区不得被点没）。
  await driver.callTool("type_text", { pid: 4321, text: "hi", index: 10 });
  const focusedCode = calls[2].program.code;
  assert.ok(!/win\.click\(/.test(focusedCode), "已聚焦的目标不得点一下");
  assert.ok(!/getScreenshot/.test(focusedCode), "已聚焦时连截图都不需要");
  assert.match(focusedCode, /focus: "already-focused"/);

  // 反向必红：不写 clear 就不该出现 ⌘A（判据钉的是「按参数合成」，不是恒真）。
  const plain = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  assert.ok(!/pressKey\("a"/.test(plain.code), "没写 clear 的程序里不得出现 ⌘A");
  assert.ok(!/pressKey\("return"\)/.test(plain.code), "没写 submit 的程序里不得出现 Return");
});

test("type_text index：长文 / 负 y 的 AXTextArea 也夹到窗口可见交集（场景 50 / 100 的中心越窗反向必红）", async () => {
  const tall = statePayload("ax");
  tall.tree = DSH_TREE.replace(
    "bounds=[220.0,300.0,900.0,600.0]",
    "bounds=[577.0,-1503.0,1297.0,2689.0]",
  );
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(tall)], images: [] };
    return { texts: [JSON.stringify({ ok: true, result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  await driver.callTool("type_text", { pid: 4321, text: "ELH5", index: 7 });
  const code = calls[1].program.code;
  assert.ok(!/win\.click\("7"/.test(code), "不得点元素整框中心（y ≈ -158.5 在窗口外）");
  const gx = Number(/Math\.round\(\(\(([-\d.]+)\) - w\.bounds\.x\)/.exec(code)?.[1]);
  const gy = Number(/Math\.round\(\(\(([-\d.]+)\) - w\.bounds\.y\)/.exec(code)?.[1]);
  assert.deepEqual([gx, gy], [892, 440], "落点 = 元素 × 窗口可见交集中心");
  assert.ok(gy > 40 && gy < 840, "落点必须在窗口内——能力侧只收窗口内的点");
});

test("type_text index：元素完全在窗口外时不盲点边缘，退回元素中心点击让能力侧如实报错（P2-1）", async () => {
  const outside = statePayload("ax");
  outside.tree = DSH_TREE.replace(
    "bounds=[220.0,300.0,900.0,600.0]",
    "bounds=[5000.0,5000.0,10.0,10.0]",
  );
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(outside)], images: [] };
    return { texts: [JSON.stringify({ ok: false, result: { dispatched: false } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  await driver.callTool("type_text", { pid: 4321, text: "x", index: 7 });
  const code = calls[1].program.code;
  assert.match(code, /win\.click\("7"/, "无交集时退回元素中心点击——由能力侧如实报 INVALID_ARGUMENT");
  assert.ok(!/win\.click\(\[px, py\]/.test(code), "不得点夹到窗口边缘的坐标（那是盲操作）");
});

test("type_text index：目标 AXTextArea 已聚焦时完全不点（866：⌘A 选区不得被中心点击清掉）", async () => {
  const focused = statePayload("ax");
  focused.tree = DSH_TREE
    .replace("- [7] AXTextArea ", "- [7] AXTextArea focused ")
    .replace("- [10] AXButton focused ", "- [10] AXButton ");
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(focused)], images: [] };
    return { texts: [JSON.stringify({ ok: true, result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  await driver.callTool("type_text", { pid: 4321, text: "[[al", index: 7 });
  const code = calls[1].program.code;
  assert.ok(!/win\.click\(/.test(code), "已聚焦时 MUST NOT 点击——点击会清掉 ⌘A 选区，866 的现场");
  assert.ok(!/getScreenshot/.test(code), "已聚焦时不需要截图换算落点");
  assert.match(code, /focus: "already-focused"/);
  assert.match(code, /app\.typeText\("\[\[al"\)/);
});

test("set_value：程序调 win.setValue(elementId, value)；合成 index 必须 isError", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true, elementId: "9", result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("set_value", { pid: 4321, index: 9, value: "acceptance" });
  assert.match(calls[1].program.code, /win\.setValue\("9", "acceptance"\)/);
  assert.equal(jsonOf(result).ok, true);
  const synthetic = await driver.callTool("set_value", { pid: 4321, index: SYNTHETIC_INDEX_BASE, value: "x" });
  assert.equal(synthetic.isError, true);
});

test("scroll：位移由 shim 自验（前后指纹比对），无位移必须回 ok:false", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: false, moved: false, point: [1, 2], steps: [{ dispatched: true }] })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("scroll", { pid: 4321, index: 1, dy: -3 });
  const code = calls[1].program.code;
  assert.match(code, /const before = fingerprint/, "滚动前必须取指纹");
  assert.match(code, /const after = fingerprint/, "滚动后必须取指纹");
  assert.match(code, /ok: before !== after/, "ok 必须由前后指纹差决定——能力侧不自报位移，不验就是假绿");
  assert.match(code, /win\.scroll\(/);
  // 驱动原样把 ok:false 回给套件（套件 lib/cu.mjs 的 call() 会因此抛错并退到滚轮兜底）。
  assert.equal(jsonOf(result).ok, false);
  // 反向必红：把自验拿掉（改成恒 true）的程序必须被这条判据拦下。
  const tampered = code.replace("ok: before !== after", "ok: true");
  assert.notEqual(tampered, code);
  assert.ok(!/ok: before !== after/.test(tampered), "自验被拿掉的程序不再含这条判据——测试因此会红");
});

test("scroll 反向必红：page 形态 / dx=dy=0 / 无落点必须 isError", async () => {
  const { driver } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  for (const args of [
    { pid: 4321, index: 1, page: 1 },
    { pid: 4321, index: 1 },
    { pid: 4321, dy: -1, index: 4242 },
  ]) {
    const result = await driver.callTool("scroll", args);
    assert.equal(result.isError, true, JSON.stringify(args) + " 必须报错（不猜、不静默当成功）");
  }
});

test("perform_secondary_action：先 listActions 对名再 performAction", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true, action: "AXRaise", result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("perform_secondary_action", { pid: 4321, index: 0, action: "AXRaise" });
  const code = calls[1].program.code;
  assert.match(code, /win\.listActions\("0"\)/);
  assert.match(code, /win\.performAction\("0", resolved\)/);
  assert.equal(jsonOf(result).action, "AXRaise");
});

test("动作类程序 MUST NOT 读 AX 树（反向必红：读树会让套件刚拿到的 index 全部失效）", () => {
  const actionPrograms = [
    programs.clickProgram({ pid: 1, windowId: "9", elementId: "3" }),
    programs.clickProgram({ pid: 1, windowId: "9", globalPoint: { x: 1, y: 2 } }),
    programs.setValueProgram({ pid: 1, windowId: "9", elementId: "3", value: "x" }),
    programs.performActionProgram({ pid: 1, windowId: "9", elementId: "3", action: "AXRaise" }),
    programs.pressKeyProgram({ pid: 1, key: "a", modifiers: [] }),
  ];
  for (const p of actionPrograms) {
    assert.ok(!/getAccessibilityTree/.test(p.code), "动作程序里出现了 getAccessibilityTree：" + p.description);
  }
  // 反向必红：只有两个例外，且都是显式的——scroll（自验位移）与 type_text（自验注入落地，
  // 2026-12-07 返修 P1-1）。两者都在动作**之后**才读树，不影响动作本身用套件刚拿到的 index。
  assert.match(programs.scrollProgram({ pid: 1, windowId: "9", globalPoint: { x: 1, y: 2 }, dy: -1 }).code, /getAccessibilityTree/);
  assert.match(programs.typeTextProgram({ pid: 1, windowId: "9", text: "x" }).code, /getAccessibilityTree/);
});

test("驱动只实现套件的 8 个工具；未知工具名回 isError", async () => {
  const { driver } = driverWith(async () => ({ texts: ["{}"], images: [] }));
  assert.deepEqual([...TOOL_NAMES].sort(), [
    "click",
    "get_app_state",
    "list_apps",
    "perform_secondary_action",
    "press_key",
    "scroll",
    "set_value",
    "type_text",
  ]);
  const result = await driver.callTool("drag", {});
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /未知工具/);
});

test("能力侧元素失效（absent from the selected snapshot）映射成套件可重试的失效索引措辞", async () => {
  const { driver } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    throw new Error("INVALID_ARGUMENT: elementId is absent from the selected snapshot");
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("click", { pid: 4321, index: 3 });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /AX target index 3 is stale/);
  assert.match(result.content[0].text, /no action was sent/);
});

test("解析层：能力侧的非节点行（提示 / 未读子节点）不进节点表", () => {
  const { nodes, notices } = parseDshTree(DSH_TREE);
  assert.equal(nodes.length, 12);
  assert.ok(notices.some((n) => /Menu contents omitted/.test(n)));
  assert.ok(!nodes.some((n) => /Menu contents/.test(n.role)));
});

// --------------------------------------------------------------------------
// 真机跑批（2026-12-06，core 批 33 场景）暴露的 shim 缺陷与它们的机器判据
// --------------------------------------------------------------------------

const FOCUS_CHAIN_TREE = [
  "AX scope=window offsets=UTF-16 bounds=global-points",
  '- [0] AXWindow subrole=AXStandardWindow "Lumir" actions=["AXRaise"] bounds=[8.0,40.0,1200.0,800.0]',
  '  - [1] AXScrollArea focused actions=["AXShowMenu","AXScrollToVisible"] bounds=[8.0,40.0,1200.0,800.0]',
  '    - [2] AXWebArea focused description="Lumir" url="tauri://localhost" actions=["AXShowMenu","AXScrollToVisible"] bounds=[8.0,40.0,1200.0,800.0]',
  '      - [3] AXTextArea focused valueWritable=true = "正文" actions=["AXPress"] bounds=[220.0,300.0,900.0,600.0]',
  "      - AXStaticText selectionWritable=false = \"编辑器里的文本\"",
  '      - [4] AXMenuBar actions=["AXCancel","AXPress","AXPick","AXShowMenu"] bounds=[0.0,0.0,1200.0,24.0]',
  '        - [5] AXMenuBarItem "File" actions=["AXCancel","AXPress","AXPick"] bounds=[100.0,0.0,40.0,24.0]',
  '      - [6] AXStaticText selectionWritable=false = " vault_read " bounds=[300.0,700.0,120.0,24.0]',
].join("\n");

function renderFocusChain() {
  return renderSnapshot({
    appName: "Lumir",
    pid: 1,
    window: WINDOW,
    tree: FOCUS_CHAIN_TREE,
    shot: null,
    snapshotId: "S",
    screenshotId: "I",
  });
}

test("焦点链只标叶子：能力侧把祖先也标 focused，套件要求恰有一个 focused 节点", () => {
  const { text } = renderFocusChain();
  const focused = parseNodes(text).filter((n) => n.focused);
  assert.equal(focused.length, 1, "整条焦点链只许叶子带 (focused)——多一个，focusedRoleReading 就判红");
  assert.equal(focused[0].role, "AXTextArea");
  // 反向必红：把「只标叶子」拿掉（整条链都标）必须被同一条判据拦下——
  // 判据是「focused 节点数恰为 1」，所以手工把祖先也标上就得是 3。
  const broken = text
    .replace(/^(\s*- \[\d+\] AXScrollArea.*)$/m, "$1 (focused)")
    .replace(/^(\s*- \[\d+\] AXWebArea.*)$/m, "$1 (focused)");
  assert.equal(parseNodes(broken).filter((n) => n.focused).length, 3, "整条链都标时 focused 数是 3——count === 1 的判据因此会红");
  assert.notEqual(broken, text);
});

test("动作表过滤：能力侧给每个 WKWebView 节点加的 AXShowMenu / AXScrollToVisible 不进 dump", () => {
  const { text } = renderFocusChain();
  const scrollArea = parseNodes(text).find((n) => n.role === "AXScrollArea");
  assert.deepEqual(scrollArea.actions, [], "上游 dump 的 AXScrollArea 没有动作；照搬能力侧的 ShowMenu/ScrollToVisible 会改掉解析结果");
  const textarea = parseNodes(text).find((n) => n.role === "AXTextArea");
  assert.deepEqual(textarea.actions, ["AXPress"]);
  assert.ok(!/AXShowMenu/.test(text), "整份 dump 不得出现 AXShowMenu");
  assert.ok(!/AXScrollToVisible/.test(text), "整份 dump 不得出现 AXScrollToVisible");
});

test("bbox 口径：有可见动作 / 滚动容器给 bbox，AXMenuBar 只给动作，静态文本不给", () => {
  const { text } = renderFocusChain();
  const nodes = parseNodes(text);
  assert.ok(nodes.find((n) => n.role === "AXTextArea").bbox, "有 AXPress 的节点要有 bbox");
  assert.ok(nodes.find((n) => n.role === "AXScrollArea").bbox, "AXScrollArea 没有动作也要有 bbox");
  const menuBar = nodes.find((n) => n.role === "AXMenuBar");
  assert.deepEqual(menuBar.actions, ["AXCancel", "AXPress", "AXPick"]);
  assert.equal(menuBar.bbox, null, "AXMenuBar 上游 dump 只有动作没有 bbox");
  const statics = nodes.filter((n) => n.role === "AXStaticText");
  assert.ok(statics.length > 0);
  for (const s of statics) assert.equal(s.bbox, null, "AXStaticText 上游 dump 不带 bbox");
});

test("文本字段裁首尾空白：能力侧原样保留的 \" vault_read \" 会让钉行尾的判据恒红", () => {
  const { text } = renderFocusChain();
  const badge = parseNodes(text).find((n) => n.role === "AXStaticText" && /vault_read/.test(n.value ?? ""));
  assert.equal(badge.value, "vault_read", "首尾空白必须裁掉（上游 6773 行 dump 无一处带首尾空白）");
  // 钉行尾的判据形态：`vault_read"` 后面直接换行。
  assert.match(text, /vault_read"\n/);
});

test("菜单栏子项不进 dump（上游把子项折叠进 AXMenuBar 行；套件因此用 Swift helper 点菜单）", () => {
  const { text, nodes } = renderFocusChain();
  assert.ok(!/AXMenuBarItem/.test(text), "AXMenuBarItem 不得作为独立节点出现");
  assert.ok(![...nodes.values()].some((n) => n.role === "AXMenuBarItem"), "nodeMap 也不留它——留着等于给它一个套件看不见的 index");
});

test("截图转换：默认转 JPEG（sips 对 PNG 源产出的 BMP 头是 124 字节，套件 parseBmp 只认 40 字节）", () => {
  // 已是 JPEG 时原样透传（不调 sips，测试因此在任何平台都能跑）。
  assert.deepEqual(convertImageToJpeg({ data: "QUJD", mimeType: "image/jpeg" }), { data: "QUJD", mimeType: "image/jpeg" });
});

test("help 补回：能力侧对同值字段去重吞掉的 help，按同值从可访问名补回（就绪门 hasFiles 靠它）", () => {
  const { text } = renderFocusChain();
  const nodes = parseNodes(text);
  // 夹具里 AXTextArea 有自己的 help 语义；这里另造一个「只有可访问名」的按钮。
  const tree = [
    "AX scope=window offsets=UTF-16 bounds=global-points",
    '  - [0] AXButton expanded=false selected=false "keys.md" actions=["AXPress"] bounds=[27.0,676.0,360.0,43.0]',
    '  - [1] AXCheckBox "Harness 面板" = "0" actions=["AXPress"] bounds=[1470.0,38.0,30.0,29.0]',
    '  - [2] AXGroup "只有名字的组" actions=["AXShowMenu"] bounds=[10.0,10.0,100.0,20.0]',
  ].join("\n");
  const rendered = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree, shot: null, snapshotId: "S", screenshotId: "I" });
  const out = parseNodes(rendered.text);
  const row = out.find((n) => n.role === "AXButton");
  assert.match(row.raw, /help="keys\.md"/, "AXButton 缺 help 时按同值补回（上游 dump 就是这么写的）");
  // 套件的就绪门 `hasFiles` 用的正是 `n.title`——`lib/ax.mjs` 的宽松口径会吃到 `help="…"`。
  assert.equal(row.title, "keys.md", "补回后 title 必须能被 hasFiles 的 /\.md$/ 命中");
  assert.match(out.find((n) => n.role === "AXCheckBox").raw, /help="Harness 面板"/);
  // 不在补回名单里的角色不补（AXGroup 上游只有 17/90 带 help，不能凭空造）。
  assert.ok(!/help="只有名字的组"/.test(rendered.text), "AXGroup 不得补 help");
  // 反向必红：不补 help 时 title 为 null，hasFiles 判据就落空。
  const withoutHelp = rendered.text.replace(/ help="keys\.md"/, "");
  assert.equal(parseNodes(withoutHelp).find((n) => n.role === "AXButton").title, null, "不补 help ⇒ title 为 null ⇒ hasFiles 恒假");
});

test("文本控件有值时不带可访问名（上游 dump：空 composer 带名、有值时只有值，两者从不同时出现）", () => {
  const tree = [
    "AX scope=window offsets=UTF-16 bounds=global-points",
    '  - [0] AXTextArea "问点什么…（Enter 发送，⇧Enter 换行）" valueWritable=true actions=["AXPress"] bounds=[1277.0,1174.0,722.0,41.0]',
    '  - [1] AXTextArea "问点什么…（Enter 发送，⇧Enter 换行）" valueWritable=true = "/tmp" actions=["AXPress"] bounds=[844.0,688.0,327.0,24.0]',
  ].join("\n");
  const { text } = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree, shot: null, snapshotId: "S", screenshotId: "I" });
  const [empty, filled] = parseNodes(text);
  assert.match(empty.raw, /AXTextArea \(问点什么/, "空值时带可访问名（上游同形）");
  assert.match(filled.raw, /AXTextArea = "\/tmp"/, "有值时只有值——钉 `AXTextArea = \"…\"` 形态的判据靠这条");
  assert.ok(!/AXTextArea \(问点什么[^\n]*= "/.test(text), "两者不得同时出现（上游 0 行同时带名与值）");
  // 反向必红：把名留着，`AXTextArea = "/tmp"` 判据就恒红。
  const withLabel = text.replace('AXTextArea = "/tmp"', 'AXTextArea (问点什么…) = "/tmp"');
  assert.ok(!/AXTextArea = "\/tmp"/.test(withLabel), "留着名就匹配不上——判据靠这条差值才有区分度");
});

test("文本控件空值不算有值：能力侧给 value=\"\"，上游只给可访问名（套件按 name 定位空 composer）", () => {
  const tree = [
    "AX scope=window offsets=UTF-16 bounds=global-points",
    '  - [0] AXTextArea "问点什么…（Enter 发送，⇧Enter 换行）" valueWritable=true value="" actions=["AXPress"] bounds=[1277.0,1174.0,722.0,41.0]',
  ].join("\n");
  const { text } = renderSnapshot({ appName: "Lumir", pid: 1, window: WINDOW, tree, shot: null, snapshotId: "S", screenshotId: "I" });
  const node = parseNodes(text)[0];
  assert.match(node.raw, /AXTextArea \(问点什么/, "空值时给可访问名");
  assert.ok(!/= ""/.test(node.raw), "空值不写 `= \"\"`（上游 dump 里没有这种行）");
  // 套件按 name 定位空 composer：`findNode({ role: AXTextArea, name: "问点什么" })` 靠的就是这个名。
  assert.equal(findNode(parseNodes(text), { role: "AXTextArea", name: "问点什么" }) !== null, true);
  // 反向必红：把空值当「有值」渲染（丢名 + 写 `= ""`）就找不到节点。
  const broken = text.replace("AXTextArea (问点什么…（Enter 发送，⇧Enter 换行）)", 'AXTextArea = ""');
  assert.equal(findNode(parseNodes(broken), { role: "AXTextArea", name: "问点什么" }), null, "丢名就定位不到——判据靠这条差值才有区分度");
});

test("驱动不抢前台：所有程序都不含 app.activate()（前台投递由调度层负责）", () => {
  const all = [
    programs.clickProgram({ pid: 1, windowId: "9", globalPoint: { x: 100, y: 200 } }),
    programs.clickProgram({ pid: 1, windowId: "9", elementId: "12" }),
    programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" }),
    programs.typeTextProgram({ pid: 1, windowId: "9", elementId: "7", text: "hi" }),
    programs.typeTextProgram({ pid: 1, windowId: "9", elementId: "7", skipClick: true, text: "hi" }),
    programs.typeTextProgram({ pid: 1, windowId: "9", globalPoint: { x: 10, y: 20 }, text: "hi" }),
    programs.pressKeyProgram({ pid: 1, key: "a", modifiers: [] }),
    programs.setValueProgram({ pid: 1, windowId: "9", elementId: "7", value: "x" }),
    programs.scrollProgram({ pid: 1, windowId: "9", globalPoint: { x: 1, y: 2 }, dy: 3 }),
    programs.performActionProgram({ pid: 1, windowId: "9", elementId: "7", action: "AXPress" }),
  ];
  const activates = (code) => /\.activate\(/.test(code);
  for (const prog of all) assert.ok(!activates(prog.code), "程序里不得出现 activate：\n" + prog.code.slice(0, 200));
  // 系统指针这条路在本机走不通（FOREGROUND_REQUIRED），MUST NOT 引入 useSystemInput。
  for (const prog of all) assert.ok(!/useSystemInput/.test(prog.code), "不得引入 useSystemInput");
  // 索引路径：左键单次仍是默认动作（invoke），与套件既有 AXPress 语义一致。
  assert.match(all[1].code, /win\.invoke\("12"\)/);
  // 反向必红：把 activate 塞回去，同一条判据必须判出来（判据有区分度）。
  assert.ok(activates(all[0].code.replace("const res", "await app.activate();\nconst res")));
});

test("回执如实带 delivery 与 verified：自验过落地的（type_text / scroll）为 true，只能报已发送的为 false", async () => {
  const { driver } = driverWith((program) => {
    if (program.description.startsWith("Read window")) return { texts: [JSON.stringify(statePayload("full"))], images: [{ data: "AA", mimeType: "image/webp" }] };
    return { texts: [JSON.stringify({ ok: true, landed: true })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "full" });
  const press = jsonOf(await driver.callTool("press_key", { pid: 4321, keys: "a", delivery: "background" }));
  assert.equal(press.delivery, "background");
  assert.equal(press.verified, false);
  const typed = jsonOf(await driver.callTool("type_text", { pid: 4321, text: "hi" }));
  assert.equal(typed.delivery, "foreground", "缺省前台");
  assert.equal(typed.verified, true);
  const bad = await driver.callTool("press_key", { pid: 4321, keys: "a", delivery: "sideways" });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /delivery=.*不认识/);
});

test("后台投递：type_text 需要指针点击才能聚焦时如实拒发（不假装投递）；已聚焦目标照常", async () => {
  const { driver, calls } = driverWith((program) => {
    if (program.description.startsWith("Read window")) return { texts: [JSON.stringify(statePayload("full"))], images: [{ data: "AA", mimeType: "image/webp" }] };
    return { texts: [JSON.stringify({ ok: true, landed: true })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "full" });
  const before = calls.length;
  // index 9（AXComboBox）在夹具里未聚焦 ⇒ 要点击才能聚焦 ⇒ 后台拒发
  const refused = await driver.callTool("type_text", { pid: 4321, text: "x", index: 9, delivery: "background" });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /后台投递不能用指针点击建立焦点/);
  const coord = await driver.callTool("type_text", { pid: 4321, text: "x", x: 10, y: 10, delivery: "background" });
  assert.equal(coord.isError, true);
  assert.equal(calls.length, before, "拒发时一个程序都不能跑");
  // 无 index / 无坐标（当前焦点）：后台照常投递
  const ok = await driver.callTool("type_text", { pid: 4321, text: "x", delivery: "background" });
  assert.equal(ok.isError, undefined);
  assert.equal(calls.length, before + 1);
});

test("info：驱动名与工具版本取自 --version；读不到版本如实失败", async () => {
  const { driverInfo } = await import("./info.mjs");
  const a = driverInfo({ bin: "x", run: () => "0.3.0-rc.4\n" });
  assert.equal(a.driver, "dsh");
  assert.equal(a.toolVersion, "0.3.0-rc.4");
  assert.equal(driverInfo({ bin: "x", run: () => "dsh 1.2.3\n" }).toolVersion, "1.2.3");
  // 驱动自己上报投递面：有投递面的类与没有投递面的类（含原因）合起来恰好覆盖能力类闭集，互不重叠
  const all = new Set([...a.surfaces, ...Object.keys(a.noSurfaceReasons)]);
  assert.equal(all.size, a.surfaces.length + Object.keys(a.noSurfaceReasons).length);
  assert.deepEqual([...all].sort(), ["ime", "keyboard", "pointer-click", "pointer-drag", "press", "scroll", "set-value", "text-locate"]);
  assert.throws(() => driverInfo({ bin: "x", run: () => "unknown" }), /读不到 dsh 版本/);
});

test("type_text 落地自验：注入前后比对目标控件 value，纹丝不动回 ok:false（纪律 ③）", () => {
  const prog = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  /** 判据本身。 */
  const selfVerifies = (code) =>
    /const beforeTree = await readTree\(win\)/.test(code) &&
    /const afterTree = await readTree\(win\)/.test(code) &&
    /const landed = before !== after/.test(code) &&
    /ok: landed/.test(code);
  assert.ok(selfVerifies(prog.code), "注入前后各读一次树，且 ok 绑 landed（不是绑 res.dispatched）");
  // 取样时机：before 在 clear 之后、typeText 之前；after 在 typeText 之后、submit 的 Return 之前。
  const order = (code, a, b) => code.indexOf(a) >= 0 && code.indexOf(a) < code.indexOf(b);
  assert.ok(order(prog.code, "const beforeTree", "app.typeText("), "before 必须在 typeText 之前");
  assert.ok(order(prog.code, "app.typeText(", "const afterTree"), "after 必须在 typeText 之后");
  const clearProg = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi", clear: true });
  assert.ok(order(clearProg.code, 'app.pressKey("backspace")', "const beforeTree"), "clear 必须在取 before 之前");
  const submitProg = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi", submit: true });
  assert.ok(
    order(submitProg.code, "const afterTree", 'app.pressKey("return")'),
    "submit 的 Return 必须在取完 after 之后——否则「提交即清空」的目标上 before/after 都是空串 ⇒ 假红",
  );
  // 反向必红：把自验拿掉（恒 landed = true）后**同一条判据**必须判假。
  const tampered = prog.code.replace("const landed = before !== after;", "const landed = true;");
  assert.notEqual(tampered, prog.code, "反向用例必须真的改动了程序");
  assert.equal(selfVerifies(tampered), false, "自验被拿掉的程序必须让同一条判据判假");
});

test("type_text 落地自验的判据形状：目标控件定位（elementId / focused 叶子）与子树 / 整树兜底", () => {
  const byIndex = programs.typeTextProgram({ pid: 1, windowId: "9", elementId: "7", text: "hi" });
  const plain = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  /** 判据本身：指纹链必须是「目标 value → 目标子树 → 整树」三级，且 wanted 按参数给。 */
  const fingerprintChain = (code, wanted) =>
    code.includes("const wanted = " + wanted + ";") &&
    /targetValue\(tree, wanted\) \?\? subtreeFingerprint\(tree, wanted\) \?\? treeFingerprint\(tree\)/.test(code);
  assert.ok(fingerprintChain(byIndex.code, '"7"'), "给了 index 就比那个元素");
  assert.ok(fingerprintChain(plain.code, "null"), "没给 index 就比 focused 叶子");
  // 反向必红：把指纹链退化成「只比整树」必须让同一条判据判假。
  const loosened = plain.code.replace(
    "targetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree)",
    "treeFingerprint(tree)",
  );
  assert.notEqual(loosened, plain.code, "反向用例必须真的改动了程序");
  assert.equal(fingerprintChain(loosened, "null"), false, "退化成整树指纹后判据必须判假");
});

// --------------------------------------------------------------------------
// 落地自验的**行为**单测（2026-12-07 返修第二轮，独立评审 P1）：判据必须跑在真实树形态上，
// 不是断言生成代码的文本形状。上一轮就是「只断言文本形状」放走了「focused 取到最外层祖先」的 P1。
// --------------------------------------------------------------------------

test("落地自验行为：focused 链取**叶子**（能力侧把祖先也标 focused），value 变了 ⇒ landed", () => {
  // FOCUS_CHAIN_TREE 里 [1] AXScrollArea / [2] AXWebArea / [3] AXTextArea 三个都带 focused。
  const leaf = pickTargetLine(FOCUS_CHAIN_TREE, null);
  assert.match(leaf, /AXTextArea/, "必须取到叶子（缩进最深的 focused 行），不是文档序第一个 focused 的祖先");
  assert.ok(!/AXScrollArea|AXWebArea/.test(leaf), "不得取到焦点链的祖先");
  assert.equal(pickTargetValue(FOCUS_CHAIN_TREE, null), "正文");
  const fingerprint = (tree, wanted) =>
    pickTargetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree);
  const before = fingerprint(FOCUS_CHAIN_TREE, null);
  // 注入落地：目标控件 value 变了。
  const after = fingerprint(FOCUS_CHAIN_TREE.replace('= "正文"', '= "正文hi"'), null);
  assert.equal(before !== after, true, "value 变了必须判 landed");
  // 反向必红：value 没变 ⇒ landed 必须是 false。
  // （原写法 `fingerprint(同一棵树) !== before` 恒为 false，是死断言，已删；真正的「未落地 ⇒ false」
  //  判据在下一条用例里用**无 value 的目标**跑——有 value 时指纹链在第一级短路，子树指纹根本不被调用。）
});

test("落地自验行为：index 路径按 elementId 取值（评审复算 wanted=3 的形状）", () => {
  const fingerprint = (tree, wanted) =>
    pickTargetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree);
  assert.equal(pickTargetValue(FOCUS_CHAIN_TREE, "3"), "正文");
  const before = fingerprint(FOCUS_CHAIN_TREE, "3");
  const after = fingerprint(FOCUS_CHAIN_TREE.replace('= "正文"', '= "正文hi"'), "3");
  assert.equal(before, "正文");
  assert.equal(after, "正文hi");
  assert.equal(before !== after, true);
});

test('落地自验行为：目标行没有 value 形态时回 null（不拿整行余串），落到目标子树指纹', () => {
  const noValue = FOCUS_CHAIN_TREE.replace('= "正文"', "");
  assert.equal(pickTargetValue(noValue, null), null, "没有 value 必须回 null——整行余串是稳定的，正是它制造假红");
  // 落到子树指纹后，value 变化仍要能判出 landed（子树里含那行）。
  const fingerprint = (tree, wanted) =>
    pickTargetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree);
  const before = fingerprint(noValue, null);
  const after = fingerprint(noValue.replace("AXTextArea focused", 'AXTextArea focused = "正文hi"'), null);
  assert.equal(before !== after, true, "子树指纹必须收进目标控件自己的 value 变化");
});

test("落地自验行为：子树指纹不被**无关节点**的 value 变化污染（整树指纹在绿的方向上太松）", () => {
  const fingerprint = (tree, wanted) =>
    pickTargetValue(tree, wanted) ?? subtreeFingerprint(tree, wanted) ?? treeFingerprint(tree);
  // 目标行**没有 value 形态** ⇒ 指纹链才会真的落到 subtreeFingerprint（目标有 value 时链在第一级就短路，
  // 这条判据因此必须用无 value 的目标来跑，否则等于没测）。
  const noValue = FOCUS_CHAIN_TREE.replace('= "正文"', "");
  assert.equal(pickTargetValue(noValue, null), null, "前提：目标行没有 value，链落到子树指纹");
  const before = fingerprint(noValue, null);
  // 注入没落地，但树里**别的**节点 value 变了（评审举的 modeline 例子）。
  const unrelated = noValue.replace('= " vault_read "', '= " vault_read 13 行 "');
  assert.notEqual(unrelated, noValue, "反向用例必须真的改动了树");
  assert.equal(
    fingerprint(unrelated, null) !== before,
    false,
    "无关节点的 value 变化不得算「落地」——子树指纹只收目标控件自己这一支",
  );
  // 反向必红：整树指纹在同样的输入上**确实会**误判 landed（证明上面那条判据有区分度）。
  assert.equal(
    treeFingerprint(unrelated) !== treeFingerprint(noValue),
    true,
    "整树指纹在这种输入上会误判 landed——所以兜底只能当 best-effort",
  );
});

// --------------------------------------------------------------------------
// WINDOW_CHANGED 有界重试（2026-12-07，backlog #fix：场景 159 在 core 批 67/99 处被截图阶段的
// 瞬时错误打断，单跑 99/99 PASS）。判据分两层：
//   ① retry.mjs 的纯函数行为：次数 / 间隔 / 只重试 WINDOW_CHANGED；
//   ② 生成的程序放进 vm 里跑假 cua：直接观测「观察重试了几次、输入投递了几次」，
//      而不是只断言生成代码的文本形状（REVIEW.md「断言等价于子串」条）。
// --------------------------------------------------------------------------

const WINDOW_CHANGED_MESSAGE = "WINDOW_CHANGED: Window moved or resized during capture; observe again";

/**
 * 把生成的程序放进 vm 里跑，cua 用假货：记录调用序列，并按需让指定的输入方法抛 WINDOW_CHANGED。
 *
 * `inputFailures` 是「调用名 → 前 N 次抛错」的计数表，调用名与 `calls` 里记录的一致：
 *   invoke / setValue / performAction / typeText / scroll / click:element / click:point / pressKey:<key>
 * 每个输入点单独计数，才能为「输入不重放」逐点加行为用例（评审 P2-1：此前只有坐标 click 被钉住）。
 * setTimeout 换成 setImmediate——重试的 400ms 等待不拖慢单测；400ms 这个数字由纯函数用例钉住。
 */
function runProgramWithFakeCua(
  code,
  { screenshotFailures = 0, inputFailures = {}, invokeDispatched = true, tree = DSH_TREE, appName = "Lumir" } = {},
) {
  const calls = [];
  const remaining = { ...inputFailures };
  const windowChanged = () => new Error(WINDOW_CHANGED_MESSAGE);
  /** 按调用名消耗一次失败配额；同一调用点被调用两次时只有前 N 次抛错。 */
  const takeFailure = (name) => {
    const left = remaining[name] ?? 0;
    if (left <= 0) return false;
    remaining[name] = left - 1;
    return true;
  };
  let shots = 0;
  const win = {
    getAccessibilityTree: async () => {
      calls.push("getAccessibilityTree");
      return tree;
    },
    getScreenshot: async () => {
      calls.push("getScreenshot");
      shots += 1;
      if (shots <= screenshotFailures) throw windowChanged();
      return { width: SHOT.width, height: SHOT.height, data: "BASE64", mimeType: "image/webp" };
    },
    click: async (target) => {
      // 坐标路径与元素路径分开计数：同一方法、两种调用点，重放风险要分别钉住。
      const name = Array.isArray(target) ? "click:point" : "click:element";
      calls.push(name);
      if (takeFailure(name)) throw windowChanged();
      return { dispatched: true };
    },
    invoke: async () => {
      calls.push("invoke");
      if (takeFailure("invoke")) throw windowChanged();
      // 可配置：false 走 click 索引路径的「默认动作缺失 → 指针兜底」分支（P3-1 需要钉住那次兜底点击）。
      return { dispatched: invokeDispatched };
    },
    listActions: async () => {
      calls.push("listActions");
      return ["AXRaise"];
    },
    performAction: async () => {
      calls.push("performAction");
      if (takeFailure("performAction")) throw windowChanged();
      return { dispatched: true };
    },
    setValue: async () => {
      calls.push("setValue");
      if (takeFailure("setValue")) throw windowChanged();
      return { dispatched: true };
    },
    scroll: async () => {
      calls.push("scroll");
      if (takeFailure("scroll")) throw windowChanged();
      return { dispatched: true };
    },
  };
  const windowInfo = {
    windowId: WINDOW.windowId,
    appName,
    title: WINDOW.title,
    bounds: WINDOW.bounds,
    isOnScreen: true,
  };
  const app = {
    activate: async () => {
      calls.push("activate");
      return {};
    },
    getWindows: async () => {
      calls.push("getWindows");
      return [windowInfo];
    },
    getWindow: async () => {
      calls.push("getWindow");
      return win;
    },
    typeText: async () => {
      calls.push("typeText");
      if (takeFailure("typeText")) throw windowChanged();
      return { dispatched: true };
    },
    pressKey: async (key) => {
      // 同一个 pressKey 方法上有 ⌘A / Backspace / Return 三个输入点，按主键分别计数。
      const name = "pressKey:" + key;
      calls.push(name);
      if (takeFailure(name)) throw windowChanged();
      return { dispatched: true };
    },
  };
  const cua = { getApp: async () => app, listApps: async () => [] };
  const outputs = [];
  const pending = vm.runInNewContext("(async () => {\n" + code + "\n})()", {
    cua,
    inspect: (...args) => outputs.push(args),
    // 重试等待换成 setImmediate：单测不等 400ms（间隔与次数由纯函数用例钉住）。
    setTimeout: (fn) => setImmediate(fn),
  });
  const count = (name) => calls.filter((c) => c === name).length;
  return { pending, outputs, count };
}

test("WINDOW_CHANGED 有界重试：瞬时错误后成功，间隔 400ms（判据本体行为）", async () => {
  const delays = [];
  let calls = 0;
  const result = await retryWindowChanged(
    async () => {
      calls += 1;
      if (calls < 3) throw new Error(WINDOW_CHANGED_MESSAGE);
      return "observed";
    },
    { sleep: async (ms) => delays.push(ms) },
  );
  assert.equal(result, "observed", "第 3 次成功必须把结果带出");
  assert.equal(calls, 3, "前两次瞬时失败、第三次成功");
  assert.deepEqual(delays, [400, 400], "重试间隔必须是 400ms（与 AX 读 -25201 同档）");
  // 反向必红：attempts=1 等于不重试——同一条输入上判据必须红（否则「成功了」证明不了重试存在）。
  let noRetryCalls = 0;
  await assert.rejects(
    () =>
      retryWindowChanged(
        async () => {
          noRetryCalls += 1;
          throw new Error(WINDOW_CHANGED_MESSAGE);
        },
        { attempts: 1, sleep: async () => {} },
      ),
    /WINDOW_CHANGED/,
  );
  assert.equal(noRetryCalls, 1, "不重试时只调用一次");
});

test("WINDOW_CHANGED 有界重试：4 次用尽后抛原始错误（不包装、不再多试）", async () => {
  const errors = [1, 2, 3, 4].map((n) => new Error(WINDOW_CHANGED_MESSAGE + "（第 " + n + " 次）"));
  const delays = [];
  let calls = 0;
  let thrown;
  try {
    await retryWindowChanged(
      async () => {
        const error = errors[calls];
        calls += 1;
        throw error;
      },
      { sleep: async (ms) => delays.push(ms) },
    );
  } catch (error) {
    thrown = error;
  }
  assert.equal(calls, 4, "4 次尝试后放弃");
  assert.deepEqual(delays, [400, 400, 400], "3 次间隔、每次 400ms");
  assert.equal(thrown, errors[3], "抛的必须是最后一次的原始错误对象（不包装成新 Error）");
  assert.match(thrown.message, /第 4 次/, "错误内容原样保留");
});

test("非 WINDOW_CHANGED 错误不重试：一次即原样上抛（-25201 / SESSION_LOCKED）", async () => {
  for (const message of [
    "NATIVE_ERROR: Accessibility read node attributes failed with error -25201",
    "SESSION_LOCKED: macOS is locked",
  ]) {
    const original = new Error(message);
    let calls = 0;
    let thrown;
    try {
      await retryWindowChanged(
        async () => {
          calls += 1;
          throw original;
        },
        { sleep: async () => { throw new Error("非 WINDOW_CHANGED 不得等待重试"); } },
      );
    } catch (error) {
      thrown = error;
    }
    assert.equal(calls, 1, message + "：只能尝试一次");
    assert.equal(thrown, original, message + "：必须原样上抛同一个错误对象");
  }
});

test("WINDOW_CHANGED 匹配宽度：只认完整 token（code 或 message），WINDOW / CHANGED 片段不重试", async () => {
  // 片段不放宽：只有 "WINDOW" 或 "CHANGED" 的错误一次都不重试（放宽只会多几次重新观察，
  // 但「只重试 WINDOW_CHANGED」的宽度必须被钉住——评审 P3-1 的变异体就是放宽这两个片段）。
  for (const message of ["WINDOW: moved by 3 points", "CHANGED: window resized while capturing"]) {
    const original = new Error(message);
    let calls = 0;
    let thrown;
    try {
      await retryWindowChanged(
        async () => {
          calls += 1;
          throw original;
        },
        { sleep: async () => { throw new Error("片段不构成 WINDOW_CHANGED，不得重试"); } },
      );
    } catch (error) {
      thrown = error;
    }
    assert.equal(calls, 1, message + "：一次都不重试");
    assert.equal(thrown, original, message + "：必须原样上抛");
  }
  // host 侧 transportError 只在 .code 上给 WINDOW_CHANGED（message 不带 code 前缀）——必须照样重试。
  const coded = new Error("window moved or resized during capture; observe again");
  coded.code = "WINDOW_CHANGED";
  const delays = [];
  let calls = 0;
  const result = await retryWindowChanged(
    async () => {
      calls += 1;
      if (calls < 3) throw coded;
      return "observed";
    },
    { sleep: async (ms) => delays.push(ms) },
  );
  assert.equal(result, "observed", "code 命中时必须重试到成功");
  assert.equal(calls, 3, "code 命中：前两次瞬时失败后成功");
  assert.deepEqual(delays, [400, 400], "code 命中的间隔同样是 400ms");
  // code 侧同样只认完整 token：`WINDOW_MOVED` 含 `WINDOW` 片段但不是 WINDOW_CHANGED，不得重试。
  const wrongCode = new Error("window moved or resized during capture; observe again");
  wrongCode.code = "WINDOW_MOVED";
  let wrongCalls = 0;
  let wrongThrown;
  try {
    await retryWindowChanged(
      async () => {
        wrongCalls += 1;
        throw wrongCode;
      },
      { sleep: async () => { throw new Error("code 片段不构成 WINDOW_CHANGED，不得重试"); } },
    );
  } catch (error) {
    wrongThrown = error;
  }
  assert.equal(wrongCalls, 1, "code=WINDOW_MOVED：一次都不重试");
  assert.equal(wrongThrown, wrongCode, "code 片段命中也不得重试");
});

test("get_app_state 的瞬时 WINDOW_CHANGED：整次观察（窗口枚举 / 树 / 截图）重试后成功", async () => {
  const run = runProgramWithFakeCua(programs.stateProgram({ pid: 4321, mode: "full" }).code, {
    screenshotFailures: 1,
  });
  await run.pending;
  assert.equal(run.count("getScreenshot"), 2, "第一次截图瞬时失败、第二次成功");
  assert.equal(run.count("getWindows"), 2, "重试是整次重新观察：窗口矩形 / 树 / 截图必须来自同一次观察");
  assert.equal(run.count("getAccessibilityTree"), 2, "树也要跟着重读，不能拿旧树配新截图");
  assert.equal(run.outputs.length, 1, "只有成功的那次观察产出快照");
  const payload = JSON.parse(run.outputs[0][0]);
  assert.equal(payload.ok, true);
  assert.match(payload.tree, /AXStandardWindow/);
});

// 菜单栏宿主（MenuBarAgent）的唯一一扇窗是无 subrole 的 AXWindow（2026-12-30 真机读数，DSH 0.4.1-alpha.1）。
const MENU_BAR_TREE = [
  "AX scope=window offsets=UTF-16 bounds=global-points",
  '- [0] AXWindow id="MenuBarRevealShield" actions=["AXRaise"] bounds=[1600.0,390.0,1512.0,33.0]',
  '- AXMenuBar disabled expanded=false selected=false description="Menu Extras"',
  '  - [7] AXMenuBarItem subrole=AXMenuExtra = "Wed 12:41" description="Clock" id="com.apple.menuextra.clock" actions=["AXShowMenu","AXPress"] bounds=[1506.0,4.0,71.5,22.0]',
].join("\n");

test("get_app_state：系统界面进程只有一扇非标准窗（菜单栏宿主）时读这扇窗", async () => {
  const run = runProgramWithFakeCua(programs.stateProgram({ pid: 721, mode: "ax" }).code, {
    tree: MENU_BAR_TREE,
    appName: "MenuBarAgent",
  });
  await run.pending;
  const payload = JSON.parse(run.outputs[0][0]);
  assert.equal(payload.ok, true);
  assert.match(payload.tree, /com\.apple\.menuextra\.clock/);
});

test("菜单栏宿主的时钟项保留为独立节点：套件 pickMenuBarClock 能找到并按 index 点", () => {
  const win = { windowId: "18639", title: "", bounds: { x: 1600, y: 390, width: 1512, height: 33 } };
  const render = (appName) => renderSnapshot({ appName, pid: 721, window: win, tree: MENU_BAR_TREE, shot: null, snapshotId: "s", screenshotId: "x" });
  const clock = pickMenuBarClock(parseNodes(render("MenuBarAgent").text));
  assert.ok(clock, "系统界面进程的 AXMenuBarItem (Clock) 必须在 dump 里");
  assert.equal(clock.index, 7, "用能力侧真实 index（可寻址），不是合成 index");
  assert.equal(pickMenuBarClock(parseNodes(render("Lumir").text)), null, "应用自己的菜单栏子项照旧折叠");
});

test("get_app_state 零窗口：系统界面进程（driver 判名后传 systemUiName）报空树；其余进程照旧报错", async () => {
  const zero = (systemUiName) => {
    const app = { getWindows: async () => [], getWindow: async () => { throw new Error("不该读窗"); } };
    const outputs = [];
    const code = programs.stateProgram({ pid: 768, mode: "ax", systemUiName }).code;
    const pending = vm.runInNewContext("(async () => {\n" + code + "\n})()", {
      cua: { getApp: async () => app, listApps: async () => [] },
      inspect: (...a) => outputs.push(a),
      setTimeout: (fn) => setImmediate(fn),
    });
    return { pending, outputs };
  };
  const ok = zero("NotificationCenter");
  await ok.pending;
  const payload = JSON.parse(ok.outputs[0][0]);
  assert.equal(payload.ok, true);
  const rendered = renderSnapshot({ ...payload, shot: null, snapshotId: "s", screenshotId: "x" }).text;
  assert.equal(parseNodes(rendered).length, 0, "空树：套件轮询读到 0 个节点、继续等");
  assert.match(rendered, /^- windowless: true$/m, "零窗口要在快照里如实标出（读不到 ≠ 没有）");
  await assert.rejects(zero(null).pending, /没有可枚举的窗口/);
});

test("systemUiNameOf：按完整可执行路径认系统界面进程（与转接闸口同一份清单），同名异路径不认", () => {
  const ps = (exe) => () => exe + "\n";
  assert.equal(systemUiNameOf(768, ps("/System/Library/CoreServices/NotificationCenter.app/Contents/MacOS/NotificationCenter")), "NotificationCenter");
  assert.equal(systemUiNameOf(721, ps("/System/Library/CoreServices/MenuBarAgent.app/Contents/MacOS/MenuBarAgent")), "MenuBarAgent");
  assert.equal(systemUiNameOf(1, ps("/tmp/NotificationCenter")), null, "只看文件名会被同名进程冒充");
  assert.equal(systemUiNameOf(1, ps("/Applications/Lumir.app/Contents/MacOS/lumir")), null);
  assert.equal(systemUiNameOf(1, () => { throw new Error("no such pid"); }), null);
});

test("get_app_state：Lumir 或其他进程只剩一扇非标准窗时照旧报错（不拿辅助窗冒充主窗）", async () => {
  for (const appName of ["Lumir", "Finder", ""]) {
    const run = runProgramWithFakeCua(programs.stateProgram({ pid: 4321, mode: "ax" }).code, { tree: MENU_BAR_TREE, appName });
    await assert.rejects(run.pending, /没有 AXStandardWindow 主窗/, `appName=${JSON.stringify(appName)}`);
  }
});

test("坐标点击：截图瞬时 WINDOW_CHANGED 重试，输入 click 只投递一次（不重放）", async () => {
  const run = runProgramWithFakeCua(
    programs.clickProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 1024, y: 683 } }).code,
    { screenshotFailures: 2 },
  );
  await run.pending;
  assert.equal(run.count("getScreenshot"), 3, "两次瞬时失败 + 一次成功");
  assert.equal(run.count("getWindows"), 3, "每次重试都用最新的窗口矩形重新换算落点");
  assert.equal(run.count("click:point"), 1, "截图重试不得重放输入 click（重放就是第二次点击）");
  const payload = JSON.parse(run.outputs[0][0]);
  assert.equal(payload.ok, true);
  assert.equal(payload.path, "pointer");
});

// 每个输入调用点各一条行为用例：该输入抛 WINDOW_CHANGED 时，驱动必须原样失败、且只调用一次。
// 逐点覆盖的原因见评审 P2-1：此前只有坐标 win.click 一条；把其余任一调用点包进 retryWindowChanged
// 后套件仍全绿，这条「输入绝不重放」的硬约束在 10 个点上没有机器防线。
const INPUT_NO_REPLAY_CASES = [
  {
    label: "press_key 的 app.pressKey",
    call: "pressKey:escape",
    program: () => programs.pressKeyProgram({ pid: 4321, key: "escape", modifiers: [] }),
  },
  {
    label: "click 索引路径的 win.invoke",
    call: "invoke",
    program: () => programs.clickProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "10" }),
  },
  {
    label: "click 索引路径的指针兜底 win.click(elementId)（invoke 无默认动作）",
    call: "click:element",
    options: { invokeDispatched: false },
    program: () => programs.clickProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "10" }),
  },
  {
    label: "click 索引路径的 win.click(elementId)（count: 2）",
    call: "click:element",
    program: () => programs.clickProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "10", count: 2 }),
  },
  {
    label: "click 坐标路径的 win.click([px,py])",
    call: "click:point",
    program: () => programs.clickProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 100, y: 200 } }),
  },
  {
    label: "type_text 索引路径的聚焦点击",
    call: "click:element",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "7", text: "hi" }),
  },
  {
    label: "type_text 坐标路径的聚焦点击",
    call: "click:point",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 100, y: 200 }, text: "hi" }),
  },
  {
    label: "type_text clear 的 ⌘A",
    call: "pressKey:a",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, text: "hi", clear: true }),
  },
  {
    label: "type_text clear 的 Backspace",
    call: "pressKey:backspace",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, text: "hi", clear: true }),
  },
  {
    label: "type_text submit 的 Return",
    call: "pressKey:return",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, text: "hi", submit: true }),
  },
  {
    label: "type_text 的 app.typeText",
    call: "typeText",
    program: () => programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, text: "hi" }),
  },
  {
    label: "set_value 的 win.setValue",
    call: "setValue",
    program: () => programs.setValueProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "9", value: "x" }),
  },
  {
    label: "scroll 的 win.scroll",
    call: "scroll",
    program: () => programs.scrollProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 100, y: 200 }, dy: -1 }),
  },
  {
    label: "perform_secondary_action 的 win.performAction",
    call: "performAction",
    program: () => programs.performActionProgram({ pid: 4321, windowId: WINDOW.windowId, elementId: "0", action: "AXRaise" }),
  },
];

for (const testCase of INPUT_NO_REPLAY_CASES) {
  test("输入不重放：" + testCase.label + " 抛 WINDOW_CHANGED 时原样失败且只调用一次", async () => {
    const run = runProgramWithFakeCua(testCase.program().code, {
      ...(testCase.options ?? {}),
      inputFailures: { [testCase.call]: 1 },
    });
    await assert.rejects(run.pending, /WINDOW_CHANGED/, testCase.label + " 必须把 WINDOW_CHANGED 原样抛出");
    assert.equal(run.count(testCase.call), 1, testCase.label + " 只允许调用一次——重试会变成第二次输入");
  });
}

test("scroll / type_text 的坐标形态：投递前截图重试，输入各只投递一次", async () => {
  const scroll = runProgramWithFakeCua(
    programs.scrollProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 100, y: 200 }, dy: -2 }).code,
    { screenshotFailures: 1 },
  );
  await scroll.pending;
  assert.equal(scroll.count("getScreenshot"), 2);
  assert.equal(scroll.count("scroll"), 1, "scroll 是输入，不得重放");
  const typed = runProgramWithFakeCua(
    programs.typeTextProgram({ pid: 4321, windowId: WINDOW.windowId, globalPoint: { x: 100, y: 200 }, text: "hi" }).code,
    { screenshotFailures: 1 },
  );
  await typed.pending;
  assert.equal(typed.count("getScreenshot"), 2);
  assert.equal(typed.count("click:point"), 1, "type_text 的聚焦点击只投一次");
});

// 只运行参数和目录装配。拦截客户端构造，另把可执行路径钉到不存在的测试文件。
test("独立验收启动：不覆盖已有配置、不写个人 home，失败只清理自建目录", async t => {
  const fs = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "driver-home-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = fileURLToPath(new URL("./bin.mjs", import.meta.url));
  const client = new URL("./dsh-client.mjs", import.meta.url).href;
  const fake = [
    `import { DshClient } from ${JSON.stringify(client)};`,
    `import { readdirSync } from "node:fs";`,
    `DshClient.start = async ({env, args}) => {`,
    `  console.log(JSON.stringify({args,home:env.DSH_HOME,files:readdirSync(env.DSH_HOME),workspace:env.DSH_CUA_WORKSPACE}));`,
    `  if (env.TEST_OK === "1") return { stop: async () => {} };`,
    `  throw Error("FAKE_INITIALIZE_ONLY");`,
    `};`,
  ].join("\n");
  function run(extra = {}) {
    const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(fake), bin, "mcp"], {
      cwd: root, timeout: 6000, encoding: "utf8",
      env: { HOME: root, TMPDIR: root, PATH: "", LUMIR_DSH_BIN: join(root, "no-such-bin"), ...extra },
    });
    assert.ifError(result.error);
    assert.equal(result.status, extra.TEST_OK === "1" ? 0 : 2, result.stderr);
    return result;
  }
  const existing = join(root, "existing");
  const manifest = join(existing, "profiles", "cua-mcp", "package.json");
  fs.mkdirSync(join(existing, "profiles", "cua-mcp"), { recursive: true });
  const marker = JSON.stringify({ name: "synthetic-only" });
  fs.writeFileSync(manifest, marker);
  const link = join(root, "alias");
  const empty = join(root, "empty");
  fs.mkdirSync(empty);
  fs.symlinkSync(empty, link, "dir");
  for (const home of [existing, join(root, ".dsh"), join(root, ".dsh", "child"), link, "relative", ""]) {
    const bad = run({ LUMIR_DSH_HOME: home });
    assert.equal(fs.readFileSync(manifest, "utf8"), marker);
    assert.match(bad.stderr, /LUMIR_DSH_HOME/);
    assert.equal(bad.stdout, "", "拒绝发生在客户端启动前");
  }
  assert.equal(fs.existsSync(join(root, ".dsh")), false);
  const ws = join(root, "ws");
  for (const home of [undefined, empty, join(root, "new-home")]) {
    const trial = run(home ? { LUMIR_DSH_HOME: home, LUMIR_DSH_WORKSPACE: ws } : {});
    assert.match(trial.stderr, /FAKE_INITIALIZE_ONLY/);
    const got = JSON.parse(trial.stdout);
    assert.deepEqual(got.args, ["--profile", "cua-mcp"]);
    assert.deepEqual(got.files, [], "独立驱动不再自写模板");
    if (home) { assert.equal(got.home, home); assert.equal(got.workspace, ws); }
    assert.equal(fs.existsSync(got.home), !!home);
    assert.equal(fs.existsSync(got.workspace), !!home);
  }
  const normal = JSON.parse(run({ TEST_OK: "1" }).stdout);
  assert.equal(fs.existsSync(normal.home), false);
  assert.equal(fs.existsSync(normal.workspace), false);
  const conflict = run({ LUMIR_DSH_HOME: join(root, "nonexistent-parent", "home") });
  assert.equal(conflict.stdout, "");
  assert.equal(fs.existsSync(join(root, "nonexistent-parent")), false);
  assert.deepEqual(fs.readdirSync(root).sort(), ["alias", "empty", "existing", "new-home", "ws"]);
});
