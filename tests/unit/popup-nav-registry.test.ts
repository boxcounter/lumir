// 浮层登记表的双向对账（change propose-popup-nav-contract-dec11 的 tasks 6.1，设计 §8）。
//
// 仿 ADR 0010 / scrollbar-registry.test.ts 的「注册表加普查」两层：登记表（src/popup-registry.ts）是可执行居所，
// 本测试静态扫描 src/**，把「新增浮层不登记」「登记的浮层不用共用 helper」这类漂移变成红灯。
//
// 判据（缺一层就退化成登记表抄写）：
//   ① 覆盖：源码里每个 `registerEscapeLayer` 的 id（含常量、lightbox 的 `escapeLayerId` 字段）在登记表里；
//   ② 新鲜度：登记表每个 id 在源码里查得到；
//   ③ 实现：kind 为 list / candidate 的模块引用 `popup-nav`，且去掉注释后不含手写的 `Ctrl-N` / `Ctrl-P` 字面、
//      `key === "n" / "p"` 一类按字母键的手写判断与自写的钳制下标运算；同一模块登记多条（harness-panel.ts 有 6 个层）时
//      逐条目核对登记的 `markers`（该条目接入 helper 的那处调用片段）出现在模块代码里——评审 r1 P3-8：只判模块级时，
//      三个 harness 菜单里任何一个回退成手写都不会红；
//      仍然存在的盲区（行为层由矩阵场景兜底）：手写判断换成扫描器认不出的形态（拆成变量、查表）时本判据不红。
//   ③b 指针接管（change popup-nav-pointer-cursor-dec16）：kind 为 list 的模块必须接入共用的指针接管（`pointerTarget` 字段或
//      `bindPopupPointer(`），且不得手写行级 `mousemove` / `mouseenter` / `mouseover` 监听改游标（第二份「指针悬停」真源）；
//      `src/harness-panel.ts` 例外于「不得手写」那半：该模块同时有 hover 提示泡（mouseenter）与候选类的坐标判据监听，
//      由逐条目 markers 钉住三个菜单的接入。候选类 / 非列表类不要求；
//   ④ 声明：list / candidate 必须有 hint（row 的选择器在源码里查得到；exempt 带非空理由）；每条显式例外的测试指针文件存在；
//   ⑤ pane：kind 为 pane 的 id 恰是源码里以 `"pane"` 登记的那些；
//   ⑥ owner：登记表的 owner 与源码里 `registerEscapeLayer` 的第四参一致（⌃G 只关焦点所在 pane 的层）。
// 反向输入（区分度）在本文件末尾逐条跑：每条判据都先造一个必须让它红的输入。

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { POPUP_REGISTRY, type PopupEntry } from "../../src/popup-registry.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

type Sources = Map<string, string>;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "bindings" || name === "node_modules") continue;
      walk(full, out);
    } else if (name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

function loadSources(): Sources {
  const map: Sources = new Map();
  for (const file of walk(path.join(root, "src"))) map.set(path.relative(root, file), readFileSync(file, "utf8"));
  return map;
}

/** 去掉注释（保留字符串字面量）：手写键名的判据只看代码，不看注释里的说明。用 TypeScript 自己的打印器，
 *  不手写词法（正则字面量与模板串里的斜杠会让朴素扫描误判注释边界）。 */
function stripComments(source: string): string {
  const sf = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  return ts.createPrinter({ removeComments: true }).printFile(sf);
}

interface LayerSite {
  id: string;
  file: string;
  pane: boolean;
  /** `registerEscapeLayer` 的第四参（缺省 global）。 */
  owner: string;
}

function scanLayers(sources: Sources): LayerSite[] {
  const sites: LayerSite[] = [];
  for (const [file, source] of sources) {
    if (file === "src/escape-router.ts") continue;
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const consts = new Map<string, string>();
    const collect = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && ts.isStringLiteral(node.initializer)) {
        consts.set(node.name.text, node.initializer.text);
      }
      ts.forEachChild(node, collect);
    };
    collect(sf);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "registerEscapeLayer") {
        const first = node.arguments[0];
        let id: string | undefined;
        if (first !== undefined && ts.isStringLiteral(first)) id = first.text;
        else if (first !== undefined && ts.isIdentifier(first)) id = consts.get(first.text);
        const third = node.arguments[2];
        const pane = third !== undefined && ts.isStringLiteral(third) && third.text === "pane";
        const fourth = node.arguments[3];
        const owner = fourth !== undefined && ts.isStringLiteral(fourth) ? fourth.text : "global";
        if (id !== undefined) sites.push({ id, file, pane, owner });
      }
      // lightbox 一类：层 id 作为面的字段声明（`escapeLayerId: "lightbox"`）。
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "escapeLayerId" && ts.isStringLiteral(node.initializer)) {
        sites.push({ id: node.initializer.text, file, pane: false, owner: "global" });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return sites;
}

/** 自写的钳制下标运算（第二套游标逻辑）：`Math.min(x.length - 1, Math.max(0, …))` 或反过来的嵌套。 */
const HAND_CLAMP = /Math\.min\([^;]{0,80}length\s*-\s*1[^;]{0,80}Math\.max\(\s*0|Math\.max\(\s*0\s*,\s*Math\.min\([^;]{0,80}length\s*-\s*1/;
const HAND_CTRL_KEY = /["'`]Ctrl-[NnPp]["'`]/;
/** 手写的按字母键判断（旧 skill-menu 的 `ctrlKey && key === "n"` 形态）：`key === "n"` / `key.toLowerCase() === "p"`。 */
const HAND_KEY_LETTER = /\bkey(?:\.toLowerCase\(\))?\s*={2,3}\s*["'`][np]["'`]/;

/** 手写的行级指针监听（旧 link-menu 的 `mouseenter` 改游标形态）。 */
const HAND_POINTER_LISTENER = /addEventListener\(\s*["'`](?:mousemove|mouseenter|mouseover)["'`]/;

/** 全部判据：返回违规列表（空 = 通过）。纯函数，反向输入直接喂变异体。 */
function check(registry: readonly PopupEntry[], sources: Sources, fileExists: (p: string) => boolean): string[] {
  const violations: string[] = [];
  const sites = scanLayers(sources);
  const siteIds = new Set(sites.map((s) => s.id));
  const registered = new Set(registry.map((e) => e.id));

  // ① 覆盖
  for (const id of siteIds) if (!registered.has(id)) violations.push(`① 源码里的层 "${id}" 没有登记`);
  // ② 新鲜度
  for (const entry of registry) if (!siteIds.has(entry.id)) violations.push(`② 登记的 "${entry.id}" 在源码里查不到`);

  for (const entry of registry) {
    const source = sources.get(entry.module);
    if (source === undefined) {
      violations.push(`② 登记的模块 ${entry.module}（${entry.id}）不存在`);
      continue;
    }
    const code = stripComments(source);
    // ③ 实现
    if (entry.kind === "list" || entry.kind === "candidate") {
      if (!/from\s+["']\.\/popup-nav["']/.test(code)) violations.push(`③ ${entry.id}：${entry.module} 没有引用 popup-nav`);
      if (HAND_CTRL_KEY.test(code)) violations.push(`③ ${entry.id}：${entry.module} 含手写的 Ctrl-N / Ctrl-P`);
      if (HAND_KEY_LETTER.test(code)) violations.push(`③ ${entry.id}：${entry.module} 含手写的按字母键判断（key === "n" / "p"，用 popupNavIntent / isCtrlLineKey）`);
      for (const marker of entry.markers ?? []) {
        if (!code.includes(marker)) violations.push(`③ ${entry.id}：${entry.module} 里找不到该条目接入 helper 的调用 ${marker}`);
      }
      if (entry.kind === "list") {
        if (!/\bpointerTarget\b|\bbindPopupPointer\(/.test(code)) violations.push(`③b ${entry.id}：${entry.module} 没有接入指针接管（pointerTarget / bindPopupPointer）`);
        if (entry.module !== "src/harness-panel.ts" && HAND_POINTER_LISTENER.test(code)) {
          violations.push(`③b ${entry.id}：${entry.module} 含手写的行级 mousemove / mouseenter / mouseover 监听（用 pointerTarget 声明，判据在 popup-nav）`);
        }
      }
      if (HAND_CLAMP.test(code)) violations.push(`③ ${entry.id}：${entry.module} 含自写的钳制下标运算（用 moveCursor）`);
    }
    // ④ 声明
    if (entry.kind === "list" || entry.kind === "candidate") {
      if (entry.hint === undefined) {
        violations.push(`④ ${entry.id}：缺 hint 字段`);
      } else if (entry.hint.mode === "exempt") {
        if (entry.hint.reason.trim() === "") violations.push(`④ ${entry.id}：hint exempt 没有理由`);
      } else {
        const cls = entry.hint.selector.replace(/^\./, "");
        const found = [...sources.values()].some((text) => text.includes(`"${cls}"`));
        if (!found) violations.push(`④ ${entry.id}：提示行选择器 ${entry.hint.selector} 在源码里查不到`);
      }
    }
    for (const exception of entry.exceptions) {
      if (exception.reason.trim() === "") violations.push(`④ ${entry.id}：例外 ${exception.id} 没有理由`);
      if (!fileExists(exception.test)) violations.push(`④ ${entry.id}：例外 ${exception.id} 的测试指针 ${exception.test} 不存在`);
    }
  }
  // ⑤ pane
  const paneSites = new Set(sites.filter((s) => s.pane).map((s) => s.id));
  for (const entry of registry) {
    const isPaneEntry = entry.kind === "pane";
    if (isPaneEntry && !paneSites.has(entry.id)) violations.push(`⑤ ${entry.id}：登记为 pane，但源码没有以 "pane" 登记`);
    if (!isPaneEntry && paneSites.has(entry.id)) violations.push(`⑤ ${entry.id}：源码以 "pane" 登记，登记表却不是 pane`);
  }
  // ⑥ owner：源码里登记的归属（registerEscapeLayer 第四参）与登记表一致（⌃G 只关焦点所在 pane 的层，归属错了就会关错 pane）
  for (const entry of registry) {
    const site = sites.find((s) => s.id === entry.id);
    if (site !== undefined && site.owner !== entry.owner) {
      violations.push(`⑥ ${entry.id}：登记表 owner=${entry.owner}，源码 registerEscapeLayer 的 owner=${site.owner}`);
    }
  }
  return violations;
}

const exists = (relative: string): boolean => existsSync(path.join(root, relative));
const real = loadSources();

test("登记表对账：源码与登记表双向一致、列表 / 候选类模块用共用 helper、声明齐全、pane 一致", () => {
  assert.deepEqual(check(POPUP_REGISTRY, real, exists), []);
});

test("扫描的区分度：能扫到层栈的全部登记点（含常量与 lightbox 字段）", () => {
  const ids = scanLayers(real).map((s) => s.id);
  for (const id of ["quick-open", "vault-switcher", "quit-save-all-dialog", "lightbox", "link-menu", "harness-panel", "harness-sess-pop", "tree-confirm"]) {
    assert.ok(ids.includes(id), `应扫到 ${id}`);
  }
  assert.ok(scanLayers(real).find((s) => s.id === "harness-panel")?.pane === true);
});

// ---------------------------------------------------------------------------
// 反向输入：每条判据先造一个必须让它红的输入
// ---------------------------------------------------------------------------

function withSource(file: string, edit: (text: string) => string): Sources {
  const copy: Sources = new Map(real);
  const original = copy.get(file);
  assert.ok(original !== undefined, `${file} 存在`);
  copy.set(file, edit(original));
  return copy;
}

test("反向①：源码里新增一处没登记的 registerEscapeLayer → 判红并指出 id", () => {
  const sources = withSource("src/search.ts", (t) => t + '\nregisterEscapeLayer("some-new-popup", () => {});\n');
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.ok(violations.some((v) => v.startsWith("①") && v.includes("some-new-popup")), violations.join("\n"));
});

test("反向①：用常量 id 登记的层同样被扫到", () => {
  const sources = withSource("src/search.ts", (t) => t + '\nconst NEW_LAYER = "const-new-popup";\nregisterEscapeLayer(NEW_LAYER, () => {});\n');
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.ok(violations.some((v) => v.includes("const-new-popup")));
});

test("反向②：登记表里多一个源码没有的 id → 判红", () => {
  const registry = [...POPUP_REGISTRY, { id: "ghost", module: "src/search.ts", kind: "non-list", owner: "global", focusReturn: "x", exceptions: [] } as PopupEntry];
  assert.ok(check(registry, real, exists).some((v) => v.startsWith("②") && v.includes("ghost")));
});

test("反向②：删去源码里的某个登记 id 但不改登记表 → 判红", () => {
  const sources = withSource("src/toc.ts", (t) => t.replace('registerEscapeLayer("toc"', 'registerEscapeLayer("toc-renamed"'));
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.ok(violations.some((v) => v.includes('"toc"') && v.startsWith("②")));
  assert.ok(violations.some((v) => v.includes("toc-renamed") && v.startsWith("①")));
});

test("反向③：把登记为持焦列表类的模块改回手写 case \"Ctrl-N\" → 判红并指出模块", () => {
  const sources = withSource("src/tabs.ts", (t) => t + '\nfunction handWritten(token: string) { switch (token) { case "Ctrl-N": return 1; } return 0; }\n');
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.ok(violations.some((v) => v.startsWith("③") && v.includes("tab-menu") && v.includes("Ctrl-N")), violations.join("\n"));
});

test("反向③：注释里提到 Ctrl-N 不算手写（只看代码）", () => {
  const sources = withSource("src/tabs.ts", (t) => t + '\n// 以前这里是 case "Ctrl-N": 的手写分支\n');
  assert.deepEqual(check(POPUP_REGISTRY, sources, exists), []);
});

test("反向③：模块去掉对 popup-nav 的引用 → 判红", () => {
  const sources = withSource("src/tree-menu.ts", (t) => t.replace(/from "\.\/popup-nav"/, 'from "./other"'));
  assert.ok(check(POPUP_REGISTRY, sources, exists).some((v) => v.startsWith("③") && v.includes("tree-menu") && v.includes("没有引用")));
});

test("反向③：自写的钳制下标运算 → 判红", () => {
  const sources = withSource("src/toc.ts", (t) => t + "\nconst bad = (items: unknown[], i: number) => Math.min(items.length - 1, Math.max(0, i + 1));\n");
  assert.ok(check(POPUP_REGISTRY, sources, exists).some((v) => v.startsWith("③") && v.includes("钳制")));
});

test("反向④：hint 缺失 / exempt 理由为空 / 提示行选择器查不到 → 判红", () => {
  const strip = (id: string, patch: Partial<PopupEntry>): PopupEntry[] => POPUP_REGISTRY.map((e) => (e.id === id ? { ...e, ...patch } : e));
  assert.ok(check(strip("toc", { hint: undefined }), real, exists).some((v) => v.startsWith("④") && v.includes("缺 hint")));
  assert.ok(check(strip("tab-menu", { hint: { mode: "exempt", reason: "  " } }), real, exists).some((v) => v.includes("没有理由")));
  assert.ok(check(strip("toc", { hint: { mode: "row", selector: ".no-such-row" } }), real, exists).some((v) => v.includes("查不到")));
});

test("反向④：例外的测试指针文件不存在 → 判红", () => {
  const registry = POPUP_REGISTRY.map((e) =>
    e.id === "vault-switcher" ? { ...e, exceptions: [{ id: "x", reason: "r", test: "tests/visual/scenes/does-not-exist.spec.ts" }] } : e,
  );
  assert.ok(check(registry, real, exists).some((v) => v.startsWith("④") && v.includes("不存在")));
});

test("反向⑤：把 harness-panel 的 pane 标记去掉 / 把登记改成非 pane → 判红", () => {
  const noPane = withSource("src/harness-panel.ts", (t) => t.replace('closeHarnessPanel, "pane", "harness")', "closeHarnessPanel)"));
  assert.ok(check(POPUP_REGISTRY, noPane, exists).some((v) => v.startsWith("⑤") && v.includes("harness-panel")));
  const asPopup = POPUP_REGISTRY.map((e) => (e.id === "harness-panel" ? ({ ...e, kind: "non-list" } as PopupEntry) : e));
  assert.ok(check(asPopup, real, exists).some((v) => v.startsWith("⑤") && v.includes("harness-panel")));
});

test("反向③（逐条目）：只把 harness 权限浮层回退成手写，只有 harness-perm-pop 一条判红（模块级判据抓不到）", () => {
  const sources = withSource("src/harness-panel.ts", (t) => t.replace("bindMenuCursor(permPop,", "legacyPermNav(permPop,"));
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.deepEqual(
    violations.filter((v) => v.includes("harness-perm-pop")).length,
    1,
    violations.join("\n"),
  );
  assert.equal(violations.filter((v) => v.includes("harness-sel-pop") || v.includes("harness-sess-pop")).length, 0);
});

test("反向③：手写 key === \"n\" / key.toLowerCase() === \"p\" 判断 → 判红", () => {
  for (const snippet of ['if (event.key === "n") {}', 'if (event.key.toLowerCase() === "p") {}']) {
    const sources = withSource("src/tabs.ts", (t) => t + "\nfunction hand(event: KeyboardEvent) { " + snippet + " }\n");
    assert.ok(
      check(POPUP_REGISTRY, sources, exists).some((v) => v.startsWith("③") && v.includes("按字母键")),
      snippet,
    );
  }
});

test("反向⑥：把 search 的 owner 从 editor 改回缺省（global）/ 把 harness 菜单的 owner 去掉 → 判红", () => {
  const a = withSource("src/search.ts", (t) => t.replace('"popup", "editor"', '"popup"'));
  assert.ok(check(POPUP_REGISTRY, a, exists).some((v) => v.startsWith("⑥") && v.includes("search")));
  const b = withSource("src/harness-panel.ts", (t) => t.replace('closePermPop, "popup", "harness"', "closePermPop"));
  assert.ok(check(POPUP_REGISTRY, b, exists).some((v) => v.startsWith("⑥") && v.includes("harness-perm-pop")));
});

test("反向③b：持焦列表类去掉 pointerTarget 接入 → 判红并指出条目", () => {
  const sources = withSource("src/tabs.ts", (text) => text.replace("pointerTarget:", "pointerTargetRemoved:"));
  const violations = check(POPUP_REGISTRY, sources, exists);
  assert.ok(violations.some((v) => v.startsWith("③b") && v.includes("tab-menu") && v.includes("没有接入指针接管")), violations.join("\n"));
});

test("反向③b：换回手写 mouseenter / mousemove / mouseover 改游标 → 判红", () => {
  for (const type of ["mouseenter", "mousemove", "mouseover"]) {
    const sources = withSource("src/link-menu.ts", (text) => text + `\nfunction hand(el: HTMLElement) { el.addEventListener("${type}", () => {}); }\n`);
    const violations = check(POPUP_REGISTRY, sources, exists);
    assert.ok(violations.some((v) => v.startsWith("③b") && v.includes("link-menu") && v.includes("手写")), type + "\n" + violations.join("\n"));
  }
});

test("反向③b：注释里提到 mouseenter 不算手写（只看代码）", () => {
  const sources = withSource("src/link-menu.ts", (text) => text + '\n// 以前这里是 el.addEventListener("mouseenter", …)\n');
  assert.deepEqual(check(POPUP_REGISTRY, sources, exists), []);
});

test("反向③b：键位面板（自己处理 keydown，用 bindPopupPointer）去掉接入 → 判红", () => {
  const sources = withSource("src/bindings-panel.ts", (text) => text.replace("bindPopupPointer(body", "legacyPointer(body"));
  assert.ok(check(POPUP_REGISTRY, sources, exists).some((v) => v.startsWith("③") && v.includes("bindings-panel") && v.includes("bindPopupPointer")));
});

test("反向③b（逐条目）：把 bindMenuCursor 共享函数体里的指针接入拿掉 → 三个 harness 菜单条目都判红", () => {
  // 三个菜单共用 bindMenuCursor 的 pointerTarget；marker 钉「共享函数体里有接入」，拿掉时三条都红；
  // 把某一个菜单退回手写时只有该条红（反向③逐条目用例已覆盖）。
  const sources = withSource("src/harness-panel.ts", (text) => text.replace("pointerRowIndex(target, menuCursorItems(pop, selector), selector)", "null"));
  const violations = check(POPUP_REGISTRY, sources, exists);
  for (const id of ["harness-sel-pop", "harness-perm-pop", "harness-sess-pop"]) {
    assert.ok(violations.some((v) => v.includes(id) && v.includes("pointerRowIndex")), id + "\n" + violations.join("\n"));
  }
});

test("harness-panel 里的 hover 提示泡 mouseenter 与候选类 mousemove 不触发③b（该模块只靠 markers 钉三个菜单）", () => {
  assert.deepEqual(check(POPUP_REGISTRY, real, exists), []);
});
