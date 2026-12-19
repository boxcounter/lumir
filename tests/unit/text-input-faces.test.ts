// 输入面清单与源码静态对账（change fix-text-input-select-all-nov26）。
//
// 合同居所：`docs/specs/text-input-faces.md`。本文件是它的可执行判据，守三件事：
//   ① **覆盖**：凡在 `src/` 里创建原生文本输入（`document.createElement("input" | "textarea")` /
//      共享 `element(...)` 助手）的文件，都必须在下面的清单里登记——新增一个浮层 / 内联编辑面
//      忘了登记，这里判红；
//   ② **新鲜度**：清单条目对应的文件必须仍然创建文本输入（改名 / 删除 / 搬走后的僵尸条目同样判红）；
//   ③ **单一分派**：⌘A 在源码里只剩统一键位层这一条来源——除两个**只读**全屏遮罩（选的是渲染
//      出来的内容根，不是输入框）外，任何文件出现字符串字面量 `Cmd-A` 都判红；`.select()` 只允许
//      出现在白名单里（统一分派入口 + 三处「打开即预选」的既有焦点动作）。
//
// 为什么是静态对账而不是给每个输入面写一条 DOM 用例：缺陷的形态是「每个浮层各写一份就地
// `input.select()`，新输入面漏写」。逐面用例只证明已知的面，抓不到「下一个新面」；把判据反过来
// （凡创建输入端必须登记、凡本地 ⌘A 必须解释）才拦得住复发。行为面（真的选中了吗）由
// `tests/visual/scenes/text-input-select-all-nov26.spec.ts` 的真实 DOM 矩阵与真机场景分工。
//
// 已知边界：扫描认 `document.createElement` 与共享 `element(...)` 两种工厂；新模块若另造一个
// 工厂名（如 `makeTag("input")`），静态面看不见——那一层由行为面兜底（任何原生文本宿主都落
// 统一分派的「原生文本宿主」支）。边界写在这里，避免判据被读成「已穷尽所有输入面」。

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const srcDir = path.join(root, "src");

interface Site {
  file: string;
  line: number;
  /** 创建的是哪个标签（input / textarea）。 */
  tag: string;
}

interface RegistryEntry {
  /** 仓库相对路径。 */
  file: string;
  /** 输入面的可读名（与合同文档的清单同名）。 */
  surface: string;
  /** 该面的 ⌘A 落在这条链路的哪一段。 */
  selectAll: string;
  /**
   * 该面的就地键 IME 策略（合同 `docs/specs/text-input-faces.md` 的 T4）：
   * - `enter-admission`：有会执行产品动作的 Enter / Escape 处理器，必须接 `imeEnterAdmission`
   *   （或至少 `isImeKeydown`）——确认窗挡住 WebKit end-first 的确认拍；
   * - `ime-gate`：只接共享 `ImeKeyGate`（composer）或组合键谓词，不套原生确认窗；
   * - `predicate`：只处理 Escape / Tab / 捕获键，接 `isImeKeydown` 即可；
   * - `none`：不挂 keydown（range 等非文本面）。
   */
  ime: ImePolicy;
  /** 这个面为什么归该档（静态对账的人读依据）。 */
  imeNote: string;
}

type ImePolicy = "enter-admission" | "ime-gate" | "predicate" | "none";

/**
 * 原生文本输入宿主清单（`src/` 下创建 input / textarea 的模块）。
 *
 * 每个条目的 `selectAll` 都应指向**同一条**统一分派（`src/main.ts` 的 `selectAllAt`）——它按
 * 事件目标（键盘）或当前焦点（菜单）落到原生宿主并调用宿主自己的全选。条目里写清的是「这个面
 * 以什么形态进入分派」，不是第二份实现。
 */
const REGISTRY: readonly RegistryEntry[] = [
  {
    file: "src/tree.ts",
    surface: "文件树内联编辑（重命名 / 新建文件 / 新建子目录，`.ft-edit`）",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "Enter 提交 / Escape 取消经 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/quick-open.ts",
    surface: "按路径快速打开（⌘P）的筛选框",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "Enter 确认 / 方向键经 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/toc.ts",
    surface: "大纲浮层（⌘⇧O）的筛选框",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "Enter 接纳 / 方向键经 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/vault-switcher.ts",
    surface: "vault 切换器（⌘O）的筛选框",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "Enter 切换 / Delete 经 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/search.ts",
    surface: "文件内搜索（⌘F / ⌥⌘F）的查找输入框与替换输入框（`.lumir-search-replace-input`）",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "查找框 Enter / ⇧Enter 导航、替换框 Enter 替换 / ⇧Enter 导航经同一份 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/goto-line.ts",
    surface: "跳转到行（⌥G）的行号框",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`（打开时另有预选）",
    ime: "enter-admission",
    imeNote: "Enter 跳转经 imeEnterAdmission；组合期与确认拍不动作",
  },
  {
    file: "src/bindings-panel.ts",
    surface: "键位查看面板（⌘/）的查询框",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "predicate",
    imeNote: "捕获态主动捕获所有键：只做组合期谓词，不接确认窗",
  },
  {
    file: "src/settings-panel.ts",
    surface: "设置面板的文本输入（模型 id / Base URL / API key / 窗口等；两个 checkbox 不是文本面）",
    selectAll: "原生 input → selectAllAt → 宿主 `.select()`",
    ime: "enter-admission",
    imeNote: "origin Enter 新增经 imeEnterAdmission；Esc / Tab 经 isImeKeydown",
  },
  {
    file: "src/content-width-popover.ts",
    surface: "modeline 阅读栏宽 range（非文本输入面）",
    selectAll: "range → selectAllAt 的 SELECTABLE_INPUT_TYPES 正向清单排除，⌘A 落回平台",
    ime: "none",
    imeNote: "range 非文本输入面，不挂 keydown",
  },
  {
    file: "src/harness-panel.ts",
    surface: "权限理由 textarea（审批对话框的两处）",
    selectAll: "原生 textarea → selectAllAt → 宿主 `.select()`",
    ime: "ime-gate",
    imeNote: "composer 经共享 ImeKeyGate；审批理由 ⌘Enter 经 isImeKeydown",
  },
];

/**
 * 允许保留**本地** `Cmd-A` 处理的文件：两个只读全屏遮罩。
 *
 * 它们选中的是渲染出来的内容根（不可编辑的 DOM 子树），不是输入框——⌘A 在那里等价于「选中
 * 这段只读内容」，与「输入面全选」是两条合同（change fullscreen-table-text-selection / M650 的
 * `overlay-select.ts`）。除它们之外，⌘A 只允许存在于统一键位层（`src/keys.ts` 的 token 是
 * 小写 `Cmd-a`，不在本扫描的匹配面内）。
 */
const LOCAL_CMD_A_ALLOWED: Readonly<Record<string, string>> = {
  "src/table-fullscreen.ts": "只读表格遮罩：选中渲染出来的表格内容根",
  "src/code-block-fullscreen.ts": "只读代码块遮罩：选中渲染出来的代码块内容根",
};

/**
 * 允许直接调用 `.select()` 的文件（白名单 + 理由）。新出现一处就必须在这里登记——它要么是
 * 统一分派入口，要么是「打开浮层即预选」这类与 ⌘A 无关的焦点动作；第三种情形多半是有人又写了
 * 一份本地全选。
 */
const SELECT_CALL_ALLOWED: Readonly<Record<string, string>> = {
  "src/main.ts": "统一分派 selectAllAt 的原生宿主分支（唯一的 ⌘A 实现）",
  "src/search.ts": "打开搜索面板即聚焦并预选查询串（mount）/ ⌥⌘F 聚焦并预选替换框（与 ⌘A 无关）",
  "src/goto-line.ts": "打开行号条即预选当前行号（open，与 ⌘A 无关）",
  "src/settings-panel.ts": "「替换」按钮把焦点送回 API key 输入框并预选（点击动作，与 ⌘A 无关）",
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out.sort();
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
}

function rel(file: string): string {
  return path.relative(root, file).replaceAll("\\", "/");
}

/** 只认 `document.createElement(...)` 与共享 `element(...)` 两种工厂（口径见文件头的已知边界）。 */
function isElementFactory(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === "element";
  return ts.isPropertyAccessExpression(callee) && callee.name.text === "createElement";
}

/** 扫描一个文件：原生文本输入创建点、字符串字面量 `Cmd-A`、无参 `.select()` 调用。 */
function scan(file: string): { sites: Site[]; cmdA: number[]; selects: number[] } {
  const source = parse(file);
  const sites: Site[] = [];
  const cmdA: number[] = [];
  const selects: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) && node.text === "Cmd-A") {
      cmdA.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0] as ts.Node) &&
      ["input", "textarea"].includes((node.arguments[0] as ts.StringLiteralLike).text) &&
      isElementFactory(node.expression)
    ) {
      sites.push({
        file: rel(file),
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        tag: (node.arguments[0] as ts.StringLiteralLike).text,
      });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "select" &&
      node.arguments.length === 0
    ) {
      selects.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { sites, cmdA, selects };
}

const SCAN = new Map(
  sourceFiles(srcDir).map((file) => {
    const result = scan(file);
    return [rel(file), result] as const;
  }),
);

const SOURCES = new Map(sourceFiles(srcDir).map((file) => [rel(file), parse(file)] as const));

/** 一个 keydown 处理器（`this.onKeydown` 这类简单方法委托已解析到方法体）。 */
interface LocalKeyHandler {
  line: number;
  body: ts.Node;
}

function findMethodBody(source: ts.SourceFile, name: string): ts.Block | undefined {
  let found: ts.Block | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.body !== undefined) {
      found = node.body;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** 文件里每个 `addEventListener("keydown", …)` 的处理器体。 */
function keydownHandlers(source: ts.SourceFile): LocalKeyHandler[] {
  const out: LocalKeyHandler[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "addEventListener"
    ) {
      const [type, listener] = node.arguments;
      if (type !== undefined && ts.isStringLiteralLike(type) && type.text === "keydown" && listener !== undefined) {
        let body: ts.Node | undefined;
        if (ts.isArrowFunction(listener) || ts.isFunctionExpression(listener)) {
          if (ts.isBlock(listener.body)) {
            body = listener.body;
          } else if (
            ts.isCallExpression(listener.body) &&
            ts.isPropertyAccessExpression(listener.body.expression) &&
            ts.isIdentifier(listener.body.expression.name)
          ) {
            body = findMethodBody(source, listener.body.expression.name.text) ?? listener.body;
          } else {
            body = listener.body;
          }
        }
        if (body !== undefined) {
          out.push({ line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, body });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function containsEnterEscape(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isStringLiteralLike(child) && (child.text === "Enter" || child.text === "Escape")) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** 处理器体里有没有实际调用 admission 的确认窗（`ime.blocks(event)` / `this.ime.blocks(event)`）。 */
function containsAdmissionBlocks(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (
      ts.isCallExpression(child) &&
      ts.isPropertyAccessExpression(child.expression) &&
      child.expression.name.text === "blocks"
    ) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * 经共用 helper 装配的就地键（change propose-popup-nav-contract-dec11）：`bindPopupNav(host, { …, blocks: (e) => ime.blocks(e) })`
 * 取代了各浮层手写的 `addEventListener("keydown", …)`。返回每处调用的 spec 里 `blocks` 属性的初始化表达式
 * （缺 `blocks` 属性的调用返回 undefined——那就是「没接确认窗」）。Enter / Escape 的准入顺序由 helper 保证
 * （确认窗 → 组合期 → 层栈 → 导航键，见 tests/unit/popup-nav.test.ts 的 blocks 用例）。
 */
function popupNavBlocks(source: ts.SourceFile): Array<{ line: number; blocks: ts.Node | undefined }> {
  const out: Array<{ line: number; blocks: ts.Node | undefined }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "bindPopupNav") {
      const spec = node.arguments[1];
      let blocks: ts.Node | undefined;
      if (spec !== undefined && ts.isObjectLiteralExpression(spec)) {
        for (const property of spec.properties) {
          if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === "blocks") {
            blocks = property.initializer;
          } else if (ts.isMethodDeclaration(property) && ts.isIdentifier(property.name) && property.name.text === "blocks") {
            blocks = property;
          }
        }
      }
      // spec 由本类方法返回（`bindPopupNav(popover, this.navSpec())`）：到该方法体里找 blocks 属性。
      if (spec !== undefined && ts.isCallExpression(spec) && ts.isPropertyAccessExpression(spec.expression)) {
        const body = findMethodBody(source, spec.expression.name.text);
        const find = (child: ts.Node): void => {
          if (ts.isPropertyAssignment(child) && ts.isIdentifier(child.name) && child.name.text === "blocks") blocks = child.initializer;
          ts.forEachChild(child, find);
        };
        if (body !== undefined) find(body);
      }
      out.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, blocks });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function importsIme(source: ts.SourceFile): boolean {
  return source.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteralLike(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "./ime-keys",
  );
}

function referencesIdentifier(source: ts.SourceFile, name: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(node) && node.text === name) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  // 只看实际引用，不算 import 说明符（import 了但没用不算接上）。
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) continue;
    visit(statement);
  }
  return found;
}

/** 手写的 `x.isComposing || x.keyCode === 229` 副本（两种顺序都认）。 */
function hasHandWrittenImeOr(source: ts.SourceFile): boolean {
  const isComposing = (node: ts.Node): boolean =>
    ts.isPropertyAccessExpression(node) && node.name.text === "isComposing";
  const is229 = (node: ts.Node): boolean =>
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    ((ts.isPropertyAccessExpression(node.left) && node.left.name.text === "keyCode" &&
      ts.isNumericLiteral(node.right) && node.right.text === "229") ||
      (ts.isPropertyAccessExpression(node.right) && node.right.name.text === "keyCode" &&
        ts.isNumericLiteral(node.left) && node.left.text === "229"));
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
      ((isComposing(node.left) && is229(node.right)) || (is229(node.left) && isComposing(node.right)))
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const IME_POLICIES: readonly ImePolicy[] = ["enter-admission", "ime-gate", "predicate", "none"];

function filesWithSites(): string[] {
  return [...SCAN.entries()]
    .filter(([, result]) => result.sites.length > 0)
    .map(([file]) => file)
    .sort();
}

test("IME 策略：每个登记面声明合法策略，且声明的策略在源码里真的接上", () => {
  for (const entry of REGISTRY) {
    assert.ok(IME_POLICIES.includes(entry.ime), `${entry.file} 的 ime 策略非法：${String(entry.ime)}`);
    assert.ok(entry.imeNote.length > 0, `${entry.file} 缺少 ime 策略说明（清单要能被人读懂）`);
    const source = SOURCES.get(entry.file);
    assert.ok(source !== undefined, `${entry.file} 读不到源码`);
    if (entry.ime === "none") continue;
    assert.ok(
      importsIme(source),
      `${entry.file} 声明了 ${entry.ime}，但没有从 ./ime-keys 导入共享 IME 策略`,
    );
    const symbol =
      entry.ime === "enter-admission" ? "imeEnterAdmission" : entry.ime === "ime-gate" ? "imeGateKeydown" : "isImeKeydown";
    assert.ok(
      referencesIdentifier(source, symbol),
      `${entry.file} 声明了 ${entry.ime}，但源码里没有引用 ${symbol}`,
    );
  }
});

test("IME 策略：enter-admission 面的 Enter/Escape 处理器必须调用共享准入（未接即红）", () => {
  for (const entry of REGISTRY.filter((item) => item.ime === "enter-admission")) {
    const source = SOURCES.get(entry.file);
    assert.ok(source !== undefined, `${entry.file} 读不到源码`);
    const handlers = keydownHandlers(source).filter((handler) => containsEnterEscape(handler.body));
    // 经 bindPopupNav 装配的面：spec 必须带 blocks（确认窗），且 blocks 真的调用 admission。
    const viaHelper = popupNavBlocks(source);
    for (const site of viaHelper) {
      assert.ok(
        site.blocks !== undefined && containsAdmissionBlocks(site.blocks),
        `${entry.file}:${site.line} 的 bindPopupNav 没有 blocks: (e) => admission.blocks(e)——` +
          "带输入框的浮层只靠 helper 内置的 isImeKeydown 会在 end-first 确认拍上重新执行动作",
      );
    }
    assert.ok(
      handlers.length > 0 || viaHelper.length > 0,
      `${entry.file} 声明了 enter-admission，但没扫描到 Enter/Escape keydown 处理器（也没有 bindPopupNav）——面变了就要改策略`,
    );
    for (const handler of handlers) {
      assert.ok(
        containsAdmissionBlocks(handler.body),
        `${entry.file}:${handler.line} 的 Enter/Escape 处理器没有调用 admission.blocks()——` +
          "只挂 isImeKeydown 会在 end-first 确认拍上重新执行动作（谓词不足以覆盖 WebKit 序）",
      );
    }
  }
});

test("IME 策略：none 面不得出现本地 Enter/Escape 处理器（声明与实现对不上即红）", () => {
  for (const entry of REGISTRY.filter((item) => item.ime === "none")) {
    const source = SOURCES.get(entry.file);
    assert.ok(source !== undefined, `${entry.file} 读不到源码`);
    const handlers = keydownHandlers(source).filter((handler) => containsEnterEscape(handler.body));
    assert.deepEqual(
      handlers.map((handler) => `${entry.file}:${handler.line}`),
      [],
      `${entry.file} 声明 ime: none，却挂了处理 Enter/Escape 的 keydown 处理器`,
    );
  }
});

test("单一来源：源码里不再有手写的 isComposing || keyCode === 229 副本", () => {
  const offenders = [...SOURCES.entries()]
    .filter(([file, source]) => file !== "src/ime-keys.ts" && hasHandWrittenImeOr(source))
    .map(([file]) => file)
    .sort();
  assert.deepEqual(
    offenders,
    [],
    "组合期判断只允许来自 src/ime-keys.ts 的 isImeKeydown；本地副本已在本 change 收口，不要加回来",
  );
});

test("覆盖：每个创建原生文本输入的模块都在输入面清单里（新增输入端未登记即红）", () => {
  const registered = new Set(REGISTRY.map((entry) => entry.file));
  const unregistered = filesWithSites().filter((file) => !registered.has(file));
  const siteLines = unregistered
    .map((file) => `${file}:${(SCAN.get(file)?.sites ?? []).map((site) => site.line).join(",")}`)
    .join("；");
  assert.deepEqual(
    unregistered,
    [],
    `这些模块创建了原生文本输入但没有登记输入面（登记到 tests/unit/text-input-faces.test.ts 的 ` +
      `REGISTRY，并在 docs/specs/text-input-faces.md 的清单里写明该面的 ⌘A 落面）：${siteLines}`,
  );
});

test("新鲜度：清单里的每条都仍在一个创建原生文本输入的文件上（僵尸条目同样判红）", () => {
  const creators = new Set(filesWithSites());
  const stale = REGISTRY.filter((entry) => !creators.has(entry.file)).map((entry) => entry.file);
  assert.deepEqual(stale, [], `输入面清单里的条目已不再创建原生文本输入（改名 / 删除后未更新清单）`);
  // 清单自身不得有重复条目（同一文件两条会掩盖「两个面共用一个文件」的真实结构）。
  const files = REGISTRY.map((entry) => entry.file);
  assert.equal(new Set(files).size, files.length, "输入面清单有重复条目");
  // 每条的说明非空：清单不是「文件名列表」，而是「这个面从哪儿进入统一分派」。
  for (const entry of REGISTRY) {
    assert.ok(entry.surface.length > 0 && entry.selectAll.length > 0, `${entry.file} 缺少面名或 ⌘A 落面说明`);
    assert.ok(entry.selectAll.includes("selectAllAt"), `${entry.file} 的 ⌘A 落面必须指向统一分派 selectAllAt`);
  }
});

test("单一分派：除两个只读全屏遮罩外，源码里不存在本地 Cmd-A 处理", () => {
  const found = [...SCAN.entries()]
    .filter(([, result]) => result.cmdA.length > 0)
    .map(([file]) => file)
    .sort();
  const allowed = Object.keys(LOCAL_CMD_A_ALLOWED).sort();
  assert.deepEqual(
    found,
    allowed,
    "⌘A 只允许出现在统一键位层，或两个只读全屏遮罩的本地处理里；" +
      "新写一份就地 input.select() 会让输入面再次分叉（清单见 LOCAL_CMD_A_ALLOWED）",
  );
  // 白名单条目必须是真在用的（防止「删了遮罩分支、白名单还留着」的僵尸豁免）。
  for (const file of allowed) {
    assert.ok((SCAN.get(file)?.cmdA.length ?? 0) > 0, `${file} 已在白名单里但不再处理 Cmd-A，应删除该豁免`);
  }
});

test("单一分派：.select() 只出现在统一分派入口与三处「打开即预选」的焦点动作里", () => {
  const found = [...SCAN.entries()]
    .filter(([, result]) => result.selects.length > 0)
    .map(([file]) => file)
    .sort();
  assert.deepEqual(found, Object.keys(SELECT_CALL_ALLOWED).sort(), "出现了未登记的 .select() 调用");
  for (const [file, reason] of Object.entries(SELECT_CALL_ALLOWED)) {
    assert.ok((SCAN.get(file)?.selects.length ?? 0) > 0, `${file} 的 .select() 豁免已失效（${reason}），应删除该条`);
  }
  // 三处浮层的就地副本（本 change 收掉的形态）必须保持为零：它们最容易被重新加回来。
  for (const file of ["src/quick-open.ts", "src/toc.ts", "src/vault-switcher.ts"]) {
    assert.equal(SCAN.get(file)?.selects.length, 0, `${file} MUST NOT 再写就地 input.select()（⌘A 归统一分派）`);
    assert.equal(SCAN.get(file)?.cmdA.length, 0, `${file} MUST NOT 再处理 Cmd-A`);
  }
});
