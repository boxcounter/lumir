// 可激活元素登记表的对账单测（change add-activatable-registry-gate-dec11，ADR 0010 第 6 条「注册表层」）。
//
// 登记表本体在 tests/unit/activatable-registry.ts（与视觉普查场景共读，见该文件头）。这里做六件事：
//   ① 静态扫描 **全部** CSS 与 TS（src/**）里声明了 cursor: pointer | zoom-in 的规则——不再按类名前缀划范围：新增的手形规则
//      要么被 REGISTRY 某条登记的 cursorRules 认领，要么在 CONTROLS 里写明是控件并给理由；两个方向双向对账
//      （扫到没认领 = 漏登，认领了扫不到 = 僵尸）。cursor 取变量 / 计算键 / 写在非选择器键的对象里，一律记为扫描器无法判定的 problem 判红；
//   ② 克隆点：cloneNode / importNode 出现在没登记的源码位置判红（克隆保留类名，会把原面的手形带到新面，而克隆不带监听）；
//   ③ 字段与一致性：词表、七种手势齐全、测试指针存在、每个面至少一条声明（空声明也算）、外观如实（某修饰状态下有手形 ⇔ 同状态点击会动作）；
//   ④ **每一格的期望值由 ADR 0010 手势表推导**（expectedOutcomes / expectedHover），登记值与推导值不同必须在 DEVIATIONS 里（只收等 Alex
//      裁决的项，带跟踪指针），DEVIATIONS 里已回到期望值的条目是僵尸；登记不能把违反手势表的实况声明为合规；
//   ⑤ 旁路防线：脚本直接给元素写 cursor 的各种形态（style.cursor = / style["cursor"] / setProperty / cssText / Object.assign(el.style, …) /
//      setAttribute("style", …) / innerHTML 里的内联样式 / 把 style 对象取别名再赋值 / attributeStyleMap.set("cursor", …)）一律判红，
//      否则静态扫描失明；index.html 同在扫描范围（<style> 规则进静态对账，内联 style 属性与内联脚本进旁路判据）；
//   ⑥ 文件末尾为每条判据各造一个必须判红的反向输入（REVIEW.md「断言等价于子串」条的防线），含评审 r1 的 11 种「新增手形规则」造法。
//
// 照 tests/unit/replace-widget-registry.test.ts 与 tests/unit/scrollbar-registry.test.ts 的双向对账先例。
// 运行时层（点了到底有没有动作）是 tests/visual/scenes/activatable-census.spec.ts。

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { parseCss } from "./css-rules.ts";
import {
  CLONE_SITES,
  CONTENT_PREFIXES,
  CONTROLS,
  DEVIATIONS,
  FACES,
  FACE_IDS,
  GESTURES,
  HOVERS,
  OUTCOMES,
  REGISTRY,
  expectedHover,
  expectedOutcomes,
} from "./activatable-registry.ts";
import type { CloneSite, Control, Deviation, ElementEntry, FaceId, RegistryEntry } from "./activatable-registry.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const textOf = (rel: string): string => readFileSync(path.join(root, rel), "utf8");

// ---------------------------------------------------------------------------
// 扫描层
// ---------------------------------------------------------------------------

interface Scanned {
  selector: string;
  file: string;
}

const normalize = (selector: string): string => selector.replace(/\s+/g, " ").trim();

/** 带手形语义的 cursor 取值（pointer / zoom-in 之外把 zoom-out / grab / grabbing 也算进来：新增这几种同样要登记）。 */
const HAND_TOKENS: readonly string[] = ["pointer", "zoom-in", "zoom-out", "grab", "grabbing"];
/** 明确不带手形语义、扫描器放过的取值。不在这两张表里的取值（含 var(...) / calc / url(...)）按「无法静态判定」记 problem。 */
const NON_HAND_TOKENS: readonly string[] = [
  "default", "auto", "text", "vertical-text", "col-resize", "row-resize", "ew-resize", "ns-resize", "inherit", "initial", "unset", "revert",
  "none", "not-allowed", "no-drop", "wait", "progress", "help", "move", "crosshair", "context-menu", "cell", "alias", "copy",
];

type CursorClass = "hand" | "plain" | "unknown";

function classifyCursor(value: string): CursorClass {
  const tokens = value.replace(/!important/g, " ").split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) return "unknown";
  if (tokens.some((token) => HAND_TOKENS.includes(token))) return "hand";
  // url(...) 后跟回退关键字的形态：回退里没有手形就当 plain；含 var( / calc( / 其他函数一律 unknown。
  if (tokens.some((token) => /\(/.test(token) && !/^url\(/.test(token))) return "unknown";
  if (tokens.every((token) => NON_HAND_TOKENS.includes(token) || /^url\(/.test(token) || /^[-\d.]+$/.test(token) || /\)$/.test(token))) return "plain";
  return "unknown";
}

function scanCss(text: string, file: string): { scanned: Scanned[]; problems: string[] } {
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  for (const rule of parseCss(text, file)) {
    for (const decl of rule.decls) {
      if (decl.prop !== "cursor") continue;
      const kind = classifyCursor(decl.value);
      if (kind === "hand") for (const selector of rule.selectors) scanned.push({ selector: normalize(selector), file });
      else if (kind === "unknown") problems.push(file + " 的规则 " + normalize(rule.selector) + " 的 cursor 取值「" + decl.value + "」无法静态判定（变量 / 函数）；改成字面量关键字");
    }
  }
  return { scanned, problems };
}

/** CodeMirror 主题对象：{ ".cm-lp-link": { cursor: "pointer" } } 形态。cursor 取非字面量、选择器键不是静态字符串、或手形写在不是
 *  「选择器键 → 对象」的位置（Object.assign(el.style, { cursor }) 之类）时无法对账，记 problem 判红，而不是静默漏扫。 */
/** 主题对象的选择器键：以 . # : & [ 开头，或含空格 / 组合符的复合选择器。 */
const SELECTOR_KEY_RE = /^[.#:&[]|[\s>+~]/;

function scanTs(text: string, file: string): { scanned: Scanned[]; problems: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  const at = (node: ts.Node): string => file + ":" + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const keyOf = (name: ts.PropertyName): string | null => {
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
    if (ts.isComputedPropertyName(name) && ts.isNoSubstitutionTemplateLiteral(name.expression)) return name.expression.text;
    return null;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        const isCursor =
          (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) &&
          (ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name)) &&
          prop.name.text === "cursor";
        if (!isCursor) continue;
        if (ts.isShorthandPropertyAssignment(prop)) {
          problems.push(at(prop) + " cursor 简写属性，取值无法静态判定");
          continue;
        }
        const value = (prop as ts.PropertyAssignment).initializer;
        let kind: CursorClass;
        if (ts.isStringLiteralLike(value)) kind = classifyCursor(value.text);
        else {
          // 非字面量：只有「选择器键 → 样式对象」形态（主题对象）里的才是样式取值；别处的 cursor 是别的意思（如弹层列表游标的 cursor 回调）。
          const parentKey = ts.isPropertyAssignment(node.parent) && node.parent.initializer === node ? keyOf(node.parent.name) : null;
          if (parentKey !== null && SELECTOR_KEY_RE.test(parentKey)) {
            problems.push(at(prop) + " cursor 取值不是字符串字面量（" + value.getText().replace(/\s+/g, " ").slice(0, 40) + "），无法静态判定");
          }
          continue;
        }
        if (kind === "unknown") {
          problems.push(at(prop) + " cursor 取值「" + value.text + "」无法静态判定");
          continue;
        }
        if (kind !== "hand") continue;
        const parent: ts.Node = node.parent;
        if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
          const key = keyOf(parent.name);
          if (key === null) problems.push(at(prop) + " cursor 手形规则的选择器键不是静态字符串（计算键 / 带替换的模板），无法对账");
          else scanned.push({ selector: normalize(key), file });
        } else {
          problems.push(at(prop) + " cursor 手形写在不是「选择器键 → 样式对象」的位置（脚本内联样式？），改成样式规则");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { scanned, problems };
}

function walk(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = dir + "/" + name;
    if (statSync(path.join(root, rel)).isDirectory()) {
      if (name !== "bindings") out.push(...walk(rel, ext));
    } else if (name.endsWith(ext)) out.push(rel);
  }
  return out.sort();
}

/** src 之外、同样会进应用页面的 HTML 入口。index.html 里的 <style> / 内联 style 属性 / 内联脚本能给元素加手形而不经 src 的样式表。 */
const HTML_FILES: readonly string[] = ["index.html"];

/** 把 HTML 里不该被正则看的段落（注释、已单独处理的 <style> / <script> 块）换成等长空白，保留换行以便行号对得上。 */
const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/** index.html 扫描：<style> 块走 CSS 对账（scanned / problems），<script> 内联块走 TS 旁路判据，其余文本里的内联 style 属性与事件属性里的脚本写法判红。 */
function scanHtml(text: string, file: string): { scanned: Scanned[]; problems: string[]; hits: string[] } {
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  const hits: string[] = [];
  const lineOf = (index: number): number => text.slice(0, index).split("\n").length;
  let rest = text.replace(/<!--[\s\S]*?-->/g, (m) => blank(m));
  rest = rest.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (m, css: string, offset: number) => {
    const result = scanCss("\n".repeat(lineOf(offset) - 1) + css, file);
    scanned.push(...result.scanned);
    problems.push(...result.problems);
    return blank(m);
  });
  rest = rest.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, _attrs: string, js: string, offset: number) => {
    if (js.trim() !== "") {
      const padded = "\n".repeat(lineOf(offset) - 1) + js;
      hits.push(...bypassHits(padded, file));
      problems.push(...scanTs(padded, file).problems);
    }
    return blank(m);
  });
  const inlineScript = /style\.cursor\s*=|\.setProperty\(\s*["']cursor|attributeStyleMap\.set\(\s*["']cursor/;
  rest.split("\n").forEach((line, i) => {
    if (INLINE_CURSOR_RE.test(line)) hits.push(file + ":" + (i + 1) + " 内联 style 属性里的 cursor 声明");
    else if (inlineScript.test(line)) hits.push(file + ":" + (i + 1) + " 事件属性里脚本写 cursor");
  });
  return { scanned, problems, hits };
}

function scanRepo(read: (rel: string) => string = textOf): { scanned: Scanned[]; problems: string[] } {
  const scanned: Scanned[] = [];
  const problems: string[] = [];
  for (const file of walk("src", ".css")) {
    const result = scanCss(read(file), file);
    scanned.push(...result.scanned);
    problems.push(...result.problems);
  }
  for (const file of walk("src", ".ts")) {
    const text = read(file);
    if (!/cursor/.test(text)) continue;
    const result = scanTs(text, file);
    scanned.push(...result.scanned);
    problems.push(...result.problems);
  }
  for (const file of HTML_FILES) {
    const result = scanHtml(read(file), file);
    scanned.push(...result.scanned);
    problems.push(...result.problems);
  }
  return { scanned, problems };
}

/** 旁路：脚本直接给元素写 cursor，不经样式表 / 主题对象，静态扫描看不见——一律判红，要求改成样式规则。 */
const INLINE_CURSOR_RE = /cursor\s*:\s*(pointer|zoom-in|zoom-out|grab|grabbing|var\()/;

function bypassHits(text: string, file: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const at = (node: ts.Node): string => file + ":" + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const unwrap = (expr: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr) || ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isSatisfiesExpression(expr)
      ? unwrap(expr.expression)
      : expr;
  /** el.<name> 或 el["<name>"]。 */
  const hasMember = (expr: ts.Expression, name: string): boolean =>
    (ts.isPropertyAccessExpression(expr) && expr.name.text === name) ||
    (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression) && expr.argumentExpression.text === name);
  // 「样式对象」的别名：const st = el.style; st.cursor = … 与直接写 el.style.cursor 是同一件事，不能因为多绕了一个变量名就静默漏扫。
  // "style" = CSSStyleDeclaration（el.style），"map" = StylePropertyMap（el.attributeStyleMap）。别名按文件内名字记账（不做作用域分析：宁可误报，
  // 误报时把别名改个名字即可）；别名的别名迭代到不动点。
  const aliases = new Map<string, "style" | "map">();
  const kindOf = (raw: ts.Expression): "style" | "map" | null => {
    const expr = unwrap(raw);
    if (hasMember(expr, "style")) return "style";
    if (hasMember(expr, "attributeStyleMap")) return "map";
    if (ts.isIdentifier(expr)) return aliases.get(expr.text) ?? null;
    // 三元 / || / ?? / &&：任一支是样式对象，结果就可能是样式对象（宁可误报）。
    if (ts.isConditionalExpression(expr)) return kindOf(expr.whenTrue) ?? kindOf(expr.whenFalse);
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.AmpersandAmpersandToken) return kindOf(expr.left) ?? kindOf(expr.right);
      // 链式赋值 a = b = el.style：整个赋值表达式的值就是右侧。
      if (op === ts.SyntaxKind.EqualsToken) return kindOf(expr.right);
    }
    return null;
  };
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      if (ts.isIdentifier(node.name)) {
        const kind = kindOf(node.initializer);
        if (kind !== null && !aliases.has(node.name.text)) aliases.set(node.name.text, kind);
      } else if (ts.isObjectBindingPattern(node.name)) {
        // const { style } = el / const { style: st } = el / const { attributeStyleMap: m } = el
        for (const element of node.name.elements) {
          const key = element.propertyName !== undefined ? (ts.isIdentifier(element.propertyName) || ts.isStringLiteralLike(element.propertyName) ? element.propertyName.text : null) : ts.isIdentifier(element.name) ? element.name.text : null;
          if (ts.isIdentifier(element.name) && (key === "style" || key === "attributeStyleMap") && !aliases.has(element.name.text)) {
            aliases.set(element.name.text, key === "style" ? "style" : "map");
          }
        }
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      const kind = kindOf(node.right);
      if (kind !== null && !aliases.has(node.left.text)) aliases.set(node.left.text, kind);
    }
    ts.forEachChild(node, collect);
  };
  for (let pass = 0, size = -1; size !== aliases.size && pass < 8; pass += 1) {
    size = aliases.size;
    collect(source);
  }
  const isStyle = (expr: ts.Expression): boolean => kindOf(expr) === "style";
  /** 属性键的静态文本：标识符 / 字符串字面量 / 计算键里的字面量（["cursor"]）。 */
  const staticKey = (name: ts.PropertyName): string | null => {
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
    if (ts.isComputedPropertyName(name) && ts.isStringLiteralLike(name.expression)) return name.expression.text;
    return null;
  };
  const visit = (node: ts.Node): void => {
    // el.style.cursor = … / el.style["cursor"] = … / st.cursor = …（st 是 style 的别名）
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = node.left;
      if (ts.isPropertyAccessExpression(left) && left.name.text === "cursor" && isStyle(left.expression)) hits.push(at(node) + " style.cursor 赋值");
      if (
        ts.isElementAccessExpression(left) &&
        ts.isStringLiteralLike(left.argumentExpression) &&
        left.argumentExpression.text === "cursor" &&
        isStyle(left.expression)
      ) {
        hits.push(at(node) + " style[\"cursor\"] 赋值");
      }
    }
    // el.style.setProperty("cursor", …)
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
    // el.attributeStyleMap.set("cursor", …)（含 const m = el.attributeStyleMap; m.set(…)）：只认样式属性映射上的 set，普通 Map.set("cursor", …) 不误判。
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "set" &&
      kindOf(node.expression.expression) === "map" &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text === "cursor"
    ) {
      hits.push(at(node) + " attributeStyleMap.set(\"cursor\")");
    }
    // Object.assign(el.style, { cursor: … })：cursor 属性本身由 scanTs 判（手形写在非选择器键位置）；这里只补「取值非字面量」不被漏。
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Object" &&
      node.expression.name.text === "assign" &&
      node.arguments.length > 1 &&
      isStyle(node.arguments[0]) &&
      node.arguments.slice(1).some((arg) => ts.isObjectLiteralExpression(arg) && arg.properties.some((p) => p.name !== undefined && staticKey(p.name) === "cursor"))
    ) {
      hits.push(at(node) + " Object.assign(…style, { cursor })");
    }
    // 任何字符串 / 模板里出现内联 cursor 声明：cssText、setAttribute("style", …)、innerHTML 里的 style="cursor:pointer" 都落在这一条。
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const literal = ts.isTemplateExpression(node) ? node.getText() : node.text;
      if (INLINE_CURSOR_RE.test(literal)) hits.push(at(node) + " 字符串里的内联 cursor 声明（cssText / setAttribute(\"style\") / innerHTML）");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

/** 仓库级旁路扫描：src 下全部 TS + HTML 入口。read 可注入（反向输入用它把文件换成变异体）。 */
function repoBypassHits(read: (rel: string) => string = textOf): string[] {
  const hits: string[] = [];
  for (const file of walk("src", ".ts")) {
    const text = read(file);
    if (!/cursor/.test(text)) continue;
    hits.push(...bypassHits(text, file));
  }
  for (const file of HTML_FILES) hits.push(...scanHtml(read(file), file).hits);
  return hits;
}

/** 克隆点：cloneNode( / importNode( 调用所在的源码文件。 */
function cloneCalls(text: string, file: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      (node.expression.name.text === "cloneNode" || node.expression.name.text === "importNode")
    ) {
      hits.push(file + ":" + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

// ---------------------------------------------------------------------------
// 对账与字段校验（参数化：反向输入直接喂变异体）
// ---------------------------------------------------------------------------

const isElement = (entry: RegistryEntry): entry is ElementEntry => entry.kind === "element";

/** 内容类名前缀命中：类名以前缀开头（只用来核对 CONTROLS 的 contentScope 标记，不再是扫描范围）。 */
function inContentScope(selector: string): boolean {
  for (const match of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
    if (CONTENT_PREFIXES.some((prefix) => match[1].startsWith(prefix))) return true;
  }
  return false;
}

function reconcile(scanned: readonly Scanned[], registry: readonly RegistryEntry[], controls: readonly Control[]): string[] {
  const errors: string[] = [];
  const claimed = new Set<string>();
  for (const entry of registry) if (isElement(entry)) for (const rule of entry.cursorRules) claimed.add(normalize(rule));
  const controlSet = new Map(controls.map((c) => [normalize(c.selector), c] as const));
  const found = new Set(scanned.map((s) => s.selector));
  for (const s of scanned) {
    if (!claimed.has(s.selector) && !controlSet.has(s.selector)) {
      errors.push(
        "漏登：" + s.file + " 里的手形选择器 " + s.selector + " 没有认领（新增会呈现可激活元素的面 MUST 先登记：REGISTRY 的 cursorRules；是控件则写进 CONTROLS 并给理由）",
      );
    }
  }
  for (const rule of claimed) {
    if (!found.has(rule)) errors.push("僵尸登记：cursorRules 里的 " + rule + " 在 src/**/*.css 与 src/**/*.ts 里已找不到带手形的规则");
  }
  for (const [selector, control] of controlSet) {
    if (!found.has(selector)) errors.push("僵尸控件豁免：CONTROLS 里的 " + selector + " 已找不到带手形的规则");
    if (claimed.has(selector)) errors.push("同一选择器既登记为内容元素又列为控件：" + selector);
    if (control.reason.trim() === "") errors.push("控件豁免 " + selector + " 没有写理由");
    if (inContentScope(selector) && control.contentScope !== true) errors.push("控件 " + selector + " 落在内容类名前缀里，必须显式标 contentScope: true");
    if (!inContentScope(selector) && control.contentScope === true) errors.push("控件 " + selector + " 标了 contentScope 却不在内容类名前缀里");
  }
  return errors;
}

function cloneSiteProblems(found: readonly string[], sites: readonly CloneSite[]): string[] {
  const errors: string[] = [];
  const registered = new Set(sites.map((s) => s.file));
  for (const hit of found) {
    const file = hit.slice(0, hit.lastIndexOf(":"));
    if (!registered.has(file)) errors.push("未登记的克隆点 " + hit + "：克隆保留类名但不带监听，会把原面的手形带到新面；在 CLONE_SITES 登记它呈现的面");
  }
  const foundFiles = new Set(found.map((hit) => hit.slice(0, hit.lastIndexOf(":"))));
  for (const site of sites) {
    if (!foundFiles.has(site.file)) errors.push("僵尸克隆点登记：" + site.file + " 里已没有 cloneNode / importNode");
    if (site.faces.length === 0) errors.push("克隆点 " + site.file + " 没有登记任何面");
    for (const face of site.faces) if (!(FACE_IDS as readonly string[]).includes(face)) errors.push("克隆点 " + site.file + " 登记了不存在的面 " + face);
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
    // 手势表一致性的简式（ADR 0010 第 3 条）：⌃-点击与拖拽让回系统 / 原生选区，MUST NOT 激活；⌥⏎ 只对 ↗︎ 类（弹出链接菜单）有定义。
    // 更强的「期望值由手势表推导」核对在 derivedProblems。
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

/** 登记值与 ADR 手势表推导值的对账：不同的格子必须在 deviations 里（且 actual 与登记值一致）；deviations 里回到期望值的条目是僵尸。 */
/** 偏离跟踪指针的校验环境：指针指向的文件是否存在、是否在 CI。可注入——反向输入用它造「文件不存在」「在 CI 上」。 */
interface TrackingEnv {
  exists(pointer: string): boolean;
  ci: boolean;
  /** 当前检出是 master（分支 master，或 detached 且 HEAD 等于 master tip）：非空偏离清单不得进入本地 master。 */
  onMaster: boolean;
  /** 解析指针时查过的根目录（失败信息里列出，便于补建文件）。 */
  searched: readonly string[];
}

/** CI 判定：GitHub Actions 与通用 CI 变量（值为空 / 0 / false 不算）。 */
function isCiEnv(env: Record<string, string | undefined>): boolean {
  const flag = env.CI;
  return (flag !== undefined && flag !== "" && flag !== "0" && flag.toLowerCase() !== "false") || env.GITHUB_ACTIONS === "true";
}

/** 主检出根：worktree 里 `.local/`（git 外）不存在，裁决记录在主检出里，解析指针时两处都找。 */
function mainCheckoutRoot(): string | null {
  try {
    const common = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const resolved = path.resolve(root, common);
    return path.basename(resolved) === ".git" ? path.dirname(resolved) : null;
  } catch {
    return null;
  }
}

/** 当前检出的 git 读数：分支名（detached 时为空串）、HEAD、本地 master 的 tip（没有 master 引用时为 null）。读不到整体返回 null。 */
interface GitHead {
  branch: string;
  head: string;
  masterTip: string | null;
}

function readGitHead(): GitHead | null {
  const git = (...args: string[]): string | null => {
    try {
      return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return null;
    }
  };
  const head = git("rev-parse", "HEAD");
  const branch = git("branch", "--show-current");
  if (head === null || head === "" || branch === null) return null;
  const masterTip = git("rev-parse", "--verify", "-q", "refs/heads/master");
  return { branch, head, masterTip: masterTip === "" ? null : masterTip };
}

/** 当前检出算不算 master：分支就是 master，或 detached 且 HEAD 等于本地 master 的 tip。（任务分支恰好指向 master tip 不算：它还不是 master。） */
function isMasterHead(git: GitHead): boolean {
  if (git.branch === "master") return true;
  return git.branch === "" && git.masterTip !== null && git.head === git.masterTip;
}

/** 解析跟踪指针：MUST 落在某个根的 .local/ 之下、且是普通文件（目录、仓内已有文件、仓库外路径、经 .. 穿出 .local/ 的路径都不算）。 */
function trackingFileExists(roots: readonly string[], pointer: string): boolean {
  return roots.some((base) => {
    const resolved = path.resolve(base, pointer);
    const inside = path.relative(path.join(base, ".local"), resolved);
    if (inside === "" || inside.startsWith("..") || path.isAbsolute(inside)) return false;
    return existsSync(resolved) && statSync(resolved).isFile();
  });
}

function makeTrackingEnv(searched: readonly string[], flags: { ci: boolean; onMaster: boolean }): TrackingEnv {
  return { exists: (pointer) => trackingFileExists(searched, pointer), ci: flags.ci, onMaster: flags.onMaster, searched };
}

function realTrackingEnv(): TrackingEnv {
  const main = mainCheckoutRoot();
  const searched = main === null || main === root ? [root] : [root, main];
  const git = readGitHead();
  return makeTrackingEnv(searched, { ci: isCiEnv(process.env), onMaster: git !== null && isMasterHead(git) });
}

/** 测试用环境：指针总是存在、不在 CI（合成偏离的反向输入只关心别的判据）。 */
const TRACKING_PRESENT: TrackingEnv = { exists: () => true, ci: false, onMaster: false, searched: [] };

/** 偏离跟踪指针的判据：指针 MUST 指向当下实际存在、位于 .local/ 下的普通文件（等 Alex 裁决的记录，位于 git 之外）；清单非空时 master 上与 CI 上一律判红（git 外文件在 CI 上
 *  必然不存在，偏离不能静默进 master）；清单为空时不触发。 */
function trackingProblems(deviations: readonly Deviation[], env: TrackingEnv): string[] {
  const errors: string[] = [];
  for (const deviation of deviations) {
    const tag = "偏离 " + deviation.face + " · " + deviation.element + " · " + deviation.gesture;
    if (deviation.tracking.trim() === "") {
      errors.push(tag + " 缺跟踪指针（MUST 指向等 Alex 裁决的记录文件，如 .local/reviews/<批次>/pending-for-alex.md）");
      continue;
    }
    if (env.ci || env.onMaster) continue; // CI / master 上由下面的整体判红承担，不对每条再报一次「文件不存在」。
    if (!env.exists(deviation.tracking)) {
      errors.push(
        tag + " 的跟踪指针指向的文件不存在：" + deviation.tracking + "（已在 " + (env.searched.join("、") || "（无）") + " 下查找）。" +
          "这是 git 外的裁决记录：补建该记录文件，或修正指针；已经裁决的偏离应从 DEVIATIONS 里删掉，不要留着。",
      );
    }
  }
  if (deviations.length > 0 && env.onMaster && !env.ci) {
    errors.push(
      "偏离清单非空（" + deviations.length + " 条）而当前检出是 master（分支 master，或 detached 且 HEAD 等于 master 的 tip）：" +
        "非空清单不得进入本地 master——先取得 Alex 裁决，按裁决改产品或改登记，把 DEVIATIONS 清空后再合并（等裁决期间留在任务分支上，那里本地可绿）。",
    );
  }
  if (deviations.length > 0 && env.ci) {
    errors.push(
      "CI 上偏离清单非空（" + deviations.length + " 条）：跟踪指针指向 git 外的裁决记录，CI 上不存在——偏离不得进入 master。" +
        "先取得 Alex 裁决，按裁决改产品或改登记，把 DEVIATIONS 清空后再合并。",
    );
  }
  return errors;
}

function derivedProblems(registry: readonly RegistryEntry[], deviations: readonly Deviation[], tracking: TrackingEnv): string[] {
  const errors: string[] = [];
  const used = new Set<Deviation>();
  const elements = registry.filter(isElement);
  for (const entry of elements) {
    const tag = entry.face + " · " + entry.element;
    const surface = FACES[entry.face].surface;
    // 替代手势只有可编辑面上的图片登记（双击进入源码，Alex 2026-12-12 采纳 B）；普通点击在每个面上都执行主动作，没有「编辑优先」。
    const editImage = entry.category === "image" && surface === "editor";
    if (editImage && entry.dblClick !== "进入编辑") errors.push(tag + "：编辑面图片的 dblClick 应为「进入编辑」（双击进源码）");
    if (!editImage && entry.dblClick !== undefined) errors.push(tag + "：只有编辑面的图片可以声明替代手势 dblClick");
    const expected = expectedOutcomes(entry);
    for (const gesture of GESTURES) {
      const declared = entry.gestures[gesture];
      if (expected[gesture].includes(declared)) continue;
      const deviation = deviations.find((d) => d.face === entry.face && d.element === entry.element && d.gesture === gesture && d.actual === declared);
      if (deviation === undefined) {
        errors.push(tag + "：" + gesture + " 登记「" + declared + "」，ADR 手势表推导的期望是「" + expected[gesture].join(" / ") + "」；违反手势表的实况改产品，不改登记（只有等 Alex 裁决的项才能进 DEVIATIONS）");
      } else used.add(deviation);
    }
    const expectedHovers = expectedHover(entry);
    for (const state of ["plain", "cmd", "ctrl"] as const) {
      if (!expectedHovers[state].includes(entry.hover[state])) {
        errors.push(tag + "：hover(" + state + ") 登记「" + entry.hover[state] + "」，手势表推导的期望是「" + expectedHovers[state].join(" / ") + "」");
      }
    }
  }
  for (const deviation of deviations) {
    const entry = elements.find((e) => e.face === deviation.face && e.element === deviation.element);
    if (entry === undefined) {
      errors.push("僵尸偏离：DEVIATIONS 里的 " + deviation.face + " · " + deviation.element + " 在登记表里找不到");
      continue;
    }
    if (!used.has(deviation)) errors.push("僵尸偏离：" + deviation.face + " · " + deviation.element + " · " + deviation.gesture + " 的登记值已不是「" + deviation.actual + "」，或已回到期望值——删掉这条偏离");
    else if (expectedOutcomes(entry)[deviation.gesture].includes(deviation.actual)) errors.push("偏离 " + deviation.face + " · " + deviation.element + " 的 actual 已在期望值内，不是偏离");
    if (!expectedOutcomes(entry)[deviation.gesture].includes(deviation.expected)) errors.push("偏离 " + deviation.face + " · " + deviation.element + " 的 expected「" + deviation.expected + "」不在手势表推导值内");
  }
  errors.push(...trackingProblems(deviations, tracking));
  return errors;
}

const realPointerExists = (pointer: string): boolean => existsSync(path.join(root, pointer));

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

test("静态扫描非空且无无法判定的规则：全部 CSS / TS 里确有手形选择器（扫描器失明时判据形同没有）", () => {
  const { scanned, problems } = scanRepo();
  assert.deepEqual(problems, [], "扫描器发现无法静态识别的 cursor 规则：\n" + problems.join("\n"));
  const selectors = scanned.map((s) => s.selector);
  for (const expected of [".cm-lp-wikilink", ".cm-lp-link", ".lumir-hp-link", ".lumir-hp-pathlink", ".lumir-hp-qcard", ".lumir-table-fs-snapshot img[data-lumir-act]", ".tab", ".lumir-set-btn"]) {
    assert.ok(selectors.includes(expected), "扫描器没有扫到已知的手形选择器 " + expected);
  }
  assert.ok(scanned.length >= 80, "扫描到的手形规则只有 " + scanned.length + " 条，远少于已知的 88 条，扫描范围不对");
});

test("双向对账（默认全收）：每条手形规则要么被登记认领、要么是写了理由的控件；每条认领都真实存在", () => {
  const { scanned } = scanRepo();
  const errors = reconcile(scanned, REGISTRY, CONTROLS);
  assert.deepEqual(errors, [], "登记表与样式源对账失败（登记表：tests/unit/activatable-registry.ts 的 REGISTRY / CONTROLS）：\n" + errors.join("\n"));
});

test("克隆点：src 里每个 cloneNode / importNode 都登记了它呈现的面", () => {
  const found: string[] = [];
  for (const file of walk("src", ".ts")) {
    const text = textOf(file);
    if (/cloneNode|importNode/.test(text)) found.push(...cloneCalls(text, file));
  }
  assert.ok(found.length > 0, "没有扫到任何克隆点——扫描器失明");
  const errors = cloneSiteProblems(found, CLONE_SITES);
  assert.deepEqual(errors, [], "克隆点对账失败：\n" + errors.join("\n"));
});

test("字段：词表、七种手势齐全、测试指针存在、每个面都有声明、外观与手势一致", () => {
  const errors = entryProblems(REGISTRY, realPointerExists);
  assert.deepEqual(errors, [], "登记表字段不合格：\n" + errors.join("\n"));
});

test("手势表推导：每一格登记值等于 ADR 0010 推导的期望值，唯一的偏离是带跟踪指针的 DEVIATIONS", () => {
  const errors = derivedProblems(REGISTRY, DEVIATIONS, realTrackingEnv());
  assert.deepEqual(errors, [], "登记值与手势表推导值不一致：\n" + errors.join("\n"));
});

test("面表：每个面有名字、结构类别与内容根，登记过的面都在面表里", () => {
  for (const face of FACE_IDS) {
    const info = FACES[face as FaceId];
    assert.ok(info !== undefined && info.label !== "" && info.contentRoot !== "", "面 " + face + " 缺少 FACES 条目");
    assert.ok(["editor", "snapshot", "harness"].includes(info.surface), "面 " + face + " 的 surface 不合法");
  }
  assert.equal(new Set(FACE_IDS).size, FACE_IDS.length, "FACE_IDS 有重复");
  assert.equal(FACE_IDS.length, 10, "初始登记覆盖十个面");
});

test("旁路防线：src 与 index.html 里没有脚本直接给元素写 cursor 的任何形态（会绕开静态扫描）", () => {
  const hits = repoBypassHits();
  assert.deepEqual(hits, [], "发现脚本直接写 cursor：改成样式规则（让静态扫描看得见）：\n" + hits.join("\n"));
});

// ---------------------------------------------------------------------------
// 反向输入：每条判据先造一个必须判红的输入
// ---------------------------------------------------------------------------

const sampleElement = (overrides: Partial<ElementEntry> = {}): ElementEntry => ({
  kind: "element",
  face: "editor-body",
  category: "note",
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
  tests: ["tests/unit/activatable-registry.ts"],
  note: "探针",
  ...overrides,
});

/** 给 entryProblems 一份「每个面都有声明」的底座，反向输入只在它上面改一处。 */
function fullRegistryWith(extra: RegistryEntry[], drop: (entry: RegistryEntry) => boolean = () => false): RegistryEntry[] {
  return [...REGISTRY.filter((entry) => !drop(entry)), ...extra];
}

/** 把一段「新增」的源码拼进真实扫描结果，返回对账错误。 */
function reconcileWith(extraScanned: Scanned[], extraProblems: string[] = []): { errors: string[]; problems: string[] } {
  const { scanned, problems } = scanRepo();
  return { errors: reconcile([...scanned, ...extraScanned], REGISTRY, CONTROLS), problems: [...problems, ...extraProblems] };
}

// 评审 r1 的 11 种「新增手形规则 / 旁路」造法：每一种都必须判红（扫描器本身可用：对照组 M0 是一条普通内容前缀规则）。
test("反向输入 M0（对照）：前缀内普通 CSS 规则未登记 → 漏登", () => {
  const css = scanCss(".cm-lp-footnote { cursor: pointer; }", "src/probe.css");
  assert.equal(reconcileWith(css.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M1：前缀外的新 harness 内容类名 .lumir-hp-mention { cursor: pointer } → 漏登", () => {
  const css = scanCss(".lumir-hp-mention { cursor: pointer; }", "src/harness-panel.css");
  assert.deepEqual(css.scanned.map((s) => s.selector), [".lumir-hp-mention"], "前缀外的手形规则没有被扫到");
  assert.equal(reconcileWith(css.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M2：前缀内 cursor 取变量 var(...) → 无法判定的 problem", () => {
  const css = scanCss(".cm-lp-footref { cursor: var(--lumir-hand, pointer); }", "src/style.css");
  assert.equal(css.problems.length, 1, "cursor 取变量没有判红");
  const theme = scanTs('const t = { ".cm-lp-x": { cursor: HAND } };', "src/preview/probe.ts");
  assert.equal(theme.problems.length, 1, "主题对象里 cursor 取非字面量没有判红");
});

test("反向输入 M3：前缀内 :hover 才给手形的规则 → 漏登", () => {
  const css = scanCss(".cm-lp-footref:hover { cursor: pointer; text-decoration: underline; }", "src/style.css");
  assert.equal(reconcileWith(css.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M4：后代选择器、无前缀类 .lumir-hp-body sup a { cursor: pointer } → 漏登", () => {
  const css = scanCss(".lumir-hp-body sup a { cursor: pointer; }", "src/harness-panel.css");
  assert.equal(reconcileWith(css.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M5：主题对象写在 src/preview 之外（如 src/link-menu.ts）→ 漏登", () => {
  const theme = scanTs('export const theme = EditorView.baseTheme({ ".lumir-link-menu-badge": { cursor: "pointer" } });', "src/link-menu.ts");
  assert.deepEqual(theme.scanned.map((s) => s.selector), [".lumir-link-menu-badge"]);
  assert.equal(reconcileWith(theme.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M6：写进其他 CSS 文件（如 src/search-panel.css）→ 漏登", () => {
  const css = scanCss(".lumir-search-hit { cursor: zoom-in; }", "src/search-panel.css");
  assert.equal(reconcileWith(css.scanned).errors.filter((e) => e.startsWith("漏登")).length, 1);
});

test("反向输入 M7–M11：脚本直接写 cursor 的五种旁路形态各判红", () => {
  const forms: Record<string, string> = {
    "M7 cssText": 'el.style.cssText = "cursor: pointer";',
    "M8 Object.assign": 'Object.assign(el.style, { cursor: "pointer" });',
    "M9 setAttribute style": 'el.setAttribute("style", "color: red; cursor: pointer");',
    "M10 style[\"cursor\"]": 'el.style["cursor"] = "pointer";',
    "M11 innerHTML 内联样式": 'host.innerHTML = \'<span style="cursor:pointer">x</span>\';',
  };
  for (const [name, code] of Object.entries(forms)) {
    const hits = bypassHits(code, "src/probe.ts");
    const scan = scanTs(code, "src/probe.ts");
    assert.ok(hits.length + scan.problems.length > 0, name + " 没有被判红");
  }
  // 对照：无关的 cursor 标识符与注释里的 cursor 不误判。
  assert.equal(bypassHits("const cursor = 1; foo.cursor = 2; // cursor: pointer in a comment", "src/probe.ts").length, 0, "无关的 cursor 被误判");
  assert.equal(bypassHits('el.style.cursor = "pointer";', "src/probe.ts").length, 1, "style.cursor 赋值没有判红");
  assert.equal(bypassHits('el.style.setProperty("cursor", "zoom-in");', "src/probe.ts").length, 1, "setProperty 写 cursor 没有判红");
});

test("反向输入：计算键 / 带替换的模板作选择器键 → 无法对账的 problem", () => {
  const computed = scanTs('const k = "x"; const t = { [k + ".cm-lp-y"]: { cursor: "pointer" } };', "src/preview/probe.ts");
  assert.equal(computed.problems.length, 1, "无法静态识别的手形规则键没有判红");
});

test("反向输入：登记的样式规则在源码里已不存在 → 僵尸判红", () => {
  const { scanned } = scanRepo();
  const zombie = fullRegistryWith([sampleElement({ cursorRules: [".cm-lp-removed-widget"] })]);
  assert.equal(reconcile(scanned, zombie, CONTROLS).filter((e) => e.startsWith("僵尸登记")).length, 1, "僵尸登记没有判红");
  const staleControl = reconcile(scanned, REGISTRY, [...CONTROLS, { selector: ".lumir-hp-qc-gone", reason: "x" }]);
  assert.equal(staleControl.filter((e) => e.startsWith("僵尸控件豁免")).length, 1, "僵尸控件豁免没有判红");
  const noReason = reconcile(scanned, REGISTRY, CONTROLS.map((c, i) => (i === 0 ? { ...c, reason: "  " } : c)));
  assert.ok(noReason.some((e) => e.includes("没有写理由")), "控件没写理由没有判红");
  const wrongScope = reconcile(scanned, REGISTRY, CONTROLS.map((c) => (c.selector === ".lumir-hp-qc-x" ? { selector: c.selector, reason: c.reason } : c)));
  assert.ok(wrongScope.some((e) => e.includes("contentScope")), "前缀内控件漏标 contentScope 没有判红");
});

test("反向输入：删掉一条登记 → 它负责的手形规则变成漏登", () => {
  const { scanned } = scanRepo();
  const dropped = REGISTRY.filter((entry) => !(entry.kind === "element" && entry.cursorRules.includes(".lumir-hp-pathlink")));
  assert.ok(dropped.length < REGISTRY.length);
  assert.ok(reconcile(scanned, dropped, CONTROLS).some((e) => e.includes(".lumir-hp-pathlink")), "删掉登记后没有判红");
});

test("反向输入：新增克隆点没登记 → 判红；登记了已不存在的克隆点 → 僵尸判红", () => {
  const unregistered = cloneCalls("const copy = node.cloneNode(true); doc.importNode(a, true);", "src/new-overlay.ts");
  assert.equal(unregistered.length, 2);
  assert.ok(cloneSiteProblems(unregistered, CLONE_SITES).some((e) => e.includes("未登记的克隆点")), "未登记的克隆点没有判红");
  assert.ok(cloneSiteProblems([], CLONE_SITES).some((e) => e.includes("僵尸克隆点登记")), "僵尸克隆点登记没有判红");
  assert.ok(cloneSiteProblems(["src/table-fullscreen.ts:1"], [{ file: "src/table-fullscreen.ts", faces: [] }]).some((e) => e.includes("没有登记任何面")), "克隆点没登记面没有判红");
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

test("反向输入：手势表一致性（简式）——⌃-点击 / 拖拽声明为会动作、非 ↗︎ 类的 ⌥⏎ 声明为会动作 → 判红", () => {
  const base = sampleElement();
  for (const gesture of ["ctrlClick", "drag"] as const) {
    const bad = sampleElement({ gestures: { ...base.gestures, [gesture]: "跳回" } });
    const errors = entryProblems(fullRegistryWith([bad]), realPointerExists);
    assert.ok(errors.some((e) => e.includes(gesture) && e.includes("违反手势表")), gesture + " 声明为跳回没有判红");
  }
  const altBad = sampleElement({ gestures: { ...base.gestures, altEnter: "查看" } });
  assert.ok(entryProblems(fullRegistryWith([altBad]), realPointerExists).some((e) => e.includes("altEnter") && e.includes("违反手势表")), "非 ↗︎ 类的 ⌥⏎ 声明为查看没有判红");
  const altOk = sampleElement({ gestures: { ...base.gestures, altEnter: "弹出链接菜单" } });
  assert.ok(!entryProblems(fullRegistryWith([altOk]), realPointerExists).some((e) => e.includes("违反手势表")), "↗︎ 类的 ⌥⏎ 弹链接菜单被误判");
});

test("反向输入：期望值由手势表推导——把任一登记改成违反手势表的值、造一条未登记的偏离、留一条僵尸偏离，各自判红", () => {
  const pathEntry = REGISTRY.find((e) => e.kind === "element" && e.category === "path-file") as ElementEntry;
  // 路径链接的 drag 登记成「已开切到否则新标签」（修复前的实况）：不在期望里，且没有偏离。
  const badDrag = REGISTRY.map((e) => (e === pathEntry ? { ...pathEntry, gestures: { ...pathEntry.gestures, drag: "已开切到否则新标签" as const } } : e));
  assert.ok(derivedProblems(badDrag, DEVIATIONS, TRACKING_PRESENT).some((e) => e.includes("drag") && e.includes("期望")), "违反手势表的登记值没有判红");
  // 缩略图 ⌘⏎ 登记成不激活（漏填）：只读面的 cmdEnter 期望等于 cmdClick（查看）。
  const thumb = REGISTRY.find((e) => e.kind === "element" && e.category === "image" && e.face === "harness-imagecard") as ElementEntry;
  const badThumb = REGISTRY.map((e) => (e === thumb ? { ...thumb, gestures: { ...thumb.gestures, cmdEnter: "不激活" as const } } : e));
  assert.ok(derivedProblems(badThumb, DEVIATIONS, TRACKING_PRESENT).some((e) => e.includes("cmdEnter")), "⌘⏎ 与 ⌘-点击不一致没有判红");
  // 按住 ⌃ 仍显示手形：期望非手形。
  const badHover = REGISTRY.map((e) => (e === thumb ? { ...thumb, hover: { ...thumb.hover, ctrl: "zoom-in" as const } } : e));
  assert.ok(derivedProblems(badHover, DEVIATIONS, TRACKING_PRESENT).some((e) => e.includes("hover(ctrl)")), "按住 ⌃ 仍显示手形没有判红");
  // 偏离清单现在是空的，下面三条判据（僵尸 / 缺跟踪指针 / 未登记的违反）用**合成**偏离证明它们仍然有效。
  const editorImage = REGISTRY.find((e) => e.kind === "element" && e.face === "editor-body" && e.category === "image") as ElementEntry;
  // 合成一格违反手势表的实况：把编辑器图片单击登记成「进入编辑」（旧口径）。没有偏离 → 判红。
  const oldClick = REGISTRY.map((e) => (e === editorImage ? { ...editorImage, gestures: { ...editorImage.gestures, click: "进入编辑" as const } } : e));
  assert.ok(derivedProblems(oldClick, [], TRACKING_PRESENT).some((e) => e.includes("click") && e.includes("期望")), "没有偏离清单时违反手势表的图片单击没有判红");
  const synthetic = { face: "editor-body" as const, element: editorImage.element, gesture: "click" as const, expected: "查看" as const, actual: "进入编辑" as const, tracking: ".local/reviews/dogfood-dec11/pending-for-alex.md" };
  // 带跟踪指针的偏离放行；缺跟踪指针判红。
  assert.deepEqual(derivedProblems(oldClick, [synthetic], TRACKING_PRESENT), [], "带跟踪指针的偏离被误判");
  assert.ok(derivedProblems(oldClick, [{ ...synthetic, tracking: "" }], TRACKING_PRESENT).some((e) => e.includes("缺跟踪指针")), "偏离缺跟踪指针没有判红");
  // 僵尸偏离：登记值已回到期望值（真实登记表里编辑器图片单击就是「查看」），偏离清单里还留着它。
  assert.ok(derivedProblems(REGISTRY, [synthetic], TRACKING_PRESENT).some((e) => e.includes("僵尸偏离")), "回到期望值的偏离没有判红为僵尸");
  // 偏离指向登记表里不存在的元素：僵尸。
  assert.ok(derivedProblems(REGISTRY, [{ ...synthetic, element: "不存在的元素" }], TRACKING_PRESENT).some((e) => e.includes("僵尸偏离")), "指向不存在元素的偏离没有判红");
});

// ---------------------------------------------------------------------------
// change fix-link-menu-identity-and-registry-gaps-dec12：旁路扫描的三处缺口 + 偏离跟踪指针判据
// ---------------------------------------------------------------------------

test("反向输入 M12：样式对象取别名再赋 cursor（别名 / 别名的别名 / 后赋值 / 解构 / 方括号 / Object.assign）各判红", () => {
  const forms: Record<string, string> = {
    "M12a 别名点赋值": 'const st = el.style; st.cursor = "pointer";',
    "M12b 别名方括号": 'const st = el.style; st["cursor"] = "pointer";',
    "M12c 别名 Object.assign": 'const st = el.style; Object.assign(st, { cursor: "pointer" });',
    "M12d 别名的别名": 'const a = el.style; const b = a; b.cursor = "pointer";',
    "M12e 声明后再赋别名": 'let st; st = el.style; st.cursor = "pointer";',
    "M12f 解构": 'const { style } = el; style.cursor = "pointer";',
    "M12g 解构改名": 'const { style: st } = el; st.cursor = "pointer";',
    "M12h 元素访问取 style": 'const st = el["style"]; st.cursor = "pointer";',
    "M12i 别名 setProperty 取变量值": 'const st = el.style; st.setProperty("cursor", v);',
    "M12j <T> 类型断言取别名": 'const st = <CSSStyleDeclaration>el.style; st.cursor = "pointer";',
    "M12k satisfies 取别名": 'const st = el.style satisfies CSSStyleDeclaration; st.cursor = "pointer";',
    "M12l 三元取别名": 'const st = flag ? el.style : other.style; st.cursor = "pointer";',
    "M12m 链式赋值": 'let a, b; a = b = el.style; a.cursor = "pointer";',
    "M12n || 回退取别名": 'const st = fallback || el.style; st.cursor = "pointer";',
    "M12o Object.assign 字符串键 + 非字面量值": 'Object.assign(el.style, { "cursor": v });',
    "M12p Object.assign 计算键 + 非字面量值": 'Object.assign(el.style, { ["cursor"]: v });',
  };
  for (const [name, code] of Object.entries(forms)) {
    assert.equal(bypassHits(code, "src/probe.ts").length, 1, name + " 没有被判红（或重复计数）");
  }
  // 对照：别名指向的不是样式对象 / 同名标识符与注释里的 cursor 不误判。
  const controls: Record<string, string> = {
    "dataset 别名": 'const st = el.dataset; st.cursor = "pointer";',
    "普通对象别名": 'const st = other; st.cursor = 1;',
    "别名读取而非赋值": 'const st = el.style; const c = st.cursor;',
    "注释": 'const st = el.style; // st.cursor = "pointer"',
    "三元两支都不是样式对象": 'const st = flag ? a : b; st.cursor = "pointer";',
    "Object.assign 到非样式对象": 'Object.assign(opts, { "cursor": v });',
  };
  for (const [name, code] of Object.entries(controls)) {
    assert.equal(bypassHits(code, "src/probe.ts").length, 0, "对照「" + name + "」被误判");
  }
});

test("反向输入 M13：attributeStyleMap.set(\"cursor\", …) 判红（含别名与方括号取属性），无关的 Map.set 与别的属性不误判", () => {
  const forms: Record<string, string> = {
    "M13a 直接 set": 'el.attributeStyleMap.set("cursor", "pointer");',
    "M13b 别名 set": 'const m = el.attributeStyleMap; m.set("cursor", "zoom-in");',
    "M13c 方括号取 attributeStyleMap": 'el["attributeStyleMap"].set("cursor", CSS.keyword("grab"));',
    "M13d 取变量值": 'el.attributeStyleMap.set("cursor", v);',
  };
  for (const [name, code] of Object.entries(forms)) {
    assert.equal(bypassHits(code, "src/probe.ts").length, 1, name + " 没有被判红（或重复计数）");
  }
  assert.equal(bypassHits('cursors.set("cursor", 1);', "src/probe.ts").length, 0, "无关的 Map.set 被误判");
  assert.equal(bypassHits('el.attributeStyleMap.set("color", "red");', "src/probe.ts").length, 0, "attributeStyleMap 写别的属性被误判");
});

test("反向输入 M14：index.html 纳入扫描——内联 style 属性 / <style> 规则 / 内联脚本各判红，注释与外链脚本不误判", () => {
  const hits = (html: string): string[] => scanHtml(html, "index.html").hits;
  assert.equal(hits('<span style="cursor:pointer">x</span>').length, 1, "M14a 内联 style 属性没有判红");
  assert.equal(hits("<div style='color: red; cursor: zoom-in'>x</div>").length, 1, "M14b 单引号内联 style 属性没有判红");
  assert.equal(hits('<script>el.style.cursor = "pointer";</script>').length, 1, "M14c 内联脚本写 style.cursor 没有判红");
  assert.equal(hits('<script>const st = el.style; st.cursor = "pointer";</script>').length, 1, "M14d 内联脚本里的别名赋值没有判红");
  const styled = scanHtml("<style>.boot-link { cursor: pointer; }</style>", "index.html");
  assert.deepEqual(styled.scanned.map((s) => s.selector), [".boot-link"], "M14e <style> 里的手形规则没有进静态对账");
  assert.ok(reconcile(styled.scanned, REGISTRY, CONTROLS).some((e) => e.startsWith("漏登") && e.includes("index.html")), "M14e <style> 里没登记的手形规则没有判漏登");
  assert.equal(scanHtml("<style>.x { cursor: var(--h); }</style>", "index.html").problems.length, 1, "M14f <style> 里 cursor 取变量没有判红");
  // 对照。
  assert.equal(hits("<!-- cursor: pointer -->\n<main id=\"app\"></main>").length, 0, "HTML 注释里的 cursor 被误判");
  assert.equal(hits('<script type="module" src="/src/boot.ts"></script>').length, 0, "外链脚本被误判");
  assert.deepEqual(scanHtml("<style>.x { cursor: default; }</style>", "index.html").scanned, [], "<style> 里的非手形 cursor 被当成手形");
});

test("index.html 真的在扫描范围里：仓库级扫描把它改成带手形的版本，旁路防线与静态对账都会判红；真实的 index.html 干净", () => {
  assert.ok(existsSync(path.join(root, "index.html")), "index.html 不存在，扫描范围登记失效");
  assert.ok(HTML_FILES.includes("index.html"), "HTML_FILES 没有登记 index.html");
  assert.deepEqual(repoBypassHits(), [], "真实仓库里有旁路写 cursor（含 index.html）：\n" + repoBypassHits().join("\n"));
  const dirty = (rel: string): string =>
    rel === "index.html" ? textOf(rel).replace("</head>", '<style>.boot-link { cursor: pointer; }</style></head>').replace("<main", '<main style="cursor:pointer"') : textOf(rel);
  assert.ok(repoBypassHits(dirty).some((hit) => hit.startsWith("index.html")), "仓库级旁路扫描没有看 index.html");
  assert.ok(reconcile(scanRepo(dirty).scanned, REGISTRY, CONTROLS).some((e) => e.startsWith("漏登") && e.includes("index.html")), "仓库级静态扫描没有看 index.html");
});

test("偏离的跟踪指针：指向的文件必须真实存在；非空清单在 CI 上一律判红；空清单两处都不触发", () => {
  const deviation: Deviation = {
    face: "editor-body",
    element: "示例",
    gesture: "click",
    expected: "查看",
    actual: "进入编辑",
    tracking: ".local/reviews/dogfood-dec11/pending-for-alex.md",
  };
  const present: TrackingEnv = { exists: () => true, ci: false, onMaster: false, searched: ["/repo"] };
  const absent: TrackingEnv = { exists: () => false, ci: false, onMaster: false, searched: ["/repo", "/main-checkout"] };
  // 指针存在且不在 CI：放行。
  assert.deepEqual(trackingProblems([deviation], present), [], "存在的指针被误判");
  // 指针指向不存在的文件：判红，且信息可读（写出路径、查找过的根、补救办法）。
  const missing = trackingProblems([deviation], absent);
  assert.equal(missing.length, 1, "指向不存在文件的跟踪指针没有判红");
  assert.ok(missing[0].includes(deviation.tracking) && missing[0].includes("/main-checkout") && /补建|修正/.test(missing[0]), "失败信息不可读：" + missing[0]);
  // 只含 pending-for-alex.md 字样、文件并不存在：旧判据（字符串里含字样）会放行，新判据必须判红。
  const lookalike = trackingProblems([{ ...deviation, tracking: "docs/nowhere/pending-for-alex.md" }], absent);
  assert.equal(lookalike.length, 1, "只含字样的跟踪指针没有判红");
  // 空指针仍判「缺跟踪指针」。
  assert.ok(trackingProblems([{ ...deviation, tracking: " " }], present).some((e) => e.includes("缺跟踪指针")), "空跟踪指针没有判红");
  // CI：清单非空一律判红（不论指针是否存在），提示偏离不得进入 master。
  const ciErrors = trackingProblems([deviation], { ...present, ci: true });
  assert.ok(ciErrors.some((e) => e.includes("CI") && e.includes("master")), "CI 上非空清单没有判红：" + ciErrors.join("\n"));
  // 空清单：本地与 CI 都不触发。
  assert.deepEqual(trackingProblems([], absent), [], "空清单在本地被判红");
  assert.deepEqual(trackingProblems([], { ...absent, ci: true }), [], "空清单在 CI 上被判红");
  // 接进 derivedProblems：同一份判据，不是旁路函数。
  const registry = REGISTRY.map((e) => e);
  const editorImage = REGISTRY.find((e) => e.kind === "element" && e.face === "editor-body" && e.category === "image") as ElementEntry;
  const withOldClick = registry.map((e) => (e === editorImage ? { ...editorImage, gestures: { ...editorImage.gestures, click: "进入编辑" as const } } : e));
  const synthetic = { ...deviation, element: editorImage.element };
  assert.ok(derivedProblems(withOldClick, [synthetic], absent).some((e) => e.includes(synthetic.tracking)), "derivedProblems 没有接上跟踪指针存在性判据");
  assert.ok(derivedProblems(withOldClick, [synthetic], { ...present, ci: true }).some((e) => e.includes("CI")), "derivedProblems 没有接上 CI 判据");
  assert.deepEqual(derivedProblems(withOldClick, [synthetic], present), [], "指针存在且不在 CI 的合成偏离被误判");
});

test("CI 环境判定：CI 非空且不是 0 / false，或 GITHUB_ACTIONS=true", () => {
  assert.equal(isCiEnv({ CI: "true" }), true);
  assert.equal(isCiEnv({ CI: "1" }), true);
  assert.equal(isCiEnv({ GITHUB_ACTIONS: "true" }), true);
  assert.equal(isCiEnv({}), false);
  assert.equal(isCiEnv({ CI: "" }), false);
  assert.equal(isCiEnv({ CI: "0" }), false);
  assert.equal(isCiEnv({ CI: "false" }), false);
});

test("真实的跟踪指针解析：存在的路径找得到，只含 pending-for-alex.md 字样的不存在路径找不到；worktree 里也查主检出根", () => {
  const env = realTrackingEnv();
  assert.ok(env.searched.includes(root), "解析指针没有查仓库根");
  assert.equal(env.exists("package.json"), false, "仓库里已有的普通文件（不在 .local/ 下）被当成跟踪指针放行");
  assert.equal(env.exists("/etc/hosts"), false, "仓库外的绝对路径被放行");
  assert.equal(env.exists("docs/nowhere/pending-for-alex.md"), false, "只含字样的不存在路径被放行（旧判据的形态）");
  const dotGit = path.join(root, ".git");
  // worktree 的 .git 是一个文件而不是目录；git 外的 .local 在主检出里，解析必须也查那里，否则本地在 worktree 里永远判「不存在」。
  if (existsSync(dotGit) && !statSync(dotGit).isDirectory()) {
    assert.equal(env.searched.length, 2, "在 worktree 里没有把主检出根加入查找范围：" + env.searched.join("、"));
  }
});

test("跟踪指针必须是 .local/ 下的普通文件：目录、仓内已有文件、仓库外路径、穿越都判红（评审 r1 P2-1）", () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "lumir-tracking-"));
  try {
    mkdirSync(path.join(tmp, ".local/reviews/x"), { recursive: true });
    writeFileSync(path.join(tmp, ".local/reviews/x/pending-for-alex.md"), "等裁决\n");
    writeFileSync(path.join(tmp, "package.json"), "{}\n");
    const env = makeTrackingEnv([tmp], { ci: false, onMaster: false });
    assert.equal(env.exists(".local/reviews/x/pending-for-alex.md"), true, ".local/ 下的普通文件被判不存在");
    assert.equal(env.exists(path.join(tmp, ".local/reviews/x/pending-for-alex.md")), true, "指向 .local/ 下普通文件的绝对路径被判不存在");
    assert.equal(env.exists(".local/reviews/x"), false, "目录被当成跟踪指针放行");
    assert.equal(env.exists(".local/reviews/x/missing.md"), false, "不存在的文件被放行");
    assert.equal(env.exists("package.json"), false, "仓内已有的普通文件（不在 .local/ 下）被放行");
    assert.equal(env.exists(".local/../package.json"), false, "经 .. 穿出 .local/ 的路径被放行");
    assert.equal(env.exists("/etc/hosts"), false, "仓库外的绝对路径被放行");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("master 上非空偏离清单判红：分支是 master，或 detached 且 HEAD 等于 master 的 tip；其他分支本地可绿；CI 照旧（评审 r1 P2-2）", () => {
  // 判定函数本身。
  assert.equal(isMasterHead({ branch: "master", head: "aaa", masterTip: "aaa" }), true, "分支是 master 没有命中");
  assert.equal(isMasterHead({ branch: "master", head: "aaa", masterTip: null }), true, "分支是 master（没有 master tip 可比）没有命中");
  assert.equal(isMasterHead({ branch: "", head: "aaa", masterTip: "aaa" }), true, "detached 且 HEAD 等于 master tip 没有命中");
  assert.equal(isMasterHead({ branch: "", head: "aaa", masterTip: "bbb" }), false, "detached 但 HEAD 不是 master tip 被误判");
  assert.equal(isMasterHead({ branch: "", head: "aaa", masterTip: null }), false, "detached 且没有 master 引用被误判");
  assert.equal(isMasterHead({ branch: "fix-x", head: "aaa", masterTip: "aaa" }), false, "任务分支恰好指向 master tip 被误判（还没提交的新分支）");
  // 接进跟踪指针判据：三种情形 + 空清单。
  const deviation: Deviation = { face: "editor-body", element: "示例", gesture: "click", expected: "查看", actual: "进入编辑", tracking: ".local/reviews/x/pending-for-alex.md" };
  const onMaster: TrackingEnv = { exists: () => true, ci: false, onMaster: true, searched: ["/repo"] };
  const onBranch: TrackingEnv = { exists: () => true, ci: false, onMaster: false, searched: ["/repo"] };
  const masterErrors = trackingProblems([deviation], onMaster);
  assert.ok(masterErrors.some((e) => e.includes("master") && !e.includes("CI 上")), "master 上非空清单没有判红：" + masterErrors.join("\n"));
  assert.deepEqual(trackingProblems([deviation], onBranch), [], "等裁决的任务分支上本地被判红");
  assert.ok(trackingProblems([deviation], { ...onBranch, ci: true }).some((e) => e.includes("CI")), "CI 上非空清单没有判红");
  assert.deepEqual(trackingProblems([], onMaster), [], "master 上空清单被判红");
  assert.deepEqual(trackingProblems([], { ...onMaster, ci: true }), [], "CI 上空清单被判红");
});

test("真实环境读得到分支与 master tip（读不到当成空会让 master 判据静默失效）", () => {
  const env = realTrackingEnv();
  assert.equal(typeof env.onMaster, "boolean", "onMaster 没有读出");
  assert.equal(readGitHead() !== null, true, "读不到 git 分支 / HEAD——master 判据空转");
});
