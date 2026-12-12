// 可激活元素登记表的对账单测（change add-activatable-registry-gate-dec11，ADR 0010 第 6 条「注册表层」）。
//
// 登记表本体在 tests/unit/activatable-registry.ts（与视觉普查场景共读，见该文件头）。这里做四件事：
//   ① 静态扫描 src/style.css、src/harness-panel.css（CSS）与 src/preview/*.ts（CodeMirror 主题对象，样式
//      落点 src/preview/theme.ts）里「内容类名前缀」下声明了 cursor: pointer | zoom-in 的选择器，
//      与登记表**双向对账**：扫到却没登记 = 漏登（新面 / 新元素没声明），登记却扫不到 = 僵尸条目；
//   ② 字段校验：词表、七种手势齐全、测试指针存在、每个面至少有一条声明（空声明也算）、手势与外观的一致性
//      （带手形 ⇔ 点了会动作：ADR 0010 第 1 条「外观如实」的机器化）；
//   ③ 旁路防线：src/**/*.ts 里不得用脚本给元素写 cursor（style.cursor = / setProperty("cursor")），否则静态扫描失明；
//   ④ 文件末尾为每条判据各造一个必须判红的反向输入（REVIEW.md「断言等价于子串」条的防线）。
//
// 照 tests/unit/replace-widget-registry.test.ts 与 tests/unit/scrollbar-registry.test.ts 的双向对账先例。
// 运行时层（点了到底有没有动作）是 tests/visual/scenes/activatable-census.spec.ts。

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { parseCss } from "./css-rules.ts";
import {
  CONTENT_PREFIXES,
  CONTROLS,
  FACES,
  FACE_IDS,
  GESTURES,
  HAND_CURSORS,
  HOVERS,
  OUTCOMES,
  REGISTRY,
} from "./activatable-registry.ts";
import type { ElementEntry, FaceId, RegistryEntry } from "./activatable-registry.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CSS_FILES = ["src/style.css", "src/harness-panel.css"];
const TS_DIR = "src/preview";

const textOf = (rel: string): string => readFileSync(path.join(root, rel), "utf8");

// ---------------------------------------------------------------------------
// 扫描层
// ---------------------------------------------------------------------------

interface Scanned {
  selector: string;
  file: string;
}

const normalize = (selector: string): string => selector.replace(/\s+/g, " ").trim();

/** 选择器里是否有类名以内容前缀开头（`.cm-lp-wikilink`、`.lumir-table-fs-snapshot img[…]` 都算）。 */
function inContentScope(selector: string): boolean {
  for (const match of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
    if (CONTENT_PREFIXES.some((prefix) => match[1].startsWith(prefix))) return true;
  }
  return false;
}

function scanCss(text: string, file: string): Scanned[] {
  const out: Scanned[] = [];
  for (const rule of parseCss(text, file)) {
    const hand = rule.decls.some((decl) => decl.prop === "cursor" && HAND_CURSORS.includes(decl.value.replace(/\s*!important$/, "")));
    if (!hand) continue;
    for (const selector of rule.selectors) {
      if (inContentScope(selector)) out.push({ selector: normalize(selector), file });
    }
  }
  return out;
}

/** CodeMirror 主题对象：`{ ".cm-lp-link": { cursor: "pointer" } }` 形态。键不是静态字符串（计算键 / 带替换的模板）
 *  而值里有手形时无法对账，记为 problem 判红，而不是静默漏扫。 */
function scanTs(text: string, file: string): { scanned: Scanned[]; problems: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  const isHandLiteral = (node: ts.Expression): boolean => ts.isStringLiteralLike(node) && HAND_CURSORS.includes(node.text);
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.initializer)) {
      const hasHand = node.initializer.properties.some(
        (prop) =>
          ts.isPropertyAssignment(prop) &&
          ((ts.isIdentifier(prop.name) && prop.name.text === "cursor") || (ts.isStringLiteralLike(prop.name) && prop.name.text === "cursor")) &&
          isHandLiteral(prop.initializer),
      );
      if (hasHand) {
        const key = node.name;
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        if (ts.isStringLiteralLike(key) || ts.isIdentifier(key)) {
          if (inContentScope(key.text)) scanned.push({ selector: normalize(key.text), file });
        } else if (ts.isComputedPropertyName(key) && ts.isNoSubstitutionTemplateLiteral(key.expression)) {
          if (inContentScope(key.expression.text)) scanned.push({ selector: normalize(key.expression.text), file });
        } else {
          problems.push(file + ":" + line + " cursor 手形规则的选择器键不是静态字符串（计算键 / 带替换的模板），静态扫描无法对账");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { scanned, problems };
}

function listTs(dir: string): string[] {
  return readdirSync(path.join(root, dir))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => dir + "/" + name)
    .sort();
}

function scanRepo(): { scanned: Scanned[]; problems: string[] } {
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  for (const file of CSS_FILES) scanned.push(...scanCss(textOf(file), file));
  for (const file of listTs(TS_DIR)) {
    const text = textOf(file);
    if (!/cursor/.test(text)) continue;
    const result = scanTs(text, file);
    scanned.push(...result.scanned);
    problems.push(...result.problems);
  }
  return { scanned, problems };
}

/** 旁路：脚本直接给元素写 cursor（`el.style.cursor = "pointer"` / `style.setProperty("cursor", …)`）不经样式表，
 *  静态扫描看不见——一律判红，要求改成样式规则。 */
function inlineCursorWrites(text: string, file: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const at = (node: ts.Node): string => file + ":" + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "cursor" &&
      ts.isPropertyAccessExpression(node.left.expression) &&
      node.left.expression.name.text === "style"
    ) {
      hits.push(at(node) + " style.cursor 赋值");
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "setProperty" &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text === "cursor"
    ) {
      hits.push(at(node) + " style.setProperty(\"cursor\")");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = dir + "/" + name;
    if (statSync(path.join(root, rel)).isDirectory()) {
      if (name !== "bindings") out.push(...walkTs(rel));
    } else if (name.endsWith(".ts")) out.push(rel);
  }
  return out.sort();
}

// ---------------------------------------------------------------------------
// 对账与字段校验（参数化：反向输入直接喂变异体）
// ---------------------------------------------------------------------------

const isElement = (entry: RegistryEntry): entry is ElementEntry => entry.kind === "element";

function reconcile(scanned: readonly Scanned[], registry: readonly RegistryEntry[], controls: readonly { selector: string }[]): string[] {
  const errors: string[] = [];
  const registered = new Set<string>();
  for (const entry of registry) if (isElement(entry)) for (const rule of entry.cursorRules) registered.add(normalize(rule));
  const controlSet = new Set(controls.map((c) => normalize(c.selector)));
  const found = new Set(scanned.map((s) => s.selector));
  for (const s of scanned) {
    if (!registered.has(s.selector) && !controlSet.has(s.selector)) {
      errors.push("漏登：" + s.file + " 里的手形选择器 " + s.selector + " 没有登记（新增会呈现可激活元素的面 MUST 先登记：REGISTRY 的 cursorRules，或 CONTROLS 里的控件豁免）");
    }
  }
  for (const rule of registered) {
    if (!found.has(rule)) errors.push("僵尸登记：cursorRules 里的 " + rule + " 在 " + CSS_FILES.join(" / ") + " 与 " + TS_DIR + "/*.ts 里已找不到带手形的规则");
  }
  for (const control of controlSet) {
    if (!found.has(control)) errors.push("僵尸控件豁免：CONTROLS 里的 " + control + " 已找不到带手形的规则");
    if (registered.has(control)) errors.push("同一选择器既登记为内容元素又列为控件：" + control);
  }
  return errors;
}

const activating = (outcome: string): boolean => outcome !== "不激活" && outcome !== "进入编辑";

function entryProblems(registry: readonly RegistryEntry[], pointerExists: (pointer: string) => boolean): string[] {
  const errors: string[] = [];
  const faces = new Set<string>(FACE_IDS);
  const byFace = new Map<string, RegistryEntry[]>();
  const seen = new Set<string>();
  for (const entry of registry) {
    if (!faces.has(entry.face)) {
      errors.push("登记的面不在受控词表里：" + entry.face);
      continue;
    }
    byFace.set(entry.face, [...(byFace.get(entry.face) ?? []), entry]);
    const tag = entry.face + (isElement(entry) ? " · " + entry.element : " · (空声明)");
    if (entry.tests.length === 0) errors.push(tag + "：缺少测试指针");
    for (const pointer of entry.tests) {
      if (!pointerExists(pointer)) errors.push(tag + "：测试指针不存在 " + pointer);
    }
    if (!isElement(entry)) {
      if (entry.reason.trim() === "") errors.push(tag + "：空声明没有写理由");
      continue;
    }
    if (entry.selector.trim() === "") errors.push(tag + "：缺少元素选择器");
    const key = entry.face + "|" + entry.selector + "|" + (entry.probeText ?? "");
    if (seen.has(key)) errors.push(tag + "：同一面里选择器 + 探针文本重复登记 " + key);
    seen.add(key);
    for (const gesture of GESTURES) {
      const outcome = entry.gestures[gesture] as string | undefined;
      if (outcome === undefined) errors.push(tag + "：缺少手势 " + gesture + " 的声明");
      else if (!(OUTCOMES as readonly string[]).includes(outcome)) errors.push(tag + "：手势 " + gesture + " 的取值不在词表内：" + outcome);
    }
    for (const state of ["plain", "cmd", "ctrl"] as const) {
      const hover = entry.hover[state] as string;
      if (!(HOVERS as readonly string[]).includes(hover)) errors.push(tag + "：hover(" + state + ") 的取值不在词表内：" + hover);
    }
    if (entry.dblClick !== undefined && !(OUTCOMES as readonly string[]).includes(entry.dblClick as string)) {
      errors.push(tag + "：dblClick 的取值不在词表内：" + entry.dblClick);
    }
    if (entry.dblClick !== undefined && !entry.editFirst) errors.push(tag + "：只有编辑优先的类别可以声明替代手势 dblClick");
    if (entry.editFirst && entry.dblClick === undefined) errors.push(tag + "：编辑优先的类别 MUST 声明替代手势（主动作移到哪个手势）");
    // 外观如实（ADR 0010 第 1 条）：某修饰状态下显示手形 ⇔ 同状态的点击会动作。
    const pairs: Array<[keyof ElementEntry["hover"], keyof ElementEntry["gestures"]]> = [
      ["plain", "click"],
      ["cmd", "cmdClick"],
      ["ctrl", "ctrlClick"],
    ];
    for (const [state, gesture] of pairs) {
      const hand = entry.hover[state] !== "非手形";
      if (hand && !activating(entry.gestures[gesture])) {
        errors.push(tag + "：hover(" + state + ") 声明了手形，但 " + gesture + " 声明「" + entry.gestures[gesture] + "」——有手形却点不动");
      }
      if (!hand && activating(entry.gestures[gesture])) {
        errors.push(tag + "：" + gesture + " 声明「" + entry.gestures[gesture] + "」会动作，但 hover(" + state + ") 声明没有手形——可点却没有承诺");
      }
    }
    // 手势表一致性（ADR 0010 第 3 条）：⌃-点击与拖拽让回系统 / 原生选区，MUST NOT 激活；⌥⏎ 只对 ↗︎ 类（值为弹出链接菜单）有定义，
    // 其余类别不消费。登记不得把违反手势表的实况声明为合规——产品与声明不符时改产品，不改声明（fix-activatable-deviations-dec12）。
    for (const gesture of ["ctrlClick", "drag"] as const) {
      if (entry.gestures[gesture] !== "不激活") errors.push(tag + "：" + gesture + " 声明「" + entry.gestures[gesture] + "」，违反手势表（MUST 为「不激活」）");
    }
    if (entry.gestures.altEnter !== "不激活" && entry.gestures.altEnter !== "弹出链接菜单") {
      errors.push(tag + "：altEnter 声明「" + entry.gestures.altEnter + "」，违反手势表（只有 ↗︎ 类的链接菜单，其余 MUST 为「不激活」）");
    }
    const shouldHaveRules = entry.hover.plain !== "非手形" || entry.hover.cmd !== "非手形";
    if (shouldHaveRules && entry.cursorRules.length === 0) errors.push(tag + "：声明了手形但 cursorRules 为空（给手形的样式规则没有登记）");
    if (!shouldHaveRules && entry.cursorRules.length > 0) errors.push(tag + "：声明无手形，却登记了 cursorRules " + entry.cursorRules.join(", "));
  }
  for (const face of FACE_IDS) {
    const entries = byFace.get(face) ?? [];
    if (entries.length === 0) {
      errors.push("面 " + face + " 没有任何声明（「本面没有可激活元素」也要登记一条空声明，省略不是合法声明）");
      continue;
    }
    const empties = entries.filter((e) => e.kind === "empty").length;
    if (empties > 1) errors.push("面 " + face + " 有多条空声明");
    if (empties === 1 && entries.length > 1) errors.push("面 " + face + " 既有空声明又有元素类别登记，自相矛盾");
  }
  return errors;
}

const realPointerExists = (pointer: string): boolean => existsSync(path.join(root, pointer));

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

test("静态扫描非空：三份样式源里确有内容前缀下的手形选择器（扫描器失明时判据形同没有）", () => {
  const { scanned, problems } = scanRepo();
  assert.deepEqual(problems, [], "扫描器发现无法静态识别的手形规则：\n" + problems.join("\n"));
  const selectors = scanned.map((s) => s.selector);
  for (const expected of [".cm-lp-wikilink", ".cm-lp-link", ".lumir-hp-link", ".lumir-hp-pathlink", ".lumir-hp-qcard", ".lumir-table-fs-snapshot img[data-lumir-act]"]) {
    assert.ok(selectors.includes(expected), "扫描器没有扫到已知的手形选择器 " + expected);
  }
});

test("双向对账：每个内容前缀下的手形选择器都有登记，每条登记的样式规则都真实存在", () => {
  const { scanned } = scanRepo();
  const errors = reconcile(scanned, REGISTRY, CONTROLS);
  assert.deepEqual(errors, [], "登记表与样式源对账失败（登记表：tests/unit/activatable-registry.ts 的 REGISTRY / CONTROLS）：\n" + errors.join("\n"));
});

test("字段：词表、七种手势齐全、测试指针存在、每个面都有声明、外观与手势一致", () => {
  const errors = entryProblems(REGISTRY, realPointerExists);
  assert.deepEqual(errors, [], "登记表字段不合格：\n" + errors.join("\n"));
});

test("面表：每个面有名字与内容根，登记过的面都在面表里", () => {
  for (const face of FACE_IDS) {
    const info = FACES[face as FaceId];
    assert.ok(info !== undefined && info.label !== "" && info.contentRoot !== "", "面 " + face + " 缺少 FACES 条目");
  }
  assert.equal(new Set(FACE_IDS).size, FACE_IDS.length, "FACE_IDS 有重复");
  assert.equal(FACE_IDS.length, 10, "初始登记覆盖十个面");
});

test("控件豁免表：每条写了理由", () => {
  for (const control of CONTROLS) assert.ok(control.reason.trim() !== "", control.selector + " 没有写理由");
});

test("旁路防线：src 里没有脚本给元素直接写 cursor（会绕开静态扫描）", () => {
  const hits: string[] = [];
  for (const file of walkTs("src")) {
    const text = textOf(file);
    if (!/cursor/.test(text)) continue;
    hits.push(...inlineCursorWrites(text, file));
  }
  assert.deepEqual(hits, [], "发现脚本直接写 cursor：改成样式规则（让静态扫描看得见）：\n" + hits.join("\n"));
});

// ---------------------------------------------------------------------------
// 反向输入：每条判据先造一个必须判红的输入
// ---------------------------------------------------------------------------

const sampleElement = (overrides: Partial<ElementEntry> = {}): ElementEntry => ({
  kind: "element",
  face: "editor-body",
  element: "探针",
  selector: ".cm-lp-probe",
  cursorRules: [".cm-lp-probe"],
  gestures: {
    click: "跟随当前标签",
    cmdClick: "新标签",
    cmdEnter: "新标签",
    enter: "不激活",
    altEnter: "不激活",
    ctrlClick: "不激活",
    drag: "不激活",
  },
  hover: { plain: "pointer", cmd: "pointer", ctrl: "非手形" },
  editFirst: false,
  tests: ["tests/unit/activatable-registry.ts"],
  note: "探针",
  ...overrides,
});

/** 给 entryProblems 一份「每个面都有声明」的底座，反向输入只在它上面改一处。 */
function fullRegistryWith(extra: RegistryEntry[], drop: (entry: RegistryEntry) => boolean = () => false): RegistryEntry[] {
  return [...REGISTRY.filter((entry) => !drop(entry)), ...extra];
}

test("反向输入：新增一个带手形的样式规则却没登记 → 漏登判红（CSS 与 CodeMirror 主题两路）", () => {
  const css = scanCss(".lumir-hp-qc-newthing { cursor: pointer; }\n.lumir-hp-other { color: red; }\n.settings-row { cursor: pointer; }", "src/probe.css");
  assert.deepEqual(css.map((s) => s.selector), [".lumir-hp-qc-newthing"], "CSS 扫描没有认出内容前缀下的新手形规则（或误收了 UI 控件）");
  assert.equal(reconcile(css, REGISTRY, CONTROLS).filter((e) => e.startsWith("漏登")).length, 1, "漏登的 CSS 手形规则没有判红");
  const theme = scanTs('const t = { ".cm-lp-new-widget": { cursor: "zoom-in" }, ".cm-lp-plain": { cursor: "text" } };', "src/preview/probe.ts");
  assert.deepEqual(theme.scanned.map((s) => s.selector), [".cm-lp-new-widget"]);
  assert.equal(reconcile(theme.scanned, REGISTRY, CONTROLS).filter((e) => e.startsWith("漏登")).length, 1, "漏登的主题手形规则没有判红");
  const computed = scanTs('const k = "x"; const t = { [k + ".cm-lp-y"]: { cursor: "pointer" } };', "src/preview/probe.ts");
  assert.equal(computed.problems.length, 1, "无法静态识别的手形规则键没有判红");
});

test("反向输入：登记的样式规则在源码里已不存在 → 僵尸判红", () => {
  const { scanned } = scanRepo();
  const zombie = fullRegistryWith([sampleElement({ cursorRules: [".cm-lp-removed-widget"] })]);
  assert.equal(reconcile(scanned, zombie, CONTROLS).filter((e) => e.startsWith("僵尸登记")).length, 1, "僵尸登记没有判红");
  const staleControl = reconcile(scanned, REGISTRY, [...CONTROLS, { selector: ".lumir-hp-qc-gone" }]);
  assert.equal(staleControl.filter((e) => e.startsWith("僵尸控件豁免")).length, 1, "僵尸控件豁免没有判红");
});

test("反向输入：删掉一条登记 → 它负责的手形规则变成漏登", () => {
  const { scanned } = scanRepo();
  const dropped = REGISTRY.filter((entry) => !(entry.kind === "element" && entry.cursorRules.includes(".lumir-hp-pathlink")));
  assert.ok(dropped.length < REGISTRY.length);
  assert.ok(reconcile(scanned, dropped, CONTROLS).some((e) => e.includes(".lumir-hp-pathlink")), "删掉登记后没有判红");
});

test("反向输入：测试指针不存在 / 词表外取值 / 缺手势 → 判红", () => {
  assert.ok(
    entryProblems(fullRegistryWith([sampleElement({ tests: ["tests/visual/scenes/__missing__.spec.ts"] })]), realPointerExists).some((e) => e.includes("测试指针不存在")),
    "不存在的测试指针没有判红",
  );
  const badGesture = sampleElement({ gestures: { ...sampleElement().gestures, click: "瞬移" as never } });
  assert.ok(entryProblems(fullRegistryWith([badGesture]), realPointerExists).some((e) => e.includes("不在词表内")), "词表外手势结果没有判红");
  const badHover = sampleElement({ hover: { plain: "grab" as never, cmd: "pointer", ctrl: "非手形" } });
  assert.ok(entryProblems(fullRegistryWith([badHover]), realPointerExists).some((e) => e.includes("hover(plain)")), "词表外 hover 取值没有判红");
  const missing = sampleElement();
  delete (missing.gestures as Partial<ElementEntry["gestures"]>).altEnter;
  assert.ok(entryProblems(fullRegistryWith([missing]), realPointerExists).some((e) => e.includes("缺少手势 altEnter")), "缺手势没有判红");
});

test("反向输入：漏登的面（一个面没有任何声明、含空声明）→ 判红", () => {
  const withoutCodeFs = fullRegistryWith([], (entry) => entry.face === "codeblock-fullscreen");
  assert.ok(
    entryProblems(withoutCodeFs, realPointerExists).some((e) => e.includes("codeblock-fullscreen") && e.includes("没有任何声明")),
    "漏登的面没有判红",
  );
  const unknown = fullRegistryWith([{ ...sampleElement(), face: "brand-new-face" as FaceId }]);
  assert.ok(entryProblems(unknown, realPointerExists).some((e) => e.includes("不在受控词表里")), "词表外的面没有判红");
  const contradictory = fullRegistryWith([sampleElement({ face: "codeblock-fullscreen" })]);
  assert.ok(entryProblems(contradictory, realPointerExists).some((e) => e.includes("自相矛盾")), "空声明面里混进元素登记没有判红");
});

test("反向输入：有手形却点不动 / 可点却没有手形 / 声明无手形却登记了样式规则 → 外观不如实判红", () => {
  const handNoAction = sampleElement({ gestures: { ...sampleElement().gestures, click: "不激活" } });
  assert.ok(entryProblems(fullRegistryWith([handNoAction]), realPointerExists).some((e) => e.includes("有手形却点不动")), "有手形却点不动没有判红");
  const actionNoHand = sampleElement({ hover: { plain: "非手形", cmd: "pointer", ctrl: "非手形" } });
  assert.ok(entryProblems(fullRegistryWith([actionNoHand]), realPointerExists).some((e) => e.includes("可点却没有承诺")), "可点却没有手形没有判红");
  const noHandWithRule = sampleElement({
    hover: { plain: "非手形", cmd: "非手形", ctrl: "非手形" },
    gestures: { ...sampleElement().gestures, click: "不激活", cmdClick: "不激活", cmdEnter: "不激活" },
  });
  assert.ok(entryProblems(fullRegistryWith([noHandWithRule]), realPointerExists).some((e) => e.includes("声明无手形，却登记了 cursorRules")), "无手形却登记样式规则没有判红");
  const ctrlHand = sampleElement({ hover: { plain: "pointer", cmd: "pointer", ctrl: "pointer" } });
  assert.ok(entryProblems(fullRegistryWith([ctrlHand]), realPointerExists).some((e) => e.includes("hover(ctrl)")), "⌃ 按住仍显示手形而 ⌃-点击不激活没有判红");
});

test("反向输入：脚本直接写 cursor → 旁路判红", () => {
  assert.equal(inlineCursorWrites('el.style.cursor = "pointer";', "src/probe.ts").length, 1, "style.cursor 赋值没有判红");
  assert.equal(inlineCursorWrites('el.style.setProperty("cursor", "zoom-in");', "src/probe.ts").length, 1, "setProperty 写 cursor 没有判红");
  assert.equal(inlineCursorWrites("const cursor = 1; foo.cursor = 2;", "src/probe.ts").length, 0, "无关的 cursor 标识符被误判");
});

test("反向输入：手势表一致性——⌃-点击 / 拖拽声明为会动作、非 ↗︎ 类的 ⌥⏎ 声明为会动作 → 判红", () => {
  const base = sampleElement();
  for (const gesture of ["ctrlClick", "drag"] as const) {
    const bad = sampleElement({ gestures: { ...base.gestures, [gesture]: "跳回" } });
    const errors = entryProblems(fullRegistryWith([bad]), realPointerExists);
    assert.ok(errors.some((e) => e.includes(gesture) && e.includes("违反手势表")), gesture + " 声明为跳回没有判红");
  }
  const altBad = sampleElement({ gestures: { ...base.gestures, altEnter: "查看" } });
  assert.ok(entryProblems(fullRegistryWith([altBad]), realPointerExists).some((e) => e.includes("altEnter") && e.includes("违反手势表")), "非 ↗︎ 类的 ⌥⏎ 声明为查看没有判红");
  // ↗︎ 类的 ⌥⏎ 声明为链接菜单是合规的，不得误红。
  const altOk = sampleElement({ gestures: { ...base.gestures, altEnter: "弹出链接菜单" } });
  assert.ok(!entryProblems(fullRegistryWith([altOk]), realPointerExists).some((e) => e.includes("违反手势表")), "↗︎ 类的 ⌥⏎ 弹链接菜单被误判");
});
