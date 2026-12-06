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

import { parseNodes, coordsSpace, windowBounds, nodeName, findNode } from "../../lib/ax.mjs";
import { snapshotBody } from "../../lib/drive.mjs";
import { screenshotSize } from "../../lib/execute.mjs";
import { SYNTHETIC_INDEX_BASE, parseDshTree, renderSnapshot } from "./ax-render.mjs";
import { TOOL_NAMES, convertImageToJpeg, createDriver } from "./driver.mjs";
import { mapChord } from "./keys.mjs";
import * as programs from "./programs.mjs";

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

test("键名映射：chord 串 → 能力侧主键 + 修饰键数组（别名 minus / equals / plus 显式映射）", () => {
  assert.deepEqual(mapChord("cmd+minus"), { key: "-", modifiers: ["cmd"] });
  assert.deepEqual(mapChord("cmd+equals"), { key: "=", modifiers: ["cmd"] });
  assert.deepEqual(mapChord("ctrl+shift+n"), { key: "n", modifiers: ["ctrl", "shift"] });
  assert.deepEqual(mapChord("ctrl-shift-n"), { key: "n", modifiers: ["ctrl", "shift"] });
  assert.deepEqual(mapChord("alt+g"), { key: "g", modifiers: ["option"] });
  assert.deepEqual(mapChord("space"), { key: "space", modifiers: [] });
  assert.deepEqual(mapChord("-"), { key: "-", modifiers: [] });
  assert.deepEqual(mapChord("Down"), { key: "Down", modifiers: [] });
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

test("type_text：index 先点焦点，clear 合成 ⌘A+Backspace，submit 合成 Return", async () => {
  const { driver, calls } = driverWith(async (program, opts, n) => {
    if (n === 1) return { texts: [JSON.stringify(statePayload("ax"))], images: [] };
    return { texts: [JSON.stringify({ ok: true, clear: true, submit: true, result: { dispatched: true } })], images: [] };
  });
  await driver.callTool("get_app_state", { pid: 4321, mode: "ax" });
  const result = await driver.callTool("type_text", { pid: 4321, text: "hi", index: 7, clear: true, submit: true });
  const code = calls[1].program.code;
  assert.match(code, /win\.click\("7"/, "带 index 时先做一次真实点击建立焦点");
  assert.match(code, /app\.pressKey\("a", \["cmd"\]\)/);
  assert.match(code, /app\.pressKey\("backspace"\)/);
  assert.match(code, /app\.typeText\("hi"\)/);
  assert.match(code, /app\.pressKey\("return"\)/);
  assert.equal(jsonOf(result).ok, true);
  // 反向必红：不写 clear 就不该出现 ⌘A（判据钉的是「按参数合成」，不是恒真）。
  const plain = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  assert.ok(!/pressKey\("a"/.test(plain.code), "没写 clear 的程序里不得出现 ⌘A");
  assert.ok(!/pressKey\("return"\)/.test(plain.code), "没写 submit 的程序里不得出现 Return");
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

test("坐标点击先 activate 再点：这条通道的语义是真实鼠标点击，缺省进程定向投递会拿不到 DOM 焦点", () => {
  const click = programs.clickProgram({ pid: 1, windowId: "9", globalPoint: { x: 100, y: 200 } });
  assert.match(click.code, /await app\.activate\(\);[\s\S]*win\.click\(\[px, py\]/, "坐标点击前必须显式激活目标 app");
  const typed = programs.typeTextProgram({ pid: 1, windowId: "9", globalPoint: { x: 100, y: 200 }, text: "x" });
  assert.match(typed.code, /await app\.activate\(\);[\s\S]*win\.click\(\[px, py\]/, "type_text 的坐标落点同样先激活");
  // 系统指针这条路在本机走不通（能力侧报 FOREGROUND_REQUIRED: Pointer input requires foreground PID 1），
  // 因此 MUST NOT 引入 useSystemInput——它会把一次点击变成硬失败。
  assert.ok(!/useSystemInput/.test(click.code), "不得引入 useSystemInput（实测被能力侧拒绝）");
  // 索引路径不受影响：左键单次仍是默认动作（invoke），与套件既有 AXPress 语义一致。
  const byIndex = programs.clickProgram({ pid: 1, windowId: "9", elementId: "12" });
  assert.match(byIndex.code, /win\.invoke\("12"\)/);
  assert.ok(!/useSystemInput/.test(byIndex.code), "索引路径不引入系统指针");
  // 反向必红：去掉 activate 就退回「裸进程定向点击」——2026-12-06 实测焦点拿不到（场景 42 连续 4 次判红）。
  const without = click.code.replace("await app.activate();\n", "");
  assert.notEqual(without, click.code, "反向用例必须真的改动了程序");
  assert.ok(
    !/await app\.activate\(\);[\s\S]*win\.click\(\[px, py\]/.test(without),
    "去掉 activate 后判据即不成立——这条断言靠它才有区分度",
  );
});

// --------------------------------------------------------------------------
// 独立评审 P1-1（2026-12-07 返修）：type_text 三条分支统一 activate + 落地自验
// --------------------------------------------------------------------------

test("type_text 三条分支都在 typeText 之前 activate（最常用的无 index / 无坐标形态原先既不点也不激活）", () => {
  const branches = [
    ["无 index / 无坐标（最常用）", programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" })],
    ["index", programs.typeTextProgram({ pid: 1, windowId: "9", elementId: "7", text: "hi" })],
    ["坐标", programs.typeTextProgram({ pid: 1, windowId: "9", globalPoint: { x: 10, y: 20 }, text: "hi" })],
  ];
  for (const [name, prog] of branches) {
    const activateAt = prog.code.indexOf("await app.activate();");
    const typeAt = prog.code.indexOf("app.typeText(");
    assert.ok(activateAt >= 0, name + "：缺 activate");
    assert.ok(activateAt < typeAt, name + "：activate 必须在 typeText 之前");
  }
  // 反向必红：把 activate 去掉，判据必须不成立。
  const without = branches[0][1].code.replace("await app.activate();\n", "");
  assert.notEqual(without, branches[0][1].code, "反向用例必须真的改动了程序");
  assert.ok(without.indexOf("await app.activate();") < 0, "去掉后判据即不成立");
});

test("type_text 落地自验：注入前后比对目标控件 value，纹丝不动回 ok:false（纪律 ③）", () => {
  const prog = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  assert.match(prog.code, /const beforeTree = await readTree\(win\)/, "注入前必须读一次树");
  assert.match(prog.code, /const afterTree = await readTree\(win\)/, "注入后必须再读一次");
  assert.match(prog.code, /const landed = before !== after/, "ok 必须由前后差决定——能力侧只自报 dispatched，不验就是假绿");
  assert.match(prog.code, /ok: landed/, "ok 必须绑到 landed，不是绑到 res.dispatched");
  assert.match(prog.code, /const before = targetValue\(beforeTree\)/, "指纹取目标控件的 value（给了 elementId 就比那个元素，否则比 focused 节点）");
  // 取 before 的时机：点击与 clear 之后、typeText 之前——否则 clear 会把「没注入」伪装成「有变化」。
  const clearAt = prog.code.indexOf('app.pressKey("backspace")');
  const beforeAt = prog.code.indexOf("const beforeTree");
  const typeAt = prog.code.indexOf("app.typeText(");
  assert.ok(beforeAt > 0 && beforeAt < typeAt, "before 必须在 typeText 之前");
  const clearProg = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi", clear: true });
  assert.ok(clearProg.code.indexOf('app.pressKey("backspace")') < clearProg.code.indexOf("const beforeTree"), "clear 必须在取 before 之前");
  assert.ok(clearAt === -1 || beforeAt > 0);
  // 反向必红：把自验拿掉（恒 ok:true）必须被拦下。
  const tampered = prog.code.replace("const landed = before !== after;", "const landed = true;");
  assert.notEqual(tampered, prog.code);
  assert.ok(!/const landed = before !== after/.test(tampered), "自验被拿掉的程序不再含这条判据——测试因此会红");
});

test("type_text 落地自验的判据形状：目标控件定位（elementId / focused）与整树指纹兜底", () => {
  const byIndex = programs.typeTextProgram({ pid: 1, windowId: "9", elementId: "7", text: "hi" });
  assert.match(byIndex.code, /const wanted = "7"/, "给了 index 就比那个元素");
  const plain = programs.typeTextProgram({ pid: 1, windowId: "9", text: "hi" });
  assert.match(plain.code, /const wanted = null/, "没给 index 就比 focused 节点");
  assert.match(plain.code, /focused\\b/, "focused 节点的定位判据要在程序里");
  assert.match(plain.code, /targetValue\(beforeTree\) \?\? treeFingerprint\(beforeTree\)/, "定位不到时退回整树 role|value 指纹，不静默当成功");
});
